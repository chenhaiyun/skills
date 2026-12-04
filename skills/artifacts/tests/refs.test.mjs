// Which files a page refers to by relative path.
import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PageRefs, pageScope, refsIn, resolveRefs } from "../lib/refs.mjs";

test("refsIn: what an html page loads (src, srcset, poster, css url()), relative only, links not", () => {
  const html = `<img src="img/a.png"> <img src='b.webp' srcset="c.png 1x, d%20e.png 2x">
    <a href=f.html>f</a> <a href="#top">top</a> <a href="https://x.io/g.png">g</a> <img src="/abs.png">
    <img src="data:image/png;base64,AAAA"> <video poster="p.jpg" src="v.mp4"></video>
    <div style="background:url('bg.png')"></div> <link href="//cdn.io/x.css"> <a href="?q=1">q</a>`;
  assert.deepEqual(refsIn(html, "html").sort(), ["b.webp", "bg.png", "c.png", "d%20e.png", "img/a.png", "p.jpg", "v.mp4"]);
});

test("refsIn: md images and inline html images, links not", () => {
  const md = "![a](img/a.png) [b](../b.md \"title\") ![c](<c d.png>) [![d](d.png)](big.png)\n<img src=\"f.png\"> [g](https://x.io)";
  assert.deepEqual(refsIn(md, "md").sort(), ["c d.png", "d.png", "f.png", "img/a.png"]);
});

test("resolveRefs: absolute paths of artifact files, query, anchor and escapes dropped", () => {
  const text = `<img src="img/a.png?v=2"><img src="d%20e.png#x"><script src="app.js"></script><iframe src="../up.pdf">`;
  // ../up.pdf is /tmp/up.pdf: loose in shared /tmp, outside the page's folder /tmp/r, so not the page's to show
  assert.deepEqual([...resolveRefs("/tmp/r/index.html", text, "html")].sort(), ["/tmp/r/d e.png", "/tmp/r/img/a.png"]);
});

test("refsIn: svg <image href>, md reference-style images", () => {
  const html = '<svg><image href="chart.png"/><image x="0" xlink:href="old.png"/></svg><a href="no.png">';
  assert.deepEqual(refsIn(html, "html").sort(), ["chart.png", "old.png"]);
  const md = "![fig][f1] ![Shot][] [link][l]\n\n[f1]: img/fig1.png\n[shot]: <shots/s.png>\n[l]: no.png";
  assert.deepEqual(refsIn(md, "md").sort(), ["img/fig1.png", "shots/s.png"]);
});

test("refsIn: unclosed quotes, brackets and long runs of spaces stay fast", () => {
  const t = Date.now();
  for (const s of ["![".repeat(1e6), 'src="'.repeat(1e6), 'url("'.repeat(1e6), "url(".repeat(1e6), "<image ".repeat(5e5), `url(${" ".repeat(1e6)}`, `src${" ".repeat(1e6)}`, "src ".repeat(1e6)]) refsIn(s, "md");
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
});

test("PageRefs: a page that can't be read shows nothing, is logged once, and doesn't stop the others", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-pagerefs-"));
  try {
    const good = path.join(dir, "good.html");
    const bad = path.join(dir, "bad.html");
    await fs.writeFile(good, '<img src="a.png">');
    await fs.mkdir(bad); // reading a directory fails with EISDIR
    const items = { [bad]: { path: bad, type: "html", mtime: "1" }, [good]: { path: good, type: "html", mtime: "1" } };
    const logs = [];
    const refs = new PageRefs(async () => items, (m) => logs.push(m));
    assert.equal(await refs.has(path.join(dir, "a.png")), true);
    assert.equal(await refs.has(path.join(dir, "b.png")), false);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /bad\.html/);
    assert.deepEqual([...(await refs.refsOf(good))], [path.join(dir, "a.png")]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("resolveRefs: refs stay inside the page's top folder below /, home or /tmp", () => {
  assert.equal(pageScope("/tmp/proj/docs/a.html", "/home/u"), "/tmp/proj");
  assert.equal(pageScope("/home/u/work/r/a.html", "/home/u"), "/home/u/work");
  assert.equal(pageScope("/tmp/a.html", "/home/u"), null); // directly in a shared folder: no refs at all
  assert.equal(pageScope("/home/u/a.html", "/home/u"), null);
  const text = '<img src="../img/a.png"><embed src="../../../home/u/bank.pdf"><img src="../../etc/x.png">';
  assert.deepEqual([...resolveRefs("/tmp/proj/docs/a.html", text, "html")], ["/tmp/proj/img/a.png"]);
  assert.deepEqual([...resolveRefs("/tmp/a.html", '<embed src="../home/u/x.pdf"><img src="b.png"><img src="other/scan.png">', "html")], []);
});

test("resolveRefs: a symlink inside the page's folder can't point out of it", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), ".refs-link-")); // the page's top folder
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), ".refs-private-"));
  try {
    await fs.mkdir(path.join(base, "docs"));
    await fs.writeFile(path.join(base, "a.png"), "x");
    await fs.writeFile(path.join(outside, "bank.pdf"), "%PDF-1.4");
    await fs.symlink(outside, path.join(base, "lnk"));
    const page = path.join(base, "docs", "r.html");
    const got = [...resolveRefs(page, '<img src="../a.png"><embed src="../lnk/bank.pdf">', "html")];
    assert.deepEqual(got, [path.join(base, "a.png")]);
  } finally {
    await fs.rm(base, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});
