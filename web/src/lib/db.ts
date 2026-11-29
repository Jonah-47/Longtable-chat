import type {
  AppPreferences,
  ChatSession,
  MasterId,
  PinnedQuote,
  RoomId,
  RoomProfile,
  SafetyState,
  SessionItem,
} from '../types';
import { createId, normalizeTheme, sanitizeClientBaseUrl } from './utils';
import {
  type ClientObservabilityLog,
  monitorIndexedDbOp,
  registerTelemetrySinks,
} from './telemetry';

export const V1_STORAGE_SESSIONS_KEY = 'psych_masters_sessions_v1';
export const V1_STORAGE_PREFS_KEY = 'psych_masters_prefs_v1';

const DB_NAME = 'longtable_archive_v2';
const DB_VERSION = 2;
const STORE_SESSIONS = 'sessions';
const STORE_META = 'meta';
const STORE_OBS_LOGS = 'obs_logs';
const MAX_PERSISTED_OBS_LOGS = 500;
const META_PREFS_KEY = 'prefs';
const META_MIGRATED_KEY = 'v1_migrated';

export const DEFAULT_ROOM_ROSTERS: Record<RoomId, MasterId[]> = {
  psychology: ['freud', 'jung', 'adler'],
  philosophy: ['nietzsche', 'sartre', 'camus'],
  literature: ['tolstoy', 'tagore', 'dostoevsky'],
  crossover: ['freud', 'camus', 'kafka'],
};

export function createDefaultPreferences(): AppPreferences {
  return {
    currentRoomId: 'psychology',
    roomActiveMasterIds: {
      psychology: [...DEFAULT_ROOM_ROSTERS.psychology],
      philosophy: [...DEFAULT_ROOM_ROSTERS.philosophy],
      literature: [...DEFAULT_ROOM_ROSTERS.literature],
      crossover: [...DEFAULT_ROOM_ROSTERS.crossover],
    },
    mode: 'roundtable',
    thinkingTier: 'balanced',
    theme: 'paper',
    browserSafetyState: 'none',
    provider: 'demo',
    providerExplicitlyChosen: false,
    geminiModel: '',
    openaiModel: '',
    openaiBaseUrl: '',
  };
}

function isRoomId(val: unknown): val is RoomId {
  return val === 'psychology' || val === 'philosophy' || val === 'literature' || val === 'crossover';
}

function isSafetyState(val: unknown): val is SafetyState {
  return val === 'none' || val === 'clarify' || val === 'crisis';
}

function sanitizeSession(raw: unknown): ChatSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : createId();
  const roomId: RoomId = isRoomId(r.roomId) ? r.roomId : 'psychology';
  const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 80) : '长桌对话';
  const updatedAt = typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now();
  const seatedMasterIds =
    Array.isArray(r.seatedMasterIds) && r.seatedMasterIds.length > 0
      ? r.seatedMasterIds.filter((x): x is string => typeof x === 'string').slice(0, 5)
      : [...DEFAULT_ROOM_ROSTERS[roomId]];

  const items: SessionItem[] = Array.isArray(r.items)
    ? r.items
        .filter((it): it is SessionItem => Boolean(it && typeof it === 'object' && typeof (it as SessionItem).content === 'string'))
        .map((it) => ({ ...it }))
    : [];

  const pinnedQuotes: PinnedQuote[] = Array.isArray(r.pinnedQuotes)
    ? r.pinnedQuotes
        .filter(
          (p): p is PinnedQuote =>
            Boolean(p && typeof p === 'object' && typeof (p as PinnedQuote).content === 'string'),
        )
        .slice(0, 12)
    : [];

  return {
    id,
    roomId,
    title,
    updatedAt,
    seatedMasterIds,
    salonId: typeof r.salonId === 'string' ? r.salonId : undefined,
    salonTitle: typeof r.salonTitle === 'string' ? r.salonTitle : undefined,
    lastTopic: typeof r.lastTopic === 'string' ? r.lastTopic : undefined,
    debateCount: typeof r.debateCount === 'number' && Number.isInteger(r.debateCount) ? r.debateCount : 0,
    pinnedQuotes,
    sessionSummary: typeof r.sessionSummary === 'string' ? r.sessionSummary : undefined,
    partialRecovery:
      r.partialRecovery && typeof r.partialRecovery === 'object'
        ? (r.partialRecovery as ChatSession['partialRecovery'])
        : null,
    items,
  };
}

