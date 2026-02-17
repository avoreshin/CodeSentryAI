import { ToolExecutionResult } from '../core/types';
import { ToolRegistry } from './tool-registry';

export class ToolExecutor {
  constructor(private registry: ToolRegistry) {}

  async execute(
    toolName: string,
    params: Record<string, unknown>
  ): Promise<ToolExecutionResult> {
    const startTime = Date.now();
    
    const tool = this.registry.get(toolName);
    if (!tool) {
      return {
        success: false,
        error: `Tool ${toolName} not found`,
        executionTime: Date.now() - startTime,
      };
    }

    try {
      // Validate input if schema is provided
      // For now, we'll trust the tool to validate internally
      
      const timeout = tool.timeout || 30000; // Default 30s timeout
      const result = await Promise.race([
        tool.execute(params),
        this.createTimeoutPromise(timeout),
      ]);

      return {
        success: true,
        data: result,
        executionTime: Date.now() - startTime,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        executionTime: Date.now() - startTime,
      };
    }
  }

  private createTimeoutPromise(timeout: number): Promise<never> {
    return new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Tool execution timeout after ${timeout}ms`));
      }, timeout);
    });
  }
}
