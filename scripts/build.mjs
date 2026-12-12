import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const HIFZ = path.join(DIST, "hifz");
const BASE = "/tafsir/hifz";
const SITE = "https://emadowado.github.io/tafsir/hifz";
const FONTS = [
  ["@fontsource/scheherazade-new/files/scheherazade-new-arabic-400-normal.woff2", "scheherazade-new-arabic-400-normal.woff2"],
  ["@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2", "noto-naskh-arabic-arabic-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2", "ibm-plex-sans-arabic-arabic-400-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2", "ibm-plex-sans-arabic-arabic-600-normal.woff2"],
  ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-400-normal.woff2", "ibm-plex-sans-arabic-latin-400-normal.woff2"]
];

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(HIFZ, "assets", "fonts"), { recursive: true });

const data = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "hifz-demo.json"), "utf8"));
if (data.surahs.length !== 114) throw new Error(`expected 114 surahs, got ${data.surahs.length}`);
if (data.juzs.length !== 30) throw new Error(`expected 30 juz, got ${data.juzs.length}`);
if (data.galaxy.members.length < 5) throw new Error("expected the mock galaxy members");

fs.writeFileSync(path.join(HIFZ, "assets", "hifz-demo.json"), JSON.stringify(data));
fs.copyFileSync(path.join(ROOT, "content", "assets", "logo-transparent.png"), path.join(HIFZ, "assets", "logo-transparent.png"));
for (const [from, name] of FONTS) {
  fs.copyFileSync(path.join(ROOT, "node_modules", from), path.join(HIFZ, "assets", "fonts", name));
}
fs.copyFileSync(path.join(ROOT, "src", "style.css"), path.join(HIFZ, "assets", "app.css"));

const mark = await sharp(path.join(ROOT, "content", "assets", "logo-transparent.png"))
  .resize({ width: 420, height: 220, fit: "inside" })
  .toBuffer();
const icon = await sharp({
  create: { width: 512, height: 512, channels: 4, background: "#00010c" }
}).composite([{ input: mark, gravity: "centre" }]).png().toBuffer();
await sharp(icon).resize(32, 32).png().toFile(path.join(HIFZ, "assets", "favicon-32.png"));
await sharp(icon).resize(180, 180).png().toFile(path.join(HIFZ, "assets", "apple-touch.png"));

const bundled = spawnSync("npx", ["esbuild", "src/main.js", "--bundle", "--format=esm", "--outfile=dist/hifz/assets/app.js", "--minify"], {
  cwd: ROOT,
  stdio: "inherit"
});
if (bundled.status !== 0) process.exit(bundled.status || 1);

const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>تَفَسَر · الحفظ</title>
  <meta name="description" content="مجرة حفظ القرآن">
  <meta name="theme-color" content="#00010c">
  <link rel="canonical" href="${SITE}/">
  <meta property="og:title" content="تَفَسَر · الحفظ">
  <meta property="og:description" content="مجرة حفظ القرآن">
  <meta property="og:url" content="${SITE}/">
  <link rel="icon" href="${BASE}/assets/favicon-32.png" type="image/png">
  <link rel="apple-touch-icon" href="${BASE}/assets/apple-touch.png">
  <link rel="stylesheet" href="${BASE}/assets/app.css">
