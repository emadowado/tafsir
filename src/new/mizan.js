import { h, segmented, toast, setLastVerdict } from "./util.js";
import { loadQuran, text as ayahText, Q, name as surahName, count } from "./data.js";
import { verify, conciseFrom, omitCritical } from "./engine.js";
import { getRaw } from "./tafsir.js";
import { sentencesOf, normalise } from "../../scripts/new-common.mjs";
import { renderResult } from "./ui.js";
import { ocrImage } from "./ocr.js";
import { enhanceWithAi } from "./tafsir-ai-client.js";

export function mount(root, api) {
  const modes = h("div", { class: "seg", "data-role": "modes" });
  const area = h("textarea", { class: "input big", rows: 5, dir: "rtl", lang: "ar", placeholder: "الصق آية أو تفسيرًا تريد التحقّق منه…", "aria-label": "النص المراد التحقق منه", maxlength: 6000 });
  const hint = h("p", { class: "caption", text: "يُطابق نص الآية أولًا مع المصحف الموثّق، ثم يُراجع الادّعاء على التفاسير الستة المعتمدة." });
  const chips = h("div", { class: "chips", "aria-label": "أمثلة جاهزة" });
  const run = h("button", { type: "button", class: "btn primary", "data-act": "verify" }, "تحقّق");
  const out = h("div", { class: "result-host", "aria-live": "polite" });
  const body = h("div", { class: "mode-body" });

  const textPane = h("div", { class: "pane", "data-pane": "text" });
  const imgInput = h("input", { type: "file", accept: "image/*", class: "visually-hidden", id: `img-${Math.random().toString(36).slice(2)}` });
  const drop = h("label", { class: "drop", for: imgInput.id, tabindex: 0 }, h("strong", {}, "اختر صورة أو اسحبها هنا أو الصقها"), h("span", { class: "caption" }, "تُقرأ الصورة داخل جهازك فقط ولا تغادره. القراءة الآلية تفقد التشكيل غالبًا، فراجع النص قبل التحقق."));
  const prog = h("div", { class: "progress", hidden: true, role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": 0 }, h("i"));
  const progText = h("p", { class: "caption", "aria-live": "polite" });
  const preview = h("img", { class: "ocr-preview", alt: "", hidden: true });
  const imgPane = h("div", { class: "pane", "data-pane": "image", hidden: true }, drop, imgInput, prog, progText, preview);

  const mediaInput = h("input", { type: "file", accept: "audio/*,video/*", class: "input", "aria-label": "اختر ملفًا صوتيًا أو مرئيًا" });
  const mediaHost = h("div", { class: "media-host" });
  const speechNote = h("p", { class: "notice", hidden: true, role: "status" });
  const listenBtn = h("button", { type: "button", class: "btn", "data-act": "listen" }, "ابدأ الاستماع");
  const micBtn = h("button", { type: "button", class: "btn ghost", "data-act": "mic" }, "الميكروفون فقط");
  const audioPane = h("div", { class: "pane", "data-pane": "media", hidden: true },
    h("p", { class: "caption", text: "المتصفحات لا تفرّغ الملفات صوتيًا مباشرة: شغّل المقطع بصوت عالٍ ثم اضغط «ابدأ الاستماع» ليلتقط الميكروفون الصوت." }),
    mediaInput, mediaHost, h("div", { class: "row" }, listenBtn, micBtn), speechNote);

  const sheet = h("div", { class: "mizan-sheet" }, modes, area, body);
  const examples = h("div", { class: "mizan-examples" }, h("p", { class: "examples-label", text: "أمثلة" }), chips);
  textPane.append();
  body.append(textPane, imgPane, audioPane);
  root.append(sheet, examples, h("div", { class: "row between mizan-run" }, hint, run), out);

  const seg = segmented(modes, [["text", "نص"], ["image", "صورة"], ["media", "صوت / فيديو"]], "text", (m) => {
    textPane.hidden = m !== "text";
    imgPane.hidden = m !== "image";
    audioPane.hidden = m !== "media";
    if (m === "media") speechState();
  }, "نوع المدخل");

  let source = "text";
  async function go() {
    run.disabled = true;
    out.setAttribute("aria-busy", "true");
    out.replaceChildren(h("p", { class: "caption", text: "جاري التحقق…" }));
    try {
      const local = await verify(area.value, { source });
      if (!local.empty && String(local.claim || "").trim()) {
        out.replaceChildren(h("p", { class: "caption ai-wait", text: "جاري التحقق…" }));
      }
      const result = await enhanceWithAi(local);
      renderResult(out, result, api);
      if (result.verdict && !result.empty) {
        const { toLastVerdict } = await import("./engine.js");
        if ((result.verses || []).length) setLastVerdict(toLastVerdict(result));
      }
    } catch (error) {
      out.replaceChildren(h("p", { class: "notice", role: "alert", text: "تعذّر إكمال التحقق. حاول مجددًا." }));
      console.warn(error);
    } finally {
      run.disabled = false;
    }
  }
  run.addEventListener("click", () => { go(); });
  area.addEventListener("input", () => { if (seg.get() === "text") source = "text"; });
  area.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") go(); });

  async function presets() {
    await loadQuran();
    const ayah = ayahText(112, 1);
    const words = ayah.split(" ");
    const surahWords = [...new Set(Q.surahs[111].join(" ").split(" "))];
    const used = new Set(words.map(normalise));
    const swap = surahWords.find((w) => !used.has(normalise(w)) && normalise(w).length > 2) || "مختلف";
    const red = [...words.slice(0, -1), swap].join(" ");
    let green = `${ayah} — الله الأحد المنفرد بالكمال الذي لا نظير له`;
    try {
      const saadi = await getRaw("ar-tafseer-al-saddi", 112, 1);
      const sent = sentencesOf(saadi.replace(/\{[^}]*\}/g, " ")).find((x) => x.split(/\s+/).length >= 8);
      const short = sent && conciseFrom(sent);
      if (short) green = `${ayah} — ${short}`;
    } catch {}
    const yellow = "لا تقربوا الصلاة";
    let cond = null;
    try {
      const muy = await getRaw("ar-tafsir-muyassar", 4, 59);
      cond = omitCritical(muy);
    } catch {}
    const defs = [["تفسير صحيح", green], ["تفسير ناقص", yellow], ["تفسير خاطئ", red]];
    if (cond) defs.push(["ناقص بشرط", cond]);
    chips.replaceChildren(...defs.map(([label, value], i) => h("button", { type: "button", class: "chip btn-chip", "data-preset": `p${i + 1}`, disabled: value ? null : true, onclick: () => { seg.set("text"); source = "text"; area.value = value; go(); } }, label)));
  }
  chips.replaceChildren(...["تفسير صحيح", "تفسير ناقص", "تفسير خاطئ"].map((label, i) => h("button", { type: "button", class: "chip btn-chip", "data-preset": `p${i + 1}`, disabled: true }, label)));
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 600));
  idle(() => presets().catch(() => chips.replaceChildren(h("span", { class: "caption", text: "تعذّر تحميل الأمثلة." }))), { timeout: 2500 });

  async function runOcr(file) {
    if (!file) return;
    prog.hidden = false;
    preview.hidden = false;
    preview.src = URL.createObjectURL(file);
    progText.textContent = "جارٍ التحضير…";
    try {
      const text = await ocrImage(file, (p, status) => {
        p = Math.min(p, 0.99);
        prog.firstChild.style.transform = `scaleX(${p})`;
        prog.setAttribute("aria-valuenow", String(Math.round(p * 100)));
        progText.textContent = `${status} ${Math.round(p * 100)}٪`.replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
      });
      area.value = text.trim();
      source = "ocr";
      progText.textContent = "تم استخراج النص — عدّل النص ثم تحقّق.";
      prog.firstChild.style.transform = "scaleX(1)";
      prog.setAttribute("aria-valuenow", "100");
      area.focus();
    } catch (error) {
      console.warn(error);
      progText.textContent = "تعذّر قراءة الصورة. يمكنك كتابة النص يدويًا.";
    }
  }
  imgInput.addEventListener("change", () => runOcr(imgInput.files[0]));
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); runOcr(e.dataTransfer.files[0]); });
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); imgInput.click(); } });
  document.addEventListener("paste", (e) => {
    if (root.closest("[hidden]") || seg.get() !== "image") return;
    const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/"));
    if (file) runOcr(file);
  });

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function speechState() {
    if (SR) { speechNote.hidden = true; return; }
    speechNote.hidden = false;
    speechNote.textContent = "التعرّف على الكلام غير متاح في هذا المتصفح. اكتب النص أو الصقه في الصندوق أدناه ثم اضغط «تحقّق».";
    listenBtn.disabled = true;
    micBtn.disabled = true;
  }
  mediaInput.addEventListener("change", () => {
    const file = mediaInput.files[0];
    mediaHost.replaceChildren();
    if (!file) return;
    const tag = file.type.startsWith("video/") ? "video" : "audio";
    mediaHost.append(h(tag, { controls: true, src: URL.createObjectURL(file), class: "media", preload: "metadata" }));
    speechState();
  });
  let rec = null;
  function listen() {
    if (!SR) { speechState(); return; }
    if (rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = "ar-SA";
    rec.continuous = true;
    rec.interimResults = false;
    let acc = area.value ? `${area.value} ` : "";
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) if (e.results[i].isFinal) acc += `${e.results[i][0].transcript} `;
      area.value = acc.trim();
      source = "speech";
    };
    rec.onend = () => { rec = null; listenBtn.textContent = "ابدأ الاستماع"; toast("تم استخراج النص من الصوت — راجعه"); speechNote.hidden = false; speechNote.textContent = "تم استخراج النص من الصوت — راجعه قبل التحقق."; };
    rec.onerror = () => { speechNote.hidden = false; speechNote.textContent = "تعذّر الوصول إلى الميكروفون. اكتب النص يدويًا."; };
    rec.start();
    listenBtn.textContent = "إيقاف الاستماع";
  }
  listenBtn.addEventListener("click", listen);
  micBtn.addEventListener("click", listen);

  return {
    async openRef(ref) {
      await loadQuran();
      const [s, a] = ref.split(":").map(Number);
      if (!s || !a || s > 114 || a > count(s)) return;
      area.value = ayahText(s, a);
      source = "text";
      go();
    },
    focus() { if (!matchMedia("(pointer: coarse)").matches) area.focus({ preventScroll: true }); }
  };
}
export { surahName };
