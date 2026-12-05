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
  <button type="button" id="back" class="btn btn-ghost" aria-label="رجوع"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6l6 6-6 6"/></svg><span class="lbl-wide">رجوع</span></button>
  <button type="button" id="home-btn" class="btn btn-ghost logo" aria-label="الرئيسية">تفسّر</button>
  <div class="where"><b id="where-name"></b><span id="where-ayah"></span></div>
  <button type="button" id="index-btn" class="btn btn-secondary" aria-label="فهرس السور"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h12v14H6zM9 9h6M9 13h6"/></svg><span class="lbl-wide">السور</span></button>
  <button type="button" id="search-btn" class="btn btn-icon btn-ghost" aria-label="بحث"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 6a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM15 15l4 4"/></svg></button>
  <button type="button" id="theme-btn" class="btn btn-ghost" aria-label="الوضع">الوضع</button>
</header>
<main id="home"></main>
<section id="reader" hidden>
  <div class="mushaf-col"><div class="mushaf" id="mushaf"></div></div>
  <div class="panel">
    <div class="ayah-nav"><button type="button" id="next" class="btn btn-ghost">الآية التالية</button></div>
    <h2 class="ayah" id="ayah-text"></h2>
    <div class="ayah-nav"><button type="button" id="prev" class="btn btn-ghost">الآية السابقة</button></div>
    <div class="reader-tools">
      <select id="script-select" aria-label="الرسم">
        <option value="madinah">مصحف المدينة</option>
        <option value="text">النص العثماني</option>
        <option value="warsh">ورش</option>
        <option value="indopak">الرسم الباكستاني</option>
      </select>
      <button type="button" id="listen" class="btn btn-secondary">التلاوة</button>
      <button type="button" id="share" class="btn btn-ghost">مشاركة</button>
    </div>
    <div id="script-box" class="vocab" hidden></div>
    <div id="vocab" class="vocab"></div>
    <div id="lens" class="lens" hidden></div>
    <div id="study"></div>
    <div id="surah-divider" class="surah-divider" hidden></div>
  </div>
</section>
<footer class="dock" id="dock" hidden>
  <div class="dock-row" id="dock-recite">
    <button type="button" id="play" class="btn btn-primary" title="تلاوة">تلاوة</button>
    <div id="reciter-chips" class="chips"></div>
    <button type="button" id="repeat-btn" class="btn btn-secondary" title="تكرار">تكرار ×١</button>
  </div>
  <div class="dock-row" id="dock-books">
    <div class="tabs" id="tabs"></div>
    <button type="button" id="balagha-btn" class="btn btn-secondary" title="البلاغة">البلاغة</button>
    <button type="button" id="compare-btn" class="btn btn-secondary" title="مقارنة">مقارنة</button>
    <button type="button" id="layers-btn" class="btn btn-secondary" title="طبقات">طبقات</button>
  </div>
  <div id="layer-menu" class="overlay" hidden></div>
