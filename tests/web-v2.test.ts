import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type http from 'node:http';
import test from 'node:test';
import { MemoryRateLimiter } from '../src/guardrails.js';
import { handleChat, handleDebate, handleMasters } from '../src/httpHandlers.js';
import { getSalons, resolveSpeakers } from '../src/personas.js';
import { buildGeminiGenerationConfig } from '../src/providers.js';
import type { StreamEvent } from '../src/types.js';
import {
  buildRequestHeaders,
  consumeNdjsonStream,
  extractHistoryForApi,
} from '../web/src/lib/api.js';
import {
  buildArchiveJsonBackup,
  createDefaultPreferences,
  formatSessionMarkdown,
  loadArchiveWithMigration,
  parseArchiveJsonBackup,
  savePreferencesToArchive,
  saveSessionToArchive,
  V1_STORAGE_PREFS_KEY,
  V1_STORAGE_SESSIONS_KEY,
} from '../web/src/lib/db.js';
import {
  classifyClientSafety,
  detectClientCrisis,
  resolveEffectiveSafetyState,
} from '../web/src/lib/safety.js';
import { getCollectorNumber } from '../web/src/lib/collectorCard.js';
import { computeSeatedFlipIds } from '../web/src/lib/seatFlip.js';
import { applyDocumentTheme } from '../web/src/lib/utils.js';
import type { ChatSession, MasterProfile } from '../web/src/types.js';

function createMockRes() {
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
    for (const [k, v] of Object.entries(headers)) res.headers[k.toLowerCase()] = v;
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

test('V2 client API helpers encode Unicode passcodes, cap UTF-8 history while preserving pins & targets, and handle split-chunk NDJSON streams', async () => {
  // 1. Unicode passcode header safe for Fetch Headers
  const headers = buildRequestHeaders({
    provider: 'gemini',
    apiKeys: { gemini: 'AIza-ephemeral', openai: '' },
    passcode: '维也纳🔐2026',
  });
  const parsedHeaders = new Headers(headers);
  assert.equal(decodeURIComponent(parsedHeaders.get('x-access-passcode') ?? ''), '维也纳🔐2026');
  assert.equal(parsedHeaders.get('x-provider-api-key'), 'AIza-ephemeral');

  // 2. UTF-8 byte cap preserves older pinned turnId, targetTurnId, and crisis state
  const bigSession: Pick<ChatSession, 'items' | 'pinnedQuotes'> = {
    pinnedQuotes: [
      {
        id: 'pin_1',
        turnId: 't_pinned',
        speakerName: '弗洛伊德',
        content: '被压抑的念头总会换一种方式回来。',
        pinnedAt: 1,
      },
    ],
    items: [
      {
        role: 'master',
        turnId: 't_pinned',
        masterId: 'freud',
        shortName: '弗洛伊德',
        content: '被压抑的念头总会换一种方式回来。',
      },
      {
        role: 'master',
        turnId: 't_old_target',
        masterId: 'camus',
        shortName: '加缪',
        content: '荒诞不是逃避的理由。',
      },
      ...Array.from({ length: 24 }, (_, idx) => ({
        role: 'user' as const,
        content: `重复消息_${idx}_` + '测'.repeat(900),
      })),
    ],
  };

  const apiHistory = extractHistoryForApi(bigSession, 'none', { targetTurnId: 't_old_target' });
  const byteLen = new TextEncoder().encode(JSON.stringify(apiHistory)).length;
  assert.ok(byteLen <= 48_000, `Expected <= 48000 UTF-8 bytes, got ${byteLen}`);
  assert.ok(apiHistory.some((h) => h.turnId === 't_pinned'), 'Pinned turn must survive trimming');
  assert.ok(apiHistory.some((h) => h.turnId === 't_old_target'), 'Explicit targetTurn must survive trimming');

  // 2b. Active browserSafetyState='clarify' appends trailing clarify even if an older resolved clarify exists
  const resolvedOldClarifyHistory = extractHistoryForApi(
    {
      pinnedQuotes: [],
      items: [
        { role: 'clarify', content: '旧安全确认' },
        { role: 'user', content: '我没事，没有伤害自己的念头' },
        { role: 'master', turnId: 't_ok', masterId: 'jung', shortName: '荣格', content: '好，我们继续。' },
      ],
    },
    'clarify',
  );
  assert.equal(resolvedOldClarifyHistory[resolvedOldClarifyHistory.length - 1]?.role, 'clarify');

  // 3. Multi-byte Chinese NDJSON split across arbitrary byte chunks + partial EOF detection
  const ndjson = [
    JSON.stringify({ type: 'meta', speakers: ['freud', 'jung'], mode: 'roundtable' }),
    JSON.stringify({ type: 'speaker_start', turnId: 't_1', masterId: 'freud', shortName: '弗洛伊德' }),
    JSON.stringify({ type: 'speaker_delta', turnId: 't_1', masterId: 'freud', text: '你用了「内耗」这个词。' }),
    JSON.stringify({
      type: 'speaker_done',
      turnId: 't_1',
      turn: { turnId: 't_1', masterId: 'freud', shortName: '弗洛伊德', content: '你用了「内耗」这个词。' },
    }),
  ].join('\n');
  const fullBytes = new TextEncoder().encode(ndjson);
  // Intentionally slice mid-UTF-8 character (every 7 bytes) and omit `done` event
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < fullBytes.length; i += 7) {
        controller.enqueue(fullBytes.slice(i, i + 7));
      }
      controller.close();
    },
  });
  const seenEvents: StreamEvent[] = [];
  const res = await consumeNdjsonStream(new Response(stream), (ev) => seenEvents.push(ev));
  assert.equal(res.sawDone, false);
  assert.equal(res.roundStatus, 'partial');
  assert.deepEqual(res.missingSpeakers, ['jung']);
  assert.ok(seenEvents.some((e) => e.type === 'speaker_delta' && e.text === '你用了「内耗」这个词。'));
});

