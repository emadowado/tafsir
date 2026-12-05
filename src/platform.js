import { BALAGHA, CATEGORIES } from "./ikhlas-balagha.js";
import { GROUPS, LIBRARY, SCIENCES, bookById } from "./library.js";
import { extractAsbab, isnadRanges, segment, splitSentences } from "./segment.js";

const BASE = "/tafsir";
const READY = LIBRARY.filter((book) => book.slug);
const RECITERS = [
  { id: "afasy", name: "العفاسي", folder: "Alafasy_128kbps", segments: 7 },
  { id: "sudais", name: "السديس", folder: "Abdurrahmaan_As-Sudais_192kbps", segments: 3 },
  { id: "husary", name: "الحصري", folder: "Husary_128kbps" },
  { id: "minshawi", name: "المنشاوي", folder: "Minshawy_Murattal_128kbps" },
  { id: "basit", name: "عبد الباسط", folder: "Abdul_Basit_Murattal_192kbps" }
];
const AR = "٠١٢٣٤٥٦٧٨٩";
const ar = (value) => String(value).replace(/\d/g, (digit) => AR[digit]);
const PLACE = "tafsir.platform.place";
const FAV = "tafsir.platform.favs";
const meta = await fetch(`${BASE}/assets/quran/meta.json`).then((res) => res.json());
const byKey = new Map(meta.ayahs.map(([surah, ayah, page, text]) => [`${surah}:${ayah}`, { surah, ayah, page, text }]));
const bySurah = new Map(meta.surahs.map((surah) => [surah.n, surah]));
const order = meta.ayahs.map(([surah, ayah]) => `${surah}:${ayah}`);
const juzPages = meta.juzs.map((juz) => ({ n: juz.n, page: byKey.get(`${juz.surah}:${juz.ayah}`).page }));
const tafsirCache = new Map();
const segCache = new Map();
const gharibCache = new Map();
let roots = null;
const state = {
  key: "1:1",
  page: 1,
  scholar: "muyassar",
  card: 0,
  layer: "tafsir",
  script: "madinah",
  reciter: "afasy",
  repeat: 1,
  left: 0,
  cats: { taqdim: true, tarif: true, fasl: true, siyagh: true, kinaya: false },
  pointAt: {}
};
const player = new Audio();
player.id = "recitation";
document.body.append(player);
let queue = [];