</footer>
<aside id="surah-index" hidden><div class="sheet" id="index-sheet"></div></aside>
<div id="pop" hidden></div>
<div id="card" class="card" hidden></div>
<p id="sync-note" class="sync-note" hidden></p>`;
document.getElementById("seo")?.setAttribute("hidden", "");

const SERVICE_GROUPS = [
  ["القراءة والتفسير", [
    ["read", "القارئ", "صفحة المصحف، والتفسير إلى جانبها"],
    ["tafsir-library", "مكتبة التفاسير", "مجموعات التفاسير، وتفتح في القارئ"],
    ["compare", "مقارنة التفاسير", "قولان جنباً إلى جنب من النص المحفوظ"],
    ["sciences", "علوم القرآن", "إعراب وقراءات وأسباب النزول"],
    ["search", "البحث", "آية بلا تشكيل، أو سورة ورقم"]
  ]],
  ["اللغة والبلاغة", [
    ["word", "عدسة الكلمة", "الجذر والمعنى ومواضع الكلمة"],
    ["balagha", "البلاغة", "ما وُثّق من سورة الإخلاص"],
    ["gharib", "غريب القرآن", "معنى اللفظ في كل آية"]
  ]],
  ["التلاوة والحفظ", [
    ["recite", "التلاوة", "القارئ، وتكرار الآية"],
    ["hifz", "الحفظ", "نطاق، وتكرار، وإخفاء الكلمات"],
    ["help", "المساعدة", "اختصارات والقفز إلى آية"]
  ]]
];
function iconFor(id) {
  const paths = {
    read: "M4 5h7v14H4zM13 5h7v14h-7",
    "tafsir-library": "M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 0-3 3z",
    compare: "M5 6h6v12H5zM13 6h6v12h-6",
    word: "M11 6a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM15 15l4 4",
    balagha: "M5 16c2-6 4-6 7-12 3 6 5 6 7 12",
    gharib: "M6 5h9a3 3 0 0 1 3 3v11H9a3 3 0 0 0-3 3z",
    hifz: "M7 8h10M7 12h10M7 16h6",
    search: "M11 6a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM15 15l4 4",
    recite: "M8 6v12M12 4v16M16 8v8",
    sciences: "M12 4l7 4v8l-7 4-7-4V8z",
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
  const hub = document.createElement("div");
  hub.className = "hub";
  SERVICE_GROUPS.forEach(([label, items]) => {
    const group = document.createElement("section");
    group.className = "hub-group";
    const heading = document.createElement("h2");
    heading.className = "hub-label";
    heading.textContent = label;
    const services = document.createElement("div");
    services.className = "services";
    items.forEach(([id, name, text]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "service";
      button.dataset.route = id;
      button.innerHTML = `${iconFor(id)}<span><b>${name}</b><small>${text}</small></span>`;
      button.addEventListener("click", () => navigate(id));
      services.append(button);
    });
    group.append(heading, services);
    hub.append(group);
  });
  const foot = document.createElement("footer");
  foot.className = "site-foot";
  foot.innerHTML = "<b>تفسّر</b><span>نص منقول بحرفه · مصحف المدينة مع التفسير</span>";
  home.append(sky, hero, hub, foot);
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
  button.addEventListener("click", () => navigate("read", key.replace(":", "/")));
  host.append(button);
}
let internal = 0;
let hifzRun = null;
function hashRoute() {
  const raw = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
  const [id, ...rest] = raw.split("/").filter(Boolean);
  return { id: id || "", rest: rest.join("/") };
}
function navigate(id, extra = "") {
  const hash = id ? `#/${id}${extra ? `/${extra}` : ""}` : "#/";
  internal += 1;
  history.pushState({ internal }, "", `${BASE}/${hash}`);
  renderRoute(id, extra);
}
function renderRoute(id, extra = "") {
  closeFloaters();
  if (player.dataset.owner === "hifz") {
    hifzRun = null;
    player.dataset.owner = "";
    stopAudio();
  }
  if (id === "read") {
    const parts = extra.split("/").filter(Boolean);
    const key = parts.length >= 2 ? `${Number(parts[0])}:${Number(parts[1])}` : (state.key || "1:1");
    openAyah(byKey.has(key) ? key : (state.key || "1:1"), parts[2] === "card", "tafsir", false);
    paintDock("read");
    return;
  }
  document.getElementById("reader").hidden = true;
  const pages = {
    "tafsir-library": showLibrary,
    compare: showComparePage,
    word: showWordPage,
    balagha: showBalaghaExplorer,
    gharib: showGharibPage,
    hifz: showHifzPage,
    search: showSearchPage,
    recite: showRecitePage,
    sciences: showSciences,
    help: showHelp
  };
  if (pages[id]) pages[id]();
  else showHome(false);
  paintDock(id === "recite" ? "recite" : "off");
}
function paintDock(mode) {
  document.getElementById("dock").hidden = mode === "off";
  document.getElementById("dock-recite").hidden = mode !== "recite";
  document.getElementById("dock-books").hidden = mode !== "read";
}

