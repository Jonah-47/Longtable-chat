export type ClientLogLevel = 'info' | 'warn' | 'error';
export type ClientLogCategory = 'http' | 'db' | 'stream';
export type ClientDbOperation = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'TX';

export interface ClientObservabilityLog {
  timestamp: string;
  level: ClientLogLevel;
  category: ClientLogCategory;
  event: string;
  requestId: string;
  node: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  firstTokenMs?: number;
  slow?: boolean;
  operation?: ClientDbOperation;
  table?: string;
  sql?: string;
  params?: unknown;
  errorCode?: string;
  errorMessage?: string;
  meta?: Record<string, unknown>;
}

const MAX_MEMORY_LOGS = 500;
export const DEFAULT_IDB_SLOW_MS = 50;

const SENSITIVE_KEY_RE =
  /(?:api[-_]?key|passcode|password|authorization|token|secret|cookie|credential)/i;
const INLINE_SECRET_RE =
  /(?:AIza[0-9A-Za-z\-_]{12,}|sk-[0-9A-Za-z\-_]{12,}|Bearer\s+[0-9A-Za-z\-_.~+/]+=*)/g;

const memoryRing: ClientObservabilityLog[] = [];
let activeRequestId = 'client_boot';
let persistSink: ((entry: ClientObservabilityLog) => Promise<void> | void) | null = null;
let readPersistedSink: (() => Promise<ClientObservabilityLog[]>) | null = null;
let clearPersistedSink: (() => Promise<void>) | null = null;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function createClientRequestId(prefix = 'web'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function setActiveClientRequestId(requestId: string): void {
  if (requestId.trim()) {
    activeRequestId = requestId.trim().slice(0, 64);
  }
}

export function getActiveClientRequestId(): string {
  return activeRequestId;
}

export function sanitizeClientLogValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[Truncated]';

  if (typeof value === 'string') {
    const redacted = value.replace(INLINE_SECRET_RE, '[REDACTED]');
    return redacted.length > 320 ? `${redacted.slice(0, 320)}…` : redacted;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;

  if (Array.isArray(value)) {
    return value.slice(0, 16).map((item) => sanitizeClientLogValue(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeClientLogValue(val, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

export function registerTelemetrySinks(sinks: {
  persist: (entry: ClientObservabilityLog) => Promise<void> | void;
  readAll: () => Promise<ClientObservabilityLog[]>;
  clearAll: () => Promise<void>;
}): void {
  persistSink = sinks.persist;
  readPersistedSink = sinks.readAll;
  clearPersistedSink = sinks.clearAll;
}

export function recordClientLog(
  input: Omit<ClientObservabilityLog, 'timestamp' | 'requestId'> & {
    timestamp?: string;
    requestId?: string;
  },
): ClientObservabilityLog {
  const entry: ClientObservabilityLog = {
    timestamp: input.timestamp ?? new Date().toISOString(),
    level: input.level,
    category: input.category,
    event: input.event,
    requestId: input.requestId ?? activeRequestId,
    node: input.node,
    ...(input.method ? { method: input.method } : {}),
    ...(input.path ? { path: input.path } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.durationMs !== undefined ? { durationMs: Math.round(input.durationMs * 10) / 10 } : {}),
    ...(input.firstTokenMs !== undefined
      ? { firstTokenMs: Math.round(input.firstTokenMs * 10) / 10 }
      : {}),
    ...(input.slow !== undefined ? { slow: input.slow } : {}),
    ...(input.operation ? { operation: input.operation } : {}),
    ...(input.table ? { table: input.table } : {}),
    ...(input.sql ? { sql: String(sanitizeClientLogValue(input.sql)) } : {}),
    ...(input.params !== undefined ? { params: sanitizeClientLogValue(input.params) } : {}),
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    ...(input.errorMessage
      ? { errorMessage: String(sanitizeClientLogValue(input.errorMessage)) }
      : {}),
    ...(input.meta ? { meta: sanitizeClientLogValue(input.meta) as Record<string, unknown> } : {}),
  };

  memoryRing.push(entry);
  if (memoryRing.length > MAX_MEMORY_LOGS) {
    memoryRing.splice(0, memoryRing.length - MAX_MEMORY_LOGS);
  }

  if (persistSink) {
    try {
      void Promise.resolve(persistSink(entry)).catch(() => {});
    } catch {
      // Never allow telemetry persistence errors to disturb UI flows
    }
  }

  return entry;
}

export async function monitorIndexedDbOp<T>(
  options: {
    operation: ClientDbOperation;
    table: string;
    sql: string;
    params?: unknown;
    slowThresholdMs?: number;
    requestId?: string;
    meta?: Record<string, unknown>;
  },
  fn: () => Promise<T>,
): Promise<T> {
  const startedAt = nowMs();
  const threshold = options.slowThresholdMs ?? DEFAULT_IDB_SLOW_MS;
  const reqId = options.requestId ?? activeRequestId;

  try {
    const result = await fn();
    const durationMs = nowMs() - startedAt;
    const slow = durationMs >= threshold;
    recordClientLog({
      level: slow ? 'warn' : 'info',
      category: 'db',
      event: slow ? 'db.query.slow' : 'db.query.complete',
      node: `idb.${options.table}.${options.operation.toLowerCase()}`,
      requestId: reqId,
      durationMs,
      slow,
      operation: options.operation,
      table: options.table,
      sql: options.sql,
      params: options.params,
      meta: {
        engine: 'indexeddb',
        slowThresholdMs: threshold,
        ...(options.meta ?? {}),
      },
    });
    return result;
  } catch (err) {
    const durationMs = nowMs() - startedAt;
    recordClientLog({
      level: 'error',
      category: 'db',
      event: 'db.query.error',
      node: `idb.${options.table}.${options.operation.toLowerCase()}`,
      requestId: reqId,
      durationMs,
      operation: options.operation,
      table: options.table,
      sql: options.sql,
      params: options.params,
      errorCode: err instanceof Error ? err.name : 'IDB_ERROR',
      errorMessage: err instanceof Error ? err.message : String(err),
      meta: {
        engine: 'indexeddb',
        ...(options.meta ?? {}),
      },
    });
    throw err;
  }
}

export function getRecentClientLogs(): ClientObservabilityLog[] {
  return [...memoryRing];
}

export async function getAllClientLogs(): Promise<ClientObservabilityLog[]> {
  if (readPersistedSink) {
    try {
      const persisted = await readPersistedSink();
      if (persisted.length > 0) return persisted;
    } catch {
      // Fallback to in-memory ring buffer
    }
  }
  return getRecentClientLogs();
}

export async function exportClientLogsNdjson(): Promise<{ ndjson: string; count: number }> {
  const logs = await getAllClientLogs();
  const ndjson = logs.map((entry) => JSON.stringify(entry)).join('\n');
  return { ndjson, count: logs.length };
}

export async function clearAllClientLogs(): Promise<void> {
  memoryRing.length = 0;
  if (clearPersistedSink) {
    try {
      await clearPersistedSink();
    } catch {
      // ignore
    }
  }
}

declare global {
  interface Window {
    __LONGTABLE_OBS__?: {
      getRecentLogs: () => ClientObservabilityLog[];
      getAllLogs: () => Promise<ClientObservabilityLog[]>;
      getSlowQueries: () => Promise<ClientObservabilityLog[]>;
      exportNdjson: () => Promise<{ ndjson: string; count: number }>;
      clearLogs: () => Promise<void>;
    };
  }
}

if (typeof window !== 'undefined') {
  window.__LONGTABLE_OBS__ = {
    getRecentLogs: getRecentClientLogs,
    getAllLogs: getAllClientLogs,
    getSlowQueries: async () => (await getAllClientLogs()).filter((l) => l.slow),
    exportNdjson: exportClientLogsNdjson,
    clearLogs: clearAllClientLogs,
  };
}
