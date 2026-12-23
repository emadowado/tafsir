import { h, toAr, setLastVerdict, reduced } from "./util.js";
import { loadQuran, Q, text as ayahText, count, name as surahName, refRange, refLabel, audioUrl } from "./data.js";
import { spread, tafsirTabs, verseBlock } from "./ui.js";
import { identifyShazam } from "./tafsir-ai-client.js";
import { getTafsir, makeExcerpt } from "./tafsir.js";
import { ALLOWED, normalise } from "../../scripts/new-common.mjs";

export const MAX_MS = 30000;
export const READY_MS = 6000;
const MAX_UPLOAD = Math.round(2.5 * 1024 * 1024);
const MIMES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"];
const ACCEPT = ".mp3,.m4a,.wav,.ogg,.webm,audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm";
const MIC_DENIED = "لم نتمكن من استخدام الميكروفون. فعّل الإذن من إعدادات المتصفح، أو ارفع مقطعًا صوتيًا، أو اكتب كلمتين سمعتهما.";
const HEALTH_URL = "https://tafsir-reciter-id.onrender.com/health";
const AUDIO_BITS = 64000;

export function pickMime() {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
  return MIMES.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || "");
      resolve(raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw);
    };
    reader.onerror = () => reject(reader.error || new Error("read"));
    reader.readAsDataURL(blob);
  });
}

function tokensOf(input) {
  return normalise(input).split(" ").filter((w) => w.length > 0);
}

function collectHits(L, tokens, consecutive) {
  const hits = [];
  const n = tokens.length;
  if (n < 2) return hits;
  const last = L.norm.length - (consecutive ? n : 1);
  for (let g = 0; g <= last; g += 1) {
    if (consecutive) {
      let ok = true;
      for (let i = 0; i < n; i += 1) {
        if (L.surahOfWord[g] !== L.surahOfWord[g + i] || L.norm[g + i] !== tokens[i]) { ok = false; break; }
      }
      if (!ok) continue;
      const vi0 = L.verseOf[g];
      const vi1 = L.verseOf[g + n - 1];
      hits.push({ s: L.vS[vi0], a: L.vA[vi0], endAyah: L.vA[vi1], g, cover: n });
    } else {
      const vi = L.verseOf[g];
      const from = L.vStart[vi];
      const to = L.vStart[vi + 1];
      let at = from;
      let cover = 0;
      for (const tok of tokens) {
        let found = -1;
        for (let k = at; k < to; k += 1) if (L.norm[k] === tok) { found = k; break; }
        if (found < 0) break;
        cover += 1;
        at = found + 1;
      }
      if (cover === n) hits.push({ s: L.vS[vi], a: L.vA[vi], endAyah: L.vA[vi], g, cover });
      g = to - 1;
    }
  }
  return hits;
}

