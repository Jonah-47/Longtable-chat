import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { Readable } from 'node:stream';
import { GoogleGenAI } from '@google/genai';
import { isPublicDeployment } from './guardrails.js';
import { emitObservabilityLog, recordTraceNode } from './observability.js';
import type { ProviderConfig } from './types.js';

export type ResolvedAddress = { address: string; family: number };

const DEPRECATED_GEMINI_PREFIXES = ['gemini-1.5-', 'gemini-2.0-', 'gemini-2.5-'];
const GEMINI_TRANSIENT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

export type DnsLookupFn = (
  hostname: string,
) => Promise<Array<{ address: string; family: number }>>;

export function getDefaultGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
}

export function buildGeminiGenerationConfig(
  targetModel: string,
  maxOutputTokens: number,
  thinkingLevelOverride?: 'low' | 'medium' | 'high',
): Record<string, unknown> {
  if (targetModel.startsWith('gemini-4-')) {
    const level = thinkingLevelOverride ?? 'high';
    const minTokens = level === 'low' ? 1024 : level === 'medium' ? 2048 : 4096;
    return {
      max_output_tokens: Math.max(maxOutputTokens, minTokens),
      temperature: 0.9,
      thinking_level: level,
    };
  }
  const cfg: Record<string, unknown> = {
    max_output_tokens: maxOutputTokens,
    temperature: 0.9,
  };
  if (targetModel.startsWith('gemini-3.5-')) {
    cfg.thinking_level = 'minimal';
  }
  return cfg;
}

export function getDefaultOpenAiBaseUrl(): string {
  return (process.env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
}

/**
 * Strips credentials, query parameters, and hash fragments before returning a Base URL to clients.
 */
export function sanitizeBaseUrlForClient(rawUrl?: string): string {
  const candidate = (rawUrl ?? '').trim() || getDefaultOpenAiBaseUrl();
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return 'https://api.openai.com/v1';
    }
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return 'https://api.openai.com/v1';
  }
}

export function getDefaultOpenAiModel(): string {
  return process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
}

export function sanitizeGeminiModel(model?: string): string {
  const trimmed = (model ?? '').trim();
  if (!trimmed) return getDefaultGeminiModel();
  const lower = trimmed.toLowerCase();
  if (DEPRECATED_GEMINI_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return getDefaultGeminiModel();
  }
  return trimmed;
}

export function isLocalLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
}

function isNonPublicIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isNonPublicIp(address: string): boolean {
  const clean = address.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) {
    return isNonPublicIpv4(clean);
  }
  if (ipVersion === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) return isNonPublicIpv4(mapped);
      return true;
    }
    const firstHextet = clean.split(':')[0] ?? '';
    const firstVal = Number.parseInt(firstHextet || '0', 16);
    if (!Number.isFinite(firstVal)) return true;
    if ((firstVal & 0xfe00) === 0xfc00) return true;
    if ((firstVal & 0xffc0) === 0xfe80) return true;
    if ((firstVal & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

function isPrivateOrInternalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog'
  ) {
    return true;
  }

  if (net.isIP(host) !== 0) {
    return isNonPublicIp(host);
  }

  if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]+|\d+)){0,3}$/i.test(host)) {
    return true;
  }

  return false;
}

