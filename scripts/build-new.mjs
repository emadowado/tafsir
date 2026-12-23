import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const ROOT = process.cwd();
const SITE = "https://emadowado.github.io/tafsir/";
const BASE = "/tafsir";

const FONTS = [
  ["@fontsource/scheherazade-new/files/scheherazade-new-arabic-400-normal.woff2", "scheherazade-new-arabic-400-normal.woff2"],
  ["@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2", "noto-naskh-arabic-arabic-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2", "ibm-plex-sans-arabic-arabic-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-500-normal.woff2", "ibm-plex-sans-arabic-arabic-500-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2", "ibm-plex-sans-arabic-arabic-600-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-700-normal.woff2", "ibm-plex-sans-arabic-arabic-700-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-400-normal.woff2", "ibm-plex-sans-arabic-latin-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-500-normal.woff2", "ibm-plex-sans-arabic-latin-500-normal.woff2"]
];

const PILLS = [["mizan", "الميزان"], ["shazam", "مَن القارئ؟"], ["card", "بطاقة المشاركة"], ["xbot", "بوت إكس"], ["dalil", "الاستدلال الصحيح"], ["car", "وضع السيارة"], ["quiz", "مسابقة الورد"]];
const arrow = '<svg class="arrow" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function html() {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>تَفَسَر · أدوات الفهم</title>
<meta name="description" content="تحقّق من الآية والتفسير، وتعرّف على التلاوة، وشارك بطاقة موثّقة، واستمع في السيارة، وراجع وردك — من مصادر التفسير المعتمدة فقط.">
<meta name="theme-color" content="#FBFBFD">
<link rel="canonical" href="${SITE}">
<meta property="og:type" content="website">
<meta property="og:title" content="تَفَسَر · أدوات الفهم">
<meta property="og:description" content="افهم الآية… قبل أن تنقلها.">
<meta property="og:url" content="${SITE}">
<meta property="og:locale" content="ar_SA">
<link rel="icon" href="${BASE}/hifz/assets/favicon-32.png" type="image/png">
<link rel="apple-touch-icon" href="${BASE}/hifz/assets/apple-touch.png">
<link rel="preload" href="${BASE}/assets/fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${BASE}/assets/logo-glyph-white.png" as="image" crossorigin>
<script>try{var t=localStorage.getItem("tafsir-new-theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t;document.querySelector('meta[name="theme-color"]').content=t==="dark"?"#08090A":"#FBFBFD"}catch(e){document.documentElement.dataset.theme="light"}</script>
<link rel="stylesheet" href="${BASE}/assets/new.css">
</head>
<body>
<a class="skip" href="#main">تخطَّ إلى المحتوى</a>
<header class="nav" id="nav">
  <div class="nav-in">
    <a class="brand" href="#/" aria-label="تَفَسَر — الرئيسية"><span class="logo" role="img" aria-label="تَفَسَر"></span></a>
    <nav class="pills" aria-label="الأدوات">${PILLS.map(([r, t]) => `<a class="pill" data-route="${r}" href="#/${r}">${t}</a>`).join("")}</nav>
    <div class="nav-end">
      <button type="button" id="theme" class="icon-btn" aria-pressed="false" aria-label="تبديل المظهر (فاتح / داكن)">
        <svg class="sun" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        <svg class="moon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
      </button>
    </div>
  </div>
</header>
<main id="main" tabindex="-1">
  <div id="page-home">
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-in">
        <span class="logo accent hero-logo" role="img" aria-label="تَفَسَر"></span>
        <h1 id="hero-title" class="display">افهم الآية… قبل أن تنقلها.</h1>
        <p class="lead reveal">تحقّق من نصّ الآية ومعناها في مصادر التفسير المعتمدة، ثم شاركها بطاقةً موثّقة — بلا تخمين ولا توليد.</p>
        <div class="workspace panel reveal" id="workspace">
          <div class="ws-head"><div id="flagship-seg"></div></div>
          <div class="ws-stack">
            <div class="ws-pane" data-ws="mizan" id="ws-mizan"></div>
            <div class="ws-pane" data-ws="dalil" id="ws-dalil"></div>
          </div>
        </div>
        <a class="quick-shazam reveal" data-route="shazam" href="#/shazam">
          <span class="quick-mic" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a3 3 0 0 1 3 3v5a3 3 0 1 1-6 0v-5a3 3 0 0 1 3-3Z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3.5M9 20.5h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span>
          <span class="quick-copy"><strong>مَن القارئ؟</strong><span class="caption">سمّعني التلاوة… أطلع لك السورة والآية وتفسيرها ومين القارئ.</span></span>
        </a>
      </div>
    </section>
    <section class="bento-sec" aria-labelledby="bento-title">
      <div class="wrap">
        <h2 id="bento-title" class="h2 reveal">أدوات تكمّل الميزان</h2>
        <div class="bento">
          <a class="tile t-shazam reveal" data-route="shazam" href="#/shazam"><span class="tile-n">٢</span><h3 class="tile-title">مَن القارئ؟</h3><p class="tile-sub">استمع للتلاوة أو ارفع مقطعًا، ونعرض الآية والتفسير ومين القارئ بلا توليد.</p><div class="mini shazam-mini" aria-hidden="true"><span class="quick-mic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a3 3 0 0 1 3 3v5a3 3 0 1 1-6 0v-5a3 3 0 0 1 3-3Z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3.5M9 20.5h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span></div>${arrow}</a>
          <a class="tile t-card reveal" data-route="card" href="#/card"><span class="tile-n">٣</span><h3 class="tile-title">بطاقة المشاركة الجاهزة</h3><p class="tile-sub">صورة PNG أنيقة بنص المصحف والتفسير، بمقاسات إكس والستوري والواتساب.</p><div class="mini mini-canvas" id="mini-card" aria-hidden="true"></div>${arrow}</a>
          <a class="tile t-x reveal" data-route="xbot" href="#/xbot"><span class="tile-n">٤</span><h3 class="tile-title">بوت إكس</h3><p class="tile-sub">معاينة الرد على التغريدة، ونصّه، ورابط النشر.</p><div class="mini" id="mini-tweet" aria-hidden="true"></div>${arrow}</a>
          <a class="tile t-car reveal" data-route="car" href="#/car"><span class="tile-n">٦</span><h3 class="tile-title">وضع السيارة</h3><p class="tile-sub">تلاوة بصوت قارئ ثم تفسير مسموع، بأزرار كبيرة.</p><div class="mini play" aria-hidden="true"><svg viewBox="0 0 64 64" width="72" height="72"><circle cx="32" cy="32" r="30" fill="none" stroke="currentColor" stroke-width="2"/><path d="M26 20l18 12-18 12z" fill="currentColor"/></svg></div>${arrow}</a>
          <a class="tile t-quiz reveal" data-route="quiz" href="#/quiz"><span class="tile-n">٧</span><h3 class="tile-title">مسابقة الورد</h3><p class="tile-sub">خمسة أسئلة من وردك، وتصدير ستوري إنستغرام.</p><div class="mini" id="mini-quiz" aria-hidden="true"></div>${arrow}</a>
        </div>
      </div>
    </section>
    <section class="method" aria-labelledby="method-title">
      <div class="wrap">
        <h2 id="method-title" class="h2 reveal">كيف نضمن الدقة</h2>
        <p class="lead reveal">نص الآية من مصحف موثّق (٦٬٢٣٦ آية). والتفسير نقلٌ حرفي من ستة تفاسير معتمدة فقط، ولا نولّد تفسيرًا ولا نُصدر فتوى.</p>
      </div>
    </section>
  </div>
  <div id="page-view" hidden>
    <div class="wrap view-wrap">
      <div class="view-head">
        <button type="button" id="back" class="back" aria-label="رجوع إلى الرئيسية">${arrow.replace('class="arrow"', 'class="chev"').replace("M15 5l-7 7 7 7", "M9 5l7 7-7 7")}<span>رجوع</span></button>
        <div class="view-title-row"><span class="num" id="view-n" aria-hidden="true"></span><h2 id="view-title" tabindex="-1"></h2></div>
        <p id="view-sub" class="lead"></p>
      </div>
      <div id="view-body"></div>
    </div>
  </div>
</main>
<footer class="foot">
  <div class="wrap">
    <p>هذه الأدوات للفهم والتحقّق وليست فتوى.</p>
  </div>
</footer>
<script type="module" src="${BASE}/assets/new.js"></script>
</body>
</html>
`;
}

export async function buildNew(dist) {
  const assets = path.join(dist, "assets");
  fs.mkdirSync(path.join(assets, "fonts"), { recursive: true });
  fs.mkdirSync(path.join(dist, "new"), { recursive: true });
  fs.mkdirSync(path.join(dist, "data"), { recursive: true });
  for (const [from, name] of FONTS) fs.copyFileSync(path.join(ROOT, "node_modules", from), path.join(assets, "fonts", name));
  fs.copyFileSync(path.join(ROOT, "content", "assets", "logo-glyph-white.png"), path.join(assets, "logo-glyph-white.png"));
  fs.copyFileSync(path.join(ROOT, "content", "assets", "logo-framed-white.png"), path.join(assets, "logo-framed-white.png"));

  const q = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "quran-uthmani.json"), "utf8"));
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "quran", "meta.json"), "utf8"));
  const names = meta.surahs.map((s) => s.name);
  if (names.length !== 114) throw new Error("surah names");
  fs.writeFileSync(path.join(dist, "data", "quran.min.json"), JSON.stringify({ names, surahs: q.surahs }));
  for (const f of ["topics", "misconceptions", "refuse"]) {
    fs.copyFileSync(path.join(ROOT, "content", "curated", `${f}.json`), path.join(dist, "data", `${f}.json`));
  }

  const vendor = path.join(assets, "vendor", "tesseract");
  fs.mkdirSync(path.join(vendor, "core"), { recursive: true });
  fs.mkdirSync(path.join(vendor, "lang"), { recursive: true });
  const T = path.join(ROOT, "node_modules", "tesseract.js", "dist");
  fs.copyFileSync(path.join(T, "tesseract.min.js"), path.join(vendor, "tesseract.min.js"));
  fs.copyFileSync(path.join(T, "worker.min.js"), path.join(vendor, "worker.min.js"));
  for (const f of ["tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"]) {
    fs.copyFileSync(path.join(ROOT, "node_modules", "tesseract.js-core", f), path.join(vendor, "core", f));
  }
  fs.copyFileSync(path.join(ROOT, "node_modules", "@tesseract.js-data", "ara", "4.0.0_best_int", "ara.traineddata.gz"), path.join(vendor, "lang", "ara.traineddata.gz"));

  await build({
    entryPoints: { new: path.join(ROOT, "src/new/index.js") },
    bundle: true,
    format: "esm",
    splitting: true,
    minify: true,
    target: "es2022",
    outdir: assets,
    chunkNames: "new-chunks/[name]-[hash]",
    logLevel: "warning"
  });
  await build({
    entryPoints: { "new-worker": path.join(ROOT, "src/new/worker.js") },
    bundle: true,
    format: "iife",
    minify: true,
    target: "es2022",
    outdir: assets,
    logLevel: "warning"
  });
  fs.copyFileSync(path.join(ROOT, "src", "new", "style.css"), path.join(assets, "new.css"));
  const page = html();
  fs.writeFileSync(path.join(dist, "index.html"), page);
  fs.writeFileSync(path.join(dist, "404.html"), page);
  fs.writeFileSync(path.join(dist, "new", "index.html"), redirectHtml());
  fs.writeFileSync(path.join(dist, "new", ".nojekyll"), "");
  fs.writeFileSync(path.join(dist, "sw.js"), `self.addEventListener("install", (event) => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("tafsir-platform")).map((key) => caches.delete(key)));
    await self.registration.unregister();
    const windows = await self.clients.matchAll({ type: "window" });
    for (const client of windows) client.navigate(client.url);
  })());
});
`);
  console.log("new: built / as the main site, /new/ redirects");
}

function redirectHtml() {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>تَفَسَر</title>
<link rel="canonical" href="${SITE}">
<meta http-equiv="refresh" content="0; url=../">
<script>window.location.replace('../' + location.hash)</script>
</head>
<body>
<p><a href="../">تَفَسَر</a></p>
</body>
</html>
`;
}