const DIGIT = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9", "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9" };
function norm(value) {
  return String(value || "")
    .replace(/[٠-٩۰-۹]/g, (digit) => DIGIT[digit] || digit)
    .replace(/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED\u08D3-\u08FF]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/[ئىی]/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ء/g, "")
    .replace(/[^\u0621-\u064Aa-z0-9:\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function compact(value) {
  return norm(value).replace(/\s/g, "");
}
const searchIndex = meta.ayahs.map(([surah, ayah, , text]) => ({
  key: `${surah}:${ayah}`,
  compact: compact(text),
  name: bySurah.get(surah).name
}));
function htmlToText(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
function favs() {
  try { return JSON.parse(localStorage.getItem(FAV) || "[]"); } catch { return []; }
}
function savePlace() {
  localStorage.setItem(PLACE, JSON.stringify({ key: state.key, page: state.page }));
}
function surahName(key) {
  return bySurah.get(byKey.get(key).surah).name;
}
function juzOf(page) {
  let number = 1;
  for (const juz of juzPages) if (juz.page <= page) number = juz.n;
  return number;
}
function audioFile(key, folder) {
  const [surah, ayah] = key.split(":").map(Number);
  return `https://everyayah.com/data/${folder}/${String(surah).padStart(3, "0")}${String(ayah).padStart(3, "0")}.mp3`;
}

const app = document.getElementById("app");
app.innerHTML = `
<header class="topbar">
  <div class="nav-btns">
    <button type="button" id="back">رجوع</button>
    <button type="button" id="home-btn">الرئيسية</button>
  </div>
  <div class="where"><b id="where-name">تفسّر</b><span id="where-ayah"></span></div>
  <div class="nav-btns">
    <button type="button" id="theme-btn">الوضع</button>
    <button type="button" id="menu-btn">القائمة</button>
  </div>
</header>
<main id="home"></main>
<section id="reader" hidden>
  <div class="mushaf-col"><div class="mushaf" id="mushaf"></div></div>
  <div class="panel">
    <div class="ayah-nav"><button type="button" id="next">الآية التالية</button></div>
    <h2 class="ayah" id="ayah-text"></h2>
    <div class="ayah-nav"><button type="button" id="prev">الآية السابقة</button></div>
    <div id="script-box" class="vocab" hidden></div>
    <div id="vocab" class="vocab"></div>
    <div id="lens" class="lens" hidden></div>
    <div id="study"></div>
    <div id="surah-divider" class="surah-divider" hidden></div>
  </div>
</section>
<footer class="dock" id="dock" hidden>
  <div class="dock-row">
    <button type="button" id="play" title="تلاوة">تلاوة</button>
    <div id="reciter-chips" class="chips"></div>
    <button type="button" id="repeat-btn" title="تكرار">×١</button>
  </div>
  <div class="dock-row">
    <div class="tabs" id="tabs"></div>
    <button type="button" id="balagha-btn" title="البلاغة">البلاغة</button>
    <button type="button" id="compare-btn" title="مقارنة">مقارنة</button>
    <button type="button" id="layers-btn" title="طبقات">طبقات</button>
  </div>
  <div id="layer-menu" class="overlay" hidden></div>
</footer>
<aside id="drawer" aria-hidden="true"><div class="index"></div></aside>
<div id="pop" hidden></div>
<div id="card" class="card" hidden></div>
<div id="compare-view" class="overlay compare" hidden></div>
<p id="sync-note" class="sync-note" hidden></p>`;
document.getElementById("seo")?.setAttribute("hidden", "");

const SERVICES = [
  ["reader", "القارئ المزدوج", "صفحة المصحف ثابتة، والتفسير إلى جانبها"],
  ["library", "مكتبة التفاسير", "مجموعات كأمهات التفسير واللغة والآثار"],
  ["compare", "مقارنة التفاسير", "قولان جنباً إلى جنب من النص المحفوظ"],
  ["lens", "عدسة الكلمة", "المعنى والجذر ومواضع الكلمة"],
  ["balagha", "مستكشف البلاغة", "خمسة أصناف ملوّنة حيث وُثّق النص"],
  ["tilawa", "التلاوة والتكرار", "اختيار القارئ وتكرار الآية"],
  ["search", "البحث الذكي", "نص الآية بلا تشكيل، أو السورة ورقمها"],
  ["self", "القرآن يفسر نفسه", "الآيات المستشهد بها داخل التفسير"],
  ["surahs", "بطاقات السور", "مكية أو مدنية، ومطلع التفسير المحفوظ"],
  ["sciences", "علوم القرآن", "إعراب وقراءات وأسباب النزول"],
  ["mushafs", "المصاحف", "مصحف المدينة، ورش، والرسم الباكستاني"],
  ["lexicon", "المعاجم", "الغريب والجذر"],
  ["hifz", "معين الحفظ", "إخفاء الكلمات ثم كشفها"],
  ["quiz", "مراجعة الغريب", "اكشف المعنى بعد التذكر"],
  ["share", "مشاركة آية", "صورة للآية مع طرف من تفسيرها"],
  ["help", "المساعدة", "اختصارات والقفز إلى آية"]
];
function iconFor(id) {
  const paths = {
    reader: "M4 5h7v14H4zM13 5h7v14h-7",
    library: "M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 0-3 3z",
    compare: "M5 6h6v12H5zM13 6h6v12h-6",
    lens: "M11 6a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM15 15l4 4",
    balagha: "M5 16c2-6 4-6 7-12 3 6 5 6 7 12",
    tilawa: "M8 6v12M12 4v16M16 8v8",
    search: "M11 6a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM15 15l4 4",
    self: "M7 8h10M7 12h10M7 16h6",
    surahs: "M6 5h12v14H6zM9 9h6M9 13h6",
    sciences: "M12 4l7 4v8l-7 4-7-4V8z",
    mushafs: "M4 7h16v11H4zM8 7V5h8v2",
    lexicon: "M6 5h9a3 3 0 0 1 3 3v11H9a3 3 0 0 0-3 3z",
    hifz: "M7 8h10M7 12h10M7 16h6",
    quiz: "M12 6a4 4 0 0 1 2 7c-.8.6-1 1-1 2M12 18h.01",
    share: "M8 12l8-5M8 12l8 5M8 12H5",
    help: "M12 17h.01M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.4-1 1-1 1.7"
  };
  return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[id] || paths.help}"/></svg>`;
}
function paintHome() {
  const home = document.getElementById("home");
  home.replaceChildren();
  const sky = document.createElement("div");
  sky.className = "ambient";
  sky.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 18; i += 1) {
    const dot = document.createElement("i");
    dot.style.left = `${(i * 53) % 100}%`;
    dot.style.animationDelay = `${(i % 7) * 0.8}s`;
    sky.append(dot);
  }
  const hero = document.createElement("section");
  hero.className = "hero";
  const frame = document.createElement("div");
  frame.className = "hero-book";
  const img = document.createElement("img");
  img.alt = "";
  img.src = "https://www.mp3quran.net/api/quran_pages_svg/001.svg";
  frame.append(img);
  const copy = document.createElement("div");
  const title = document.createElement("h1");
  title.textContent = "تفسّر";
  const lede = document.createElement("p");
  lede.className = "lede";
  lede.textContent = "مصحف المدينة مع التفسير، بلا اختصار للنص";
  const form = document.createElement("form");
  form.id = "search";
  const input = document.createElement("input");
  input.id = "q";
  input.placeholder = "اكتب من الآية، أو البقرة ٢٥٥";
  input.setAttribute("aria-label", "بحث");
  form.append(input);
  const results = document.createElement("div");
  results.id = "results";
  results.className = "results";
  copy.append(title, lede, form, results);
  hero.append(frame, copy);
  const services = document.createElement("div");
  services.className = "services";
  SERVICES.forEach(([id, name, text]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "service";
    button.innerHTML = `${iconFor(id)}<span><b>${name}</b><small>${text}</small></span>`;
    button.addEventListener("click", () => openService(id));
    services.append(button);
  });
  const foot = document.createElement("footer");
  foot.className = "site-foot";
  foot.innerHTML = "<b>تفسّر</b><span>نص منقول بحرفه · مصحف المدينة مع التفسير</span>";
  home.append(sky, hero, services, foot);
  input.addEventListener("input", () => renderSearch(input.value, results));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const first = results.querySelector("button");
    if (first) first.click();
  });
}
function renderSearch(query, host) {
  host.replaceChildren();
  const folded = norm(query);
  const tight = folded.replace(/\s/g, "");
  if (tight.length < 2) return;
  const ref = folded.match(/^(\d+)\s*:\s*(\d+)$/);
  if (ref && byKey.has(`${Number(ref[1])}:${Number(ref[2])}`)) {
    addHit(host, `${Number(ref[1])}:${Number(ref[2])}`);
    return;
  }
  const named = folded.match(/^([\u0621-\u064A]+)\s+(\d+)$/);
  if (named) {
    const surah = meta.surahs.find((item) => norm(item.name).replace(/\s/g, "") === named[1].replace(/\s/g, ""));
    if (surah && byKey.has(`${surah.n}:${named[2]}`)) {
      addHit(host, `${surah.n}:${named[2]}`);
      return;
    }
  }
  meta.surahs.filter((surah) => norm(surah.name).includes(folded)).forEach((surah) => addHit(host, `${surah.n}:1`, `سورة ${surah.name}`));
  let count = 0;
  for (const row of searchIndex) {
    if (count >= 20) break;
    if (row.compact.includes(tight)) {
      addHit(host, row.key);
      count += 1;
    }
  }
  if (count < 8) {
    for (const [id, text] of tafsirCache) {
      if (count >= 12) break;
      if (!compact(text).includes(tight)) continue;
      const key = id.split(":").slice(1).join(":");
      addHit(host, key, "في تفسير محمّل");
      count += 1;
    }
  }
}
function addHit(host, key, extra) {
  const ayah = byKey.get(key);
  if (!ayah) return;
  const button = document.createElement("button");
  button.type = "button";
  const title = document.createElement("b");
  title.textContent = `${surahName(key)} ${ar(ayah.surah)}:${ar(ayah.ayah)}${extra ? ` · ${extra}` : ""}`;
  const snip = document.createElement("small");
  snip.textContent = ayah.text;
  button.append(title, snip);
  button.addEventListener("click", () => openAyah(key, ayah.ayah === 1));
  host.append(button);
}
function openService(id) {
  if (id === "search") { showHome(); document.getElementById("q")?.focus(); return; }
  if (id === "balagha") return showBalaghaExplorer();
  if (id === "surahs") return showSurahCards();
  if (id === "library") return showLibrary();
  if (id === "sciences") return showSciences();
  if (id === "mushafs") return showMushafs();
  if (id === "lexicon") return showLexicon();
  if (id === "quiz") return showQuiz();
  if (id === "help") return showHelp();
  const key = state.key && byKey.has(state.key) ? state.key : "1:1";
  openAyah(key, false);
  if (id === "compare") openCompare();
  if (id === "lens") showLens(byKey.get(key).text.split(" ")[0], 0);
  if (id === "tilawa") document.getElementById("play").focus();
  if (id === "self") showCitations();
  if (id === "share") shareAyah();
  if (id === "hifz") toggleHide();
}

