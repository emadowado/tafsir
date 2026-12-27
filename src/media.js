import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const DOWNLOAD_TIMEOUT_MS = 20_000;
const YTDLP_TIMEOUT_MS = 35_000;
const MAX_AUDIO_SECONDS = 25;

const TIKTOK_URL_RE = /https?:\/\/(?:(?:www|m|vm|vt)\.)?tiktok\.com\/[^\s<>"]+/gi;

export class PrivateMediaError extends Error {
  constructor(message = "Video is private or unavailable") {
    super(message);
    this.name = "PrivateMediaError";
  }
}

export function extractTikTokUrls(text) {
  const matches = String(text || "").match(TIKTOK_URL_RE);
  return matches ? [...new Set(matches.map((u) => u.replace(/[.,!?؛،)]+$/, "")))] : [];
}

export function isTikTokUrl(url) {
  return /^https?:\/\/(?:(?:www|m|vm|vt)\.)?tiktok\.com\//i.test(String(url || "").trim());
}

let ytDlpCache = null;

export async function checkYtDlpAvailable() {
  if (ytDlpCache === true) return true;
  try {
    await execFileAsync("yt-dlp", ["--version"], { timeout: 30000 });
    ytDlpCache = true;
    return true;
  } catch {
    try {
      await fs.access("/usr/local/bin/yt-dlp");
      ytDlpCache = true;
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Fetches public TikTok video metadata (caption & author) via official oEmbed endpoint.
 */
export async function fetchTikTokOembed(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
      {
        signal: ctl.signal,
        headers: {
          "User-Agent": "TafsirTikTokBot/1.0 (+https://emadowado.github.io/tafsir/)"
        }
      }
    );
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      return { ok: false, privateOrUnavailable: true, status: res.status };
    }
    if (!res.ok) return { ok: false, status: res.status };
    const data = await res.json().catch(() => null);
    if (!data) return { ok: false };
    return {
      ok: true,
      title: String(data.title || "").trim(),
      author: String(data.author_name || "").trim()
    };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Downloads a direct media URL (audio/video) with a 25 MB cap and 20s timeout.
 */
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
        "User-Agent": "TafsirTikTokBot/1.0 (+https://emadowado.github.io/tafsir/)"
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
      if (ab.byteLength > MAX_DOWNLOAD_BYTES) throw new Error("Media exceeded 25 MB cap");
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
 * Extracts up to 25s of 16kHz mono MP3 audio from any video/audio file or buffer using ffmpeg.
 */
export async function extractAudioMp3FromFile(inFile) {
  const id = crypto.randomBytes(8).toString("hex");
  const outFile = path.join(os.tmpdir(), `tafsir-tt-out-${id}.mp3`);

  try {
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
    await fs.unlink(outFile).catch(() => {});
  }
}

export async function extractAudioMp3(inputBuffer) {
  const id = crypto.randomBytes(8).toString("hex");
  const inFile = path.join(os.tmpdir(), `tafsir-tt-in-${id}`);
  try {
    await fs.writeFile(inFile, inputBuffer);
    return await extractAudioMp3FromFile(inFile);
  } finally {
    await fs.unlink(inFile).catch(() => {});
  }
}

const PRIVATE_ERR_RE = /(private|unavailable|login|not found|removed|deleted|status code 404|status code 403|status code 401|video is currently unavailable|unable to extract)/i;

/**
 * Fetches caption + up to 25s 16kHz mono MP3 audio for a TikTok video URL
 * using TikTok oEmbed + yt-dlp + ffmpeg (25 MB cap & timeout).
 */
export async function fetchTikTokMedia(url) {
  const oembed = await fetchTikTokOembed(url);
  let caption = oembed.ok ? oembed.title : "";

  const hasYtDlp = await checkYtDlpAvailable();
  if (!hasYtDlp) {
    if (oembed.privateOrUnavailable) {
      throw new PrivateMediaError("TikTok video is private or unavailable");
    }
    return { caption, audioBase64: "", mimeType: "audio/mpeg" };
  }

  const id = crypto.randomBytes(8).toString("hex");
  const tmpPrefix = path.join(os.tmpdir(), `tafsir-ytdlp-${id}`);
  const outTemplate = `${tmpPrefix}.%(ext)s`;

  try {
    // Attempt metadata + media download in one yt-dlp invocation with strict 25 MB cap
    const { stdout } = await execFileAsync(
      "yt-dlp",
      [
        "--no-playlist",
        "--no-warnings",
        "--max-filesize", "25M",
        "--format", "bestaudio[filesize<=25M]/best[filesize<=25M]/worst",
        "--print", "after_move:filepath",
        "--print", "description",
        "--print", "title",
        "-o", outTemplate,
        url
      ],
      { timeout: YTDLP_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }
    );

    const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const downloadedPath = lines.find((l) => l.startsWith(tmpPrefix));
    const metaLines = lines.filter((l) => !l.startsWith(tmpPrefix) && l !== "NA");
    if (!caption && metaLines.length) {
      caption = metaLines.join(" ").trim();
    }

    if (downloadedPath) {
      try {
        const extracted = await extractAudioMp3FromFile(downloadedPath);
        return {
          caption,
          audioBase64: extracted.audioBase64,
          mimeType: extracted.mimeType
        };
      } finally {
        await fs.unlink(downloadedPath).catch(() => {});
      }
    }

    if (oembed.privateOrUnavailable && !caption) {
      throw new PrivateMediaError("TikTok video is private or unavailable");
    }
    return { caption, audioBase64: "", mimeType: "audio/mpeg" };
  } catch (err) {
    // Clean up any partial files
    try {
      const tmpFiles = await fs.readdir(os.tmpdir());
      const prefixBase = path.basename(tmpPrefix);
      await Promise.all(
        tmpFiles
          .filter((f) => f.startsWith(prefixBase))
          .map((f) => fs.unlink(path.join(os.tmpdir(), f)).catch(() => {}))
      );
    } catch {
      // ignore cleanup errors
    }

    const msg = `${err?.stderr || ""} ${err?.message || ""}`;
    if (oembed.privateOrUnavailable || PRIVATE_ERR_RE.test(msg)) {
      if (caption) {
        // If oEmbed gave us a public caption even though download was blocked, return caption
        return { caption, audioBase64: "", mimeType: "audio/mpeg" };
      }
      throw new PrivateMediaError("TikTok video is private or unavailable");
    }
    if (caption) {
      return { caption, audioBase64: "", mimeType: "audio/mpeg" };
    }
    throw new PrivateMediaError(msg.slice(0, 200) || "Unable to fetch TikTok video");
  }
}
