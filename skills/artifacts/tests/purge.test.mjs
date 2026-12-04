// forget and expire against an in-memory versioned S3.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readIndex, updateIndex } from "../lib/index-store.mjs";
import { expire, forget, listVersions } from "../lib/purge.mjs";

const DAY = 86400e3;

/** Versioned objects with conditional writes; lists two versions a page so paging is exercised. */
function fakeS3() {
  const versions = []; // {Key, VersionId, LastModified, body, etag}, oldest first
  let n = 0;
  let clock = Date.parse("2026-12-01T00:00:00Z");
  const err = (name, status) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });
  const latest = (Key) => versions.findLast((v) => v.Key === Key);
  return {
    versions,
    at(ms) { clock = ms; },
    async send(cmd) {
      const i = cmd.input;
      switch (cmd.constructor.name) {
        case "GetObjectCommand": {
          const o = latest(i.Key);
          if (!o) throw err("NoSuchKey", 404);
          if (i.IfNoneMatch === o.etag) throw err("Unknown", 304);
          return { ETag: o.etag, Body: { transformToString: async () => o.body } };
        }
        case "PutObjectCommand": {
          const cur = latest(i.Key);
          if (i.IfNoneMatch === "*" && cur) throw err("PreconditionFailed", 412);
          if (i.IfMatch && cur?.etag !== i.IfMatch) throw err("PreconditionFailed", 412);
          const v = { Key: i.Key, VersionId: `v${++n}`, LastModified: new Date(clock), body: typeof i.Body === "string" ? i.Body : "", etag: `"${n}"` };
          versions.push(v);
          return { ETag: v.etag, VersionId: v.VersionId };
        }
        case "ListObjectVersionsCommand": {
          const all = versions.filter((v) => v.Key.startsWith(i.Prefix)).reverse(); // newest first, as S3
          const start = i.KeyMarker ? all.findIndex((v) => v.Key === i.KeyMarker && v.VersionId === i.VersionIdMarker) + 1 : 0;
          const page = all.slice(start, start + 2);
          const more = start + 2 < all.length;
          return {
            Versions: page, IsTruncated: more,
            NextKeyMarker: more ? page.at(-1).Key : undefined, NextVersionIdMarker: more ? page.at(-1).VersionId : undefined,
          };
        }
        case "DeleteObjectsCommand": {
          for (const o of i.Delete.Objects) {
            const at = versions.findIndex((v) => v.Key === o.Key && v.VersionId === o.VersionId);
            if (at >= 0) versions.splice(at, 1);
          }
          return {};
        }
        default:
          throw new Error(`unexpected ${cmd.constructor.name}`);
      }
    },
  };
}

/** Archive a file version the way the pipeline does: the object, then its entry. */
async function archive(s3, machine, p) {
  const key = `files/${machine}${p}`;
  const { VersionId } = await s3.send(new (class PutObjectCommand { constructor(input) { this.input = input; } })({ Key: key, Body: "x" }));
  await updateIndex(s3, "b", machine, (doc) => {
    const e = doc.items[p] ?? {};
    Object.assign(e, { key, path: p, versionId: VersionId, versions: (e.versions ?? 0) + 1 });
    doc.items[p] = e;
  });
}

const fileVersions = (s3, key) => s3.versions.filter((v) => v.Key === key).map((v) => v.VersionId);

test("listVersions follows every page", async () => {
  const s3 = fakeS3();
  for (let i = 0; i < 5; i++) await archive(s3, "m", `/tmp/f${i}.md`);
  const vs = await listVersions(s3, "b", "files/m/");
  assert.equal(vs.length, 5);
});

test("forget removes the entry and every version, records the path, and leaves look-alike keys", async () => {
  const s3 = fakeS3();
  await archive(s3, "m", "/tmp/d.pdf");
  await s3.send(new (class PutObjectCommand { constructor(input) { this.input = input; } })({ Key: "previews/m/tmp/d.pdf.jpg", Body: "jpg" }));
  assert.equal((await forget({ s3, bucket: "b", machine: "m" }, ["/tmp/d.pdf"])).deleted, 2); // the file and its cover
  await archive(s3, "m", "/tmp/a.md");
  await archive(s3, "m", "/tmp/a.md");
  await archive(s3, "m", "/tmp/a.md.bak");
  const r = await forget({ s3, bucket: "b", machine: "m" }, ["/tmp/a.md", "/tmp/never-archived.png"]);
  assert.equal(r.removed, 1);
  assert.equal(r.deleted, 2);
  assert.deepEqual(fileVersions(s3, "files/m/tmp/a.md"), []);
  assert.equal(fileVersions(s3, "files/m/tmp/a.md.bak").length, 1);
  const { doc } = await readIndex(s3, "b", "m");
  assert.equal(doc.items["/tmp/a.md"], undefined);
  assert.ok(doc.items["/tmp/a.md.bak"]);
  assert.deepEqual(Object.keys(doc.forgotten).sort(), ["/tmp/a.md", "/tmp/d.pdf", "/tmp/never-archived.png"]);
});

