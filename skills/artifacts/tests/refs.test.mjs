// Which files a page refers to by relative path.
import assert from "node:assert/strict";
import { test } from "node:test";
import { refsIn, resolveRefs } from "../lib/refs.mjs";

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
  assert.deepEqual([...resolveRefs("/tmp/r/index.html", text, "html")].sort(), ["/tmp/r/d e.png", "/tmp/r/img/a.png", "/tmp/up.pdf"]);
});
