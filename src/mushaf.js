import { BALAGHA, CATEGORIES } from "./ikhlas-balagha.js";
import { LONG, extractAsbab, isnadRanges, segment, splitSentences, tally, typeTitle } from "./segment.js";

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
for (const ayah of data.ayahs) {
  const kathir = ayah.tafsirs.find((item) => item.id === "kathir");
  ayah.asbab = kathir ? extractAsbab(kathir.text) : "";
}
const state = {
  page: 604,
  key: "112:1",
  scholar: "kathir",
  layer: "tafsir",
  card: 0,
  pagePlay: false,
  word: null,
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
  paintFav();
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
for (let i = 0; i < 34; i += 1) {
  const strip = document.createElement("div");
  strip.className = "strip";
  if (i === 33) strip.dataset.page = "604";
  if (i === 32) strip.dataset.page = "603";
  if (strip.dataset.page) strip.classList.add("live");
  edges.append(strip);
  strips.push(strip);
}
function restEdges() {
  strips.forEach((strip, index) => {
    const lift = Math.max(0, index - 30);
    strip.style.transform = lift ? `translateY(${-lift * 4}px)` : "";
  });
}
restEdges();
const tip = document.getElementById("edge-tip");
function showTip(target, x, y) {
  if (!target || !target.dataset.page) {
    tip.hidden = true;
    return;
  }
  const page = pageOf(Number(target.dataset.page));
  const first = bySurah.get(Number(page.keys[0].split(":")[0]));
  tip.hidden = false;
  tip.innerHTML = `<b>سورة ${first.name}</b><br>صفحة ${ar(page.number)}`;
  tip.style.left = `${x}px`;
  tip.style.top = `${y - 64}px`;
}
function fanAt(clientY) {
  const rect = edges.getBoundingClientRect();
  const ratio = (rect.bottom - clientY) / rect.height;
  strips.forEach((strip, index) => {
    const pos = index / (strips.length - 1);
    const near = Math.max(0, 1 - Math.abs(pos - ratio) * 6);
    strip.style.transform = `translateY(${-near * 14}px)`;
  });
}
edges.addEventListener("pointermove", (event) => {
  fanAt(event.clientY);
  showTip(event.target.closest(".strip"), event.clientX, event.clientY);
});
edges.addEventListener("pointerleave", () => {
  restEdges();
  tip.hidden = true;
});
edges.addEventListener("click", (event) => {
  const target = event.target.closest(".strip");
  if (!target || !target.dataset.page) return;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  if (coarse && target.dataset.armed !== "1") {
    strips.forEach((strip) => { strip.dataset.armed = ""; });
    target.dataset.armed = "1";
    fanAt(event.clientY);
    showTip(target, event.clientX, event.clientY);
    return;
  }
  const page = pageOf(Number(target.dataset.page));
  openReading(page.number, page.keys[0], true);
});

document.getElementById("ribbon").addEventListener("click", () => {
  const place = loadPlace();
  if (place && byKey.has(place.key)) openReading(place.page, place.key, true);
  else openReading(604, "112:1", true);
});

const menu = document.getElementById("menu");
const drawer = document.getElementById("drawer");
const pane = document.getElementById("drawer-pane");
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
menu.addEventListener("click", (event) => {
  const button = event.target.closest("[data-open]");
  if (!button) return;
  const [page, surah, ayah] = button.dataset.open.split(":");
  menu.hidden = true;
  openReading(Number(page), `${surah}:${ayah}`);
});
function setDrawer(open) {
  drawer.classList.toggle("is-open", open);
  drawer.setAttribute("aria-hidden", open ? "false" : "true");
  if (!open) {
    pane.hidden = true;
    pane.replaceChildren();
  }
}
document.getElementById("menu-btn").addEventListener("click", () => setDrawer(!drawer.classList.contains("is-open")));
drawer.addEventListener("click", (event) => {
  if (event.target === drawer) setDrawer(false);
});
function openFrom(page, key) {
  setDrawer(false);
  openReading(page, key);
}
document.getElementById("drawer-nav").addEventListener("click", (event) => {
  const button = event.target.closest("[data-pane]");
  if (!button) return;
  pane.hidden = false;
  pane.replaceChildren();
  if (button.dataset.pane === "surahs") {
    data.surahs.forEach((surah) => {
      const item = document.createElement("button");
      item.type = "button";
      item.textContent = `سورة ${surah.name}`;
      item.addEventListener("click", () => openFrom(surah.page, `${surah.n}:1`));
      pane.append(item);
    });
  }
  if (button.dataset.pane === "juz") {
    for (let juz = 1; juz <= 30; juz += 1) {
      const item = document.createElement("button");
      item.type = "button";
      item.textContent = juz === 30 ? "الجزء ٣٠" : `الجزء ${ar(juz)}`;
      item.disabled = juz !== 30;
      if (juz === 30) item.addEventListener("click", () => openFrom(604, "112:1"));
      pane.append(item);
    }
  }
  if (button.dataset.pane === "fav") {
    const list = favs();
    if (!list.length) {
      const empty = document.createElement("p");
      empty.textContent = "لا مواضع محفوظة بعد";
      pane.append(empty);
    }
    list.forEach((key) => {
      const item = document.createElement("button");
      item.type = "button";
      item.textContent = `${surahName(key)} ${ar(key.split(":")[1])}`;
      item.addEventListener("click", () => openFrom(byKey.get(key).page, key));
      pane.append(item);
    });
  }
  if (button.dataset.pane === "about") {
    const text = document.createElement("p");
    text.textContent = `صفحتا المصحف الأخيرتان، وتفسير ${data.scholars.map((item) => item.name).join("، ")}.`;
    pane.append(text);
  }
  if (button.dataset.pane === "legend") {
    const key = document.createElement("div");
    key.className = "legend-key";
    key.innerHTML = "<div><b class=\"balagha\">✦</b> بلاغة</div><div><b class=\"mutashabih\">⧉</b> متشابه</div><div><b class=\"asbab\">◈</b> سبب نزول</div><p>الرمز يظهر بجانب الآية إن وُجد لها محتوى، ويفتح طبقته.</p>";
    pane.append(key);
  }
});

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
let opening = false;
function openReading(page, key, zoom) {
  const reveal = () => {
    document.getElementById("intro").classList.add("leave");
    stopAudio();
    state.page = page;
    state.key = key;
    state.layer = "tafsir";
    state.card = 0;
    document.getElementById("home").hidden = true;
    document.getElementById("reader").hidden = false;
    document.getElementById("dock").hidden = false;
    document.body.classList.add("reading");
    renderReader(true);
    savePlace();
    opening = false;
  };
  if (zoom && !opening) {
    opening = true;
    document.getElementById("book").classList.add("zoom");
    setTimeout(reveal, 620);
    return;
  }
  reveal();
}
function openCompare() {
  const show = () => {
    const ayah = byKey.get(state.key);
    const view = document.getElementById("compare-view");
    view.hidden = false;
    view.replaceChildren();
    const cols = document.createElement("div");
    cols.className = "cols";
    const scrolls = [];
    ["kathir", "saddi"].forEach((id) => {
      const col = document.createElement("div");
      const tabs = document.createElement("div");
      tabs.className = "tabs";
      const scroll = document.createElement("div");
      scroll.className = "scroll";
      const fill = (scholarId) => {
        tabs.querySelectorAll("button").forEach((button) => button.classList.toggle("on", button.dataset.id === scholarId));
        const block = ayah.tafsirs.find((item) => item.id === scholarId);
        scroll.textContent = block?.text || "غير متوفر لهذه الآية.";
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
      scrolls.push(scroll);
    });
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "إغلاق";
    close.addEventListener("click", () => { view.hidden = true; });
    view.append(cols, close);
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
  };
  setDrawer(false);
  if (document.getElementById("reader").hidden) {
    const place = loadPlace();
    const page = place?.page || 604;
    const key = place && byKey.has(place.key) ? place.key : "112:1";
    openReading(page, key);
  }
  show();
}
document.getElementById("open-compare").addEventListener("click", openCompare);
document.getElementById("compare-btn").addEventListener("click", openCompare);

document.getElementById("close-book").addEventListener("click", () => {
  stopAudio();
  document.getElementById("reader").hidden = true;
  document.getElementById("dock").hidden = true;
  document.getElementById("home").hidden = false;
  document.getElementById("card").hidden = true;
  setDrawer(false);
  document.getElementById("book").classList.remove("zoom");
  document.body.classList.remove("reading");
  clearSpoken();
  paintWhere();
});

function renderReader(cardIfStart) {
  const ayah = byKey.get(state.key);
  const surah = bySurah.get(ayah.surah);
  renderPage();
  renderAyahText(ayah);
  renderStudy();
  renderTabs();
  renderLayerButton();
  paintWhere();
  paintFav();
  if (cardIfStart && ayah.ayah === 1) showCard(surah);
  else document.getElementById("card").hidden = true;
  const last = data.ayahs.filter((item) => item.surah === ayah.surah).at(-1);
  document.getElementById("surah-divider").hidden = ayah.key !== last.key;
}
function symbolsFor(key) {
  const ayah = byKey.get(key);
  if (!ayah) return [];
  const symbols = [];
  if (BALAGHA[key]) symbols.push({ id: "balagha", glyph: "✦", label: "البلاغة" });
  if (ayah.mutashabih) symbols.push({ id: "mutashabih", glyph: "⧉", label: "المتشابهات" });
  if (ayah.asbab) symbols.push({ id: "asbab", glyph: "◈", label: "أسباب النزول" });
  return symbols;
}
function layersFor(ayah) {
  const layers = [];
  if (BALAGHA[ayah.key]) layers.push({ id: "balagha", name: "البلاغة" });
  if (ayah.mutashabih) layers.push({ id: "mutashabih", name: "المتشابهات" });
  if (ayah.asbab) layers.push({ id: "asbab", name: "أسباب النزول" });
  return layers;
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
  const marked = new Set();
  const max = Math.max(...page.lines.map((line) => line.n));
  const rows = [];
  for (let n = 1; n <= max; n += 1) {
    const line = page.lines.find((item) => item.n === n) || { words: [] };
    const row = document.createElement("div");
    row.className = "line";
    row.style.top = `${((n - 1) / 15) * 100}%`;
    const words = line.words.filter((word) => word.type === "word" && word.uthmani);
    let current = false;
    let slot = 0;
    words.forEach((word, index) => {
      const span = document.createElement("span");
      span.className = "w";
      span.dataset.key = word.key;
      const wi = counters[word.key] || 0;
      counters[word.key] = wi + 1;
      span.dataset.wi = String(wi);
      span.textContent = word.uthmani;
      if (word.key === state.key) current = true;
      if (!marked.has(word.key)) {
        marked.add(word.key);
        const symbols = symbolsFor(word.key);
        if (symbols.length) {
          const wrap = document.createElement("span");
          wrap.className = "marks";
          wrap.style.top = `${slot * 0.72}em`;
          slot += symbols.length;
          symbols.forEach((symbol) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = `mark ${symbol.id}`;
            button.textContent = symbol.glyph;
            button.setAttribute("aria-label", symbol.label);
            button.addEventListener("click", (event) => {
              event.stopPropagation();
              stopAudio();
              state.key = word.key;
              state.page = byKey.get(word.key).page;
              state.layer = symbol.id;
              state.card = 0;
              renderReader(false);
              savePlace();
            });
            wrap.append(button);
          });
          row.append(wrap);
        }
      }
      span.addEventListener("click", (event) => {
        event.stopPropagation();
        if (word.key === state.key) return;
        stopAudio();
        state.key = word.key;
        state.layer = "tafsir";
        state.card = 0;
        renderReader(false);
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
  const spec = state.layer === "balagha" && BALAGHA[ayah.key];
  if (!spec) {
    ayah.text.split(" ").forEach((word, index) => {
      const span = document.createElement("span");
      span.dataset.wi = String(index);
      span.textContent = word;
      host.append(span, document.createTextNode(" "));
    });
    host.append(document.createTextNode("﴾"));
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
function fillExact(parent, text) {
  const ranges = isnadRanges(text);
  let cursor = 0;
  ranges.forEach(([start, end]) => {
    if (start > cursor) parent.append(document.createTextNode(text.slice(cursor, start)));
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
  if (cursor < text.length) parent.append(document.createTextNode(text.slice(cursor)));
}
function renderBalagha(host) {
  const legend = document.createElement("div");
  legend.className = "legend";
  for (const cat of CATEGORIES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = state.cats[cat.id] ? "chip on" : "chip";
    const swatch = document.createElement("i");
    swatch.style.background = cat.color;
    button.append(swatch, document.createTextNode(cat.name));
    button.addEventListener("click", () => {
      state.cats[cat.id] = !state.cats[cat.id];
      renderAyahText(byKey.get(state.key));
      renderStudy();
    });
    legend.append(button);
  }
  host.append(legend);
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
    host.append(box);
  }
}
function renderMutashabih(host, ayah) {
  const row = ayah.mutashabih;
  const pair = document.createElement("div");
  pair.className = "pair";
  const differ = new Set((row.differ || []).map(fold));
  for (const side of [{ text: ayah.text, label: "هذه الآية" }, { text: row.text, label: "الآية المشابهة" }]) {
    const col = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = side.label;
    const body = document.createElement("p");
    side.text.split(" ").forEach((word, index) => {
      const span = document.createElement("span");
      span.textContent = word;
      if (differ.has(fold(word))) span.className = "glow";
      body.append(span);
      if (index < side.text.split(" ").length - 1) body.append(document.createTextNode(" "));
    });
    col.append(title, body);
    pair.append(col);
  }
  host.append(pair);
  if (row.note) {
    const note = document.createElement("div");
    note.className = "plain";
    note.textContent = row.note;
    host.append(note);
  }
}
function renderPlain(host, text) {
  const box = document.createElement("div");
  box.className = "plain";
  box.textContent = text || "غير متوفر لهذه الآية.";
  host.append(box);
}
function renderCards(host, text) {
  const cards = segment(text);
  if (!cards.length) {
    renderPlain(host, text);
    return;
  }
  if (state.card >= cards.length) state.card = 0;
  const strip = document.createElement("div");
  strip.className = "strip";
  tally(cards).forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${ar(item.count)} ${item.word}`;
    button.className = cards[state.card].type === item.type ? "on" : "";
    button.addEventListener("click", () => {
      for (let step = 1; step <= cards.length; step += 1) {
        const index = (state.card + step) % cards.length;
        if (cards[index].type === item.type) {
          state.card = index;
          break;
        }
      }
      renderStudy();
    });
    strip.append(button);
  });
  host.append(strip);
  const card = cards[state.card];
  const box = document.createElement("article");
  box.className = "study-text";
  const title = document.createElement("h3");
  title.textContent = typeTitle(card.type);
  const sentences = splitSentences(card.text);
  const first = sentences[0] || card.text;
  const lead = document.createElement("p");
  lead.className = "lead";
  fillExact(lead, first);
  box.append(title, lead);
  const rest = card.text.slice(first.length);
  if (rest.trim()) {
    const more = document.createElement("div");
    more.className = "more";
    fillExact(more, rest);
    box.append(more);
  }
  host.append(box);
}
function renderStudy() {
  const host = document.getElementById("study");
  host.replaceChildren();
  const ayah = byKey.get(state.key);
  if (state.layer === "balagha" && BALAGHA[ayah.key]) {
    renderBalagha(host);
    return;
  }
  if (state.layer === "mutashabih" && ayah.mutashabih) {
    renderMutashabih(host, ayah);
    return;
  }
  if (state.layer === "asbab" && ayah.asbab) {
    renderPlain(host, ayah.asbab);
    return;
  }
  state.layer = "tafsir";
  const block = ayah.tafsirs.find((item) => item.id === state.scholar);
  const text = block?.text || "";
  if (!text) {
    renderPlain(host, "غير متوفر لهذه الآية.");
    return;
  }
  if (LONG.has(state.scholar) && text.length > 400) renderCards(host, text);
  else renderPlain(host, text);
}
function renderTabs() {
  const host = document.getElementById("tabs");
  host.replaceChildren();
  data.scholars.forEach((scholar) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = state.layer === "tafsir" && scholar.id === state.scholar ? "tab on" : "tab";
    button.textContent = scholar.name;
    button.addEventListener("click", () => {
      state.scholar = scholar.id;
      state.layer = "tafsir";
      state.card = 0;
      document.getElementById("layer-menu").hidden = true;
      renderAyahText(byKey.get(state.key));
      renderStudy();
      renderTabs();
      renderLayerButton();
    });
    host.append(button);
  });
}
function renderLayerButton() {
  const ayah = byKey.get(state.key);
  const layers = layersFor(ayah);
  const button = document.getElementById("layers-btn");
  const menu = document.getElementById("layer-menu");
  button.hidden = layers.length === 0;
  if (!layers.length) menu.hidden = true;
  menu.replaceChildren();
  layers.forEach((layer) => {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = layer.name;
    item.className = state.layer === layer.id ? "on" : "";
    item.addEventListener("click", () => {
      state.layer = layer.id;
      menu.hidden = true;
      renderAyahText(ayah);
      renderStudy();
      renderTabs();
      renderLayerButton();
    });
    menu.append(item);
  });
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
    state.layer = "tafsir";
    state.card = 0;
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
  state.layer = "tafsir";
  state.card = 0;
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
  state.layer = "tafsir";
  state.card = 0;
  renderReader(false);
  savePlace();
  await playCurrent();
});

document.getElementById("layers-btn").addEventListener("click", () => {
  const menu = document.getElementById("layer-menu");
  menu.hidden = !menu.hidden;
});

window.addEventListener("scroll", () => {
  const mushaf = document.getElementById("mushaf");
  if (!mushaf) return;
  if (window.innerWidth <= 860 && window.matchMedia("(orientation: portrait)").matches) {
    mushaf.classList.toggle("compact", window.scrollY > 30);
  } else mushaf.classList.remove("compact");
}, { passive: true });

setTimeout(() => document.getElementById("intro").classList.add("leave"), 1600);
