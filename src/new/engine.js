import { normalise, ALLOWED, CITATIONS } from "../../scripts/new-common.mjs";
import { Q, loadQuran, findQuote, hintVerseIndex, variants, surahByName, text as ayahText, count, name as surahName } from "./data.js";
import { getRaw, getTafsir, makeExcerpt } from "./tafsir.js";
import { latinDigits, VERDICTS, toAr } from "./util.js";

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

function hasToken(words, w) {
  const n = normalise(w);
  if (!n) return false;
  if (words.has(n)) return true;
  if (n.length < 3) return false;
  for (const t of words) if (t.includes(n)) return true;
  return false;
}

function matchMisconception(norm, items) {
  const words = new Set(norm.split(" "));
  for (const item of items) {
    if (item.status !== "reviewed") continue;
    if (item.notIf.some((w) => hasToken(words, w))) continue;
    for (const pattern of item.patterns) {
      const ordered = pattern.map(normalise);
      const hay = ` ${norm} `;
      if (ordered.every((w) => hay.includes(` ${w} `))) return item;
    }
  }
  return null;
}

const LIMITERS = [["الا"], ["حتى"], ["ما", "لم"], ["بشرط"], ["اذا"], ["ان", "كنتم"], ["ان", "كان"], ["ان", "لم"], ["فان", "لم"], ["من", "بعد"], ["بغير"], ["غير"], ["وانتم"], ["وانت"]];
const CLOSE = new Set(["الله", "الرحمن", "الرحيم", "عليم", "حكيم", "غفور", "قدير", "سميع", "بصير", "عزيز", "الكبير", "العلي", "خبير", "لطيف"]);
const COMMON = new Set(["الذين", "امنوا", "الله", "تعالي", "الرسول", "القران", "قال", "يقول", "وقال", "وهو", "عليهم", "عنهم", "فيها", "منه", "منها", "ذلك", "هذا", "هذه", "كانوا", "كنتم", "انتم", "اياكم", "ايها", "عليه", "عليها", "عليك", "عليكم", "انما", "انهم", "انه", "انها", "وقد", "بين", "بعد", "قبل", "عند"]);
const ASSERT = new Set(["محرم", "محرمه", "حرام", "حراما", "كفر", "شرك", "منسوخ", "منسوخه", "باطله"]);
const CHIP_AYAH = { ok: "نص الآية: صحيح", distorted: "نص الآية: محرّف", truncated: "نص الآية: مقتطع" };
const CHIP_TAFSIR = { ok: "التفسير: صحيح", incomplete: "التفسير: ناقص", wrong: "التفسير: خاطئ" };

function wordNorms(text) {
  return String(text).split(/\s+/).map((raw) => ({ raw, n: normalise(raw) })).filter((w) => w.n);
}

function limiterAt(norms, i) {
  for (const seq of LIMITERS) {
    if (seq.every((part, k) => norms[i + k] === part)) return seq.length;
  }
  return 0;
}

function criticalSpans(norms) {
  const spans = [];
  for (let i = 0; i < norms.length; i += 1) {
    const len = limiterAt(norms, i);
    if (!len) continue;
    let end = Math.min(norms.length, i + 12);
    for (let j = i + len; j < end; j += 1) {
      if (limiterAt(norms, j)) { end = j; break; }
    }
    const content = [];
    for (let j = i + len; j < end; j += 1) {
      const w = norms[j];
      if (w.length >= 4 && !CLOSE.has(w) && !STOP.has(w)) content.push(j);
    }
    if (content.length) spans.push({ start: i, end, content });
    i += len - 1;
  }
  return spans;
}

const SAME = [["سكارى", "سكر", "السكر", "سكران", "سكرا"], ["معصيه", "معصية", "المعصيه", "المعصية"]];

function expressed(need, claimNorms) {
  if (!need.length) return true;
  const claim = claimNorms.map((c) => c.replace(/ة/g, "ه"));
  return need.some((w) => {
    const folded = w.replace(/ة/g, "ه");
    const group = SAME.find((g) => g.includes(folded) || g.includes(w)) || [folded];
    return claim.some((c) => group.some((g) => c === g || c.includes(g) || (g.length >= 4 && c.length >= 4 && (c.startsWith(g.slice(0, 4)) || g.startsWith(c.slice(0, 4))))));
  });
}