test("expire deletes versions past the retention, keeps newer ones, and only on this machine", async () => {
  const s3 = fakeS3();
  const t0 = Date.parse("2026-12-01T00:00:00Z");
  s3.at(t0);
  await archive(s3, "m", "/tmp/old.md");
  await archive(s3, "m", "/tmp/both.md");
  await archive(s3, "other", "/tmp/old.md");
  s3.at(t0 + 20 * DAY);
  await archive(s3, "m", "/tmp/both.md");

  // day 59: nothing is old enough
  assert.deepEqual(await expire({ s3, bucket: "b", machine: "m" }, { now: t0 + 59 * DAY }), { removed: 0, deleted: 0 });

  // day 61: old.md goes, both.md loses its first version, the other machine keeps everything
  const r = await expire({ s3, bucket: "b", machine: "m" }, { now: t0 + 61 * DAY });
  assert.equal(r.removed, 1);
  assert.equal(r.deleted, 2);
  const { doc } = await readIndex(s3, "b", "m");
  assert.equal(doc.items["/tmp/old.md"], undefined);
  assert.equal(doc.items["/tmp/both.md"].versions, 1);
  assert.equal(fileVersions(s3, "files/m/tmp/both.md").length, 1);
  assert.equal(fileVersions(s3, "files/other/tmp/old.md").length, 1);
  assert.equal(doc.forgotten, undefined, "expired files may come back once they change and are told again");

  // day 81: the rest goes too
  const r2 = await expire({ s3, bucket: "b", machine: "m" }, { now: t0 + 81 * DAY });
  assert.equal(r2.removed, 1);
  assert.deepEqual(Object.keys((await readIndex(s3, "b", "m")).doc.items), []);
});

test("expire keeps an entry whose new version was uploaded after the listing", async () => {
  const s3 = fakeS3();
  const t0 = Date.parse("2026-12-01T00:00:00Z");
  s3.at(t0);
  await archive(s3, "m", "/tmp/a.md");
  // the pipeline uploads a new version between expire's listing and its index write
  const real = s3.send.bind(s3);
  let raced = false;
  s3.send = async (cmd) => {
    if (!raced && cmd.constructor.name === "GetObjectCommand") {
      raced = true;
      s3.at(t0 + 61 * DAY);
      await archive(s3, "m", "/tmp/a.md");
    }
    return real(cmd);
  };
  const r = await expire({ s3, bucket: "b", machine: "m" }, { now: t0 + 61 * DAY });
  assert.equal(r.removed, 0);
  const { doc } = await readIndex(s3, "b", "m");
  assert.equal(doc.items["/tmp/a.md"].versions, 1);
  assert.deepEqual(fileVersions(s3, "files/m/tmp/a.md"), [doc.items["/tmp/a.md"].versionId]);
});

test("expire keeps the current version of a file a page that stays shows", async () => {
  const s3 = fakeS3();
  const t0 = Date.parse("2026-12-01T00:00:00Z");
  s3.at(t0);
  await archive(s3, "m", "/tmp/r/index.html");
  await archive(s3, "m", "/tmp/r/img/a.png");
  await archive(s3, "m", "/tmp/r/img/a.png"); // an older version of the screenshot still goes
  await archive(s3, "m", "/tmp/old/index.html");
  await archive(s3, "m", "/tmp/old/b.png");
  await archive(s3, "m", "/tmp/r/plan.docx");
  await updateIndex(s3, "b", "m", (doc) => { doc.items["/tmp/r/plan.docx"].preview = "previews/m/tmp/r/plan.docx.pdf"; });
  await s3.send(new (class PutObjectCommand { constructor(input) { this.input = input; } })({ Key: "previews/m/tmp/r/plan.docx.pdf", Body: "pdf" }));
  await updateIndex(s3, "b", "m", (doc) => { doc.items["/tmp/r/plan.docx"].cover = "previews/m/tmp/r/plan.docx.jpg"; });
  await s3.send(new (class PutObjectCommand { constructor(input) { this.input = input; } })({ Key: "previews/m/tmp/r/plan.docx.jpg", Body: "jpg" }));
  s3.at(t0 + 20 * DAY);
  await archive(s3, "m", "/tmp/r/index.html");
  const shows = async (p) => ({ "/tmp/r/index.html": ["/tmp/r/img/a.png", "/tmp/r/plan.docx"], "/tmp/old/index.html": ["/tmp/old/b.png"] })[p] ?? [];
  const r = await expire({ s3, bucket: "b", machine: "m" }, { now: t0 + 61 * DAY, shows });
  const { doc } = await readIndex(s3, "b", "m");
  assert.deepEqual(Object.keys(doc.items).sort(), ["/tmp/r/img/a.png", "/tmp/r/index.html", "/tmp/r/plan.docx"]);
  assert.equal(fileVersions(s3, "previews/m/tmp/r/plan.docx.pdf").length, 1);
  assert.equal(fileVersions(s3, "previews/m/tmp/r/plan.docx.jpg").length, 1);
  assert.equal(doc.items["/tmp/r/img/a.png"].versions, 1);
  assert.deepEqual(fileVersions(s3, "files/m/tmp/r/img/a.png"), [doc.items["/tmp/r/img/a.png"].versionId]);
  assert.equal(r.removed, 2); // the old page and the picture only it showed
});

test("readIndex with ifNoneMatch returns null when unchanged", async () => {
  const s3 = fakeS3();
  const { etag } = await updateIndex(s3, "b", "m", () => {});
  assert.equal(await readIndex(s3, "b", "m", { ifNoneMatch: etag }), null);
  await updateIndex(s3, "b", "m", (doc) => { doc.items["/x"] = {}; });
  assert.ok((await readIndex(s3, "b", "m", { ifNoneMatch: etag })).doc.items["/x"]);
});
