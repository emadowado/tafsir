import { normalise } from "../../scripts/new-common.mjs";

export function verseWords(text) {
  const out = [];
  for (const raw of text.split(/\s+/)) {
    if (!raw) continue;
    const norm = normalise(raw);
    if (norm) out.push({ raw, norm });
  }
  return out;
}

export function buildLayout(surahs) {
  const L = { norm: [], raw: [], verseOf: [], vS: [], vA: [], vStart: [], surahOfWord: [], sFirst: [] };
  surahs.forEach((ayahs, si) => {
    L.sFirst.push(L.vS.length);
    ayahs.forEach((text, ai) => {
      const vi = L.vS.length;
      L.vS.push(si + 1);
      L.vA.push(ai + 1);
      L.vStart.push(L.norm.length);
      for (const w of verseWords(text)) {
        L.norm.push(w.norm);
        L.raw.push(w.raw);
        L.verseOf.push(vi);
        L.surahOfWord.push(si + 1);
      }
    });
  });
  L.vStart.push(L.norm.length);
  return L;
}

export const verseIndex = (L, s, a) => L.sFirst[s - 1] + a - 1;

function forms(raw, norm) {
  const set = new Set([norm]);
  if (raw && /\u0670/.test(raw)) {
    const v2 = normalise(raw.replace(/\u0670/g, "ا"));
    set.add(v2);
    set.add(v2.replace(/وا/g, "ا"));
  }
  return [...set];
}

export function buildTrigrams(L) {
  const map = new Map();
  const add = (key, g) => {
    const list = map.get(key);
    if (list) {
      if (list[list.length - 1] !== g) list.push(g);
    } else map.set(key, [g]);
  };
  for (let g = 0; g + 2 < L.norm.length; g += 1) {
    if (L.surahOfWord[g] !== L.surahOfWord[g + 2]) continue;
    const a = forms(L.raw[g], L.norm[g]);
    const b = forms(L.raw[g + 1], L.norm[g + 1]);
    const c = forms(L.raw[g + 2], L.norm[g + 2]);
    for (const x of a) for (const y of b) for (const z of c) add(`${x} ${y} ${z}`, g);
  }
  return map;
}

export function locate(L, map, input, hintVerse) {
  const hits = [];
  for (let i = 0; i + 2 < input.length; i += 1) {
    const list = map.get(`${input[i]} ${input[i + 1]} ${input[i + 2]}`);
    if (!list || list.length > 400) continue;
    for (const g of list) hits.push([i, g]);
  }
  if (!hits.length) return null;
  hits.sort((x, y) => x[1] - y[1] || x[0] - y[0]);
  const clusters = [];
  for (const [i, g] of hits) {
    const d = g - i;
    let target = null;
    for (const c of clusters) {
      if (Math.abs(d - c.d) <= 3 && g - c.gLast <= 15 && g >= c.gLast) { target = c; break; }
    }
    if (!target) {
      target = { d, gLast: g, hits: [] };
      clusters.push(target);
    }
    target.d = d;
    target.gLast = g;
    target.hits.push([i, g]);
  }
  let best = null;
  for (const c of clusters) {
    const cover = new Set();
    let i0 = Infinity, i1 = -1, g0 = Infinity, g1 = -1;
    for (const [i, g] of c.hits) {
      cover.add(i); cover.add(i + 1); cover.add(i + 2);
      i0 = Math.min(i0, i); i1 = Math.max(i1, i + 2);
      g0 = Math.min(g0, g); g1 = Math.max(g1, g + 2);
    }
    const score = cover.size;
    const hinted = hintVerse != null && L.verseOf[g0] <= hintVerse && L.verseOf[g1] >= hintVerse ? 1 : 0;
    const cand = { score, cover: cover.size, i0, i1, g0, g1, hinted };
    if (!best || cand.score > best.score || (cand.score === best.score && (cand.hinted > best.hinted || (cand.hinted === best.hinted && cand.g0 < best.g0)))) {
      best = { ...cand, ties: 1 };
    } else if (cand.score === best.score) {
      best.ties += 1;
    }
  }
  return best;
}
