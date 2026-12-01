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

// A directory holding one of these, outside any git repository, is a copied or unpacked source tree
// (a repo extracted into /tmp, say). Its hundreds of docs and images are inputs, not something an agent made.
export const PROJECT_MANIFESTS = ["package.json", "pyproject.toml", "setup.py", "go.mod", "Cargo.toml", "pom.xml"];

// A web page saved from a site: it names its address on the web, and loads styles or scripts from the
// site's root ("/_next/static/…"). Those were never downloaded, so it can't be shown as it looked.
const PAGE_ADDRESS = /^<(?:link\b[^>]*\brel=["']?canonical\b|meta\b[^>]*\bproperty=["']?og:url\b)[^>]*["'=]https?:\/\//i;
const ROOT_RESOURCE = /^<(?:link|script|img)\b[^>]*\s(?:href|src)=["']?\/(?!\/)/i;

/** Whether html text is a page saved from a website (see PAGE_ADDRESS and ROOT_RESOURCE). */
export function isSavedWebPage(html) {
  const tags = html.match(/<(?:link|meta|script|img)\b[^>]*>/gi) ?? [];
  return tags.some((t) => PAGE_ADDRESS.test(t)) && tags.some((t) => ROOT_RESOURCE.test(t));
}

/** The nearest directory above absPath, below its watch root, that holds a project manifest; or null. */
export async function projectCopyDir(absPath, roots = []) {
  const top = roots.map((r) => r.path).filter((r) => absPath.startsWith(r.endsWith(path.sep) ? r : r + path.sep))
    .sort((a, b) => b.length - a.length)[0] ?? path.parse(absPath).root;
  for (let dir = path.dirname(absPath); dir !== top && dir.startsWith(top); dir = path.dirname(dir)) {
    for (const m of PROJECT_MANIFESTS) {
      try {
        await fs.access(path.join(dir, m));
        return dir;
      } catch {
        // not here
      }
    }
  }
  return null;
}

/**
 * Why a file is downloaded or copied material rather than an artifact, or null. inRepo: the file is
 * inside a git repository, where a manifest is just the project's own.
 */
export async function notMadeHere(absPath, type, { inRepo, roots }) {
  if (type === "html") {
    const fh = await fs.open(absPath);
    try {
      const { buffer, bytesRead } = await fh.read(Buffer.alloc(512 * 1024), 0, 512 * 1024, 0);
      if (isSavedWebPage(buffer.toString("utf8", 0, bytesRead))) return "saved web page";
    } finally {
      await fh.close();
    }
  }
  if (!inRepo) {
    const dir = await projectCopyDir(absPath, roots);
    if (dir) return `in a project copy outside git (${dir})`;
  }
  return null;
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
