import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const metaPath = process.env.QURAN_META || "/tmp/quran-meta.json";
const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")).data;

function cmp(s1, a1, s2, a2) {
  if (s1 !== s2) return s1 - s2;
  return a1 - a2;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stripMarks(value) {
  return String(value || "")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/\s+/g, " ")
    .trim();
}

function juzLabel(text, surahName) {
  const cleaned = String(text || "")
    .replace(/\u0670/g, "ا")
    .replace(/[\u064B-\u065F\u06D6-\u06ED\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/\u06CC/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
  let words = cleaned.split(" ").filter(Boolean);
  if (stripMarks(words[0] || "") === "بسم") words = words.slice(4);
  words = words.filter((word) => stripMarks(word).length > 1);
  if (!words.length) return stripMarks(surahName).replace(/^سورة\s+/, "");
  return words.slice(0, 2).join(" ");
}

function shortSurah(name) {
  return String(name)
    .replace(/^سُورَةُ\s+/, "")
    .replace(/^سورة\s+/, "")
    .replace(/\u0670/g, "ا")
    .replace(/[\u06D6-\u06ED]/g, "")
    .trim();
}

const surahs = meta.surahs.references.map((surah) => ({
  n: surah.number,
  name: shortSurah(surah.name),
  ayahs: surah.numberOfAyahs
}));
const bySurah = new Map(surahs.map((surah) => [surah.n, surah]));

const pageStarts = meta.pages.references.map((ref, index) => ({ page: index + 1, surah: ref.surah, ayah: ref.ayah }));
function pageOf(surah, ayah) {
  let found = 1;
  for (const page of pageStarts) {
    if (cmp(page.surah, page.ayah, surah, ayah) <= 0) found = page.page;
    else break;
  }
  return found;
}
for (const surah of surahs) {
  const start = pageOf(surah.n, 1);
  const end = pageOf(surah.n, surah.ayahs);
  surah.pages = Math.max(1, end - start + 1);
}

const juzStarts = meta.juzs.references;
const ayahTexts = await Promise.all(juzStarts.map(async (start) => {
  const json = await fetch(`https://api.alquran.cloud/v1/ayah/${start.surah}:${start.ayah}`).then((res) => res.json());
  return json.data.text;
}));

const juzs = juzStarts.map((start, index) => {
  const next = juzStarts[index + 1] || { surah: 115, ayah: 1 };
  const slices = [];
  for (const surah of surahs) {
    if (surah.n < start.surah || surah.n > next.surah) continue;
    if (surah.n === next.surah && next.ayah === 1) continue;
    const from = surah.n === start.surah ? start.ayah : 1;
    const to = surah.n === next.surah ? next.ayah - 1 : surah.ayahs;
    if (to < from) continue;
    const ayahs = to - from + 1;
    const pages = Math.max(1, Math.round(surah.pages * (ayahs / surah.ayahs)));
    slices.push({ n: surah.n, from, to, ayahs, pages });
  }
  const label = juzLabel(ayahTexts[index], bySurah.get(start.surah).name);
  return {
    n: index + 1,
    label,
    startSurah: start.surah,
    startAyah: start.ayah,
    surahs: slices
  };
});

function iso(date) {
  return date.toISOString().slice(0, 10);
}
function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function slicesOf(juzNumber) {
  const juz = juzs.find((item) => item.n === juzNumber);
  return juz.surahs.map((surah) => ({ j: juz.n, s: surah.n, pages: surah.pages }));
}

function study(member, from, to, juzNumbers, seed, rest, options = {}) {
  const rng = mulberry32(seed);
  const slices = juzNumbers.flatMap(slicesOf);
  const budget = Math.min(options.maxPages || Infinity, slices.reduce((sum, slice) => sum + slice.pages, 0));
  const days = [];
  for (let date = new Date(`${from}T00:00:00Z`); iso(date) <= to; date = addDays(date, 1)) {
    if (date.getUTCDay() === 5 || rng() < rest) continue;
    days.push(iso(date));
  }
  if (!days.includes(to)) days.push(to);
  let chosen = days;
  if (options.spread && days.length > budget) {
    chosen = [];
    for (let i = 0; i < budget; i += 1) {
      const index = Math.round((i * (days.length - 1)) / Math.max(1, budget - 1));
      chosen.push(days[index]);
    }
  } else chosen = days.slice(0, budget);
  const events = [];
  let cursor = 0;
  let donePages = 0;
  for (const day of chosen) {
    if (cursor >= slices.length) break;
    const slice = slices[cursor];
    events.push({ m: member, d: day, j: slice.j, s: slice.s, k: "m" });
    donePages += 1;
    if (donePages >= slice.pages) {
      events.push({ m: member, d: day, j: slice.j, s: slice.s, k: "c" });
      cursor += 1;
      donePages = 0;
    }
  }
  return events;
}

function streakReviews(member, end, days, surahsToTouch) {
  const events = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = iso(addDays(new Date(`${end}T00:00:00Z`), -i));
    const picks = surahsToTouch.slice(i % surahsToTouch.length, (i % surahsToTouch.length) + 2);
    for (const item of picks) events.push({ m: member, d: date, j: item.j, s: item.s, k: "r" });
  }
  return events;
}

const you = study("you", "2024-01-08", "2026-11-22", [30, 29, 28, 27, 26, 25, 24, 23, 22], 11, 0.74);
const youDone = you.filter((event) => event.k === "c");
const youRecent = youDone.slice(-12);
const layla = study("layla", "2024-03-04", "2025-08-01", [29], 21, 0.62);
const yusuf = study("yusuf", "2024-06-12", "2026-06-01", [28], 31, 0.7);
const sara = study("sara", "2025-02-03", "2026-09-01", [30], 41, 0.78);
const fahd = study("fahd", "2024-09-02", "2026-11-14", [27], 51, 0.55, { spread: true, maxPages: 14 });

const events = [
  ...you,
  ...streakReviews("you", "2026-11-26", 28, youRecent.length ? youRecent : [{ j: 30, s: 114 }]),
  ...layla,
  ...streakReviews("layla", "2026-11-26", 54, layla.filter((event) => event.k === "c").slice(-8)),
  ...yusuf,
  ...streakReviews("yusuf", "2026-11-26", 9, yusuf.filter((event) => event.k === "c").slice(-6)),
  ...sara,
  ...streakReviews("sara", "2026-11-26", 3, sara.filter((event) => event.k === "c").slice(-4)),
  ...fahd
].sort((a, b) => a.d.localeCompare(b.d) || a.m.localeCompare(b.m));

const data = {
  source: "https://api.alquran.cloud/v1/meta and /v1/ayah for juz opening words",
  today: "2026-11-26",
  surahs,
  juzs,
  galaxy: {
    id: "akhawiya",
    name: "مجرة الأخوياء",
    code: "AKH-204",
    members: [
      { id: "you", name: "عماد", color: "#cbb6ff", joined: "2024-01-08" },
      { id: "layla", name: "ليلى", color: "#ff9ec8", joined: "2024-03-04" },
      { id: "yusuf", name: "يوسف", color: "#7ee0d0", joined: "2024-06-12" },
      { id: "sara", name: "سارة", color: "#f0d7a6", joined: "2025-02-03" },
      { id: "fahd", name: "فهد", color: "#8eb6ff", joined: "2024-09-02", slacker: true }
    ]
  },
  events
};

fs.writeFileSync(path.join(ROOT, "content", "hifz-demo.json"), JSON.stringify(data));
const youComplete = you.filter((event) => event.k === "c");
console.log(`juzs ${juzs.length} surahs ${surahs.length} events ${events.length}`);
console.log("juz30", juzs[29].label, "surahs", juzs[29].surahs.length);
console.log("juz29", juzs[28].label);
console.log("you completed", youComplete.length, "last", youComplete.at(-1));
console.log("fahd last", fahd.at(-1));
