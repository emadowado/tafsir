import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();
const CONTENT = path.join(ROOT, "content");
const DIST = path.join(ROOT, "dist");
const BASE = "/tafsir";
const SITE = "https://emadowado.github.io/tafsir";

const FONTS = [
  ["@fontsource/scheherazade-new/files/scheherazade-new-arabic-400-normal.woff2", "scheherazade-new-arabic-400-normal.woff2"],
  ["@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2", "noto-naskh-arabic-arabic-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2", "ibm-plex-sans-arabic-arabic-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2", "ibm-plex-sans-arabic-arabic-600-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-400-normal.woff2", "ibm-plex-sans-arabic-latin-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-600-normal.woff2", "ibm-plex-sans-arabic-latin-600-normal.woff2"],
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

function formatAyah(ayah) {
  return String(ayah)
    .split("-")
    .map((part) => arNum(part))
    .join("–");
}

function ayahPhrase(ayah) {
  return String(ayah).includes("-") ? `الآيات ${formatAyah(ayah)}` : `الآية ${formatAyah(ayah)}`;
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

function isLabel(block) {
  const text = block.trim();
  if (!text || text.includes("\n")) return false;
  return /^[-–—]\s*\S[\s\S]{0,48}?[-–—]\s*$/.test(text);
}

function renderTafsir(raw, lang) {
  const text = String(raw || "").replace(/\r\n/g, "\n");
  if (!text.trim()) return "";
  const blocks = text
    .split(/\n{2,}/)
    .map((block) => block.replace(/^\n+|\n+$/g, ""))
    .filter((block) => block.trim());
  const body = blocks
    .map((block) => {
      if (isLabel(block)) return `<p class="tafsir-label">${esc(block.trim())}</p>`;
      return `<p>${esc(block).replace(/\n/g, "<br>\n")}</p>`;
    })
    .join("\n");
  const language = lang === "ur" ? "ur" : "ar";
  return `<div class="tafsir" lang="${language}" dir="rtl"><div class="fleuron" aria-hidden="true"></div><div class="tafsir-body">${body}</div></div>`;
}

function verseMarkup(verse, tag) {
  const long = verse.verse_uthmani.length > 160 ? " quran-long" : "";
  return `<${tag} class="quran${long}" dir="rtl"><span class="orn" aria-hidden="true">﴿</span><span class="qtext">${esc(verse.verse_uthmani)}</span><span class="orn" aria-hidden="true">﴾</span></${tag}>`;
}

function plate(verse) {
  const range = String(verse.ayah).includes("-") ? " is-range" : "";
  return `<p class="plate"><span class="badge${range}" aria-hidden="true"><span>${esc(formatAyah(verse.ayah))}</span></span><span class="plate-text"><span class="surah-name">سورة ${esc(verse.surah_name)}</span><span class="ayah-name">${esc(ayahPhrase(verse.ayah))}</span></span></p>`;
}

function searchBlob(verse) {
  return fold([
    verse.surah_name,
    verse.surah_name_uthmani,
    verse.surah_name_en,
    verse.surah_number,
    verse.ayah,
    formatAyah(verse.ayah),
    ayahPhrase(verse.ayah),
    verse.verse_uthmani,
    shownTafsir(verse)
  ].join(" "));
}

function attrs(verse) {
  return `data-id="${esc(verse.id)}" data-type="${esc(verse.type)}" data-surah="${esc(verse.surah_number)}" data-q="${esc(searchBlob(verse))}" data-lang="${verse.tafsir_lang === "ur" ? "ur" : "ar"}"`;
}

function verseHref(id) {
  return `${BASE}/verse/${encodeURIComponent(id)}/`;
}

function descriptionFor(verse) {
  const text = shownTafsir(verse).replace(/\s+/g, " ").trim();
  if (!text) return `سورة ${verse.surah_name}، ${ayahPhrase(verse.ayah)}`;
  if (text.length <= 150) return text;
  return `${text.slice(0, 148).replace(/\s+\S*$/, "")}…`;
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 10);
}

function layout({ title, description, canonical, image, body, cssHref, jsHref, heading }) {
  const imageAlt = image.includes("og.png") ? "تَفَسَر" : title;
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="author" content="عماد الغامدي">
  <meta name="theme-color" content="#000022">
  <link rel="canonical" href="${esc(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="ar_AR">
  <meta property="og:site_name" content="تَفَسَر">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:image" content="${esc(image)}">
  <meta property="og:image:alt" content="${esc(imageAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${esc(image)}">
  <link rel="icon" href="${BASE}/assets/favicon-32.png" type="image/png" sizes="32x32">
  <link rel="apple-touch-icon" href="${BASE}/assets/apple-touch.png">
  <link rel="preload" href="${BASE}/assets/fonts/scheherazade-new-arabic-400-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="${BASE}/assets/fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${cssHref}">
</head>
<body data-base="${BASE}">
  <div class="cosmos" aria-hidden="true">
    <canvas id="stars"></canvas>
    <div class="orb orb-a"></div>
    <div class="orb orb-b"></div>
    <div class="orb orb-c"></div>
  </div>
  <div class="progress" aria-hidden="true"><span id="progress"></span></div>
  <a class="skip" href="#content">تخطي إلى المحتوى</a>
  <header class="site-header">
    <a class="brand" href="${BASE}/#top">
      <img src="${BASE}/assets/logo-transparent.png" width="609" height="236" alt="تَفَسَر">
    </a>
    <nav class="nav" aria-label="أقسام المعرض">
      <a href="${BASE}/#exhibition">المعرض</a>
      <a href="${BASE}/#gallery">البطاقات</a>
    </nav>
  </header>
  <main id="content">
    ${heading || ""}
    ${body}
  </main>
  <footer class="site-footer">
    <a class="brand" href="${BASE}/#top"><img src="${BASE}/assets/logo-transparent.png" width="609" height="236" alt="تَفَسَر"></a>
    <p>عماد الغامدي</p>
  </footer>
  <dialog class="lightbox zoom" id="zoom" aria-label="الشريحة">
    <button type="button" class="lb-close zoom-close">إغلاق</button>
    <img alt="">
  </dialog>
  <script src="${jsHref}" defer></script>
</body>
</html>
`;
}

function renderImage(img, sizes) {
  if (!img) return "";
  return `<img src="${img.src}" srcset="${img.srcset}" sizes="${sizes}" width="${img.width}" height="${img.height}" alt="" loading="lazy" decoding="async" data-full="${img.full}">`;
}

async function optimizeImage(sourceRel, destKey) {
  const source = path.resolve(CONTENT, sourceRel);
  const root = path.resolve(CONTENT);
  if (!source.startsWith(root + path.sep)) throw new Error(`مسار صورة غير مسموح: ${sourceRel}`);
  if (!fs.existsSync(source)) throw new Error(`صورة غير موجودة: ${sourceRel}`);
  const meta = await sharp(source).metadata();
  const width = meta.width || 1;
  const height = meta.height || 1;
  const targets = width >= 1000 ? [640, 960, 1400] : [400, width];
  const widths = [];
  for (const item of targets) {
    if (item <= width && !widths.includes(item)) widths.push(item);
  }
  if (!widths.length) widths.push(width);
  const outDir = path.join(DIST, "assets", path.dirname(destKey));
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.basename(destKey);
  const variants = [];
  for (const item of widths) {
    const filename = `${base}-${item}.webp`;
    await sharp(source)
      .resize({ width: item, withoutEnlargement: true })
      .webp({ quality: 68, effort: 4 })
      .toFile(path.join(outDir, filename));
    const url = `${BASE}/assets/${path.dirname(destKey)}/${filename}`.replace(/\\/g, "/");
    variants.push({ width: item, url });
  }
  const full = variants[variants.length - 1];
  const middle = variants[Math.min(1, variants.length - 1)];
  return {
    width,
    height,
    src: middle.url,
    full: full.url,
    srcset: variants.map((item) => `${item.url} ${item.width}w`).join(", ")
  };
}

function starSvg(count, width, height) {
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  let circles = "";
  for (let index = 0; index < count; index += 1) {
    const x = (random() * width).toFixed(1);
    const y = (random() * height).toFixed(1);
    const radius = (random() * 1.5 + 0.3).toFixed(2);
    const opacity = (random() * 0.55 + 0.25).toFixed(2);
    circles += `<circle cx="${x}" cy="${y}" r="${radius}" fill="#FCF4DF" opacity="${opacity}"/>`;
  }
  return circles;
}

async function writeBrandAssets() {
  const assetDir = path.join(DIST, "assets");
  fs.mkdirSync(assetDir, { recursive: true });
  fs.copyFileSync(path.join(CONTENT, "assets", "logo-transparent.png"), path.join(assetDir, "logo-transparent.png"));
  fs.copyFileSync(path.join(CONTENT, "assets", "logo-white.png"), path.join(assetDir, "logo-white.png"));
  fs.copyFileSync(path.join(CONTENT, "assets", "logo.png"), path.join(assetDir, "logo.png"));

  const logo = await sharp(path.join(CONTENT, "assets", "logo-transparent.png"))
    .resize({ width: 760, withoutEnlargement: true })
    .toBuffer();
  const background = Buffer.from(`<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#000022"/>
        <stop offset="0.5" stop-color="#1D014C"/>
        <stop offset="1" stop-color="#0C0C18"/>
      </linearGradient>
      <radialGradient id="v" cx="50%" cy="42%" r="48%">
        <stop offset="0" stop-color="#4201FF" stop-opacity="0.55"/>
        <stop offset="1" stop-color="#4201FF" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#g)"/>
    <rect width="1200" height="630" fill="url(#v)"/>
    ${starSvg(80, 1200, 630)}
  </svg>`);
  await sharp(background)
    .composite([{ input: logo, gravity: "centre" }])
    .png()
    .toFile(path.join(assetDir, "og.png"));

  const mark = await sharp(path.join(CONTENT, "assets", "logo-transparent.png"))
    .resize({ width: 420, height: 220, fit: "inside" })
    .toBuffer();
  const icon = await sharp({
    create: { width: 512, height: 512, channels: 4, background: "#0c0c18" }
  })
    .composite([{ input: mark, gravity: "centre" }])
    .png()
    .toBuffer();
  await sharp(icon).toFile(path.join(assetDir, "icon-512.png"));
  await sharp(icon).resize(180, 180).png().toFile(path.join(assetDir, "apple-touch.png"));
  await sharp(icon).resize(32, 32).png().toFile(path.join(assetDir, "favicon-32.png"));

  const fontDir = path.join(assetDir, "fonts");
  fs.mkdirSync(fontDir, { recursive: true });
  for (const [from, name] of FONTS) {
    const source = path.join(ROOT, "node_modules", from);
    if (!fs.existsSync(source)) throw new Error(`خط مفقود: ${from}`);
    fs.copyFileSync(source, path.join(fontDir, name));
  }
}

const KIND_LABEL = {
  story: "حكاية",
  question: "سؤال",
  awham: "أوهام لغوية",
  cards: "بطاقات"
};

function kindLabel(kind) {
  return KIND_LABEL[kind] || "سلسلة";
}

function countPhrase(count, forms) {
  if (count === 1) return forms.one;
  if (count === 2) return forms.two;
  if (count >= 3 && count <= 10) return `${arNum(count)} ${forms.few}`;
  return `${arNum(count)} ${forms.many}`;
}

function formatRange(range) {
  if (range == null || range === "") return "";
  if (Array.isArray(range)) return formatRange(range.join("-"));
  if (typeof range === "object") {
    if (range.start != null && range.end != null) return ayahPhrase(`${range.start}-${range.end}`);
    return "";
  }
  const text = String(range).trim();
  if (/^\d+\s*-\s*\d+$/.test(text)) return ayahPhrase(text.replace(/\s+/g, ""));
  if (/^\d+$/.test(text)) return ayahPhrase(text);
  return text;
}

function compactRange(range) {
  if (range == null || range === "") return "";
  if (Array.isArray(range)) return formatAyah(range.join("-"));
  if (typeof range === "object" && range.start != null && range.end != null) return formatAyah(`${range.start}-${range.end}`);
  const text = String(range).trim();
  if (/^\d+(\s*-\s*\d+)?$/.test(text)) return formatAyah(text.replace(/\s+/g, ""));
  return text;
}

function seriesHref(id) {
  return `${BASE}/series/${encodeURIComponent(id)}/`;
}

function absoluteUrl(assetPath) {
  return `${SITE}${assetPath.slice(BASE.length)}`;
}

function resolvePage(series, page) {
  if (typeof page === "number") return `assets/series/${series.id}/${String(page).padStart(2, "0")}.webp`;
  if (typeof page === "string") {
    if (page.startsWith("content/")) return page.slice("content/".length);
    if (page.startsWith("assets/")) return page;
    return `assets/series/${series.id}/${page}`;
  }
  if (page && typeof page === "object") {
    const src = page.src || page.image || page.path || page.file;
    if (src) return resolvePage(series, src);
  }
  throw new Error(`شريحة غير مفهومة في السلسلة ${series.id}`);
}

function loadSeries(verses) {
  const file = path.join(CONTENT, "series.json");
  const byId = new Map(verses.map((verse) => [verse.id, verse]));
  if (!fs.existsSync(file)) {
    if (verses.some((verse) => verse.series)) throw new Error("verses.json يشير إلى سلاسل وملف series.json غير موجود");
    console.log("no content/series.json yet — rendering standalone entries only");
    return { series: [], claimed: new Map() };
  }
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(data)) throw new Error("series.json يجب أن يكون مصفوفة");
  const seen = new Set();
  const claimed = new Map();
  for (const series of data) {
    if (!series.id || String(series.id).includes("/") || String(series.id).includes("..")) {
      throw new Error(`معرّف سلسلة غير صالح: ${series.id}`);
    }
    if (seen.has(series.id)) throw new Error(`سلسلة مكررة: ${series.id}`);
    seen.add(series.id);
    if (!series.title) throw new Error(`عنوان السلسلة ناقص: ${series.id}`);
    if (!Array.isArray(series.entries) || !series.entries.length) throw new Error(`سلسلة بلا آيات: ${series.id}`);
    if (!Array.isArray(series.pages)) throw new Error(`حقل pages ناقص في السلسلة ${series.id}`);
    for (const id of series.entries) {
      if (!byId.has(id)) throw new Error(`السلسلة ${series.id} تشير إلى آية غير موجودة: ${id}`);
      if (claimed.has(id)) throw new Error(`الآية ${id} واردة في أكثر من سلسلة`);
      claimed.set(id, series.id);
      const verse = byId.get(id);
      if (verse.series && verse.series !== series.id) {
        throw new Error(`الآية ${id} حقل series=${verse.series} بينما entries تضعها في ${series.id}`);
      }
    }
  }
  for (const verse of verses) {
    if (!verse.series) continue;
    if (!seen.has(verse.series)) throw new Error(`الآية ${verse.id} تشير إلى سلسلة غير موجودة: ${verse.series}`);
    if (claimed.get(verse.id) !== verse.series) {
      throw new Error(`الآية ${verse.id} حقل series=${verse.series} لكنها ليست ضمن entries`);
    }
  }
  return { series: data, claimed };
}

function seriesAttrs(series, members, surahs) {
  const blob = fold([
    series.title,
    series.subtitle,
    series.surah_name,
    series.surah_number,
    series.ayah_range ?? "",
    formatRange(series.ayah_range),
    kindLabel(series.kind),
    ...members.flatMap((verse) => [verse.surah_name, verse.surah_name_en, verse.ayah, verse.verse_uthmani, shownTafsir(verse)])
  ].join(" "));
  return `data-id="${esc(series.id)}" data-type="series" data-kind="${esc(series.kind || "")}" data-surah="${esc(series.surah_number)}" data-surahs="${esc(surahs.join(" "))}" data-q="${esc(blob)}"`;
}

function renderVerseBlock(verse, tag) {
  return `<section class="verse-block" id="verse-${esc(verse.id)}">
    ${plate(verse)}
    ${verseMarkup(verse, tag)}
    ${renderTafsir(shownTafsir(verse), verse.tafsir_lang)}
    <p class="permalink"><a href="${verseHref(verse.id)}">صفحة هذه الآية</a></p>
  </section>`;
}

function renderReel(slides, label) {
  if (!slides.length) return "";
  const figures = slides.map((image, index) => {
    const alt = `شريحة ${arNum(index + 1)} من ${label}`;
    const img = renderImage(image, "(min-width: 900px) 72vw, 92vw").replace('alt=""', `alt="${esc(alt)}"`);
    return `<figure class="reel-slide">${img}</figure>`;
  }).join("");
  const dots = slides.map((_, index) => `<button type="button" class="reel-dot" data-i="${index}" aria-label="الشريحة ${arNum(index + 1)}"></button>`).join("");
  return `<div class="reel" tabindex="0" aria-roledescription="شرائح">
    <div class="reel-track">${figures}</div>
    <div class="reel-bar">
      <button type="button" class="reel-prev">السابق</button>
      <span class="reel-status">${esc(arNum(1))} / ${esc(arNum(slides.length))}</span>
      <button type="button" class="reel-next">التالي</button>
    </div>
    <div class="reel-dots">${dots}</div>
  </div>`;
}

function renderCine(slides, label) {
  if (!slides.length) return "";
  const figures = slides.map((image, index) => {
    const alt = `شريحة ${arNum(index + 1)} من ${label}`;
    let img = renderImage(image, "(min-width: 900px) 80vw, 100vw").replace('alt=""', `alt="${esc(alt)}"`);
    if (index === 0) img = img.replace(' loading="lazy"', ' fetchpriority="high"');
    return `<figure class="cine-slide">${img}</figure>`;
  }).join("");
  return `<div class="cine" style="--n:${slides.length}">
    <div class="cine-sticky">
      ${figures}
      <div class="reel-bar cine-bar">
        <button type="button" class="reel-prev">السابق</button>
        <span class="reel-status"></span>
        <button type="button" class="reel-next">التالي</button>
      </div>
    </div>
  </div>`;
}

function seriesPlate(series) {
  const range = formatRange(series.ayah_range);
  const compact = compactRange(series.ayah_range);
  const badge = compact
    ? `<span class="badge${String(series.ayah_range).includes("-") || String(compact).includes("–") ? " is-range" : ""}" aria-hidden="true"><span>${esc(compact)}</span></span>`
    : "";
  return `<p class="plate">${badge}<span class="plate-text"><span class="surah-name">سورة ${esc(series.surah_name || "")}</span>${range ? `<span class="ayah-name">${esc(range)}</span>` : ""}</span></p>`;
}

function walkBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? walkBytes(full) : fs.statSync(full).size;
  }
  return total;
}

function pager(verse, verses) {
  const index = verses.findIndex((item) => item.id === verse.id);
  const prev = verses[index - 1];
  const next = verses[index + 1];
  const link = (item, label, rel) => {
    if (!item) return "<span></span>";
    return `<a href="${verseHref(item.id)}" rel="${rel}"><small>${label}</small><strong>سورة ${esc(item.surah_name)} · ${esc(ayahPhrase(item.ayah))}</strong></a>`;
  };
  return `<nav class="pager" aria-label="آيات مجاورة">${link(prev, "السابق", "prev")}${link(next, "التالي", "next")}</nav>`;
}

async function main() {
  const verses = JSON.parse(fs.readFileSync(path.join(CONTENT, "verses.json"), "utf8"));
  if (!Array.isArray(verses) || !verses.length) throw new Error("verses.json فارغ");
  const ids = new Set();
  for (const verse of verses) {
    if (!verse.id || ids.has(verse.id)) throw new Error(`معرّف مكرر أو ناقص: ${verse.id}`);
    ids.add(verse.id);
    if (!verse.verse_uthmani) throw new Error(`نص الآية ناقص: ${verse.id}`);
    if (verse.type !== "main" && verse.type !== "secondary") throw new Error(`نوع غير معروف: ${verse.id}`);
  }
  const sample = verses.find((verse) => verse.id === "108-1");
  if (!sample || !fold(sample.verse_uthmani).includes("اعطيناك")) {
    throw new Error(`فشل طي التشكيل: ${sample ? fold(sample.verse_uthmani) : "missing"}`);
  }
  const { series, claimed } = loadSeries(verses);
  const byId = new Map(verses.map((verse) => [verse.id, verse]));

  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
  await writeBrandAssets();

  const images = new Map();
  const slides = new Map();
  for (const verse of verses) {
    if (!verse.image || claimed.has(verse.id)) continue;
    images.set(verse.id, await optimizeImage(verse.image, `verses/${verse.id}`));
  }
  for (const item of series) {
    const list = [];
    for (let index = 0; index < item.pages.length; index += 1) {
      const rel = resolvePage(item, item.pages[index]);
      const name = String(index + 1).padStart(2, "0");
      list.push(await optimizeImage(rel, `series/${item.id}/${name}`));
    }
    slides.set(item.id, list);
  }
  const imageBytes = walkBytes(path.join(DIST, "assets", "verses")) + walkBytes(path.join(DIST, "assets", "series"));

  const cssRaw = fs.readFileSync(path.join(ROOT, "src", "site.css"));
  const jsRaw = fs.readFileSync(path.join(ROOT, "src", "site.js"));
  const cssName = `site.${hash(cssRaw)}.css`;
  const jsName = `site.${hash(jsRaw)}.js`;
  fs.writeFileSync(path.join(DIST, "assets", cssName), cssRaw);
  fs.writeFileSync(path.join(DIST, "assets", jsName), jsRaw);
  const cssHref = `${BASE}/assets/${cssName}`;
  const jsHref = `${BASE}/assets/${jsName}`;
  const logoImage = `${SITE}/assets/og.png`;

  const seriesById = new Map(series.map((item) => [item.id, item]));
  const standalone = verses.filter((verse) => !claimed.has(verse.id));
  const standaloneMains = standalone.filter((verse) => verse.type === "main");
  const standaloneCards = standalone.filter((verse) => verse.type === "secondary");
  const flow = [];
  const emitted = new Set();
  let cardBucket = [];
  const flushCards = () => {
    if (!cardBucket.length) return;
    flow.push({ type: "cards", verses: cardBucket });
    cardBucket = [];
  };
  for (const verse of verses) {
    const seriesId = claimed.get(verse.id);
    if (seriesId) {
      flushCards();
      if (!emitted.has(seriesId)) {
        emitted.add(seriesId);
        flow.push({ type: "series", series: seriesById.get(seriesId) });
      }
    } else if (verse.type === "main") {
      flushCards();
      flow.push({ type: "main", verse });
    } else {
      cardBucket.push(verse);
    }
  }
  flushCards();
  for (const item of series) {
    if (!emitted.has(item.id)) flow.push({ type: "series", series: item });
  }

  const exhibitTotal = flow.filter((item) => item.type !== "cards").length;
  let exhibitIndex = 0;
  let galleryMarked = false;
  const surahNames = new Map(verses.map((verse) => [verse.surah_number, verse.surah_name]));
  const surahCounts = new Map();
  const countSurah = (number) => {
    surahCounts.set(number, (surahCounts.get(number) || 0) + 1);
  };

  const renderCard = (verse) => {
    const img = images.get(verse.id);
    const tafsirText = shownTafsir(verse).trim();
    const language = verse.tafsir_lang === "ur" ? "ur" : "ar";
    const excerpt = tafsirText ? `<p class="excerpt" lang="${language}" dir="rtl">${esc(tafsirText)}</p>` : "";
    const figure = img ? `<figure class="card-fig">${renderImage(img, "(min-width: 1100px) 32vw, (min-width: 720px) 48vw, 100vw")}</figure>` : "";
    return `<a class="card" id="card-${esc(verse.id)}" href="${verseHref(verse.id)}" ${attrs(verse)}>
      ${figure}
      <span class="card-meta">
        ${plate(verse)}
        <span class="sr-only qtext">${esc(verse.verse_uthmani)}</span>
        ${excerpt}
      </span>
    </a>`;
  };

  const flowHtml = flow.map((item) => {
    if (item.type === "cards") {
      item.verses.forEach((verse) => countSurah(verse.surah_number));
      const id = galleryMarked ? "" : ' id="gallery"';
      galleryMarked = true;
      return `<div class="grid card-run"${id}>${item.verses.map(renderCard).join("\n")}</div>`;
    }
    const number = exhibitIndex;
    exhibitIndex += 1;
    if (item.type === "main") {
      countSurah(item.verse.surah_number);
      const verse = item.verse;
      return `<article class="exhibit hall" id="verse-${esc(verse.id)}" ${attrs(verse)} data-tone="${number % 4}">
        <div class="hall-inner">
          <p class="hall-kicker"><span class="hall-index">${esc(arNum(String(number + 1).padStart(2, "0")))}</span><span aria-hidden="true">/</span><span>${esc(arNum(exhibitTotal))}</span></p>
          ${plate(verse)}
          ${verseMarkup(verse, "h2")}
          ${renderTafsir(shownTafsir(verse), verse.tafsir_lang)}
          <p class="permalink"><a href="${verseHref(verse.id)}">صفحة هذه الآية</a></p>
        </div>
      </article>`;
    }
    const entry = item.series;
    const members = entry.entries.map((id) => byId.get(id));
    const surahs = [...new Set([entry.surah_number, ...members.map((verse) => verse.surah_number)])];
    surahs.forEach(countSurah);
    const label = kindLabel(entry.kind);
    const eyebrow = label === entry.title ? "" : `<span class="eyebrow">${esc(label)}</span>`;
    const keyword = entry.subtitle ? `<p class="series-keyword">${esc(entry.subtitle)}</p>` : "";
    return `<article class="exhibit series kind-${esc(entry.kind || "story")}" id="series-${esc(entry.id)}" ${seriesAttrs(entry, members, surahs)} data-tone="${number % 4}">
      <header class="series-banner">
        <p class="hall-kicker">${eyebrow}<span class="hall-index">${esc(arNum(String(number + 1).padStart(2, "0")))}</span><span aria-hidden="true">/</span><span>${esc(arNum(exhibitTotal))}</span></p>
        <h2 class="series-title">${esc(entry.title)}</h2>
        ${keyword}
        ${seriesPlate(entry)}
      </header>
      ${renderReel(slides.get(entry.id) || [], entry.title)}
      <div class="series-verses">
        ${members.map((verse) => renderVerseBlock(verse, "h3")).join("\n")}
      </div>
      <p class="permalink"><a href="${seriesHref(entry.id)}">عرض الشرائح</a></p>
    </article>`;
  }).join("\n");

  const options = [...surahCounts.keys()]
    .sort((a, b) => a - b)
    .map((number) => `<option value="${number}">${esc(surahNames.get(number) || number)} · ${esc(arNum(surahCounts.get(number)))}</option>`)
    .join("");
  const heroBits = [
    countPhrase(series.length, { one: "سلسلة واحدة", two: "سلسلتان", few: "سلاسل", many: "سلسلة" }),
    countPhrase(standaloneMains.length, { one: "قاعة واحدة", two: "قاعتان", few: "قاعات", many: "قاعة" }),
    countPhrase(standaloneCards.length, { one: "بطاقة واحدة", two: "بطاقتان", few: "بطاقات", many: "بطاقة" })
  ].filter(Boolean);
  const indexTotal = series.length + standalone.length;

  const home = layout({
    title: "تَفَسَر — معرض آيات وتفسيرها",
    description: "معرض آيات وتفسيرها من سلسلة تَفَسَر لعماد الغامدي.",
    canonical: `${SITE}/`,
    image: logoImage,
    cssHref,
    jsHref,
    heading: `<h1 id="top" class="sr-only">تَفَسَر</h1>`,
    body: `
      <section class="hero" aria-labelledby="top">
        <div class="logo-glow">
          <img class="hero-logo" src="${BASE}/assets/logo-transparent.png" width="609" height="236" alt="" fetchpriority="high">
        </div>
        <div class="hero-rule" aria-hidden="true"></div>
        <p class="tagline">معرض آيات وتفسيرها</p>
        <p class="counts">${heroBits.map((bit) => `<span>${esc(bit)}</span>`).join('<span class="dot" aria-hidden="true"></span>')}</p>
        <a class="scroll-cue" href="#catalog"><span>تصفح المعرض</span><i aria-hidden="true"></i></a>
      </section>
      <div class="catalog" id="catalog">
        <div class="catalog-bar">
          <label class="field"><span>السورة</span>
            <select id="surah-filter">
              <option value="">كل السور</option>
              ${options}
            </select>
          </label>
          <label class="field"><span>بحث</span>
            <input id="q" type="search" placeholder="ابحث في الآية أو التفسير" autocomplete="off" spellcheck="false" enterkeyhint="search">
          </label>
          <div class="catalog-tools">
            <p class="result-count" id="result-count" aria-live="polite">${esc(arNum(indexTotal))} من ${esc(arNum(indexTotal))}</p>
            <button type="button" class="text-btn" id="clear" hidden>مسح</button>
          </div>
        </div>
      </div>
      <p class="empty" id="empty" hidden>لا توجد آيات مطابقة.</p>
      <div class="exhibition" id="exhibition">
        <header class="section-head">
          <p class="eyebrow">المعرض</p>
          <p>${esc(countPhrase(series.length, { one: "سلسلة واحدة", two: "سلسلتان", few: "سلاسل", many: "سلسلة" }))}، كل واحدة قاعة بشرائحها وآياتها، ومعها ${esc(countPhrase(standalone.length, { one: "آية مستقلة", two: "آيتان مستقلتان", few: "آيات مستقلة", many: "آية مستقلة" }))}.</p>
        </header>
        ${flowHtml}
      </div>
      <dialog class="lightbox" id="lightbox" aria-modal="true">
        <div class="lb-shell">
          <button type="button" class="lb-close" id="lb-close">إغلاق</button>
          <div class="lb-layout">
            <div class="lb-copy">
              <div id="lb-plate"></div>
              <h2 class="quran" id="lb-title" dir="rtl"></h2>
              <div class="lb-tafsir" id="lb-tafsir" dir="rtl" hidden></div>
              <p class="lb-actions"><a id="lb-page" href="${BASE}/">الصفحة الكاملة</a><button type="button" class="text-btn" id="lb-copy">نسخ الرابط</button></p>
            </div>
            <figure class="lb-figure" id="lb-figure"><img id="lb-img" alt=""></figure>
          </div>
          <div class="lb-nav">
            <button type="button" id="lb-prev">السابق</button>
            <button type="button" id="lb-next">التالي</button>
          </div>
        </div>
      </dialog>`
  });

  fs.writeFileSync(path.join(DIST, "index.html"), home);

  for (const verse of verses) {
    const seriesId = claimed.get(verse.id);
    const parent = seriesId ? seriesById.get(seriesId) : null;
    const img = images.get(verse.id);
    const figure = img
      ? `<figure class="sheet-fig">${renderImage(img, "(min-width: 980px) 880px, 100vw").replace(' loading="lazy"', "")}</figure>`
      : "";
    const back = parent
      ? `${seriesHref(parent.id)}#verse-${encodeURIComponent(verse.id)}`
      : verse.type === "main"
        ? `${BASE}/#verse-${encodeURIComponent(verse.id)}`
        : `${BASE}/#card-${encodeURIComponent(verse.id)}`;
    const banner = parent ? `<p class="series-flag"><a href="${seriesHref(parent.id)}">من سلسلة «${esc(parent.title)}»</a></p>` : "";
    const title = `سورة ${verse.surah_name} · ${ayahPhrase(verse.ayah)} — تَفَسَر`;
    const description = descriptionFor(verse);
    const shareImage = img ? absoluteUrl(img.full) : logoImage;
    const page = layout({
      title,
      description,
      canonical: `${SITE}/verse/${encodeURIComponent(verse.id)}/`,
      image: shareImage,
      cssHref,
      jsHref,
      body: `<article class="sheet">
        <p class="back"><a href="${back}">العودة إلى المعرض</a></p>
        ${banner}
        ${figure}
        <div class="sheet-inner">
          ${plate(verse)}
          ${verseMarkup(verse, "h1")}
          ${renderTafsir(shownTafsir(verse), verse.tafsir_lang)}
        </div>
        ${pager(verse, verses)}
      </article>`
    });
    const dir = path.join(DIST, "verse", verse.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), page);
  }

  for (const entry of series) {
    const members = entry.entries.map((id) => byId.get(id));
    const range = formatRange(entry.ayah_range);
    const label = kindLabel(entry.kind);
    const keyword = entry.subtitle ? `<p class="series-keyword">${esc(entry.subtitle)}</p>` : "";
    const slideList = slides.get(entry.id) || [];
    const shareImage = slideList[0] ? absoluteUrl(slideList[0].full) : logoImage;
    const index = series.findIndex((item) => item.id === entry.id);
    const prev = series[index - 1];
    const next = series[index + 1];
    const neighbor = (item, text, rel) => item
      ? `<a href="${seriesHref(item.id)}" rel="${rel}"><small>${text}</small><strong>${esc(item.title)}</strong></a>`
      : "<span></span>";
    const page = layout({
      title: `${entry.title} — تَفَسَر`,
      description: `${entry.title}${entry.subtitle ? ` — ${entry.subtitle}` : ""} — سورة ${entry.surah_name}${range ? `، ${range}` : ""}`,
      canonical: `${SITE}/series/${encodeURIComponent(entry.id)}/`,
      image: shareImage,
      cssHref,
      jsHref,
      body: `<article class="sheet series-page kind-${esc(entry.kind || "story")}">
        <p class="back"><a href="${BASE}/#series-${encodeURIComponent(entry.id)}">العودة إلى المعرض</a></p>
        <header class="series-hero">
          ${label === entry.title ? "" : `<p class="eyebrow">${esc(label)}</p>`}
          <h1 class="series-title">${esc(entry.title)}</h1>
          ${keyword}
          ${seriesPlate(entry)}
        </header>
        ${renderCine(slideList, entry.title)}
        <div class="series-verses">
          ${members.map((verse) => renderVerseBlock(verse, "h2")).join("\n")}
        </div>
        <nav class="pager" aria-label="سلاسل مجاورة">${neighbor(prev, "السلسلة السابقة", "prev")}${neighbor(next, "السلسلة التالية", "next")}</nav>
      </article>`
    });
    const dir = path.join(DIST, "series", entry.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), page);
  }

  const missing = layout({
    title: "الصفحة غير موجودة — تَفَسَر",
    description: "هذه الصفحة غير موجودة في معرض تَفَسَر.",
    canonical: `${SITE}/`,
    image: logoImage,
    cssHref,
    jsHref,
    body: `<section class="missing"><div><h1>هذه الصفحة غير موجودة</h1><p><a href="${BASE}/">العودة إلى المعرض</a></p></div></section>`
  });
  fs.writeFileSync(path.join(DIST, "404.html"), missing);
  fs.writeFileSync(path.join(DIST, ".nojekyll"), "");
  fs.writeFileSync(path.join(DIST, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
  const urls = [
    `${SITE}/`,
    ...series.map((entry) => `${SITE}/series/${encodeURIComponent(entry.id)}/`),
    ...verses.map((verse) => `${SITE}/verse/${encodeURIComponent(verse.id)}/`)
  ];
  fs.writeFileSync(
    path.join(DIST, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((url) => `  <url><loc>${url}</loc></url>`)
      .join("\n")}\n</urlset>\n`
  );

  const indexHtml = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
  const seriesOnIndex = (indexHtml.match(/class="exhibit series/g) || []).length;
  const hallsOnIndex = (indexHtml.match(/class="exhibit hall"/g) || []).length;
  const cardsOnIndex = (indexHtml.match(/class="card"/g) || []).length;
  if (seriesOnIndex !== series.length) throw new Error(`السلاسل في الفهرس ${seriesOnIndex} والمطلوب ${series.length}`);
  if (hallsOnIndex !== standaloneMains.length) throw new Error(`القاعات المستقلة ${hallsOnIndex} والمطلوب ${standaloneMains.length}`);
  if (cardsOnIndex !== standaloneCards.length) throw new Error(`البطاقات المستقلة ${cardsOnIndex} والمطلوب ${standaloneCards.length}`);
  for (const verse of verses) {
    const needle = esc(verse.verse_uthmani);
    if (!indexHtml.includes(needle)) throw new Error(`نص الآية غير موجود في الصفحة الرئيسية: ${verse.id}`);
    if (claimed.has(verse.id) && indexHtml.includes(`id="card-${verse.id}"`)) {
      throw new Error(`آية داخل سلسلة ظهرت كبطاقة: ${verse.id}`);
    }
    const page = fs.readFileSync(path.join(DIST, "verse", verse.id, "index.html"), "utf8");
    if (!page.includes(needle)) throw new Error(`نص الآية غير موجود في صفحتها: ${verse.id}`);
    const privateNotes = [verse.notes, claimed.has(verse.id) ? seriesById.get(claimed.get(verse.id)).notes : ""].filter((note) => note && note.length > 24);
    for (const note of privateNotes) {
      const snippet = note.slice(0, 24);
      if (indexHtml.includes(snippet) || page.includes(snippet)) throw new Error(`تسرّبت الملاحظات الداخلية: ${verse.id}`);
    }
    const hidden = shownTafsir(verse);
    if (!hidden.trim() && verse.tafsir && verse.tafsir.trim()) {
      const snippet = verse.tafsir.trim().slice(0, 24);
      if (page.includes(snippet)) throw new Error(`عُرض تفسير مستبعد: ${verse.id}`);
    }
  }
  for (const entry of series) {
    if (!indexHtml.includes(esc(entry.title))) throw new Error(`عنوان السلسلة غير موجود: ${entry.id}`);
    if (entry.subtitle && !indexHtml.includes(esc(entry.subtitle))) throw new Error(`الكلمة المفتاحية غير موجودة: ${entry.id}`);
    const page = fs.readFileSync(path.join(DIST, "series", entry.id, "index.html"), "utf8");
    if (!page.includes(esc(entry.title))) throw new Error(`صفحة السلسلة بلا عنوان: ${entry.id}`);
    if (entry.notes && entry.notes.length > 24 && (page.includes(entry.notes.slice(0, 24)) || indexHtml.includes(entry.notes.slice(0, 24)))) {
      throw new Error(`تسرّبت ملاحظات السلسلة: ${entry.id}`);
    }
    for (const id of entry.entries) {
      const needle = esc(byId.get(id).verse_uthmani);
      if (!page.includes(needle)) throw new Error(`نص الآية ${id} غير موجود في سلسلة ${entry.id}`);
    }
    if ((page.match(/class="cine-slide"/g) || []).length !== entry.pages.length) {
      throw new Error(`عدد الشرائح لا يطابق pages في ${entry.id}`);
    }
  }

  console.log(`built ${verses.length} verses, ${series.length} series, ${standalone.length} standalone (${standaloneMains.length} halls, ${standaloneCards.length} cards)`);
  console.log(`images ${(imageBytes / 1024 / 1024).toFixed(1)} MB`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
