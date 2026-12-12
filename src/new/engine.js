import { normalise, ALLOWED } from "../../scripts/new-common.mjs";
import { Q, loadQuran, findQuote, hintVerseIndex, variants, surahByName, text as ayahText, count, name as surahName } from "./data.js";
import { getRaw, getTafsir, makeExcerpt } from "./tafsir.js";
import { latinDigits, VERDICTS } from "./util.js";

const MAX_CHARS = 5000;
const MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED]/;
const STOP = new Set(["قال", "تعالي", "وقال", "في", "سوره", "ايه", "الايه", "قوله", "تفسير", "سبحانه", "والله", "اعلم", "ان", "ثم", "هذه", "الايه"]);
const SRC_WORDS = new Set(["السعدي", "الطبري", "البغوي", "القرطبي", "الميسر", "ابن", "كثير"]);
const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const isDigits = (s) => /^[\u0660-\u0669\u06F0-\u06F9]+$/.test(s);

let curated;
export async function loadCurated() {
  curated ||= Promise.all([
    fetch("/tafsir/data/topics.json").then((r) => r.json()),
    fetch("/tafsir/data/misconceptions.json").then((r) => r.json()),
    fetch("/tafsir/data/refuse.json").then((r) => r.json())
  ]).then(([topics, misc, refuse]) => ({ topics, misc: misc.items, refuse }));
  return curated;
}

function parseRefs(input) {
  const ascii = latinDigits(input);
  const found = [];
  const numeric = /(\d{1,3})\s*[:：]\s*(\d{1,3})/g;
  let m;
  while ((m = numeric.exec(ascii))) {
    const s = Number(m[1]);
    const a = Number(m[2]);
    if (s >= 1 && s <= 114 && a >= 1 && a <= count(s)) found.push({ s, a });
  }
  const mapped = ascii.replace(/\d/g, (d) => ARABIC_INDIC[Number(d)]);
  const norm = normalise(mapped);
  for (let i = 1; i <= 114; i += 1) {
    const base = normalise(surahName(i)).replace(/^ال/, "");
    if (!base) continue;
    const re = new RegExp(`(?:^|\\s)(?:ال)?${base}\\s+(?:ايه\\s+)?([\\u0660-\\u0669]+)`);
    const hit = re.exec(norm);
    if (hit) {
      const a = Number([...hit[1]].map((c) => ARABIC_INDIC.indexOf(c)).join(""));
      if (a >= 1 && a <= count(i)) found.push({ s: i, a });
    }
  }
  return found;
}

function tokenise(input) {
  const out = [];
  for (const raw of input.split(/\s+/)) {
    if (!raw) continue;
    const n = normalise(raw);
    if (!n || isDigits(n)) continue;
    out.push({ raw, n });
  }
  return out;
}

function wordDiff(user, target) {
  const m = user.length;
  const n = target.length;
  const eq = (u, t) => t.vars.includes(u.n);
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = eq(user[i], target[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && eq(user[i], target[j])) {
      ops.push({ t: "eq", user: user[i], word: target[j] });
      i += 1; j += 1;
    } else if (j < n && (i >= m || dp[i][j + 1] >= dp[i + 1][j])) {
      ops.push({ t: "add", word: target[j] });
      j += 1;
    } else {
      ops.push({ t: "del", user: user[i] });
      i += 1;
    }
  }
  const merged = [];
  for (let k = 0; k < ops.length; k += 1) {
    const cur = ops[k];
    const nxt = ops[k + 1];
    if (cur.t === "del" && nxt && nxt.t === "add") { merged.push({ t: "sub", user: cur.user, word: nxt.word }); k += 1; }
    else if (cur.t === "add" && nxt && nxt.t === "del") { merged.push({ t: "sub", user: nxt.user, word: cur.word }); k += 1; }
    else merged.push(cur);
  }
  return merged;
}

function tafsirTokens(textValue) {
  const out = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(textValue))) {
    const n = normalise(m[0]);
    if (n) out.push({ n, s: m.index, e: m.index + m[0].length });
  }
  return out;
}

