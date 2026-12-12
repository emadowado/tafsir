export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value == null) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

const arNum = new Intl.NumberFormat("ar-SA-u-nu-arab", { useGrouping: false });
export const toAr = (n) => arNum.format(n);

export function latinDigits(s) {
  return String(s).replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, (d) => d.charCodeAt(0) - 0x6f0);
}

export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rnd) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

let toastTimer;
export function toast(message) {
  let node = $("#toast");
  if (!node) {
    node = h("div", { id: "toast", role: "status", "aria-live": "polite" });
    document.body.append(node);
  }
  node.textContent = message;
  node.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("on"), 2600);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = h("textarea", { style: "position:fixed;opacity:0" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  toast("تم النسخ");
}

export function segmented(root, options, value, onChange, label) {
  root.classList.add("seg");
  root.setAttribute("role", "tablist");
  if (label) root.setAttribute("aria-label", label);
  const thumb = h("span", { class: "seg-thumb", "aria-hidden": "true" });
  root.replaceChildren(thumb);
  const buttons = new Map();
  const place = () => {
    const btn = buttons.get(root.dataset.value);
    if (!btn || !btn.offsetWidth) return;
    thumb.style.width = `${btn.offsetWidth}px`;
    thumb.style.transform = `translateX(${btn.offsetLeft}px)`;
  };
  const set = (next, silent) => {
    root.dataset.value = next;
    for (const [key, btn] of buttons) {
      btn.setAttribute("aria-selected", String(key === next));
      btn.tabIndex = key === next ? 0 : -1;
    }
    place();
    if (!silent) onChange(next);
  };
  for (const [key, text] of options) {
    const btn = h("button", { type: "button", role: "tab", class: "seg-btn", "data-value": key, onclick: () => set(key) }, text);
    btn.addEventListener("keydown", (event) => {
      const keys = [...buttons.keys()];
      const at = keys.indexOf(root.dataset.value);
      const step = event.key === "ArrowLeft" ? 1 : event.key === "ArrowRight" ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const next = keys[(at + step + keys.length) % keys.length];
      set(next);
      buttons.get(next).focus();
    });
    buttons.set(key, btn);
    root.append(btn);
  }
  set(value, true);
  new ResizeObserver(place).observe(root);
  return { set, get: () => root.dataset.value, place };
}

export const state = {
  lastVerdict: null,
  listeners: new Set()
};
try {
  const saved = sessionStorage.getItem("tafsir-new-last");
  if (saved) state.lastVerdict = JSON.parse(saved);
} catch {}
export function setLastVerdict(value) {
  state.lastVerdict = value;
  try { sessionStorage.setItem("tafsir-new-last", JSON.stringify(value)); } catch {}
  for (const fn of state.listeners) fn(value);
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function canvasBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob"))), "image/png"));
}

export const ICONS = {
  ok: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  wrong: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  "ayah-error": '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4l9 16H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.4v.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  incomplete: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4l9 16H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.4v.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  unknown: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.6 9.6a2.5 2.5 0 114 2c-.9.7-1.6 1.1-1.6 2.2M12 17v.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
};
export const VERDICTS = {
  ok: "تفسير صحيح",
  incomplete: "تفسير ناقص",
  wrong: "تفسير خاطئ / محرّف",
  "ayah-error": "تفسير خاطئ / محرّف",
  unknown: "لم يُعثر على أصل مؤكد"
};
export function badge(kind, label) {
  const node = h("span", { class: `badge badge-${kind}` });
  node.innerHTML = ICONS[kind] || "";
  node.append(h("span", { text: label || VERDICTS[kind] }));
  return node;
}
