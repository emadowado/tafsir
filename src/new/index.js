import { $, $$, h, reduced, segmented } from "./util.js";
import { mount as mountMizan } from "./mizan.js";
import { mount as mountDalil } from "./dalil.js";
import { loadQuran, text as ayahText, refLabel } from "./data.js";
import { getTafsir, makeExcerpt } from "./tafsir.js";

const VIEWS = {
  mizan: { title: "الميزان", sub: "تحقّق من آية أو تفسير قبل أن تنقله." },
  shazam: { title: "مَن القارئ؟", sub: "استمع إلى التلاوة لمعرفة السورة والآية والتفسير واسم القارئ." },
  card: { title: "بطاقة المشاركة", sub: "حوّل النتيجة إلى صورة جاهزة للنشر." },
  xbot: { title: "بوت إكس", sub: "معاينة الرد الذي سيظهر تحت التغريدة." },
  dalil: { title: "الاستدلال الصحيح", sub: "آيات وتفاسير معتمدة، بلا تخمين." },
  car: { title: "وضع السيارة", sub: "تلاوة ثم تفسير مسموع، بلا لمس." },
  quiz: { title: "مسابقة الورد", sub: "خمسة أسئلة من نص المصحف وتفسيره." }
};
const LOADERS = {
  card: () => import("./cardview.js"),
  xbot: () => import("./xbot.js"),
  car: () => import("./car.js"),
  quiz: () => import("./quiz.js"),
  mizan: () => import("./mizan.js"),
  dalil: () => import("./dalil.js"),
  shazam: () => import("./shazam.js")
};

const root = document.documentElement;
const page = { home: $("#page-home"), view: $("#page-view") };
const body = $("#view-body");
const titleEl = $("#view-title");
const subEl = $("#view-sub");
const instances = new Map();
const containers = new Map();
let current = "home";
let flagship = "mizan";
let indexOpen = false;
let indexPushed = false;
let lastFocus = null;

export function go(route, extra) {
  let next = route === "home" ? "#/" : `#/${route}`;
  if (extra?.ref) next += `?ref=${extra.ref}`;
  if (location.hash === next) route$();
  else location.hash = next;
}
const api = { go };

function coverColor() {
  return root.dataset.theme === "dark" ? "#1A5344" : "#0B3B2F";
}
function paperColor() {
  return root.dataset.theme === "dark" ? "#101916" : "#FCFCFA";
}

function setTheme(theme, persist) {
  root.dataset.theme = theme;
  $("#theme").setAttribute("aria-pressed", String(theme === "dark"));
  syncChrome();
  if (persist) try { localStorage.setItem("tafsir-new-theme", theme); } catch {}
  window.dispatchEvent(new CustomEvent("themechange", { detail: theme }));
}
$("#theme").addEventListener("click", () => setTheme(root.dataset.theme === "dark" ? "light" : "dark", true));

function syncChrome() {
  const home = current === "home" && !page.home.hidden;
  const coverFront = home && document.body.classList.contains("cover-front");
  document.querySelector('meta[name="theme-color"]').content = coverFront ? coverColor() : paperColor();
}

function watchCover() {
  const paper = $("#paper");
  if (!paper) return;
  const update = () => {
    const home = current === "home" && !page.home.hidden;
    const front = home && paper.getBoundingClientRect().top > 8;
    document.body.classList.toggle("is-home", home);
    document.body.classList.toggle("cover-front", front);
    syncChrome();
  };
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  update();
}

const flagshipSeg = segmented($("#flagship-seg"), [["mizan", "الميزان"], ["dalil", "الاستدلال الصحيح"]], "mizan", (v) => setFlagship(v), "الأداة");
function setFlagship(v) {
  flagship = v;
  for (const pane of $$("[data-ws]")) {
    const on = pane.dataset.ws === v;
    pane.classList.toggle("on", on);
    pane.inert = !on;
    pane.setAttribute("aria-hidden", String(!on));
  }
  const title = $("#ws-title");
  const lead = $("#ws-lead");
  if (title) title.textContent = v === "dalil" ? "الاستدلال الصحيح" : "الميزان";
  if (lead) lead.textContent = v === "dalil" ? "آيات وتفاسير معتمدة، بلا تخمين." : "تحقّق من آية أو تفسير قبل أن تنقله.";
  markNav(current === "home" ? v : current);
  flagshipSeg.set(v, true);
}
const mizanHero = mountMizan($("#ws-mizan"), api);
const dalilHero = mountDalil($("#ws-dalil"), api);
setFlagship("mizan");
setTheme(root.dataset.theme || "light", false);

