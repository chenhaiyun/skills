// S3 access for the Web Function: the `store` that app.mjs expects.
import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, ListObjectVersionsCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NotFound } from './app.mjs';

const missing = (err) => err?.$metadata?.httpStatusCode === 404 || err?.name === 'NoSuchKey' || err?.name === 'NoSuchVersion';

async function notFoundAware(fn) {
  try {
    return await fn();
  } catch (err) {
    if (missing(err)) throw new NotFound(err.message);
    // S3 answers a malformed versionId with 400 InvalidArgument; that version cannot exist either.
    if (err?.name === 'InvalidArgument' && /version/i.test(err.message)) throw new NotFound(err.message);
    throw err;
  }
}

export function createS3Store({ bucket, client = new S3Client({}) }) {
  // index key -> {etag, doc}; re-listed on every call, re-downloaded only when the ETag changes.
  const cache = new Map();

  async function indexes() {
    const listed = [];
    let token;
    do {
      const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: 'index/', ContinuationToken: token }));
      for (const o of page.Contents ?? []) if (o.Key.endsWith('.json')) listed.push(o);
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);

    const docs = await Promise.all(
      listed.map(async ({ Key, ETag }) => {
        const hit = cache.get(Key);
        if (hit?.etag === ETag) return hit.doc;
        const obj = await client.send(new GetObjectCommand({ Bucket: bucket, Key }));
        const text = await obj.Body.transformToString('utf8');
        let doc;
        try {
          doc = JSON.parse(text);
        } catch (err) {
          throw new Error(`s3://${bucket}/${Key} is not valid JSON: ${err.message}`);
        }
        cache.set(Key, { etag: obj.ETag ?? ETag, doc });
        return doc;
      }),
    );
    const live = new Set(listed.map((o) => o.Key));
    for (const k of cache.keys()) if (!live.has(k)) cache.delete(k);
    return docs;
  }

  async function versions(key) {
    const out = [];
    let KeyMarker;
    let VersionIdMarker;
    do {
      const page = await client.send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: key, KeyMarker, VersionIdMarker }));
      for (const v of page.Versions ?? []) {
        if (v.Key === key) out.push({ versionId: v.VersionId, lastModified: v.LastModified?.toISOString(), size: v.Size });
      }
      KeyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
      VersionIdMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
    } while (KeyMarker);
    return out.sort((a, b) => Date.parse(b.lastModified) - Date.parse(a.lastModified));
  }

  const versionArg = (v) => (v ? { VersionId: v } : {});

  return {
    indexes,
    versions,
    head: (key, v) =>
      notFoundAware(async () => {
        const r = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key, ...versionArg(v) }));
        return { size: r.ContentLength };
      }),
    get: (key, v) =>
      notFoundAware(async () => {
        const r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, ...versionArg(v) }));
        return { body: r.Body, size: r.ContentLength };
      }),
    presign: (key, v, contentType, expiresIn) =>
      getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentType: contentType, ...versionArg(v) }), { expiresIn }),
  };
}
