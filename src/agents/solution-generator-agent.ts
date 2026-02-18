import { ErrorAnalysisQuery, ParsedLogData } from '../core/types';
import { ToolExecutor } from '../tools/tool-executor';
import { logger } from '../monitoring/logger';

export interface VectorSearchResult {
  id: number;
  repository: string;
  workspace: string;
  filePath: string;
  chunkType: string;
  chunkContent: string;
  startLine: number;
  endLine: number;
  functionName?: string | null;
  className?: string | null;
  similarity?: number;
}

export interface Solution {
  title: string;
  description: string;
  steps: string[];
  codeSnippets: Array<{
    filePath: string;
    startLine: number;
    endLine: number;
    content: string;
    relevance: number;
  }>;
  confidence: number;
  priority: 'critical' | 'high' | 'medium' | 'low';
}

export interface SolutionReport {
  errorSummary: string;
  rootCause: string;
  solutions: Solution[];
  relatedCode: VectorSearchResult[];
  generatedAt: string;
}

export class SolutionGeneratorAgent {
  constructor(private toolExecutor: ToolExecutor) {}

  /**
   * Main entry point: given parsed error data + original query,
   * finds related code via vector search and generates solutions via LLM.
   */
  async generateSolutions(
    query: ErrorAnalysisQuery,
    parsedData: ParsedLogData,
  ): Promise<SolutionReport> {
    logger.info('SolutionGeneratorAgent: Starting solution generation', {
      errorType: parsedData.errorType,
      repository: query.repository,
    });

    // 1. Find semantically related code via vector search
    const relatedCode = await this.findRelatedCode(query, parsedData);

    // 2. Build enriched LLM prompt from error + related code
    const codeContext = this.buildCodeContext(relatedCode);
    const llmAnalysis = await this.analyzWithLLM(query, parsedData, codeContext);

    // 3. Compose final report
    const report: SolutionReport = {
      errorSummary: `${parsedData.errorType} (${parsedData.severity})`,
      rootCause: llmAnalysis.rootCause,
      solutions: llmAnalysis.solutions,
      relatedCode,
      generatedAt: new Date().toISOString(),
    };

    logger.info('SolutionGeneratorAgent: Report generated', {
      rootCause: report.rootCause,
      solutionsCount: report.solutions.length,
      relatedCodeCount: report.relatedCode.length,
    });

    return report;
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

  private async findRelatedCode(
    query: ErrorAnalysisQuery,
    parsedData: ParsedLogData,
  ): Promise<VectorSearchResult[]> {
    if (!query.repository) {
      return [];
    }

    // Build a rich search query from error details
    const searchQuery = [
      parsedData.errorType,
      query.errorMessage,
      ...parsedData.functions.slice(0, 3),
    ]
      .filter(Boolean)
      .join(' ');

    const result = await this.toolExecutor.execute('vector_search_code', {
      query: searchQuery,
      repository: query.repository,
      workspace: query.workspace,
      topK: 5,
      threshold: 0.4,
    });

    if (!result.success || !result.data) {
      logger.warn('Vector search returned no results', { error: result.error });
      return [];
    }

    return result.data as VectorSearchResult[];
  }

  private buildCodeContext(relatedCode: VectorSearchResult[]): string {
    if (relatedCode.length === 0) {
      return 'Связанный код не найден.';
    }

    return relatedCode
      .map(
        (chunk, i) =>
          `[${i + 1}] ${chunk.filePath} (lines ${chunk.startLine}–${chunk.endLine}, similarity: ${(chunk.similarity ?? 0).toFixed(2)})\n\`\`\`\n${chunk.chunkContent}\n\`\`\``,
      )
      .join('\n\n');
  }

  private async analyzWithLLM(
    query: ErrorAnalysisQuery,
    parsedData: ParsedLogData,
    codeContext: string,
  ): Promise<{ rootCause: string; solutions: Solution[] }> {
    const prompt = this.buildAnalysisPrompt(query, parsedData, codeContext);

    const result = await this.toolExecutor.execute('llm_analyze_code', {
      code: codeContext,
      errorDescription: `${parsedData.errorType}: ${query.errorMessage}`,
      context: prompt,
      language: 'multiple',
    });

    if (!result.success || !result.data) {
      logger.warn('LLM analysis failed, returning fallback solution', {
        error: result.error,
      });
      return this.buildFallbackSolution(parsedData);
    }

    // llm_analyze_code returns { rootCause, suggestedFix, ... }
    const llmData = result.data as {
      rootCause?: string;
      suggestedFix?: string;
      confidence?: number;
    };

    const solution: Solution = {
      title: parsedData.errorType,
      description: llmData.rootCause ?? 'Корневая причина не определена',
      steps: this.parseStepsFromText(llmData.suggestedFix ?? ''),
      codeSnippets: [],
      confidence: llmData.confidence ?? 0.5,
      priority: this.mapSeverityToPriority(parsedData.severity),
    };

    return {
      rootCause: llmData.rootCause ?? 'Неизвестно',
      solutions: [solution],
    };
  }

  private buildAnalysisPrompt(
    query: ErrorAnalysisQuery,
    parsedData: ParsedLogData,
    codeContext: string,
  ): string {
    return [
      `Ошибка: ${query.errorMessage}`,
      `Тип: ${parsedData.errorType}`,
      `Серьёзность: ${parsedData.severity}`,
      `Файлы из стектрейса: ${parsedData.files.join(', ') || 'нет'}`,
      `Функции: ${parsedData.functions.join(', ') || 'нет'}`,
      `Окружение: ${query.environment} (v${query.appVersion})`,
      `Репозиторий: ${query.repository ?? 'не указан'}`,
      '',
      'Семантически похожий код из репозитория:',
      codeContext,
    ].join('\n');
  }

  private parseStepsFromText(text: string): string[] {
    if (!text) return ['Изучить стектрейс', 'Проверить логи', 'Воспроизвести ошибку локально'];

    // Try to extract numbered/bulleted list items
    const lines = text
      .split('\n')
      .map(l => l.replace(/^[\d\.\-\*\s]+/, '').trim())
      .filter(l => l.length > 10);

    return lines.length > 0 ? lines.slice(0, 5) : [text.slice(0, 300)];
  }

  private mapSeverityToPriority(severity: ParsedLogData['severity']): Solution['priority'] {
    return severity;
  }

  private buildFallbackSolution(parsedData: ParsedLogData): {
    rootCause: string;
    solutions: Solution[];
  } {
    return {
      rootCause: `${parsedData.errorType} в ${parsedData.files[0] ?? 'неизвестном файле'}`,
      solutions: [
        {
          title: `Исправление ${parsedData.errorType}`,
          description: 'LLM-анализ недоступен. Ниже приведены общие шаги для диагностики.',
          steps: [
            `Проверить файл: ${parsedData.files[0] ?? 'файл не определён'}`,
            `Функции в трейсе: ${parsedData.functions.slice(0, 3).join(', ') || 'нет'}`,
            'Добавить дополнительное логирование',
            'Воспроизвести ошибку в dev-окружении',
          ],
          codeSnippets: [],
          confidence: 0.2,
          priority: this.mapSeverityToPriority(parsedData.severity),
        },
      ],
    };
  }
}
