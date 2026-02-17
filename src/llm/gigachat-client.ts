import GigaChat from 'gigachat';
import { Agent } from 'node:https';
import { LLMClient, LLMMessage, LLMResponse } from './llm-interface';
import { logger } from '../monitoring/logger';

export class GigaChatClient implements LLMClient {
  private client: GigaChat | null = null;

  constructor() {
    this.initialize();
  }

  private initialize(): void {
    const credentials = process.env.GIGACHAT_CREDENTIALS;
    const scope = process.env.GIGACHAT_SCOPE || 'GIGACHAT_API_PERS';
    const model = process.env.GIGACHAT_MODEL || 'GigaChat';
    const timeout = parseInt(process.env.GIGACHAT_TIMEOUT || '600', 10);

    if (!credentials) {
      logger.warn('GigaChat credentials not configured. LLM features will be disabled.');
      return;
    }

    try {
      const httpsAgent = new Agent({
        rejectUnauthorized: process.env.NODE_ENV === 'production',
      });

      this.client = new GigaChat({
        timeout,
        model,
        credentials,
        scope,
        httpsAgent,
      });

      logger.info('GigaChat client initialized');
    } catch (error) {
      logger.error('Failed to initialize GigaChat client', { error });
    }
  }

  async chat(messages: LLMMessage[]): Promise<LLMResponse> {
    if (!this.client) {
      throw new Error('GigaChat client not initialized. Set GIGACHAT_CREDENTIALS environment variable.');
    }

    try {
      const response = await this.client.chat({
        messages: messages.map(msg => ({
          role: msg.role,
          content: msg.content,
        })),
      });

      return {
        content: response.choices[0]?.message?.content || '',
        usage: response.usage ? {
          promptTokens: response.usage.prompt_tokens || 0,
          completionTokens: response.usage.completion_tokens || 0,
          totalTokens: response.usage.total_tokens || 0,
        } : undefined,
      };
    } catch (error) {
      logger.error('GigaChat API error', { error });
      throw error;
    }
  }

  async *chatStream(messages: LLMMessage[]): AsyncGenerator<string> {
    if (!this.client) {
      throw new Error('GigaChat client not initialized');
    }

    try {
      const stream = await this.client.chat({
        messages: messages.map(msg => ({
          role: msg.role,
          content: msg.content,
        })),
        stream: true,
      }) as unknown as AsyncIterable<{ choices?: Array<{ delta?: { content?: string } }> }>;

      for await (const chunk of stream) {
        if (chunk.choices?.[0]?.delta?.content) {
          yield chunk.choices[0].delta.content;
        }
      }
    } catch (error) {
      logger.error('GigaChat streaming error', { error });
      throw error;
    }
  }
}
