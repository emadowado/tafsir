from __future__ import annotations

import asyncio
import html
import itertools
import json
import logging
import os
import re
import secrets
from collections import OrderedDict, deque
from datetime import datetime, timezone
from typing import Any

import httpx

from .cards import generate_mizan_card_png, generate_tafsir_card_png
from .media import (
    PrivateMediaError,
    convert_bytes_to_wav_and_mp3,
    extract_social_urls,
    extract_x_urls,
    fetch_social_media,
    fetch_x_tweet,
)
from .quran import find_ayah_in_text, get_ayah, get_ayah_range, normalise_arabic
from .reciter import identify_reciter
from .tafsir import (
    ALLOWED_TAFSIRS,
    collect_allowlisted_tafsirs,
    concise_excerpt,
    fetch_single_tafsir,
    get_allowed_tafsir,
)
from .tafsir_ai import call_car_qa, call_mizan, call_shazam
from .telegram_api import TelegramClient
from .vision import MAX_IMAGE_BYTES, extract_text_from_image

logger = logging.getLogger("tafsir.handlers")

SITE_URL = "https://emadowado.github.io/tafsir/"

CLAIM_INDICATORS_RE = re.compile(
    r"(معناها|معناه|تفسيرها|تفسيره|يقصد|المقصود|يدل\s*على|يعني|سمعت|يقولون|قالوا|"
    r"هل\s*صحيح|صحيح\s*ان|صحيح\s*أن|خطأ|غلط|تحقق|الميزان|تدل\s*على|بمعنى|حكم|فتوى|معلومة|شائعة|منتشر)"
)
PURE_LOOKUP_RE = re.compile(r"^(تفسير|معنى|وش\s*معنى|اشرح|شرح|آية|اية|سورة|سوره)\s+")

WELCOME_TEXT = (
    "<b>حيّاك الله في بوت «تَــفَــسَّــر» 🌿</b>\n\n"
    "ودك تعرف تفسير آية، أو مَن القارئ، أو تتأكد من كلام وتفسير منتشر هل هو صحيح أم فيه خلل؟\n\n"
    "أرسل لي أي شيء من هذي وأجيبك فوراً من كتب التفسير المعتمدة:\n"
    "• 🔗 <b>رابط مقطع أو تغريدة</b> من تيك توك أو إنستقرام أو يوتيوب أو X\n"
    "• 🎙️ <b>المقطع المحمّل أو صوتية</b> لتلاوة\n"
    "• 🖼️ <b>صورة أو لقطة شاشة</b> لآية أو تفسير منتشر\n"
    "• 📖 <b>آية أو رقمها</b> (مثال: <code>2:255</code> أو <code>١٨:١٠</code> أو جزء من آية)\n"
    "• ⚖️ <b>كلام أو تفسير منتشر</b> للتحقق منه بـ «الميزان»"
)

LOADING_MESSAGES: tuple[str, ...] = (
    "⏳ جاري التحليل… أستغفر الله العظيم 🌿",
    "⏳ جاري التحليل… سبحان الله وبحمده 🌿",
    "⏳ جاري التحليل… الحمد لله رب العالمين 🌿",
    "⏳ جاري التحليل… سبحان الله العظيم 🌿",
    "⏳ جاري التحليل… لا إله إلا الله 🌿",
    "⏳ جاري التحليل… اللهم صلِّ وسلّم على نبينا محمد 🌿",
)
_loading_counter = itertools.count()

PRIVATE_MEDIA_REPLY = (
    "المقطع خاص أو غير متاح حالياً.\n"
    "تقدر ترسل لي المقطع نفسه هنا أو تكتب الآية / الكلام اللي فيه وبأفسّره لك فوراً 🌿"
)

PRIVATE_TWEET_REPLY = (
    "التغريدة خاصة أو محذوفة أو غير متاحة حالياً.\n"
    "تقدر تنسخ نص التغريدة هنا أو ترسل لقطة شاشة لها وبأتحقق منها لك فوراً 🌿"
)

NO_AYAH_FALLBACK_REPLY = (
    "ما قدرت أحدد الآية من رسالتك. اكتب رقم السورة والآية  أو جزء من الآية، أو أرسل صوتية/رابط مقطع وبأجيبك فوراً 🌿"
)

# In-memory LRU caches for shareable cards & recent error reports
_CARD_CACHE_MAX = 300
_MIZAN_CARD_CACHE: OrderedDict[str, dict[str, Any]] = OrderedDict()
_RECITER_CARD_CACHE: OrderedDict[str, str] = OrderedDict()
ERROR_REPORTS: deque[dict[str, Any]] = deque(maxlen=200)


def _store_mizan_card(payload: dict[str, Any]) -> str:
    cid = secrets.token_hex(4)
    _MIZAN_CARD_CACHE[cid] = payload
    _MIZAN_CARD_CACHE.move_to_end(cid)
    while len(_MIZAN_CARD_CACHE) > _CARD_CACHE_MAX:
        _MIZAN_CARD_CACHE.popitem(last=False)
    return cid


