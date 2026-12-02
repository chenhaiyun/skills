// Which folders an install watches.
import assert from "node:assert/strict";
import { test } from "node:test";
import { installRoots } from "../lib/config.mjs";

test("installRoots: keeps what a reinstall had, adds the default roots it lacks, then extra ones", () => {
  const old = [{ path: "/h/.t3/worktrees" }, { path: "/h/.codex/worktrees" }, { path: "/h", depth: 0 }, { path: "/tmp" }, { path: "/data/out" }];
  assert.deepEqual(installRoots(old, [{ path: "/srv" }], "/h").map((r) => r.path), [
    "/h/.t3/worktrees", "/h/.codex/worktrees", "/h", "/tmp", "/data/out", "/h/.t3/scratch", "/srv",
  ]);
  assert.deepEqual(installRoots(undefined, [], "/h").map((r) => r.path), ["/h/.t3/worktrees", "/h/.t3/scratch", "/h/.codex/worktrees", "/h", "/tmp"]);
  assert.equal(installRoots(old, [], "/h").find((r) => r.path === "/h").depth, 0);
});
