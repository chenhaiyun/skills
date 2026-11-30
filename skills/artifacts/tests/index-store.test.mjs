import assert from "node:assert/strict";
import { test } from "node:test";
import { readAllIndexes, updateIndex } from "../lib/index-store.mjs";

/** An in-memory S3 with ETags and conditional PutObject, enough for the index store. */
function fakeS3({ delayMs = 0 } = {}) {
  const objects = new Map();
  let n = 0;
  const sleep = () => new Promise((r) => setTimeout(r, Math.random() * delayMs));
  const err = (name, status) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });
  return {
    objects,
    async send(cmd) {
      const { Key, Body, IfMatch, IfNoneMatch, Prefix } = cmd.input;
      await sleep();
      switch (cmd.constructor.name) {
        case "GetObjectCommand": {
          const o = objects.get(Key);
          if (!o) throw err("NoSuchKey", 404);
          return { ETag: o.etag, Body: { transformToString: async () => o.body } };
        }
        case "PutObjectCommand": {
          const cur = objects.get(Key);
          if (IfNoneMatch === "*" && cur) throw err("PreconditionFailed", 412);
          if (IfMatch && cur?.etag !== IfMatch) throw err("PreconditionFailed", 412);
          objects.set(Key, { body: Body, etag: `"${++n}"` });
          return {};
        }
        case "ListObjectsV2Command":
          return { Contents: [...objects.keys()].filter((k) => k.startsWith(Prefix)).map((Key) => ({ Key })) };
        default:
          throw new Error(`unexpected ${cmd.constructor.name}`);
      }
    },
  };
}

test("concurrent writers on one machine lose no entries", async () => {
  const s3 = fakeS3({ delayMs: 5 });
  await Promise.all(Array.from({ length: 8 }, (_, i) =>
    updateIndex(s3, "b", "m1", (doc) => { doc.items[`/f${i}`] = { name: `f${i}` }; })));
  const doc = JSON.parse(s3.objects.get("index/m1.json").body);
  assert.equal(Object.keys(doc.items).length, 8);
  assert.equal(doc.machine, "m1");
});

test("machines write separate indexes and readAllIndexes returns both", async () => {
  const s3 = fakeS3({ delayMs: 2 });
  await Promise.all([
    updateIndex(s3, "b", "a", (doc) => { doc.items["/x"] = { name: "x" }; }),
    updateIndex(s3, "b", "b", (doc) => { doc.items["/y"] = { name: "y" }; }),
  ]);
  const docs = await readAllIndexes(s3, "b");
  assert.deepEqual(docs.map((d) => d.machine).sort(), ["a", "b"]);
});

test("non-conflict errors propagate", async () => {
  const s3 = { send: async () => { throw Object.assign(new Error("denied"), { name: "AccessDenied", $metadata: { httpStatusCode: 403 } }); } };
  await assert.rejects(updateIndex(s3, "b", "m", () => {}), /denied/);
});
