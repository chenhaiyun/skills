// Told against synthetic session logs shaped like real Claude Code and Codex files.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Told, pathsIn } from "../lib/told.mjs";

const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
const ts = (ms) => new Date(ms).toISOString();
const say = (text, t, cwd = "/work/demo") => ({ type: "assistant", cwd, timestamp: ts(t), message: { role: "assistant", content: [{ type: "text", text }] } });
const tool = (name, input, t, cwd = "/work/demo") => ({ type: "assistant", cwd, timestamp: ts(t), message: { role: "assistant", content: [{ type: "tool_use", id: "t", name, input }] } });
const cx = (type, payload, t) => ({ timestamp: ts(t), type, payload });

test("pathsIn: absolute, ~/, relative, Markdown links, line numbers, glued Chinese", () => {
  const got = (text) => pathsIn(text, "/work/demo", "/home/u");
  assert.deepEqual(got("报告在 `/tmp/r/report.html`。"), ["/tmp/r/report.html"]);
  assert.deepEqual(got("见 [a.ts:42](/work/demo/src/a.ts:42)"), ["/work/demo/a.ts", "/work/demo/src/a.ts"]);
  assert.ok(got("写到/tmp/a/x.png里").includes("/tmp/a/x.png"));
  assert.deepEqual(got("在 ~/notes/plan.md 和 docs/spec.md"), ["/home/u/notes/plan.md", "/work/demo/docs/spec.md"]);
  assert.deepEqual(got("file:///tmp/f.pdf#page=2"), ["/tmp/f.pdf"]);
  assert.deepEqual(got("file:///tmp/my%20report.html"), ["/tmp/my report.html"]);
  assert.deepEqual(got("Saved to /tmp/a/report.html!"), ["/tmp/a/report.html"]);
  assert.deepEqual(got("打开 https://example.com/a/b.html 看"), []);
  assert.deepEqual(got("目录 /tmp/shots/ 下"), ["/tmp/shots"]);
  assert.deepEqual(got("plain words only"), []);
  assert.deepEqual(pathsIn("docs/spec.md", null, "/home/u"), []); // relative without a cwd
});

