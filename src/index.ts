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

// Initialize LLM client and register LLM tools
const llmClient = new GigaChatClient();
try {
  toolRegistry.register(createAnalyzeCodeTool(llmClient));
  logger.info('LLM tools registered');
} catch (error) {
  logger.warn('Failed to register LLM tools', { error });
}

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

app.listen(PORT, () => {
  console.log(`🚀 CodeSentry server running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🔧 Available tools: ${toolRegistry.list().join(', ')}`);
});
