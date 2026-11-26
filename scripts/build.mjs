import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const BASE = "/tafsir";
const SITE = "https://emadowado.github.io/tafsir";

const FONTS = [
  ["@fontsource/scheherazade-new/files/scheherazade-new-arabic-400-normal.woff2", "scheherazade-new-arabic-400-normal.woff2"],
  ["@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2", "noto-naskh-arabic-arabic-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2", "ibm-plex-sans-arabic-arabic-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2", "ibm-plex-sans-arabic-arabic-600-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-400-normal.woff2", "ibm-plex-sans-arabic-latin-400-normal.woff2"],
  ["@fontsource/noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-400-normal.woff2", "noto-nastaliq-urdu-arabic-400-normal.woff2"]
];

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function arNum(value) {
  return String(value).replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[digit]);
}

function ayahLabel(ayah) {
  const text = String(ayah);
  if (text.includes("-")) return `الآيات ${text.split("-").map(arNum).join("–")}`;
  return `الآية ${arNum(text)}`;
}

function fold(value) {
  return String(value || "")
    .replace(/\u0670/g, "ا")
    .replace(/[\u064B-\u065F\u0640\u06D6-\u06ED]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/\u0649/g, "ي")
    .replace(/\u06CC/g, "ي")
    .replace(/\u06D2/g, "ي")
    .replace(/\u0624/g, "و")
    .replace(/\u0626/g, "ي")
    .replace(/\u06A9/g, "ك")
    .replace(/\u0629/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

function shownTafsir(verse) {
  const notes = String(verse.notes || "");
  if (/do not reuse it as tafsir|WITHOUT the Urdu text|verse \+ image only/i.test(notes)) return "";
  return verse.tafsir || "";
}

function ayahNumbers(ayah) {
  if (typeof ayah === "number") return [ayah];
  const parts = String(ayah).split("-").map((part) => Number(part));
  if (!Number.isFinite(parts[0])) return [];
  if (!Number.isFinite(parts[1])) return [parts[0]];
  const list = [];
  for (let n = parts[0]; n <= parts[1]; n += 1) list.push(n);
  return list;
}

function sudaisUrls(surah, ayah) {
  return ayahNumbers(ayah).map((n) => {
    const file = `${String(surah).padStart(3, "0")}${String(n).padStart(3, "0")}.mp3`;
    return `https://everyayah.com/data/Abdurrahmaan_As-Sudais_192kbps/${file}`;
  });
}

function tokenize(text) {
  const tokens = [];
  const re = /(\s+)|(\S+)/g;
  let match = re.exec(text);
  while (match) {
    if (match[1]) tokens.push({ text: match[1], space: true, word: false });
    else tokens.push({ text: match[2], space: false, word: /\p{L}/u.test(match[2]) });
    match = re.exec(text);
  }
  return tokens;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "content", file), "utf8"));
}

function wordCount(text) {
  return tokenize(text).filter((token) => token.word).length;
}

