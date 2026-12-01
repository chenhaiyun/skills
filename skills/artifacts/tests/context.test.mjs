// findContext against synthetic session logs shaped like real Claude Code and Codex files.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { findContext, humanText } from "../lib/context.mjs";

let home;
const now = Date.now();
const jsonl = (rows) => rows.map((r) => (typeof r === "string" ? r : JSON.stringify(r))).join("\n") + "\n";

async function write(rel, rows, ageMs = 0) {
  const file = path.join(home, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, jsonl(rows));
  const t = new Date(now - ageMs);
  await fs.utimes(file, t, t);
  return file;
}

const cc = (type, content, extra = {}) => ({
  type, isSidechain: false, cwd: "/work/demo", sessionId: "s", timestamp: extra.timestamp ?? "2026-11-30T10:00:00.000Z",
  uuid: Math.random().toString(36).slice(2), message: { role: type, content }, ...extra,
});
const toolUse = (name, input) => cc("assistant", [{ type: "tool_use", id: "toolu_1", name, input }]);
const toolResult = (text) => cc("user", [{ type: "tool_result", tool_use_id: "toolu_1", content: text }]);

const cx = (type, payload, ts = "2026-11-30T10:00:00.000Z") => ({ timestamp: ts, type, payload });
const cxUser = (text) => cx("response_item", { type: "message", role: "user", content: [{ type: "input_text", text }] });

before(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), ".ctx-test-"));

  // Claude Code: Write tool with an absolute file_path; injected and tool_result lines in between.
  await write(".claude/projects/-work-demo/11111111-aaaa-bbbb-cccc-000000000001.jsonl", [
    { type: "custom-title", customTitle: "demo", sessionId: "s" },
    cc("user", "画一张整体架构图\n\n<t3_context version=\"1\">\n<context kind=\"image\">x</context>\n</t3_context>"),
    cc("user", [{ type: "text", text: "Base directory for this skill: /x" }], { isMeta: true }),
    toolUse("Write", { file_path: "/work/demo/arch.html", content: "<html></html>" }),
    toolResult("File created successfully at: /work/demo/arch.html"),
    cc("user", "<system-reminder>\nThe user opened /work/demo/arch.html\n</system-reminder>"),
    cc("user", "<command-name>/clear</command-name>"),
    '{"type":"assistant","message":{"content":[{"type":"tool_use","input":{"file_path":"/work/demo/arch.html"', // half-written line
  ], 60_000);

  // Claude Code: Bash command that names the file relative to the cwd.
  await write(".claude/projects/-work-demo/11111111-aaaa-bbbb-cccc-000000000002.jsonl", [
    cc("user", [{ type: "text", text: "  把录屏导出成   mp4  " }]),
    toolUse("Bash", { command: "ffmpeg -i in.mov -y out/demo.mp4", description: "export" }),
    toolResult("done out/demo.mp4"),
    toolUse("Bash", { command: "cd ~/site && cp index.html v1.html" }),
    cc("user", "谢谢"),
  ], 30_000);

  // Same basename in another directory, mentioned only by a bare name from a different cwd: no match.
  await write(".claude/projects/-other/11111111-aaaa-bbbb-cccc-000000000003.jsonl", [
    cc("user", "写个 notes", { cwd: "/elsewhere" }),
    { ...toolUse("Bash", { command: "echo hi > notes.md" }), cwd: "/elsewhere" },
  ], 10_000);

  // Subagent: the tool call is in subagents/, the human request is in the parent session.
  await write(".claude/projects/-work-demo/11111111-aaaa-bbbb-cccc-000000000004.jsonl", [
    cc("user", "做一份周报 PPT", { timestamp: "2026-11-30T09:00:00.000Z" }),
    toolUse("Agent", { prompt: "write the deck" }),
    cc("user", "后来的另一句话", { timestamp: "2026-11-30T11:00:00.000Z" }),
  ], 120_000);
  await write(".claude/projects/-work-demo/11111111-aaaa-bbbb-cccc-000000000004/subagents/agent-a1.jsonl", [
    cc("user", "write the deck", { isSidechain: true, timestamp: "2026-11-30T09:01:00.000Z" }),
    { ...toolUse("Write", { file_path: "/work/demo/weekly.pptx", content: "x" }), isSidechain: true, timestamp: "2026-11-30T09:02:00.000Z" },
  ], 5_000);

  // Codex: exec_command with a workdir, apply_patch, injected user messages.
  await write(".codex/sessions/2026/11/30/rollout-2026-11-30T10-00-00-22222222-aaaa-bbbb-cccc-000000000001.jsonl", [
    cx("session_meta", { id: "22222222-aaaa-bbbb-cccc-000000000001", cwd: "/work/cx" }),
    cxUser("# AGENTS.md instructions\n\n<INSTRUCTIONS>\n...\n</INSTRUCTIONS>"),
    cxUser("<environment_context>\n  <cwd>/work/cx</cwd>\n</environment_context>"),
    cx("turn_context", { cwd: "/work/cx" }),
    cxUser("生成一份 Q3 报告"),
    cx("response_item", { type: "function_call", name: "exec_command", arguments: JSON.stringify({ cmd: "pandoc r.md -o report.docx", workdir: "/work/cx/docs" }), call_id: "c1" }),
    cx("response_item", { type: "function_call_output", call_id: "c1", output: "wrote report.docx" }),
    cxUser("再加一张图"),
    cx("response_item", { type: "custom_tool_call", name: "apply_patch", input: "*** Begin Patch\n*** Add File: /work/cx/chart.svg\n+<svg/>\n*** End Patch\n", call_id: "c2" }),
  ], 20_000);

  // Old session: outside maxAgeMs, ignored.
  await write(".claude/projects/-work-demo/11111111-aaaa-bbbb-cccc-000000000009.jsonl", [
    cc("user", "很久以前"),
    toolUse("Write", { file_path: "/work/demo/old.md", content: "x" }),
  ], 3 * 24 * 3600e3);
});

