import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "content", "quran");
const META = path.join(OUT, "meta.json");

if (fs.existsSync(META) && process.env.FORCE !== "1") {
  const meta = JSON.parse(fs.readFileSync(META, "utf8"));
  if (meta.ayahs?.length === 6236 && fs.existsSync(path.join(OUT, "juz", "30.json")) && fs.existsSync(path.join(OUT, "roots.json"))) {
    console.log("quran cache is complete");
    process.exit(0);
  }
}

async function getJson(url) {
  let last;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return await res.json();
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw last;
}

const chapterJson = await getJson("https://api.quran.com/api/v4/chapters?language=ar");
const surahs = chapterJson.chapters.map((chapter) => ({
  n: chapter.id,
  name: chapter.name_arabic,
  ayahs: chapter.verses_count,
  page: chapter.pages[0],
  place: chapter.revelation_place === "madinah" ? "madani" : "makki"
}));

const juzJson = await getJson("https://api.quran.com/api/v4/juzs");
const juzs = [];
const seenJuz = new Set();
for (const juz of juzJson.juzs) {
  if (seenJuz.has(juz.juz_number)) continue;
  seenJuz.add(juz.juz_number);
  const first = Object.entries(juz.verse_mapping)[0];
  juzs.push({ n: juz.juz_number, surah: Number(first[0]), ayah: Number(String(first[1]).split("-")[0]) });
}
juzs.sort((a, b) => a.n - b.n);

const pages = new Array(605);
const ayahs = [];
let cursor = 0;
const numbers = Array.from({ length: 604 }, (_, index) => index + 1);
async function worker() {
  while (cursor < numbers.length) {
    const number = numbers[cursor];
    cursor += 1;
    const json = await getJson(`https://api.quran.com/api/v4/verses/by_page/${number}?words=true&word_fields=text_uthmani,line_number&per_page=50`);
    const lines = new Map();
    const counters = {};
    const texts = new Map();
    let juz = json.verses[0]?.juz_number || 1;
    for (const verse of json.verses) {
      juz = verse.juz_number || juz;
      const words = [];
      for (const word of verse.words || []) {
        const line = word.line_number || 1;
        if (!lines.has(line)) lines.set(line, []);
        if (word.char_type_name === "end") {
          lines.get(line).push({ e: verse.verse_key });
          continue;
        }
        if (word.char_type_name !== "word" || !word.text_uthmani) continue;
        const index = counters[verse.verse_key] || 0;
        counters[verse.verse_key] = index + 1;
        lines.get(line).push({ k: verse.verse_key, u: word.text_uthmani, i: index });
        words.push(word.text_uthmani);
      }
      texts.set(verse.verse_key, words.join(" "));
    }
    const max = Math.max(15, ...lines.keys());
    const packed = [];
    for (let n = 1; n <= max; n += 1) packed.push(lines.get(n) || []);
    pages[number] = { n: number, j: juz, lines: packed };
    for (const verse of json.verses) {
      const [surah, ayah] = verse.verse_key.split(":").map(Number);
      ayahs.push([surah, ayah, number, texts.get(verse.verse_key) || ""]);
    }
    if (number % 40 === 0) console.log(`page ${number}`);
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
ayahs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
if (ayahs.length !== 6236) throw new Error(`expected 6236 ayahs, got ${ayahs.length}`);

fs.mkdirSync(path.join(OUT, "juz"), { recursive: true });
for (let juz = 1; juz <= 30; juz += 1) {
  const group = pages.filter((page) => page && page.j === juz).map(({ n, lines }) => ({ n, lines }));
  fs.writeFileSync(path.join(OUT, "juz", `${String(juz).padStart(2, "0")}.json`), JSON.stringify(group));
}

const morphPath = path.join(OUT, "morphology.txt");
if (!fs.existsSync(morphPath) || process.env.FORCE === "1") {
  const res = await fetch("https://raw.githubusercontent.com/mustafa0x/quran-morphology/master/quran-morphology.txt");
  if (!res.ok) throw new Error(`morphology ${res.status}`);
  fs.writeFileSync(morphPath, Buffer.from(await res.arrayBuffer()));
}
const roots = {};
const rl = readline.createInterface({ input: fs.createReadStream(morphPath) });
for await (const line of rl) {
  const [loc, , , feat] = line.split("\t");
  if (!loc || !feat) continue;
  const root = feat.match(/ROOT:([^|]+)/);
  if (!root) continue;
  const [surah, ayah, word] = loc.split(":");
  const key = `${surah}:${ayah}:${word}`;
  roots[key] = root[1];
}
fs.writeFileSync(path.join(OUT, "roots.json"), JSON.stringify(roots));
fs.writeFileSync(META, JSON.stringify({ surahs, juzs, ayahs }));
console.log(`ayahs ${ayahs.length}, juz files 30, roots ${Object.keys(roots).length}`);
