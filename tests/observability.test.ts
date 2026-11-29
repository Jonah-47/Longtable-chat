import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createMonitoredSqlClient, monitorDbAsync } from '../src/dbMonitor.js';
import { MemoryRateLimiter } from '../src/guardrails.js';
import {
  handleChat,
  handleHealth,
  withHttpTraceSync,
} from '../src/httpHandlers.js';
import {
  emitObservabilityLog,
  runWithTraceContext,
  type ObservabilityLogEntry,
} from '../src/observability.js';
import { assertResolvedHostIsSafe, generateWithProvider } from '../src/providers.js';
import { buildRequestHeaders } from '../web/src/lib/api.js';
import {
  clearAllClientLogs,
  exportClientLogsNdjson,
  monitorIndexedDbOp,
  recordClientLog,
  setActiveClientRequestId,
} from '../web/src/lib/telemetry.js';

function createTempLogDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'longtable-obs-test-'));
}

function readAllNdjson(dir: string, prefix: 'http' | 'db' | 'error'): ObservabilityLogEntry[] {
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.ndjson'))
    .sort();
  const entries: ObservabilityLogEntry[] = [];
  for (const file of files) {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8').trim();
    if (!raw) continue;
    for (const line of raw.split('\n')) {
      if (line.trim()) entries.push(JSON.parse(line) as ObservabilityLogEntry);
    }
  }
  return entries;
}

function createMockReq(options: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}): http.IncomingMessage & { body?: unknown } {
  const emitter = new EventEmitter() as http.IncomingMessage & { body?: unknown };
  emitter.method = options.method;
  emitter.url = options.url;
  emitter.headers = options.headers ?? {};
  emitter.body = options.body;
  emitter.socket = { remoteAddress: '203.0.113.42' } as http.IncomingMessage['socket'];
  return emitter;
}

function createMockRes() {
  const emitter = new EventEmitter() as http.ServerResponse & {
    _status: number;
    _headers: Record<string, string>;
    _chunks: string[];
    writableEnded: boolean;
    headersSent: boolean;
  };
  emitter._status = 200;
  emitter._headers = {};
  emitter._chunks = [];
  emitter.writableEnded = false;
  emitter.headersSent = false;
  emitter.setHeader = ((k: string, v: string | number | readonly string[]) => {
    emitter._headers[k.toLowerCase()] = String(v);
    return emitter;
  }) as http.ServerResponse['setHeader'];
  emitter.writeHead = ((status: number, headers?: Record<string, string>) => {
    emitter._status = status;
    emitter.statusCode = status;
    emitter.headersSent = true;
    if (headers) {
      for (const [k, v] of Object.entries(headers)) {
        emitter._headers[k.toLowerCase()] = String(v);
      }
    }
    return emitter;
  }) as unknown as http.ServerResponse['writeHead'];
  emitter.write = ((chunk: string | Buffer) => {
    emitter._chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
    return true;
  }) as http.ServerResponse['write'];
  emitter.end = ((chunk?: string | Buffer) => {
    if (chunk) emitter._chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
    emitter.writableEnded = true;
    emitter.emit('finish');
    return emitter;
  }) as http.ServerResponse['end'];
  return emitter;
}

async function withTempLogs<T>(fn: (logDir: string) => Promise<T>): Promise<T> {
  const logDir = createTempLogDir();
  const prevDir = process.env.LONGTABLE_LOG_DIR;
  const prevFile = process.env.LONGTABLE_LOG_FILE;
  const prevStdout = process.env.LONGTABLE_LOG_STDOUT;
  process.env.LONGTABLE_LOG_DIR = logDir;
  process.env.LONGTABLE_LOG_FILE = '1';
  process.env.LONGTABLE_LOG_STDOUT = '0';
  try {
    return await fn(logDir);
  } finally {
    if (prevDir === undefined) delete process.env.LONGTABLE_LOG_DIR;
    else process.env.LONGTABLE_LOG_DIR = prevDir;
    if (prevFile === undefined) delete process.env.LONGTABLE_LOG_FILE;
    else process.env.LONGTABLE_LOG_FILE = prevFile;
    if (prevStdout === undefined) delete process.env.LONGTABLE_LOG_STDOUT;
    else process.env.LONGTABLE_LOG_STDOUT = prevStdout;
    fs.rmSync(logDir, { recursive: true, force: true });
  }
}

