import { $, $$, h, reduced, segmented } from "./util.js";
import { mount as mountMizan } from "./mizan.js";
import { mount as mountDalil } from "./dalil.js";
import { loadQuran, text as ayahText, refLabel } from "./data.js";
import { getTafsir, makeExcerpt } from "./tafsir.js";
import { toAr } from "./util.js";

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

export function go(route, extra) {
  let next = route === "home" ? "#/" : `#/${route}`;
  if (extra?.ref) next += `?ref=${extra.ref}`;
  if (location.hash === next) route$();
  else location.hash = next;
}
const api = { go };

function setTheme(theme, persist) {
  root.dataset.theme = theme;
  $("#theme").setAttribute("aria-pressed", String(theme === "dark"));
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#101916" : "#FCFCFA";
  if (persist) try { localStorage.setItem("tafsir-new-theme", theme); } catch {}
  window.dispatchEvent(new CustomEvent("themechange", { detail: theme }));
}
$("#theme").addEventListener("click", () => setTheme(root.dataset.theme === "dark" ? "light" : "dark", true));
setTheme(root.dataset.theme || "light", false);

const flagshipSeg = segmented($("#flagship-seg"), [["mizan", "الميزان"], ["dalil", "الاستدلال الصحيح"]], "mizan", (v) => setFlagship(v), "الأداة");
function setFlagship(v) {
  flagship = v;
  for (const pane of $$("[data-ws]")) {
    const on = pane.dataset.ws === v;
    pane.classList.toggle("on", on);
    pane.inert = !on;
    pane.setAttribute("aria-hidden", String(!on));
  }
  markNav(current === "home" ? v : current);
  flagshipSeg.set(v, true);
}
const mizanHero = mountMizan($("#ws-mizan"), api);
const dalilHero = mountDalil($("#ws-dalil"), api);
setFlagship("mizan");
if (matchMedia("(min-width: 900px) and (pointer: fine)").matches) mizanHero.focus();

function markNav(route) {
  for (const a of $$(".nav-link")) {
    const on = a.dataset.route === route;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}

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

async function route$() {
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
addEventListener("keydown", (e) => { if (e.key === "Escape" && current !== "home" && current !== "car" && !e.target.closest("input,textarea,select")) go("home"); });

for (const a of $$(".nav-link")) {
  a.addEventListener("click", (e) => {
    const r = a.dataset.route;
    if (r === "mizan" || r === "dalil") {
      if (current === "home") { e.preventDefault(); setFlagship(r); $("#workspace").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" }); (r === "mizan" ? mizanHero : dalilHero).focus?.(); return; }
    }
  });
}

async function mountOpening() {
  const opening = $("#opening");
  const ayahEl = $("#opening-ayah");
  const refEl = $("#opening-ref");
  const hashiya = $("#opening-hashiya");
  const tafsirEl = $("#opening-tafsir");
  try {
    await loadQuran();
    ayahEl.textContent = ayahText(47, 24);
    refEl.textContent = `${refLabel(47, 24)}`;
    opening.classList.add("is-ready");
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
  } catch {
    hashiya.classList.add("is-empty");
  }
}
mountOpening();
route$();
