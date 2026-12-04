// Derived media: office → PDF with LibreOffice, a PDF's first page → JPEG with poppler, video → still frames
// (and whether it has a picture) with ffmpeg. Node built-ins only.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const OFFICE_TIMEOUT_MS = 180_000;
const FFMPEG_TIMEOUT_MS = 60_000;

function run(cmd, args, { timeout, what }) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      if (err.code === "ENOENT") return reject(new Error(`${cmd} not found on PATH; install it to ${what}`));
      if (err.killed) return reject(new Error(`${cmd} timed out after ${timeout / 1000}s while trying to ${what}`));
      const detail = String(stderr || stdout || err.message).trim().split("\n").slice(-3).join(" | ");
      reject(new Error(`${cmd} failed to ${what}: ${detail}`));
    });
  });
}

/** Convert a pptx/docx/xlsx to PDF in outDir; returns the PDF path. */
export async function officeToPdf(absPath, outDir) {
  // A private profile, so this works while another soffice (or the user's LibreOffice) is running.
  // Dot-prefixed, so the watcher on /tmp ignores it.
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), ".artifacts-soffice-"));
  try {
    await run(
      "soffice",
      [`-env:UserInstallation=${pathToFileURL(profile).href}`, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", outDir, absPath],
      { timeout: OFFICE_TIMEOUT_MS, what: `convert ${path.basename(absPath)} to PDF` },
    );
  } finally {
    await fs.rm(profile, { recursive: true, force: true });
  }
  const pdf = path.join(outDir, `${path.basename(absPath, path.extname(absPath))}.pdf`);
  try {
    await fs.access(pdf);
  } catch {
    throw new Error(`soffice produced no PDF for ${path.basename(absPath)}`);
  }
  return pdf;
}

/** Page 1 of a PDF as a JPEG at most 800 px on its long side, written to outDir; returns its path. */
export async function pdfCover(pdfPath, outDir) {
  const out = path.join(outDir, "cover");
  await run(
    "pdftoppm",
    ["-jpeg", "-jpegopt", "quality=80", "-scale-to", "800", "-f", "1", "-l", "1", "-singlefile", pdfPath, out],
    { timeout: FFMPEG_TIMEOUT_MS, what: `draw the first page of ${path.basename(pdfPath)}` },
  );
  return `${out}.jpg`;
}

/** Whether a video file has a picture, cover art aside: false for a .webm that holds only sound. */
export async function hasPicture(absPath) {
  // "V" selects video streams that aren't attached pictures (an audio file's cover art)
  const out = await run(
    "ffprobe",
    ["-v", "error", "-select_streams", "V", "-show_entries", "stream=index", "-of", "csv=p=0", absPath],
    { timeout: FFMPEG_TIMEOUT_MS, what: `read the streams of ${path.basename(absPath)}` },
  );
  return out.trim() !== "";
}

/** One JPEG (max 1024 px wide) per fraction of the video's duration, written to outDir. */
export async function videoFrames(absPath, outDir, fractions = [0.1, 0.5, 0.9]) {
  const probe = await run(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", absPath],
    { timeout: FFMPEG_TIMEOUT_MS, what: `read the duration of ${path.basename(absPath)}` },
  );
  const duration = parseFloat(probe);
  if (!(duration > 0)) throw new Error(`ffprobe found no duration in ${path.basename(absPath)}`);
  const stem = path.basename(absPath, path.extname(absPath));
  const out = [];
  for (const [i, f] of fractions.entries()) {
    const jpg = path.join(outDir, `${stem}-frame-${i + 1}.jpg`);
    await run(
      "ffmpeg",
      ["-v", "error", "-y", "-ss", (duration * f).toFixed(3), "-i", absPath, "-frames:v", "1", "-vf", "scale='min(1024,iw)':-2", "-q:v", "3", jpg],
      { timeout: FFMPEG_TIMEOUT_MS, what: `extract a frame from ${path.basename(absPath)}` },
    );
    try {
      await fs.access(jpg);
    } catch {
      throw new Error(`ffmpeg wrote no frame at ${Math.round(f * 100)}% of ${path.basename(absPath)}`);
    }
    out.push(jpg);
  }
  return out;
}