def _store_reciter_name(name: str) -> str:
    clean = str(name or "").strip()
    if not clean:
        return ""
    rid = secrets.token_hex(3)
    _RECITER_CARD_CACHE[rid] = clean
    _RECITER_CARD_CACHE.move_to_end(rid)
    while len(_RECITER_CARD_CACHE) > _CARD_CACHE_MAX:
        _RECITER_CARD_CACHE.popitem(last=False)
    return rid


def next_loading_message() -> str:
    return LOADING_MESSAGES[next(_loading_counter) % len(LOADING_MESSAGES)]


def _esc(text: str) -> str:
    return html.escape(str(text or ""), quote=False)


def _verdict_label(verdict: str) -> str:
    if verdict == "valid":
        return "✅ صحيح وموثّق"
    if verdict == "incomplete":
        return "⚠️ غير دقيق أو ناقص"
    return "❌ خطأ"


def _bottom_utility_row() -> list[dict[str, str]]:
    return [
        {"text": "🌐 افتح موقع تفسّر", "url": SITE_URL},
        {"text": "⚠️ إبلاغ عن خطأ", "callback_data": "report:err"},
    ]


def build_site_keyboard() -> dict[str, Any]:
    return {
        "inline_keyboard": [
            _bottom_utility_row(),
        ]
    }


def build_tafsir_keyboard(
    surah: int,
    ayah: int,
    active_key: str = "muyassar",
    *,
    reciter_name: str = "",
) -> dict[str, Any]:
    row1 = []
    for item in ALLOWED_TAFSIRS[:3]:
        k = str(item["key"])
        label = f"✓ {item['short']}" if k == active_key else str(item["short"])
        row1.append({"text": label, "callback_data": f"tafsir:{surah}:{ayah}:{k}"})

    row2 = []
    for item in ALLOWED_TAFSIRS[3:]:
        k = str(item["key"])
        label = f"✓ {item['short']}" if k == active_key else str(item["short"])
        row2.append({"text": label, "callback_data": f"tafsir:{surah}:{ayah}:{k}"})

    rid = _store_reciter_name(reciter_name) if reciter_name else ""
    card_cb = f"card:v:{surah}:{ayah}:{active_key}:{rid}" if rid else f"card:v:{surah}:{ayah}:{active_key}"
    row3 = [{"text": "🖼️ بطاقة للمشاركة", "callback_data": card_cb}]
    row4 = _bottom_utility_row()
    return {"inline_keyboard": [row1, row2, row3, row4]}


def build_mizan_keyboard(
    mizan_card_id: str,
    *,
    surah: int | None = None,
    ayah: int | None = None,
    active_key: str = "muyassar",
) -> dict[str, Any]:
    rows: list[list[dict[str, str]]] = []
    if surah and ayah:
        row1 = []
        for item in ALLOWED_TAFSIRS[:3]:
            k = str(item["key"])
            label = f"✓ {item['short']}" if k == active_key else str(item["short"])
            row1.append({"text": label, "callback_data": f"tafsir:{surah}:{ayah}:{k}"})
        row2 = []
        for item in ALLOWED_TAFSIRS[3:]:
            k = str(item["key"])
            label = f"✓ {item['short']}" if k == active_key else str(item["short"])
            row2.append({"text": label, "callback_data": f"tafsir:{surah}:{ayah}:{k}"})
        rows.append(row1)
        rows.append(row2)

    rows.append([{"text": "🖼️ بطاقة للمشاركة", "callback_data": f"card:m:{mizan_card_id}"}])
    rows.append(_bottom_utility_row())
    return {"inline_keyboard": rows}


def format_verse_reply(
    *,
    ayah: dict[str, Any],
    tafsir_item: dict[str, str] | None,
    reciter: dict[str, Any] | None = None,
    max_tafsir_chars: int = 1100,
) -> str:
    header_lines: list[str] = []
    if reciter and reciter.get("name"):
        conf = str(reciter.get("confidence") or "")
        if conf in ("high", "medium", "low"):
            tag = " (يُحتمل)" if conf in ("medium", "low") else ""
            header_lines.append(f"🎙️ <b>القارئ:</b> {_esc(reciter['name'])}{tag}")

    header_lines.append(f"📖 <b>{_esc(ayah['refLabel'])}</b>")

    parts = [
        "\n".join(header_lines),
        f"﴿{_esc(ayah['text'])}﴾",
    ]
    if tafsir_item and tafsir_item.get("text"):
        excerpt = concise_excerpt(tafsir_item["text"], max_chars=max_tafsir_chars)
        parts.append(f"✨ <b>{_esc(tafsir_item['source'])}:</b>\n{_esc(excerpt)}")

    return "\n\n".join(parts)


def format_mizan_reply(
    *,
    ayah: dict[str, Any],
    mizan_result: dict[str, Any],
    tafsirs: list[dict[str, str]],
) -> str:
    verdict = _verdict_label(str(mizan_result.get("verdict") or ""))
    cited = str(mizan_result.get("citedSource") or (tafsirs[0]["source"] if tafsirs else "التفسير الميسر"))
    parts = [
        f"⚖️ <b>الميزان:</b> {verdict}",
        f"📖 <b>{_esc(ayah['refLabel'])}</b>\n﴿{_esc(ayah['text'])}﴾",
    ]
    if mizan_result.get("explanation"):
        parts.append(f"💡 <b>التوضيح:</b>\n{_esc(mizan_result['explanation'])}")
    if mizan_result.get("missingPart"):
        parts.append(f"📌 <b>ما ينقص الكلام:</b>\n{_esc(mizan_result['missingPart'])}")
    parts.append(f"📚 <b>التفسير المعتمد:</b> {_esc(cited)}")
    return "\n\n".join(parts)


