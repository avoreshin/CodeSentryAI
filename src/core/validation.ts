import { z } from 'zod';

// Validation schemas for error analysis
export const ErrorAnalysisQuerySchema = z.object({
  errorMessage: z.string().min(1).max(10000),
  stackTrace: z.string().max(50000).optional(),
  timestamp: z.string().datetime(),
  environment: z.enum(['production', 'staging', 'development']),
  appVersion: z.string(),
  repository: z.string().optional(),
  workspace: z.string().optional(),
});

export const ParsedLogDataSchema = z.object({
  errorType: z.string(),
  files: z.array(z.string()),
  lineNumbers: z.array(z.number()),
  functions: z.array(z.string()),
  severity: z.enum(['critical', 'high', 'medium', 'low']),
});

// Tool execution request schema
export const ToolExecuteRequestSchema = z.object({
  tool: z.string(),
  params: z.record(z.unknown()),
});