</head>
<body>
  <canvas id="space"></canvas>
  <img id="logo" alt="تَفَسَر" width="609" height="236">
  <button type="button" id="logo-hit" hidden aria-label="تَفَسَر"></button>
  <div id="gate" hidden>
    <div>
      <p class="eyebrow">تَفَسَر</p>
      <h1>مجرة الحفظ</h1>
    </div>
    <div class="choices">
      <button type="button" id="join-open">انضم إلى مجرة</button>
      <button type="button" id="own">مجرتك الخاصة</button>
    </div>
  </div>
  <div id="join" hidden>
    <h2>انضم إلى مجرة</h2>
    <label for="code">رمز الدعوة</label>
    <input id="code" placeholder="AKH-204" autocomplete="off">
    <p id="join-error" hidden></p>
    <div class="row"><button type="button" id="join-go">دخول</button></div>
    <label for="new-name">أو أنشئ مجرة ليجدك أصحابك</label>
    <input id="new-name" placeholder="اسم المجرة" autocomplete="off">
    <div class="row"><button type="button" id="create-go">أنشئ</button></div>
  </div>
  <div id="hud" hidden>
    <div class="hud-top">
      <div>
        <p id="galaxy-name"></p>
        <p id="who"></p>
      </div>
      <div class="hud-actions">
        <button type="button" id="to-team">الختمة</button>
        <button type="button" id="to-map">خريطة القرآن</button>
        <button type="button" id="to-cal">الأشهر</button>
        <button type="button" id="meteor-open" hidden>شهاب تحفيز</button>
      </div>
    </div>
    <div id="members"></div>
    <aside id="side" hidden></aside>
  </div>
  <button type="button" id="back" hidden>رجوع</button>
  <div id="labels"></div>
  <div id="card" hidden></div>
  <div id="timeline" hidden>
    <button type="button" id="replay">رحلة العودة</button>
    <input id="scrub" type="range" min="0" value="0" aria-label="خط الزمن">
    <p id="when"></p>
    <p id="count"></p>
  </div>
  <p id="replay-date" hidden></p>
  <div id="calendar" hidden></div>
  <div id="meteor" hidden>
    <h2>شهاب تحفيز</h2>
    <label for="meteor-text">رسالة قصيرة إلى فهد</label>
    <input id="meteor-text" value="ثبّت، نحن معك">
    <div class="row"><button type="button" id="meteor-send">أرسِل</button></div>
  </div>
  <p id="toast" hidden></p>
  <a id="classic-link" href="/tafsir/classic/" aria-label="نسخة التفسير"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2.2l2.1 6.4h6.7l-5.4 3.9 2.1 6.4L12 15.1 6.5 18.9l2.1-6.4L3.2 8.6h6.7z"/></svg></a>
  <div id="finale" hidden>
    <p>صدق الله العظيم</p>
    <p id="finale-b" hidden>جزاك الله خيراً</p>
  </div>
  <script type="module" src="${BASE}/assets/app.js"></script>
