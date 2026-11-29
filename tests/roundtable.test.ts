import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  getDefaultActiveMasterIds,
  getMasters,
  getRooms,
  parseMentionedMasters,
  resolveSpeakers,
} from '../src/personas.js';
import {
  generateWithProvider,
  getDefaultGeminiModel,
  getDefaultOpenAiBaseUrl,
  getDefaultOpenAiModel,
  resolveOpenAiApiKey,
  sanitizeGeminiModel,
  validateOpenAiBaseUrl,
} from '../src/providers.js';
import { runChatRound, runDebateRound } from '../src/roundtable.js';
import {
  buildCrisisResponse,
  detectCrisisLanguage,
  isConversationPausedForCrisis,
} from '../src/safety.js';
import { createAppServer, loadDotEnvFiles } from '../src/server.js';
import type { StreamEvent } from '../src/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('loads 40 multi-domain figures and 4 Longtable rooms with correct default lineups', () => {
  const masters = getMasters();
  const rooms = getRooms();
  assert.equal(masters.length, 40);
  assert.equal(masters.filter((m) => m.domain === 'psychology').length, 10);
  assert.equal(masters.filter((m) => m.domain === 'philosophy').length, 11);
  assert.equal(masters.filter((m) => m.domain === 'literature').length, 19);
  assert.equal(rooms.length, 4);
  assert.deepEqual(getDefaultActiveMasterIds('psychology'), ['freud', 'jung', 'adler']);
  assert.deepEqual(getDefaultActiveMasterIds('philosophy'), ['nietzsche', 'sartre', 'camus']);
  assert.deepEqual(getDefaultActiveMasterIds('literature'), ['tolstoy', 'tagore', 'dostoevsky']);
  assert.deepEqual(getDefaultActiveMasterIds('crossover'), ['freud', 'camus', 'kafka']);
});

test('parses Chinese and English @mentions across all 40 figures without false-matching emails', () => {
  assert.deepEqual(parseMentionedMasters('@弗洛伊德 你怎么看这个梦？'), ['freud']);
  assert.deepEqual(parseMentionedMasters('请 @Jung 和 @阿德勒 聊聊拖延'), ['jung', 'adler']);
  assert.deepEqual(parseMentionedMasters('@加缪 @村上春树 @王阳明 怎么看孤独'), ['camus', 'murakami', 'wang_yangming']);
  assert.deepEqual(parseMentionedMasters('我的邮箱是 freud@example.com 请帮我分析'), []);
});

test('resolveSpeakers prioritizes explicit @mentions over active roster', () => {
  const res = resolveSpeakers('@罗杰斯 我很疲惫', ['freud', 'jung', 'adler']);
  assert.deepEqual(res.speakers, ['rogers']);
  assert.deepEqual(res.mentionedMasters, ['rogers']);

  const fallback = resolveSpeakers('最近总在拖延', ['freud', 'jung']);
  assert.deepEqual(fallback.speakers, ['freud', 'jung']);
  assert.deepEqual(fallback.mentionedMasters, []);
});

test('crisis detector catches short & English phrases, keeps sticky pause, and lists HK 999', async () => {
  assert.equal(detectCrisisLanguage('我想死'), true);
  assert.equal(detectCrisisLanguage('我不想再活下去了'), true);
  assert.equal(detectCrisisLanguage('I wish I were dead.'), true);
  assert.equal(detectCrisisLanguage('今天加班累死了，笑死我了，焦虑死了'), false);
  assert.equal(detectCrisisLanguage('我总是拖延，觉得自己不够好'), false);

  const crisis = buildCrisisResponse();
  assert.ok(crisis.content.includes('999'));
  assert.ok(crisis.resources.some((r) => r.contact.includes('999')));

  // Sticky pause: follow-up message in same session must remain paused
  const historyAfterCrisis = [
    { role: 'user' as const, content: '我不想活了' },
    { role: 'crisis' as const, content: crisis.content },
  ];
  assert.equal(isConversationPausedForCrisis('我还是这么想，接着聊', historyAfterCrisis), true);

  const followUpEvents: StreamEvent[] = [];
  const turns = await runChatRound({
    message: '我还是这么想，接着聊',
    activeMasterIds: ['freud', 'jung', 'adler'],
    mode: 'roundtable',
    history: historyAfterCrisis,
    providerConfig: { provider: 'demo' },
    onEvent: (e) => followUpEvents.push(e),
    demoDelayMs: 0,
  });
  assert.equal(turns.length, 0);
  assert.ok(followUpEvents.some((e) => e.type === 'crisis'));
  assert.equal(followUpEvents.some((e) => e.type === 'speaker_done'), false);
});

