import { h, segmented, toAr, mulberry32, shuffle, downloadBlob, canvasBlob, toast } from "./util.js";
import { loadQuran, Q, text as ayahText, count, refLabel, name as surahName } from "./data.js";
import { getTafsir } from "./tafsir.js";
import { sentencesOf, normalise, ALLOWED } from "../../scripts/new-common.mjs";
import { renderQuiz } from "./cards.js";

const LETTERS = ["أ", "ب", "ج", "د"];
const MAX_RANGE = 15;

async function loadItems(s, from, to) {
  const items = [];
  const list = [];
  for (let a = from; a <= to; a += 1) list.push(a);
  await Promise.all(list.map(async (a) => {
    let slug = "ar-tafsir-muyassar";
    let t = null;
    try { t = await getTafsir(slug, s, a); } catch {}
    if (!t || !t.text) {
      slug = "ar-tafseer-al-saddi";
      try { t = await getTafsir(slug, s, a); } catch { t = null; }
    }
    const sents = t && t.text ? sentencesOf(t.text.replace(/\s+/g, " ")).filter((x) => x.split(" ").length >= 5 && x.length <= 220 && !/[{}\[\]]/.test(x)) : [];
    items.push({ a, text: ayahText(s, a), words: ayahText(s, a).split(/\s+/), sents, source: ALLOWED[slug], slug, tafsir: t ? t.text : "" });
  }));
  return items.sort((x, y) => x.a - y.a);
}

export function buildQuestions(s, items, seed) {
  const rnd = mulberry32(seed * 7919 + s * 131 + items[0].a);
  const used = new Set();
  const norm = normalise;
  const allSents = items.flatMap((it) => it.sents.map((t) => ({ t, a: it.a, source: it.source })));
  const makeA = () => {
    const cands = shuffle(items.filter((it) => it.sents.length), rnd);
    for (const it of cands) {
      const key = `A${it.a}`;
      if (used.has(key)) continue;
      const correct = it.sents[Math.floor(rnd() * it.sents.length)];
      const seen = new Set([norm(correct)]);
      const dis = [];
      for (const d of shuffle(allSents.filter((x) => x.a !== it.a), rnd)) {
        const k = norm(d.t);
        if (seen.has(k) || k.includes(norm(correct)) || norm(correct).includes(k)) continue;
        seen.add(k);
        dis.push(d.t);
        if (dis.length === 3) break;
      }
      if (dis.length < 3) continue;
      used.add(key);
      const options = shuffle([correct, ...dis], rnd);
      return { type: "tafsir", prompt: `أي العبارات التالية من تفسير ${it.source} لهذه الآية؟`, question: it.text, quranQuestion: true, options, correct: options.indexOf(correct), a: it.a, source: it.source, excerpt: correct };
    }
    return null;
  };
  const makeB = () => {
    const cands = shuffle(items.filter((it) => it.words.length >= 4), rnd);
    const pool = [...new Set(Q.surahs[s - 1].join(" ").split(/\s+/))];
    for (const it of cands) {
      const key = `B${it.a}`;
      if (used.has(key)) continue;
      const last = it.words[it.words.length - 1];
      const seen = new Set([norm(last)]);
      const dis = [];
      for (const w of shuffle(pool, rnd)) {
        const k = norm(w);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        dis.push(w);
        if (dis.length === 3) break;
      }
      if (dis.length < 3) continue;
      used.add(key);
      const options = shuffle([last, ...dis], rnd);
      return { type: "complete", prompt: "أكمل الآية", question: `${it.words.slice(0, -1).join(" ")} ـــــ`, quranQuestion: true, options, correct: options.indexOf(last), a: it.a, source: it.source, excerpt: it.sents[0] || "" };
    }
    return null;
  };
  const makeC = () => {
    const cands = shuffle(items.filter((it) => it.words.length >= 4), rnd);
    for (const it of cands) {
      const key = `C${it.a}`;
      if (used.has(key)) continue;
      const len = Math.min(it.words.length, 4 + Math.floor(rnd() * 3));
      const start = Math.floor(rnd() * (it.words.length - len + 1));
      const frag = it.words.slice(start, start + len).join(" ");
      const fn = norm(frag);
      if (items.some((o) => o.a !== it.a && norm(o.text).includes(fn))) continue;
      const others = shuffle(items.filter((o) => o.a !== it.a), rnd).slice(0, 3).map((o) => o.a);
      if (others.length < 2) continue;
      used.add(key);
      const nums = shuffle([it.a, ...others], rnd);
      return { type: "locate", prompt: "في أي آية وردت هذه العبارة؟", question: frag, quranQuestion: true, options: nums.map((n) => `آية ${toAr(n)}`), optionNums: nums, correct: nums.indexOf(it.a), a: it.a, source: it.source, excerpt: it.sents[0] || "" };
    }
    return null;
  };
  const makers = { A: makeA, B: makeB, C: makeC };
  const order = ["A", "B", "C", "A", "B", "C", "A", "B", "C", "A"].slice(0, 10);
  const first = shuffle(["A", "B", "C"], rnd);
  const seq = [...first, ...shuffle(["A", "B", "C"], rnd)];
  const out = [];
  for (const k of [...seq, ...order]) {
    if (out.length === 5) break;
    const q = makers[k]();
    if (q) out.push(q);
  }
  if (out.length < 5 || new Set(out.map((q) => q.type)).size < 3) return null;
  return out;
}

