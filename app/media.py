from __future__ import annotations

import asyncio
import base64
import html
import logging
import os
import re
import secrets
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

logger = logging.getLogger("tafsir.media")

MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024  # 20 MB Telegram Bot API safe cap
MAX_YTDLP_MB = "25M"
MAX_AUDIO_SECONDS = 25
YTDLP_TIMEOUT_S = 40.0
FFMPEG_TIMEOUT_S = 25.0

SOCIAL_URL_RE = re.compile(
    r"https?://(?:(?:www|m|vm|vt|music)\.)?"
    r'(?:tiktok\.com|instagram\.com|youtube\.com|youtu\.be)/[^\s<>"\']+',
    re.IGNORECASE,
)
TIKTOK_URL_RE = re.compile(
    r"^https?://(?:(?:www|m|vm|vt)\.)?tiktok\.com/",
    re.IGNORECASE,
)
PRIVATE_ERR_RE = re.compile(
    r"(private|unavailable|login|not found|removed|deleted|status code 404|"
    r"status code 403|status code 401|video is currently unavailable|unable to extract)",
    re.IGNORECASE,
)


class PrivateMediaError(Exception):
    """Raised when a remote video/audio is private, removed, or unavailable."""


def extract_social_urls(text: str) -> list[str]:
    if not text:
        return []
    raw = SOCIAL_URL_RE.findall(text)
    seen: set[str] = set()
    out: list[str] = []
    for u in raw:
        clean = u.rstrip(".,!?؛،)]}>")
        if clean and clean not in seen:
            seen.add(clean)
            out.append(clean)
    return out


def is_tiktok_url(url: str) -> bool:
    return bool(TIKTOK_URL_RE.match(str(url or "").strip()))


async def _run_proc(cmd: list[str], timeout: float) -> tuple[int, bytes, bytes]:
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        return proc.returncode or 0, stdout, stderr
    except asyncio.TimeoutError:
        try:
            proc.kill()
            await proc.wait()
        except Exception:
            pass
        raise TimeoutError(f"Command timed out: {cmd[0]}")


async def check_ytdlp_available() -> bool:
    try:
        code, _, _ = await _run_proc(["yt-dlp", "--version"], timeout=15.0)
        return code == 0
    except Exception:
        return Path("/usr/local/bin/yt-dlp").exists()


