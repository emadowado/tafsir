const BASE = "/tafsir";
const data = await fetch(`${BASE}/assets/mushaf.json`).then((res) => res.json());
const byKey = new Map(data.ayahs.map((ayah) => [ayah.key, ayah]));
const bySurah = new Map(data.surahs.map((surah) => [surah.n, surah]));
const AR = "٠١٢٣٤٥٦٧٨٩";
const ar = (value) => String(value).replace(/\d/g, (digit) => AR[digit]);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PLACE_KEY = "tafsir.mushaf.place";
const FAV_KEY = "tafsir.mushaf.favs";

function fold(value) {
  return String(value || "")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/\u0649/g, "ي")
    .replace(/\u06CC/g, "ي")
    .replace(/\u0629/g, "ه");
}

const pageOrder = [603, 604];
const state = {
  page: 604,
  key: "112:1",
  scholar: "kathir",
  pagePlay: false,
  word: null
};
const player = new Audio();
let queue = [];

function loadPlace() {
  try { return JSON.parse(localStorage.getItem(PLACE_KEY) || "null"); } catch { return null; }
}
function savePlace() {
  localStorage.setItem(PLACE_KEY, JSON.stringify({ page: state.page, key: state.key }));
}
function favs() {
  try { return JSON.parse(localStorage.getItem(FAV_KEY) || "[]"); } catch { return []; }
}
function toggleFav() {
  const list = favs();
  const next = list.includes(state.key) ? list.filter((key) => key !== state.key) : [...list, state.key];
  localStorage.setItem(FAV_KEY, JSON.stringify(next));
  paintTools();
}

function pageOf(number) {
  return data.pages.find((page) => page.number === number);
}
function ayahsOn(number) {
  return data.ayahs.filter((ayah) => ayah.page === number);
}
function surahName(key) {
  return bySurah.get(byKey.get(key).surah).name;
}

const edges = document.getElementById("edges");
const strips = [];
for (let i = 0; i < 28; i += 1) {
  const strip = document.createElement("div");
  strip.className = "strip";
  if (i === 27) strip.dataset.page = "604";
  if (i === 26) strip.dataset.page = "603";
  if (strip.dataset.page) strip.classList.add("live");
  edges.append(strip);
  strips.push(strip);
}
const tip = document.getElementById("edge-tip");
edges.addEventListener("pointermove", (event) => {
  const rect = edges.getBoundingClientRect();
  const ratio = (rect.bottom - event.clientY) / rect.height;
  strips.forEach((strip, index) => {
    const pos = index / (strips.length - 1);
    const near = Math.max(0, 1 - Math.abs(pos - ratio) * 7);
    strip.style.transform = `rotateX(${-near * 26}deg) translateY(${-near * 16}px)`;
  });
  const target = event.target.closest(".strip");
  if (target && target.dataset.page) {
    const page = pageOf(Number(target.dataset.page));
    const first = bySurah.get(Number(page.keys[0].split(":")[0]));
    tip.hidden = false;
    tip.innerHTML = `<b>سورة ${first.name}</b><br>صفحة ${ar(page.number)}`;
    tip.style.left = `${event.clientX}px`;
    tip.style.top = `${event.clientY - 64}px`;
  } else {
    tip.hidden = true;
  }
});
edges.addEventListener("pointerleave", () => {
  strips.forEach((strip) => { strip.style.transform = ""; });
  tip.hidden = true;
});
edges.addEventListener("click", (event) => {
  const target = event.target.closest(".strip");
  if (!target || !target.dataset.page) return;
  const page = pageOf(Number(target.dataset.page));
  openReading(page.number, page.keys[0]);
});

const rail = document.getElementById("juz-rail");
for (let juz = 1; juz <= 30; juz += 1) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = `الجزء ${ar(juz)}`;
  if (juz === 30) {
    button.className = "on";
    button.addEventListener("click", () => {
      strips[27].style.transform = "rotateX(-24deg) translateY(-14px)";
      strips[26].style.transform = "rotateX(-14deg) translateY(-8px)";
    });
  } else button.disabled = true;
  rail.append(button);
}

document.getElementById("ribbon").addEventListener("click", () => {
  const place = loadPlace();
  if (place && byKey.has(place.key)) openReading(place.page, place.key);
  else openReading(604, "112:1");
});