function omissionIn(words, claimNorms) {
  const norms = words.map((w) => w.n);
  for (const span of criticalSpans(norms)) {
    const need = span.content.map((i) => norms[i]);
    if (!expressed(need, claimNorms)) return words.slice(span.start, span.end).map((w) => w.raw).join(" ");
  }
  return "";
}

function contentOf(norms) {
  return norms.filter((n) => n.length >= 3 && !STOP.has(n) && !SRC_WORDS.has(n));
}

export function judgeClaim(claimNorm, text) {
  if (!claimNorm || claimNorm.length < 3 || !text) return null;
  const parts = String(text).split(/\n+|(?<=[.!?؟۔])\s+/).map((s) => s.trim()).filter((s) => s.length > 24);
  const units = parts.length ? parts : [String(text)];
  let best = null;
  const claimContent = contentOf(claimNorm);
  if (claimContent.length < 3) return null;
  for (const sent of units) {
    const words = wordNorms(sent);
    const sentNorms = words.map((w) => w.n);
    const shared = claimContent.filter((n) => sentNorms.some((s) => s === n || (s.length >= 4 && n.length >= 4 && (s.startsWith(n.slice(0, 4)) || n.startsWith(s.slice(0, 4))))));
    const distinct = shared.filter((n) => n.length >= 5 && !COMMON.has(n));
    const precision = shared.length / claimContent.length;
    if (distinct.length < 2 || shared.length < 3 || precision < 0.55) continue;
    const score = distinct.length * 10 + shared.length;
    if (!best || score > best.score) best = { sent, words, precision, score };
  }
  const verbatim = matchClaim(claimNorm, text);
  if (!best && !(verbatim && verbatim.ratio >= 0.72)) return null;
  if (best) {
    const missing = omissionIn(best.words, claimNorm);
    const from = text.indexOf(best.sent);
    const span = { from: from < 0 ? 0 : from, to: from < 0 ? best.sent.length : from + best.sent.length, ratio: best.precision };
    if (missing) return { status: "incomplete", missing, concise: false, ...span };
    const concise = claimNorm.length < best.words.length * 0.85 || (verbatim ? verbatim.ratio < 0.9 : true);
    return { status: "ok", concise, ...span };
  }
  return { status: "ok", concise: verbatim.ratio < 0.9, from: verbatim.from, to: verbatim.to, ratio: verbatim.ratio, missing: "" };
}

export function conciseFrom(sentence) {
  const words = wordNorms(sentence);
  if (words.length < 8) return null;
  const crit = new Set();
  for (const span of criticalSpans(words.map((w) => w.n))) {
    for (let i = span.start; i < span.end; i += 1) crit.add(i);
  }
  let end = words.length;
  let dropped = 0;
  const cap = Math.max(3, Math.floor(words.length * 0.35));
  while (end > 6 && dropped < cap) {
    if (crit.has(end - 1)) break;
    end -= 1;
    dropped += 1;
  }
  if (dropped < 2) return null;
  return words.slice(0, end).map((w) => w.raw).join(" ");
}

export function omitCritical(sentence) {
  const words = wordNorms(sentence);
  const span = criticalSpans(words.map((w) => w.n))[0];
  if (!span) return null;
  const kept = words.filter((_, i) => i < span.start || i >= span.end);
  if (kept.length < 4) return null;
  return kept.map((w) => w.raw).join(" ");
}

function clauseAfter(L, g0, g1) {
  if (g0 == null || g1 == null) return "";
  const vi = L.verseOf[g1];
  const end = L.vStart[vi + 1] - 1;
  if (g1 >= end) return "";
  const after = [];
  for (let g = g1 + 1; g <= end && after.length < 14; g += 1) after.push({ raw: L.raw[g], n: L.norm[g] });
  const norms = after.map((w) => w.n);
  let at = -1;
  for (let i = 0; i < Math.min(8, norms.length); i += 1) {
    if (limiterAt(norms, i)) { at = i; break; }
  }
  if (at < 0) return "";
  const out = [];
  for (let i = at; i < norms.length && out.length < 10; i += 1) {
    if (out.length >= 4 && (norms[i] === "ولا" || norms[i] === "فلا")) break;
    out.push(after[i].raw);
  }
  return out.join(" ");
}

