// Files an archived html or md page shows by relative path (`<img src="img/a.png">`, `![](shots/b.png)`).
// The site serves a page at its own path, so they show up only if they are archived next to it. Plain links
// (`<a href>`, `[text](b.md)`) don't count: following them would pull in every doc a README points to.
import fs from "node:fs/promises";
import path from "node:path";
import { classify } from "./rules.mjs";

const PAGE_TYPES = new Set(["html", "md"]);
const READ_MAX = 10 * 1024 * 1024;
const ATTR = /\b(?:src|poster|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const SRCSET = /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;
const MD_IMAGE = /!\[[^\]]*\]\(\s*(?:<([^>]*)>|([^)\s]+))/g; // ![alt](ref)

const first = (m) => m.slice(1).find((g) => g !== undefined);

/** The relative refs a page's text loads, as written (no scheme, not rooted, not a bare #anchor). */
export function refsIn(text, type) {
  const out = [];
  for (const m of text.matchAll(ATTR)) out.push(first(m));
  for (const m of text.matchAll(SRCSET)) for (const c of first(m).split(",")) out.push(c.trim().split(/\s+/)[0]);
  for (const m of text.matchAll(CSS_URL)) out.push(first(m));
  if (type === "md") for (const m of text.matchAll(MD_IMAGE)) out.push(first(m));
  return out.map((r) => r?.replaceAll("&amp;", "&").trim()).filter((r) => r && !/^(?:[a-z][a-z0-9+.-]*:|[/#?])/i.test(r));
}

/** The archivable files absPage shows, as absolute paths. */
export function resolveRefs(absPage, text, type) {
  const dir = path.dirname(absPage);
  const out = new Set();
  for (const r of refsIn(text, type)) {
    let p = r.replace(/[?#].*$/, "");
    try {
      p = decodeURIComponent(p);
    } catch {
      continue;
    }
    if (p && classify(p)) out.add(path.resolve(dir, p));
  }
  return out;
}

/**
 * The files the archived pages show. `entries` returns this machine's index items; each page is read
 * from disk once per archived mtime. `add` counts a page that is about to be archived (backfill).
 */
export class PageRefs {
  constructor(entries) {
    this.entries = entries;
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
    for (const [page, type] of pages) {
      const mtime = items[page]?.mtime ?? "new";
      let c = this.cache.get(page);
      if (!c || c.mtime !== mtime) this.cache.set(page, (c = { mtime, refs: await readRefs(page, type) }));
      if (c.refs.has(absPath)) return true;
    }
    return false;
  }
}

async function readRefs(page, type) {
  try {
    const st = await fs.stat(page);
    if (st.size > READ_MAX) return new Set();
    return resolveRefs(page, await fs.readFile(page, "utf8"), type);
  } catch (e) {
    if (e.code === "ENOENT") return new Set(); // the page was deleted after it was archived
    throw e;
  }
}
