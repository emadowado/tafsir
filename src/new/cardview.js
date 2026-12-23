import { h, segmented, state, downloadBlob, canvasBlob, toast, toAr } from "./util.js";
import { loadQuran, Q, text as ayahText, refLabel, name as surahName, count, SOURCES } from "./data.js";
import { getTafsir, makeExcerpt } from "./tafsir.js";
import { renderCard, SIZES, BANNER } from "./cards.js";
import { sentencesOf } from "../../scripts/new-common.mjs";

export function toolbarFor(canvasList, fileBase, size) {
  return canvasList;
}

export async function shareOrSave(canvas, filename) {
  const blob = await canvasBlob(canvas);
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return "share"; } catch (error) { if (error.name === "AbortError") return "abort"; }
  }
  if (navigator.clipboard && window.ClipboardItem) {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); toast("نُسخت الصورة إلى الحافظة"); return "clipboard"; } catch {}
  }
  downloadBlob(blob, filename);
  return "download";
}

export function mount(root, api) {
  const cfg = { mode: state.lastVerdict ? "last" : "manual", size: "x", theme: "light", len: "short", start: 0, s: 112, a: 1, src: SOURCES[0].slug };
  const modeEl = h("div");
  const sizeEl = h("div");
  const themeEl = h("div");
  const lenEl = h("div");
  const sSel = h("select", { class: "input", "aria-label": "السورة" });
  const aSel = h("select", { class: "input", "aria-label": "الآية" });
  const srcSel = h("select", { class: "input", "aria-label": "التفسير" }, ...SOURCES.map((x) => h("option", { value: x.slug }, x.name)));
  const startSel = h("select", { class: "input", "aria-label": "ابدأ من الجملة" });
  const manual = h("div", { class: "form-grid", hidden: cfg.mode !== "manual" },
    h("label", {}, h("span", { class: "caption", text: "السورة" }), sSel),
    h("label", {}, h("span", { class: "caption", text: "الآية" }), aSel),
    h("label", {}, h("span", { class: "caption", text: "التفسير" }), srcSel),
    h("label", {}, h("span", { class: "caption", text: "ابدأ من الجملة" }), startSel));
  const empty = h("div", { class: "notice", hidden: true }, "لا توجد نتيجة بعد. افتح بطاقة من الميزان أو الاستدلال، أو استخدم الوضع اليدوي.");
  const preview = h("div", { class: "card-preview jadwal", "aria-live": "polite" });
  const warn = h("p", { class: "notice", hidden: true, role: "status" });
  const actions = h("div", { class: "actions" });

  root.append(
    h("div", { class: "controls" },
      h("div", { class: "ctl" }, h("span", { class: "caption", text: "المحتوى" }), modeEl),
      h("div", { class: "ctl" }, h("span", { class: "caption", text: "المقاس" }), sizeEl),
      h("div", { class: "ctl" }, h("span", { class: "caption", text: "المظهر" }), themeEl),
      h("div", { class: "ctl" }, h("span", { class: "caption", text: "طول الاقتباس" }), lenEl)),
    manual, empty, warn, preview, actions);

  segmented(modeEl, [["last", "آخر نتيجة"], ["manual", "يدوي"]], cfg.mode, (v) => { cfg.mode = v; manual.hidden = v !== "manual"; render(); }, "المحتوى");
  segmented(sizeEl, Object.entries(SIZES).map(([k, v]) => [k, v.label]), cfg.size, (v) => { cfg.size = v; render(); }, "المقاس");
  segmented(themeEl, [["light", "فاتح"], ["dark", "داكن"]], cfg.theme, (v) => { cfg.theme = v; render(); }, "المظهر");
  segmented(lenEl, [["short", "قصير"], ["medium", "متوسط"]], cfg.len, (v) => { cfg.len = v; render(); }, "طول الاقتباس");

  loadQuran().then(() => {
    sSel.append(...Q.names.map((n, i) => h("option", { value: i + 1 }, `${toAr(i + 1)}. ${n}`)));
    sSel.value = String(cfg.s);
    fillAyahs();
    render();
  });
  function fillAyahs() {
    aSel.replaceChildren(...Array.from({ length: count(cfg.s) }, (_, i) => h("option", { value: i + 1 }, toAr(i + 1))));
    aSel.value = String(Math.min(cfg.a, count(cfg.s)));
    cfg.a = Number(aSel.value);
  }
  sSel.addEventListener("change", () => { cfg.s = Number(sSel.value); cfg.a = 1; cfg.start = 0; fillAyahs(); render(); });
  aSel.addEventListener("change", () => { cfg.a = Number(aSel.value); cfg.start = 0; render(); });
  srcSel.addEventListener("change", () => { cfg.src = srcSel.value; cfg.start = 0; render(); });
  startSel.addEventListener("change", () => { cfg.start = Number(startSel.value); render(); });

  const limit = () => (cfg.len === "short" ? 150 : 320);
  let token = 0;
  async function buildSpec() {
    if (cfg.mode === "manual") {
      const slug = cfg.src;
      let t;
      try { t = await getTafsir(slug, cfg.s, cfg.a); } catch { t = null; }
      const name = SOURCES.find((x) => x.slug === slug).name;
      let excerpt = null;
      if (t && t.text) {
        const sents = sentencesOf(t.text.replace(/\s+/g, " "));
        startSel.replaceChildren(...sents.slice(0, 40).map((_, i) => h("option", { value: i }, `الجملة ${toAr(i + 1)}`)));
        startSel.value = String(Math.min(cfg.start, Math.max(0, sents.length - 1)));
        const ex = makeExcerpt(t.text, limit(), Number(startSel.value));
        excerpt = { source: name, text: ex.text, truncated: ex.truncated, ref: refLabel(cfg.s, cfg.a) };
      }
      return { verdict: "info", label: "بطاقة تفسير", claim: "", verses: [{ text: ayahText(cfg.s, cfg.a), ref: refLabel(cfg.s, cfg.a), s: cfg.s, a: cfg.a }], excerpt, banner: "" };
    }
    const last = state.lastVerdict;
    if (!last) return null;
    const ex = last.tafsirExcerpt ? makeExcerpt(last.tafsirExcerpt, limit()) : null;
    return {
      verdict: last.verdict, tone: last.tone || "", label: last.label,
      claim: last.claim && last.verdict !== "info" && last.tone !== "wrong" ? last.claim.slice(0, 160) : "",
      submitted: last.submitted || "",
      ayahChip: last.ayahChip || "", tafsirChip: last.tafsirChip || "",
      missing: last.missing || "", concise: !!last.concise, citation: last.citation || "",
      boundary: last.boundary || "",
      verses: last.verses.map((v) => ({ text: v.text, ref: refLabel(v.s, v.a), label: v.label, scope: v.scope || "", s: v.s, a: v.a })),
      excerpt: ex ? { source: last.tafsirSource, text: ex.text, truncated: ex.truncated, ref: last.ayahRef ? refLabel(last.ayahRef.s, last.ayahRef.a) : "" } : null,
      banner: last.banner || ""
    };
  }

  async function render() {
    const mine = ++token;
    await loadQuran();
    const base = await buildSpec();
    if (mine !== token) return;
    preview.replaceChildren();
    actions.replaceChildren();
    warn.hidden = true;
    empty.hidden = !!base;
    if (!base) return;
    const common = { size: cfg.size, theme: cfg.theme };
    let specs = [{ ...base, ...common }];
    let canvases = [await renderCard(specs[0])];
    if (canvases[0].__overflow && base.verses.length > 1) {
      specs = base.verses.map((v, i) => ({ ...base, ...common, verses: [v], label: `${base.label} (${i + 1}/${base.verses.length})`, excerpt: i === 0 ? base.excerpt : null }));
      canvases = await Promise.all(specs.map((s) => renderCard(s)));
      warn.hidden = false;
      warn.textContent = "طالت الآيات على هذا المقاس، فقُسّمت إلى بطاقات مرقّمة.";
    }
    if (mine !== token) return;
    if (canvases.some((c) => c.__overflow)) {
      warn.hidden = false;
      warn.textContent = "الآية طويلة على هذا المقاس. اختر مقاس «ستوري» لعرضها كاملة.";
    }
    const first = specs[0].verses[0];
    canvases.forEach((canvas, i) => {
      canvas.classList.add("card-canvas");
      canvas.dataset.size = cfg.size;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `معاينة البطاقة ${i + 1}`);
      preview.append(canvas);
      const fname = `tafsir-${first.s}-${first.a}-${cfg.size}${canvases.length > 1 ? `-${i + 1}` : ""}.png`;
      actions.append(
        h("button", { type: "button", class: "btn primary", "data-act": "download", onclick: async () => downloadBlob(await canvasBlob(canvas), fname) }, canvases.length > 1 ? `تنزيل PNG ${i + 1}` : "تنزيل PNG"),
        h("button", { type: "button", class: "btn", "data-act": "share", onclick: () => shareOrSave(canvas, fname) }, "مشاركة"));
    });
    root.__canvases = canvases;
  }
  const refresh = () => render();
  state.listeners.add(() => { if (cfg.mode === "last") render(); });
  return {
    show() { if (cfg.mode === "last" && !state.lastVerdict) { cfg.mode = "manual"; } render(); },
    refresh,
    setManual(s, a) { cfg.mode = "manual"; cfg.s = s; cfg.a = a; },
    async openRef(ref) {
      await loadQuran();
      const [s, a] = String(ref || "").split(":").map(Number);
      if (!s || !a || s > 114 || a > count(s)) return;
      if (!sSel.options.length) sSel.append(...Q.names.map((n, i) => h("option", { value: i + 1 }, `${i + 1}. ${n}`)));
      cfg.mode = "manual";
      cfg.s = s;
      cfg.a = a;
      cfg.start = 0;
      sSel.value = String(s);
      fillAyahs();
      render();
    },
    render
  };
}
export { BANNER };
