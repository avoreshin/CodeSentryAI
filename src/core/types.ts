// Core types for the CodeSentry system

export interface ErrorAnalysisQuery {
  errorMessage: string;
  stackTrace?: string;
  timestamp: string;
  environment: 'production' | 'staging' | 'development';
  appVersion: string;
  repository?: string;
  workspace?: string;
}

export interface ParsedLogData {
  errorType: string;
  files: string[];
  lineNumbers: number[];
  functions: string[];
  severity: 'critical' | 'high' | 'medium' | 'low';
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: unknown; // Zod schema
  outputSchema: unknown; // Zod schema
  execute: (params: Record<string, unknown>) => Promise<unknown>;
  timeout?: number;
  retryPolicy?: {
    maxRetries: number;
    backoff?: 'exponential' | 'linear';
  };
}

export interface ToolExecutionResult {
  success: boolean;
  data?: unknown;
  error?: string;
  executionTime: number;
}
