import { z } from 'zod';
import { ToolDefinition } from '../../core/types';
import { BitbucketMCPClient } from '../../mcp/bitbucket-client';

const GetRepositoriesInputSchema = z.object({
  workspace: z.string(),
});

export const createGetRepositoriesTool = (bitbucketClient: BitbucketMCPClient): ToolDefinition => ({
  name: 'bitbucket_get_repositories',
  description: 'Получение списка репозиториев workspace',
  inputSchema: GetRepositoriesInputSchema,
  outputSchema: z.array(z.object({
    name: z.string(),
    full_name: z.string(),
    description: z.string().optional(),
  })),
  timeout: 10000,
  retryPolicy: {
    maxRetries: 3,
    backoff: 'exponential',
  },
  execute: async (params: Record<string, unknown>) => {
    const { workspace } = GetRepositoriesInputSchema.parse(params);

    const result = await bitbucketClient.callTool('bitbucket_get_repositories', {
      workspace,
    });

    if (Array.isArray(result)) {
      return result;
    }

    if (typeof result === 'object' && result !== null && 'values' in result) {
      return (result as { values: unknown[] }).values;
    }

    throw new Error('Unexpected response format from Bitbucket API');
  },
});
