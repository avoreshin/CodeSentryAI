import * as fs from 'fs';
import * as path from 'path';
import { PgVectorClient } from './pgvector-client';
import { logger } from '../monitoring/logger';

export class SchemaManager {
  constructor(private pgClient: PgVectorClient) {}

  async runMigrations(): Promise<void> {
    const migrationsDir = path.join(__dirname, 'migrations');

    if (!fs.existsSync(migrationsDir)) {
      logger.warn('Migrations directory not found, skipping schema setup', { migrationsDir });
      return;
    }

    const files = fs
      .readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const filePath = path.join(migrationsDir, file);
      const sql = fs.readFileSync(filePath, 'utf-8');

      try {
        await this.pgClient.query(sql);
        logger.info(`Migration applied: ${file}`);
      } catch (error) {
        logger.error(`Failed to apply migration: ${file}`, { error });
        throw error;
      }
    }
  }
}