function falseAssertion(claimNorms, corpus) {
  const blob = normalise(corpus).replace(/ة/g, "ه");
  return claimNorms.some((n) => {
    const folded = n.replace(/ة/g, "ه");
    return ASSERT.has(folded) && !blob.includes(folded);
  });
}

function citationOf(slug, s, a) {
  const meta = CITATIONS[slug];
  if (!meta || !s) return "";
  return `${meta.book} · ${meta.scholar} · سورة ${surahName(s)} · ${toAr(a)}`;
}

function finish(result) {
  if (result.tafsirStatus !== "ok") result.concise = false;
  if (result.tafsirStatus !== "ok") result.citation = "";
  if (result.ayahStatus === "distorted" && result.tafsirStatus !== "wrong") {
    result.tafsirExcerpt = "";
    result.tafsirSource = "";
  }
  if (result.ayahStatus === "truncated" && !result.tafsirStatus) result.tafsirStatus = "incomplete";
  if (result.ayahStatus) result.ayahChip = CHIP_AYAH[result.ayahStatus];
  if (result.tafsirStatus) result.tafsirChip = CHIP_TAFSIR[result.tafsirStatus];
  const red = result.ayahStatus === "distorted" || result.tafsirStatus === "wrong";
  const amber = !red && (result.ayahStatus === "truncated" || result.tafsirStatus === "incomplete");
  const green = !red && !amber && (result.tafsirStatus === "ok" || result.ayahStatus === "ok");
  if (red) {
    result.verdict = "wrong";
    result.tone = "wrong";
    result.label = "تفسير خاطئ / محرّف";
    result.submitted = (result.claim || result.input || "").slice(0, 180);
  } else if (amber) {
    result.verdict = "incomplete";
    result.tone = "incomplete";
    result.label = "تفسير ناقص";
  } else if (green) {
    result.verdict = "ok";
    result.tone = "ok";
    result.label = result.tafsirStatus === "ok" ? "تفسير صحيح" : "نص الآية: صحيح";
  } else {
    result.verdict = "unknown";
    result.tone = "unknown";
    result.label = VERDICTS.unknown;
  }
  if (result.tone !== "ok") {
    result.concise = false;
    result.citation = "";
  }
  return result;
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
    quote = { ops, letterError, tashkeel: tashkeel && result.source === "text", rasm, window: [w0, w1], verses: versesOfRange(L, g0, g1), ties: located.ties, g0, g1 };
  }
  result.quote = quote;
  result.hint = hint;

  const claimTokens = claimFrom(tokens, quote ? quote.window : null, hint);
  result.claim = claimTokens.length >= 3 ? tokens.length && claimTokens.map((t) => t.raw).join(" ") : "";
  const claimNorm = claimTokens.map((t) => t.n);

  const baseVerses = quote ? quote.verses : hint ? [{ s: hint.s, a: hint.a, text: ayahText(hint.s, hint.a) }] : [];
  result.verses = baseVerses.slice(0, 6);

  if (misc && misc.kind !== "truncate") {
    result.tafsirStatus = "wrong";
    result.misconception = misc;
    result.fixVerses = misc.refs.map((r) => {
      const [s, a] = r.split(":").map(Number);
      return { s, a, text: ayahText(s, a) };
    });
    result.verses = result.fixVerses;
    result.claim = result.claim || raw.slice(0, 200);
    result.note = misc.label;
    await attachExcerpt(result, result.fixVerses[0]);
    return finish(result);
  }
  if (quote && quote.letterError) {
    result.ayahStatus = "distorted";
    result.note = "في نص الآية كلمة لا تطابق المصحف";
    await attachExcerpt(result, baseVerses[0]);
    return finish(result);
  }

  let missingClause = quote ? clauseAfter(L, quote.g0, quote.g1) : "";
  if (!missingClause && misc?.kind === "truncate") {
    const covered = new Set((quote?.verses || []).map((v) => `${v.s}:${v.a}`));
    const rest = misc.refs.filter((r) => !covered.has(r));
    missingClause = rest.map((r) => {
      const [s, a] = r.split(":").map(Number);
      return ayahText(s, a);
    }).join(" ");
  }
  if (quote && missingClause && expressed(wordNorms(missingClause).map((w) => w.n).filter((n) => n.length >= 4), claimNorm)) missingClause = "";
  if (missingClause) {
    result.ayahStatus = "truncated";
    result.missing = `أُسقط قيدٌ يتمّ المعنى: ${missingClause}`;
    result.note = "اقتُطعت الآية قبل القيد الذي يتمّ معناها";
  } else if (quote) result.ayahStatus = "ok";

  let matched = null;
  if (claimNorm.length >= 3 && baseVerses.length && misc?.kind !== "truncate") {
    const jobs = [];
    for (const v of baseVerses.slice(0, 3)) {
      for (const slug of Object.keys(ALLOWED)) jobs.push(getTafsir(slug, v.s, v.a).then((t) => ({ slug, v, t })));
    }
    const settled = await Promise.allSettled(jobs);
    result.tafsirFailed = settled.every((s) => s.status === "rejected");
    for (const entry of settled) {
      if (entry.status !== "fulfilled" || !entry.value.t.text) continue;
      const judged = judgeClaim(claimNorm, entry.value.t.text);
      if (judged && (!matched || judged.ratio > matched.judged.ratio)) matched = { ...entry.value, judged };
    }
  }
  if (matched) {
    const { t, judged, slug, v } = matched;
    const from = Math.max(0, judged.from - 90);
    const to = Math.min(t.text.length, judged.to + 90);
    result.match = { slug, name: ALLOWED[slug], s: v.s, a: v.a, text: t.text, from: judged.from, to: judged.to, ctxFrom: from, ctxTo: to, grouped: t.grouped, groupFrom: t.from, ratio: judged.ratio };
    result.tafsirSource = ALLOWED[slug];
    result.tafsirExcerpt = t.text.slice(judged.from, judged.to);
    result.focus = v;
    result.tafsirSlug = slug;
    if (judged.status === "incomplete") {
      result.tafsirStatus = "incomplete";
      result.missing = result.missing || `أُسقط قيدٌ يتمّ المعنى: ${judged.missing}`;
      result.note = "التلخيص أسقط قيدًا يغيّر الحكم أو المعنى";
    } else {
      result.tafsirStatus = "ok";
      result.concise = !!judged.concise;
      result.citation = citationOf(slug, v.s, v.a);
      result.note = result.concise ? "مختصر يوافق أصل المعنى ولم يُسقط قيدًا" : (quote ? "نص الآية مطابق للمصحف، والمعنى موافق لما في المصدر" : "القول موافق لما في المصدر");
    }
  } else if (quote && !result.claim && result.ayahStatus === "ok") {
    result.note = "نص الآية مطابق للمصحف";
    result.quoteOnly = true;
    await attachExcerpt(result, baseVerses[0]);
  } else if (!result.ayahStatus && !result.tafsirStatus) {
    if (baseVerses.length) await attachExcerpt(result, baseVerses[0]);
    result.note = "لم نجد هذا القول في مصادرنا، وهذا لا يعني أنه خطأ؛ راجع أهل العلم.";
  } else if (baseVerses.length && !result.tafsirExcerpt) await attachExcerpt(result, baseVerses[0]);

  const corpus = `${result.tafsirExcerpt || ""} ${(result.verses || []).map((v) => v.text).join(" ")}`;
  if (result.tafsirStatus !== "ok" && claimNorm.length >= 2 && (result.ayahStatus || result.focus) && falseAssertion(claimNorm, corpus)) {
    result.tafsirStatus = "wrong";
    result.note = "الخلاصة تخالف ما في المصدر";
    if (!result.tafsirExcerpt && baseVerses[0]) await attachExcerpt(result, baseVerses[0]);
  }
  return finish(result);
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
    tone: result.tone || "",
    label: result.label,
    claim: result.claim || "",
    submitted: result.submitted || "",
    verses,
    ayahRef: focus ? { s: focus.s, a: focus.a } : null,
    ayahText: verses.map((v) => v.text).join(" "),
    tafsirSource: result.tafsirSource || "",
    tafsirExcerpt: result.tafsirExcerpt || "",
    ayahChip: result.ayahChip || "",
    tafsirChip: result.tafsirChip || "",
    missing: result.missing || "",
    concise: !!result.concise,
    citation: result.citation || "",
    input: result.input || "",
    createdAt: result.createdAt
  };
}

export { getRaw };
