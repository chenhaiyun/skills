import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { classify, fileKey, holdsSecret, machineName, notWhatItSays, sniff, viewUrl, walk } from "../lib/rules.mjs";

test("classify maps extensions to types", () => {
  assert.deepEqual(classify("/a/Report.HTML"), { ext: "html", type: "html" });
  assert.deepEqual(classify("deck.pptx"), { ext: "pptx", type: "office" });
  assert.deepEqual(classify("clip.mov"), { ext: "mov", type: "video" });
  assert.equal(classify("main.js"), null);
  assert.equal(classify("Makefile"), null);
});

test("keys and URLs", () => {
  assert.equal(fileKey("devbox", "/home/u/a b.html"), "files/devbox/home/u/a b.html");
  assert.equal(viewUrl("https://x.on.aws", "files/devbox/home/u/a b#1.html"), "https://x.on.aws/view/files/devbox/home/u/a%20b%231.html");
  assert.equal(machineName("ip-10-0-0-1.ec2.internal"), "ip-10-0-0-1.ec2.internal");
  assert.equal(machineName("My Mac"), "My-Mac");
  assert.throws(() => machineName("   "));
});

test("walk finds artifacts, honours depth, ignores dirs and old files", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-walk-"));
  try {
    const w = (p, s = "x") => fs.mkdir(path.dirname(path.join(dir, p)), { recursive: true }).then(() => fs.writeFile(path.join(dir, p), s));
    await w("top.html");
    await w("sub/deep.md");
    await w("sub/node_modules/x.md");
    await w("sub/.cache/y.png");
    await w("video/render/frames/f_000001.png");
    await w(`claude-${process.getuid()}/bundled-skills/2.1.332/dataviz/SKILL.md`);
    await w("pytest-of-ubuntu/pytest-12/test_a0/report.html");
    await w(`cdk-x/asset.${"ab".repeat(32)}/docs/README.md`);
    await w("cdk-x/asset.notes/kept.md"); // only CDK's sha256-named asset dirs are skipped
    await w("code.js");
    await w("empty.md", "");
    await w("old.pdf");
    const old = new Date(Date.now() - 10 * 86400e3);
    await fs.utimes(path.join(dir, "old.pdf"), old, old);
    const names = async (root, since) => {
      const out = [];
      for await (const f of walk(root, since)) out.push(path.relative(dir, f.path));
      return out.sort();
    };
    assert.deepEqual(await names({ path: dir }, Date.now() - 86400e3), ["cdk-x/asset.notes/kept.md", "sub/deep.md", "top.html"]);
    assert.deepEqual(await names({ path: dir, depth: 0 }, 0), ["old.pdf", "top.html"]);
    assert.deepEqual(await names({ path: path.join(dir, "missing") }, 0), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("isSavedWebPage: a page saved from a site, not one an agent wrote", async () => {
  const { isSavedWebPage } = await import("../lib/rules.mjs");
  const saved = `<html><head><link rel="stylesheet" href="/_next/static/a.css"><link rel="canonical" href="https://www.example.com/research/x"/></head></html>`;
  assert.equal(isSavedWebPage(saved), true);
  assert.equal(isSavedWebPage(`<meta property="og:url" content="https://example.com/a"><script src="/app.js"></script>`), true);
  // its own address but self-contained: an agent's page can say where it will be published
  assert.equal(isSavedWebPage(`<link rel="canonical" href="https://example.com/a"><link rel="stylesheet" href="style.css">`), false);
  // root-relative resources but no address on the web: an agent's page for a local server
  assert.equal(isSavedWebPage(`<link rel="stylesheet" href="/style.css"><img src="/a.png">`), false);
  // protocol-relative is not root-relative
  assert.equal(isSavedWebPage(`<link rel="canonical" href="https://e.com/"><script src="//cdn.e.com/a.js"></script>`), false);
  assert.equal(isSavedWebPage(`<p>link rel=canonical href=https://e.com and src="/x"</p>`), false);
  // attributes in either order
  assert.equal(isSavedWebPage(`<link href="https://e.com/x" rel="canonical"><link href="/_next/a.css" rel="stylesheet">`), true);
  assert.equal(isSavedWebPage(`<meta content='https://e.com/x' property='og:url'><img src=/a.png>`), true);
  // a site an agent built for a known domain: an icon at the root loads nothing that matters
  assert.equal(isSavedWebPage(`<link rel="canonical" href="https://acme.example/"><link rel="icon" href="/favicon.svg">`), false);
  // a starter template's commented-out canonical, and tags inside inline script, don't count
  assert.equal(isSavedWebPage(`<!-- <link rel="canonical" href="https://client.example/"> --><img src="/hero.jpg">`), false);
  assert.equal(isSavedWebPage(`<script>const t = '<link rel="canonical" href="https://e.com/">';</script><script src="/app.js"></script>`), false);
});

test("isSavedWebPage stays linear on hostile input", async () => {
  const { isSavedWebPage } = await import("../lib/rules.mjs");
  const big = 512 * 1024;
  for (const unit of ["<!--", "<link ", "<script>", "<meta a", "<img src=/" + "a".repeat(5000)]) {
    const t = Date.now();
    assert.equal(isSavedWebPage(unit.repeat(Math.ceil(big / unit.length)).slice(0, big)), false);
    assert.ok(Date.now() - t < 500, `${JSON.stringify(unit.slice(0, 10))} took ${Date.now() - t} ms`);
  }
  const t = Date.now();
  isSavedWebPage("<link " + "a".repeat(big)); // one huge unclosed tag
  isSavedWebPage("<link " + "a".repeat(big) + ">");
  assert.ok(Date.now() - t < 500);
});

test("notMadeHere: saved web pages and project copies outside git", async () => {
  const { notMadeHere } = await import("../lib/rules.mjs");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-copy-"));
  try {
    const roots = [{ path: dir }];
    const w = async (p, s = "x") => { await fs.mkdir(path.dirname(path.join(dir, p)), { recursive: true }); await fs.writeFile(path.join(dir, p), s); return path.join(dir, p); };
    await w("repo-src/package.json", "{}");
    const deep = await w("repo-src/docs/guide/intro.md");
    const report = await w("report/summary.md");
    await w("brandcopy/SKILL.md", "---\nname: brand\n---");
    const logo = await w("brandcopy/logo/png/mark@512.png");
    const page = await w("pages/a.html", `<link rel="canonical" href="https://e.com/a"><script src="/_next/x.js"></script>`);
    const own = await w("report/index.html", "<h1>hi</h1>");
    assert.match(await notMadeHere(deep, "md", { inRepo: false, roots }), /^in a project copy outside git \(.*repo-src\)$/);
    assert.equal(await notMadeHere(deep, "md", { inRepo: true, roots }), null); // a manifest inside a repo is the project's own
    assert.equal(await notMadeHere(report, "md", { inRepo: false, roots }), null);
    assert.match(await notMadeHere(logo, "image", { inRepo: false, roots }), /^in a project copy outside git \(.*brandcopy\)$/);
    assert.equal(await notMadeHere(page, "html", { inRepo: false, roots }), "saved web page");
    assert.equal(await notMadeHere(page, "html", { inRepo: true, roots }), "saved web page");
    assert.equal(await notMadeHere(own, "html", { inRepo: false, roots }), null);
    // gone or unreadable: left to the pipeline's own checks
    assert.equal(await notMadeHere(path.join(dir, "report", "gone.html"), "html", { inRepo: false, roots }), null);
    if (process.getuid?.() !== 0) {
      await fs.chmod(own, 0o000);
      assert.equal(await notMadeHere(own, "html", { inRepo: false, roots }), null);
      await fs.chmod(own, 0o644);
    }
    // the watch root itself holding a manifest doesn't make everything under it a copy
    await w("package.json", "{}");
    assert.equal(await notMadeHere(report, "md", { inRepo: false, roots }), null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("inRoots: under a root, within its depth, no ignored folder between", async () => {
  const { inRoots } = await import("../lib/rules.mjs");
  const roots = [{ path: "/tmp" }, { path: "/home/u", depth: 0 }];
  assert.equal(inRoots("/tmp/r/img/a.png", roots), true);
  assert.equal(inRoots("/tmp/r/.ref/a.png", roots), false);
  assert.equal(inRoots("/tmp/r/node_modules/p/a.svg", roots), false);
  assert.equal(inRoots("/tmp/pytest-of-u/pytest-1/a.png", roots), false);
  assert.equal(inRoots(`/tmp/c/asset.${"a".repeat(64)}/a.png`, roots), false);
  assert.equal(inRoots(`/tmp/c/asset.${"a".repeat(63)}/a.png`, roots), true); // not a sha256
  assert.equal(inRoots("/home/u/a.md", roots), true);
  assert.equal(inRoots("/home/u/docs/a.md", roots), false); // deeper than depth 0
  assert.equal(inRoots("/opt/x.pdf", roots), false);
  assert.equal(inRoots("/tmp", roots), false);
});

test("sniff reads the format from the first bytes, whatever the extension", () => {
  const b = (hex, text = "") => Buffer.concat([Buffer.from(hex, "hex"), Buffer.from(text)]);
  assert.equal(sniff(Buffer.from("%PDF-1.7\n")), "pdf");
  assert.equal(sniff(Buffer.from("junk before it\n%PDF-1.4")), "pdf");
  assert.equal(sniff(b("504b0304")), "zip");
  assert.equal(sniff(b("89504e470d0a1a0a0000000d49484452")), "png");
  assert.equal(sniff(b("89504e470d0a1a0a")), null); // the signature alone
  assert.equal(sniff(b("ffd8ffe0")), "jpeg");
  assert.equal(sniff(Buffer.from("GIF89a")), "gif");
  assert.equal(sniff(Buffer.from("RIFF\0\0\0\0WEBPVP8 ")), "webp");
  assert.equal(sniff(Buffer.from("\0\0\0\x20ftypisom")), "isobmff");
  assert.equal(sniff(Buffer.from("\0\0\0\x08wide\0\0\0\0mdat")), "isobmff"); // an old QuickTime .mov
  assert.equal(sniff(b("1a45dfa3")), "ebml");
  assert.equal(sniff(Buffer.from("\ufeff%PDF-1.4")), "pdf");
  assert.equal(sniff(b("d0cf11e0a1b11ae1")), null); // an encrypted or pre-2007 Office file
  assert.equal(sniff(Buffer.alloc(1024)), null);
  assert.equal(sniff(new Uint8Array(0)), null);
});

test("notWhatItSays: a stand-in full of zeros is skipped, real files and text types pass", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-sniff-"));
  try {
    const w = async (name, body) => { const f = path.join(dir, name); await fs.writeFile(f, body); return notWhatItSays(f, classify(f)); };
    assert.equal(await w("big40.pptx", Buffer.alloc(2048)), "not a real pptx file");
    assert.equal(await w("big55.pdf", Buffer.alloc(2048)), "not a real pdf file");
    assert.equal(await w("clip.mp4", "not a video"), "not a real mp4 file");
    assert.equal(await w("deck.pptx", Buffer.from("504b030414000000", "hex")), null);
    assert.equal(await w("doc.pdf", "%PDF-1.4\n"), null);
    // a PNG saved as .jpg is still an image
    assert.equal(await w("shot.jpg", Buffer.from("89504e470d0a1a0a0000000d49484452", "hex")), null);
    assert.equal(await w("a.svg", "<svg/>"), null);
    assert.equal(await w("a.md", "# hi"), null);
    assert.equal(await notWhatItSays(path.join(dir, "gone.pdf"), { type: "pdf", ext: "pdf" }), null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("holdsSecret: text artifacts with a credential in them, by kind; binaries and clean text pass", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".rules-secret-"));
  try {
    // built from pieces so this file doesn't look like it holds them
    const cases = {
      "a.md": ["AWS access key", "key id " + "AKIA" + "Z7Q3RX5MLV2KD8WN"],
      "b.html": ["private key", "<pre>-----BEGIN " + "OPENSSH PRIVATE KEY-----\n" + "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAAB" + "</pre>"],
      "c.svg": ["GitHub token", "<svg><text>" + "ghp_" + "a".repeat(36) + "</text></svg>"],
      "d.md": ["AWS secret key", "aws_secret_access_key = " + "Hq3vZ8mWpL2xN7rT4kD9" + "sB6yF1cJ5gA0eU3oV8iQ"],
      "e.md": [null, "AKIA is how AWS key ids start; sk-ant- is an Anthropic prefix."],
      "f.md": [null, "the docs' example: " + "AKIA" + "IOSFODNN7EXAMPLE, and a placeholder -----BEGIN " + "PRIVATE KEY-----\n(PEM 格式私钥内容)"],
      "g.md": ["GitHub token", "x".repeat(1024 * 1024 - 20) + " ghp_" + "b".repeat(36)], // across the first chunk's end
      "h.md": ["private key", "-----BEGIN " + "RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,0A1B\n\n" + "MIIEowIBAAKCAQEA1x2y3z4w5v6u7t8s9r0q1p2o3n4m5l6k7j8i9h"],
      "i.md": ["AWS access key", "AKIA" + "QX7EXAMPLEZ2R9KM"], // has EXAMPLE in it, but isn't AWS's documented one
    };
    for (const [name, [want, text]] of Object.entries(cases)) {
      await fs.writeFile(path.join(dir, name), text);
      assert.equal(await holdsSecret(path.join(dir, name), path.extname(name).slice(1)), want, name);
    }
    await fs.writeFile(path.join(dir, "f.png"), "AKIA" + "IOSFODNN7EXAMPLE");
    assert.equal(await holdsSecret(path.join(dir, "f.png"), "png"), null);
    assert.equal(await holdsSecret(path.join(dir, "gone.md"), "md"), null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
