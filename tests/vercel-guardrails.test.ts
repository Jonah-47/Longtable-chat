import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import chatHandler from '../api/chat.js';
import debateHandler from '../api/debate.js';
import healthHandler from '../api/health.js';
import mastersHandler from '../api/masters.js';
import {
  defaultRateLimiter,
  extractClientIp,
  MemoryRateLimiter,
  verifyAccessPasscode,
} from '../src/guardrails.js';
import { handleChat } from '../src/httpHandlers.js';
import {
  assertResolvedHostIsSafe,
  isNonPublicIp,
  sanitizeBaseUrlForClient,
  validateOpenAiBaseUrl,
} from '../src/providers.js';
import { runDebateRound } from '../src/roundtable.js';
import { createAppServer } from '../src/server.js';
import type { StreamEvent } from '../src/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

function createMockVercelRes() {
  const res = new EventEmitter() as EventEmitter & {
    statusCode: number;
    headers: Record<string, string>;
    chunks: string[];
    writableEnded: boolean;
    setHeader(name: string, value: string): void;
    writeHead(status: number, headers?: Record<string, string>): void;
    write(chunk: string): boolean;
    end(chunk?: string): void;
  };
  res.statusCode = 200;
  res.headers = {};
  res.chunks = [];
  res.writableEnded = false;
  res.setHeader = (name, value) => {
    res.headers[name.toLowerCase()] = value;
  };
  res.writeHead = (status, headers = {}) => {
    res.statusCode = status;
    for (const [k, v] of Object.entries(headers)) {
      res.headers[k.toLowerCase()] = v;
    }
  };
  res.write = (chunk) => {
    res.chunks.push(String(chunk));
    return true;
  };
  res.end = (chunk) => {
    if (chunk !== undefined) res.chunks.push(String(chunk));
    res.writableEnded = true;
    res.emit('finish');
  };
  return res;
}

test('public SSRF guard blocks loopback, private/link-local IPv4 & IPv6, obfuscated IPs, query tokens, and DNS-resolved private targets', async () => {
  assert.equal(
    validateOpenAiBaseUrl('https://api.openai.com/v1', { publicMode: true }),
    'https://api.openai.com/v1',
  );

  const blockedInPublic = [
    'http://127.0.0.1:11434/v1',
    'https://127.0.0.1/v1',
    'https://localhost/v1',
    'https://10.0.0.1/v1',
    'https://192.168.1.10/v1',
    'https://172.16.5.2/v1',
    'https://100.64.0.1/v1',
    'https://service.internal/v1',
    'https://nas.local/v1',
    'https://2130706433/v1',
    'https://0x7f000001/v1',
    'https://0177.0.0.1/v1',
    'https://[febf::1]/v1',
    'https://[::ffff:127.0.0.1]/v1',
    'https://api.openai.com/v1?api_key=secret',
    'http://api.openai.com/v1',
  ];

  for (const url of blockedInPublic) {
    assert.throws(
      () => validateOpenAiBaseUrl(url, { publicMode: true }),
      `Expected public mode to reject ${url}`,
    );
  }

  assert.equal(isNonPublicIp('febf::1'), true);
  assert.equal(isNonPublicIp('fe80::1'), true);
  assert.equal(isNonPublicIp('fd12:3456::1'), true);
  assert.equal(isNonPublicIp('::ffff:169.254.169.254'), true);
  assert.equal(isNonPublicIp('8.8.8.8'), false);

  // DNS resolution SSRF check: custom hostname resolving to private IP must be rejected before connecting
  await assert.rejects(
    () =>
      assertResolvedHostIsSafe('https://rebind.example.com/v1', {
        publicMode: true,
        dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
      }),
    /内网或保留地址/,
  );

  await assert.doesNotReject(() =>
    assertResolvedHostIsSafe('https://api.openai.com/v1', {
      publicMode: true,
      dnsLookup: async () => [{ address: '104.18.7.192', family: 4 }],
    }),
  );

  // Base URL sanitizer strips embedded creds and query tokens
  assert.equal(
    sanitizeBaseUrlForClient('https://user:pass@api.example.com/v1?token=secret#frag'),
    'https://api.example.com/v1',
  );
});