function uniqueHits(hits) {
  const seen = new Set();
  const out = [];
  for (const hit of hits) {
    const key = `${hit.s}:${hit.a}:${hit.endAyah}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
  }
  return out;
}

export function matchHeardLocal(layout, transcript) {
  const tokens = tokensOf(transcript);
  if (tokens.length < 2) return { matched: false, reason: "اكتب كلمتين على الأقل مما سمعته." };
  let hits = uniqueHits(collectHits(layout, tokens, true));
  if (!hits.length) hits = uniqueHits(collectHits(layout, tokens, false));
  if (!hits.length && tokens.length > 2) {
    const pairHits = [];
    for (let i = 0; i + 1 < tokens.length; i += 1) pairHits.push(...collectHits(layout, tokens.slice(i, i + 2), true));
    hits = uniqueHits(pairHits);
  }
  if (!hits.length) return { matched: false, reason: "لم نتعرّف على آية مطابقة لهذه الكلمات." };
  hits.sort((a, b) => b.cover - a.cover || a.s - b.s || a.a - b.a);
  const best = hits[0];
  const unique = hits.length === 1;
  return {
    matched: true,
    surah: best.s,
    ayah: best.a,
    endAyah: best.endAyah,
    confidence: unique && tokens.length >= 3 ? "high" : unique ? "medium" : "low",
    alternatives: hits.slice(1, 4).map((hit) => ({ surah: hit.s, ayah: hit.a, endAyah: hit.endAyah })),
    local: true
  };
}

function validRange(s, a, end) {
  if (!Number.isInteger(s) || !Number.isInteger(a) || s < 1 || s > 114) return false;
  if (a < 1 || a > count(s)) return false;
  const last = Number.isInteger(end) ? end : a;
  return last >= a && last <= count(s);
}

const RECITER_CONF = new Set(["high", "medium", "low", "unknown"]);

export function parseReciter(raw) {
  if (!raw || typeof raw !== "object") return { name: null, confidence: "unknown", alternatives: [] };
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";
  const alternatives = Array.isArray(raw.alternatives)
    ? raw.alternatives.map((item) => (typeof item === "string" ? item.trim().slice(0, 80) : "")).filter(Boolean).filter((item, i, all) => item !== name && all.indexOf(item) === i).slice(0, 4)
    : [];
  if (!name) return { name: null, confidence: "unknown", alternatives: [] };
  const confidence = RECITER_CONF.has(raw.confidence) ? raw.confidence : "medium";
  return { name, confidence: confidence === "unknown" ? "medium" : confidence, alternatives };
}

export function reciterPresentation(reciter, fromAudio, reciterCheckFailed) {
  if (reciterCheckFailed) {
    return { kind: "incomplete", label: "لم يكتمل التعرّف على القارئ", alternatives: [] };
  }
  const parsed = parseReciter(reciter);
  if (parsed.name && parsed.confidence === "high") {
    return { kind: "high", label: parsed.name, alternatives: [] };
  }
  if (parsed.name) {
    return { kind: "likely", label: `الأقرب: ${parsed.name}`, alternatives: parsed.alternatives };
  }
  if (fromAudio) return { kind: "unknown", label: "لم نتعرّف على القارئ من هذا المقطع", alternatives: [] };
  return { kind: "none", label: "", alternatives: [] };
}

function reciterBlock(result, onRetry) {
  const view = reciterPresentation(result?.reciter, Boolean(result?.fromAudio), Boolean(result?.reciterCheckFailed));
  if (view.kind === "none") return null;
  const wrap = h("div", {
    class: "shazam-reciter",
    "data-reciter": view.kind,
    "data-reciter-name": result?.reciter?.name || ""
  });
  if (view.kind === "unknown" || view.kind === "incomplete") {
    wrap.append(h("p", { class: "shazam-reciter-kicker", text: "القارئ" }), h("p", { class: view.kind === "unknown" ? "shazam-reciter-unknown" : "shazam-reciter-note", text: view.label }));
    if (view.kind === "unknown" && onRetry) {
      wrap.append(h("button", { type: "button", class: "btn primary", "data-act": "retry", onclick: onRetry }, "أعد الاستماع"));
    }
    return wrap;
  }
  wrap.append(h("p", { class: "shazam-reciter-kicker", text: "القارئ" }), h("p", { class: "shazam-reciter-name", text: view.label }));
  if (view.alternatives.length) {
    const alts = h("div", { class: "shazam-reciter-alts", "aria-label": "قرّاء محتملون آخرون" });
    for (const alt of view.alternatives) alts.append(h("span", { class: "shazam-reciter-alt", text: alt }));
    wrap.append(alts);
  }
  return wrap;
}

function versesFor(s, a, end) {
  const last = end && end >= a ? end : a;
  const verses = [];
  for (let n = a; n <= last; n += 1) verses.push({ s, a: n, text: ayahText(s, n) });
  return verses;
}

function startSpeech(onText) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  try {
    const rec = new SR();
    rec.lang = "ar-SA";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event) => {
      let acc = "";
      for (let i = 0; i < event.results.length; i += 1) acc += `${event.results[i][0].transcript} `;
      onText(acc.trim());
    };
    rec.onerror = () => {};
    rec.start();
    return rec;
  } catch {
    return null;
  }
}

function wakeRecognition() {
  try {
    fetch(HEALTH_URL, { method: "GET", mode: "cors", cache: "no-store" }).catch(() => {});
  } catch {}
}

export function mount(root, api) {
  const stage = h("div", { class: "shazam" });
  const status = h("p", { class: "shazam-status", "aria-live": "polite" }, "جاهز للاستماع");
  const canvas = h("canvas", { class: "shazam-wave", width: 960, height: 160, "aria-hidden": "true" });
  const remain = h("span", { class: "shazam-remain", hidden: true });
  const marks = h("div", { class: "shazam-marks", "aria-hidden": "true" },
    ...[30, 20, 10, 0].map((sec) => h("span", { class: "shazam-mark" }, toAr(sec))));
  const meterMeta = h("div", { class: "shazam-meter-meta" },
    h("span", {}, "ثلاثون ثانية"),
    remain);
  const meter = h("div", { class: "shazam-meter" }, canvas, marks, meterMeta);

  const listenBtn = h("button", { type: "button", class: "btn primary", "data-act": "listen" }, "ابدأ الاستماع");
  const idleActions = h("div", { class: "shazam-idle-actions" }, listenBtn);
  const identifyBtn = h("button", { type: "button", class: "btn primary", "data-act": "identify", disabled: true }, "تعرّف الآن");
  const liveActions = h("div", { class: "shazam-live-actions", hidden: true },
    identifyBtn,
    h("button", { type: "button", class: "btn ghost", "data-act": "cancel" }, "إلغاء"));

  const micNote = h("p", { class: "notice shazam-mic-note", hidden: true, role: "alert" });
  const uploadId = `shazam-file-${Math.random().toString(36).slice(2)}`;
  const fileInput = h("input", { type: "file", id: uploadId, class: "visually-hidden", accept: ACCEPT, "aria-label": "رفع مقطع صوتي" });
  const uploadBtn = h("label", { class: "btn ghost shazam-upload", for: uploadId, tabindex: 0 }, "رفع مقطع صوتي");
  const heard = h("input", { type: "search", class: "input shazam-heard", dir: "rtl", lang: "ar", placeholder: "أو اكتب كلمتين سمعتهما", "aria-label": "أو اكتب كلمتين سمعتهما", autocomplete: "off", enterkeyhint: "search" });
  const heardBtn = h("button", { type: "button", class: "btn ghost", "data-act": "heard" }, "ابحث");
  const fallbacks = h("div", { class: "shazam-fallbacks" },
    h("div", { class: "shazam-upload-row" }, uploadBtn, fileInput, h("p", { class: "caption" }, "MP3 أو M4A أو WAV أو OGG أو WebM حتى ٢٫٥ ميغابايت.")),
    h("form", { class: "search-row shazam-heard-row" }, heard, heardBtn));
  const out = h("div", { class: "shazam-result", "aria-live": "polite" });

  stage.append(status, meter, idleActions, liveActions, micNote, out, fallbacks);
  root.append(stage);

  const S = {
    mode: "idle",
    stream: null,
    recorder: null,
    chunks: [],
    mime: "",
    started: 0,
    timer: 0,
    readyTimer: 0,
    raf: 0,
    audioCtx: null,
    analyser: null,
    speech: null,
    transcript: "",
    token: 0,
    recitation: null,
    samples: [],
    woke: false
  };

  function setStatus(text) { status.textContent = text; }
  function setListening(on) {
    stage.classList.toggle("is-listening", on);
    stage.classList.remove("has-result");
    document.body.classList.toggle("shazam-listening", on && !root.hidden);
    document.body.classList.remove("shazam-result");
    liveActions.hidden = !on;
    idleActions.hidden = on;
    fallbacks.hidden = on;
    listenBtn.disabled = on;
    remain.hidden = !on;
  }
  function setResultMode(on) {
    stage.classList.toggle("has-result", on);
    document.body.classList.toggle("shazam-result", on && !root.hidden);
    if (on) document.body.classList.remove("shazam-listening");
    if (on) {
      idleActions.hidden = true;
      liveActions.hidden = true;
      fallbacks.hidden = false;
      status.hidden = true;
      meter.hidden = true;
    } else {
      status.hidden = false;
      meter.hidden = false;
    }
  }

  function stopTracks() {
    if (S.stream) for (const track of S.stream.getTracks()) track.stop();
    S.stream = null;
  }
  function stopSpeech() {
    try { S.speech?.stop(); } catch {}
    S.speech = null;
  }
  function ink() {
    return getComputedStyle(stage).getPropertyValue("--ink").trim() || "#14201C";
  }
  function waveHeight() {
    return matchMedia("(max-width: 640px)").matches ? 120 : 160;
  }
  function sizeCanvas() {
    const cssW = Math.max(280, canvas.clientWidth || 960);
    const cssH = waveHeight();
    canvas.style.height = `${cssH}px`;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(cssW * dpr);
    const hgt = Math.round(cssH * dpr);
    if (canvas.width !== w || canvas.height !== hgt) {
      canvas.width = w;
      canvas.height = hgt;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: cssW, hgt: cssH };
  }
  function drawMarks(ctx, w, hgt) {
    ctx.save();
    ctx.strokeStyle = ink();
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 1;
    for (const sec of [0, 10, 20, 30]) {
      const x = w - (w * sec) / 30;
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x, hgt - 6);
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawIdle() {
    const { ctx, w, hgt } = sizeCanvas();
    ctx.clearRect(0, 0, w, hgt);
    drawMarks(ctx, w, hgt);
    ctx.strokeStyle = ink();
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, hgt / 2);
    ctx.lineTo(w, hgt / 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function envelopeAt(progress) {
    const n = S.samples.length;
    if (!n) return 0;
    const pos = Math.min(n - 1, progress * (n - 1));
    const i = Math.floor(pos);
    const f = pos - i;
    const a = S.samples[i] || 0;
    const b = S.samples[Math.min(n - 1, i + 1)] || 0;
    return a + (b - a) * f;
  }
  function smoothEnvelope(values) {
    const out = values.slice();
    for (let pass = 0; pass < 3; pass += 1) {
      const next = out.slice();
      for (let i = 1; i < out.length - 1; i += 1) next[i] = (out[i - 1] + out[i] * 2 + out[i + 1]) / 4;
      for (let i = 0; i < out.length; i += 1) out[i] = next[i];
    }
    return out;
  }
  function drawWave() {
    const { ctx, w, hgt } = sizeCanvas();
    ctx.clearRect(0, 0, w, hgt);
    drawMarks(ctx, w, hgt);
    const mid = hgt / 2;
    if (S.analyser) {
      const bins = new Uint8Array(S.analyser.fftSize);
      S.analyser.getByteTimeDomainData(bins);
      let sum = 0;
      let peak = 0;
      for (let i = 0; i < bins.length; i += 1) {
        const v = Math.abs(bins[i] - 128) / 128;
        sum += v * v;
        peak = Math.max(peak, v);
      }
      const rms = Math.sqrt(sum / bins.length);
      S.samples.push(Math.min(1, rms * 1.7 + peak * 0.35));
    }
    const elapsed = Math.min(MAX_MS, performance.now() - S.started);
    const progress = elapsed / MAX_MS;
    const drawn = Math.max(2, Math.floor(progress * w));
    const raw = [];
    for (let i = 0; i < drawn; i += 1) raw.push(envelopeAt(drawn <= 1 ? 0 : i / (drawn - 1)));
    const env = smoothEnvelope(raw);
    ctx.beginPath();
    for (let i = 0; i < drawn; i += 1) {
      const x = w - i;
      const amp = 2 + env[i] * (hgt * 0.42);
      if (i === 0) ctx.moveTo(x, mid - amp);
      else ctx.lineTo(x, mid - amp);
    }
    for (let i = drawn - 1; i >= 0; i -= 1) {
      const x = w - i;
      const amp = 2 + env[i] * (hgt * 0.42);
      ctx.lineTo(x, mid + amp);
    }
    ctx.closePath();
    ctx.fillStyle = ink();
    ctx.globalAlpha = 0.88;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = ink();
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(w - drawn, mid);
    ctx.stroke();
    ctx.globalAlpha = 1;
    const left = Math.max(0, Math.ceil((MAX_MS - elapsed) / 1000));
    remain.textContent = `متبقٍ ${toAr(left)} ثانية`;
    if (S.mode === "listening") S.raf = requestAnimationFrame(drawWave);
  }
  function stopViz() {
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
    try { S.audioCtx?.close(); } catch {}
    S.audioCtx = null;
    S.analyser = null;
    S.samples = [];
    remain.hidden = true;
    drawIdle();
  }
  function stopTimers() {
    clearTimeout(S.timer);
    clearTimeout(S.readyTimer);
    S.timer = 0;
    S.readyTimer = 0;
  }
  function haltCapture() {
    stopTimers();
    stopSpeech();
    if (S.recorder && S.recorder.state !== "inactive") {
      try { S.recorder.stop(); } catch {}
    }
    S.recorder = null;
    stopTracks();
    stopViz();
    setListening(false);
  }

  async function startListen() {
    if (S.mode === "listening" || S.mode === "busy") return;
    resetResult();
    micNote.hidden = true;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      micNote.hidden = false;
      micNote.textContent = "التسجيل غير متاح في هذا المتصفح. ارفع مقطعًا صوتيًا أو اكتب كلمتين سمعتهما.";
      heard.focus();
      return;
    }
    try {
      S.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
        video: false
      });
    } catch {
      micNote.hidden = false;
      micNote.textContent = MIC_DENIED;
      uploadBtn.focus();
      return;
    }
    S.mime = pickMime();
    S.chunks = [];
    S.transcript = "";
    S.samples = [];
    try {
      const opts = { audioBitsPerSecond: AUDIO_BITS };
      if (S.mime) opts.mimeType = S.mime;
      S.recorder = new MediaRecorder(S.stream, opts);
      S.mime = S.recorder.mimeType || S.mime || "audio/webm";
    } catch {
      try {
        S.recorder = S.mime ? new MediaRecorder(S.stream, { mimeType: S.mime }) : new MediaRecorder(S.stream);
        S.mime = S.recorder.mimeType || S.mime || "audio/webm";
      } catch {
        stopTracks();
        micNote.hidden = false;
        micNote.textContent = "تعذّر بدء التسجيل. ارفع مقطعًا أو اكتب الكلمتين.";
        heard.focus();
        return;
      }
    }
    S.recorder.ondataavailable = (event) => { if (event.data && event.data.size) S.chunks.push(event.data); };
    S.recorder.start(200);
    try {
      S.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = S.audioCtx.createMediaStreamSource(S.stream);
      S.analyser = S.audioCtx.createAnalyser();
      S.analyser.fftSize = 1024;
      S.analyser.smoothingTimeConstant = 0.4;
      src.connect(S.analyser);
      if (S.audioCtx.state === "suspended") await S.audioCtx.resume();
    } catch {
      S.analyser = null;
    }
    S.speech = startSpeech((text) => { S.transcript = text; });
    S.mode = "listening";
    S.started = performance.now();
    setListening(true);
    identifyBtn.disabled = true;
    setStatus("نستمع الآن…");
    remain.hidden = false;
    remain.textContent = `متبقٍ ${toAr(30)} ثانية`;
    S.readyTimer = setTimeout(() => { if (S.mode === "listening") identifyBtn.disabled = false; }, READY_MS);
    S.timer = setTimeout(() => { finishListen(); }, MAX_MS);
    if (!reduced()) S.raf = requestAnimationFrame(drawWave);
    else {
      drawIdle();
      remain.textContent = `متبقٍ ${toAr(30)} ثانية`;
      const tick = () => {
        if (S.mode !== "listening") return;
        const left = Math.max(0, Math.ceil((MAX_MS - (performance.now() - S.started)) / 1000));
        remain.textContent = `متبقٍ ${toAr(left)} ثانية`;
        S.raf = requestAnimationFrame(tick);
      };
      S.raf = requestAnimationFrame(tick);
    }
  }

  function cancelListen() {
    if (S.mode !== "listening") return;
    haltCapture();
    S.mode = "idle";
    S.chunks = [];
    setStatus("جاهز للاستماع");
  }

  function finishListen() {
    if (S.mode !== "listening" || !S.recorder) return;
    const rec = S.recorder;
    const mime = S.mime;
    const transcript = S.transcript;
    S.mode = "busy";
    stopTimers();
    stopSpeech();
    setListening(false);
    identifyBtn.disabled = true;
    idleActions.hidden = true;
    fallbacks.hidden = true;
    setStatus("جارٍ التعرّف على القارئ والتلاوة…");
    const done = () => {
      stopTracks();
      stopViz();
      const blob = new Blob(S.chunks, { type: mime });
      S.chunks = [];
      S.recorder = null;
      identifyBlob(blob, mime, transcript);
    };
    rec.onstop = done;
    try { rec.stop(); } catch { done(); }
  }

  async function identifyBlob(blob, mime, transcript) {
    const my = ++S.token;
    try {
      if (!blob || blob.size < 32) {
        if (transcript) return identifyPayload({ transcript }, my);
        throw new Error("empty");
      }
      if (blob.size > MAX_UPLOAD) {
        S.mode = "idle";
        idleActions.hidden = false;
        fallbacks.hidden = false;
        setStatus("المقطع أكبر من الحد المسموح.");
        out.replaceChildren(h("p", { class: "notice", role: "alert", text: "حجم المقطع أكبر من ٢٫٥ ميغابايت. اختر مقطعًا أقصر." }));
        return;
      }
      const audioBase64 = await blobToBase64(blob);
      if (my !== S.token) return;
      await identifyPayload({ audioBase64, mimeType: mime, transcript }, my);
    } catch {
      if (my !== S.token) return;
      S.mode = "idle";
      idleActions.hidden = false;
      fallbacks.hidden = false;
      setStatus("تعذّر قراءة المقطع.");
      out.replaceChildren(h("p", { class: "notice", role: "alert", text: "تعذّر قراءة المقطع. جرّب الرفع أو اكتب كلمتين سمعتهما." }));
    }
  }

  function waitCopy() {
    out.replaceChildren(
      h("p", { class: "caption", text: "جارٍ التعرّف على القارئ والتلاوة…" }),
      h("p", { class: "caption", text: "قد يستغرق ذلك حتى دقيقة إذا كانت الخدمة تستيقظ." })
    );
  }

  async function identifyPayload(payload, my = ++S.token) {
    S.mode = "busy";
    idleActions.hidden = true;
    fallbacks.hidden = true;
    setResultMode(false);
    setStatus("جارٍ التعرّف على القارئ والتلاوة…");
    waitCopy();
    await loadQuran();
    if (my !== S.token) return;
    const remote = await identifyShazam(payload);
    if (my !== S.token) return;
    const fromAudio = Boolean(payload.audioBase64);
    const remoteOk = Boolean(remote?.ok && remote.result);
    let result = remoteOk ? remote.result : null;
    const reciter = parseReciter(result?.reciter);
    if (result?.matched && validRange(Number(result.surah), Number(result.ayah), Number(result.endAyah || result.ayah))) {
      result = {
        matched: true,
        surah: Number(result.surah),
        ayah: Number(result.ayah),
        endAyah: Number(result.endAyah || result.ayah),
        confidence: result.confidence || "medium",
        alternatives: Array.isArray(result.alternatives) ? result.alternatives : [],
        reciter,
        fromAudio
      };
    } else if (result && result.matched === false) {
      result = {
        matched: false,
        reason: result.reason || "لم نتعرّف على الآية من هذا المقطع.",
        reciter,
        fromAudio
      };
      if (payload.transcript) {
        const local = matchHeardLocal(Q.layout, payload.transcript);
        if (local?.matched) {
          result = { ...local, reciter, fromAudio };
        }
      }
    } else if (payload.transcript) {
      result = matchHeardLocal(Q.layout, payload.transcript);
      if (result?.matched) {
        result.reciter = parseReciter(null);
        result.fromAudio = fromAudio;
        result.reciterCheckFailed = Boolean(fromAudio && !remoteOk);
      } else if (fromAudio) {
        result = { matched: false, reason: result?.reason || "لم نتعرّف على التلاوة.", reciter: parseReciter(null), fromAudio, reciterCheckFailed: true };
      }
    } else {
      result = {
        matched: false,
        reason: remoteOk ? (result?.reason || "لم نتعرّف على التلاوة.") : "تعذّر التعرّف الآن. اكتب كلمتين سمعتهما أو أعد المحاولة.",
        reciter: reciter,
        fromAudio,
        reciterCheckFailed: fromAudio && !remoteOk
      };
    }
    if (my !== S.token) return;
    S.mode = "idle";
    renderMatch(result);
  }

  function resetResult() {
    S.token += 1;
    stopRecitation();
    out.replaceChildren();
    setResultMode(false);
    fallbacks.hidden = false;
    idleActions.hidden = false;
  }

  function stopRecitation() {
    if (S.recitation) {
      try { S.recitation.pause(); } catch {}
      S.recitation = null;
    }
  }

  async function playRange(s, a, end) {
    stopRecitation();
    const last = end && end >= a ? end : a;
    const audio = new Audio();
    S.recitation = audio;
    for (let n = a; n <= last; n += 1) {
      if (S.recitation !== audio) return;
      audio.src = audioUrl("alafasy", s, n);
      try {
        await audio.play();
        await new Promise((resolve) => {
          audio.onended = resolve;
          audio.onerror = resolve;
        });
      } catch { return; }
    }
  }

  async function lastVerdictFor(verses) {
    const focus = verses[0];
    let tafsirSource = "";
    let tafsirExcerpt = "";
    try {
      const t = await getTafsir("ar-tafsir-muyassar", focus.s, focus.a);
      if (t.text) {
        tafsirSource = ALLOWED["ar-tafsir-muyassar"];
        tafsirExcerpt = makeExcerpt(t.text, 260).text;
      }
    } catch {}
    return {
      verdict: "info",
      tone: "",
      label: "بطاقة تفسير",
      claim: "",
      verses: verses.map((v) => ({ s: v.s, a: v.a, text: v.text })),
      ayahRef: { s: focus.s, a: focus.a },
      ayahText: verses.map((v) => v.text).join(" "),
      tafsirSource,
      tafsirExcerpt,
      ayahChip: "",
      tafsirChip: "",
      missing: "",
      concise: false,
      citation: "",
      input: ""
    };
  }

  function retryListen() {
    resetResult();
    setStatus("جاهز للاستماع");
    startListen();
  }

  function renderMatch(result) {
    out.replaceChildren();
    setResultMode(true);
    const reciter = reciterBlock(result, retryListen);
    if (!result?.matched) {
      setStatus(result?.fromAudio ? "انتهى الاستماع" : "لم نتعرّف على التلاوة");
      const card = h("article", { class: "result shazam-card", "data-matched": "false" });
      if (reciter) card.append(reciter);
      else if (result?.fromAudio) {
        card.append(reciterBlock({ reciter: null, fromAudio: true, reciterCheckFailed: result.reciterCheckFailed }, retryListen));
      }
      card.append(h("p", { class: "shazam-ayah-miss", role: "status", text: result?.reason || "لم نتعرّف على الآية. جرّب مرة أخرى أو اكتب كلمتين سمعتهما." }));
      if (!card.querySelector("[data-act=retry]")) {
        card.append(h("button", { type: "button", class: "btn", "data-act": "retry", onclick: retryListen }, "استمع مرة أخرى"));
      }
      out.append(card);
      return;
    }
    const s = result.surah;
    const a = result.ayah;
    const end = result.endAyah || a;
    if (!validRange(s, a, end)) {
      setStatus("لم نتعرّف على التلاوة");
      out.append(h("p", { class: "notice", role: "status", text: "تعذّر تثبيت موضع الآية. اكتب كلمتين سمعتهما." }));
      return;
    }
    const verses = versesFor(s, a, end);
    setStatus("تم التعرّف");
    const card = h("article", { class: "result shazam-card", "data-surah": String(s), "data-ayah": String(a), "data-end": String(end), "data-matched": "true" });
    if (reciter) card.append(reciter);
    const matn = h("div", {},
      h("p", { class: "shazam-ref" }, end !== a ? refRange(s, a, end) : refLabel(s, a)),
      ...verses.map((v) => verseBlock(v, { hideRef: true, label: verses.length > 1 ? `آية ${toAr(v.a)}` : null })));
    const margin = h("div", {});
    const alts = (result.alternatives || [])
      .map((alt) => ({ surah: Number(alt.surah), ayah: Number(alt.ayah), endAyah: Number(alt.endAyah || alt.ayah) }))
      .filter((alt) => validRange(alt.surah, alt.ayah, alt.endAyah) && !(alt.surah === s && alt.ayah === a));
    if (alts.length || result.confidence !== "high") {
      const chips = h("div", { class: "chips shazam-alts", "aria-label": "تأكيد الموضع" });
      if (!alts.length && result.confidence !== "high") {
        chips.append(h("p", { class: "caption", text: "إن لم يكن هذا الموضع، اكتب كلمتين أوضح." }));
      }
      for (const alt of alts) {
        chips.append(h("button", {
          type: "button",
          class: "chip btn-chip",
          "data-act": "alt",
          onclick: () => renderMatch({ ...result, matched: true, surah: alt.surah, ayah: alt.ayah, endAyah: alt.endAyah, confidence: "high", alternatives: [] })
        }, `هل تقصد: سورة ${surahName(alt.surah)}: آية ${toAr(alt.ayah)}؟`));
      }
      if (chips.childNodes.length) margin.append(chips);
    }
    tafsirTabs(margin, verses[0], { hideRef: true });
    card.append(spread(matn, margin));
    const actions = h("div", { class: "actions shazam-handoff" },
      h("button", { type: "button", class: "btn primary", "data-act": "to-mizan", onclick: () => api.go("mizan", { ref: `${s}:${a}` }) }, "افتح في الميزان"),
      h("button", { type: "button", class: "btn", "data-act": "to-card", onclick: async () => { setLastVerdict(await lastVerdictFor(verses)); api.go("card", { ref: `${s}:${a}` }); } }, "اصنع بطاقة مشاركة"),
      h("button", { type: "button", class: "btn ghost", "data-act": "again", onclick: () => { resetResult(); setStatus("جاهز للاستماع"); listenBtn.focus(); } }, "استمع مرة أخرى"),
      h("button", { type: "button", class: "btn ghost", "data-act": "recite", onclick: () => playRange(s, a, end) }, "استمع للتلاوة"));
    card.append(actions);
    out.append(card);
    card.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "nearest" });
  }

  async function onHeard(event) {
    event?.preventDefault();
    const transcript = heard.value.trim();
    if (!transcript) {
      heard.focus();
      return;
    }
    resetResult();
    await identifyPayload({ transcript });
  }

  listenBtn.addEventListener("click", startListen);
  identifyBtn.addEventListener("click", finishListen);
  liveActions.querySelector("[data-act=cancel]").addEventListener("click", cancelListen);
  fallbacks.querySelector(".shazam-heard-row").addEventListener("submit", onHeard);
  heardBtn.addEventListener("click", onHeard);
  uploadBtn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    resetResult();
    const name = file.name.toLowerCase();
    const okExt = /\.(mp3|m4a|wav|ogg|webm)$/.test(name);
    const okType = !file.type || /^audio\//.test(file.type) || file.type === "video/webm";
    if (!okExt && !okType) {
      out.replaceChildren(h("p", { class: "notice", role: "alert", text: "ارفع ملفًا صوتيًا بصيغة MP3 أو M4A أو WAV أو OGG أو WebM." }));
      return;
    }
    if (file.size > MAX_UPLOAD) {
      out.replaceChildren(h("p", { class: "notice", role: "alert", text: "حجم المقطع أكبر من ٢٫٥ ميغابايت. اختر مقطعًا أقصر." }));
      return;
    }
    S.mode = "busy";
    setStatus("جارٍ التعرّف على القارئ والتلاوة…");
    await identifyBlob(file, file.type || "audio/mpeg", "");
  });

  loadQuran().catch(() => {});
  drawIdle();

  return {
    show() {
      if (!S.woke) {
        S.woke = true;
        wakeRecognition();
      }
      if (S.mode === "idle" && !out.childNodes.length) setStatus("جاهز للاستماع");
      drawIdle();
    },
    leave() { cancelListen(); stopRecitation(); haltCapture(); S.mode = "idle"; idleActions.hidden = false; fallbacks.hidden = false; setResultMode(false); document.body.classList.remove("shazam-result", "shazam-listening"); }
  };
}