</body>
</html>
`;

fs.writeFileSync(path.join(HIFZ, "index.html"), html);
fs.writeFileSync(path.join(HIFZ, ".nojekyll"), "");
fs.writeFileSync(path.join(HIFZ, "404.html"), html.replace("<title>", `<title>`).replace("</title>", `</title>\n  <script>location.replace(${JSON.stringify(`${BASE}/`)})</script>`));

const shipped = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else shipped.push(path.relative(DIST, full));
  }
}
walk(DIST);
if (shipped.some((file) => file.endsWith(".webp"))) throw new Error("tafsir images must not ship");
const js = fs.readFileSync(path.join(HIFZ, "assets", "app.js"), "utf8");
if (!js.includes("WebGLRenderer")) throw new Error("bundle is missing the renderer");
if (js.includes("everyayah") || js.includes("Sudais")) throw new Error("recitation audio must not ship");
const V1 = path.join(DIST, "mushaf-v1");
fs.mkdirSync(path.join(V1, "assets", "fonts"), { recursive: true });
fs.mkdirSync(path.join(V1, "assets", "mushaf"), { recursive: true });
for (const [from, name] of FONTS) {
  fs.copyFileSync(path.join(ROOT, "node_modules", from), path.join(V1, "assets", "fonts", name));
}
fs.copyFileSync(path.join(ROOT, "src", "mushaf.css"), path.join(V1, "assets", "mushaf.css"));
fs.copyFileSync(path.join(ROOT, "content", "mushaf.json"), path.join(V1, "assets", "mushaf.json"));
for (const page of [603, 604]) {
  fs.copyFileSync(path.join(ROOT, "content", "mushaf", `p${page}.woff2`), path.join(V1, "assets", "mushaf", `p${page}.woff2`));
  fs.copyFileSync(path.join(ROOT, "content", "mushaf", `page-${page}.svg`), path.join(V1, "assets", "mushaf", `page-${page}.svg`));
}
fs.copyFileSync(path.join(HIFZ, "assets", "favicon-32.png"), path.join(V1, "assets", "favicon-32.png"));
const mushafJs = spawnSync("npx", ["esbuild", "src/mushaf.js", "--bundle", "--format=esm", "--outfile=dist/mushaf-v1/assets/mushaf.js", "--minify"], {
  cwd: ROOT,
  stdio: "inherit"
});
if (mushafJs.status !== 0) process.exit(mushafJs.status || 1);
const mushaf = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>تفسّر</title>
  <meta name="description" content="مصحف التفسير">
  <meta name="theme-color" content="#f4efe6">
  <link rel="icon" href="/tafsir/mushaf-v1/assets/favicon-32.png">
  <link rel="stylesheet" href="/tafsir/mushaf-v1/assets/mushaf.css">
</head>
<body>
  <div id="intro"><div class="brand">تفسّر</div></div>
  <header class="topbar">
    <div class="where"><b id="where-name">تفسّر</b><span id="where-ayah"></span></div>
    <button type="button" id="menu-btn" aria-label="القائمة">القائمة</button>
  </header>
  <aside id="drawer" aria-hidden="true">
    <div class="index">
      <div class="cartouche">
        <p>تفسّر</p>
        <h2>الفهرس</h2>
      </div>
      <div class="ornament" aria-hidden="true"></div>
      <nav id="drawer-nav">
        <button type="button" data-pane="surahs"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h6.5A2.5 2.5 0 0 1 13 8V19a2.5 2.5 0 0 0-2.5-1.5H4zM20 5.5h-6.5A2.5 2.5 0 0 0 11 8V19a2.5 2.5 0 0 1 2.5-1.5H20z"/></svg><span>السور</span></button>
        <button type="button" data-pane="juz"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12M6 8h12M7 12h10v8H7z"/></svg><span>الأجزاء</span></button>
        <button type="button" data-pane="fav"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v16l-5-3-5 3z"/></svg><span>المفضلة</span></button>
        <button type="button" id="open-compare"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h7v14H4zM13 5h7v14h-7"/></svg><span>المقارنة</span></button>
        <a href="/tafsir/hifz/"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l1.8 5.4h5.7l-4.6 3.4 1.8 5.4L12 14.2 7.3 17.4l1.8-5.4L4.5 8.6h5.7z"/></svg><span>الحفظ</span></a>
        <button type="button" data-pane="about"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8h.01"/></svg><span>عن التفسير</span></button>
        <button type="button" data-pane="legend"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l2 5 5 .4-3.8 3.2 1.2 5L12 15.2 7.6 17.6l1.2-5L5 9.4 10 9z"/></svg><span>رموز الهامش</span></button>
      </nav>
      <div class="ornament" aria-hidden="true"></div>
      <div class="index-quiet" data-read>
        <button type="button" id="fav">أضف إلى المفضلة</button>
        <button type="button" id="play">تلاوة الآية</button>
        <button type="button" id="play-page">تلاوة الصفحة</button>
        <button type="button" id="close-book">أغلق المصحف</button>
      </div>
      <div id="drawer-pane" hidden></div>
    </div>
  </aside>
  <main id="home">
    <div class="stage">
      <div class="book" id="book">
        <div class="volume">
          <div class="spine"></div>
          <div class="boards"><div class="cover-frame"><b>تفسّر</b><small>المصحف</small></div></div>
          <div class="edges" id="edges"></div>
          <button type="button" id="ribbon" aria-label="آخر موضع"></button>
        </div>
      </div>
      <p id="edge-tip" hidden></p>
      <form id="search" role="search">
        <input id="q" placeholder="ابحث عن سورة" aria-label="بحث">
      </form>
    </div>
  </main>
  <div id="menu" hidden></div>
  <section id="reader" hidden>
    <div class="spread">
      <div class="mushaf-col">
        <div class="mushaf" id="mushaf"></div>
      </div>
      <div class="panel">
        <div class="ayah-nav"><button type="button" id="next">الآية التالية</button></div>
        <h2 class="ayah" id="ayah-text"></h2>
        <div class="ayah-nav"><button type="button" id="prev">الآية السابقة</button></div>
        <div id="study"></div>
        <div id="surah-divider" class="surah-divider" hidden></div>
      </div>
    </div>
  </section>
  <footer class="dock" id="dock" hidden>
    <div class="tabs" id="tabs"></div>
    <button type="button" id="compare-btn">مقارنة</button>
    <div class="layers">
      <button type="button" id="layers-btn" hidden>طبقات</button>
      <div id="layer-menu" class="layer-menu" hidden></div>
    </div>
  </footer>
  <div id="card" class="card" hidden></div>
  <div id="compare-view" class="overlay compare" hidden></div>
  <script type="module" src="/tafsir/mushaf-v1/assets/mushaf.js"></script>
</body>
</html>
`;
fs.mkdirSync(V1, { recursive: true });
fs.writeFileSync(path.join(V1, "index.html"), mushaf);
fs.writeFileSync(path.join(V1, "404.html"), mushaf.replace("</title>", `</title>\n  <script>location.replace("/tafsir/mushaf-v1/")</script>`));
fs.writeFileSync(path.join(DIST, ".nojekyll"), "");
const { buildClassic } = await import("./build-classic.mjs");
await buildClassic(DIST);
const { buildPlatform } = await import("./build-platform.mjs");
await buildPlatform(DIST);
const { buildNew } = await import("./build-new.mjs");
await buildNew(DIST);
console.log(`hifz galaxy: ${data.surahs.length} surahs, ${data.juzs.length} juz, ${data.events.length} events`);