function setDrawer(open) {
  const drawer = document.getElementById("drawer");
  drawer.classList.toggle("is-open", open);
  drawer.setAttribute("aria-hidden", open ? "false" : "true");
}
function buildDrawer() {
  const index = document.querySelector(".index");
  index.innerHTML = `
    <div class="cartouche"><h2>الفهرس</h2></div>
    <div class="ornament"></div>
    <form id="menu-search"><input id="mq" placeholder="بحث" aria-label="بحث في القائمة"></form>
    <div id="menu-results" class="results"></div>
    <nav id="drawer-nav">
      <button type="button" data-pane="surahs">السور</button>
      <button type="button" data-pane="juz">الأجزاء</button>
      <button type="button" data-pane="fav">المفضلة</button>
      <button type="button" id="open-compare">المقارنة</button>
      <button type="button" data-pane="about">عن المنصة</button>
      <a href="${BASE}/hifz/">الحفظ</a>
      <a href="${BASE}/mushaf-v1/">النموذج السابق</a>
    </nav>
    <div class="ornament"></div>
    <div class="index-quiet">
      <button type="button" id="fav">المفضلة</button>
      <button type="button" id="copy-ayah">نسخ مع المرجع</button>
      <button type="button" id="share">مشاركة</button>
      <button type="button" id="repeat">تكرار ×١</button>
      <button type="button" id="play-page">تلاوة الصفحة</button>
      <button type="button" id="close-read" hidden>أغلق</button>
    </div>
    <div id="drawer-pane"></div>`;
  document.getElementById("mq").addEventListener("input", (event) => renderSearch(event.target.value, document.getElementById("menu-results")));
  document.getElementById("drawer-nav").addEventListener("click", (event) => {
    const button = event.target.closest("[data-pane]");
    if (!button) return;
    const pane = document.getElementById("drawer-pane");
    pane.replaceChildren();
    if (button.dataset.pane === "surahs") {
      meta.surahs.forEach((surah) => pane.append(hitButton(`سورة ${surah.name}`, `${surah.n}:1`)));
    }
    if (button.dataset.pane === "juz") {
      meta.juzs.forEach((juz) => pane.append(hitButton(`الجزء ${ar(juz.n)}`, `${juz.surah}:${juz.ayah}`)));
    }
    if (button.dataset.pane === "fav") {
      const list = favs();
      if (!list.length) pane.append(note("لا مواضع محفوظة بعد"));
      list.forEach((key) => pane.append(hitButton(`${surahName(key)} ${ar(key.split(":")[1])}`, key)));
    }
    if (button.dataset.pane === "about") pane.append(aboutNode());
  });
  document.getElementById("fav").addEventListener("click", toggleFav);
  document.getElementById("copy-ayah").addEventListener("click", copyAyah);
  document.getElementById("share").addEventListener("click", shareAyah);
  document.getElementById("play-page").addEventListener("click", playPage);
  document.getElementById("open-compare").addEventListener("click", openCompare);
  document.getElementById("close-read").addEventListener("click", () => {
    document.getElementById("reader").hidden = true;
    document.getElementById("dock").hidden = true;
    document.getElementById("home").hidden = false;
    document.getElementById("close-read").hidden = true;
    history.pushState(null, "", `${BASE}/`);
    setDrawer(false);
    paintWhere();
  });
}
function hitButton(label, key) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", () => { setDrawer(false); openAyah(key, key.endsWith(":1")); });
  return button;
}
function note(text) {
  const p = document.createElement("p");
  p.textContent = text;
  return p;
}
function aboutNode() {
  const wrap = document.createElement("div");
  wrap.append(
    note("منهجية المرحلة الأولى: نص المصحف بالرسم العثماني من واجهة quran.com، بلا كتابة يدوية للآيات. التفاسير المعروضة نصوص أهل السنة المتاحة من تلك الواجهة: ابن كثير، الطبري، البغوي، القرطبي، السعدي، التفسير الميسر. لا يُعرض الكشاف ولا الرازي."),
    note("عدسة الكلمة تعتمد «الميسر في الغريب» حيث وُجدت العبارة، والجذر من مدونة الصرف القرآنية. البلاغة ظاهرة في سورة الإخلاص فقط، من موسوعة التفسير البلاغي، دون اختراع لبقية السور."),
    note("التراخيص والهيئة العلمية وسجل التصحيحات العام قيد المراجعة لدى عماد. البلاغات تُحفظ على هذا الجهاز إلى حين فتح القناة."),
    note("مصادر البيانات تُذكر هنا فقط: نص الصفحات وواجهة التفاسير، صفحات المصحف المصورة، ملفات التلاوة، ومدونة الصرف.")
  );
  const report = document.createElement("button");
  report.type = "button";
  report.textContent = "أبلغ عن خطأ في هذه الآية";
  report.addEventListener("click", () => {
    const list = JSON.parse(localStorage.getItem("tafsir.platform.reports") || "[]");
    list.push({ key: state.key, at: new Date().toISOString() });
    localStorage.setItem("tafsir.platform.reports", JSON.stringify(list));
    report.textContent = "حُفظ البلاغ على هذا الجهاز";
  });
  wrap.append(report);
  return wrap;
}

function closeFloaters() {
  ["compare-view", "pop", "card", "layer-menu"].forEach((id) => {
    const node = document.getElementById(id);
    if (node) node.hidden = true;
  });
  const drawer = document.getElementById("drawer");
  if (drawer) {
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
  }
}
function paintWhere() {
  const name = document.getElementById("where-name");
  const num = document.getElementById("where-ayah");
  if (document.getElementById("reader").hidden) {
    name.textContent = "تفسّر";
    num.textContent = "";
    return;
  }
  const ayah = byKey.get(state.key);
  name.textContent = bySurah.get(ayah.surah).name;
  num.textContent = ar(ayah.ayah);
}
function paintFav() {
  const button = document.getElementById("fav");
  if (button) button.textContent = favs().includes(state.key) ? "في المفضلة" : "أضف إلى المفضلة";
}
function toggleFav() {
  const list = favs();
  const next = list.includes(state.key) ? list.filter((key) => key !== state.key) : [...list, state.key];
  localStorage.setItem(FAV, JSON.stringify(next));
  paintFav();
}
function copyAyah() {
  const ayah = byKey.get(state.key);
  const text = `${ayah.text}\n${surahName(state.key)} ${ar(ayah.ayah)}`;
  navigator.clipboard?.writeText(text);
}
async function shareAyah() {
  const ayah = byKey.get(state.key);
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#12100e";
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.strokeStyle = "#c9a35b";
  ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, 984, 1254);
  ctx.fillStyle = "#ece6d8";
  ctx.direction = "rtl";
  ctx.font = "64px Scheherazade New, serif";
  wrapCanvas(ctx, ayah.text, 140, 860);
  ctx.fillStyle = "#c9a35b";
  ctx.font = "36px IBM Plex Sans Arabic, sans-serif";
  ctx.fillText(`${surahName(state.key)} ${ayah.ayah}`, 120, 1180);
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = `tafsir-${state.key.replace(":", "-")}.png`;
  link.click();
}
function wrapCanvas(ctx, text, y, width) {
  const words = text.split(" ");
  let line = "";
  words.forEach((word) => {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > width) {
      ctx.fillText(line, 960, y);
      line = word;
      y += 84;
    } else line = trial;
  });
  ctx.fillText(line, 960, y);
}

document.getElementById("menu-btn").addEventListener("click", () => setDrawer(!document.getElementById("drawer").classList.contains("is-open")));
document.getElementById("drawer").addEventListener("click", (event) => { if (event.target.id === "drawer") setDrawer(false); });

