// Which files count as artifacts and where they live in S3. Pure: node built-ins only.
import fs from "node:fs/promises";
import path from "node:path";

export const TYPES = {
  md: "md", markdown: "md",
  html: "html", htm: "html",
  pdf: "pdf",
  pptx: "office", docx: "office", xlsx: "office",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image",
  mp4: "video", mov: "video", webm: "video",
};

export const MAX_SIZE = 500 * 1024 * 1024;

// Directory names never descended into, besides any directory whose name starts with "."
export const IGNORED_DIRS = new Set([
  "node_modules", "__pycache__", "venv", "dist", "build", "out", "coverage", "target",
  "site-packages", "playwright-report", "test-results",
  "frames", // video renders write one image per frame here: thousands of files, none an artifact on its own
]);

/** {ext, type} for an artifact file name, or null. */
export function classify(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const type = TYPES[ext];
  return type ? { ext, type } : null;
}

export function isIgnoredDirName(name) {
  return name.startsWith(".") || IGNORED_DIRS.has(name);
}

export function machineName(name) {
  const m = String(name).trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!m) throw new Error(`invalid machine name: ${JSON.stringify(name)}`);
  return m;
}

export function fileKey(machine, absPath) {
  return `files/${machine}${absPath}`;
}

export function previewKey(machine, absPath) {
  return `previews/${machine}${absPath}.pdf`;
}

export function indexKey(machine) {
  return `index/${machine}.json`;
}

/** Preview page URL of an archived key; each path segment is URL-encoded. */
export function viewUrl(siteUrl, key) {
  return `${siteUrl}/view/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export const CONTENT_TYPES = {
  md: "text/markdown; charset=utf-8", markdown: "text/markdown; charset=utf-8",
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8",
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  svg: "image/svg+xml",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
};

/**
 * Walk a root and yield artifact candidates (absolute path + stats) with mtime >= sinceMs.
 * Applies the directory rules and the root's depth; unreadable directories are skipped.
 */
export async function* walk(root, sinceMs = 0) {
  async function* visit(dir, depth) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (e) {
      if (["EACCES", "EPERM", "ENOENT", "ENOTDIR"].includes(e.code)) return;
      throw e;
    }
    for (const ent of entries) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (isIgnoredDirName(ent.name)) continue;
        if (root.depth === undefined || depth < root.depth) yield* visit(p, depth + 1);
      } else if (ent.isFile() && classify(ent.name)) {
        let st;
        try {
          st = await fs.stat(p);
        } catch (e) {
          if (e.code === "ENOENT") continue;
          throw e;
        }
        if (st.size > 0 && st.size <= MAX_SIZE && st.mtimeMs >= sinceMs) yield { path: p, stats: st };
      }
    }
  }
  yield* visit(root.path, 0);
}
