import { createUniverse } from "./space.js";

const BASE = "/tafsir";
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const mobile = window.matchMedia("(max-width: 800px)").matches || navigator.maxTouchPoints > 0;
const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.35 : 1.6);

const canvas = document.getElementById("space");
const logo = document.getElementById("logo");
const preview = document.getElementById("preview");
const previewVerse = document.getElementById("pv-verse");
const previewMeta = document.getElementById("pv-meta");
const verseLayer = document.getElementById("verse");
const tiltEl = document.getElementById("tilt");
const backBtn = document.getElementById("back");
const metaEl = document.getElementById("meta");
const eyebrow = document.getElementById("eyebrow");
const quranEl = document.getElementById("quran");
const meaningEl = document.getElementById("meaning");
const tafsirEl = document.getElementById("tafsir");
const hintEl = document.getElementById("hint");
const searchForm = document.getElementById("search");
const searchInput = document.getElementById("q");
const awhamLabel = document.getElementById("awham");
const gyroBtn = document.getElementById("gyro");
const fx = document.getElementById("fx");
const fxCtx = fx.getContext("2d");

const AR = "٠١٢٣٤٥٦٧٨٩";
const arNum = (value) => String(value).replace(/\d/g, (d) => AR[d]);
const ayahLabel = (ayah) => {
  const text = String(ayah);
  return text.includes("-") ? `الآيات ${text.split("-").map(arNum).join("–")}` : `الآية ${arNum(text)}`;
};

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

const data = await fetch(`${BASE}/assets/data.json`).then((res) => res.json());
const byId = Object.fromEntries(data.verses.map((verse) => [verse.id, verse]));
const seriesById = Object.fromEntries(data.series.map((series) => [series.id, series]));
data.byId = byId;

const universe = createUniverse(canvas, data, { reduced, mobile, dpr });
let mode = "home";
let current = null;
let seriesIndex = 0;
let hovered = null;
let touchStar = null;
let shattered = null;
const particles = [];
let lookX = 0;
let lookY = 0;
let gyroOn = false;

function seriesOf(verse) {
  return verse.seriesId ? seriesById[verse.seriesId] : null;
}

function sceneFor(verse) {
  return data.scenes[verse.id] || (verse.seriesId && data.scenes[verse.seriesId]) || null;
}

function meaningFor(verse, token) {
  const map = data.meanings[verse.id] || {};
  if (map[token]) return map[token];
  const folded = fold(token);
  for (const [key, value] of Object.entries(map)) {
    if (fold(key) === folded) return value;
  }
  return "(تفسير الكلمة)";
}

function resizeFx() {
  fx.width = window.innerWidth;
  fx.height = window.innerHeight;
}

function showPreview(star, x, y) {
  const verse = byId[star.id];
  previewVerse.textContent = `﴿ ${verse.text} ﴾`;
  previewMeta.textContent = `سورة ${verse.surahName} · ${verse.ayahLabel}`;
  preview.hidden = false;
  const left = Math.min(window.innerWidth - 40, Math.max(40, x));
  const top = Math.max(70, y);
  preview.style.left = `${left}px`;
  preview.style.top = `${top}px`;
}

function hidePreview() {
  preview.hidden = true;
  hovered = null;
}

function renderWords(verse) {
  quranEl.replaceChildren();
  const open = document.createElement("span");
  open.className = "orn";
  open.setAttribute("aria-hidden", "true");
  open.textContent = "﴿ ";
  quranEl.append(open);
  verse.tokens.forEach((token) => {
    if (token.space) {
      quranEl.append(document.createTextNode(token.text));
      return;
    }
    if (!token.word) {
      const span = document.createElement("span");
      span.textContent = token.text;
      quranEl.append(span);
      return;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "word";
    button.textContent = token.text;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      onWord(verse, token.text, button);
    });
    quranEl.append(button);
  });
  const close = document.createElement("span");
  close.className = "orn";
  close.setAttribute("aria-hidden", "true");
  close.textContent = " ﴾";
  quranEl.append(close);
}

function renderTafsir(verse) {
  tafsirEl.replaceChildren();
  if (!verse.tafsir) {
    tafsirEl.hidden = true;
    return;
  }
  tafsirEl.hidden = false;
  tafsirEl.lang = verse.lang === "ur" ? "ur" : "ar";
  verse.tafsir.split(/\n{2,}/).forEach((block) => {
    const p = document.createElement("p");
    p.textContent = block.trim();
    tafsirEl.append(p);
  });
}

function showVerse(verse, series, index) {
  current = verse;
  shattered = null;
  particles.length = 0;
  eyebrow.hidden = !(series && series.kind === "awham");
  eyebrow.textContent = "أوهام لغوية";
  const count = series && series.entries.length > 1 ? ` · ${arNum(index + 1)} من ${arNum(series.entries.length)}` : "";
  metaEl.textContent = `سورة ${verse.surahName} · ${verse.ayahLabel}${count}`;
  renderWords(verse);
  meaningEl.hidden = true;
  renderTafsir(verse);
  hintEl.textContent = series && series.entries.length > 1 ? "مرّر للنزول على خط الكوكبة" : "";
  verseLayer.hidden = false;
  document.body.classList.add("in-verse");
  searchForm.hidden = true;
  hidePreview();
}

