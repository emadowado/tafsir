from __future__ import annotations

import asyncio
import base64
import io
import logging
import os
import re
import shutil
from typing import Any

import httpx
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

logger = logging.getLogger("tafsir.vision")

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_VISION_DIM = 1280

GEMINI_MODELS = ("gemini-3.5-flash-lite", "gemini-3.5-flash")

OCR_PROMPT = (
    "استخرج فقط النص العربي أو الآيات القرآنية أو أرقام السور والآيات أو الكلام التفسيري الظاهر في هذه الصورة كما هو بدقة، "
    "بدون إضافة أي تفسير أو شرح أو فتوى أو رأي من عندك، وبدون مقدمات أو تعليقات. "
    "إذا لم يوجد نص واضح في الصورة فأرجع نصاً فارغاً فقط."
)

_ARABIC_CHAR_RE = re.compile(r"[\u0600-\u06FF]")


def _guess_mime_from_suffix(suffix: str, fallback: str = "image/jpeg") -> str:
    ext = (suffix or "").lower().lstrip(".")
    mapping = {
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "png": "image/png",
        "webp": "image/webp",
        "gif": "image/gif",
        "bmp": "image/bmp",
    }
    return mapping.get(ext, fallback)


def _prepare_image_for_vision(image_bytes: bytes, mime_type: str) -> tuple[bytes, str]:
    """Resize oversized images to <=1280px max dimension for fast, low-memory Gemini Vision calls."""
    try:
        im = Image.open(io.BytesIO(image_bytes))
        w, h = im.size
        if max(w, h) <= MAX_VISION_DIM and len(image_bytes) <= 1_500_000:
            return image_bytes, mime_type
        im = im.convert("RGB")
        im.thumbnail((MAX_VISION_DIM, MAX_VISION_DIM), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=88, optimize=True)
        return buf.getvalue(), "image/jpeg"
    except Exception:
        return image_bytes, mime_type


def _preprocess_for_tesseract(image_bytes: bytes) -> bytes:
    """Convert to high-contrast grayscale and invert dark-mode screenshots for Tesseract."""
    try:
        im = Image.open(io.BytesIO(image_bytes)).convert("L")
        # Sample mean luminance via thumbnail (fast & low memory)
        thumb = im.copy()
        thumb.thumbnail((128, 128))
        pixels = list(thumb.getdata())
        mean_lum = sum(pixels) / max(len(pixels), 1)
        if mean_lum < 135:
            im = ImageOps.invert(im)
        if im.width < 1100:
            scale = min(2.0, 1200.0 / max(im.width, 1))
            im = im.resize(
                (int(im.width * scale), int(im.height * scale)),
                Image.Resampling.LANCZOS,
            )
        im = ImageOps.autocontrast(im, cutoff=2)
        im = ImageEnhance.Contrast(im).enhance(1.6)
        im = im.filter(ImageFilter.SHARPEN)
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        return buf.getvalue()
    except Exception:
        return image_bytes


def _arabic_score(text: str) -> int:
    return len(_ARABIC_CHAR_RE.findall(text or ""))


async def _extract_with_gemini(
    image_bytes: bytes,
    mime_type: str,
    api_key: str,
    client: httpx.AsyncClient | None = None,
) -> str:
    prepared_bytes, prepared_mime = _prepare_image_for_vision(image_bytes, mime_type)
    b64 = base64.b64encode(prepared_bytes).decode("ascii")
    payload: dict[str, Any] = {
        "contents": [
            {
                "parts": [
                    {"text": OCR_PROMPT},
                    {"inline_data": {"mime_type": prepared_mime, "data": b64}},
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.0,
            "maxOutputTokens": 800,
        },
    }

    own_client = client is None
    if own_client:
        client = httpx.AsyncClient(follow_redirects=True)
    try:
        for model in GEMINI_MODELS:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            try:
                res = await client.post(
                    url,
                    json=payload,
                    headers={
                        "Content-Type": "application/json",
                        "x-goog-api-key": api_key,
                    },
                    timeout=25.0,
                )
                if res.status_code != 200:
                    logger.warning("Gemini vision %s returned HTTP %s", model, res.status_code)
                    continue
                data = res.json()
                candidates = data.get("candidates") or []
                if not candidates:
                    continue
                parts = ((candidates[0].get("content") or {}).get("parts")) or []
                texts = [str(p.get("text") or "").strip() for p in parts if isinstance(p, dict)]
                joined = "\n".join(t for t in texts if t).strip()
                if joined:
                    return joined
            except Exception as exc:
                logger.warning("Gemini vision %s error: %s", model, exc)
                continue
    finally:
        if own_client:
            await client.aclose()
    return ""


async def _run_tesseract_once(tesseract_bin: str, img_bytes: bytes, psm: str = "6") -> str:
    try:
        proc = await asyncio.create_subprocess_exec(
            tesseract_bin,
            "stdin",
            "stdout",
            "-l",
            "ara+eng",
            "--psm",
            psm,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(img_bytes), timeout=20.0)
        if proc.returncode != 0:
            return ""
        text = stdout.decode("utf-8", errors="ignore").strip()
        lines = [line.strip() for line in text.splitlines() if line.strip()]
        return "\n".join(lines).strip()
    except Exception as exc:
        logger.warning("Tesseract OCR failed: %s", exc)
        return ""


async def _extract_with_tesseract(image_bytes: bytes) -> str:
    tesseract_bin = shutil.which("tesseract")
    if not tesseract_bin:
        return ""
    pre_bytes = await asyncio.to_thread(_preprocess_for_tesseract, image_bytes)
    pre_text = await _run_tesseract_once(tesseract_bin, pre_bytes, psm="6")
    if _arabic_score(pre_text) >= 8:
        return pre_text
    raw_text = await _run_tesseract_once(tesseract_bin, image_bytes, psm="6")
    if _arabic_score(raw_text) > _arabic_score(pre_text):
        return raw_text
    return pre_text or raw_text


async def extract_text_from_image(
    image_bytes: bytes,
    *,
    mime_type: str = "image/jpeg",
    suffix: str = ".jpg",
    client: httpx.AsyncClient | None = None,
) -> str:
    """Extracts raw Arabic/Quranic text or tafsir claims from an image.

    Uses Gemini Flash Vision (gemini-3.5-flash-lite / gemini-3.5-flash) when
    GEMINI_API_KEY is configured, and falls back to Pillow-preprocessed
    Arabic/English Tesseract OCR otherwise. Never invents tafsir.
    """
    if not image_bytes:
        return ""
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Image exceeds 10 MB limit")

    resolved_mime = mime_type if mime_type and mime_type.startswith("image/") else _guess_mime_from_suffix(suffix)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if api_key:
        text = await _extract_with_gemini(image_bytes, resolved_mime, api_key, client=client)
        if text:
            return text

    return await _extract_with_tesseract(image_bytes)