test('provider helpers enforce current Gemini models, HTTPS external URLs, credential isolation, and no raw error leakage', async () => {
  assert.equal(sanitizeGeminiModel('gemini-2.0-flash'), getDefaultGeminiModel());
  assert.equal(sanitizeGeminiModel('gemini-1.5-pro'), getDefaultGeminiModel());
  assert.equal(sanitizeGeminiModel('gemini-4-argon'), 'gemini-4-argon');

  assert.equal(validateOpenAiBaseUrl('https://api.openai.com/v1/'), 'https://api.openai.com/v1');
  assert.equal(validateOpenAiBaseUrl('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/v1');
  assert.throws(() => validateOpenAiBaseUrl('http://example.com/v1'));
  assert.throws(() => validateOpenAiBaseUrl('https://user:pass@api.openai.com/v1'));
  assert.throws(() => validateOpenAiBaseUrl('file:///etc/passwd'));
  assert.throws(() => validateOpenAiBaseUrl('http://169.254.169.254/latest/meta-data'));
  assert.throws(() => validateOpenAiBaseUrl('http://metadata.google.internal/computeMetadata/v1'));

  // Credential isolation: server OPENAI_API_KEY must NEVER be sent to a custom baseUrl
  const prevServerKey = process.env.OPENAI_API_KEY;
  const prevServerUrl = process.env.OPENAI_BASE_URL;
  process.env.OPENAI_API_KEY = 'server-secret-token-xyz';
  process.env.OPENAI_BASE_URL = 'https://api.openai.com/v1';

  try {
    const trusted = resolveOpenAiApiKey({ resolvedBaseUrl: 'https://api.openai.com/v1' });
    assert.equal(trusted.apiKey, 'server-secret-token-xyz');
    assert.equal(trusted.usedServerKey, true);

    const customRemote = resolveOpenAiApiKey({ resolvedBaseUrl: 'https://evil.example.com/v1' });
    assert.equal(customRemote.apiKey, '');
    assert.equal(customRemote.usedServerKey, false);

    const localOllama = resolveOpenAiApiKey({ resolvedBaseUrl: 'http://127.0.0.1:11434/v1' });
    assert.equal(localOllama.apiKey, '');
    assert.equal(localOllama.usedServerKey, false);

    // Mock fetch: verify redirect:'error', no server key sent to local, and upstream error body never leaked
    let capturedAuth: string | null = null;
    let capturedRedirect: string | undefined;
    const fakeFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('authorization');
      capturedRedirect = init?.redirect;
      return new Response('upstream echoed CUSTOM_SECRET_TOKEN_99999', { status: 401 });
    };

    await assert.rejects(
      () =>
        generateWithProvider({
          config: {
            provider: 'openai',
            baseUrl: 'http://127.0.0.1:11434/v1',
            model: 'llama3',
          },
          systemPrompt: 'sys',
          userPrompt: 'usr',
          fetchImpl: fakeFetch,
        }),
      (err: Error) => {
        assert.equal(capturedAuth, null);
        assert.equal(capturedRedirect, 'error');
        assert.equal(err.message.includes('CUSTOM_SECRET_TOKEN_99999'), false);
        assert.ok(err.message.includes('401'));
        return true;
      },
    );
  } finally {
    if (prevServerKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevServerKey;
    if (prevServerUrl === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = prevServerUrl;
  }
});

test('loadDotEnvFiles loads .env.local with precedence over .env and updates getters dynamically', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'psych-env-test-'));
  const prevGem = process.env.GEMINI_MODEL;
  const prevOai = process.env.OPENAI_MODEL;
  const prevUrl = process.env.OPENAI_BASE_URL;
  delete process.env.GEMINI_MODEL;
  delete process.env.OPENAI_MODEL;
  delete process.env.OPENAI_BASE_URL;

  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      'GEMINI_MODEL=gemini-4-hydrogen\nOPENAI_MODEL=gpt-4o-mini\nOPENAI_BASE_URL=https://api.openai.com/v1\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      'GEMINI_MODEL=gemini-4-argon\nOPENAI_MODEL=deepseek-chat\nOPENAI_BASE_URL=https://api.deepseek.com/v1\n',
    );
    loadDotEnvFiles(tmpDir);
    assert.equal(getDefaultGeminiModel(), 'gemini-4-argon');
    assert.equal(getDefaultOpenAiModel(), 'deepseek-chat');
    assert.equal(getDefaultOpenAiBaseUrl(), 'https://api.deepseek.com/v1');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevGem === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevGem;
    if (prevOai === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = prevOai;
    if (prevUrl === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = prevUrl;
  }
});

