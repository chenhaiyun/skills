import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { classify, fileKey, machineName, viewUrl, walk } from "../lib/rules.mjs";
import { ignoredFor } from "../lib/watch.mjs";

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

test("watcher ignore matcher skips ignored dirs and non-artifacts", () => {
  const root = { path: "/r" };
  const ig = ignoredFor(root);
  const file = { isFile: () => true };
  const dir = { isFile: () => false };
  assert.equal(ig("/r"), false);
  assert.equal(ig("/r/node_modules"), true);
  assert.equal(ig("/r/.git", dir), true);
  assert.equal(ig("/r/src", dir), false);
  assert.equal(ig("/r/src/a.ts", file), true);
  assert.equal(ig("/r/src/a.md", file), false);
  assert.equal(ig("/r/.hidden.md", file), false);
});

test("walk finds artifacts, honours depth, ignores dirs and old files", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "artifacts-walk-"));
  try {
    const w = (p, s = "x") => fs.mkdir(path.dirname(path.join(dir, p)), { recursive: true }).then(() => fs.writeFile(path.join(dir, p), s));
    await w("top.html");
    await w("sub/deep.md");
    await w("sub/node_modules/x.md");
    await w("sub/.cache/y.png");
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
    assert.deepEqual(await names({ path: dir }, Date.now() - 86400e3), ["sub/deep.md", "top.html"]);
    assert.deepEqual(await names({ path: dir, depth: 0 }, 0), ["old.pdf", "top.html"]);
    assert.deepEqual(await names({ path: path.join(dir, "missing") }, 0), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
