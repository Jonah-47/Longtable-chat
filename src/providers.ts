import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI } from '@google/genai';
import { isPublicDeployment } from './guardrails.js';
import type { ProviderConfig } from './types.js';

const DEPRECATED_GEMINI_PREFIXES = ['gemini-1.5-', 'gemini-2.0-', 'gemini-2.5-'];
const GEMINI_TRANSIENT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

export type DnsLookupFn = (
  hostname: string,
) => Promise<Array<{ address: string; family: number }>>;

export function getDefaultGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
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
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // Link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) || // RFC1918
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) || // RFC1918
    (a === 198 && (b === 18 || b === 19)) || // Benchmarking
    a >= 224 // Multicast & reserved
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
    // IPv4-mapped IPv6 (e.g., ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) return isNonPublicIpv4(mapped);
      return true;
    }
    const firstHextet = clean.split(':')[0] ?? '';
    const firstVal = Number.parseInt(firstHextet || '0', 16);
    if (!Number.isFinite(firstVal)) return true;
    // Unique Local fc00::/7 (0xfc00..0xfdff)
    if ((firstVal & 0xfe00) === 0xfc00) return true;
    // Link-Local fe80::/10 (0xfe80..0xfebf)
    if ((firstVal & 0xffc0) === 0xfe80) return true;
    // Multicast ff00::/8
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

  // Block integer/hex/octal obfuscated IPv4 host forms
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

/**
 * Validates user-supplied OpenAI-compatible base URLs:
 * - Rejects embedded credentials, query/hash tokens, obfuscated IP literals, and metadata/link-local hosts.
 * - In public deployments (VERCEL=1 or PUBLIC_MODE=1): strictly requires https://, blocks all loopback/private/internal hosts,
 *   and enforces optional OPENAI_ALLOWED_HOSTS allowlist if configured.
 * - In local mode: requires https:// for external hosts, allows http:// only on loopback for Ollama/LM Studio.
 */
export function validateOpenAiBaseUrl(rawUrl?: string, options?: { publicMode?: boolean }): string {
  const publicMode = options?.publicMode ?? isPublicDeployment();
  const candidate = (rawUrl ?? '').trim() || getDefaultOpenAiBaseUrl();

  // Pre-check raw authority before URL normalization (catches integer/octal/hex IPv4 forms normalized by WHATWG URL)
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

/**
 * Resolves DNS for outbound custom hosts and verifies every resolved IP is public before connecting.
 */
export async function assertResolvedHostIsSafe(
  resolvedUrl: string,
  options?: { publicMode?: boolean; dnsLookup?: DnsLookupFn },
): Promise<void> {
  const publicMode = options?.publicMode ?? isPublicDeployment();
  const parsed = new URL(resolvedUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (!publicMode && isLocalLoopbackHost(host)) {
    return;
  }

  if (net.isIP(host) !== 0) {
    if (isNonPublicIp(host)) {
      throw new Error('出于安全限制，目标 IP 属于非公网地址，已拒绝连接。');
    }
    return;
  }

  const lookupFn: DnsLookupFn =
    options?.dnsLookup ?? ((h) => dns.lookup(h, { all: true, verbatim: true }));

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookupFn(host);
  } catch {
    throw new Error('无法解析目标接口域名，请检查 Base URL。');
  }

  if (!addresses || addresses.length === 0) {
    throw new Error('目标接口域名未返回有效 IP 地址。');
  }

  for (const record of addresses) {
    if (isNonPublicIp(record.address)) {
      throw new Error('出于安全限制，目标域名解析到了内网或保留地址，已拒绝连接。');
    }
  }
}

/**
 * Resolves the effective OpenAI-compatible API key with strict credential isolation:
 * Server OPENAI_API_KEY is ONLY attached when targeting the server-configured default baseUrl.
 */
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

function withAbortTimeout<T>(promise: Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      return;
    }

    const timer = setTimeout(() => {
      reject(Object.assign(new Error('请求超时'), { name: 'AbortError' }));
    }, timeoutMs);

    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (value) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export async function generateWithProvider(options: {
  config: ProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}): Promise<string> {
  const { config, systemPrompt, userPrompt, signal } = options;
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1_000, Math.min(options.timeoutMs ?? 20_000, 35_000));

  if (config.provider === 'gemini') {
    const apiKey = (config.apiKey ?? '').trim() || (process.env.GEMINI_API_KEY ?? '').trim();
    if (!apiKey) {
      throw new Error(
        '未检测到 Gemini API Key。请在右上角「模型设置」填写 Key，或在服务端配置 GEMINI_API_KEY，或切换到离线演示模式。',
      );
    }

    const model = sanitizeGeminiModel(config.model);
    const client = new GoogleGenAI({ apiKey });

    const callGeminiModel = async (targetModel: string, budgetMs: number): Promise<string> => {
      const interaction = await withAbortTimeout(
        client.interactions.create({
          model: targetModel,
          system_instruction: systemPrompt,
          input: userPrompt,
          store: false,
        }),
        budgetMs,
        signal,
      );
      const text = interaction.output_text?.trim();
      if (!text) {
        throw new Error('Gemini 未返回有效文本内容。');
      }
      return text;
    };

    const startedAt = Date.now();
    try {
      return await callGeminiModel(model, timeoutMs);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const isTransientOverload =
        /\b503\b|UNAVAILABLE|high demand|overloaded/i.test(errMsg) ||
        (err instanceof Error && err.name === 'AbortError' && !signal?.aborted);
      const remainingMs = timeoutMs - (Date.now() - startedAt);
      if (isTransientOverload && model !== GEMINI_TRANSIENT_FALLBACK_MODEL && remainingMs >= 3_000) {
        try {
          return await callGeminiModel(GEMINI_TRANSIENT_FALLBACK_MODEL, remainingMs);
        } catch (fallbackErr) {
          throw new Error(classifySafeProviderError('Gemini', fallbackErr));
        }
      }
      throw new Error(classifySafeProviderError('Gemini', err));
    }
  }

  if (config.provider === 'openai') {
    const baseUrl = validateOpenAiBaseUrl(config.baseUrl);
    await assertResolvedHostIsSafe(baseUrl, { dnsLookup: options.dnsLookup });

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

    const model = (config.model ?? '').trim() || getDefaultOpenAiModel();
    const endpoint = `${baseUrl}/chat/completions`;

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);
    const combinedSignal = signal
      ? AbortSignal.any([signal, timeoutController.signal])
      : timeoutController.signal;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers,
        redirect: 'error',
        signal: combinedSignal,
        body: JSON.stringify({
          model,
          temperature: 0.85,
          max_tokens: 600,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
      };
      const rawContent = data.choices?.[0]?.message?.content;
      const text =
        typeof rawContent === 'string'
          ? rawContent.trim()
          : Array.isArray(rawContent)
            ? rawContent
                .map((part) => (part?.type === 'text' ? part.text ?? '' : ''))
                .join('')
                .trim()
            : '';

      if (!text) {
        throw new Error('接口未返回有效文本内容。');
      }
      return text;
    } catch (err) {
      throw new Error(classifySafeProviderError('OpenAI 兼容接口', err));
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw new Error(`不支持的 provider: ${String(config.provider)}`);
}