after(() => fs.rm(home, { recursive: true, force: true }));

test("a session that only read the file after it was written does not take it over", async () => {
  const art = path.join(home, "work", "deck.html");
  await fs.mkdir(path.dirname(art), { recursive: true });
  await fs.writeFile(art, "<html></html>");
  const writtenAt = new Date(now - 10 * 60_000);
  await fs.utimes(art, writtenAt, writtenAt);
  const iso = (ms) => new Date(ms).toISOString();
  await write(".claude/projects/-w/33333333-aaaa-bbbb-cccc-000000000001.jsonl", [
    cc("user", "做一页介绍", { timestamp: iso(now - 12 * 60_000) }),
    { ...toolUse("Write", { file_path: art, content: "x" }), timestamp: iso(now - 11 * 60_000) },
  ], 9 * 60_000);
  await write(".claude/projects/-w/33333333-aaaa-bbbb-cccc-000000000002.jsonl", [
    cc("user", "看看那个文件", { timestamp: iso(now - 2 * 60_000) }),
    { ...toolUse("Bash", { command: `cat ${art}` }), timestamp: iso(now - 60_000) },
  ], 0);
  assert.deepEqual(await find(art), { agent: "claude-code", session: "33333333-aaaa-bbbb-cccc-000000000001", prompt: "做一页介绍" });
});

const find = (p) => findContext(p, { home, now });

test("Claude Code Write: injected text, meta lines and tool results are not the prompt", async () => {
  assert.deepEqual(await find("/work/demo/arch.html"), {
    agent: "claude-code", session: "11111111-aaaa-bbbb-cccc-000000000001", prompt: "画一张整体架构图",
  });
});

test("Claude Code Bash: path relative to the cwd counts, whitespace is collapsed", async () => {
  const r = await find("/work/demo/out/demo.mp4");
  assert.equal(r.session, "11111111-aaaa-bbbb-cccc-000000000002");
  assert.equal(r.prompt, "把录屏导出成 mp4");
});

test("a `cd <dir> &&` prefix in a command sets the directory for bare names", async () => {
  assert.equal((await find(path.join(home, "site", "v1.html"))).session, "11111111-aaaa-bbbb-cccc-000000000002");
  assert.equal(await find("/work/demo/v1.html"), null);
});

