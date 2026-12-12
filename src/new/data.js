import { ALLOWED, normalise } from "../../scripts/new-common.mjs";
import { buildLayout, buildTrigrams, locate, verseIndex } from "./index-core.js";
import { toAr } from "./util.js";

export const BASE = "/tafsir";
export { ALLOWED };
export const SOURCES = Object.entries(ALLOWED).map(([slug, name]) => ({ slug, name }));
export const RECITERS = {
  alafasy: { name: "العفاسي", folder: "Alafasy_128kbps" },
  sudais: { name: "السديس", folder: "Abdurrahmaan_As-Sudais_192kbps" },
  husary: { name: "الحصري", folder: "Husary_128kbps" },
  minshawi: { name: "المنشاوي", folder: "Minshawy_Murattal_128kbps" },
  abdulbasit: { name: "عبدالباسط", folder: "Abdul_Basit_Murattal_192kbps" },
  maher: { name: "المعيقلي", folder: "MaherAlMuaiqly128kbps" },
  yasser: { name: "الدوسري", folder: "Yasser_Ad-Dussary_128kbps" }
};
const pad3 = (n) => String(n).padStart(3, "0");
export const audioUrl = (reciter, s, a) => `https://everyayah.com/data/${RECITERS[reciter].folder}/${pad3(s)}${pad3(a)}.mp3`;

export const Q = { surahs: null, names: null, layout: null };
let loading;

export function loadQuran() {
  loading ||= (async () => {
    const url = `${BASE}/data/quran.min.json`;
    let res;
    try {
      const cache = await caches.open("tafsir-new-v1");
      res = await cache.match(url);
      if (!res) {
        const fresh = await fetch(url);
        if (!fresh.ok) throw new Error(`quran ${fresh.status}`);
        await cache.put(url, fresh.clone());
        res = fresh;
      }
    } catch {
      res = await fetch(url);
    }
    const json = await res.json();
    Q.surahs = json.surahs;
    Q.names = json.names;
    Q.layout = buildLayout(json.surahs);
    return Q;
  })();
  return loading;
}

export const text = (s, a) => Q.surahs[s - 1][a - 1];
export const count = (s) => Q.surahs[s - 1].length;
export const name = (s) => Q.names[s - 1];
export const refLabel = (s, a) => `سورة ${name(s)} · ${toAr(a)}`;
export const refRange = (s, a, b) => (b && b !== a ? `سورة ${name(s)} · ${toAr(a)}–${toAr(b)}` : refLabel(s, a));

export function variants(rawWord) {
  const set = new Set([normalise(rawWord)]);
  if (/\u0670/.test(rawWord)) {
    const v2 = normalise(rawWord.replace(/\u0670/g, "ا"));
    set.add(v2);
    set.add(v2.replace(/وا/g, "ا"));
  }
  return [...set];
}

let worker;
let workerReady;
let reqId = 0;
const pending = new Map();
function startWorker() {
  if (workerReady) return workerReady;
  workerReady = (async () => {
    await loadQuran();
    try {
      worker = new Worker(`${BASE}/assets/new-worker.js`);
      await new Promise((resolve, reject) => {
        worker.onmessage = (event) => {
          if (event.data.type === "ready") {
            worker.onmessage = (e) => {
              const fn = pending.get(e.data.id);
              if (fn) { pending.delete(e.data.id); fn(e.data.result); }
            };
            resolve();
          }
        };
        worker.onerror = reject;
        worker.postMessage({ type: "init", surahs: Q.surahs });
      });
    } catch {
      worker = null;
      Q.map = buildTrigrams(Q.layout);
    }
  })();
  return workerReady;
}

export async function findQuote(input, hintVerse) {
  await startWorker();
  if (!worker) return locate(Q.layout, Q.map, input, hintVerse);
  return new Promise((resolve) => {
    reqId += 1;
    pending.set(reqId, resolve);
    worker.postMessage({ type: "locate", id: reqId, input, hint: hintVerse });
  });
}

export function hintVerseIndex(s, a) {
  return verseIndex(Q.layout, s, a);
}

export function surahByName(label) {
  const n = normalise(label.replace(/^سوره?\s+/, "")).replace(/^ال/, "");
  for (let i = 0; i < Q.names.length; i += 1) {
    if (normalise(Q.names[i]).replace(/^ال/, "") === n) return i + 1;
  }
  return 0;
}
