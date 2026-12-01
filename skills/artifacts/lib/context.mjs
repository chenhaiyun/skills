// Find the agent session that produced a file and the human request behind it.
// Pure: node built-ins only. Reads Claude Code (also T3 Code) and Codex session logs on this machine.
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const PROMPT_MAX = 500;

// A tool call logged after the file was last written can't have produced it (an agent that later
// ran `ls` or `cat` on it, say). Session timestamps and file mtimes come from the same clock; the slack
// covers write latency.
const AFTER_WRITE_SLACK_MS = 5_000;

/**
 * {agent, session, prompt} for the latest tool call, in a session file modified within maxAgeMs, that
 * mentions absPath and was logged no later than the file's mtime; prompt is the nearest human message
 * before that call, or null. Returns null when no session mentions the file: the normal case for files
 * a person made by hand.
 */
export async function findContext(absPath, { home = os.homedir(), now = Date.now(), maxAgeMs = 24 * 3600e3 } = {}) {
  const files = [...(await claudeFiles(home)), ...(await codexFiles(home))]
    .filter((f) => now - f.mtime <= maxAgeMs)
    .sort((a, b) => b.mtime - a.mtime);
  const target = makeTarget(absPath, home);
  const written = await mtimeOrNull(target.abs);
  const cutoff = written === null ? Infinity : written + AFTER_WRITE_SLACK_MS;
  let best = null;
  for (const f of files) {
    const hit = f.agent === "codex" ? await scanCodex(f.file, target, cutoff) : await scanClaude(f.file, target, cutoff);
    if (hit && (!best || hit.t > best.hit.t)) best = { f, hit };
  }
  if (!best) return null;
  const { f, hit } = best;
  if (f.agent === "codex") return { agent: "codex", session: hit.session ?? codexIdFromName(f.file), prompt: hit.prompt };
  if (!f.parent) return { agent: "claude-code", session: path.basename(f.file, ".jsonl"), prompt: hit.prompt };
  // A subagent wrote it: its own "user" turns are the parent agent's brief, so the human request
  // is the last one in the parent session before the subagent's tool call.
  return { agent: "claude-code", session: path.basename(f.parent, ".jsonl"), prompt: await lastHumanBefore(f.parent, hit.t) };
}

// ---------- session file discovery ----------

async function readdirOrEmpty(dir) {
  try {
    return await fsp.readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return [];
    throw e;
  }
}

async function mtimeOrNull(file) {
  try {
    return (await fsp.stat(file)).mtimeMs;
  } catch (e) {
    if (e.code === "ENOENT") return null; // removed between readdir and stat
    throw e;
  }
}

// ~/.claude/projects/<project>/<session>.jsonl and <project>/<session>/subagents/agent-*.jsonl
async function claudeFiles(home) {
  const root = path.join(home, ".claude", "projects");
  const out = [];
  for (const proj of await readdirOrEmpty(root)) {
    if (!proj.isDirectory()) continue;
    const pdir = path.join(root, proj.name);
    for (const ent of await readdirOrEmpty(pdir)) {
      if (ent.isFile() && ent.name.endsWith(".jsonl")) {
        const file = path.join(pdir, ent.name);
        const mtime = await mtimeOrNull(file);
        if (mtime !== null) out.push({ agent: "claude-code", file, mtime });
      } else if (ent.isDirectory()) {
        const sdir = path.join(pdir, ent.name, "subagents");
        for (const sub of await readdirOrEmpty(sdir)) {
          if (!sub.isFile() || !sub.name.endsWith(".jsonl")) continue;
          const file = path.join(sdir, sub.name);
          const mtime = await mtimeOrNull(file);
          if (mtime !== null) out.push({ agent: "claude-code", file, mtime, parent: path.join(pdir, `${ent.name}.jsonl`) });
        }
      }
    }
  }
  return out;
}

// ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl
async function codexFiles(home) {
  const out = [];
  const walk = async (dir, depth) => {
    for (const ent of await readdirOrEmpty(dir)) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory() && depth < 3) await walk(p, depth + 1);
      else if (ent.isFile() && ent.name.startsWith("rollout-") && ent.name.endsWith(".jsonl")) {
        const mtime = await mtimeOrNull(p);
        if (mtime !== null) out.push({ agent: "codex", file: p, mtime });
      }
    }
  };
  await walk(path.join(home, ".codex", "sessions"), 0);
  return out;
}

function codexIdFromName(file) {
  const m = path.basename(file, ".jsonl").match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  return m ? m[1] : path.basename(file, ".jsonl");
}

// ---------- matching a tool call to the file ----------

export function makeTarget(absPath, home) {
  const abs = path.resolve(absPath);
  const dir = path.dirname(abs);
  return { abs, base: path.basename(abs), dir, needles: withTilde(abs, home), dirNeedles: withTilde(dir, home), home };
}