test("Told: replies and file-writing tools count; tool calls that only read don't", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), ".told-test-"));
  try {
    const now = Date.now();
    const log = path.join(home, ".claude/projects/-work-demo/s1.jsonl");
    await fs.mkdir(path.dirname(log), { recursive: true });
    await fs.writeFile(log, jsonl([
      { type: "user", timestamp: ts(now - 9e3), message: { role: "user", content: "做个报告" } },
      tool("Bash", { command: "python shot.py > /tmp/debug/s1.png && cat /tmp/r/notes.md" }, now - 8e3),
      tool("Write", { file_path: "/work/demo/out/report.html", content: "<h1>" }, now - 7e3),
      say("截图都在 `/tmp/shots/` 里，对比页 [compare](/tmp/proto/compare.html:1)", now - 6e3),
      tool("mcp__t3-code__html_preview", { path: "/tmp/viz/chart.html" }, now - 5e3),
      say("所有临时文件都在 /tmp 和 ~ 下面", now - 4e3),
    ]));
    const cxlog = path.join(home, ".codex/sessions/2026/12/01/rollout-2026-12-01T00-00-00-x.jsonl");
    await fs.mkdir(path.dirname(cxlog), { recursive: true });
    await fs.writeFile(cxlog, jsonl([
      cx("session_meta", { id: "x", cwd: "/work/cx" }, now - 9e3),
      cx("response_item", { type: "custom_tool_call", name: "apply_patch", input: "*** Begin Patch\n*** Add File: docs/plan.md\n+x\n*** End Patch\n" }, now - 8e3),
      cx("response_item", { type: "function_call", name: "exec_command", arguments: JSON.stringify({ cmd: "convert a.png /work/cx/b.png" }) }, now - 7e3),
      cx("response_item", { type: "message", role: "assistant", content: [{ type: "output_text", text: "幻灯片在 deck/final.pptx" }] }, now - 6e3),
      // apply_patch through a shell command
      cx("response_item", { type: "function_call", name: "shell", arguments: JSON.stringify({ command: ["apply_patch", "*** Begin Patch\n*** Update File: notes/log.md\n+y\n*** End Patch\n"], workdir: "/work/cx2" }) }, now - 5e3),
    ]));
    // an old session file is outside the window
    const old = path.join(home, ".claude/projects/-work-demo/old.jsonl");
    await fs.writeFile(old, jsonl([say("/tmp/old/report.md", now - 3 * 86400e3)]));
    await fs.utimes(old, new Date(now - 3 * 86400e3), new Date(now - 3 * 86400e3));

    // an unreadable log is logged and skipped, the others are still read
    const bad = path.join(home, ".claude/projects/-work-demo/bad.jsonl");
    await fs.writeFile(bad, jsonl([say("/tmp/bad/x.md", now)]));
    if (process.getuid?.() !== 0) await fs.chmod(bad, 0o000);
    const errors = [];
    const fresh = () => now; // every named file here was made during its session; the test below covers old ones
    const told = new Told({ home, log: (m) => errors.push(m), mtimeOf: fresh });
    // a refresh started while one runs waits for it
    const first = told.refresh();
    await told.refresh();
    assert.ok(told.has("/work/demo/out/report.html"));
    await first;
    if (process.getuid?.() !== 0) assert.equal(errors.length, 1);
    const yes = ["/work/demo/out/report.html", "/tmp/proto/compare.html", "/tmp/shots/a.png", "/tmp/viz/chart.html", "/work/cx/docs/plan.md", "/work/cx/deck/final.pptx", "/work/cx2/notes/log.md"];
    const no = ["/tmp/debug/s1.png", "/tmp/r/notes.md", "/work/cx/b.png", "/tmp/shots/sub/a.png", "/tmp/x.png", path.join(home, "a.md"), "/tmp/old/report.md"];
    for (const p of yes) assert.ok(told.has(p), p);
    for (const p of no) assert.ok(!told.has(p), p);

    // appended lines are read on the next refresh, a half-written last line once it is finished
    const line = JSON.stringify(say("新的在 /tmp/late/v2.html", now));
    await fs.appendFile(log, line.slice(0, 40));
    await told.refresh({ force: true });
    assert.ok(!told.has("/tmp/late/v2.html"));
    await fs.appendFile(log, line.slice(40) + "\n");
    await told.refresh(); // within minRefreshMs: no new read
    assert.ok(!told.has("/tmp/late/v2.html"));
    await told.refresh({ force: true });
    assert.ok(told.has("/tmp/late/v2.html"));

    // a path counts for maxAgeMs after it was told
    const later = new Told({ home, now: () => now + 2 * 86400e3, mtimeOf: fresh });
    await later.refresh();
    assert.ok(!later.has("/work/demo/out/report.html"));
    const wide = new Told({ home, maxAgeMs: 10 * 86400e3, mtimeOf: () => now - 3 * 86400e3 });
    await wide.refresh();
    assert.ok(wide.has("/tmp/old/report.md"));
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("Told: a file a reply only names counts when it changed after its session started", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), ".told-test-"));
  try {
    const now = Date.now();
    const log = path.join(home, ".claude/projects/-work-demo/s1.jsonl");
    await fs.mkdir(path.dirname(log), { recursive: true });
    await fs.writeFile(log, jsonl([
      { type: "user", timestamp: ts(now - 60e3), message: { role: "user", content: "帮我看下 /tmp/me/statement.pdf，再出个报告" } },
      say("已读取 /tmp/me/statement.pdf。扫描件都在 /tmp/scans/ 里。报告写好了：/tmp/r/report.pdf", now - 10e3),
      tool("Write", { file_path: "/tmp/r/notes.md", content: "x" }, now - 9e3),
    ]));
    const mtimes = {
      "/tmp/me/statement.pdf": now - 30 * 86400e3, // the user's own file, from before the session
      "/tmp/scans/a.pdf": now - 2 * 86400e3,
      "/tmp/scans/new.png": now - 20e3, // made during the session
      "/tmp/r/report.pdf": now - 15e3,
      "/tmp/r/notes.md": now - 90 * 86400e3, // written with Write: counts whatever its mtime says
    };
    const told = new Told({ home, mtimeOf: (p) => mtimes[p] });
    await told.refresh();
    for (const p of ["/tmp/scans/new.png", "/tmp/r/report.pdf", "/tmp/r/notes.md"]) assert.ok(told.has(p), p);
    for (const p of ["/tmp/me/statement.pdf", "/tmp/scans/a.pdf", "/tmp/scans/gone.pdf"]) assert.ok(!told.has(p), p);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("Told: in a long session, a file the user's own message pointed at stays theirs", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), ".told-test-"));
  try {
    const now = Date.now();
    const log = path.join(home, ".claude/projects/-work-demo/long.jsonl");
    await fs.mkdir(path.dirname(log), { recursive: true });
    await fs.writeFile(log, jsonl([
      { type: "user", timestamp: ts(now - 3 * 86400e3), message: { role: "user", content: "开始" } }, // open for 3 days
      { type: "user", timestamp: ts(now - 3600e3), message: { role: "user", content: [{ type: "text", text: "帮我看下 /tmp/dl/statement.pdf，改好放 /tmp/dl/fixed.pdf" }] } },
      // a tool result quoting a path is not the user's words
      { type: "user", timestamp: ts(now - 3500e3), message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "/tmp/dl/out.pdf" }] } },
      say("看过了 /tmp/dl/statement.pdf。新版在 /tmp/dl/fixed.pdf，另附 /tmp/dl/out.pdf", now - 60e3),
    ]));
    const cxlog = path.join(home, ".codex/sessions/2026/12/01/rollout-2026-12-01T00-00-00-y.jsonl");
    await fs.mkdir(path.dirname(cxlog), { recursive: true });
    await fs.writeFile(cxlog, jsonl([
      cx("session_meta", { id: "y", cwd: "/work/cx" }, now - 2 * 86400e3),
      cx("response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "读一下 /tmp/cx/scan.png" }] }, now - 1800e3),
      cx("response_item", { type: "message", role: "assistant", content: [{ type: "output_text", text: "/tmp/cx/scan.png 读完了" }] }, now - 60e3),
    ]));
    const mtimes = {
      "/tmp/dl/statement.pdf": now - 2 * 3600e3, // downloaded mid-session, before the user asked
      "/tmp/dl/fixed.pdf": now - 120e3, // named by the user too, but made after they asked
      "/tmp/dl/out.pdf": now - 90e3,
      "/tmp/cx/scan.png": now - 7200e3,
    };
    const told = new Told({ home, mtimeOf: (p) => mtimes[p] });
    await told.refresh();
    for (const p of ["/tmp/dl/fixed.pdf", "/tmp/dl/out.pdf"]) assert.ok(told.has(p), p);
    for (const p of ["/tmp/dl/statement.pdf", "/tmp/cx/scan.png"]) assert.ok(!told.has(p), p);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("Told: a folder the user named covers what's below it, and their words outlive maxAgeMs while the log is read", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), ".told-test-"));
  try {
    const now = Date.now();
    const log = path.join(home, ".claude/projects/-work-demo/open.jsonl");
    await fs.mkdir(path.dirname(log), { recursive: true });
    await fs.writeFile(log, jsonl([
      { type: "user", timestamp: ts(now - 10 * 86400e3), message: { role: "user", content: "开始" } }, // open 10 days
      { type: "user", timestamp: ts(now - 5 * 86400e3), message: { role: "user", content: "扫描件都在 /tmp/scans/ 下" } },
      // a line holding both the user's text and a tool result still counts for the text
      { type: "user", timestamp: ts(now - 3 * 86400e3), message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "ok" }, { type: "text", text: "还有 /tmp/old/notes.pdf" }] } },
      say("整理好了：/tmp/scans/2026/a.pdf 和 /tmp/old/notes.pdf", now - 60e3),
    ]));
    // after the session started, before the user's words: theirs, though named five days ago (past maxAgeMs)
    const mtimes = { "/tmp/scans/2026/a.pdf": now - 6 * 86400e3, "/tmp/old/notes.pdf": now - 4 * 86400e3 };
    const told = new Told({ home, mtimeOf: (p) => mtimes[p] });
    await told.refresh();
    for (const p of Object.keys(mtimes)) assert.ok(!told.has(p), p);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});
