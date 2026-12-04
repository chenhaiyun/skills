// Request routing. No AWS SDK here: S3 access goes through the injected `store` (see store.mjs).
import { readdirSync, readFileSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { mergeIndexes, search } from '../lib/search.mjs';
import { clearCookie, COOKIE, parseCookies, parseSessionKey, safeNext, sessionCookie, signSession, verifyPassword, verifySession } from './auth.mjs';
import { listPage, loginPage, markdownPage, notFoundPage, viewPage } from './pages.mjs';
import { contentType, isActive, isMarkdown, isVideo, LARGE_BYTES, RENDER_MAX, safeKey, SANDBOX_CSP } from './util.mjs';

const PRESIGN_SECONDS = 300;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
// All clients together: past this, wrong passwords wait 5x longer. A slowdown, not a lockout, so nobody can
// lock the owner out by failing on purpose; a client varying its IP or X-Forwarded-For still gets slowed.
const LOGIN_MAX_FAILURES_TOTAL = 100;
const ATTEMPTS_MAX = 10_000;
const OVERFLOW = '*overflow*';

// The app's own pages: inline script and style only, previews in same-origin (sandboxed) iframes. Videos, and files
// over LARGE_BYTES, are 302s to presigned S3 URLs, so media, frames and images may also come from S3.
const S3 = 'https://*.amazonaws.com';
export const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: ${S3}`,
  `media-src 'self' ${S3}`,
  `frame-src 'self' ${S3}`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

// Fonts and logos under web/static, read once. Public (the login page uses them) and served with CORS, so the
// sandboxed md page, whose origin is opaque, can load the fonts too.
const STATIC_TYPES = { woff2: 'font/woff2', svg: 'image/svg+xml' };
const STATIC = new Map();
for (const dir of ['', 'fonts/']) {
  for (const name of readdirSync(new URL(`./static/${dir}`, import.meta.url))) {
    const type = STATIC_TYPES[name.slice(name.lastIndexOf('.') + 1)];
    if (type) STATIC.set(`/static/${dir}${name}`, { type, body: readFileSync(new URL(`./static/${dir}${name}`, import.meta.url)) });
  }
}

/** A store error meaning the object or version does not exist. */
export class NotFound extends Error {}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}
const html = (res, status, body, headers) =>
  send(res, status, body, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP, ...headers });
const json = (res, status, body) => send(res, status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8' });

async function readBody(req, max = 16 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw Object.assign(new Error('request body too large'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// YAML front matter at the top of an md is metadata, not text: GitHub doesn't render it either.
// Its first line must look like `key:`, so an md that opens with a --- rule keeps its first section.
const FRONT_MATTER = /^\uFEFF?---\r?\n(?=[\w"'-][^\r\n]*:)[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

async function streamToString(body) {
  const chunks = [];
  for await (const c of body) chunks.push(typeof c === 'string' ? Buffer.from(c) : c);
  return Buffer.concat(chunks).toString('utf8');
}

/** The client address: the last X-Forwarded-For hop (added by the endpoint in front of us; earlier hops are whatever
 * the client sent), else the socket. */
function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  const last = xff ? xff.split(',').at(-1).trim() : '';
  return last || req.socket.remoteAddress || '';
}

/**
 * store: { indexes() -> index docs, versions(key) -> [{versionId, lastModified, size}] newest first,
 *          head(key, v) -> {size}, get(key, v) -> {body: Readable, size}, presign(key, v, contentType, seconds) -> url }
 *          Missing objects or versions reject with NotFound.
 * renderMarkdown: (text) -> html. Its output is untrusted and only ever served under SANDBOX_CSP.
 * sessionKey: SESSION_KEY, the hex key that signs session cookies (auth.mjs parseSessionKey).
 * failDelayMs: how long a wrong password waits before the answer.
 */
export function createApp({ store, passwordHash, sessionKey, renderMarkdown, now = () => Date.now(), failDelayMs = 1000 }) {
  const key = parseSessionKey(sessionKey);
  // client ip -> {count, since}: login attempts in the current window. In memory, so per Lambda instance.
  const attempts = new Map();
  let total = 0; // sum of attempts' counts

  async function entries() {
    return mergeIndexes(await store.indexes());
  }

  async function login(req, res, url) {
    if (req.method === 'GET') return html(res, 200, loginPage({ next: safeNext(url.searchParams.get('next')) }));
    if (req.method !== 'POST') return send(res, 405, 'Method Not Allowed', { Allow: 'GET, POST' });
    const form = new URLSearchParams(await readBody(req));
    const next = safeNext(form.get('next'));
    const t = now();
    const forget = (ip, a) => {
      if (attempts.get(ip) !== a) return; // already expired by another request
      attempts.delete(ip);
      total -= a.count;
    };
    for (const [ip, a] of attempts) if (t - a.since >= LOGIN_WINDOW_MS) forget(ip, a);
    // When ATTEMPTS_MAX addresses are tracked, new ones share one overflow bucket, so memory stays bounded and they
    // still get locked out together (fail closed). Entries only leave when their window ends.
    let ip = clientIp(req);
    if (!attempts.has(ip) && attempts.size >= ATTEMPTS_MAX) ip = OVERFLOW;
    let a = attempts.get(ip);
    if (a && a.count >= LOGIN_MAX_FAILURES) {
      const retry = Math.ceil((a.since + LOGIN_WINDOW_MS - t) / 1000);
      return html(res, 429, loginPage({ error: '失败次数太多，请 15 分钟后再试', next }), { 'Retry-After': String(retry) });
    }
    const busy = total >= LOGIN_MAX_FAILURES_TOTAL;
    if (!a) attempts.set(ip, (a = { count: 0, since: t }));
    // Counted before the check, so parallel guesses cannot all slip in before the first one fails.
    a.count++;
    total++;
    if (!(await verifyPassword(form.get('password') ?? '', passwordHash))) {
      await new Promise((r) => setTimeout(r, busy ? failDelayMs * 5 : failDelayMs));
      return html(res, 401, loginPage({ error: '密码不对', next }));
    }
    forget(ip, a);
    return send(res, 303, '', { Location: next, 'Set-Cookie': sessionCookie(signSession(key, now())) });
  }

  async function apiSearch(res, url) {
    const p = url.searchParams;
    const int = (name, dflt, max) => Math.min(max, Math.max(0, Number.parseInt(p.get(name) ?? '', 10) || dflt));
    const result = search(await entries(), {
      q: p.get('q') ?? '',
      machine: p.get('machine') ?? '',
      project: p.get('project') ?? '',
      type: p.get('type') ?? '',
      offset: int('offset', 0, Number.MAX_SAFE_INTEGER),
      limit: int('limit', 50, 200) || 50,
    });
    return json(res, 200, result);
  }

  async function view(res, url, tail) {
    const k = safeKey(tail, ['files/']);
    const entry = k && (await entries()).find((e) => e.key === k);
    if (!entry) return html(res, 404, notFoundPage('这个产物不在归档里'));
    const versions = await store.versions(k);
    const v = url.searchParams.get('v') || null;
    if (v && !versions.some((x) => x.versionId === v)) return html(res, 404, notFoundPage('找不到这个版本'));
    let markdownTooLarge = false;
    if (entry.type === 'md') {
      try {
        markdownTooLarge = (await store.head(k, v)).size > RENDER_MAX;
      } catch (err) {
        if (err instanceof NotFound) return html(res, 404, notFoundPage('这个产物不在归档里'));
        throw err;
      }
    }
    return html(res, 200, viewPage({ entry, versions, versionId: v, markdownTooLarge }));
  }

  /** `/files/<md>?render=md`: the md as a standalone html page, sandboxed like an archived html. */
  async function renderedMarkdown(res, k, v) {
    const obj = await store.get(k, v);
    if (obj.size > RENDER_MAX) {
      obj.body.destroy?.();
      return send(res, 413, 'Too large to render');
    }
    const page = markdownPage(k.slice(k.lastIndexOf('/') + 1), renderMarkdown((await streamToString(obj.body)).replace(FRONT_MATTER, '')));
    return send(res, 200, page, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': SANDBOX_CSP,
      'Cache-Control': 'private, max-age=60',
    });
  }

  async function file(req, res, url, tail) {
    const k = safeKey(tail);
    if (!k) return send(res, 404, 'Not Found');
    const v = url.searchParams.get('v') || null;
    const type = contentType(k);
    try {
      if (url.searchParams.get('render') === 'md' && isMarkdown(k)) return await renderedMarkdown(res, k, v);
      if (isVideo(k) || (await store.head(k, v)).size > LARGE_BYTES) {
        return send(res, 302, '', { Location: await store.presign(k, v, type, PRESIGN_SECONDS) });
      }
      const obj = await store.get(k, v);
      // The browser may have gone while S3 answered (a list page drops cover frames as they scroll away).
      // pipeline() would then throw without touching the body, and an open body keeps its pooled S3 socket.
      if (res.destroyed) return obj.body.destroy?.();
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': obj.size,
        'Cache-Control': 'private, max-age=60',
        'X-Content-Type-Options': 'nosniff',
        ...(isActive(k) ? { 'Content-Security-Policy': SANDBOX_CSP } : {}),
      });
      if (req.method === 'HEAD') {
        obj.body.destroy?.();
        return res.end();
      }
      await pipeline(obj.body, res).catch((err) => {
        // A browser leaving mid-copy is not a failure, and pipeline() has closed the body; an S3 error still throws.
        if (err.code === 'ERR_STREAM_PREMATURE_CLOSE' && res.destroyed) return;
        throw err;
      });
    } catch (err) {
      if (err instanceof NotFound && !res.headersSent) return send(res, 404, 'Not Found');
      throw err;
    }
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://local');
    const path = url.pathname;
    // The cookie is SameSite=None, so refuse cross-site form posts (login CSRF, forced logout).
    if (req.method === 'POST' && req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) {
      return send(res, 403, 'Forbidden');
    }
    if (path === '/favicon.ico') return send(res, 204, '', { 'Cache-Control': 'max-age=86400' }); // browsers ask on every page
    if (STATIC.has(path)) {
      const f = STATIC.get(path);
      return send(res, 200, f.body, { 'Content-Type': f.type, 'Cache-Control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*' });
    }
    if (path === '/login') return login(req, res, url);
    if (path === '/logout' && req.method === 'POST') return send(res, 303, '', { Location: '/login', 'Set-Cookie': clearCookie });

    if (!verifySession(key, parseCookies(req.headers.cookie)[COOKIE], now())) {
      if (path.startsWith('/api/')) return json(res, 401, { error: 'unauthorized' });
      return send(res, 302, '', { Location: `/login?next=${encodeURIComponent(path + url.search)}` });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    if (path === '/') return html(res, 200, listPage({ machines: new Set((await entries()).map((e) => e.machine)).size }));
    if (path === '/api/search') return apiSearch(res, url);
    // url.pathname is still percent-encoded (and dot segments are resolved), so safeKey decodes exactly once.
    if (path.startsWith('/view/')) return view(res, url, path.slice('/view/'.length));
    if (path.startsWith('/files/')) return file(req, res, url, path.slice('/files/'.length));
    return send(res, 404, 'Not Found');
  }

  return async function handle(req, res) {
    try {
      await route(req, res);
    } catch (err) {
      console.error('%s %s failed:', req.method, req.url, err); // the url as an argument: a % in it isn't a format code
      if (res.headersSent) res.destroy(err);
      else if (err.status === 413) send(res, 413, 'Payload Too Large');
      else send(res, 500, 'Internal Server Error');
    }
  };
}
