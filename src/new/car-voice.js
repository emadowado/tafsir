import { normalise } from "../../scripts/new-common.mjs";

const fold = (s) => normalise(s).replace(/ة/g, "ه").replace(/\s+/g, " ").trim();

const RECITER_WORDS = [
  ["عفاسي", "alafasy"],
  ["حصري", "husary"],
  ["سديس", "sudais"],
  ["منشاوي", "minshawi"],
  ["عبدالباسط", "abdulbasit"],
  ["معيقلي", "maher"],
  ["دوسري", "yasser"]
];
const TAFSIR_WORDS = [
  ["سعدي", "ar-tafseer-al-saddi"],
  ["ميسر", "ar-tafsir-muyassar"],
  ["ابن كثير", "ar-tafsir-ibn-kathir"],
  ["كثير", "ar-tafsir-ibn-kathir"],
  ["طبري", "ar-tafsir-al-tabari"],
  ["بغوي", "ar-tafsir-al-baghawi"],
  ["قرطبي", "ar-tafseer-al-qurtubi"]
];

function digits(s) {
  return Number(String(s).replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x0660).replace(/[\u06f0-\u06f9]/g, (d) => d.charCodeAt(0) - 0x06f0));
}

function dropWords(text, words) {
  let out = ` ${text} `;
  for (const word of words) out = out.split(` ${word} `).join(" ");
  return out.replace(/\s+/g, " ").trim();
}

export function parseCarCommand(text) {
  const n = fold(text);
  if (!n) return { type: "none" };
  if (/^(وقف|اسكت|اوقف|قف|سكوت)$/.test(n)) return { type: "pause" };
  if (/^(كمل|اكمل|استمر|شغل)$/.test(n)) return { type: "resume" };
  if (n.includes("بعد") && (n.includes("ايه") || n.includes("ليه"))) return { type: "next" };
  if (n === "ارجع" || n === "السابق" || (n.includes("قبل") && n.includes("ايه"))) return { type: "prev" };
  if (n.includes("اعد التفسير") || n.includes("اعاده التفسير")) return { type: "repeat-tafsir" };
  if (n.includes("اعد الايه") || n.includes("اعد التلاوه")) return { type: "repeat" };
  if (n.includes("شيخ") || n.includes("قارئ")) {
    for (const [word, id] of RECITER_WORDS) if (n.includes(word)) return { type: "reciter", id };
  }
  if ((n.includes("تفسير") || n.includes("خل التفسير")) && !n.includes("وديني") && !n.includes("استدلال") && !n.includes("هذه الايه")) {
    for (const [word, id] of TAFSIR_WORDS) if (n.includes(word)) return { type: "tafsir", id };
  }
  if (n.includes("وش تفسير") || n.includes("فسر هذه") || n.includes("تفسير هذه الايه")) return { type: "explain" };
  if (n.includes("ايه الكرسي")) return { type: "go", surah: "البقره", ayah: 255 };
  if (n.includes("استدلال") || n.startsWith("ابي ")) {
    const q = dropWords(n, ["ابي", "ابغى", "ابغي", "ايه", "استدلال", "عن", "لحكم", "حكم", "في", "وش", "ممكن", "يا"]);
    return { type: "dalil", q };
  }
  if (n.includes("وديني") || n.includes("افتح") || n.includes("روح") || n.includes("سوره")) {
    let rest = dropWords(n, ["وديني", "لتفسير", "افتح", "روح", "الى", "الي", "سوره", "تفسير"]);
    const ayah = rest.match(/(?:ايه)\s+([0-9\u0660-\u0669\u06f0-\u06f9]+)/);
    let a = null;
    if (ayah) {
      a = digits(ayah[1]);
      rest = rest.replace(ayah[0], "").trim();
    }
    return { type: "go", surah: rest, ayah: a };
  }
  const only = n.match(/^(?:ايه)\s+([0-9\u0660-\u0669\u06f0-\u06f9]+)$/);
  if (only) return { type: "go", ayah: digits(only[1]) };
  if (n === "تفسر" || n === "يا تفسر" || n === "تفسير") return { type: "wake" };
  return { type: "none", text: n };
}
