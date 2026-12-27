from __future__ import annotations

import asyncio
import hmac
import logging
import os
from collections import OrderedDict
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Header, HTTPException, Request

from .handlers import process_update
from .media import check_ytdlp_available
from .telegram_api import TelegramClient

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("tafsir.main")

VERSION = "1.0.0"
DEFAULT_PUBLIC_BASE_URL = "https://tafsir-telegram-bot.onrender.com"

_SEEN_UPDATES: OrderedDict[int, bool] = OrderedDict()
_MAX_SEEN = 5000
_BG_TASKS: set[asyncio.Task[Any]] = set()
_YTDLP_AVAILABLE = False

tg_client = TelegramClient()


def _mark_seen(update_id: int | None) -> bool:
    if update_id is None:
        return False
    if update_id in _SEEN_UPDATES:
        return True
    if len(_SEEN_UPDATES) >= _MAX_SEEN:
        _SEEN_UPDATES.popitem(last=False)
    _SEEN_UPDATES[update_id] = True
    return False


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _YTDLP_AVAILABLE
    _YTDLP_AVAILABLE = await check_ytdlp_available()
    logger.info("tafsir-telegram-bot v%s starting (yt-dlp=%s, token=%s)", VERSION, _YTDLP_AVAILABLE, tg_client.configured)

    if tg_client.configured:
        base_url = os.getenv("PUBLIC_BASE_URL", DEFAULT_PUBLIC_BASE_URL).strip().rstrip("/")
        secret = os.getenv("TELEGRAM_WEBHOOK_SECRET", "").strip()
        if base_url.startswith("https://"):
            try:
                res = await tg_client.set_webhook(f"{base_url}/webhook", secret_token=secret)
                logger.info("Auto setWebhook result: ok=%s", res.get("ok"))
            except Exception as exc:
                logger.warning("Auto setWebhook failed (non-fatal): %s", exc)
    yield


app = FastAPI(
    title="تفسّر — Telegram Bot",
    version=VERSION,
    docs_url=None,
    redoc_url=None,
    lifespan=lifespan,
)


@app.get("/")
async def root() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "tafsir-telegram-bot",
        "version": VERSION,
        "message": "تفسّر — Official Telegram Bot",
    }


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "tafsir-telegram-bot",
        "version": VERSION,
        "webhook_ready": bool(os.getenv("TELEGRAM_BOT_TOKEN", "").strip()),
        "yt_dlp_available": _YTDLP_AVAILABLE,
    }


def _verify_secret(header_token: str | None) -> None:
    expected = os.getenv("TELEGRAM_WEBHOOK_SECRET", "").strip()
    if not expected:
        return
    provided = (header_token or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=403, detail="Invalid webhook secret token")


async def _handle_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str | None = Header(default=None),
) -> dict[str, Any]:
    _verify_secret(x_telegram_bot_api_secret_token)

    try:
        update = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload")

    if not isinstance(update, dict):
        raise HTTPException(status_code=400, detail="Expected JSON object")

    update_id = update.get("update_id")
    if isinstance(update_id, int) and _mark_seen(update_id):
        return {"ok": True, "duplicate": True}

    task = asyncio.create_task(process_update(tg_client, update))
    _BG_TASKS.add(task)
    task.add_done_callback(_BG_TASKS.discard)

    return {"ok": True}


@app.post("/webhook")
async def webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str | None = Header(default=None),
) -> dict[str, Any]:
    return await _handle_webhook(request, x_telegram_bot_api_secret_token)


@app.post("/telegram/webhook")
async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str | None = Header(default=None),
) -> dict[str, Any]:
    return await _handle_webhook(request, x_telegram_bot_api_secret_token)