function openAyah(key, card, layer = "tafsir", push = true) {
  const ayah = byKey.get(key);
  if (!ayah) return;
  closeFloaters();
  state.key = key;
  state.page = ayah.page;
  state.card = 0;
  state.layer = layer;
  document.getElementById("home").hidden = true;
  document.getElementById("reader").hidden = false;
  document.getElementById("dock").hidden = false;
  document.getElementById("close-read").hidden = false;
  if (push) history.pushState({ view: "reader", key, layer }, "", `${BASE}/${ayah.surah}/${ayah.ayah}/`);
  savePlace();
  renderReader(card);
}
function renderReader(card) {
  const ayah = byKey.get(state.key);
  paintWhere();
  paintFav();
  renderPage();
  renderAyahText();
  renderVocab();
  renderScript();
  renderStudy();
  renderTabs();
  const last = meta.ayahs.filter((row) => row[0] === ayah.surah).at(-1);
  document.getElementById("surah-divider").hidden = state.key !== `${last[0]}:${last[1]}`;
  if (card && ayah.ayah === 1) showCard(bySurah.get(ayah.surah));
  else document.getElementById("card").hidden = true;
}
const loadedJuz = new Set();
const pageCache = new Map();
async function loadJuz(page) {
  const number = juzOf(page);
  if (!loadedJuz.has(number)) {
    const rows = await fetch(`${BASE}/assets/quran/juz/${String(number).padStart(2, "0")}.json`).then((res) => res.json());
    rows.forEach((row) => pageCache.set(row.n, row));
    loadedJuz.add(number);
  }
  return pageCache.get(page);
}
async function renderPage() {
  const page = await loadJuz(state.page);
  if (!page) return;
  const root = document.getElementById("mushaf");
  root.replaceChildren();
  const art = document.createElement("img");
  art.className = "page-art";
  art.alt = "";
  art.src = `https://www.mp3quran.net/api/quran_pages_svg/${String(state.page).padStart(3, "0")}.svg`;
  const overlay = document.createElement("div");
  overlay.className = "page-text";
  art.addEventListener("error", () => overlay.classList.add("ink"));
  if (state.script === "text") {
    art.hidden = true;
    overlay.classList.add("ink");
  }
  const marked = new Set();
  page.lines.forEach((words, index) => {
    const row = document.createElement("div");
    row.className = "line";
    row.style.top = `${(index / 15) * 100}%`;
    let slot = 0;
    words.forEach((word, wordIndex) => {
      if (word.e) return;
      if (!marked.has(word.k)) {
        marked.add(word.k);
        const symbols = symbolsFor(word.k);
        if (symbols.length) {
          const wrap = document.createElement("span");
          wrap.className = "marks";
          wrap.style.top = `${slot * 0.7}em`;
          slot += symbols.length;
          symbols.forEach((symbol) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = `mark ${symbol.id}`;
            button.textContent = symbol.glyph;
            button.setAttribute("aria-label", symbol.label);
            button.addEventListener("click", (event) => {
              event.stopPropagation();
              openAyah(word.k, false, symbol.id);
            });
            wrap.append(button);
          });
          row.append(wrap);
        }
      }
      const span = document.createElement("span");
      span.className = "w";
      span.dataset.wi = String(word.i);
      span.dataset.key = word.k;
      span.textContent = word.u;
      span.addEventListener("click", () => {
        if (word.k !== state.key) openAyah(word.k, false);
        else showLens(word.u, word.i);
      });
      row.append(span);
      if (wordIndex < words.length - 1) row.append(" ");
    });
    const keys = [...new Set(words.map((word) => word.k || word.e).filter(Boolean))];
    if (keys.length > 1 && keys.some((key, i) => i && key.split(":")[0] !== keys[0].split(":")[0])) row.classList.add("surah-end");
    overlay.append(row);
  });
  root.append(art, overlay);
}
function symbolsFor(key) {
  const symbols = [];
  if (BALAGHA[key]) symbols.push({ id: "balagha", glyph: "✦", label: "البلاغة" });
  if (asbabCache.get(key)) symbols.push({ id: "asbab", glyph: "◈", label: "أسباب النزول" });
  return symbols;
}
const asbabCache = new Map();