def _looks_like_claim(text: str, ayah_match: dict[str, Any] | None) -> bool:
    if CLAIM_INDICATORS_RE.search(text):
        return True
    if not ayah_match:
        return True
    words = [w for w in normalise_arabic(text).split(" ") if w]
    mtype = ayah_match.get("matchType")
    if mtype in ("numeric_ref", "named_ref"):
        return len(words) > 6 and not PURE_LOOKUP_RE.match(text.strip())
    if mtype == "named":
        return len(words) > 5 and not PURE_LOOKUP_RE.match(text.strip())
    verse_words = [w for w in normalise_arabic(ayah_match["text"]).split(" ") if w]
    return len(words) > len(verse_words) + 4


def _pick_best_reciter(
    reciter_id_res: dict[str, Any] | None,
    shazam_reciter: dict[str, Any] | None,
) -> dict[str, Any] | None:
    if reciter_id_res and reciter_id_res.get("name"):
        if reciter_id_res.get("confidence") in ("high", "medium", "low"):
            return reciter_id_res
    if shazam_reciter and shazam_reciter.get("name"):
        if shazam_reciter.get("confidence") in ("high", "medium"):
            return shazam_reciter
    return None


async def _run_audio_pipeline(
    *,
    wav_bytes: bytes,
    mp3_b64: str,
    caption: str = "",
) -> tuple[str, dict[str, Any]]:
    async with httpx.AsyncClient(follow_redirects=True) as client:
        reciter_task = identify_reciter(wav_bytes, client=client) if wav_bytes else asyncio.sleep(0, result=None)
        shazam_task = (
            call_shazam(audio_base64=mp3_b64, mime_type="audio/mpeg", transcript=caption[:200], client=client)
            if mp3_b64
            else asyncio.sleep(0, result=None)
        )
        reciter_res, shazam_res = await asyncio.gather(reciter_task, shazam_task, return_exceptions=True)

        if isinstance(reciter_res, Exception):
            reciter_res = None
        if isinstance(shazam_res, Exception):
            shazam_res = None

        shazam_matched = (
            isinstance(shazam_res, dict)
            and shazam_res.get("ok")
            and isinstance(shazam_res.get("result"), dict)
            and shazam_res["result"].get("matched")
        )
        shazam_data = shazam_res["result"] if shazam_matched else {}
        best_reciter = _pick_best_reciter(
            reciter_res if isinstance(reciter_res, dict) else None,
            shazam_data.get("reciter") if isinstance(shazam_data.get("reciter"), dict) else None,
        )

        # Case A: Caption has a tafsir claim -> «الميزان»
        caption_clean = caption.strip()
        caption_ayah = find_ayah_in_text(caption_clean) if caption_clean else None
        if caption_clean and CLAIM_INDICATORS_RE.search(caption_clean):
            target_ayah = caption_ayah
            if not target_ayah and shazam_matched:
                target_ayah = get_ayah(shazam_data.get("surah"), shazam_data.get("ayah"))
            if target_ayah:
                tafsirs = await collect_allowlisted_tafsirs(target_ayah["surah"], target_ayah["ayah"], client=client)
                ai = await call_mizan(
                    user_input=caption_clean,
                    claim_text=caption_clean,
                    ayah_ref=target_ayah["refLabel"],
                    uthmani_text=target_ayah["text"],
                    ayah_status=str(target_ayah.get("ayahStatus") or "valid"),
                    allowlisted_tafsirs=tafsirs,
                    client=client,
                )
                if ai.get("ok") and isinstance(ai.get("result"), dict):
                    res = ai["result"]
                    cited = str(res.get("citedSource") or (tafsirs[0]["source"] if tafsirs else "التفسير الميسر"))
                    cid = _store_mizan_card({
                        "claim": caption_clean,
                        "verdict": str(res.get("verdict") or "invalid"),
                        "explanation": str(res.get("explanation") or ""),
                        "missing_part": str(res.get("missingPart") or ""),
                        "cited": cited,
                        "surah": target_ayah["surah"],
                        "ayah": target_ayah["ayah"],
                        "ref_label": target_ayah["refLabel"],
                        "uthmani_text": target_ayah["text"],
                    })
                    return (
                        format_mizan_reply(ayah=target_ayah, mizan_result=res, tafsirs=tafsirs),
                        build_mizan_keyboard(cid, surah=target_ayah["surah"], ayah=target_ayah["ayah"]),
                    )

        # Case B: Recitation verse identified
        ayah = None
        if shazam_matched:
            ayah = get_ayah_range(
                shazam_data.get("surah"),
                shazam_data.get("ayah"),
                shazam_data.get("endAyah"),
            ) or get_ayah(shazam_data.get("surah"), shazam_data.get("ayah"))
        if not ayah and caption_ayah:
            ayah = caption_ayah

        if ayah:
            tafsir_item = await fetch_single_tafsir("muyassar", ayah["surah"], ayah["ayah"], client=client)
            if not tafsir_item:
                tafsirs = await collect_allowlisted_tafsirs(ayah["surah"], ayah["ayah"], client=client)
                tafsir_item = tafsirs[0] if tafsirs else None
            active_key = tafsir_item["key"] if tafsir_item else "muyassar"
            rec_name = str(best_reciter.get("name") or "") if best_reciter else ""
            return (
                format_verse_reply(ayah=ayah, tafsir_item=tafsir_item, reciter=best_reciter),
                build_tafsir_keyboard(ayah["surah"], ayah["ayah"], active_key, reciter_name=rec_name),
            )

        # Case C: Reciter matched even if verse wasn't clear
        if best_reciter and best_reciter.get("name"):
            conf = best_reciter.get("confidence", "")
            tag = " (يُحتمل)" if conf in ("medium", "low") else ""
            txt = (
                f"🎙️ <b>القارئ:</b> {_esc(best_reciter['name'])}{tag}\n\n"
                "ما قدرت أحدد رقم الآية بدقة من هذا المقطع — لو تكتب كلمتين من الآية بأجيب لك نصها العثماني وتفسيرها الموثّق فوراً 🌿"
            )
            return txt, build_site_keyboard()

        return (
            "ما قدرت أتعرّف على تلاوة قرآنية واضحة في المقطع.\n"
            "جرّب مقطع أوضح أو اكتب لي الآية / الكلام اللي فيه وبأفسّره لك فوراً 🌿",
            build_site_keyboard(),
        )


