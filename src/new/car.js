import { h, toAr } from "./util.js";
import { loadQuran, Q, RECITERS, audioUrl, text as ayahText, count, refLabel, name as surahName } from "./data.js";
import { getTafsir } from "./tafsir.js";
import { sentencesOf } from "../../scripts/new-common.mjs";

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
  const S = { reciter: "alafasy", s: 1, from: 1, to: 7, idx: 1, running: false, token: 0, waiters: new Set(), wake: null };
  const ayahEl = h("p", { class: "car-ayah quran", dir: "rtl", lang: "ar", "aria-live": "polite" }, "اضغط تشغيل للبدء");
  const refEl = h("p", { class: "car-ref" });
  const tafsirEl = h("p", { class: "car-tafsir", dir: "rtl", lang: "ar" });
  const tafsirLabel = h("p", { class: "car-label", hidden: true }, "التفسير الميسّر");
  const notice = h("p", { class: "car-notice", role: "status", "aria-live": "polite", hidden: true });
  const playBtn = h("button", { type: "button", class: "car-btn main", "data-act": "car-play", "aria-label": "تشغيل" });
  const prevBtn = h("button", { type: "button", class: "car-btn", "data-act": "car-prev", "aria-label": "السابق" }, "السابق");
  const nextBtn = h("button", { type: "button", class: "car-btn", "data-act": "car-next", "aria-label": "التالي" }, "التالي");
  const icon = (paused) => (paused
    ? '<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><path d="M17 11l22 13-22 13z" fill="currentColor"/></svg><span>تشغيل</span>'
    : '<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><path d="M14 11h7v26h-7zM27 11h7v26h-7z" fill="currentColor"/></svg><span>إيقاف</span>');
  playBtn.innerHTML = icon(true);
  const recChips = h("div", { class: "car-chips", role: "radiogroup", "aria-label": "القارئ" });
  const sSel = h("select", { class: "car-select", "aria-label": "السورة" });
  const fromSel = h("select", { class: "car-select", "aria-label": "من آية" });
  const toSel = h("select", { class: "car-select", "aria-label": "إلى آية" });

  root.append(
    h("div", { class: "car-stage" }, refEl, ayahEl, tafsirLabel, tafsirEl, notice),
    h("div", { class: "car-controls" }, nextBtn, playBtn, prevBtn),
    recChips,
    h("div", { class: "car-pick" },
      h("label", {}, h("span", { text: "السورة" }), sSel),
      h("label", {}, h("span", { text: "من آية" }), fromSel),
      h("label", {}, h("span", { text: "إلى آية" }), toSel)));

  for (const [key, r] of Object.entries(RECITERS)) {
    const b = h("button", { type: "button", class: "car-chip", role: "radio", "data-reciter": key, "aria-checked": String(key === S.reciter), onclick: () => { S.reciter = key; for (const c of recChips.children) c.setAttribute("aria-checked", String(c.dataset.reciter === key)); if (S.running) restart(); } }, r.name);
    recChips.append(b);
  }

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
    S.s = 1;
    setRanges();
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
      u.rate = 0.9;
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
      meta();
      if (a < S.to) { const pre = new Audio(); pre.preload = "auto"; pre.src = audioUrl(S.reciter, S.s, a + 1); }
      await playAudio(audioUrl(S.reciter, S.s, a), my);
      if (my !== S.token) return;
      await wait(1200, my);
      if (my !== S.token) return;
      try {
        const t = await getTafsir("ar-tafsir-muyassar", S.s, a);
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
  playBtn.addEventListener("click", () => (S.running ? stop() : start()));
  nextBtn.addEventListener("click", () => step(1));
  prevBtn.addEventListener("click", () => step(-1));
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
