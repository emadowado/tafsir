# tafsir-tiktok-bot

Official TikTok Business DM & Comments Bot for **«تفسّر» (Tafsir)**.

## Features
- **Verified Uthmani Quran Text**: 6,236 verified Uthmani verses with Surah name and Ayah number.
- **6 Allowlisted Sunni Tafsirs Only**: التفسير الميسر، السعدي، ابن كثير، الطبري، البغوي، القرطبي.
- **TikTok Business DM Handler** (`direct_message.receive`):
  - Handles TikTok video links (`tiktok.com`, `vm.tiktok.com`, `vt.tiktok.com`) via oEmbed + `yt-dlp` + `ffmpeg` (16kHz mono audio, up to 25s, 25 MB cap).
  - Verifies tafsir claims with «الميزان» or identifies Quran recitations and returns concise verified tafsir.
  - Polite Arabic fallback for private/unavailable videos.
- **TikTok Comment Reply Handler** (`comment.update`):
  - Automatically replies concisely to comments asking about ayahs or tafsir on «تفسّر»'s videos.
- **Webhook Security**: `TikTok-Signature` HMAC-SHA256 verification, challenge handshake, fast `200 OK` ack, and LRU deduplication.

## Endpoints
- `GET /health`
- `GET /webhook` & `POST /webhook` (aliased at `/tiktok/webhook`)
- `POST /simulate` (protected by `X-Verify-Token`)

## Environment Variables
- `TIKTOK_VERIFY_TOKEN`
- `TIKTOK_ACCESS_TOKEN`
- `TIKTOK_CLIENT_SECRET`
- `TIKTOK_BUSINESS_ID`