async def handle_text_query(
    text: str,
    *,
    force_mizan: bool = False,
    claim_display_text: str | None = None,
) -> tuple[str, dict[str, Any]]:
    clean = str(text or "").strip()
    if not clean:
        return WELCOME_TEXT, build_site_keyboard()

    display_claim = str(claim_display_text or clean).strip()

    async with httpx.AsyncClient(follow_redirects=True) as client:
        ayah_match = find_ayah_in_text(clean)

        # If not found locally, try tafsir-ai shazam transcript matching for verse fragments
        if not ayah_match and len(clean) >= 8:
            sh = await call_shazam(transcript=clean[:300], client=client)
            if sh.get("ok") and isinstance(sh.get("result"), dict) and sh["result"].get("matched"):
                r = sh["result"]
                found = get_ayah(r.get("surah"), r.get("ayah"))
                if found:
                    ayah_match = {**found, "matchType": "ai_transcript", "ayahStatus": "valid"}

        # 1. Pure verse lookup (e.g., "2:255", "١٨:١٠", "آية الكرسي", verse text)
        if ayah_match and not force_mizan and not _looks_like_claim(clean, ayah_match):
            tafsir_item = await fetch_single_tafsir("muyassar", ayah_match["surah"], ayah_match["ayah"], client=client)
            if not tafsir_item:
                tafsirs = await collect_allowlisted_tafsirs(ayah_match["surah"], ayah_match["ayah"], client=client)
                tafsir_item = tafsirs[0] if tafsirs else None
            active_key = tafsir_item["key"] if tafsir_item else "muyassar"
            return (
                format_verse_reply(ayah=ayah_match, tafsir_item=tafsir_item),
                build_tafsir_keyboard(ayah_match["surah"], ayah_match["ayah"], active_key),
            )

        # 2. Claim / misconception verification via «الميزان» (when ayah is matched)
        if ayah_match and (force_mizan or _looks_like_claim(clean, ayah_match)):
            tafsirs = await collect_allowlisted_tafsirs(ayah_match["surah"], ayah_match["ayah"], client=client)
            ai = await call_mizan(
                user_input=clean,
                claim_text=display_claim,
                ayah_ref=ayah_match["refLabel"],
                uthmani_text=ayah_match["text"],
                ayah_status=str(ayah_match.get("ayahStatus") or "valid"),
                allowlisted_tafsirs=tafsirs,
                client=client,
            )
            if ai.get("ok") and isinstance(ai.get("result"), dict):
                res = ai["result"]
                cited = str(res.get("citedSource") or (tafsirs[0]["source"] if tafsirs else "التفسير الميسر"))
                cid = _store_mizan_card({
                    "claim": display_claim,
                    "verdict": str(res.get("verdict") or "invalid"),
                    "explanation": str(res.get("explanation") or ""),
                    "missing_part": str(res.get("missingPart") or ""),
                    "cited": cited,
                    "surah": ayah_match["surah"],
                    "ayah": ayah_match["ayah"],
                    "ref_label": ayah_match["refLabel"],
                    "uthmani_text": ayah_match["text"],
                })
                return (
                    format_mizan_reply(ayah=ayah_match, mizan_result=res, tafsirs=tafsirs),
                    build_mizan_keyboard(cid, surah=ayah_match["surah"], ayah=ayah_match["ayah"]),
                )
            # Graceful fallback to verified tafsir if AI timed out
            tafsir_item = tafsirs[0] if tafsirs else None
            return (
                format_verse_reply(ayah=ayah_match, tafsir_item=tafsir_item),
                build_tafsir_keyboard(ayah_match["surah"], ayah_match["ayah"], tafsir_item["key"] if tafsir_item else "muyassar"),
            )

        # 3. General Quran claim -> «الميزان» without specific local ayah match
        if force_mizan or CLAIM_INDICATORS_RE.search(clean):
            ai = await call_mizan(
                user_input=clean,
                claim_text=display_claim,
                ayah_ref="",
                uthmani_text="",
                ayah_status="unknown",
                allowlisted_tafsirs=[],
                client=client,
            )
            if ai.get("ok") and isinstance(ai.get("result"), dict):
                res = ai["result"]
                verdict = _verdict_label(str(res.get("verdict") or ""))
                cited = str(res.get("citedSource") or "التفسير الميسر")
                parts = [f"⚖️ <b>الميزان:</b> {verdict}"]
                if res.get("explanation"):
                    parts.append(f"💡 <b>التوضيح:</b>\n{_esc(res['explanation'])}")
                if res.get("missingPart"):
                    parts.append(f"📌 <b>ما ينقص الكلام:</b>\n{_esc(res['missingPart'])}")
                if res.get("citedSource"):
                    parts.append(f"📚 <b>التفسير المعتمد:</b> {_esc(cited)}")
                cid = _store_mizan_card({
                    "claim": display_claim,
                    "verdict": str(res.get("verdict") or "invalid"),
                    "explanation": str(res.get("explanation") or ""),
                    "missing_part": str(res.get("missingPart") or ""),
                    "cited": cited,
                    "surah": None,
                    "ayah": None,
                    "ref_label": "",
                    "uthmani_text": "",
                })
                return "\n\n".join(parts), build_mizan_keyboard(cid)

        qa = await call_car_qa(question=clean, client=client)
        if qa.get("ok") and isinstance(qa.get("result"), dict):
            answer = str(qa["result"].get("answer") or qa["result"].get("explanation") or "").strip()
            if answer:
                return f"✨ {_esc(answer)}", build_site_keyboard()

        return NO_AYAH_FALLBACK_REPLY, build_site_keyboard()