test('access passcode supports Unicode/emoji headers, rate-limits wrong passcode bursts, and strips Base URL creds in /api/masters', async () => {
  const prevPass = process.env.ACCESS_PASSWORD;
  const prevMax = process.env.RATE_LIMIT_MAX;
  const prevBaseUrl = process.env.OPENAI_BASE_URL;

  try {
    process.env.ACCESS_PASSWORD = '维也纳沙龙🔐2026';
    process.env.RATE_LIMIT_MAX = '2';
    process.env.OPENAI_BASE_URL = 'https://secretuser:secretpass@api.example.com/v1?key=leak';

    const encodedPass = encodeURIComponent('维也纳沙龙🔐2026');
    assert.equal(verifyAccessPasscode(encodedPass), true);
    assert.equal(verifyAccessPasscode(encodeURIComponent('错误口令')), false);

    // /api/masters must never expose passcode or credentials in OPENAI_BASE_URL
    const resMasters = createMockVercelRes();
    mastersHandler(
      { method: 'GET', headers: {} } as unknown as http.IncomingMessage,
      resMasters as unknown as http.ServerResponse,
    );
    const mastersText = resMasters.chunks.join('');
    assert.equal(mastersText.includes('维也纳沙龙'), false);
    assert.equal(mastersText.includes('secretpass'), false);
    assert.equal(mastersText.includes('key=leak'), false);
    const parsedMasters = JSON.parse(mastersText) as {
      config: { requiresPasscode: boolean; defaultOpenAiBaseUrl: string };
    };
    assert.equal(parsedMasters.config.requiresPasscode, true);
    assert.equal(parsedMasters.config.defaultOpenAiBaseUrl, 'https://api.example.com/v1');

    // Rate limiting runs BEFORE passcode check: 3rd wrong-passcode attempt must get 429
    const limiter = new MemoryRateLimiter();
    for (let i = 0; i < 2; i += 1) {
      const r = createMockVercelRes();
      await handleChat(
        {
          method: 'POST',
          headers: { 'x-access-passcode': 'wrong' },
          socket: { remoteAddress: '203.0.113.10' },
          body: { message: 'hello', provider: 'demo' },
        } as unknown as http.IncomingMessage,
        r as unknown as http.ServerResponse,
        { demoDelayMs: 0, rateLimiter: limiter },
      );
      assert.equal(r.statusCode, 401);
    }

    const r3 = createMockVercelRes();
    await handleChat(
      {
        method: 'POST',
        headers: { 'x-access-passcode': 'wrong' },
        socket: { remoteAddress: '203.0.113.10' },
        body: { message: 'hello', provider: 'demo' },
      } as unknown as http.IncomingMessage,
      r3 as unknown as http.ServerResponse,
      { demoDelayMs: 0, rateLimiter: limiter },
    );
    assert.equal(r3.statusCode, 429);
    assert.ok(Number(r3.headers['retry-after']) >= 1);

    // Valid Unicode encoded passcode from a fresh IP succeeds
    const rOk = createMockVercelRes();
    await handleChat(
      {
        method: 'POST',
        headers: { 'x-access-passcode': encodedPass },
        socket: { remoteAddress: '203.0.113.11' },
        body: {
          message: '最近有些拖延',
          activeMasterIds: ['freud'],
          mode: 'roundtable',
          history: [],
          provider: 'demo',
        },
      } as unknown as http.IncomingMessage,
      rOk as unknown as http.ServerResponse,
      { demoDelayMs: 0, rateLimiter: limiter },
    );
    assert.equal(rOk.statusCode, 200);
  } finally {
    if (prevPass === undefined) delete process.env.ACCESS_PASSWORD;
    else process.env.ACCESS_PASSWORD = prevPass;
    if (prevMax === undefined) delete process.env.RATE_LIMIT_MAX;
    else process.env.RATE_LIMIT_MAX = prevMax;
    if (prevBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = prevBaseUrl;
  }
});

test('extractClientIp only trusts X-Forwarded-For under VERCEL=1 or TRUST_PROXY=1, not bare PUBLIC_MODE=1', () => {
  const prevVercel = process.env.VERCEL;
  const prevTrust = process.env.TRUST_PROXY;
  const prevPublic = process.env.PUBLIC_MODE;

  try {
    delete process.env.VERCEL;
    delete process.env.TRUST_PROXY;
    process.env.PUBLIC_MODE = '1';

    const req = {
      headers: { 'x-forwarded-for': '198.51.100.9' },
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as http.IncomingMessage;

    assert.equal(extractClientIp(req), '127.0.0.1');

    process.env.TRUST_PROXY = '1';
    assert.equal(extractClientIp(req), '198.51.100.9');
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevTrust === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrust;
    if (prevPublic === undefined) delete process.env.PUBLIC_MODE;
    else process.env.PUBLIC_MODE = prevPublic;
  }
});

test('crisis pause survives >40 history items on backend and 8+ consecutive debates preserve topic and rotation', async () => {
  const limiter = new MemoryRateLimiter();
  const longHistoryAfterCrisis = [
    { role: 'crisis', content: '危机安全暂停' },
    ...Array.from({ length: 45 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'master',
      content: `普通后续消息 ${i}`,
    })),
  ];

  const res = createMockVercelRes();
  await handleChat(
    {
      method: 'POST',
      headers: {},
      socket: { remoteAddress: '10.0.0.5' },
      body: {
        message: '接着聊吧',
        activeMasterIds: ['freud', 'jung'],
        mode: 'roundtable',
        history: longHistoryAfterCrisis,
        provider: 'demo',
      },
    } as unknown as http.IncomingMessage,
    res as unknown as http.ServerResponse,
    { demoDelayMs: 0, rateLimiter: limiter },
  );
  assert.equal(res.statusCode, 200);
  const events = res.chunks
    .join('')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as StreamEvent);
  assert.ok(events.some((e) => e.type === 'crisis'));
  assert.equal(events.some((e) => e.type === 'speaker_done'), false);

  // Explicit topic & debateRound keep round 7 and round 8 rotating & varied even without user msg in trimmed history
  const masterOnlyHistory = Array.from({ length: 16 }, (_, i) => ({
    role: 'master' as const,
    masterId: (['freud', 'jung', 'adler'] as const)[i % 3],
    masterName: (['弗洛伊德', '荣格', '阿德勒'] as const)[i % 3],
    content: `历史交锋内容 ${i}`,
  }));

  const d7 = await runDebateRound({
    topic: '我总是在亲密关系里讨好别人',
    debateRound: 6,
    activeMasterIds: ['freud', 'jung', 'adler'],
    history: masterOnlyHistory,
    providerConfig: { provider: 'demo' },
    onEvent: () => {},
    demoDelayMs: 0,
  });
  const d8 = await runDebateRound({
    topic: '我总是在亲密关系里讨好别人',
    debateRound: 7,
    activeMasterIds: ['freud', 'jung', 'adler'],
    history: masterOnlyHistory,
    providerConfig: { provider: 'demo' },
    onEvent: () => {},
    demoDelayMs: 0,
  });

  assert.notEqual(d7[0]?.masterId, d8[0]?.masterId);
  assert.notEqual(d7[0]?.content, d8[0]?.content);
});

