// The background watcher: catch up on files written while it was down, then follow changes.
//
// Plain fs.watch, no per-file state: a dev machine's roots hold tens of thousands of directories and
// hundreds of thousands of files (cloned repos in /tmp, many worktrees), and a watcher that keeps a
// record per file (chokidar) grew past 1 GB there. On Linux each directory gets one inotify watch;
// on macOS one recursive FSEvents watch covers a root.
import fs from "node:fs";
import path from "node:path";
import { classify, inRoots, isIgnoredDirName, walk } from "./rules.mjs";
import { NOT_TOLD } from "./told.mjs";

// A file nobody has told the user about yet is checked again this often, until a day after it was written.
const RETRY_EVERY_MS = 60_000;
const RETRY_FOR_MS = 24 * 3600e3;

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
  // Linux: dir -> { w, id, kids }. A tree, so removing a directory closes its subtree without
  // scanning every watch. id is inode plus birth time: ext4 hands a recreated directory the inode
  // number the deleted one had, so the inode alone can't tell them apart.
  const nodes = new Map();
  const idOf = (p) => {
    const st = fs.lstatSync(p, { bigint: true });
    return { st, id: `${st.ino}:${st.birthtimeNs}` };
  };
  let rootWatcher = null;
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

  // Files already in a directory that just appeared (made, or moved in, before it was watched)
  const sweep = (dir, level) => {
    (async () => {
      for await (const f of walk({ path: dir, depth: root.depth === undefined ? undefined : root.depth - level }, sinceMs)) settle(f.path);
    })().catch((e) => log?.(`walk ${dir}: ${e.message}`));
  };

  const open = (dir, opts, handler) => {
    try {
      return fs.watch(dir, { persistent: true, ...opts }, handler);
    } catch (e) {
      if (["ENOSPC", "EMFILE"].includes(e.code) && !reported) {
        reported = true;
        // On Linux all watches share one inotify instance, so EMFILE there means fs.inotify.max_user_instances.
        const hint = e.code === "ENOSPC" ? "raise fs.inotify.max_user_watches"
          : process.platform === "linux" ? "raise fs.inotify.max_user_instances" : "raise the open-file limit";
        log?.(`cannot watch more directories (${e.code}); ${hint}, then restart the service. First one missed: ${dir}`);
      }
      // Nothing retries a failed fs.watch. A missed directory is added again only when its watched parent
      // reports it; everything under it waits for a restart.
      return null;
    }
  };

  const unwatch = (dir) => {
    const n = nodes.get(dir);
    if (!n) return;
    nodes.delete(dir);
    n.w.close();
    for (const k of n.kids) unwatch(k);
    nodes.get(path.dirname(dir))?.kids.delete(dir);
  };

  const addTree = (dir, level, id) => {
    const w = open(dir, {}, (_, name) => name && onEntry(dir, level, name.toString()));
    if (!w) return;
    w.on("error", () => unwatch(dir));
    nodes.set(dir, { w, id, kids: new Set() });
    nodes.get(path.dirname(dir))?.kids.add(dir);
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (!e.isDirectory() || isIgnoredDirName(e.name) || !within(level + 1)) continue;
      const sub = path.join(dir, e.name);
      try {
        addTree(sub, level + 1, idOf(sub).id);
      } catch {
        // removed while we were looking
      }
    }
  };

  const onEntry = (dir, level, name) => {
    const p = path.join(dir, name);
    let st, id;
    try {
      ({ st, id } = idOf(p));
    } catch {
      return unwatch(p); // removed or moved away; a no-op unless it was a watched directory
    }
    if (st.isDirectory()) {
      if (isIgnoredDirName(name) || !within(level + 1)) return;
      const n = nodes.get(p);
      if (n?.id === id) return;
      if (n) unwatch(p); // the same name, a different directory: recreated or swapped in
      addTree(p, level + 1, id);
      sweep(p, level + 1);
    } else if (st.isFile() && classify(name)) {
      settle(p);
    }
  };

  // macOS: one recursive watch per root; names arrive relative to the root. FSEvents reports a
  // directory moved in as the directory alone, so a new directory is swept for its files.
  const onRelative = (_, name) => {
    if (!name) return;
    const parts = name.toString().split(path.sep);
    if (!within(parts.length - 1) || parts.slice(0, -1).some(isIgnoredDirName)) return;
    const p = path.join(root.path, ...parts);
    if (classify(parts.at(-1))) return settle(p);
    if (isIgnoredDirName(parts.at(-1)) || !within(parts.length)) return;
    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) sweep(p, parts.length);
  };

  if (recursive) {
    rootWatcher = open(root.path, { recursive: root.depth !== 0 }, onRelative);
    rootWatcher?.on("error", (e) => log?.(`watch error under ${root.path}: ${e.message}`));
  } else {
    addTree(root.path, 0, idOf(root.path).id);
  }

  return () => {
    for (const t of timers.values()) clearTimeout(t);
    rootWatcher?.close();
    unwatch(root.path);
  };
}

/**
 * Follow the roots and archive through pipeline. A file it skips as not told waits here (path -> mtime)
 * and is queued again once told, or once an archived page refers to it. Returns a function
 * that stops watching.
 */
export async function runWatcher({ pipeline, roots, sinceMs, log, retryEveryMs = RETRY_EVERY_MS }) {
  const live = roots.filter((r) => fs.existsSync(r.path));
  for (const r of roots) if (!live.includes(r)) log(`root ${r.path} does not exist; not watching it`);
  const waiting = new Map();
  const queue = new Queue((p) => pipeline.process(p, { sinceMs }).then(async (s) => {
    if (s === NOT_TOLD) {
      try {
        waiting.set(p, fs.statSync(p).mtimeMs);
      } catch {
        waiting.delete(p); // gone
      }
      return;
    }
    waiting.delete(p);
    // A new page may show files that were skipped before it was archived: as not told, or as copies.
    if (s === "uploaded") for (const r of await pipeline.pages.refsOf(p)) if (inRoots(r, roots)) queue.push(r);
    if (s !== "uploaded" && !["skip: unchanged", "skip: older", "skip: gone"].some((q) => s.startsWith(q))) log(`${s}: ${p}`);
  }), log);
  const retry = setInterval(async () => {
    try {
      for (const [p, mtime] of waiting) {
        if (Date.now() - mtime > RETRY_FOR_MS) waiting.delete(p);
        else if (await pipeline.isTold(p)) queue.push(p);
      }
    } catch (e) {
      log(`checking files not told yet: ${e.message}`);
    }
  }, retryEveryMs);
  retry.unref();

  const stops = [() => clearInterval(retry)];
  for (const root of live) {
    stops.push(watchRoot(root, (p) => queue.push(p), { log, sinceMs }));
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
  return () => stops.forEach((stop) => stop());
}
