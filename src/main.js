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
const finaleB = document.getElementById("finale-b");
const basmala = document.getElementById("basmala");
const enterBtn = document.getElementById("enter");
const searchToggle = document.getElementById("search-toggle");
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
let introToken = 0;
let introRunning = false;
let finaleBusy = false;
let autoPlay = true;
let flight = 0;
let filtering = false;
const visited = new Set();
const BASMALA_URL = "https://everyayah.com/data/Abdurrahmaan_As-Sudais_192kbps/001001.mp3";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  playBtn.hidden = true;
  playBtn.classList.remove("is-on");
  document.body.classList.add("in-verse");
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
    const finish = (natural) => {
      if (settled) return;
      settled = true;
      resolve(natural);
    };
    source.onended = () => finish(true);
    audioStop = () => {
      try { source.stop(); } catch { /* already stopped */ }
      finish(false);
    };
  });
}
let highlightRaf = 0;
let playGen = 0;
function clearSpoken() {
  if (highlightRaf) cancelAnimationFrame(highlightRaf);
  highlightRaf = 0;
  quranEl.querySelectorAll(".word.spoken").forEach((el) => el.classList.remove("spoken"));
}
function followWords(buffer, segments, buttons) {
  clearSpoken();
  if (!buttons.length || !buffer) return;
  const duration = buffer.duration * 1000;
  let spans;
  if (segments && segments.length === buttons.length) {
    const end = segments[segments.length - 1][1] || duration;
    const scale = end > 30 ? duration / end : 1;
    spans = segments.map(([start, stop]) => [start * scale, stop * scale]);
  } else {
    const weights = buttons.map((button) => Math.max(1, fold(button.textContent).length));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let cursor = 0;
    spans = weights.map((weight) => {
      const start = (cursor / total) * duration;
      cursor += weight;
      return [start, (cursor / total) * duration];
    });
  }
  const t0 = audioCtx.currentTime;
  const tick = () => {
    const ms = (audioCtx.currentTime - t0) * 1000;
    let active = -1;
    for (let i = 0; i < spans.length; i += 1) {
      if (ms >= spans[i][0] && ms <= spans[i][1]) active = i;
    }
    buttons.forEach((button, index) => button.classList.toggle("spoken", index === active));
    if (ms < duration + 40) highlightRaf = requestAnimationFrame(tick);
  };
  highlightRaf = requestAnimationFrame(tick);
}
async function playRecitation(verse) {
  const gen = ++playGen;
  stopAudio();
  clearSpoken();
  if (!verse.audio || !verse.audio.length) return false;
  const ctx = audioGraph();
  if (ctx.state === "suspended") {
    try { await ctx.resume(); } catch { return false; }
  }
  if (gen !== playGen) return false;
  playBtn.hidden = false;
  playBtn.classList.add("is-on");
  playBtn.textContent = "إيقاف";
  const buttons = [...quranEl.querySelectorAll(".word")];
  let offset = 0;
  for (let i = 0; i < verse.audio.length; i += 1) {
    if (gen !== playGen) return false;
    const count = (verse.wordCounts && verse.wordCounts[i]) || (verse.audio.length === 1 ? buttons.length : 0);
    const slice = buttons.slice(offset, offset + count);
    offset += count;
    try {
      const raw = await fetch(verse.audio[i]).then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.arrayBuffer();
      });
      if (gen !== playGen) return false;
      const buffer = await ctx.decodeAudioData(raw.slice(0));
      if (gen !== playGen) return false;
      const pending = playBuffer(buffer);
      followWords(buffer, verse.timings && verse.timings[i], slice);
      const natural = await pending;
      clearSpoken();
      if (!natural || gen !== playGen) {
        playBtn.classList.remove("is-on");
        return false;
      }
    } catch {
      clearSpoken();
      playBtn.classList.remove("is-on");
      return false;
    }
  }
  playBtn.classList.remove("is-on");
  playBtn.hidden = !autoPlay ? false : true;
  if (!autoPlay) playBtn.textContent = "متابعة";
  return true;
}
async function playUrl(url) {
  const ctx = audioGraph();
  if (ctx.state === "suspended") await ctx.resume();
  const raw = await fetch(url).then((res) => {
    if (!res.ok) throw new Error(String(res.status));
    return res.arrayBuffer();
  });
  const buffer = await ctx.decodeAudioData(raw.slice(0));
  return playBuffer(buffer);
}

function closePanel() {
  panel.hidden = true;
  if (mode === "home") backBtn.hidden = true;
  document.body.classList.remove("has-panel");
}

