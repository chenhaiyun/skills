// Deleting from the archive: `artifacts forget` and the expiry of old versions. Both delete object
// versions by id, so no delete marker is left behind, and touch only this machine's prefixes and index.
import { DeleteObjectsCommand, ListObjectVersionsCommand } from "@aws-sdk/client-s3";
import { readIndex, updateIndex } from "./index-store.mjs";
import { coverKey, fileKey, previewKey } from "./rules.mjs";

/** Every version is deleted this many days after it was archived. */
export const KEEP_DAYS = 60;

/** Every version and delete marker whose key starts with prefix: [{Key, VersionId, LastModified, marker}]. */
export async function listVersions(s3, bucket, prefix) {
  const out = [];
  let KeyMarker;
  let VersionIdMarker;
  do {
    const r = await s3.send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: prefix, KeyMarker, VersionIdMarker }));
    for (const v of r.Versions ?? []) out.push({ Key: v.Key, VersionId: v.VersionId, LastModified: v.LastModified, marker: false });
    for (const v of r.DeleteMarkers ?? []) out.push({ Key: v.Key, VersionId: v.VersionId, LastModified: v.LastModified, marker: true });
    KeyMarker = r.IsTruncated ? r.NextKeyMarker : undefined;
    VersionIdMarker = r.IsTruncated ? r.NextVersionIdMarker : undefined;
  } while (KeyMarker);
  return out;
}

/** Delete these versions for good, 1,000 per request. Any version S3 refuses to delete is an error. */
export async function deleteVersions(s3, bucket, versions) {
  for (let i = 0; i < versions.length; i += 1000) {
    const batch = versions.slice(i, i + 1000).map(({ Key, VersionId }) => ({ Key, VersionId }));
    const r = await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch, Quiet: true } }));
    if (r.Errors?.length) {
      const e = r.Errors[0];
      throw new Error(`could not delete ${r.Errors.length} version(s), first ${e.Key}: ${e.Code} ${e.Message}`);
    }
  }
}

/**
 * Remove absPaths from the archive (every version, the PDF preview and cover, the index entry) and record them
 * in the index's `forgotten`, so the watcher and backfill skip them from now on.
 * The index goes first: if the deletes then fail, nothing points at a missing object.
 * Returns {doc, etag, removed, deleted}: entries removed, versions deleted.
 */
export async function forget({ s3, bucket, machine }, absPaths) {
  const now = new Date().toISOString();
  let removed = 0;
  const written = await updateIndex(s3, bucket, machine, (doc) => {
    removed = 0;
    doc.forgotten ??= {};
    for (const p of absPaths) {
      if (doc.items[p]) removed++;
      delete doc.items[p];
      doc.forgotten[p] = now;
    }
  });
  const versions = [];
  for (const p of absPaths) {
    for (const key of [fileKey(machine, p), previewKey(machine, p), coverKey(machine, p)]) {
      // the prefix also matches longer keys (a.md.bak), so keep the exact key only
      versions.push(...(await listVersions(s3, bucket, key)).filter((v) => v.Key === key));
    }
  }
  await deleteVersions(s3, bucket, versions);
  return { ...written, removed, deleted: versions.length };
}

/**
 * Delete every version of this machine's files and previews archived more than keepDays ago. An entry
 * whose current version goes is removed from the index; one that keeps newer versions gets its count.
 * Except: a file a page that stays shows keeps its current version, or the page would lose it (a
 * report changed last week whose screenshots haven't changed since two months). shows(absPath) gives
 * the files a page shows.
 * The index goes first, so a failed delete leaves old versions the next run finds again.
 * Returns {doc, etag, removed, deleted}, or {removed: 0, deleted: 0} when nothing is old enough.
 */
export async function expire({ s3, bucket, machine }, { now = Date.now(), keepDays = KEEP_DAYS, shows = async () => [] } = {}) {
  const cutoff = now - keepDays * 86400e3;
  const all = [
    ...(await listVersions(s3, bucket, `files/${machine}/`)),
    ...(await listVersions(s3, bucket, `previews/${machine}/`)),
  ];
  const id = (key, versionId) => `${key}\0${versionId}`;
  let old = all.filter((v) => v.LastModified.getTime() < cutoff);
  if (!old.length) return { removed: 0, deleted: 0 };
  const gone = new Set(old.map((v) => id(v.Key, v.VersionId)));
  const { doc: current } = await readIndex(s3, bucket, machine);
  const cur = (e) => id(e.key, e.versionId);
  const pages = Object.values(current.items).filter((e) => !gone.has(cur(e)));
  while (pages.length) {
    for (const p of await shows(pages.pop().path)) {
      const e = current.items[p];
      if (!e || !gone.delete(cur(e))) continue;
      pages.push(e); // kept now, and what it shows in turn
      // an office file a page embeds keeps its PDF preview too, and a pdf or office file its cover
      for (const key of [e.preview, e.cover]) {
        const v = key && all.filter((x) => x.Key === key && !x.marker).sort((a, b) => b.LastModified - a.LastModified)[0];
        if (v) gone.delete(id(v.Key, v.VersionId));
      }
    }
  }
  old = old.filter((v) => gone.has(id(v.Key, v.VersionId)));
  if (!old.length) return { removed: 0, deleted: 0 };
  const listed = new Set(all.map((v) => id(v.Key, v.VersionId)));
  const left = {}; // key -> versions that stay
  for (const v of all) if (!v.marker && !gone.has(id(v.Key, v.VersionId))) left[v.Key] = (left[v.Key] ?? 0) + 1;
  const thinned = new Set(old.filter((v) => !v.marker).map((v) => v.Key));
  let removed = 0;
  const written = await updateIndex(s3, bucket, machine, (doc) => {
    removed = 0;
    for (const [p, e] of Object.entries(doc.items)) {
      if (gone.has(id(e.key, e.versionId))) {
        delete doc.items[p];
        removed++;
      } else if (thinned.has(e.key)) {
        // a version uploaded after the listing isn't in `left` yet
        e.versions = (left[e.key] ?? 0) + (listed.has(id(e.key, e.versionId)) ? 0 : 1);
      }
    }
  });
  await deleteVersions(s3, bucket, old);
  return { ...written, removed, deleted: old.length };
}