test('HTTP全链路埋点：透传 X-Request-Id、记录耗时/节点、拦截 4xx/5xx 并落盘脱敏', async () => {
  await withTempLogs(async (logDir) => {
    const prevPasscode = process.env.ACCESS_PASSWORD;
    process.env.ACCESS_PASSWORD = 'super-secret-passcode-99';

    try {
      // 1. 正常 GET /api/health
      const reqOk = createMockReq({
        method: 'GET',
        url: '/api/health',
        headers: { 'x-request-id': 'trace_health_001' },
      });
      const resOk = createMockRes();
      handleHealth(reqOk, resOk);
      assert.equal(resOk._status, 200);
      assert.equal(resOk._headers['x-request-id'], 'trace_health_001');

      // 2. 405 Method Not Allowed
      const req405 = createMockReq({
        method: 'POST',
        url: '/api/health',
        headers: { 'x-request-id': 'trace_405_002' },
      });
      const res405 = createMockRes();
      handleHealth(req405, res405);
      assert.equal(res405._status, 405);

      // 3. 401 Passcode Denied + 429 Rate Limited on /api/chat
      const limiter = new MemoryRateLimiter();
      const prevMax = process.env.RATE_LIMIT_MAX;
      process.env.RATE_LIMIT_MAX = '1';

      const req401 = createMockReq({
        method: 'POST',
        url: '/api/chat',
        headers: {
          'x-request-id': 'trace_401_003',
          'x-access-passcode': 'wrong-passcode-secret',
          'x-provider-api-key': 'sk-live1234567890abcdef1234',
        },
        body: { message: '你好', provider: 'demo' },
      });
      const res401 = createMockRes();
      await handleChat(req401, res401, { rateLimiter: limiter, demoDelayMs: 0 });
      assert.equal(res401._status, 401);

      const req429 = createMockReq({
        method: 'POST',
        url: '/api/chat',
        headers: {
          'x-request-id': 'trace_429_004',
          'x-access-passcode': 'super-secret-passcode-99',
        },
        body: { message: '第二次触发限流', provider: 'demo' },
      });
      const res429 = createMockRes();
      await handleChat(req429, res429, { rateLimiter: limiter, demoDelayMs: 0 });
      assert.equal(res429._status, 429);

      if (prevMax === undefined) delete process.env.RATE_LIMIT_MAX;
      else process.env.RATE_LIMIT_MAX = prevMax;

      // 4. 500 Unexpected Server Error capture
      const req500 = createMockReq({
        method: 'GET',
        url: '/api/boom',
        headers: { 'x-request-id': 'trace_500_005' },
      });
      const res500 = createMockRes();
      withHttpTraceSync(req500, res500, '/api/boom', () => {
        throw new Error('Synthetic crash with AIzaSySecretKey1234567890123456');
      });
      assert.equal(res500._status, 500);

      // Verify NDJSON disk logs
      const httpLogs = readAllNdjson(logDir, 'http');
      const dbLogs = readAllNdjson(logDir, 'db');
      const errorLogs = readAllNdjson(logDir, 'error');

      const healthLog = httpLogs.find((l) => l.requestId === 'trace_health_001');
      assert.ok(healthLog);
      assert.equal(healthLog.status, 200);
      assert.equal(typeof healthLog.durationMs, 'number');
      assert.ok(healthLog.nodes?.includes('http.entry'));
      assert.ok(healthLog.nodes?.includes('handler.health'));

      assert.ok(errorLogs.some((l) => l.requestId === 'trace_405_002' && l.status === 405));
      assert.ok(
        errorLogs.some(
          (l) => l.requestId === 'trace_401_003' && l.status === 401 && l.errorCode === 'PASSCODE_REQUIRED',
        ),
      );
      assert.ok(
        errorLogs.some(
          (l) => l.requestId === 'trace_429_004' && l.status === 429 && l.errorCode === 'RATE_LIMITED',
        ),
      );
      const err500 = errorLogs.find((l) => l.requestId === 'trace_500_005' && l.status === 500);
      assert.ok(err500);
      assert.equal(err500.level, 'error');
      assert.ok(err500.errorMessage?.includes('[REDACTED]'));

      // Verify rate_limits DB monitor linked to exact HTTP requestId
      assert.ok(
        dbLogs.some(
          (l) =>
            l.requestId === 'trace_401_003' &&
            l.meta?.table === 'rate_limits' &&
            l.meta?.operation === 'UPDATE',
        ),
      );

      // Verify NO secrets leaked into ANY log file
      for (const file of fs.readdirSync(logDir)) {
        const content = fs.readFileSync(path.join(logDir, file), 'utf8');
        assert.ok(!content.includes('super-secret-passcode-99'), `Passcode leaked in ${file}`);
        assert.ok(!content.includes('sk-live1234567890abcdef1234'), `API key leaked in ${file}`);
        assert.ok(!content.includes('AIzaSySecretKey1234567890123456'), `Inline key leaked in ${file}`);
      }
    } finally {
      if (prevPasscode === undefined) delete process.env.ACCESS_PASSWORD;
      else process.env.ACCESS_PASSWORD = prevPasscode;
    }
  });
});

