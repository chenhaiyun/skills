// Request routing. No AWS SDK here: S3 access goes through the injected `store` (see store.mjs).
import { pipeline } from 'node:stream/promises';
import { mergeIndexes, search } from '../lib/search.mjs';
import { clearCookie, COOKIE, parseCookies, safeNext, sessionCookie, sessionKey, signSession, verifyPassword, verifySession } from './auth.mjs';
import { listPage, loginPage, notFoundPage, viewPage } from './pages.mjs';
import { contentType, isVideo, LARGE_BYTES, safeKey } from './util.mjs';

const MD_RENDER_MAX = 2 * 1024 * 1024;
const PRESIGN_SECONDS = 300;

/** A store error meaning the object or version does not exist. */
export class NotFound extends Error {}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
const html = (res, status, body, headers) => send(res, status, body, { 'Content-Type': 'text/html; charset=utf-8', ...headers });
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

async function streamToString(body) {
  const chunks = [];
  for await (const c of body) chunks.push(typeof c === 'string' ? Buffer.from(c) : c);
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * store: { indexes() -> index docs, versions(key) -> [{versionId, lastModified, size}] newest first,
 *          head(key, v) -> {size}, get(key, v) -> {body: Readable, size}, presign(key, v, contentType, seconds) -> url }
 *          Missing objects or versions reject with NotFound.
 * renderMarkdown: (text) -> html
 */
export function createApp({ store, passwordHash, renderMarkdown, now = () => Date.now() }) {
  const key = sessionKey(passwordHash);

  async function entries() {
    return mergeIndexes(await store.indexes());
  }

  async function login(req, res, url) {
    if (req.method === 'GET') return html(res, 200, loginPage({ next: safeNext(url.searchParams.get('next')) }));
    if (req.method !== 'POST') return send(res, 405, 'Method Not Allowed', { Allow: 'GET, POST' });
    const form = new URLSearchParams(await readBody(req));
    const next = safeNext(form.get('next'));
    if (!(await verifyPassword(form.get('password') ?? '', passwordHash))) {
      return html(res, 401, loginPage({ error: '密码不对', next }));
    }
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
    let markdownHtml = null;
    if (entry.type === 'md') {
      const obj = await store.get(k, v);
      if (obj.size <= MD_RENDER_MAX) markdownHtml = renderMarkdown(await streamToString(obj.body));
      else obj.body.destroy?.();
    }
    return html(res, 200, viewPage({ entry, versions, versionId: v, markdownHtml }));
  }

  async function file(req, res, url, tail) {
    const k = safeKey(tail);
    if (!k) return send(res, 404, 'Not Found');
    const v = url.searchParams.get('v') || null;
    const type = contentType(k);
    try {
      if (isVideo(k) || (await store.head(k, v)).size > LARGE_BYTES) {
        return send(res, 302, '', { Location: await store.presign(k, v, type, PRESIGN_SECONDS) });
      }
      const obj = await store.get(k, v);
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': obj.size, 'Cache-Control': 'private, max-age=60' });
      if (req.method === 'HEAD') {
        obj.body.destroy?.();
        return res.end();
      }
      await pipeline(obj.body, res);
    } catch (err) {
      if (err instanceof NotFound && !res.headersSent) return send(res, 404, 'Not Found');
      throw err;
    }
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://local');
    const path = url.pathname;
    if (path === '/login') return login(req, res, url);
    if (path === '/logout' && req.method === 'POST') return send(res, 303, '', { Location: '/login', 'Set-Cookie': clearCookie });

    if (!verifySession(key, parseCookies(req.headers.cookie)[COOKIE], now())) {
      if (path.startsWith('/api/')) return json(res, 401, { error: 'unauthorized' });
      return send(res, 302, '', { Location: `/login?next=${encodeURIComponent(path + url.search)}` });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    if (path === '/') return html(res, 200, listPage());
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
      console.error(`${req.method} ${req.url} failed:`, err);
      if (res.headersSent) res.destroy(err);
      else if (err.status === 413) send(res, 413, 'Payload Too Large');
      else send(res, 500, 'Internal Server Error');
    }
  };
}
