import { h, segmented, copyText, state, downloadBlob, canvasBlob, setLastVerdict } from "./util.js";
import { verify, toLastVerdict } from "./engine.js";
import { loadQuran, refLabel } from "./data.js";
import { renderCard } from "./cards.js";
import { renderResult } from "./ui.js";
import { enhanceWithAi } from "./tafsir-ai-client.js";

export function replyText(r) {
  const cut = (s, n) => (s.length > n ? `${s.slice(0, s.lastIndexOf(" ", n) > 10 ? s.lastIndexOf(" ", n) : n)} …` : s);
  let out;
  if (r.verdict === "ok") {
    if (r.concise) out = `تفسير صحيح، مختصر وموافق لـ${r.match?.name || r.tafsirSource}.`;
    else if (r.match) out = r.quote ? `نص الآية مطابق للمصحف ✓ والمعنى موافق لـ${r.match.name}.` : `المعنى موافق لـ${r.match.name}.`;
    else out = "نص الآية مطابق للمصحف ✓";
  } else if (r.verdict === "incomplete") {
    const head = "تفسير ناقص. الجزء الناقص: ";
    out = head + cut(r.missing || "", 275 - head.length);
  } else if (r.verdict === "wrong" || r.verdict === "ayah-error") {
    const head = "تفسير خاطئ. الصحيح: ";
    const body = r.tafsirExcerpt || (r.quote?.verses || []).map((v) => v.text).join(" ");
    out = head + cut(body, 275 - head.length);
  } else {
    out = "لم نجد أصلًا مؤكدًا لهذا القول في مصادرنا. راجعوا أهل العلم.";
  }
  return out;
}