export function matchClaim(claim, textValue) {
  const m = claim.length;
  if (m < 6) return null;
  const toks = tafsirTokens(textValue);
  const W = Math.ceil(m * 1.5) + 2;
  const stride = Math.max(1, Math.floor(m / 4));
  let best = null;
  for (let st = 0; st < Math.max(1, toks.length - 2); st += stride) {
    const win = toks.slice(st, st + W);
    const rows = m + 1;
    const cols = win.length + 1;
    const dp = Array.from({ length: rows }, () => new Uint16Array(cols));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = cols - 2; j >= 0; j -= 1) {
        dp[i][j] = claim[i] === win[j].n ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const score = dp[0][0];
    if (best && score <= best.score) continue;
    let i = 0, j = 0, first = -1, last = -1, long = 0;
    while (i < m && j < cols - 1) {
      if (claim[i] === win[j].n) {
        if (first < 0) first = j;
        last = j;
        if (claim[i].length > 3) long += 1;
        i += 1; j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) i += 1;
      else j += 1;
    }
    best = { score, long, from: toks[st + first]?.s, to: toks[st + last]?.e };
  }
  if (!best || best.from == null) return null;
  const ratio = best.score / m;
  if (ratio < 0.7 || best.long < 3) return null;
  return { ratio, from: best.from, to: best.to };
}

function matchMisconception(norm, items) {
  const words = new Set(norm.split(" "));
  for (const item of items) {
    if (item.status !== "reviewed") continue;
    if (item.notIf.some((w) => words.has(normalise(w)))) continue;
    for (const pattern of item.patterns) {
      const ordered = pattern.map(normalise);
      const hay = ` ${norm} `;
      if (ordered.every((w) => hay.includes(` ${w} `))) return item;
    }
  }
  return null;
}

function claimFrom(tokens, window, hint) {
  const outside = [...tokens.slice(0, window ? window[0] : tokens.length), ...tokens.slice(window ? window[1] + 1 : tokens.length)];
  const hintName = hint ? normalise(surahName(hint.s)).replace(/^ال/, "") : "";
  return outside.filter((t) => !STOP.has(t.n) && !SRC_WORDS.has(t.n) && !(hintName && t.n.replace(/^ال/, "") === hintName));
}

function versesOfRange(L, g0, g1) {
  const out = [];
  for (let vi = L.verseOf[g0]; vi <= L.verseOf[g1]; vi += 1) out.push({ s: L.vS[vi], a: L.vA[vi], text: ayahText(L.vS[vi], L.vA[vi]) });
  return out;
}

