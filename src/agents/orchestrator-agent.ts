import { ErrorAnalysisQuery, ParsedLogData } from '../core/types';
import { ToolExecutor } from '../tools/tool-executor';
import { logger } from '../monitoring/logger';

export interface AnalysisResult {
  query: ErrorAnalysisQuery;
  parsedData: ParsedLogData;
  timestamp: string;
}

export class OrchestratorAgent {
  constructor(private toolExecutor: ToolExecutor) {}

  async processQuery(query: ErrorAnalysisQuery): Promise<AnalysisResult> {
    logger.info('Processing error analysis query', {
      errorMessage: query.errorMessage,
      repository: query.repository,
    });

    // Step 1: Parse stack trace
    const parsedData = await this.parseError(query);

    logger.info('Error parsed successfully', {
      errorType: parsedData.errorType,
      files: parsedData.files,
      severity: parsedData.severity,
    });

    return {
      query,
      parsedData,
      timestamp: new Date().toISOString(),
    };
  }

  private async parseError(query: ErrorAnalysisQuery): Promise<ParsedLogData> {
    if (!query.stackTrace) {
      // If no stack trace, create minimal parsed data
      return {
        errorType: 'unknown',
        files: [],
        lineNumbers: [],
        functions: [],
        severity: 'medium',
      };
    }

    const result = await this.toolExecutor.execute('parse_stack_trace', {
      stackTrace: query.stackTrace,
      errorMessage: query.errorMessage,
    });

    if (!result.success || !result.data) {
      logger.warn('Failed to parse stack trace', { error: result.error });
      throw new Error(`Failed to parse stack trace: ${result.error}`);
    }

    return result.data as ParsedLogData;
  }
}
