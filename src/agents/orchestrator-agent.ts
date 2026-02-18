import { ErrorAnalysisQuery, ParsedLogData } from '../core/types';
import { ToolExecutor } from '../tools/tool-executor';
import { CodeAgent } from './code-agent';
import { SolutionGeneratorAgent, SolutionReport } from './solution-generator-agent';
import { logger } from '../monitoring/logger';

export interface AnalysisResult {
  query: ErrorAnalysisQuery;
  parsedData: ParsedLogData;
  codeAnalysis?: {
    rootCause: string;
    suggestedFix: string;
    confidence: number;
    problematicLines: number[];
  };
  solutionReport?: SolutionReport;
  timestamp: string;
}

export class OrchestratorAgent {
  private codeAgent: CodeAgent;
  private solutionGenerator: SolutionGeneratorAgent;

  constructor(private toolExecutor: ToolExecutor) {
    this.codeAgent = new CodeAgent(toolExecutor);
    this.solutionGenerator = new SolutionGeneratorAgent(toolExecutor);
  }

  async processQuery(query: ErrorAnalysisQuery): Promise<AnalysisResult> {
    logger.info('Orchestrator: Processing error analysis query', {
      errorMessage: query.errorMessage,
      repository: query.repository,
      environment: query.environment,
    });

    // Step 1: Parse stack trace → structured error data
    const parsedData = await this.parseError(query);

    logger.info('Orchestrator: Error parsed', {
      errorType: parsedData.errorType,
      severity: parsedData.severity,
      files: parsedData.files,
    });

    const result: AnalysisResult = {
      query,
      parsedData,
      timestamp: new Date().toISOString(),
    };

    // Step 2: Vector search + LLM solution generation (if repository provided)
    try {
      const solutionReport = await this.solutionGenerator.generateSolutions(query, parsedData);
      result.solutionReport = solutionReport;

      logger.info('Orchestrator: Solutions generated', {
        rootCause: solutionReport.rootCause,
        solutionsCount: solutionReport.solutions.length,
        relatedCodeCount: solutionReport.relatedCode.length,
      });
    } catch (error) {
      logger.warn('Orchestrator: Solution generation failed, continuing without it', { error });
    }

    // Step 3: Deep code analysis (if code files found in stack trace)
    if (parsedData.files.length > 0 && query.repository) {
      try {
        const fileContent = await this.fetchFileContent(query, parsedData);
        if (fileContent) {
          const codeAnalysis = await this.codeAgent.analyzeCode(
            {
              filePath: parsedData.files[0],
              content: fileContent,
              startLine: parsedData.lineNumbers[0] ?? 1,
              endLine: (parsedData.lineNumbers[0] ?? 1) + 30,
            },
            parsedData,
          );

          result.codeAnalysis = {
            rootCause: codeAnalysis.rootCause,
            suggestedFix: codeAnalysis.suggestedFix,
            confidence: codeAnalysis.confidence,
            problematicLines: codeAnalysis.problematicLines,
          };
        }
      } catch (error) {
        logger.warn('Orchestrator: Deep code analysis failed', { error });
      }
    }

    return result;
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

  private async parseError(query: ErrorAnalysisQuery): Promise<ParsedLogData> {
    if (!query.stackTrace) {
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
      logger.warn('Orchestrator: Failed to parse stack trace', { error: result.error });
      throw new Error(`Failed to parse stack trace: ${result.error}`);
    }

    return result.data as ParsedLogData;
  }

  private async fetchFileContent(
    query: ErrorAnalysisQuery,
    parsedData: ParsedLogData,
  ): Promise<string | null> {
    if (!query.repository || parsedData.files.length === 0) {
      return null;
    }

    try {
      const result = await this.toolExecutor.execute('bitbucket_get_file_content', {
        repository: query.repository,
        workspace: query.workspace,
        path: parsedData.files[0],
      });

      if (result.success && result.data) {
        return result.data as string;
      }
    } catch (error) {
      logger.debug('Orchestrator: Could not fetch file from Bitbucket', { error });
    }

    return null;
  }
}
