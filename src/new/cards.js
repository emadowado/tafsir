import { BASE } from "./data.js";
import { VERDICTS, toAr } from "./util.js";

const FQ = '"Scheherazade New","Noto Naskh Arabic",serif';
const FU = '"IBM Plex Sans Arabic",system-ui,sans-serif';
export const SIZES = {
  x: { w: 1200, h: 675, label: "X · ١٢٠٠×٦٧٥" },
  story: { w: 1080, h: 1920, label: "ستوري · ١٠٨٠×١٩٢٠" },
  square: { w: 1080, h: 1080, label: "مربّع · ١٠٨٠×١٠٨٠" }
};
export const THEMES = {
  light: { bg: "#FBFBFD", ink: "#1D1D1F", ink2: "#424245", muted: "#6E6E73", line: "#D2D2D7", surface: "#F5F5F7", accent: "#4B32D6", soft: "rgba(75,50,214,0.08)" },
  dark: { bg: "#08090A", ink: "#F7F8F8", ink2: "#C9CCD1", muted: "#8A8F98", line: "#23252A", surface: "#16181A", accent: "#A99BFF", soft: "rgba(169,155,255,0.12)" }
};
const VCOL = {
  light: { ok: "#1F8A5B", wrong: "#C2362B", incomplete: "#B45309", "ayah-error": "#B45309", unknown: "#6E6E73", info: "#4B32D6" },
  dark: { ok: "#4CC38A", wrong: "#FF7A6E", incomplete: "#F5A524", "ayah-error": "#F5A524", unknown: "#8A8F98", info: "#A99BFF" }
};
export const TONE_COLOR = {
  ok: { bar: "#065F46", border: "#059669", ink: "#FFFFFF" },
  incomplete: { bar: "#F59E0B", border: "#D97706", ink: "#1D1D1F" },
  wrong: { bar: "#B91C1C", border: "#DC2626", ink: "#FFFFFF" }
};
export function toneOf(spec) {
  if (spec.tone && TONE_COLOR[spec.tone]) return spec.tone;
  if (spec.verdict === "ok") return "ok";
  if (spec.verdict === "incomplete" || spec.verdict === "ayah-error") return "incomplete";
  if (spec.verdict === "wrong") return "wrong";
  return "";
}
export const BANNER = "هذا عرض للتفسير وليس فتوى. الحالات الخاصة تُسأل فيها أهل العلم.";
export const LABELS = { complement: "تتمّة الحكم", qualifier: "تقييد", related: "ذات صلة" };

let fontsDone;
export function ensureFonts() {
  fontsDone ||= Promise.all([
    document.fonts.load('32px "Scheherazade New"', "بسم الله"),
    document.fonts.load('400 24px "IBM Plex Sans Arabic"', "تفسير"),
    document.fonts.load('500 24px "IBM Plex Sans Arabic"', "تفسير"),
    document.fonts.load('600 24px "IBM Plex Sans Arabic"', "تفسير"),
    document.fonts.load('700 24px "IBM Plex Sans Arabic"', "تفسير"),
    document.fonts.load('500 24px "IBM Plex Sans Arabic"', "emadowado.github.io")
  ]).then(() => document.fonts.ready);
  return fontsDone;
}

let logoImg;
export function loadLogo() {
  logoImg ||= (async () => {
    const img = new Image();
    img.src = `${BASE}/assets/logo-glyph-white.png`;
    await img.decode();
    return img;
  })();
  return logoImg;
}
const tintCache = new Map();
async function tinted(color) {
  if (tintCache.has(color)) return tintCache.get(color);
  const img = await loadLogo();
  const off = document.createElement("canvas");
  off.width = img.naturalWidth;
  off.height = img.naturalHeight;
  const c = off.getContext("2d");
  c.drawImage(img, 0, 0);
  c.globalCompositeOperation = "source-in";
  c.fillStyle = color;
  c.fillRect(0, 0, off.width, off.height);
  tintCache.set(color, off);
  return off;
}

