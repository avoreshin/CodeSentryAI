import { ParsedLogData } from '../core/types';
import { ToolExecutor } from '../tools/tool-executor';
import { logger } from '../monitoring/logger';

export interface CodeAnalysisResult {
  rootCause: string;
  problematicLines: number[];
  suggestedFix: string;
  confidence: number;
}

export interface CodeContext {
  filePath: string;
  content: string;
  startLine: number;
  endLine: number;
}

export class CodeAgent {
  constructor(private toolExecutor: ToolExecutor) {}

  async analyzeCode(
    codeContext: CodeContext,
    errorDescription: ParsedLogData
  ): Promise<CodeAnalysisResult> {
    logger.info('CodeAgent: Starting code analysis', {
      filePath: codeContext.filePath,
      errorType: errorDescription.errorType,
    });

    try {
      const result = await this.toolExecutor.execute('llm_analyze_code', {
        code: codeContext.content,
        errorDescription: `${errorDescription.errorType}: ${errorDescription.severity}`,
        context: `File: ${codeContext.filePath}, Lines: ${codeContext.startLine}-${codeContext.endLine}`,
        language: this.detectLanguage(codeContext.filePath),
      });

      if (!result.success || !result.data) {
        throw new Error(`Code analysis failed: ${result.error}`);
      }

      const analysis = result.data as CodeAnalysisResult;
      logger.info('CodeAgent: Analysis completed', {
        rootCause: analysis.rootCause,
        confidence: analysis.confidence,
      });

      return analysis;
    } catch (error) {
      logger.error('CodeAgent: Analysis error', { error });
      throw error;
    }
  }

  private detectLanguage(filePath: string): string {
    const ext = filePath.split('.').pop()?.toLowerCase();
    const languageMap: Record<string, string> = {
      ts: 'typescript',
      js: 'javascript',
      java: 'java',
      py: 'python',
      go: 'go',
      rs: 'rust',
    };
    return languageMap[ext || ''] || 'typescript';
  }
}
