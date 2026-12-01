import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gitInfo } from "../lib/git.mjs";

test("gitInfo: tracked files, project of a worktree, files outside a repo", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-git-"));
  const g = (cwd, ...args) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, stdio: "ignore" });
  try {
    const repo = path.join(dir, "myproj");
    await fs.mkdir(path.join(repo, "docs"), { recursive: true });
    g(dir, "init", "-q", "-b", "main", repo);
    await fs.writeFile(path.join(repo, "docs", "README.md"), "x");
    assert.deepEqual(await gitInfo(path.join(repo, "docs", "README.md")), { tracked: false, project: "myproj", branch: "main", repo: await fs.realpath(repo) });
    g(repo, "add", "."); g(repo, "commit", "-qm", "init");
    assert.equal((await gitInfo(path.join(repo, "docs", "README.md"))).tracked, true);
    const wt = path.join(dir, "wt-123");
    g(repo, "worktree", "add", "-q", "-b", "feature", wt);
    await fs.writeFile(path.join(wt, "docs", "new.html"), "x");
    const info = await gitInfo(path.join(wt, "docs", "new.html"));
    assert.equal(info.project, "myproj");
    assert.equal(info.branch, "feature");
    assert.equal(info.tracked, false);
    const outside = await gitInfo(path.join(dir, "loose.md"));
    assert.equal(outside.project, null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