let painting = false;
function paintLoop() {
  fxCtx.clearRect(0, 0, fx.width, fx.height);
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.life -= reduced ? 0.2 : 0.018;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    fxCtx.fillStyle = `rgba(252,244,223,${p.life})`;
    fxCtx.beginPath();
    fxCtx.arc(p.x, p.y, 1.7, 0, Math.PI * 2);
    fxCtx.fill();
  }
  if (particles.length) requestAnimationFrame(paintLoop);
  else painting = false;
}
function burstFrom(rect) {
  const n = reduced ? 4 : 14;
  for (let i = 0; i < n; i += 1) {
    const ang = Math.random() * Math.PI * 2;
    const speed = 1.2 + Math.random() * 3.2;
    particles.push({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      life: 1
    });
  }
  if (!painting) {
    painting = true;
    requestAnimationFrame(paintLoop);
  }
}

function onWord(verse, token, button) {
  if (shattered === token) {
    reassemble();
    return;
  }
  reassemble();
  shattered = token;
  quranEl.querySelectorAll(".word").forEach((el) => {
    if (el === button) {
      el.classList.add("grow");
      return;
    }
    burstFrom(el.getBoundingClientRect());
    el.classList.add("gone");
  });
  meaningEl.hidden = false;
  meaningEl.textContent = meaningFor(verse, token);
}

function reassemble() {
  shattered = null;
  particles.length = 0;
  quranEl.querySelectorAll(".word").forEach((el) => el.classList.remove("grow", "gone"));
  meaningEl.hidden = true;
}

async function enterStar(id, { push = true } = {}) {
  const verse = byId[id];
  if (!verse) return;
  const series = seriesOf(verse);
  const index = series ? Math.max(0, series.entries.indexOf(verse.id)) : 0;
  const star = universe.stars.find((item) => item.id === verse.id);
  if (!star) return;
  if (push) {
    const hash = series ? `#/series/${series.id}/${index}` : `#/verse/${verse.id}`;
    if (location.hash !== hash) history.pushState({ id: verse.id }, "", hash);
  }
  await universe.openAt(star.position);
  if (series) universe.highlightSeries(series.id, index);
  await universe.showScene(sceneFor(verse));
  showVerse(verse, series, index);
  seriesIndex = index;
  mode = series ? "series" : "verse";
}

async function stepSeries(delta) {
  if (mode !== "series" || !current) return;
  const series = seriesOf(current);
  if (!series || series.entries.length < 2) return;
  const next = seriesIndex + delta;
  if (next < 0 || next >= series.entries.length) return;
  seriesIndex = next;
  const verse = byId[series.entries[next]];
  const star = universe.stars.find((item) => item.id === verse.id);
  reassemble();
  await universe.glideTo(star.position);
  universe.highlightSeries(series.id, seriesIndex);
  await universe.showScene(sceneFor(verse));
  showVerse(verse, series, seriesIndex);
  history.replaceState({ id: verse.id }, "", `#/series/${series.id}/${seriesIndex}`);
}

async function goHome({ pop = false } = {}) {
  if (mode === "home") return;
  reassemble();
  verseLayer.hidden = true;
  document.body.classList.remove("in-verse");
  mode = "home";
  current = null;
  await universe.returnHome();
  if (!pop && location.hash) history.pushState({}, "", `${BASE}/`);
}

