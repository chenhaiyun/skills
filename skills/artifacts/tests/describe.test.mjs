// buildRequest / parseResponse / excerpt: the Converse input, checked without AWS.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { buildRequest, docName, excerpt, htmlToText, parseResponse, TOOL_NAME } from "../lib/describe.mjs";

let dir;
const p = (n) => path.join(dir, n);

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), ".describe-test-"));
  await fs.writeFile(p("a.md"), "# 标题\n\n正文".padEnd(30_000, "字"));
  await fs.writeFile(p("b.html"), "<html><head><style>.x{color:red}</style><script>alert(1)</script><title>页面</title></head><body><h1>架构&amp;流程</h1><p>说明</p></body></html>");
  await fs.writeFile(p("c.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><text x="1">节点 A</text></svg>');
  await fs.writeFile(p("d.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await fs.writeFile(p("周报 v2 (final).pdf"), "%PDF-1.4");
  await fs.writeFile(p("e.pptx"), "pk");
  await fs.writeFile(p("e.pdf"), "%PDF-1.4");
  await fs.writeFile(p("f.jpg"), "jpg");
  await fs.writeFile(p("png-as.jpg"), Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
  const big = await fs.open(p("big.docx"), "w");
  await big.truncate(4_600_000);
  await big.close();
});

after(() => fs.rm(dir, { recursive: true, force: true }));

const meta = { project: "demo", prompt: "画一张架构图", note: "给周会用" };
const textOf = (req) => req.messages[0].content.at(-1).text;

test("forced tool with the title/description/tags schema", async () => {
  const req = await buildRequest({ path: p("a.md"), type: "md", ext: "md", ...meta }, { model: "m1" });
  assert.equal(req.modelId, "m1");
  assert.deepEqual(req.toolConfig.toolChoice, { tool: { name: TOOL_NAME } });
  const schema = req.toolConfig.tools[0].toolSpec.inputSchema.json;
  assert.deepEqual(schema.required, ["title", "description", "tags"]);
  assert.equal(schema.properties.title.maxLength, 40);
  assert.equal(schema.properties.tags.maxItems, 5);
});

test("md: text is cut to 20000 chars; metadata, prompt and note are included", async () => {
  const req = await buildRequest({ path: p("a.md"), type: "md", ext: "md", ...meta });
  assert.equal(req.messages[0].content.length, 1);
  const t = textOf(req);
  for (const s of ["a.md", p("a.md"), "demo", "画一张架构图", "给周会用", "简体中文", "# 标题"]) assert.ok(t.includes(s), s);
  assert.ok(t.length < 21_000);
});

test("html and svg: tags, scripts and styles stripped", async () => {
  const t = textOf(await buildRequest({ path: p("b.html"), type: "html", ext: "html", ...meta }));
  assert.ok(t.includes("架构&流程") && t.includes("说明"));
  assert.ok(!t.includes("alert") && !t.includes("color:red") && !t.includes("<h1>"));
  assert.ok(textOf(await buildRequest({ path: p("c.svg"), type: "image", ext: "svg", ...meta })).includes("节点 A"));
});

test("image block for png and jpg", async () => {
  const [img] = (await buildRequest({ path: p("d.png"), type: "image", ext: "png", ...meta })).messages[0].content;
  assert.equal(img.image.format, "png");
  assert.ok(img.image.source.bytes instanceof Uint8Array);
  const [jpg] = (await buildRequest({ path: p("f.jpg"), type: "image", ext: "jpg", ...meta })).messages[0].content;
  assert.equal(jpg.image.format, "jpeg");
  // Converse checks the bytes: a PNG saved as .jpg goes as png
  const [png] = (await buildRequest({ path: p("png-as.jpg"), type: "image", ext: "jpg", ...meta })).messages[0].content;
  assert.equal(png.image.format, "png");
});

test("pdf: document block with a sanitized name, followed by a text block", async () => {
  const c = (await buildRequest({ path: p("周报 v2 (final).pdf"), type: "pdf", ext: "pdf", ...meta })).messages[0].content;
  assert.equal(c[0].document.format, "pdf");
  assert.equal(c[0].document.name, "v2 (final)");
  assert.ok(c[1].text);
});

test("pptx uses the preview PDF; without it only metadata", async () => {
  const c = (await buildRequest({ path: p("e.pptx"), type: "office", ext: "pptx", previewPdf: p("e.pdf"), ...meta })).messages[0].content;
  assert.equal(c[0].document.format, "pdf");
  const bare = (await buildRequest({ path: p("e.pptx"), type: "office", ext: "pptx", ...meta })).messages[0].content;
  assert.equal(bare.length, 1);
});

test("documents over 4.5 MB are not attached", async () => {
  const c = (await buildRequest({ path: p("big.docx"), type: "office", ext: "docx", ...meta })).messages[0].content;
  assert.equal(c.length, 1);
  assert.ok(c[0].text.includes("4.5 MB"));
});

test("video frames become jpeg image blocks", async () => {
  const c = (await buildRequest({ path: p("v.mp4"), type: "video", ext: "mp4", frames: [p("f.jpg"), p("f.jpg")], ...meta })).messages[0].content;
  assert.deepEqual(c.slice(0, 2).map((b) => b.image.format), ["jpeg", "jpeg"]);
});

test("docName keeps only characters Converse allows", () => {
  assert.equal(docName("/x/a_b.c!d.pdf"), "a-b-c-d");
  assert.equal(docName("/x/中文.pdf"), "document");
  assert.match(docName("/x/" + "a".repeat(300) + ".pdf"), /^a{200}$/);
});

test("excerpt: first 2000 chars for text types, null otherwise", async () => {
  assert.equal((await excerpt(p("a.md"), "md")).length, 2000);
  assert.ok((await excerpt(p("b.html"), "html")).startsWith("页面"));
  assert.equal(await excerpt(p("c.svg"), "image"), "节点 A");
  assert.equal(await excerpt(p("d.png"), "image"), null);
  assert.equal(htmlToText("<p>a</p><p>b</p>"), "a\nb");
});

test("parseResponse", () => {
  const res = (input) => ({ stopReason: "tool_use", output: { message: { content: [{ toolUse: { name: TOOL_NAME, input } }] } } });
  assert.deepEqual(parseResponse(res({ title: " 架构图 ", description: "画了 A。", tags: ["a", " ", "b", "c", "d", "e", "f"] })), {
    title: "架构图", description: "画了 A。", tags: ["a", "b", "c", "d", "e"],
  });
  assert.throws(() => parseResponse({ stopReason: "end_turn", output: { message: { content: [{ text: "hi" }] } } }), /did not call/);
});