function markNav(route) {
  for (const a of $$(".nav-link, .site-index-link")) {
    const on = a.dataset.route === route;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}

function indexFocusables() {
  return [$("#index-close"), ...$$("#site-index a, #site-index button")].filter((el, i, all) => el && all.indexOf(el) === i);
}

function openIndex() {
  const panel = $("#site-index");
  if (!panel || indexOpen) return;
  indexOpen = true;
  lastFocus = document.activeElement;
  panel.hidden = false;
  document.body.classList.add("index-open");
  document.documentElement.classList.add("index-open");
  $("#index-open").setAttribute("aria-expanded", "true");
  if (!indexPushed) {
    history.pushState({ tafsirIndex: 1 }, "");
    indexPushed = true;
  }
  $("#index-close").focus();
}

function closeIndex(fromPop) {
  const panel = $("#site-index");
  if (!panel || !indexOpen) return;
  indexOpen = false;
  panel.hidden = true;
  document.body.classList.remove("index-open");
  document.documentElement.classList.remove("index-open");
  $("#index-open").setAttribute("aria-expanded", "false");
  if (indexPushed && !fromPop) {
    indexPushed = false;
    history.back();
  } else {
    indexPushed = false;
  }
  (lastFocus && lastFocus.focus ? lastFocus : $("#index-open")).focus();
}

$("#index-open")?.addEventListener("click", () => openIndex());
$("#index-close")?.addEventListener("click", () => closeIndex());
$("#site-index")?.addEventListener("click", (e) => {
  if (!e.target.closest("a") || !indexOpen) return;
  indexOpen = false;
  $("#site-index").hidden = true;
  document.body.classList.remove("index-open");
  document.documentElement.classList.remove("index-open");
  $("#index-open").setAttribute("aria-expanded", "false");
  if (indexPushed) {
    indexPushed = false;
    history.replaceState(null, "");
  }
});
addEventListener("popstate", () => {
  if (indexOpen) closeIndex(true);
});
addEventListener("keydown", (e) => {
  if (!indexOpen) return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeIndex();
    return;
  }
  if (e.key !== "Tab") return;
  const nodes = indexFocusables();
  if (!nodes.length) return;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
});

async function ensure(route) {
  if (instances.has(route)) return instances.get(route);
  const holder = h("div", { class: "view-pane", "data-view": route, hidden: true });
  body.append(holder);
  containers.set(route, holder);
  if (route === "car") holder.classList.add("force-dark");
  const mod = await LOADERS[route]();
  const inst = mod.mount(holder, api) || {};
  instances.set(route, inst);
  return inst;
}

function parse() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, qs] = raw.split("?");
  return { route: VIEWS[path] ? path : "home", params: new URLSearchParams(qs || "") };
}

let routeChain = Promise.resolve();
function route$() {
  routeChain = routeChain.then(routeNow, routeNow);
  return routeChain;
}

async function routeNow() {
  const { route, params } = parse();
  const prev = current;
  if (route === prev && !(route !== "home" && !containers.get(route)?.isConnected)) {
    if ((route === "mizan" || route === "card") && params.get("ref")) (await ensure(route)).openRef?.(params.get("ref"));
    return;
  }
  const inst = route !== "home" ? await ensure(route) : null;
  const apply = () => {
    for (const [key, el] of containers) el.hidden = key !== route;
    page.home.hidden = route !== "home";
    page.view.hidden = route === "home";
    document.body.classList.toggle("is-car", route === "car");
    document.body.classList.toggle("is-home", route === "home");
    document.body.classList.remove("shazam-result");
    page.view.classList.toggle("force-dark", route === "car");
    if (route !== "home") {
      const v = VIEWS[route];
      titleEl.textContent = v.title;
      subEl.textContent = v.sub;
      document.title = `${v.title} · تَفَسَر`;
    } else {
      document.title = "تَفَسَر · أدوات الفهم";
    }
    current = route;
    markNav(route === "home" ? flagship : route);
    scrollTo(0, 0);
    document.body.classList.toggle("cover-front", route === "home");
    syncChrome();
  };
  if (prev === "car" && route !== "car") instances.get("car")?.leave?.();
  if (prev === "shazam" && route !== "shazam") instances.get("shazam")?.leave?.();
  if (document.startViewTransition && !reduced()) {
    const t = document.startViewTransition(apply);
    await t.finished.catch(() => {});
  } else {
    apply();
  }
  if (route !== "home") {
    inst.show?.();
    if ((route === "mizan" || route === "card") && params.get("ref")) inst.openRef?.(params.get("ref"));
    titleEl.focus({ preventScroll: true });
  }
}
addEventListener("hashchange", route$);
$("#back").addEventListener("click", () => go("home"));
addEventListener("keydown", (e) => { if (indexOpen) return; if (e.key === "Escape" && current !== "home" && current !== "car" && !e.target.closest("input,textarea,select")) go("home"); });