async def fetch_tiktok_oembed(
    url: str,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    own_client = client is None
    if own_client:
        client = httpx.AsyncClient(follow_redirects=True)
    try:
        res = await client.get(
            f"https://www.tiktok.com/oembed?url={quote(url, safe='')}",
            headers={"User-Agent": "TafsirTelegramBot/1.0 (+https://emadowado.github.io/tafsir/)"},
            timeout=8.0,
        )
        if res.status_code in (401, 403, 404):
            return {"ok": False, "private": True, "status": res.status_code}
        if res.status_code != 200:
            return {"ok": False, "status": res.status_code}
        data = res.json()
        return {
            "ok": True,
            "title": str(data.get("title") or "").strip(),
            "author": str(data.get("author_name") or "").strip(),
        }
    except Exception:
        return {"ok": False}
    finally:
        if own_client:
            await client.aclose()


async def convert_file_to_wav_and_mp3(in_path: Path) -> tuple[bytes, str]:
    """
    Converts any audio/video file into:
    1) 16 kHz mono PCM WAV bytes (<= 25s) for tafsir-reciter-id
    2) 16 kHz mono 32 kbps MP3 base64 (<= 25s) for tafsir-ai shazam
    """
    uid = secrets.token_hex(8)
    tmp_dir = Path(tempfile.gettempdir())
    wav_path = tmp_dir / f"tafsir-tg-{uid}.wav"
    mp3_path = tmp_dir / f"tafsir-tg-{uid}.mp3"

    try:
        wav_cmd = [
            "ffmpeg", "-y", "-i", str(in_path),
            "-vn", "-t", str(MAX_AUDIO_SECONDS),
            "-ac", "1", "-ar", "16000",
            "-f", "wav", str(wav_path),
        ]
        mp3_cmd = [
            "ffmpeg", "-y", "-i", str(in_path),
            "-vn", "-t", str(MAX_AUDIO_SECONDS),
            "-ac", "1", "-ar", "16000", "-b:a", "32k",
            "-f", "mp3", str(mp3_path),
        ]
        (w_code, _, w_err), (m_code, _, m_err) = await asyncio.gather(
            _run_proc(wav_cmd, timeout=FFMPEG_TIMEOUT_S),
            _run_proc(mp3_cmd, timeout=FFMPEG_TIMEOUT_S),
        )
        if w_code != 0 or not wav_path.exists() or wav_path.stat().st_size == 0:
            raise RuntimeError(f"ffmpeg wav failed: {w_err.decode('utf-8', 'ignore')[:200]}")
        if m_code != 0 or not mp3_path.exists() or mp3_path.stat().st_size == 0:
            raise RuntimeError(f"ffmpeg mp3 failed: {m_err.decode('utf-8', 'ignore')[:200]}")

        wav_bytes = wav_path.read_bytes()
        mp3_b64 = base64.b64encode(mp3_path.read_bytes()).decode("ascii")
        return wav_bytes, mp3_b64
    finally:
        for p in (wav_path, mp3_path):
            try:
                p.unlink(missing_ok=True)
            except Exception:
                pass


async def convert_bytes_to_wav_and_mp3(raw_bytes: bytes, suffix: str = ".bin") -> tuple[bytes, str]:
    uid = secrets.token_hex(8)
    in_path = Path(tempfile.gettempdir()) / f"tafsir-tg-in-{uid}{suffix}"
    try:
        in_path.write_bytes(raw_bytes)
        return await convert_file_to_wav_and_mp3(in_path)
    finally:
        try:
            in_path.unlink(missing_ok=True)
        except Exception:
            pass


async def fetch_social_media(
    url: str,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """
    Extracts caption + 16kHz mono WAV + MP3 base64 from TikTok / Instagram / YouTube URLs
    using yt-dlp + ffmpeg (with TikTok oEmbed fallback for caption).
    """
    oembed: dict[str, Any] = {}
    caption = ""
    if is_tiktok_url(url):
        oembed = await fetch_tiktok_oembed(url, client=client)
        if oembed.get("ok"):
            caption = str(oembed.get("title") or "")

    uid = secrets.token_hex(8)
    tmp_dir = Path(tempfile.gettempdir())
    prefix = f"tafsir-tg-yt-{uid}"
    tmp_prefix = str(tmp_dir / prefix)
    out_template = f"{tmp_prefix}.%(ext)s"

    cmd = [
        "yt-dlp",
        "--no-playlist",
        "--no-warnings",
        "--max-filesize", MAX_YTDLP_MB,
        "--format", "bestaudio[filesize<=25M]/best[filesize<=25M]/worst",
        "--print", "after_move:filepath",
        "--print", "description",
        "--print", "title",
        "-o", out_template,
        url,
    ]

    try:
        code, stdout_b, stderr_b = await _run_proc(cmd, timeout=YTDLP_TIMEOUT_S)
        stdout = stdout_b.decode("utf-8", "ignore")
        stderr = stderr_b.decode("utf-8", "ignore")

        if code != 0:
            if oembed.get("private") or PRIVATE_ERR_RE.search(stderr):
                if caption:
                    return {"caption": caption, "wav_bytes": b"", "mp3_b64": ""}
                raise PrivateMediaError("Video is private or unavailable")
            if caption:
                return {"caption": caption, "wav_bytes": b"", "mp3_b64": ""}
            raise PrivateMediaError(stderr[:200] or "Unable to fetch media")

        lines = [ln.strip() for ln in stdout.splitlines() if ln.strip()]
        downloaded_path = next((ln for ln in lines if ln.startswith(tmp_prefix)), None)
        meta_lines = [ln for ln in lines if not ln.startswith(tmp_prefix) and ln != "NA"]
        if not caption and meta_lines:
            caption = " ".join(meta_lines).strip()

        if downloaded_path and Path(downloaded_path).exists():
            wav_bytes, mp3_b64 = await convert_file_to_wav_and_mp3(Path(downloaded_path))
            return {"caption": caption, "wav_bytes": wav_bytes, "mp3_b64": mp3_b64}

        if oembed.get("private") and not caption:
            raise PrivateMediaError("Video is private or unavailable")
        return {"caption": caption, "wav_bytes": b"", "mp3_b64": ""}
    except PrivateMediaError:
        raise
    except Exception as exc:
        if caption:
            return {"caption": caption, "wav_bytes": b"", "mp3_b64": ""}
        raise PrivateMediaError(str(exc)[:200]) from exc
    finally:
        try:
            for p in tmp_dir.glob(f"{prefix}*"):
                p.unlink(missing_ok=True)
        except Exception:
            pass

X_TWEET_URL_RE = re.compile(
    r"https?://(?:(?:www|mobile|m)\.)?"
    r"(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)"
    r'/([A-Za-z0-9_]{1,30})/status/(\d+)(?:[^\s<>"\']*)',
    re.IGNORECASE,
)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_TCO_URL_RE = re.compile(r"https?://t\.co/[A-Za-z0-9]+", re.IGNORECASE)


def extract_x_urls(text: str) -> list[str]:
    if not text:
        return []
    seen: set[str] = set()
    out: list[str] = []
    for m in X_TWEET_URL_RE.finditer(text):
        clean = m.group(0).rstrip(".,!?؛،)]}>")
        if clean and clean not in seen:
            seen.add(clean)
            out.append(clean)
    return out


def parse_x_tweet_url(url: str) -> tuple[str, str] | None:
    m = X_TWEET_URL_RE.search(str(url or "").strip())
    if not m:
        return None
    return m.group(1), m.group(2)


async def fetch_x_tweet(
    url: str,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Fetch public X/Twitter tweet text and metadata via fxtwitter JSON API with oEmbed fallback."""
    parsed = parse_x_tweet_url(url)
    if not parsed:
        raise PrivateMediaError("Invalid X/Twitter status URL")
    user, tweet_id = parsed

    owns = client is None
    cli = client or httpx.AsyncClient(timeout=12.0, follow_redirects=True)
    headers = {"User-Agent": "TafsirBot/1.0 (+https://emadowado.github.io/tafsir/)"}
    try:
        # Primary: api.fxtwitter.com
        try:
            res = await cli.get(
                f"https://api.fxtwitter.com/{user}/status/{tweet_id}",
                headers=headers,
                timeout=12.0,
            )
            if res.status_code == 200:
                payload = res.json()
                tw = payload.get("tweet") if isinstance(payload, dict) else None
                if isinstance(tw, dict):
                    raw_text = str(tw.get("text") or "").strip()
                    quote_obj = tw.get("quote") if isinstance(tw.get("quote"), dict) else None
                    quote_text = str(quote_obj.get("text") or "").strip() if quote_obj else ""
                    if quote_text and quote_text not in raw_text:
                        combined_text = f"{raw_text}\n{quote_text}".strip() if raw_text else quote_text
                    else:
                        combined_text = raw_text
                    clean_text = _TCO_URL_RE.sub("", combined_text).strip()
                    author = tw.get("author") if isinstance(tw.get("author"), dict) else {}
                    media_obj = tw.get("media") if isinstance(tw.get("media"), dict) else {}
                    videos = media_obj.get("videos") if isinstance(media_obj.get("videos"), list) else []
                    has_video = bool(videos)
                    if clean_text or has_video:
                        return {
                            "text": clean_text,
                            "author_name": str(author.get("name") or "").strip(),
                            "author_handle": str(author.get("screen_name") or user).strip(),
                            "has_video": has_video,
                            "url": f"https://x.com/{user}/status/{tweet_id}",
                        }
        except Exception as exc:
            logger.debug("fxtwitter lookup failed for %s: %s", url, exc)

        # Fallback: publish.twitter.com/oembed
        try:
            canonical = f"https://x.com/{user}/status/{tweet_id}"
            res2 = await cli.get(
                f"https://publish.twitter.com/oembed?url={quote(canonical, safe='')}&omit_script=true",
                headers=headers,
                timeout=12.0,
            )
            if res2.status_code == 200:
                data2 = res2.json()
                raw_html = str(data2.get("html") or "")
                p_match = re.search(r"<p[^>]*>(.*?)</p>", raw_html, re.IGNORECASE | re.DOTALL)
                inner = p_match.group(1) if p_match else raw_html
                stripped = html.unescape(_HTML_TAG_RE.sub(" ", inner))
                clean_text = _TCO_URL_RE.sub("", " ".join(stripped.split())).strip()
                if clean_text:
                    return {
                        "text": clean_text,
                        "author_name": str(data2.get("author_name") or "").strip(),
                        "author_handle": user,
                        "has_video": False,
                        "url": canonical,
                    }
        except Exception as exc:
            logger.debug("twitter oembed lookup failed for %s: %s", url, exc)

        raise PrivateMediaError("Tweet is private, deleted, or unavailable")
    finally:
        if owns:
            await cli.aclose()
