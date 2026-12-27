import crypto from "node:crypto";

export function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return true; // signature verification enforced whenever META_APP_SECRET is set
  if (!signatureHeader || typeof signatureHeader !== "string") return false;
  const parts = signatureHeader.split("=");
  if (parts.length !== 2 || parts[0] !== "sha256") return false;
  const receivedHex = parts[1];
  const expectedHex = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody)
    .digest("hex");

  const a = Buffer.from(receivedHex, "hex");
  const b = Buffer.from(expectedHex, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getGraphEndpoint() {
  const base = (process.env.META_GRAPH_BASE || "https://graph.instagram.com/v21.0").replace(/\/+$/, "");
  const accountId = (process.env.IG_ACCOUNT_ID || "").trim();
  // Facebook Graph uses /{IG_ACCOUNT_ID}/messages; Instagram Graph uses /me/messages
  if (base.includes("graph.facebook.com") && accountId) {
    return `${base}/${accountId}/messages`;
  }
  return `${base}/me/messages`;
}

export async function sendInstagramDM(recipientId, text) {
  const token = (process.env.IG_ACCESS_TOKEN || "").trim();
  if (!token) {
    console.warn("[meta] IG_ACCESS_TOKEN not configured; skipping DM send to", recipientId);
    return { skipped: true, reason: "IG_ACCESS_TOKEN not configured" };
  }

  const endpoint = getGraphEndpoint();
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      recipient: { id: String(recipientId) },
      message: { text: String(text) }
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[meta] DM send failed:", res.status, JSON.stringify(data));
    throw new Error(`Meta DM send failed (${res.status})`);
  }
  return { ok: true, data };
}

export async function sendPrivateReplyToComment(commentId, text) {
  const token = (process.env.IG_ACCESS_TOKEN || "").trim();
  if (!token) {
    console.warn("[meta] IG_ACCESS_TOKEN not configured; skipping comment private reply for", commentId);
    return { skipped: true, reason: "IG_ACCESS_TOKEN not configured" };
  }

  const endpoint = getGraphEndpoint();
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      recipient: { comment_id: String(commentId) },
      message: { text: String(text) }
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[meta] Comment private reply failed:", res.status, JSON.stringify(data));
    throw new Error(`Meta comment private reply failed (${res.status})`);
  }
  return { ok: true, data };
}