function getAllowedOpenAiHosts(): string[] {
  const raw = (process.env.OPENAI_ALLOWED_HOSTS ?? '').trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function validateOpenAiBaseUrl(rawUrl?: string, options?: { publicMode?: boolean }): string {
  const publicMode = options?.publicMode ?? isPublicDeployment();
  const candidate = (rawUrl ?? '').trim() || getDefaultOpenAiBaseUrl();

  const rawAuthorityMatch = candidate.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]+)/);
  if (rawAuthorityMatch) {
    const rawAuthority = rawAuthorityMatch[1] ?? '';
    const rawHostPort = rawAuthority.includes('@') ? rawAuthority.split('@').pop() ?? '' : rawAuthority;
    const rawHost = rawHostPort.startsWith('[')
      ? rawHostPort.slice(1, rawHostPort.indexOf(']'))
      : rawHostPort.split(':')[0] ?? '';
    if (
      rawHost &&
      rawHost !== '127.0.0.1' &&
      /^(?:0x[0-9a-f]+|0[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]+|\d+)){0,3}$/i.test(rawHost)
    ) {
      if (publicMode || !/^127\.0\.0\.1$/.test(rawHost)) {
        throw new Error('出于安全限制，不允许使用混淆或数字形式的 IP 地址。');
      }
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('OpenAI 兼容接口地址格式无效，请提供完整的 URL。');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('仅支持 https://（本机开发允许 http://127.0.0.1）协议的接口地址。');
  }

  if (parsed.username || parsed.password) {
    throw new Error('接口地址中不得包含用户名或密码。');
  }

  if (parsed.search || parsed.hash) {
    throw new Error('接口地址中不得包含查询参数或片段（请通过 API Key 字段传递凭据）。');
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback = isLocalLoopbackHost(host);

  if (publicMode) {
    if (parsed.protocol !== 'https:') {
      throw new Error('公网模式下 OpenAI 兼容接口仅支持 https:// 地址。');
    }
    if (isPrivateOrInternalHost(host)) {
      throw new Error('公网模式下出于安全限制，不允许请求本机、内网或云元数据地址。');
    }
    const allowlist = getAllowedOpenAiHosts();
    if (allowlist.length > 0 && !allowlist.includes(host)) {
      throw new Error('公网模式下该域名不在服务端允许的 OpenAI 兼容主机白名单中。');
    }
  } else {
    if (!isLoopback && isPrivateOrInternalHost(host)) {
      throw new Error('出于安全限制，不允许请求内网、云元数据或链路本地地址。');
    }
    if (parsed.protocol === 'http:' && !isLoopback) {
      throw new Error('外部 OpenAI 兼容接口必须使用 https://，仅本机地址允许 http://。');
    }
  }

  return parsed.toString().replace(/\/+$/, '');
}