const menu = document.getElementById("menu");
function showMenu(html) {
  menu.hidden = false;
  menu.innerHTML = html;
}
document.getElementById("q").addEventListener("input", () => {
  const query = fold(document.getElementById("q").value);
  if (!query) { menu.hidden = true; return; }
  const hits = data.surahs.filter((surah) => fold(surah.name).includes(query) || String(surah.n) === query.trim());
  showMenu(hits.map((surah) => `<button type="button" data-open="${surah.page}:${surah.n}:1">سورة ${surah.name} · صفحة ${ar(surah.page)}</button>`).join("") || "<p>لا نتيجة في هاتين الصفحتين</p>");
});
document.getElementById("nav-surah").addEventListener("click", () => {
  showMenu(data.surahs.map((surah) => `<button type="button" data-open="${surah.page}:${surah.n}:1">سورة ${surah.name}</button>`).join(""));
});
document.getElementById("nav-juz").addEventListener("click", () => {
  const buttons = [];
  for (let juz = 1; juz <= 30; juz += 1) {
    buttons.push(`<button type="button" ${juz === 30 ? `data-open="604:112:1"` : "disabled"}>${juz === 30 ? "الجزء ٣٠ · الصفحتان ٦٠٣ و٦٠٤" : `الجزء ${ar(juz)}`}</button>`);
  }
  showMenu(buttons.join(""));
});
document.getElementById("nav-fav").addEventListener("click", () => {
  const list = favs();
  showMenu(list.length ? list.map((key) => `<button type="button" data-open="${byKey.get(key).page}:${key}">${surahName(key)} ${ar(key.split(":")[1])}</button>`).join("") : "<p>لا مواضع محفوظة بعد</p>");
});
document.getElementById("nav-about").addEventListener("click", () => {
  showMenu(`<p>رسم الصفحتين ٦٠٣ و٦٠٤ بخطوط مجمع الملك فهد (حفص، الإصدار الثاني) ورموز code_v2 من واجهة quran.com.</p><p>التفسير: ${data.scholars.map((item) => item.name).join("، ")}.</p><p>${data.balagha.note}</p>`);
});
menu.addEventListener("click", (event) => {
  const button = event.target.closest("[data-open]");
  if (!button) return;
  const [page, surah, ayah] = button.dataset.open.split(":");
  const key = ayah ? `${surah}:${ayah}` : button.dataset.open.split(":").slice(1).join(":");
  menu.hidden = true;
  openReading(Number(page), key.includes(":") ? key : `${surah}:${ayah}`);
});

function openReading(page, key) {
  document.getElementById("intro").classList.add("leave");
  stopAudio();
  state.page = page;
  state.key = key;
  document.getElementById("home").hidden = true;
  document.getElementById("reader").hidden = false;
  renderReader(true);
  savePlace();
}
document.getElementById("close-book").addEventListener("click", () => {
  stopAudio();
  document.getElementById("reader").hidden = true;
  document.getElementById("home").hidden = false;
  document.getElementById("card").hidden = true;
  document.getElementById("thread").replaceChildren();
});