test('OpenAI-compatible provider parses true SSE token streaming via onDelta', async () => {
  const { generateWithProvider } = await import('../src/providers.js');
  const deltas: string[] = [];
  const sseChunks = [
    'data: {"choices":[{"delta":{"content":"你用了"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"「装」这个字。"}}]}\n\n',
    'data: [DONE]\n\n',
  ];
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of sseChunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });

  const fakeFetch: typeof fetch = async () =>
    new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    });

  const full = await generateWithProvider({
    config: { provider: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3' },
    systemPrompt: 'sys',
    userPrompt: 'usr',
    onDelta: (piece) => deltas.push(piece),
    fetchImpl: fakeFetch,
  });

  assert.equal(full, '你用了「装」这个字。');
  assert.deepEqual(deltas, ['你用了', '「装」这个字。']);

  // Truncated OpenAI SSE stream without [DONE] or finish_reason must reject (never emit speaker_done)
  const truncatedStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"说到一半"}}]}\n\n'));
      controller.close();
    },
  });
  await assert.rejects(() =>
    generateWithProvider({
      config: { provider: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3' },
      systemPrompt: 'sys',
      userPrompt: 'usr',
      onDelta: () => {},
      fetchImpl: async () =>
        new Response(truncatedStream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        }),
    }),
  );

  // Hanging DNS lookup must respect AbortSignal timeout budget
  const abortCtrl = new AbortController();
  setTimeout(() => abortCtrl.abort(), 30);
  await assert.rejects(() =>
    assertResolvedHostIsSafe('https://slow-dns.example.com/v1', {
      publicMode: true,
      signal: abortCtrl.signal,
      dnsLookup: () => new Promise(() => {}),
    }),
  );

  // System prompts for all 5 masters explicitly include non-therapy boundary
  const { buildMasterSystemPrompt, getMasters } = await import('../src/personas.js');
  const allMasters = getMasters();
  for (const m of allMasters) {
    const prompt = buildMasterSystemPrompt(m, { peers: allMasters, mode: 'roundtable', roleTag: 'lead' });
    assert.ok(prompt.includes('绝不替代专业心理治疗'), `${m.id} prompt missing therapy boundary`);
  }
});