async function loadSudaisTimings(surahs) {
  const map = new Map();
  const queue = [...surahs];
  async function worker() {
    while (queue.length) {
      const surah = queue.pop();
      try {
        const res = await fetch(`https://api.qurancdn.com/api/qdc/audio/reciters/3/audio_files?chapter=${surah}&segments=true`);
        if (!res.ok) continue;
        const json = await res.json();
        const file = json.audio_files && json.audio_files[0];
        const byAyah = new Map();
        for (const row of (file && file.verse_timings) || []) {
          const ayah = Number(String(row.verse_key).split(":")[1]);
          const from = row.timestamp_from || 0;
          const segments = (row.segments || [])
            .filter((seg) => Array.isArray(seg) && seg.length >= 3)
            .sort((a, b) => a[0] - b[0])
            .map((seg) => [Math.max(0, seg[1] - from), Math.max(0, seg[2] - from)]);
          if (segments.length) byAyah.set(ayah, segments);
        }
        map.set(surah, byAyah);
      } catch {
        /* proportional fallback at playback */
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return map;
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, "assets", "fonts"), { recursive: true });

const verses = readJson("verses.json");
const series = readJson("series.json");
const meanings = readJson("word-meanings.json");
const byId = new Map(verses.map((verse) => [verse.id, verse]));
if (verses.length !== 121) throw new Error(`expected 121 verses, got ${verses.length}`);
if (series.length !== 28) throw new Error(`expected 28 series, got ${series.length}`);
const standalone = verses.filter((verse) => !verse.series);
if (standalone.length !== 38) throw new Error(`expected 38 standalone, got ${standalone.length}`);
const sudaisTimings = await loadSudaisTimings(new Set(verses.map((verse) => verse.surah_number)));

function timingsFor(verse) {
  const byAyah = sudaisTimings.get(verse.surah_number);
  const ayahs = ayahNumbers(verse.ayah);
  const parts = verse.verse_parts && verse.verse_parts.length === ayahs.length ? verse.verse_parts : null;
  const wordCounts = ayahs.map((ayah, index) => {
    if (parts) return wordCount(parts[index].text);
    if (ayahs.length === 1) return wordCount(verse.verse_uthmani);
    return 0;
  });
  const timings = byAyah ? ayahs.map((ayah, index) => {
    const segments = byAyah.get(ayah);
    if (!segments || segments.length !== wordCounts[index]) return null;
    return segments;
  }) : ayahs.map(() => null);
  return { wordCounts, timings };
}

const data = {
  verses: verses.map((verse) => {
    const tafsir = shownTafsir(verse);
    const timed = timingsFor(verse);
    return {
      id: verse.id,
      surahName: verse.surah_name,
      surahNumber: verse.surah_number,
      ayah: verse.ayah,
      ayahLabel: ayahLabel(verse.ayah),
      text: verse.verse_uthmani,
      tokens: tokenize(verse.verse_uthmani),
      tafsir,
      lang: verse.tafsir_lang === "ur" ? "ur" : "ar",
      seriesId: verse.series || null,
      audio: sudaisUrls(verse.surah_number, verse.ayah),
      wordCounts: timed.wordCounts,
      timings: timed.timings,
      search: fold([verse.surah_name, verse.surah_name_en, verse.ayah, verse.verse_uthmani, tafsir].join(" "))
    };
  }),
  series: series.map((item) => ({
    id: item.id,
    title: item.title,
    subtitle: item.subtitle || null,
    kind: item.kind,
    surahName: item.surah_name,
    surahNumber: item.surah_number,
    ayahRange: item.ayah_range,
    entries: item.entries
  })),
  meanings
};

for (const item of data.series) {
  for (const id of item.entries) {
    if (!byId.has(id)) throw new Error(`missing verse ${id} in ${item.id}`);
  }
}
const hidden = byId.get("39-21");
if (hidden && data.verses.find((verse) => verse.id === "39-21").tafsir) {
  throw new Error("39-21 tafsir should be omitted");
}

fs.writeFileSync(path.join(DIST, "assets", "data.json"), JSON.stringify(data));
fs.copyFileSync(path.join(ROOT, "content", "assets", "logo-transparent.png"), path.join(DIST, "assets", "logo-transparent.png"));
for (const [from, name] of FONTS) {
  fs.copyFileSync(path.join(ROOT, "node_modules", from), path.join(DIST, "assets", "fonts", name));
}
fs.copyFileSync(path.join(ROOT, "src", "style.css"), path.join(DIST, "assets", "app.css"));

const mark = await sharp(path.join(ROOT, "content", "assets", "logo-transparent.png"))
  .resize({ width: 420, height: 220, fit: "inside" })
  .toBuffer();
const icon = await sharp({
  create: { width: 512, height: 512, channels: 4, background: "#00010c" }
}).composite([{ input: mark, gravity: "centre" }]).png().toBuffer();
await sharp(icon).resize(32, 32).png().toFile(path.join(DIST, "assets", "favicon-32.png"));
await sharp(icon).resize(180, 180).png().toFile(path.join(DIST, "assets", "apple-touch.png"));
const ogBg = Buffer.from(`<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="#00010c"/>
  <circle cx="600" cy="300" r="220" fill="#1b0b4a"/>
</svg>`);
const logoWide = await sharp(path.join(ROOT, "content", "assets", "logo-transparent.png")).resize({ width: 680 }).toBuffer();
await sharp(ogBg).composite([{ input: logoWide, gravity: "centre" }]).png().toFile(path.join(DIST, "assets", "og.png"));

const bundled = spawnSync("npx", ["esbuild", "src/main.js", "--bundle", "--format=esm", "--outfile=dist/assets/app.js", "--minify"], {
  cwd: ROOT,
  stdio: "inherit"
});
if (bundled.status !== 0) process.exit(bundled.status || 1);

const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>تَفَسَر</title>
  <meta name="description" content="معرض آيات وتفسيرها">
  <meta name="theme-color" content="#00010c">
  <link rel="canonical" href="${SITE}/">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="ar_AR">
  <meta property="og:site_name" content="تَفَسَر">
  <meta property="og:title" content="تَفَسَر">
  <meta property="og:description" content="معرض آيات وتفسيرها">
  <meta property="og:url" content="${SITE}/">
  <meta property="og:image" content="${SITE}/assets/og.png">
  <meta property="og:image:alt" content="تَفَسَر">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="تَفَسَر">
  <meta name="twitter:image" content="${SITE}/assets/og.png">
  <link rel="icon" href="${BASE}/assets/favicon-32.png" type="image/png" sizes="32x32">
  <link rel="apple-touch-icon" href="${BASE}/assets/apple-touch.png">
  <link rel="stylesheet" href="${BASE}/assets/app.css">
</head>
<body>
  <canvas id="space"></canvas>
  <img id="logo" alt="تَفَسَر" width="609" height="236">
  <canvas id="fx"></canvas>
  <div id="preview" role="status" hidden>
    <p class="pv-verse" id="pv-verse"></p>
    <p class="pv-meta" id="pv-meta"></p>
  </div>
  <button type="button" id="logo-hit" hidden aria-label="تَفَسَر"></button>
  <p id="awham" hidden>أوهام لغوية</p>
  <aside id="panel" hidden>
    <h2 id="panel-title"></h2>
    <p id="panel-meta"></p>
    <svg id="panel-svg" viewBox="0 0 228 260"></svg>
  </aside>
  <button type="button" id="enter" hidden>ادخل</button>
  <div id="basmala" hidden>بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>
  <div id="finale" hidden>
    <p id="finale-a">صدق الله العظيم</p>
    <p id="finale-b" hidden>جزاك الله خيراً</p>
  </div>
  <button type="button" id="back" hidden>رجوع</button>
  <div id="verse" hidden>
    <button type="button" id="play">تلاوة السديس</button>
    <div class="verse-tilt" id="tilt">
      <p class="eyebrow" id="eyebrow" hidden>أوهام لغوية</p>
      <p class="meta" id="meta"></p>
      <div class="quran" id="quran" dir="rtl"></div>
      <p class="meaning" id="meaning" hidden></p>
      <div class="tafsir" id="tafsir" dir="rtl" hidden></div>
    </div>
    <p class="hint" id="hint"></p>
  </div>
  <button type="button" id="search-toggle" hidden aria-label="بحث">بحث</button>
  <form id="search" hidden>
    <input id="q" type="search" placeholder="ابحث في الآية أو التفسير" autocomplete="off" enterkeyhint="search" aria-label="بحث">
  </form>
  <button type="button" id="gyro" hidden>السماح بميل الجهاز</button>
  <script type="module" src="${BASE}/assets/app.js"></script>
</body>
</html>
`;
fs.writeFileSync(path.join(DIST, "index.html"), html);
fs.writeFileSync(path.join(DIST, ".nojekyll"), "");
fs.writeFileSync(path.join(DIST, "404.html"), html.replace("<title>تَفَسَر</title>", `<title>تَفَسَر</title>\n  <script>location.replace(${JSON.stringify(`${BASE}/`)}+location.hash)</script>`));

const shipped = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else shipped.push(path.relative(DIST, full));
  }
}
walk(DIST);
const images = shipped.filter((file) => /\.(webp|png|jpe?g)$/i.test(file));
const allowed = new Set(["assets/logo-transparent.png", "assets/favicon-32.png", "assets/apple-touch.png", "assets/og.png"]);
const banned = images.filter((file) => !allowed.has(file));
if (banned.length) throw new Error(`verse images shipped: ${banned.slice(0, 5).join(", ")}`);
const js = fs.readFileSync(path.join(DIST, "assets", "app.js"), "utf8");
if (!js.includes("WebGLRenderer")) throw new Error("bundle is missing the renderer");
const timedVerses = data.verses.filter((verse) => verse.timings.some(Boolean)).length;
console.log(`starfield built: ${data.verses.length} verses, ${data.series.length} series, ${standalone.length} standalone, timed ${timedVerses}`);
console.log(`shipped images: ${images.join(", ")}`);