let indexTab = "surah";
function setIndex(open) {
  document.getElementById("surah-index").hidden = !open;
}
function buildIndex() {
  const sheet = document.getElementById("index-sheet");
  sheet.innerHTML = `
    <div class="sheet-head">
      <h2>الفهرس</h2>
      <button type="button" id="index-close" class="btn btn-ghost">إغلاق</button>
    </div>
    <div class="index-tabs" role="tablist">
      <button type="button" class="btn btn-secondary" data-tab="surah">السور</button>
      <button type="button" class="btn btn-secondary" data-tab="juz">الأجزاء</button>
      <button type="button" class="btn btn-secondary" data-tab="page">الصفحات</button>
    </div>
    <input id="index-q" placeholder="اسم السورة أو رقمها" aria-label="بحث في الفهرس">
    <div id="index-list"></div>`;
  sheet.querySelector(".index-tabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-tab]");
    if (!button) return;
    indexTab = button.dataset.tab;
    paintIndex();
  });
  document.getElementById("index-q").addEventListener("input", paintIndex);
  document.getElementById("index-close").addEventListener("click", () => setIndex(false));
  document.getElementById("surah-index").addEventListener("click", (event) => {
    if (event.target.id === "surah-index") setIndex(false);
  });
  paintIndex();
}
function paintIndex() {
  const list = document.getElementById("index-list");
  if (!list) return;
  const query = norm(document.getElementById("index-q").value);
  document.querySelectorAll(".index-tabs button").forEach((button) => {
    button.classList.toggle("on", button.dataset.tab === indexTab);
  });
  list.replaceChildren();
  if (indexTab === "surah") {
    meta.surahs.forEach((surah) => {
      const name = norm(surah.name);
      const numeral = String(surah.n);
      if (query && !name.includes(query) && !numeral.includes(query)) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "surah-row btn btn-ghost";
      const place = surah.place === "madani" ? "مدنية" : "مكية";
      button.innerHTML = `<b>سورة ${surah.name}</b><small>${place} · ${ar(surah.ayahs)} آية · ص ${ar(surah.page)}</small>`;
      button.addEventListener("click", () => { setIndex(false); navigate("read", `${surah.n}/1`); });
      list.append(button);
    });
  }
  if (indexTab === "juz") {
    meta.juzs.forEach((juz) => {
      const ayah = byKey.get(`${juz.surah}:${juz.ayah}`);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "surah-row btn btn-ghost";
      button.innerHTML = `<b>الجزء ${ar(juz.n)}</b><small>${bySurah.get(juz.surah).name} · ص ${ar(ayah.page)}</small>`;
      button.addEventListener("click", () => { setIndex(false); navigate("read", `${juz.surah}/${juz.ayah}`); });
      list.append(button);
    });
  }
  if (indexTab === "page") {
    const form = document.createElement("form");
    form.className = "tool";
    const input = document.createElement("input");
    input.type = "number";
    input.min = "1";
    input.max = "604";
    input.placeholder = "رقم الصفحة";
    input.setAttribute("aria-label", "رقم الصفحة");
    const go = document.createElement("button");
    go.type = "submit";
    go.className = "btn btn-primary";
    go.textContent = "افتح الصفحة";
    form.append(input, go);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const page = Number(input.value);
      const row = meta.ayahs.find((item) => item[2] === page);
      if (row) { setIndex(false); navigate("read", `${row[0]}/${row[1]}`); }
    });
    const grid = document.createElement("div");
    grid.className = "page-grid";
    list.append(form, grid);
    for (let page = 1; page <= 604; page += 1) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-ghost page-num";
      button.textContent = ar(page);
      button.addEventListener("click", () => {
        const row = meta.ayahs.find((item) => item[2] === page);
        if (row) { setIndex(false); navigate("read", `${row[0]}/${row[1]}`); }
      });
      grid.append(button);
    }
  }
  if (!list.children.length) list.append(note("لا نتيجة"));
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
  ["pop", "card", "layer-menu", "surah-index"].forEach((id) => {
    const node = document.getElementById(id);
    if (node) node.hidden = true;
  });
}
function paintWhere() {
  const name = document.getElementById("where-name");
  const num = document.getElementById("where-ayah");
  if (document.getElementById("reader").hidden) {
    name.textContent = "";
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

document.getElementById("index-btn").addEventListener("click", () => setIndex(document.getElementById("surah-index").hidden));
document.getElementById("search-btn").addEventListener("click", () => navigate("search"));
document.getElementById("listen").addEventListener("click", () => navigate("recite"));
document.getElementById("share").addEventListener("click", shareAyah);
document.getElementById("script-select").addEventListener("change", (event) => {
  state.script = event.target.value;
  renderPage();
  renderScript();
});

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
  paintDock("read");
  const script = document.getElementById("script-select");
  if (script) script.value = state.script;
  if (push) {
    internal += 1;
    history.pushState({ internal }, "", `${BASE}/#/read/${ayah.surah}/${ayah.ayah}`);
  }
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
  const rows = (await gharib(ayah.surah)).filter((row) => row.ayah === ayah.ayah);
  const found = glossForWord(rows, word);
  const body = document.createElement("p");
  body.textContent = found ? `${found.quote}: ${found.meaning}` : "لا شرح لهذه الكلمة في الغريب المحفوظ لهذه الآية.";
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
  title.textContent = "البلاغة";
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
  home.append(title, lede, cats, list);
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
function parseGharibText(raw, ayah) {
  const chunks = String(raw || "").replace(/\r/g, "").split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean);
  const rows = [];
  chunks.forEach((chunk) => {
    const match = chunk.match(/^﴿([^﴾]+)﴾\s*[:：\-]\s*([\s\S]*)$/);
    if (match) rows.push({ ayah, quote: match[1].trim(), meaning: match[2].trim() });
    else rows.push({ ayah, quote: "", meaning: chunk });
  });
  if (!rows.length && String(raw || "").trim()) rows.push({ ayah, quote: "", meaning: String(raw).trim() });
  return rows;
}
function glossForWord(rows, word) {
  const target = compact(word);
  if (target.length < 2) return null;
  return rows.find((row) => norm(row.quote).split(" ").some((part) => {
    const piece = part.replace(/\s/g, "");
    return piece && (piece === target || (target.length >= 3 && (piece.includes(target) || target.includes(piece))));
  })) || null;
}
async function gharib(surah) {
  if (gharibCache.has(surah)) return gharibCache.get(surah);
  try {
    const response = await fetch(`https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/al-muyassar-fi-al-gharib/${surah}.json`);
    if (!response.ok) throw new Error("gharib");
    const rows = await response.json();
    const parsed = rows.flatMap((row) => parseGharibText(row.text, row.ayah));
    gharibCache.set(surah, parsed);
    return parsed;
  } catch {
    gharibCache.set(surah, []);
    return [];
  }
}
async function sirajFor(surah, ayah) {
  try {
    const response = await fetch(`https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/asseraj-fi-bayan-gharib-alquran/${surah}/${ayah}.json`);
    if (!response.ok) return "";
    const text = htmlToText((await response.json()).text || "");
    if (!new RegExp(`\\{[^}]*\\b${ayah}\\b[^}]*\\}`).test(text)) return "";
    return text;
  } catch {
    return "";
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

function showComparePage() {
  const home = stage("compare", "مقارنة التفاسير");
  const ayah = byKey.get(state.key);
  home.append(note(`${surahName(state.key)} ${ar(ayah.ayah)}`));
  const cols = document.createElement("div");
  cols.className = "cols";
  const scrolls = [];
  ["kathir", "saddi"].forEach((id) => {
    const col = document.createElement("div");
    const select = document.createElement("select");
    select.setAttribute("aria-label", "التفسير");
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
  home.append(cols);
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
document.getElementById("compare-btn").addEventListener("click", () => navigate("compare"));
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
    button.className = reciter.id === state.reciter ? "btn btn-secondary chip on" : "btn btn-secondary chip";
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
    document.querySelectorAll(`[data-key="${state.key}"], #ayah-text [data-wi], #recite-text [data-wi]`).forEach((el) => el.classList.add("spoken"));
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
  if (player.dataset.owner === "hifz") {
    hifzStep();
    return;
  }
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
  setIndex(false);
  await playCurrent();
}

function showHome() {
  closeFloaters();
  document.getElementById("reader").hidden = true;
  document.getElementById("dock").hidden = true;
  document.getElementById("home").hidden = false;
  paintHome();
  paintWhere();
}
function stage(view, title) {
  closeFloaters();
  const home = document.getElementById("home");
  document.getElementById("reader").hidden = true;
  document.getElementById("dock").hidden = true;
  home.hidden = false;
  home.replaceChildren();
  const heading = document.createElement("h1");
  heading.className = "page-title";
  heading.textContent = title;
  home.append(heading);
  paintWhere();
  return home;
}
function surahSelect(id, selected) {
  const select = document.createElement("select");
  select.id = id;
  select.setAttribute("aria-label", "السورة");
  meta.surahs.forEach((surah) => {
    const option = document.createElement("option");
    option.value = String(surah.n);
    option.textContent = surah.name;
    if (surah.n === selected) option.selected = true;
    select.append(option);
  });
  return select;
}
function numField(id, label, value) {
  const input = document.createElement("input");
  input.id = id;
  input.type = "number";
  input.min = "1";
  input.value = String(value);
  input.setAttribute("aria-label", label);
  return input;
}
function showSearchPage() {
  const home = stage("search", "البحث");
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
  home.append(form, results);
  input.addEventListener("input", () => renderSearch(input.value, results));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    results.querySelector("button")?.click();
  });
}
function showRecitePage() {
  const home = stage("recite", "التلاوة");
  const ayah = byKey.get(state.key);
  const lede = document.createElement("p");
  lede.className = "lede";
  lede.textContent = `${surahName(state.key)} ${ar(ayah.ayah)}`;
  const text = document.createElement("p");
  text.className = "ayah";
  text.id = "recite-text";
  ayah.text.split(" ").forEach((word, index) => {
    const span = document.createElement("span");
    span.dataset.wi = String(index);
    span.textContent = word;
    text.append(span, " ");
  });
  home.append(lede, text, note("اختر القارئ وعدد التكرار من الشريط أسفل الصفحة."));
}
async function showWordPage() {
  const home = stage("word", "عدسة الكلمة");
  home.append(note("اضغط اللفظ لترى الجذر وشرح الغريب ومواضعه."));
  const current = byKey.get(state.key);
  const form = document.createElement("form");
  form.className = "tool";
  const select = surahSelect("word-surah", current.surah);
  const ayahInput = numField("word-ayah", "رقم الآية", current.ayah);
  const show = document.createElement("button");
  show.type = "submit";
  show.className = "btn btn-primary";
  show.textContent = "اعرض";
  form.append(select, ayahInput, show);
  const board = document.createElement("div");
  board.className = "hifz-board";
  const lens = document.createElement("div");
  lens.className = "gharib-hit";
  home.append(form, board, lens);
  const paint = () => paintWord(Number(select.value), Number(ayahInput.value), board, lens).catch(() => {});
  form.addEventListener("submit", (event) => { event.preventDefault(); paint(); });
  paint();
}
async function paintWord(surah, ayah, board, lens) {
  const metaSurah = bySurah.get(surah);
  if (!metaSurah || ayah < 1 || ayah > metaSurah.ayahs) return;
  const key = `${surah}:${ayah}`;
  state.key = key;
  board.replaceChildren();
  const rows = (await gharib(surah)).filter((row) => row.ayah === ayah);
  if (!roots) {
    try { roots = await fetch(`${BASE}/assets/quran/roots.json`).then((res) => res.json()); }
    catch { roots = {}; }
  }
  byKey.get(key).text.split(" ").forEach((word, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-ghost hifz-word";
    button.textContent = word;
    button.addEventListener("click", () => {
      const root = roots[`${surah}:${ayah}:${index + 1}`];
      const found = glossForWord(rows, word);
      lens.replaceChildren();
      const title = document.createElement("strong");
      title.textContent = word;
      const rootLine = document.createElement("p");
      rootLine.textContent = root ? `الجذر: ${root}` : "لا جذر لهذه الكلمة في المدونة المحمّلة.";
      const body = document.createElement("p");
      body.id = "word-meaning";
      body.textContent = found ? found.meaning : "لا شرح لهذه الكلمة في الغريب المحفوظ لهذه الآية.";
      lens.append(title, rootLine, body);
    });
    board.append(button, " ");
  });
}
async function showGharibPage() {
  const home = stage("gharib", "غريب القرآن");
  const lede = document.createElement("p");
  lede.className = "lede";
  lede.textContent = "من الميسر في غريب القرآن لكل سورة. اختر الآية، أو اضغط لفظاً فيها.";
  const current = byKey.get(state.key);
  const form = document.createElement("form");
  form.className = "tool";
  const select = surahSelect("gharib-surah", current.surah);
  const ayahInput = numField("gharib-ayah", "رقم الآية", current.ayah);
  const show = document.createElement("button");
  show.type = "submit";
  show.className = "btn btn-primary";
  show.textContent = "اعرض";
  const quiz = document.createElement("button");
  quiz.type = "button";
  quiz.id = "gharib-quiz";
  quiz.className = "btn btn-secondary";
  quiz.textContent = "مراجعة";
  form.append(select, ayahInput, show, quiz);
  const words = document.createElement("div");
  words.id = "gharib-words";
  words.className = "hifz-board";
  const hit = document.createElement("div");
  hit.id = "gharib-hit";
  hit.className = "gharib-hit";
  const list = document.createElement("div");
  list.id = "gharib-list";
  home.append(lede, form, words, hit, list);
  const paint = () => paintGharib(Number(select.value), Number(ayahInput.value), words, hit, list).catch(() => {});
  form.addEventListener("submit", (event) => { event.preventDefault(); paint(); });
  quiz.addEventListener("click", () => startGharibQuiz(Number(select.value)));
  paint();
}
async function paintGharib(surah, ayah, words, hit, list) {
  const metaSurah = bySurah.get(surah);
  words.replaceChildren();
  list.replaceChildren();
  hit.replaceChildren();
  if (!metaSurah || ayah < 1 || ayah > metaSurah.ayahs) {
    hit.textContent = "لا آية بهذا الرقم.";
    return;
  }
  const key = `${surah}:${ayah}`;
  state.key = key;
  const rows = (await gharib(surah)).filter((row) => row.ayah === ayah && row.meaning);
  byKey.get(key).text.split(" ").forEach((word) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-ghost hifz-word";
    button.textContent = word;
    button.addEventListener("click", () => {
      const found = glossForWord(rows, word);
      hit.replaceChildren();
      const title = document.createElement("strong");
      title.id = "gharib-word";
      title.textContent = word;
      const body = document.createElement("p");
      body.id = "gharib-meaning";
      body.textContent = found ? found.meaning : "لا شرح لهذا اللفظ في الغريب المحفوظ لهذه الآية.";
      hit.append(title, body);
    });
    words.append(button, " ");
  });
  if (!rows.length) {
    const extra = await sirajFor(surah, ayah);
    list.append(note(extra || "لا لفظ غريب محفوظ لهذه الآية في الميسر."));
    return;
  }
  rows.forEach((row) => {
    const line = document.createElement("p");
    line.textContent = row.quote ? `${row.quote}: ${row.meaning}` : row.meaning;
    list.append(line);
  });
}
async function startGharibQuiz(surah) {
  const rows = (await gharib(surah)).filter((row) => row.quote && row.meaning);
  const hit = document.getElementById("gharib-hit");
  if (!hit) return;
  hit.replaceChildren();
  if (!rows.length) {
    hit.append(note("لا مدخل محفوظ في هذه السورة."));
    return;
  }
  let cursor = 0;
  const quote = document.createElement("p");
  quote.id = "quiz-quote";
  const answer = document.createElement("p");
  answer.id = "quiz-answer";
  answer.hidden = true;
  const reveal = document.createElement("button");
  reveal.type = "button";
  reveal.id = "quiz-reveal";
  reveal.className = "btn btn-primary";
  reveal.textContent = "اكشف المعنى";
  const next = document.createElement("button");
  next.type = "button";
  next.className = "btn btn-secondary";
  next.textContent = "التالي";
  const showRow = () => {
    const row = rows[cursor % rows.length];
    quote.textContent = row.quote;
    answer.textContent = row.meaning;
    answer.hidden = true;
  };
  reveal.addEventListener("click", () => { answer.hidden = false; });
  next.addEventListener("click", () => { cursor += 1; showRow(); });
  hit.append(quote, reveal, next, answer);
  showRow();
}
const HIFZ_KEY = "tafsir.hifz.progress";
function hifzStore() {
  try { return JSON.parse(localStorage.getItem(HIFZ_KEY) || "{}"); } catch { return {}; }
}
function paintHifzProgress(surah) {
  const node = document.getElementById("hifz-progress");
  if (!node) return;
  const saved = hifzStore()[surah] || [];
  node.textContent = `حفظت ${ar(saved.length)} من ${ar(bySurah.get(surah).ayahs)} في سورة ${bySurah.get(surah).name}`;
}
function showHifzPage() {
  const home = stage("hifz", "الحفظ");
  const lede = document.createElement("p");
  lede.className = "lede";
  lede.textContent = "اختر السورة والنطاق والقارئ. أخفِ الكلمات، والمس الكلمة لتظهر.";
  const form = document.createElement("form");
  form.className = "tool";
  const surah = surahSelect("hifz-surah", 1);
  const from = numField("hifz-from", "من آية", 1);
  const to = numField("hifz-to", "إلى آية", 7);
  const reciter = document.createElement("select");
  reciter.id = "hifz-reciter";
  reciter.setAttribute("aria-label", "القارئ");
  RECITERS.forEach((item) => {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.name;
    reciter.append(option);
  });
  const repeatAyah = numField("hifz-repeat-ayah", "تكرار الآية", 1);
  const repeatRange = numField("hifz-repeat-range", "تكرار المقطع", 1);
  const mode = document.createElement("select");
  mode.id = "hifz-mode";
  mode.setAttribute("aria-label", "إخفاء الكلمات");
  [["all", "إخفاء الكل"], ["first", "الحرف الأول"], ["alternate", "كلمة وكلمة"], ["off", "بلا إخفاء"]].forEach(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    mode.append(option);
  });
  const start = document.createElement("button");
  start.type = "submit";
  start.id = "hifz-start";
  start.className = "btn btn-primary";
  start.textContent = "ابدأ";
  form.append(surah, from, to, reciter, repeatAyah, repeatRange, mode, start);
  const progress = document.createElement("p");
  progress.id = "hifz-progress";
  const status = document.createElement("p");
  status.id = "hifz-status";
  const board = document.createElement("div");
  board.id = "hifz-board";
  board.className = "hifz-board";
  const controls = document.createElement("div");
  controls.className = "tool";
  const play = document.createElement("button");
  play.type = "button";
  play.id = "hifz-play";
  play.className = "btn btn-secondary";
  play.textContent = "استمع";
  const done = document.createElement("button");
  done.type = "button";
  done.id = "hifz-done";
  done.className = "btn btn-primary";
  done.textContent = "أتقنتها";
  controls.append(play, done);
  home.append(lede, form, progress, status, board, controls);
  surah.addEventListener("change", () => {
    const item = bySurah.get(Number(surah.value));
    from.value = "1";
    to.value = String(item.ayahs);
    paintHifzProgress(item.n);
  });
  form.addEventListener("submit", (event) => { event.preventDefault(); beginHifz(); });
  play.addEventListener("click", () => { if (hifzRun) playHifz(); });
  done.addEventListener("click", () => { if (hifzRun) finishHifzAyah(); });
  paintHifzProgress(1);
}
function beginHifz() {
  const surah = Number(document.getElementById("hifz-surah").value);
  const metaSurah = bySurah.get(surah);
  let from = Math.max(1, Number(document.getElementById("hifz-from").value) || 1);
  let to = Math.min(metaSurah.ayahs, Number(document.getElementById("hifz-to").value) || from);
  if (to < from) [from, to] = [to, from];
  const keys = [];
  for (let ayah = from; ayah <= to; ayah += 1) keys.push(`${surah}:${ayah}`);
  const reciter = RECITERS.find((item) => item.id === document.getElementById("hifz-reciter").value) || RECITERS[0];
  const repeatAyah = Math.max(1, Number(document.getElementById("hifz-repeat-ayah").value) || 1);
  state.reciter = reciter.id;
  hifzRun = {
    keys,
    index: 0,
    ayahLeft: repeatAyah,
    rangeLeft: Math.max(1, Number(document.getElementById("hifz-repeat-range").value) || 1),
    repeatAyah,
    mode: document.getElementById("hifz-mode").value,
    reciter,
    revealed: new Set()
  };
  renderHifzAyah();
  playHifz();
}
function hifzWordHidden(index) {
  if (!hifzRun || hifzRun.mode === "off") return false;
  if (hifzRun.mode === "alternate") return index % 2 === 1;
  return true;
}
function renderHifzAyah() {
  const board = document.getElementById("hifz-board");
  const status = document.getElementById("hifz-status");
  if (!board || !hifzRun) return;
  const key = hifzRun.keys[hifzRun.index];
  const ayah = byKey.get(key);
  status.textContent = `${surahName(key)} ${ar(ayah.ayah)} · تكرار الآية ${ar(hifzRun.ayahLeft)} · تكرار المقطع ${ar(hifzRun.rangeLeft)}`;
  board.replaceChildren();
  ayah.text.split(" ").forEach((word, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-ghost hifz-word";
    const hide = hifzWordHidden(index) && !hifzRun.revealed.has(index);
    if (hide) {
      button.classList.add("is-hidden");
      const bare = word.replace(/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g, "");
      button.textContent = hifzRun.mode === "first" ? `${bare.slice(0, 1)}…` : "••••";
    } else button.textContent = word;
    button.addEventListener("click", () => {
      hifzRun.revealed.add(index);
      button.classList.remove("is-hidden");
      button.textContent = word;
    });
    board.append(button, " ");
  });
}
function markHifz(key) {
  const [surah, ayah] = key.split(":").map(Number);
  const store = hifzStore();
  const list = new Set(store[surah] || []);
  list.add(ayah);
  store[surah] = [...list].sort((a, b) => a - b);
  localStorage.setItem(HIFZ_KEY, JSON.stringify(store));
  paintHifzProgress(surah);
}
async function playHifz() {
  if (!hifzRun) return;
  const key = hifzRun.keys[hifzRun.index];
  state.key = key;
  player.dataset.owner = "hifz";
  player.dataset.mode = "ayah";
  player.src = audioFile(key, hifzRun.reciter.folder);
  try { await player.play(); } catch (error) { if (error?.name !== "AbortError") player.dataset.owner = "hifz"; }
}
function finishHifzAyah() {
  if (!hifzRun) return;
  player.pause();
  hifzRun.ayahLeft = 1;
  hifzStep();
}
function hifzStep() {
  if (!hifzRun) return;
  hifzRun.ayahLeft -= 1;
  if (hifzRun.ayahLeft > 0) {
    renderHifzAyah();
    playHifz();
    return;
  }
  markHifz(hifzRun.keys[hifzRun.index]);
  hifzRun.index += 1;
  if (hifzRun.index >= hifzRun.keys.length) {
    hifzRun.rangeLeft -= 1;
    if (hifzRun.rangeLeft > 0) {
      hifzRun.index = 0;
      hifzRun.ayahLeft = hifzRun.repeatAyah;
      hifzRun.revealed = new Set();
      renderHifzAyah();
      playHifz();
      return;
    }
    const status = document.getElementById("hifz-status");
    if (status) status.textContent = "اكتمل المقطع";
    player.dataset.owner = "";
    hifzRun = null;
    return;
  }
  hifzRun.ayahLeft = hifzRun.repeatAyah;
  hifzRun.revealed = new Set();
  renderHifzAyah();
  playHifz();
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
  ["← → الآية السابقة والتالية", "رجوع: العودة", "الشعار: البداية", "/ البحث", "؟ هذه الصفحة", "اكتب ٢:٢٥٥ أو البقرة ٢٥٥ في البحث"].forEach((line) => home.append(note(line)));
  home.append(aboutNode());
}
function goBack() {
  if (internal > 0) history.back();
  else if (hashRoute().id || /\/\d+\/\d+/.test(location.pathname)) {
    history.replaceState({ internal: 0 }, "", `${BASE}/#/`);
    showHome();
    paintDock("off");
  }
}
document.getElementById("back").addEventListener("click", goBack);
document.getElementById("home-btn").addEventListener("click", () => navigate(""));
document.getElementById("theme-btn").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next === "dark" ? "dark" : "";
  localStorage.setItem("tafsir.theme", next);
  document.getElementById("theme-btn").textContent = next === "dark" ? "نهار" : "ليل";
});
window.addEventListener("keydown", (event) => {
  if (event.target.matches("input, textarea, select")) return;
  if (event.key === "?" || event.key === "؟" || (event.shiftKey && event.key === "/")) navigate("help");
  if (event.key === "b" || event.key === "ب") goBack();
  if (event.key === "h" || event.key === "ر") navigate("");
  if (event.key === "/") { event.preventDefault(); navigate("search"); setTimeout(() => document.getElementById("q")?.focus(), 30); }
  if (event.key === "t" || event.key === "ت") navigate("tafsir-library");
});

