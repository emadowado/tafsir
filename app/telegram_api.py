from __future__ import annotations

import json
import logging
import os
from typing import Any

import httpx

logger = logging.getLogger("tafsir.telegram")

MAX_TELEGRAM_FILE_BYTES = 20 * 1024 * 1024  # 20 MB


class TelegramClient:
    def __init__(self, token: str | None = None) -> None:
        self._explicit_token = token

    @property
    def token(self) -> str:
        if self._explicit_token is not None:
            return self._explicit_token
        return os.getenv("TELEGRAM_BOT_TOKEN", "").strip()

    @property
    def configured(self) -> bool:
        return bool(self.token)

    def _api_url(self, method: str) -> str:
        return f"https://api.telegram.org/bot{self.token}/{method}"

    async def _post(self, method: str, payload: dict[str, Any], timeout: float = 20.0) -> dict[str, Any]:
        if not self.configured:
            logger.debug("Skipping Telegram %s (TELEGRAM_BOT_TOKEN not set)", method)
            return {"ok": False, "skipped": True}
        async with httpx.AsyncClient(timeout=timeout) as client:
            res = await client.post(self._api_url(method), json=payload)
            try:
                data = res.json()
            except Exception:
                data = {"ok": False, "status": res.status_code}
            if not data.get("ok"):
                logger.warning("Telegram %s failed: %s", method, data)
            return data

    async def send_chat_action(self, chat_id: int, action: str = "typing") -> dict[str, Any]:
        return await self._post("sendChatAction", {"chat_id": chat_id, "action": action}, timeout=10.0)

    async def send_message(
        self,
        chat_id: int,
        text: str,
        *,
        reply_markup: dict[str, Any] | None = None,
        reply_to_message_id: int | None = None,
        parse_mode: str = "HTML",
        disable_web_page_preview: bool = True,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "chat_id": chat_id,
            "text": text[:4096],
            "parse_mode": parse_mode,
            "disable_web_page_preview": disable_web_page_preview,
        }
        if reply_markup:
            payload["reply_markup"] = reply_markup
        if reply_to_message_id:
            payload["reply_to_message_id"] = reply_to_message_id
        return await self._post("sendMessage", payload)

    async def send_photo(
        self,
        chat_id: int,
        photo_bytes: bytes,
        *,
        filename: str = "tafsir-card.png",
        caption: str = "",
        parse_mode: str = "HTML",
        reply_to_message_id: int | None = None,
        reply_markup: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if not self.configured:
            logger.warning("TelegramClient.send_photo skipped: TELEGRAM_BOT_TOKEN not set")
            return {"ok": False, "error": "unconfigured"}
        url = self._api_url("sendPhoto")
        data: dict[str, Any] = {
            "chat_id": str(chat_id),
            "parse_mode": parse_mode,
        }
        if caption:
            data["caption"] = caption[:1024]
        if reply_to_message_id:
            data["reply_to_message_id"] = str(reply_to_message_id)
        if reply_markup:
            data["reply_markup"] = json.dumps(reply_markup, ensure_ascii=False)
        files = {"photo": (filename, photo_bytes, "image/png")}
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                res = await client.post(url, data=data, files=files)
                return res.json()
        except Exception as exc:
            logger.error("Telegram sendPhoto error: %s", exc)
            return {"ok": False, "error": str(exc)}

    async def edit_message_text(
        self,
        chat_id: int,
        message_id: int,
        text: str,
        *,
        reply_markup: dict[str, Any] | None = None,
        parse_mode: str = "HTML",
        disable_web_page_preview: bool = True,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "chat_id": chat_id,
            "message_id": message_id,
            "text": text[:4096],
            "parse_mode": parse_mode,
            "disable_web_page_preview": disable_web_page_preview,
        }
        if reply_markup:
            payload["reply_markup"] = reply_markup
        return await self._post("editMessageText", payload)

    async def answer_callback_query(
        self,
        callback_query_id: str,
        text: str = "",
        show_alert: bool = False,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "callback_query_id": callback_query_id,
            "show_alert": show_alert,
        }
        if text:
            payload["text"] = text[:200]
        return await self._post("answerCallbackQuery", payload, timeout=10.0)

    async def download_file(self, file_id: str) -> tuple[bytes, str]:
        """Downloads a Telegram file by file_id with a strict 20 MB cap."""
        info = await self._post("getFile", {"file_id": file_id}, timeout=15.0)
        if not info.get("ok") or not isinstance(info.get("result"), dict):
            raise RuntimeError("Could not retrieve file metadata from Telegram")

        result = info["result"]
        file_size = int(result.get("file_size") or 0)
        if file_size > MAX_TELEGRAM_FILE_BYTES:
            raise ValueError("File exceeds 20 MB limit")

        file_path = str(result.get("file_path") or "")
        if not file_path:
            raise RuntimeError("Telegram returned empty file_path")

        dl_url = f"https://api.telegram.org/file/bot{self.token}/{file_path}"
        chunks: list[bytes] = []
        total = 0
        async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
            async with client.stream("GET", dl_url) as res:
                if res.status_code != 200:
                    raise RuntimeError(f"Telegram file download HTTP {res.status_code}")
                async for chunk in res.aiter_bytes():
                    total += len(chunk)
                    if total > MAX_TELEGRAM_FILE_BYTES:
                        raise ValueError("File exceeds 20 MB limit")
                    chunks.append(chunk)

        suffix = "." + file_path.rsplit(".", 1)[-1] if "." in file_path else ".bin"
        return b"".join(chunks), suffix

    async def set_webhook(
        self,
        webhook_url: str,
        secret_token: str = "",
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "url": webhook_url,
            "allowed_updates": ["message", "callback_query"],
        }
        if secret_token:
            payload["secret_token"] = secret_token
        return await self._post("setWebhook", payload, timeout=15.0)
