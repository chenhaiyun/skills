// The background watcher: catch up on files written while it was down, then follow changes.
import fs from "node:fs";
import path from "node:path";
import { watch as chokidar } from "chokidar";
import { classify, isIgnoredDirName, walk } from "./rules.mjs";

/** Runs jobs one at a time; a path queued twice before it runs is processed once. */
class Queue {
  constructor(worker, log) {
    this.worker = worker;
    this.log = log;
    this.pending = new Set();
    this.running = false;
  }
  push(p) {
    this.pending.add(p);
    if (!this.running) this.drain();
  }
  async drain() {
    this.running = true;
    while (this.pending.size) {
      const [p] = this.pending;
      this.pending.delete(p);
      try {
        await this.worker(p);
      } catch (e) {
        this.log(`error ${p}: ${e.stack ?? e.message}`);
      }
    }
    this.running = false;
  }
}

/** A chokidar `ignored` matcher for one root: skip ignored directories and non-artifact files. */
export function ignoredFor(root) {
  return (p, stats) => {
    const rel = path.relative(root.path, p);
    if (!rel) return false;
    const parts = rel.split(path.sep);
    const isFile = stats?.isFile();
    const dirs = isFile ? parts.slice(0, -1) : parts;
    if (dirs.some(isIgnoredDirName)) return true;
    return Boolean(isFile && !classify(p));
  };
}

export async function runWatcher({ pipeline, roots, sinceMs, log }) {
  const live = roots.filter((r) => fs.existsSync(r.path));
  for (const r of roots) if (!live.includes(r)) log(`root ${r.path} does not exist; not watching it`);
  const queue = new Queue((p) => pipeline.process(p, { sinceMs }).then((s) => {
    if (s !== "uploaded" && !s.startsWith("skip: unchanged") && !s.startsWith("skip: older")) log(`${s}: ${p}`);
  }), log);

  for (const root of live) {
    const w = chokidar(root.path, {
      ignored: ignoredFor(root),
      ignoreInitial: true,
      depth: root.depth,
      followSymlinks: false,
      ignorePermissionErrors: true,
      awaitWriteFinish: { stabilityThreshold: 5000, pollInterval: 1000 },
    });
    w.on("add", (p) => queue.push(p));
    w.on("change", (p) => queue.push(p));
    w.on("error", (e) => log(`watch error under ${root.path}: ${e.message}`));
    w.on("ready", () => log(`watching ${root.path}${root.depth === 0 ? " (top level only)" : ""}`));
  }

  // Catch up: files written since `since` that the index does not have yet.
  let n = 0;
  for (const root of live) {
    for await (const f of walk(root, sinceMs)) {
      queue.push(f.path);
      n++;
    }
  }
  log(`catch-up queued ${n} candidate file(s)`);
}