test('外部模型调用埋点：覆盖 Gemini 503 重试降级、超时、OpenAI SSE 首字延迟与 SSRF 拦截', async () => {
  await withTempLogs(async (logDir) => {
    // 1. Gemini 503 overload -> automatic fallback retry on same requestId
    let callIndex = 0;
    const mockGeminiClient = {
      interactions: {
        create: async (params: Record<string, unknown>) => {
          callIndex += 1;
          if (callIndex === 1) {
            throw new Error('HTTP 503 UNAVAILABLE: model overloaded');
          }
          assert.equal(params.model, 'gemini-3.5-flash-lite');
          return (async function* () {
            yield { event_type: 'content.delta', delta: { type: 'text', text: '重试成功。' } };
            yield { event_type: 'interaction.completed' };
          })();
        },
      },
    };

    const reply = await runWithTraceContext(
      {
        requestId: 'trace_gemini_retry_01',
        method: 'POST',
        path: '/api/chat',
        route: '/api/chat',
        startedAt: performance.now(),
        nodes: ['http.entry'],
      },
      async () =>
        generateWithProvider({
          config: { provider: 'gemini', model: 'gemini-4-hydrogen' },
          systemPrompt: 'sys',
          userPrompt: 'usr',
          timeoutMs: 10_000,
          geminiClient: mockGeminiClient,
        }),
    );

    assert.equal(reply, '重试成功。');

    // 2. OpenAI SSE firstTokenMs + 502 upstream error
    await runWithTraceContext(
      {
        requestId: 'trace_openai_502_02',
        method: 'POST',
        path: '/api/chat',
        route: '/api/chat',
        startedAt: performance.now(),
        nodes: ['http.entry'],
      },
      async () => {
        await assert.rejects(
          () =>
            generateWithProvider({
              config: {
                provider: 'openai',
                baseUrl: 'https://api.example.com/v1',
                model: 'gpt-4o-mini',
                apiKey: 'sk-test9999999999999999',
              },
              systemPrompt: 'sys',
              userPrompt: 'usr',
              dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
              fetchImpl: async () => new Response('Bad Gateway', { status: 502 }),
            }),
          /HTTP 502/,
        );
      },
    );

    // 3. SSRF DNS block trace
    await runWithTraceContext(
      {
        requestId: 'trace_ssrf_03',
        method: 'POST',
        path: '/api/chat',
        route: '/api/chat',
        startedAt: performance.now(),
        nodes: ['http.entry'],
      },
      async () => {
        await assert.rejects(
          () =>
            assertResolvedHostIsSafe('https://evil.example.com/v1', {
              publicMode: true,
              dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
            }),
          /内网或保留地址/,
        );
      },
    );

    const httpLogs = readAllNdjson(logDir, 'http');
    const errorLogs = readAllNdjson(logDir, 'error');

    const geminiRetry = httpLogs.find(
      (l) => l.requestId === 'trace_gemini_retry_01' && l.event === 'external.call.retry',
    );
    const geminiDone = httpLogs.find(
      (l) => l.requestId === 'trace_gemini_retry_01' && l.event === 'external.call.complete',
    );
    assert.ok(geminiRetry, 'Expected external.call.retry event');
    assert.equal(geminiRetry.attempt, 2);
    assert.ok(geminiDone, 'Expected external.call.complete event');
    assert.equal(geminiDone.attempt, 2);
    assert.equal(typeof geminiDone.firstTokenMs, 'number');

    assert.ok(
      errorLogs.some(
        (l) =>
          l.requestId === 'trace_openai_502_02' &&
          l.event === 'external.call.http_error' &&
          l.status === 502,
      ),
    );
    assert.ok(
      errorLogs.some(
        (l) =>
          l.requestId === 'trace_ssrf_03' &&
          l.event === 'external.dns.ssrf_blocked' &&
          l.errorCode === 'SSRF_BLOCKED',
      ),
    );
  });
});

