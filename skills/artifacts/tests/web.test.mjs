// Web Function tests. Imports only modules without the AWS SDK; S3 is a fake store.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { after, before, describe, test } from 'node:test';
import { createApp, NotFound } from '../web/app.mjs';
import { COOKIE, hashPassword, parseCookies, safeNext, sessionKey, signSession, verifyPassword, verifySession } from '../web/auth.mjs';
import { viewPage } from '../web/pages.mjs';
import { contentType, fileUrl, formatSize, isVideo, keyPath, relTime, safeKey } from '../web/util.mjs';

describe('auth', () => {
  test('hashPassword and verifyPassword round-trip with the scrypt:<salt>:<hash> format', async () => {
    const h = await hashPassword('s3cret', Buffer.from('00112233445566778899aabbccddeeff', 'hex'));
    assert.match(h, /^scrypt:00112233445566778899aabbccddeeff:[0-9a-f]{64}$/);
    assert.equal(await verifyPassword('s3cret', h), true);
    assert.equal(await verifyPassword('wrong', h), false);
    await assert.rejects(verifyPassword('x', 'plain'), /PASSWORD_HASH/);
  });

  test('session cookies expire after 30 days and reject tampering or another key', () => {
    const key = sessionKey('scrypt:aa:' + 'b'.repeat(64));
    const t = Date.UTC(2026, 10, 30);
    const v = signSession(key, t);
    assert.equal(verifySession(key, v, t), true);
    assert.equal(verifySession(key, v, t + 29 * 86400e3), true);
    assert.equal(verifySession(key, v, t + 31 * 86400e3), false);
    const [exp, mac] = v.split('.');
    assert.equal(verifySession(key, `${Number(exp) + 999999}.${mac}`, t), false);
    assert.equal(verifySession(sessionKey('scrypt:cc:' + 'd'.repeat(64)), v, t), false);
    assert.equal(verifySession(key, undefined, t), false);
    assert.equal(verifySession(key, 'garbage', t), false);
  });

  test('safeNext keeps same-origin paths only', () => {
    assert.equal(safeNext('/view/files/a?v=1'), '/view/files/a?v=1');
    for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', '', null, '/a\r\nSet-Cookie: x']) assert.equal(safeNext(bad), '/');
  });

  test('parseCookies', () => {
    assert.deepEqual(parseCookies('a=1; artifacts_session=9.ab ; b=x=y'), { a: '1', artifacts_session: '9.ab', b: 'x=y' });
    assert.deepEqual(parseCookies(undefined), {});
  });
});

