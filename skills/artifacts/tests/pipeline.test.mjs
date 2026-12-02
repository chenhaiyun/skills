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

test("process: files an archived page refers to are let in, copies included", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-pipeline-"));
  const home = process.env.HOME;
  process.env.HOME = dir;
  try {
    const toldPaths = new Set();
    const told = { refresh: async () => {}, has: (p) => toldPaths.has(p) };
    const bedrock = { send: async () => { throw new Error("no model in tests"); } };
    const pipeline = new Pipeline({ s3: fakeS3(), bedrock, bucket: "b", machine: "m", model: "x", region: "us-east-1", roots: [{ path: dir }], told, log: () => {} });
    const shot = path.join(dir, "shots", "a.png");
    const page = path.join(dir, "report", "index.html");
    const copy = path.join(dir, "report", "img", "a.png");
    const other = path.join(dir, "report", "img", "b.png");
    await fs.mkdir(path.dirname(shot), { recursive: true });
    await fs.mkdir(path.dirname(copy), { recursive: true });
    await fs.writeFile(shot, "png-a");
    await fs.copyFile(shot, copy);
    await fs.writeFile(other, "png-b");
    await fs.writeFile(page, '<img src="img/a.png"><a href="img/b.png">b</a>');
    toldPaths.add(shot);
    assert.equal(await pipeline.process(shot), "uploaded");

    // the page isn't archived yet: its images are not told
    assert.equal(await pipeline.process(copy), NOT_TOLD);
    toldPaths.add(page);
    assert.equal(await pipeline.process(page), "uploaded");
    // now archived: the copy it shows goes in at its own path, the image it only links to stays out
    assert.equal(await pipeline.process(copy), "uploaded");
    assert.equal(await pipeline.process(other), NOT_TOLD);
    assert.equal(await pipeline.isTold(other), false);

    // a new version of the page that shows b.png lets b.png in too
    await fs.writeFile(page, '<img src="img/a.png"><img src="img/b.png?v=2">');
    assert.equal(await pipeline.process(page), "uploaded");
    assert.equal(await pipeline.isTold(other), true);
    assert.equal(await pipeline.process(other), "uploaded");

    // a page's refs still obey the folder rules and the roots
    const dl = path.join(dir, "report", ".ref", "dl.png");
    const outside = path.join(path.dirname(dir), `${path.basename(dir)}-outside.png`);
    await fs.mkdir(path.dirname(dl));
    await fs.writeFile(dl, "dl");
    await fs.writeFile(outside, "out");
    await fs.writeFile(page, `<img src="img/a.png"><img src=".ref/dl.png"><img src="../../${path.basename(outside)}">`);
    assert.equal(await pipeline.process(page), "uploaded");
    assert.equal(await pipeline.isTold(dl), true);
    assert.match(await pipeline.process(dl), /^skip: outside the roots/);
    assert.match(await pipeline.process(outside), /^skip: outside the roots/);
    await fs.rm(outside);
  } finally {
    process.env.HOME = home;
    await fs.rm(dir, { recursive: true, force: true });
  }
});
