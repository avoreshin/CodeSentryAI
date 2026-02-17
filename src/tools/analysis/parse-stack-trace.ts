import { z } from 'zod';
import { ToolDefinition } from '../../core/types';
import { ParsedLogDataSchema } from '../../core/validation';

const ParseStackTraceInputSchema = z.object({
  stackTrace: z.string(),
  errorMessage: z.string(),
});

export const parseStackTraceTool: ToolDefinition = {
  name: 'parse_stack_trace',
  description: 'Парсинг stack trace из лога ошибки и извлечение структурированной информации',
  inputSchema: ParseStackTraceInputSchema,
  outputSchema: ParsedLogDataSchema,
  timeout: 2000,
  retryPolicy: {
    maxRetries: 1,
  },
  execute: async (params: Record<string, unknown>) => {
    const { stackTrace, errorMessage } = ParseStackTraceInputSchema.parse(params);

    // Extract files and line numbers from stack trace
    const filePattern = /at\s+\w+.*?\(([^:]+):(\d+):(\d+)\)/g;
    const functionPattern = /at\s+(\w+\.?\w*)\s*\(/g;
    
    const files: string[] = [];
    const lineNumbers: number[] = [];
    const functions: string[] = [];
    
    let match;
    while ((match = filePattern.exec(stackTrace)) !== null) {
      files.push(match[1]);
      lineNumbers.push(parseInt(match[2], 10));
    }
    
    while ((match = functionPattern.exec(stackTrace)) !== null) {
      functions.push(match[1]);
    }

    // Determine error type from error message
    let errorType = 'runtime_error';
    if (errorMessage.includes('Cannot read property') || errorMessage.includes('undefined')) {
      errorType = 'null_pointer_exception';
    } else if (errorMessage.includes('TypeError')) {
      errorType = 'type_error';
    } else if (errorMessage.includes('ReferenceError')) {
      errorType = 'reference_error';
    }

    // Determine severity
    let severity: 'critical' | 'high' | 'medium' | 'low' = 'medium';
    if (errorType === 'null_pointer_exception' || errorType === 'reference_error') {
      severity = 'high';
    }
    if (errorMessage.toLowerCase().includes('critical') || errorMessage.toLowerCase().includes('fatal')) {
      severity = 'critical';
    }

    const result = {
      errorType,
      files: [...new Set(files)], // Remove duplicates
      lineNumbers: [...new Set(lineNumbers)],
      functions: [...new Set(functions)],
      severity,
    };

    return ParsedLogDataSchema.parse(result);
  },
};
