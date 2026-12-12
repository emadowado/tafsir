import fs from "node:fs";
import path from "node:path";
import { fetchTafsir, parseRef, sentencesOf } from "./new-common.mjs";

const D = (ref, extra = [], strength = "direct") => ({ ref, strength, with: extra });
const C = (ref) => ({ ref, label: "complement" });
const Q = (ref) => ({ ref, label: "qualifier" });
const R = (ref) => ({ ref, label: "related" });

const TOPICS = [
  { id: "talaq", title: "الطلاق", fiqhi: true, scope: "أحكام الطلاق والرجعة كما قيّدها الميسر", boundary: "تنبيه: لا يُستدل بهذه الآيات على التفريق بلا عدة ولا رجعة؛ الميسر يبيّن أن الرجعة مرتان بإمساك بمعروف أو تسريح بإحسان، وأن الطلقة الثالثة لا تحلّ إلا بعد زوج آخر.", aliases: ["طلاق", "تطليق", "الطلقة", "الخلع", "الرجعة", "المطلقة", "فراق الزوجة"], verses: [D("2:229", [C("2:230")]), D("2:231", [R("2:232")]), D("2:236", [C("2:237")]), D("65:1", [C("65:2")]), D("2:241", [], "general")] },
  { id: "idda", title: "العدّة", fiqhi: true, aliases: ["عدة", "العده", "عدة المرأة", "عدة الوفاة", "عدة المطلقة", "الحامل المتوفى عنها"], verses: [D("2:234", [R("2:240")]), D("65:4", [C("2:228")])] },
  { id: "mirath", title: "الميراث", fiqhi: true, scope: "أنصبة الميراث كما قسّمها الميسر", boundary: "تنبيه: لا يُستدل بقوله «للذكر مثل حظ الأنثيين» على كل التركة مطلقًا؛ الميسر يقيّده بما إذا لم يكن وارث غير الأولاد، ويفصّل نصيب البنتين والابنة الواحدة.", aliases: ["ميراث", "المواريث", "الإرث", "ارث", "التركة", "الفرائض", "تقسيم التركة"], verses: [D("4:11", [C("4:12"), R("4:13")]), D("4:176"), D("4:7", [], "general")] },
  { id: "riba", title: "الربا", fiqhi: true, aliases: ["ربا", "الفوائد", "فوائد البنوك", "الربى", "أكل الربا"], verses: [D("2:275", [C("2:278"), C("2:279")]), D("3:130")] },
  { id: "birr-walidayn", title: "بر الوالدين", fiqhi: false, aliases: ["الوالدين", "بر الأم", "بر الأب", "الأبوين", "عقوق الوالدين", "الإحسان للوالدين"], verses: [D("17:23", [C("17:24")]), D("31:14", [Q("31:15")]), D("46:15", [], "general")] },
  { id: "adl", title: "العدل", fiqhi: false, aliases: ["عدل", "القسط", "الإنصاف", "العدالة", "الشهادة بالحق"], verses: [D("4:135"), D("5:8"), D("16:90", [], "general")] },
  { id: "amana", title: "الأمانة وأداؤها", fiqhi: false, aliases: ["أمانة", "الأمانات", "رد الأمانة", "حفظ الأمانة", "الخيانة"], verses: [D("4:58"), D("23:8", [], "general"), D("8:27", [], "general")] },
  { id: "tathabbut", title: "التثبّت من الأخبار", fiqhi: false, aliases: ["التثبت", "الأخبار", "الإشاعات", "نقل الأخبار", "خبر الفاسق", "الشائعات"], verses: [D("49:6"), D("17:36", [], "general")] },
  { id: "ghiba", title: "الغيبة وسوء الظن", fiqhi: false, aliases: ["غيبة", "الغيبه", "سوء الظن", "الظن", "التجسس", "السخرية", "الاستهزاء"], verses: [D("49:12", [R("49:11")])] },
  { id: "shura", title: "الشورى", fiqhi: false, aliases: ["شورى", "المشورة", "الاستشارة", "التشاور"], verses: [D("3:159"), D("42:38")] },
  { id: "zakat-masarif", title: "مصارف الزكاة", fiqhi: true, aliases: ["الزكاة", "زكاة", "أصناف الزكاة", "من يستحق الزكاة", "المساكين", "الفقراء", "العاملين عليها"], verses: [D("9:60"), D("2:177", [], "general")] },
  { id: "siyam", title: "الصيام", fiqhi: true, aliases: ["صيام", "الصوم", "صوم رمضان", "رمضان", "الإفطار", "الصائم"], verses: [D("2:183", [C("2:184"), C("2:185")]), D("2:187")] },
  { id: "hijab", title: "الحجاب والستر", fiqhi: true, aliases: ["حجاب", "الحجاب", "الستر", "الجلباب", "الخمار", "غض البصر", "الزينة"], verses: [D("24:31", [R("24:30")]), D("33:59")] },
  { id: "dayn", title: "كتابة الدّين والعقود", fiqhi: true, aliases: ["الدين", "الدَّين", "كتابة الدين", "العقود", "الوفاء بالعقود", "الإشهاد", "الرهن", "البيع"], verses: [D("2:282", [R("2:283")]), D("5:1")] },
  { id: "akl-mal", title: "أكل المال بالباطل", fiqhi: true, aliases: ["أكل المال", "المال الحرام", "الباطل", "الرشوة", "الغش", "التجارة عن تراض", "أموال الناس"], verses: [D("4:29", [R("4:30")]), D("2:188")] },
  { id: "yatim", title: "اليتيم", fiqhi: false, aliases: ["يتيم", "اليتامى", "مال اليتيم", "كفالة اليتيم", "رعاية الأيتام"], verses: [D("4:10", [R("4:6")]), D("6:152"), D("2:220", [], "general"), D("93:9", [], "general")] },
  { id: "jar", title: "الإحسان للجار", fiqhi: false, aliases: ["الجار", "الجيران", "حق الجار", "حسن الجوار", "الإحسان"], verses: [D("4:36")] },
  { id: "sabr", title: "الصبر", fiqhi: false, aliases: ["صبر", "الصبر على البلاء", "الابتلاء", "الصابرين", "تحمل الأذى"], verses: [D("2:153", [], "general"), D("39:10", [], "general"), D("2:155", [C("2:156"), C("2:157")], "general")] },
  { id: "tawakkul", title: "التوكل والرزق", fiqhi: false, aliases: ["توكل", "التوكل", "الرزق", "رزق", "الاتكال على الله", "التقوى والرزق", "ضيق الرزق"], verses: [D("65:2", [C("65:3")]), D("11:6", [], "general")] },
  { id: "tawba", title: "التوبة وسعة الرحمة", fiqhi: false, aliases: ["توبة", "التوبة", "المغفرة", "الرحمة", "القنوط", "اليأس من رحمة الله", "الاستغفار", "الذنوب"], verses: [D("39:53", [C("39:54"), R("4:48")])] },
  { id: "israf", title: "الإسراف", fiqhi: false, aliases: ["إسراف", "التبذير", "الاسراف", "البخل والإسراف", "الإنفاق"], verses: [D("7:31"), D("17:26", [C("17:27")]), D("25:67", [], "general")] },
  { id: "kibr", title: "الكِبر والتواضع", fiqhi: false, aliases: ["الكبر", "التكبر", "التواضع", "الغرور", "العجب", "الخيلاء", "المشي في الأرض"], verses: [D("31:18", [C("31:19")]), D("17:37"), D("25:63", [], "general")] },
  { id: "hurriyya-din", title: "الحرية في الدين", fiqhi: false, aliases: ["لا إكراه", "الإكراه في الدين", "حرية الاعتقاد", "حرية الدين", "الإكراه", "حرية الإيمان"], verses: [D("2:256", [R("10:99"), R("18:29")]), D("109:6", [], "general")] },
  { id: "silm", title: "السِّلم والقتال", fiqhi: true, scope: "قتال من يقاتلكم، لا اعتداء", boundary: "تنبيه: لا يُستدل بآيات القتال على الاعتداء أو قتل من لا يحلّ قتله؛ الميسر يقيّد القتال بمن يقاتلكم، وينهى عن المُثلة والغُلول وقتل النساء والصبيان والشيوخ.", aliases: ["السلم", "القتال", "الجهاد", "الحرب", "الصلح", "العدوان", "غير المسلمين", "معاملة غير المسلمين"], verses: [D("2:190", [R("2:193")]), D("8:61"), D("60:8", [Q("60:9")])] },
  { id: "sidq", title: "الصدق", fiqhi: false, aliases: ["صدق", "الصادقين", "الكذب", "قول الصدق", "القول السديد", "الصدق في القول"], verses: [D("9:119"), D("33:70", [], "general")] },
  { id: "itaa-nabi", title: "حكم اتباع النبي ﷺ وطاعته", fiqhi: false, scope: "حكم اتباع النبي ﷺ وطاعته", aliases: ["اتباع النبي", "طاعة النبي", "طاعة الرسول", "اتباع الرسول", "اطيعوا الرسول", "أطيعوا الله", "الاسوة الحسنة", "سنة النبي", "اتباع النبي وطاعته"], verses: [D("4:59", [C("4:80")]), D("3:31"), D("33:21")] },
  { id: "qissat-musa", title: "قصة موسى عليه السلام", fiqhi: false, scope: "قصة موسى عليه السلام", aliases: ["موسى", "قصة موسى", "موسى عليه السلام", "موسى وفرعون", "نبي موسى", "حديث موسى"], verses: [D("20:9", [C("28:3")]), D("7:103")] },
  { id: "nushuz", title: "ضرب الزوجة / التدرّج في علاج النشوز (النساء: ٣٤)", fiqhi: true, scope: "التدرّج في علاج النشوز فقط", boundary: "تنبيه: لا يُستدل بهذه الآية على ضرب الزوجة ابتداءً أو على الإيذاء؛ الميسر يرتّب العلاج: الكلمة الطيبة، ثم الهجر في الفراش، ثم ضربًا لا ضرر فيه، ويحذر من ظلمهن، ثم بعث حكمين من أهلهما.", aliases: ["النشوز", "نشوز", "ضرب الزوجة", "ضرب الزوجه", "التدرج في النشوز", "علاج النشوز", "وعظوهن", "اهجروهن", "قوامة"], verses: [D("4:34", [C("4:35")])] },
  { id: "masjid", title: "الصلاة في المسجد وعمارة المساجد", fiqhi: false, scope: "الصلاة في المسجد وعمارة المساجد", aliases: ["المسجد", "المساجد", "عمارة المساجد", "الصلاة في المسجد", "صلاة الجماعة", "الجمعة", "صلاة الجمعة", "بيوت الله", "حكم الصلاة بالمسجد"], verses: [D("9:18"), D("62:9"), D("24:36")] }
];

