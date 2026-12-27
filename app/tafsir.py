from __future__ import annotations

import asyncio
import re
from collections import OrderedDict
from typing import Any

import httpx

# Strictly allowlisted 6 Sunni tafsirs ONLY (never الكشاف, الرازي, مقاتل)
ALLOWED_TAFSIRS: list[dict[str, str | None]] = [
    {
        "key": "muyassar",
        "short": "الميسر",
        "slug": "ar-tafsir-muyassar",
        "source": "التفسير الميسر",
        "scholar": "نخبة من العلماء",
        "fallback": "ar.muyassar",
    },
    {
        "key": "saadi",
        "short": "السعدي",
        "slug": "ar-tafseer-al-saddi",
        "source": "تفسير السعدي",
        "scholar": "عبد الرحمن السعدي",
        "fallback": None,
    },
    {
        "key": "ibn_kathir",
        "short": "ابن كثير",
        "slug": "ar-tafsir-ibn-kathir",
        "source": "تفسير ابن كثير",
        "scholar": "ابن كثير",
        "fallback": None,
    },
    {
        "key": "tabari",
        "short": "الطبري",
        "slug": "ar-tafsir-al-tabari",
        "source": "تفسير الطبري",
        "scholar": "الطبري",
        "fallback": None,
    },
    {
        "key": "baghawi",
        "short": "البغوي",
        "slug": "ar-tafsir-al-baghawi",
        "source": "تفسير البغوي",
        "scholar": "البغوي",
        "fallback": "ar.baghawi",
    },
    {
        "key": "qurtubi",
        "short": "القرطبي",
        "slug": "ar-tafseer-al-qurtubi",
        "source": "تفسير القرطبي",
        "scholar": "القرطبي",
        "fallback": "ar.qurtubi",
    },
]

ALLOWED_BY_KEY: dict[str, dict[str, str | None]] = {t["key"]: t for t in ALLOWED_TAFSIRS}
ALLOWED_BY_SLUG: dict[str, dict[str, str | None]] = {t["slug"]: t for t in ALLOWED_TAFSIRS}

_CDN_BASE = "https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir"
_FALLBACK_BASE = "https://api.alquran.cloud/v1/ayah"

_CACHE: OrderedDict[str, str] = OrderedDict()
_MAX_CACHE = 1500
_WS_RE = re.compile(r"\s+")
_SENT_SPLIT_RE = re.compile(r"(?<=[.!?؟۔])\s+")


def get_allowed_tafsir(edition_or_key: str) -> dict[str, str | None] | None:
    if not edition_or_key:
        return None
    return ALLOWED_BY_KEY.get(edition_or_key) or ALLOWED_BY_SLUG.get(edition_or_key)


def _cache_set(key: str, val: str) -> None:
    if key in _CACHE:
        _CACHE.move_to_end(key)
    else:
        if len(_CACHE) >= _MAX_CACHE:
            _CACHE.popitem(last=False)
        _CACHE[key] = val


async def _fetch_json(client: httpx.AsyncClient, url: str, timeout: float = 7.0) -> dict[str, Any] | None:
    try:
        res = await client.get(url, timeout=timeout)
        if res.status_code != 200:
            return None
        data = res.json()
        return data if isinstance(data, dict) else None
    except Exception:
        return None


async def fetch_single_tafsir(
    edition_or_key: str,
    surah: int,
    ayah: int,
    client: httpx.AsyncClient | None = None,
) -> dict[str, str] | None:
    item = get_allowed_tafsir(edition_or_key)
    if not item:
        raise ValueError(f"Disallowed tafsir edition: {edition_or_key}")

    slug = str(item["slug"])
    cache_key = f"{slug}/{surah}/{ayah}"
    if cache_key in _CACHE:
        _CACHE.move_to_end(cache_key)
        return {
            "key": str(item["key"]),
            "short": str(item["short"]),
            "slug": slug,
            "source": str(item["source"]),
            "scholar": str(item["scholar"]),
            "text": _CACHE[cache_key],
        }

    own_client = client is None
    if own_client:
        client = httpx.AsyncClient(follow_redirects=True)

    try:
        text = ""
        data = await _fetch_json(client, f"{_CDN_BASE}/{slug}/{surah}/{ayah}.json", timeout=7.0)
        if data:
            text = str(data.get("text") or "").strip()

        if not text and item.get("fallback"):
            fb = await _fetch_json(
                client,
                f"{_FALLBACK_BASE}/{surah}:{ayah}/{item['fallback']}",
                timeout=7.0,
            )
            if fb and isinstance(fb.get("data"), dict):
                text = str(fb["data"].get("text") or "").strip()

        # Grouped tafsir fallback (some commentaries attach tafsir to first ayah of a passage)
        if not text and ayah > 1:
            for back in range(ayah - 1, max(0, ayah - 6), -1):
                g = await _fetch_json(client, f"{_CDN_BASE}/{slug}/{surah}/{back}.json", timeout=4.0)
                if g:
                    t = str(g.get("text") or "").strip()
                    if t:
                        text = t
                        break

        clean = _WS_RE.sub(" ", text).strip()
        if not clean:
            return None
        _cache_set(cache_key, clean)
        return {
            "key": str(item["key"]),
            "short": str(item["short"]),
            "slug": slug,
            "source": str(item["source"]),
            "scholar": str(item["scholar"]),
            "text": clean,
        }
    finally:
        if own_client:
            await client.aclose()


async def collect_allowlisted_tafsirs(
    surah: int,
    ayah: int,
    client: httpx.AsyncClient | None = None,
) -> list[dict[str, str]]:
    own_client = client is None
    if own_client:
        client = httpx.AsyncClient(follow_redirects=True)

    try:
        primary = ALLOWED_TAFSIRS[:3]
        results = await asyncio.gather(
            *(fetch_single_tafsir(str(item["key"]), surah, ayah, client=client) for item in primary),
            return_exceptions=True,
        )
        collected: list[dict[str, str]] = [
            {**r, "text": r["text"][:1200]}
            for r in results
            if isinstance(r, dict) and r.get("text")
        ]

        if len(collected) < 2:
            secondary = ALLOWED_TAFSIRS[3:]
            more = await asyncio.gather(
                *(fetch_single_tafsir(str(item["key"]), surah, ayah, client=client) for item in secondary),
                return_exceptions=True,
            )
            for m in more:
                if isinstance(m, dict) and m.get("text"):
                    collected.append({**m, "text": m["text"][:1200]})

        return collected
    finally:
        if own_client:
            await client.aclose()


def concise_excerpt(text: str, max_chars: int = 900) -> str:
    clean = _WS_RE.sub(" ", str(text or "")).strip()
    if len(clean) <= max_chars:
        return clean
    sentences = _SENT_SPLIT_RE.split(clean)
    out = ""
    for s in sentences:
        nxt = f"{out} {s}" if out else s
        if out and len(nxt) > max_chars:
            break
        out = nxt
    if len(out) > max_chars:
        cut = out.rfind(" ", 0, max_chars)
        out = (out[:cut] if cut > 40 else out[:max_chars]) + "…"
    return out