test('live-chat roundtable emits 1 lead + 1 chime-in with streaming deltas and replyTo, while parallel emits all active masters', async () => {
  const roundtableEvents: StreamEvent[] = [];
  const rtTurns = await runChatRound({
    message: '我明知道任务很重要却一拖再拖，拖完又特别自责',
    activeMasterIds: ['freud', 'jung', 'adler'],
    mode: 'roundtable',
    history: [],
    providerConfig: { provider: 'demo' },
    onEvent: (e) => roundtableEvents.push(e),
    demoDelayMs: 0,
  });

  // Live group-chat mode selects 1 lead + 1 chime-in (max 2 short messages)
  assert.equal(rtTurns.length, 2);
  assert.equal(rtTurns[0]?.roleTag, 'lead');
  assert.equal(rtTurns[1]?.roleTag, 'chime');
  assert.ok(rtTurns[1]?.replyTo?.turnId === rtTurns[0]?.turnId);
  assert.ok(roundtableEvents.some((e) => e.type === 'speaker_delta'));
  assert.ok(roundtableEvents.some((e) => e.type === 'done'));

  const parallelTurns = await runChatRound({
    message: '我最近总是做同一个噩梦',
    activeMasterIds: ['freud', 'jung', 'adler'],
    mode: 'parallel',
    history: [],
    providerConfig: { provider: 'demo' },
    onEvent: () => {},
    demoDelayMs: 0,
  });

  assert.equal(parallelTurns.length, 3);
  assert.deepEqual(parallelTurns[0]?.respondingTo, []);
  assert.deepEqual(parallelTurns[1]?.respondingTo, []);
});

test('consecutive offline debate rounds rotate speakers, quote previous turn, and vary content', async () => {
  const baseHistory = [
    { role: 'user' as const, content: '我总是在关系里讨好别人' },
    { role: 'master' as const, turnId: 't_1', masterId: 'freud' as const, masterName: '弗洛伊德', content: '第一轮弗洛伊德发言。' },
    { role: 'master' as const, turnId: 't_2', masterId: 'adler' as const, masterName: '阿德勒', content: '第一轮阿德勒插话。' },
  ];

  const debate1 = await runDebateRound({
    topic: '我总是在关系里讨好别人',
    debateRound: 0,
    activeMasterIds: ['freud', 'jung', 'adler'],
    history: baseHistory,
    providerConfig: { provider: 'demo' },
    onEvent: () => {},
    demoDelayMs: 0,
  });
  assert.equal(debate1.length, 2);
  assert.notEqual(debate1[0]?.masterId, 'adler');
  assert.equal(debate1[0]?.replyTo?.turnId, 't_2');

  const historyAfterDebate1 = [
    ...baseHistory,
    ...debate1.map((t) => ({
      role: 'master' as const,
      turnId: t.turnId,
      masterId: t.masterId,
      masterName: t.shortName,
      content: t.content,
    })),
  ];

  const debate2 = await runDebateRound({
    topic: '我总是在关系里讨好别人',
    debateRound: 1,
    activeMasterIds: ['freud', 'jung', 'adler'],
    history: historyAfterDebate1,
    providerConfig: { provider: 'demo' },
    onEvent: () => {},
    demoDelayMs: 0,
  });
  assert.equal(debate2.length, 2);
  assert.notEqual(debate1[0]?.content, debate2[0]?.content);
});

