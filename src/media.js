import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const DOWNLOAD_TIMEOUT_MS = 20_000;
const MAX_AUDIO_SECONDS = 25;

export class PrivateMediaError extends Error {
  constructor(message = "Media is private or inaccessible") {
    super(message);
    this.name = "PrivateMediaError";
  }
}

export async function downloadMedia(url) {
  if (!url || typeof url !== "string" || !/^https?:\/\//i.test(url)) {
    throw new PrivateMediaError("Missing or invalid media URL");
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), DOWNLOAD_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: ctl.signal,
      headers: {
        "User-Agent": "TafsirIGBot/1.0 (+https://emadowado.github.io/tafsir/)"
      }
    });

    if (res.status === 401 || res.status === 403 || res.status === 404) {
      throw new PrivateMediaError(`Media returned HTTP ${res.status}`);
    }
    if (!res.ok) {
      throw new Error(`Media download failed with HTTP ${res.status}`);
    }

    const contentLen = Number(res.headers.get("content-length") || 0);
    if (contentLen > MAX_DOWNLOAD_BYTES) {
      throw new Error(`Media too large: ${contentLen} bytes`);
    }

    const chunks = [];
    let total = 0;
    const reader = res.body?.getReader();
    if (!reader) {
      const ab = await res.arrayBuffer();
      if (ab.byteLength > MAX_DOWNLOAD_BYTES) throw new Error("Media exceeded size cap");
      return {
        buffer: Buffer.from(ab),
        contentType: res.headers.get("content-type") || "application/octet-stream"
      };
    }

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_DOWNLOAD_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error("Media exceeded 25 MB cap");
      }
      chunks.push(Buffer.from(value));
    }

    return {
      buffer: Buffer.concat(chunks),
      contentType: res.headers.get("content-type") || "application/octet-stream"
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Extracts up to 25s of 16kHz mono MP3 audio from any video/audio buffer using ffmpeg.
 * Returns { audioBase64, mimeType: "audio/mpeg", bytes }.
 */
export async function extractAudioMp3(inputBuffer) {
  const id = crypto.randomBytes(8).toString("hex");
  const tmpDir = os.tmpdir();
  const inFile = path.join(tmpDir, `tafsir-in-${id}`);
  const outFile = path.join(tmpDir, `tafsir-out-${id}.mp3`);

  try {
    await fs.writeFile(inFile, inputBuffer);
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i", inFile,
        "-vn",
        "-t", String(MAX_AUDIO_SECONDS),
        "-ac", "1",
        "-ar", "16000",
        "-b:a", "32k",
        "-f", "mp3",
        outFile
      ],
      { timeout: 25_000, maxBuffer: 2 * 1024 * 1024 }
    );
    const outBuf = await fs.readFile(outFile);
    if (!outBuf.length) throw new Error("ffmpeg produced empty audio");
    return {
      audioBase64: outBuf.toString("base64"),
      mimeType: "audio/mpeg",
      bytes: outBuf.length
    };
  } finally {
    await fs.unlink(inFile).catch(() => {});
    await fs.unlink(outFile).catch(() => {});
  }
}
