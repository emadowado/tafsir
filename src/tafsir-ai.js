const TAFSIR_AI_URL =
  process.env.TAFSIR_AI_URL ||
  "https://vgtfydjgxmevzujhqngb.supabase.co/functions/v1/tafsir-ai";

const DEFAULT_ORIGIN = "https://emadowado.github.io";

async function postTafsirAi(payload, timeoutMs = 45000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(TAFSIR_AI_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Origin": DEFAULT_ORIGIN
      },
      body: JSON.stringify(payload),
      signal: ctl.signal
    });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    return { status: res.status, ...data };
  } finally {
    clearTimeout(timer);
  }
}

export async function callMizan({
  userInput,
  claimText,
  ayahRef,
  uthmaniText,
  ayahStatus = "valid",
  allowlistedTafsirs = []
}) {
  return postTafsirAi({
    mode: "mizan",
    userInput,
    claimText: claimText || userInput,
    ayahRef,
    uthmaniText,
    ayahStatus,
    allowlistedTafsirs
  });
}

export async function callCarQa({
  question,
  ayahRef,
  uthmaniText,
  allowlistedTafsirs = []
}) {
  return postTafsirAi({
    mode: "car_qa",
    question,
    ayahRef,
    uthmaniText,
    allowlistedTafsirs
  });
}

export async function callShazam({
  audioBase64 = "",
  mimeType = "audio/mpeg",
  transcript = ""
}) {
  return postTafsirAi(
    {
      mode: "shazam",
      audioBase64,
      mimeType,
      transcript
    },
    55000
  );
}