function renderAyahText() {
  const host = document.getElementById("ayah-text");
  const ayah = byKey.get(state.key);
  host.replaceChildren();
  host.append("﴿ ");
  const spec = state.layer === "balagha" && BALAGHA[state.key];
  const words = ayah.text.split(" ");
  if (!spec) {
    words.forEach((word, index) => {
      const span = document.createElement("span");
      span.dataset.wi = String(index);
      span.textContent = word;
      span.addEventListener("click", () => showLens(word, index));
      host.append(span, " ");
    });
  } else {
    spec.tokens.forEach((token, index) => {
      const span = document.createElement("span");
      span.className = "bword";
      span.textContent = token.text;
      const shown = (token.points || []).filter((item) => state.cats[item.category])[state.pointAt[token.id] || 0];
      if (shown) {
        span.classList.add("lit");
        span.style.setProperty("--line-color", CATEGORIES.find((item) => item.id === shown.category).color);
      }
      span.addEventListener("click", () => {
        const count = (token.points || []).filter((item) => state.cats[item.category]).length || 1;
        state.pointAt[token.id] = ((state.pointAt[token.id] || 0) + 1) % count;
        renderAyahText();
      });
      host.append(span);
      if (index < spec.tokens.length - 1 && token.text !== "وَ") host.append(" ");
    });
  }
  host.append("﴾");
}
async function showLens(word, index) {
  const lens = document.getElementById("lens");
  lens.hidden = false;
  lens.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = word;
  lens.append(title);
  if (!roots) roots = await fetch(`${BASE}/assets/quran/roots.json`).then((res) => res.json());
  const ayah = byKey.get(state.key);
  const root = roots[`${ayah.surah}:${ayah.ayah}:${index + 1}`];
  const rootLine = document.createElement("p");
  rootLine.textContent = root ? `الجذر: ${root}` : "لا جذر لهذه الكلمة في المدونة المحمّلة.";
  lens.append(rootLine);
  const rows = await gharib(ayah.surah);
  const found = rows.find((row) => row.ayah === ayah.ayah && row.quote && (norm(row.quote).includes(norm(word)) || norm(word).includes(norm(row.quote))));
  const body = document.createElement("p");
  body.textContent = found ? found.meaning : "لا شرح لهذه الكلمة في الغريب المحفوظ لهذه الآية.";
  lens.append(body);
  const hits = occurrences(word);
  const where = document.createElement("p");
  where.textContent = hits.length ? `مواضع: ${hits.slice(0, 12).map((key) => `${surahName(key)} ${ar(byKey.get(key).ayah)}`).join(" · ")}` : "لا مواضع مطابقة إضافية.";
  lens.append(where);
  hits.slice(0, 8).forEach((hit) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${surahName(hit)} ${ar(byKey.get(hit).ayah)}`;
    button.addEventListener("click", () => openAyah(hit, false));
    lens.append(button);
  });
}
function occurrences(word) {
  const tight = compact(word);
  if (tight.length < 2) return [];
  const hits = [];
  for (const row of searchIndex) {
    if (hits.length >= 24) break;
    if (row.compact.includes(tight)) hits.push(row.key);
  }
  return hits;
}
async function renderVocab() {
  const host = document.getElementById("vocab");
  const ayah = byKey.get(state.key);
  host.replaceChildren();
  const heading = document.createElement("strong");
  heading.textContent = "معاني الكلمات";
  host.append(heading);
  const rows = (await gharib(ayah.surah)).filter((row) => row.ayah === ayah.ayah && row.meaning);
  if (!rows.length) {
    host.append(note("لا مدخل في الغريب المحفوظ لهذه الآية."));
    return;
  }
  rows.forEach((row) => {
    const line = document.createElement("p");
    line.textContent = row.quote ? `${row.quote}: ${row.meaning}` : row.meaning;
    host.append(line);
  });
  try {
    const siraj = await fetch(`https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/asseraj-fi-bayan-gharib-alquran/${ayah.surah}/${ayah.ayah}.json`).then((res) => res.json());
    const gloss = htmlToText(siraj.text || "");
    if (gloss && gloss.length < 420) {
      const extra = document.createElement("p");
      extra.textContent = gloss;
      host.append(extra);
    }
  } catch { /* no siraj row */ }
}
function showBalaghaExplorer() {
  const home = document.getElementById("home");
  document.getElementById("reader").hidden = true;
  document.getElementById("dock").hidden = true;
  home.hidden = false;
  home.replaceChildren();
  const title = document.createElement("h1");
  title.textContent = "مستكشف البلاغة";
  const lede = document.createElement("p");
  lede.className = "lede";
  lede.textContent = "الأصناف الخمسة، والنص الموثّق موجود لسورة الإخلاص.";
  const cats = document.createElement("div");
  cats.className = "services";
  CATEGORIES.forEach((cat) => {
    const card = document.createElement("div");
    card.className = "service static";
    card.innerHTML = `<i style="background:${cat.color}"></i><b>${cat.name}</b>`;
    cats.append(card);
  });
  const list = document.createElement("div");
  list.className = "results";
  Object.keys(BALAGHA).forEach((key) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${surahName(key)} ${ar(key.split(":")[1])} · ✦`;
    button.addEventListener("click", () => openAyah(key, false, "balagha"));
    list.append(button);
  });
  const back = document.createElement("button");
  back.type = "button";
  back.className = "ghost";
  back.textContent = "العودة";
  back.addEventListener("click", () => { paintHome(); });
  home.append(back, title, lede, cats, list);
}
function showSurahCards() {
  const home = document.getElementById("home");
  document.getElementById("reader").hidden = true;
  document.getElementById("dock").hidden = true;
  home.hidden = false;
  home.replaceChildren();
  const title = document.createElement("h1");
  title.textContent = "بطاقات السور";
  const grid = document.createElement("div");
  grid.className = "services";
  meta.surahs.forEach((surah) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "service";
    button.innerHTML = `<b>سورة ${surah.name}</b><small>${surah.place === "madani" ? "مدنية" : "مكية"} · ${ar(surah.ayahs)} آية · ص ${ar(surah.page)}</small>`;
    button.addEventListener("click", () => openSurahCard(surah));
    grid.append(button);
  });
  const back = document.createElement("button");
  back.type = "button";
  back.className = "ghost";
  back.textContent = "العودة";
  back.addEventListener("click", paintHome);
  home.append(back, title, grid);
}
async function openSurahCard(surah) {
  const card = document.getElementById("card");
  card.hidden = false;
  card.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = `سورة ${surah.name}`;
  card.append(title, note(surah.place === "madani" ? "مدنية" : "مكية"));
  const body = document.createElement("p");
  body.textContent = "…";
  card.append(body);
  const text = await loadTafsir("kathir", `${surah.n}:1`);
  const opening = text.split(/\n\n/)[0] || "";
  body.textContent = opening || "لا مطلع محفوظ لهذه السورة.";
  const open = document.createElement("button");
  open.type = "button";
  open.textContent = "افتح السورة";
  open.addEventListener("click", () => { card.hidden = true; openAyah(`${surah.n}:1`, false); });
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "إغلاق";
  close.addEventListener("click", () => { card.hidden = true; });
  card.append(open, close);
}
async function showCitations() {
  const pop = document.getElementById("pop");
  pop.hidden = false;
  pop.replaceChildren();
  pop.append(note("…"));
  const text = await loadTafsir("kathir", state.key);
  const found = new Set();
  const re = /﴿([^﴾]+)﴾|(\d{1,3})\s*[:：]\s*(\d{1,3})/g;
  let match = re.exec(text);
  while (match) {
    const cited = match[1] ? findQuote(match[1]) : `${Number(match[2])}:${Number(match[3])}`;
    if (cited && byKey.has(cited) && cited !== state.key) found.add(cited);
    match = re.exec(text);
  }
  pop.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = "القرآن يفسر نفسه";
  pop.append(title);
  if (!found.size) pop.append(note("لا استشهاد بآية أخرى في تفسير ابن كثير لهذه الآية."));
  found.forEach((key) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${surahName(key)} ${ar(byKey.get(key).ayah)}`;
    button.addEventListener("click", () => { pop.hidden = true; openAyah(key, false); });
    pop.append(button);
  });
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "إغلاق";
  close.addEventListener("click", () => { pop.hidden = true; });
  pop.append(close);
}
async function gharib(surah) {
  if (gharibCache.has(surah)) return gharibCache.get(surah);
  try {
    const rows = await fetch(`https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/al-muyassar-fi-al-gharib/${surah}.json`).then((res) => res.json());
    const parsed = rows.map((row) => {
      const raw = String(row.text || "");
      const match = raw.match(/^﴿([^﴾]+)﴾\s*[:：]\s*([\s\S]*)$/);
      return { ayah: row.ayah, quote: match ? match[1].trim() : "", meaning: (match ? match[2] : raw).trim() };
    });
    gharibCache.set(surah, parsed);
    return parsed;
  } catch {
    gharibCache.set(surah, []);
    return [];
  }
}

const surahPack = new Map();
async function loadTafsir(id, key) {
  const cacheKey = `${id}:${key}`;
  if (tafsirCache.has(cacheKey)) return tafsirCache.get(cacheKey);
  const book = bookById(id);
  if (!book?.slug) {
    tafsirCache.set(cacheKey, "");
    return "";
  }
  try {
    const [surah, ayah] = key.split(":");
    let text = "";
    if (book.shape === "surah") {
      const packKey = `${book.slug}:${surah}`;
      if (!surahPack.has(packKey)) {
        const rows = await fetch(`https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${book.slug}/${surah}.json`).then((res) => res.json());
        surahPack.set(packKey, rows);
      }
      const row = surahPack.get(packKey).find((item) => String(item.ayah) === String(ayah));
      text = htmlToText(row?.text || "");
    } else {
      const json = await fetch(`https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${book.slug}/${surah}/${ayah}.json`).then((res) => res.json());
      text = htmlToText(json.text || "");
    }
    tafsirCache.set(cacheKey, text);
    if (id === "kathir") asbabCache.set(key, extractAsbab(text));
    return text;
  } catch {
    tafsirCache.set(cacheKey, "");
    return "";
  }
}
function fillExact(parent, text) {
  const ranges = isnadRanges(text);
  let cursor = 0;
  const paint = (slice) => {
    const re = /﴿([^﴾]+)﴾|(\d{1,3})\s*[:：]\s*(\d{1,3})/g;
    let last = 0;
    let match = re.exec(slice);
    while (match) {
      parent.append(slice.slice(last, match.index));
      const button = document.createElement("button");
      button.type = "button";
      button.className = "cite";
      button.textContent = match[0];
      const cited = match[1] ? findQuote(match[1]) : `${Number(match[2])}:${Number(match[3])}`;
      if (cited && byKey.has(cited)) button.addEventListener("click", () => showCite(cited));
      parent.append(button);
      last = match.index + match[0].length;
      match = re.exec(slice);
    }
    parent.append(slice.slice(last));
  };
  ranges.forEach(([start, end]) => {
    if (start > cursor) paint(text.slice(cursor, start));
    const button = document.createElement("button");
    button.type = "button";
    button.className = "isnad";
    button.textContent = "السند";
    const chain = document.createElement("span");
    chain.hidden = true;
    chain.textContent = text.slice(start, end);
    button.addEventListener("click", () => { chain.hidden = !chain.hidden; });
    parent.append(button, chain);
    cursor = end;
  });
  if (cursor < text.length) paint(text.slice(cursor));
}
function findQuote(quote) {
  const folded = norm(quote);
  if (folded.length < 8) return "";
  let best = "";
  let bestLen = Infinity;
  for (const [key, ayah] of byKey) {
    const text = norm(ayah.text);
    if (text === folded) return key;
    if (folded.length >= 12 && text.includes(folded) && text.length < bestLen) {
      best = key;
      bestLen = text.length;
    }
  }
  return best;
}
function showCite(key) {
  const pop = document.getElementById("pop");
  const ayah = byKey.get(key);
  pop.hidden = false;
  pop.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = `${surahName(key)} ${ar(ayah.ayah)}`;
  const body = document.createElement("p");
  body.textContent = ayah.text;
  const open = document.createElement("button");
  open.type = "button";
  open.textContent = "افتح الآية";
  open.addEventListener("click", () => { pop.hidden = true; openAyah(key, false); });
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "إغلاق";
  close.addEventListener("click", () => { pop.hidden = true; });
  pop.append(title, body, open, close);
}
function renderPlain(host, text) {
  const box = document.createElement("div");
  box.className = "plain";
  if (!text) box.textContent = "غير متوفر لهذه الآية.";
  else fillExact(box, text);
  host.append(box);
}
function renderCards(host, text) {
  const cards = segment(text);
  if (cards.length < 2) {
    renderPlain(host, text);
    return;
  }
  if (state.card >= cards.length) state.card = 0;
  const strip = document.createElement("div");
  strip.className = "kinds";
  cards.forEach((_, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `القسم ${ar(index + 1)}`;
    button.className = state.card === index ? "on" : "";
    button.addEventListener("click", () => { state.card = index; renderStudy(); });
    strip.append(button);
  });
  host.append(strip);
  const card = cards[state.card];
  const box = document.createElement("article");
  box.className = "study-text";
  const title = document.createElement("h3");
  title.textContent = `القسم ${ar(state.card + 1)}`;
  const first = splitSentences(card.text)[0] || card.text;
  const lead = document.createElement("p");
  fillExact(lead, first);
  box.append(title, lead);
  const rest = card.text.slice(first.length);
  if (rest.trim()) {
    const more = document.createElement("div");
    fillExact(more, rest);
    box.append(more);
  }
  host.append(box);
}
function renderBalagha(host) {
  const legend = document.createElement("div");
  legend.className = "legend";
  CATEGORIES.forEach((cat) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = state.cats[cat.id] ? "chip on" : "chip";
    const swatch = document.createElement("i");
    swatch.style.background = cat.color;
    button.append(swatch, cat.name);
    button.addEventListener("click", () => {
      state.cats[cat.id] = !state.cats[cat.id];
      renderAyahText();
      renderStudy();
    });
    legend.append(button);
  });
  host.append(legend);
  const spec = BALAGHA[state.key];
  CATEGORIES.forEach((cat) => {
    if (!state.cats[cat.id]) return;
    const points = [];
    (spec.tokens || []).forEach((token) => token.points.forEach((item) => { if (item.category === cat.id) points.push(item); }));
    if (spec.marker?.category === cat.id) points.push(spec.marker);
    if (!points.length) return;
    const box = document.createElement("div");
    box.className = "cat-box";
    box.style.borderColor = cat.color;
    const title = document.createElement("strong");
    title.textContent = cat.name;
    box.append(title);
    points.forEach((item) => {
      const line = document.createElement("p");
      line.textContent = item.plain;
      box.append(line);
    });
    host.append(box);
  });
}
async function renderStudy() {
  const host = document.getElementById("study");
  host.replaceChildren();
  const ayah = byKey.get(state.key);
  if (state.layer === "science" && state.science) {
    const item = state.science;
    let text = "";
    if (item.id === "asbab") {
      const raw = await loadTafsir("kathir", state.key);
      text = extractAsbab(raw) || "لا ذكر محفوظ لسبب النزول في تفسير ابن كثير لهذه الآية.";
    } else {
      try {
        const json = await fetch(`https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${item.slug}/${state.key.replace(":", "/")}.json`).then((res) => res.json());
        text = htmlToText(json.text || "");
      } catch {
        text = "تعذر تحميل هذا العلم.";
      }
    }
    if (state.layer !== "science") return;
    host.replaceChildren();
    renderPlain(host, text || "لا نص محفوظ لهذا العلم في هذه الآية.");
    return;
  }
  if (state.layer === "balagha" && BALAGHA[state.key]) {
    renderBalagha(host);
    renderLayerButton();
    return;
  }
  if (state.layer === "asbab" && asbabCache.get(state.key)) {
    renderPlain(host, asbabCache.get(state.key));
    renderLayerButton();
    return;
  }
  state.layer = "tafsir";
  const pending = document.createElement("p");
  pending.className = "skeleton";
  pending.textContent = "يُحمَّل النص";
  host.append(pending);
  const text = await loadTafsir(state.scholar, state.key);
  if (state.scholar !== "kathir") await loadTafsir("kathir", state.key);
  if (state.key !== `${ayah.surah}:${ayah.ayah}`) return;
  host.replaceChildren();
  const book = bookById(state.scholar);
  if (book && !book.plain && text.length > 400) renderCards(host, text);
  else renderPlain(host, text || "لا مقطع محفوظ لهذه الآية.");
  renderPage();
  renderLayerButton();
}
function renderTabs() {
  const host = document.getElementById("tabs");
  host.replaceChildren();
  const quick = READY.filter((book) => book.group === "أمهات" || book.id === state.scholar);
  quick.forEach((book) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = state.layer === "tafsir" && book.id === state.scholar ? "tab on" : "tab";
    button.textContent = book.short || book.author;
    button.addEventListener("click", () => {
      state.scholar = book.id;
      state.layer = "tafsir";
      state.card = 0;
      renderTabs();
      renderStudy();
    });
    host.append(button);
  });
  const more = document.createElement("button");
  more.type = "button";
  more.className = "tab";
  more.textContent = "المكتبة";
  more.addEventListener("click", showLibrary);
  host.append(more);
}
function layersFor() {
  const layers = [];
  if (BALAGHA[state.key]) layers.push({ id: "balagha", name: "البلاغة" });
  if (asbabCache.get(state.key)) layers.push({ id: "asbab", name: "أسباب النزول" });
  return layers;
}
function renderLayerButton() {
  const layers = layersFor();
  const button = document.getElementById("layers-btn");
  const menu = document.getElementById("layer-menu");
  button.hidden = !layers.length;
  menu.replaceChildren();
  layers.forEach((layer) => {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = layer.name;
    item.className = state.layer === layer.id ? "on" : "";
    item.addEventListener("click", () => {
      state.layer = layer.id;
      menu.hidden = true;
      renderAyahText();
      renderStudy();
      renderTabs();
    });
    menu.append(item);
  });
}
document.getElementById("layers-btn").addEventListener("click", () => {
  const menu = document.getElementById("layer-menu");
  menu.hidden = !menu.hidden;
});

function showCard(surah) {
  const card = document.getElementById("card");
  card.hidden = false;
  card.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = `سورة ${surah.name}`;
  card.append(title, note(surah.place === "madani" ? "مدنية" : "مكية"));
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "إغلاق";
  close.addEventListener("click", () => { card.hidden = true; });
  card.append(close);
}
function neighbor(delta) {
  const index = order.indexOf(state.key);
  return order[index + delta] || "";
}
document.getElementById("next").addEventListener("click", () => { const key = neighbor(1); if (key) openAyah(key, key.endsWith(":1")); });
document.getElementById("prev").addEventListener("click", () => { const key = neighbor(-1); if (key) openAyah(key, key.endsWith(":1")); });
window.addEventListener("keydown", (event) => {
  if (event.target.matches("input, textarea")) return;
  if (event.key === "ArrowLeft") document.getElementById("next").click();
  if (event.key === "ArrowRight") document.getElementById("prev").click();
});

async function openCompare() {
  setDrawer(false);
  if (document.getElementById("reader").hidden) openAyah(state.key || "1:1", false);
  const view = document.getElementById("compare-view");
  view.hidden = false;
  view.replaceChildren();
  const head = document.createElement("div");
  head.className = "compare-head";
  const title = document.createElement("strong");
  title.textContent = "مقارنة";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "ghost";
  close.textContent = "إغلاق";
  close.addEventListener("click", () => { view.hidden = true; });
  head.append(title, close);
  const cols = document.createElement("div");
  cols.className = "cols";
  const scrolls = [];
  ["kathir", "saddi"].forEach((id) => {
    const col = document.createElement("div");
    const select = document.createElement("select");
    READY.forEach((book) => {
      const option = document.createElement("option");
      option.value = book.id;
      option.textContent = book.short || book.author;
      if (book.id === id) option.selected = true;
      select.append(option);
    });
    const scroll = document.createElement("div");
    scroll.className = "scroll";
    const fill = async (scholarId) => {
      scroll.textContent = "…";
      const text = await loadTafsir(scholarId, state.key);
      scroll.textContent = text || "لا مقطع محفوظ لهذه الآية.";
    };
    select.addEventListener("change", () => fill(select.value));
    fill(id);
    col.append(select, scroll);
    cols.append(col);
    scrolls.push(scroll);
  });
  view.append(head, cols);
  let lock = false;
  scrolls.forEach((node, index) => node.addEventListener("scroll", () => {
    if (lock) return;
    lock = true;
    const other = scrolls[1 - index];
    const ratio = node.scrollTop / Math.max(1, node.scrollHeight - node.clientHeight);
    other.scrollTop = ratio * Math.max(0, other.scrollHeight - other.clientHeight);
    lock = false;
  }));
}
document.getElementById("compare-btn").addEventListener("click", openCompare);
document.getElementById("balagha-btn").addEventListener("click", () => {
  if (BALAGHA[state.key]) openAyah(state.key, false, "balagha");
  else {
    const host = document.getElementById("study");
    host.replaceChildren();
    host.append(note("لا بلاغة موثّقة لهذه الآية. المادة المحفوظة لسورة الإخلاص."));
    const go = document.createElement("button");
    go.type = "button";
    go.textContent = "افتح سورة الإخلاص";
    go.addEventListener("click", () => openAyah("112:1", false, "balagha"));
    host.append(go);
  }
});
function paintChips() {
  const host = document.getElementById("reciter-chips");
  host.replaceChildren();
  RECITERS.forEach((reciter) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = reciter.id === state.reciter ? "chip on" : "chip";
    button.textContent = reciter.name;
    button.addEventListener("click", async () => {
      state.reciter = reciter.id;
      paintChips();
      paintSync();
      stopAudio();
      state.left = state.repeat;
      document.getElementById("play").textContent = "إيقاف";
      await playCurrent();
    });
    host.append(button);
  });
}
document.getElementById("repeat-btn").addEventListener("click", () => {
  state.repeat = state.repeat === 1 ? 3 : state.repeat === 3 ? 7 : 1;
  document.getElementById("repeat-btn").textContent = `تكرار ×${ar(state.repeat)}`;
});

function currentReciter() {
  return RECITERS.find((item) => item.id === state.reciter) || RECITERS[0];
}
function paintSync() {
  const note = document.getElementById("sync-note");
  note.hidden = false;
  note.textContent = currentReciter().segments ? "" : "توقيت الآيات فقط";
  if (!note.textContent) note.hidden = true;
}
async function verseSegments() {
  const reciter = currentReciter();
  if (!reciter.segments) return null;
  const surah = byKey.get(state.key).surah;
  const cacheKey = `${reciter.segments}:${surah}`;
  if (!segCache.has(cacheKey)) {
    try {
      const json = await fetch(`https://api.qurancdn.com/api/qdc/audio/reciters/${reciter.segments}/audio_files?chapter_number=${surah}&segments=true`).then((res) => res.json());
      const map = new Map();
      (json.audio_files?.[0]?.verse_timings || []).forEach((row) => {
        map.set(row.verse_key, { from: row.timestamp_from, to: row.timestamp_to, segs: (row.segments || []).filter((item) => item.length >= 3) });
      });
      segCache.set(cacheKey, map);
    } catch {
      segCache.set(cacheKey, new Map());
    }
  }
  return segCache.get(cacheKey).get(state.key) || null;
}
function stopAudio() {
  queue = [];
  state.left = 0;
  player.pause();
  document.querySelectorAll(".spoken").forEach((el) => el.classList.remove("spoken"));
}
async function playCurrent() {
  const info = await verseSegments();
  player.src = audioFile(state.key, currentReciter().folder);
  player.dataset.mode = info ? "word" : "ayah";
  document.getElementById("play").classList.add("on");
  try { await player.play(); } catch (error) { if (error?.name !== "AbortError") throw error; }
}
document.getElementById("play").addEventListener("click", async () => {
  if (!player.paused && player.src) {
    player.pause();
    document.getElementById("play").textContent = "تلاوة";
    document.getElementById("play").classList.remove("on");
    return;
  }
  stopAudio();
  state.left = state.repeat;
  paintSync();
  document.getElementById("play").textContent = "إيقاف";
  await playCurrent();
});
player.addEventListener("timeupdate", async () => {
  document.querySelectorAll(".spoken").forEach((el) => el.classList.remove("spoken"));
  if (player.dataset.mode !== "word") {
    document.querySelectorAll(`[data-key="${state.key}"], #ayah-text [data-wi]`).forEach((el) => el.classList.add("spoken"));
    return;
  }
  const info = await verseSegments();
  if (!info) return;
  const span = Math.max(1, info.to - info.from);
  const ms = info.from + (player.currentTime / (player.duration || 1)) * span;
  let index = -1;
  info.segs.forEach(([word, start, end]) => { if (ms >= start && ms <= end + 40) index = word - 1; });
  if (index < 0) return;
  document.querySelectorAll("[data-wi]").forEach((el) => {
    if (el.dataset.wi.split(",").map(Number).includes(index) && (!el.dataset.key || el.dataset.key === state.key)) el.classList.add("spoken");
  });
});
player.addEventListener("ended", async () => {
  document.getElementById("play").classList.remove("on");
  document.getElementById("play").textContent = "تلاوة";
  if (state.left > 1) {
    state.left -= 1;
    await playCurrent();
    return;
  }
  if (!queue.length) return;
  openAyah(queue.shift(), false);
  await playCurrent();
});
async function playPage() {
  const page = await loadJuz(state.page);
  const keys = [];
  page.lines.flat().forEach((word) => { const key = word.k || word.e; if (key && !keys.includes(key)) keys.push(key); });
  const index = Math.max(0, keys.indexOf(state.key));
  queue = keys.slice(index + 1);
  state.left = 1;
  setDrawer(false);
  await playCurrent();
}