async def _handle_report_error(tg: TelegramClient, cb: dict[str, Any]) -> None:
    cb_id = str(cb.get("id") or "")
    msg = cb.get("message") or {}
    chat_id = (msg.get("chat") or {}).get("id")
    message_id = msg.get("message_id")
    user_obj = cb.get("from") or {}
    username = str(user_obj.get("username") or user_obj.get("first_name") or "unknown").strip()
    reply_text = str(msg.get("text") or msg.get("caption") or "").strip()

    await tg.answer_callback_query(
        cb_id,
        "جزاك الله خيراً — تم تسجيل بلاغك للمراجعة 🌿",
        show_alert=True,
    )

    entry = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "chat_id": chat_id,
        "username": username,
        "message_id": message_id,
        "reply_text": reply_text[:500],
    }
    ERROR_REPORTS.append(entry)
    logger.warning("ERROR_REPORT %s", json.dumps(entry, ensure_ascii=False))

    admin_chat_raw = os.getenv("ADMIN_CHAT_ID", "").strip()
    if admin_chat_raw:
        try:
            admin_chat_id = int(admin_chat_raw)
            handle_disp = f"@{username}" if user_obj.get("username") else username
            alert_text = (
                f"⚠️ <b>بلاغ عن خطأ في بوت تفسّر</b>\n"
                f"👤 المستخدم: {_esc(handle_disp)} (chat: <code>{chat_id}</code>)\n"
                f"💬 الرسالة #{message_id}:\n{_esc(reply_text[:400])}"
            )
            await tg.send_message(admin_chat_id, alert_text)
        except Exception as exc:
            logger.debug("Non-fatal error forwarding ERROR_REPORT to ADMIN_CHAT_ID: %s", exc)


