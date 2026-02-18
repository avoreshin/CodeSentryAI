import GigaChat from 'gigachat';
import { Agent } from 'node:https';
import { logger } from '../monitoring/logger';

export class EmbeddingsClient {
  private client: GigaChat | null = null;
  private readonly model: string;

  constructor() {
    this.model = process.env.GIGACHAT_EMBEDDINGS_MODEL || 'EmbeddingsGigaR';
    this.initialize();
  }

  private initialize(): void {
    const credentials = process.env.GIGACHAT_CREDENTIALS;
    const scope = process.env.GIGACHAT_SCOPE || 'GIGACHAT_API_PERS';

    if (!credentials) {
      logger.warn('GigaChat credentials not configured. Embeddings will be disabled.');
      return;
    }

    try {
      const httpsAgent = new Agent({
        rejectUnauthorized: process.env.NODE_ENV === 'production',
      });

      this.client = new GigaChat({
        credentials,
        scope,
        model: this.model,
        httpsAgent,
      });

      logger.info('EmbeddingsClient initialized', { model: this.model });
    } catch (error) {
      logger.error('Failed to initialize EmbeddingsClient', { error });
    }
  }

  get isAvailable(): boolean {
    return this.client !== null;
  }

  /**
   * Generates an embedding vector for the given text.
   * Returns null if the client is not initialized.
   */
  async embed(text: string): Promise<number[] | null> {
    if (!this.client) {
      return null;
    }

    try {
      const response = await (this.client as unknown as {
        embeddings: (params: { model: string; input: string[] }) => Promise<{
          data: Array<{ embedding: number[] }>;
        }>;
      }).embeddings({
        model: this.model,
        input: [text],
      });

      return response.data[0]?.embedding ?? null;
    } catch (error) {
      logger.error('Embeddings API error', { error });
      return null;
    }
  }

  /**
   * Generates embedding vectors for a batch of texts.
   */
  async embedBatch(texts: string[]): Promise<(number[] | null)[]> {
    if (!this.client || texts.length === 0) {
      return texts.map(() => null);
    }

    try {
      const response = await (this.client as unknown as {
        embeddings: (params: { model: string; input: string[] }) => Promise<{
          data: Array<{ embedding: number[] }>;
        }>;
      }).embeddings({
        model: this.model,
        input: texts,
      });

      return response.data.map(item => item.embedding ?? null);
    } catch (error) {
      logger.error('Embeddings batch API error', { error });
      return texts.map(() => null);
    }
  }
}
