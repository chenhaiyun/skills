// Per-machine index at index/<machine>.json. Several local processes (watcher, note, backfill) may
// write it at once, so every write is conditional on the ETag that was read (S3 conditional writes).
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { indexKey } from "./rules.mjs";

const RETRIES = 10;

function emptyIndex(machine) {
  return { machine, updated: null, items: {} };
}

/**
 * {doc, etag}; etag is null when the index does not exist yet. With ifNoneMatch (an ETag read
 * before), null when the index has not changed since: S3 answers 304 without the body.
 */
export async function readIndex(s3, bucket, machine, { ifNoneMatch } = {}) {
  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: indexKey(machine), ...(ifNoneMatch ? { IfNoneMatch: ifNoneMatch } : {}) }));
    return { doc: JSON.parse(await r.Body.transformToString()), etag: r.ETag };
  } catch (e) {
    if (e.name === "NoSuchKey") return { doc: emptyIndex(machine), etag: null };
    if (ifNoneMatch && e.$metadata?.httpStatusCode === 304) return null;
    throw e;
  }
}

function isConflict(e) {
  const status = e.$metadata?.httpStatusCode;
  return status === 412 || status === 409 || e.name === "PreconditionFailed" || e.name === "ConditionalRequestConflict";
}

/**
 * Read-modify-write the machine's index. mutate(doc) changes doc in place; it may run more than
 * once when another process wrote in between. When it returns false nothing is written.
 * Returns {doc, etag} as written (or as read, when mutate returned false).
 */
export async function updateIndex(s3, bucket, machine, mutate) {
  for (let attempt = 0; attempt < RETRIES; attempt++) {
    const { doc, etag } = await readIndex(s3, bucket, machine);
    if ((await mutate(doc)) === false) return { doc, etag };
    doc.updated = new Date().toISOString();
    try {
      const r = await s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: indexKey(machine),
        Body: JSON.stringify(doc),
        ContentType: "application/json",
        ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
      }));
      return { doc, etag: r.ETag };
    } catch (e) {
      if (!isConflict(e)) throw e;
      await new Promise((r) => setTimeout(r, 100 + Math.random() * 400 * (attempt + 1)));
    }
  }
  throw new Error(`index/${machine}.json: gave up after ${RETRIES} conflicting writes`);
}

/** Every machine's index document. */
export async function readAllIndexes(s3, bucket) {
  const docs = [];
  let token;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: "index/", ContinuationToken: token }));
    for (const o of page.Contents ?? []) {
      if (!o.Key.endsWith(".json")) continue;
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: o.Key }));
      docs.push(JSON.parse(await r.Body.transformToString()));
    }
    token = page.NextContinuationToken;
  } while (token);
  return docs;
}
