import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import { ToolRegistry } from './tools/tool-registry';
import { ToolExecutor } from './tools/tool-executor';
import { parseStackTraceTool } from './tools/analysis/parse-stack-trace';
import { ToolExecuteRequestSchema, ErrorAnalysisQuerySchema } from './core/validation';
import { OrchestratorAgent } from './agents/orchestrator-agent';
import { logger } from './monitoring/logger';
import { BitbucketMCPClient } from './mcp/bitbucket-client';
import { createGetFileContentTool } from './tools/bitbucket/get-file-content';
import { createGetRepositoriesTool } from './tools/bitbucket/get-repositories';
import { GigaChatClient } from './llm/gigachat-client';
import { createAnalyzeCodeTool } from './tools/llm/analyze-code';
import { PgVectorClient } from './vectorstore/pgvector-client';
import { SchemaManager } from './vectorstore/schema-manager';
import { CodeIndexer } from './vectorstore/code-indexer';
import { EmbeddingsClient } from './llm/embeddings-client';
import { createVectorSearchCodeTool } from './tools/vector-search/vector-search-code';
import { createIndexFileTool } from './tools/indexer/index-file';
import { createGetLocalFileTool } from './tools/local-fs/get-local-file';
import { createListLocalFilesTool } from './tools/local-fs/list-local-files';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Initialize tool system
const toolRegistry = new ToolRegistry();
const toolExecutor = new ToolExecutor(toolRegistry);

// Initialize Bitbucket MCP client (lazy initialization)
let bitbucketClient: BitbucketMCPClient | null = null;

const getBitbucketClient = async (): Promise<BitbucketMCPClient> => {
  if (!bitbucketClient) {
    bitbucketClient = new BitbucketMCPClient();
    try {
      await bitbucketClient.initialize();
    } catch (error) {
      logger.warn('Bitbucket MCP client initialization failed', { error });
      // Continue without Bitbucket tools if initialization fails
    }
  }
  return bitbucketClient;
};

// Register tools
toolRegistry.register(parseStackTraceTool);

// Local filesystem tools (always available, no external deps)
toolRegistry.register(createGetLocalFileTool());
toolRegistry.register(createListLocalFilesTool());

// Initialize LLM client and register LLM tools
const llmClient = new GigaChatClient();
try {
  toolRegistry.register(createAnalyzeCodeTool(llmClient));
  logger.info('LLM tools registered');
} catch (error) {
  logger.warn('Failed to register LLM tools', { error });
}

// Initialize pgvector + embeddings
const pgVectorClient = new PgVectorClient();
const embeddingsClient = new EmbeddingsClient();
const codeIndexer = new CodeIndexer(pgVectorClient, embeddingsClient);

// Run DB migrations and register vector tools
(async () => {
  try {
    const schemaManager = new SchemaManager(pgVectorClient);
    await schemaManager.runMigrations();
    logger.info('Database schema initialized');
  } catch (error) {
    logger.warn('DB schema initialization failed (DB may be unavailable)', { error });
  }

  try {
    toolRegistry.register(createVectorSearchCodeTool(pgVectorClient, embeddingsClient));
    toolRegistry.register(createIndexFileTool(codeIndexer));
    logger.info('Vector search and indexer tools registered');
  } catch (error) {
    logger.warn('Failed to register vector tools', { error });
  }
})();

// Register Bitbucket tools (async initialization)
(async () => {
  try {
    const client = await getBitbucketClient();
    toolRegistry.register(createGetFileContentTool(client));
    toolRegistry.register(createGetRepositoriesTool(client));
    logger.info('Bitbucket tools registered');
  } catch (error) {
    logger.warn('Failed to register Bitbucket tools', { error });
  }
})();

// Initialize agents
const orchestratorAgent = new OrchestratorAgent(toolExecutor);

// Health check endpoint
app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'codesentry',
    tools: toolRegistry.list(),
  });
});

// Root endpoint
app.get('/', (_req: Request, res: Response) => {
  res.json({
    name: 'CodeSentry',
    version: '1.0.0',
    status: 'running',
    availableTools: toolRegistry.list(),
  });
});

// Tool execution endpoint
app.post('/api/tools/execute', async (req: Request, res: Response) => {
  try {
    const { tool, params } = ToolExecuteRequestSchema.parse(req.body);
    
    const result = await toolExecutor.execute(tool, params);
    
    if (result.success) {
      res.json({
        success: true,
        data: result.data,
        executionTime: result.executionTime,
      });
    } else {
      res.status(400).json({
        success: false,
        error: result.error,
        executionTime: result.executionTime,
      });
    }
  } catch (error) {
    logger.error('Tool execution error', { error });
    res.status(400).json({
      success: false,
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

// Error analysis endpoint
app.post('/api/analyze', async (req: Request, res: Response) => {
  try {
    const query = ErrorAnalysisQuerySchema.parse(req.body);
    
    logger.info('Received analysis request', {
      errorMessage: query.errorMessage,
      repository: query.repository,
    });

    const result = await orchestratorAgent.processQuery(query);
    
    res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    logger.error('Analysis error', { error });
    res.status(400).json({
      success: false,
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

// Index local project — scan a local directory and index all files
app.post('/api/index/local', async (req: Request, res: Response) => {
  try {
    const {
      directory,
      repository = 'local',
      workspace = 'default',
      extensions,
      excludeDirs,
    } = req.body as {
      directory?: string;
      repository?: string;
      workspace?: string;
      extensions?: string[];
      excludeDirs?: string[];
    };

    // Step 1: list files
    const listResult = await toolExecutor.execute('local_list_files', {
      directory,
      extensions,
      excludeDirs,
    });

    if (!listResult.success || !listResult.data) {
      res.status(400).json({ success: false, error: listResult.error });
      return;
    }

    const files = listResult.data as Array<{
      filePath: string;
      relativePath: string;
      sizeKb: number;
    }>;

    // Step 2: index each file (skip large files >200 KB)
    let indexed = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (const file of files) {
      if (file.sizeKb > 200) { skipped++; continue; }

      try {
        const readResult = await toolExecutor.execute('local_get_file_content', {
          filePath: file.filePath,
        });

        if (readResult.success && readResult.data) {
          await toolExecutor.execute('index_file', {
            repository,
            workspace,
            filePath: file.relativePath,
            fileContent: readResult.data,
          });
          indexed++;
        }
      } catch (err) {
        errors.push(`${file.relativePath}: ${err instanceof Error ? err.message : String(err)}`);
        skipped++;
      }
    }

    res.json({
      success: true,
      data: {
        totalFiles: files.length,
        indexed,
        skipped,
        errors: errors.slice(0, 10),
      },
    });
  } catch (error) {
    logger.error('Index local project error', { error });
    res.status(400).json({
      success: false,
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

// Index file endpoint — manually trigger indexing of a file
app.post('/api/index/file', async (req: Request, res: Response) => {
  try {
    const result = await toolExecutor.execute('index_file', req.body);

    if (result.success) {
      res.json({ success: true, data: result.data, executionTime: result.executionTime });
    } else {
      res.status(400).json({ success: false, error: result.error });
    }
  } catch (error) {
    logger.error('Index file error', { error });
    res.status(400).json({
      success: false,
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 CodeSentry server running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🔧 Available tools: ${toolRegistry.list().join(', ')}`);
});
