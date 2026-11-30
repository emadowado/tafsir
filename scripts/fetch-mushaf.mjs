import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "content", "mushaf.json");
const FONT_DIR = path.join(ROOT, "content", "mushaf");
const PAGES = [603, 604];
const SURAHS = [109, 110, 111, 112, 113, 114];
const SCHOLARS = [
  { id: "kathir", name: "ابن كثير", quran: 14, cite: "quran.com API v4 · ar-tafsir-ibn-kathir (14)" },
  { id: "tabari", name: "الطبري", quran: 15, cite: "quran.com API v4 · ar-tafsir-al-tabari (15)" },
  { id: "saddi", name: "السعدي", quran: 91, cite: "quran.com API v4 · ar-tafseer-al-saddi (91)" },
  { id: "muyassar", name: "التفسير الميسر", quran: 16, cite: "quran.com API v4 · ar-tafsir-muyassar (16)" },
  { id: "ashur", name: "ابن عاشور", github: "ar-tafseer-tahrir-al-tanwir", cite: "spa5k/tafsir_api · ar-tafseer-tahrir-al-tanwir (التحرير والتنوير)" }
];

function htmlToText(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/h[1-6]>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

const chapters = [];
for (const id of SURAHS) {
  const json = await getJson(`https://api.quran.com/api/v4/chapters/${id}?language=ar`);
  chapters.push(json.chapter);
}

const pages = [];
for (const number of PAGES) {
  const json = await getJson(`https://api.quran.com/api/v4/verses/by_page/${number}?words=true&word_fields=text_uthmani,code_v2,line_number&per_page=50`);
  const lines = new Map();
  const keys = [];
  for (const verse of json.verses) {
    keys.push(verse.verse_key);
    for (const word of verse.words) {
      const line = word.line_number;
      if (!lines.has(line)) lines.set(line, []);
      lines.get(line).push({
        key: verse.verse_key,
        type: word.char_type_name,
        uthmani: word.text_uthmani || "",
        code: word.code_v2 || word.text || ""
      });
    }
  }
  const max = Math.max(...lines.keys());
  const packed = [];
  for (let n = 1; n <= max; n += 1) packed.push({ n, words: lines.get(n) || [] });
  pages.push({ number, lines: packed, keys });
}

const ayahKeys = pages.flatMap((page) => page.keys);
const tafsirCache = new Map();

async function quranTafsir(resource, key) {
  const json = await getJson(`https://api.quran.com/api/v4/tafsirs/${resource}/by_ayah/${key}`);
  return htmlToText(json.tafsir?.text || "");
}

async function githubTafsir(slug, key) {
  const [surah, ayah] = key.split(":");
  const url = `https://raw.githubusercontent.com/spa5k/tafsir_api/main/tafsir/${slug}/${surah}/${ayah}.json`;
  const res = await fetch(url);
  if (res.status === 404) return "";
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const json = await res.json();
  return htmlToText(json.text || "");
}

const jobs = [];
for (const key of ayahKeys) {
  for (const scholar of SCHOLARS) {
    jobs.push({ key, scholar });
  }
}
const queue = jobs.slice();
async function worker() {
  while (queue.length) {
    const job = queue.shift();
    const id = `${job.scholar.id}:${job.key}`;
    try {
      const text = job.scholar.quran
        ? await quranTafsir(job.scholar.quran, job.key)
        : await githubTafsir(job.scholar.github, job.key);
      tafsirCache.set(id, text);
    } catch (error) {
      console.warn("missing", id, error.message);
      tafsirCache.set(id, "");
    }
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

const gharibBySurah = new Map();
for (const surah of SURAHS) {
  const url = `https://raw.githubusercontent.com/spa5k/tafsir_api/main/tafsir/al-muyassar-fi-al-gharib/${surah}.json`;
  const res = await fetch(url);
  if (!res.ok) {
    gharibBySurah.set(surah, []);
    continue;
  }
  const rows = await res.json();
  gharibBySurah.set(surah, rows.map((row) => {
    const raw = String(row.text || "");
    const match = raw.match(/^﴿([^﴾]+)﴾\s*[:：]\s*([\s\S]*)$/);
    return {
      ayah: row.ayah,
      quote: match ? match[1].trim() : "",
      meaning: (match ? match[2] : raw).trim(),
      source: "الميسر في الغريب · spa5k/tafsir_api al-muyassar-fi-al-gharib"
    };
  }));
}

function audioUrl(key) {
  const [surah, ayah] = key.split(":").map(Number);
  const file = `${String(surah).padStart(3, "0")}${String(ayah).padStart(3, "0")}.mp3`;
  return `https://everyayah.com/data/Abdurrahmaan_As-Sudais_192kbps/${file}`;
}

const ayahs = ayahKeys.map((key) => {
  const [surah, ayah] = key.split(":").map(Number);
  const page = pages.find((item) => item.keys.includes(key));
  const words = page.lines.flatMap((line) => line.words.filter((word) => word.key === key && word.type === "word"));
  return {
    key,
    surah,
    ayah,
    page: page.number,
    text: words.map((word) => word.uthmani).join(" "),
    audio: audioUrl(key),
    tafsirs: SCHOLARS.map((scholar) => ({
      id: scholar.id,
      name: scholar.name,
      cite: scholar.cite,
      text: tafsirCache.get(`${scholar.id}:${key}`) || ""
    })),
    gharib: (gharibBySurah.get(surah) || []).filter((row) => row.ayah === ayah)
  };
});

const surahs = chapters.map((chapter) => {
  const first = ayahs.find((ayah) => ayah.surah === chapter.id && ayah.ayah === 1);
  const kathir = first?.tafsirs.find((item) => item.id === "kathir")?.text || "";
  return {
    n: chapter.id,
    name: chapter.name_arabic,
    place: chapter.revelation_place === "madinah" ? "madani" : "makki",
    verses: chapter.verses_count,
    page: chapter.pages[0],
    intro: {
      name: "ابن كثير",
      cite: "quran.com API v4 · ar-tafsir-ibn-kathir (14)، مطلع تفسير الآية الأولى",
      text: kathir.slice(0, 900)
    }
  };
});

fs.mkdirSync(FONT_DIR, { recursive: true });
for (const number of PAGES) {
  const url = `https://verses.quran.com/fonts/quran/hafs/v2/woff2/p${number}.woff2`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`font ${number} ${res.status}`);
  fs.writeFileSync(path.join(FONT_DIR, `p${number}.woff2`), Buffer.from(await res.arrayBuffer()));
}

const data = {
  mushaf: "KFGQPC Hafs v2 (QCF) page fonts from verses.quran.com, glyph codes code_v2 from api.quran.com/api/v4",
  pages,
  surahs,
  ayahs,
  scholars: SCHOLARS.map(({ id, name, cite }) => ({ id, name, cite })),
  balagha: {
    available: false,
    note: "لا يتوفر وسم بلاغي لكل كلمة من مصدر مقروء آلياً. نص التحرير والتنوير ظاهر في كرسي ابن عاشور دون اختراع تقسيم بلاغي."
  }
};
fs.writeFileSync(OUT, JSON.stringify(data));
const missing = data.ayahs.flatMap((ayah) => ayah.tafsirs.filter((item) => !item.text).map((item) => `${ayah.key}:${item.id}`));
console.log(`pages ${pages.map((p) => p.number + ":" + p.keys[0] + ".." + p.keys.at(-1)).join(" | ")}`);
console.log(`ayahs ${ayahs.length} missing ${missing.length}`);
if (missing.length) console.log(missing.join(", "));