export async function assertResolvedHostIsSafe(
  resolvedUrl: string,
  options?: { publicMode?: boolean; dnsLookup?: DnsLookupFn; signal?: AbortSignal },
): Promise<ResolvedAddress[]> {
  if (options?.signal?.aborted) {
    throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
  }
  const publicMode = options?.publicMode ?? isPublicDeployment();
  const parsed = new URL(resolvedUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (!publicMode && isLocalLoopbackHost(host)) {
    return [];
  }

  const ipFamily = net.isIP(host);
  if (ipFamily !== 0) {
    if (isNonPublicIp(host)) {
      throw new Error('出于安全限制，目标 IP 属于非公网地址，已拒绝连接。');
    }
    return [{ address: host, family: ipFamily }];
  }

  const lookupFn: DnsLookupFn =
    options?.dnsLookup ?? ((h) => dns.lookup(h, { all: true, verbatim: true }));
  const dnsStart = performance.now();
  recordTraceNode('external.dns.lookup');

  let addresses: ResolvedAddress[];
  try {
    const lookupPromise = lookupFn(host);
    if (options?.signal) {
      const sig = options.signal;
      addresses = await new Promise((resolve, reject) => {
        if (sig.aborted) {
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          return;
        }
        const onAbort = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        sig.addEventListener('abort', onAbort, { once: true });
        lookupPromise.then(
          (res) => {
            sig.removeEventListener('abort', onAbort);
            resolve(res);
          },
          (err) => {
            sig.removeEventListener('abort', onAbort);
            reject(err);
          },
        );
      });
    } else {
      addresses = await lookupPromise;
    }
  } catch (err) {
    const durationMs = performance.now() - dnsStart;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    emitObservabilityLog({
      level: isAbort ? 'warn' : 'error',
      category: 'external',
      event: isAbort ? 'external.dns.timeout' : 'external.dns.error',
      node: 'external.dns.lookup',
      durationMs,
      errorCode: isAbort ? 'DNS_ABORTED' : 'DNS_LOOKUP_FAILED',
      errorMessage: err instanceof Error ? err.message : String(err),
      meta: { host },
    });
    if (isAbort) {
      throw err;
    }
    throw new Error('无法解析目标接口域名，请检查 Base URL。');
  }

  if (!addresses || addresses.length === 0) {
    throw new Error('目标接口域名未返回有效 IP 地址。');
  }

  for (const record of addresses) {
    if (isNonPublicIp(record.address)) {
      emitObservabilityLog({
        level: 'warn',
        category: 'external',
        event: 'external.dns.ssrf_blocked',
        node: 'external.dns.lookup',
        durationMs: performance.now() - dnsStart,
        errorCode: 'SSRF_BLOCKED',
        errorMessage: 'Resolved non-public IP address rejected',
        meta: { host },
      });
      throw new Error('出于安全限制，目标域名解析到了内网或保留地址，已拒绝连接。');
    }
  }

  emitObservabilityLog({
    level: 'info',
    category: 'external',
    event: 'external.dns.resolved',
    node: 'external.dns.lookup',
    durationMs: performance.now() - dnsStart,
    meta: { host, addressCount: addresses.length },
  });

  return addresses;
}

/**
 * Performs an HTTP(S) POST strictly pinned to the validated DNS addresses so a second OS DNS lookup
 * cannot DNS-rebind to a private/loopback IP between validation and socket connect.
 */
export function createPinnedLookup(pinnedAddresses: ResolvedAddress[]) {
  return (
    _hostname: string,
    optionsOrCb: unknown,
    maybeCb?: (err: NodeJS.ErrnoException | null, address: string | ResolvedAddress[], family?: number) => void,
  ) => {
    const cb = (typeof optionsOrCb === 'function' ? optionsOrCb : maybeCb) as (
      err: NodeJS.ErrnoException | null,
      address: string | ResolvedAddress[],
      family?: number,
    ) => void;
    const opts = typeof optionsOrCb === 'object' && optionsOrCb !== null ? (optionsOrCb as { all?: boolean }) : {};
    const first = pinnedAddresses[0];
    if (!first) {
      cb(new Error('No validated addresses available'), '');
      return;
    }
    if (opts.all) {
      cb(null, pinnedAddresses);
    } else {
      cb(null, first.address, first.family);
    }
  };
}

async function pinnedNodePost(
  endpoint: string,
  options: {
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
    pinnedAddresses: ResolvedAddress[];
  },
): Promise<Response> {
  const parsed = new URL(endpoint);
  const isHttps = parsed.protocol === 'https:';
  const mod = isHttps ? https : http;

  return new Promise<Response>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      return;
    }

    const req = mod.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : isHttps ? 443 : 80,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers: {
          ...options.headers,
          Host: parsed.host,
          'Content-Length': String(Buffer.byteLength(options.body)),
        },
        lookup: createPinnedLookup(options.pinnedAddresses) as unknown as http.RequestOptions['lookup'],
        ...(isHttps ? { servername: parsed.hostname, rejectUnauthorized: true } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 500;
        // Mirror fetch redirect: 'error'
        if (status >= 300 && status < 400) {
          res.resume();
          reject(new Error('redirect'));
          return;
        }
        const headers = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (Array.isArray(v)) {
            for (const item of v) headers.append(k, item);
          } else if (v !== undefined) {
            headers.set(k, v);
          }
        }
        const webStream = Readable.toWeb(res) as ReadableStream<Uint8Array>;
        resolve(new Response(webStream, { status, headers }));
      },
    );

    const onAbort = () => {
      req.destroy(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    req.on('error', (err) => {
      options.signal?.removeEventListener('abort', onAbort);
      reject(err);
    });

    req.end(options.body);
  });
}

export function resolveOpenAiApiKey(options: {
  requestApiKey?: string;
  resolvedBaseUrl: string;
}): { apiKey: string; usedServerKey: boolean } {
  const userKey = (options.requestApiKey ?? '').trim();
  if (userKey) {
    return { apiKey: userKey, usedServerKey: false };
  }

  const trustedServerBaseUrl = validateOpenAiBaseUrl(getDefaultOpenAiBaseUrl());
  if (options.resolvedBaseUrl === trustedServerBaseUrl) {
    const serverKey = (process.env.OPENAI_API_KEY ?? '').trim();
    if (serverKey) {
      return { apiKey: serverKey, usedServerKey: true };
    }
  }

  return { apiKey: '', usedServerKey: false };
}

