// Strictly allowlisted 6 Sunni tafsirs ONLY (never الكشاف, الرازي, مقاتل)
export const ALLOWED_TAFSIRS = [
  { slug: "ar-tafsir-muyassar", source: "التفسير الميسر", scholar: "نخبة من العلماء", fallback: "ar.muyassar" },
  { slug: "ar-tafseer-al-saddi", source: "تفسير السعدي", scholar: "عبد الرحمن السعدي", fallback: null },
  { slug: "ar-tafsir-ibn-kathir", source: "تفسير ابن كثير", scholar: "ابن كثير", fallback: null },
  { slug: "ar-tafsir-al-tabari", source: "تفسير الطبري", scholar: "الطبري", fallback: null },
  { slug: "ar-tafsir-al-baghawi", source: "تفسير البغوي", scholar: "البغوي", fallback: "ar.baghawi" },
  { slug: "ar-tafseer-al-qurtubi", source: "تفسير القرطبي", scholar: "القرطبي", fallback: "ar.qurtubi" }
];

const ALLOWED_SLUGS = new Set(ALLOWED_TAFSIRS.map((t) => t.slug));
const CDN_BASE = "https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir";

const cache = new Map();
const MAX_CACHE = 1500;

function cacheSet(key, val) {
  if (cache.size >= MAX_CACHE) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(key, val);
}

async function fetchJsonTimed(url, timeoutMs = 7000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSingleTafsir(item, surah, ayah) {
  if (!ALLOWED_SLUGS.has(item.slug)) {
    throw new Error(`Disallowed tafsir slug: ${item.slug}`);
  }
  const key = `${item.slug}/${surah}/${ayah}`;
  if (cache.has(key)) return cache.get(key);

  let text = "";
  try {
    const json = await fetchJsonTimed(`${CDN_BASE}/${item.slug}/${surah}/${ayah}.json`);
    text = String(json?.text || "").trim();
  } catch {
    if (item.fallback) {
      try {
        const json = await fetchJsonTimed(`https://api.alquran.cloud/v1/ayah/${surah}:${ayah}/${item.fallback}`);
        text = String(json?.data?.text || "").trim();
      } catch {
        text = "";
      }
    }
  }

  // Handle grouped tafsirs (some commentaries place tafsir on the first ayah of a passage)
  if (!text && ayah > 1) {
    for (let back = ayah - 1; back >= Math.max(1, ayah - 5); back -= 1) {
      try {
        const json = await fetchJsonTimed(`${CDN_BASE}/${item.slug}/${surah}/${back}.json`, 4000);
        const t = String(json?.text || "").trim();
        if (t) { text = t; break; }
      } catch {
        // continue
      }
    }
  }

  const clean = text.replace(/\s+/g, " ").trim();
  if (clean) cacheSet(key, clean);
  return clean;
}

/**
 * Collects allowlisted Sunni tafsir excerpts for a given surah & ayah.
 * Fetches الميسر, السعدي, and ابن كثير in parallel first (fast & comprehensive),
 * and falls back to الطبري / البغوي / القرطبي if fewer than 2 returned.
 */
export async function collectAllowlistedTafsirs(surah, ayah) {
  const primary = ALLOWED_TAFSIRS.slice(0, 3);
  const results = await Promise.all(
    primary.map(async (item) => {
      const text = await fetchSingleTafsir(item, surah, ayah);
      return text ? { source: item.source, scholar: item.scholar, text: text.slice(0, 1200) } : null;
    })
  );
  const collected = results.filter(Boolean);

  if (collected.length < 2) {
    const secondary = ALLOWED_TAFSIRS.slice(3);
    const more = await Promise.all(
      secondary.map(async (item) => {
        const text = await fetchSingleTafsir(item, surah, ayah);
        return text ? { source: item.source, scholar: item.scholar, text: text.slice(0, 1200) } : null;
      })
    );
    for (const m of more) {
      if (m) collected.push(m);
    }
  }

  return collected;
}

export function conciseExcerpt(text, maxChars = 320) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  const sentences = clean.split(/(?<=[.!?؟۔])\s+/);
  let out = "";
  for (const s of sentences) {
    const next = out ? `${out} ${s}` : s;
    if (out && next.length > maxChars) break;
    out = next;
  }
  if (out.length > maxChars) {
    const cut = out.lastIndexOf(" ", maxChars);
    out = out.slice(0, cut > 40 ? cut : maxChars) + "…";
  }
  return out;
}
