import fs from "node:fs";
import path from "node:path";
import { ALLOWED, fetchTafsir, normalise, parseRef } from "./new-common.mjs";

const ROOT = process.cwd();
const quran = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "quran-uthmani.json"), "utf8")).surahs;
const topics = JSON.parse(fs.readFileSync(path.join(ROOT, "content/curated/topics.json"), "utf8"));
const misc = JSON.parse(fs.readFileSync(path.join(ROOT, "content/curated/misconceptions.json"), "utf8"));
const refuse = JSON.parse(fs.readFileSync(path.join(ROOT, "content/curated/refuse.json"), "utf8"));

if (topics.topics.length < 20 || topics.topics.length > 30) throw new Error(`expected 20-30 topics, got ${topics.topics.length}`);
if (!refuse.keywords.length) throw new Error("refuse list empty");

function checkRef(ref) {
  const { s, a } = parseRef(ref);
  if (!quran[s - 1] || !quran[s - 1][a - 1]) throw new Error(`bad ayah ref ${ref}`);
}
for (const t of topics.topics) {
  if (!t.verses.length) throw new Error(`topic ${t.id} has no verses`);
  for (const v of t.verses) {
    checkRef(v.ref);
    if (!["direct", "general"].includes(v.strength)) throw new Error(`strength ${t.id}`);
    for (const w of v.with) { checkRef(w.ref); if (!["complement", "qualifier", "related"].includes(w.label)) throw new Error(`label ${t.id}`); }
  }
}
for (const m of misc.items) for (const r of m.refs) checkRef(r);

const cache = new Map();
async function tafsir(slug, s, a) {
  const key = `${slug}/${s}/${a}`;
  if (!cache.has(key)) cache.set(key, await fetchTafsir(slug, s, a));
  return cache.get(key);
}
let checked = 0;
const queue = topics.excerpts.slice();
async function worker() {
  while (queue.length) {
    const e = queue.pop();
    if (!Object.hasOwn(ALLOWED, e.source)) throw new Error(`source not allowed: ${e.source}`);
    const text = await tafsir(e.source, e.surah, e.ayah);
    if (!normalise(text).includes(normalise(e.excerpt))) throw new Error(`excerpt not verbatim at ${e.source} ${e.surah}:${e.ayah}`);
    checked += 1;
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
const need = new Set(topics.excerpts.map((e) => `${e.surah}:${e.ayah}`));
for (const t of topics.topics) for (const v of t.verses) for (const r of [v.ref, ...v.with.map((w) => w.ref)]) if (!need.has(r)) throw new Error(`no excerpt for ${r}`);
console.log(`verify-curated: ${topics.topics.length} topics, ${checked} excerpts verbatim`);
