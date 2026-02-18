import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ChildProcess, spawn } from 'child_process';
import { setTimeout as sleep } from 'timers/promises';

const BASE_URL = 'http://localhost:3001';

let server: ChildProcess;

beforeAll(async () => {
  server = spawn('node', ['dist/index.js'], {
    env: { ...process.env, PORT: '3001', NODE_ENV: 'test', LOG_LEVEL: 'error' },
    cwd: process.cwd(),
    stdio: 'pipe',
  });
  // Give server time to start
  await sleep(2000);
});

afterAll(() => {
  server.kill();
});

// ─── Health ──────────────────────────────────────────────────────────────────

describe('GET /health', () => {
  it('returns status ok with all tools listed', async () => {
    const res = await fetch(`${BASE_URL}/health`);
    expect(res.status).toBe(200);

    const body = await res.json() as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.service).toBe('codesentry');
    expect(Array.isArray(body.tools)).toBe(true);

    const tools = body.tools as string[];
    expect(tools).toContain('parse_stack_trace');
    expect(tools).toContain('llm_analyze_code');
    expect(tools).toContain('vector_search_code');
    expect(tools).toContain('index_file');
  });
});

describe('GET /', () => {
  it('returns service info', async () => {
    const res = await fetch(`${BASE_URL}/`);
    expect(res.status).toBe(200);

    const body = await res.json() as Record<string, unknown>;
    expect(body.name).toBe('CodeSentry');
    expect(body.version).toBe('1.0.0');
    expect(body.status).toBe('running');
  });
});

// ─── parse_stack_trace tool ───────────────────────────────────────────────────

describe('POST /api/tools/execute — parse_stack_trace', () => {
  it('parses a TypeScript stack trace correctly', async () => {
    const res = await fetch(`${BASE_URL}/api/tools/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tool: 'parse_stack_trace',
        params: {
          stackTrace: [
            "TypeError: Cannot read property 'id' of undefined",
            '    at getUserById (/app/src/services/user.service.ts:42:18)',
            '    at async UserController.getUser (/app/src/controllers/user.controller.ts:15:22)',
          ].join('\n'),
          errorMessage: "TypeError: Cannot read property 'id' of undefined",
        },
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.success).toBe(true);

    const data = body.data as Record<string, unknown>;
    expect(data.errorType).toBe('null_pointer_exception');
    expect(data.severity).toBe('high');
    expect((data.files as string[]).length).toBeGreaterThan(0);
    expect((data.lineNumbers as number[])).toContain(42);
    expect((data.functions as string[])).toContain('getUserById');
  });

  it('handles NullPointerException Java stack trace', async () => {
    const res = await fetch(`${BASE_URL}/api/tools/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tool: 'parse_stack_trace',
        params: {
          stackTrace: [
            'java.lang.NullPointerException',
            '    at com.example.UserService.getUser(UserService.java:88)',
            '    at com.example.UserController.handleRequest(UserController.java:34)',
          ].join('\n'),
          errorMessage: 'java.lang.NullPointerException',
        },
      }),
    });

    const body = await res.json() as Record<string, unknown>;
    expect(body.success).toBe(true);
    const data = body.data as Record<string, unknown>;
    expect(data.errorType).toBe('null_pointer_exception');
    expect((data.lineNumbers as number[])).toContain(88);
  });

  it('returns validation error for missing params', async () => {
    const res = await fetch(`${BASE_URL}/api/tools/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: 'parse_stack_trace', params: {} }),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as Record<string, unknown>;
    expect(body.success).toBe(false);
  });

  it('returns error for unknown tool name', async () => {
    const res = await fetch(`${BASE_URL}/api/tools/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: 'nonexistent_tool', params: {} }),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as Record<string, unknown>;
    expect(body.success).toBe(false);
  });
});

// ─── /api/analyze ─────────────────────────────────────────────────────────────

describe('POST /api/analyze', () => {
  it('returns full analysis result with parsed data and solution report', async () => {
    const res = await fetch(`${BASE_URL}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        errorMessage: "TypeError: Cannot read property 'id' of undefined",
        stackTrace: [
          "TypeError: Cannot read property 'id' of undefined",
          '    at getUserById (/app/src/services/user.service.ts:42:18)',
          '    at async UserController.getUser (/app/src/controllers/user.controller.ts:15:22)',
        ].join('\n'),
        timestamp: new Date().toISOString(),
        environment: 'production',
        appVersion: '1.0.0',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.success).toBe(true);

    const data = body.data as Record<string, unknown>;
    expect(data.parsedData).toBeDefined();
    expect(data.timestamp).toBeDefined();

    const parsedData = data.parsedData as Record<string, unknown>;
    expect(parsedData.errorType).toBe('null_pointer_exception');
    expect(parsedData.severity).toBe('high');
  });

  it('works without stackTrace (minimal request)', async () => {
    const res = await fetch(`${BASE_URL}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        errorMessage: 'Something went wrong',
        timestamp: new Date().toISOString(),
        environment: 'staging',
        appVersion: '2.0.0',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.success).toBe(true);
  });

  it('returns 400 for missing required fields', async () => {
    const res = await fetch(`${BASE_URL}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ errorMessage: 'oops' }),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as Record<string, unknown>;
    expect(body.success).toBe(false);
  });
});

// ─── vector_search_code — graceful degradation without DB ─────────────────────

describe('POST /api/tools/execute — vector_search_code (no DB)', () => {
  it('returns empty array when DB is unavailable (graceful degradation)', async () => {
    const res = await fetch(`${BASE_URL}/api/tools/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tool: 'vector_search_code',
        params: {
          query: 'null pointer exception user service',
          repository: 'my-repo',
          topK: 5,
        },
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });
});
