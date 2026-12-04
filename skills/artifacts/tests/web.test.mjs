// Web Function tests. Imports only modules without the AWS SDK; S3 is a fake store.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { after, before, describe, test } from 'node:test';
import { createApp, NotFound, PAGE_CSP } from '../web/app.mjs';
import { createHmac } from 'node:crypto';
import { COOKIE, hashPassword, newSessionKey, parseCookies, parseSessionKey, safeNext, signSession, verifyPassword, verifySession } from '../web/auth.mjs';
import { coverFrame, listPage, loginPage, viewPage } from '../web/pages.mjs';
import { contentType, fileUrl, formatSize, isActive, isVideo, keyPath, markdownUrl, relTime, safeKey, SANDBOX_CSP } from '../web/util.mjs';

const SANDBOX_ATTR = 'sandbox="allow-scripts allow-popups allow-forms allow-modals"';

describe('auth', () => {
  test('hashPassword and verifyPassword round-trip with the scrypt:<salt>:<hash> format', async () => {
    const h = await hashPassword('s3cret', Buffer.from('00112233445566778899aabbccddeeff', 'hex'));
    assert.match(h, /^scrypt:00112233445566778899aabbccddeeff:[0-9a-f]{64}$/);
    assert.equal(await verifyPassword('s3cret', h), true);
    assert.equal(await verifyPassword('wrong', h), false);
    await assert.rejects(verifyPassword('x', 'plain'), /PASSWORD_HASH/);
  });

  test('session cookies expire after 30 days and reject tampering or another key', () => {
    const key = parseSessionKey('ab'.repeat(32));
    const t = Date.UTC(2026, 10, 30);
    const v = signSession(key, t);
    assert.equal(verifySession(key, v, t), true);
    assert.equal(verifySession(key, v, t + 29 * 86400e3), true);
    assert.equal(verifySession(key, v, t + 31 * 86400e3), false);
    const [exp, mac] = v.split('.');
    assert.equal(verifySession(key, `${Number(exp) + 999999}.${mac}`, t), false);
    assert.equal(verifySession(parseSessionKey('cd'.repeat(32)), v, t), false);
    assert.equal(verifySession(key, undefined, t), false);
    assert.equal(verifySession(key, 'garbage', t), false);
  });

  test('the session key is its own random secret, never the password hash', () => {
    assert.throws(() => parseSessionKey(''), /SESSION_KEY/);
    assert.throws(() => parseSessionKey('scrypt:aa:' + 'b'.repeat(64)), /SESSION_KEY/);
    assert.match(newSessionKey(), /^[0-9a-f]{64}$/);
    assert.notEqual(newSessionKey(), newSessionKey());
  });

  test('safeNext keeps same-origin paths only', () => {
    assert.equal(safeNext('/view/files/a?v=1'), '/view/files/a?v=1');
    assert.equal(safeNext('/view/files/a%20b.md?v=1#top'), '/view/files/a%20b.md?v=1#top');
    assert.equal(safeNext('/a/../b'), '/b');
    assert.equal(safeNext('/%2F%2Fevil.com'), '/%2F%2Fevil.com', 'still encoded, so a path on this host');
    const bad = [
      '//evil.com', '/\\evil.com', '\\\\evil.com', '/\t/evil.com', '/\n/evil.com', '\t//evil.com', '/\\/evil.com', '\\/evil.com',
      '/.//evil.com', '/..//evil.com', '/a/..//evil.com', '/./\\evil.com',
      'https://evil.com', 'http:evil.com', 'javascript:alert(1)', 'evil.com', '', null, '/a\r\nSet-Cookie: x', '/a\x00b',
    ];
    for (const b of bad) assert.equal(safeNext(b), '/', JSON.stringify(b));
    // The decoded forms of `next=/%09/evil.com` and friends, as URLSearchParams hands them over.
    for (const q of ['/%09/evil.com', '/%5Cevil.com', '/%2F/evil.com'.replace('%2F', '/'), '%2F%2Fevil.com', '/%5C/evil.com']) {
      const next = safeNext(new URLSearchParams('next=' + q).get('next'));
      assert.ok(next === '/' || (next.startsWith('/') && !/^\/[\/\\]/.test(next)), q + ' -> ' + next);
      assert.equal(new URL(next, 'https://app.example').origin, 'https://app.example', q);
    }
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

  test('isActive marks html, htm and svg, which are served sandboxed', () => {
    assert.ok(isActive('files/m/a.HTML') && isActive('files/m/a.htm') && isActive('files/m/a.svg'));
    assert.ok(!isActive('files/m/a.md') && !isActive('files/m/a.png') && !isActive('files/m/a.pdf') && !isActive('files/m/noext'));
    assert.equal(SANDBOX_CSP, "sandbox allow-scripts allow-popups allow-forms allow-modals; frame-ancestors 'self'");
    assert.equal(markdownUrl('files/m/a b.md', 'v/1'), '/files/files/m/a%20b.md?render=md&v=v%2F1');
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

  test('viewPage escapes every index field, attributes included', () => {
    const x = '"><script>alert(1)</script><img src=x onerror=alert(2)>';
    const entry = {
      ...base, key: 'files/m/tmp/"><script>.html', path: x, name: x, title: x, description: x, tags: [x], prompt: x, note: x,
      machine: x, project: x, branch: x, agent: x, mtime: x, errors: [x, { step: x, message: x }],
    };
    const versions = [{ versionId: x, lastModified: x, size: 1 }, { versionId: 'old', lastModified: x, size: 2 }];
    for (const page of [viewPage({ entry, versions }), viewPage({ entry: { ...entry, type: 'md' }, versions, versionId: 'old' })]) {
      assert.ok(!page.includes('<script>alert') && !page.includes('<img src=x') && !page.includes('"><script'), 'nothing breaks out of text or attributes');
      assert.ok(page.includes('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;'));
    }
    const login = loginPage({ error: x, next: x });
    assert.ok(!login.includes('"><script') && !login.includes('<img src=x'));
  });

  test('the list page script embeds no unescaped markup', () => {
    const script = listPage().split('<script>')[1].split('</script>')[0];
    assert.ok(!script.includes('<!--') && !/<\/script/i.test(script));
    assert.doesNotThrow(() => new Function(script), 'the script parses');
  });

  test('list covers frame html with scripts only, md with none, and nothing over 2 MB', () => {
    const it = { key: 'files/m/tmp/a b.html', type: 'html', size: 1000 };
    assert.deepEqual(coverFrame(it), { src: '/files/files/m/tmp/a%20b.html', sandbox: 'allow-scripts', width: 1280 });
    assert.deepEqual(coverFrame({ ...it, key: 'files/m/n.md', type: 'md' }), { src: '/files/files/m/n.md?render=md', sandbox: '', width: 960 });
    assert.equal(coverFrame({ ...it, size: 2 * 1024 * 1024 + 1 }), null);
    assert.equal(coverFrame({ ...it, type: 'md', size: 2 * 1024 * 1024 + 1 }), null);
    assert.equal(coverFrame({ ...it, type: 'pdf' }), null);
    assert.match(listPage(), /const RENDER_MAX=2097152;/);
  });

  test('viewPage previews each type', () => {
    assert.ok(viewPage({ entry: base }).includes(`<iframe ${SANDBOX_ATTR} src="/files/files/m/tmp/a.html"`));
    assert.match(viewPage({ entry: { ...base, type: 'pdf', key: 'files/m/a.pdf' } }), /<iframe src="\/files\/files\/m\/a\.pdf"/);
    assert.match(viewPage({ entry: { ...base, type: 'image', key: 'files/m/a.png' } }), /<img src="\/files\/files\/m\/a\.png"/);
    assert.match(viewPage({ entry: { ...base, type: 'video', key: 'files/m/a.mp4' } }), /<video controls[^>]*src="\/files\/files\/m\/a\.mp4"/);
    assert.match(viewPage({ entry: { ...base, type: 'office', key: 'files/m/a.pptx', preview: 'previews/m/a.pptx.pdf' } }), /<iframe src="\/files\/previews\/m\/a\.pptx\.pdf"/);
    const noPreview = viewPage({ entry: { ...base, type: 'office', key: 'files/m/a.pptx', preview: null } });
    assert.ok(!noPreview.includes('<iframe') && noPreview.includes('没有 PDF 预览'));
    const md = viewPage({ entry: { ...base, type: 'md', key: 'files/m/a.md' }, versionId: 'v1' });
    assert.ok(md.includes(`<iframe ${SANDBOX_ATTR} src="/files/files/m/a.md?render=md&amp;v=v1"`));
    const bigMd = viewPage({ entry: { ...base, type: 'md', key: 'files/m/a.md' }, markdownTooLarge: true });
    assert.ok(!bigMd.includes('<iframe') && bigMd.includes('文件太大'));
  });

  test('viewPage offers full screen only when the stage shows the file', () => {
    const full = (entry, opts = {}) => viewPage({ entry: { ...base, ...entry }, ...opts });
    for (const type of ['html', 'md', 'pdf', 'image', 'video']) {
      const page = full({ type });
      assert.ok(page.includes('data-full hidden>') && page.includes('requestFullscreen'), type);
      const script = page.match(/<script>(\{const b=[^<]*)<\/script>/)[1];
      assert.doesNotThrow(() => new Function(script));
    }
    for (const page of [full({ type: 'office', preview: null }), full({ type: 'md' }, { markdownTooLarge: true }), full({ type: 'other' })]) {
      assert.ok(!page.includes('data-full') && !page.includes('requestFullscreen'));
    }
    assert.ok(full({ type: 'office', preview: 'previews/m/a.pptx.pdf' }).includes('data-full'));
  });

  test('the full-screen button shows only where the browser can go full screen, and focuses the preview', async () => {
    const script = viewPage({ entry: { ...base, type: 'video' } }).match(/<script>(\{const b=[^<]*)<\/script>/)[1];
    const run = (fullscreenEnabled) => {
      const focused = [];
      const media = { focus: () => focused.push('video') };
      const stage = { requestFullscreen: async () => {}, querySelector: (sel) => (sel === 'iframe,video' ? media : null) };
      const button = { hidden: true, onclick: null };
      const document = { fullscreenEnabled, querySelector: (sel) => (sel === '[data-full]' ? button : sel === '.stage' ? stage : null) };
      new Function('document', script)(document);
      return { button, focused };
    };
    const off = run(false);
    assert.ok(off.button.hidden && !off.button.onclick);
    const on = run(true);
    assert.ok(!on.button.hidden);
    on.button.onclick();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(on.focused, ['video']);
  });

  test('viewPage numbers versions oldest = 1 and never shows version ids as text', () => {
    const versions = [
      { versionId: 'v3id', lastModified: '2026-11-03T00:00:00.000Z', size: 3 },
      { versionId: 'v2id', lastModified: '2026-11-02T00:00:00.000Z', size: 2 },
      { versionId: 'v1id', lastModified: '2026-11-01T00:00:00.000Z', size: 1 },
    ];
    const page = viewPage({ entry: base, versions, versionId: 'v1id' });
    assert.ok(page.includes('版本 3（最新）') && page.includes('版本 1'));
    assert.match(page, /<li class="cur"><span class="vn">版本 1</);
    assert.ok(page.includes(`<iframe ${SANDBOX_ATTR} src="/files/files/m/tmp/a.html?v=v1id"`));
    assert.ok(!/>[^<]*v2id/.test(page), 'version id only appears inside URLs');
  });
});

describe('app', () => {
  const hashP = hashPassword('pw', Buffer.alloc(16, 7));
  const objects = new Map([
    ['files/devbox/tmp/a.md', { versions: [{ versionId: 'v2', lastModified: '2026-11-02T00:00:00.000Z', body: '# 新标题' }, { versionId: 'v1', lastModified: '2026-11-01T00:00:00.000Z', body: '# 旧标题' }] }],
    ['files/devbox/tmp/site/a.html', { versions: [{ versionId: 'h1', lastModified: '2026-11-01T00:00:00.000Z', body: '<p>hi</p>' }] }],
    ['files/devbox/tmp/site/chart.svg', { versions: [{ versionId: 's1', lastModified: '2026-11-01T00:00:00.000Z', body: '<svg><script>alert(1)</script></svg>' }] }],
    ['files/devbox/tmp/site/chart.png', { versions: [{ versionId: 'p1', lastModified: '2026-11-01T00:00:00.000Z', body: 'PNG' }] }],
    ['files/devbox/tmp/fm.md', { versions: [{ versionId: 'f1', lastModified: '2026-11-01T00:00:00.000Z', body: '---\ntitle: 标题\ntags: [a]\n---\n# 正文\n\n---\n\n后面' }] }],
    ['files/devbox/tmp/rule.md', { versions: [{ versionId: 'r1', lastModified: '2026-11-01T00:00:00.000Z', body: '---\n\n# 报告\n\n引言\n\n---\n\n## 二' }] }],
    ['files/devbox/tmp/evil.md', { versions: [{ versionId: 'e1', lastModified: '2026-11-01T00:00:00.000Z', body: '# Evil\n<script>fetch("/api/search")</script>' }] }],
    ['files/devbox/tmp/huge.md', { versions: [{ versionId: 'g1', lastModified: '2026-11-01T00:00:00.000Z', body: '#', size: 3 * 1024 * 1024 }] }],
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
        '/tmp/evil.md': { key: 'files/devbox/tmp/evil.md', path: '/tmp/evil.md', name: 'evil.md', machine: 'devbox', type: 'md', mtime: '2026-11-01T00:00:00Z' },
        '/tmp/huge.md': { key: 'files/devbox/tmp/huge.md', path: '/tmp/huge.md', name: 'huge.md', machine: 'devbox', type: 'md', mtime: '2026-11-01T00:00:00Z' },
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
      return { body: Readable.from([Buffer.from(ver.body)]), size: ver.size ?? Buffer.byteLength(ver.body) };
    },
    presign: async (key, v, type, seconds) => `https://s3.example/${key}?v=${v ?? ''}&type=${encodeURIComponent(type)}&ttl=${seconds}`,
  };

  // Like marked: passes raw html through untouched.
  const renderMarkdown = (t) => t.replace(/^# (.*)$/m, '<h1>$1</h1>');
  const servers = [];
  async function start(opts = {}) {
    const passwordHash = await hashP;
    const sessionKey = newSessionKey();
    const s = createServer(createApp({ store, passwordHash, sessionKey, renderMarkdown, ...opts })).listen(0, '127.0.0.1');
    servers.push(s);
    await once(s, 'listening');
    return { base: `http://127.0.0.1:${s.address().port}`, passwordHash, cookie: `${COOKIE}=${signSession(parseSessionKey(sessionKey))}` };
  }

  let base;
  let cookie;
  before(async () => {
    ({ base, cookie } = await start());
  });
  after(() => {
    for (const s of servers) s.close();
  });

  const get = (path, headers = {}) => fetch(base + path, { redirect: 'manual', headers: { cookie, ...headers } });

  // A list page drops cover frames as they scroll away, so browsers cancel /files requests all the time.
  // An S3 body left open keeps its pooled socket, and after 50 of them every S3 call waits forever.
  test('a client that goes away releases the S3 body, before or during the copy', async () => {
    const bodies = [];
    const slow = {
      ...store,
      head: async () => ({ size: 10 }),
      get: async (key) => {
        const body = new Readable({ read() {} });
        bodies.push(body);
        if (key.endsWith('during.html')) body.push('<p>');
        else await new Promise((r) => setTimeout(r, 100));
        return { body, size: 10 };
      },
    };
    const { base: b, cookie: c } = await start({ store: slow });
    const logged = [];
    const { error } = console;
    console.error = (...args) => logged.push(args.join(' '));
    try {
      for (const name of ['before.html', 'during.html']) {
        const ac = new AbortController();
        const r = fetch(`${b}/files/files/devbox/tmp/${name}`, { headers: { cookie: c }, signal: ac.signal });
        if (name === 'during.html') await r;
        else await new Promise((res) => setTimeout(res, 30));
        ac.abort();
        await r.catch(() => {});
      }
      await new Promise((res) => setTimeout(res, 250));
    } finally {
      console.error = error;
    }
    assert.deepEqual(bodies.map((x) => x.destroyed), [true, true]);
    assert.deepEqual(logged, [], 'a browser leaving is not logged as a failure');
  });

  test('unauthenticated: pages redirect to /login, api answers 401', async () => {
    const page = await fetch(base + '/view/files/devbox/tmp/a.md?v=v1', { redirect: 'manual' });
    assert.equal(page.status, 302);
    assert.equal(page.headers.get('location'), '/login?next=%2Fview%2Ffiles%2Fdevbox%2Ftmp%2Fa.md%3Fv%3Dv1');
    const api = await fetch(base + '/api/search');
    assert.equal(api.status, 401);
    assert.deepEqual(await api.json(), { error: 'unauthorized' });
    assert.equal((await fetch(base + '/files/files/devbox/tmp/a.md', { redirect: 'manual' })).status, 302);
    assert.equal((await fetch(base + '/favicon.ico', { redirect: 'manual' })).status, 204);
  });

  test('a cookie signed with a key made from the password hash is refused', async () => {
    const { base, passwordHash } = await start();
    const forged = signSession(createHmac('sha256', passwordHash).update('session-key').digest()); // the old scheme
    const r = await fetch(`${base}/api/search`, { headers: { cookie: `${COOKIE}=${forged}` } });
    assert.equal(r.status, 401);
  });

  test('login: wrong password 401, right password sets the cookie and redirects to next', async () => {
    assert.equal((await fetch(base + '/login')).status, 200);
    const post = (body) => fetch(base + '/login', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
    const t0 = Date.now();
    const bad = await post('password=nope&next=%2F');
    assert.equal(bad.status, 401);
    assert.ok(Date.now() - t0 >= 950, 'a wrong password waits about a second');
    assert.match(await bad.text(), /密码不对/);
    const ok = await post('password=pw&next=%2Fview%2Ffiles%2Fx');
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.get('location'), '/view/files/x');
    const set = ok.headers.get('set-cookie');
    assert.match(set, /^artifacts_session=\d+\.[0-9a-f]{64}; HttpOnly; Secure; SameSite=None; Path=\/; Max-Age=2592000$/);
    assert.equal((await fetch(base + '/', { headers: { cookie: set.split(';')[0] } })).status, 200);
    for (const next of ['%2F%2Fevil.com', '%2F%09%2Fevil.com', '%2F%5Cevil.com', '%2F.%2F%2Fevil.com', 'https%3A%2F%2Fevil.com']) {
      const evil = await post('password=pw&next=' + next);
      assert.equal(evil.headers.get('location'), '/', next);
    }
    const page = await (await fetch(base + '/login?next=' + encodeURIComponent('/\t/evil.com'))).text();
    assert.match(page, /name="next" value="\/"/);
  });

  test('login: 10 failures from one client answer 429 for 15 minutes, even with the right password', async () => {
    let t = Date.UTC(2026, 10, 30);
    const app = await start({ now: () => t, failDelayMs: 0 });
    const post = (password, ip = '203.0.113.7') =>
      fetch(app.base + '/login', {
        method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': `198.51.100.1, ${ip}` },
        body: 'password=' + password,
      });
    // In parallel: attempts are counted before the password check, so a burst cannot get more than 10 tries.
    const burst = await Promise.all(Array.from({ length: 12 }, () => post('nope')));
    assert.deepEqual(burst.map((r) => r.status).sort(), [...Array(10).fill(401), 429, 429]);
    const locked = await post('pw');
    assert.equal(locked.status, 429);
    assert.equal(locked.headers.get('retry-after'), '900');
    assert.match(await locked.text(), /失败次数太多/);
    assert.equal((await post('pw', '203.0.113.8')).status, 303, 'another client is not affected');
    t += 15 * 60 * 1000;
    assert.equal((await post('pw')).status, 303, 'the window passed');
    assert.equal((await post('nope')).status, 401, 'success reset the count');
  });

  test('/static serves the fonts and logos without a session, with CORS for the sandboxed md page', async () => {
    const font = await fetch(base + '/static/fonts/Inter-Regular.woff2');
    assert.equal(font.status, 200);
    assert.equal(font.headers.get('content-type'), 'font/woff2');
    assert.equal(font.headers.get('access-control-allow-origin'), '*');
    assert.equal((await fetch(base + '/static/logo.svg')).headers.get('content-type'), 'image/svg+xml');
    for (const p of ['/static/fonts/OFL-Inter.txt', '/static/../app.mjs', '/static/nothere.woff2']) {
      assert.equal((await fetch(base + p, { redirect: 'manual' })).status, 302, p); // not static: asks for a login
    }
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
    assert.equal('excerpt' in data.items[0], false);
    const all = await (await get('/api/search?machine=mac&limit=abc')).json();
    assert.equal(all.total, 1);
    assert.deepEqual(all.facets.machine, { devbox: 4, mac: 1 });
  });

  test('/view shows md in a sandboxed iframe; the rendered md comes from /files?render=md under the sandbox CSP', async () => {
    const latest = await get('/view/files/devbox/tmp/a.md');
    assert.equal(latest.headers.get('content-security-policy'), PAGE_CSP);
    const page = await latest.text();
    assert.ok(page.includes('版本 2（最新）') && !page.includes('新标题'), 'md content is not inlined');
    assert.ok(page.includes(`<iframe ${SANDBOX_ATTR} src="/files/files/devbox/tmp/a.md?render=md"`));
    const old = await (await get('/view/files/devbox/tmp/a.md?v=v1')).text();
    assert.ok(old.includes('src="/files/files/devbox/tmp/a.md?render=md&amp;v=v1"'));

    const rendered = await get('/files/files/devbox/tmp/a.md?render=md&v=v1');
    assert.equal(rendered.status, 200);
    assert.equal(rendered.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(rendered.headers.get('content-security-policy'), SANDBOX_CSP);
    assert.equal(rendered.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await rendered.text(), /<h1>旧标题<\/h1>/);
    const fm = await (await get('/files/files/devbox/tmp/fm.md?render=md')).text();
    assert.ok(fm.includes('<h1>正文</h1>') && !fm.includes('title:') && fm.includes('后面'), 'front matter is dropped, a later --- is not');
    const rule = await (await get('/files/files/devbox/tmp/rule.md?render=md')).text();
    assert.ok(rule.includes('<h1>报告</h1>') && rule.includes('引言'), 'an md opening with a --- rule keeps its first section');

    assert.equal((await get('/view/files/devbox/tmp/a.md?v=nope')).status, 404);
    assert.equal((await get('/view/files/devbox/nothere.md')).status, 404);
    const huge = await (await get('/view/files/devbox/tmp/huge.md')).text();
    assert.ok(huge.includes('文件太大') && !huge.includes('<iframe'));
    assert.equal((await get('/files/files/devbox/tmp/huge.md?render=md')).status, 413);
    // render=md on a non-md file is ignored: the file itself, still sandboxed.
    const notMd = await get('/files/files/devbox/tmp/site/a.html?render=md');
    assert.equal(notMd.headers.get('content-security-policy'), SANDBOX_CSP);
    assert.equal(await notMd.text(), '<p>hi</p>');
  });

  test('a <script> in an archived md never reaches an app-origin page', async () => {
    const view = await get('/view/files/devbox/tmp/evil.md');
    assert.equal(view.status, 200);
    const page = await view.text();
    assert.ok(!page.includes('fetch("/api/search")') && !page.includes('<h1>Evil'));
    const rendered = await get('/files/files/devbox/tmp/evil.md?render=md');
    assert.equal(rendered.headers.get('content-security-policy'), SANDBOX_CSP);
    assert.ok((await rendered.text()).includes('<script>fetch("/api/search")</script>'), 'only inside the sandboxed document');
  });

  test('app pages carry the page CSP and nosniff', async () => {
    for (const p of ['/', '/view/files/devbox/tmp/site/a.html', '/view/files/devbox/nothere.md']) {
      const r = await get(p);
      assert.equal(r.headers.get('content-security-policy'), PAGE_CSP, p);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', p);
    }
    assert.equal((await fetch(base + '/login')).headers.get('content-security-policy'), PAGE_CSP);
    assert.match(PAGE_CSP, /media-src 'self' https:\/\/\*\.amazonaws\.com/);
    assert.match(PAGE_CSP, /frame-src 'self' https:\/\/\*\.amazonaws\.com/);
    assert.match(PAGE_CSP, /frame-ancestors 'self'/);
  });

  test('/files streams small files, presigns videos and large files, rejects other prefixes', async () => {
    const html = await get('/files/files/devbox/tmp/site/a.html');
    assert.equal(html.status, 200);
    assert.equal(html.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(html.headers.get('cache-control'), 'private, max-age=60');
    assert.equal(html.headers.get('content-security-policy'), SANDBOX_CSP);
    assert.equal(html.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await html.text(), '<p>hi</p>');
    const svg = await get('/files/files/devbox/tmp/site/chart.svg');
    assert.equal(svg.headers.get('content-security-policy'), SANDBOX_CSP);
    const png = await get('/files/files/devbox/tmp/site/chart.png');
    assert.equal(png.status, 200);
    assert.equal(png.headers.get('content-security-policy'), null);
    assert.equal(png.headers.get('x-content-type-options'), 'nosniff');
    const md = await get('/files/files/devbox/tmp/a.md?v=v1');
    assert.equal(md.headers.get('content-type'), 'text/markdown; charset=utf-8');
    assert.equal(md.headers.get('content-security-policy'), null);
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

test('cross-site POSTs are refused; archived content cannot be framed by other sites', async () => {
  const { SANDBOX_CSP } = await import('../web/util.mjs');
  assert.match(SANDBOX_CSP, /frame-ancestors 'self'/);
  const { createApp } = await import('../web/app.mjs');
  const { hashPassword } = await import('../web/auth.mjs');
  const app = createApp({ store: { indexes: async () => [] }, passwordHash: await hashPassword('correct horse battery'), sessionKey: newSessionKey(), renderMarkdown: (t) => t, failDelayMs: 0 });
  const { createServer } = await import('node:http');
  const server = createServer(app).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const post = (h) => fetch(`${base}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...h }, body: 'password=correct horse battery' });
    assert.equal((await post({ 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await post({ 'sec-fetch-site': 'same-origin' })).status, 303);
    assert.equal((await post({})).status, 303);
  } finally {
    server.close();
  }
});