async def _handle_card_callback(tg: TelegramClient, cb: dict[str, Any], data: str) -> None:
    cb_id = str(cb.get("id") or "")
    msg = cb.get("message") or {}
    chat_id = (msg.get("chat") or {}).get("id")
    message_id = msg.get("message_id")

    parts = data.split(":")
    if len(parts) >= 5 and parts[1] == "v":
        surah_s, ayah_s, edition_key = parts[2], parts[3], parts[4]
        rec_id = parts[5] if len(parts) >= 6 else ""
        allowed = get_allowed_tafsir(edition_key) or get_allowed_tafsir("muyassar")
        ayah = get_ayah(surah_s, ayah_s)
        if not ayah or not allowed:
            await tg.answer_callback_query(cb_id, "الآية غير موجودة")
            return

        await tg.answer_callback_query(cb_id, "جاري تصميم البطاقة... 🌿")
        if not chat_id:
            return

        await tg.send_chat_action(chat_id, "upload_photo")
        tafsir_item = await fetch_single_tafsir(str(allowed["key"]), ayah["surah"], ayah["ayah"])
        if not tafsir_item:
            tafsirs = await collect_allowlisted_tafsirs(ayah["surah"], ayah["ayah"])
            tafsir_item = tafsirs[0] if tafsirs else None

        reciter_name = _RECITER_CARD_CACHE.get(rec_id, "") if rec_id else ""
        if not reciter_name:
            existing_text = str(msg.get("text") or "")
            m_rec = re.search(r"القارئ:\s*(.+)", existing_text)
            if m_rec:
                reciter_name = m_rec.group(1).replace("(يُحتمل)", "").strip()

        try:
            png_bytes = await generate_tafsir_card_png(
                ref_label=ayah["refLabel"],
                uthmani_text=ayah["text"],
                tafsir_source=tafsir_item["source"] if tafsir_item else str(allowed["source"]),
                tafsir_text=tafsir_item["text"] if tafsir_item else "",
                reciter_name=reciter_name,
            )
            caption = f"🖼️ <b>{_esc(ayah['refLabel'])}</b> — {_esc(tafsir_item['source'] if tafsir_item else allowed['source'])}\n@Tafasar_bot"
            await tg.send_photo(
                chat_id,
                png_bytes,
                filename=f"tafsir-{ayah['surah']}-{ayah['ayah']}.png",
                caption=caption,
                reply_to_message_id=message_id,
            )
        except Exception as exc:
            logger.exception("Error generating Tafsir card: %s", exc)
            await tg.send_message(
                chat_id,
                "صار خلل بسيط أثناء تصميم البطاقة. جرّب مرة ثانية 🌿",
                reply_to_message_id=message_id,
            )
        return

    if len(parts) == 3 and parts[1] == "m":
        cid = parts[2]
        item = _MIZAN_CARD_CACHE.get(cid)
        if not item:
            await tg.answer_callback_query(
                cb_id,
                "انتهت صلاحية البطاقة — أعد إرسال الكلام لتوليدها من جديد 🌿",
                show_alert=True,
            )
            return

        await tg.answer_callback_query(cb_id, "جاري تصميم البطاقة... 🌿")
        if not chat_id:
            return

        await tg.send_chat_action(chat_id, "upload_photo")
        try:
            png_bytes = await generate_mizan_card_png(
                claim_text=str(item.get("claim") or ""),
                verdict=str(item.get("verdict") or "invalid"),
                explanation=str(item.get("explanation") or ""),
                cited_source=str(item.get("cited") or "التفسير الميسر"),
                ref_label=str(item.get("ref_label") or ""),
                uthmani_text=str(item.get("uthmani_text") or ""),
                missing_part=str(item.get("missing_part") or ""),
            )
            ref_part = f" — {_esc(item['ref_label'])}" if item.get("ref_label") else ""
            caption = f"⚖️ <b>الميزان</b>{ref_part}\n@Tafasar_bot"
            await tg.send_photo(
                chat_id,
                png_bytes,
                filename=f"mizan-{cid}.png",
                caption=caption,
                reply_to_message_id=message_id,
            )
        except Exception as exc:
            logger.exception("Error generating Mizan card: %s", exc)
            await tg.send_message(
                chat_id,
                "صار خلل بسيط أثناء تصميم البطاقة. جرّب مرة ثانية 🌿",
                reply_to_message_id=message_id,
            )
        return

    await tg.answer_callback_query(cb_id, "طلب غير صالح")


async def handle_callback_query(tg: TelegramClient, cb: dict[str, Any]) -> None:
    cb_id = str(cb.get("id") or "")
    data = str(cb.get("data") or "")
    msg = cb.get("message") or {}
    chat_id = (msg.get("chat") or {}).get("id")
    message_id = msg.get("message_id")

    if data == "report:err":
        await _handle_report_error(tg, cb)
        return

    if data.startswith("card:"):
        await _handle_card_callback(tg, cb, data)
        return

    # Always acknowledge callback immediately so Telegram clears the spinner
    if not data.startswith("tafsir:"):
        await tg.answer_callback_query(cb_id)
        return

    parts = data.split(":")
    if len(parts) != 4:
        await tg.answer_callback_query(cb_id, "طلب غير صالح")
        return

    _, surah_s, ayah_s, edition_key = parts
    allowed = get_allowed_tafsir(edition_key)
    if not allowed:
        await tg.answer_callback_query(cb_id, "هذا التفسير غير معتمد في تفسّر", show_alert=True)
        return

    ayah = get_ayah(surah_s, ayah_s)
    if not ayah:
        await tg.answer_callback_query(cb_id, "الآية غير موجودة")
        return

    await tg.answer_callback_query(cb_id, f"جاري عرض {allowed['source']}...")

    if not chat_id or not message_id:
        return

    tafsir_item = await fetch_single_tafsir(str(allowed["key"]), ayah["surah"], ayah["ayah"])
    if not tafsir_item:
        await tg.answer_callback_query(cb_id, f"لم يتوفر نص {allowed['source']} لهذه الآية")
        return

    # Preserve reciter line if present in original message
    existing_text = str(msg.get("text") or "")
    reciter: dict[str, Any] | None = None
    reciter_name = ""
    m_rec = re.search(r"القارئ:\s*(.+)", existing_text)
    if m_rec:
        raw_name = m_rec.group(1).strip()
        is_maybe = "(يُحتمل)" in raw_name
        clean_name = raw_name.replace("(يُحتمل)", "").strip()
        if clean_name:
            reciter_name = clean_name
            reciter = {"name": clean_name, "confidence": "medium" if is_maybe else "high"}

    new_text = format_verse_reply(ayah=ayah, tafsir_item=tafsir_item, reciter=reciter)
    kb = build_tafsir_keyboard(ayah["surah"], ayah["ayah"], str(allowed["key"]), reciter_name=reciter_name)
    await tg.edit_message_text(chat_id, message_id, new_text, reply_markup=kb)


