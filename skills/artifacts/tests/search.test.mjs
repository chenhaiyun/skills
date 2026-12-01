import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeIndexes, rank, search, tokenize } from '../lib/search.mjs';

const entry = (o) => ({
  key: `files/${o.machine ?? 'devbox'}${o.path}`,
  name: o.path.split('/').pop(),
  machine: 'devbox',
  type: 'md',
  project: null,
  title: '',
  description: '',
  tags: [],
  note: '',
  prompt: null,
  excerpt: '',
  mtime: '2026-11-01T00:00:00Z',
  ...o,
});

const docs = [
  {
    machine: 'devbox',
    updated: '2026-11-30T08:00:00Z',
    items: {
      '/home/u/arch.html': entry({ path: '/home/u/arch.html', type: 'html', project: 'shop', title: 'Shop 整体架构图', description: '画了网关和订单服务', tags: ['架构图'], prompt: '画一张整体架构图', mtime: '2026-11-20T03:12:00Z', excerpt: '很长的正文' }),
      '/tmp/notes.md': entry({ path: '/tmp/notes.md', title: '会议记录', description: '讨论了架构', mtime: '2026-11-25T00:00:00Z' }),
    },
  },
  {
    machine: 'mac',
    items: {
      '/Users/m/deck.pptx': { ...entry({ path: '/Users/m/deck.pptx', type: 'office', project: 'skills', title: '季度汇报', tags: ['汇报'], note: '给老板看的', mtime: '2026-11-28T00:00:00Z' }), machine: undefined },
    },
  },
];

test('mergeIndexes flattens every machine and fills machine from the doc', () => {
  const all = mergeIndexes(docs);
  assert.equal(all.length, 3);
  assert.equal(all.find((e) => e.type === 'office').machine, 'mac');
  assert.deepEqual(mergeIndexes([{ machine: 'x', items: {} }, { machine: 'y' }]), []);
});

test('tokenize splits on any whitespace, lower-cases and drops empties', () => {
  assert.deepEqual(tokenize('  Foo\tBAR　中文 '), ['foo', 'bar', '中文']);
  assert.deepEqual(tokenize(undefined), []);
});

test('every term must hit some field', () => {
  const all = mergeIndexes(docs);
  assert.equal(search(all, { q: '架构 网关' }).total, 1);
  assert.equal(search(all, { q: '架构 不存在' }).total, 0);
  assert.equal(search(all, { q: 'SHOP 整体' }).total, 1, 'case-insensitive');
});

test('hits Chinese keywords, tags, prompt, note, excerpt and path', () => {
  const all = mergeIndexes(docs);
  assert.equal(search(all, { q: '汇报' }).items[0].title, '季度汇报');
  assert.equal(search(all, { q: '画一张' }).items[0].type, 'html');
  assert.equal(search(all, { q: '老板' }).total, 1);
  assert.equal(search(all, { q: '正文' }).total, 1);
  assert.equal(search(all, { q: '/tmp/' }).total, 1);
});

test('ranks title/name hits above description/tags hits above the rest, then newer first', () => {
  const all = mergeIndexes(docs);
  // arch.html: title hit (tier 0); notes.md: description hit (tier 1), though newer.
  assert.deepEqual(search(all, { q: '架构' }).items.map((e) => e.name), ['arch.html', 'notes.md']);
  assert.equal(rank(all[0], ['网关']), 1);
  assert.equal(rank(all[0], ['画一张']), 2);
  assert.equal(rank(all[0], ['nope']), -1);
  // No query: newest first.
  assert.deepEqual(search(all, {}).items.map((e) => e.name), ['deck.pptx', 'notes.md', 'arch.html']);
});

test('filters by machine, project and type; facets ignore their own filter', () => {
  const all = mergeIndexes(docs);
  const r = search(all, { machine: 'devbox' });
  assert.equal(r.total, 2);
  assert.deepEqual(r.facets.machine, { devbox: 2, mac: 1 });
  assert.deepEqual(r.facets.type, { html: 1, md: 1 });
  assert.deepEqual(r.facets.project, { shop: 1 }, 'null project is not a facet value');
  assert.equal(search(all, { project: 'skills', type: 'office' }).total, 1);
  assert.equal(search(all, { project: 'skills', type: 'md' }).total, 0);
  assert.deepEqual(search(all, { q: '架构', type: 'md' }).facets.type, { html: 1, md: 1 });
});

test('paginates and leaves the excerpt out of items', () => {
  const all = mergeIndexes(docs);
  const page = search(all, { offset: 1, limit: 1 });
  assert.equal(page.total, 3);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].name, 'notes.md');
  const doc = { key: 'files/m/l.md', name: 'l.md', path: '/l.md', machine: 'm', type: 'md', excerpt: '正文里的词' };
  const hit = search([doc], { q: '正文里' });
  assert.equal(hit.total, 1, 'the excerpt is still searched');
  assert.equal('excerpt' in hit.items[0], false);
  assert.equal(doc.excerpt, '正文里的词', 'the index entry itself is not changed');
});
