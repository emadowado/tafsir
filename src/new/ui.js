import { h, badge, copyText, toAr, setLastVerdict } from "./util.js";
import { SOURCES, refLabel, refRange, name as surahName, text as ayahText } from "./data.js";
import { getTafsir, FAIL_MESSAGE } from "./tafsir.js";
import { toLastVerdict } from "./engine.js";

export function tafsirTabs(host, verse, opts = {}) {
  const wrap = h("div", { class: "ttabs" });
  const list = h("div", { class: "ttabs-list", role: "tablist", "aria-label": "التفاسير الستة المعتمدة" });
  const panel = h("div", { class: "ttabs-panel", role: "tabpanel", "aria-live": "polite" });
  const buttons = new Map();
  let current = null;
  async function open(slug) {
    current = slug;
    for (const [key, btn] of buttons) {
      btn.setAttribute("aria-selected", String(key === slug));
      btn.tabIndex = key === slug ? 0 : -1;
    }
    panel.replaceChildren(h("p", { class: "caption", text: "جارٍ جلب التفسير…" }));
    try {
      const t = await getTafsir(slug, verse.s, verse.a);
      if (current !== slug) return;
      if (!t.text) {
        panel.replaceChildren(h("p", { class: "caption", text: "لا يوجد نص لهذه الآية في هذا التفسير." }));
        return;
      }
      const nodes = [];
      if (t.grouped) nodes.push(h("p", { class: "caption", text: `تفسير الآيات (${toAr(t.from)}–${toAr(t.to)})` }));
      nodes.push(h("div", { class: `tafsir-text${slug === "ar-tafsir-muyassar" || slug === "ar-tafseer-al-saddi" ? "" : " quranic"}`, dir: "rtl", lang: "ar", text: t.text }));
      nodes.push(h("p", { class: "caption", text: opts.hideRef ? SOURCES.find((x) => x.slug === slug).name : `المصدر: ${SOURCES.find((x) => x.slug === slug).name} · ${refLabel(verse.s, verse.a)}` }));
      panel.replaceChildren(...nodes);
    } catch {
      if (current === slug) panel.replaceChildren(h("p", { class: "notice", role: "alert", text: FAIL_MESSAGE }));
    }
  }
  for (const src of SOURCES) {
    const btn = h("button", { type: "button", role: "tab", class: "ttab", "data-slug": src.slug, onclick: () => open(src.slug) }, src.name);
    btn.addEventListener("keydown", (e) => {
      const keys = SOURCES.map((x) => x.slug);
      const at = keys.indexOf(current);
      const step = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const next = keys[(at + step + keys.length) % keys.length];
      open(next);
      buttons.get(next).focus();
    });
    buttons.set(src.slug, btn);
    list.append(btn);
  }
  wrap.append(h("p", { class: "caption" }, opts.hideRef ? "التفاسير المعتمدة" : `التفاسير المعتمدة · ${refLabel(verse.s, verse.a)}`), list, panel);
  host.append(wrap);
  if (opts.auto !== false) open(SOURCES[0].slug);
  return wrap;
}

function diffNode(ops) {
  const box = h("p", { class: "diff quran", dir: "rtl", lang: "ar" });
  for (const op of ops) {
    if (op.t === "eq") box.append(h("span", { class: "w" }, op.word.raw), " ");
    else if (op.t === "sub") box.append(h("del", { class: "w", title: "كلمتك" }, op.user.raw), " ", h("ins", { class: "w", title: "الصحيح" }, op.word.raw), " ");
    else if (op.t === "del") box.append(h("del", { class: "w", title: "زائدة" }, op.user.raw), " ");
    else box.append(h("ins", { class: "w", title: "ناقصة" }, op.word.raw), " ");
  }
  return box;
}

export function verseBlock(v, extra = {}) {
  return h("figure", { class: "verse jadwal" },
    extra.label ? h("span", { class: "chip" }, extra.label) : null,
    h("blockquote", { class: "quran", dir: "rtl", lang: "ar", text: v.text }),
    extra.hideRef ? (extra.tag ? h("figcaption", {}, extra.tag) : null) : h("figcaption", {}, h("span", { class: "chip ref" }, refLabel(v.s, v.a)), extra.tag || null)
  );
}

export function spread(matn, hashiya) {
  return h("div", { class: "spread" },
    h("div", { class: "spread-matn" }, matn),
    hashiya ? h("aside", { class: "spread-hashiya" }, hashiya) : null
  );
}

function statusChip(label) {
  const kind = /صحيح/.test(label) ? "ok" : /ناقص|مقتطع/.test(label) ? "incomplete" : "wrong";
  return h("span", { class: `status-chip status-${kind}`, text: label });
}

