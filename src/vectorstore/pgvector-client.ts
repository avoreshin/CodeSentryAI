import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { logger } from '../monitoring/logger';

export interface CodeChunk {
  id: number;
  repository: string;
  workspace: string;
  filePath: string;
  chunkType: string;
  chunkContent: string;
  startLine: number;
  endLine: number;
  functionName?: string | null;
  className?: string | null;
  similarity?: number;
}

export class PgVectorClient {
  private pool: Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL;

    if (!connectionString) {
      logger.warn('DATABASE_URL is not set. PgVectorClient will not be able to connect to PostgreSQL.');
    }

    this.pool = new Pool({
      connectionString,
    });
  }

  async getClient(): Promise<PoolClient> {
    try {
      return await this.pool.connect();
    } catch (error) {
      logger.error('Failed to get PostgreSQL client', { error });
      throw error;
    }
  }

  async query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const client = await this.getClient();
    try {
      return await client.query<T>(text, params);
    } catch (error) {
      logger.error('PostgreSQL query error', { text, error });
      throw error;
    } finally {
      client.release();
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Finds the topK most similar code chunks to a given embedding vector.
   */
  async searchByEmbedding(
    embedding: number[],
    repository: string,
    workspace: string | undefined,
    topK: number,
    threshold: number,
  ): Promise<CodeChunk[]> {
    const vectorLiteral = `[${embedding.join(',')}]`;

    const baseWhere = workspace
      ? 'repository = $2 AND workspace = $3 AND embedding IS NOT NULL'
      : 'repository = $2 AND embedding IS NOT NULL';

    const similarityFilter = threshold > 0
      ? `AND 1 - (embedding <=> $1::vector) >= ${threshold}`
      : '';

    const params: unknown[] = workspace
      ? [vectorLiteral, repository, workspace]
      : [vectorLiteral, repository];

    const limitParam = `$${params.length + 1}`;
    params.push(topK);

    const sql = `
      SELECT
        id,
        repository,
        workspace,
        file_path       AS "filePath",
        chunk_type      AS "chunkType",
        chunk_content   AS "chunkContent",
        start_line      AS "startLine",
        end_line        AS "endLine",
        function_name   AS "functionName",
        class_name      AS "className",
        1 - (embedding <=> $1::vector) AS similarity
      FROM code_chunks
      WHERE ${baseWhere} ${similarityFilter}
      ORDER BY embedding <=> $1::vector
      LIMIT ${limitParam}
    `;

    const result = await this.query<CodeChunk>(sql, params);
    return result.rows;
  }
}