export function mount(root, api) {
  const banner = h("p", { class: "banner", role: "note", text: "نموذج تفاعلي. الرد التلقائي الحقيقي يحتاج خادمًا ومفاتيح X ولم يُفعَّل بعد." });
  const name = h("input", { class: "input", placeholder: "الاسم الظاهر (اختياري)", "aria-label": "الاسم الظاهر", value: "" });
  const handle = h("input", { class: "input", placeholder: "@المعرّف (اختياري)", dir: "ltr", "aria-label": "المعرّف" });
  const tweet = h("textarea", { class: "input big", rows: 5, dir: "rtl", lang: "ar", placeholder: "الصق نص التغريدة هنا…", "aria-label": "نص التغريدة" });
  const url = h("input", { class: "input", placeholder: "رابط التغريدة (اختياري، لربط الرد بها)", dir: "ltr", "aria-label": "رابط التغريدة" });
  const run = h("button", { type: "button", class: "btn primary", "data-act": "xbot-run" }, "أنشئ الرد");
  const lookEl = h("div");
  const stage = h("div", { class: "x-stage" });
  const detail = h("div", { class: "result-host" });
  const how = h("details", { class: "how" }, h("summary", {}, "كيف تُؤتمت هذه الخدمة لاحقًا؟ (مستقبلي)"), h("ol", {},
    h("li", {}, "خادم منفصل (مثل Render أو Cloudflare) تُحفظ مفاتيحه كمتغيرات بيئة على الخادم فقط، لا في المتصفح."),
    h("li", {}, "يستقبل الإشارات @tafsir عبر واجهة X الرسمية (باقة مدفوعة، التكلفة تُحدَّد لاحقًا)."),
    h("li", {}, "يستخرج نص التغريدة المستهدفة ويشغّل المحرّك نفسه (وحدة npm مشتركة) ويردّ مرة واحدة لكل تغريدة (مفتاح التفرّد = معرّف التغريدة)."),
    h("li", {}, "لا يردّ إن لم يجد آية أو ادّعاء تفسيريًا، ويحدّ الردود لكل مستخدم في الساعة، ويتجاهل حسابات الروبوتات والقائمة المحظورة."),
    h("li", {}, "لا يُصدر فتاوى، ويضيف عبارة «لست مفتيًا» في المسائل الفقهية، ويتوقف تلقائيًا إذا تكرّر «لم يُعثر على أصل مؤكد»، وفيه مفتاح إيقاف يدوي.")));
  root.append(banner,
    h("div", { class: "x-grid" },
      h("div", { class: "x-in" }, h("h3", { class: "block-title", text: "التغريدة" }),
        h("div", { class: "form-grid two" }, name, handle), tweet, url,
        h("div", { class: "row" }, h("span", { class: "mention", text: "@tafsir" }), run)),
      h("div", { class: "x-out" }, h("div", { class: "row between" }, h("h3", { class: "block-title", text: "معاينة الرد" }), lookEl), stage)),
    detail, how);
  let look = "light";
  segmented(lookEl, [["light", "إكس فاتح"], ["dark", "إكس داكن"]], look, (v) => { look = v; stage.dataset.look = v; }, "مظهر إكس");
  stage.dataset.look = look;
  stage.append(h("p", { class: "caption", text: "ألصق تغريدة ثم اضغط «أنشئ الرد»." }));

  async function go() {
    await loadQuran();
    const text = tweet.value;
    if (!text.trim()) { stage.replaceChildren(h("p", { class: "notice", text: "ألصق نص التغريدة أولًا." })); return; }
    stage.replaceChildren(h("p", { class: "caption", text: "جاري التحقق…" }));
    const local = await verify(text, { source: "text" });
    const result = await enhanceWithAi(local);
    const reply = replyText(result);
    const last = toLastVerdict(result);
    if (last.verses.length) setLastVerdict({ ...last, input: text });
    let canvas = null;
    if (last.verses.length) {
      canvas = await renderCard({ size: "x", theme: look, verdict: last.verdict, tone: last.tone, label: last.label, claim: "", submitted: (last.submitted || "").slice(0, 140), ayahChip: last.ayahChip, tafsirChip: last.tafsirChip, missing: last.missing, concise: last.concise, citation: last.citation, verses: last.verses.map((v) => ({ text: v.text, ref: refLabel(v.s, v.a) })), excerpt: last.tafsirExcerpt ? { source: last.tafsirSource, text: last.tafsirExcerpt.slice(0, 260), truncated: false, ref: last.ayahRef ? refLabel(last.ayahRef.s, last.ayahRef.a) : "" } : null, banner: "" });
      canvas.classList.add("card-canvas");
    }
    const displayName = name.value.trim() || "مستخدم";
    const hnd = (handle.value.trim() || "@user").replace(/^@?/, "@");
    const avatarLogo = h("span", { class: "logo", role: "img", "aria-label": "تَفَسَر" });
    const post = h("div", { class: "x-post" },
      h("div", { class: "x-row" }, h("span", { class: "x-avatar", "aria-hidden": "true" }, displayName.slice(0, 1)),
        h("div", { class: "x-body" }, h("div", { class: "x-name" }, h("b", {}, displayName), h("span", { class: "x-handle", dir: "ltr" }, hnd)),
          h("p", { class: "x-text", dir: "auto" }, h("span", { class: "x-mention" }, "@tafsir "), text.trim()))));
    const replyEl = h("div", { class: "x-post reply" },
      h("div", { class: "x-row" }, h("span", { class: "x-avatar logo-disc", "aria-hidden": "true" }, avatarLogo),
        h("div", { class: "x-body" }, h("div", { class: "x-name" }, h("b", {}, "تَفَسَر"), h("span", { class: "x-handle", dir: "ltr" }, "@tafsir")),
          h("p", { class: "x-replying", text: `رداً على ${hnd}` }),
          h("p", { class: "x-text reply-text", dir: "rtl", "data-testid": "reply-text", text: reply }),
          canvas ? h("div", { class: "x-media" }, canvas) : null,
          h("p", { class: "caption", dir: "ltr", text: `${[...reply].length}/280` }))));
    stage.replaceChildren(post, replyEl);
    const statusId = (url.value.match(/status\/(\d+)/) || [])[1];
    const intent = `https://twitter.com/intent/tweet?text=${encodeURIComponent(reply)}${statusId ? `&in_reply_to=${statusId}` : ""}`;
    const actions = h("div", { class: "actions" },
      canvas ? h("button", { type: "button", class: "btn primary", "data-act": "xcard", onclick: async () => downloadBlob(await canvasBlob(canvas), `tafsir-${last.ayahRef.s}-${last.ayahRef.a}-x.png`) }, "حمّل البطاقة PNG") : null,
      h("button", { type: "button", class: "btn", "data-act": "xcopy", onclick: () => copyText(reply) }, "انسخ نص الرد"),
      h("button", { type: "button", class: "btn", "data-act": "xintent", "data-intent": intent, onclick: () => window.open(intent, "_blank", "noopener") }, "افتح الرد في إكس"),
      h("span", { class: "caption", text: "الرابط لا يستطيع إرفاق صورة، أرفق البطاقة التي حمّلتها." }));
    stage.append(actions);
    renderResult(detail, result, api);
  }
  run.addEventListener("click", go);
  return { show() { if (state.lastVerdict?.input && !tweet.value) tweet.value = state.lastVerdict.input; } };
}
