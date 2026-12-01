// The background watcher: catch up on files written while it was down, then follow changes.
//
// Plain fs.watch, no per-file state: a dev machine's roots hold tens of thousands of directories and
// hundreds of thousands of files (cloned repos in /tmp, many worktrees), and a watcher that keeps a
// record per file (chokidar) grew past 1 GB there. On Linux each directory gets one inotify watch;
// on macOS one recursive FSEvents watch covers a root.
import fs from "node:fs";
import path from "node:path";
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

/**
 * Watch one root and call onFile(path) for every artifact file that is created or changed,
 * once it has had no writes for settleMs. Returns a function that stops watching.
 */
export function watchRoot(root, onFile, { log, settleMs = 5000, sinceMs = 0, recursive = process.platform === "darwin" } = {}) {
  const timers = new Map();
  const watchers = new Map();
  let reported = false;

  const settle = (p) => {
    clearTimeout(timers.get(p));
    timers.set(p, setTimeout(() => {
      timers.delete(p);
      onFile(p);
    }, settleMs));
  };

  // depth counts directories below the root, as in rules.walk: depth 0 means the root's own files only
  const within = (level) => root.depth === undefined || level <= root.depth;

  const unwatch = (dir) => {
    for (const [d, w] of watchers) {
      if (d === dir || d.startsWith(dir + path.sep)) {
        w.close();
        watchers.delete(d);
      }
    }
  };

  const watch = (dir, opts, handler) => {
    try {
      const w = fs.watch(dir, { persistent: true, ...opts }, handler);
      w.on("error", () => unwatch(dir));
      watchers.set(dir, w);
      return true;
    } catch (e) {
      if (["ENOSPC", "EMFILE"].includes(e.code) && !reported) {
        reported = true;
        log?.(`cannot watch more directories (${e.code}); raise fs.inotify.max_user_watches. First one missed: ${dir}`);
      }
      return false;
    }
  };

  // Linux: one watch per directory; new directories are watched as they appear.
  const addTree = (dir, level) => {
    if (watchers.has(dir) || !watch(dir, {}, (_, name) => name && onEntry(dir, level, name.toString()))) return;
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (e.isDirectory() && !isIgnoredDirName(e.name) && within(level + 1)) addTree(path.join(dir, e.name), level + 1);
    }
  };

  const onEntry = (dir, level, name) => {
    const p = path.join(dir, name);
    if (classify(name)) return settle(p);
    if (isIgnoredDirName(name) || !within(level + 1)) return;
    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      return unwatch(p); // gone: a removed directory
    }
    if (!st.isDirectory() || watchers.has(p)) return;
    addTree(p, level + 1);
    // Files written into the new directory before its watch was in place
    (async () => {
      for await (const f of walk({ path: p, depth: root.depth === undefined ? undefined : root.depth - level - 1 }, sinceMs)) settle(f.path);
    })().catch((e) => log?.(`walk ${p}: ${e.message}`));
  };

  // macOS: one recursive watch per root; names arrive relative to the root.
  const onRelative = (_, name) => {
    if (!name) return;
    const parts = name.toString().split(path.sep);
    if (!classify(parts.at(-1)) || !within(parts.length - 1) || parts.slice(0, -1).some(isIgnoredDirName)) return;
    settle(path.join(root.path, ...parts));
  };

  if (recursive) watch(root.path, { recursive: root.depth !== 0 }, onRelative);
  else addTree(root.path, 0);

  return () => {
    for (const t of timers.values()) clearTimeout(t);
    for (const w of watchers.values()) w.close();
    watchers.clear();
  };
}

export async function runWatcher({ pipeline, roots, sinceMs, log }) {
  const live = roots.filter((r) => fs.existsSync(r.path));
  for (const r of roots) if (!live.includes(r)) log(`root ${r.path} does not exist; not watching it`);
  const queue = new Queue((p) => pipeline.process(p, { sinceMs }).then((s) => {
    if (s !== "uploaded" && !s.startsWith("skip: unchanged") && !s.startsWith("skip: older")) log(`${s}: ${p}`);
  }), log);

  for (const root of live) {
    watchRoot(root, (p) => queue.push(p), { log, sinceMs });
    log(`watching ${root.path}${root.depth === 0 ? " (top level only)" : ""}`);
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
