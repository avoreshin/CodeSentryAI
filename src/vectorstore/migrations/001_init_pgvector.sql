-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Code chunks table for semantic search
CREATE TABLE IF NOT EXISTS code_chunks (
  id           SERIAL PRIMARY KEY,
  repository   TEXT NOT NULL,
  workspace    TEXT NOT NULL DEFAULT 'default',
  file_path    TEXT NOT NULL,
  chunk_type   TEXT NOT NULL,           -- 'function', 'class', 'method', 'block', 'file'
  chunk_content TEXT NOT NULL,
  start_line   INTEGER NOT NULL,
  end_line     INTEGER NOT NULL,
  function_name TEXT,
  class_name   TEXT,
  embedding    vector(1024),            -- GigaChat Embeddings dimension
  indexed_at   TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (repository, workspace, file_path, start_line, end_line)
);

-- HNSW index for fast approximate nearest neighbour search
CREATE INDEX IF NOT EXISTS code_chunks_embedding_hnsw_idx
  ON code_chunks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Index for filtering by repository
CREATE INDEX IF NOT EXISTS code_chunks_repo_idx
  ON code_chunks (repository, workspace);
