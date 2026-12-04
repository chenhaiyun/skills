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
  "node_modules", "__pycache__", "venv", "dist", "build", "coverage", "target",
  "site-packages", "playwright-report", "test-results",
  "frames", // video renders write one image per frame here: thousands of files, none an artifact on its own
]);

/** {ext, type} for an artifact file name, or null. */
export function classify(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const type = TYPES[ext];
  return type ? { ext, type } : null;
}

// Claude Code's scratch directory, /tmp/claude-<uid>: its bundled skills and task output, nothing an agent made.
// Our own uid only, so an eval's "claude-4" output folder still counts.
const CLAUDE_TMP = `claude-${process.getuid?.() ?? ""}`;

// Test and build scratch that fills /tmp with directories but holds no artifact: pytest's base temp dir
// (/tmp/pytest-of-<user>) and assets a CDK synth stages (asset.<sha256>). On 2026-12-04 these were 190k of
// a dev box's 224k watched directories, and the watcher ran out of inotify watches.
const SCRATCH_DIR = /^(?:pytest-of-.+|asset\.[0-9a-f]{64})$/;

export function isIgnoredDirName(name) {
  return name.startsWith(".") || IGNORED_DIRS.has(name) || name === CLAUDE_TMP || SCRATCH_DIR.test(name);
}

/**
 * Whether absPath is one walk(root) could yield: under a root, within its depth, with no ignored directory
 * between. The watcher only sees such files; a page can refer to any file, `.ref/` and `../../` included.
 */
export function inRoots(absPath, roots) {
  return roots.some((r) => {
    const rel = path.relative(r.path, absPath);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return false;
    const dirs = rel.split(path.sep).slice(0, -1);
    return (r.depth === undefined || dirs.length <= r.depth) && !dirs.some(isIgnoredDirName);
  });
}

// A directory holding one of these, outside any git repository, is a copied or unpacked source tree
// (a repo extracted into /tmp, say). Its hundreds of docs and images are inputs, not something an agent made.
// SKILL.md marks a skill folder copied out to review or test it, logos and example decks included.
export const PROJECT_MANIFESTS = ["package.json", "pyproject.toml", "setup.py", "go.mod", "Cargo.toml", "pom.xml", "SKILL.md"];

// A web page saved from a site: it names its address on the web (canonical link or og:url), and loads
// styles, scripts or images from the site's root ("/_next/static/…"). Those were never downloaded, so it
// can't be shown as it looked. Comments and inline script bodies don't count: a starter template can carry
// a commented-out canonical link.
const ATTR = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
const LOADING_RELS = /\b(?:stylesheet|preload|modulepreload)\b/i;
const WEB_URL = /^https?:\/\//i;
const fromRoot = (url) => typeof url === "string" && url.startsWith("/") && !url.startsWith("//");

function attrs(tag) {
  const a = {};
  for (const m of tag.matchAll(ATTR)) a[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
  return a;
}

// Longer than this is no real <link>/<meta>/<script>/<img> tag; skipping it keeps attrs() cheap.
const MAX_TAG = 4096;

/**
 * Whether html text is a page saved from a website (see above). One indexOf scan over the text: archived
 * files are untrusted, and a regex over unclosed comments or tags would take quadratic time.
 */
export function isSavedWebPage(html) {
  const lower = html.replace(/[A-Z]+/g, (s) => s.toLowerCase()); // ASCII only, so offsets match html
  let address = false;
  let rooted = false;
  for (let i = lower.indexOf("<"); i !== -1 && !(address && rooted); i = lower.indexOf("<", i + 1)) {
    if (lower.startsWith("<!--", i)) {
      const close = lower.indexOf("-->", i + 4);
      if (close === -1) break;
      i = close + 2;
      continue;
    }
    const m = /^<(link|meta|script|img)\b/.exec(lower.slice(i, i + 8));
    if (!m) continue;
    const end = lower.indexOf(">", i);
    if (end === -1) break;
    if (end - i <= MAX_TAG) {
      const a = attrs(html.slice(i, end + 1));
      const n = m[1];
      if (n === "link" && /\bcanonical\b/i.test(a.rel ?? "") && WEB_URL.test(a.href ?? "")) address = true;
      if (n === "meta" && (a.property ?? "").toLowerCase() === "og:url" && WEB_URL.test(a.content ?? "")) address = true;
      if ((n === "script" || n === "img") && fromRoot(a.src)) rooted = true;
      if (n === "link" && LOADING_RELS.test(a.rel ?? "") && fromRoot(a.href)) rooted = true;
    }
    i = end;
    if (m[1] === "script") {
      // tags written inside an inline script's code don't count
      const close = lower.indexOf("</script", end);
      if (close === -1) break;
      i = close;
    }
  }
  return address && rooted;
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
    let fh;
    try {
      fh = await fs.open(absPath);
    } catch (e) {
      // Gone, or another user's file in /tmp: the pipeline's own checks decide what to do with it.
      if (["ENOENT", "EACCES", "EPERM", "EISDIR"].includes(e.code)) return null;
      throw e;
    }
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

const startsWith = (b, at, sig) => b.length >= at + sig.length && sig.split("").every((c, i) => b[at + i] === c.charCodeAt(0));

/**
 * What a file really holds, from its first bytes (1 KB is enough): pdf, zip (pptx, docx, xlsx), png, jpeg,
 * gif, webp, isobmff (mp4, mov), ebml (webm), or null. The extension can lie: a test fills big.pptx with
 * zeros, a tool saves a PNG as .jpg.
 */
export function sniff(head) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head);
  if (Buffer.from(b.buffer, b.byteOffset, Math.min(b.length, 1024)).includes("%PDF-")) return "pdf"; // may follow junk, within 1 KB
  if (startsWith(b, 0, "PK\x03\x04")) return "zip";
  if (startsWith(b, 0, "\x89PNG\r\n\x1a\n") && startsWith(b, 12, "IHDR")) return "png"; // the signature alone is a stub
  if (startsWith(b, 0, "\xff\xd8\xff")) return "jpeg";
  if (startsWith(b, 0, "GIF87a") || startsWith(b, 0, "GIF89a")) return "gif";
  if (startsWith(b, 0, "RIFF") && startsWith(b, 8, "WEBP")) return "webp";
  // mp4 and newer mov start with ftyp; older QuickTime files with another top-level atom
  if (["ftyp", "moov", "mdat", "wide", "free", "skip", "pnot", "PICT", "uuid"].some((a) => startsWith(b, 4, a))) return "isobmff";
  if (startsWith(b, 0, "\x1a\x45\xdf\xa3")) return "ebml";
  return null;
}

