# tafsir-ig-bot — بوت إنستغرام «تفسّر»

Official Instagram Reels DM & Comment-to-DM Webhook service for **«تفسّر»** (`https://emadowado.github.io/tafsir/`).

## Features
- **Instagram Reels DM handler**: Users forward any Quran recitation or tafsir Reel to «تفسّر» in Instagram DMs:
  - Extracts audio via `ffmpeg` and identifies the exact surah, ayah, and reciter via `tafsir-ai`.
  - Returns the verified Uthmani ayah (from the bundled 6,236-verse `quran-uthmani.json`) and concise verified tafsir from the 6 allowlisted Sunni tafsirs only (الميسر، السعدي، ابن كثير، الطبري، البغوي، القرطبي).
  - Detects tafsir claims/debates in captions and verifies them through **«الميزان»** (`صحيح وموثّق` / `غير دقيق أو ناقص` / `خطأ`) with a clear explanation.
  - Handles private-account reels gracefully in Arabic.
- **DM text & verification**: Replies to greetings/help and checks any ayah or tafsir claim via «الميزان».
- **Comment-to-DM Private Replies**: Automatically replies privately when a follower comments `تفسير`, `معنى`, `الميزان`, or `تحقق` on «تفسّر»'s posts/reels.
- **Instagram 1000-character safe splitting**: Never truncates mid-ayah.

## Endpoints
- `GET /health` — service version & configured env vars status.
- `GET /webhook` — Meta webhook verification challenge.
- `POST /webhook` — Meta Instagram Messaging & Comments webhook (HMAC-SHA256 verified via `X-Hub-Signature-256`).
- `POST /simulate` — Protected end-to-end test endpoint (requires `X-Verify-Token: <META_VERIFY_TOKEN>`).

## Environment Variables (Render)
| Variable | Required | Description |
|---|---|---|
| `META_VERIFY_TOKEN` | Yes | Webhook verification token (already generated on Render) |
| `META_APP_SECRET` | Recommended | Meta App Secret for verifying `X-Hub-Signature-256` |
| `IG_ACCESS_TOKEN` | Yes (for live replies) | Instagram Graph API long-lived access token |
| `IG_ACCOUNT_ID` | Optional | Instagram Business/Creator Account ID (prevents replying to self) |
| `META_GRAPH_BASE` | Optional | Defaults to `https://graph.instagram.com/v21.0` |

## Meta Developer Setup
1. Create a Meta App (Business / Instagram API with Instagram Login) linked to your Instagram Business/Creator account.
2. In **Instagram → Webhooks**, set:
   - **Callback URL**: `https://<your-render-service>.onrender.com/webhook`
   - **Verify Token**: your `META_VERIFY_TOKEN` from Render
3. Subscribe to webhook fields: `messages` and `comments`.
4. Add `IG_ACCESS_TOKEN`, `META_APP_SECRET`, and `IG_ACCOUNT_ID` in Render Environment Variables.
