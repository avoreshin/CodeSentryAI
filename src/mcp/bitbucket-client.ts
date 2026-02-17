import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { MCPTransport } from './mcp-transport';
import { logger } from '../monitoring/logger';

export class BitbucketMCPClient {
  private transport: MCPTransport;
  private client: Client | null = null;
  private initialized = false;

  constructor() {
    this.transport = new MCPTransport();
  }

  async initialize(): Promise<void> {
    if (this.initialized && this.client) {
      return;
    }

    const workspace = process.env.BITBUCKET_WORKSPACE;
    const username = process.env.BITBUCKET_USERNAME;
    const password = process.env.BITBUCKET_PASSWORD;
    const url = process.env.BITBUCKET_URL || 'https://api.bitbucket.org/2.0';

    if (!workspace || !username || !password) {
      throw new Error('Bitbucket credentials not configured. Set BITBUCKET_WORKSPACE, BITBUCKET_USERNAME, and BITBUCKET_PASSWORD');
    }

    try {
      this.client = await this.transport.connect({
        command: 'npx',
        args: ['-y', 'bitbucket-mcp@latest'],
        env: {
          BITBUCKET_URL: url,
          BITBUCKET_WORKSPACE: workspace,
          BITBUCKET_USERNAME: username,
          BITBUCKET_PASSWORD: password,
        },
      });

      this.initialized = true;
      logger.info('Bitbucket MCP client initialized');
    } catch (error) {
      logger.error('Failed to initialize Bitbucket MCP client', { error });
      throw error;
    }
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (!this.client) {
      await this.initialize();
    }

    if (!this.client) {
      throw new Error('MCP client not initialized');
    }

    try {
      const result = await this.client.callTool({
        name,
        arguments: args,
      });

      if (result.content && Array.isArray(result.content) && result.content.length > 0) {
        const content = result.content[0];
        if (content && typeof content === 'object' && 'type' in content && content.type === 'text' && 'text' in content) {
          try {
            return JSON.parse(content.text as string);
          } catch {
            return content.text;
          }
        }
      }

      return result;
    } catch (error) {
      logger.error('MCP tool call failed', { tool: name, error });
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    await this.transport.disconnect();
    this.initialized = false;
    this.client = null;
  }
}