test("a bare file name from another directory does not match", async () => {
  assert.equal(await find("/work/demo/notes.md"), null);
});

test("subagent tool call maps to the parent session and its human request", async () => {
  assert.deepEqual(await find("/work/demo/weekly.pptx"), {
    agent: "claude-code", session: "11111111-aaaa-bbbb-cccc-000000000004", prompt: "做一份周报 PPT",
  });
});

test("Codex exec_command with workdir; AGENTS.md and environment_context are skipped", async () => {
  assert.deepEqual(await find("/work/cx/docs/report.docx"), {
    agent: "codex", session: "22222222-aaaa-bbbb-cccc-000000000001", prompt: "生成一份 Q3 报告",
  });
});

test("Codex apply_patch takes the nearest earlier human message", async () => {
  assert.equal((await find("/work/cx/chart.svg")).prompt, "再加一张图");
});

test("sessions older than maxAgeMs are ignored; unknown files return null", async () => {
  assert.equal(await find("/work/demo/old.md"), null);
  assert.equal((await findContext("/work/demo/old.md", { home, now, maxAgeMs: 7 * 24 * 3600e3 })).prompt, "很久以前");
  assert.equal(await find("/nowhere/x.png"), null);
});

test("a file name that only extends the target does not match", async () => {
  assert.equal(await find("/work/demo/arch.htm"), null);
});

test("missing session directories are fine", async () => {
  const empty = await fs.mkdtemp(path.join(os.tmpdir(), ".ctx-empty-"));
  try {
    assert.equal(await findContext("/a/b.md", { home: empty, now }), null);
  } finally {
    await fs.rm(empty, { recursive: true, force: true });
  }
});

test("humanText", () => {
  assert.equal(humanText("<system-reminder>x</system-reminder>"), null);
  assert.equal(humanText("# AGENTS.md instructions for /x"), null);
  for (const auto of [
    "This session is being continued from a previous conversation that ran out of context.",
    "[Request interrupted by user for tool use]",
    "Update on pull request #19 (https://github.com/o/r/pull/19), which T3 Code is watching for you:",
    "[T3 Code: the agent in T3 thread \"x\" finished]",
    "You were interrupted. Continue where you left off and finish the remaining steps.",
    "You were interrupted; resume ticket #53 from your last step",
    "Continue where you left off. Your last turn was cut short",
  ]) assert.equal(humanText(auto), null, auto);
  assert.equal(humanText("Update the README"), "Update the README");
  assert.equal(humanText("Continue where you left off, and rename it"), "Continue where you left off, and rename it");
  assert.equal(humanText("看这张图\n[Image: source: /tmp/1.png]"), "看这张图");
  assert.equal(Array.from(humanText("字".repeat(800))).length, 500);
});

test("shell variables in a command resolve before matching", async () => {
  const { mentions, makeTarget } = await import("../lib/context.mjs");
  const target = makeTarget("/w/demo/out/report.html", "/home/u");
  assert.equal(mentions('W=/w/demo; cat > $W/out/report.html <<EOF', "/elsewhere", target), true);
  assert.equal(mentions('W="/w/demo"; cp a ${W}/out/report.html', "/elsewhere", target), true);
  assert.equal(mentions('cat $W/out/report.html', "/elsewhere", target), false);
  // $PWD is the directory the command runs in, also inside another variable's value
  assert.equal(mentions('W=$PWD/out; cat > $W/report.html', "/w/demo", target), true);
  assert.equal(mentions('cd /w/demo && W="$PWD/out" && cp a $W/report.html', "/elsewhere", target), true);
  assert.equal(mentions('W=$PWD/out; cat > $W/report.html', "/elsewhere", target), false);
});