function renderReader(cardIfStart) {
  const ayah = byKey.get(state.key);
  const surah = bySurah.get(ayah.surah);
  renderPage();
  document.getElementById("ayah-ref").textContent = `سورة ${surah.name} · ${ar(ayah.surah)}:${ar(ayah.ayah)} · صفحة ${ar(ayah.page)}`;
  document.getElementById("ayah-text").textContent = `﴿ ${ayah.text} ﴾`;
  renderTafsir();
  renderChairs();
  renderWords();
  paintTools();
  if (cardIfStart && ayah.ayah === 1) showCard(surah);
  else document.getElementById("card").hidden = true;
  requestAnimationFrame(drawThread);
}
function renderPage() {
  const page = pageOf(state.page);
  const root = document.getElementById("mushaf");
  root.className = `mushaf page-${state.page}`;
  root.replaceChildren();
  for (const line of page.lines) {
    const row = document.createElement("div");
    row.className = "line";
    let current = false;
    for (const word of line.words) {
      const span = document.createElement("span");
      span.className = "w";
      span.dataset.key = word.key;
      span.textContent = word.code || word.uthmani;
      if (word.key === state.key && word.type === "word") {
        span.classList.add("on");
        current = true;
        if (state.word != null && fold(word.uthmani) === fold(state.word)) span.classList.add("pick");
      }
      row.append(span);
    }
    if (current) row.classList.add("current");
    root.append(row);
  }
}
function renderTafsir() {
  const ayah = byKey.get(state.key);
  const block = ayah.tafsirs.find((item) => item.id === state.scholar);
  const host = document.getElementById("tafsir");
  host.textContent = block.text || "غير متوفر في هذا المصدر لهذه الآية.";
  const cite = document.createElement("p");
  cite.className = "cite";
  cite.textContent = block.cite;
  host.append(cite);
}
function renderChairs() {
  const host = document.getElementById("chairs");
  host.replaceChildren();
  const order = data.scholars.map((item) => item.id);
  const active = order.indexOf(state.scholar);
  data.scholars.forEach((scholar, index) => {
    const shift = (index - active + data.scholars.length) % data.scholars.length;
    const angle = -80 + shift * 32;
    const button = document.createElement("button");
    button.type = "button";
    button.className = scholar.id === state.scholar ? "chair on" : "chair";
    button.style.left = `calc(50% + ${Math.sin(angle * Math.PI / 180) * 150}px)`;
    button.style.transform = "translateX(-50%)";
    button.innerHTML = `<div class="lantern"></div><div class="seat"></div><div>${scholar.name}</div>`;
    button.addEventListener("click", () => {
      state.scholar = scholar.id;
      renderTafsir();
      renderChairs();
      requestAnimationFrame(drawThread);
    });
    host.append(button);
  });
}
function renderWords() {
  const ayah = byKey.get(state.key);
  const host = document.getElementById("words");
  host.replaceChildren();
  for (const word of ayah.text.split(" ")) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = word;
    button.addEventListener("click", () => showGloss(word));
    host.append(button);
  }
}
function showGloss(word) {
  state.word = word;
  renderPage();
  const ayah = byKey.get(state.key);
  const found = ayah.gharib.find((row) => row.quote && (fold(row.quote).includes(fold(word)) || fold(word).includes(fold(row.quote))));
  const gloss = document.getElementById("gloss");
  gloss.hidden = false;
  gloss.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = word;
  gloss.append(title);
  const body = document.createElement("p");
  if (found) {
    body.textContent = found.meaning;
    const cite = document.createElement("p");
    cite.className = "cite";
    cite.textContent = found.source;
    gloss.append(body, cite);
  } else {
    body.textContent = "لا يرد لهذه الكلمة شرح في الميسر في الغريب لهذه الآية.";
    gloss.append(body);
  }
}
function paintTools() {
  document.getElementById("fav").textContent = favs().includes(state.key) ? "في المفضلة" : "المفضلة";
}

function showCard(surah) {
  const card = document.getElementById("card");
  card.hidden = false;
  card.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = `سورة ${surah.name}`;
  const place = document.createElement("p");
  place.innerHTML = `<span class="place">${surah.place === "madani" ? "مدنية" : "مكية"}</span>`;
  const meta = document.createElement("p");
  meta.className = "cite";
  meta.textContent = "مكية أو مدنية حسب حقل revelation_place في quran.com API.";
  const heading = document.createElement("h3");
  heading.textContent = "من تفسير ابن كثير";
  const text = document.createElement("p");
  text.textContent = surah.intro.text;
  const cite = document.createElement("p");
  cite.className = "cite";
  cite.textContent = surah.intro.cite;
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "إغلاق";
  close.addEventListener("click", () => { card.hidden = true; });
  card.append(title, place, meta, heading, text, cite, close);
}

function neighbors(delta) {
  const list = ayahsOn(state.page);
  const index = list.findIndex((ayah) => ayah.key === state.key);
  return list[index + delta] || null;
}
async function go(delta) {
  const next = neighbors(delta);
  if (next) {
    state.key = next.key;
    state.word = null;
    document.getElementById("gloss").hidden = true;
    renderReader(true);
    savePlace();
    return;
  }
  const pageIndex = pageOrder.indexOf(state.page);
  const dest = pageOrder[pageIndex + (delta > 0 ? 1 : -1)];
  if (!dest) return;
  const mushaf = document.getElementById("mushaf");
  mushaf.classList.add("turning");
  await wait(650);
  const keys = pageOf(dest).keys;
  state.page = dest;
  state.key = delta > 0 ? keys[0] : keys[keys.length - 1];
  state.word = null;
  renderReader(true);
  savePlace();
}
document.getElementById("next").addEventListener("click", () => { stopAudio(); go(1); });
document.getElementById("prev").addEventListener("click", () => { stopAudio(); go(-1); });
document.getElementById("fav").addEventListener("click", toggleFav);

