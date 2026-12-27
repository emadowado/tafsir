from __future__ import annotations

import asyncio
import os
import struct
import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.cards import render_mizan_card_png, render_tafsir_card_png
from app.handlers import (
    ERROR_REPORTS,
    LOADING_MESSAGES,
    NO_AYAH_FALLBACK_REPLY,
    handle_callback_query,
    handle_message,
    handle_text_query,
    next_loading_message,
)
from app.main import app
from app.media import extract_social_urls, extract_x_urls, parse_x_tweet_url
from app.quran import find_ayah_in_text, get_ayah
from app.tafsir import ALLOWED_TAFSIRS, get_allowed_tafsir
from app.telegram_api import TelegramClient

FORBIDDEN_ATTRIBUTION = ("alquran.cloud", "quran.com", "jsdelivr", "spa5k", "supabase")


class DummyTelegram(TelegramClient):
    def __init__(self, download_payload: tuple[bytes, str] = (b"fake-bytes", ".jpg")) -> None:
        super().__init__(token="dummy-token")
        self.sent: list[dict] = []
        self.edited: list[dict] = []
        self.callbacks: list[dict] = []
        self.actions: list[dict] = []
        self.photos: list[dict] = []
        self._download_payload = download_payload

    async def send_chat_action(self, chat_id: int, action: str = "typing"):
        self.actions.append({"chat_id": chat_id, "action": action})
        return {"ok": True}

    async def send_message(self, chat_id: int, text: str, **kwargs):
        self.sent.append({"chat_id": chat_id, "text": text, **kwargs})
        return {"ok": True, "result": {"message_id": 100 + len(self.sent)}}

    async def send_photo(self, chat_id: int, photo_bytes: bytes, **kwargs):
        self.photos.append({"chat_id": chat_id, "bytes": photo_bytes, **kwargs})
        return {"ok": True, "result": {"message_id": 200 + len(self.photos)}}

    async def edit_message_text(self, chat_id: int, message_id: int, text: str, **kwargs):
        self.edited.append({"chat_id": chat_id, "message_id": message_id, "text": text, **kwargs})
        return {"ok": True}

    async def answer_callback_query(self, callback_query_id: str, text: str = "", show_alert: bool = False):
        self.callbacks.append({"id": callback_query_id, "text": text, "show_alert": show_alert})
        return {"ok": True}

    async def download_file(self, file_id: str) -> tuple[bytes, str]:
        return self._download_payload