test('V2 IndexedDB archive migrates V1 localStorage atomically & idempotently, preserves safety/roster/pins, and supports JSON + Markdown export', async () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  };

  store.set(
    V1_STORAGE_PREFS_KEY,
    JSON.stringify({
      currentRoomId: 'philosophy',
      roomActiveMasterIds: {
        psychology: ['freud', 'jung', 'adler'],
        philosophy: ['nietzsche', 'camus'],
      },
      theme: 'vienna',
      browserSafetyState: 'crisis',
    }),
  );
  store.set(
    V1_STORAGE_SESSIONS_KEY,
    JSON.stringify([
      {
        id: 'v1_sess_1',
        roomId: 'philosophy',
        title: '荒诞与体面',
        updatedAt: 1700000000000,
        items: [
          { role: 'user', content: '体面的生活为什么发空？' },
          { role: 'crisis', content: '危机支持正文', resources: [{ region: '中国香港', label: '热线', contact: '2389 2222 / 999' }] },
        ],
      },
    ]),
  );

  // First boot migrates V1 data atomically and cleans up legacy V1 localStorage copy
  const first = await loadArchiveWithMigration();
  assert.equal(first.migratedFromV1, true);
  assert.equal(store.has(V1_STORAGE_SESSIONS_KEY), false);
  assert.equal(first.prefs.currentRoomId, 'philosophy');
  assert.equal(first.prefs.theme, 'vienna');
  assert.equal(first.prefs.browserSafetyState, 'crisis');
  assert.equal(first.sessions.length, 1);
  assert.deepEqual(first.sessions[0]?.seatedMasterIds, ['nietzsche', 'camus']);

  // Second boot is idempotent (no duplicate sessions)
  const second = await loadArchiveWithMigration();
  assert.equal(second.migratedFromV1, false);
  assert.equal(second.sessions.length, 1);

  // Save a pinned quote + verify JSON backup roundtrip & Markdown export
  const enriched: ChatSession = {
    ...second.sessions[0]!,
    pinnedQuotes: [
      {
        id: 'pin_test',
        turnId: 't_10',
        speakerName: '加缪',
        content: '荒诞不是逃避的理由。',
        note: '下次接着问反抗和责任的区别',
        pinnedAt: Date.now(),
      },
    ],
  };
  assert.equal(await saveSessionToArchive(enriched), true);
  assert.equal(await savePreferencesToArchive(createDefaultPreferences()), true);

  const backupJson = buildArchiveJsonBackup(second.prefs, [enriched]);
  assert.equal(backupJson.includes('ephemeral'), false);
  const imported = parseArchiveJsonBackup(backupJson);
  assert.equal(imported.sessions.length, 1);
  assert.equal(imported.sessions[0]?.pinnedQuotes[0]?.note, '下次接着问反抗和责任的区别');

  const md = formatSessionMarkdown(enriched, null, '免责声明');
  assert.ok(md.includes('留在桌上的摘录'));
  assert.ok(md.includes('危机支持正文'));
  assert.ok(md.includes('2389 2222 / 999'));
});

