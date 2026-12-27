from __future__ import annotations

import os
from typing import Any

import httpx

TAFSIR_AI_URL = os.getenv(
    "TAFSIR_AI_URL",
    "https://vgtfydjgxmevzujhqngb.supabase.co/functions/v1/tafsir-ai",
)
DEFAULT_ORIGIN = "https://emadowado.github.io"


async def _post_tafsir_ai(
    payload: dict[str, Any],
    timeout: float = 45.0,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    own_client = client is None
    if own_client:
        client = httpx.AsyncClient(follow_redirects=True)
    try:
        res = await client.post(
            TAFSIR_AI_URL,
            json=payload,
            headers={
                "Content-Type": "application/json",
                "Origin": DEFAULT_ORIGIN,
            },
            timeout=timeout,
        )
        try:
            data = res.json()
            if not isinstance(data, dict):
                data = {"ok": False, "error": f"HTTP {res.status_code}"}
        except Exception:
            data = {"ok": False, "error": f"HTTP {res.status_code}"}
        return {"status": res.status_code, **data}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    finally:
        if own_client:
            await client.aclose()


async def call_mizan(
    *,
    user_input: str,
    claim_text: str,
    ayah_ref: str,
    uthmani_text: str,
    ayah_status: str = "valid",
    allowlisted_tafsirs: list[dict[str, str]] | None = None,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    tafsir_payload = [
        {"source": t["source"], "scholar": t["scholar"], "text": t["text"]}
        for t in (allowlisted_tafsirs or [])
    ]
    return await _post_tafsir_ai(
        {
            "mode": "mizan",
            "userInput": user_input,
            "claimText": claim_text or user_input,
            "ayahRef": ayah_ref,
            "uthmaniText": uthmani_text,
            "ayahStatus": ayah_status,
            "allowlistedTafsirs": tafsir_payload,
        },
        timeout=45.0,
        client=client,
    )


async def call_car_qa(
    *,
    question: str,
    ayah_ref: str = "",
    uthmani_text: str = "",
    allowlisted_tafsirs: list[dict[str, str]] | None = None,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    tafsir_payload = [
        {"source": t["source"], "scholar": t["scholar"], "text": t["text"]}
        for t in (allowlisted_tafsirs or [])
    ]
    return await _post_tafsir_ai(
        {
            "mode": "car_qa",
            "question": question,
            "ayahRef": ayah_ref,
            "uthmaniText": uthmani_text,
            "allowlistedTafsirs": tafsir_payload,
        },
        timeout=45.0,
        client=client,
    )


async def call_shazam(
    *,
    audio_base64: str = "",
    mime_type: str = "audio/mpeg",
    transcript: str = "",
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    return await _post_tafsir_ai(
        {
            "mode": "shazam",
            "audioBase64": audio_base64,
            "mimeType": mime_type,
            "transcript": transcript,
        },
        timeout=55.0,
        client=client,
    )
