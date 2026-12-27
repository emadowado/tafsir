import { h, toAr, setLastVerdict, reduced } from "./util.js";
import { loadQuran, Q, text as ayahText, count, name as surahName, refRange, audioUrl } from "./data.js";
import { tafsirTabs, verseBlock } from "./ui.js";
import { identifyShazam } from "./tafsir-ai-client.js";
import { getTafsir, makeExcerpt } from "./tafsir.js";
import { ALLOWED, normalise } from "../../scripts/new-common.mjs";

const MAX_MS = 30000;
const READY_MS = 6000;
const MAX_UPLOAD = Math.round(2.5 * 1024 * 1024);
const MIMES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"];
const ACCEPT = ".mp3,.m4a,.wav,.ogg,.webm,audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm";
const MIC_DENIED = "لم نتمكن من استخدام الميكروفون. فعّل الإذن من إعدادات المتصفح، أو ارفع مقطعًا صوتيًا، أو اكتب كلمتين سمعتها.";

export function pickMime() {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
  return MIMES.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

export function encodeWav16k(chunks, inputRate) {
  const TARGET_RATE = 16000;
  let total = 0;
  for (const c of chunks) total += c.length;
  if (!total) return new Blob([], { type: "audio/wav" });
  const merged = new Float32Array(total);
  let off = 0;
  for (const c of chunks) { merged.set(c, off); off += c.length; }

  // Downsample to 16 kHz mono with simple box-average anti-aliasing + linear interp
  const ratio = (inputRate || TARGET_RATE) / TARGET_RATE;
  const outLen = Math.max(1, Math.floor(total / ratio));
  const pcm = new Float32Array(outLen);
  if (Math.abs(ratio - 1) < 0.001) {
    pcm.set(merged.subarray(0, outLen));
  } else {
    for (let i = 0; i < outLen; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(total, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j += 1) sum += merged[j];
      pcm[i] = sum / (end - start);
    }
  }

  // Remove DC offset and gently normalize quiet phone-mic audio (max +28 dB)
  let mean = 0;
  for (let i = 0; i < outLen; i += 1) mean += pcm[i];
  mean /= outLen;
  let sumSq = 0;
  for (let i = 0; i < outLen; i += 1) {
    const v = pcm[i] - mean;
    pcm[i] = v;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / outLen);
  const gain = rms > 0.0004 ? Math.min(25, 0.14 / rms) : 1;

  // Encode 16-bit PCM WAV
  const buf = new ArrayBuffer(44 + outLen * 2);
  const view = new DataView(buf);
  const str = (pos, s) => { for (let i = 0; i < s.length; i += 1) view.setUint8(pos + i, s.charCodeAt(i)); };
  str(0, "RIFF");
  view.setUint32(4, 36 + outLen * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, outLen * 2, true);
  let p = 44;
  for (let i = 0; i < outLen; i += 1) {
    const s = Math.max(-0.98, Math.min(0.98, pcm[i] * gain));
    view.setInt16(p, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
    p += 2;
  }
  return new Blob([buf], { type: "audio/wav" });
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

export function reciterPresentation(reciter, fromAudio) {
  const parsed = parseReciter(reciter);
  if (parsed.name && parsed.confidence === "high") {
    return { kind: "high", label: `بصوت: ${parsed.name}`, alternatives: [] };
  }
  if (parsed.name) {
    return { kind: "likely", label: `يُحتمل بصوت: ${parsed.name}`, alternatives: parsed.alternatives };
  }
  if (fromAudio) return { kind: "unknown", label: "القارئ: غير محدد بدقة من هذا المقطع", alternatives: [] };
  return { kind: "none", label: "", alternatives: [] };
}

function reciterIcon() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "shazam-reciter-icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = '<path d="M12 3.5a3 3 0 0 1 3 3v5a3 3 0 1 1-6 0v-5a3 3 0 0 1 3-3Z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3.5M9 20.5h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
  return svg;
}

function reciterBadge(result) {
  const view = reciterPresentation(result?.reciter, Boolean(result?.fromAudio));
  if (view.kind === "none") return null;
  const wrap = h("div", {
    class: "shazam-reciter",
    "data-reciter": view.kind,
    "data-reciter-name": result?.reciter?.name || ""
  });
  if (view.kind === "unknown") {
    wrap.append(h("p", { class: "shazam-reciter-unknown", text: view.label }));
    return wrap;
  }
  wrap.append(h("p", { class: `shazam-reciter-pill${view.kind === "likely" ? " is-likely" : ""}` }, reciterIcon(), h("span", { class: "shazam-reciter-name", text: view.label })));
  if (view.alternatives.length) {
    const alts = h("div", { class: "shazam-reciter-alts", "aria-label": "قرّاء محتملون آخرون" });
    for (const alt of view.alternatives) alts.append(h("span", { class: "shazam-reciter-alt", text: `أو: ${alt}` }));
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

export function mount(root, api) {
  const stage = h("div", { class: "shazam" });
  const status = h("p", { class: "shazam-status", "aria-live": "polite" }, "اضغط للاستماع للتلاوة");
  const remain = h("p", { class: "caption shazam-remain", hidden: true });
  const micBtn = h("button", { type: "button", class: "btn primary shazam-mic", "data-act": "listen" }, reciterIcon(), h("span", {}, "ابدأ التسجيل"));

  const liveActions = h("div", { class: "shazam-live-actions", hidden: true },
    h("button", { type: "button", class: "btn primary", "data-act": "identify", disabled: true }, "تعرّف الآن"),
    h("button", { type: "button", class: "btn ghost", "data-act": "cancel" }, "إلغاء"));
  const identifyBtn = liveActions.querySelector("[data-act=identify]");

  const micNote = h("p", { class: "notice shazam-mic-note", hidden: true, role: "alert" });
  const uploadId = `shazam-file-${Math.random().toString(36).slice(2)}`;
  const fileInput = h("input", { type: "file", id: uploadId, class: "visually-hidden", accept: ACCEPT, "aria-label": "رفع مقطع صوتي" });
  const uploadBtn = h("label", { class: "btn shazam-upload", for: uploadId, tabindex: 0 }, "رفع مقطع صوتي");
  const heard = h("input", { type: "search", class: "input shazam-heard", dir: "rtl", lang: "ar", placeholder: "أو اكتب كلمتين سمعتها", "aria-label": "أو اكتب كلمتين سمعتها", autocomplete: "off", enterkeyhint: "search" });
  const heardBtn = h("button", { type: "button", class: "btn", "data-act": "heard" }, "ابحث");
  const fallbacks = h("div", { class: "shazam-fallbacks" },
    h("div", { class: "shazam-upload-row" }, uploadBtn, fileInput, h("p", { class: "caption" }, "MP3 أو M4A أو WAV أو OGG أو WebM حتى ٢٫٥ ميغابايت.")),
    h("form", { class: "search-row shazam-heard-row" }, heard, heardBtn));
  const out = h("div", { class: "shazam-result", "aria-live": "polite" });

  stage.append(status, remain, micBtn, liveActions, micNote, fallbacks, out);
  root.append(stage);

  const S = {
    mode: "idle",
    stream: null,
    recorder: null,
    audioCtx: null,
    sourceNode: null,
    procNode: null,
    pcmChunks: [],
    pcmRate: 16000,
    liveRms: 0,
    peakRms: 0,
    chunks: [],
    mime: "",
    started: 0,
    timer: 0,
    readyTimer: 0,
    raf: 0,
    speech: null,
    transcript: "",
    token: 0,
    recitation: null
  };

  function setStatus(text) { status.textContent = text; }
  function setListening(on) {
    stage.classList.toggle("is-listening", on);
    liveActions.hidden = !on;
    micBtn.hidden = on;
    remain.hidden = !on;
  }

  function stopTracks() {
    if (S.stream) for (const track of S.stream.getTracks()) track.stop();
    S.stream = null;
  }
  function stopSpeech() {
    try { S.speech?.stop(); } catch {}
    S.speech = null;
  }
  function stopCountdown() {
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
  }
  function stopTimers() {
    clearTimeout(S.timer);
    clearTimeout(S.readyTimer);
    S.timer = 0;
    S.readyTimer = 0;
  }
  function stopAudioGraph() {
    try { S.procNode?.disconnect(); } catch {}
    try { S.sourceNode?.disconnect(); } catch {}
    if (S.audioCtx) { try { S.audioCtx.close(); } catch {} }
    S.procNode = null;
    S.sourceNode = null;
    S.audioCtx = null;
  }
  function haltCapture() {
    stopTimers();
    stopSpeech();
    stopAudioGraph();
    if (S.recorder && S.recorder.state !== "inactive") {
      try { S.recorder.stop(); } catch {}
    }
    S.recorder = null;
    stopTracks();
    stopCountdown();
    setListening(false);
  }

  function countdown() {
    if (S.mode !== "listening") return;
    const left = Math.max(0, Math.ceil((MAX_MS - (performance.now() - S.started)) / 1000));
    if (left !== S.left) { S.left = left; remain.textContent = `متبقٍ ${toAr(left)} ثانية`; }
    S.raf = requestAnimationFrame(countdown);
  }

  async function startListen() {
    if (S.mode === "listening" || S.mode === "busy") return;
    resetResult();
    micNote.hidden = true;
    const AudioCtx = typeof window !== "undefined" ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!navigator.mediaDevices?.getUserMedia || (!AudioCtx && typeof MediaRecorder === "undefined")) {
      micNote.hidden = false;
      micNote.textContent = "التسجيل غير متاح في هذا المتصفح. ارفع مقطعًا صوتيًا أو اكتب كلمتين سمعتها.";
      heard.focus();
      return;
    }
    try {
      try {
        S.stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
          video: false
        });
      } catch {
        S.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }
    } catch {
      micNote.hidden = false;
      micNote.textContent = MIC_DENIED;
      uploadBtn.focus();
      heard.focus();
      return;
    }
    S.chunks = [];
    S.pcmChunks = [];
    S.liveRms = 0;
    S.peakRms = 0;
    S.transcript = "";

    // Primary capture: Web Audio PCM -> 16 kHz mono WAV (identical across iOS Safari, Android Chrome, Desktop;
    // avoids MediaRecorder audio/mp4 fragmentation bugs and SpeechRecognition mic-hijacking).
    let usedWebAudio = false;
    if (AudioCtx) {
      try {
        const ctx = new AudioCtx();
        if (ctx.state === "suspended") await ctx.resume();
        const src = ctx.createMediaStreamSource(S.stream);
        const proc = ctx.createScriptProcessor(4096, 1, 1);
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;
        S.pcmRate = ctx.sampleRate || 48000;
        proc.onaudioprocess = (ev) => {
          if (S.mode !== "listening") return;
          const ch = ev.inputBuffer.getChannelData(0);
          const copy = new Float32Array(ch.length);
          copy.set(ch);
          S.pcmChunks.push(copy);
          let sq = 0;
          for (let i = 0; i < ch.length; i += 1) sq += ch[i] * ch[i];
          const rms = Math.sqrt(sq / ch.length);
          S.liveRms = rms;
          if (rms > S.peakRms) S.peakRms = rms;
          const elapsed = performance.now() - S.started;
          if (elapsed > 3000) {
            if (S.peakRms < 0.002) setStatus("الصوت منخفض جدًا — قرّب الجوال من مصدر التلاوة…");
            else if (rms >= 0.008) setStatus("نستمع الآن — الصوت واضح…");
            else setStatus("نستمع الآن…");
          }
        };
        src.connect(proc);
        proc.connect(silentGain);
        silentGain.connect(ctx.destination);
        S.audioCtx = ctx;
        S.sourceNode = src;
        S.procNode = proc;
        S.mime = "audio/wav";
        usedWebAudio = true;
      } catch {
        stopAudioGraph();
      }
    }

    if (!usedWebAudio) {
      S.mime = pickMime();
      try {
        S.recorder = new MediaRecorder(S.stream, S.mime ? { mimeType: S.mime, audioBitsPerSecond: 64000 } : { audioBitsPerSecond: 64000 });
        S.mime = S.recorder.mimeType || S.mime || "audio/webm";
        S.recorder.ondataavailable = (event) => { if (event.data && event.data.size) S.chunks.push(event.data); };
        S.recorder.start();
      } catch {
        stopTracks();
        micNote.hidden = false;
        micNote.textContent = "تعذّر بدء التسجيل. ارفع مقطعًا أو اكتب الكلمتين.";
        heard.focus();
        return;
      }
    }

    S.mode = "listening";
    S.started = performance.now();
    setListening(true);
    identifyBtn.disabled = true;
    setStatus("نستمع الآن…");
    S.readyTimer = setTimeout(() => { if (S.mode === "listening") identifyBtn.disabled = false; }, READY_MS);
    S.timer = setTimeout(() => { finishListen(); }, MAX_MS);
    S.left = -1;
    countdown();
  }

  function cancelListen() {
    if (S.mode !== "listening") return;
    haltCapture();
    S.mode = "idle";
    S.chunks = [];
    S.pcmChunks = [];
    setStatus("اضغط للاستماع للتلاوة");
  }

  function finishListen() {
    if (S.mode !== "listening") return;
    const transcript = S.transcript;
    S.mode = "busy";
    stopTimers();
    stopSpeech();
    setListening(false);
    identifyBtn.disabled = true;

    if (S.audioCtx) {
      const pcm = S.pcmChunks;
      const rate = S.pcmRate;
      const peak = S.peakRms;
      S.pcmChunks = [];
      stopAudioGraph();
      stopTracks();
      stopCountdown();
      if (!pcm.length || peak < 0.0005) {
        S.mode = "idle";
        setStatus("لم يلتقط الميكروفون أي صوت.");
        out.replaceChildren(h("p", { class: "notice", role: "alert", text: "لم يلتقط الميكروفون أي صوت. تأكد من عدم كتم الصوت أو قرّب الجوال من التلاوة ثم أعد المحاولة." }));
        return;
      }
      setStatus("جارٍ التعرّف على التلاوة…");
      const blob = encodeWav16k(pcm, rate);
      identifyBlob(blob, "audio/wav", transcript);
      return;
    }

    if (!S.recorder) { S.mode = "idle"; return; }
    const rec = S.recorder;
    const mime = S.mime;
    setStatus("جارٍ التعرّف على التلاوة…");
    const done = () => {
      stopTracks();
      stopCountdown();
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
      setStatus("تعذّر قراءة المقطع.");
      out.replaceChildren(h("p", { class: "notice", role: "alert", text: "تعذّر قراءة المقطع. جرّب الرفع أو اكتب كلمتين سمعتها." }));
    }
  }

  async function identifyPayload(payload, my = ++S.token) {
    S.mode = "busy";
    setStatus("جارٍ التعرّف على التلاوة…");
    out.replaceChildren(h("p", { class: "caption", text: "جارٍ التعرّف على التلاوة…" }));
    await loadQuran();
    if (my !== S.token) return;
    const remote = await identifyShazam(payload);
    if (my !== S.token) return;
    const fromAudio = Boolean(payload.audioBase64);
    let result = remote?.ok ? remote.result : null;
    const heardReciter = parseReciter(result?.reciter);
    if (result?.matched && validRange(Number(result.surah), Number(result.ayah), Number(result.endAyah || result.ayah))) {
      result = {
        matched: true,
        surah: Number(result.surah),
        ayah: Number(result.ayah),
        endAyah: Number(result.endAyah || result.ayah),
        confidence: result.confidence || "medium",
        alternatives: Array.isArray(result.alternatives) ? result.alternatives : [],
        reciter: parseReciter(result.reciter),
        fromAudio
      };
    } else if (payload.transcript) {
      result = matchHeardLocal(Q.layout, payload.transcript);
      if (result?.matched) {
        result.reciter = heardReciter;
        result.fromAudio = fromAudio;
      }
    } else if (result && result.matched === false) {
      result = { matched: false, reason: result.reason || "لم نتعرّف على التلاوة." };
    } else {
      result = { matched: false, reason: "تعذّر التعرّف الآن. اكتب كلمتين سمعتها أو أعد المحاولة." };
    }
    if (my !== S.token) return;
    S.mode = "idle";
    if (!result.matched && heardReciter.name) Object.assign(result, { reciter: heardReciter, fromAudio });
    renderMatch(result);
  }

  function resetResult() {
    S.token += 1;
    stopRecitation();
    out.replaceChildren();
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

  function renderMatch(result) {
    out.replaceChildren();
    if (!result?.matched) {
      setStatus(result?.reciter?.name ? "عرفنا القارئ ولم نحدد الآية" : "لم نتعرّف على التلاوة");
      const known = result?.reciter?.name ? reciterBadge(result) : null;
      if (known) out.append(known);
      out.append(h("p", { class: "notice", role: "status", text: result?.reason || "لم نتعرّف على التلاوة. جرّب مرة أخرى أو اكتب كلمتين سمعتها." }));
      return;
    }
    const s = result.surah;
    const a = result.ayah;
    const end = result.endAyah || a;
    if (!validRange(s, a, end)) {
      setStatus("لم نتعرّف على التلاوة");
      out.append(h("p", { class: "notice", role: "status", text: "تعذّر تثبيت موضع الآية. اكتب كلمتين سمعتها." }));
      return;
    }
    const verses = versesFor(s, a, end);
    setStatus("تم التعرّف على التلاوة");
    const card = h("article", { class: "result shazam-card", "data-surah": String(s), "data-ayah": String(a), "data-end": String(end) });
    const reciter = reciterBadge(result);
    if (reciter) card.append(reciter);
    if (end !== a) card.append(h("p", { class: "chip ref" }, refRange(s, a, end)));
    card.append(...verses.map((v) => verseBlock(v, { label: verses.length > 1 ? `آية ${toAr(v.a)}` : null })));
    const alts = (result.alternatives || [])
      .map((alt) => ({ surah: Number(alt.surah), ayah: Number(alt.ayah), endAyah: Number(alt.endAyah || alt.ayah) }))
      .filter((alt) => validRange(alt.surah, alt.ayah, alt.endAyah) && !(alt.surah === s && alt.ayah === a));
    if (alts.length || result.confidence !== "high") {
      const chips = h("div", { class: "chips shazam-alts", "aria-label": "تأكيد الموضع" });
      const options = alts.length ? alts : [];
      if (!options.length && result.confidence !== "high") {
        chips.append(h("p", { class: "caption", text: "إن لم يكن هذا الموضع، اكتب كلمتين أوضح." }));
      }
      for (const alt of options) {
        chips.append(h("button", {
          type: "button",
          class: "chip btn-chip",
          "data-act": "alt",
          onclick: () => renderMatch({ ...result, matched: true, surah: alt.surah, ayah: alt.ayah, endAyah: alt.endAyah, confidence: "high", alternatives: [] })
        }, `هل تقصد: سورة ${surahName(alt.surah)}: آية ${toAr(alt.ayah)}؟`));
      }
      if (chips.childNodes.length) card.append(chips);
    }
    tafsirTabs(card, verses[0]);
    const actions = h("div", { class: "actions shazam-handoff" },
      h("button", { type: "button", class: "btn primary", "data-act": "to-mizan", onclick: () => api.go("mizan", { ref: `${s}:${a}` }) }, "افتح في الميزان"),
      h("button", { type: "button", class: "btn", "data-act": "to-card", onclick: async () => { setLastVerdict(await lastVerdictFor(verses)); api.go("card", { ref: `${s}:${a}` }); } }, "اصنع بطاقة مشاركة"),
      h("button", { type: "button", class: "btn ghost", "data-act": "again", onclick: () => { resetResult(); setStatus("اضغط للاستماع للتلاوة"); micBtn.focus(); } }, "استمع مرة ثانية"),
      h("button", { type: "button", class: "btn ghost", "data-act": "recite", onclick: () => playRange(s, a, end) }, "استمع للتلاوة"));
    card.append(actions);
    out.append(card);
    if (!reduced()) card.animate?.([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(0.22,1,0.36,1)" });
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

  micBtn.addEventListener("click", startListen);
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
    setStatus("جارٍ التعرّف على التلاوة…");
    await identifyBlob(file, file.type || "audio/mpeg", "");
  });

  loadQuran().catch(() => {});

  return {
    show() { fetch("https://tafsir-reciter-id.onrender.com/health", { cache: "no-store" }).catch(() => {}); if (S.mode === "idle" && !out.childNodes.length) setStatus("اضغط للاستماع للتلاوة"); },
    leave() { cancelListen(); stopRecitation(); haltCapture(); S.mode = "idle"; }
  };
}
