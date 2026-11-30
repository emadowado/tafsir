export function splitSentences(text) {
  const parts = [];
  let buf = "";
  for (let i = 0; i < text.length; i += 1) {
    buf += text[i];
    const punct = ".!?؟".includes(text[i]) && (i === text.length - 1 || /\s/.test(text[i + 1]));
    const para = text[i] === "\n" && text[i + 1] === "\n";
    if (punct || para) {
      if (para) {
        while (i + 1 < text.length && text[i + 1] === "\n") {
          i += 1;
          buf += "\n";
        }
      }
      parts.push(buf);
      buf = "";
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

const ISNAD_START = /حدثنا|أخبرنا|حدثني|أخبرني|أنبأنا|أنبأني|قال رسول الله|قال النبي/;
const MATN = /(?:قال|أن|إن|فأنزل)\s|:\s*"|\s:\s/;
const CONTINUES = /^\s*(?:وكذا رواه|ورواه|وروى|وفي رواية|وفي لفظ|إسناده|رواه |أخرجه)/;

function trackClosers(unit, state) {
  let { quote, paren } = state;
  for (const ch of unit) {
    if (ch === "\"") quote = !quote;
    else if (ch === "«") quote = true;
    else if (ch === "»") quote = false;
    else if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
  }
  return { quote, paren };
}

export function blocks(text) {
  const units = splitSentences(text);
  const groups = [];
  let buf = "";
  let quote = false;
  let paren = 0;
  let openFor = 0;
  units.forEach((unit, index) => {
    buf += unit;
    ({ quote, paren } = trackClosers(unit, { quote, paren }));
    if (quote || paren > 0) openFor += unit.length;
    else openFor = 0;
    if (openFor > 700) {
      quote = false;
      paren = 0;
      openFor = 0;
    }
    const next = units[index + 1] || "";
    const awaitingMatn = ISNAD_START.test(unit) && !MATN.test(unit);
    const boundary = /[.!?؟]/.test(unit) || /\n\n/.test(unit);
    const held = (quote || paren > 0 || awaitingMatn || CONTINUES.test(next)) && openFor <= 700;
    const safe = index === units.length - 1 || (boundary && !held);
    if (safe) {
      groups.push(buf);
      buf = "";
    }
  });
  if (buf) groups.push(buf);
  return groups;
}

function thirds(groups) {
  if (groups.length < 2) return groups.map((text) => ({ text }));
  if (groups.length === 2) return groups.map((text) => ({ text }));
  const sizes = groups.map((group) => group.length);
  const total = sizes.reduce((sum, n) => sum + n, 0);
  const prefix = [];
  sizes.reduce((sum, n) => {
    const next = sum + n;
    prefix.push(next);
    return next;
  }, 0);
  let best = null;
  let bestScore = Infinity;
  for (let end = 0; end < groups.length - 2; end += 1) {
    for (let mid = end + 1; mid < groups.length - 1; mid += 1) {
      const len1 = prefix[end];
      const len2 = prefix[mid] - prefix[end];
      const len3 = total - prefix[mid];
      const score = Math.max(len1, len2, len3) * 8 + Math.abs(len1 - len2) + Math.abs(len2 - len3) + Math.abs(len1 - len3);
      if (score < bestScore) {
        bestScore = score;
        best = [end, mid];
      }
    }
  }
  const [end, mid] = best;
  return [
    groups.slice(0, end + 1).join(""),
    groups.slice(end + 1, mid + 1).join(""),
    groups.slice(mid + 1).join("")
  ].map((text) => ({ text }));
}

export function segment(text) {
  return thirds(blocks(text));
}

const ISNAD = /(?:حدثنا|أخبرنا|حدثني|أخبرني|أنبأنا|أنبأني)[\s\S]{12,900}?(?=\s(?:قال|أن|إن)\s|:\s|"|»|$)/g;

export function isnadRanges(text) {
  const ranges = [];
  ISNAD.lastIndex = 0;
  let match = ISNAD.exec(text);
  while (match) {
    const span = match[0];
    const links = span.match(/حدثنا|أخبرنا|حدثني|أخبرني|أنبأنا|عن /g) || [];
    if (links.length >= 2) ranges.push([match.index, match.index + span.length]);
    if (match.index === ISNAD.lastIndex) ISNAD.lastIndex += 1;
    match = ISNAD.exec(text);
  }
  return ranges;
}

const ASBAB = /سبب نزول|نزلت في|فأنزل الله|أنزل الله هذه|لما نزلت/;

export function extractAsbab(text) {
  if (!text) return "";
  const chunks = text.split(/\n\n+/);
  const chosen = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const paragraph = chunks[i].trim();
    if (!paragraph) continue;
    if (/سبب نزول/.test(paragraph) && paragraph.length < 48) {
      chosen.push(paragraph);
      const next = chunks[i + 1] ? chunks[i + 1].trim() : "";
      if (next && /فأنزل|نزلت|أنزل/.test(next)) chosen.push(next);
      continue;
    }
    if (ASBAB.test(paragraph)) chosen.push(paragraph);
  }
  const seen = new Set();
  return chosen.filter((paragraph) => {
    if (seen.has(paragraph)) return false;
    seen.add(paragraph);
    return true;
  }).join("\n\n");
}

export const LONG = new Set(["kathir", "tabari", "ashur"]);
