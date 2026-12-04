// One file through the pipeline: filter, upload, preview, cover, context, description, index entry.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { findContext } from "./context.mjs";
import { describe, excerpt } from "./describe.mjs";
import { gitInfo } from "./git.mjs";
import { hasPicture, officeToPdf, pdfCover } from "./media.mjs";
import { CONTENT_TYPES, MAX_SIZE, classify, coverKey, fileKey, holdsSecret, inRoots, notMadeHere, notWhatItSays, previewKey } from "./rules.mjs";
import { readIndex, updateIndex } from "./index-store.mjs";
import { deleteVersions, expire, forget } from "./purge.mjs";
import { PageRefs } from "./refs.mjs";
import { NOT_TOLD } from "./told.mjs";

/** What process() returns for a path `artifacts forget` removed. */
export const FORGOTTEN = "skip: forgotten";
/** Types whose list card shows the first page; an entry of one without a cover is redone by an upload. */
const COVERED = new Set(["pdf", "office"]);

/** What process() returns when an explicit upload of unchanged content redid the failed steps. */
export const REDONE = "redone";

/** The model's tags minus ones that only repeat a metadata field (project, extension, type). */
function topicTags(tags = [], fields) {
  const skip = new Set(fields.filter(Boolean).map((f) => f.toLowerCase()));
  return tags.filter((t) => !skip.has(String(t).toLowerCase()));
}

export async function sha256(file) {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest("hex");
}

// Up to this size a body is sent from memory. The SDK retries a request whose pooled socket the server
// had already closed ("socket hang up") only when it can resend the body, which a read stream can't.
const BUFFER_MAX = 16 * 1024 * 1024;

async function put(s3, bucket, key, file, size, contentType, sha) {
  const body = size <= BUFFER_MAX ? await fs.readFile(file) : createReadStream(file);
  const r = await s3.send(new PutObjectCommand({
    Bucket: bucket, Key: key, Body: body, ContentLength: Buffer.isBuffer(body) ? body.length : size,
    ContentType: contentType, Metadata: sha ? { sha256: sha } : undefined,
  }));
  return r.VersionId;
}

/**
 * The pipeline for one machine. `ctx`: {s3, bedrock, bucket, machine, model, region, roots, told, log};
 * `told` is a Told (told.mjs) whose window covers the files being processed.
 * Keeps a cached copy of this machine's index to decide quickly what is already archived.
 */
export class Pipeline {
  constructor(ctx) {
    this.ctx = ctx;
    this.index = null;
    this.etag = null;
    this.pages = new PageRefs(() => this.entries(), ctx.log);
  }

  /** Whether a new file may be archived: it was told to the user, or an archived page refers to it. */
  async isTold(absPath) {
    await this.ctx.told.refresh();
    return this.ctx.told.has(absPath) || this.pages.has(absPath);
  }

  async entries() {
    if (!this.index) await this.refresh();
    return this.index.items;
  }

  /** Paths `artifacts forget` removed: the watcher and backfill skip them. */
  async forgotten(absPath) {
    if (!this.index) await this.refresh();
    return Boolean(this.index.forgotten?.[absPath]);
  }

  /** Reread the index if another process changed it; a 304 costs no body. */
  async refresh() {
    const r = await readIndex(this.ctx.s3, this.ctx.bucket, this.ctx.machine, { ifNoneMatch: this.etag ?? undefined });
    if (r) this.#cache(r);
  }

