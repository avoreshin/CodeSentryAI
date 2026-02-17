// Simple in-memory cache for LLM responses
// Will be replaced with Redis in Stage 8

interface CacheEntry {
  value: unknown;
  timestamp: number;
  ttl: number;
}

export class LLMCache {
  private cache: Map<string, CacheEntry> = new Map();
  private readonly defaultTTL = 3600000; // 1 hour in milliseconds

  generateKey(messages: Array<{ role: string; content: string }>): string {
    const key = JSON.stringify(messages);
    // Simple hash function
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      const char = key.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return `llm:${hash}`;
  }

  get(key: string): unknown | null {
    const entry = this.cache.get(key);
    if (!entry) {
      return null;
    }

    const now = Date.now();
    if (now - entry.timestamp > entry.ttl) {
      this.cache.delete(key);
      return null;
    }

    return entry.value;
  }

  set(key: string, value: unknown, ttl?: number): void {
    this.cache.set(key, {
      value,
      timestamp: Date.now(),
      ttl: ttl || this.defaultTTL,
    });
  }

  clear(): void {
    this.cache.clear();
  }

  size(): number {
    return this.cache.size;
  }
}