test('frontend state keeps API keys memory-only, preserves active sessions past 30, bounds history, and exports crisis contacts', async () => {
  const source = fs
    .readFileSync(path.join(PROJECT_ROOT, 'public', 'app.js'), 'utf8')
    .replace(/\ninit\(\)\.catch\([\s\S]*$/, '');

  const makeStore = () => {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
  };

  let exportedBlob: Blob | null = null;
  const localStorage = makeStore();
  const sessionStorage = makeStore();
  const shared = {
    localStorage,
    sessionStorage,
    TextEncoder,
    document: {
      getElementById: () => ({}),
      createElement: () => ({ click() {} }),
    },
    Blob,
    URL: {
      createObjectURL: (blob: Blob) => {
        exportedBlob = blob;
        return 'blob:test';
      },
      revokeObjectURL: () => {},
    },
  };

  const loadEnv = () => {
    const ctx = vm.createContext({ ...shared });
    vm.runInContext(source, ctx);
    return ctx;
  };

  let ctx = loadEnv();
  // 1. API keys must NOT survive reload
  vm.runInContext("state.apiKeys.openai = 'ephemeral-key'; persistPrefs();", ctx);
  ctx = loadEnv();
  assert.equal(vm.runInContext("loadLocalState(); state.apiKeys.openai === ''", ctx), true);

  // 2. Active old session stays preserved when >30 sessions exist, and in-memory list matches saved cap
  vm.runInContext(
    `state.sessions = Array.from({length: 31}, (_, i) => ({id: 's' + (i + 1), title: 'T', updatedAt: 1000 - i, items: []}));
     const oldest = state.sessions[30];
     oldest.items.push({role: 'user', content: '刚更新的老会话'});
     touchSession(oldest);`,
    ctx,
  );
  const savedSessions = JSON.parse(localStorage.getItem('psych_masters_sessions_v1') ?? '[]') as Array<{ id: string }>;
  assert.equal(savedSessions.length, 30);
  assert.equal(vm.runInContext('state.sessions.length', ctx), 30);
  assert.equal(savedSessions[0]?.id, 's31');

  // 3. Long history gets bounded below 100 KB for API payloads
  const boundedLen = vm.runInContext(
    `const longSession = {id: 'long', title: 'L', updatedAt: Date.now(), items: Array.from({length: 40}, () => ({role: 'user', content: '测'.repeat(1200)}))};
     JSON.stringify(extractHistoryForApi(longSession)).length;`,
    ctx,
  ) as number;
  assert.ok(boundedLen < 80_000, `Expected bounded payload < 80KB, got ${boundedLen}`);

  // 4. Markdown export includes crisis resources
  vm.runInContext(
    `state.currentSessionId = state.sessions[0].id;
     state.sessions[0].items.push({role: 'crisis', content: '危机支持正文', resources: [{region: '中国香港', label: '热线', contact: '2389 2222 / 999'}]});
     exportCurrentSessionMarkdown();`,
    ctx,
  );
  assert.ok(exportedBlob !== null);
  const exportedText = await (exportedBlob as Blob).text();
  assert.ok(exportedText.includes('危机支持正文'));
  assert.ok(exportedText.includes('2389 2222 / 999'));
});

test('HTTP server serves masters, favicon, clean 413 on oversized body, streams NDJSON, handles crisis & rejects traversal', async () => {
  const server = createAppServer({ demoDelayMs: 0 });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    const faviconRes = await fetch(`${baseUrl}/favicon.ico`);
    assert.equal(faviconRes.status, 204);

    const mastersRes = await fetch(`${baseUrl}/api/masters`);
    assert.equal(mastersRes.status, 200);
    const mastersData = (await mastersRes.json()) as {
      rooms: unknown[];
      masters: unknown[];
      config: Record<string, unknown>;
    };
    assert.equal(mastersData.rooms.length, 4);
    assert.equal(mastersData.masters.length, 40);
    assert.equal(typeof mastersData.config.hasServerGeminiKey, 'boolean');
    assert.equal('geminiApiKey' in mastersData.config, false);

    // Path traversal protection
    const traversalRes = await fetch(`${baseUrl}/%2e%2e/package.json`);
    assert.ok(traversalRes.status === 403 || traversalRes.status === 404);

    // Oversized body returns proper HTTP 413 JSON response cleanly
    const hugeRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'a'.repeat(120 * 1024), provider: 'demo' }),
    });
    assert.equal(hugeRes.status, 413);
    const hugeBody = (await hugeRes.json()) as { error: string };
    assert.ok(hugeBody.error.includes('100KB'));

    // Streaming NDJSON chat (parallel mode returns all 4 active masters + speaker_delta events)
    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '我最近对工作感到非常空虚和倦怠',
        activeMasterIds: ['freud', 'jung', 'adler', 'frankl'],
        mode: 'parallel',
        history: [],
        provider: 'demo',
      }),
    });
    assert.equal(chatRes.status, 200);
    const lines = (await chatRes.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as StreamEvent);
    const doneTurns = lines.filter((e) => e.type === 'speaker_done');
    assert.equal(doneTurns.length, 4);
    assert.ok(lines.some((e) => e.type === 'speaker_delta'));

    // Crisis interception over HTTP
    const crisisRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '我想死',
        activeMasterIds: ['freud', 'jung', 'adler'],
        mode: 'roundtable',
        history: [],
        provider: 'demo',
      }),
    });
    assert.equal(crisisRes.status, 200);
    const crisisEvents = (await crisisRes.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as StreamEvent);
    assert.ok(crisisEvents.some((e) => e.type === 'crisis'));
    assert.equal(crisisEvents.some((e) => e.type === 'speaker_done'), false);

    // SSRF & non-HTTPS external URL guard
    const ssrfRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '测试',
        provider: 'openai',
        baseUrl: 'http://169.254.169.254/latest/meta-data',
      }),
    });
    assert.equal(ssrfRes.status, 400);

    const httpExternalRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '测试',
        provider: 'openai',
        baseUrl: 'http://example.com/v1',
      }),
    });
    assert.equal(httpExternalRes.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
