import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MemoryRateLimiter } from './guardrails.js';
import {
  applySecurityHeaders,
  handleChat,
  handleDebate,
  handleHealth,
  handleMasters,
  sendJson,
  withHttpTraceSync,
} from './httpHandlers.js';
import { recordTraceNode, setTraceError } from './observability.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.resolve(PROJECT_ROOT, 'public');
const DIST_WEB_DIR = path.resolve(PROJECT_ROOT, 'dist-web');

const SPA_FALLBACK_RE = /^\/((?!api(?:\/|$)|assets(?:\/|$)|avatars(?:\/|$)|.*\.).*)$/;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export function loadDotEnvFiles(rootDir = PROJECT_ROOT): void {
  // Load .env.local first so local overrides take precedence over .env (while shell env stays highest)
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(rootDir, filename);
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

function serveStaticFile(reqPath: string, res: http.ServerResponse, staticDir: string): void {
  let cleanPath = reqPath.split('?')[0] ?? '/';
  if (cleanPath === '/favicon.ico') {
    res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' });
    res.end();
    return;
  }
  if (cleanPath === '/') cleanPath = '/index.html';

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(cleanPath);
  } catch {
    setTraceError('MALFORMED_URI', 'Invalid URI encoding');
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  let targetPath = path.resolve(staticDir, `.${decodedPath}`);
  if (targetPath !== staticDir && !targetPath.startsWith(`${staticDir}${path.sep}`)) {
    setTraceError('PATH_TRAVERSAL_BLOCKED', 'Forbidden static path');
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    const indexFallback = path.resolve(staticDir, 'index.html');
    if (SPA_FALLBACK_RE.test(decodedPath) && fs.existsSync(indexFallback)) {
      targetPath = indexFallback;
    } else {
      setTraceError('NOT_FOUND', `Static asset not found: ${decodedPath}`);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const content = fs.readFileSync(targetPath);
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
  };
  if (decodedPath.startsWith('/avatars/') || decodedPath.startsWith('/assets/')) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  }
  res.writeHead(200, headers);
  res.end(content);
}

export function createAppServer(options?: {
  demoDelayMs?: number;
  rateLimiter?: MemoryRateLimiter;
  staticDir?: string;
}): http.Server {
  const demoDelayMs = options?.demoDelayMs ?? 180;
  const rateLimiter = options?.rateLimiter ?? new MemoryRateLimiter();
  const staticDir = options?.staticDir ? path.resolve(options.staticDir) : PUBLIC_DIR;

  return http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const urlPath = (req.url ?? '/').split('?')[0] ?? '/';

    applySecurityHeaders(res);

    if (urlPath === '/api/health') {
      handleHealth(req, res);
      return;
    }

    if (urlPath === '/api/masters') {
      handleMasters(req, res);
      return;
    }

    if (urlPath === '/api/chat') {
      await handleChat(req, res, { demoDelayMs, rateLimiter });
      return;
    }

    if (urlPath === '/api/debate') {
      await handleDebate(req, res, { demoDelayMs, rateLimiter });
      return;
    }

    if (method === 'GET') {
      withHttpTraceSync(req, res, 'static', () => {
        recordTraceNode('static.serve');
        serveStaticFile(urlPath, res, staticDir);
      });
      return;
    }

    withHttpTraceSync(req, res, 'fallback', () => {
      sendJson(res, 405, { error: 'Method Not Allowed', code: 'METHOD_NOT_ALLOWED' });
    });
  });
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  loadDotEnvFiles();
  const port = Number(process.env.PORT ?? 3210) || 3210;
  const host = process.env.HOST?.trim() || '127.0.0.1';
  const staticDir = fs.existsSync(path.join(DIST_WEB_DIR, 'index.html')) ? DIST_WEB_DIR : PUBLIC_DIR;
  const server = createAppServer({ staticDir });

  server.listen(port, host, () => {
    console.log(`长桌 · Longtable V2 已启动：http://${host}:${port}（静态目录：${path.basename(staticDir)}）`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