  #cache({ doc, etag }) {
    this.index = doc;
    this.etag = etag;
  }

  /** Remove absPaths from the archive and skip them from now on (purge.forget). */
  async forget(absPaths) {
    const r = await forget(this.ctx, absPaths);
    this.#cache(r);
    return r;
  }

  /** Delete versions past the retention (purge.expire); files a kept page shows stay. */
  async expire(opts) {
    await this.refresh(); // what pages show is read through this cache: pages archived by the CLI too
    const r = await expire(this.ctx, { shows: (p) => this.pages.refsOf(p), ...opts });
    if (r.doc) this.#cache(r);
    return r;
  }

  /**
   * Archive absPath if it is a new or changed artifact. Returns "uploaded", REDONE or "skip: <reason>".
   * opts.sinceMs: ignore files modified before it (skipped when opts.force).
   * An explicit upload (opts.force) of an entry with errors, or without the cover its type gets, and
   * unchanged content uploads nothing and redoes the derived steps: the way to retry them once their
   * cause is fixed, or to give files archived before covers existed theirs.
   */
  async process(absPath, { sinceMs = 0, force = false } = {}) {
    const { s3, bucket, machine, log } = this.ctx;
    const kind = classify(absPath);
    if (!kind) return "skip: not an artifact type";
    // The directory rules, here too: files a page refers to come straight from the page, not from walk().
    if (!force && !inRoots(absPath, this.ctx.roots)) return "skip: outside the roots or in an ignored folder";
    if (!force && (await this.forgotten(absPath))) return FORGOTTEN;
    let st;
    try {
      st = await fs.lstat(absPath); // a symlink isn't followed: /tmp is shared with other users
    } catch (e) {
      if (e.code === "ENOENT") return "skip: gone";
      throw e;
    }
    if (!st.isFile()) return st.isSymbolicLink() ? "skip: symlink" : "skip: not a file";
    // Only our own files: in sticky /tmp nobody else can then swap or relink the path under us.
    if (process.getuid && st.uid !== process.getuid()) return "skip: owned by another user";
    if (st.size === 0 || st.size > MAX_SIZE) return `skip: size ${st.size}`;
    if (!force && st.mtimeMs < sinceMs) return "skip: older than since";
    const prev = (await this.entries())[absPath];
    const mtime = new Date(st.mtimeMs).toISOString();
    const redo = force && Boolean(prev?.errors?.length || (COVERED.has(prev?.type) && !prev.cover));
    if (!redo && prev && prev.size === st.size && prev.mtime === mtime) return "skip: unchanged";
    // A file already archived keeps getting its new versions; only a new one has to be told first.
    // Checked before git and the content rules: it is in memory, and most files on disk fail it.
    const isNew = !prev && !force;
    // A file a page shows has to sit at its own path, even when it repeats another file.
    const inPage = isNew && (await this.pages.has(absPath));
    if (isNew && !inPage && !(await this.isTold(absPath))) return NOT_TOLD;
    // `artifacts forget` may have run in another process since the index was cached. Checked again
    // before anything is written for this file; a 304 when nothing changed.
    if (!force) {
      await this.refresh();
      if (await this.forgotten(absPath)) return FORGOTTEN;
      // changed meanwhile (expired, or a newer version): decide again on the index as it is now
      if (this.index.items[absPath]?.versionId !== prev?.versionId) return this.process(absPath, { sinceMs, force });
    }

    const git = await gitInfo(absPath);
    if (git.tracked) return "skip: tracked by git";
    // An explicit upload (force) archives the file whatever it looks like.
    if (!force) {
      const why = await notMadeHere(absPath, kind.type, { inRepo: Boolean(git.repo), roots: this.ctx.roots });
      if (why) return `skip: ${why}`;
      const fake = await notWhatItSays(absPath, kind);
      if (fake) return `skip: ${fake}`;
      const secret = await holdsSecret(absPath, kind.ext);
      if (secret) return `skip: holds what looks like a credential (${secret}); \`artifacts upload\` it if it isn't one`;
      // Sound only isn't an artifact type. Without ffprobe the file is archived and the description
      // step, which needs it too, puts the error on the entry.
      if (kind.type === "video" && (await hasPicture(absPath).catch(() => true)) === false) return "skip: sound only, no picture";
    }
    const sha = await sha256(absPath);
    if (prev?.sha256 === sha) {
      await this.save(absPath, (e) => { e.mtime = mtime; });
      if (!redo) return "skip: same content";
      await this.#derive(absPath, kind, git, prev.versionId, { note: prev.note, keep: prev });
      return REDONE;
    }
    if (isNew && !inPage) {
      const twin = Object.values(await this.entries()).find((e) => e.sha256 === sha && e.path !== absPath);
      if (twin) return `skip: same content as ${twin.path}`;
    }

    const key = fileKey(machine, absPath);
    const versionId = await put(s3, bucket, key, absPath, st.size, CONTENT_TYPES[kind.ext], sha);
    // Record the new version right away; the description below can take minutes. Forgotten since the
    // check above (hashing a big file takes a while): drop the version just written instead.
    let forgottenMeanwhile = false;
    await this.save(absPath, (e, doc) => {
      forgottenMeanwhile = !force && Boolean(doc.forgotten?.[absPath]);
      if (forgottenMeanwhile) return false;
      if (force && doc.forgotten) delete doc.forgotten[absPath]; // an explicit upload takes it back
      Object.assign(e, {
        key, path: absPath, machine, name: path.basename(absPath), type: kind.type, ext: kind.ext,
        size: st.size, mtime, uploaded: new Date().toISOString(), sha256: sha, versionId,
        versions: (e.versions ?? 0) + 1, project: git.project, branch: git.branch, note: e.note ?? "",
      });
    }, { create: true });
    if (forgottenMeanwhile) {
      await deleteVersions(s3, bucket, [{ Key: key, VersionId: versionId }]);
      return FORGOTTEN;
    }
    log(`uploaded ${absPath}`);
    await this.#derive(absPath, kind, git, versionId, { note: prev?.note });
    return "uploaded";
  }

  /**
   * The preview, cover, context, description and excerpt of one archived version, written to its entry.
   * keep: the entry being redone; a step that fails again, or a context no longer in the session
   * logs (only the last day is read), leaves its earlier result in place.
   */
  async #derive(absPath, kind, git, versionId, { note = "", keep = null } = {}) {
    const { s3, bucket, machine, log } = this.ctx;
    const errors = [];
    let preview = keep?.preview ?? null;
    let previewPdf = null;
    let cover = keep?.cover ?? null;
    const written = []; // versions put here, taken back when the entry went meanwhile
    // A dot directory, so the watcher on /tmp ignores our own scratch files.
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-"));
    try {
      if (kind.type === "office") {
        try {
          previewPdf = await officeToPdf(absPath, tmp);
          const pst = await fs.stat(previewPdf);
          const key = previewKey(machine, absPath);
          written.push({ Key: key, VersionId: await put(s3, bucket, key, previewPdf, pst.size, "application/pdf") });
          preview = key;
        } catch (e) {
          errors.push(`preview: ${e.message}`);
        }
      }
      // An office file without a PDF preview has nothing to draw; its preview error says why.
      const pdf = kind.type === "pdf" ? absPath : previewPdf;
      if (pdf) {
        try {
          const jpg = await pdfCover(pdf, tmp);
          const key = coverKey(machine, absPath);
          written.push({ Key: key, VersionId: await put(s3, bucket, key, jpg, (await fs.stat(jpg)).size, "image/jpeg") });
          cover = key;
        } catch (e) {
          errors.push(`cover: ${e.message}`);
        }
      }
      let context = null;
      try {
        context = await findContext(absPath);
      } catch (e) {
        errors.push(`context: ${e.message}`);
      }
      if (!context && keep) context = { agent: keep.agent ?? null, session: keep.session ?? null, prompt: keep.prompt ?? null };
      let desc = keep ? { title: keep.title ?? null, description: keep.description ?? null, tags: keep.tags ?? [] } : { title: null, description: null, tags: [] };
      try {
        desc = await describe(
          { path: absPath, type: kind.type, ext: kind.ext, project: git.project, prompt: context?.prompt ?? null, note: note ?? "", previewPdf },
          { client: this.ctx.bedrock, model: this.ctx.model, region: this.ctx.region },
        );
      } catch (e) {
        errors.push(`describe: ${e.message}`);
      }
      let text = keep?.excerpt ?? null;
      try {
        text = await excerpt(absPath, kind.type);
      } catch (e) {
        errors.push(`excerpt: ${e.message}`);
      }
      for (const err of errors) log(`${absPath}: ${err}`);

      // Forgotten (or replaced) while the description was written: leave the entry alone, and take
      // back the preview, which `forget` may have listed before it was written.
      let kept = false;
      await this.save(absPath, (e) => {
        kept = e.versionId === versionId;
        if (!kept) return false;
        Object.assign(e, {
          agent: context?.agent ?? null, session: context?.session ?? null, prompt: context?.prompt ?? null,
          title: desc.title, description: desc.description, tags: topicTags(desc.tags, [git.project, kind.ext, kind.type]),
          excerpt: text, preview, cover, errors,
        });
      });
      if (!kept && written.length && !(await this.entries())[absPath]) await deleteVersions(s3, bucket, written);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  }

  /**
   * Change one entry in this machine's index. change(entry, doc) may return false to write nothing.
   * A missing entry is created only with create (a new version); otherwise nothing is written, so a
   * late write can't bring back an entry `forget` or the expiry removed.
   */
  async save(absPath, change, { create = false } = {}) {
    this.#cache(await updateIndex(this.ctx.s3, this.ctx.bucket, this.ctx.machine, async (doc) => {
      if (!doc.items[absPath] && !create) return false;
      const e = doc.items[absPath] ?? {};
      if ((await change(e, doc)) === false) return false;
      doc.items[absPath] = e;
    }));
  }
}
