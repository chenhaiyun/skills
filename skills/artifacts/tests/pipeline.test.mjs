// Pipeline.process decisions against an in-memory S3: the told rule and the same-content rule.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Pipeline } from "../lib/pipeline.mjs";
import { NOT_TOLD } from "../lib/told.mjs";

function fakeS3() {
  const objects = new Map();
  let n = 0;
  return {
    async send(cmd) {
      const { Key, Body } = cmd.input;
      if (cmd.constructor.name === "GetObjectCommand") {
        const o = objects.get(Key);
        if (!o) throw Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" });
        return { ETag: o.etag, Body: { transformToString: async () => o.body } };
      }
      if (cmd.constructor.name === "PutObjectCommand") {
        const etag = `"${++n}"`;
        objects.set(Key, { etag, body: typeof Body === "string" ? Body : "" });
        return { ETag: etag, VersionId: `v${n}` };
      }
      throw new Error(`unexpected ${cmd.constructor.name}`);
    },
  };
}

test("process: new files must be told, archived ones keep their versions, copies are skipped", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-pipeline-"));
  const home = process.env.HOME;
  process.env.HOME = dir; // findContext reads session logs under the home directory: none here
  try {
    const toldPaths = new Set();
    const told = { refresh: async () => {}, has: (p) => toldPaths.has(p) };
    const bedrock = { send: async () => { throw new Error("no model in tests"); } };
    const pipeline = new Pipeline({ s3: fakeS3(), bedrock, bucket: "b", machine: "m", model: "x", region: "us-east-1", roots: [{ path: dir }], told, log: () => {} });
    const report = path.join(dir, "report.md");
    await fs.writeFile(report, "# v1");

    assert.equal(await pipeline.process(report), NOT_TOLD);
    toldPaths.add(report);
    assert.equal(await pipeline.process(report), "uploaded");

    // a day later nobody names it again, but its new version is still archived
    toldPaths.clear();
    await fs.writeFile(report, "# v2");
    assert.equal(await pipeline.process(report), "uploaded");
    assert.equal((await pipeline.entries())[report].versions, 2);

    // a copy elsewhere, even a told one, is the same file
    const copy = path.join(dir, "copy", "report.md");
    await fs.mkdir(path.dirname(copy));
    await fs.copyFile(report, copy);
    toldPaths.add(copy);
    assert.equal(await pipeline.process(copy), `skip: same content as ${report}`);
    // an explicit upload takes it anyway
    assert.equal(await pipeline.process(copy, { force: true }), "uploaded");
  } finally {
    process.env.HOME = home;
    await fs.rm(dir, { recursive: true, force: true });
  }
});
