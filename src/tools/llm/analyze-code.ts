import { z } from 'zod';
import { ToolDefinition } from '../../core/types';
import { LLMClient } from '../../llm/llm-interface';

const AnalyzeCodeInputSchema = z.object({
  code: z.string(),
  errorDescription: z.string(),
  context: z.string().optional(),
  language: z.string(),
});

const AnalyzeCodeOutputSchema = z.object({
  rootCause: z.string(),
  problematicLines: z.array(z.number()),
  suggestedFix: z.string(),
  confidence: z.number().min(0).max(1),
});

export const createAnalyzeCodeTool = (llmClient: LLMClient): ToolDefinition => ({
  name: 'llm_analyze_code',
  description: 'Глубокий анализ кода через GigaChat с выявлением проблем',
  inputSchema: AnalyzeCodeInputSchema,
  outputSchema: AnalyzeCodeOutputSchema,
  timeout: 30000,
  retryPolicy: {
    maxRetries: 2,
    backoff: 'exponential',
  },
  execute: async (params: Record<string, unknown>) => {
    const { code, errorDescription, context, language } = AnalyzeCodeInputSchema.parse(params);

    const systemPrompt = `Ты эксперт по анализу ${language} кода и поиску багов.

Твоя задача:
1. Проанализировать предоставленный код
2. Сопоставить с описанием ошибки
3. Выявить root cause проблемы
4. Предложить конкретные исправления

Верни ответ в формате JSON:
{
  "rootCause": "краткое описание причины",
  "problematicLines": [номера строк],
  "suggestedFix": "описание исправления",
  "confidence": 0.0-1.0
}`;

    const userPrompt = `Ошибка: ${errorDescription}
${context ? `Контекст: ${context}` : ''}

Код для анализа:
\`\`\`${language}
${code}
\`\`\`

Проанализируй код и найди проблему.`;

    const response = await llmClient.chat([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ]);

    try {
      // Try to parse JSON from response
      const jsonMatch = response.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return AnalyzeCodeOutputSchema.parse(parsed);
      }

      // Fallback: create structured response from text
      return {
        rootCause: response.content.split('\n')[0] || 'Unknown issue',
        problematicLines: [],
        suggestedFix: response.content,
        confidence: 0.7,
      };
    } catch (error) {
      // If parsing fails, return a basic response
      return {
        rootCause: 'Failed to parse LLM response',
        problematicLines: [],
        suggestedFix: response.content,
        confidence: 0.5,
      };
    }
  },
});
