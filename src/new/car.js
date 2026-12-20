import { h, toAr } from "./util.js";
import { loadQuran, Q, RECITERS, SOURCES, audioUrl, text as ayahText, count, refLabel, name as surahName, surahByName } from "./data.js";
import { getTafsir } from "./tafsir.js";
import { sentencesOf, normalise } from "../../scripts/new-common.mjs";
import { parseCarCommand } from "./car-voice.js";
import { loadCurated } from "./engine.js";
import { searchTopics } from "./dalil.js";
import { askCarQaWithAI, collectAllowlistedTafsirs } from "./tafsir-ai-client.js";

export function shortTafsir(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  const sents = sentencesOf(clean);
  let out = sents[0] || "";
  if (sents[1] && `${out} ${sents[1]}`.length <= 280) out = `${out} ${sents[1]}`;
  if (out.length > 280) out = out.slice(0, out.lastIndexOf(" ", 280) > 20 ? out.lastIndexOf(" ", 280) : 280);
  return out;
}

export function mount(root, api) {
  const audio = new Audio();
  audio.preload = "auto";
  const S = { reciter: "alafasy", tafsir: "ar-tafsir-muyassar", rate: 1, s: 1, from: 1, to: 7, idx: 1, running: false, token: 0, waiters: new Set(), wake: null, listening: false, sleepTimer: 0 };
  const ayahEl = h("p", { class: "car-ayah quran", dir: "rtl", lang: "ar", "aria-live": "polite" }, "اضغط تشغيل للبدء");
  const refEl = h("p", { class: "car-ref" });
  const phaseEl = h("p", { class: "car-phase", "data-phase": "idle" }, "جاهز");
  const hudEl = h("p", { class: "car-label" }, "العفاسي · الميسر");
  const tafsirEl = h("p", { class: "car-tafsir", dir: "rtl", lang: "ar" });
  const tafsirLabel = h("p", { class: "car-label", hidden: true }, "قراءة التفسير");
  const heardEl = h("p", { class: "car-heard", hidden: true });
  const replyEl = h("p", { class: "car-reply", hidden: true });
  const notice = h("p", { class: "car-notice", role: "status", "aria-live": "polite", hidden: true });
  const playBtn = h("button", { type: "button", class: "car-btn main", "data-act": "car-play", "aria-label": "تشغيل" });
  const prevBtn = h("button", { type: "button", class: "car-btn", "data-act": "car-prev", "aria-label": "السابق" }, "السابق");
  const nextBtn = h("button", { type: "button", class: "car-btn", "data-act": "car-next", "aria-label": "التالي" }, "التالي");
  const icon = (paused) => (paused
    ? '<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><path d="M17 11l22 13-22 13z" fill="currentColor"/></svg><span>تشغيل</span>'
    : '<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><path d="M14 11h7v26h-7zM27 11h7v26h-7z" fill="currentColor"/></svg><span>إيقاف</span>');
  playBtn.innerHTML = icon(true);
  const repeatBtn = h("button", { type: "button", class: "car-btn", "data-act": "car-repeat", "aria-label": "إعادة الآية" }, "إعادة");
  const wakeBtn = h("button", { type: "button", class: "car-btn", "data-act": "car-wake", "aria-pressed": "false", "aria-label": "الاستماع التلقائي، قل تفسّر" }, "قل: تفسّر");
  const talkBtn = h("button", { type: "button", class: "car-btn", "data-act": "car-talk", "aria-label": "تكلّم الآن" }, "تكلّم الآن");
  const recChips = h("div", { class: "car-chips", role: "radiogroup", "aria-label": "الشيخ القارئ" });
  const sSel = h("select", { class: "car-select", "aria-label": "السورة" });
  const fromSel = h("select", { class: "car-select", "aria-label": "من آية" });
  const toSel = h("select", { class: "car-select", "aria-label": "إلى آية" });
  const tafsirSel = h("select", { class: "car-field", "aria-label": "التفسير", "data-act": "car-tafsir" });
  const rateSel = h("select", { class: "car-field", "aria-label": "سرعة القراءة" });
  const sleepSel = h("select", { class: "car-field", "aria-label": "مؤقت النوم" });
  const cmdInput = h("input", { class: "car-field", type: "text", dir: "rtl", lang: "ar", "aria-label": "أمر صوتي أو مكتوب", placeholder: "اكتب أمرًا: وديني لتفسير سورة البقرة", "data-act": "car-command-input" });
  const cmdBtn = h("button", { type: "button", class: "car-chip", "data-act": "car-command" }, "نفّذ");

  root.append(
    h("div", { class: "car-stage" }, phaseEl, refEl, hudEl, ayahEl, tafsirLabel, tafsirEl, heardEl, replyEl, notice),
    h("div", { class: "car-controls" }, nextBtn, playBtn, prevBtn),
    h("div", { class: "car-controls" }, repeatBtn, wakeBtn, talkBtn),
    recChips,
    h("div", { class: "car-pick" },
      h("label", {}, h("span", { text: "السورة" }), sSel),
      h("label", {}, h("span", { text: "من آية" }), fromSel),
      h("label", {}, h("span", { text: "إلى آية" }), toSel),
      h("label", {}, h("span", { text: "التفسير" }), tafsirSel),
      h("label", {}, h("span", { text: "السرعة" }), rateSel),
      h("label", {}, h("span", { text: "النوم" }), sleepSel)),
    h("form", { class: "car-command", "data-act": "car-command-form" }, cmdInput, cmdBtn));

  for (const [key, r] of Object.entries(RECITERS)) {
    const b = h("button", { type: "button", class: "car-chip", role: "radio", "data-reciter": key, "aria-checked": String(key === S.reciter), onclick: () => { S.reciter = key; for (const c of recChips.children) c.setAttribute("aria-checked", String(c.dataset.reciter === key)); hud(); if (S.running) restart(); } }, r.name);
    recChips.append(b);
  }
  for (const [value, label] of [[0.85, "٠٫٨٥"], [1, "١"], [1.15, "١٫١٥"], [1.3, "١٫٣"]]) rateSel.append(h("option", { value }, label));
  rateSel.value = "1";
  for (const [value, label] of [["0", "بدون"], ["5", "٥ د"], ["10", "١٠ د"], ["15", "١٥ د"]]) sleepSel.append(h("option", { value }, label));
  function sourceName() { return SOURCES.find((s) => s.slug === S.tafsir)?.name || "الميسر"; }
  function hud() { hudEl.textContent = `${RECITERS[S.reciter].name} · ${sourceName()}`; }
  function phase(name, label) { phaseEl.dataset.phase = name; phaseEl.textContent = label; }
  function showText(el, text) { el.hidden = !text; el.textContent = text || ""; }

  function say(msg) { notice.hidden = !msg; notice.textContent = msg || ""; }
  function wait(ms, my) {
    return new Promise((resolve) => {
      const done = () => { clearTimeout(t); S.waiters.delete(done); resolve(); };
      const t = setTimeout(done, ms);
      S.waiters.add(done);
    });
  }
  function flush() { for (const fn of [...S.waiters]) fn(); }

  function setRanges() {
    const n = count(S.s);
    for (const sel of [fromSel, toSel]) sel.replaceChildren(...Array.from({ length: n }, (_, i) => h("option", { value: i + 1 }, toAr(i + 1))));
    S.from = 1;
    S.to = n;
    fromSel.value = "1";
    toSel.value = String(n);
    S.idx = 1;
    show(S.idx);
  }
  function show(a) {
    refEl.textContent = refLabel(S.s, a);
    ayahEl.textContent = ayahText(S.s, a);
    tafsirEl.textContent = "";
    tafsirLabel.hidden = true;
  }
  loadQuran().then(() => {
    sSel.append(...Q.names.map((n, i) => h("option", { value: i + 1 }, `${toAr(i + 1)}. ${n}`)));
    tafsirSel.append(...SOURCES.map((s) => h("option", { value: s.slug }, s.name)));
    tafsirSel.value = S.tafsir;
    S.s = 1;
    setRanges();
    hud();
  });
  tafsirSel.addEventListener("change", () => { S.tafsir = tafsirSel.value; hud(); });
  rateSel.addEventListener("change", () => { S.rate = Number(rateSel.value) || 1; });
  sleepSel.addEventListener("change", () => {
    clearTimeout(S.sleepTimer);
    const min = Number(sleepSel.value);
    if (min) S.sleepTimer = setTimeout(() => { stop(); say("انتهى مؤقت النوم"); }, min * 60000);
  });
  sSel.addEventListener("change", () => { stop(); S.s = Number(sSel.value); setRanges(); });
  fromSel.addEventListener("change", () => { stop(); S.from = Number(fromSel.value); if (S.to < S.from) { S.to = S.from; toSel.value = String(S.to); } S.idx = S.from; show(S.idx); });
  toSel.addEventListener("change", () => { stop(); S.to = Number(toSel.value); if (S.to < S.from) { S.from = S.to; fromSel.value = String(S.from); } if (S.idx > S.to) S.idx = S.to; });

  async function acquire() {
    if (!("wakeLock" in navigator)) { say("اترك الشاشة مفتوحة"); return; }
    try { S.wake = await navigator.wakeLock.request("screen"); S.wake.addEventListener?.("release", () => { S.wake = null; }); } catch { say("اترك الشاشة مفتوحة"); }
  }
  function release() { try { S.wake?.release(); } catch {} S.wake = null; }

  function playAudio(url, my) {
    return new Promise((resolve) => {
      let tries = 0;
      const cleanup = () => { audio.removeEventListener("ended", onEnd); audio.removeEventListener("error", onErr); S.waiters.delete(cancel); };
      const onEnd = () => { cleanup(); resolve(true); };
      const start = () => {
        audio.src = url;
        const p = audio.play();
        if (p && p.catch) p.catch(() => onErr());
      };
      const onErr = () => {
        if (my !== S.token) { cleanup(); resolve(false); return; }
        tries += 1;
        if (tries < 2) start();
        else { cleanup(); say("تعذّر تحميل التلاوة لهذه الآية، ننتقل إلى التالية."); resolve(false); }
      };
      const cancel = () => { if (my !== S.token) { cleanup(); resolve(false); } };
      S.waiters.add(cancel);
      audio.addEventListener("ended", onEnd);
      audio.addEventListener("error", onErr);
      start();
    });
  }

  function arVoice() {
    const voices = speechSynthesis.getVoices();
    return voices.find((v) => /^ar/i.test(v.lang)) || null;
  }
  async function voiceReady() {
    if (!("speechSynthesis" in window)) return null;
    let v = arVoice();
    if (v) return v;
    await new Promise((r) => { const t = setTimeout(r, 600); speechSynthesis.addEventListener?.("voiceschanged", () => { clearTimeout(t); r(); }, { once: true }); });
    return arVoice();
  }
  async function speak(textValue, my) {
    const voice = await voiceReady();
    if (my !== S.token) return;
    if (!voice) {
      say("لا يتوفر صوت عربي في جهازك — عُرض التفسير كتابةً");
      await wait(6000, my);
      return;
    }
    await new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(textValue);
      u.lang = "ar-SA";
      u.voice = voice;
      u.rate = S.rate || 1;
      const done = () => { S.waiters.delete(cancel); clearTimeout(guard); resolve(); };
      const cancel = () => { if (my !== S.token) { speechSynthesis.cancel(); done(); } };
      const guard = setTimeout(done, 45000);
      S.waiters.add(cancel);
      u.onend = done;
      u.onerror = done;
      speechSynthesis.speak(u);
    });
  }

  function meta() {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: `${surahName(S.s)} · آية ${S.idx}`, artist: RECITERS[S.reciter].name, album: "تَفَسَر · وضع السيارة" });
      navigator.mediaSession.setActionHandler("play", () => start());
      navigator.mediaSession.setActionHandler("pause", () => stop());
      navigator.mediaSession.setActionHandler("nexttrack", () => step(1));
      navigator.mediaSession.setActionHandler("previoustrack", () => step(-1));
    } catch {}
  }

  async function loop(my) {
    while (my === S.token && S.idx <= S.to) {
      const a = S.idx;
      show(a);
      say("");
      phase("tilawa", "التلاوة");
      meta();
      if (a < S.to) { const pre = new Audio(); pre.preload = "auto"; pre.src = audioUrl(S.reciter, S.s, a + 1); }
      await playAudio(audioUrl(S.reciter, S.s, a), my);
      if (my !== S.token) return;
      await wait(1200, my);
      if (my !== S.token) return;
      phase("tafsir", "التفسير");
      try {
        const t = await getTafsir(S.tafsir, S.s, a);
        if (my !== S.token) return;
        if (t.text) {
          const short = shortTafsir(t.text);
          tafsirLabel.hidden = false;
          tafsirEl.textContent = short;
          await speak(short, my);
        }
      } catch {
        say("تعذّر جلب التفسير الآن — حاول لاحقًا");
      }
      if (my !== S.token) return;
      await wait(800, my);
      if (my !== S.token) return;
      S.idx += 1;
    }
    if (my === S.token) {
      S.running = false;
      playBtn.innerHTML = icon(true);
      playBtn.setAttribute("aria-label", "تشغيل");
      release();
      S.idx = S.from;
      say("انتهى المقطع. اضغط تشغيل للإعادة.");
    }
  }
  function start() {
    if (S.running) return;
    S.running = true;
    S.token += 1;
    playBtn.innerHTML = icon(false);
    playBtn.setAttribute("aria-label", "إيقاف");
    acquire();
    loop(S.token);
  }
  function stop() {
    S.running = false;
    S.token += 1;
    try { audio.pause(); } catch {}
    try { speechSynthesis.cancel(); } catch {}
    flush();
    playBtn.innerHTML = icon(true);
    playBtn.setAttribute("aria-label", "تشغيل");
    release();
  }
  function restart() { stop(); start(); }
  function step(d) {
    const next = Math.min(S.to, Math.max(S.from, S.idx + d));
    const was = S.running;
    stop();
    S.idx = next;
    show(S.idx);
    if (was) start();
  }
  function chime() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
      osc.onended = () => ctx.close();
    } catch {}
  }
  function findSurah(label) {
    if (!label) return 0;
    const fold = (s) => normalise(s).replace(/ة/g, "ه").replace(/^ال/, "");
    const n = fold(label);
    for (let i = 0; i < (Q.names || []).length; i += 1) if (fold(Q.names[i]) === n) return i + 1;
    return surahByName(label);
  }
  async function runCommand(text, resume) {
    const cmd = parseCarCommand(text);
    showText(heardEl, text);
    const reply = (msg) => { showText(replyEl, msg); speak(msg, S.token); };
    if (cmd.type === "pause") { stop(); showText(replyEl, "توقفت التلاوة."); return; }
    if (cmd.type === "resume") { start(); return; }
    if (cmd.type === "next") { step(1); return; }
    if (cmd.type === "prev") { step(-1); return; }
    if (cmd.type === "repeat" || cmd.type === "repeat-tafsir") { const on = true; stop(); if (on) start(); return; }
    if (cmd.type === "reciter" && RECITERS[cmd.id]) {
      S.reciter = cmd.id;
      for (const c of recChips.children) c.setAttribute("aria-checked", String(c.dataset.reciter === cmd.id));
      hud();
      showText(replyEl, `الشيخ: ${RECITERS[cmd.id].name}`);
      if (S.running) restart();
      return;
    }
    if (cmd.type === "tafsir") {
      S.tafsir = cmd.id;
      tafsirSel.value = cmd.id;
      hud();
      showText(replyEl, `التفسير: ${sourceName()}`);
      return;
    }
    if (cmd.type === "go") {
      const s = cmd.surah ? findSurah(cmd.surah) : S.s;
      if (!s) { showText(replyEl, "ما وجدت هذه السورة."); return; }
      stop();
      S.s = s;
      sSel.value = String(s);
      setRanges();
      if (cmd.ayah && cmd.ayah >= 1 && cmd.ayah <= count(s)) { S.from = cmd.ayah; S.idx = cmd.ayah; fromSel.value = String(cmd.ayah); }
      show(S.idx);
      showText(replyEl, `سورة ${surahName(S.s)}، الآية ${toAr(S.idx)}`);
      start();
      return;
    }
    if (cmd.type === "explain") {
      phase("tafsir", "التفسير");
      try {
        const t = await getTafsir(S.tafsir, S.s, S.idx);
        const short = t.text ? shortTafsir(t.text) : "";
        tafsirEl.textContent = short;
        tafsirLabel.hidden = !short;
        if (short) await speak(short, S.token);
      } catch { say("تعذّر جلب التفسير الآن — حاول لاحقًا"); }
      if (resume) start();
      return;
    }
    if (cmd.type === "dalil") {
      const q = cmd.q || text;
      try {
        const cur = await loadCurated();
        const hit = searchTopics(q, cur);
        if (hit.kind === "topic") {
          const ref = hit.topic.verses[0].ref.split(":").map(Number);
          showText(replyEl, `الاستدلال: ${hit.topic.scope || hit.topic.title}`);
          stop();
          S.s = ref[0];
          sSel.value = String(ref[0]);
          setRanges();
          S.idx = ref[1];
          S.from = ref[1];
          fromSel.value = String(ref[1]);
          show(S.idx);
          await speak(`الاستدلال: ${hit.topic.scope || hit.topic.title}`, S.token);
          start();
          return;
        }
      } catch {}
      showText(replyEl, "ما وجدت استدلالًا معتمدًا لهذا الطلب.");
      return;
    }
    if (cmd.type === "none") {
      const question = String(text || "").trim();
      if (!question) return;
      showText(replyEl, "جاري التحقق…");
      try {
        await loadQuran();
        const uthmaniText = ayahText(S.s, S.idx);
        const allowlistedTafsirs = await collectAllowlistedTafsirs([{ s: S.s, a: S.idx, text: uthmaniText }]);
        const ai = await askCarQaWithAI({
          question,
          ayahRef: `${S.s}:${S.idx}`,
          uthmaniText,
          allowlistedTafsirs
        });
        if (ai.ok && ai.result.spokenAnswer) {
          const spoken = ai.result.citedSource ? `${ai.result.spokenAnswer} المصدر: ${ai.result.citedSource}` : ai.result.spokenAnswer;
          showText(replyEl, spoken);
          await speak(spoken, S.token);
          return;
        }
        const t = await getTafsir(S.tafsir, S.s, S.idx);
        const short = t.text ? shortTafsir(t.text) : "";
        const fallback = short || `تعذّر الجواب الآن. ${refLabel(S.s, S.idx)}`;
        showText(replyEl, fallback);
        if (short) await speak(short, S.token);
      } catch {
        say("تعذّر جلب التفسير الآن — حاول لاحقًا");
      }
    }
  }
  let recog = null;
  function ensureRecog() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    if (recog) return recog;
    recog = new SR();
    recog.lang = "ar-SA";
    recog.continuous = true;
    recog.interimResults = false;
    recog.onresult = (event) => {
      let said = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) if (event.results[i].isFinal) said += `${event.results[i][0].transcript} `;
      if (S.manual) { S.manual = false; runCommand(said, S.running); return; }
      const folded = normalise(said).replace(/ة/g, "ه");
      if (/تفسر|يا تفسر/.test(folded)) {
        const was = S.running;
        stop();
        chime();
        phase("hear", "أسمعك الآن…");
        const rest = folded.replace(/يا تفسر|تفسر/g, " ").trim();
        if (rest) runCommand(rest, was);
      }
    };
    recog.onerror = () => { say("تعذّر الاستماع. يمكنك كتابة الأمر."); };
    recog.onend = () => { if (S.listening) { try { recog.start(); } catch {} } };
    return recog;
  }
  wakeBtn.addEventListener("click", () => {
    S.listening = !S.listening;
    wakeBtn.setAttribute("aria-pressed", String(S.listening));
    wakeBtn.textContent = S.listening ? "أوقف الاستماع" : "قل: تفسّر";
    if (!S.listening) { try { recog?.stop(); } catch {} return; }
    const rec = ensureRecog();
    if (!rec) { S.listening = false; wakeBtn.setAttribute("aria-pressed", "false"); wakeBtn.textContent = "قل: تفسّر"; say("التعرف على الكلام غير متاح في هذا المتصفح. اكتب الأمر في الصندوق."); return; }
    try { rec.start(); phase("hear", "أسمعك الآن…"); } catch { say("تعذّر تشغيل الميكروفون. اكتب الأمر في الصندوق."); }
  });
  talkBtn.addEventListener("click", () => {
    const rec = ensureRecog();
    if (!rec) { say("التعرف على الكلام غير متاح. اكتب الأمر ثم اضغط «نفّذ»."); cmdInput.focus(); return; }
    S.manual = true;
    phase("hear", "أسمعك الآن…");
    try { rec.start(); } catch { S.manual = false; say("تعذّر تشغيل الميكروفون."); }
  });
  const submitCmd = (event) => { event?.preventDefault(); const text = cmdInput.value.trim(); if (text) runCommand(text, S.running); };
  cmdBtn.addEventListener("click", submitCmd);
  root.querySelector("[data-act=car-command-form]").addEventListener("submit", submitCmd);
  playBtn.addEventListener("click", () => (S.running ? stop() : start()));
  nextBtn.addEventListener("click", () => step(1));
  prevBtn.addEventListener("click", () => step(-1));
  repeatBtn.addEventListener("click", () => { const on = true; stop(); if (on) start(); });
  root.addEventListener("keydown", (e) => {
    if (e.target.matches("select")) return;
    if (e.code === "Space") { e.preventDefault(); S.running ? stop() : start(); }
    else if (e.key === "ArrowLeft") step(1);
    else if (e.key === "ArrowRight") step(-1);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { try { speechSynthesis.cancel(); } catch {} }
    else if (S.running && !S.wake) acquire();
  });
  return { show() {}, leave() { stop(); } };
}
