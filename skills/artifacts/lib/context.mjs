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
export async function claudeFiles(home) {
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
export async function codexFiles(home) {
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
  const needles = [abs];
  const rel = path.relative(home, abs);
  if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) needles.push(`~/${rel}`);
  return { abs, base: path.basename(abs), dir: path.dirname(abs), needles, home };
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

// `W=/some/dir` assignments in a shell command, so `> $W/report.html` resolves like the shell would
const ASSIGN = /(?:^|[\s;&|(])([A-Za-z_]\w*)=(?:"([^"]*)"|'([^']*)'|([^\s;&|)]+))/g;
const VAR = /\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g;
const WORD = /"([^"]*)"|'([^']*)'|(\S+)/g;
const COPY = /^(?:cp|mv|install|rsync)$/;

function resolveDir(d, cwd, home) {
  if (d === "~" || d.startsWith("~/")) return path.join(home, d.slice(1));
  if (path.isAbsolute(d)) return path.resolve(d);
  return cwd ? path.resolve(cwd, d) : null;
}

/**
 * Read a command the way the shell runs it, one `;`/`&&`/`|`/newline segment at a time: `cd` moves
 * $PWD, an assignment expands with the variables and $PWD of that moment. Returns the expanded text,
 * the directories it cd'd into, and the cp/mv/install/rsync calls as {names, dest}.
 */
function readShell(raw, cwd, home) {
  const vars = { HOME: home };
  let pwd = cwd;
  const expand = (t) => t.replace(VAR, (all, a, b) => ((a ?? b) === "PWD" ? pwd : vars[a ?? b]) ?? all);
  const segs = [];
  const cds = [];
  const copies = [];
  for (const seg of raw.split(/[;&|\n]+/)) {
    for (const m of seg.matchAll(ASSIGN)) vars[m[1]] = expand(m[2] ?? m[3] ?? m[4]);
    const text = expand(seg);
    segs.push(text);
    const words = [...text.replace(/^\s*[({]\s*/, "").matchAll(WORD)].map((m) => m[1] ?? m[2] ?? m[3]);
    if (words[0] === "sudo") words.shift();
    if (words[0] === "cd" && words[1]) {
      const d = resolveDir(words[1], pwd, home);
      if (d) cds.push((pwd = d));
    } else if (words[0] && COPY.test(path.basename(words[0]))) {
      const args = words.slice(1).filter((w) => !w.startsWith("-"));
      const dest = args.length >= 2 && resolveDir(args.at(-1), pwd, home);
      if (dest) copies.push({ names: args.slice(0, -1).map((a) => path.basename(a)), dest });
    }
  }
  return { text: segs.join("\n"), cds, copies };
}

/** Whether a tool call (all its string arguments joined, plus the cwd it ran in) refers to the target. */
export function mentions(raw, cwd, target) {
  if (!raw.includes(target.base)) return false;
  const { text, cds, copies } = readShell(raw, cwd, target.home);
  for (const n of target.needles) if (hasPath(text, n, NAME_CHAR)) return true;
  // copied or moved into its folder: `cp /tmp/a.pptx /w/out/` names the file and, as the last argument, the folder
  if (copies.some((c) => c.dest === target.dir && c.names.includes(target.base))) return true;
  for (const dir of cds.length ? cds : [cwd]) {
    if (!dir) continue;
    const rel = path.relative(dir, target.abs);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel) && hasPath(text, rel, PATH_CHAR)) return true;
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

// Messages the client sends in the user's name: a compaction summary, interrupt markers, T3 Code's
// pull request and thread notices, its finished child-task notices and auto-resume prompts.
const AUTOMATED = [
  "# AGENTS.md", "This session is being continued from a previous conversation", "[Request interrupted by user",
  "Update on pull request #", "[T3 Code: ", "Delegated task ",
  "You were interrupted. Continue where you left off", "You were interrupted; resume ticket #",
  "Continue where you left off. Your last turn was cut short",
];

/** The human-typed part of a message text, or null when the text is injected context. */
export function humanText(text) {
  if (typeof text !== "string") return null;
  const t = text.trim();
  if (!t || t.startsWith("<") || AUTOMATED.some((a) => t.startsWith(a))) return null;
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
// delivers finished child-task notices that way; humanText drops those (AUTOMATED).
function claudeHuman(o) {
  if (o.type === "attachment" && o.attachment?.type === "queued_command" && !o.isSidechain) {
    const p = o.attachment.prompt;
    return humanText(p);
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