test("copying or moving a file into its directory counts", async () => {
  const { mentions, makeTarget } = await import("../lib/context.mjs");
  const target = makeTarget("/w/demo/out/report.html", "/home/u");
  assert.equal(mentions("cp /tmp/x/report.html /w/demo/out/", "/elsewhere", target), true);
  assert.equal(mentions('mv "/tmp/report.html" /w/demo/out', "/elsewhere", target), true);
  assert.equal(mentions("cp report.html out/", "/w/demo", target), true);
  // another file of the same name in a subfolder is not this one
  assert.equal(mentions("cp report.html /w/demo/out/sub/", "/elsewhere", target), false);
  assert.equal(mentions("ls /w/demo/out/ && cat report.html.bak", "/elsewhere", target), false);
  assert.equal(mentions("cp /tmp/report.html .", "/w/demo/out", target), true);
  assert.equal(mentions("cp -f /tmp/report.html ./out/", "/w/demo", target), true);
  assert.equal(mentions("sudo install -m 644 /tmp/report.html ~/out", "/elsewhere", makeTarget("/home/u/out/report.html", "/home/u")), true);
  // naming the folder and the file name somewhere is not a copy into it
  assert.equal(mentions('echo "wrote report.html" > out', "/w/demo", target), false);
  assert.equal(mentions("ls /w/demo/out/ ; cat /opt/other/report.html", "/elsewhere", target), false);
  const readme = makeTarget("/home/u/proj/README.md", "/home/u");
  assert.equal(mentions("cd /home/u/proj && cat docs/README.md", "/elsewhere", readme), false);
  assert.equal(mentions("ls ~/proj/ ; cat /opt/other/README.md", "/elsewhere", readme), false);
  const skill = makeTarget("/repo/skills/a/SKILL.md", "/home/u");
  assert.equal(mentions("cd /repo/skills/a && cat ../b/SKILL.md", "/elsewhere", skill), false);
});

test("$PWD and cd apply in command order", async () => {
  const { mentions, makeTarget } = await import("../lib/context.mjs");
  const target = makeTarget("/w/demo/out/report.html", "/home/u");
  assert.equal(mentions("cd /a && W=$PWD/out && cd /w/demo && cp x $W/report.html", "/elsewhere", target), false);
  assert.equal(mentions("cd /w/demo && W=$PWD/out && cd /a && cp x $W/report.html", "/elsewhere", target), true);
  assert.equal(mentions("D=/w/demo; cd $D && cat > out/report.html", "/elsewhere", target), true);
});

test("a message queued mid-turn is a human prompt; T3 child-task notices are not", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-ctx-q-"));
  try {
    const dir = path.join(home, ".claude", "projects", "-w");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(home, "out", "q.html");
    await fs.mkdir(path.dirname(file), { recursive: true });
    const t0 = Date.now() - 60_000;
    const at = (s) => new Date(t0 + s * 1000).toISOString();
    const lines = [
      { type: "user", timestamp: at(0), message: { role: "user", content: "做一个看板" } },
      { type: "attachment", timestamp: at(1), attachment: { type: "queued_command", prompt: "改成深色主题" } },
      { type: "attachment", timestamp: at(2), attachment: { type: "queued_command", prompt: "Delegated task node:x completed" } },
      { type: "assistant", timestamp: at(3), cwd: home, message: { content: [{ type: "tool_use", name: "Write", input: { file_path: file, content: "x" } }] } },
    ];
    await fs.writeFile(path.join(dir, "s1.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    await fs.writeFile(file, "x");
    const ctx = await findContext(file, { home });
    assert.equal(ctx.prompt, "改成深色主题");
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("a message whose first block is a client notice keeps the human text after it", async () => {
  const h = await fs.mkdtemp(path.join(os.tmpdir(), ".ctx-blocks-"));
  try {
    const file = path.join(h, ".claude/projects/-w/33333333-aaaa-bbbb-cccc-000000000001.jsonl");
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, jsonl([
      cc("user", [{ type: "text", text: "Update on pull request #7 (https://x/pull/7), which T3 Code is watching for you:" }, { type: "text", text: "把图改成竖版" }]),
      cc("user", "This session is being continued from a previous conversation that ran out of context."),
      toolUse("Write", { file_path: "/w/chart.svg", content: "<svg/>" }),
    ]));
    const r = await findContext("/w/chart.svg", { home: h, now: Date.now() });
    assert.equal(r.prompt, "把图改成竖版");
  } finally {
    await fs.rm(h, { recursive: true, force: true });
  }
});
