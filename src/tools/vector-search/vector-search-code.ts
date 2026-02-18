import { z } from 'zod';
import { ToolDefinition } from '../../core/types';
import { PgVectorClient } from '../../vectorstore/pgvector-client';
import { EmbeddingsClient } from '../../llm/embeddings-client';
import { logger } from '../../monitoring/logger';

const VectorSearchInputSchema = z.object({
  query: z.string().min(1),
  repository: z.string().min(1),
  workspace: z.string().optional(),
  topK: z.number().min(1).max(100).default(5),
  threshold: z.number().min(0).max(1).default(0.5),
});

const VectorSearchOutputSchema = z.array(
  z.object({
    id: z.number(),
    repository: z.string(),
    workspace: z.string(),
    filePath: z.string(),
    chunkType: z.string(),
    chunkContent: z.string(),
    startLine: z.number(),
    endLine: z.number(),
    functionName: z.string().nullable().optional(),
    className: z.string().nullable().optional(),
    similarity: z.number().optional(),
  }),
);

export const createVectorSearchCodeTool = (
  pgClient: PgVectorClient,
  embeddingsClient: EmbeddingsClient,
): ToolDefinition => ({
  name: 'vector_search_code',
  description:
    'Семантический поиск похожего кода по embeddings в pgvector. Возвращает фрагменты кода, семантически близкие к запросу.',
  inputSchema: VectorSearchInputSchema,
  outputSchema: VectorSearchOutputSchema,
  timeout: 10000,
  retryPolicy: {
    maxRetries: 1,
  },
  execute: async (params: Record<string, unknown>) => {
    const input = VectorSearchInputSchema.parse(params);

    if (!embeddingsClient.isAvailable) {
      logger.warn('EmbeddingsClient not available, skipping vector search');
      return [];
    }

    const healthy = await pgClient.healthCheck();
    if (!healthy) {
      logger.warn('PostgreSQL unavailable, skipping vector search');
      return [];
    }

    const queryEmbedding = await embeddingsClient.embed(input.query);
    if (!queryEmbedding) {
      logger.warn('Failed to generate query embedding');
      return [];
    }

    const results = await pgClient.searchByEmbedding(
      queryEmbedding,
      input.repository,
      input.workspace,
      input.topK,
      input.threshold,
    );

    logger.debug('Vector search completed', {
      query: input.query,
      repository: input.repository,
      resultsCount: results.length,
    });

    return results;
  },
});
