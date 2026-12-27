import express from "express";
import { checkYtDlpAvailable, extractTikTokUrls } from "./media.js";
import {
  processCommentText,
  processTextMessage,
  processTikTokVideo
} from "./pipeline.js";
import {
  replyToTikTokComment,
  sendTikTokDM,
  verifyTikTokSignature
} from "./tiktok.js";

const PORT = Number(process.env.PORT || 3000);
const VERSION = "1.0.0";

const app = express();

// Capture rawBody for TikTok-Signature HMAC-SHA256 verification
app.use(
  express.json({
    limit: "12mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    }
  })
);

// Simple LRU deduplication by event/message/comment ID
const SEEN_IDS = new Map();
const MAX_SEEN = 5000;

function markSeen(id) {
  if (!id) return false;
  const key = String(id);
  if (SEEN_IDS.has(key)) return true;
  if (SEEN_IDS.size >= MAX_SEEN) {
    const first = SEEN_IDS.keys().next().value;
    if (first !== undefined) SEEN_IDS.delete(first);
  }
  SEEN_IDS.set(key, Date.now());
  return false;
}

let ytDlpAvailable = false;
checkYtDlpAvailable().then((ok) => {
  ytDlpAvailable = ok;
  console.log(`[tafsir-tiktok-bot] yt-dlp available: ${ok}`);
});

app.get("/", (_req, res) => {
  res.status(200).json({
    ok: true,
    service: "tafsir-tiktok-bot",
    version: VERSION,
    message: "تفسّر — Official TikTok Business DM & Comments Bot"
  });
});

app.get("/health", async (_req, res) => {
  const hasYtDlp = ytDlpAvailable || (await checkYtDlpAvailable());
  ytDlpAvailable = hasYtDlp;
  res.status(200).json({
    ok: true,
    service: "tafsir-tiktok-bot",
    version: VERSION,
    ytDlpAvailable: hasYtDlp,
    configured: {
      TIKTOK_CLIENT_SECRET: Boolean(process.env.TIKTOK_CLIENT_SECRET),
      TIKTOK_ACCESS_TOKEN: Boolean(process.env.TIKTOK_ACCESS_TOKEN),
      TIKTOK_BUSINESS_ID: Boolean(process.env.TIKTOK_BUSINESS_ID),
      TIKTOK_VERIFY_TOKEN: Boolean(process.env.TIKTOK_VERIFY_TOKEN)
    }
  });
});

// TikTok Webhook challenge verification (GET)
function handleWebhookGet(req, res) {
  const challenge = req.query.challenge || req.query["hub.challenge"];
  const token = req.query.verify_token || req.query["hub.verify_token"];
  const expected = process.env.TIKTOK_VERIFY_TOKEN || "";

  if (token && expected && token !== expected) {
    return res.status(403).send("Invalid verify token");
  }
  if (challenge) {
    return res.status(200).send(String(challenge));
  }
  return res.status(200).json({ ok: true, service: "tafsir-tiktok-bot" });
}

// TikTok Webhook receiver (POST)
function handleWebhookPost(req, res) {
  // Handle JSON challenge verification handshake if TikTok sends { challenge }
  if (req.body && typeof req.body.challenge === "string" && !req.body.event && !req.body.events) {
    return res.status(200).json({ challenge: req.body.challenge });
  }

  const clientSecret = process.env.TIKTOK_CLIENT_SECRET || "";
  if (clientSecret) {
    const sig = req.get("TikTok-Signature") || req.get("tiktok-signature") || "";
    if (!verifyTikTokSignature(req.rawBody, sig, clientSecret)) {
      return res.status(401).json({ ok: false, error: "Invalid TikTok-Signature" });
    }
  }

  // Acknowledge immediately within TikTok's webhook timeout
  res.status(200).json({ ok: true });

  // Process asynchronously
  processWebhookPayload(req.body).catch((err) => {
    console.error("[webhook] async processing error:", err);
  });
}

