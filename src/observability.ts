import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type LogLevel = 'info' | 'warn' | 'error';
export type LogCategory = 'http' | 'external' | 'db' | 'stream' | 'system';

export interface RequestTraceContext {
  requestId: string;
  method: string;
  path: string;
  route: string;
  clientIp?: string;
  startedAt: number;
  nodes: string[];
  lastErrorCode?: string;
  lastErrorMessage?: string;
}

export interface ObservabilityLogEntry {
  timestamp: string;
  level: LogLevel;
  category: LogCategory;
  event: string;
  requestId: string;
  node: string;
  method?: string;
  path?: string;
  route?: string;
  status?: number;
  durationMs?: number;
  firstTokenMs?: number;
  slow?: boolean;
  attempt?: number;
  timeoutMs?: number;
  errorCode?: string;
  errorMessage?: string;
  nodes?: string[];
  meta?: Record<string, unknown>;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const traceStorage = new AsyncLocalStorage<RequestTraceContext>();

const SENSITIVE_KEY_RE =
  /(?:api[-_]?key|passcode|password|authorization|token|secret|cookie|credential)/i;
const INLINE_SECRET_RE =
  /(?:AIza[0-9A-Za-z\-_]{12,}|sk-[0-9A-Za-z\-_]{12,}|Bearer\s+[0-9A-Za-z\-_.~+/]+=*)/g;

const SAFE_REQUEST_ID_RE = /^[a-zA-Z0-9._-]{4,64}$/;

export function normalizeIncomingRequestId(raw?: string | string[]): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = (candidate ?? '').trim();
  if (trimmed && SAFE_REQUEST_ID_RE.test(trimmed)) {
    return trimmed;
  }
  return `req_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

export function getTraceContext(): RequestTraceContext | undefined {
  return traceStorage.getStore();
}

export function recordTraceNode(nodeName: string): void {
  const ctx = traceStorage.getStore();
  if (!ctx) return;
  if (ctx.nodes.length < 40 && ctx.nodes[ctx.nodes.length - 1] !== nodeName) {
    ctx.nodes.push(nodeName);
  }
}

export function runWithTraceContext<T>(ctx: RequestTraceContext, fn: () => T): T {
  return traceStorage.run(ctx, fn);
}

export function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 5) return '[Truncated]';

  if (typeof value === 'string') {
    const redacted = value.replace(INLINE_SECRET_RE, '[REDACTED]');
    return redacted.length > 400 ? `${redacted.slice(0, 400)}…` : redacted;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeForLog(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeForLog(val, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

export function getLogDirectory(): string {
  const explicit = process.env.LONGTABLE_LOG_DIR?.trim();
  if (explicit) return path.resolve(explicit);
  if (process.env.VERCEL === '1') {
    return path.join(os.tmpdir(), 'longtable-logs');
  }
  return path.join(PROJECT_ROOT, 'logs');
}

function isTestEnvironment(): boolean {
  return (
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.argv.some((arg) => /\.test\.[cm]?[jt]s$/.test(arg))
  );
}

function isFileLoggingEnabled(): boolean {
  if (process.env.LONGTABLE_LOG_FILE === '0') return false;
  if (isTestEnvironment() && !process.env.LONGTABLE_LOG_DIR) return false;
  return true;
}

function isStdoutLoggingEnabled(): boolean {
  if (process.env.LONGTABLE_LOG_STDOUT === '0') return false;
  if (isTestEnvironment() && process.env.LONGTABLE_LOG_STDOUT !== '1') return false;
  return true;
}

export function setTraceError(
  errorCode?: string,
  errorMessage?: string,
  overwrite = false,
): void {
  const ctx = traceStorage.getStore();
  if (!ctx) return;
  if (errorCode && (overwrite || !ctx.lastErrorCode)) ctx.lastErrorCode = errorCode;
  if (errorMessage && (overwrite || !ctx.lastErrorMessage)) ctx.lastErrorMessage = errorMessage;
}

function getDateStamp(isoTimestamp: string): string {
  return isoTimestamp.slice(0, 10);
}

function appendNdjsonLine(filePath: string, line: string): void {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(filePath, `${line}\n`, 'utf8');
  } catch {
    // Observability persistence must never crash business requests
  }
}

export function emitObservabilityLog(
  input: Omit<ObservabilityLogEntry, 'timestamp' | 'requestId'> & {
    requestId?: string;
    timestamp?: string;
  },
): ObservabilityLogEntry {
  const ctx = traceStorage.getStore();
  const timestamp = input.timestamp ?? new Date().toISOString();
  const requestId = input.requestId ?? ctx?.requestId ?? 'system';

  const entry: ObservabilityLogEntry = {
    timestamp,
    level: input.level,
    category: input.category,
    event: input.event,
    requestId,
    node: input.node,
    ...(input.method || ctx?.method ? { method: input.method ?? ctx?.method } : {}),
    ...(input.path || ctx?.path ? { path: input.path ?? ctx?.path } : {}),
    ...(input.route || ctx?.route ? { route: input.route ?? ctx?.route } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.durationMs !== undefined ? { durationMs: Math.round(input.durationMs * 10) / 10 } : {}),
    ...(input.firstTokenMs !== undefined
      ? { firstTokenMs: Math.round(input.firstTokenMs * 10) / 10 }
      : {}),
    ...(input.slow !== undefined ? { slow: input.slow } : {}),
    ...(input.attempt !== undefined ? { attempt: input.attempt } : {}),
    ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    ...(input.errorMessage
      ? { errorMessage: String(sanitizeForLog(input.errorMessage)) }
      : {}),
    ...(input.nodes ? { nodes: input.nodes } : {}),
    ...(input.meta ? { meta: sanitizeForLog(input.meta) as Record<string, unknown> } : {}),
  };

  const serialized = JSON.stringify(entry);

  if (isStdoutLoggingEnabled()) {
    if (entry.level === 'error') {
      process.stderr.write(`${serialized}\n`);
    } else {
      process.stdout.write(`${serialized}\n`);
    }
  }

  if (isFileLoggingEnabled()) {
    const logDir = getLogDirectory();
    const day = getDateStamp(timestamp);
    if (entry.category === 'db') {
      appendNdjsonLine(path.join(logDir, `db-${day}.ndjson`), serialized);
    } else {
      appendNdjsonLine(path.join(logDir, `http-${day}.ndjson`), serialized);
    }
    if (entry.level === 'error' || entry.level === 'warn' || entry.slow) {
      appendNdjsonLine(path.join(logDir, `error-${day}.ndjson`), serialized);
    }
  }

  return entry;
}
