import { z } from 'zod';
import * as fs from 'fs';
import * as path from 'path';
import { ToolDefinition } from '../../core/types';
import { logger } from '../../monitoring/logger';

const GetLocalFileInputSchema = z.object({
  filePath: z.string().min(1),
  baseDir: z.string().optional(),
  maxSizeKb: z.number().default(500),
});

export const createGetLocalFileTool = (): ToolDefinition => ({
  name: 'local_get_file_content',
  description: 'Читает содержимое локального файла. Используется вместо Bitbucket при локальной разработке.',
  inputSchema: GetLocalFileInputSchema,
  outputSchema: z.string(),
  timeout: 5000,
  execute: async (params: Record<string, unknown>) => {
    const input = GetLocalFileInputSchema.parse(params);

    const baseDir = input.baseDir ?? process.env.LOCAL_PROJECT_DIR ?? process.cwd();
    const fullPath = path.isAbsolute(input.filePath)
      ? input.filePath
      : path.join(baseDir, input.filePath);

    // Safety: stay within baseDir
    const resolved = path.resolve(fullPath);
    const resolvedBase = path.resolve(baseDir);
    if (!resolved.startsWith(resolvedBase)) {
      throw new Error(`Access denied: path is outside baseDir (${resolvedBase})`);
    }

    if (!fs.existsSync(resolved)) {
      throw new Error(`File not found: ${resolved}`);
    }

    const stat = fs.statSync(resolved);
    const maxBytes = input.maxSizeKb * 1024;
    if (stat.size > maxBytes) {
      throw new Error(`File too large: ${Math.round(stat.size / 1024)} KB > ${input.maxSizeKb} KB limit`);
    }

    const content = fs.readFileSync(resolved, 'utf-8');
    logger.debug('local_get_file_content: read file', { resolved, size: stat.size });
    return content;
  },
});
