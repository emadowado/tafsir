import express from "express";
import { verifyMetaSignature, sendInstagramDM, sendPrivateReplyToComment } from "./meta.js";
import {
  buildWelcomeMessages,
  isCommentTrigger,
  processMediaMessage,
  processTextMessage,
  SITE_URL
} from "./pipeline.js";

const VERSION = "1.0.0";
const PORT = Number(process.env.PORT || 3000);

const app = express();

// Capture rawBody buffer for X-Hub-Signature-256 HMAC verification
app.use(
  express.json({
    limit: "8mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    }
  })
);

// In-memory LRU deduplication cache (prevents Meta retries from double-replying)
const DEDUP_MAX = 5000;
const DEDUP_TTL_MS = 60 * 60 * 1000;
const seenEvents = new Map();

function isDuplicate(key) {
  if (!key) return false;
  const now = Date.now();
  const prev = seenEvents.get(key);
  if (prev && now - prev < DEDUP_TTL_MS) return true;
  if (seenEvents.size >= DEDUP_MAX) {
    const oldest = seenEvents.keys().next().value;
    if (oldest !== undefined) seenEvents.delete(oldest);
  }
  seenEvents.set(key, now);
  return false;
}

app.get("/", (_req, res) => {
  res.json({
    ok: true,
    service: "tafsir-ig-bot",
    version: VERSION,
    site: SITE_URL
  });
});

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "tafsir-ig-bot",
    version: VERSION,
    env: {
      META_VERIFY_TOKEN: Boolean(process.env.META_VERIFY_TOKEN),
      META_APP_SECRET: Boolean(process.env.META_APP_SECRET),
      IG_ACCESS_TOKEN: Boolean(process.env.IG_ACCESS_TOKEN),
      IG_ACCOUNT_ID: Boolean(process.env.IG_ACCOUNT_ID),
      META_GRAPH_BASE: process.env.META_GRAPH_BASE || "https://graph.instagram.com/v21.0"
    }
  });
});

// Meta Webhook Verification (GET /webhook)
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  const expected = process.env.META_VERIFY_TOKEN || "";

  if (mode === "subscribe" && expected && token === expected && challenge) {
    return res.status(200).type("text/plain").send(String(challenge));
  }
  return res.status(403).json({ ok: false, error: "Forbidden" });
});

// Meta Webhook Receiver (POST /webhook)
app.post("/webhook", (req, res) => {
  const appSecret = (process.env.META_APP_SECRET || "").trim();
  if (appSecret) {
    const sig = req.get("X-Hub-Signature-256") || "";
    const valid = verifyMetaSignature(req.rawBody || Buffer.alloc(0), sig, appSecret);
    if (!valid) {
      return res.status(401).json({ ok: false, error: "Invalid signature" });
    }
  }

  // Acknowledge immediately (Meta requires fast 200 OK)
  res.status(200).json({ ok: true });

  const body = req.body;
  if (!body || !Array.isArray(body.entry)) return;

  setImmediate(() => {
    handleWebhookEntries(body.entry).catch((err) => {
      console.error("[webhook] async error:", err);
    });
  });
});

async function handleWebhookEntries(entries) {
  const ownAccountId = (process.env.IG_ACCOUNT_ID || "").trim();

  for (const entry of entries) {
    // 1. Instagram Direct Messages (entry[].messaging[])
    if (Array.isArray(entry.messaging)) {
      for (const event of entry.messaging) {
        try {
          const senderId = event?.sender?.id ? String(event.sender.id) : "";
          const msg = event?.message;
          if (!msg || !senderId) continue;
          if (msg.is_echo) continue;
          if (ownAccountId && senderId === ownAccountId) continue;

          const mid = msg.mid ? `dm:${msg.mid}` : "";
          if (mid && isDuplicate(mid)) continue;

          let outcome = null;
          const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];

          if (attachments.length > 0) {
            const att = attachments[0];
            const attType = String(att.type || "").toLowerCase();
            const payload = att.payload || {};
            const url = payload.url || "";
            const caption = payload.title || msg.text || "";

            if (attType === "image") {
              outcome = await processMediaMessage({ url, caption, mediaType: "image" });
            } else if (["ig_reel", "video", "audio", "share", "reel"].includes(attType)) {
              outcome = await processMediaMessage({ url, caption, mediaType: attType });
            } else if (msg.text) {
              outcome = await processTextMessage(msg.text);
            } else {
              outcome = { mode: "welcome", messages: buildWelcomeMessages() };
            }
          } else if (msg.text) {
            outcome = await processTextMessage(msg.text);
          }

          if (outcome?.messages?.length) {
            for (const text of outcome.messages) {
              await sendInstagramDM(senderId, text);
            }
          }
        } catch (err) {
          console.error("[webhook] DM handling failed:", err);
        }
      }
    }

    // 2. Comment-to-DM Private Replies (entry[].changes[] where field === 'comments')
    if (Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        try {
          if (change?.field !== "comments") continue;
          const val = change.value || {};
          const commentId = val.id ? String(val.id) : "";
          const commentText = String(val.text || "").trim();
          const fromId = val.from?.id ? String(val.from.id) : "";

          if (!commentId || !commentText) continue;
          if (ownAccountId && fromId === ownAccountId) continue;
          if (isDuplicate(`comment:${commentId}`)) continue;
          if (!isCommentTrigger(commentText)) continue;

          const outcome = await processTextMessage(commentText);
          const replyText =
            outcome.mode === "mizan" || outcome.mode === "tafsir_lookup"
              ? outcome.messages[0]
              : `حيّاك الله 🌿 أرسل لي هنا في الخاص أي ريلز أو آية أو كلام عن التفسير، وبأتحقق لك منه بـ «الميزان» وأجيب لك التفسير الموثّق فوراً!\n\n🔗 ${SITE_URL}`;

          await sendPrivateReplyToComment(commentId, replyText);
        } catch (err) {
          console.error("[webhook] comment handling failed:", err);
        }
      }
    }
  }
}

// Live end-to-end simulation endpoint (protected by X-Verify-Token)
app.post("/simulate", async (req, res) => {
  const expected = process.env.META_VERIFY_TOKEN || "";
  const provided = req.get("X-Verify-Token") || "";
  if (!expected || provided !== expected) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  try {
    const {
      type = "text",
      text = "",
      audioBase64 = "",
      mimeType = "audio/mpeg",
      caption = "",
      url = ""
    } = req.body || {};

    let result;
    if (type === "text") {
      result = await processTextMessage(text);
    } else if (type === "audio_url") {
      result = await processMediaMessage({ url, caption, mediaType: "ig_reel" });
    } else if (type === "reel_mock") {
      result = await processMediaMessage({
        url,
        audioBase64,
        mimeType,
        caption,
        mediaType: "ig_reel"
      });
    } else {
      return res.status(400).json({ ok: false, error: `Unsupported simulate type: ${type}` });
    }

    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error("[simulate] error:", err);
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Simulation error"
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`[tafsir-ig-bot] v${VERSION} listening on port ${PORT}`);
});