test('Vercel api/*.ts handlers handle pre-parsed req.body, Content-Length 413, and NDJSON streaming', async () => {
  defaultRateLimiter.reset();

  const resHealth = createMockVercelRes();
  healthHandler(
    { method: 'GET', headers: {} } as unknown as http.IncomingMessage,
    resHealth as unknown as http.ServerResponse,
  );
  assert.equal(resHealth.statusCode, 200);
  assert.equal(JSON.parse(resHealth.chunks.join('')).ok, true);

  // Content-Length > 100KB rejected consistently even when pre-parsed body looks smaller
  const resTooLarge = createMockVercelRes();
  await chatHandler(
    {
      method: 'POST',
      headers: { 'content-length': String(120 * 1024) },
      socket: { remoteAddress: '10.1.2.4' },
      body: { message: 'short', provider: 'demo' },
    } as unknown as http.IncomingMessage,
    resTooLarge as unknown as http.ServerResponse,
  );
  assert.equal(resTooLarge.statusCode, 413);

  const resChat = createMockVercelRes();
  await chatHandler(
    {
      method: 'POST',
      headers: {},
      socket: { remoteAddress: '10.1.2.5' },
      body: {
        message: '我最近总是拖延',
        activeMasterIds: ['freud', 'adler'],
        mode: 'roundtable',
        history: [],
        provider: 'demo',
      },
    } as unknown as http.IncomingMessage,
    resChat as unknown as http.ServerResponse,
  );
  assert.equal(resChat.statusCode, 200);
  const chatEvents = resChat.chunks
    .join('')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as StreamEvent);
  assert.equal(chatEvents.filter((e) => e.type === 'speaker_done').length, 2);

  const resDebate = createMockVercelRes();
  await debateHandler(
    {
      method: 'POST',
      headers: {},
      socket: { remoteAddress: '10.1.2.5' },
      body: {
        topic: '最近很焦虑',
        debateRound: 0,
        activeMasterIds: ['freud', 'jung'],
        history: [
          { role: 'user', content: '最近很焦虑' },
          { role: 'master', masterId: 'freud', masterName: '弗洛伊德', content: '焦虑是警报' },
          { role: 'master', masterId: 'jung', masterName: '荣格', content: '这是转型的信号' },
        ],
        provider: 'demo',
      },
    } as unknown as http.IncomingMessage,
    resDebate as unknown as http.ServerResponse,
  );
  assert.equal(resDebate.statusCode, 200);
  const debateEvents = resDebate.chunks
    .join('')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as StreamEvent);
  assert.equal(debateEvents.filter((e) => e.type === 'speaker_done').length, 2);
});

