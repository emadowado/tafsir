import { $, $$, h, state, reduced, segmented, toAr } from "./util.js";
import { mount as mountMizan } from "./mizan.js";
import { mount as mountDalil } from "./dalil.js";

const VIEWS = {
  mizan: { n: 1, title: "الميزان", sub: "تحقّق من آية أو تفسير قبل أن تنقله." },
  shazam: { n: 2, title: "شازام القرآن", sub: "سمّعني التلاوة… أطلع لك السورة والآية وتفسيرها ومين القارئ خلال ثوانٍ" },
  card: { n: 3, title: "بطاقة المشاركة", sub: "حوّل النتيجة إلى صورة جاهزة للنشر." },
  xbot: { n: 4, title: "بوت إكس", sub: "معاينة الرد الذي سيظهر تحت التغريدة." },
  dalil: { n: 5, title: "الاستدلال الصحيح", sub: "آيات وتفاسير معتمدة، بلا تخمين." },
  car: { n: 6, title: "وضع السيارة", sub: "تلاوة ثم تفسير مسموع، بلا لمس." },
  quiz: { n: 7, title: "مسابقة الورد", sub: "خمسة أسئلة من نص المصحف وتفسيره." }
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
const badgeEl = $("#view-n");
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
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#08090A" : "#FBFBFD";
  if (persist) try { localStorage.setItem("tafsir-new-theme", theme); } catch {}
  window.dispatchEvent(new CustomEvent("themechange", { detail: theme }));
}
$("#theme").addEventListener("click", () => setTheme(root.dataset.theme === "dark" ? "light" : "dark", true));
setTheme(root.dataset.theme || "light", false);

const nav = $("#nav");
const onScroll = () => nav.classList.toggle("scrolled", scrollY > 8);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

const flagshipSeg = segmented($("#flagship-seg"), [["mizan", "الميزان"], ["dalil", "الاستدلال الصحيح"]], "mizan", (v) => setFlagship(v), "الأداة");
function setFlagship(v) {
  flagship = v;
  for (const pane of $$("[data-ws]")) {
    const on = pane.dataset.ws === v;
    pane.classList.toggle("on", on);
    pane.inert = !on;
    pane.setAttribute("aria-hidden", String(!on));
  }
  markPill(current === "home" ? v : current);
  flagshipSeg.set(v, true);
}
const mizanHero = mountMizan($("#ws-mizan"), api);
const dalilHero = mountDalil($("#ws-dalil"), api);
setFlagship("mizan");
if (matchMedia("(min-width: 900px) and (pointer: fine)").matches) mizanHero.focus();

function markPill(route) {
  for (const a of $$(".pill")) {
    const on = a.dataset.route === route;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  const on = $(".pill.on");
  if (on && on.scrollIntoView) on.scrollIntoView({ inline: "center", block: "nearest", behavior: reduced() ? "auto" : "smooth" });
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

let tileNamed = null;
async function route$() {
  const { route, params } = parse();
  const prev = current;
  if (route === prev && !(route !== "home" && !containers.get(route)?.isConnected)) {
    if ((route === "mizan" || route === "card") && params.get("ref")) (await ensure(route)).openRef?.(params.get("ref"));
    return;
  }
  const forward = route !== "home";
  const inst = route !== "home" ? await ensure(route) : null;
  const apply = () => {
    if (tileNamed) { tileNamed.style.viewTransitionName = ""; tileNamed = null; }
    for (const [key, el] of containers) el.hidden = key !== route;
    page.home.hidden = route !== "home";
    page.view.hidden = route === "home";
    document.body.classList.toggle("is-car", route === "car");
    page.view.classList.toggle("force-dark", route === "car");
    if (route !== "home") {
      const v = VIEWS[route];
      titleEl.textContent = v.title;
      subEl.textContent = v.sub;
      badgeEl.textContent = toAr(v.n);
      titleEl.style.viewTransitionName = "feat-title";
      document.title = `${v.title} · تَفَسَر`;
    } else {
      titleEl.style.viewTransitionName = "";
      document.title = "تَفَسَر · أدوات الفهم";
    }
    current = route;
    markPill(route === "home" ? flagship : route);
    scrollTo(0, 0);
  };
  if (prev === "car" && route !== "car") instances.get("car")?.leave?.();
  if (prev === "shazam" && route !== "shazam") instances.get("shazam")?.leave?.();
  root.dataset.nav = forward ? "forward" : "back";
  if (route !== "home") { const tile = $(`.tile[data-route="${route}"] .tile-title`); if (tile && prev === "home") { tile.style.viewTransitionName = "feat-title"; tileNamed = tile; titleEl.style.viewTransitionName = ""; } }
  if (route === "home" && prev !== "home") { const tile = $(`.tile[data-route="${prev}"] .tile-title`); if (tile) { /* back morph target */ } }
  if (document.startViewTransition && !reduced()) {
    const t = document.startViewTransition(apply);
    await t.finished.catch(() => {});
  } else {
    apply();
    if (!reduced()) page[route === "home" ? "home" : "view"].animate([{ opacity: 0, transform: `translateX(${forward ? -32 : 32}px)` }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(0.22,1,0.36,1)" });
  }
  if (route !== "home") {
    inst.show?.();
    if ((route === "mizan" || route === "card") && params.get("ref")) inst.openRef?.(params.get("ref"));
    titleEl.focus({ preventScroll: true });
  }
}
addEventListener("hashchange", route$);
$("#back").addEventListener("click", () => {
  if (history.length > 1 && document.referrer.includes(location.host) === false && current !== "home") go("home");
  else go("home");
});
addEventListener("keydown", (e) => { if (e.key === "Escape" && current !== "home" && current !== "car" && !e.target.closest("input,textarea,select")) go("home"); });

for (const a of $$(".pill")) {
  a.addEventListener("click", (e) => {
    const r = a.dataset.route;
    if (r === "mizan" || r === "dalil") {
      if (current === "home") { e.preventDefault(); setFlagship(r); $(".workspace").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" }); (r === "mizan" ? mizanHero : dalilHero).focus?.(); return; }
    }
  });
}
$(".hero-more")?.addEventListener("click", () => {});
for (const b of $$("[data-open]")) b.addEventListener("click", () => go(b.dataset.open));

const io = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
}, { threshold: 0.2 }) : null;
$$(".reveal").forEach((el, i) => { el.style.setProperty("--d", `${(i % 6) * 70}ms`); if (io) io.observe(el); else el.classList.add("in"); });

const hero = $(".display");
if (hero) {
  const words = hero.textContent.trim().split(/\s+/);
  hero.replaceChildren(...words.flatMap((w, i) => [h("span", { class: "mask" }, h("span", { class: "word", style: `--i:${i}` }, w)), " "]));
  requestAnimationFrame(() => hero.classList.add("in"));
}

const later = window.requestIdleCallback || ((fn) => setTimeout(fn, 900));
later(() => import("./previews.js").then((m) => m.init()), { timeout: 3000 });
route$();