for (const a of $$(".nav-link")) {
  a.addEventListener("click", (e) => {
    const r = a.dataset.route;
    if (r === "mizan" || r === "dalil") {
      if (current === "home") { e.preventDefault(); setFlagship(r); $("#workspace").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" }); }
    }
  });
}

$(".cover-down")?.addEventListener("click", (e) => {
  e.preventDefault();
  $("#workspace").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
});

function sizeJadwal(frame) {
  const svg = frame?.querySelector(".jadwal-svg");
  if (!frame || !svg) return;
  const w = frame.clientWidth;
  const hgt = frame.clientHeight;
  svg.setAttribute("viewBox", `0 0 ${w} ${hgt}`);
  const outer = svg.querySelector(".jadwal-outer");
  const inner = svg.querySelector(".jadwal-inner");
  outer.setAttribute("x", "1");
  outer.setAttribute("y", "1");
  outer.setAttribute("width", String(Math.max(0, w - 2)));
  outer.setAttribute("height", String(Math.max(0, hgt - 2)));
  inner.setAttribute("x", "7");
  inner.setAttribute("y", "7");
  inner.setAttribute("width", String(Math.max(0, w - 14)));
  inner.setAttribute("height", String(Math.max(0, hgt - 14)));
}

function splitWords(el, text) {
  el.replaceChildren();
  const parts = String(text).split(/(\s+)/);
  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) el.append(document.createTextNode(part));
    else {
      const span = document.createElement("span");
      span.className = "ayah-word";
      span.textContent = part;
      el.append(span);
    }
  }
}

async function revealOpening() {
  const opening = $("#opening");
  const frame = $("#opening-frame");
  const words = [...opening.querySelectorAll(".ayah-word")];
  const hashiya = $("#opening-hashiya");
  sizeJadwal(frame);
  if (reduced()) {
    opening.classList.add("is-ready", "is-settled");
    return;
  }
  opening.classList.add("is-drawing");
  await new Promise((r) => setTimeout(r, 520));
  opening.classList.add("is-reading");
  const step = words.length ? 1200 / words.length : 0;
  for (const word of words) {
    word.classList.add("is-in");
    await new Promise((r) => setTimeout(r, step));
  }
  hashiya?.classList.add("is-in");
  opening.classList.add("is-ready", "is-settled");
}

async function mountOpening() {
  const opening = $("#opening");
  const ayahEl = $("#opening-ayah");
  const refEl = $("#opening-ref");
  const hashiya = $("#opening-hashiya");
  const tafsirEl = $("#opening-tafsir");
  const frame = $("#opening-frame");
  try {
    await loadQuran();
    const text = ayahText(47, 24);
    ayahEl.textContent = text;
    splitWords(ayahEl, text);
    refEl.textContent = `${refLabel(47, 24)}`;
    sizeJadwal(frame);
    new ResizeObserver(() => sizeJadwal(frame)).observe(frame);
    await revealOpening();
  } catch {
    ayahEl.textContent = "";
    refEl.textContent = "";
    return;
  }
  try {
    const t = await getTafsir("ar-tafsir-muyassar", 47, 24);
    if (!t.text) {
      hashiya.classList.add("is-empty");
      return;
    }
    tafsirEl.textContent = makeExcerpt(t.text, 280).text;
    sizeJadwal(frame);
  } catch {
    hashiya.classList.add("is-empty");
  }
}
watchCover();
mountOpening();
route$();