test('frontend handles Unicode passcode header, UTF-8 byte cap, client crisis fallback, and localStorage quota errors', () => {
  const source = fs
    .readFileSync(path.join(PROJECT_ROOT, 'public', 'app.js'), 'utf8')
    .replace(/\ninit\(\)\.catch\([\s\S]*$/, '');

  const notices: string[] = [];
  let failSetItem = false;
  const map = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failSetItem) throw new Error('QuotaExceededError');
      map.set(k, v);
    },
  };

  const ctx = vm.createContext({
    localStorage,
    TextEncoder,
    URL,
    document: {
      getElementById: (id: string) =>
        id === 'messageList'
          ? {
              appendChild(node: { textContent?: string }) {
                if (node?.textContent) notices.push(node.textContent);
              },
            }
          : {},
      createElement: () => ({
        className: '',
        textContent: '',
        setAttribute() {},
      }),
    },
  });
  vm.runInContext(source, ctx);

  // 1. Unicode passcode encodes into valid ASCII HTTP header (safe for new Headers())
  const headerVal = vm.runInContext(
    "state.passcode = '维也纳🔐口令'; buildRequestHeaders()['X-Access-Passcode']",
    ctx,
  ) as string;
  const h = new Headers({ 'X-Access-Passcode': headerVal });
  assert.equal(decodeURIComponent(h.get('x-access-passcode') ?? ''), '维也纳🔐口令');

  // 2. Escaped/multibyte history stays strictly under 48 KB UTF-8
  const byteLen = vm.runInContext(
    `const escaped = {id:'e', title:'E', updatedAt:1, items: Array.from({length: 20}, () => ({role:'user', content: '"\\\\\\n'.repeat(400)}))};
     new TextEncoder().encode(JSON.stringify(extractHistoryForApi(escaped))).length;`,
    ctx,
  ) as number;
  assert.ok(byteLen <= 48_000, `Expected <= 48000 UTF-8 bytes, got ${byteLen}`);

  // 3. Client crisis detection catches acute phrases directly
  assert.equal(vm.runInContext("detectClientCrisis('我想死')", ctx), true);
  assert.equal(vm.runInContext("detectClientCrisis('今天加班累死了')", ctx), false);

  // 4. localStorage QuotaExceededError surfaces a visible warning instead of failing silently
  failSetItem = true;
  const saved = vm.runInContext(
    "state.sessions = [{id:'only', title:'S', updatedAt:1, items:[]}]; state.currentSessionId='only'; persistSessions();",
    ctx,
  ) as boolean;
  assert.equal(saved, false);
  assert.ok(notices.some((n) => n.includes('存储空间已满')));
});

test('vercel.json and PNG + SVG PWA assets are valid and served cleanly', async () => {
  const vercelCfg = JSON.parse(
    fs.readFileSync(path.join(PROJECT_ROOT, 'vercel.json'), 'utf8'),
  ) as {
    framework: null;
    outputDirectory: string;
    functions: Record<string, { maxDuration: number; includeFiles: string }>;
  };
  assert.equal(vercelCfg.framework, null);
  assert.equal(vercelCfg.outputDirectory, 'public');
  assert.equal(vercelCfg.functions['api/*.ts']?.maxDuration, 60);
  assert.equal(vercelCfg.functions['api/*.ts']?.includeFiles, 'data/masters.json');

  const server = createAppServer({ demoDelayMs: 0 });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    assert.ok(manifestRes.headers.get('content-type')?.includes('manifest+json'));
    const manifest = (await manifestRes.json()) as {
      display: string;
      icons: Array<{ src: string; type: string; sizes: string }>;
    };
    assert.equal(manifest.display, 'standalone');
    assert.ok(manifest.icons.some((i) => i.src === '/icon-192.png' && i.type === 'image/png'));
    assert.ok(manifest.icons.some((i) => i.src === '/icon-512.png' && i.type === 'image/png'));

    for (const iconPath of ['/icon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png']) {
      const res = await fetch(`${baseUrl}${iconPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${iconPath}`);
      const buf = Buffer.from(await res.arrayBuffer());
      assert.ok(buf.length > 100, `Expected non-empty asset for ${iconPath}`);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
