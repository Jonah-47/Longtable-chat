import { performance } from 'node:perf_hooks';
import {
  emitObservabilityLog,
  getTraceContext,
  recordTraceNode,
  sanitizeForLog,
} from './observability.js';

export type DbOperation = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'TX';

export interface DbQueryDescriptor {
  operation: DbOperation;
  table: string;
  sql: string;
  params?: unknown[] | Record<string, unknown>;
  slowThresholdMs?: number;
  timeoutMs?: number;
  attempt?: number;
  maxAttempts?: number;
  meta?: Record<string, unknown>;
}

export function getSlowQueryThresholdMs(override?: number): number {
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return override;
  }
  const envVal = Number(process.env.DB_SLOW_QUERY_MS ?? 100);
  return Number.isFinite(envVal) && envVal > 0 ? envVal : 100;
}

export function normalizeSqlPreview(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim().slice(0, 600);
}

/**
 * Wraps any synchronous data-access operation with structured DB monitoring,
 * slow-query tagging, SQL/parameter redaction, and automatic requestId correlation.
 */
export function monitorDbSync<T>(
  descriptor: DbQueryDescriptor,
  executor: () => T,
  extractRowCount?: (result: T) => number | undefined,
): T {
  const startedAt = performance.now();
  const slowThresholdMs = getSlowQueryThresholdMs(descriptor.slowThresholdMs);
  const node = `db.${descriptor.operation.toLowerCase()}.${descriptor.table}`;
  recordTraceNode(node);

  try {
    const result = executor();
    const durationMs = performance.now() - startedAt;
    const slow = durationMs >= slowThresholdMs;
    const rowCount = extractRowCount ? extractRowCount(result) : undefined;
    const ctx = getTraceContext();

    emitObservabilityLog({
      level: slow ? 'warn' : 'info',
      category: 'db',
      event: slow ? 'db.query.slow' : 'db.query.complete',
      node,
      durationMs,
      slow,
      attempt: descriptor.attempt,
      timeoutMs: descriptor.timeoutMs,
      meta: {
        operation: descriptor.operation,
        table: descriptor.table,
        sql: normalizeSqlPreview(descriptor.sql),
        params: descriptor.params !== undefined ? sanitizeForLog(descriptor.params) : [],
        slowThresholdMs,
        ...(rowCount !== undefined ? { rowCount } : {}),
        ...(ctx ? { linkedRoute: ctx.route, linkedPath: ctx.path } : {}),
        ...(descriptor.meta ?? {}),
      },
    });
    return result;
  } catch (err) {
    const durationMs = performance.now() - startedAt;
    const message = err instanceof Error ? err.message : String(err);
    emitObservabilityLog({
      level: 'error',
      category: 'db',
      event: 'db.query.error',
      node,
      durationMs,
      slow: durationMs >= slowThresholdMs,
      attempt: descriptor.attempt,
      timeoutMs: descriptor.timeoutMs,
      errorCode: err instanceof Error ? err.name : 'DB_ERROR',
      errorMessage: message,
      meta: {
        operation: descriptor.operation,
        table: descriptor.table,
        sql: normalizeSqlPreview(descriptor.sql),
        params: descriptor.params !== undefined ? sanitizeForLog(descriptor.params) : [],
        ...(descriptor.meta ?? {}),
      },
    });
    throw err;
  }
}

/**
 * Wraps any async SQL / database query (Postgres, Supabase, SQLite, etc.) with
 * SELECT/INSERT/UPDATE/DELETE tracking, slow-query SQL+params logging, timeout
 * enforcement, optional transient retry logging, and requestId correlation.
 */
