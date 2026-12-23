import { h, copyText, setLastVerdict, toAr } from "./util.js";
import { normalise } from "../../scripts/new-common.mjs";
import { loadQuran, text as ayahText, refLabel, findQuote, Q } from "./data.js";
import { loadCurated } from "./engine.js";
import { spread, tafsirTabs, verseBlock } from "./ui.js";
import { BANNER, LABELS } from "./cards.js";

const FILLER = new Set(["حكم", "في", "ما", "هل", "عن", "من", "الى", "على", "ماهو", "هو", "هي", "ماذا", "كيف", "اريد", "ابغى", "ابغي", "ابي", "دليل", "ايه", "ايه", "ايات", "الايات", "ادله", "الادله", "تفسير", "موضوع", "وش", "ممكن", "استدلال", "لحكم", "لو", "سمحت", "يا", "خي", "ابغي", "بغيت", "ابي"]);
const strip = (w) => w.replace(/^(وال|بال|لل|ال|و)/, "");
const fold = (s) => normalise(s).replace(/ة/g, "ه").replace(/[أإآ]/g, "ا");

function topicScore(topic, qNorm, qTokens) {
  const names = [topic.title, ...topic.aliases].map(fold);
  let score = 0;
  for (const n of names) {
    if (!n) continue;
    if (qNorm.includes(n)) score = Math.max(score, 10 + n.length);
    const nt = n.split(" ").map(strip).filter((t) => t.length > 1 && !FILLER.has(t));
    if (!nt.length) continue;
    const hit = nt.filter((t) => qTokens.includes(t)).length;
    if (hit === nt.length) score = Math.max(score, 6 + hit);
    else if (hit > 0 && nt.length > 1) score = Math.max(score, hit);
  }
  return score;
}

export function searchTopics(q, cur) {
  const qNorm = fold(q);
  const qTokens = qNorm.split(" ").map(strip).filter((t) => t.length > 1 && !FILLER.has(t));
  const refused = cur.refuse.keywords.some((k) => qNorm.includes(fold(k)));
  if (refused) return { kind: "refuse", reason: "harm", suggestions: [] };
  const scored = cur.topics.topics.map((t) => ({ t, s: topicScore(t, qNorm, qTokens) })).sort((a, b) => b.s - a.s);
  if (scored[0] && scored[0].s >= 6) return { kind: "topic", topic: scored[0].t };
  return { kind: "refuse", reason: "none", suggestions: scored.filter((x) => x.s > 0).slice(0, 4).map((x) => x.t) };
}

