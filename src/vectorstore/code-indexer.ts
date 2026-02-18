import { PgVectorClient } from './pgvector-client';
import { EmbeddingsClient } from '../llm/embeddings-client';
import { logger } from '../monitoring/logger';

export interface IndexChunkInput {
  repository: string;
  workspace: string;
  filePath: string;
  chunkType: 'function' | 'class' | 'method' | 'block' | 'file';
  chunkContent: string;
  startLine: number;
  endLine: number;
  functionName?: string;
  className?: string;
}

export class CodeIndexer {
  constructor(
    private pgClient: PgVectorClient,
    private embeddingsClient: EmbeddingsClient,
  ) {}

  /**
   * Indexes a single code chunk: generates embedding and upserts into DB.
   * If embeddings are unavailable, stores chunk without embedding.
   */
  async indexChunk(chunk: IndexChunkInput): Promise<void> {
    const embedding = await this.embeddingsClient.embed(chunk.chunkContent);

    if (embedding) {
      await this.pgClient.query(
        `INSERT INTO code_chunks
           (repository, workspace, file_path, chunk_type, chunk_content,
            start_line, end_line, function_name, class_name, embedding, indexed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::vector, NOW())
         ON CONFLICT (repository, workspace, file_path, start_line, end_line)
         DO UPDATE SET
           chunk_content = EXCLUDED.chunk_content,
           chunk_type    = EXCLUDED.chunk_type,
           function_name = EXCLUDED.function_name,
           class_name    = EXCLUDED.class_name,
           embedding     = EXCLUDED.embedding,
           indexed_at    = NOW()`,
        [
          chunk.repository,
          chunk.workspace,
          chunk.filePath,
          chunk.chunkType,
          chunk.chunkContent,
          chunk.startLine,
          chunk.endLine,
          chunk.functionName ?? null,
          chunk.className ?? null,
          `[${embedding.join(',')}]`,
        ],
      );
    } else {
      await this.pgClient.query(
        `INSERT INTO code_chunks
           (repository, workspace, file_path, chunk_type, chunk_content,
            start_line, end_line, function_name, class_name, indexed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
         ON CONFLICT (repository, workspace, file_path, start_line, end_line)
         DO UPDATE SET
           chunk_content = EXCLUDED.chunk_content,
           chunk_type    = EXCLUDED.chunk_type,
           function_name = EXCLUDED.function_name,
           class_name    = EXCLUDED.class_name,
           indexed_at    = NOW()`,
        [
          chunk.repository,
          chunk.workspace,
          chunk.filePath,
          chunk.chunkType,
          chunk.chunkContent,
          chunk.startLine,
          chunk.endLine,
          chunk.functionName ?? null,
          chunk.className ?? null,
        ],
      );
    }

    logger.debug('Chunk indexed', {
      repository: chunk.repository,
      filePath: chunk.filePath,
      startLine: chunk.startLine,
      hasEmbedding: embedding !== null,
    });
  }

  /**
   * Batch index: splits a file's raw content into simple line-based chunks
   * and indexes each. For production, replace with AST-based chunking.
   */
  async indexFile(
    repository: string,
    workspace: string,
    filePath: string,
    fileContent: string,
    chunkSize = 50,
    overlap = 10,
  ): Promise<number> {
    const lines = fileContent.split('\n');
    const chunks: IndexChunkInput[] = [];

    for (let i = 0; i < lines.length; i += chunkSize - overlap) {
      const startLine = i + 1;
      const endLine = Math.min(i + chunkSize, lines.length);
      const chunkContent = lines.slice(i, endLine).join('\n').trim();

      if (chunkContent.length < 10) continue; // skip empty/tiny chunks

      chunks.push({
        repository,
        workspace,
        filePath,
        chunkType: 'block',
        chunkContent,
        startLine,
        endLine,
      });
    }

    // Batch embed all chunks at once, then insert
    const texts = chunks.map(c => c.chunkContent);
    const embeddings = await this.embeddingsClient.embedBatch(texts);

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const embedding = embeddings[i];

      if (embedding) {
        await this.pgClient.query(
          `INSERT INTO code_chunks
             (repository, workspace, file_path, chunk_type, chunk_content,
              start_line, end_line, embedding, indexed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::vector, NOW())
           ON CONFLICT (repository, workspace, file_path, start_line, end_line)
           DO UPDATE SET
             chunk_content = EXCLUDED.chunk_content,
             embedding     = EXCLUDED.embedding,
             indexed_at    = NOW()`,
          [
            chunk.repository,
            chunk.workspace,
            chunk.filePath,
            chunk.chunkType,
            chunk.chunkContent,
            chunk.startLine,
            chunk.endLine,
            `[${embedding.join(',')}]`,
          ],
        );
      }
    }

    logger.info('File indexed', {
      repository,
      filePath,
      totalChunks: chunks.length,
    });

    return chunks.length;
  }
}
