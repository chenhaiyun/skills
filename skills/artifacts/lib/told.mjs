// Which files an agent told the user about: written with a file-writing tool, or named in a reply and
// changed during that session. Only those are archived; the rest of what lands on disk (debug
// screenshots, render frames, scratch notes, copies) is never named, and a file of the user's that a
// reply only names (a statement it read, a folder of scans) is older than the session. Pure: node
// built-ins only. Reads the same session logs as context.mjs.
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { claudeFiles, codexFiles } from "./context.mjs";

// A file named in a reply counts when it changed at most this long before its session's first log line.
const SLACK_MS = 5000;

// The pipeline's skip reason for a file not told yet; the watcher retries those.
export const NOT_TOLD = "skip: not told to the user";

const CLAUDE_WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
// T3 Code tools that show the user something: their arguments count as a reply
const SHOW_TOOL = /(?:^|__)(?:send_to_user|html_preview)$/;
const PATCH_FILE = /^\*\*\* (?:Add File|Update File|Move to): (.+)$/gm;
// Codex can apply a patch through its apply_patch tool or a shell command; either way the text has this
const PATCH_START = "*** Begin Patch";
// Path-ish words: split on whitespace, quotes, brackets, Markdown and CJK punctuation
const WORD = /[^\s'"`()[\]{}<>|,;*，。、；：！？（）「」【】《》]+/g;
const NON_ASCII_EDGE = /^[^\x00-\x7f]+|[^\x00-\x7f]+$/g;

/**
 * The absolute paths a reply text names. Relative words resolve against cwd, and only count when they
 * look like a path (hold a "/" or end in an extension). A word glued to Chinese ("写到/tmp/a.html里")
 * also counts with the Chinese trimmed; a few extra entries are harmless, a missed one isn't.
 */
export function pathsIn(text, cwd, home) {
  const out = [];
  for (let w of text.match(WORD) ?? []) {
    if (w.startsWith("file://")) {
      try {
        w = decodeURIComponent(w.slice(7));
      } catch {
        w = w.slice(7);
      }
    }
    if (w.includes("://")) continue;
    for (const v of new Set([w, w.replace(NON_ASCII_EDGE, "")])) {
      const p = resolveWord(v.replace(/#.*$/, "").replace(/(?::\d+)+$/, "").replace(/[.:!?]+$/, ""), cwd, home);
      if (p) out.push(p);
    }
  }
  return out;
}

// An absolute path, without a trailing "/" (path.normalize keeps one), or null
function resolveWord(w, cwd, home) {
  if (!w) return null;
  if (w === "~" || w.startsWith("~/")) return path.resolve(home, w.slice(2));
  if (w.startsWith("/")) return path.resolve(w);
  if (!cwd || !(w.includes("/") || /\.\w{1,5}$/.test(w))) return null;
  return path.resolve(cwd, w);
}

function strings(v, out = []) {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out);
  return out;
}

function parse(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function patchPaths(patch, cwd, home) {
  return [...patch.matchAll(PATCH_FILE)].map((m) => resolveWord(m[1].trim(), cwd, home)).filter(Boolean);
}

/**
 * Paths told to the user in the session logs, read incrementally: each refresh reads only what was
 * appended since the last one. A path counts for maxAgeMs after the last time it was told.
 */
export class Told {
  constructor({ home = os.homedir(), maxAgeMs = 24 * 3600e3, now = () => Date.now(), minRefreshMs = 10_000, log = () => {},
    mtimeOf = (p) => fs.lstatSync(p, { throwIfNoEntry: false })?.mtimeMs } = {}) {
    Object.assign(this, { home, maxAgeMs, now, minRefreshMs, log, mtimeOf });
    this.paths = new Map(); // abs path -> {t: ms last told, since: start of the session that told it, wrote}
    this.userNamed = new Map(); // abs path -> {t: ms the user's own message first named it, file: its session log}
    this.logs = new Map(); // session file -> {offset, cwd}
    this.lastRefresh = -Infinity;
    this.refreshing = null;
  }

  /**
   * Whether absPath, or the folder it is in, was told. Naming "/tmp" or "~" doesn't tell every file
   * in it: those folders hold everyone's scratch. A path only named (not written by the agent) counts
   * when the file changed after the session that named it started (SLACK_MS for clock skew), and, when
   * the user's own message named it first, after that message: a file the user points the agent at
   * ("帮我看下 /tmp/dl/statement.pdf") is theirs, however long the session has been open.
   */
  has(absPath) {
    const cutoff = this.now() - this.maxAgeMs;
    const dir = path.dirname(absPath);
    let mtime; // read once, only when a named path needs it
    const told = (p) => {
      const e = this.paths.get(p);
      if (!e || e.t < cutoff) return false;
      if (e.wrote && p === absPath) return true;
      mtime ??= this.mtimeOf(absPath) ?? -Infinity;
      return mtime >= e.since - SLACK_MS && mtime > this.#asked(absPath);
    };
    return told(absPath) || (![path.parse(dir).root, this.home, os.tmpdir(), "/tmp"].includes(dir) && told(dir));
  }

  /** Read new session log lines; at most once per minRefreshMs unless forced. */
  refresh({ force = false } = {}) {
    if (this.refreshing) return this.refreshing; // callers wait for the read in progress
    if (!force && this.now() - this.lastRefresh < this.minRefreshMs) return Promise.resolve();
    this.refreshing ??= this.#refresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  async #refresh() {
    this.lastRefresh = this.now();
    const cutoff = this.now() - this.maxAgeMs;
    const files = [...(await claudeFiles(this.home)), ...(await codexFiles(this.home))].filter((f) => f.mtime >= cutoff);
    const live = new Set(files.map((f) => f.file));
    for (const f of this.logs.keys()) if (!live.has(f)) this.logs.delete(f);
    for (const [p, e] of this.paths) if (e.t < cutoff) this.paths.delete(p);
    // kept while the log that holds the user's words is read, not on a clock of their own: a path the user
    // pointed at days ago in a session still open stays theirs
    for (const [p, u] of this.userNamed) if (!live.has(u.file)) this.userNamed.delete(p);
    for (const f of files) {
      try {
        await this.#read(f);
      } catch (e) {
        this.log(`reading ${f.file}: ${e.message}`); // one unreadable log mustn't stop the rest
      }
    }
  }

  /** When the user's own words last named absPath or any folder above it (-Infinity if never). */
  #asked(absPath) {
    let latest = -Infinity;
    for (let p = absPath; ; p = path.dirname(p)) {
      latest = Math.max(latest, this.userNamed.get(p)?.t ?? -Infinity);
      if (path.dirname(p) === p) return latest;
    }
  }

  async #read({ file, agent }) {
    const state = this.logs.get(file) ?? { offset: 0, cwd: null, start: null };
    this.logs.set(file, state);
    let fh;
    try {
      fh = await fsp.open(file);
    } catch (e) {
      if (e.code === "ENOENT") return;
      throw e;
    }
    try {
      const { size } = await fh.stat();
      if (size < state.offset) Object.assign(state, { offset: 0, cwd: null, start: null }); // rewritten
      let rest = Buffer.alloc(0);
      const buf = Buffer.alloc(1 << 20);
      while (state.offset + rest.length < size) {
        const { bytesRead } = await fh.read(buf, 0, buf.length, state.offset + rest.length);
        if (!bytesRead) break;
        const chunk = Buffer.concat([rest, buf.subarray(0, bytesRead)]);
        const end = chunk.lastIndexOf(0x0a);
        if (end === -1) {
          rest = chunk;
          continue;
        }
        for (const line of chunk.toString("utf8", 0, end).split("\n")) this.#line(line, agent, state, file);
        state.offset += end + 1;
        rest = chunk.subarray(end + 1);
      }
      // an unfinished last line is read again next time
    } finally {
      await fh.close();
    }
  }

  /** A message the user typed: the paths it names are the user's. True when the line was one. */
  #user(line, agent, state, file) {
    const o = parse(line);
    const t = Date.parse(o?.timestamp ?? "");
    if (!o || Number.isNaN(t)) return false;
    let texts = null;
    if (agent === "codex") {
      const p = o.payload;
      if (o.type === "response_item" && p?.type === "message" && p.role === "user" && Array.isArray(p.content)) {
        texts = p.content.filter((b) => b?.type === "input_text").map((b) => b.text);
      }
    } else if (o.type === "user" && o.message?.role === "user") {
      const c = o.message.content;
      texts = typeof c === "string" ? [c] : Array.isArray(c) ? c.filter((b) => b?.type === "text").map((b) => b.text) : [];
    }
    if (!texts) return false;
    const cwd = agent === "codex" ? state.cwd : o.cwd;
    for (const text of texts) {
      if (typeof text !== "string") continue;
      for (const p of pathsIn(text, cwd, this.home)) {
        const u = this.userNamed.get(p);
        if (!u) this.userNamed.set(p, { t, file });
        else if (t > u.t) Object.assign(u, { t, file }); // the latest time the user named it decides
      }
    }
    return true;
  }

  #add(paths, t, since, wrote = false) {
    for (const p of paths) {
      const e = this.paths.get(p);
      if (!e) this.paths.set(p, { t, since, wrote });
      else Object.assign(e, { t: Math.max(e.t, t), since: Math.min(e.since, since), wrote: e.wrote || wrote });
    }
  }

  #line(line, agent, state, file) {
    if (state.start == null) { // the session's first line with a time, whatever it is: when the session started
      const t0 = Date.parse(parse(line)?.timestamp ?? "");
      if (!Number.isNaN(t0)) state.start = t0;
    }
    if (line.includes('"user"') && this.#user(line, agent, state, file)) return; // decided on the parsed line
    if (!line.includes('"assistant"') && !line.includes("_call") && !line.includes('"session_meta"') && !line.includes('"turn_context"')) return;
    const o = parse(line);
    if (!o) return;
    const t = Number.isNaN(Date.parse(o.timestamp ?? "")) ? this.now() : Date.parse(o.timestamp);
    const since = Math.min(state.start ?? t, t);
    const { home } = this;
    if (agent === "codex") {
      const p = o.payload;
      if (!p || typeof p !== "object") return;
      if (o.type === "session_meta" || o.type === "turn_context") {
        state.cwd = p.cwd ?? state.cwd;
        return;
      }
      if (o.type !== "response_item") return;
      if (p.type === "message" && p.role === "assistant" && Array.isArray(p.content)) {
        for (const b of p.content) if (b?.type === "output_text" && typeof b.text === "string") this.#add(pathsIn(b.text, state.cwd, home), t, since);
      } else if (p.type === "custom_tool_call" || p.type === "function_call" || p.type === "local_shell_call") {
        const args = typeof p.arguments === "string" ? parse(p.arguments) ?? p.arguments : p.arguments;
        const wd = args?.workdir ?? p.action?.working_directory;
        const cwd = typeof wd === "string" ? wd : state.cwd;
        for (const s of strings([p.input, args, p.action])) if (s.includes(PATCH_START)) this.#add(patchPaths(s, cwd, home), t, since, true);
      }
      return;
    }
    if (o.type !== "assistant" || !Array.isArray(o.message?.content)) return;
    for (const b of o.message.content) {
      if (b?.type === "text" && typeof b.text === "string") this.#add(pathsIn(b.text, o.cwd, home), t, since);
      else if (b?.type === "tool_use" && CLAUDE_WRITE_TOOLS.has(b.name)) {
        const p = b.input?.file_path ?? b.input?.notebook_path;
        if (typeof p === "string") this.#add([resolveWord(p, o.cwd, home)].filter(Boolean), t, since, true);
      } else if (b?.type === "tool_use" && SHOW_TOOL.test(b.name ?? "")) {
        for (const s of strings(b.input)) this.#add(pathsIn(s, o.cwd, home), t, since);
      }
    }
  }
}