app.get("/webhook", handleWebhookGet);
app.get("/tiktok/webhook", handleWebhookGet);
app.post("/webhook", handleWebhookPost);
app.post("/tiktok/webhook", handleWebhookPost);

async function processWebhookPayload(payload) {
  if (!payload || typeof payload !== "object") return;
  const businessId = String(process.env.TIKTOK_BUSINESS_ID || "").trim();

  // Normalize single event or batch of events
  const events = Array.isArray(payload.events)
    ? payload.events
    : Array.isArray(payload.entry)
      ? payload.entry
      : [payload];

  for (const evt of events) {
    const eventType = String(evt.event || evt.type || evt.event_type || "").toLowerCase();
    const content = evt.content || evt.data || evt;

    // 1. Direct Message event (direct_message.receive / incoming DM)
    if (
      eventType.includes("direct_message") ||
      eventType.includes("message") ||
      content?.message_id ||
      content?.conversation_id
    ) {
      const msgId = evt.event_id || content?.message_id || content?.id;
      if (markSeen(`dm:${msgId}`)) continue;

      const senderId = String(
        content?.sender?.open_id ||
          content?.sender_id ||
          content?.from_user_id ||
          evt.user_openid ||
          ""
      ).trim();

      if (businessId && senderId && senderId === businessId) continue;
      if (String(content?.direction || "").toUpperCase() === "OUTBOUND") continue;

      const conversationId = String(content?.conversation_id || "").trim();
      const textBody = String(
        content?.text?.body ||
          content?.text ||
          content?.message?.text ||
          ""
      ).trim();

      const sharedVideoUrl = String(
        content?.share_post?.url ||
          content?.video?.url ||
          content?.attachment?.url ||
          content?.media_url ||
          ""
      ).trim();

      try {
        let outcome;
        if (sharedVideoUrl) {
          outcome = await processTikTokVideo({ url: sharedVideoUrl, caption: textBody });
        } else if (extractTikTokUrls(textBody).length > 0) {
          outcome = await processTextMessage(textBody);
        } else if (textBody) {
          outcome = await processTextMessage(textBody);
        } else {
          continue;
        }

        if (outcome?.messages?.length) {
          await sendTikTokDM({
            conversationId,
            recipientOpenId: senderId,
            messages: outcome.messages
          });
        }
      } catch (err) {
        console.error("[webhook] DM handling failed:", err);
      }
      continue;
    }

    // 2. Public Comment event (comment.update / comment.create)
    if (eventType.includes("comment") || content?.comment_id) {
      const commentId = String(content?.comment_id || evt.event_id || "").trim();
      if (markSeen(`cmt:${commentId}`)) continue;

      const authorId = String(
        content?.user_id ||
          content?.author_id ||
          content?.from_user_id ||
          evt.user_openid ||
          ""
      ).trim();

      // Ignore own comments
      if (businessId && authorId && authorId === businessId) continue;

      const commentText = String(content?.text || content?.comment_text || "").trim();
      const videoId = String(content?.video_id || content?.item_id || "").trim();
      if (!commentText) continue;

      try {
        const outcome = await processCommentText(commentText);
        if (outcome.shouldReply && outcome.replyText) {
          await replyToTikTokComment({
            videoId,
            commentId,
            text: outcome.replyText
          });
        }
      } catch (err) {
        console.error("[webhook] comment handling failed:", err);
      }
    }
  }
}

// Live end-to-end simulation endpoint (protected by X-Verify-Token)
app.post("/simulate", async (req, res) => {
  const expected = process.env.TIKTOK_VERIFY_TOKEN || "";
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
      url = "",
      caption = ""
    } = req.body || {};

    let result;
    if (type === "text") {
      result = await processTextMessage(text);
    } else if (type === "audio") {
      result = await processTikTokVideo({ audioBase64, mimeType, caption, url });
    } else if (type === "tiktok_url") {
      result = await processTikTokVideo({ url, caption });
    } else if (type === "comment") {
      result = await processCommentText(text);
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
  console.log(`[tafsir-tiktok-bot] v${VERSION} listening on port ${PORT}`);
});