function sanitizePreferences(raw: unknown): AppPreferences {
  const base = createDefaultPreferences();
  if (!raw || typeof raw !== 'object') return base;
  const p = raw as Record<string, unknown>;

  if (isRoomId(p.currentRoomId)) base.currentRoomId = p.currentRoomId;
  if (p.roomActiveMasterIds && typeof p.roomActiveMasterIds === 'object') {
    const map = p.roomActiveMasterIds as Record<string, unknown>;
    for (const rid of ['psychology', 'philosophy', 'literature', 'crossover'] as RoomId[]) {
      if (Array.isArray(map[rid]) && map[rid].length > 0) {
        base.roomActiveMasterIds[rid] = (map[rid] as unknown[])
          .filter((id): id is string => typeof id === 'string')
          .slice(0, 5);
      }
    }
  }
  if (Array.isArray(p.activeMasterIds) && p.activeMasterIds.length > 0 && !p.roomActiveMasterIds) {
    base.roomActiveMasterIds.psychology = (p.activeMasterIds as unknown[])
      .filter((id): id is string => typeof id === 'string')
      .slice(0, 5);
  }
  if (p.mode === 'roundtable' || p.mode === 'parallel') base.mode = p.mode;
  if (p.thinkingTier === 'quick' || p.thinkingTier === 'balanced' || p.thinkingTier === 'deep') {
    base.thinkingTier = p.thinkingTier;
  }
  if (p.theme === 'vienna' || p.theme === 'paper' || p.theme === 'apple') {
    base.theme = normalizeTheme(p.theme);
  }
  if (isSafetyState(p.browserSafetyState)) base.browserSafetyState = p.browserSafetyState;
  if (p.provider === 'demo' || p.provider === 'gemini' || p.provider === 'openai') {
    base.provider = p.provider;
    base.providerExplicitlyChosen =
      typeof p.providerExplicitlyChosen === 'boolean' ? p.providerExplicitlyChosen : true;
  }
  if (typeof p.geminiModel === 'string') base.geminiModel = p.geminiModel.trim();
  if (typeof p.openaiModel === 'string') base.openaiModel = p.openaiModel.trim();
  if (typeof p.openaiBaseUrl === 'string') base.openaiBaseUrl = sanitizeClientBaseUrl(p.openaiBaseUrl);

  return base;
}

function openArchiveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
      if (!db.objectStoreNames.contains(STORE_OBS_LOGS)) {
        db.createObjectStore(STORE_OBS_LOGS, { autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function idbReq<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function waitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function readV1LocalStorageSnapshot(): { prefs: AppPreferences | null; sessions: ChatSession[] } {
  let prefs: AppPreferences | null = null;
  const sessions: ChatSession[] = [];
  if (typeof localStorage === 'undefined') return { prefs, sessions };

  try {
    const rawPrefs = localStorage.getItem(V1_STORAGE_PREFS_KEY);
    if (rawPrefs) {
      prefs = sanitizePreferences(JSON.parse(rawPrefs));
    }
  } catch {
    // ignore malformed v1 prefs
  }

  try {
    const rawSessions = localStorage.getItem(V1_STORAGE_SESSIONS_KEY);
    if (rawSessions) {
      const parsed = JSON.parse(rawSessions);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const clean = sanitizeSession(item);
          if (clean) {
            if (prefs?.roomActiveMasterIds[clean.roomId]) {
              clean.seatedMasterIds = [...prefs.roomActiveMasterIds[clean.roomId]];
            }
            sessions.push(clean);
          }
        }
      }
    }
  } catch {
    // ignore malformed v1 sessions
  }

  return { prefs, sessions };
}

export interface ArchiveBootstrapResult {
  prefs: AppPreferences;
  sessions: ChatSession[];
  migratedFromV1: boolean;
  storageError?: string;
}

/**
 * Loads archive from IndexedDB, running an atomic, idempotent one-time migration
 * from V1 localStorage (`psych_masters_*_v1`) when present. On failure, keeps V1
 * localStorage untouched and returns a non-fatal notice.
 */
export async function appendTelemetryLogToArchive(entry: ClientObservabilityLog): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openArchiveDb();
    try {
      if (!db.objectStoreNames.contains(STORE_OBS_LOGS)) return;
      const tx = db.transaction(STORE_OBS_LOGS, 'readwrite');
      const store = tx.objectStore(STORE_OBS_LOGS);
      store.add(entry);
      const count = await idbReq(store.count());
      if (count > MAX_PERSISTED_OBS_LOGS) {
        const overflow = count - MAX_PERSISTED_OBS_LOGS;
        const keys = await idbReq(store.getAllKeys(undefined, overflow));
        for (const key of keys) {
          store.delete(key);
        }
      }
      await waitTx(tx);
    } finally {
      db.close();
    }
  } catch {
    // Telemetry storage must never disturb business flows
  }
}

