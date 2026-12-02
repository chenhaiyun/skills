// The one config file: ~/.config/artifacts/config.json. Bucket and URL come from the stack outputs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_MODEL } from "./describe.mjs";

export const HOME = os.homedir();
export const CONFIG_PATH = path.join(HOME, ".config", "artifacts", "config.json");
export const RUNTIME_DIR = path.join(HOME, ".local", "share", "artifacts");

/** Default watched roots; depth 0 means only files directly inside. */
export function defaultRoots(home = HOME) {
  return [
    { path: path.join(home, ".t3", "worktrees") },
    { path: path.join(home, ".t3", "scratch") }, // T3 threads started without a project work here
    { path: path.join(home, ".codex", "worktrees") },
    { path: home, depth: 0 },
    { path: "/tmp" }, // literal: os.tmpdir() is /var/folders/… on macOS, agents write to /tmp
  ];
}

/** The roots an install writes: the ones it had, then default roots added since, then extra. */
export function installRoots(prev = [], extra = [], home = HOME) {
  const roots = [...prev];
  for (const r of [...defaultRoots(home), ...extra]) if (!roots.some((x) => x.path === r.path)) roots.push(r);
  return roots;
}

export function readConfig() {
  let raw;
  try {
    raw = fs.readFileSync(CONFIG_PATH, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  return JSON.parse(raw);
}

/** The config, or a clear error telling the user to run `artifacts install`. */
export function loadConfig() {
  const cfg = readConfig();
  if (!cfg) throw new Error(`not installed on this machine (no ${CONFIG_PATH}); run: artifacts install`);
  return { stack: "artifacts", model: DEFAULT_MODEL, roots: defaultRoots(), ...cfg };
}

export function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + "\n");
}
