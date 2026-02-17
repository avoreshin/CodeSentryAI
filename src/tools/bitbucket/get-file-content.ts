import { z } from 'zod';
import { ToolDefinition } from '../../core/types';
import { BitbucketMCPClient } from '../../mcp/bitbucket-client';

const GetFileContentInputSchema = z.object({
  repository: z.string(),
  workspace: z.string(),
  path: z.string(),
  ref: z.string().optional(),
});

export const createGetFileContentTool = (bitbucketClient: BitbucketMCPClient): ToolDefinition => ({
  name: 'bitbucket_get_file_content',
  description: 'Получение raw содержимого файла из Bitbucket',
  inputSchema: GetFileContentInputSchema,
  outputSchema: z.string(),
  timeout: 10000,
  retryPolicy: {
    maxRetries: 3,
    backoff: 'exponential',
  },
  execute: async (params: Record<string, unknown>) => {
    const { repository, workspace, path, ref } = GetFileContentInputSchema.parse(params);

    const result = await bitbucketClient.callTool('bitbucket_get_file_content', {
      repository,
      workspace,
      path,
      ref: ref || 'main',
    });

    if (typeof result === 'string') {
      return result;
    }

    if (typeof result === 'object' && result !== null && 'content' in result) {
      return (result as { content: string }).content;
    }

    throw new Error('Unexpected response format from Bitbucket API');
  },
});
