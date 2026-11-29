import type http from 'node:http';
import {
  defaultRateLimiter,
  extractClientIp,
  getRateLimitConfig,
  isPasscodeRequired,
  isPublicDeployment,
  type MemoryRateLimiter,
  verifyAccessPasscode,
} from './guardrails.js';
import {
  getDefaultActiveMasterIds,
  getMasterById,
  getMasters,
  getRooms,
  getSalons,
  isValidMasterId,
  isValidRoomId,
} from './personas.js';
import {
  getDefaultGeminiModel,
  getDefaultOpenAiBaseUrl,
  getDefaultOpenAiModel,
  sanitizeBaseUrlForClient,
  validateOpenAiBaseUrl,
} from './providers.js';
import { runChatRound, runDebateRound } from './roundtable.js';
import { classifySingleMessage, NON_CLINICAL_DISCLAIMER } from './safety.js';
import type {
  ChatMode,
  HistoryItem,
  MasterId,
  PinnedQuoteInput,
  ProviderKind,
  RoomId,
  StreamEvent,
  TargetTurnRef,
  ThinkingTier,
} from './types.js';

export const MAX_BODY_BYTES = 100 * 1024;
const MAX_MESSAGE_CHARS = 4000;
const MAX_HISTORY_ITEMS = 40;
const MAX_PINNED_QUOTES = 5;

export interface HandlerOptions {
  demoDelayMs?: number;
  rateLimiter?: MemoryRateLimiter;
}

type MaybeParsedRequest = http.IncomingMessage & { body?: unknown };

export function applySecurityHeaders(res: http.ServerResponse): void {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

export function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders?: Record<string, string>,
): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

/**
 * Supports both raw Node HTTP streams (local server) and pre-parsed `req.body` (Vercel Node runtime),
 * enforcing a consistent 100 KiB limit across both via Content-Length + UTF-8 byte checks.
 */
