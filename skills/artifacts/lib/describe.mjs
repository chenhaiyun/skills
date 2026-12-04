// Title, description and tags for an artifact via Bedrock Converse with a forced tool call.
// Everything except describe() is pure (node built-ins only); the AWS SDK is imported lazily.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { videoFrames } from "./media.mjs";
import { sniff } from "./rules.mjs";

export const DEFAULT_MODEL = "us.anthropic.claude-haiku-5-5";
export const TOOL_NAME = "record_artifact";

const TEXT_MAX = 20_000;
const EXCERPT_MAX = 2_000;
// Converse limits per message, from https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Message.html :
// up to 20 images, each at most 3.75 MB and 8000 x 8000 px; up to 5 documents, each at most 4.5 MB;
// a document block needs a text block in the same message. Decimal MB, to stay on the safe side.
export const DOC_MAX_BYTES = 4_500_000;
export const IMAGE_MAX_BYTES = 3_750_000;
// DocumentBlock.format: pdf | csv | doc | docx | xls | xlsx | html | txt | md
// https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_DocumentBlock.html
const DOC_FORMATS = new Set(["pdf", "docx", "xlsx"]);
// ImageBlock.format: png | jpeg | gif | webp
// https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ImageBlock.html
const IMAGE_FORMATS = { png: "png", jpg: "jpeg", jpeg: "jpeg", gif: "gif", webp: "webp" };
const IMAGE_BLOCK_FORMATS = new Set(Object.values(IMAGE_FORMATS));
const TEXT_EXTS = new Set(["md", "markdown", "html", "htm", "svg"]);
const VIDEO_EXTS = new Set(["mp4", "mov", "webm"]);
const isVideo = (type, e) => type === "video" || VIDEO_EXTS.has(e);

const SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", maxLength: 40, description: "短标题，40 字以内，中文优先，说清这是什么" },
    description: { type: "string", description: "1 到 2 句中文，写清内容和用途" },
    tags: { type: "array", items: { type: "string" }, maxItems: 5, description: "最多 5 个标签，中文优先，可含项目名或技术名" },
  },
  required: ["title", "description", "tags"],
};

const SYSTEM = "你给 AI agent 生成的中间产物（文档、网页、图片、视频等）编目录。根据文件内容、触发它的需求和元数据，"
  + `调用 ${TOOL_NAME} 记录标题、描述和标签。一律用简体中文；专有名词、代码标识符保持原样。只描述看到的内容，不要编造。`
  + "描述写这个文件讲了什么、做什么用；没有的信息直接略过，不提缺了什么。"
  + "标签写内容主题的关键词，文件名、文件类型、项目名另有字段记录，不放进标签。";

const ext = (p) => path.extname(p).slice(1).toLowerCase();

/** Plain text of an html or svg document: scripts, styles, comments and tags removed. */
export function htmlToText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/title|\/text)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t\f\v\r]+/g, " ")
    .replace(/ ?\n[\s]*/g, "\n")
    .trim();
}

const cut = (s, n) => (s.length > n ? s.slice(0, n) : s);

async function plainText(file) {
  const raw = await fs.readFile(file, "utf8");
  const e = ext(file);
  return e === "md" || e === "markdown" ? raw.trim() : htmlToText(raw);
}

/** First 2000 characters of plain text for md, html and svg files; null for other types. */
export async function excerpt(file, _type) {
  if (!TEXT_EXTS.has(ext(file))) return null;
  return cut(await plainText(file), EXCERPT_MAX);
}

/** A document name Converse accepts: alphanumerics, single spaces, hyphens, parentheses, square brackets. */
export function docName(file) {
  const n = path.basename(file, path.extname(file))
    .replace(/[^A-Za-z0-9\s\-()[\]]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/-{2,}/g, "-")
    .replace(/^[\s-]+|[\s-]+$/g, "");
  return cut(n || "document", 200);
}

async function bytesIfUnder(file, max) {
  const st = await fs.stat(file);
  return st.size <= max ? new Uint8Array(await fs.readFile(file)) : null;
}

/**
 * The Converse input for one artifact. Reads the file (and previewPdf / frames) from disk but needs no AWS.
 * frames: JPEG paths for a video, from videoFrames().
 */
