// Files an archived html or md page shows by relative path (`<img src="img/a.png">`, `![](shots/b.png)`).
// The site serves a page at its own path, so they show up only if they are archived next to it. Plain links
// (`<a href>`, `[text](b.md)`) don't count: following them would pull in every doc a README points to.
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { classify } from "./rules.mjs";

const PAGE_TYPES = new Set(["html", "md"]);
// Pages bigger than this are not read for refs. Every quantifier below is bounded, so a page full of
// unclosed `src="` or `![` costs at most READ_MAX x 1000 steps, not READ_MAX squared.
export const READ_MAX = 5 * 1024 * 1024;
const Q = (cls) => `${cls}{0,1000}`;
const VALUE = `\\s{0,100}=\\s{0,100}(?:"(${Q('[^"]')})"|'(${Q("[^']")})'|(${Q("[^\\s\"'>]")}))`;
const ATTR = new RegExp(`\\b(?:src|poster|data)${VALUE}`, "gi");
const SVG_IMAGE = new RegExp(`<image\\b${Q("[^<>]")}?\\bhref${VALUE}`, "gi"); // <image href> and xlink:href
const SRCSET = new RegExp(`\\bsrcset\\s{0,100}=\\s{0,100}(?:"(${Q('[^"]')})"|'(${Q("[^']")})')`, "gi");
const CSS_URL = new RegExp(`url\\(\\s{0,100}(?:"(${Q('[^"]')})"|'(${Q("[^']")})'|(${Q("[^()\\s\"']")}))\\s{0,100}\\)`, "gi");
const MD_IMAGE = new RegExp(`!\\[${Q("[^[\\]\\n]")}\\]\\(\\s{0,100}(?:<(${Q("[^>\\n]")})>|(${Q("[^)\\s]")}))`, "g"); // ![alt](ref)
const MD_REF_IMAGE = new RegExp(`!\\[(${Q("[^[\\]\\n]")})\\]\\[(${Q("[^\\]\\n]")})\\]`, "g"); // ![alt][id]
const MD_DEF = new RegExp(`^ {0,3}\\[(${Q("[^\\]\\n]")})\\]:[ \\t]*<?(${Q("[^\\s>]")})`, "gm"); // [id]: ref

const first = (m) => m.slice(1).find((g) => g !== undefined);

/** The relative refs a page's text loads, as written (no scheme, not rooted, not a bare #anchor). */
export function refsIn(text, type) {
  const out = [];
  for (const re of [ATTR, SVG_IMAGE, CSS_URL]) for (const m of text.matchAll(re)) out.push(first(m));
  for (const m of text.matchAll(SRCSET)) for (const c of first(m).split(",")) out.push(c.trim().split(/\s+/)[0]);
  if (type === "md") {
    for (const m of text.matchAll(MD_IMAGE)) out.push(first(m));
    const defs = new Map([...text.matchAll(MD_DEF)].map((m) => [m[1].trim().toLowerCase(), m[2]]));
    for (const m of text.matchAll(MD_REF_IMAGE)) out.push(defs.get((m[2] || m[1]).trim().toLowerCase()));
  }
  return out.map((r) => r?.replaceAll("&amp;", "&").trim()).filter((r) => r && !/^(?:[a-z][a-z0-9+.-]*:|[/#?])/i.test(r));
}

/**
 * The folder a page's refs must stay in: the first folder below a shared one (the filesystem root, home,
 * /tmp) on the way up from the page. A page in /tmp/proj/docs may show /tmp/proj/img/a.png;
 * `../../home/u/bank.pdf` from it is not the page's to show. A page directly in a shared folder
 * (/tmp/report.html, ~/a.html) gets none (null): everything around it is someone else's.
 */
export function pageScope(absPage, home = os.homedir()) {
  const shared = new Set([path.parse(absPage).root, home, os.tmpdir(), "/tmp"].map((p) => path.resolve(p)));
  let dir = path.dirname(absPage);
  if (shared.has(dir)) return null;
  while (!shared.has(path.dirname(dir)) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  return dir;
}

// A path with its symlinks resolved, or itself when it doesn't exist (then there's nothing to archive).
const real = (p) => {
  try {
    return fsSync.realpathSync(p);
  } catch {
    return p;
  }
};

/** The archivable files absPage shows, as absolute paths, inside pageScope(absPage). */
export function resolveRefs(absPage, text, type) {
  const dir = path.dirname(absPage);
  const scope = pageScope(absPage);
  const out = new Set();
  if (!scope) return out;
  const realScope = real(scope);
  for (const r of refsIn(text, type)) {
    let p = r.replace(/[?#].*$/, "");
    try {
      p = decodeURIComponent(p);
    } catch {
      continue;
    }
    const abs = p && path.resolve(dir, p);
    // checked on real paths too, so a symlink inside the folder can't point out of it
    if (abs && classify(abs) && abs.startsWith(scope + path.sep) && real(abs).startsWith(realScope + path.sep)) out.add(abs);
  }
  return out;
}

/**
 * The files the archived pages show. `entries` returns this machine's index items; each page is read
 * from disk once per archived mtime. `add` counts a page that is about to be archived (backfill).
 */
export class PageRefs {
  constructor(entries, log = () => {}) {
    this.entries = entries;
    this.log = log;
    this.cache = new Map(); // page path -> {mtime, refs}
    this.extra = new Map(); // page path -> type
  }

  add(absPage, type) {
    if (PAGE_TYPES.has(type)) this.extra.set(absPage, type);
  }

  async has(absPath) {
    const items = await this.entries();
    const pages = new Map(this.extra);
    for (const e of Object.values(items)) if (PAGE_TYPES.has(e.type)) pages.set(e.path, e.type);
    for (const [page, type] of pages) if ((await this.#refs(page, type, items)).has(absPath)) return true;
    return false;
  }

  /** The files an archived page shows. */
  async refsOf(absPage) {
    const items = await this.entries();
    const type = items[absPage]?.type;
    return PAGE_TYPES.has(type) ? this.#refs(absPage, type, items) : new Set();
  }

  // Read once per archived mtime. A page that can't be read shows nothing: logged once, and it doesn't
  // stop the files of every other page.
  async #refs(page, type, items) {
    const mtime = items[page]?.mtime ?? "new";
    let c = this.cache.get(page);
    if (c?.mtime === mtime) return c.refs;
    let refs = new Set();
    try {
      const st = await fs.stat(page);
      if (st.size > READ_MAX) this.log(`${page}: over ${READ_MAX} bytes, the files it shows aren't let in`);
      else refs = resolveRefs(page, await fs.readFile(page, "utf8"), type);
    } catch (e) {
      if (e.code !== "ENOENT") this.log(`reading ${page} for the files it shows: ${e.message}`); // ENOENT: deleted since
    }
    this.cache.set(page, (c = { mtime, refs }));
    return refs;
  }
}
