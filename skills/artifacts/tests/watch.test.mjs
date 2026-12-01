import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { watchRoot } from "../lib/watch.mjs";

const until = async (cond, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (cond()) return;
};

for (const recursive of [false, true]) {
  test(`watchRoot reports settled artifact files (${recursive ? "recursive watch" : "one watch per directory"})`, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "artifacts-watch-"));
    await fs.mkdir(path.join(dir, "old"));
    const seen = [];
    const stop = watchRoot({ path: dir }, (p) => seen.push(path.relative(dir, p)), { settleMs: 300, recursive });
    try {
      await fs.writeFile(path.join(dir, "a.md"), "1");
      await fs.writeFile(path.join(dir, "a.md"), "12"); // two writes, one report
      await fs.writeFile(path.join(dir, "notes.txt"), "x"); // not an artifact type
      await fs.writeFile(path.join(dir, "old", "b.html"), "<p>");
      // a directory made after the watch started, with a file in it right away
      await fs.mkdir(path.join(dir, "new", "deep"), { recursive: true });
      await fs.writeFile(path.join(dir, "new", "deep", "c.png"), "png");
      await fs.mkdir(path.join(dir, "node_modules", "x"), { recursive: true });
      await fs.writeFile(path.join(dir, "node_modules", "x", "d.md"), "no");
      await fs.mkdir(path.join(dir, ".cache"));
      await fs.writeFile(path.join(dir, ".cache", "e.md"), "no");
      await until(() => seen.length >= 3);
      await new Promise((r) => setTimeout(r, 500));
      assert.deepEqual(seen.sort(), ["a.md", "new/deep/c.png", "old/b.html"]);
    } finally {
      stop();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
}

test("watchRoot with depth 0 only reports the root's own files", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "artifacts-watch-"));
  await fs.mkdir(path.join(dir, "sub"));
  const seen = [];
  const stop = watchRoot({ path: dir, depth: 0 }, (p) => seen.push(path.relative(dir, p)), { settleMs: 200, recursive: false });
  try {
    await fs.writeFile(path.join(dir, "sub", "x.md"), "no");
    await fs.writeFile(path.join(dir, "top.md"), "yes");
    await until(() => seen.length >= 1);
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(seen, ["top.md"]);
  } finally {
    stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