function classifySafeProviderError(providerLabel: string, err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError' || /超时|aborted/i.test(err.message)) {
      return `${providerLabel} 请求超时或已取消。`;
    }
    const msg = err.message;
    if (msg.startsWith('出于安全限制') || msg.startsWith('公网模式下') || msg.startsWith('无法解析目标接口域名')) {
      return msg;
    }
    const statusMatch = msg.match(/\bHTTP\s+(\d{3})\b/);
    if (statusMatch) {
      const code = Number(statusMatch[1]);
      if (code === 401 || code === 403) {
        return `${providerLabel} 认证失败（HTTP ${code}），请检查 API Key 或权限配置。`;
      }
      if (code === 404) {
        return `${providerLabel} 接口路径或模型不存在（HTTP 404），请检查 Base URL 与模型名。`;
      }
      if (code === 429) {
        return `${providerLabel} 触发限流或配额不足（HTTP 429），请稍后重试。`;
      }
      return `${providerLabel} 服务返回错误（HTTP ${code}），请检查配置或稍后重试。`;
    }
    if (/redirect/i.test(msg)) {
      return `${providerLabel} 接口发生了重定向，出于凭据安全已中止请求，请填写最终直连地址。`;
    }
  }
  return `${providerLabel} 调用失败，请检查网络连接、模型名称与 API Key 配置。`;
}

async function consumeOpenAiSseStream(
  response: Response,
  signal: AbortSignal,
  onDelta?: (text: string) => void,
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('接口未返回流式响应体。');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let sawTerminalMarker = false;

  const onAbort = () => {
    reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    while (true) {
      if (signal.aborted) {
        throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') {
          sawTerminalMarker = true;
          return fullText.trim();
        }
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
          };
          const choice = parsed.choices?.[0];
          const piece = choice?.delta?.content;
          if (typeof piece === 'string' && piece.length > 0) {
            fullText += piece;
            onDelta?.(piece);
          }
          if (choice?.finish_reason) {
            sawTerminalMarker = true;
          }
        } catch {
          // ignore malformed SSE keep-alive chunks
        }
      }
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }

  if (signal.aborted) {
    throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
  }
  if (!sawTerminalMarker) {
    throw new Error('流式连接提前中断，未能完整接收回复。');
  }
  return fullText.trim();
}

export interface GeminiInteractionsLikeClient {
  interactions: {
    create: (
      params: Record<string, unknown>,
      options?: { signal?: AbortSignal },
    ) => Promise<AsyncIterable<Record<string, unknown>>>;
  };
}

function extractHttpStatusFromError(err: unknown): number | undefined {
  if (!err) return undefined;
  const obj = err as { status?: unknown; statusCode?: unknown; message?: unknown };
  if (typeof obj.status === 'number' && obj.status >= 100 && obj.status < 600) return obj.status;
  if (typeof obj.statusCode === 'number' && obj.statusCode >= 100 && obj.statusCode < 600) {
    return obj.statusCode;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/\b(?:HTTP\s+)?([45]\d{2})\b/);
  return match ? Number(match[1]) : undefined;
}