export async function readTelemetryLogsFromArchive(): Promise<ClientObservabilityLog[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const db = await openArchiveDb();
    try {
      if (!db.objectStoreNames.contains(STORE_OBS_LOGS)) return [];
      const tx = db.transaction(STORE_OBS_LOGS, 'readonly');
      const rows = await idbReq(tx.objectStore(STORE_OBS_LOGS).getAll());
      await waitTx(tx);
      return Array.isArray(rows) ? (rows as ClientObservabilityLog[]) : [];
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export async function clearTelemetryLogsFromArchive(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openArchiveDb();
    try {
      if (!db.objectStoreNames.contains(STORE_OBS_LOGS)) return;
      const tx = db.transaction(STORE_OBS_LOGS, 'readwrite');
      tx.objectStore(STORE_OBS_LOGS).clear();
      await waitTx(tx);
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

registerTelemetrySinks({
  persist: appendTelemetryLogToArchive,
  readAll: readTelemetryLogsFromArchive,
  clearAll: clearTelemetryLogsFromArchive,
});

export async function loadArchiveWithMigration(): Promise<ArchiveBootstrapResult> {
  try {
    const db = await openArchiveDb();
    try {
      const { existingSessionsRaw, existingPrefsRaw, migratedFlag } = await monitorIndexedDbOp(
        {
          operation: 'SELECT',
          table: 'sessions,meta',
          sql: 'SELECT * FROM sessions; SELECT value FROM meta WHERE key IN ($1, $2)',
          params: [META_PREFS_KEY, META_MIGRATED_KEY],
        },
        async () => {
          const readTx = db.transaction([STORE_SESSIONS, STORE_META], 'readonly');
          const [sRaw, pRaw, mFlag] = await Promise.all([
            idbReq(readTx.objectStore(STORE_SESSIONS).getAll()),
            idbReq(readTx.objectStore(STORE_META).get(META_PREFS_KEY)),
            idbReq(readTx.objectStore(STORE_META).get(META_MIGRATED_KEY)),
          ]);
          await waitTx(readTx);
          return { existingSessionsRaw: sRaw, existingPrefsRaw: pRaw, migratedFlag: mFlag };
        },
      );

      if (migratedFlag) {
        const sessions = (existingSessionsRaw as unknown[])
          .map(sanitizeSession)
          .filter((s): s is ChatSession => Boolean(s))
          .sort((a, b) => b.updatedAt - a.updatedAt);
        const prefs = sanitizePreferences(existingPrefsRaw);
        return { prefs, sessions, migratedFromV1: false };
      }

      const v1 = readV1LocalStorageSnapshot();
      const mergedPrefs = v1.prefs ? sanitizePreferences(v1.prefs) : sanitizePreferences(existingPrefsRaw);

      const sessionMap = new Map<string, ChatSession>();
      for (const s of v1.sessions) sessionMap.set(s.id, s);
      for (const raw of existingSessionsRaw as unknown[]) {
        const s = sanitizeSession(raw);
        if (s) sessionMap.set(s.id, s);
      }

      await monitorIndexedDbOp(
        {
          operation: 'TX',
          table: 'sessions,meta',
          sql: 'BEGIN; UPSERT sessions (count=$1); UPSERT meta (prefs, v1_migrated); COMMIT',
          params: [sessionMap.size, v1.sessions.length],
        },
        async () => {
          const writeTx = db.transaction([STORE_SESSIONS, STORE_META], 'readwrite');
          const sessStore = writeTx.objectStore(STORE_SESSIONS);
          const metaStore = writeTx.objectStore(STORE_META);

          for (const session of sessionMap.values()) {
            sessStore.put(session);
          }
          metaStore.put(mergedPrefs, META_PREFS_KEY);
          metaStore.put({ migratedAt: Date.now(), count: v1.sessions.length }, META_MIGRATED_KEY);
          await waitTx(writeTx);
        },
      );

      // Clear legacy V1 localStorage copies only AFTER IndexedDB commit succeeds so deleted
      // conversations can never resurrect if IndexedDB later becomes unavailable.
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.removeItem(V1_STORAGE_SESSIONS_KEY);
          localStorage.removeItem(V1_STORAGE_PREFS_KEY);
        } catch {
          // ignore storage cleanup errors
        }
      }

      const sessions = Array.from(sessionMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      return {
        prefs: mergedPrefs,
        sessions,
        migratedFromV1: v1.sessions.length > 0 || Boolean(v1.prefs),
      };
    } finally {
      db.close();
    }
  } catch {
    const v1 = readV1LocalStorageSnapshot();
    return {
      prefs: v1.prefs ?? createDefaultPreferences(),
      sessions: v1.sessions.sort((a, b) => b.updatedAt - a.updatedAt),
      migratedFromV1: false,
      storageError: '浏览器本地归档（IndexedDB）暂不可用，当前会话将在内存中运行，建议随时使用 JSON 备份导出。',
    };
  }
}

export async function savePreferencesToArchive(prefs: AppPreferences): Promise<boolean> {
  // Strictly strip any secret fields before persistence
  const clean = sanitizePreferences(prefs);
  try {
    return await monitorIndexedDbOp(
      {
        operation: 'UPDATE',
        table: 'meta',
        sql: 'UPSERT meta SET value = $2 WHERE key = $1',
        params: [META_PREFS_KEY, { room: clean.currentRoomId, provider: clean.provider, theme: clean.theme }],
      },
      async () => {
        const db = await openArchiveDb();
        try {
          const tx = db.transaction(STORE_META, 'readwrite');
          tx.objectStore(STORE_META).put(clean, META_PREFS_KEY);
          await waitTx(tx);
          return true;
        } finally {
          db.close();
        }
      },
    );
  } catch {
    return false;
  }
}

export async function saveSessionToArchive(session: ChatSession): Promise<boolean> {
  try {
    return await monitorIndexedDbOp(
      {
        operation: 'UPDATE',
        table: 'sessions',
        sql: 'UPSERT sessions (id, room_id, item_count, updated_at) VALUES ($1, $2, $3, $4)',
        params: [session.id, session.roomId, session.items.length, session.updatedAt],
      },
      async () => {
        const db = await openArchiveDb();
        try {
          const tx = db.transaction(STORE_SESSIONS, 'readwrite');
          tx.objectStore(STORE_SESSIONS).put(session);
          await waitTx(tx);
          return true;
        } finally {
          db.close();
        }
      },
    );
  } catch {
    return false;
  }
}

export async function deleteSessionFromArchive(sessionId: string): Promise<boolean> {
  // Keep any unmigrated V1 fallback copy in sync if present
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(V1_STORAGE_SESSIONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter((s) => s && typeof s === 'object' && (s as { id?: string }).id !== sessionId);
          localStorage.setItem(V1_STORAGE_SESSIONS_KEY, JSON.stringify(filtered));
        }
      }
    } catch {
      // ignore
    }
  }
  try {
    return await monitorIndexedDbOp(
      {
        operation: 'DELETE',
        table: 'sessions',
        sql: 'DELETE FROM sessions WHERE id = $1',
        params: [sessionId],
      },
      async () => {
        const db = await openArchiveDb();
        try {
          const tx = db.transaction(STORE_SESSIONS, 'readwrite');
          tx.objectStore(STORE_SESSIONS).delete(sessionId);
          await waitTx(tx);
          return true;
        } finally {
          db.close();
        }
      },
    );
  } catch {
    return false;
  }
}

