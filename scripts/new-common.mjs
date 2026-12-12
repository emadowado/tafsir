export const ALLOWED = {
  "ar-tafsir-muyassar": "الميسر",
  "ar-tafseer-al-saddi": "السعدي",
  "ar-tafsir-ibn-kathir": "ابن كثير",
  "ar-tafsir-al-tabari": "الطبري",
  "ar-tafsir-al-baghawi": "البغوي",
  "ar-tafseer-al-qurtubi": "القرطبي"
};

export const CITATIONS = {
  "ar-tafsir-muyassar": { book: "التفسير الميسر", scholar: "نخبة من العلماء" },
  "ar-tafseer-al-saddi": { book: "تيسير الكريم الرحمن", scholar: "عبد الرحمن السعدي" },
  "ar-tafsir-ibn-kathir": { book: "تفسير القرآن العظيم", scholar: "ابن كثير" },
  "ar-tafsir-al-tabari": { book: "جامع البيان عن تأويل آي القرآن", scholar: "الطبري" },
  "ar-tafsir-al-baghawi": { book: "معالم التنزيل", scholar: "البغوي" },
  "ar-tafseer-al-qurtubi": { book: "الجامع لأحكام القرآن", scholar: "القرطبي" }
};

export const FORBIDDEN_MARKERS = ["kashshaf", "zamakhshari", "tafsir-al-razi", "al-razi", "muqatil", "maqatil"];

const MARKS = /[\u064B-\u065F\u0670\u0640\u06D6-\u06ED\u08D3-\u08FF\u200B-\u200F\uFEFF\u06DD\u06DE]/g;

export function normalise(input) {
  return String(input)
    .replace(MARKS, "")
    .replace(/[\u0671\u0623\u0625\u0622]/g, "\u0627")
    .replace(/\u0649/g, "\u064A")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0626/g, "\u064A")
    .replace(/\u0621/g, "")
    .replace(/[^\u0621-\u064A\u0660-\u0669\u06F0-\u06F9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const BASMALA = normalise("بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ").split(" ");

export function stripBasmala(text, surah, ayah) {
  const clean = text.replace(/^\uFEFF/, "").trim();
  if (ayah !== 1 || surah === 1 || surah === 9) return clean;
  const words = clean.split(/\s+/);
  const head = normalise(words.slice(0, 4).join(" ")).split(" ");
  if (head.length === 4 && head.every((w, i) => w === BASMALA[i])) return words.slice(4).join(" ");
  throw new Error(`basmala not found at ${surah}:${ayah}`);
}

export function sentencesOf(text) {
  return String(text).split(/(?<=[.!?؟۔])\s+/).map((s) => s.trim()).filter(Boolean);
}

export async function fetchTafsir(slug, surah, ayah) {
  if (!Object.hasOwn(ALLOWED, slug)) throw new Error(`tafsir slug not allowed: ${slug}`);
  const url = `https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${slug}/${surah}/${ayah}.json`;
  let last;
  for (let i = 0; i < 4; i += 1) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return String((await res.json()).text || "");
    } catch (error) {
      last = error;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw last;
}

export function parseRef(ref) {
  const [s, a] = ref.split(":").map(Number);
  return { s, a };
}