const refs = new Set();
for (const t of TOPICS) for (const v of t.verses) { refs.add(v.ref); for (const w of v.with) refs.add(w.ref); }
const MISC = [
  { id: "waylun-lilmusallin", kind: "truncate", patterns: [["ويل", "للمصلين"], ["ويل", "للمصلي"]], notIf: ["ساهون", "سهو"], refs: ["107:4", "107:5"], label: "اقتطاع الآية قبل تمامها" },
  { id: "la-taqrabu-salah", kind: "truncate", patterns: [["لا", "تقربوا", "الصلاة"], ["ولا", "تقربوا", "الصلاة"]], notIf: ["سكاري", "تعلموا", "سكارى", "سكر"], refs: ["4:43"], label: "اقتطاع الآية قبل تمامها" }
];
for (const m of MISC) for (const r of m.refs) refs.add(r);

const cache = new Map();
async function muyassar(ref) {
  const { s, a } = parseRef(ref);
  if (!cache.has(ref)) cache.set(ref, await fetchTafsir("ar-tafsir-muyassar", s, a));
  return cache.get(ref);
}
function excerptOf(text, max = 280) {
  const sents = sentencesOf(text);
  let out = "";
  for (const s of sents) {
    if (out && (out + " " + s).length > max) break;
    out = out ? out + " " + s : s;
    if (out.length >= max) break;
  }
  if (out.length > max) out = out.slice(0, out.lastIndexOf(" ", max) > 0 ? out.lastIndexOf(" ", max) : max);
  return out;
}
const LONG = new Set(["4:34"]);
const excerpts = [];
for (const ref of [...refs].sort()) {
  const text = await muyassar(ref);
  if (!text.trim()) throw new Error(`muyassar empty for ${ref}`);
  const { s, a } = parseRef(ref);
  excerpts.push({ source: "ar-tafsir-muyassar", surah: s, ayah: a, excerpt: excerptOf(text.trim(), LONG.has(ref) ? 700 : 280), status: "reviewed" });
}
const out = { topics: TOPICS.map((t) => ({ ...t, status: "reviewed", mode: "lookup" })), excerpts };
fs.writeFileSync(path.join(process.cwd(), "content/curated/topics.json"), JSON.stringify(out, null, 1));
fs.writeFileSync(path.join(process.cwd(), "content/curated/misconceptions.json"), JSON.stringify({ items: MISC.map((m) => ({ ...m, status: "reviewed" })) }, null, 1));
console.log("topics", TOPICS.length, "excerpts", excerpts.length);