// Credentials with a recognisable shape. A file holding one is kept out of the archive (S3, the model that
// describes it, the search page): an agent may name a file it wrote a key into, or a config it printed.
// AWS's two documented placeholders don't count, and a PEM header counts when key material follows it,
// after any RFC 1421 header lines (Proc-Type, DEK-Info), blank lines or markup.
const SECRETS = [
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ["AWS secret key", /aws_secret_access_key\s*[=:]\s*["']?[A-Za-z0-9/+=]{40}\b/gi],
  ["private key", /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----(?:\s|[A-Za-z-]{1,40}:[^\n]{0,200}\n|<[^<>\n]{0,200}>){0,20}[A-Za-z0-9+/=]{40}/g],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,})\b/g],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ["Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ["OpenAI API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}/g],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/g],
];
const SECRET_SCAN_EXTS = new Set(["md", "markdown", "html", "htm", "svg"]);
const CHUNK = 1024 * 1024;
const OVERLAP = 512; // longer than any pattern above, so a key across two chunks is still seen

const DOC_PLACEHOLDERS = ["AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"];
const secretIn = (text) =>
  SECRETS.find(([, re]) => [...text.matchAll(re)].some((m) => !DOC_PLACEHOLDERS.some((d) => m[0].includes(d))))?.[0] ?? null;

/** The kind of credential a text artifact holds ("AWS access key", ...), or null. Binary types aren't read. */
export async function holdsSecret(absPath, ext) {
  if (!SECRET_SCAN_EXTS.has(ext)) return null;
  let fh;
  try {
    fh = await fs.open(absPath);
  } catch (e) {
    if (["ENOENT", "EACCES", "EPERM", "EISDIR"].includes(e.code)) return null; // the pipeline's own checks decide
    throw e;
  }
  try {
    const buf = Buffer.alloc(CHUNK);
    let tail = "";
    for (let pos = 0; ; ) { // the whole file, a chunk at a time; latin1 keeps byte boundaries safe for ASCII patterns
      const { bytesRead } = await fh.read(buf, 0, CHUNK, pos);
      if (!bytesRead) return null;
      const text = tail + buf.toString("latin1", 0, bytesRead);
      const found = secretIn(text);
      if (found) return found;
      tail = text.slice(-OVERLAP);
      pos += bytesRead;
    }
  } finally {
    await fh.close();
  }
}

// What sniff() must find for each type; md, html and svg are text and aren't checked.
const REAL = { pdf: ["pdf"], office: ["zip"], image: ["png", "jpeg", "gif", "webp"], video: ["isobmff", "ebml"] };

/** Why a file isn't the kind of file its extension says (a stand-in full of zeros, say), or null. */
export async function notWhatItSays(absPath, { type, ext }) {
  if (!REAL[type] || ext === "svg") return null;
  let fh;
  try {
    fh = await fs.open(absPath);
  } catch (e) {
    if (["ENOENT", "EACCES", "EPERM", "EISDIR"].includes(e.code)) return null; // the pipeline's own checks decide
    throw e;
  }
  try {
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(1024), 0, 1024, 0);
    return REAL[type].includes(sniff(buffer.subarray(0, bytesRead))) ? null : `not a real ${ext} file`;
  } finally {
    await fh.close();
  }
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

/** The list card's picture of a pdf or office file: its first page as a JPEG, next to the PDF preview. */
export function coverKey(machine, absPath) {
  return `previews/${machine}${absPath}.jpg`;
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