export function mount(root, api) {
  const sSel = h("select", { class: "input", "aria-label": "السورة" });
  const fromSel = h("select", { class: "input", "aria-label": "من آية" });
  const toSel = h("select", { class: "input", "aria-label": "إلى آية" });
  const gen = h("button", { type: "button", class: "btn primary", "data-act": "quiz-gen" }, "أنشئ المسابقة");
  const msg = h("p", { class: "notice", hidden: true, role: "status" });
  const stage = h("div", { class: "quiz-stage", "aria-live": "polite" });
  const storyBox = h("div", { class: "story-box", hidden: true });
  root.append(
    h("div", { class: "form-grid three" },
      h("label", {}, h("span", { class: "caption", text: "السورة" }), sSel),
      h("label", {}, h("span", { class: "caption", text: "من آية" }), fromSel),
      h("label", {}, h("span", { class: "caption", text: "إلى آية (حتى ١٥ آية)" }), toSel)),
    h("div", { class: "row" }, gen, h("span", { class: "caption", text: "الأسئلة من نص المصحف وتفسير الميسر حرفيًا، بلا توليد." })),
    msg, stage, storyBox);

  loadQuran().then(() => {
    sSel.append(...Q.names.map((n, i) => h("option", { value: i + 1 }, `${toAr(i + 1)}. ${n}`)));
    sSel.value = "112";
    fill();
  });
  function fill() {
    const n = count(Number(sSel.value));
    for (const sel of [fromSel, toSel]) sel.replaceChildren(...Array.from({ length: n }, (_, i) => h("option", { value: i + 1 }, toAr(i + 1))));
    fromSel.value = "1";
    toSel.value = String(Math.min(n, 15));
  }
  sSel.addEventListener("change", fill);

  let qs = [];
  let refreshPreview = null;
  stage.addEventListener("click", () => setTimeout(() => refreshPreview?.(), 0));
  let cur = 0;
  let score = 0;
  let sNum = 112;
  let seed = 1;
  let answered = [];
  const cfg = { theme: "light", mode: "answer" };

  async function start() {
    msg.hidden = true;
    sNum = Number(sSel.value);
    const from = Number(fromSel.value);
    let to = Number(toSel.value);
    if (to < from) { msg.hidden = false; msg.textContent = "رتّب الآيات: «إلى» يجب أن تكون بعد «من»."; return; }
    if (to - from + 1 > MAX_RANGE) { to = from + MAX_RANGE - 1; toSel.value = String(to); msg.hidden = false; msg.textContent = "الحد الأعلى ١٥ آية؛ اقتُصر النطاق."; }
    gen.disabled = true;
    stage.replaceChildren(h("p", { class: "caption", text: "جارٍ تجهيز الأسئلة من التفسير…" }));
    try {
      const items = await loadItems(sNum, from, to);
      let built = null;
      for (let tries = 0; tries < 6 && !built; tries += 1) { built = buildQuestions(sNum, items, seed + tries); }
      seed += 1;
      if (!built) {
        stage.replaceChildren();
        msg.hidden = false;
        msg.textContent = "هذا النطاق لا يكفي لخمسة أسئلة متنوعة. وسّع نطاق الآيات ثم أعد المحاولة.";
        storyBox.hidden = true;
        return;
      }
      qs = built;
      cur = 0;
      score = 0;
      answered = qs.map(() => null);
      showQuestion(1);
      buildStory();
    } catch (error) {
      console.warn(error);
      stage.replaceChildren(h("p", { class: "notice", role: "alert", text: "تعذّر جلب التفسير الآن — حاول لاحقًا" }));
    } finally {
      gen.disabled = false;
    }
  }
  gen.addEventListener("click", start);

  function dots() {
    return h("div", { class: "dots", role: "img", "aria-label": `السؤال ${toAr(cur + 1)} من ${toAr(qs.length)}` }, ...qs.map((_, i) => h("i", { class: `${i === cur ? "now" : ""} ${answered[i] === true ? "ok" : answered[i] === false ? "bad" : ""}` })));
  }

  function showQuestion(dir) {
    if (cur >= qs.length) { summary(); return; }
    const q = qs[cur];
    const panel = h("section", { class: "qcard", "data-qtype": q.type, "data-qindex": cur });
    panel.append(dots(), h("p", { class: "caption", text: `${q.prompt}` }), h("div", { class: q.quranQuestion ? "jadwal quiz-matn" : "" }, h("p", { class: `q-text ${q.quranQuestion ? "quran" : ""}`, dir: "rtl", lang: "ar", text: q.question })));
    const list = h("div", { class: "options", role: "group", "aria-label": "الخيارات" });
    const fb = h("div", { class: "feedback", "aria-live": "polite" });
    q.options.forEach((opt, i) => {
      const btn = h("button", { type: "button", class: "option", "data-i": i }, h("b", { class: "letter", "aria-hidden": "true" }, LETTERS[i]), h("span", { class: "otext", dir: "rtl", lang: "ar" }, opt));
      btn.addEventListener("click", () => {
        if (answered[cur] !== null) return;
        const ok = i === q.correct;
        answered[cur] = ok;
        if (ok) score += 1;
        [...list.children].forEach((b, k) => { b.disabled = true; b.classList.toggle("is-correct", k === q.correct); b.classList.toggle("is-wrong", k === i && !ok); });
        const fbMatn = h("div", { class: "jadwal" }, h("blockquote", { class: "quran", dir: "rtl", lang: "ar", text: ayahText(sNum, q.a) }), h("p", { class: "caption", text: refLabel(sNum, q.a) }));
        const fbMargin = h("aside", { class: "spread-hashiya" }, q.excerpt ? h("blockquote", { class: "excerpt", dir: "rtl" }, `قال ${q.source}: ${q.excerpt}`, h("cite", {}, q.source)) : null);
        fb.replaceChildren(
          h("p", { class: `verdict-line ${ok ? "ok" : "bad"}`, text: ok ? "✓ إجابة صحيحة" : "✕ إجابة غير صحيحة" }),
          h("div", { class: "spread" }, h("div", { class: "spread-matn" }, fbMatn), fbMargin),
          h("button", { type: "button", class: "btn primary", "data-act": "quiz-next", onclick: () => { cur += 1; showQuestion(1); } }, cur + 1 >= qs.length ? "النتيجة" : "السؤال التالي"));
        stage.querySelector(".dots")?.replaceWith(dots());
        fb.querySelector("button")?.focus();
      });
      list.append(btn);
    });
    panel.append(list, fb);
    stage.replaceChildren(panel);
    panel.animate?.([{ opacity: 0, transform: `translateX(${-32 * dir}px)` }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(0.22,1,0.36,1)" });
    stage.querySelector(".option")?.focus({ preventScroll: true });
  }

  function summary() {
    stage.replaceChildren(h("section", { class: "qcard summary" },
      h("h3", { class: "block-title", text: "انتهت المسابقة" }),
      h("p", { class: "score", text: `${toAr(score)} من ${toAr(qs.length)}` }),
      h("p", { class: "caption", text: "لا ترتيب ولا لوحة صدارة؛ المقصود المراجعة والتثبيت." }),
      h("div", { class: "actions" }, h("button", { type: "button", class: "btn primary", onclick: start }, "مسابقة جديدة بأسئلة أخرى"))));
  }

  function buildStory() {
    storyBox.hidden = false;
    storyBox.replaceChildren();
    const modeEl = h("div");
    const themeEl = h("div");
    const list = h("div", { class: "actions" });
    const prev = h("div", { class: "story-preview" });
    storyBox.append(h("h3", { class: "block-title", text: "تصدير ستوري إنستغرام (١٠٨٠×١٩٢٠)" }), h("div", { class: "controls" }, h("div", { class: "ctl" }, modeEl), h("div", { class: "ctl" }, themeEl)), prev, list);
    const specFor = (q, i) => ({ theme: cfg.theme, n: i + 1, total: qs.length, prompt: q.prompt, question: q.question, quranQuestion: q.quranQuestion, options: q.options, correct: q.correct, showAnswer: cfg.mode === "answer", excerpt: cfg.mode === "answer" ? { source: q.source, text: q.excerpt || ayahText(sNum, q.a), ref: refLabel(sNum, q.a) } : null });
    const file = (i) => `tafsir-quiz-${sNum}-${qs[i].a}-q${i + 1}-${cfg.mode === "answer" ? "answer" : "question"}.png`;
    async function renderPreview() {
      const canvas = await renderQuiz(specFor(qs[Math.min(cur, qs.length - 1)], Math.min(cur, qs.length - 1)));
      canvas.classList.add("card-canvas", "story-canvas");
      prev.replaceChildren(canvas);
    }
    segmented(modeEl, [["answer", "مع الجواب والتفسير"], ["question", "سؤال فقط"]], cfg.mode, (v) => { cfg.mode = v; renderPreview(); }, "نوع الستوري");
    segmented(themeEl, [["light", "فاتح"], ["dark", "داكن"]], cfg.theme, (v) => { cfg.theme = v; renderPreview(); }, "مظهر الستوري");
    qs.forEach((q, i) => list.append(h("button", { type: "button", class: "btn", "data-act": "story", "data-n": i + 1, onclick: async () => downloadBlob(await canvasBlob(await renderQuiz(specFor(q, i))), file(i)) }, `حمّل ستوري ${toAr(i + 1)}`)));
    list.append(h("button", { type: "button", class: "btn primary", "data-act": "story-all", onclick: async () => {
      for (let i = 0; i < qs.length; i += 1) {
        downloadBlob(await canvasBlob(await renderQuiz(specFor(qs[i], i))), file(i));
        await new Promise((r) => setTimeout(r, 350));
      }
      toast("تم تنزيل الأسئلة الخمسة");
    } }, "حمّل الكل"));
    refreshPreview = renderPreview;
    renderPreview();
  }
  return { show() {} };
}
export { surahName };