class TafsirTelegramBotTests(unittest.TestCase):
    def test_health_endpoint(self) -> None:
        os.environ.pop("TELEGRAM_BOT_TOKEN", None)
        with TestClient(app) as client:
            r = client.get("/health")
            self.assertEqual(r.status_code, 200)
            body = r.json()
            self.assertEqual(body["status"], "ok")
            self.assertEqual(body["service"], "tafsir-telegram-bot")
            self.assertFalse(body["webhook_ready"])

    def test_webhook_secret_validation(self) -> None:
        os.environ["TELEGRAM_WEBHOOK_SECRET"] = "test-secret-xyz-123"
        try:
            with TestClient(app) as client:
                # Missing header -> 403
                r1 = client.post("/webhook", json={"update_id": 9001})
                self.assertEqual(r1.status_code, 403)

                # Wrong header -> 403
                r2 = client.post(
                    "/telegram/webhook",
                    json={"update_id": 9002},
                    headers={"X-Telegram-Bot-Api-Secret-Token": "wrong"},
                )
                self.assertEqual(r2.status_code, 403)

                # Correct header -> 200
                r3 = client.post(
                    "/webhook",
                    json={"update_id": 9003},
                    headers={"X-Telegram-Bot-Api-Secret-Token": "test-secret-xyz-123"},
                )
                self.assertEqual(r3.status_code, 200)
                self.assertTrue(r3.json()["ok"])
        finally:
            os.environ.pop("TELEGRAM_WEBHOOK_SECRET", None)

    def test_start_command(self) -> None:
        tg = DummyTelegram()
        asyncio.run(handle_message(tg, {"chat": {"id": 42}, "message_id": 1, "text": "/start"}))
        self.assertEqual(len(tg.sent), 1)
        msg = tg.sent[0]
        self.assertIn("تَــفَــسَّــر", msg["text"])
        self.assertIn("صورة أو لقطة شاشة", msg["text"])
        self.assertNotIn("هبد", msg["text"])
        buttons = msg["reply_markup"]["inline_keyboard"]
        self.assertEqual(buttons[0][0]["url"], "https://emadowado.github.io/tafsir/")

    def test_verse_lookup_2_255_and_arabic_digits(self) -> None:
        # 2:255
        text, kb = asyncio.run(handle_text_query("2:255"))
        expected_uthmani = get_ayah(2, 255)["text"]
        self.assertIn("سورة البقرة · آية 255", text)
        self.assertIn(expected_uthmani, text)
        self.assertIn("التفسير الميسر", text)
        for bad in FORBIDDEN_ATTRIBUTION:
            self.assertNotIn(bad, text.lower())
        # Check inline buttons for switching tafsir
        cb_datas = [btn.get("callback_data") for row in kb["inline_keyboard"] for btn in row if "callback_data" in btn]
        self.assertIn("tafsir:2:255:muyassar", cb_datas)
        self.assertIn("tafsir:2:255:saadi", cb_datas)
        self.assertIn("tafsir:2:255:ibn_kathir", cb_datas)

        # Arabic digits ١٨:١٠
        ayah_18_10 = find_ayah_in_text("١٨:١٠")
        self.assertIsNotNone(ayah_18_10)
        self.assertEqual(ayah_18_10["refKey"], "18:10")

    def test_callback_tafsir_switch_and_allowlist(self) -> None:
        self.assertEqual(len(ALLOWED_TAFSIRS), 6)
        for disallowed in ("kashaf", "razi", "muqatil", "ar-tafsir-al-kashaf"):
            self.assertIsNone(get_allowed_tafsir(disallowed))

        tg = DummyTelegram()
        # Allowed switch to السعدي
        cb_ok = {
            "id": "cb1",
            "data": "tafsir:2:255:saadi",
            "message": {
                "chat": {"id": 42},
                "message_id": 55,
                "text": "🎙️ القارئ: مشاري راشد العفاسي\n📖 سورة البقرة · آية 255",
            },
        }
        asyncio.run(handle_callback_query(tg, cb_ok))
        self.assertEqual(len(tg.callbacks), 1)
        self.assertEqual(len(tg.edited), 1)
        edited = tg.edited[0]
        self.assertIn("مشاري راشد العفاسي", edited["text"])
        self.assertIn("تفسير السعدي", edited["text"])
        self.assertIn(get_ayah(2, 255)["text"], edited["text"])
        for bad in FORBIDDEN_ATTRIBUTION:
            self.assertNotIn(bad, edited["text"].lower())

        # Disallowed tafsir rejected
        tg2 = DummyTelegram()
        cb_bad = {
            "id": "cb2",
            "data": "tafsir:2:255:kashaf",
            "message": {"chat": {"id": 42}, "message_id": 55, "text": ""},
        }
        asyncio.run(handle_callback_query(tg2, cb_bad))
        self.assertEqual(len(tg2.callbacks), 1)
        self.assertTrue(tg2.callbacks[0]["show_alert"])
        self.assertEqual(len(tg2.edited), 0)

    def test_social_url_extraction(self) -> None:
        urls = extract_social_urls(
            "شوف هذا https://vt.tiktok.com/ZS12345/ و https://www.instagram.com/reel/ABC123/ و https://youtu.be/dQw4w9WgXcQ"
        )
        self.assertEqual(len(urls), 3)

    def test_rotating_dhikr_loading_messages_for_all_request_types(self) -> None:
        # Rotation cycles through distinct dhikr messages
        seen = [next_loading_message() for _ in range(len(LOADING_MESSAGES))]
        self.assertEqual(len(set(seen)), len(LOADING_MESSAGES))
        for m in seen:
            self.assertIn("جاري التحليل", m)

        # 1. Plain text query sends dhikr loading message then edits with verified result
        tg_text = DummyTelegram()
        asyncio.run(handle_message(tg_text, {"chat": {"id": 10}, "message_id": 1, "text": "2:255"}))
        self.assertEqual(len(tg_text.sent), 1)
        self.assertIn(tg_text.sent[0]["text"], LOADING_MESSAGES)
        self.assertEqual(len(tg_text.edited), 1)
        self.assertIn(get_ayah(2, 255)["text"], tg_text.edited[0]["text"])

        # 2. Voice media sends dhikr loading message
        tg_media = DummyTelegram()
        with patch("app.handlers.convert_bytes_to_wav_and_mp3", new=AsyncMock(return_value=(b"wav", "b64"))), \
             patch("app.handlers._run_audio_pipeline", new=AsyncMock(return_value=("ok-audio", {"inline_keyboard": []}))):
            asyncio.run(
                handle_message(
                    tg_media,
                    {"chat": {"id": 10}, "message_id": 2, "voice": {"file_id": "v1"}},
                )
            )
        self.assertEqual(len(tg_media.sent), 1)
        self.assertIn(tg_media.sent[0]["text"], LOADING_MESSAGES)
        self.assertEqual(tg_media.edited[0]["text"], "ok-audio")

        # 3. Social URL sends dhikr loading message
        tg_url = DummyTelegram()
        with patch("app.handlers.fetch_social_media", new=AsyncMock(return_value={"wav_bytes": b"", "mp3_b64": "", "caption": "2:255"})):
            asyncio.run(
                handle_message(
                    tg_url,
                    {"chat": {"id": 10}, "message_id": 3, "text": "https://vt.tiktok.com/ZS12345/"},
                )
            )
        self.assertEqual(len(tg_url.sent), 1)
        self.assertIn(tg_url.sent[0]["text"], LOADING_MESSAGES)
        self.assertIn(get_ayah(2, 255)["text"], tg_url.edited[0]["text"])

    def test_photo_screenshot_lookup_and_mizan_routing(self) -> None:
        # Photo with verse reference extracted -> verified Uthmani lookup
        tg_photo = DummyTelegram(download_payload=(b"\xff\xd8\xff\xe0fakejpg", ".jpg"))
        with patch("app.handlers.extract_text_from_image", new=AsyncMock(return_value="سورة البقرة 2:255")):
            asyncio.run(
                handle_message(
                    tg_photo,
                    {
                        "chat": {"id": 20},
                        "message_id": 7,
                        "photo": [{"file_id": "small"}, {"file_id": "large", "file_size": 5000}],
                    },
                )
            )
        self.assertEqual(len(tg_photo.sent), 1)
        self.assertIn(tg_photo.sent[0]["text"], LOADING_MESSAGES)
        self.assertEqual(len(tg_photo.edited), 1)
        self.assertIn(get_ayah(2, 255)["text"], tg_photo.edited[0]["text"])
        self.assertIn("التفسير الميسر", tg_photo.edited[0]["text"])

        # Image document with empty OCR -> clean Arabic fallback
        tg_empty = DummyTelegram(download_payload=(b"\x89PNGfake", ".png"))
        with patch("app.handlers.extract_text_from_image", new=AsyncMock(return_value="")):
            asyncio.run(
                handle_message(
                    tg_empty,
                    {
                        "chat": {"id": 20},
                        "message_id": 8,
                        "document": {"file_id": "doc1", "mime_type": "image/png", "file_size": 2000},
                    },
                )
            )
        self.assertEqual(len(tg_empty.sent), 1)
        self.assertIn(tg_empty.sent[0]["text"], LOADING_MESSAGES)
        self.assertIn("ما قدرت أقرأ آية", tg_empty.edited[0]["text"])


    def test_tafsir_and_mizan_card_png_generation(self) -> None:
        ayah = get_ayah(2, 255)
        png_tafsir = render_tafsir_card_png(
            ref_label=ayah["refLabel"],
            uthmani_text=ayah["text"],
            tafsir_source="التفسير الميسر",
            tafsir_text="الله الذي لا معبود بحق سواه، الحيّ القيوم القائم بتدبير خلقه.",
            reciter_name="مشاري راشد العفاسي",
        )
        self.assertTrue(png_tafsir.startswith(b"\x89PNG\r\n\x1a\n"))
        w1, h1 = struct.unpack(">II", png_tafsir[16:24])
        self.assertEqual((w1, h1), (1080, 1350))

        ayah2 = get_ayah(94, 5)
        png_mizan = render_mizan_card_png(
            claim_text="آية فإن مع العسر يسراً معناها أن اليسر يأتي بعد انتهاء العسر فقط",
            verdict="incomplete",
            explanation="الآية أثبتت اقتران اليسر بالعسر بلفظ (مع) دلالة على قرب الفرج وتلازمه.",
            cited_source="تفسير السعدي",
            ref_label=ayah2["refLabel"],
            uthmani_text=ayah2["text"],
        )
        self.assertTrue(png_mizan.startswith(b"\x89PNG\r\n\x1a\n"))
        w2, h2 = struct.unpack(">II", png_mizan[16:24])
        self.assertEqual((w2, h2), (1080, 1350))

    def test_card_callbacks_send_photo_for_tafsir_and_mizan(self) -> None:
        # 1. Tafsir card callback (stateless card:v:2:255:muyassar)
        tg = DummyTelegram()
        cb_verse = {
            "id": "cb_card_v",
            "data": "card:v:2:255:muyassar",
            "message": {
                "chat": {"id": 42},
                "message_id": 77,
                "text": "🎙️ القارئ: مشاري راشد العفاسي\n📖 سورة البقرة · آية 255",
            },
        }
        with patch("app.handlers.generate_tafsir_card_png", new=AsyncMock(return_value=b"\x89PNG\r\n\x1a\nfake")):
            asyncio.run(handle_callback_query(tg, cb_verse))
        self.assertEqual(len(tg.callbacks), 1)
        self.assertIn("جاري تصميم البطاقة", tg.callbacks[0]["text"])
        self.assertTrue(any(a["action"] == "upload_photo" for a in tg.actions))
        self.assertEqual(len(tg.photos), 1)
        self.assertEqual(tg.photos[0]["chat_id"], 42)
        self.assertTrue(tg.photos[0]["bytes"].startswith(b"\x89PNG"))

        # 2. Mizan reply creates a card:m:<cid> button and callback sends photo
        fake_mizan = {
            "ok": True,
            "result": {
                "verdict": "invalid",
                "explanation": "التفسير المعتمد يبيّن خلاف هذا الادعاء.",
                "missingPart": "",
                "citedSource": "التفسير الميسر",
            },
        }
        with patch("app.handlers.call_mizan", new=AsyncMock(return_value=fake_mizan)):
            reply_text, kb = asyncio.run(
                handle_text_query("هل صحيح أن معنى آية 94:5 كذا وكذا؟")
            )
        self.assertIn("الميزان", reply_text)
        cb_datas = [btn.get("callback_data") for row in kb["inline_keyboard"] for btn in row if "callback_data" in btn]
        mizan_card_cbs = [c for c in cb_datas if c and c.startswith("card:m:")]
        self.assertEqual(len(mizan_card_cbs), 1)
        self.assertIn("report:err", cb_datas)

        tg_m = DummyTelegram()
        cb_mizan = {
            "id": "cb_card_m",
            "data": mizan_card_cbs[0],
            "message": {"chat": {"id": 99}, "message_id": 88, "text": reply_text},
        }
        with patch("app.handlers.generate_mizan_card_png", new=AsyncMock(return_value=b"\x89PNG\r\n\x1a\nmizan")):
            asyncio.run(handle_callback_query(tg_m, cb_mizan))
        self.assertEqual(len(tg_m.photos), 1)
        self.assertEqual(tg_m.photos[0]["chat_id"], 99)
        self.assertTrue(tg_m.photos[0]["bytes"].startswith(b"\x89PNG"))

    def test_x_twitter_url_detection_and_mizan_routing(self) -> None:
        sample = (
            "شف هالتغريدة https://x.com/someone/status/1899999999999999999 "
            "وكمان https://mobile.twitter.com/other_user/status/1234567890?s=20"
        )
        urls = extract_x_urls(sample)
        self.assertEqual(len(urls), 2)
        self.assertEqual(parse_x_tweet_url(urls[0]), ("someone", "1899999999999999999"))
        self.assertEqual(parse_x_tweet_url(urls[1]), ("other_user", "1234567890"))

        tg = DummyTelegram()
        fake_tweet = {
            "text": "سورة الشرح آية 5 معناها ان العسر يطول وما يجي يسر الا بعد سنين",
            "author_name": "كاتب",
            "author_handle": "someone",
            "has_video": False,
            "url": "https://x.com/someone/status/1899999999999999999",
        }
        fake_mizan = {
            "ok": True,
            "result": {
                "verdict": "invalid",
                "explanation": "الصواب أن اليسر مقترن بالعسر وقريب منه بنص التفسير المعتمد.",
                "missingPart": "",
                "citedSource": "تفسير السعدي",
            },
        }
        with (
            patch("app.handlers.fetch_x_tweet", new=AsyncMock(return_value=fake_tweet)),
            patch("app.handlers.call_mizan", new=AsyncMock(return_value=fake_mizan)),
        ):
            asyncio.run(
                handle_message(
                    tg,
                    {
                        "chat": {"id": 55},
                        "message_id": 12,
                        "text": "https://x.com/someone/status/1899999999999999999",
                    },
                )
            )
        self.assertEqual(len(tg.sent), 1)
        self.assertIn(tg.sent[0]["text"], LOADING_MESSAGES)
        self.assertEqual(len(tg.edited), 1)
        edited = tg.edited[0]
        self.assertIn("الميزان", edited["text"])
        self.assertIn("تفسير السعدي", edited["text"])
        cb_datas = [
            btn.get("callback_data")
            for row in edited["reply_markup"]["inline_keyboard"]
            for btn in row
            if "callback_data" in btn
        ]
        self.assertTrue(any(c.startswith("card:m:") for c in cb_datas))
        self.assertIn("report:err", cb_datas)

    def test_report_error_callback_and_admin_forward(self) -> None:
        ERROR_REPORTS.clear()
        tg = DummyTelegram()
        os.environ["ADMIN_CHAT_ID"] = "777000"
        try:
            cb_rep = {
                "id": "cb_rep_1",
                "data": "report:err",
                "from": {"id": 123, "username": "emado"},
                "message": {
                    "chat": {"id": 42},
                    "message_id": 91,
                    "text": "⚖️ الميزان: نص الرد المبلّغ عنه",
                },
            }
            asyncio.run(handle_callback_query(tg, cb_rep))
        finally:
            os.environ.pop("ADMIN_CHAT_ID", None)

        self.assertEqual(len(tg.callbacks), 1)
        self.assertTrue(tg.callbacks[0]["show_alert"])
        self.assertIn("تم تسجيل بلاغك للمراجعة", tg.callbacks[0]["text"])
        self.assertEqual(len(ERROR_REPORTS), 1)
        self.assertEqual(ERROR_REPORTS[-1]["username"], "emado")
        self.assertEqual(ERROR_REPORTS[-1]["message_id"], 91)
        self.assertEqual(len(tg.sent), 1)
        self.assertEqual(tg.sent[0]["chat_id"], 777000)
        self.assertIn("بلاغ عن خطأ", tg.sent[0]["text"])

    def test_exact_no_ayah_fallback_message(self) -> None:
        with (
            patch("app.handlers.call_shazam", new=AsyncMock(return_value={"ok": False})),
            patch("app.handlers.call_car_qa", new=AsyncMock(return_value={"ok": False})),
        ):
            reply_text, kb = asyncio.run(handle_text_query("كلام عشوائي غير واضح"))
        self.assertEqual(
            reply_text,
            "ما قدرت أحدد الآية من رسالتك. اكتب رقم السورة والآية  أو جزء من الآية، أو أرسل صوتية/رابط مقطع وبأجيبك فوراً 🌿",
        )
        self.assertEqual(reply_text, NO_AYAH_FALLBACK_REPLY)
        cb_datas = [btn.get("callback_data") for row in kb["inline_keyboard"] for btn in row if "callback_data" in btn]
        self.assertIn("report:err", cb_datas)


    def test_real_telegram_client_send_photo_url_and_multipart(self) -> None:
        client = TelegramClient(token="123456:TESTTOKEN")
        captured: dict = {}

        class FakeResp:
            def json(self):
                return {"ok": True, "result": {"message_id": 555}}

        async def fake_post(self_cli, url, data=None, files=None):
            captured["url"] = url
            captured["data"] = data
            captured["files"] = files
            return FakeResp()

        with patch("app.telegram_api.httpx.AsyncClient.post", new=fake_post):
            res = asyncio.run(
                client.send_photo(
                    42,
                    b"\x89PNG\r\n\x1a\nfake",
                    filename="card.png",
                    caption="<b>test</b>",
                    reply_to_message_id=9,
                )
            )
        self.assertTrue(res["ok"])
        self.assertEqual(captured["url"], "https://api.telegram.org/bot123456:TESTTOKEN/sendPhoto")
        self.assertEqual(captured["data"]["chat_id"], "42")
        self.assertEqual(captured["data"]["reply_to_message_id"], "9")
        self.assertEqual(captured["files"]["photo"][0], "card.png")
        self.assertEqual(captured["files"]["photo"][2], "image/png")


    def test_vision_gemini_uses_live_flash_model_and_resizes(self) -> None:
        from app.vision import GEMINI_MODELS, extract_text_from_image

        self.assertIn("gemini-3.5-flash-lite", GEMINI_MODELS)

        class FakeResp:
            status_code = 200
            def json(self):
                return {
                    "candidates": [
                        {"content": {"parts": [{"text": "سورة الشرح آية 5 فإن مع العسر يسرا"}]}}
                    ]
                }

        captured: dict = {}

        async def fake_post(self_cli, url, json=None, headers=None, timeout=None):
            captured["url"] = url
            captured["has_key"] = bool((headers or {}).get("x-goog-api-key"))
            return FakeResp()

        os.environ["GEMINI_API_KEY"] = "dummy-test-key"
        try:
            with patch("app.vision.httpx.AsyncClient.post", new=fake_post):
                out = asyncio.run(extract_text_from_image(b"\x89PNG\r\n\x1a\nfake", mime_type="image/png"))
        finally:
            os.environ.pop("GEMINI_API_KEY", None)

        self.assertIn("gemini-3.5-flash-lite", captured["url"])
        self.assertTrue(captured["has_key"])
        self.assertIn("سورة الشرح", out)


if __name__ == "__main__":
    unittest.main()
