# tafsir-telegram-bot

بوت تيليجرام الرسمي لمنصة «تفسّر» (Tafsir) — للتعرّف على القارئ والآية بالرسم العثماني الموثّق والتفسير المعتمد من الكتب الستة المسموح بها فقط.

## Endpoints
- `GET /health` — Health check (`status`, `service`, `webhook_ready`)
- `POST /webhook` & `POST /telegram/webhook` — Telegram Bot API webhook receiver (verifies `X-Telegram-Bot-Api-Secret-Token`)

## Environment Variables
- `TELEGRAM_BOT_TOKEN` — Bot token from `@BotFather`
- `TELEGRAM_WEBHOOK_SECRET` — Secret token for `X-Telegram-Bot-Api-Secret-Token` verification
- `PUBLIC_BASE_URL` — Public HTTPS base URL (default: `https://tafsir-telegram-bot.onrender.com`)
- `RECITER_ID_URL` — Reciter ID service base URL (default: `https://tafsir-reciter-id.onrender.com`)
- `TAFSIR_AI_URL` — Supabase Edge Function URL for `tafsir-ai`
