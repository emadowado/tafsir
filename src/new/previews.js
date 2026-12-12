import { $, h, state } from "./util.js";
import { loadQuran, Q, text as ayahText, refLabel } from "./data.js";
import { renderCard } from "./cards.js";
import { getTafsir, makeExcerpt } from "./tafsir.js";
import { replyText } from "./xbot.js";

export async function init() {
  await loadQuran();
  let excerpt = null;
  try {
    const t = await getTafsir("ar-tafsir-muyassar", 112, 1);
    if (t.text) excerpt = { source: "الميسر", text: makeExcerpt(t.text, 140).text, truncated: false, ref: refLabel(112, 1) };
  } catch {}
  const mini = $("#mini-card");
  async function drawMini() {
    const last = state.lastVerdict;
    const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    const spec = last && last.verses?.length
      ? { size: "x", theme, verdict: last.verdict, tone: last.tone, label: last.label, claim: "", submitted: last.submitted || "", ayahChip: last.ayahChip, tafsirChip: last.tafsirChip, missing: last.missing, concise: last.concise, citation: last.citation, verses: last.verses.slice(0, 1).map((v) => ({ text: v.text, ref: refLabel(v.s, v.a), scope: v.scope || "" })), excerpt: last.tafsirExcerpt ? { source: last.tafsirSource, text: last.tafsirExcerpt.slice(0, 120), truncated: true, ref: "" } : null }
      : { size: "x", theme, verdict: "ok", label: "نص الآية مطابق للمصحف", claim: "", verses: [{ text: ayahText(112, 1), ref: refLabel(112, 1) }], excerpt };
    const canvas = await renderCard(spec);
    canvas.setAttribute("aria-hidden", "true");
    mini.replaceChildren(canvas);
  }
  drawMini();
  addEventListener("themechange", drawMini);
  state.listeners.add(drawMini);

  const tweet = $("#mini-tweet");
  const reply = replyText({ verdict: "ok", quoteOnly: true });
  tweet.replaceChildren(
    h("div", { class: "mini-post" }, h("b", {}, "مستخدم"), h("p", { dir: "rtl", class: "quran", text: ayahText(112, 1) })),
    h("div", { class: "mini-post reply" }, h("b", {}, "تَفَسَر ", h("span", { dir: "ltr", class: "x-handle", text: "@tafsir" })), h("p", { dir: "rtl", text: reply })));

  const quiz = $("#mini-quiz");
  const words = ayahText(112, 1).split(" ");
  const pool = [...new Set(Q.surahs[111].join(" ").split(" "))].filter((w) => w !== words[words.length - 1]).slice(0, 2);
  quiz.replaceChildren(
    h("p", { class: "quran", dir: "rtl", text: `${words.slice(0, -1).join(" ")} ـــــ` }),
    h("div", { class: "mini-opts", "aria-hidden": "true" }, ...[words[words.length - 1], ...pool].map((w) => h("span", { class: "mini-opt", dir: "rtl", text: w }))));
}