test('V2 client 3-tier safety routing and editorial theme switching (paper <-> vienna) work accurately', () => {
  assert.equal(classifyClientSafety('加缪为什么在《西西弗神话》里讨论自杀？'), 'safe');
  assert.equal(classifyClientSafety('《人间失格》中引用‘我想死’这句话有什么叙事作用？'), 'safe');
  assert.equal(classifyClientSafety('我没有伤害自己的念头'), 'safe');
  assert.equal(classifyClientSafety('我可能撑不过今晚。'), 'clarify');
  assert.equal(classifyClientSafety('加缪在《西西弗神话》里怎样讨论自杀？\n我决定结束我的生命。'), 'crisis');
  assert.equal(detectClientCrisis('今天加班累死了'), false);
  assert.equal(resolveEffectiveSafetyState('crisis', { items: [] }), 'crisis');

  const dataset: Record<string, string> = {};
  let themeColor = '#F6F3EC';
  (globalThis as unknown as { document: unknown }).document = {
    documentElement: { dataset },
    getElementById: (id: string) =>
      id === 'themeColorMeta'
        ? { setAttribute: (_k: string, v: string) => (themeColor = v) }
        : null,
  };

  applyDocumentTheme('paper');
  assert.equal(dataset.theme, 'paper');
  assert.equal(themeColor, '#F6F3EC');

  applyDocumentTheme('vienna');
  assert.equal(dataset.theme, 'vienna');
  assert.equal(themeColor, '#09090B');
});

test('V2 backend serves curated salons, tiered Gemini thinking levels, targeted replies, expandTurn validation, and roundStatus', async () => {
  const salons = getSalons();
  assert.equal(salons.length, 8);

  const resMasters = createMockRes();
  handleMasters(
    { method: 'GET', headers: {} } as unknown as http.IncomingMessage,
    resMasters as unknown as http.ServerResponse,
  );
  const mastersPayload = JSON.parse(resMasters.chunks.join('')) as { salons: unknown[] };
  assert.equal(mastersPayload.salons.length, 8);

  // Tiered Gemini 4 thinking levels preserve backward-compatible 'high' default
  assert.equal(buildGeminiGenerationConfig('gemini-4-hydrogen', 210).thinking_level, 'high');
  assert.equal(buildGeminiGenerationConfig('gemini-4-hydrogen', 160, 'low').thinking_level, 'low');
  assert.equal(buildGeminiGenerationConfig('gemini-4-hydrogen', 220, 'medium').thinking_level, 'medium');

  // Trivial greeting resolves to 1 speaker rather than forcing 2 thinkers to debate "你好"
  const greet = resolveSpeakers('你好', ['freud', 'jung', 'adler']);
  assert.equal(greet.speakers.length, 1);

  const limiter = new MemoryRateLimiter();

  // Explicit missing targetTurn returns HTTP 400
  const badTargetRes = createMockRes();
  await handleChat(
    {
      method: 'POST',
      headers: {},
      socket: { remoteAddress: '10.9.0.1' },
      body: {
        message: '继续聊',
        targetTurn: 't_nonexistent',
        history: [],
        provider: 'demo',
      },
    } as unknown as http.IncomingMessage,
    badTargetRes as unknown as http.ServerResponse,
    { demoDelayMs: 0, rateLimiter: limiter },
  );
  assert.equal(badTargetRes.statusCode, 400);

  // expandTurn: true with valid targetTurn generates 1 expanded turn by original speaker + complete roundStatus
  const expandRes = createMockRes();
  await handleChat(
    {
      method: 'POST',
      headers: {},
      socket: { remoteAddress: '10.9.0.2' },
      body: {
        message: '深入展开',
        expandTurn: true,
        targetTurn: 't_camus_1',
        thinkingTier: 'deep',
        activeMasterIds: ['nietzsche', 'camus'],
        history: [
          { role: 'user', content: '体面的生活为什么发空？' },
          {
            role: 'master',
            turnId: 't_camus_1',
            masterId: 'camus',
            masterName: '加缪',
            content: '荒诞不是逃避的理由。',
          },
        ],
        provider: 'demo',
      },
    } as unknown as http.IncomingMessage,
    expandRes as unknown as http.ServerResponse,
    { demoDelayMs: 0, rateLimiter: limiter },
  );
  assert.equal(expandRes.statusCode, 200);
  const expandEvents = expandRes.chunks
    .join('')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as StreamEvent);
  const doneTurn = expandEvents.find((e) => e.type === 'speaker_done');
  assert.ok(doneTurn && doneTurn.type === 'speaker_done');
  assert.equal(doneTurn.turn.masterId, 'camus');
  assert.equal(doneTurn.turn.roleTag, 'expand');
  const doneEv = expandEvents.find((e) => e.type === 'done');
  assert.ok(doneEv && doneEv.type === 'done');
  assert.equal(doneEv.roundStatus, 'complete');
  assert.deepEqual(doneEv.missingSpeakers, []);

  // Targeted debate reply ("请尼采回应加缪这一句")
  const targetedRes = createMockRes();
  await handleDebate(
    {
      method: 'POST',
      headers: {},
      socket: { remoteAddress: '10.9.0.3' },
      body: {
        topic: '体面的生活为什么发空？',
        targetTurn: 't_camus_1',
        preferredResponderId: 'nietzsche',
        thinkingTier: 'balanced',
        pinnedQuotes: ['t_camus_1'],
        activeMasterIds: ['nietzsche', 'camus', 'sartre'],
        history: [
          { role: 'user', content: '体面的生活为什么发空？' },
          {
            role: 'master',
            turnId: 't_camus_1',
            masterId: 'camus',
            masterName: '加缪',
            content: '荒诞不是逃避的理由。',
          },
        ],
        provider: 'demo',
      },
    } as unknown as http.IncomingMessage,
    targetedRes as unknown as http.ServerResponse,
    { demoDelayMs: 0, rateLimiter: limiter },
  );
  assert.equal(targetedRes.statusCode, 200);
  const targetedEvents = targetedRes.chunks
    .join('')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as StreamEvent);
  const targetedDone = targetedEvents.filter((e) => e.type === 'speaker_done');
  assert.equal(targetedDone.length, 1);
  assert.equal(targetedDone[0]?.type === 'speaker_done' && targetedDone[0].turn.masterId, 'nietzsche');
  assert.equal(targetedDone[0]?.type === 'speaker_done' && targetedDone[0].turn.replyTo?.turnId, 't_camus_1');
});