function showHome(push = true) {
  closeFloaters();
  document.getElementById("reader").hidden = true;
  document.getElementById("dock").hidden = true;
  document.getElementById("home").hidden = false;
  paintHome();
  paintWhere();
  if (push) history.pushState({ view: "home" }, "", `${BASE}/`);
}
function stage(view, title, push = true) {
  closeFloaters();
  const home = document.getElementById("home");
  document.getElementById("reader").hidden = true;
  document.getElementById("dock").hidden = true;
  home.hidden = false;
  home.replaceChildren();
  const back = document.createElement("button");
  back.type = "button";
  back.className = "ghost";
  back.textContent = "رجوع";
  back.addEventListener("click", () => history.back());
  const heading = document.createElement("h1");
  heading.textContent = title;
  home.append(back, heading);
  if (push) history.pushState({ view }, "", `${BASE}/`);
  return home;
}
function showLibrary(push = true) {
  const home = stage("library", "مكتبة التفاسير", push);
  GROUPS.forEach((group) => {
    const label = document.createElement("h2");
    label.className = "group-title";
    label.textContent = group;
    const grid = document.createElement("div");
    grid.className = "services";
    LIBRARY.filter((book) => book.group === group).forEach((book) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = book.slug ? "book-card" : "book-card soon";
      button.innerHTML = `<b>${book.name}</b><small>${book.author} · ${book.year} هـ · ${book.size}${book.slug ? "" : " · قريباً"}</small>`;
      if (book.slug) button.addEventListener("click", () => { state.scholar = book.id; openAyah(state.key || "1:1", false); });
      grid.append(button);
    });
    home.append(label, grid);
  });
}
async function showSciences(push = true) {
  const home = stage("sciences", "علوم القرآن", push);
  const grid = document.createElement("div");
  grid.className = "services";
  SCIENCES.forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = item.soon ? "book-card soon" : "book-card";
    button.innerHTML = `<b>${item.name}</b><small>${item.soon ? "قريباً" : item.source}</small>`;
    if (!item.soon) button.addEventListener("click", () => openScience(item));
    grid.append(button);
  });
  home.append(grid);
}
function openScience(item) {
  state.science = item;
  openAyah(state.key || "2:255", false, "science");
}
function showMushafs() {
  const home = stage("mushafs", "المصاحف");
  const grid = document.createElement("div");
  grid.className = "services";
  [["madinah", "مصحف المدينة"], ["text", "النص العثماني"], ["warsh", "رواية ورش"], ["indopak", "الرسم الباكستاني"]].forEach(([id, name]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "book-card";
    button.innerHTML = `<b>${name}</b>`;
    button.addEventListener("click", () => { state.script = id; openAyah(state.key || "1:1", false); renderScript(); });
    grid.append(button);
  });
  home.append(grid);
}
async function renderScript() {
  const box = document.getElementById("script-box");
  if (!box) return;
  if (!state.script || state.script === "madinah" || state.script === "text") {
    box.hidden = true;
    return;
  }
  const edition = state.script === "warsh" ? "quran-warsh" : "quran-indopak";
  box.hidden = false;
  box.textContent = "…";
  try {
    const json = await fetch(`https://api.alquran.cloud/v1/ayah/${state.key}/${edition}`).then((res) => res.json());
    box.textContent = json.data?.text || "";
  } catch {
    box.textContent = "تعذر تحميل هذا الرسم.";
  }
}
function showLexicon() {
  const home = stage("lexicon", "المعاجم");
  home.append(note("الغريب من السراج ومن الميسر في غريب القرآن، والجذر من مدونة الصرف. افتح الآية ثم اضغط الكلمة."));
  const open = document.createElement("button");
  open.type = "button";
  open.className = "ghost";
  open.textContent = "افتح الآية الحالية";
  open.addEventListener("click", () => openAyah(state.key || "1:1", false));
  home.append(open);
}
function showHelp() {
  const home = stage("help", "المساعدة");
  ["← → الآية السابقة والتالية", "ب أو زر رجوع: العودة", "ر أو الرئيسية: البداية", "/ البحث", "؟ هذه الصفحة", "اكتب ٢:٢٥٥ أو البقرة ٢٥٥ في البحث"].forEach((line) => home.append(note(line)));
}
async function showQuiz() {
  const home = stage("quiz", "مراجعة الغريب");
  const rows = (await gharib(byKey.get(state.key || "1:1").surah)).filter((row) => row.quote && row.meaning);
  const row = rows[Math.floor(Math.random() * rows.length)];
  if (!row) { home.append(note("لا مدخل محفوظ في هذه السورة.")); return; }
  home.append(note(row.quote));
  const reveal = document.createElement("button");
  reveal.type = "button";
  reveal.className = "ghost";
  reveal.textContent = "اكشف المعنى";
  const answer = document.createElement("p");
  answer.hidden = true;
  answer.textContent = row.meaning;
  reveal.addEventListener("click", () => { answer.hidden = false; });
  home.append(reveal, answer);
}
function toggleHide() {
  document.getElementById("ayah-text").classList.toggle("conceal");
}
document.getElementById("back").addEventListener("click", () => {
  if (history.state) history.back();
  else showHome(true);
});
document.getElementById("home-btn").addEventListener("click", () => showHome(true));
document.getElementById("theme-btn").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next === "dark" ? "dark" : "";
  localStorage.setItem("tafsir.theme", next);
  document.getElementById("theme-btn").textContent = next === "dark" ? "نهار" : "ليل";
});
window.addEventListener("keydown", (event) => {
  if (event.target.matches("input, textarea, select")) return;
  if (event.key === "?" || event.key === "؟" || (event.shiftKey && event.key === "/")) showHelp();
  if (event.key === "b" || event.key === "ب") history.back();
  if (event.key === "h" || event.key === "ر") showHome(true);
  if (event.key === "/") { event.preventDefault(); showHome(true); setTimeout(() => document.getElementById("q")?.focus(), 30); }
  if (event.key === "t" || event.key === "ت") showLibrary();
});