function parseHash() {
  const hash = decodeURIComponent(location.hash);
  const series = hash.match(/^#\/series\/([^/]+)(?:\/(\d+))?/);
  if (series) {
    const item = seriesById[series[1]];
    if (!item) return null;
    const index = Math.min(item.entries.length - 1, Math.max(0, Number(series[2] || 0)));
    return item.entries[index];
  }
  const verse = hash.match(/^#\/verse\/([^/]+)/);
  return verse ? verse[1] : null;
}

function applyLook() {
  universe.setLook(lookX, lookY);
  if (mode !== "home") {
    const tiltNow = universe.tilt();
    tiltEl.style.transform = `rotateY(${tiltNow.y * -8}deg) rotateX(${tiltNow.x * 6}deg)`;
  } else {
    tiltEl.style.transform = "none";
  }
  if (awhamLabel && universe.awhamCenter) {
    const pos = universe.projectVec(universe.awhamCenter);
    const visible = mode === "home" && pos && !pos.behind && pos.x > 0 && pos.x < window.innerWidth && pos.y > 0 && pos.y < window.innerHeight;
    awhamLabel.hidden = !visible;
    if (visible) {
      awhamLabel.style.left = `${pos.x}px`;
      awhamLabel.style.top = `${pos.y - 36}px`;
    }
  }
}

canvas.addEventListener("pointermove", (event) => {
  if (event.pointerType !== "mouse") return;
  lookX = (event.clientX / window.innerWidth) * 2 - 1;
  lookY = (event.clientY / window.innerHeight) * 2 - 1;
  if (mode !== "home") return;
  const star = universe.pickAt(event.clientX, event.clientY);
  if (!star) {
    hidePreview();
    canvas.style.cursor = "default";
    return;
  }
  hovered = star;
  canvas.style.cursor = "pointer";
  const at = universe.project(star.id);
  if (at) showPreview(star, at.x, at.y);
});

let drag = null;
canvas.addEventListener("pointerdown", (event) => {
  drag = { x: event.clientX, y: event.clientY, lx: lookX, ly: lookY, moved: false, pointer: event.pointerType };
});
window.addEventListener("pointermove", (event) => {
  if (!drag || drag.pointer === "mouse") return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (Math.hypot(dx, dy) > 8) drag.moved = true;
  if (mode === "series" && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 28) return;
  lookX = Math.max(-1, Math.min(1, drag.lx + dx / 180));
  lookY = Math.max(-1, Math.min(1, drag.ly + dy / 220));
});
window.addEventListener("pointerup", async (event) => {
  if (!drag) return;
  const info = drag;
  drag = null;
  if (info.pointer === "mouse") return;
  if (info.moved) {
    if (mode === "series" && Math.abs(event.clientY - info.y) > 48 && Math.abs(event.clientY - info.y) > Math.abs(event.clientX - info.x)) {
      await stepSeries(event.clientY - info.y > 0 ? -1 : 1);
    }
    return;
  }
  const star = universe.pickAt(event.clientX, event.clientY);
  if (!star) {
    hidePreview();
    touchStar = null;
    return;
  }
  if (touchStar !== star.id) {
    touchStar = star.id;
    const at = universe.project(star.id);
    if (at) showPreview(star, at.x, at.y);
    return;
  }
  touchStar = null;
  await enterStar(star.id);
});

canvas.addEventListener("click", async (event) => {
  if (event.pointerType && event.pointerType !== "mouse") return;
  if (mode !== "home") return;
  const star = universe.pickAt(event.clientX, event.clientY);
  if (star) await enterStar(star.id);
});

window.addEventListener("wheel", (event) => {
  if (mode !== "series") return;
  event.preventDefault();
  if (wheelLock) return;
  wheelLock = true;
  stepSeries(event.deltaY > 0 ? 1 : -1).finally(() => {
    setTimeout(() => { wheelLock = false; }, 450);
  });
}, { passive: false });
let wheelLock = false;

backBtn.addEventListener("click", () => {
  if (shattered) {
    reassemble();
    return;
  }
  history.back();
});

window.addEventListener("keydown", (event) => {
  if (event.key === "/" && document.activeElement !== searchInput) {
    event.preventDefault();
    searchForm.hidden = false;
    searchInput.focus();
    return;
  }
  if (event.key === "Escape") {
    if (!searchForm.hidden) {
      searchForm.hidden = true;
      universe.setSearch(null);
      return;
    }
    if (shattered) {
      reassemble();
      return;
    }
    if (mode !== "home") history.back();
  }
});

searchInput.addEventListener("input", () => {
  const query = fold(searchInput.value);
  if (!query) {
    universe.setSearch(null);
    return;
  }
  const hits = data.verses.filter((verse) => verse.search.includes(query)).map((verse) => verse.id);
  universe.setSearch(hits);
});

searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = fold(searchInput.value);
  const hit = data.verses.find((verse) => verse.search.includes(query));
  if (!hit) return;
  searchForm.hidden = true;
  universe.setSearch(null);
  if (mode !== "home") await goHome({ pop: true });
  await enterStar(hit.id);
});

window.addEventListener("popstate", async () => {
  const id = parseHash();
  if (!id) {
    if (mode !== "home") await goHome({ pop: true });
    return;
  }
  if (current && current.id === id) return;
  if (mode !== "home") await goHome({ pop: true });
  await enterStar(id, { push: false });
});

function enableGyro(event) {
  if (!gyroOn) return;
  const gamma = event.gamma || 0;
  const beta = event.beta || 0;
  lookX = Math.max(-1, Math.min(1, gamma / 35));
  lookY = Math.max(-1, Math.min(1, (beta - 40) / 35));
}

gyroBtn.addEventListener("click", async () => {
  const request = DeviceOrientationEvent && DeviceOrientationEvent.requestPermission;
  if (typeof request === "function") {
    const result = await DeviceOrientationEvent.requestPermission();
    if (result !== "granted") return;
  }
  gyroOn = true;
  window.addEventListener("deviceorientation", enableGyro);
  gyroBtn.hidden = true;
});

if (mobile && DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function") {
  gyroBtn.hidden = false;
} else if (mobile) {
  gyroOn = true;
  window.addEventListener("deviceorientation", enableGyro);
}

window.addEventListener("resize", () => {
  resizeFx();
  universe.resize();
});
resizeFx();

function frame() {
  applyLook();
  requestAnimationFrame(frame);
}
frame();

logo.addEventListener("load", async () => {
  universe.setLogo(logo);
  if (!reduced) {
    logo.style.opacity = "1";
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  logo.style.opacity = "0";
  await universe.intro();
  const id = parseHash();
  if (id) await enterStar(id, { push: false });
});
logo.src = `${BASE}/assets/logo-transparent.png`;

window.__tafsir = { data, enterStar, byId };