export async function buildRequest({ path: file, type, ext: e = ext(file), project, prompt, note, previewPdf, frames }, { model = DEFAULT_MODEL } = {}) {
  const blocks = [];
  const skipped = [];
  let body = null;

  if (TEXT_EXTS.has(e)) {
    const text = await plainText(file);
    body = text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}\n…（后面截断）` : text;
  } else if (DOC_FORMATS.has(e)) {
    const bytes = await bytesIfUnder(file, DOC_MAX_BYTES);
    if (bytes) blocks.push({ document: { format: e, name: docName(file), source: { bytes } } });
    else skipped.push("文件超过 4.5 MB，没有附上内容");
  } else if (e === "pptx") {
    if (previewPdf) {
      const bytes = await bytesIfUnder(previewPdf, DOC_MAX_BYTES);
      if (bytes) blocks.push({ document: { format: "pdf", name: docName(file), source: { bytes } } });
      else skipped.push("转出的 PDF 超过 4.5 MB，没有附上内容");
    } else skipped.push("没有转出 PDF 预览，没有附上内容");
  } else if (IMAGE_FORMATS[e]) {
    const bytes = await bytesIfUnder(file, IMAGE_MAX_BYTES);
    // The format the bytes are in, not the extension: Converse rejects a PNG saved as .jpg sent as jpeg.
    const real = bytes && sniff(bytes.subarray(0, 1024));
    if (bytes) blocks.push({ image: { format: IMAGE_BLOCK_FORMATS.has(real) ? real : IMAGE_FORMATS[e], source: { bytes } } });
    else skipped.push("图片超过 3.75 MB，没有附上内容");
  } else if (isVideo(type, e)) {
    for (const f of (frames ?? []).slice(0, 20)) {
      const bytes = await bytesIfUnder(f, IMAGE_MAX_BYTES);
      if (bytes) blocks.push({ image: { format: "jpeg", source: { bytes } } });
    }
    if (blocks.length) skipped.push(`附上的 ${blocks.length} 张图是从视频 10%、50%、90% 处抽的帧`);
    else skipped.push("没有抽到视频帧，没有附上内容");
  }

  const lines = [
    `请为这个文件调用 ${TOOL_NAME}，用简体中文写标题（40 字以内）、1 到 2 句描述和最多 5 个标签。`,
    `文件名：${path.basename(file)}`,
    `路径：${file}`,
    `类型：${e}`,
    `项目：${project || "（不在 git 仓库里）"}`,
    `触发它的需求：${prompt || "（没找到）"}`,
  ];
  if (note) lines.push(`补充说明：${note}`);
  lines.push(...skipped);
  if (body !== null) lines.push("", "正文：", body || "（空）");
  blocks.push({ text: lines.join("\n") });

  return {
    modelId: model,
    system: [{ text: SYSTEM }],
    messages: [{ role: "user", content: blocks }],
    inferenceConfig: { maxTokens: 1024 },
    toolConfig: {
      tools: [{ toolSpec: { name: TOOL_NAME, description: "记录这个产物的标题、描述和标签", inputSchema: { json: SCHEMA } } }],
      // ToolChoice.tool forces this tool: https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ToolChoice.html
      toolChoice: { tool: { name: TOOL_NAME } },
    },
  };
}

/** {title, description, tags} from a Converse response; throws when the model didn't call the tool. */
export function parseResponse(res) {
  const use = res?.output?.message?.content?.find((b) => b.toolUse?.name === TOOL_NAME)?.toolUse;
  if (!use) throw new Error(`model did not call ${TOOL_NAME} (stopReason ${res?.stopReason ?? "unknown"})`);
  const { title, description, tags } = use.input ?? {};
  if (typeof title !== "string" || typeof description !== "string") throw new Error(`${TOOL_NAME} returned no title or description`);
  return {
    title: Array.from(title.trim()).slice(0, 40).join(""),
    description: description.trim(),
    tags: (Array.isArray(tags) ? tags : []).filter((t) => typeof t === "string" && t.trim()).map((t) => t.trim()).slice(0, 5),
  };
}

/** Ask Bedrock for {title, description, tags}. client: a BedrockRuntimeClient (created from region when absent). */
export async function describe(input, { client, model = DEFAULT_MODEL, region } = {}) {
  const sdk = await import("@aws-sdk/client-bedrock-runtime");
  const c = client ?? new sdk.BedrockRuntimeClient(region ? { region } : {});
  let tmp = null;
  try {
    let frames;
    if (isVideo(input.type, input.ext ?? ext(input.path))) {
      // Dot-prefixed, so the watcher on /tmp ignores the frames.
      tmp = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-frames-"));
      frames = await videoFrames(input.path, tmp);
    }
    const req = await buildRequest({ ...input, frames }, { model });
    return parseResponse(await c.send(new sdk.ConverseCommand(req)));
  } finally {
    if (tmp) await fs.rm(tmp, { recursive: true, force: true });
  }
}
