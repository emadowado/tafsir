import { findAyahInText, getAyah, getAyahRange, normaliseArabic } from "./quran.js";
import { collectAllowlistedTafsirs, conciseExcerpt } from "./tafsir.js";
import { callCarQa, callMizan, callShazam } from "./tafsir-ai.js";
import { downloadMedia, extractAudioMp3, PrivateMediaError } from "./media.js";

export const SITE_URL = "https://emadowado.github.io/tafsir/";
export const PRIVATE_REEL_REPLY =
  "المقطع من حساب خاص وما أقدر أفتحه، اكتب لي الآية أو الكلام اللي فيه وبأفسّره لك فوراً.";

const GREETING_RE =
  /^(السلام\s*عليكم|وعليكم\s*السلام|سلام|هلا|اهلا|أهلا|مرحبا|مرحب|مساء\s*الخير|صباح\s*الخير|مساعده|مساعدة|ابدا|ابدأ|start|help|hi|hello|كيف\s*استخدم|وش\s*تسوي)/i;

const CLAIM_INDICATORS_RE =
  /(معناها|معناه|تفسيرها|تفسيره|يقصد|المقصود|يدل\s*على|يعني|سمعت|يقولون|قالوا|هل\s*صحيح|صحيح\s*ان|صحيح\s*أن|خطأ|غلط|تحقق|الميزان|تدل\s*على|بمعنى|حكم|فتوى|معلومة|شائعة|منتشر)/;

const PURE_LOOKUP_RE =
  /^(تفسير|معنى|وش\s*معنى|اشرح|شرح|آية|اية|سورة|سوره)\s+/;

export const COMMENT_TRIGGER_KEYWORDS = ["تفسير", "معنى", "الميزان", "تحقق"];

export function isCommentTrigger(text) {
  const norm = normaliseArabic(text);
  return COMMENT_TRIGGER_KEYWORDS.some((kw) => norm.includes(normaliseArabic(kw)));
}

/**
 * Splits a formatted reply into Instagram-safe messages (<= 980 chars each)
 * without ever splitting inside a Quranic verse ﴿...﴾.
 */
export function splitInstagramMessages(fullText, maxLen = 980) {
  const clean = String(fullText || "").trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const blocks = clean.split(/\n\n+/).map((b) => b.trim()).filter(Boolean);
  const messages = [];
  let current = "";

  for (const block of blocks) {
    const candidate = current ? `${current}\n\n${block}` : block;
    if (candidate.length <= maxLen) {
      current = candidate;
      continue;
    }

    if (current) {
      messages.push(current);
      current = "";
    }

    if (block.length <= maxLen) {
      current = block;
      continue;
    }

    // If a single block is > maxLen AND contains a Quranic verse, keep the verse intact
    if (block.includes("﴿") && block.includes("﴾")) {
      const verseEnd = block.indexOf("﴾") + 1;
      const versePart = block.slice(0, verseEnd).trim();
      const restPart = block.slice(verseEnd).trim();
      if (versePart.length <= maxLen) {
        messages.push(versePart);
        if (restPart) current = restPart.slice(0, maxLen);
      } else {
        messages.push(versePart); // never truncate mid-ayah
        if (restPart) current = restPart.slice(0, maxLen);
      }
      continue;
    }

    // Split long prose block on sentence or space boundary
    let rem = block;
    while (rem.length > maxLen) {
      let cut = rem.lastIndexOf(". ", maxLen);
      if (cut < maxLen * 0.4) cut = rem.lastIndexOf(" ", maxLen);
      if (cut < 100) cut = maxLen;
      messages.push(rem.slice(0, cut + 1).trim());
      rem = rem.slice(cut + 1).trim();
    }
    current = rem;
  }

  if (current) messages.push(current);
  return messages.slice(0, 3);
}

function verdictLabel(verdict) {
  if (verdict === "valid") return "✅ صحيح وموثّق";
  if (verdict === "incomplete") return "⚠️ غير دقيق أو ناقص";
  return "❌ خطأ";
}

function looksLikeClaim(text, ayahMatch) {
  if (CLAIM_INDICATORS_RE.test(text)) return true;
  if (!ayahMatch) return true;
  // If user wrote significantly more than just the surah ref or verse itself
  const words = normaliseArabic(text).split(" ").filter(Boolean);
  if (ayahMatch.matchType === "numeric_ref" || ayahMatch.matchType === "named_ref") {
    return words.length > 6 && !PURE_LOOKUP_RE.test(text.trim());
  }
  const verseWords = normaliseArabic(ayahMatch.text).split(" ").filter(Boolean);
  return words.length > verseWords.length + 4;
}