function withTilde(p, home) {
  const rel = path.relative(home, p);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? [p, `~/${rel}`] : [p];
}

const PATH_CHAR = /[\w.\-/~]/;
const NAME_CHAR = /[\w.\-]/;

// needle occurs in s as a whole path: not glued to more path characters on either side
function hasPath(s, needle, beforeChars) {
  for (let i = s.indexOf(needle); i !== -1; i = s.indexOf(needle, i + 1)) {
    const before = i > 0 ? s[i - 1] : "";
    const after = s[i + needle.length] ?? "";
    if ((!before || !beforeChars.test(before)) && (!after || !NAME_CHAR.test(after))) return true;
  }
  return false;
}

// dir occurs in s as a whole path, with at most a trailing slash: `cp a.html /w/out/` names /w/out, not /w/out/sub
function hasDir(s, dir) {
  for (let i = s.indexOf(dir); i !== -1; i = s.indexOf(dir, i + 1)) {
    const before = i > 0 ? s[i - 1] : "";
    let j = i + dir.length;
    if (s[j] === "/") j++;
    const after = s[j] ?? "";
    if ((!before || !PATH_CHAR.test(before)) && (!after || !PATH_CHAR.test(after))) return true;
  }
  return false;
}

// `cd <dir>` inside a shell command, as in `cd ~/site && cp index.html v1.html`
const CD = /(?:^|[;&|(\n])\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|)]+))/g;

function cdDirs(text, cwd, home) {
  const out = [];
  for (const m of text.matchAll(CD)) {
    let d = m[1] ?? m[2] ?? m[3];
    if (d === "~" || d.startsWith("~/")) d = path.join(home, d.slice(1));
    else if (d.startsWith("$HOME")) d = path.join(home, d.slice(5));
    if (path.isAbsolute(d)) out.push(d);
    else if (cwd) out.push(path.resolve(cwd, d));
  }
  return out;
}

// `W=/some/dir` assignments in a shell command, so `> $W/report.html` resolves like the shell would
const ASSIGN = /(?:^|[\s;&|(])([A-Za-z_]\w*)=(?:"([^"]*)"|'([^']*)'|([^\s;&|)]+))/g;

const VAR = /\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g;

// pwd is where the command runs ($PWD); assignments expand in order, so `W=$PWD/out` works
function expandVars(text, home, pwd) {
  const vars = { HOME: home, ...(pwd ? { PWD: pwd } : {}) };
  const expand = (t) => t.replace(VAR, (all, a, b) => vars[a ?? b] ?? all);
  for (const m of text.matchAll(ASSIGN)) vars[m[1]] = expand(m[2] ?? m[3] ?? m[4]);
  return expand(text);
}

/** Whether a tool call (all its string arguments joined, plus the cwd it ran in) refers to the target. */
export function mentions(raw, cwd, target) {
  if (!raw.includes(target.base)) return false;
  const text = raw.includes("$") ? expandVars(raw, target.home, cdDirs(raw, cwd, target.home).at(-1) ?? cwd) : raw;
  for (const n of target.needles) if (hasPath(text, n, NAME_CHAR)) return true;
  // copied or moved into its folder: `cp /tmp/a.pptx /w/out/` names the folder and the file name
  const named = hasPath(text, target.base, NAME_CHAR);
  if (named && target.dirNeedles.some((d) => hasDir(text, d))) return true;
  const cds = cdDirs(text, cwd, target.home);
  for (const dir of cds.length ? cds : [cwd]) {
    if (!dir) continue;
    const rel = path.relative(dir, target.abs);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel) && hasPath(text, rel, PATH_CHAR)) return true;
    const relDir = path.relative(dir, target.dir);
    if (named && relDir && !relDir.startsWith("..") && !path.isAbsolute(relDir) && hasDir(text, relDir)) return true;
  }
  return false;
}

function strings(v, out = []) {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out);
  return out;
}

// ---------- human messages ----------

