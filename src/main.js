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
const panel = document.getElementById("panel");
const panelTitle = document.getElementById("panel-title");
const panelMeta = document.getElementById("panel-meta");
const panelSvg = document.getElementById("panel-svg");
const playBtn = document.getElementById("play");
const finale = document.getElementById("finale");
const basmala = document.getElementById("basmala");
const logoHit = document.getElementById("logo-hit");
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
let gyroOn = false;
let introDone = false;
let introStarted = 0;
let finaleBusy = false;

function seriesOf(verse) {
  return verse.seriesId ? seriesById[verse.seriesId] : null;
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
  backBtn.hidden = false;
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

let audioCtx = null;
let audioStop = null;
function stopAudio() {
  if (audioStop) audioStop();
  audioStop = null;
  playBtn.classList.remove("is-on");
}
function audioGraph() {
  if (audioCtx) return audioCtx;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  audioCtx = new Ctx();
  const delay = audioCtx.createDelay(1);
  delay.delayTime.value = 0.17;
  const feedback = audioCtx.createGain();
  feedback.gain.value = 0.22;
  const wet = audioCtx.createGain();
  wet.gain.value = 0.18;
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wet);
  wet.connect(audioCtx.destination);
  const dry = audioCtx.createGain();
  dry.gain.value = 0.92;
  dry.connect(audioCtx.destination);
  audioCtx._bus = audioCtx.createGain();
  audioCtx._bus.connect(dry);
  audioCtx._bus.connect(delay);
  return audioCtx;
}
function playBuffer(buffer) {
  const ctx = audioGraph();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx._bus);
  source.start();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    source.onended = finish;
    audioStop = () => {
      try { source.stop(); } catch { /* already stopped */ }
      finish();
    };
  });
}
async function playRecitation(verse) {
  stopAudio();
  if (!verse.audio || !verse.audio.length) return;
  const ctx = audioGraph();
  if (ctx.state === "suspended") await ctx.resume();
  playBtn.classList.add("is-on");
  for (const url of verse.audio) {
    if (!playBtn.classList.contains("is-on")) return;
    try {
      const raw = await fetch(url).then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.arrayBuffer();
      });
      const buffer = await ctx.decodeAudioData(raw.slice(0));
      if (!playBtn.classList.contains("is-on")) return;
      await playBuffer(buffer);
    } catch {
      break;
    }
  }
  playBtn.classList.remove("is-on");
}

function closePanel() {
  panel.hidden = true;
  if (mode === "home") backBtn.hidden = true;
  document.body.classList.remove("has-panel");
}

function openPanel(series) {
  panelTitle.textContent = series.title;
  panelMeta.textContent = series.kind === "awham"
    ? `أوهام لغوية · سورة ${series.surahName}`
    : `سورة ${series.surahName}`;
  const members = series.entries.map((id) => universe.stars.find((star) => star.id === id)).filter(Boolean);
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  members.forEach((star) => {
    minX = Math.min(minX, star.home.x); maxX = Math.max(maxX, star.home.x);
    minY = Math.min(minY, star.home.y); maxY = Math.max(maxY, star.home.y);
  });
  const spanX = Math.max(0.001, maxX - minX);
  const spanY = Math.max(0.001, maxY - minY);
  panelSvg.replaceChildren();
  const ns = "http://www.w3.org/2000/svg";
  if (members.length > 1) {
    const line = document.createElementNS(ns, "polyline");
    line.setAttribute("points", members.map((star) => {
      const x = 24 + ((star.home.x - minX) / spanX) * 180;
      const y = 220 - ((star.home.y - minY) / spanY) * 180;
      return `${x},${y}`;
    }).join(" "));
    line.setAttribute("class", "diagram-line");
    panelSvg.append(line);
  }
  members.forEach((star) => {
    const x = members.length === 1 ? 114 : 24 + ((star.home.x - minX) / spanX) * 180;
    const y = members.length === 1 ? 120 : 220 - ((star.home.y - minY) / spanY) * 180;
    const node = document.createElementNS(ns, "circle");
    node.setAttribute("cx", x);
    node.setAttribute("cy", y);
    node.setAttribute("r", "9");
    node.setAttribute("class", "diagram-star");
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      closePanel();
      enterStar(star.id);
    });
    panelSvg.append(node);
  });
  panel.hidden = false;
  backBtn.hidden = false;
  document.body.classList.add("has-panel");
  mode = "home";
}