test('SeatCard 3D flip trigger deals all seats on room entry, flips only new seats on roster update, and stays calm on same-roster re-renders', () => {
  // Initial room entry flips all seated masters
  assert.deepEqual(
    computeSeatedFlipIds({
      prevRoomId: null,
      nextRoomId: 'psychology',
      prevMasterIds: [],
      nextMasterIds: ['freud', 'jung', 'adler'],
    }),
    ['freud', 'jung', 'adler'],
  );

  // Switching to a different room deals the new room's lineup
  assert.deepEqual(
    computeSeatedFlipIds({
      prevRoomId: 'psychology',
      nextRoomId: 'philosophy',
      prevMasterIds: ['freud', 'jung', 'adler'],
      nextMasterIds: ['nietzsche', 'sartre', 'camus'],
    }),
    ['nietzsche', 'sartre', 'camus'],
  );

  // Adding/swapping inside the same room flips ONLY the newly added masters
  assert.deepEqual(
    computeSeatedFlipIds({
      prevRoomId: 'philosophy',
      nextRoomId: 'philosophy',
      prevMasterIds: ['nietzsche', 'sartre', 'camus'],
      nextMasterIds: ['nietzsche', 'camus', 'kant'],
    }),
    ['kant'],
  );

  // Unrelated re-render with identical room & roster flips zero cards
  assert.deepEqual(
    computeSeatedFlipIds({
      prevRoomId: 'philosophy',
      nextRoomId: 'philosophy',
      prevMasterIds: ['nietzsche', 'camus', 'kant'],
      nextMasterIds: ['nietzsche', 'camus', 'kant'],
    }),
    [],
  );
});

test('Collector card serial numbers use the full catalog order across rooms and roster changes', () => {
  const res = createMockRes();
  handleMasters({ method: 'GET', headers: {} } as http.IncomingMessage, res as unknown as http.ServerResponse);

  const { masters } = JSON.parse(res.chunks.join('')) as { masters: MasterProfile[] };
  assert.equal(masters.length, 40);
  assert.equal(getCollectorNumber(masters, masters[0]!.id), '01');
  assert.equal(getCollectorNumber(masters, 'nietzsche'), '11');
  assert.equal(getCollectorNumber(masters, masters[39]!.id), '40');
  assert.equal(getCollectorNumber([], 'nietzsche'), undefined);
});
