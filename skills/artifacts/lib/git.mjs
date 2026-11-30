// Git facts about a file: is it tracked, and which project/branch it belongs to.
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

async function git(dir, args) {
  try {
    const { stdout } = await run("git", ["-C", dir, ...args], { maxBuffer: 1 << 20 });
    return { ok: true, out: stdout.trim() };
  } catch (e) {
    if (e.code === "ENOENT") throw new Error("git is not installed");
    return { ok: false, out: "" };
  }
}

/** {tracked, project, branch, repo}; project is null outside a repository. */
export async function gitInfo(absPath) {
  const dir = path.dirname(absPath);
  const top = await git(dir, ["rev-parse", "--show-toplevel", "--git-common-dir"]);
  if (!top.ok) return { tracked: false, project: null, branch: null, repo: null };
  const [repo, commonDir] = top.out.split("\n");
  const branch = (await git(dir, ["symbolic-ref", "--short", "-q", "HEAD"])).out || null;
  // A worktree's common dir is <main repo>/.git (or <name>.git for a bare repo); name the project after it.
  const common = path.resolve(dir, commonDir); // relative to the directory git ran in
  const project = path.basename(common) === ".git" ? path.basename(path.dirname(common)) : path.basename(common).replace(/\.git$/, "");
  const tracked = (await git(dir, ["ls-files", "--error-unmatch", "--", `:(literal)${absPath}`])).ok;
  return { tracked, project, branch, repo };
}
