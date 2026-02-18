import { z } from 'zod';
import * as fs from 'fs';
import * as path from 'path';
import { ToolDefinition } from '../../core/types';

const ListLocalFilesInputSchema = z.object({
  directory: z.string().optional(),
  extensions: z.array(z.string()).default(['.ts', '.js', '.py', '.java', '.go', '.rs']),
  maxDepth: z.number().min(1).max(10).default(5),
  excludeDirs: z.array(z.string()).default(['node_modules', 'dist', '.git', '__pycache__', 'build', 'target']),
});

const ListLocalFilesOutputSchema = z.array(
  z.object({
    filePath: z.string(),
    relativePath: z.string(),
    sizeKb: z.number(),
    extension: z.string(),
  }),
);

function walkDir(
  dir: string,
  baseDir: string,
  extensions: string[],
  excludeDirs: string[],
  maxDepth: number,
  depth = 0,
): Array<{ filePath: string; relativePath: string; sizeKb: number; extension: string }> {
  if (depth > maxDepth) return [];

  const results: Array<{ filePath: string; relativePath: string; sizeKb: number; extension: string }> = [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (!excludeDirs.includes(entry.name)) {
        results.push(...walkDir(fullPath, baseDir, extensions, excludeDirs, maxDepth, depth + 1));
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (extensions.includes(ext)) {
        const stat = fs.statSync(fullPath);
        results.push({
          filePath: fullPath,
          relativePath: path.relative(baseDir, fullPath),
          sizeKb: Math.round(stat.size / 1024 * 10) / 10,
          extension: ext,
        });
      }
    }
  }

  return results;
}

export const createListLocalFilesTool = (): ToolDefinition => ({
  name: 'local_list_files',
  description: 'Рекурсивно перечисляет файлы с кодом в локальной директории. Используется вместо Bitbucket при локальной разработке.',
  inputSchema: ListLocalFilesInputSchema,
  outputSchema: ListLocalFilesOutputSchema,
  timeout: 10000,
  execute: async (params: Record<string, unknown>) => {
    const input = ListLocalFilesInputSchema.parse(params);

    const baseDir = input.directory ?? process.env.LOCAL_PROJECT_DIR ?? process.cwd();
    const resolved = path.resolve(baseDir);

    if (!fs.existsSync(resolved)) {
      throw new Error(`Directory not found: ${resolved}`);
    }

    return walkDir(resolved, resolved, input.extensions, input.excludeDirs, input.maxDepth);
  },
});