export async function generateWithProvider(options: {
  config: ProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxOutputTokens?: number;
  thinkingLevel?: 'low' | 'medium' | 'high';
  onDelta?: (text: string) => void;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  geminiClient?: GeminiInteractionsLikeClient;
}): Promise<string> {
  const { config, systemPrompt, userPrompt, signal, onDelta, thinkingLevel } = options;
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1_500, Math.min(options.timeoutMs ?? 26_000, 45_000));
  const maxOutputTokens = Math.max(80, Math.min(options.maxOutputTokens ?? 220, 900));

  if (config.provider === 'gemini') {
    const apiKey = (config.apiKey ?? '').trim() || (process.env.GEMINI_API_KEY ?? '').trim();
    if (!apiKey && !options.geminiClient) {
      emitObservabilityLog({
        level: 'warn',
        category: 'external',
        event: 'external.call.config_error',
        node: 'external.gemini.interactions',
        errorCode: 'MISSING_API_KEY',
        errorMessage: 'Gemini API Key is not configured',
      });
      throw new Error(
        '未检测到 Gemini API Key。请在右上角「模型设置」填写 Key，或在服务端配置 GEMINI_API_KEY，或切换到离线演示模式。',
      );
    }

    const model = sanitizeGeminiModel(config.model);
    const client: GeminiInteractionsLikeClient =
      options.geminiClient ?? (new GoogleGenAI({ apiKey }) as unknown as GeminiInteractionsLikeClient);

    let emittedAnyText = false;

    const streamGeminiModel = async (
      targetModel: string,
      budgetMs: number,
      attempt: number,
    ): Promise<string> => {
      const attemptStart = performance.now();
      let firstTokenMs: number | undefined;
      recordTraceNode(attempt > 1 ? 'external.gemini.fallback' : 'external.gemini.interactions');

      const timeoutController = new AbortController();
      const timeoutId = setTimeout(() => timeoutController.abort(), budgetMs);
      const combinedSignal = signal
        ? AbortSignal.any([signal, timeoutController.signal])
        : timeoutController.signal;

      const genConfig = buildGeminiGenerationConfig(targetModel, maxOutputTokens, thinkingLevel);

      let fullText = '';
      let activeStepType = '';
      let sawCompleted = false;

      try {
        const stream = await client.interactions.create(
          {
            model: targetModel,
            system_instruction: systemPrompt,
            input: userPrompt,
            store: false,
            stream: true,
            generation_config: genConfig as never,
          },
          { signal: combinedSignal },
        );

        const iterator = stream[Symbol.asyncIterator]();
        const onAbort = () => {
          iterator.return?.().catch(() => {});
        };
        combinedSignal.addEventListener('abort', onAbort, { once: true });

        try {
          while (true) {
            if (combinedSignal.aborted) {
              throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
            }
            const next = await iterator.next();
            if (next.done) break;
            const chunk = next.value as {
              event_type?: string;
              status?: string;
              error?: { message?: string };
              step?: { type?: string };
              delta?: { type?: string; text?: string };
            };

            if (chunk.event_type === 'error') {
              throw new Error(chunk.error?.message || '上游流式事件返回错误');
            }
            if (
              chunk.event_type === 'interaction.completed' ||
              chunk.event_type === 'interaction.complete' ||
              (chunk.event_type === 'interaction.status_update' && chunk.status === 'completed')
            ) {
              sawCompleted = true;
            }
            if (
              chunk.event_type === 'interaction.status_update' &&
              (chunk.status === 'failed' || chunk.status === 'cancelled')
            ) {
              throw new Error(`上游交互状态异常：${chunk.status}`);
            }

            if (chunk.event_type === 'step.start') {
              activeStepType = chunk.step?.type ?? '';
            } else if (
              (chunk.event_type === 'step.delta' || chunk.event_type === 'content.delta') &&
              chunk.delta?.type === 'text' &&
              typeof chunk.delta.text === 'string' &&
              chunk.delta.text.length > 0 &&
              activeStepType !== 'thought'
            ) {
              if (firstTokenMs === undefined) {
                firstTokenMs = performance.now() - attemptStart;
              }
              emittedAnyText = true;
              fullText += chunk.delta.text;
              onDelta?.(chunk.delta.text);
            }
          }
        } finally {
          combinedSignal.removeEventListener('abort', onAbort);
        }

        if (combinedSignal.aborted) {
          throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
        }
        if (!sawCompleted) {
          throw new Error('Gemini 流式连接提前中断，未能完整接收回复。');
        }
        const trimmed = fullText.trim();
        if (!trimmed) {
          throw new Error('Gemini 未返回有效文本内容。');
        }

        emitObservabilityLog({
          level: 'info',
          category: 'external',
          event: 'external.call.complete',
          node: 'external.gemini.interactions',
          status: 200,
          durationMs: performance.now() - attemptStart,
          firstTokenMs,
          attempt,
          timeoutMs: budgetMs,
          meta: {
            provider: 'gemini',
            model: targetModel,
            endpoint: 'https://generativelanguage.googleapis.com/v1beta/interactions',
            thinkingLevel: genConfig.thinking_level ?? null,
            outputChars: trimmed.length,
          },
        });
        return trimmed;
      } catch (attemptErr) {
        const durationMs = performance.now() - attemptStart;
        const isTimedOut = timeoutController.signal.aborted && !signal?.aborted;
        const isClientAborted = Boolean(signal?.aborted);
        const upstreamStatus = extractHttpStatusFromError(attemptErr);
        emitObservabilityLog({
          level: isClientAborted || isTimedOut ? 'warn' : 'error',
          category: 'external',
          event: isTimedOut
            ? 'external.call.timeout'
            : isClientAborted
              ? 'external.call.aborted'
              : 'external.call.error',
          node: 'external.gemini.interactions',
          status: upstreamStatus,
          durationMs,
          firstTokenMs,
          attempt,
          timeoutMs: budgetMs,
          errorCode: isTimedOut
            ? 'UPSTREAM_TIMEOUT'
            : isClientAborted
              ? 'CLIENT_ABORTED'
              : upstreamStatus
                ? `UPSTREAM_HTTP_${upstreamStatus}`
                : 'UPSTREAM_STREAM_ERROR',
          errorMessage: attemptErr instanceof Error ? attemptErr.message : String(attemptErr),
          meta: {
            provider: 'gemini',
            model: targetModel,
            endpoint: 'https://generativelanguage.googleapis.com/v1beta/interactions',
            emittedAnyText,
          },
        });
        throw attemptErr;
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const startedAt = Date.now();
    try {
      return await streamGeminiModel(model, timeoutMs, 1);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const isTransientOverload =
        /\b503\b|UNAVAILABLE|high demand|overloaded/i.test(errMsg) ||
        (err instanceof Error && err.name === 'AbortError' && !signal?.aborted);
      const remainingMs = timeoutMs - (Date.now() - startedAt);
      // Never auto-switch models after the first token has already been streamed to the user
      if (
        !emittedAnyText &&
        isTransientOverload &&
        model !== GEMINI_TRANSIENT_FALLBACK_MODEL &&
        remainingMs >= 3_000
      ) {
        emitObservabilityLog({
          level: 'warn',
          category: 'external',
          event: 'external.call.retry',
          node: 'external.gemini.fallback',
          attempt: 2,
          timeoutMs: remainingMs,
          errorCode: 'TRANSIENT_FALLBACK_RETRY',
          errorMessage: errMsg,
          meta: {
            provider: 'gemini',
            fromModel: model,
            toModel: GEMINI_TRANSIENT_FALLBACK_MODEL,
            remainingMs,
          },
        });
        try {
          return await streamGeminiModel(GEMINI_TRANSIENT_FALLBACK_MODEL, remainingMs, 2);
        } catch (fallbackErr) {
          throw new Error(classifySafeProviderError('Gemini', fallbackErr));
        }
      }
      throw new Error(classifySafeProviderError('Gemini', err));
    }
  }

  if (config.provider === 'openai') {
    const baseUrl = validateOpenAiBaseUrl(config.baseUrl);
    const callStart = performance.now();
    let firstTokenMs: number | undefined;
    let upstreamStatus: number | undefined;
    const safeEndpoint = `${sanitizeBaseUrlForClient(baseUrl)}/chat/completions`;
    const model = (config.model ?? '').trim() || getDefaultOpenAiModel();

    recordTraceNode('external.openai.chat_completions');

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);
    const combinedSignal = signal
      ? AbortSignal.any([signal, timeoutController.signal])
      : timeoutController.signal;

    try {
      const pinnedAddresses = await assertResolvedHostIsSafe(baseUrl, {
        dnsLookup: options.dnsLookup,
        signal: combinedSignal,
      });

      const parsedHost = new URL(baseUrl).hostname.toLowerCase();
      const isLocalHost = !isPublicDeployment() && isLocalLoopbackHost(parsedHost);
      const { apiKey } = resolveOpenAiApiKey({
        requestApiKey: config.apiKey,
        resolvedBaseUrl: baseUrl,
      });

      if (!apiKey && !isLocalHost) {
        throw new Error(
          '当前接口地址未配置可用 API Key（为防凭据泄露，自定义 Base URL 不会复用服务端 Key）。请在「模型设置」填写对应 Key 或切换到离线演示模式。',
        );
      }

      const endpoint = `${baseUrl}/chat/completions`;

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const payloadBody = JSON.stringify({
        model,
        temperature: 0.9,
        max_tokens: maxOutputTokens,
        stream: Boolean(onDelta),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });

      const response =
        !options.fetchImpl && pinnedAddresses.length > 0
          ? await pinnedNodePost(endpoint, {
              headers,
              body: payloadBody,
              signal: combinedSignal,
              pinnedAddresses,
            })
          : await fetchFn(endpoint, {
              method: 'POST',
              headers,
              redirect: 'error',
              signal: combinedSignal,
              body: payloadBody,
            });

      upstreamStatus = response.status;
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      let resultText: string;
      if (contentType.includes('text/event-stream')) {
        resultText = await consumeOpenAiSseStream(response, combinedSignal, (piece) => {
          if (firstTokenMs === undefined) {
            firstTokenMs = performance.now() - callStart;
          }
          onDelta?.(piece);
        });
        if (!resultText) {
          throw new Error('接口未返回有效文本内容。');
        }
      } else {
        const data = (await response.json()) as {
          choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
        };
        const rawContent = data.choices?.[0]?.message?.content;
        resultText =
          typeof rawContent === 'string'
            ? rawContent.trim()
            : Array.isArray(rawContent)
              ? rawContent
                  .map((part) => (part?.type === 'text' ? part.text ?? '' : ''))
                  .join('')
                  .trim()
              : '';

        if (!resultText) {
          throw new Error('接口未返回有效文本内容。');
        }
        firstTokenMs = performance.now() - callStart;
        onDelta?.(resultText);
      }

      emitObservabilityLog({
        level: 'info',
        category: 'external',
        event: 'external.call.complete',
        node: 'external.openai.chat_completions',
        status: upstreamStatus,
        durationMs: performance.now() - callStart,
        firstTokenMs,
        attempt: 1,
        timeoutMs,
        meta: {
          provider: 'openai',
          model,
          endpoint: safeEndpoint,
          streamed: contentType.includes('text/event-stream'),
          outputChars: resultText.length,
        },
      });
      return resultText;
    } catch (err) {
      const durationMs = performance.now() - callStart;
      const isTimedOut = timeoutController.signal.aborted && !signal?.aborted;
      const isClientAborted = Boolean(signal?.aborted);
      const detectedStatus = upstreamStatus ?? extractHttpStatusFromError(err);
      emitObservabilityLog({
        level: isClientAborted || isTimedOut ? 'warn' : 'error',
        category: 'external',
        event: isTimedOut
          ? 'external.call.timeout'
          : isClientAborted
            ? 'external.call.aborted'
            : detectedStatus
              ? 'external.call.http_error'
              : 'external.call.error',
        node: 'external.openai.chat_completions',
        status: detectedStatus,
        durationMs,
        firstTokenMs,
        attempt: 1,
        timeoutMs,
        errorCode: isTimedOut
          ? 'UPSTREAM_TIMEOUT'
          : isClientAborted
            ? 'CLIENT_ABORTED'
            : detectedStatus
              ? `UPSTREAM_HTTP_${detectedStatus}`
              : 'UPSTREAM_CALL_ERROR',
        errorMessage: err instanceof Error ? err.message : String(err),
        meta: {
          provider: 'openai',
          model,
          endpoint: safeEndpoint,
        },
      });
      throw new Error(classifySafeProviderError('OpenAI 兼容接口', err));
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw new Error(`不支持的 provider: ${String(config.provider)}`);
}