export async function verify(input, opts = {}) {
  await loadQuran();
  const cur = await loadCurated();
  const trimmed = input.length > MAX_CHARS;
  const raw = input.slice(0, MAX_CHARS).trim();
  const result = { verdict: "unknown", label: VERDICTS.unknown, input: raw, trimmed, createdAt: Date.now(), source: opts.source || "text" };
  if (!raw) { result.empty = true; return result; }
  const L = Q.layout;
  const refs = parseRefs(raw);
  const hint = refs[0] || null;
  const tokens = tokenise(raw);
  const norm = normalise(raw);
  const misc = matchMisconception(norm, cur.misc);

  let quote = null;
  const located = tokens.length >= 3 ? await findQuote(tokens.map((t) => t.n), hint ? hintVerseIndex(hint.s, hint.a) : null) : null;
  if (located) {
    const coverage = located.cover / tokens.length;
    let w0 = located.i0;
    let w1 = located.i1;
    let g0 = located.g0;
    let g1 = located.g1;
    if (coverage >= 0.6) {
      const lead = located.i0;
      const trail = tokens.length - 1 - located.i1;
      w0 = 0;
      w1 = tokens.length - 1;
      const sFirst = L.surahOfWord[g0];
      g0 = g0 - lead;
      g1 = g1 + trail;
      while (g0 < 0 || L.surahOfWord[g0] !== sFirst) g0 += 1;
      while (g1 >= L.norm.length || L.surahOfWord[g1] !== sFirst) g1 -= 1;
    }
    const target = [];
    for (let g = g0; g <= g1; g += 1) target.push({ raw: L.raw[g], norm: L.norm[g], vars: variants(L.raw[g]) });
    const user = tokens.slice(w0, w1 + 1);
    const ops = wordDiff(user, target);
    const letterError = ops.some((op) => op.t !== "eq");
    let tashkeel = false;
    let rasm = false;
    for (const op of ops) {
      if (op.t !== "eq") continue;
      if (op.word.vars.indexOf(op.user.n) > 0) rasm = true;
      const cleaned = op.user.raw.replace(/[^\u0621-\u065F\u0670-\u06ED]/g, "");
      if (MARKS.test(cleaned) && cleaned.normalize("NFC") !== op.word.raw.normalize("NFC")) tashkeel = true;
    }
    quote = { ops, letterError, tashkeel: tashkeel && result.source === "text", rasm, window: [w0, w1], verses: versesOfRange(L, g0, g1), ties: located.ties };
  }
  result.quote = quote;
  result.hint = hint;

  const claimTokens = claimFrom(tokens, quote ? quote.window : null, hint);
  result.claim = claimTokens.length >= 3 ? tokens.length && claimTokens.map((t) => t.raw).join(" ") : "";
  const claimNorm = claimTokens.map((t) => t.n);

  const baseVerses = quote ? quote.verses : hint ? [{ s: hint.s, a: hint.a, text: ayahText(hint.s, hint.a) }] : [];
  result.verses = baseVerses.slice(0, 6);

  if (misc) {
    result.verdict = "wrong";
    result.label = VERDICTS.wrong;
    result.misconception = misc;
    result.fixVerses = misc.refs.map((r) => {
      const [s, a] = r.split(":").map(Number);
      return { s, a, text: ayahText(s, a) };
    });
    result.verses = result.fixVerses;
    result.claim = result.claim || raw.slice(0, 200);
    result.note = misc.label;
    await attachExcerpt(result, result.fixVerses[0]);
    return result;
  }
  if (quote && quote.letterError) {
    result.verdict = "ayah-error";
    result.label = VERDICTS["ayah-error"];
    await attachExcerpt(result, baseVerses[0]);
    return result;
  }

  let matched = null;
  if (claimNorm.length >= 6 && baseVerses.length) {
    const jobs = [];
    for (const v of baseVerses.slice(0, 3)) {
      for (const slug of Object.keys(ALLOWED)) {
        jobs.push(getTafsir(slug, v.s, v.a).then((t) => ({ slug, v, t })));
      }
    }
    const settled = await Promise.allSettled(jobs);
    result.tafsirFailed = settled.every((s) => s.status === "rejected");
    for (const entry of settled) {
      if (entry.status !== "fulfilled" || !entry.value.t.text) continue;
      const hit = matchClaim(claimNorm, entry.value.t.text);
      if (hit && (!matched || hit.ratio > matched.hit.ratio)) matched = { ...entry.value, hit };
    }
  }
  if (matched) {
    const { t, hit, slug, v } = matched;
    const from = Math.max(0, hit.from - 90);
    const to = Math.min(t.text.length, hit.to + 90);
    result.verdict = "ok";
    result.label = VERDICTS.ok;
    result.match = { slug, name: ALLOWED[slug], s: v.s, a: v.a, text: t.text, from: hit.from, to: hit.to, ctxFrom: from, ctxTo: to, grouped: t.grouped, groupFrom: t.from, ratio: hit.ratio };
    result.tafsirSource = ALLOWED[slug];
    result.tafsirExcerpt = t.text.slice(hit.from, hit.to);
    result.focus = v;
    result.note = quote ? "نص الآية مطابق للمصحف، والمعنى موافق لما في المصدر" : "القول موافق لما في المصدر";
    return result;
  }
  if (quote && !result.claim) {
    result.verdict = "ok";
    result.label = VERDICTS.ok;
    result.note = "نص الآية مطابق للمصحف";
    result.quoteOnly = true;
    await attachExcerpt(result, baseVerses[0]);
    return result;
  }
  if (baseVerses.length) await attachExcerpt(result, baseVerses[0]);
  result.note = "لم نجد هذا القول في مصادرنا، وهذا لا يعني أنه خطأ؛ راجع أهل العلم.";
  return result;
}

async function attachExcerpt(result, verse) {
  if (!verse) return;
  result.focus = verse;
  for (const slug of ["ar-tafsir-muyassar", "ar-tafseer-al-saddi"]) {
    try {
      const t = await getTafsir(slug, verse.s, verse.a);
      if (t.text) {
        result.tafsirSource = ALLOWED[slug];
        result.tafsirExcerpt = makeExcerpt(t.text, 260).text;
        result.tafsirSlug = slug;
        return;
      }
    } catch {}
  }
  result.tafsirFailed = true;
}

export function toLastVerdict(result) {
  const verses = (result.verses || []).slice(0, 4).map((v) => ({ s: v.s, a: v.a, text: v.text }));
  const focus = result.focus || verses[0];
  return {
    verdict: result.verdict,
    label: result.label,
    claim: result.claim || "",
    verses,
    ayahRef: focus ? { s: focus.s, a: focus.a } : null,
    ayahText: verses.map((v) => v.text).join(" "),
    tafsirSource: result.tafsirSource || "",
    tafsirExcerpt: result.tafsirExcerpt || "",
    createdAt: result.createdAt
  };
}

export { getRaw };