async function enterStar(id, { push = true } = {}) {
  const verse = byId[id];
  if (!verse || !introDone) return;
  const series = seriesOf(verse);
  const index = series ? Math.max(0, series.entries.indexOf(verse.id)) : 0;
  const star = universe.stars.find((item) => item.id === verse.id);
  if (!star) return;
  closePanel();
  hidePreview();
  stopAudio();
  logoHit.hidden = true;
  if (push) {
    const hash = series ? `#/series/${series.id}/${index}` : `#/verse/${verse.id}`;
    if (location.hash !== hash) history.pushState({ id: verse.id }, "", hash);
  }
  const arrived = await universe.flyTo(star.position);
  if (!arrived) return;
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
  await enterStar(series.entries[next], { push: false });
  history.replaceState({ id: series.entries[next] }, "", `#/series/${series.id}/${next}`);
}

function goHome({ pop = false } = {}) {
  stopAudio();
  reassemble();
  closePanel();
  verseLayer.hidden = true;
  backBtn.hidden = true;
  document.body.classList.remove("in-verse");
  finale.hidden = true;
  basmala.hidden = true;
  universe.snapHome();
  mode = "home";
  current = null;
  touchStar = null;
  if (introDone) logoHit.hidden = false;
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
  if (awhamLabel && universe.awhamCenter && mode === "home" && introDone) {
    const pos = universe.projectVec(universe.awhamCenter);
    const visible = pos && !pos.behind && pos.x > 0 && pos.x < window.innerWidth && pos.y > 0 && pos.y < window.innerHeight;
    awhamLabel.hidden = !visible;
    if (visible) {
      awhamLabel.style.left = `${pos.x}px`;
      awhamLabel.style.top = `${pos.y - 28}px`;
    }
  } else if (awhamLabel) awhamLabel.hidden = true;
}

function activateStar(star) {
  const series = seriesById[star.seriesId];
  if (series) openPanel(series);
  else enterStar(star.id);
}

canvas.addEventListener("pointermove", (event) => {
  if (!introDone || mode !== "home") return;
  if (drag && event.pointerType === "mouse") return;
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
let suppressClick = false;
const pointers = new Map();
canvas.addEventListener("pointerdown", (event) => {
  if (!introDone) {
    if (performance.now() - introStarted > 1200) skipIntro();
    return;
  }
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  drag = { x: event.clientX, y: event.clientY, moved: false, pointer: event.pointerType, pinch: 0 };
});
window.addEventListener("pointermove", (event) => {
  if (!pointers.has(event.pointerId)) return;
  const prev = pointers.get(event.pointerId);
  const dx = event.clientX - prev.x;
  const dy = event.clientY - prev.y;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 2) {
    const pts = [...pointers.values()];
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (drag && drag.pinch) universe.zoomBy(dist / drag.pinch);
    if (drag) drag.pinch = dist;
    drag.moved = true;
    return;
  }
  if (!drag) return;
  if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 6) drag.moved = true;
  if (mode === "home") universe.drag(dx, dy);
});
window.addEventListener("pointerup", async (event) => {
  pointers.delete(event.pointerId);
  if (!drag) return;
  const info = drag;
  if (pointers.size === 0) drag = null;
  if (info.moved && info.pointer === "mouse") suppressClick = true;
  if (!info.moved && info.pointer !== "mouse") {
    const star = universe.pickAt(event.clientX, event.clientY);
    if (!star) {
      hidePreview();
      touchStar = null;
      if (mode !== "home" || !panel.hidden) goHome();
      return;
    }
    if (touchStar !== star.id) {
      touchStar = star.id;
      const at = universe.project(star.id);
      if (at) showPreview(star, at.x, at.y);
      return;
    }
    touchStar = null;
    activateStar(star);
    return;
  }
  if (info.moved && info.pointer !== "mouse" && mode === "series") {
    const dy = event.clientY - info.y;
    if (Math.abs(dy) > 56) stepSeries(dy > 0 ? -1 : 1);
  }
});