function stopAudio() {
  queue = [];
  state.pagePlay = false;
  player.pause();
}
function playCurrent() {
  const ayah = byKey.get(state.key);
  player.src = ayah.audio;
  return player.play();
}
document.getElementById("play").addEventListener("click", () => {
  stopAudio();
  playCurrent();
});
document.getElementById("play-page").addEventListener("click", async () => {
  stopAudio();
  const list = ayahsOn(state.page);
  const index = list.findIndex((ayah) => ayah.key === state.key);
  queue = list.slice(index + 1).map((ayah) => ayah.key);
  state.pagePlay = true;
  await playCurrent();
});
player.addEventListener("ended", async () => {
  if (!state.pagePlay || !queue.length) return;
  state.key = queue.shift();
  state.word = null;
  renderReader(false);
  savePlace();
  await playCurrent();
});

document.getElementById("compare").addEventListener("click", () => {
  const view = document.getElementById("compare-view");
  view.hidden = false;
  const ayah = byKey.get(state.key);
  view.innerHTML = `<div class="cols"></div><p><button type="button" id="cmp-close">إغلاق</button></p>`;
  const cols = view.querySelector(".cols");
  for (const id of ["kathir", "saddi"]) {
    const block = ayah.tafsirs.find((item) => item.id === id);
    const col = document.createElement("div");
    const select = document.createElement("select");
    for (const scholar of data.scholars) {
      const option = document.createElement("option");
      option.value = scholar.id;
      option.textContent = scholar.name;
      option.selected = scholar.id === id;
      select.append(option);
    }
    const scroll = document.createElement("div");
    scroll.className = "scroll";
    const fill = () => {
      const chosen = ayah.tafsirs.find((item) => item.id === select.value);
      scroll.textContent = chosen.text || "غير متوفر في هذا المصدر.";
      const cite = document.createElement("p");
      cite.className = "cite";
      cite.textContent = chosen.cite;
      scroll.append(cite);
    };
    select.addEventListener("change", fill);
    fill();
    col.append(select, scroll);
    cols.append(col);
  }
  const scrolls = [...cols.querySelectorAll(".scroll")];
  let lock = false;
  scrolls.forEach((node, index) => {
    node.addEventListener("scroll", () => {
      if (lock) return;
      lock = true;
      const other = scrolls[1 - index];
      const ratio = node.scrollTop / Math.max(1, node.scrollHeight - node.clientHeight);
      other.scrollTop = ratio * Math.max(0, other.scrollHeight - other.clientHeight);
      lock = false;
    });
  });
  view.querySelector("#cmp-close").addEventListener("click", () => { view.hidden = true; });
});
document.getElementById("balagha").addEventListener("click", () => {
  const view = document.getElementById("balagha-view");
  view.hidden = false;
  view.innerHTML = `<h2>البلاغة</h2><p>قريباً</p><p>${data.balagha.note}</p><button type="button" id="bal-close">إغلاق</button>`;
  view.querySelector("#bal-close").addEventListener("click", () => { view.hidden = true; });
});

function drawThread() {
  const svg = document.getElementById("thread");
  svg.replaceChildren();
  if (document.getElementById("reader").hidden) return;
  const mark = document.querySelector(".w.on");
  const target = document.getElementById("ayah-text");
  if (!mark || !target) return;
  const a = mark.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const x1 = a.left + a.width / 2;
  const y1 = a.top + a.height / 2;
  const x2 = b.left;
  const y2 = b.top + b.height / 2;
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", `M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "#a68445");
  path.setAttribute("stroke-width", "1.4");
  svg.append(path);
}
window.addEventListener("resize", drawThread);
window.addEventListener("scroll", () => {
  const mushaf = document.getElementById("mushaf");
  if (window.innerWidth <= 860 && window.matchMedia("(orientation: portrait)").matches) {
    mushaf.classList.toggle("compact", window.scrollY > 30);
  } else mushaf.classList.remove("compact");
  drawThread();
}, { passive: true });

setTimeout(() => document.getElementById("intro").classList.add("leave"), 1600);