test('数据库操作监控：记录 CRUD、标记慢查询 SQL 与脱敏参数、覆盖超时重试并关联业务请求', async () => {
  await withTempLogs(async (logDir) => {
    const prevSlow = process.env.DB_SLOW_QUERY_MS;
    process.env.DB_SLOW_QUERY_MS = '20';

    try {
      const rawQuery = async (sql: string, params?: unknown[]) => {
        if (sql.includes('/* slow */')) {
          await new Promise((r) => setTimeout(r, 35));
        }
        return { rows: [{ sql, params }], rowCount: 1 };
      };
      const monitored = createMonitoredSqlClient(rawQuery, {
        extractRowCount: (res) => res.rowCount,
      });

      await runWithTraceContext(
        {
          requestId: 'trace_db_biz_01',
          method: 'POST',
          path: '/api/chat',
          route: '/api/chat',
          startedAt: performance.now(),
          nodes: ['http.entry'],
        },
        async () => {
          await monitored.query(
            'SELECT /* slow */ id, title FROM sessions WHERE owner_id = $1',
            ['user_42', { apiKey: 'sk-secret0000000000000000' }],
          );
          await monitored.query('INSERT INTO sessions (id, title) VALUES ($1, $2)', ['s1', '新对话']);
          await monitored.query('UPDATE sessions SET title = $2 WHERE id = $1', ['s1', '更新后']);
          await monitored.query('DELETE FROM sessions WHERE id = $1', ['s1']);

          // Timeout + retry recovery
          let dbAttempt = 0;
          const retryResult = await monitorDbAsync(
            {
              operation: 'SELECT',
              table: 'sessions',
              sql: 'SELECT id FROM sessions WHERE id = $1',
              params: ['s_retry'],
              timeoutMs: 25,
            },
            async () => {
              dbAttempt += 1;
              if (dbAttempt === 1) {
                await new Promise((r) => setTimeout(r, 80));
              }
              return { rows: [{ id: 's_retry' }], rowCount: 1 };
            },
            {
              retries: 1,
              extractRowCount: (res) => res.rowCount,
            },
          );
          assert.equal(retryResult.rowCount, 1);

          // Unrecovered timeout -> db.query.timeout (level: error)
          await assert.rejects(
            () =>
              monitorDbAsync(
                {
                  operation: 'SELECT',
                  table: 'sessions',
                  sql: 'SELECT id FROM sessions WHERE id = $1',
                  params: ['s_timeout_fatal'],
                  timeoutMs: 20,
                },
                async () => {
                  await new Promise((r) => setTimeout(r, 70));
                  return { rows: [], rowCount: 0 };
                },
              ),
            /timed out/,
          );
        },
      );

      const dbLogs = readAllNdjson(logDir, 'db');
      const errorLogs = readAllNdjson(logDir, 'error');

      const ops = new Set(dbLogs.filter((l) => l.requestId === 'trace_db_biz_01').map((l) => l.meta?.operation));
      assert.ok(ops.has('SELECT'));
      assert.ok(ops.has('INSERT'));
      assert.ok(ops.has('UPDATE'));
      assert.ok(ops.has('DELETE'));

      const slowLog = dbLogs.find((l) => l.event === 'db.query.slow');
      assert.ok(slowLog, 'Expected db.query.slow log');
      assert.equal(slowLog.slow, true);
      assert.equal(slowLog.level, 'warn');
      assert.equal(slowLog.requestId, 'trace_db_biz_01');
      assert.equal(slowLog.meta?.linkedRoute, '/api/chat');
      assert.ok(String(slowLog.meta?.sql).includes('SELECT'));
      assert.equal((slowLog.meta?.params as unknown[])?.[1] && ((slowLog.meta?.params as Array<Record<string, unknown>>)[1]?.apiKey), '[REDACTED]');

      // Slow queries and DB timeout/retry must also mirror into error-*.ndjson
      assert.ok(errorLogs.some((l) => l.event === 'db.query.slow' && l.requestId === 'trace_db_biz_01'));
      assert.ok(
        errorLogs.some(
          (l) =>
            l.event === 'db.query.retry' &&
            l.errorCode === 'DbTimeoutError' &&
            l.attempt === 1 &&
            l.requestId === 'trace_db_biz_01',
        ),
      );
      assert.ok(
        errorLogs.some(
          (l) =>
            l.event === 'db.query.timeout' &&
            l.level === 'error' &&
            l.requestId === 'trace_db_biz_01',
        ),
      );
    } finally {
      if (prevSlow === undefined) delete process.env.DB_SLOW_QUERY_MS;
      else process.env.DB_SLOW_QUERY_MS = prevSlow;
    }
  });
});

