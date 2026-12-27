from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "quran-uthmani.json"

with DATA_PATH.open("r", encoding="utf-8") as _f:
    _RAW = json.load(_f)

EDITION: str = _RAW["edition"]
SURAH_NAMES: list[str] = _RAW["names"]   # 114 Arabic surah names
SURAHS: list[list[str]] = _RAW["surahs"] # 114 arrays, 6,236 verified Uthmani verses

_MARKS_RE = re.compile(r"[\u064B-\u065F\u0670\u0640\u06D6-\u06ED\u08D3-\u08FF\u200B-\u200F\uFEFF\u06DD\u06DE]")
_NON_AR_NUM_RE = re.compile(r"[^\u0621-\u064A0-9\s]")
_WS_RE = re.compile(r"\s+")

_DIGIT_TABLE = str.maketrans(
    "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹",
    "01234567890123456789",
)


def to_western_digits(text: str) -> str:
    return str(text or "").translate(_DIGIT_TABLE)


def normalise_arabic(text: str) -> str:
    s = to_western_digits(text)
    s = _MARKS_RE.sub("", s)
    s = re.sub(r"[\u0671\u0623\u0625\u0622]", "\u0627", s)
    s = s.replace("\u0649", "\u064A")
    s = s.replace("\u0629", "\u0647")
    s = s.replace("\u0624", "\u0648")
    s = s.replace("\u0626", "\u064A")
    s = s.replace("\u0621", "")
    s = _NON_AR_NUM_RE.sub(" ", s)
    return _WS_RE.sub(" ", s).strip()


# Build normalized index of all 6,236 Uthmani verses once at import time
_NORM_SURAH_NAMES: list[str] = [
    re.sub(r"^ال", "", normalise_arabic(n)) for n in SURAH_NAMES
]
_SURAH_PATTERNS: list[tuple[int, re.Pattern[str]]] = [
    (
        i + 1,
        re.compile(rf"(?:سوره\s+)?(?:ال)?{re.escape(s_name)}\s*(?:ايه|الآيه|الايه|رقم|:)?\s*(\d{{1,3}})"),
    )
    for i, s_name in enumerate(_NORM_SURAH_NAMES)
]

_VERSES: list[dict[str, Any]] = []
_WORD_INDEX: dict[str, list[int]] = {}

for _s_idx, _arr in enumerate(SURAHS, start=1):
    for _a_idx, _text in enumerate(_arr, start=1):
        _norm = normalise_arabic(_text)
        _words = [w for w in _norm.split(" ") if len(w) >= 2]
        _v_idx = len(_VERSES)
        _VERSES.append({
            "s": _s_idx,
            "a": _a_idx,
            "text": _text,
            "norm": _norm,
            "words": _words,
            "word_set": set(_words),
        })
        for _i, _w in enumerate(_words):
            if _i + 1 < len(_words):
                _bg = f"{_w} {_words[_i + 1]}"
                _WORD_INDEX.setdefault(_bg, []).append(_v_idx)
            if len(_w) >= 4:
                _k = f"w:{_w}"
                _lst = _WORD_INDEX.setdefault(_k, [])
                if len(_lst) < 120:
                    _lst.append(_v_idx)


def get_ayah(surah: int, ayah: int) -> dict[str, Any] | None:
    try:
        s = int(surah)
        a = int(ayah)
    except (TypeError, ValueError):
        return None
    if s < 1 or s > len(SURAHS):
        return None
    if a < 1 or a > len(SURAHS[s - 1]):
        return None
    surah_name = SURAH_NAMES[s - 1]
    text = SURAHS[s - 1][a - 1]
    return {
        "surah": s,
        "ayah": a,
        "surahName": surah_name,
        "text": text,
        "refLabel": f"سورة {surah_name} · آية {a}",
        "refKey": f"{s}:{a}",
    }


def get_ayah_range(surah: int, start_ayah: int, end_ayah: int | None = None) -> dict[str, Any] | None:
    first = get_ayah(surah, start_ayah)
    if not first:
        return None
    s = first["surah"]
    start = first["ayah"]
    if not end_ayah:
        return first
    try:
        end = min(int(end_ayah), start + 2)  # cap at 3 ayahs for clean Telegram display
    except (TypeError, ValueError):
        return first
    if end <= start or end > len(SURAHS[s - 1]):
        return first
    texts = [f"{SURAHS[s - 1][a - 1]} ({a})" for a in range(start, end + 1)]
    return {
        "surah": s,
        "ayah": start,
        "endAyah": end,
        "surahName": first["surahName"],
        "text": " ".join(texts),
        "refLabel": f"سورة {first['surahName']} · الآيات {start}–{end}",
        "refKey": f"{s}:{start}",
    }


_NUM_REF_RE = re.compile(r"(?<!\d)(\d{1,3})\s*[:：/]\s*(\d{1,3})(?!\d)")
_AYAT_KURSI_RE = re.compile(r"ايه\s+الكرسي|اية\s+الكرسي")


def find_ayah_in_text(raw_text: str) -> dict[str, Any] | None:
    text = str(raw_text or "").strip()
    if not text:
        return None
    west = to_western_digits(text)
    norm = normalise_arabic(text)

    # 1. Famous verse shortcuts
    if _AYAT_KURSI_RE.search(norm):
        base = get_ayah(2, 255)
        if base:
            return {**base, "matchType": "named", "ayahStatus": "valid"}

    # 2a. Explicit numeric reference e.g. 2:255 or ١٨:١٠
    m = _NUM_REF_RE.search(west)
    if m:
        found = get_ayah(int(m.group(1)), int(m.group(2)))
        if found:
            return {**found, "matchType": "numeric_ref", "ayahStatus": "valid"}

    # 2b. Named surah + ayah number e.g. "سورة البقرة آية 255" or "البقرة 255"
    for s_num, pat in _SURAH_PATTERNS:
        m2 = pat.search(norm)
        if m2:
            found = get_ayah(s_num, int(m2.group(1)))
            if found:
                return {**found, "matchType": "named_ref", "ayahStatus": "valid"}

    # 3. Content search via bigrams & distinctive words across all 6,236 Uthmani verses
    words = [w for w in norm.split(" ") if len(w) >= 2 and not w.isdigit()]
    if len(words) < 2:
        return None

    scores: dict[int, int] = {}
    for i, w in enumerate(words):
        if i + 1 < len(words):
            bg = f"{w} {words[i + 1]}"
            hits = _WORD_INDEX.get(bg)
            if hits and len(hits) <= 80:
                weight = 5 if len(hits) <= 5 else 3
                for idx in hits:
                    scores[idx] = scores.get(idx, 0) + weight
        if len(w) >= 4:
            hits = _WORD_INDEX.get(f"w:{w}")
            if hits and len(hits) <= 60:
                weight = 2 if len(hits) <= 5 else 1
                for idx in hits:
                    scores[idx] = scores.get(idx, 0) + weight

    if not scores:
        return None

    best_idx, best_score = max(scores.items(), key=lambda kv: kv[1])
    if best_score < 4:
        return None

    v = _VERSES[best_idx]
    matched_words = sum(1 for w in words if w in v["word_set"])
    if matched_words < 2:
        return None

    coverage = matched_words / max(1, len(v["words"]))
    ayah_status = "valid" if coverage >= 0.65 else "truncated"
    base = get_ayah(v["s"], v["a"])
    if not base:
        return None
    return {
        **base,
        "matchType": "content",
        "score": best_score,
        "ayahStatus": ayah_status,
    }