function wrap(ctx, textValue, maxW) {
  const words = textValue.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && ctx.measureText(next).width > maxW) {
      lines.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

function clampLines(ctx, lines, max, maxW) {
  if (lines.length <= max) return { lines, cut: false };
  const keep = lines.slice(0, max);
  let last = keep[max - 1];
  while (last.length > 3 && ctx.measureText(`${last} …`).width > maxW) last = last.slice(0, last.lastIndexOf(" ") > 0 ? last.lastIndexOf(" ") : -1);
  keep[max - 1] = `${last} …`;
  return { lines: keep, cut: true };
}

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function setup(spec) {
  const { w, h } = SIZES[spec.size];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const t = THEMES[spec.theme];
  const u = Math.min(w / 1080, (h / 1080) * 1.25);
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, w, h);
  const tone = toneOf(spec);
  const toneCol = TONE_COLOR[tone] || null;
  ctx.strokeStyle = toneCol ? toneCol.border : t.line;
  ctx.lineWidth = toneCol ? 10 : 2;
  ctx.globalAlpha = toneCol ? 1 : 0.7;
  rrect(ctx, 8, 8, w - 16, h - 16, 28 * u);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.direction = "rtl";
  canvas.__tone = toneCol ? { bar: toneCol.bar, border: toneCol.border, tone } : null;
  return { canvas, ctx, t, u, w, h, tone, toneCol };
}

async function footer(env, spec) {
  const { ctx, t, u, w, h, canvas } = env;
  const m = Math.min(w * 0.08, 96);
  const y = h - Math.min(h * 0.07, 70) - 40 * u;
  ctx.strokeStyle = t.line;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(m, y - 22 * u);
  ctx.lineTo(w - m, y - 22 * u);
  ctx.stroke();
  const tint = await tinted(t.ink);
  const lh = 40 * u;
  const lw = (lh * tint.width) / tint.height;
  const lx = w - m - lw;
  ctx.drawImage(tint, lx, y, lw, lh);
  canvas.__logo = { x: Math.round(lx), y: Math.round(y), w: Math.round(lw), h: Math.round(lh), color: t.ink };
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = t.muted;
  ctx.font = `500 ${26 * u}px ${FU}`;
  ctx.fillText("emadowado.github.io/tafsir", m, y + lh / 2);
  ctx.direction = "rtl";
  return y - 22 * u;
}

function pill(ctx, t, u, x, y, kind, label, theme) {
  const color = VCOL[theme][kind];
  ctx.font = `600 ${28 * u}px ${FU}`;
  const tw = ctx.measureText(label).width;
  const ph = 52 * u;
  const pw = tw + 90 * u;
  ctx.fillStyle = `${color}22`;
  rrect(ctx, x - pw, y, pw, ph, ph / 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3 * u;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const ix = x - 26 * u - 8 * u;
  const iy = y + ph / 2;
  const s = 9 * u;
  ctx.beginPath();
  if (kind === "ok") { ctx.moveTo(ix - s, iy); ctx.lineTo(ix - s * 0.3, iy + s * 0.7); ctx.lineTo(ix + s, iy - s * 0.7); }
  else if (kind === "wrong") { ctx.moveTo(ix - s * 0.8, iy - s * 0.8); ctx.lineTo(ix + s * 0.8, iy + s * 0.8); ctx.moveTo(ix + s * 0.8, iy - s * 0.8); ctx.lineTo(ix - s * 0.8, iy + s * 0.8); }
  else if (kind === "ayah-error" || kind === "incomplete") { ctx.moveTo(ix, iy - s); ctx.lineTo(ix + s, iy + s * 0.8); ctx.lineTo(ix - s, iy + s * 0.8); ctx.closePath(); }
  else { ctx.arc(ix, iy, s, 0, Math.PI * 2); }
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x - 52 * u - 8 * u, y + ph / 2 + 1);
  return ph;
}

function planVerses(ctx, spec, size, u, maxW) {
  const lineH = size * 1.95;
  const blocks = [];
  ctx.font = `400 ${size}px ${FQ}`;
  let total = 0;
  spec.verses.forEach((v, i) => {
    const lines = wrap(ctx, v.text, maxW);
    const labelH = v.label ? 40 * u : 0;
    const scopeH = v.scope ? 52 * u : 0;
    const refH = 44 * u;
    const gap = i ? 26 * u : 0;
    blocks.push({ v, lines, labelH, scopeH, refH, gap });
    total += gap + scopeH + labelH + lines.length * lineH + refH;
  });
  return { blocks, lineH, total };
}