function openPanel(series, activeId) {
  panelTitle.textContent = series.title;
  panelMeta.textContent = series.kind === "awham"
    ? `أوهام لغوية · سورة ${series.surahName}`
    : `سورة ${series.surahName}`;
  const members = series.entries.map((id) => universe.stars.find((star) => star.id === id)).filter(Boolean);
  const at = (index) => {
    if (members.length === 1) return [114, 120];
    const u = index / (members.length - 1);
    return [28 + u * 172, 188 - Math.sin(u * Math.PI) * 96];
  };
  panelSvg.replaceChildren();
  const ns = "http://www.w3.org/2000/svg";
  if (members.length > 1) {
    const line = document.createElementNS(ns, "polyline");
    line.setAttribute("points", members.map((star, index) => at(index).join(",")).join(" "));
    line.setAttribute("class", "diagram-line");
    panelSvg.append(line);
  }
  members.forEach((star, index) => {
    const [x, y] = at(index);
    const node = document.createElementNS(ns, "circle");
    node.setAttribute("cx", x);
    node.setAttribute("cy", y);
    node.setAttribute("r", "9");
    node.setAttribute("class", star.id === activeId ? "diagram-star is-active" : "diagram-star");
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      enterStar(star.id);
    });
    panelSvg.append(node);
  });
  panel.hidden = false;
  backBtn.hidden = false;
  document.body.classList.add("has-panel");
}

function paintStars() {
  const query = fold(searchInput.value);
  filtering = Boolean(query);
  const focus = filtering
    ? new Set(data.verses.filter((verse) => verse.search.includes(query)).map((verse) => verse.id))
    : null;
  universe.paint({ visited, focus });
}

async function reciteAndContinue(verse, series, index, flightId) {
  if (!autoPlay) {
    playBtn.hidden = false;
    playBtn.classList.remove("is-on");
    playBtn.textContent = "متابعة";
    return;
  }
  const finished = await playRecitation(verse);
  if (flightId !== flight || !finished || !autoPlay) return;
  if (series && index + 1 < series.entries.length) {
    await enterStar(series.entries[index + 1], { push: false });
  }
}

async function enterStar(id, { push = true } = {}) {
  const verse = byId[id];
  if (!verse || !introDone || finaleBusy) return;
  const mine = ++flight;
  const series = seriesOf(verse);
  const index = series ? Math.max(0, series.entries.indexOf(verse.id)) : 0;
  const star = universe.stars.find((item) => item.id === verse.id);
  if (!star) return;
  hidePreview();
  playGen += 1;
  stopAudio();
  clearSpoken();
  logoHit.hidden = true;
  const hash = series ? `#/series/${series.id}/${index}` : `#/verse/${verse.id}`;
  if (push) {
    if (location.hash !== hash) history.pushState({ id: verse.id }, "", hash);
  } else if (location.hash !== hash) history.replaceState({ id: verse.id }, "", hash);
  const arrived = await universe.flyTo(star.position);
  if (!arrived || mine !== flight) return;
  showVerse(verse, series, index);
  visited.add(verse.id);
  paintStars();
  universe.hideLogo();
  if (series) openPanel(series, verse.id);
  else closePanel();
  seriesIndex = index;
  mode = series ? "series" : "verse";
  await reciteAndContinue(verse, series, index, mine);
}

async function stepSeries(delta) {
  if (mode !== "series" || !current) return;
  const series = seriesOf(current);
  if (!series || series.entries.length < 2) return;
  const next = seriesIndex + delta;
  if (next < 0 || next >= series.entries.length) return;
  await enterStar(series.entries[next], { push: false });
}

function goHome({ pop = false } = {}) {
  flight += 1;
  playGen += 1;
  autoPlay = true;
  stopAudio();
  clearSpoken();
  reassemble();
  closePanel();
  verseLayer.hidden = true;
  backBtn.hidden = true;
  playBtn.hidden = true;
  document.body.classList.remove("in-verse");
  finale.hidden = true;
  basmala.hidden = true;
  universe.snapHome();
  paintStars();
  mode = "home";
  current = null;
  touchStar = null;
  if (introDone) {
    logoHit.hidden = false;
    searchToggle.hidden = false;
  }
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
  if (filtering) {
    enterStar(star.id);
    return;
  }
  const series = seriesById[star.seriesId];
  if (series) openPanel(series, null);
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
  if (finaleBusy) return;
  if (!introDone) {
    if (introRunning && performance.now() - introStarted > 1200) skipIntro(event);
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
  if (!introDone || finaleBusy) return;
  if (event.pointerType && event.pointerType !== "mouse") return;
  const star = universe.pickAt(event.clientX, event.clientY);
  if (star && mode === "home") {
    activateStar(star);
    return;
  }
  if (!star && (mode !== "home" || !panel.hidden)) goHome();
});