export interface ArchiveJsonBackup {
  schema: 'longtable-archive-v2';
  exportedAt: string;
  prefs: AppPreferences;
  sessions: ChatSession[];
}

export function buildArchiveJsonBackup(prefs: AppPreferences, sessions: ChatSession[]): string {
  const payload: ArchiveJsonBackup = {
    schema: 'longtable-archive-v2',
    exportedAt: new Date().toISOString(),
    prefs: sanitizePreferences(prefs),
    sessions,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseArchiveJsonBackup(rawText: string): {
  sessions: ChatSession[];
  prefs?: AppPreferences;
} {
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份文件格式无效。');
  }
  const rawSessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
  const sessions = rawSessions
    .map(sanitizeSession)
    .filter((s): s is ChatSession => Boolean(s));
  if (sessions.length === 0 && !parsed.prefs) {
    throw new Error('未在备份文件中找到可导入的会话记录。');
  }
  const prefs = parsed.prefs ? sanitizePreferences(parsed.prefs) : undefined;
  return { sessions, prefs };
}

export async function importSessionsToArchive(sessions: ChatSession[]): Promise<boolean> {
  try {
    return await monitorIndexedDbOp(
      {
        operation: 'INSERT',
        table: 'sessions',
        sql: 'INSERT OR REPLACE INTO sessions (batch_count) VALUES ($1)',
        params: [sessions.length],
      },
      async () => {
        const db = await openArchiveDb();
        try {
          const tx = db.transaction(STORE_SESSIONS, 'readwrite');
          const store = tx.objectStore(STORE_SESSIONS);
          for (const s of sessions) {
            store.put(s);
          }
          await waitTx(tx);
          return true;
        } finally {
          db.close();
        }
      },
    );
  } catch {
    return false;
  }
}

export function formatSessionMarkdown(
  session: ChatSession,
  room: RoomProfile | null | undefined,
  fallbackDisclaimer: string,
): string {
  const lines = [
    `# 长桌 · ${room?.name || '沙龙'} · ${session.title}`,
    '',
    `> ${room?.disclaimer || fallbackDisclaimer}`,
    '',
  ];

  if (session.pinnedQuotes.length > 0) {
    lines.push('## 留在桌上的摘录', '');
    for (const pin of session.pinnedQuotes) {
      lines.push(`- **${pin.speakerName}**：「${pin.content}」${pin.note ? ` — *${pin.note}*` : ''}`);
    }
    lines.push('');
  }

  for (const item of session.items) {
    if (item.role === 'user') {
      lines.push(`## 我\n\n${item.content}\n`);
    } else if (item.role === 'master') {
      const quote = item.replyTo ? `（接 ${item.replyTo.shortName}：「${item.replyTo.excerpt}」）` : '';
      lines.push(`### ${item.masterName || item.shortName} · ${item.school || ''}${quote}\n\n${item.content}\n`);
    } else if (item.role === 'divider') {
      lines.push(`---\n*${item.content}*\n`);
    } else if (item.role === 'crisis' || item.role === 'clarify') {
      const heading = item.role === 'clarify' ? '安全确认提示' : '心理危机支持提示';
      const quoted = String(item.content ?? '')
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
      lines.push(`> **${heading}**\n>\n${quoted}\n`);
      if (Array.isArray(item.resources) && item.resources.length > 0) {
        lines.push('**心理危机援助联系方式：**\n');
        for (const resItem of item.resources) {
          lines.push(`- **${resItem.region}｜${resItem.label}**：${resItem.contact}`);
        }
        lines.push('');
      }
    }
  }

  return lines.join('\n');
}
