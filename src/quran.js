import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, "..", "data", "quran-uthmani.json");

const raw = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
export const EDITION = raw.edition;
export const SURAH_NAMES = raw.names; // 114 Arabic surah names
export const SURAHS = raw.surahs;     // 114 arrays, 6,236 verified Uthmani verses

const MARKS = /[\u064B-\u065F\u0670\u0640\u06D6-\u06ED\u08D3-\u08FF\u200B-\u200F\uFEFF\u06DD\u06DE]/g;

export function toWesternDigits(str) {
  return String(str)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

export function normaliseArabic(input) {
  return toWesternDigits(String(input || ""))
    .replace(MARKS, "")
    .replace(/[\u0671\u0623\u0625\u0622]/g, "\u0627")
    .replace(/\u0649/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0626/g, "\u064A")
    .replace(/\u0621/g, "")
    .replace(/[^\u0621-\u064A0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Build normalized index of all 6,236 verses once at startup (~20ms)
const NORM_SURAH_NAMES = SURAH_NAMES.map((n) => normaliseArabic(n).replace(/^ال/, ""));
const VERSES = [];
const WORD_INDEX = new Map();

for (let s = 1; s <= SURAHS.length; s += 1) {
  const arr = SURAHS[s - 1];
  for (let a = 1; a <= arr.length; a += 1) {
    const text = arr[a - 1];
    const norm = normaliseArabic(text);
    const words = norm.split(" ").filter((w) => w.length >= 2);
    const idx = VERSES.length;
    VERSES.push({ s, a, text, norm, words, wordSet: new Set(words) });
    // Index 2-word bigrams and distinctive words (>= 4 chars)
    for (let i = 0; i < words.length; i += 1) {
      if (i + 1 < words.length) {
        const bg = words[i] + " " + words[i + 1];
        let list = WORD_INDEX.get(bg);
        if (!list) { list = []; WORD_INDEX.set(bg, list); }
        list.push(idx);
      }
      if (words[i].length >= 4) {
        const k = "w:" + words[i];
        let list = WORD_INDEX.get(k);
        if (!list) { list = []; WORD_INDEX.set(k, list); }
        if (list.length < 120) list.push(idx);
      }
    }
  }
}

export function getAyah(surah, ayah) {
  const s = Number(surah);
  const a = Number(ayah);
  if (!Number.isInteger(s) || s < 1 || s > SURAHS.length) return null;
  if (!Number.isInteger(a) || a < 1 || a > SURAHS[s - 1].length) return null;
  const surahName = SURAH_NAMES[s - 1];
  const text = SURAHS[s - 1][a - 1];
  return {
    surah: s,
    ayah: a,
    surahName,
    text,
    refLabel: `سورة ${surahName} · آية ${a}`,
    refKey: `${s}:${a}`
  };
}

export function getAyahRange(surah, startAyah, endAyah) {
  const s = Number(surah);
  const start = Number(startAyah);
  const end = Math.min(Number(endAyah || start), start + 2); // cap at 3 ayahs for concise DM
  const first = getAyah(s, start);
  if (!first) return null;
  if (!end || end <= start || end > SURAHS[s - 1].length) return first;
  const texts = [];
  for (let a = start; a <= end; a += 1) {
    texts.push(`${SURAHS[s - 1][a - 1]} (${a})`);
  }
  return {
    surah: s,
    ayah: start,
    endAyah: end,
    surahName: first.surahName,
    text: texts.join(" "),
    refLabel: `سورة ${first.surahName} · الآيات ${start}–${end}`,
    refKey: `${s}:${start}`
  };
}

export function findSurahByName(label) {
  const cleaned = normaliseArabic(label).replace(/^سوره\s+/, "").replace(/^ال/, "");
  if (!cleaned || cleaned.length < 2) return 0;
  for (let i = 0; i < NORM_SURAH_NAMES.length; i += 1) {
    if (NORM_SURAH_NAMES[i] === cleaned) return i + 1;
  }
  return 0;
}

/**
 * Locate a Quranic verse from user Arabic text:
 * 1. Famous named ayahs (آية الكرسي, etc.)
 * 2. Numeric reference like 2:255 or سورة البقرة 255
 * 3. Bigram + distinctive word overlap across all 6,236 Uthmani verses
 */
export function findAyahInText(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return null;
  const west = toWesternDigits(text);
  const norm = normaliseArabic(text);

  // 1. Famous verse shortcuts
  if (/ايه\s+الكرسي|اية\s+الكرسي/.test(norm)) {
    return { ...getAyah(2, 255), matchType: "named", ayahStatus: "valid" };
  }

  // 2a. Explicit numeric ref e.g. 2:255
  const numRef = west.match(/\b(\d{1,3})\s*[:：\/]\s*(\d{1,3})\b/);
  if (numRef) {
    const found = getAyah(Number(numRef[1]), Number(numRef[2]));
    if (found) return { ...found, matchType: "numeric_ref", ayahStatus: "valid" };
  }

  // 2b. Named surah + ayah number e.g. "سورة البقرة آية 255" or "البقرة 255"
  for (let i = 0; i < NORM_SURAH_NAMES.length; i += 1) {
    const sName = NORM_SURAH_NAMES[i];
    const re = new RegExp(`(?:سوره\\s+)?(?:ال)?${sName}\\s*(?:ايه|الآيه|الايه|رقم|:)?\\s*(\\d{1,3})`);
    const m = norm.match(re);
    if (m) {
      const found = getAyah(i + 1, Number(m[1]));
      if (found) return { ...found, matchType: "named_ref", ayahStatus: "valid" };
    }
  }

  // 3. Content search via bigrams & distinctive words
  const words = norm.split(" ").filter((w) => w.length >= 2 && !/^\d+$/.test(w));
  if (words.length < 2) return null;

  const scores = new Map();
  for (let i = 0; i < words.length; i += 1) {
    if (i + 1 < words.length) {
      const bg = words[i] + " " + words[i + 1];
      const hits = WORD_INDEX.get(bg);
      if (hits && hits.length <= 80) {
        const weight = hits.length <= 5 ? 5 : 3;
        for (const idx of hits) scores.set(idx, (scores.get(idx) || 0) + weight);
      }
    }
    if (words[i].length >= 4) {
      const hits = WORD_INDEX.get("w:" + words[i]);
      if (hits && hits.length <= 60) {
        const weight = hits.length <= 5 ? 2 : 1;
        for (const idx of hits) scores.set(idx, (scores.get(idx) || 0) + weight);
      }
    }
  }

  let bestIdx = -1;
  let bestScore = 0;
  for (const [idx, sc] of scores.entries()) {
    if (sc > bestScore) {
      bestScore = sc;
      bestIdx = idx;
    }
  }

  if (bestIdx === -1 || bestScore < 4) return null;
  const v = VERSES[bestIdx];
  const matchedWords = words.filter((w) => v.wordSet.has(w)).length;
  const coverage = matchedWords / Math.max(1, v.words.length);

  if (matchedWords < 2) return null;

  const ayahStatus = coverage >= 0.65 ? "valid" : "truncated";
  return {
    ...getAyah(v.s, v.a),
    matchType: "content",
    score: bestScore,
    ayahStatus
  };
}