async def handle_message(tg: TelegramClient, msg: dict[str, Any]) -> None:
    chat = msg.get("chat") or {}
    chat_id = chat.get("id")
    message_id = msg.get("message_id")
    if not chat_id:
        return

    text = str(msg.get("text") or "").strip()
    caption = str(msg.get("caption") or "").strip()

    # 1. Commands: /start, /help
    if text.startswith("/start") or text.startswith("/help"):
        await tg.send_message(chat_id, WELCOME_TEXT, reply_markup=build_site_keyboard())
        return

    # 2. Voice / Audio / Video / Video Note
    media_obj = msg.get("voice") or msg.get("audio") or msg.get("video") or msg.get("video_note")
    if isinstance(media_obj, dict) and media_obj.get("file_id"):
        await tg.send_chat_action(chat_id, "typing")
        status_res = await tg.send_message(
            chat_id,
            next_loading_message(),
            reply_to_message_id=message_id,
        )
        status_msg_id = ((status_res.get("result") or {}).get("message_id")) if isinstance(status_res, dict) else None

        try:
            raw_bytes, suffix = await tg.download_file(str(media_obj["file_id"]))
            wav_bytes, mp3_b64 = await convert_bytes_to_wav_and_mp3(raw_bytes, suffix=suffix)
            reply_text, kb = await _run_audio_pipeline(wav_bytes=wav_bytes, mp3_b64=mp3_b64, caption=caption)
        except ValueError:
            reply_text = "حجم الملف أكبر من الحد المسموح (20 ميجا). أرسل مقطعاً أقصر من 25 ثانية وبأحلله لك فوراً 🌿"
            kb = build_site_keyboard()
        except Exception as exc:
            logger.exception("Error processing Telegram media: %s", exc)
            reply_text = "صار خلل بسيط أثناء تحليل المقطع. جرّب ترسله مرة ثانية أو اكتب الآية وبأجيبك فوراً 🌿"
            kb = build_site_keyboard()

        if status_msg_id:
            await tg.edit_message_text(chat_id, status_msg_id, reply_text, reply_markup=kb)
        else:
            await tg.send_message(chat_id, reply_text, reply_markup=kb, reply_to_message_id=message_id)
        return

    # 3. Photos / Screenshots (photo array or image document)
    photo_file_id = ""
    photo_mime = "image/jpeg"
    photo_size = 0
    photos = msg.get("photo")
    if isinstance(photos, list) and photos:
        best_photo = photos[-1]
        if isinstance(best_photo, dict) and best_photo.get("file_id"):
            photo_file_id = str(best_photo["file_id"])
            photo_size = int(best_photo.get("file_size") or 0)
    else:
        doc = msg.get("document")
        if isinstance(doc, dict) and doc.get("file_id"):
            doc_mime = str(doc.get("mime_type") or "").lower()
            if doc_mime.startswith("image/"):
                photo_file_id = str(doc["file_id"])
                photo_mime = doc_mime
                photo_size = int(doc.get("file_size") or 0)

    if photo_file_id:
        await tg.send_chat_action(chat_id, "typing")
        status_res = await tg.send_message(
            chat_id,
            next_loading_message(),
            reply_to_message_id=message_id,
        )
        status_msg_id = ((status_res.get("result") or {}).get("message_id")) if isinstance(status_res, dict) else None

        try:
            if photo_size > MAX_IMAGE_BYTES:
                raise ValueError("Image exceeds 10 MB limit")
            raw_bytes, suffix = await tg.download_file(photo_file_id)
            if len(raw_bytes) > MAX_IMAGE_BYTES:
                raise ValueError("Image exceeds 10 MB limit")
            extracted = await extract_text_from_image(raw_bytes, mime_type=photo_mime, suffix=suffix)
            merged_text = "\n".join(x for x in (caption, extracted) if x).strip()
            if merged_text:
                reply_text, kb = await handle_text_query(merged_text)
            else:
                reply_text = (
                    "ما قدرت أقرأ آية أو نص واضح في الصورة. "
                    "جرّب ترسل صورة أوضح أو اكتب الآية / الكلام اللي فيها وبأجيبك فوراً 🌿"
                )
                kb = build_site_keyboard()
        except ValueError:
            reply_text = "حجم الصورة أكبر من الحد المسموح (10 ميجا). أرسل صورة أصغر وبأحللها لك فوراً 🌿"
            kb = build_site_keyboard()
        except Exception as exc:
            logger.exception("Error processing Telegram photo: %s", exc)
            reply_text = "صار خلل بسيط أثناء قراءة الصورة. جرّب ترسلها مرة ثانية أو اكتب الآية وبأجيبك فوراً 🌿"
            kb = build_site_keyboard()

        if status_msg_id:
            await tg.edit_message_text(chat_id, status_msg_id, reply_text, reply_markup=kb)
        else:
            await tg.send_message(chat_id, reply_text, reply_markup=kb, reply_to_message_id=message_id)
        return

    # 4a. X / Twitter tweet URLs
    combined = text or caption
    x_urls = extract_x_urls(combined)
    if x_urls:
        x_url = x_urls[0]
        extra_caption = combined.replace(x_url, "").strip()
        await tg.send_chat_action(chat_id, "typing")
        status_res = await tg.send_message(
            chat_id,
            next_loading_message(),
            reply_to_message_id=message_id,
        )
        status_msg_id = ((status_res.get("result") or {}).get("message_id")) if isinstance(status_res, dict) else None

        try:
            tweet = await fetch_x_tweet(x_url)
            tweet_text = str(tweet.get("text") or "").strip()
            has_video = bool(tweet.get("has_video"))

            if tweet_text:
                merged_claim = "\n".join(x for x in (tweet_text, extra_caption) if x).strip()
                reply_text, kb = await handle_text_query(
                    merged_claim,
                    force_mizan=True,
                    claim_display_text=tweet_text,
                )
            elif has_video:
                fetched = await fetch_social_media(x_url)
                merged_cap = " ".join(x for x in (extra_caption, fetched.get("caption", "")) if x).strip()
                reply_text, kb = await _run_audio_pipeline(
                    wav_bytes=fetched.get("wav_bytes") or b"",
                    mp3_b64=fetched.get("mp3_b64") or "",
                    caption=merged_cap,
                )
            else:
                reply_text, kb = PRIVATE_TWEET_REPLY, build_site_keyboard()
        except PrivateMediaError:
            reply_text, kb = PRIVATE_TWEET_REPLY, build_site_keyboard()
        except Exception as exc:
            logger.exception("Error processing X URL %s: %s", x_url, exc)
            reply_text, kb = PRIVATE_TWEET_REPLY, build_site_keyboard()

        if status_msg_id:
            await tg.edit_message_text(chat_id, status_msg_id, reply_text, reply_markup=kb)
        else:
            await tg.send_message(chat_id, reply_text, reply_markup=kb, reply_to_message_id=message_id)
        return

    # 4b. Social URLs (TikTok, Instagram, YouTube) in text or caption
    urls = extract_social_urls(combined)
    if urls:
        url = urls[0]
        extra_caption = combined.replace(url, "").strip()
        await tg.send_chat_action(chat_id, "typing")
        status_res = await tg.send_message(
            chat_id,
            next_loading_message(),
            reply_to_message_id=message_id,
        )
        status_msg_id = ((status_res.get("result") or {}).get("message_id")) if isinstance(status_res, dict) else None

        try:
            fetched = await fetch_social_media(url)
            merged_cap = " ".join(x for x in (extra_caption, fetched.get("caption", "")) if x).strip()
            wav_bytes = fetched.get("wav_bytes") or b""
            mp3_b64 = fetched.get("mp3_b64") or ""
            if wav_bytes or mp3_b64:
                reply_text, kb = await _run_audio_pipeline(
                    wav_bytes=wav_bytes,
                    mp3_b64=mp3_b64,
                    caption=merged_cap,
                )
            elif merged_cap:
                reply_text, kb = await handle_text_query(merged_cap)
            else:
                reply_text, kb = PRIVATE_MEDIA_REPLY, build_site_keyboard()
        except PrivateMediaError:
            reply_text, kb = PRIVATE_MEDIA_REPLY, build_site_keyboard()
        except Exception as exc:
            logger.exception("Error processing social URL %s: %s", url, exc)
            reply_text, kb = PRIVATE_MEDIA_REPLY, build_site_keyboard()

        if status_msg_id:
            await tg.edit_message_text(chat_id, status_msg_id, reply_text, reply_markup=kb)
        else:
            await tg.send_message(chat_id, reply_text, reply_markup=kb, reply_to_message_id=message_id)
        return

    # 5. Plain text queries (surah:ayah, verse fragment, claim, or question)
    if combined:
        await tg.send_chat_action(chat_id, "typing")
        status_res = await tg.send_message(
            chat_id,
            next_loading_message(),
            reply_to_message_id=message_id,
        )
        status_msg_id = ((status_res.get("result") or {}).get("message_id")) if isinstance(status_res, dict) else None

        try:
            reply_text, kb = await handle_text_query(combined)
        except Exception as exc:
            logger.exception("Error processing text query: %s", exc)
            reply_text = "صار خلل بسيط أثناء التحليل. جرّب ترسل رسالتك مرة ثانية وبأجيبك فوراً 🌿"
            kb = build_site_keyboard()

        if status_msg_id:
            await tg.edit_message_text(chat_id, status_msg_id, reply_text, reply_markup=kb)
        else:
            await tg.send_message(chat_id, reply_text, reply_markup=kb, reply_to_message_id=message_id)


async def process_update(tg: TelegramClient, update: dict[str, Any]) -> None:
    try:
        if "callback_query" in update and isinstance(update["callback_query"], dict):
            await handle_callback_query(tg, update["callback_query"])
        elif "message" in update and isinstance(update["message"], dict):
            await handle_message(tg, update["message"])
    except Exception as exc:
        logger.exception("Unhandled error in process_update: %s", exc)