export async function readJsonBody(req: MaybeParsedRequest): Promise<Record<string, unknown>> {
  const rawContentLength = req.headers?.['content-length'];
  if (typeof rawContentLength === 'string') {
    const declared = Number(rawContentLength);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      throw Object.assign(new Error('请求体过大（上限 100KB）'), { statusCode: 413 });
    }
  }

  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        throw Object.assign(new Error('请求体过大（上限 100KB）'), { statusCode: 413 });
      }
      if (!req.body.trim()) return {};
      try {
        const parsed = JSON.parse(req.body);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw Object.assign(new Error('请求体必须是 JSON 对象'), { statusCode: 400 });
        }
        return parsed as Record<string, unknown>;
      } catch (err) {
        if ((err as { statusCode?: number }).statusCode) throw err;
        throw Object.assign(new Error('JSON 格式无效'), { statusCode: 400 });
      }
    }
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > MAX_BODY_BYTES) {
        throw Object.assign(new Error('请求体过大（上限 100KB）'), { statusCode: 413 });
      }
      const raw = req.body.toString('utf8').trim();
      if (!raw) return {};
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw Object.assign(new Error('请求体必须是 JSON 对象'), { statusCode: 400 });
        }
        return parsed as Record<string, unknown>;
      } catch (err) {
        if ((err as { statusCode?: number }).statusCode) throw err;
        throw Object.assign(new Error('JSON 格式无效'), { statusCode: 400 });
      }
    }
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
      const size = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (size > MAX_BODY_BYTES) {
        throw Object.assign(new Error('请求体过大（上限 100KB）'), { statusCode: 413 });
      }
      return req.body as Record<string, unknown>;
    }
    throw Object.assign(new Error('请求体必须是 JSON 对象'), { statusCode: 400 });
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        req.pause();
        reject(Object.assign(new Error('请求体过大（上限 100KB）'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(Object.assign(new Error('请求体必须是 JSON 对象'), { statusCode: 400 }));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(Object.assign(new Error('JSON 格式无效'), { statusCode: 400 }));
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

/**
 * Sanitizes history and preserves any crisis pause state even when older entries exceed MAX_HISTORY_ITEMS.
 */
function sanitizeHistory(raw: unknown): HistoryItem[] {
  if (!Array.isArray(raw)) return [];

  let sawPriorCrisis = false;
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    if (rec.role === 'crisis') {
      sawPriorCrisis = true;
      break;
    }
    if (rec.role === 'user' && typeof rec.content === 'string' && classifySingleMessage(rec.content) === 'crisis') {
      sawPriorCrisis = true;
      break;
    }
  }

  const items: HistoryItem[] = [];
  for (const entry of raw.slice(-MAX_HISTORY_ITEMS)) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const role =
      record.role === 'user' ||
      record.role === 'master' ||
      record.role === 'crisis' ||
      record.role === 'clarify'
        ? record.role
        : null;
    const content = typeof record.content === 'string' ? record.content.trim().slice(0, 2000) : '';
    if (!role || !content) continue;
    const masterId =
      typeof record.masterId === 'string' && isValidMasterId(record.masterId)
        ? record.masterId
        : undefined;
    const masterName = typeof record.masterName === 'string' ? record.masterName.slice(0, 40) : undefined;
    const turnId = typeof record.turnId === 'string' ? record.turnId.slice(0, 64) : undefined;
    items.push({ role, content, masterId, masterName, turnId });
  }

  if (sawPriorCrisis && !items.some((i) => i.role === 'crisis')) {
    items.unshift({ role: 'crisis', content: '危机安全暂停' });
  }

  return items;
}

function sanitizeRoomId(raw: unknown): RoomId {
  return typeof raw === 'string' && isValidRoomId(raw) ? raw : 'psychology';
}

function sanitizeMasterIds(raw: unknown, roomId: RoomId): MasterId[] {
  if (!Array.isArray(raw)) return getDefaultActiveMasterIds(roomId);
  const valid: MasterId[] = [];
  for (const id of raw) {
    if (typeof id === 'string' && isValidMasterId(id) && !valid.includes(id)) {
      valid.push(id);
    }
  }
  return valid.length > 0 ? valid.slice(0, 5) : getDefaultActiveMasterIds(roomId);
}

function sanitizeOptionalMasterList(raw: unknown): MasterId[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid: MasterId[] = [];
  for (const id of raw) {
    if (typeof id === 'string' && isValidMasterId(id) && !valid.includes(id)) {
      valid.push(id);
    }
  }
  return valid.length > 0 ? valid.slice(0, 5) : undefined;
}

function sanitizeProvider(raw: unknown): ProviderKind {
  if (raw === 'gemini' || raw === 'openai' || raw === 'demo') return raw;
  return 'demo';
}

function sanitizeMode(raw: unknown): ChatMode {
  return raw === 'parallel' ? 'parallel' : 'roundtable';
}

function sanitizeThinkingTier(raw: unknown): ThinkingTier | undefined {
  if (raw === 'quick' || raw === 'balanced' || raw === 'deep') return raw;
  return undefined;
}

function resolveTargetTurnFromHistory(rawTarget: unknown, history: HistoryItem[]): TargetTurnRef | null | undefined {
  if (rawTarget === undefined || rawTarget === null || rawTarget === '') return undefined;
  if (typeof rawTarget !== 'string') return null;
  const targetId = rawTarget.trim().slice(0, 64);
  if (!targetId) return undefined;
  const matched = history.find((item) => item.role === 'master' && item.turnId === targetId);
  if (!matched) return null;
  const shortName =
    matched.masterName ||
    (matched.masterId ? getMasterById(matched.masterId)?.shortName : undefined) ||
    '嘉宾';
  return {
    turnId: targetId,
    masterId: matched.masterId,
    shortName,
    content: matched.content,
  };
}

function sanitizePinnedQuotes(raw: unknown, history: HistoryItem[]): PinnedQuoteInput[] {
  if (!Array.isArray(raw)) return [];
  const results: PinnedQuoteInput[] = [];
  const seenKeys = new Set<string>();

  for (const entry of raw) {
    if (results.length >= MAX_PINNED_QUOTES) break;
    if (typeof entry === 'string') {
      const turnId = entry.trim().slice(0, 64);
      if (!turnId || seenKeys.has(turnId)) continue;
      const matched = history.find((item) => item.role === 'master' && item.turnId === turnId);
      if (!matched) continue;
      seenKeys.add(turnId);
      results.push({
        turnId,
        speakerName:
          matched.masterName ||
          (matched.masterId ? getMasterById(matched.masterId)?.shortName : undefined) ||
          '嘉宾',
        content: matched.content.slice(0, 320),
      });
    } else if (entry && typeof entry === 'object') {
      const rec = entry as Record<string, unknown>;
      const turnId = typeof rec.turnId === 'string' ? rec.turnId.trim().slice(0, 64) : undefined;
      const note = typeof rec.note === 'string' ? rec.note.trim().slice(0, 140) : undefined;
      const matched = turnId
        ? history.find((item) => item.role === 'master' && item.turnId === turnId)
        : undefined;
      const speakerName = matched
        ? matched.masterName ||
          (matched.masterId ? getMasterById(matched.masterId)?.shortName : undefined) ||
          '嘉宾'
        : typeof rec.speakerName === 'string'
          ? rec.speakerName.trim().slice(0, 40)
          : '';
      const content = matched
        ? matched.content.slice(0, 320)
        : typeof rec.content === 'string'
          ? rec.content.trim().slice(0, 320)
          : '';
      if (!speakerName || !content) continue;
      const key = turnId || `${speakerName}:${content.slice(0, 48)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      results.push({ turnId, speakerName, content, note: note || undefined });
    }
  }
  return results;
}

/**
 * Applies rate limiting BEFORE passcode verification so wrong-passcode bursts are throttled too.
 */
function enforceRateLimitAndPasscode(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  limiter: MemoryRateLimiter,
): boolean {
  const { maxRequests, windowMs } = getRateLimitConfig();
  const ip = extractClientIp(req);
  const decision = limiter.check(ip, maxRequests, windowMs);
  if (!decision.allowed) {
    sendJson(
      res,
      429,
      {
        error: `请求过于频繁，请在 ${decision.retryAfterSeconds} 秒后再试。`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: decision.retryAfterSeconds,
      },
      { 'Retry-After': String(decision.retryAfterSeconds) },
    );
    return false;
  }

  const passcodeHeader = req.headers['x-access-passcode'];
  const candidate = typeof passcodeHeader === 'string' ? passcodeHeader : undefined;
  if (!verifyAccessPasscode(candidate)) {
    sendJson(res, 401, {
      error: '需要有效的沙龙访问口令。请在输入框上方或「模型设置」中输入口令后重试。',
      code: 'PASSCODE_REQUIRED',
    });
    return false;
  }

  return true;
}

export function handleHealth(req: http.IncomingMessage, res: http.ServerResponse): void {
  applySecurityHeaders(res);
  if ((req.method ?? 'GET') !== 'GET') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }
  sendJson(res, 200, { ok: true, status: 'healthy' });
}

export function handleMasters(req: http.IncomingMessage, res: http.ServerResponse): void {
  applySecurityHeaders(res);
  if ((req.method ?? 'GET') !== 'GET') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }
  sendJson(res, 200, {
    rooms: getRooms(),
    masters: getMasters(),
    salons: getSalons(),
    config: {
      hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
      hasServerOpenAiKey: Boolean(process.env.OPENAI_API_KEY?.trim()),
      defaultGeminiModel: getDefaultGeminiModel(),
      defaultOpenAiModel: getDefaultOpenAiModel(),
      defaultOpenAiBaseUrl: sanitizeBaseUrlForClient(getDefaultOpenAiBaseUrl()),
      requiresPasscode: isPasscodeRequired(),
      isPublicDeployment: isPublicDeployment(),
      disclaimer: NON_CLINICAL_DISCLAIMER,
    },
  });
}

async function handleRoundtableEndpoint(
  kind: 'chat' | 'debate',
  req: MaybeParsedRequest,
  res: http.ServerResponse,
  options?: HandlerOptions,
): Promise<void> {
  applySecurityHeaders(res);
  if ((req.method ?? 'GET') !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  const limiter = options?.rateLimiter ?? defaultRateLimiter;
  if (!enforceRateLimitAndPasscode(req, res, limiter)) {
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const statusCode = (err as { statusCode?: number }).statusCode ?? 400;
    const message = err instanceof Error ? err.message : '请求解析失败';
    sendJson(
      res,
      statusCode,
      { error: message },
      statusCode === 413 ? { Connection: 'close' } : undefined,
    );
    return;
  }

  const provider = sanitizeProvider(body.provider);
  const model = typeof body.model === 'string' ? body.model.trim().slice(0, 120) : undefined;
  const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim().slice(0, 300) : undefined;
  const apiKeyHeader = req.headers['x-provider-api-key'];
  const apiKey = typeof apiKeyHeader === 'string' ? apiKeyHeader.trim().slice(0, 300) : undefined;

  if (provider === 'openai' && baseUrl) {
    try {
      validateOpenAiBaseUrl(baseUrl);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : '接口地址无效' });
      return;
    }
  }

  const roomId = sanitizeRoomId(body.roomId);
  const activeMasterIds = sanitizeMasterIds(body.activeMasterIds, roomId);
  const history = sanitizeHistory(body.history);
  const thinkingTier = sanitizeThinkingTier(body.thinkingTier);
  const pinnedQuotes = sanitizePinnedQuotes(body.pinnedQuotes, history);
  const targetTurn = resolveTargetTurnFromHistory(body.targetTurn, history);
  const preferredResponderId =
    typeof body.preferredResponderId === 'string' && isValidMasterId(body.preferredResponderId)
      ? body.preferredResponderId
      : undefined;
  const sessionSummary =
    typeof body.sessionSummary === 'string' ? body.sessionSummary.trim().slice(0, 800) : undefined;
  const retrySpeakerIds = sanitizeOptionalMasterList(body.retrySpeakerIds);
  const demoDelayMs = options?.demoDelayMs ?? 180;

  if (targetTurn === null) {
    sendJson(res, 400, { error: '指定的回应目标不在当前对话记录中。' });
    return;
  }

  if (kind === 'chat') {
    const expandTurn = body.expandTurn === true;
    if (expandTurn && (!targetTurn || !targetTurn.masterId)) {
      sendJson(res, 400, { error: '深入展开需要指定一条有效的嘉宾发言。' });
      return;
    }

    const rawMsg = typeof body.message === 'string' ? body.message.trim() : '';
    const message = rawMsg || (expandTurn ? '深入展开' : '');
    if (!message) {
      sendJson(res, 400, { error: '请输入你想与大师讨论的内容。' });
      return;
    }
    if (message.length > MAX_MESSAGE_CHARS) {
      sendJson(res, 400, { error: `单条消息过长，请控制在 ${MAX_MESSAGE_CHARS} 字以内。` });
      return;
    }

    const mode = sanitizeMode(body.mode);
    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Content-Type-Options': 'nosniff',
    });

    const emit = (event: StreamEvent) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(event)}\n`);
      }
    };

    try {
      await runChatRound({
        message,
        roomId,
        activeMasterIds,
        mode,
        history,
        providerConfig: { provider, apiKey, model, baseUrl },
        thinkingTier,
        pinnedQuotes,
        targetTurn,
        preferredResponderId,
        expandTurn,
        sessionSummary,
        retrySpeakerIds,
        onEvent: emit,
        signal: abortController.signal,
        demoDelayMs,
      });
    } catch (err) {
      if (!abortController.signal.aborted) {
        emit({ type: 'error', message: err instanceof Error ? err.message : '生成回复时发生错误' });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
    return;
  }

  if (activeMasterIds.length < 2 && !preferredResponderId) {
    sendJson(res, 400, { error: '开启圆桌交锋至少需要选择 2 位在席大师。' });
    return;
  }
  const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, MAX_MESSAGE_CHARS) : undefined;
  const debateRound =
    typeof body.debateRound === 'number' && Number.isInteger(body.debateRound) && body.debateRound >= 0
      ? body.debateRound
      : undefined;

  if (!topic && history.length === 0) {
    sendJson(res, 400, { error: '请先发送一个议题，再邀请在席大师展开交锋。' });
    return;
  }

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Content-Type-Options': 'nosniff',
  });

  const emit = (event: StreamEvent) => {
    if (!res.writableEnded) {
      res.write(`${JSON.stringify(event)}\n`);
    }
  };

  try {
    await runDebateRound({
      topic,
      roomId,
      debateRound,
      activeMasterIds,
      history,
      providerConfig: { provider, apiKey, model, baseUrl },
      thinkingTier,
      pinnedQuotes,
      targetTurn,
      preferredResponderId,
      sessionSummary,
      onEvent: emit,
      signal: abortController.signal,
      demoDelayMs,
    });
  } catch (err) {
    if (!abortController.signal.aborted) {
      emit({ type: 'error', message: err instanceof Error ? err.message : '发起交锋时发生错误' });
    }
  } finally {
    if (!res.writableEnded) res.end();
  }
}

export async function handleChat(
  req: MaybeParsedRequest,
  res: http.ServerResponse,
  options?: HandlerOptions,
): Promise<void> {
  await handleRoundtableEndpoint('chat', req, res, options);
}

export async function handleDebate(
  req: MaybeParsedRequest,
  res: http.ServerResponse,
  options?: HandlerOptions,
): Promise<void> {
  await handleRoundtableEndpoint('debate', req, res, options);
}