// Injected blocks such as <t3_context>…</t3_context> or <system-reminder>…</system-reminder>
const TAG_BLOCK = /<([a-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1>/g;
// Attachment markers that clients add next to the typed text
const MARKER_LINE = /^\s*\[(?:Image|Attached|File|Pasted)\b[^\]\n]*\]\s*$/gm;

/** The human-typed part of a message text, or null when the text is injected context. */
export function humanText(text) {
  if (typeof text !== "string") return null;
  const t = text.trim();
  if (!t || t.startsWith("<") || t.startsWith("# AGENTS.md")) return null;
  const clean = t.replace(TAG_BLOCK, " ").replace(MARKER_LINE, " ").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  const chars = Array.from(clean);
  return chars.length > PROMPT_MAX ? chars.slice(0, PROMPT_MAX).join("") : clean;
}

function joinHuman(blocks) {
  const parts = blocks.map(humanText).filter(Boolean);
  return parts.length ? humanText(parts.join("\n")) : null;
}

// Claude Code user line → human text or null (tool results, meta, sidechain and injected text are not human)
// A message typed while the agent was busy is logged as a queued_command attachment. T3 Code also
// delivers finished child-task notices that way; those start with "Delegated task " and aren't human.
function claudeHuman(o) {
  if (o.type === "attachment" && o.attachment?.type === "queued_command" && !o.isSidechain) {
    const p = o.attachment.prompt;
    return typeof p === "string" && !p.startsWith("Delegated task ") ? humanText(p) : null;
  }
  if (o.type !== "user" || o.isMeta || o.isSidechain) return null;
  const c = o.message?.content;
  if (typeof c === "string") return humanText(c);
  if (!Array.isArray(c) || c.some((b) => b?.type === "tool_result")) return null;
  return joinHuman(c.filter((b) => b?.type === "text").map((b) => b.text));
}

function codexHuman(p) {
  if (p?.type !== "message" || p.role !== "user" || !Array.isArray(p.content)) return null;
  return joinHuman(p.content.filter((b) => b?.type === "input_text").map((b) => b.text));
}

// ---------- scanning ----------

async function* lines(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
  try {
    for await (const line of rl) yield line;
  } finally {
    rl.close();
  }
}

// Epoch ms of a log line's timestamp; lines without one sort first.
const when = (o) => {
  const t = Date.parse(o.timestamp ?? "");
  return Number.isNaN(t) ? -Infinity : t;
};

function parse(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null; // corrupt or half-written line
  }
}

// {prompt, t} for the last tool call that mentions the target and was logged by cutoff, or null
// Cheap test on the raw line before JSON.parse
const maybeHuman = (line) => line.includes('"type":"user"') || line.includes('"queued_command"');

async function scanClaude(file, target, cutoff) {
  let human = null;
  let hit = null;
  for await (const line of lines(file)) {
    const hasBase = line.includes(target.base);
    if (!hasBase && !maybeHuman(line)) continue;
    const o = parse(line);
    if (!o) continue;
    if (o.type === "user" || o.type === "attachment") {
      const h = claudeHuman(o);
      if (h) human = h;
      continue;
    }
    if (!hasBase || o.type !== "assistant" || !Array.isArray(o.message?.content) || when(o) > cutoff) continue;
    for (const b of o.message.content) {
      if (b?.type === "tool_use" && mentions(strings(b.input).join("\n"), o.cwd, target)) hit = { prompt: human, t: when(o) };
    }
  }
  return hit;
}

async function lastHumanBefore(file, t) {
  if ((await mtimeOrNull(file)) === null) return null;
  let human = null;
  for await (const line of lines(file)) {
    if (!maybeHuman(line)) continue;
    const o = parse(line);
    if (!o) continue;
    if (when(o) > t) break;
    const h = claudeHuman(o);
    if (h) human = h;
  }
  return human;
}

// Codex tool call payload → {text, cwd} or null
function codexCall(p, cwd) {
  if (p.type === "function_call") {
    let args = p.arguments;
    if (typeof args === "string") args = parse(args) ?? args;
    const wd = args && typeof args === "object" && typeof args.workdir === "string" ? args.workdir : cwd;
    return { text: strings(args).join("\n"), cwd: wd };
  }
  if (p.type === "custom_tool_call") return { text: strings(p.input).join("\n"), cwd };
  if (p.type === "local_shell_call") {
    const wd = p.action?.working_directory ?? cwd;
    return { text: strings(p.action).join("\n"), cwd: wd };
  }
  return null;
}

async function scanCodex(file, target, cutoff) {
  let human = null;
  let hit = null;
  let session = null;
  let cwd = null;
  for await (const line of lines(file)) {
    const hasBase = line.includes(target.base);
    const meta = line.includes('"type":"session_meta"') || line.includes('"type":"turn_context"');
    if (!hasBase && !meta && !line.includes('"role":"user"')) continue;
    const o = parse(line);
    if (!o || !o.payload || typeof o.payload !== "object") continue;
    const p = o.payload;
    if (o.type === "session_meta") {
      session = p.id ?? p.session_id ?? session;
      cwd = p.cwd ?? cwd;
      continue;
    }
    if (o.type === "turn_context") {
      cwd = p.cwd ?? cwd;
      continue;
    }
    if (o.type !== "response_item") continue;
    const h = codexHuman(p);
    if (h) {
      human = h;
      continue;
    }
    if (!hasBase || when(o) > cutoff) continue;
    const call = codexCall(p, cwd);
    if (call && mentions(call.text, call.cwd, target)) hit = { prompt: human, t: when(o) };
  }
  return hit ? { ...hit, session } : null;
}
