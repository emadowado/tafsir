import { findAyahInText, getAyah, getAyahRange, normaliseArabic } from "./quran.js";
import { collectAllowlistedTafsirs, conciseExcerpt } from "./tafsir.js";
import { callCarQa, callMizan, callShazam } from "./tafsir-ai.js";
import {
  downloadMedia,
  extractAudioMp3,
  extractTikTokUrls,
  fetchTikTokMedia,
  isTikTokUrl,
  PrivateMediaError
} from "./media.js";

export const SITE_URL = "https://emadowado.github.io/tafsir/";
export const SHORT_SITE_URL = "emadowado.github.io/tafsir";
export const PRIVATE_VIDEO_REPLY =
  "المقطع خاص أو غير متاح، اكتب لي الآية أو الكلام اللي فيه وبأفسّره لك فوراً.";

const GREETING_RE =
  /^(السلام\s*عليكم|وعليكم\s*السلام|سلام|هلا|اهلا|أهلا|مرحبا|مرحب|مساء\s*الخير|صباح\s*الخير|مساعده|مساعدة|ابدا|ابدأ|start|help|hi|hello|كيف\s*استخدم|وش\s*تسوي)/i;

const CLAIM_INDICATORS_RE =
  /(معناها|معناه|تفسيرها|تفسيره|يقصد|المقصود|يدل\s*على|يعني|سمعت|يقولون|قالوا|هل\s*صحيح|صحيح\s*ان|صحيح\s*أن|خطأ|غلط|تحقق|الميزان|تدل\s*على|بمعنى|حكم|فتوى|معلومة|شائعة|منتشر)/;

const PURE_LOOKUP_RE =
  /^(تفسير|معنى|وش\s*معنى|اشرح|شرح|آية|اية|سورة|سوره)\s+/;

export const COMMENT_TRIGGER_KEYWORDS = [
  "تفسير",
  "معنى",
  "سورة",
  "آية",
  "ايه",
  "الميزان",
  "تحقق"
];

export function isCommentTrigger(text) {
  const norm = normaliseArabic(text);
  if (!norm) return false;
  if (COMMENT_TRIGGER_KEYWORDS.some((kw) => norm.includes(normaliseArabic(kw)))) {
    return true;
  }
  return Boolean(findAyahInText(text));
}

/**
 * Splits a formatted reply into TikTok DM-safe messages (<= 1000 chars each)
 * without ever splitting inside a Quranic verse ﴿...﴾.
 */
export function splitTikTokMessages(fullText, maxLen = 1000) {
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

    // Keep Quranic verse ﴿...﴾ intact — never cut mid-ayah
    if (block.includes("﴿") && block.includes("﴾")) {
      const verseEnd = block.indexOf("﴾") + 1;
      const versePart = block.slice(0, verseEnd).trim();
      const restPart = block.slice(verseEnd).trim();
      messages.push(versePart);
      if (restPart) current = restPart.slice(0, maxLen);
      continue;
    }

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
  const words = normaliseArabic(text).split(" ").filter(Boolean);
  if (ayahMatch.matchType === "numeric_ref" || ayahMatch.matchType === "named_ref") {
    return words.length > 6 && !PURE_LOOKUP_RE.test(text.trim());
  }
  if (ayahMatch.matchType === "named") {
    return words.length > 5 && !PURE_LOOKUP_RE.test(text.trim());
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
    `📚 التفسير المعتمد: ${cited}`,
    `🔗 للمزيد على تفسّر: ${SITE_URL}`
  ].filter(Boolean);

  return splitTikTokMessages(parts.join("\n\n"), 1000);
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

  return splitTikTokMessages(parts.join("\n\n"), 1000);
}

/**
 * Formats a concise TikTok public comment reply (<= 150 chars for TikTok's comment limit)
 * keeping the verified Uthmani ayah reference (and short ayah if it fits) + concise meaning + site link.
 */
