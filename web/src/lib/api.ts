import type {
  ChatSession,
  MasterId,
  ProviderKind,
  RoundStatus,
  SafetyState,
  StreamEvent,
} from '../types';
import { getSessionSafetyState } from './safety';
import { makeExcerpt } from './utils';

const MAX_HISTORY_FOR_API = 18;
const MAX_HISTORY_ITEM_CHARS = 1500;
const MAX_HISTORY_BYTES = 48_000;

export interface ApiHistoryItem {
  role: 'user' | 'master' | 'crisis' | 'clarify';
  turnId?: string;
  masterId?: MasterId;
  masterName?: string;
  content: string;
}

export function buildRequestHeaders(options: {
  provider: ProviderKind;
  apiKeys: { gemini: string; openai: string };
  passcode: string;
  requestId?: string;
}): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.requestId?.trim()) {
    headers['X-Request-Id'] = options.requestId.trim();
  }
  const activeKey =
    options.provider === 'gemini'
      ? options.apiKeys.gemini
      : options.provider === 'openai'
        ? options.apiKeys.openai
        : '';
  if (activeKey.trim()) {
    headers['X-Provider-Api-Key'] = activeKey.trim();
  }
  if (options.passcode.trim()) {
    headers['X-Access-Passcode'] = encodeURIComponent(options.passcode.trim());
  }
  return headers;
}

/**
 * Extracts bounded UTF-8 history for API payloads while guaranteeing preservation of:
 * 1) active safety markers (`crisis` / `clarify`),
 * 2) an explicitly targeted turn (`targetTurnId`) if older than the trailing window, and
 * 3) pinned turns ("留在桌上") when present in the session.
 */
export function extractHistoryForApi(
  session: Pick<ChatSession, 'items' | 'pinnedQuotes'>,
  browserSafetyState: SafetyState = 'none',
  options?: { targetTurnId?: string },
): ApiHistoryItem[] {
  const sessionSafety = getSessionSafetyState(session);
  const hasCrisis = browserSafetyState === 'crisis' || sessionSafety === 'crisis';
  const hasClarify = !hasCrisis && (browserSafetyState === 'clarify' || sessionSafety === 'clarify');

  const eligible = (session.items ?? []).filter(
    (i) =>
      !i.interrupted &&
      (i.role === 'user' || i.role === 'master' || i.role === 'crisis' || i.role === 'clarify'),
  );

  const toApiItem = (i: (typeof eligible)[number]): ApiHistoryItem => ({
    role: i.role as ApiHistoryItem['role'],
    turnId: i.turnId,
    masterId: i.masterId,
    masterName: i.shortName || i.masterName,
    content: String(i.content ?? '').slice(0, MAX_HISTORY_ITEM_CHARS),
  });

  const recent = eligible.slice(-MAX_HISTORY_FOR_API).map(toApiItem);

  const protectedIds = new Set<string>();
  if (options?.targetTurnId) protectedIds.add(options.targetTurnId);
  for (const pin of session.pinnedQuotes ?? []) {
    if (pin.turnId) protectedIds.add(pin.turnId);
  }

  for (const turnId of protectedIds) {
    if (!recent.some((item) => item.turnId === turnId)) {
      const older = eligible.find((item) => item.turnId === turnId);
      if (older) {
        recent.unshift(toApiItem(older));
      }
    }
  }

  if (hasCrisis && !recent.some((i) => i.role === 'crisis')) {
    recent.unshift({ role: 'crisis', content: '危机安全暂停' });
  } else if (hasClarify && getSessionSafetyState({ items: recent }) !== 'clarify') {
    recent.push({ role: 'clarify', content: '安全确认暂停' });
  }

  const encoder = new TextEncoder();
  while (recent.length > 1 && encoder.encode(JSON.stringify(recent)).length > MAX_HISTORY_BYTES) {
    const dropIdx = recent.findIndex(
      (item) =>
        item.role !== 'crisis' &&
        item.role !== 'clarify' &&
        (!item.turnId || !protectedIds.has(item.turnId)),
    );
    if (dropIdx === -1) break;
    recent.splice(dropIdx, 1);
  }

  return recent;
}

/**
 * Generates a compact, deterministic local summary when a conversation grows beyond 12 turns
 * so early themes stay visible in context without an extra model round-trip.
 */
export function buildLocalSessionSummary(session: ChatSession): string | undefined {
  const conversational = session.items.filter(
    (i) => !i.interrupted && (i.role === 'user' || i.role === 'master'),
  );
  if (conversational.length <= 12) return session.sessionSummary;

  const earlier = conversational.slice(0, conversational.length - 10);
  const userTopics = earlier
    .filter((i) => i.role === 'user')
    .slice(0, 3)
    .map((i) => `「${makeExcerpt(i.content, 36)}」`);
  const keyMasterPoints = earlier
    .filter((i) => i.role === 'master')
    .slice(-3)
    .map((i) => `${i.shortName || i.masterName || '嘉宾'}：${makeExcerpt(i.content, 44)}`);

  const parts: string[] = [];
  if (session.salonTitle) parts.push(`本场主题：${session.salonTitle}`);
  if (userTopics.length > 0) parts.push(`早期提问：${userTopics.join('；')}`);
  if (keyMasterPoints.length > 0) parts.push(`早期观点：${keyMasterPoints.join(' / ')}`);

  const summary = parts.join('\n').slice(0, 750);
  return summary || undefined;
}

export interface StreamConsumeResult {
  sawDone: boolean;
  roundStatus: RoundStatus;
  missingSpeakers: MasterId[];
  plannedSpeakers: MasterId[];
  completedSpeakers: MasterId[];
}

export async function consumeNdjsonStream(
  response: Response,
  onEvent: (event: StreamEvent) => void,
): Promise<StreamConsumeResult> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('浏览器不支持流式读取响应。');
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let sawDone = false;
  let roundStatus: RoundStatus | undefined;
  let missingSpeakers: MasterId[] = [];
  let plannedSpeakers: MasterId[] = [];
  const completedSet = new Set<MasterId>();

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const event = JSON.parse(trimmed) as StreamEvent;
    if (event.type === 'meta') {
      plannedSpeakers = event.speakers ?? [];
    } else if (event.type === 'speaker_done') {
      completedSet.add(event.turn.masterId);
    } else if (event.type === 'done') {
      sawDone = true;
      roundStatus = event.roundStatus;
      missingSpeakers = event.missingSpeakers ?? [];
    }
    onEvent(event);
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      processLine(buffer);
    }
  } finally {
    reader.releaseLock();
  }

  const completedSpeakers = Array.from(completedSet);
  const computedMissing =
    missingSpeakers.length > 0
      ? missingSpeakers
      : plannedSpeakers.filter((id) => !completedSet.has(id));

  if (!sawDone) {
    return {
      sawDone: false,
      roundStatus: completedSpeakers.length > 0 ? 'partial' : 'failed',
      missingSpeakers: computedMissing,
      plannedSpeakers,
      completedSpeakers,
    };
  }

  const finalStatus: RoundStatus =
    roundStatus ??
    (computedMissing.length === 0
      ? 'complete'
      : completedSpeakers.length > 0
        ? 'partial'
        : 'failed');

  return {
    sawDone: true,
    roundStatus: finalStatus,
    missingSpeakers: computedMissing,
    plannedSpeakers,
    completedSpeakers,
  };
}
