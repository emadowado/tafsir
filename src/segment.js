const ORDER = ["maana", "hadith", "salaf", "qiraat", "fawaid", "other"];

const NAMES = {
  maana: { title: "المعنى", one: "معنى", two: "معنيان", few: "معانٍ", many: "معنى" },
  hadith: { title: "الأحاديث", one: "حديث", two: "حديثان", few: "أحاديث", many: "حديثاً" },
  salaf: { title: "أقوال السلف", one: "قول", two: "قولان", few: "أقوال", many: "قولاً" },
  qiraat: { title: "القراءات", one: "قراءة", two: "قراءتان", few: "قراءات", many: "قراءة" },
  fawaid: { title: "فوائد", one: "فائدة", two: "فائدتان", few: "فوائد", many: "فائدة" },
  other: { title: "أخرى", one: "أخرى", two: "أخريان", few: "أُخَر", many: "أخرى" }
};

const HADITH = /قال رسول الله|قال النبي صلى الله عليه وسلم|حدثنا|أخبرنا|حدثني|أخبرني|أنبأنا|روى |رواه |أخرجه/;
const SALAF = /قال (?:ابن عباس|ابن مسعود|ابن عمر|ابن الزبير|مجاهد|قتادة|الحسن|عكرمة|سعيد بن جبير|الضحاك|السدي|ابن زيد|ابن جريج|مقاتل|الكلبي|أبي بن كعب|أبيّ بن كعب|عطاء|الربيع|وهب|زيد بن أسلم)/;
const QIRAAT = /وفي قراءة|قرأ |وقرأ |قراءة /;
const FAWAID = /فائدة|من فوائد|تنبيه|لطيفة/;
const MAANA = /(?:^|[\s])(?:أي |يعني |المراد |ومعنى |والمعنى |معناه |تفسيره )/;

export function splitSentences(text) {
  const parts = [];
  let buf = "";
  for (let i = 0; i < text.length; i += 1) {
    buf += text[i];
    const punct = ".!?؟".includes(text[i]) && (i === text.length - 1 || /\s/.test(text[i + 1]));
    const para = text[i] === "\n" && text[i + 1] === "\n";
    if (punct || para) {
      if (para) {
        while (i + 1 < text.length && text[i + 1] === "\n") {
          i += 1;
          buf += "\n";
        }
      }
      parts.push(buf);
      buf = "";
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

export function classify(sentence) {
  if (QIRAAT.test(sentence)) return "qiraat";
  if (HADITH.test(sentence)) return "hadith";
  if (SALAF.test(sentence)) return "salaf";
  if (FAWAID.test(sentence)) return "fawaid";
  if (MAANA.test(sentence)) return "maana";
  return "other";
}

export function segment(text) {
  const cards = [];
  let pending = "";
  for (const sentence of splitSentences(text)) {
    if (/^\s*$/.test(sentence)) {
      if (cards.length) cards[cards.length - 1].text += sentence;
      else pending += sentence;
      continue;
    }
    const type = classify(sentence);
    const body = pending + sentence;
    pending = "";
    const last = cards[cards.length - 1];
    if (last && last.type === type) last.text += body;
    else cards.push({ type, text: body });
  }
  if (pending && cards.length) cards[cards.length - 1].text += pending;
  else if (pending) cards.push({ type: "other", text: pending });
  return cards;
}

export function typeTitle(type) {
  return NAMES[type].title;
}

export function countPhrase(type, count) {
  const name = NAMES[type];
  const word = count === 1 ? name.one : count === 2 ? name.two : count <= 10 ? name.few : name.many;
  return { type, count, word, title: name.title };
}

export function tally(cards) {
  const counts = Object.fromEntries(ORDER.map((type) => [type, 0]));
  for (const card of cards) counts[card.type] += 1;
  return ORDER.filter((type) => counts[type] > 0).map((type) => countPhrase(type, counts[type]));
}

const ISNAD = /(?:حدثنا|أخبرنا|حدثني|أخبرني|أنبأنا|أنبأني)[\s\S]{12,900}?(?=\s(?:قال|أن|إن)\s|:\s|"|»|$)/g;

export function isnadRanges(text) {
  const ranges = [];
  ISNAD.lastIndex = 0;
  let match = ISNAD.exec(text);
  while (match) {
    const span = match[0];
    const links = span.match(/حدثنا|أخبرنا|حدثني|أخبرني|أنبأنا|عن /g) || [];
    if (links.length >= 2) ranges.push([match.index, match.index + span.length]);
    if (match.index === ISNAD.lastIndex) ISNAD.lastIndex += 1;
    match = ISNAD.exec(text);
  }
  return ranges;
}

const ASBAB = /سبب نزول|نزلت في|فأنزل الله|أنزل الله هذه|لما نزلت/;

export function extractAsbab(text) {
  if (!text) return "";
  const chunks = text.split(/\n\n+/);
  const chosen = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const paragraph = chunks[i].trim();
    if (!paragraph) continue;
    if (/سبب نزول/.test(paragraph) && paragraph.length < 48) {
      chosen.push(paragraph);
      const next = chunks[i + 1] ? chunks[i + 1].trim() : "";
      if (next && /فأنزل|نزلت|أنزل/.test(next)) chosen.push(next);
      continue;
    }
    if (ASBAB.test(paragraph)) chosen.push(paragraph);
  }
  const seen = new Set();
  return chosen.filter((paragraph) => {
    if (seen.has(paragraph)) return false;
    seen.add(paragraph);
    return true;
  }).join("\n\n");
}

export const LONG = new Set(["kathir", "tabari", "ashur"]);
