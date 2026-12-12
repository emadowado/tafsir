import { ALLOWED } from "./data.js";
import { sentencesOf } from "../../scripts/new-common.mjs";

const CDN = "https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir";
const FALLBACK = { "ar-tafsir-muyassar": "ar.muyassar", "ar-tafseer-al-qurtubi": "ar.qurtubi", "ar-tafsir-al-baghawi": "ar.baghawi" };
export const FAIL_MESSAGE = "تعذّر جلب التفسير الآن — حاول لاحقًا";

const memory = new Map();
let dbp;
function db() {
  dbp ||= new Promise((resolve) => {
    const guard = setTimeout(() => resolve(null), 1500);
    try {
      const req = indexedDB.open("tafsir-new", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("t");
      req.onsuccess = () => { clearTimeout(guard); resolve(req.result); };
      req.onerror = () => { clearTimeout(guard); resolve(null); };
    } catch { clearTimeout(guard); resolve(null); }
  });
  return dbp;
}
async function idbGet(key) {
  const d = await db();
  if (!d) return undefined;
  return new Promise((resolve) => {
    const req = d.transaction("t").objectStore("t").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(undefined);
  });
}
async function idbSet(key, value) {
  const d = await db();
  if (!d) return;
  try { d.transaction("t", "readwrite").objectStore("t").put(value, key); } catch {}
}

async function timed(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRaw(slug, s, a) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const json = await timed(`${CDN}/${slug}/${s}/${a}.json`);
      return String(json.text || "");
    } catch (error) { lastError = error; }
  }
  const edition = FALLBACK[slug];
  if (edition) {
    try {
      const json = await timed(`https://api.alquran.cloud/v1/ayah/${s}:${a}/${edition}`);
      return String(json.data?.text || "");
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error("tafsir");
}

export async function getRaw(slug, s, a) {
  if (!Object.hasOwn(ALLOWED, slug)) throw new Error(`tafsir source not allowed: ${slug}`);
  const key = `${slug}/${s}/${a}`;
  if (memory.has(key)) return memory.get(key);
  const job = (async () => {
    const cached = await idbGet(key);
    if (typeof cached === "string") return cached;
    const value = await fetchRaw(slug, s, a);
    await idbSet(key, value);
    return value;
  })();
  memory.set(key, job);
  job.catch(() => memory.delete(key));
  return job;
}

export async function getTafsir(slug, s, a) {
  const direct = (await getRaw(slug, s, a)).trim();
  if (direct) return { text: direct, from: a, to: a, grouped: false };
  for (let back = a - 1; back >= Math.max(1, a - 40); back -= 1) {
    const text = (await getRaw(slug, s, back)).trim();
    if (text) return { text, from: back, to: a, grouped: true };
  }
  return { text: "", from: a, to: a, grouped: false };
}

export function makeExcerpt(text, max = 220, startSentence = 0) {
  const clean = text.replace(/\s+/g, " ").trim();
  const sents = sentencesOf(clean);
  let out = "";
  for (let i = startSentence; i < sents.length; i += 1) {
    const next = out ? `${out} ${sents[i]}` : sents[i];
    if (out && next.length > max) break;
    out = next;
    if (out.length >= max) break;
  }
  let cut = false;
  if (out.length > max) {
    const at = out.lastIndexOf(" ", max);
    out = out.slice(0, at > 20 ? at : max);
    cut = true;
  }
  return { text: out, truncated: cut, sentences: sents.length };
}