function formatCommentReply({ ayah, meaning, verdict }) {
  const footer = ` ${SHORT_SITE_URL}`;
  const prefix = verdict
    ? `${verdictLabel(verdict)} · ${ayah.refLabel}: `
    : `📖 ${ayah.refLabel}: `;

  const maxTotal = 150;
  // Try including full Uthmani ayah if short enough to still leave room for meaning
  const fullAyahPart = `﴿${ayah.text}﴾ `;
  const cleanMeaning = String(meaning || "").replace(/\s+/g, " ").trim();

  if (prefix.length + fullAyahPart.length + 28 + footer.length <= maxTotal) {
    const avail = maxTotal - prefix.length - fullAyahPart.length - footer.length;
    const shortM = conciseExcerpt(cleanMeaning, avail);
    return `${prefix}${fullAyahPart}${shortM}${footer}`.trim();
  }

  // For long ayahs (like Ayat al-Kursi), include exact opening Uthmani words + concise meaning within 150 chars
  const ayahWords = ayah.text.split(/\s+/);
  const openingUthmani = ayahWords.length > 5
    ? `﴿${ayahWords.slice(0, 5).join(" ")}…﴾ `
    : fullAyahPart;

  const avail = maxTotal - prefix.length - openingUthmani.length - footer.length;
  if (avail >= 25 && cleanMeaning) {
    const shortM = conciseExcerpt(cleanMeaning, avail);
    return `${prefix}${openingUthmani}${shortM}${footer}`.trim();
  }

  const fallbackAvail = Math.max(20, maxTotal - prefix.length - footer.length);
  return `${prefix}${conciseExcerpt(cleanMeaning || ayah.text, fallbackAvail)}${footer}`.trim();
}

