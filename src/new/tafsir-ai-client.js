import { ALLOWED, CITATIONS } from "../../scripts/new-common.mjs";
import { getTafsir, makeExcerpt } from "./tafsir.js";
import { finish } from "./engine.js";

export const TAFSIR_AI_ENDPOINT = "https://vgtfydjgxmevzujhqngb.supabase.co/functions/v1/tafsir-ai";
const TIMEOUT_MS = 9000;
const FALLBACK = { ok: false, fallback: true };
let aiConfigured = null;

const TAFSIR_STATUS = { valid: "ok", ok: "ok", incomplete: "incomplete", wrong: "wrong" };

function fallback() {
  return { ...FALLBACK };
}

async function probeConfigured() {
  if (aiConfigured === false) return false;
  if (aiConfigured === true) return true;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(TAFSIR_AI_ENDPOINT, { method: "GET", signal: ctl.signal });
    if (!res.ok) {
      aiConfigured = false;
      return false;
    }
    const data = await res.json();
    if (data && data.configured === false) {
      aiConfigured = false;
      return false;
    }
    aiConfigured = true;
    return true;
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function postAi(body) {
  if (!(await probeConfigured())) return fallback();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(TAFSIR_AI_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctl.signal
    });
    if (res.status === 503 || res.status === 429 || res.status === 502 || !res.ok) return fallback();
    const data = await res.json();
    if (data && data.ok && data.result) return data;
    return fallback();
  } catch {
    return fallback();
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyWithAI({ userInput, claimText, ayahRef, uthmaniText, ayahStatus, allowlistedTafsirs }) {
  const data = await postAi({
    mode: "mizan",
    userInput,
    claimText,
    ayahRef,
    uthmaniText,
    ayahStatus,
    allowlistedTafsirs
  });
  if (data.ok && data.result) {
    return { ok: true, ai: true, cached: Boolean(data.cached), result: data.result };
  }
  return fallback();
}

export async function identifyShazam({ audioBase64, mimeType, transcript } = {}) {
  const body = { mode: "shazam" };
  if (audioBase64) {
    body.audioBase64 = audioBase64;
    body.mimeType = mimeType || "audio/webm";
  }
  if (transcript) body.transcript = String(transcript).trim();
  if (!body.audioBase64 && !body.transcript) return fallback();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(TAFSIR_AI_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctl.signal
    });
    if (res.status === 503 || res.status === 429 || res.status === 502 || !res.ok) return fallback();
    const data = await res.json();
    if (data && data.ok && data.result) return data;
    return fallback();
  } catch {
    return fallback();
  } finally {
    clearTimeout(timer);
  }
}

export async function askCarQaWithAI({ question, ayahRef, uthmaniText, allowlistedTafsirs }) {
  const data = await postAi({
    mode: "car_qa",
    question,
    ayahRef,
    uthmaniText,
    allowlistedTafsirs
  });
  if (data.ok && data.result && data.result.spokenAnswer && !/لا توجد تفاسير معتمدة|allowlistedTafsirs|لم يتم إرفاق/.test(String(data.result.spokenAnswer))) {
    return {
      ok: true,
      ai: true,
      result: {
        spokenAnswer: String(data.result.spokenAnswer),
        citedSource: String(data.result.citedSource || "")
      }
    };
  }
  return fallback();
}

export async function collectAllowlistedTafsirs(verses) {
  const verse = (verses || [])[0];
  if (!verse) return [];
  const jobs = Object.keys(ALLOWED).map(async (slug) => {
    try {
      const t = await getTafsir(slug, verse.s, verse.a);
      if (!t.text) return null;
      return {
        slug,
        name: ALLOWED[slug],
        scholar: CITATIONS[slug]?.scholar || "",
        text: makeExcerpt(t.text, 1200).text
      };
    } catch {
      return null;
    }
  });
  return (await Promise.all(jobs)).filter(Boolean).slice(0, 6);
}

function mapAyahStatus(status) {
  if (status === "distorted") return "distorted";
  if (status === "truncated") return "truncated";
  return "valid";
}

export function mergeAiVerdict(local, aiResult) {
  const merged = { ...local };
  const localAyah = local.ayahStatus;
  const localTafsirWrong = local.tafsirStatus === "wrong";
  const mappedTafsir = TAFSIR_STATUS[aiResult.tafsirStatus] || TAFSIR_STATUS[aiResult.verdict] || local.tafsirStatus;
  if (mappedTafsir) merged.tafsirStatus = mappedTafsir;
  if (aiResult.verdict === "wrong") merged.tafsirStatus = "wrong";
  if (aiResult.explanation) merged.note = String(aiResult.explanation);
  if (aiResult.missingPart) merged.missing = String(aiResult.missingPart);
  if (aiResult.citedSource) merged.tafsirSource = String(aiResult.citedSource);
  if (aiResult.citedSource || aiResult.citedScholar) {
    merged.citation = [aiResult.citedSource, aiResult.citedScholar].filter(Boolean).join(" · ");
  }
  merged.concise = Boolean(aiResult.isConcise);
  merged.ai = true;
  merged.aiCached = Boolean(aiResult.cached);
  merged.aiBadge = "AI مقيّد بالتفاسير المعتمدة";
  merged.ayahStatus = localAyah;
  if (localAyah === "distorted" || localTafsirWrong) {
    merged.tafsirStatus = localTafsirWrong ? "wrong" : merged.tafsirStatus;
    if (localAyah === "distorted") merged.ayahStatus = "distorted";
  }
  finish(merged);
  if (localAyah === "distorted" || localTafsirWrong) {
    merged.verdict = "wrong";
    merged.tone = "wrong";
    merged.label = "تفسير خاطئ / محرّف";
    merged.ayahChip = localAyah === "distorted" ? "نص الآية: محرّف" : merged.ayahChip;
    merged.tafsirChip = "التفسير: خاطئ";
    merged.concise = false;
  }
  return merged;
}

export async function enhanceWithAi(result) {
  if (!result || result.empty) return result;
  const claim = String(result.claim || "").trim();
  if (!claim) {
    result.ai = false;
    result.aiBadge = "تحقق محلي";
    return result;
  }
  try {
    const verses = result.fixVerses?.length ? result.fixVerses : (result.verses || []);
    const verse = result.focus || verses[0];
    const allowlistedTafsirs = await collectAllowlistedTafsirs(verses);
    const ai = await verifyWithAI({
      userInput: result.input || "",
      claimText: claim,
      ayahRef: verse ? `${verse.s}:${verse.a}` : "",
      uthmaniText: verses.map((v) => v.text).join(" ") || verse?.text || "",
      ayahStatus: mapAyahStatus(result.ayahStatus),
      allowlistedTafsirs
    });
    if (!ai.ok || /allowlistedTafsirs|لم يتم إرفاق/.test(String(ai.result?.explanation || ""))) {
      result.ai = false;
      result.aiBadge = "تحقق محلي";
      return result;
    }
    return mergeAiVerdict(result, { ...ai.result, cached: ai.cached });
  } catch {
    result.ai = false;
    result.aiBadge = "تحقق محلي";
    return result;
  }
}
