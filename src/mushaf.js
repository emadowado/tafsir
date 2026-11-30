import { BALAGHA, CATEGORIES } from "./ikhlas-balagha.js";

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
  word: null,
  balagha: false,
  cats: { taqdim: true, tarif: true, fasl: true, siyagh: true, kinaya: false },
  pointAt: {}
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
  showMenu(`<p>صفحتا المصحف الأخيرتان، مع تفسير ${data.scholars.map((item) => item.name).join("، ")}، وتلاوة الشيخ السديس، وبلاغة سورة الإخلاص.</p>`);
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
  clearSpoken();
});

function renderReader(cardIfStart) {
  const ayah = byKey.get(state.key);
  const surah = bySurah.get(ayah.surah);
  renderPage();
  document.getElementById("ayah-ref").textContent = `سورة ${surah.name} · ${ar(ayah.surah)}:${ar(ayah.ayah)} · صفحة ${ar(ayah.page)}`;
  renderAyahText(ayah);
  renderTafsir();
  renderChairs();
  renderWords();
  paintTools();
  if (cardIfStart && ayah.ayah === 1) showCard(surah);
  else document.getElementById("card").hidden = true;
  const last = data.ayahs.filter((item) => item.surah === ayah.surah).at(-1);
  document.getElementById("surah-divider").hidden = ayah.key !== last.key;
}
function renderPage() {
  const page = pageOf(state.page);
  const root = document.getElementById("mushaf");
  root.className = `mushaf page-${state.page}`;
  root.replaceChildren();
  const art = document.createElement("img");
  art.className = "page-art";
  art.alt = "";
  art.src = `${BASE}/assets/mushaf/page-${state.page}.svg`;
  const overlay = document.createElement("div");
  overlay.className = "page-text";
  const counters = {};
  const max = Math.max(...page.lines.map((line) => line.n));
  const rows = [];
  for (let n = 1; n <= max; n += 1) {
    const line = page.lines.find((item) => item.n === n) || { words: [] };
    const row = document.createElement("div");
    row.className = "line";
    row.style.top = `${((n - 1) / 15) * 100}%`;
    const words = line.words.filter((word) => word.type === "word" && word.uthmani);
    let current = false;
    words.forEach((word, index) => {
      const span = document.createElement("span");
      span.className = "w";
      span.dataset.key = word.key;
      const wi = counters[word.key] || 0;
      counters[word.key] = wi + 1;
      span.dataset.wi = String(wi);
      span.textContent = word.uthmani;
      if (word.key === state.key) {
        span.classList.add("on");
        current = true;
        if (state.word != null && fold(word.uthmani) === fold(state.word)) span.classList.add("pick");
      }
      span.addEventListener("click", (event) => {
        event.stopPropagation();
        if (word.key === state.key) return;
        stopAudio();
        state.key = word.key;
        state.word = null;
        document.getElementById("gloss").hidden = true;
        renderReader(word.key.endsWith(":1"));
        savePlace();
      });
      row.append(span);
      if (index < words.length - 1) row.append(document.createTextNode(" "));
    });
    if (current) row.classList.add("current");
    row.dataset.surah = words[0] ? words[0].key.split(":")[0] : "";
    rows.push(row);
    overlay.append(row);
  }
  rows.forEach((row, index) => {
    const next = rows.slice(index + 1).find((item) => item.dataset.surah);
    if (row.dataset.surah && next && next.dataset.surah !== row.dataset.surah) row.classList.add("surah-end");
  });
  root.append(art, overlay);
}
function activePoint(token) {
  const list = token.points.filter((item) => state.cats[item.category]);
  if (!list.length) return null;
  const index = state.pointAt[token.id] || 0;
  return list[index % list.length];
}
function renderAyahText(ayah) {
  const host = document.getElementById("ayah-text");
  host.replaceChildren();
  host.append(document.createTextNode("﴿ "));
  const spec = state.balagha && BALAGHA[ayah.key];
  if (!spec) {
    ayah.text.split(" ").forEach((word, index) => {
      const span = document.createElement("span");
      span.dataset.wi = String(index);
      span.textContent = word;
      host.append(span, document.createTextNode(" "));
    });
    host.append(document.createTextNode("﴾"));
    document.getElementById("balagha-panel")?.remove();
    return;
  }
  if (spec.marker && state.cats.fasl) {
    const mark = document.createElement("span");
    mark.className = "fasl-mark";
    mark.title = spec.marker.title;
    mark.textContent = "◌";
    host.append(mark);
  }
  spec.tokens.forEach((token, index) => {
    const span = document.createElement("span");
    span.className = "bword";
    span.textContent = token.text;
    const shown = activePoint(token);
    span.dataset.wi = wordIndexes(ayah, token.text).join(",");
    if (shown) {
      span.classList.add("lit");
      span.style.setProperty("--line", CATEGORIES.find((item) => item.id === shown.category).color);
    }
    span.addEventListener("click", () => {
      const count = token.points.filter((item) => state.cats[item.category]).length || 1;
      state.pointAt[token.id] = ((state.pointAt[token.id] || 0) + 1) % count;
      state.focusToken = token.id;
      renderAyahText(ayah);
      renderBalaghaNote(token);
    });
    host.append(span);
    if (index < spec.tokens.length - 1 && token.text !== "وَ") host.append(document.createTextNode(" "));
  });
  host.append(document.createTextNode(" ﴾"));
  renderLegend();
  renderBalaghaNote();
}
function wordIndexes(ayah, tokenText) {
  const words = ayah.text.split(" ");
  const parts = tokenText.split(" ").filter(Boolean);
  for (let i = 0; i <= words.length - parts.length; i += 1) {
    if (parts.every((part, offset) => fold(words[i + offset]) === fold(part) || fold(words[i + offset]).endsWith(fold(part)))) {
      return parts.map((_, offset) => i + offset);
    }
  }
  if (tokenText === "وَ") {
    const index = words.findIndex((word) => fold(word).startsWith("و"));
    return index >= 0 ? [index] : [];
  }
  return [];
}
function renderLegend() {
  let panel = document.getElementById("balagha-panel");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "balagha-panel";
    document.getElementById("ayah-text").after(panel);
  }
  panel.replaceChildren();
  const legend = document.createElement("div");
  legend.className = "legend";
  for (const cat of CATEGORIES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = state.cats[cat.id] ? "chip on" : "chip";
    button.innerHTML = `<i style="background:${cat.color}"></i>${cat.name}`;
    button.addEventListener("click", () => {
      state.cats[cat.id] = !state.cats[cat.id];
      state.openCat = state.cats[cat.id] ? cat.id : state.openCat;
      renderAyahText(byKey.get(state.key));
    });
    legend.append(button);
  }
  panel.append(legend);
  const note = document.createElement("div");
  note.id = "balagha-note";
  panel.append(note);
}
function renderBalaghaNote() {
  const note = document.getElementById("balagha-note");
  if (!note) return;
  note.replaceChildren();
  const spec = BALAGHA[state.key];
  if (!spec) return;
  for (const cat of CATEGORIES) {
    if (!state.cats[cat.id]) continue;
    const points = [];
    if (spec.marker && spec.marker.category === cat.id) points.push(spec.marker);
    for (const token of spec.tokens) {
      for (const item of token.points) {
        if (item.category === cat.id) points.push({ ...item, where: token.text });
      }
    }
    if (!points.length) continue;
    const box = document.createElement("div");
    box.className = "cat-box";
    box.style.borderColor = cat.color;
    const title = document.createElement("strong");
    title.textContent = cat.name;
    box.append(title);
    for (const item of points) {
      const line = document.createElement("p");
      line.textContent = item.where ? `${item.where}: ${item.plain}` : item.plain;
      box.append(line);
    }
    note.append(box);
  }
}
function renderTafsir() {
  const ayah = byKey.get(state.key);
  const block = ayah.tafsirs.find((item) => item.id === state.scholar);
  const host = document.getElementById("tafsir");
  host.textContent = block.text || "غير متوفر لهذه الآية.";
}
function renderChairs() {
  const host = document.getElementById("tabs");
  host.replaceChildren();
  data.scholars.forEach((scholar) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = scholar.id === state.scholar ? "tab on" : "tab";
    button.textContent = scholar.name;
    button.addEventListener("click", () => {
      state.scholar = scholar.id;
      renderTafsir();
      renderChairs();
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
  body.textContent = found ? found.meaning : "لا شرح لهذه الكلمة في هذه الآية.";
  gloss.append(body);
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
  const heading = document.createElement("h3");
  heading.textContent = "من تفسير ابن كثير";
  const text = document.createElement("p");
  text.textContent = surah.intro.text;
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "إغلاق";
  close.addEventListener("click", () => { card.hidden = true; });
  card.append(title, place, heading, text, close);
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

function clearSpoken() {
  document.querySelectorAll(".spoken").forEach((el) => el.classList.remove("spoken"));
}
function markSpoken(index) {
  clearSpoken();
  if (index < 0) return;
  document.querySelectorAll("[data-wi]").forEach((el) => {
    const ids = el.dataset.wi.split(",").filter(Boolean).map(Number);
    if (ids.includes(index)) el.classList.add("spoken");
  });
}
function spokenIndex(ayah) {
  const words = ayah.text.split(" ").filter(Boolean);
  const ms = player.currentTime * 1000;
  if (ayah.timings && ayah.timings.length === words.length && player.duration) {
    const end = ayah.timings[ayah.timings.length - 1][1] || 1;
    const scale = (player.duration * 1000) / end;
    let index = -1;
    ayah.timings.forEach(([start, stop], i) => {
      if (ms >= start * scale && ms <= stop * scale + 40) index = i;
    });
    return index;
  }
  const weights = words.map((word) => Math.max(1, fold(word).length));
  const total = weights.reduce((sum, n) => sum + n, 0);
  const pos = player.duration ? player.currentTime / player.duration : 0;
  let cursor = 0;
  for (let i = 0; i < weights.length; i += 1) {
    cursor += weights[i] / total;
    if (pos <= cursor) return i;
  }
  return words.length - 1;
}
function stopAudio() {
  queue = [];
  state.pagePlay = false;
  player.pause();
  clearSpoken();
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
player.addEventListener("timeupdate", () => {
  const ayah = byKey.get(state.key);
  if (!ayah || player.paused) return;
  markSpoken(spokenIndex(ayah));
});
player.addEventListener("ended", async () => {
  clearSpoken();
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
    const tabs = document.createElement("div");
    tabs.className = "tabs";
    const scroll = document.createElement("div");
    scroll.className = "scroll";
    const fill = (scholarId) => {
      tabs.querySelectorAll("button").forEach((button) => button.classList.toggle("on", button.dataset.id === scholarId));
      const chosen = ayah.tafsirs.find((item) => item.id === scholarId);
      scroll.textContent = chosen.text || "غير متوفر لهذه الآية.";
    };
    data.scholars.forEach((scholar) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.id = scholar.id;
      button.className = scholar.id === id ? "tab on" : "tab";
      button.textContent = scholar.name;
      button.addEventListener("click", () => fill(scholar.id));
      tabs.append(button);
    });
    fill(id);
    col.append(tabs, scroll);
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
  const ayah = byKey.get(state.key);
  if (ayah.surah !== 112) {
    const view = document.getElementById("balagha-view");
    view.hidden = false;
    view.innerHTML = `<h2>البلاغة</h2><p>قريباً</p><button type="button" id="bal-close">إغلاق</button>`;
    view.querySelector("#bal-close").addEventListener("click", () => { view.hidden = true; });
    return;
  }
  state.balagha = !state.balagha;
  document.getElementById("balagha-view").hidden = true;
  renderAyahText(ayah);
});

window.addEventListener("scroll", () => {
  const mushaf = document.getElementById("mushaf");
  if (!mushaf) return;
  if (window.innerWidth <= 860 && window.matchMedia("(orientation: portrait)").matches) {
    mushaf.classList.toggle("compact", window.scrollY > 30);
  } else mushaf.classList.remove("compact");
}, { passive: true });

setTimeout(() => document.getElementById("intro").classList.add("leave"), 1600);
