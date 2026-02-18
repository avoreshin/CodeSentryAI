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

    // Strip markdown code fences if present (```json ... ```)
    const stripped = response.content
      .replace(/^```[\w]*\n?/m, '')
      .replace(/```\s*$/m, '')
      .trim();

    // Find outermost JSON object
    const jsonMatch = stripped.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;

        // Normalise confidence: GigaChat sometimes returns 0–100 scale
        let confidence = Number(parsed.confidence ?? 0.7);
        if (confidence > 1) confidence = confidence / 100;
        confidence = Math.min(1, Math.max(0, confidence));

        // Ensure problematicLines is an array of numbers
        let problematicLines: number[] = [];
        if (Array.isArray(parsed.problematicLines)) {
          problematicLines = parsed.problematicLines
            .map((v: unknown) => Number(v))
            .filter((v: number) => !isNaN(v));
        }

        return AnalyzeCodeOutputSchema.parse({
          rootCause: String(parsed.rootCause ?? 'Unknown issue'),
          problematicLines,
          suggestedFix: String(parsed.suggestedFix ?? ''),
          confidence,
        });
      } catch {
        // JSON found but malformed — fall through to text fallback
      }
    }

    // Text fallback: first non-empty line as rootCause
    const lines = stripped.split('\n').filter(l => l.trim().length > 5);
    return {
      rootCause: lines[0] ?? 'Unknown issue',
      problematicLines: [],
      suggestedFix: stripped,
      confidence: 0.5,
    };
  },
});