export async function renderCard(spec) {
  await ensureFonts();
  const env = setup(spec);
  const { ctx, t, u, w, h, toneCol } = env;
  const m = Math.min(w * 0.08, 96);
  const maxW = w - 2 * m;
  const kind = spec.verdict;
  const footTop = await footer(env, spec);
  let y = Math.min(h * 0.06, 48) + 8 * u;
  ctx.textBaseline = "alphabetic";

  if (toneCol) {
    const hh = 64 * u;
    ctx.fillStyle = toneCol.bar;
    rrect(ctx, m, y, maxW, hh, 14 * u);
    ctx.fill();
    ctx.fillStyle = toneCol.ink;
    ctx.font = `700 ${30 * u}px ${FU}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(spec.label || VERDICTS[kind] || "", w - m - 22 * u, y + hh / 2 + 1);
    y += hh + 16 * u;
    const chips = [spec.ayahChip, spec.tafsirChip].filter(Boolean);
    if (chips.length) {
      ctx.textBaseline = "middle";
      ctx.font = `700 ${22 * u}px ${FU}`;
      let cx = w - m;
      for (const label of chips) {
        const tw = ctx.measureText(label).width;
        const pw = tw + 28 * u;
        const ph = 36 * u;
        const col = /صحيح/.test(label) ? TONE_COLOR.ok.bar : /ناقص|مقتطع/.test(label) ? "#92400E" : TONE_COLOR.wrong.bar;
        ctx.fillStyle = `${col}22`;
        rrect(ctx, cx - pw, y, pw, ph, ph / 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.textAlign = "right";
        ctx.fillText(label, cx - 14 * u, y + ph / 2 + 1);
        cx -= pw + 10 * u;
      }
      y += 36 * u + 12 * u;
    }
    if (spec.concise) {
      ctx.font = `600 ${22 * u}px ${FU}`;
      ctx.fillStyle = TONE_COLOR.ok.bar;
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.fillText("مختصر وموافق للتفسير", w - m, y);
      y += 32 * u;
    }
  } else {
    const pillLabel = spec.label || VERDICTS[kind];
    y += pill(ctx, t, u, w - m, y, kind === "incomplete" ? "incomplete" : kind, pillLabel, spec.theme) + 26 * u;
  }

  const struck = spec.submitted || (kind === "wrong" ? spec.claim : "");
  if (struck) {
    ctx.font = `500 ${26 * u}px ${FU}`;
    const raw = wrap(ctx, `المُرسَل: ${struck}`, maxW);
    const { lines } = clampLines(ctx, raw, 2, maxW);
    ctx.fillStyle = t.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    for (const line of lines) {
      ctx.fillText(line, w - m, y);
      const lw = ctx.measureText(line).width;
      ctx.fillStyle = TONE_COLOR.wrong.border;
      ctx.fillRect(w - m - lw, y + 14 * u, lw, 2 * u);
      ctx.fillStyle = t.muted;
      y += 36 * u;
    }
    y += 8 * u;
  } else if (spec.claim && kind !== "wrong") {
    ctx.font = `500 ${27 * u}px ${FU}`;
    const raw = wrap(ctx, `الادّعاء: ${spec.claim}`, maxW);
    const { lines } = clampLines(ctx, raw, 2, maxW);
    ctx.fillStyle = t.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    for (const line of lines) { ctx.fillText(line, w - m, y); y += 40 * u; }
    y += 8 * u;
  }
  let missingLines = [];
  if (spec.missing && (toneCol?.bar === TONE_COLOR.incomplete.bar || kind === "incomplete" || spec.tone === "incomplete" || spec.tone === "wrong")) {
    ctx.font = `600 ${24 * u}px ${FU}`;
    missingLines = clampLines(ctx, wrap(ctx, `الجزء الناقص: ${spec.missing}`, maxW - 36 * u), 3, maxW - 36 * u).lines;
    const mh = missingLines.length * 32 * u + 28 * u;
    ctx.fillStyle = spec.theme === "dark" ? "#3B2A08" : "#FFFBEB";
    rrect(ctx, m, y, maxW, mh, 12 * u);
    ctx.fill();
    ctx.fillStyle = spec.theme === "dark" ? "#FDE68A" : "#92400E";
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    missingLines.forEach((line, i) => ctx.fillText(line, w - m - 16 * u, y + 14 * u + i * 32 * u));
    y += mh + 12 * u;
  }

  const bottoms = [spec.boundary, spec.banner].filter(Boolean);
  const bannerPack = bottoms.map((text) => { ctx.font = `500 ${24 * u}px ${FU}`; const lines = wrap(ctx, text, maxW - 48 * u); return { text, lines, h: lines.length * 34 * u + 28 * u }; });
  const bannerH = bannerPack.reduce((s, b) => s + b.h + 10 * u, 0);
  const citeH = spec.citation ? 44 * u : 0;
  const exc = spec.excerpt && spec.excerpt.text ? spec.excerpt : null;
  const avail = footTop - y - 16 * u - bannerH - citeH;
  const baseLines = spec.size === "x" ? 3 : spec.size === "story" ? 8 : 5;
  const excFont = 29 * u;
  const excW = maxW - 40 * u;
  ctx.font = `400 ${excFont}px ${FU}`;
  const excAll = exc ? wrap(ctx, exc.text, excW) : [];
  const excHeight = (n) => (exc ? 52 * u + n * excFont * 1.75 + 26 * u : 0);

  let chosen = null;
  const sizes = [];
  for (let s = 66; s >= 30; s -= 4) sizes.push(s * u);
  const floorSize = sizes[sizes.length - 1];
  for (const size of sizes) {
    const plan = planVerses(ctx, spec, size, u, maxW);
    const minLines = exc ? Math.min(2, excAll.length) : 0;
    const want = Math.min(baseLines, excAll.length);
    for (let n = want; n >= (size === floorSize ? Math.min(1, want) : minLines); n -= 1) {
      if (plan.total + excHeight(n) <= avail) { chosen = { size, plan, n }; break; }
    }
    if (chosen) break;
  }
  let overflow = false;
  if (!chosen) {
    overflow = true;
    chosen = { size: floorSize, plan: planVerses(ctx, spec, floorSize, u, maxW), n: Math.min(1, excAll.length) };
    if (chosen.plan.total > avail) chosen.n = 0;
  }
  const used = chosen.plan.total + excHeight(chosen.n) + bannerH + citeH;
  let cy = y + Math.max(0, (avail + bannerH + citeH - used) / 2);

  ctx.textBaseline = "top";
  for (const { v, lines, labelH, scopeH, gap } of chosen.plan.blocks) {
    cy += gap;
    if (v.scope) {
      ctx.fillStyle = "#9F1239";
      rrect(ctx, m, cy, maxW, 42 * u, 10 * u);
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `700 ${22 * u}px ${FU}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const scopeLine = clampLines(ctx, wrap(ctx, v.scope, maxW - 28 * u), 1, maxW - 28 * u).lines[0] || v.scope;
      ctx.fillText(scopeLine, w - m - 14 * u, cy + 21 * u);
      ctx.textBaseline = "top";
      cy += scopeH;
    }
    if (v.label) {
      ctx.font = `600 ${25 * u}px ${FU}`;
      ctx.fillStyle = t.accent;
      ctx.textAlign = "right";
      ctx.fillText(v.label, w - m, cy);
      cy += labelH;
    }
    ctx.font = `400 ${chosen.size}px ${FQ}`;
    ctx.fillStyle = t.ink;
    ctx.textAlign = "center";
    for (const line of lines) {
      ctx.fillText(line, w / 2, cy + (chosen.plan.lineH - chosen.size) / 2 - chosen.size * 0.05);
      cy += chosen.plan.lineH;
    }
    ctx.font = `500 ${26 * u}px ${FU}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(v.ref, w / 2, cy + 8 * u);
    cy += 44 * u;
  }

  if (exc && chosen.n > 0) {
    cy += 12 * u;
    const clipped = clampLines(ctx, excAll, chosen.n, excW);
    ctx.fillStyle = t.accent;
    ctx.fillRect(w - m - 4 * u, cy, 4 * u, 40 * u + clipped.lines.length * excFont * 1.75);
    ctx.textAlign = "right";
    ctx.font = `600 ${25 * u}px ${FU}`;
    ctx.fillText(`${exc.source}${exc.ref ? ` · ${exc.ref}` : ""}`, w - m - 24 * u, cy);
    cy += 42 * u;
    ctx.font = `${kind === "wrong" ? 600 : 400} ${excFont}px ${FU}`;
    ctx.fillStyle = kind === "wrong" ? t.ink : t.ink2;
    for (let i = 0; i < clipped.lines.length; i += 1) {
      let line = clipped.lines[i];
      if (i === clipped.lines.length - 1 && exc.truncated && !clipped.cut) line += " …";
      ctx.fillText(line, w - m - 24 * u, cy);
      cy += excFont * 1.75;
    }
    cy += 14 * u;
  }

  if (spec.citation) {
    ctx.font = `600 ${22 * u}px ${FU}`;
    ctx.fillStyle = t.ink;
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    const cite = clampLines(ctx, wrap(ctx, spec.citation, maxW), 2, maxW).lines[0] || spec.citation;
    ctx.fillText(cite, w - m, footTop - bannerH - 18 * u);
  }
  if (bannerPack.length) {
    let by = footTop - bannerH;
    for (const pack of bannerPack) {
      const alert = String(pack.text).startsWith("تنبيه");
      ctx.fillStyle = alert ? "#9F1239" : t.soft;
      rrect(ctx, m, by, maxW, pack.h, 14 * u);
      ctx.fill();
      ctx.font = `600 ${24 * u}px ${FU}`;
      ctx.fillStyle = alert ? "#FFFFFF" : t.ink2;
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      pack.lines.forEach((line, i) => ctx.fillText(line, w - m - 20 * u, by + 14 * u + i * 34 * u));
      by += pack.h + 10 * u;
    }
  }
  env.canvas.__overflow = overflow;
  return env.canvas;
}

export async function renderQuiz(spec) {
  await ensureFonts();
  const env = setup({ ...spec, size: "story" });
  const { ctx, t, u, w, h } = env;
  const m = 86;
  const maxW = w - 2 * m;
  const footTop = await footer(env, spec);
  let y = 110;
  ctx.textBaseline = "middle";
  ctx.font = `600 ${28 * u}px ${FU}`;
  const head = `مسابقة الورد · سؤال ${toAr(spec.n)} من ${toAr(spec.total)}`;
  const pw = ctx.measureText(head).width + 60;
  ctx.fillStyle = t.soft;
  rrect(ctx, w - m - pw, y, pw, 56, 28);
  ctx.fill();
  ctx.fillStyle = t.accent;
  ctx.textAlign = "right";
  ctx.fillText(head, w - m - 30, y + 29);
  y += 56 + 40;

  ctx.textBaseline = "top";
  ctx.font = `500 ${30}px ${FU}`;
  ctx.fillStyle = t.muted;
  ctx.fillText(spec.prompt, w - m, y);
  y += 54;
  const qFont = spec.quranQuestion ? `400 62px ${FQ}` : `600 50px ${FU}`;
  ctx.font = qFont;
  const qLines = wrap(ctx, spec.question, maxW);
  const qLh = spec.quranQuestion ? 62 * 1.9 : 50 * 1.6;
  ctx.fillStyle = t.ink;
  ctx.textAlign = spec.quranQuestion ? "center" : "right";
  for (const line of qLines) {
    ctx.fillText(line, spec.quranQuestion ? w / 2 : w - m, y);
    y += qLh;
  }
  y += 28;

  const reserve = spec.showAnswer ? 0 : Math.round(h * 0.15);
  const excerptH = spec.showAnswer && spec.excerpt ? 330 : 0;
  const letters = ["أ", "ب", "ج", "د"];
  let fs = 38;
  let optLines;
  const optArea = footTop - reserve - excerptH - y - 20;
  for (; fs >= 26; fs -= 2) {
    ctx.font = `500 ${fs}px ${FU}`;
    optLines = spec.options.map((o) => wrap(ctx, o, maxW - 150));
    const total = optLines.reduce((acc, l) => acc + l.length * fs * 1.6 + 44 + 16, 0);
    if (total <= optArea) break;
  }
  ctx.font = `500 ${fs}px ${FU}`;
  spec.options.forEach((opt, i) => {
    const lines = optLines[i];
    const bh = lines.length * fs * 1.6 + 44;
    const correct = spec.showAnswer && i === spec.correct;
    const col = VCOL[spec.theme].ok;
    ctx.fillStyle = correct ? `${col}26` : t.surface;
    rrect(ctx, m, y, maxW, bh, 22);
    ctx.fill();
    ctx.strokeStyle = correct ? col : t.line;
    ctx.lineWidth = correct ? 4 : 2;
    rrect(ctx, m, y, maxW, bh, 22);
    ctx.stroke();
    ctx.fillStyle = correct ? col : t.accent;
    ctx.beginPath();
    ctx.arc(w - m - 50, y + bh / 2, 26, 0, Math.PI * 2);
    ctx.globalAlpha = 0.16;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.font = `700 ${28}px ${FU}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letters[i], w - m - 50, y + bh / 2 + 2);
    ctx.font = `500 ${fs}px ${FU}`;
    ctx.fillStyle = spec.showAnswer && !correct ? t.muted : t.ink;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    lines.forEach((line, k) => ctx.fillText(line, w - m - 100, y + 22 + k * fs * 1.6));
    y += bh + 16;
  });

  if (spec.showAnswer && spec.excerpt) {
    y += 8;
    const exc = spec.excerpt;
    ctx.fillStyle = t.accent;
    ctx.fillRect(w - m - 4, y, 4, 250);
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.font = `600 26px ${FU}`;
    ctx.fillText(`قال ${exc.source} · ${exc.ref}`, w - m - 24, y);
    ctx.font = `400 28px ${FU}`;
    ctx.fillStyle = t.ink2;
    ctx.font = `400 28px ${FU}`;
    const lines = clampLines(ctx, wrap(ctx, exc.text, maxW - 40), 5, maxW - 40).lines;
    lines.forEach((line, k) => ctx.fillText(line, w - m - 24, y + 44 + k * 48));
  }
  return env.canvas;
}
