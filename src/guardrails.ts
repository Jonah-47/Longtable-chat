import crypto from 'node:crypto';
import type http from 'node:http';

export function isPublicDeployment(): boolean {
  return process.env.VERCEL === '1' || process.env.PUBLIC_MODE === '1';
}

export function getAccessPasscode(): string {
  return (process.env.ACCESS_PASSWORD ?? '').trim();
}

export function isPasscodeRequired(): boolean {
  return getAccessPasscode().length > 0;
}

/**
 * Decodes URI-encoded passcode headers (supports Chinese / emoji passcodes safely over HTTP headers).
 */
export function decodePasscodeHeader(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

/**
 * Constant-time comparison using SHA-256 digests so length differences cannot leak timing info.
 */
export function verifyAccessPasscode(candidate: string | undefined): boolean {
  const expected = getAccessPasscode();
  if (!expected) return true;
  const decoded = decodePasscodeHeader(candidate);
  if (!decoded) return false;

  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const candidateDigest = crypto.createHash('sha256').update(decoded.trim(), 'utf8').digest();
  return crypto.timingSafeEqual(expectedDigest, candidateDigest);
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export class MemoryRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private lastPruneAt = 0;

  check(key: string, maxRequests: number, windowMs: number, now = Date.now()): RateLimitDecision {
    if (now - this.lastPruneAt > windowMs) {
      for (const [k, b] of this.buckets) {
        if (b.resetAt <= now) this.buckets.delete(k);
      }
      this.lastPruneAt = now;
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        retryAfterSeconds: 0,
      };
    }

    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - existing.count),
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }
}

export const defaultRateLimiter = new MemoryRateLimiter();

export function getRateLimitConfig(): { maxRequests: number; windowMs: number } {
  const rawMax = Number(process.env.RATE_LIMIT_MAX ?? 20);
  const rawWindow = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000);
  const maxRequests = Number.isFinite(rawMax) && rawMax > 0 ? Math.floor(rawMax) : 20;
  const windowMs = Number.isFinite(rawWindow) && rawWindow >= 1000 ? Math.floor(rawWindow) : 60_000;
  return { maxRequests, windowMs };
}

/**
 * Only trusts proxy forwarding headers when running behind Vercel (`VERCEL=1`)
 * or when an operator explicitly opts in via `TRUST_PROXY=1`.
 */
export function extractClientIp(req: http.IncomingMessage): string {
  const trustProxy = process.env.VERCEL === '1' || process.env.TRUST_PROXY === '1';
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      const first = xff.split(',')[0]?.trim();
      if (first) return first;
    }
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
      return realIp.trim();
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}
