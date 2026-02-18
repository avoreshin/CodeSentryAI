import { z } from 'zod';
import { ToolDefinition } from '../../core/types';
import { CodeIndexer } from '../../vectorstore/code-indexer';

const IndexFileInputSchema = z.object({
  repository: z.string().min(1),
  workspace: z.string().default('default'),
  filePath: z.string().min(1),
  fileContent: z.string().min(1),
  chunkSize: z.number().min(10).max(500).default(50),
  overlap: z.number().min(0).max(100).default(10),
});

const IndexFileOutputSchema = z.object({
  success: z.boolean(),
  chunksIndexed: z.number(),
  repository: z.string(),
  filePath: z.string(),
});

export const createIndexFileTool = (indexer: CodeIndexer): ToolDefinition => ({
  name: 'index_file',
  description:
    'Индексирует файл с кодом в векторную базу данных. Разбивает файл на чанки и генерирует embeddings через GigaChat.',
  inputSchema: IndexFileInputSchema,
  outputSchema: IndexFileOutputSchema,
  timeout: 60000,
  retryPolicy: {
    maxRetries: 0,
  },
  execute: async (params: Record<string, unknown>) => {
    const input = IndexFileInputSchema.parse(params);

    const chunksIndexed = await indexer.indexFile(
      input.repository,
      input.workspace,
      input.filePath,
      input.fileContent,
      input.chunkSize,
      input.overlap,
    );

    return {
      success: true,
      chunksIndexed,
      repository: input.repository,
      filePath: input.filePath,
    };
  },
});
