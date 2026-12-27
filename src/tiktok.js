import crypto from "node:crypto";

const TIKTOK_API_BASE = "https://business-api.tiktok.com/open_api/v1.3";

/**
 * Verifies TikTok-Signature header: "t=<timestamp>,s=<hmac_sha256_hex>"
 * Signature is HMAC-SHA256(clientSecret, `${t}.${rawBody}`).
 */
export function verifyTikTokSignature(rawBodyBuffer, signatureHeader, clientSecret) {
  if (!clientSecret) return true; // Skip verification if secret not configured yet
  if (!signatureHeader || !rawBodyBuffer) return false;

  const parts = {};
  for (const seg of String(signatureHeader).split(",")) {
    const idx = seg.indexOf("=");
    if (idx > 0) {
      parts[seg.slice(0, idx).trim()] = seg.slice(idx + 1).trim();
    }
  }

  const timestamp = parts.t;
  const sig = parts.s;
  if (!timestamp || !sig || !/^[a-fA-F0-9]{64}$/.test(sig)) return false;

  const payload = `${timestamp}.${rawBodyBuffer.toString("utf8")}`;
  const expected = crypto
    .createHmac("sha256", clientSecret)
    .update(payload)
    .digest("hex");

  const sigBuf = Buffer.from(sig.toLowerCase(), "utf8");
  const expBuf = Buffer.from(expected.toLowerCase(), "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Sends a DM via official TikTok Business Messaging API.
 * Splits cleanly if messages array has multiple parts.
 */
export async function sendTikTokDM({ conversationId, recipientOpenId, messages }) {
  const accessToken = process.env.TIKTOK_ACCESS_TOKEN || "";
  const businessId = process.env.TIKTOK_BUSINESS_ID || "";
  const list = Array.isArray(messages) ? messages : [messages];
  const cleanList = list.map((m) => String(m || "").trim()).filter(Boolean);

  if (!cleanList.length) return { ok: true, skipped: true };
  if (!accessToken) {
    console.log("[tiktok] TIKTOK_ACCESS_TOKEN not configured; skipping DM send");
    return { ok: false, skipped: true, reason: "TIKTOK_ACCESS_TOKEN not set" };
  }

  const recipientType = conversationId ? "CONVERSATION" : "OPEN_ID";
  const recipient = conversationId || recipientOpenId;
  if (!recipient) {
    return { ok: false, skipped: true, reason: "Missing recipient/conversationId" };
  }

  const results = [];
  for (const body of cleanList) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15_000);
    try {
      const res = await fetch(`${TIKTOK_API_BASE}/business/message/send/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Access-Token": accessToken
        },
        body: JSON.stringify({
          business_id: businessId,
          recipient_type: recipientType,
          recipient,
          message_type: "TEXT",
          text: { body }
        }),
        signal: ctl.signal
      });
      const data = await res.json().catch(() => ({}));
      results.push({ ok: res.ok && (data.code === 0 || data.code === undefined), status: res.status, data });
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: results.every((r) => r.ok), results };
}

/**
 * Posts a reply to a public comment on «تفسّر»'s TikTok video via official Business API.
 */
export async function replyToTikTokComment({ videoId, commentId, text }) {
  const accessToken = process.env.TIKTOK_ACCESS_TOKEN || "";
  const businessId = process.env.TIKTOK_BUSINESS_ID || "";
  const cleanText = String(text || "").trim();

  if (!cleanText) return { ok: true, skipped: true };
  if (!accessToken) {
    console.log("[tiktok] TIKTOK_ACCESS_TOKEN not configured; skipping comment reply");
    return { ok: false, skipped: true, reason: "TIKTOK_ACCESS_TOKEN not set" };
  }
  if (!videoId || !commentId) {
    return { ok: false, skipped: true, reason: "Missing videoId or commentId" };
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15_000);
  try {
    const res = await fetch(`${TIKTOK_API_BASE}/business/comment/reply/create/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Access-Token": accessToken
      },
      body: JSON.stringify({
        business_id: businessId,
        video_id: videoId,
        comment_id: commentId,
        text: cleanText
      }),
      signal: ctl.signal
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && (data.code === 0 || data.code === undefined), status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}
