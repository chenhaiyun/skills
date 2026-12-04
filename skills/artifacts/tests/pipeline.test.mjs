// Pipeline.process decisions against an in-memory S3: the told rule and the same-content rule.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { FORGOTTEN, Pipeline, REDONE } from "../lib/pipeline.mjs";
import { NOT_TOLD } from "../lib/told.mjs";

// The first bytes of a PNG, then text that makes each file different.
const png = (s) => Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"), Buffer.from(s)]);

function fakeS3() {
  const objects = new Map();
  let n = 0;
  return {
    puts: [],
    deleted: [],
    async send(cmd) {
      const { Key, Body } = cmd.input;
      if (cmd.constructor.name === "GetObjectCommand") {
        const o = objects.get(Key);
        if (!o) throw Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" });
        return { ETag: o.etag, Body: { transformToString: async () => o.body } };
      }
      if (cmd.constructor.name === "PutObjectCommand") {
        this.puts.push(Key);
        const etag = `"${++n}"`;
        objects.set(Key, { etag, body: typeof Body === "string" ? Body : "" });
        return { ETag: etag, VersionId: `v${n}` };
      }
      if (cmd.constructor.name === "ListObjectVersionsCommand") return {};
      if (cmd.constructor.name === "DeleteObjectsCommand") {
        this.deleted.push(...cmd.input.Delete.Objects.map((o) => o.Key));
        return {};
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
    await fs.writeFile(shot, png("a"));
    await fs.copyFile(shot, copy);
    await fs.writeFile(other, png("b"));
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

test("process: a forgotten file stays out, even told or shown by a page, until an explicit upload", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-pipeline-"));
  const home = process.env.HOME;
  process.env.HOME = dir;
  try {
    const told = { refresh: async () => {}, has: () => true };
    const bedrock = { send: async () => { throw new Error("no model in tests"); } };
    const s3 = fakeS3();
    const ctx = { s3, bedrock, bucket: "b", machine: "m", model: "x", region: "us-east-1", roots: [{ path: dir }], told, log: () => {} };
    const pipeline = new Pipeline(ctx);
    const doc = path.join(dir, "ref", "guide.md");
    await fs.mkdir(path.dirname(doc));
    await fs.writeFile(doc, "# downloaded");
    assert.equal(await pipeline.process(doc), "uploaded");

    // forgotten by another process (the CLI) while this one (the watcher) has the index cached
    const cli = new Pipeline(ctx);
    assert.equal((await cli.forget([doc])).removed, 1);
    // touched (same content) or changed: neither brings it back
    const later = new Date(Date.now() + 5000);
    await fs.utimes(doc, later, later);
    assert.equal(await pipeline.process(doc), FORGOTTEN);
    assert.equal((await pipeline.entries())[doc], undefined);
    await fs.writeFile(doc, "# downloaded, changed");
    assert.equal(await new Pipeline(ctx).process(doc), FORGOTTEN);

    assert.equal(await pipeline.process(doc, { force: true }), "uploaded");
    assert.equal(await pipeline.forgotten(doc), false);
    assert.ok((await pipeline.entries())[doc]);
  } finally {
    process.env.HOME = home;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("process: forget while the version is uploaded or described leaves no entry behind", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-pipeline-"));
  const home = process.env.HOME;
  process.env.HOME = dir;
  try {
    const told = { refresh: async () => {}, has: () => true };
    const s3 = fakeS3();
    const deleted = [];
    const send = s3.send.bind(s3);
    let duringPut = null;
    s3.send = async (cmd) => {
      if (cmd.constructor.name === "DeleteObjectsCommand") deleted.push(...cmd.input.Delete.Objects.map((o) => o.Key));
      if (duringPut && cmd.constructor.name === "PutObjectCommand" && cmd.input.Key.startsWith("files/")) {
        const f = duringPut;
        duringPut = null;
        await f();
      }
      return send(cmd);
    };
    let duringDescribe = null;
    const bedrock = { send: async () => { if (duringDescribe) await duringDescribe(); throw new Error("no model in tests"); } };
    const ctx = { s3, bedrock, bucket: "b", machine: "m", model: "x", region: "us-east-1", roots: [{ path: dir }], told, log: () => {} };
    const watcher = new Pipeline(ctx);
    const cli = new Pipeline(ctx);

    // while the description is written (minutes, for a video)
    const a = path.join(dir, "a.png");
    await fs.writeFile(a, png("a"));
    duringDescribe = () => cli.forget([a]);
    assert.equal(await watcher.process(a), "uploaded");
    duringDescribe = null;
    assert.equal((await new Pipeline(ctx).entries())[a], undefined);

    // between the last check and the upload (hashing a big file)
    const b = path.join(dir, "b.md");
    await fs.writeFile(b, "# b");
    duringPut = () => cli.forget([b]);
    assert.equal(await watcher.process(b), FORGOTTEN);
    assert.equal((await new Pipeline(ctx).entries())[b], undefined);
    assert.ok(deleted.includes(`files/m${b}`), "the version written after forget is deleted too");
  } finally {
    process.env.HOME = home;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

test("process: files that aren't what their extension says are skipped", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-pipeline-"));
  const home = process.env.HOME;
  process.env.HOME = dir;
  try {
    const told = { refresh: async () => {}, has: () => true };
    const bedrock = { send: async () => { throw new Error("no model in tests"); } };
    const pipeline = new Pipeline({ s3: fakeS3(), bedrock, bucket: "b", machine: "m", model: "x", region: "us-east-1", roots: [{ path: dir }], told, log: () => {} });
    const zeros = path.join(dir, "big40.pptx");
    await fs.writeFile(zeros, Buffer.alloc(4096));
    assert.equal(await pipeline.process(zeros), "skip: not a real pptx file");
    // an explicit upload takes it anyway
    assert.equal(await pipeline.process(zeros, { force: true }), "uploaded");
  } finally {
    process.env.HOME = home;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("process: a video needs a picture; cover art on sound doesn't count", { skip: !hasFfmpeg && "needs ffmpeg" }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-pipeline-"));
  const home = process.env.HOME;
  process.env.HOME = dir;
  try {
    const told = { refresh: async () => {}, has: () => true };
    const bedrock = { send: async () => { throw new Error("no model in tests"); } };
    const pipeline = new Pipeline({ s3: fakeS3(), bedrock, bucket: "b", machine: "m", model: "x", region: "us-east-1", roots: [{ path: dir }], told, log: () => {} });
    const ff = (out, ...args) => { const f = path.join(dir, out); spawnSync("ffmpeg", ["-v", "error", ...args, f]); return f; };
    const voice = ff("voice.webm", "-f", "lavfi", "-i", "sine=duration=1", "-c:a", "libopus");
    const cover = ff("cover.mp4", "-f", "lavfi", "-i", "sine=duration=1", "-f", "lavfi", "-i", "color=red:s=64x64:d=1",
      "-map", "0", "-map", "1", "-c:a", "aac", "-c:v", "mjpeg", "-frames:v", "1", "-disposition:v", "attached_pic");
    const clip = ff("clip.webm", "-f", "lavfi", "-i", "testsrc=duration=1:size=64x64");
    assert.equal(await pipeline.process(voice), "skip: sound only, no picture");
    assert.equal(await pipeline.process(cover), "skip: sound only, no picture");
    assert.equal(await pipeline.process(clip), "uploaded");
  } finally {
    process.env.HOME = home;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("upload: unchanged content with errors redoes the description without a new version", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-pipeline-"));
  const home = process.env.HOME;
  process.env.HOME = dir;
  try {
    const told = { refresh: async () => {}, has: () => true };
    let model = async () => { throw new Error("model down"); };
    const bedrock = { send: (cmd) => model(cmd) };
    const s3 = fakeS3();
    const pipeline = new Pipeline({ s3, bedrock, bucket: "b", machine: "m", model: "x", region: "us-east-1", roots: [{ path: dir }], told, log: () => {} });
    const shot = path.join(dir, "shot.jpg");
    await fs.writeFile(shot, png("a"));
    assert.equal(await pipeline.process(shot), "uploaded");
    assert.deepEqual((await pipeline.entries())[shot].errors, ["describe: model down"]);
    // the watcher leaves it alone
    assert.equal(await pipeline.process(shot), "skip: unchanged");

    let format = null;
    model = async (cmd) => {
      format = cmd.input.messages[0].content[0].image.format;
      return { output: { message: { content: [{ toolUse: { name: "record_artifact", input: { title: "截图", description: "一张图", tags: [] } } }] } } };
    };
    assert.equal(await pipeline.process(shot, { force: true }), REDONE);
    const e = (await pipeline.entries())[shot];
    assert.equal(format, "png");
    assert.equal(e.title, "截图");
    assert.deepEqual(e.errors, []);
    assert.equal(e.versions, 1);
    assert.deepEqual(s3.puts.filter((k) => k.startsWith("files/")), [`files/m${shot}`]); // no new version
    // nothing left to redo
    assert.equal(await pipeline.process(shot, { force: true }), "skip: unchanged");

    // a step that fails again keeps what the entry had, the prompt included
    await pipeline.save(shot, (x) => { x.prompt = "画个图"; x.errors = ["excerpt: flaky"]; });
    model = async () => { throw new Error("throttled"); };
    assert.equal(await pipeline.process(shot, { force: true }), REDONE);
    const again = (await pipeline.entries())[shot];
    assert.equal(again.title, "截图");
    assert.equal(again.description, "一张图");
    assert.equal(again.prompt, "画个图");
    assert.deepEqual(again.errors, ["describe: throttled"]);
  } finally {
    process.env.HOME = home;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

const hasPoppler = spawnSync("pdftoppm", ["-v"]).status === 0;

// A one-page PDF poppler can draw: an A4 page with a filled rectangle.
function onePagePdf() {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>"];
  const draw = "0.12 0.3 0.25 rg 50 600 495 200 re f";
  objs.push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => { const x = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return x; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((x) => `${String(x).padStart(10, "0")} 00000 n \n`).join("")}`;
  return out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

test("process: a pdf gets its first page as a cover; upload gives one to an entry archived without", { skip: !hasPoppler && "needs pdftoppm" }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-pipeline-"));
  const home = process.env.HOME;
  process.env.HOME = dir;
  try {
    const told = { refresh: async () => {}, has: () => true };
    const bedrock = { send: async () => { throw new Error("no model in tests"); } };
    const s3 = fakeS3();
    const pipeline = new Pipeline({ s3, bedrock, bucket: "b", machine: "m", model: "x", region: "us-east-1", roots: [{ path: dir }], told, log: () => {} });
    const doc = path.join(dir, "report.pdf");
    await fs.writeFile(doc, onePagePdf());
    assert.equal(await pipeline.process(doc), "uploaded");
    const key = `previews/m${doc}.jpg`;
    assert.equal((await pipeline.entries())[doc].cover, key);
    assert.ok(s3.puts.includes(key));
    assert.ok(!(await pipeline.entries())[doc].errors.some((e) => e.startsWith("cover:")));

    // archived before covers existed, and nothing else failed
    await pipeline.save(doc, (e) => { delete e.cover; e.errors = []; });
    s3.puts.length = 0;
    assert.equal(await pipeline.process(doc), "skip: unchanged"); // the watcher leaves it
    assert.equal(await pipeline.process(doc, { force: true }), REDONE);
    assert.equal((await pipeline.entries())[doc].cover, key);
    assert.deepEqual(s3.puts.filter((k) => !k.startsWith("index/")), [key]);

    // forgotten while it is described: the cover just drawn goes too
    const other = path.join(dir, "other.pdf");
    await fs.writeFile(other, onePagePdf().replace("0.12 0.3 0.25", "0.30 0.3 0.25"));
    const cli = new Pipeline(pipeline.ctx);
    pipeline.ctx.bedrock = { send: async () => { await cli.forget([other]); throw new Error("no model in tests"); } };
    await pipeline.process(other);
    assert.equal((await new Pipeline(pipeline.ctx).entries())[other], undefined);
    assert.ok(s3.deleted.includes(`previews/m${other}.jpg`));
  } finally {
    process.env.HOME = home;
    await fs.rm(dir, { recursive: true, force: true });
  }
});