export async function monitorDbAsync<T>(
  descriptor: DbQueryDescriptor,
  executor: (attempt: number) => Promise<T>,
  options?: {
    extractRowCount?: (result: T) => number | undefined;
    retries?: number;
    isRetryable?: (err: unknown) => boolean;
  },
): Promise<T> {
  const maxAttempts = Math.max(1, (options?.retries ?? 0) + 1);
  const slowThresholdMs = getSlowQueryThresholdMs(descriptor.slowThresholdMs);
  const node = `db.${descriptor.operation.toLowerCase()}.${descriptor.table}`;
  recordTraceNode(node);

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const startedAt = performance.now();
    try {
      const result = await (descriptor.timeoutMs
        ? withDbTimeout(executor(attempt), descriptor.timeoutMs)
        : executor(attempt));
      const durationMs = performance.now() - startedAt;
      const slow = durationMs >= slowThresholdMs;
      const rowCount = options?.extractRowCount ? options.extractRowCount(result) : undefined;
      const ctx = getTraceContext();

      emitObservabilityLog({
        level: slow ? 'warn' : 'info',
        category: 'db',
        event: slow ? 'db.query.slow' : 'db.query.complete',
        node,
        durationMs,
        slow,
        attempt,
        timeoutMs: descriptor.timeoutMs,
        meta: {
          operation: descriptor.operation,
          table: descriptor.table,
          sql: normalizeSqlPreview(descriptor.sql),
          params: descriptor.params !== undefined ? sanitizeForLog(descriptor.params) : [],
          slowThresholdMs,
          maxAttempts,
          ...(rowCount !== undefined ? { rowCount } : {}),
          ...(ctx ? { linkedRoute: ctx.route, linkedPath: ctx.path } : {}),
          ...(descriptor.meta ?? {}),
        },
      });
      return result;
    } catch (err) {
      lastErr = err;
      const durationMs = performance.now() - startedAt;
      const isTimeout = err instanceof Error && err.name === 'DbTimeoutError';
      const canRetry =
        attempt < maxAttempts && (options?.isRetryable ? options.isRetryable(err) : isTimeout);

      emitObservabilityLog({
        level: canRetry ? 'warn' : 'error',
        category: 'db',
        event: canRetry ? 'db.query.retry' : isTimeout ? 'db.query.timeout' : 'db.query.error',
        node,
        durationMs,
        slow: durationMs >= slowThresholdMs,
        attempt,
        timeoutMs: descriptor.timeoutMs,
        errorCode: err instanceof Error ? err.name : 'DB_ERROR',
        errorMessage: err instanceof Error ? err.message : String(err),
        meta: {
          operation: descriptor.operation,
          table: descriptor.table,
          sql: normalizeSqlPreview(descriptor.sql),
          params: descriptor.params !== undefined ? sanitizeForLog(descriptor.params) : [],
          maxAttempts,
          willRetry: canRetry,
          ...(descriptor.meta ?? {}),
        },
      });

      if (!canRetry) throw err;
    }
  }
  throw lastErr;
}

function withDbTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Object.assign(new Error(`DB query timed out after ${timeoutMs}ms`), { name: 'DbTimeoutError' }));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function inferSqlOperation(sql: string): DbOperation {
  const head = sql.trim().split(/\s+/)[0]?.toUpperCase();
  if (head === 'SELECT' || head === 'WITH') return 'SELECT';
  if (head === 'INSERT') return 'INSERT';
  if (head === 'UPDATE') return 'UPDATE';
  if (head === 'DELETE') return 'DELETE';
  return 'TX';
}

export function inferSqlTable(sql: string): string {
  const match =
    /\b(?:FROM|INTO|UPDATE)\s+["`]?([a-zA-Z0-9_.-]+)["`]?/i.exec(sql);
  return match?.[1] ?? 'unknown';
}

/**
 * Drop-in wrapper for any SQL client (Postgres / Supabase / SQLite) that automatically
 * monitors SELECT/INSERT/UPDATE/DELETE, tags slow queries with SQL + sanitized params,
 * and binds every query to the current HTTP requestId via AsyncLocalStorage.
 */
export function createMonitoredSqlClient<TResult>(
  rawQuery: (sql: string, params?: unknown[]) => Promise<TResult>,
  defaults?: {
    slowThresholdMs?: number;
    timeoutMs?: number;
    retries?: number;
    extractRowCount?: (res: TResult) => number | undefined;
  },
) {
  return {
    query(
      sql: string,
      params: unknown[] = [],
      overrides?: Partial<Pick<DbQueryDescriptor, 'operation' | 'table' | 'slowThresholdMs' | 'timeoutMs'>>,
    ): Promise<TResult> {
      return monitorDbAsync(
        {
          operation: overrides?.operation ?? inferSqlOperation(sql),
          table: overrides?.table ?? inferSqlTable(sql),
          sql,
          params,
          slowThresholdMs: overrides?.slowThresholdMs ?? defaults?.slowThresholdMs,
          timeoutMs: overrides?.timeoutMs ?? defaults?.timeoutMs,
        },
        () => rawQuery(sql, params),
        {
          extractRowCount: defaults?.extractRowCount,
          retries: defaults?.retries,
        },
      );
    },
  };
}