describe('util', () => {
  test('safeKey allows files/ and previews/ only, without dot segments', () => {
    assert.equal(safeKey('files/devbox/home/u/a%20b.html'), 'files/devbox/home/u/a b.html');
    assert.equal(safeKey('previews/devbox/tmp/x.pptx.pdf'), 'previews/devbox/tmp/x.pptx.pdf');
    for (const bad of ['index/devbox.json', 'code/web.zip', 'files/a/../../index/x.json', 'files/a/%2e%2e/b', 'files//a', 'files/a/./b', 'files/%E0%A4%A', 'files/a%00b', 'files/a\\b']) {
      assert.equal(safeKey(bad), null, bad);
    }
    assert.equal(safeKey('previews/a.pdf', ['files/']), null);
  });

  test('keyPath encodes each segment and keeps slashes', () => {
    assert.equal(keyPath('files/m/home/u/中 文#1.html'), 'files/m/home/u/%E4%B8%AD%20%E6%96%87%231.html');
    assert.equal(fileUrl('files/m/a.md', 'v/1+2'), '/files/files/m/a.md?v=v%2F1%2B2');
  });

  test('contentType and isVideo map by extension', () => {
    assert.equal(contentType('files/m/a.HTML'), 'text/html; charset=utf-8');
    assert.equal(contentType('files/m/a.md'), 'text/markdown; charset=utf-8');
    assert.equal(contentType('files/m/a.svg'), 'image/svg+xml');
    assert.equal(contentType('files/m/a.jpeg'), 'image/jpeg');
    assert.equal(contentType('files/m/a.xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.equal(contentType('files/m/noext'), 'application/octet-stream');
    assert.equal(contentType('files/m.d/noext'), 'application/octet-stream');
    assert.ok(isVideo('files/m/a.MOV') && isVideo('files/m/a.webm') && !isVideo('files/m/a.png'));
  });

  test('formatSize and relTime', () => {
    assert.equal(formatSize(512), '512 B');
    assert.equal(formatSize(48213), '47 KB');
    assert.equal(formatSize(1.5 * 1024 * 1024), '1.5 MB');
    const now = Date.parse('2026-11-30T08:00:00Z');
    assert.equal(relTime('2026-11-30T07:59:30Z', now), '刚刚');
    assert.equal(relTime('2026-11-30T07:00:00Z', now), '1 小时前');
    assert.equal(relTime('2026-11-27T08:00:00Z', now), '3 天前');
    assert.match(relTime('2026-01-01T12:00:00Z', now), /^2026-01-01$/);
  });
});

describe('pages', () => {
  const base = { key: 'files/m/tmp/a.html', path: '/tmp/a.html', name: 'a.html', machine: 'm', type: 'html', size: 10, tags: [], errors: [] };

  test('viewPage escapes user content and labels the prompt', () => {
    const page = viewPage({ entry: { ...base, title: '<script>x</script>', prompt: '画 <b>图</b>', errors: [{ step: 'describe', message: 'Bedrock 超时' }] } });
    assert.ok(!page.includes('<script>x</script>'));
    assert.ok(page.includes('&lt;script&gt;x&lt;/script&gt;'));
    assert.ok(page.includes('需求原话') && page.includes('画 &lt;b&gt;图&lt;/b&gt;'));
    assert.ok(page.includes('describe：Bedrock 超时'));
  });

  test('viewPage previews each type', () => {
    assert.match(viewPage({ entry: base }), /<iframe src="\/files\/files\/m\/tmp\/a\.html"/);
    assert.match(viewPage({ entry: { ...base, type: 'image', key: 'files/m/a.png' } }), /<img src="\/files\/files\/m\/a\.png"/);
    assert.match(viewPage({ entry: { ...base, type: 'video', key: 'files/m/a.mp4' } }), /<video controls[^>]*src="\/files\/files\/m\/a\.mp4"/);
    assert.match(viewPage({ entry: { ...base, type: 'office', key: 'files/m/a.pptx', preview: 'previews/m/a.pptx.pdf' } }), /<iframe src="\/files\/previews\/m\/a\.pptx\.pdf"/);
    const noPreview = viewPage({ entry: { ...base, type: 'office', key: 'files/m/a.pptx', preview: null } });
    assert.ok(!noPreview.includes('<iframe') && noPreview.includes('没有 PDF 预览'));
    assert.match(viewPage({ entry: { ...base, type: 'md' }, markdownHtml: '<h1>Hi</h1>' }), /<div class="md"><h1>Hi<\/h1><\/div>/);
  });

  test('viewPage numbers versions oldest = 1 and never shows version ids as text', () => {
    const versions = [
      { versionId: 'v3id', lastModified: '2026-11-03T00:00:00.000Z', size: 3 },
      { versionId: 'v2id', lastModified: '2026-11-02T00:00:00.000Z', size: 2 },
      { versionId: 'v1id', lastModified: '2026-11-01T00:00:00.000Z', size: 1 },
    ];
    const page = viewPage({ entry: base, versions, versionId: 'v1id' });
    assert.ok(page.includes('版本 3（最新）') && page.includes('版本 1'));
    assert.match(page, /<li class="cur">版本 1/);
    assert.match(page, /<iframe src="\/files\/files\/m\/tmp\/a\.html\?v=v1id"/);
    assert.ok(!/>[^<]*v2id/.test(page), 'version id only appears inside URLs');
  });
});

describe('app', () => {
  const hashP = hashPassword('pw', Buffer.alloc(16, 7));
  const objects = new Map([
    ['files/devbox/tmp/a.md', { versions: [{ versionId: 'v2', lastModified: '2026-11-02T00:00:00.000Z', body: '# 新标题' }, { versionId: 'v1', lastModified: '2026-11-01T00:00:00.000Z', body: '# 旧标题' }] }],
    ['files/devbox/tmp/site/a.html', { versions: [{ versionId: 'h1', lastModified: '2026-11-01T00:00:00.000Z', body: '<p>hi</p>' }] }],
    ['files/devbox/tmp/big.pdf', { versions: [{ versionId: 'b1', lastModified: '2026-11-01T00:00:00.000Z', body: 'x', size: 11 * 1024 * 1024 }] }],
  ]);
  const pick = (key, v) => {
    const o = objects.get(key);
    const ver = o && (v ? o.versions.find((x) => x.versionId === v) : o.versions[0]);
    if (!ver) throw new NotFound(key);
    return ver;
  };
  const store = {
    indexes: async () => [
      { machine: 'devbox', items: {
        '/tmp/a.md': { key: 'files/devbox/tmp/a.md', path: '/tmp/a.md', name: 'a.md', machine: 'devbox', type: 'md', title: '笔记', tags: ['会议'], mtime: '2026-11-02T00:00:00Z', excerpt: 'x' },
        '/tmp/site/a.html': { key: 'files/devbox/tmp/site/a.html', path: '/tmp/site/a.html', name: 'a.html', machine: 'devbox', type: 'html', title: '页面', mtime: '2026-11-01T00:00:00Z' },
      } },
      { machine: 'mac', items: { '/v.mp4': { key: 'files/mac/v.mp4', path: '/v.mp4', name: 'v.mp4', machine: 'mac', type: 'video', mtime: '2026-10-01T00:00:00Z' } } },
    ],
    versions: async (key) => (objects.get(key)?.versions ?? []).map(({ versionId, lastModified, body }) => ({ versionId, lastModified, size: body.length })),
    head: async (key, v) => {
      const ver = pick(key, v);
      return { size: ver.size ?? Buffer.byteLength(ver.body) };
    },
    get: async (key, v) => {
      const ver = pick(key, v);
      return { body: Readable.from([Buffer.from(ver.body)]), size: Buffer.byteLength(ver.body) };
    },
    presign: async (key, v, type, seconds) => `https://s3.example/${key}?v=${v ?? ''}&type=${encodeURIComponent(type)}&ttl=${seconds}`,
  };

  let server;
  let base;
  let cookie;
  before(async () => {
    const passwordHash = await hashP;
    const app = createApp({ store, passwordHash, renderMarkdown: (t) => `<h1>${t.replace(/^# /, '')}</h1>` });
    server = createServer(app).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
    cookie = `${COOKIE}=${signSession(sessionKey(passwordHash))}`;
  });
  after(() => server.close());

  const get = (path, headers = {}) => fetch(base + path, { redirect: 'manual', headers: { cookie, ...headers } });

  test('unauthenticated: pages redirect to /login, api answers 401', async () => {
    const page = await fetch(base + '/view/files/devbox/tmp/a.md?v=v1', { redirect: 'manual' });
    assert.equal(page.status, 302);
    assert.equal(page.headers.get('location'), '/login?next=%2Fview%2Ffiles%2Fdevbox%2Ftmp%2Fa.md%3Fv%3Dv1');
    const api = await fetch(base + '/api/search');
    assert.equal(api.status, 401);
    assert.deepEqual(await api.json(), { error: 'unauthorized' });
    assert.equal((await fetch(base + '/files/files/devbox/tmp/a.md', { redirect: 'manual' })).status, 302);
  });

  test('login: wrong password 401, right password sets the cookie and redirects to next', async () => {
    assert.equal((await fetch(base + '/login')).status, 200);
    const post = (body) => fetch(base + '/login', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
    const bad = await post('password=nope&next=%2F');
    assert.equal(bad.status, 401);
    assert.match(await bad.text(), /密码不对/);
    const ok = await post('password=pw&next=%2Fview%2Ffiles%2Fx');
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.get('location'), '/view/files/x');
    const set = ok.headers.get('set-cookie');
    assert.match(set, /^artifacts_session=\d+\.[0-9a-f]{64}; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=2592000$/);
    assert.equal((await fetch(base + '/', { headers: { cookie: set.split(';')[0] } })).status, 200);
    const evil = await post('password=pw&next=%2F%2Fevil.com');
    assert.equal(evil.headers.get('location'), '/');
  });

  test('logout clears the cookie', async () => {
    const r = await fetch(base + '/logout', { method: 'POST', redirect: 'manual', headers: { cookie } });
    assert.equal(r.status, 303);
    assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
  });

  test('/api/search merges all indexes', async () => {
    const r = await get('/api/search?q=' + encodeURIComponent('会议'));
    const data = await r.json();
    assert.equal(data.total, 1);
    assert.equal(data.items[0].key, 'files/devbox/tmp/a.md');
    assert.ok(!('excerpt' in data.items[0]));
    const all = await (await get('/api/search?machine=mac&limit=abc')).json();
    assert.equal(all.total, 1);
    assert.deepEqual(all.facets.machine, { devbox: 2, mac: 1 });
  });

  test('/view renders markdown of the latest or the requested version', async () => {
    const latest = await (await get('/view/files/devbox/tmp/a.md')).text();
    assert.ok(latest.includes('<h1>新标题</h1>') && latest.includes('版本 2（最新）'));
    const old = await (await get('/view/files/devbox/tmp/a.md?v=v1')).text();
    assert.ok(old.includes('<h1>旧标题</h1>'));
    assert.equal((await get('/view/files/devbox/tmp/a.md?v=nope')).status, 404);
    assert.equal((await get('/view/files/devbox/nothere.md')).status, 404);
  });

  test('/files streams small files, presigns videos and large files, rejects other prefixes', async () => {
    const html = await get('/files/files/devbox/tmp/site/a.html');
    assert.equal(html.status, 200);
    assert.equal(html.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(html.headers.get('cache-control'), 'private, max-age=60');
    assert.equal(await html.text(), '<p>hi</p>');
    const md = await get('/files/files/devbox/tmp/a.md?v=v1');
    assert.equal(md.headers.get('content-type'), 'text/markdown; charset=utf-8');
    assert.equal(await md.text(), '# 旧标题');
    const video = await get('/files/files/mac/v.mp4');
    assert.equal(video.status, 302);
    assert.equal(video.headers.get('location'), 'https://s3.example/files/mac/v.mp4?v=&type=video%2Fmp4&ttl=300');
    const big = await get('/files/files/devbox/tmp/big.pdf');
    assert.equal(big.status, 302);
    assert.match(big.headers.get('location'), /type=application%2Fpdf/);
    for (const p of ['/files/index/devbox.json', '/files/files/devbox/%2e%2e/%2e%2e/index/devbox.json', '/files/files/devbox/missing.md', '/nope']) {
      assert.equal((await get(p)).status, 404, p);
    }
  });

  test('a store failure answers 500 and the server keeps serving', async (t) => {
    const errors = t.mock.method(console, 'error', () => {});
    const original = store.indexes;
    store.indexes = async () => {
      throw new Error('S3 down');
    };
    try {
      assert.equal((await get('/api/search')).status, 500);
    } finally {
      store.indexes = original;
    }
    assert.equal(errors.mock.callCount(), 1);
    assert.equal((await get('/api/search')).status, 200);
  });
});