function formatMizanReply({ ayah, mizanResult, tafsirs }) {
  const verdict = verdictLabel(mizanResult.verdict);
  const cited = mizanResult.citedSource || tafsirs[0]?.source || "التفسير الميسر";
  const parts = [
    `⚖️ الميزان: ${verdict}`,
    `📖 ${ayah.refLabel}\n﴿${ayah.text}﴾`,
    mizanResult.explanation ? `💡 التوضيح:\n${mizanResult.explanation}` : null,
    mizanResult.missingPart ? `📌 ما ينقص الكلام:\n${mizanResult.missingPart}` : null,
    `📚 المصدر: ${cited}`,
    `🔗 للمزيد على تفسّر: ${SITE_URL}`
  ].filter(Boolean);

  return splitInstagramMessages(parts.join("\n\n"));
}

function formatRecitationReply({ ayah, reciter, tafsirs, summaryText }) {
  const cited = tafsirs[0]?.source || "التفسير الميسر";
  const meaning = summaryText || conciseExcerpt(tafsirs[0]?.text || "", 360);
  const headerLines = [`📖 ${ayah.refLabel}`];

  if (reciter?.name && (reciter.confidence === "high" || reciter.confidence === "medium")) {
    const tag = reciter.confidence === "medium" ? " (يُحتمل)" : "";
    headerLines.push(`🎙️ القارئ: ${reciter.name}${tag}`);
  }

  const parts = [
    headerLines.join("\n"),
    `﴿${ayah.text}﴾`,
    meaning ? `✨ المعنى المختصر (${cited}):\n${meaning}` : null,
    `🔗 للمزيد على تفسّر: ${SITE_URL}`
  ].filter(Boolean);

  return splitInstagramMessages(parts.join("\n\n"));
}

export function buildWelcomeMessages() {
  return splitInstagramMessages(
    [
      "حيّاك الله في بوت «تفسّر» للقرآن الكريم 🌿",
      "وش أقدر أساعدك فيه هنا؟\n• حوّل لي أي ريلز تلاوة وأعطيك السورة والآية وتفسيرها الموثّق.\n• حوّل لي أي ريلز أو أرسل لي كلام منتشر عن تفسير آية وأفحصه لك بـ «الميزان» وأوضّح لك الصواب.\n• أو اكتب اسم السورة ورقم الآية (مثل: البقرة 255) ويجيك معناها فوراً.",
      `🔗 منصة تفسّر: ${SITE_URL}`
    ].join("\n\n")
  );
}

export async function processTextMessage(rawText) {
  const text = String(rawText || "").trim();
  if (!text || GREETING_RE.test(text)) {
    return {
      mode: "welcome",
      messages: buildWelcomeMessages(),
      meta: {}
    };
  }

  // 1. Locate ayah locally across all 6,236 verified Uthmani verses
  let ayahMatch = findAyahInText(text);

  // 2. Fallback: ask tafsir-ai shazam transcript mode to identify the ayah
  if (!ayahMatch) {
    const sh = await callShazam({ transcript: text }).catch(() => null);
    if (sh?.ok && sh.result?.matched) {
      const found = getAyah(sh.result.surah, sh.result.ayah);
      if (found) {
        ayahMatch = { ...found, matchType: "ai_transcript", ayahStatus: "valid" };
      }
    }
  }

  if (!ayahMatch) {
    return {
      mode: "no_ayah_found",
      messages: splitInstagramMessages(
        `ما قدرت أحدّد الآية المقصودة بدقة. اكتب الآية أو اسم السورة ورقمها (مثلاً: سورة البقرة 255) ومعها الكلام اللي تبي تتحقق منه، وبأجيب لك التفسير الموثّق فوراً.\n\n🔗 ${SITE_URL}`
      ),
      meta: {}
    };
  }

  const tafsirs = await collectAllowlistedTafsirs(ayahMatch.surah, ayahMatch.ayah);

  if (looksLikeClaim(text, ayahMatch)) {
    const ai = await callMizan({
      userInput: text,
      claimText: text,
      ayahRef: ayahMatch.refLabel,
      uthmaniText: ayahMatch.text,
      ayahStatus: ayahMatch.ayahStatus || "valid",
      allowlistedTafsirs: tafsirs
    });

    if (ai?.ok && ai.result) {
      return {
        mode: "mizan",
        messages: formatMizanReply({ ayah: ayahMatch, mizanResult: ai.result, tafsirs }),
        meta: {
          ayahRef: ayahMatch.refKey,
          verdict: ai.result.verdict,
          citedSource: ai.result.citedSource
        }
      };
    }
  }

  // Pure tafsir lookup (or graceful fallback if AI failed)
  let summaryText = "";
  if (tafsirs.length) {
    const qa = await callCarQa({
      question: `ما معنى هذه الآية باختصار ووضوح؟ (${text.slice(0, 120)})`,
      ayahRef: ayahMatch.refLabel,
      uthmaniText: ayahMatch.text,
      allowlistedTafsirs: tafsirs
    }).catch(() => null);
    if (qa?.ok && qa.result?.spokenAnswer) {
      summaryText = qa.result.spokenAnswer;
    }
  }

  return {
    mode: "tafsir_lookup",
    messages: formatRecitationReply({
      ayah: ayahMatch,
      reciter: null,
      tafsirs,
      summaryText
    }),
    meta: { ayahRef: ayahMatch.refKey }
  };
}