function boot() {
  const saved = localStorage.getItem("tafsir.theme");
  if (saved === "dark") {
    document.documentElement.dataset.theme = "dark";
    document.getElementById("theme-btn").textContent = "نهار";
  }
  paintChips();
  buildDrawer();
  const path = `${location.pathname}${location.hash.replace("#", "")}`.replace(/\/tafsir/, "");
  const match = path.match(/(\d+)\/(\d+)/);
  if (match && byKey.has(`${Number(match[1])}:${Number(match[2])}`)) {
    openAyah(`${Number(match[1])}:${Number(match[2])}`, false, "tafsir", false);
    history.replaceState({ view: "reader", key: state.key, layer: "tafsir" }, "", `${BASE}/${match[1]}/${match[2]}/`);
  } else {
    showHome(false);
    history.replaceState({ view: "home" }, "", `${BASE}/`);
    const place = JSON.parse(localStorage.getItem(PLACE) || "null");
    if (place?.key && byKey.has(place.key)) state.key = place.key;
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register(`${BASE}/sw.js`).catch(() => {});
}
window.addEventListener("popstate", (event) => {
  const view = event.state?.view;
  if (view === "reader" && event.state.key) openAyah(event.state.key, false, event.state.layer || "tafsir", false);
  else if (view === "library") showLibrary(false);
  else if (view === "sciences") showSciences(false);
  else if (view === "help") showHelp();
  else showHome(false);
});
boot();
