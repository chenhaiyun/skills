import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NOT_TOLD } from "../lib/told.mjs";
import { runWatcher, watchRoot } from "../lib/watch.mjs";

const until = async (cond, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (cond()) return;
};

for (const recursive of [false, true]) {
  test(`watchRoot reports settled artifact files (${recursive ? "recursive watch" : "one watch per directory"})`, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-watch-"));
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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-watch-"));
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

// Only the mode this platform runs: on Linux, fs.watch's recursive mode is Node's own JS walker,
// which loses a directory recreated under the same inode; macOS uses FSEvents.
for (const recursive of [process.platform === "darwin"]) {
  test(`watchRoot follows directories recreated, swapped or moved in (${recursive ? "recursive watch" : "one watch per directory"})`, async () => {
    const { execSync } = await import("node:child_process");
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-watch-"));
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-outside-"));
    await fs.mkdir(path.join(dir, "site"));
    await fs.mkdir(path.join(dir, "pub"));
    await fs.mkdir(path.join(outside, "deck", "inner"), { recursive: true });
    await fs.writeFile(path.join(outside, "deck", "inner", "moved.pptx"), "pptx");
    const seen = new Set();
    const stop = watchRoot({ path: dir }, (p) => seen.add(path.relative(dir, p)), { settleMs: 300, recursive });
    try {
      // synchronous: both events of each swap reach the watcher in one batch
      execSync("rm -rf site && mkdir site && mv pub pub.old && mkdir pub", { cwd: dir });
      execSync(`mv ${path.join(outside, "deck")} ${dir}/`);
      await new Promise((r) => setTimeout(r, 200));
      await fs.writeFile(path.join(dir, "site", "after.html"), "<p>");
      await fs.writeFile(path.join(dir, "pub", "after.md"), "x");
      await fs.mkdir(path.join(dir, "notes.md"));
      await new Promise((r) => setTimeout(r, 200));
      await fs.writeFile(path.join(dir, "notes.md", "inside.md"), "x");
      await until(() => seen.size >= 4);
      await new Promise((r) => setTimeout(r, 500));
      assert.deepEqual([...seen].sort(), ["deck/inner/moved.pptx", "notes.md/inside.md", "pub/after.md", "site/after.html"]);
    } finally {
      stop();
      await fs.rm(dir, { recursive: true, force: true });
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
}

test("runWatcher retries a file not told yet once it is told", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-retry-"));
  try {
    const file = path.join(dir, "report.html");
    await fs.writeFile(file, "<h1>");
    const toldPaths = new Set();
    const calls = [];
    const pipeline = {
      process: async (p) => (calls.push(p), toldPaths.has(p) ? "uploaded" : NOT_TOLD),
      isTold: async (p) => toldPaths.has(p),
      pages: { refsOf: async () => new Set() },
    };
    const stop = await runWatcher({ pipeline, roots: [{ path: dir }], sinceMs: 0, log: () => {}, retryEveryMs: 50 });
    await until(() => calls.length >= 1);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(calls.length, 1); // not told: not retried
    toldPaths.add(file);
    await until(() => calls.length >= 2);
    assert.deepEqual(calls, [file, file]);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(calls.length, 2); // archived: no longer waiting
    stop();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("runWatcher queues the files a page shows once the page is archived", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-refs-"));
  try {
    const img = path.join(dir, "a.png");
    const page = path.join(dir, "index.html");
    await fs.writeFile(img, "png");
    const calls = [];
    // the image was skipped as a copy before the page came: no retry would bring it back
    const pipeline = {
      process: async (p) => (calls.push(p), p === img && !calls.includes(page) ? "skip: same content as x" : "uploaded"),
      isTold: async () => false,
      pages: { refsOf: async (p) => new Set(p === page ? [img] : []) },
    };
    const stop = await runWatcher({ pipeline, roots: [{ path: dir }], sinceMs: 0, log: () => {}, retryEveryMs: 50 });
    await until(() => calls.length >= 1);
    await fs.writeFile(page, '<img src="a.png">');
    await until(() => calls.filter((p) => p === img).length >= 2);
    assert.deepEqual(calls, [img, page, img]);
    stop();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