export function renderResult(host, result, api) {
  host.replaceChildren();
  host.setAttribute("aria-busy", "false");
  if (result.empty) {
    host.append(h("p", { class: "notice", text: "اكتب نصًّا أو ألصقه أولًا، ثم اضغط «تحقّق»." }));
    return;
  }
  const tone = result.tone || (result.verdict === "ayah-error" ? "wrong" : result.verdict);
  const card = h("article", { class: `result result-${result.verdict}`, "data-verdict": result.verdict, "data-tone": tone });
  if (tone === "ok" || tone === "incomplete" || tone === "wrong") {
    card.append(h("header", { class: `tone-head tone-${tone} badge badge-${tone === "incomplete" ? "incomplete" : result.verdict}` }, result.label));
  } else card.append(h("div", { class: "result-head" }, badge(result.verdict, result.label)));
  const chips = [result.ayahChip, result.tafsirChip].filter(Boolean);
  if (chips.length) card.append(h("div", { class: "status-row", "aria-label": "حالة النص والتفسير" }, ...chips.map(statusChip)));
  if (result.concise) card.append(h("p", { class: "subtag", text: "مختصر وموافق للتفسير" }));
  if (result.note) card.append(h("p", { class: "result-note", text: result.note }));
  if (result.aiBadge) card.append(h("p", { class: "ai-badge", "data-ai": result.ai ? "1" : "0", text: result.aiBadge }));
  if (result.trimmed) card.append(h("p", { class: "caption", text: "تم اقتصاص النص عند ٥٠٠٠ حرف." }));
  if (result.missing) card.append(h("p", { class: "missing", role: "note" }, h("b", {}, "الجزء الناقص: "), result.missing.replace(/^أُسقط قيدٌ يتمّ المعنى:\s*/, "")));

  const verses = result.fixVerses?.length ? result.fixVerses : (result.quote?.verses || result.verses || []);
  const matn = h("div", { class: "spread-matn-body" });
  const margin = h("div", { class: "spread-hashiya-body" });
  if (tone === "wrong") {
    const sent = (result.submitted || result.claim || result.input || "").slice(0, 180);
    const correct = h("div", { class: "correct-prominent" });
    if (result.tafsirExcerpt && result.tafsirStatus === "wrong") margin.append(h("blockquote", { class: "excerpt prominent", dir: "rtl" }, result.tafsirExcerpt, result.focus ? h("cite", {}, result.tafsirSource) : null));
    correct.append(...verses.map((v) => verseBlock(v)));
    card.append(h("section", { class: "block compare" },
      h("h3", { class: "block-title", text: "المُرسَل" }),
      h("p", { class: "claim struck", text: sent }),
      h("h3", { class: "block-title", text: "الصحيح" })));
    matn.append(correct);
    if (result.quote?.letterError) card.append(h("section", { class: "block" }, h("h3", { class: "block-title", text: "الآية في المصحف مقابل ما كتبتَ" }), diffNode(result.quote.ops)));
  } else if (result.quote) {
    const q = result.quote;
    const sec = h("section", { class: "block" }, h("h3", { class: "block-title", text: "الآية كما في المصحف" }));
    sec.append(...q.verses.map((v) => verseBlock(v)));
    if (q.tashkeel || q.rasm) sec.append(h("p", { class: "caption soft", text: "الآية صحيحة مع اختلاف في الضبط/الرسم." }));
    if (q.ties > 1) sec.append(h("p", { class: "caption", text: "تتكرر هذه الآية في مواضع أخرى من المصحف." }));
    sec.append(h("button", { type: "button", class: "btn ghost sm", onclick: () => copyText(q.verses.map((v) => v.text).join(" ")) }, "نسخ الصحيح"));
    matn.append(sec);
  } else if (result.verses?.length && !result.misconception) {
    matn.append(h("section", { class: "block" }, ...result.verses.map((v) => verseBlock(v))));
  }

  if (result.claim && tone !== "wrong") {
    card.append(h("section", { class: "block" }, h("h3", { class: "block-title", text: "الادّعاء" }), h("p", { class: "claim", text: result.claim })));
  }

  if (result.match) {
    const m = result.match;
    const before = m.text.slice(m.ctxFrom, m.from);
    const mid = m.text.slice(m.from, m.to);
    const after = m.text.slice(m.to, m.ctxTo);
    margin.append(h("section", { class: "block" },
      h("h3", { class: "block-title", text: `الموضع في تفسير ${m.name}` }),
      h("p", { class: "passage", dir: "rtl", lang: "ar" }, m.ctxFrom > 0 ? "… " : "", before, h("mark", {}, mid), after, m.ctxTo < m.text.length ? " …" : "")));
  } else if (result.tafsirExcerpt && result.verdict !== "wrong") {
    margin.append(h("section", { class: "block" },
      h("h3", { class: "block-title", text: result.verdict === "unknown" ? "ما في مصادرنا لهذه الآية" : "من التفسير" }),
      h("blockquote", { class: "excerpt", dir: "rtl" }, result.tafsirExcerpt, h("cite", {}, result.tafsirSource || ""))));
  } else if (result.tafsirFailed) {
    margin.append(h("p", { class: "notice", role: "alert", text: FAIL_MESSAGE }));
  }

  const focus = result.focus || result.verses?.[0];
  if (result.citation && tone === "ok") card.append(h("footer", { class: "cite-full", text: result.citation }));
  if (focus) tafsirTabs(margin, focus, { auto: false, hideRef: true });
  if (matn.childNodes.length || margin.childNodes.length) card.append(spread(matn, margin.childNodes.length ? margin : null));

  const actions = h("div", { class: "actions" });
  const last = toLastVerdict(result);
  if (last.verses.length) {
    actions.append(
      h("button", { type: "button", class: "btn primary", "data-act": "to-card", onclick: () => { setLastVerdict(last); api.go("card"); } }, "افتح كبطاقة"),
      h("button", { type: "button", class: "btn", "data-act": "to-xbot", onclick: () => { setLastVerdict({ ...last, input: result.input }); api.go("xbot"); } }, "تغريدة رد")
    );
    if (focus) {
      actions.append(h("button", { type: "button", class: "btn ghost", onclick: () => copyText(`${location.origin}${location.pathname}#/mizan?ref=${focus.s}:${focus.a}`) }, "نسخ الرابط"));
    }
  }
  card.append(actions);
  host.append(card);
  card.animate?.([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(0.22,1,0.36,1)" });
}
export { ayahText, surahName, refRange };