function boot() {
  const saved = localStorage.getItem("tafsir.theme");
  if (saved === "dark") {
    document.documentElement.dataset.theme = "dark";
    document.getElementById("theme-btn").textContent = "نهار";
  }
  paintChips();
  buildIndex();
  if (location.hash.startsWith("#/")) {
    const route = hashRoute();
    history.replaceState({ internal: 0 }, "", location.href);
    renderRoute(route.id, route.rest);
  } else {
    const match = location.pathname.match(/(\d+)\/(\d+)/);
    if (match && byKey.has(`${Number(match[1])}:${Number(match[2])}`)) {
      openAyah(`${Number(match[1])}:${Number(match[2])}`, false, "tafsir", false);
      history.replaceState({ internal: 0 }, "", location.href);
    } else {
      showHome();
      paintDock("off");
      history.replaceState({ internal: 0 }, "", `${BASE}/#/`);
      const place = JSON.parse(localStorage.getItem(PLACE) || "null");
      if (place?.key && byKey.has(place.key)) state.key = place.key;
    }
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register(`${BASE}/sw.js`).catch(() => {});
}
window.addEventListener("popstate", () => {
  if (internal > 0) internal -= 1;
  if (location.hash.startsWith("#/")) {
    const route = hashRoute();
    renderRoute(route.id, route.rest);
    return;
  }
  const match = location.pathname.match(/(\d+)\/(\d+)/);
  if (match && byKey.has(`${Number(match[1])}:${Number(match[2])}`)) openAyah(`${Number(match[1])}:${Number(match[2])}`, false, "tafsir", false);
  else { showHome(); paintDock("off"); }
});
boot();
