import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export interface MCPTransportConfig {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export class MCPTransport {
  private client: Client | null = null;
  private transport: StdioClientTransport | null = null;

  async connect(config: MCPTransportConfig): Promise<Client> {
    if (this.client) {
      return this.client;
    }

    this.transport = new StdioClientTransport({
      command: config.command,
      args: config.args,
      env: config.env,
    });

    this.client = new Client(
      {
        name: 'codesentry',
        version: '1.0.0',
      },
      {
        capabilities: {},
      }
    );

    await this.client.connect(this.transport);
    return this.client;
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = null;
    }
    if (this.transport) {
      this.transport = null;
    }
  }

  getClient(): Client | null {
    return this.client;
  }
}