export async function processMediaMessage({
  url = "",
  audioBase64 = "",
  mimeType = "audio/mpeg",
  caption = "",
  mediaType = "ig_reel"
}) {
  const cleanCaption = String(caption || "").trim();

  // Image attachments (story/poster screenshots)
  if (mediaType === "image") {
    if (cleanCaption) {
      return processTextMessage(cleanCaption);
    }
    return {
      mode: "image_fallback",
      messages: splitInstagramMessages(
        `وصلتني الصورة! قراءة النص من الصور مباشرةً قيد التطوير حالياً، بس اكتب لي الآية أو الكلام الموجود في الصورة وبأتحقق لك منه بـ «الميزان» فوراً.\n\n🔗 ${SITE_URL}`
      ),
      meta: {}
    };
  }

  // Obtain audioBase64 (either passed directly or downloaded & extracted with ffmpeg)
  let b64 = String(audioBase64 || "").trim();
  let finalMime = mimeType || "audio/mpeg";

  if (!b64) {
    try {
      const { buffer } = await downloadMedia(url);
      const extracted = await extractAudioMp3(buffer);
      b64 = extracted.audioBase64;
      finalMime = extracted.mimeType;
    } catch (err) {
      if (err instanceof PrivateMediaError) {
        // Even if media is private, if Instagram sent a caption with a claim we could note it,
        // but obey exact required Arabic reply for private reels:
        return {
          mode: "private_media",
          messages: [PRIVATE_REEL_REPLY],
          meta: { error: err.message }
        };
      }
      if (cleanCaption) {
        return processTextMessage(cleanCaption);
      }
      return {
        mode: "media_error",
        messages: [PRIVATE_REEL_REPLY],
        meta: { error: err instanceof Error ? err.message : "Media processing error" }
      };
    }
  } else if (b64.length > 2_500_000) {
    // Re-encode large base64 clip through ffmpeg to stay fast and under 3MB limit
    const extracted = await extractAudioMp3(Buffer.from(b64, "base64"));
    b64 = extracted.audioBase64;
    finalMime = extracted.mimeType;
  }

  // Analyze audio via tafsir-ai shazam + inspect caption for tafsir claims
  const shazamRes = await callShazam({
    audioBase64: b64,
    mimeType: finalMime,
    transcript: cleanCaption.slice(0, 200)
  }).catch(() => null);

  const captionAyah = cleanCaption ? findAyahInText(cleanCaption) : null;
  const captionHasClaim = Boolean(cleanCaption && CLAIM_INDICATORS_RE.test(cleanCaption));

  // Case A: Caption contains a tafsir claim/debate -> run «الميزان»!
  if (captionHasClaim) {
    let targetAyah = captionAyah;
    if (!targetAyah && shazamRes?.ok && shazamRes.result?.matched) {
      targetAyah = getAyah(shazamRes.result.surah, shazamRes.result.ayah);
    }
    if (targetAyah) {
      const tafsirs = await collectAllowlistedTafsirs(targetAyah.surah, targetAyah.ayah);
      const ai = await callMizan({
        userInput: cleanCaption,
        claimText: cleanCaption,
        ayahRef: targetAyah.refLabel,
        uthmaniText: targetAyah.text,
        ayahStatus: targetAyah.ayahStatus || "valid",
        allowlistedTafsirs: tafsirs
      });
      if (ai?.ok && ai.result) {
        return {
          mode: "reel_mizan",
          messages: formatMizanReply({ ayah: targetAyah, mizanResult: ai.result, tafsirs }),
          meta: {
            ayahRef: targetAyah.refKey,
            verdict: ai.result.verdict,
            citedSource: ai.result.citedSource
          }
        };
      }
    }
  }

  // Case B: Quran recitation identified from reel audio
  if (shazamRes?.ok && shazamRes.result?.matched) {
    const r = shazamRes.result;
    const ayah = getAyahRange(r.surah, r.ayah, r.endAyah) || getAyah(r.surah, r.ayah);
    if (ayah) {
      const tafsirs = await collectAllowlistedTafsirs(ayah.surah, ayah.ayah);
      return {
        mode: "reel_recitation",
        messages: formatRecitationReply({
          ayah,
          reciter: r.reciter || null,
          tafsirs,
          summaryText: ""
        }),
        meta: {
          ayahRef: ayah.refKey,
          endAyah: r.endAyah || r.ayah,
          confidence: r.confidence,
          reciter: r.reciter?.name || null
        }
      };
    }
  }

  // Case C: Audio wasn't a recognized recitation, fallback to caption if present
  if (cleanCaption) {
    return processTextMessage(cleanCaption);
  }

  return {
    mode: "reel_unmatched",
    messages: splitInstagramMessages(
      `ما قدرت أتعرّف على تلاوة قرآنية واضحة في المقطع. إذا فيه كلام عن تفسير آية، اكتبه لي هنا وبأتحقق لك منه بـ «الميزان» فوراً.\n\n🔗 ${SITE_URL}`
    ),
    meta: { reason: shazamRes?.result?.reason || null }
  };
}