test('前端埋点：X-Request-Id 透传、IndexedDB 慢查询标记与 NDJSON 脱敏导出', async () => {
  await clearAllClientLogs();

  const headers = buildRequestHeaders({
    provider: 'gemini',
    apiKeys: { gemini: 'AIzaSyTest1234567890123456', openai: '' },
    passcode: 'pass123',
    requestId: 'web_req_test_01',
  });
  assert.equal(headers['X-Request-Id'], 'web_req_test_01');

  setActiveClientRequestId('web_req_test_01');
  await monitorIndexedDbOp(
    {
      operation: 'UPDATE',
      table: 'sessions',
      sql: 'UPSERT sessions (id, room_id) VALUES ($1, $2)',
      params: ['sess_1', { apiKey: 'AIzaSyTest1234567890123456' }],
      slowThresholdMs: 10,
    },
    async () => {
      await new Promise((r) => setTimeout(r, 20));
      return true;
    },
  );

  recordClientLog({
    level: 'warn',
    category: 'http',
    event: 'http.request.client_error',
    node: 'client.fetch.stream',
    status: 429,
    durationMs: 42,
    errorCode: 'RATE_LIMITED',
    errorMessage: 'Too many requests with Bearer secret_token_xyz',
  });

  const { ndjson, count } = await exportClientLogsNdjson();
  assert.equal(count, 2);
  assert.ok(!ndjson.includes('AIzaSyTest1234567890123456'));
  assert.ok(!ndjson.includes('secret_token_xyz'));

  const parsed = ndjson.split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.equal(parsed[0]?.event, 'db.query.slow');
  assert.equal(parsed[0]?.slow, true);
  assert.equal(parsed[0]?.requestId, 'web_req_test_01');
  assert.equal(parsed[1]?.event, 'http.request.client_error');
  assert.equal(parsed[1]?.status, 429);

  // Also ensure emitting direct system log does not throw
  const entry = emitObservabilityLog({
    level: 'info',
    category: 'system',
    event: 'test.noop',
    node: 'test',
  });
  assert.equal(entry.event, 'test.noop');
});