window.addEventListener("wheel", (event) => {
  if (!introDone || finaleBusy) return;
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
playBtn.addEventListener("click", async (event) => {
  event.stopPropagation();
  if (!current) return;
  if (playBtn.classList.contains("is-on")) {
    autoPlay = false;
    playGen += 1;
    stopAudio();
    clearSpoken();
    playBtn.classList.remove("is-on");
    playBtn.textContent = "متابعة";
    return;
  }
  autoPlay = true;
  await reciteAndContinue(current, seriesOf(current), seriesIndex, flight);
});
logoHit.addEventListener("click", async (event) => {
  event.stopPropagation();
  if (!introDone || mode !== "home" || finaleBusy) return;
  finaleBusy = true;
  flight += 1;
  playGen += 1;
  stopAudio();
  closePanel();
  hidePreview();
  logoHit.hidden = true;
  searchToggle.hidden = true;
  searchForm.hidden = true;
  const swallowed = await universe.blackHole();
  if (!swallowed) {
    finaleBusy = false;
    logoHit.hidden = false;
    searchToggle.hidden = false;
    return;
  }
  await universe.formLine("صدق الله العظيم", 0.42);
  universe.hideScript();
  finaleB.hidden = true;
  finale.hidden = false;
  await wait(reduced ? 280 : 850);
  finaleB.hidden = false;
  await wait(reduced ? 280 : 1200);
  finale.hidden = true;
  finaleB.hidden = true;
  await universe.shatterLines(["صدق الله العظيم", "جزاك الله خيراً"]);
  finaleBusy = false;
  await runIntro();
});

async function runIntro() {
  const token = ++introToken;
  introDone = false;
  introRunning = true;
  introStarted = performance.now();
  logoHit.hidden = true;
  searchToggle.hidden = true;
  basmala.hidden = true;
  finale.hidden = true;
  finaleB.hidden = true;
  logo.style.opacity = "0";
  universe.prepareIntro();
  const sky = await universe.revealSky();
  if (!sky || token !== introToken) { introRunning = false; return; }
  basmala.hidden = false;
  try { await playUrl(BASMALA_URL); } catch { await wait(reduced ? 250 : 1400); }
  if (token !== introToken) { introRunning = false; return; }
  basmala.hidden = true;
  logo.style.opacity = "1";
  await wait(reduced ? 200 : 820);
  if (token !== introToken) { introRunning = false; return; }
  const settled = universe.showStarLogo();
  logo.style.opacity = "0";
  await settled;
  if (token !== introToken) { introRunning = false; return; }
  introDone = true;
  introRunning = false;
  logoHit.hidden = false;
  searchToggle.hidden = false;
  paintStars();
}

function skipIntro(event) {
  if (!introRunning || introDone) return;
  if (event && event.target && event.target.closest && event.target.closest("#enter, #back, #play, #search, #search-toggle, #panel, #logo-hit, #gyro")) return;
  if (performance.now() - introStarted < 1200) return;
  introToken += 1;
  playGen += 1;
  stopAudio();
  clearSpoken();
  basmala.hidden = true;
  finale.hidden = true;
  logo.style.opacity = "0";
  universe.snapHome();
  introDone = true;
  introRunning = false;
  logoHit.hidden = false;
  searchToggle.hidden = false;
  paintStars();
}
window.addEventListener("pointerdown", skipIntro);

window.addEventListener("keydown", (event) => {
  if (event.key === "/" && document.activeElement !== searchInput) {
    if (!introDone) return;
    event.preventDefault();
    searchForm.hidden = false;
    searchInput.focus();
    return;
  }
  if (event.key === "Escape") {
    if (!searchForm.hidden) {
      searchForm.hidden = true;
      searchInput.value = "";
      paintStars();
      return;
    }
    if (mode !== "home" || !panel.hidden || shattered) goHome();
  }
});

searchToggle.addEventListener("click", (event) => {
  event.stopPropagation();
  if (!searchForm.hidden) {
    searchForm.hidden = true;
    searchInput.value = "";
    paintStars();
    return;
  }
  searchForm.hidden = false;
  searchInput.focus();
});
searchInput.addEventListener("input", () => paintStars());
searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  paintStars();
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

enterBtn.addEventListener("click", async () => {
  enterBtn.hidden = true;
  const ctx = audioGraph();
  try { await ctx.resume(); } catch { /* play still attempts */ }
  await runIntro();
  const id = parseHash();
  if (id && introDone) await enterStar(id, { push: false });
});
logo.addEventListener("load", () => {
  universe.setLogo(logo);
  logo.style.opacity = "0";
  universe.prepareIntro();
  enterBtn.hidden = false;
});
logo.src = `${BASE}/assets/logo-transparent.png`;

window.__tafsir = { data, enterStar, byId, goHome, openPanel: (id) => openPanel(seriesById[id]) };