export function buildWelcomeMessages() {
  return splitTikTokMessages(
    [
      "حيّاك الله في بوت «تفسّر» للقرآن الكريم 🌿",
      "وش أقدر أساعدك فيه هنا؟\n• أرسل لي رابط أي مقطع تيك توك فيه تلاوة وأعطيك السورة والآية وتفسيرها الموثّق.\n• أرسل لي رابط مقطع أو كلام منتشر عن تفسير آية وأفحصه لك بـ «الميزان» وأوضّح لك الصواب.\n• أو اكتب اسم السورة ورقم الآية (مثل: البقرة 255) ويجيك معناها فوراً.",
      `🔗 منصة تفسّر: ${SITE_URL}`
    ].join("\n\n"),
    1000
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

  // If the DM contains a TikTok video link, handle it through the video pipeline
  const tiktokUrls = extractTikTokUrls(text);
  if (tiktokUrls.length > 0) {
    const remainingText = text.replace(tiktokUrls[0], "").trim();
    return processTikTokVideo({
      url: tiktokUrls[0],
      caption: remainingText
    });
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
      messages: splitTikTokMessages(
        `ما قدرت أحدّد الآية المقصودة بدقة. اكتب الآية أو اسم السورة ورقمها (مثلاً: سورة البقرة 255) ومعها الكلام اللي تبي تتحقق منه، أو أرسل رابط مقطع تيك توك وبأجيب لك التفسير الموثّق فوراً.\n\n🔗 ${SITE_URL}`,
        1000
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

  // Pure tafsir lookup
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

export async function processTikTokVideo({
  url = "",
  audioBase64 = "",
  mimeType = "audio/mpeg",
  caption = ""
}) {
  let cleanCaption = String(caption || "").trim();
  let b64 = String(audioBase64 || "").trim();
  let finalMime = mimeType || "audio/mpeg";

  // Obtain audio + metadata if audioBase64 wasn't passed directly
  if (!b64) {
    try {
      if (isTikTokUrl(url)) {
        const fetched = await fetchTikTokMedia(url);
        if (fetched.caption) {
          cleanCaption = cleanCaption ? `${cleanCaption} ${fetched.caption}` : fetched.caption;
        }
        b64 = fetched.audioBase64 || "";
        finalMime = fetched.mimeType || "audio/mpeg";
      } else if (url) {
        const { buffer } = await downloadMedia(url);
        const extracted = await extractAudioMp3(buffer);
        b64 = extracted.audioBase64;
        finalMime = extracted.mimeType;
      } else if (!cleanCaption) {
        throw new PrivateMediaError("Missing video URL");
      }
    } catch (err) {
      if (err instanceof PrivateMediaError) {
        return {
          mode: "private_video",
          messages: [PRIVATE_VIDEO_REPLY],
          meta: { error: err.message }
        };
      }
      if (cleanCaption) {
        return processTextMessage(cleanCaption);
      }
      return {
        mode: "media_error",
        messages: [PRIVATE_VIDEO_REPLY],
        meta: { error: err instanceof Error ? err.message : "Media processing error" }
      };
    }
  } else if (b64.length > 2_500_000) {
    // Re-encode large base64 clip via ffmpeg to keep it compact and <= 25s
    const extracted = await extractAudioMp3(Buffer.from(b64, "base64"));
    b64 = extracted.audioBase64;
    finalMime = extracted.mimeType;
  }

  // If we have audio, run tafsir-ai shazam
  const shazamRes = b64
    ? await callShazam({
        audioBase64: b64,
        mimeType: finalMime,
        transcript: cleanCaption.slice(0, 200)
      }).catch(() => null)
    : null;

  const captionAyah = cleanCaption ? findAyahInText(cleanCaption) : null;
  const captionHasClaim = Boolean(cleanCaption && CLAIM_INDICATORS_RE.test(cleanCaption));

  // Case A: Tafsir claim / debate in caption -> run «الميزان»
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
          mode: "tiktok_mizan",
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

  // Case B: Quran recitation identified from audio
  if (shazamRes?.ok && shazamRes.result?.matched) {
    const r = shazamRes.result;
    const ayah = getAyahRange(r.surah, r.ayah, r.endAyah) || getAyah(r.surah, r.ayah);
    if (ayah) {
      const tafsirs = await collectAllowlistedTafsirs(ayah.surah, ayah.ayah);
      return {
        mode: "tiktok_recitation",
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

  // Case C: Fallback to caption if present
  if (cleanCaption) {
    return processTextMessage(cleanCaption);
  }

  return {
    mode: "tiktok_unmatched",
    messages: splitTikTokMessages(
      `ما قدرت أتعرّف على تلاوة قرآنية واضحة في المقطع. إذا فيه كلام عن تفسير آية، اكتبه لي هنا وبأتحقق لك منه بـ «الميزان» فوراً.\n\n🔗 ${SITE_URL}`,
      1000
    ),
    meta: { reason: shazamRes?.result?.reason || null }
  };
}

/**
 * Processes a public TikTok comment on «تفسّر»'s own videos.
 * Returns { shouldReply, mode, replyText, messages, meta }.
 */
export async function processCommentText(rawText) {
  const text = String(rawText || "").trim();
  if (!text || !isCommentTrigger(text)) {
    return {
      shouldReply: false,
      mode: "comment_ignored",
      replyText: "",
      messages: [],
      meta: {}
    };
  }

  let ayahMatch = findAyahInText(text);
  if (!ayahMatch) {
    const sh = await callShazam({ transcript: text }).catch(() => null);
    if (sh?.ok && sh.result?.matched) {
      const found = getAyah(sh.result.surah, sh.result.ayah);
      if (found) ayahMatch = { ...found, matchType: "ai_transcript", ayahStatus: "valid" };
    }
  }

  if (!ayahMatch) {
    const replyText = `حيّاك الله 🌿 أرسل لي الآية أو رابط المقطع في الخاص وبأجيب لك تفسيرها الموثّق فوراً! ${SHORT_SITE_URL}`;
    return {
      shouldReply: true,
      mode: "comment_prompt_dm",
      replyText,
      messages: [replyText],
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
    }).catch(() => null);

    if (ai?.ok && ai.result) {
      const replyText = formatCommentReply({
        ayah: ayahMatch,
        meaning: ai.result.explanation || tafsirs[0]?.text || "",
        verdict: ai.result.verdict
      });
      return {
        shouldReply: true,
        mode: "comment_mizan",
        replyText,
        messages: [replyText],
        meta: {
          ayahRef: ayahMatch.refKey,
          verdict: ai.result.verdict,
          length: replyText.length
        }
      };
    }
  }

  const meaning = tafsirs[0]?.text || "";
  const replyText = formatCommentReply({
    ayah: ayahMatch,
    meaning,
    verdict: null
  });

  return {
    shouldReply: true,
    mode: "comment_tafsir",
    replyText,
    messages: [replyText],
    meta: {
      ayahRef: ayahMatch.refKey,
      citedSource: tafsirs[0]?.source || "التفسير الميسر",
      length: replyText.length
    }
  };
}