canvas.addEventListener("click", (event) => {
  if (suppressClick) { suppressClick = false; return; }
  if (!introDone) return;
  if (event.pointerType && event.pointerType !== "mouse") return;
  const star = universe.pickAt(event.clientX, event.clientY);
  if (star && mode === "home") {
    activateStar(star);
    return;
  }
  if (!star && (mode !== "home" || !panel.hidden)) goHome();
});

window.addEventListener("wheel", (event) => {
  if (!introDone) return;
  if (event.shiftKey && mode === "series") {
    event.preventDefault();
    if (wheelLock) return;
    wheelLock = true;
    stepSeries(event.deltaY > 0 ? 1 : -1).finally(() => {
      setTimeout(() => { wheelLock = false; }, 500);
    });
    return;
  }
  if (mode === "home" || mode === "verse" || mode === "series") {
    universe.zoomBy(event.deltaY > 0 ? 1.06 : 0.94);
  }
}, { passive: false });
let wheelLock = false;

backBtn.addEventListener("click", (event) => {
  event.stopPropagation();
  goHome();
});
playBtn.addEventListener("click", (event) => {
  event.stopPropagation();
  if (!current) return;
  if (playBtn.classList.contains("is-on")) stopAudio();
  else playRecitation(current);
});
logoHit.addEventListener("click", async (event) => {
  event.stopPropagation();
  if (!introDone || mode !== "home" || finaleBusy) return;
  finaleBusy = true;
  closePanel();
  hidePreview();
  logoHit.hidden = true;
  const swallowed = await universe.blackHole();
  if (!swallowed) { finaleBusy = false; logoHit.hidden = false; return; }
  finale.hidden = false;
  await new Promise((resolve) => setTimeout(resolve, reduced ? 400 : 2200));
  finale.hidden = true;
  document.body.classList.add("blackout");
  await new Promise((resolve) => setTimeout(resolve, reduced ? 200 : 700));
  document.body.classList.remove("blackout");
  introStarted = performance.now();
  introDone = false;
  await universe.runRebirth();
  introDone = true;
  finaleBusy = false;
  logoHit.hidden = false;
});

function skipIntro() {
  if (introDone || performance.now() - introStarted < 1200) return;
  basmala.hidden = true;
  finale.hidden = true;
  universe.snapHome();
  introDone = true;
  logoHit.hidden = false;
}
window.addEventListener("pointerdown", skipIntro);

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
      return;
    }
    if (mode !== "home" || !panel.hidden || shattered) goHome();
  }
});

searchInput.addEventListener("input", () => {});
searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = fold(searchInput.value);
  const hit = data.verses.find((verse) => verse.search.includes(query));
  if (!hit) return;
  searchForm.hidden = true;
  if (mode !== "home") goHome({ pop: true });
  const series = seriesOf(hit);
  if (series) openPanel(series);
  else enterStar(hit.id);
});

window.addEventListener("popstate", () => {
  const id = parseHash();
  if (!id) {
    goHome({ pop: true });
    return;
  }
  if (current && current.id === id) return;
  enterStar(id, { push: false });
});

function enableGyro(event) {
  if (!gyroOn || !introDone) return;
  universe.setGyro(event.gamma || 0, event.beta || 0);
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

universe.setBasmala((visible) => { basmala.hidden = !visible; });
logo.addEventListener("load", async () => {
  universe.setLogo(logo);
  logo.style.opacity = "0";
  introStarted = performance.now();
  await universe.runRebirth();
  introDone = true;
  logoHit.hidden = false;
  const id = parseHash();
  if (id) await enterStar(id, { push: false });
});
logo.src = `${BASE}/assets/logo-transparent.png`;

window.__tafsir = { data, enterStar, byId, goHome, openPanel: (id) => openPanel(seriesById[id]) };
