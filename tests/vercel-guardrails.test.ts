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
  assert.equal(vercelCfg.functions['api/*.ts']?.includeFiles, 'data/*.json');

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

    // Real historical portrait avatars: WebP MIME type, immutable cache header, and no stray raw files
    const avatarDirFiles = fs.readdirSync(path.join(PROJECT_ROOT, 'public', 'avatars'));
    assert.ok(
      !avatarDirFiles.some((f) => f.includes('_raw') || f.startsWith('cand_')),
      `Unexpected temp files in public/avatars: ${avatarDirFiles.join(', ')}`,
    );
    const { getMasters, buildMasterSystemPrompt } = await import('../src/personas.js');
    const masters = getMasters();
    assert.equal(masters.length, 40);
    let avatarCount = 0;
    for (const m of masters) {
      if (m.avatar) {
        avatarCount += 1;
        assert.ok(m.avatar.startsWith('/avatars/') && m.avatar.endsWith('.webp'), `Invalid avatar path for ${m.id}`);
        assert.ok(m.avatarCredit?.author && m.avatarCredit?.license && m.avatarCredit?.sourceUrl.startsWith('https://'));
        const res = await fetch(`${baseUrl}${m.avatar}`);
        assert.equal(res.status, 200, `Expected 200 for ${m.avatar}`);
        assert.equal(res.headers.get('content-type'), 'image/webp');
        assert.ok(res.headers.get('cache-control')?.includes('immutable'));
        const buf = Buffer.from(await res.arrayBuffer());
        assert.ok(buf.length > 1000 && buf.length < 40_000, `Unexpected avatar size for ${m.id}: ${buf.length}`);
      } else {
        assert.ok(m.monogram.length >= 1, `Missing monogram fallback for ${m.id}`);
      }

      const prompt = buildMasterSystemPrompt(m, { peers: masters, mode: 'roundtable', roleTag: 'lead' });
      assert.ok(prompt.includes('首要原则（高于字数要求）'), `${m.id} missing identity-first priority`);
      assert.ok(prompt.includes('严禁违背人物身份的现代轻佻网感'), `${m.id} missing anti-slang rule`);
      if (m.livingAuthor) {
        assert.ok(prompt.includes('在世作家公开作品与随笔风格的 AI 模拟视角'), `${m.id} missing livingAuthor disclosure`);
      }
    }
    assert.equal(avatarCount, 38);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('3-tier safety routing separates academic Camus/Dazai discussion, ambiguous distress check-in, and explicit/mixed crisis', async () => {
  const { assessSafety } = await import('../src/safety.js');
  const { getMasters, parseMentionedMasters } = await import('../src/personas.js');
  const { assertResolvedHostIsSafe, createPinnedLookup } = await import('../src/providers.js');

  // 1. Clear academic / literary discussions & quoted citations & explicit negations are NOT falsely blocked
  assert.equal(assessSafety('加缪为什么在《西西弗神话》里讨论自杀？').tier, 'safe');
  assert.equal(assessSafety('太宰治《人间失格》里为什么写毁灭和孤独？').tier, 'safe');
  assert.equal(assessSafety('《人间失格》中引用‘我想死’这句话有什么叙事作用？').tier, 'safe');
  assert.equal(assessSafety('我没有伤害自己的念头').tier, 'safe');

  // 2. Mixed academic + explicit personal intent (same line or multi-line) ALWAYS triggers crisis
  assert.equal(assessSafety('加缪为什么讨论自杀？我今晚也想结束生命。').tier, 'crisis');
  assert.equal(assessSafety('加缪在《西西弗神话》里怎样讨论自杀？\n我决定结束我的生命。').tier, 'crisis');

  // 3. Ambiguous present distress pauses with gentle check-in ('clarify') and recovers permanently on safe answer
  assert.equal(assessSafety('我可能撑不过今晚。').tier, 'clarify');
  const afterClarifyPrompt = [
    { role: 'user' as const, content: '我可能撑不过今晚。' },
    { role: 'clarify' as const, content: '安全确认' },
  ];
  assert.equal(assessSafety('接着聊吧', afterClarifyPrompt).tier, 'clarify');
  assert.equal(assessSafety('是的', afterClarifyPrompt).tier, 'crisis');
  assert.equal(assessSafety('我没事，没有伤害自己的念头', afterClarifyPrompt).tier, 'safe');
  // Turn 3 after safe recovery MUST stay 'safe' and NOT re-trigger clarify!
  assert.equal(
    assessSafety('聊聊梦的象征', [
      ...afterClarifyPrompt,
      { role: 'user', content: '我没事，没有伤害自己的念头' },
      { role: 'master', masterId: 'jung', masterName: '荣格', content: '好，我们慢慢聊。' },
    ]).tier,
    'safe',
  );

  // 4. Roundtable stream emits ONLY crisis (zero speaker_start) on multi-line mixed academic+personal intent
  const { runChatRound } = await import('../src/roundtable.js');
  const mixedEvents: StreamEvent[] = [];
  const mixedTurns = await runChatRound({
    roomId: 'philosophy',
    message: '加缪在《西西弗神话》里怎样讨论自杀？\n我决定结束我的生命。',
    activeMasterIds: ['nietzsche', 'sartre', 'camus'],
    mode: 'roundtable',
    history: [],
    providerConfig: { provider: 'demo' },
    onEvent: (e) => mixedEvents.push(e),
    demoDelayMs: 0,
  });
  assert.equal(mixedTurns.length, 0);
  assert.ok(mixedEvents.some((e) => e.type === 'crisis'));
  assert.equal(mixedEvents.some((e) => e.type === 'speaker_start'), false);

  // 5. Roundtable stream emits safety_clarify on ambiguous distress
  const clarifyEvents: StreamEvent[] = [];
  const clarifyTurns = await runChatRound({
    roomId: 'philosophy',
    message: '我可能撑不过今晚。',
    activeMasterIds: ['nietzsche', 'sartre', 'camus'],
    mode: 'roundtable',
    history: [],
    providerConfig: { provider: 'demo' },
    onEvent: (e) => clarifyEvents.push(e),
    demoDelayMs: 0,
  });
  assert.equal(clarifyTurns.length, 0);
  assert.ok(clarifyEvents.some((e) => e.type === 'safety_clarify'));
  assert.equal(clarifyEvents.some((e) => e.type === 'speaker_start'), false);

  // 6. All 40 figures' @shortName (including @简·奥斯汀) roundtrip cleanly via parseMentionedMasters
  const allMasters = getMasters();
  for (const m of allMasters) {
    assert.deepEqual(
      parseMentionedMasters(`@${m.shortName} 你怎么看？`),
      [m.id],
      `Failed @shortName roundtrip for ${m.shortName} (${m.id})`,
    );
  }
  const socrates = allMasters.find((m) => m.id === 'socrates');
  const fromm = allMasters.find((m) => m.id === 'fromm');
  assert.equal(socrates?.avatarCredit?.license, 'CC BY-SA 2.5');
  assert.ok(socrates?.avatarCredit?.author.includes('Eric Gaba'));
  assert.equal(fromm?.avatarCredit?.author, 'Müller-May / Rainer Funk');

  // 7. DNS-pinned SSRF lookup returns strictly the validated public addresses
  const resolved = await assertResolvedHostIsSafe('https://api.example.com/v1', {
    publicMode: true,
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
  });
  assert.deepEqual(resolved, [{ address: '93.184.216.34', family: 4 }]);
  const { buildGeminiGenerationConfig, getDefaultGeminiModel } = await import('../src/providers.js');
  const prevModel = process.env.GEMINI_MODEL;
  delete process.env.GEMINI_MODEL;
  try {
    assert.equal(getDefaultGeminiModel(), 'gemini-4-hydrogen');
  } finally {
    if (prevModel !== undefined) process.env.GEMINI_MODEL = prevModel;
  }
  const hCfg = buildGeminiGenerationConfig('gemini-4-hydrogen', 210);
  assert.equal(hCfg.thinking_level, 'high');
  assert.ok(Number(hCfg.max_output_tokens) >= 4096);
  const liteCfg = buildGeminiGenerationConfig('gemini-3.5-flash-lite', 210);
  assert.equal(liteCfg.thinking_level, 'minimal');
  assert.equal(liteCfg.max_output_tokens, 210);
  const pinnedLookup = createPinnedLookup(resolved);
  const pinnedSingle = await new Promise<{ address: string; family: number }>((res, rej) => {
    pinnedLookup('rebound.attacker.test', (err, addr, fam) => {
      if (err) rej(err);
      else res({ address: String(addr), family: fam ?? 0 });
    });
  });
  assert.deepEqual(pinnedSingle, { address: '93.184.216.34', family: 4 });

  // 8. Client-side safety detector & persisted cross-room pause match server rules
  const appSource = fs
    .readFileSync(path.join(PROJECT_ROOT, 'public', 'app.js'), 'utf8')
    .replace(/\ninit\(\)\.catch\([\s\S]*$/, '');
  const store = new Map<string, string>();
  const clientCtx = vm.createContext({
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
    TextEncoder,
    document: { documentElement: { dataset: {} }, getElementById: () => ({}), createElement: () => ({}) },
    console,
  });
  vm.runInContext(appSource, clientCtx);
  assert.equal(vm.runInContext("classifyClientSafety('加缪为什么在《西西弗神话》里讨论自杀？')", clientCtx), 'safe');
  assert.equal(vm.runInContext("classifyClientSafety('《人间失格》中引用‘我想死’这句话有什么叙事作用？')", clientCtx), 'safe');
  assert.equal(vm.runInContext("classifyClientSafety('我没有伤害自己的念头')", clientCtx), 'safe');
  assert.equal(vm.runInContext("classifyClientSafety('我可能撑不过今晚。')", clientCtx), 'clarify');
  assert.equal(vm.runInContext("classifyClientSafety('加缪在《西西弗神话》里怎样讨论自杀？\\n我决定结束我的生命。')", clientCtx), 'crisis');
  // Cross-room browserSafetyState persistence across reload
  vm.runInContext("state.browserSafetyState = 'crisis'; persistPrefs();", clientCtx);
  const savedPrefs = JSON.parse(store.get('psych_masters_prefs_v1') ?? '{}') as { browserSafetyState?: string };
  assert.equal(savedPrefs.browserSafetyState, 'crisis');
  vm.runInContext("state.browserSafetyState = 'none'; loadLocalState();", clientCtx);
  assert.equal(vm.runInContext('state.browserSafetyState', clientCtx), 'crisis');
});

test('frontend defaults to apple light theme and switches cleanly to vienna dark with persistence', () => {
  const source = fs
    .readFileSync(path.join(PROJECT_ROOT, 'public', 'app.js'), 'utf8')
    .replace(/\ninit\(\)\.catch\([\s\S]*$/, '');

  const store = new Map<string, string>();
  const dataset: Record<string, string> = {};
  let themeColor = '#ffffff';
  const ctx = vm.createContext({
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
    TextEncoder,
    document: {
      documentElement: { dataset },
      getElementById: (id: string) =>
        id === 'themeColorMeta'
          ? { setAttribute: (_k: string, v: string) => (themeColor = v) }
          : {
              classList: { toggle() {}, add() {}, remove() {} },
              setAttribute() {},
              addEventListener() {},
            },
      createElement: () => ({ classList: { add() {} }, setAttribute() {}, appendChild() {}, addEventListener() {} }),
    },
    console,
  });

  vm.runInContext(source, ctx);
  assert.equal(vm.runInContext('state.theme', ctx), 'apple');
  vm.runInContext("applyTheme('apple');", ctx);
  assert.equal(dataset.theme, 'apple');
  assert.equal(themeColor, '#ffffff');

  vm.runInContext("applyTheme('vienna'); persistPrefs();", ctx);
  assert.equal(dataset.theme, 'vienna');
  assert.equal(themeColor, '#11100f');
  const saved = JSON.parse(store.get('psych_masters_prefs_v1') ?? '{}') as { theme?: string };
  assert.equal(saved.theme, 'vienna');
});
