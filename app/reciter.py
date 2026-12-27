from __future__ import annotations

import asyncio
import logging
import os
from typing import Any

import httpx

logger = logging.getLogger("tafsir.reciter")

RECITER_ID_URL = os.getenv(
    "RECITER_ID_URL",
    "https://tafsir-reciter-id.onrender.com",
).rstrip("/")


async def identify_reciter(
    wav_bytes: bytes,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any] | None:
    """
    Calls tafsir-reciter-id (/identify) with 16kHz mono WAV bytes.
    Retries once on Render free-tier cold-start timeouts or 502/503/504 responses.
    Returns normalized reciter dict or None if unavailable/unmatched.
    """
    if not wav_bytes:
        return None

    own_client = client is None
    if own_client:
        client = httpx.AsyncClient(follow_redirects=True)

    url = f"{RECITER_ID_URL}/identify"
    timeouts = (45.0, 50.0)

    try:
        for attempt, timeout in enumerate(timeouts):
            try:
                res = await client.post(
                    url,
                    files={"file": ("clip.wav", wav_bytes, "audio/wav")},
                    timeout=timeout,
                )
                if res.status_code in (502, 503, 504) and attempt == 0:
                    logger.info("reciter-id returned %s (cold start?), retrying once", res.status_code)
                    await asyncio.sleep(2.0)
                    continue
                if res.status_code != 200:
                    logger.warning("reciter-id HTTP %s", res.status_code)
                    return None
                data = res.json()
                if not isinstance(data, dict) or not data.get("ok"):
                    return None
                rec = data.get("reciter")
                if not isinstance(rec, dict) or not rec.get("name"):
                    return None
                return {
                    "name": str(rec["name"]),
                    "confidence": str(rec.get("confidence") or "unknown"),
                    "score": float(rec.get("score") or 0.0),
                    "alternatives": list(rec.get("alternatives") or []),
                }
            except (httpx.TimeoutException, httpx.ConnectError) as exc:
                if attempt == 0:
                    logger.info("reciter-id timeout/connect (%s), retrying once", exc)
                    await asyncio.sleep(1.5)
                    continue
                logger.warning("reciter-id failed after retry: %s", exc)
                return None
            except Exception as exc:
                logger.warning("reciter-id unexpected error: %s", exc)
                return None
        return None
    finally:
        if own_client:
            await client.aclose()