export function mount(root, api) {
  const input = h("input", { type: "search", class: "input big", dir: "rtl", lang: "ar", placeholder: "اكتب المسألة أو الموضوع…", "aria-label": "المسألة أو الموضوع", autocomplete: "off", enterkeyhint: "search" });
  const go = h("button", { type: "button", class: "btn primary", "data-act": "search" }, "ابحث");
  const form = h("form", { class: "search-row", role: "search" }, input, go);
  const chips = h("div", { class: "chips", "aria-label": "مواضيع مقترحة" });
  const out = h("div", { class: "result-host", "aria-live": "polite" });
  const how = h("details", { class: "how" }, h("summary", {}, "كيف يعمل هذا؟"), h("ol", {},
    h("li", {}, "لا فتوى: كل مسألة فقهية تُعرض معها عبارة ثابتة لا يمكن إخفاؤها، وتظهر على البطاقة المصدَّرة."),
    h("li", {}, "الآية لا تُعرض منفردة إذا كان لها تتمّة أو تقييد أو آية ذات صلة؛ تُعرض معها في البطاقة نفسها."),
    h("li", {}, "على كل آية وسم قوّة: «دليل مباشر في المسألة» أو «معنى عام / استئناس»."),
    h("li", {}, "لا نربط آية بموضوع إلا إذا كان الربط في بياناتنا المراجَعة؛ وما لا نجده نقول إننا لا نجده، ونرفض ما يُراد به الأذى.")));
  root.append(form, chips, out, how);

  loadCurated().then((cur) => {
    const pick = ["الطلاق", "الميراث", "الربا", "بر الوالدين", "الصيام", "التثبّت من الأخبار"];
    chips.replaceChildren(...pick.map((p) => h("button", { type: "button", class: "chip btn-chip", onclick: () => { input.value = p; run(); } }, p)));
  });

  function strengthTag(strength) {
    const direct = strength === "direct";
    const tip = direct ? "الآية تتناول المسألة نفسها نصًّا." : "الآية تدلّ على معنى عام قريب من المسألة، لا على حكمها بعينه.";
    return h("span", { class: `tag ${direct ? "direct" : "general"}`, tabindex: 0, title: tip, "aria-label": `${direct ? "دليل مباشر في المسألة" : "معنى عام / استئناس"}. ${tip}` }, direct ? "دليل مباشر في المسألة" : "معنى عام / استئناس");
  }

  async function run() {
    const q = input.value.trim();
    if (!q) { out.replaceChildren(h("p", { class: "notice", text: "اكتب المسألة أو الموضوع أولًا." })); return; }
    await loadQuran();
    const cur = await loadCurated();
    const res = searchTopics(q, cur);
    out.replaceChildren();
    if (res.kind === "refuse") {
      const card = h("article", { class: "result result-unknown refusal", "data-kind": "refusal" },
        h("h3", { class: "block-title", text: "ما وجدنا استدلالًا معتمدًا لهذا الموضوع في مصادرنا" }),
        h("p", { class: "result-note", text: res.reason === "harm" ? "لا نعرض آيات لهذا النوع من الطلبات. إن كان لديك سؤال شرعي فاسأل أهل العلم." : "نعرض فقط ما ربطناه يدويًا بآياته من التفاسير المعتمدة، ولا نخمّن." }));
      const sugg = res.suggestions.length ? res.suggestions : cur.topics.topics.slice(0, 4);
      if (res.reason !== "harm") {
        card.append(h("p", { class: "caption", text: "مواضيع قريبة:" }), h("div", { class: "chips" }, ...sugg.map((t) => h("button", { type: "button", class: "chip btn-chip", onclick: () => { input.value = t.title; run(); } }, t.title))));
        const tokens = normalise(q).split(" ").filter(Boolean);
        if (tokens.length >= 3) {
          const hit = await findQuote(tokens, null);
          if (hit) {
            const vi = Q.layout.verseOf[hit.g0];
            const v = { s: Q.layout.vS[vi], a: Q.layout.vA[vi] };
            card.append(h("section", { class: "block lexical" }, h("h3", { class: "block-title", text: "نتائج لفظية" }), h("p", { class: "caption", text: "تطابق لفظي مع المصحف وليس استدلالًا على مسألتك." }), verseBlock({ ...v, text: ayahText(v.s, v.a) })));
          }
        }
      }
      out.append(card);
      return;
    }
    const t = res.topic;
    const scopeText = `الاستدلال: ${t.scope || t.title}`;
    const excerpts = new Map(cur.topics.excerpts.filter((e) => e.status === "reviewed").map((e) => [`${e.surah}:${e.ayah}`, e]));
    const card = h("article", { class: "result result-info", "data-kind": "topic", "data-topic": t.id },
      h("div", { class: "result-head" }, h("span", { class: "badge badge-info" }, "الاستدلال الصحيح"), h("h3", { class: "topic-title", text: t.title })));
    if (t.fiqhi) card.append(h("p", { class: "banner", role: "note", text: BANNER }));
    if (t.boundary) card.append(h("p", { class: "boundary", role: "note", text: t.boundary }));
    const cardVerses = [];
    const pushVerse = (s, a, extra) => {
      cardVerses.push({ s, a, text: ayahText(s, a), scope: scopeText, ...extra });
    };
    t.verses.forEach((v) => {
      const [s, a] = v.ref.split(":").map(Number);
      const group = h("section", { class: "bundle", "data-ref": v.ref });
      group.append(h("p", { class: "scope-banner", role: "note", text: scopeText }));
      const matn = h("div", {}, verseBlock({ s, a, text: ayahText(s, a) }, { tag: strengthTag(v.strength) }));
      const margin = h("div", {});
      pushVerse(s, a, { strength: v.strength });
      const ex = excerpts.get(v.ref);
      if (ex) margin.append(h("blockquote", { class: "excerpt", dir: "rtl" }, ex.excerpt, h("cite", {}, "الميسر")));
      for (const w of v.with) {
        const [ws, wa] = w.ref.split(":").map(Number);
        group.append(h("p", { class: "scope-banner", role: "note", text: scopeText }));
        matn.append(h("div", { class: "with" }, verseBlock({ s: ws, a: wa, text: ayahText(ws, wa) }, { label: LABELS[w.label] })));
        pushVerse(ws, wa, { label: LABELS[w.label] });
        const wex = excerpts.get(w.ref);
        if (wex) margin.append(h("blockquote", { class: "excerpt", dir: "rtl" }, wex.excerpt, h("cite", {}, "الميسر")));
      }
      const more = h("button", { type: "button", class: "btn ghost sm", "aria-expanded": "false" }, "التفاسير الستة");
      const holder = h("div", { class: "more", hidden: true });
      more.addEventListener("click", () => {
        if (!holder.childElementCount) tafsirTabs(holder, { s, a }, { hideRef: true });
        holder.hidden = !holder.hidden;
        more.setAttribute("aria-expanded", String(!holder.hidden));
      });
      margin.append(more, holder);
      group.append(spread(matn, margin));
      card.append(group);
    });
    const actions = h("div", { class: "actions" },
      h("button", { type: "button", class: "btn primary", "data-act": "to-card", onclick: () => {
        const first = cardVerses[0];
        const ex = excerpts.get(`${first.s}:${first.a}`);
        setLastVerdict({ verdict: "info", label: `الاستدلال الصحيح · ${t.title}`, claim: "", verses: cardVerses.map((v) => ({ s: v.s, a: v.a, text: v.text, label: v.label, scope: v.scope })), ayahRef: { s: first.s, a: first.a }, ayahText: first.text, tafsirSource: "الميسر", tafsirExcerpt: ex ? ex.excerpt : "", banner: t.fiqhi ? BANNER : "", boundary: t.boundary || "", createdAt: Date.now() });
        api.go("card");
      } }, "افتح كبطاقة"),
      h("button", { type: "button", class: "btn ghost", onclick: () => copyText(`${t.title}\n${cardVerses.map((v) => `${v.text} (${refLabel(v.s, v.a)})`).join("\n")}${t.fiqhi ? `\n${BANNER}` : ""}`) }, "نسخ"));
    card.append(actions);
    out.append(card);
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); run(); });
  go.addEventListener("click", () => run());
  return { focus() { if (!matchMedia("(pointer: coarse)").matches) input.focus({ preventScroll: true }); }, ask(q) { input.value = q; run(); } };
}
export { toAr };
