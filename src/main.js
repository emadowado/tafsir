import { createSky } from "./space.js";

const BASE = "/tafsir/hifz";
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const mobile = window.matchMedia("(max-width: 800px)").matches || navigator.maxTouchPoints > 0;
const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.6);
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const AR = "٠١٢٣٤٥٦٧٨٩";
const ar = (value) => String(value).replace(/\d/g, (digit) => AR[digit]);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const canvas = document.getElementById("space");
const logo = document.getElementById("logo");
const logoHit = document.getElementById("logo-hit");
const gate = document.getElementById("gate");
const join = document.getElementById("join");
const hud = document.getElementById("hud");
const labels = document.getElementById("labels");
const card = document.getElementById("card");
const timeline = document.getElementById("timeline");
const calendar = document.getElementById("calendar");
const finale = document.getElementById("finale");
const finaleB = document.getElementById("finale-b");
const toast = document.getElementById("toast");
const replayDate = document.getElementById("replay-date");

const data = await fetch(`${BASE}/assets/hifz-demo.json`).then((res) => res.json());
const sky = createSky(canvas, { reduced, mobile, dpr });
const surahBy = new Map(data.surahs.map((surah) => [surah.n, surah]));
const juzBy = new Map(data.juzs.map((juz) => [juz.n, juz]));
const you = data.galaxy.members[0];

const months = [];
for (let year = 2024; year <= 2026; year += 1) {
  for (let month = 1; month <= 12; month += 1) {
    if (year === 2026 && month > 11) break;
    const end = year === 2026 && month === 11 ? data.today : lastDay(year, month);
    months.push({ year, month, end, label: `${MONTHS[month - 1]} ${ar(year)}` });
  }
}

const state = {
  screen: "boot",
  roster: [],
  galaxyName: "",
  code: "",
  asOf: data.today,
  focus: null,
  map: false,
  team: false,
  holeGone: false,
  reviews: new Map(),
  replaying: false,
  finale: false,
  introToken: 0,
  introRunning: false,
  calYear: 2026,
  calMonth: null
};

function lastDay(year, month) {
  const date = new Date(Date.UTC(year, month, 0));
  return date.toISOString().slice(0, 10);
}
function shift(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}
function prettyDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${ar(day)} ${MONTHS[month - 1]} ${ar(year)}`;
}
function titleFor(streak) {
  if (streak >= 46) return { id: "light", name: "سديم نور" };
  if (streak >= 21) return { id: "galaxy", name: "مجرة" };
  if (streak >= 7) return { id: "star", name: "نجم" };
  if (streak >= 1) return { id: "spark", name: "شرارة" };
  return { id: "none", name: "" };
}
function hexToRgb(hex) {
  const value = hex.replace("#", "");
  return [parseInt(value.slice(0, 2), 16) / 255, parseInt(value.slice(2, 4), 16) / 255, parseInt(value.slice(4, 6), 16) / 255];
}
function mix(hex, amount) {
  const [r, g, b] = hexToRgb(hex);
  return [r * amount + 0.05, g * amount + 0.04, b * amount + 0.08];
}

function memberEvents(id, date) {
  return data.events.filter((event) => event.m === id && event.d <= date);
}
function progress(id, date) {
  const map = new Map();
  for (const event of memberEvents(id, date)) {
    if (!event.j) continue;
    const key = `${event.j}:${event.s}`;
    const row = map.get(key) || { pages: 0, reviews: 0, first: event.d, done: null, last: null };
    if (event.k === "m") {
      row.pages += 1;
      row.last = event.d;
      if (!row.first) row.first = event.d;
    } else if (event.k === "c") {
      row.done = event.d;
      row.last = event.d;
    } else if (event.k === "r") {
      row.reviews += 1;
      row.last = event.d;
    }
    map.set(key, row);
  }
  for (const [key, extra] of state.reviews) {
    if (!key.startsWith(`${id}:`) || extra.date > date) continue;
    const local = key.slice(id.length + 1);
    const row = map.get(local) || { pages: 0, reviews: 0, first: extra.date, done: null, last: null };
    row.reviews += extra.n;
    row.last = extra.date;
    map.set(local, row);
  }
  return map;
}
function streak(id, date) {
  const days = new Set(memberEvents(id, date).map((event) => event.d));
  for (const [key, extra] of state.reviews) {
    if (key.startsWith(`${id}:`) && extra.date <= date) days.add(extra.date);
  }
  let count = 0;
  let cursor = date;
  while (days.has(cursor)) {
    count += 1;
    cursor = shift(cursor, -1);
  }
  return count;
}
function lastActive(id, date) {
  const dates = memberEvents(id, date).map((event) => event.d);
  return dates.length ? dates[dates.length - 1] : null;
}
function brightness(row, total, date, drain) {
  if (!row || row.pages <= 0) return 0.06;
  const frac = Math.min(1, row.pages / total);
  if (!row.done) return 0.14 + frac * 0.42;
  const age = daysBetween(row.last || row.done, date);
  let value = 1;
  if (age > 40) value = 0.25;
  else if (age > 20) value = 0.42;
  else if (age > 9) value = 0.66;
  else if (age > 3) value = 0.84;
  if (drain) value *= 0.36;
  return value;
}
function sliceOf(juz, surah) {
  return juz.surahs.find((item) => item.n === surah);
}

function activeMembers() {
  return state.roster.filter((member) => member.joined <= state.asOf);
}
function anchorFor(index, count) {
  if (count === 1) return { x: 0, y: 0.2, z: 0 };
  const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
  return { x: Math.cos(angle) * 17, y: 0.2, z: Math.sin(angle) * 17 };
}

function buildWorld() {
  const members = activeMembers();
  const stars = [];
  const clouds = [];
  const holes = [];
  const anchors = [];
  const drain = (id) => id === "fahd" && !state.holeGone && daysBetween(lastActive("fahd", state.asOf) || state.asOf, state.asOf) >= 8;

  members.forEach((member, index) => {
    const anchor = anchorFor(index, members.length);
    const rows = progress(member.id, state.asOf);
    const juzNums = [...new Set([...rows.keys()].map((key) => Number(key.split(":")[0])))].sort((a, b) => b - a);
    if (!juzNums.length) juzNums.push(30);
    juzNums.forEach((juzNumber, juzIndex) => {
      const juz = juzBy.get(juzNumber);
      const center = {
        x: anchor.x + (juzIndex - (juzNums.length - 1) / 2) * 5.4,
        y: anchor.y + 0.4,
        z: anchor.z
      };
      let lit = 0;
      juz.surahs.forEach((slice, starIndex) => {
        const row = rows.get(`${juzNumber}:${slice.n}`);
        if (row && row.done) lit += 1;
        const u = juz.surahs.length === 1 ? 0.5 : starIndex / (juz.surahs.length - 1);
        const ang = u * Math.PI * 1.5 - 0.75;
        const glow = brightness(row, slice.pages, state.asOf, drain(member.id));
        const [r, g, b] = mix(member.color, 0.35 + glow * 0.9);
        stars.push({
          id: `${member.id}:${juzNumber}:${slice.n}`,
          kind: "star",
          member: member.id,
          juz: juzNumber,
          surah: slice.n,
          x: center.x + Math.cos(ang) * 2.5,
          y: center.y + (u - 0.5) * 2.1,
          z: center.z + Math.sin(ang) * 2.3,
          r, g, b,
          size: (row && row.done ? 1.55 : 0.85) * (mobile ? 0.8 : 1)
        });
      });
      const rich = juz.surahs.length ? lit / juz.surahs.length : 0.08;
      clouds.push({
        id: `${member.id}:${juzNumber}`,
        kind: "cloud",
        member: member.id,
        juz: juzNumber,
        x: center.x, y: center.y, z: center.z,
        color: member.color,
        opacity: 0.18 + rich * 0.55,
        scale: (mobile ? 4.2 : 5.4) * (0.72 + rich * 0.7)
      });
    });
    anchors.push({ ...anchor, id: member.id, name: member.name, color: member.color });
    if (drain(member.id)) {
      holes.push({ x: anchor.x + 1.6, y: anchor.y + 0.2, z: anchor.z + 0.4, scale: 0.85 });
    }
  });

  if (state.roster.length > 1) {
    const team = teamStars();
    clouds.push({
      id: "team", kind: "team", x: 0, y: 1.4, z: 0, color: "#f4efe8",
      opacity: 0.22 + team.frac * 0.5, scale: (mobile ? 6 : 8) * (0.8 + team.frac * 0.5)
    });
    team.stars.forEach((star) => stars.push(star));
  }

  data.surahs.forEach((surah, index) => {
    const angle = (index / data.surahs.length) * Math.PI * 2;
    const lit = surahLit(surah.n);
    const [r, g, b] = lit ? [1, 0.93, 0.72] : [0.18, 0.16, 0.28];
    stars.push({
      id: `map:${surah.n}`,
      kind: "map",
      surah: surah.n,
      x: Math.cos(angle) * 46,
      y: Math.sin(index * 0.7) * 5,
      z: Math.sin(angle) * 46 - 8,
      r, g, b,
      size: lit ? 1.15 : 0.45
    });
  });

  return { stars, clouds, holes, anchors };
}

function surahLit(number) {
  return activeMembers().some((member) => {
    const rows = progress(member.id, state.asOf);
    const slices = data.juzs.flatMap((juz) => juz.surahs.filter((slice) => slice.n === number).map((slice) => `${juz.n}:${number}`));
    return slices.length > 0 && slices.every((key) => rows.get(key) && rows.get(key).done);
  });
}

function teamStars() {
  let donePages = 0;
  let totalPages = 0;
  const stars = [];
  data.juzs.forEach((juz, index) => {
    const pages = juz.surahs.reduce((sum, slice) => sum + slice.pages, 0);
    totalPages += pages;
    let have = 0;
    for (const member of activeMembers()) {
      const rows = progress(member.id, state.asOf);
      for (const slice of juz.surahs) have += Math.min(slice.pages, rows.get(`${juz.n}:${slice.n}`)?.pages || 0);
    }
    donePages += Math.min(pages, have);
    const frac = pages ? Math.min(1, have / pages) : 0;
    const angle = (index / 30) * Math.PI * 2;
    stars.push({
      id: `team:${juz.n}`,
      kind: "team-star",
      juz: juz.n,
      x: Math.cos(angle) * 3.1,
      y: 1.4 + Math.sin(angle) * 0.7,
      z: Math.sin(angle) * 3.1,
      r: 0.35 + frac * 0.65,
      g: 0.3 + frac * 0.6,
      b: 0.22 + frac * 0.35,
      size: 0.7 + frac * 1.1
    });
  });
  return { stars, frac: totalPages ? donePages / totalPages : 0 };
}

function contributions() {
  return activeMembers().map((member) => {
    const rows = progress(member.id, state.asOf);
    let pages = 0;
    let surahs = 0;
    for (const row of rows.values()) {
      pages += row.pages;
      if (row.done) surahs += 1;
    }
    return { member, pages, surahs };
  }).sort((a, b) => b.pages - a.pages);
}

let world = { stars: [], clouds: [], holes: [], anchors: [] };
function showWorld() {
  world = buildWorld();
  sky.setWorld(world);
  sky.setAtmosphere(0.78, 0);
  paintHud();
}

function paintHud() {
  const name = document.getElementById("galaxy-name");
  const who = document.getElementById("who");
  name.textContent = state.code ? `${state.galaxyName} · ${state.code}` : state.galaxyName;
  const mine = streak(you.id, state.asOf);
  const title = titleFor(mine);
  who.innerHTML = "";
  const person = document.createElement("span");
  person.className = `title title-${title.id}`;
  person.textContent = you.name;
  who.append(person);
  if (title.name) {
    const badge = document.createElement("span");
    badge.className = `badge badge-${title.id}`;
    badge.textContent = title.name;
    who.append(badge);
  }
  const marks = document.createElement("span");
  marks.className = "streak";
  marks.textContent = mine ? `${"★".repeat(Math.min(mine, 8))} ${ar(mine)}` : "";
  who.append(marks);
  const when = document.getElementById("when");
  const count = document.getElementById("count");
  const month = months.find((item) => item.end === state.asOf) || months[months.length - 1];
  when.textContent = month ? month.label : prettyDate(state.asOf);
  const lit = world.stars.filter((star) => star.kind === "star" && star.r + star.g + star.b > 1.15).length;
  count.textContent = `${ar(lit)} نجمًا مضيئًا`;
  document.getElementById("scrub").value = String(Math.max(0, months.findIndex((item) => item.end === state.asOf)));
  paintMembers();
  paintSide();
  const meteorBtn = document.getElementById("meteor-open");
  const absent = state.roster.some((member) => member.id === "fahd") && !state.holeGone && daysBetween(lastActive("fahd", state.asOf) || state.asOf, state.asOf) >= 8;
  meteorBtn.hidden = !absent;
  document.getElementById("to-team").hidden = state.roster.length < 2;
}

function paintMembers() {
  const host = document.getElementById("members");
  host.replaceChildren();
  for (const anchor of world.anchors) {
    const member = state.roster.find((item) => item.id === anchor.id);
    const button = document.createElement("button");
    button.type = "button";
    const value = streak(member.id, state.asOf);
    const title = titleFor(value);
    button.className = `chip title-${title.id}`;
    button.style.borderColor = member.color;
    button.textContent = title.name ? `${member.name} · ${title.name}` : member.name;
    button.addEventListener("click", () => focusMember(member.id));
    host.append(button);
  }
}

function paintSide() {
  const side = document.getElementById("side");
  if (!state.team && !state.focus) {
    side.hidden = true;
    return;
  }
  side.hidden = false;
  side.replaceChildren();
  if (state.team) {
    const title = document.createElement("h2");
    title.textContent = "سديم الختمة";
    const note = document.createElement("p");
    note.textContent = "نجوم الأجزاء الثلاثين. يضيء الجزء بقدر ما حفظه الفريق.";
    side.append(title, note);
    for (const row of contributions()) {
      const line = document.createElement("p");
      line.textContent = `${row.member.name}: ${ar(row.surahs)} سورة · ${ar(row.pages)} صفحة`;
      side.append(line);
    }
    return;
  }
  const [memberId, juzNumber] = state.focus.split(":");
  const member = state.roster.find((item) => item.id === memberId);
  const juz = juzBy.get(Number(juzNumber));
  const title = document.createElement("h2");
  title.textContent = `سديم جزء ${juz.label}`;
  const note = document.createElement("p");
  note.textContent = member.name;
  side.append(title, note);
}

function paintLabels() {
  if (state.screen === "boot" || state.screen === "gate" || state.map) {
    labels.hidden = true;
    return;
  }
  labels.hidden = false;
  labels.replaceChildren();
  for (const anchor of world.anchors) {
    const point = sky.project(anchor.x, anchor.y + 2.2, anchor.z);
    if (!point || point.behind) continue;
    const member = state.roster.find((item) => item.id === anchor.id);
    const value = streak(member.id, state.asOf);
    const title = titleFor(value);
    const tag = document.createElement("p");
    tag.className = `float-name title-${title.id}`;
    tag.style.left = `${point.x}px`;
    tag.style.top = `${point.y}px`;
    tag.textContent = title.name ? `${member.name} · ${title.name}` : member.name;
    labels.append(tag);
  }
}

function enterApp() {
  gate.hidden = true;
  join.hidden = true;
  hud.hidden = false;
  timeline.hidden = false;
  logoHit.hidden = false;
  state.screen = "world";
  state.focus = null;
  state.map = false;
  state.team = false;
  card.hidden = true;
  sky.home();
  showWorld();
}

function openOwn() {
  state.roster = [you];
  state.galaxyName = "مجرتك الخاصة";
  state.code = "";
  enterApp();
}
function openGalaxy(name, code, roster) {
  state.roster = roster;
  state.galaxyName = name;
  state.code = code;
  enterApp();
}

function focusMember(id) {
  const cloud = world.clouds.find((item) => item.member === id);
  if (!cloud) return;
  state.focus = cloud.id;
  state.map = false;
  state.team = false;
  state.screen = "world";
  sky.flyTo(cloud.x, cloud.y, cloud.z, 11);
  paintHud();
  document.getElementById("back").hidden = false;
}
function focusCloud(id) {
  const cloud = world.clouds.find((item) => item.id === id);
  if (!cloud) return;
  if (cloud.kind === "team") {
    state.team = true;
    state.focus = null;
    state.map = false;
    sky.flyTo(0, 1.2, 0, 16);
  } else {
    state.team = false;
    state.focus = id;
    state.map = false;
    sky.flyTo(cloud.x, cloud.y, cloud.z, 11);
  }
  document.getElementById("back").hidden = false;
  paintHud();
}
function showMap() {
  state.map = true;
  state.focus = null;
  state.team = false;
  document.getElementById("back").hidden = false;
  sky.flyTo(0, 2, -6, 62);
  paintHud();
}
function backOut() {
  card.hidden = true;
  if (state.focus || state.map || state.team) {
    state.focus = null;
    state.map = false;
    state.team = false;
    document.getElementById("back").hidden = true;
    sky.home();
    paintHud();
    return;
  }
  hud.hidden = true;
  timeline.hidden = true;
  labels.hidden = true;
  calendar.hidden = true;
  logoHit.hidden = false;
  state.screen = "gate";
  gate.hidden = false;
  sky.showLogo(1);
}

function starRecord(id) {
  const [memberId, juzNumber, surahNumber] = id.split(":");
  const juz = juzBy.get(Number(juzNumber));
  const slice = sliceOf(juz, Number(surahNumber));
  const row = progress(memberId, state.asOf).get(`${juzNumber}:${surahNumber}`);
  return { memberId, juz, slice, row, surah: surahBy.get(Number(surahNumber)) };
}

function openStar(id) {
  const info = starRecord(id);
  if (!info.row || info.row.pages <= 0) {
    card.hidden = false;
    card.innerHTML = `<h2>${info.surah.name}</h2><p>جزء ${info.juz.label}</p><p>لم يُحفظ بعد.</p>`;
    return;
  }
  const days = info.row.done ? Math.max(1, daysBetween(info.row.first, info.row.done) + 1) : null;
  card.hidden = false;
  card.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = info.surah.name;
  const meta = document.createElement("p");
  meta.textContent = `جزء ${info.juz.label} · ${state.roster.find((item) => item.id === info.memberId).name}`;
  card.append(title, meta);
  if (info.row.done) {
    const lit = document.createElement("p");
    lit.textContent = `أُضيء في ${prettyDate(info.row.done)}`;
    const took = document.createElement("p");
    took.textContent = `استغرق ${ar(days)} يومًا`;
    const reviews = document.createElement("p");
    reviews.textContent = `رُوجع ${ar(info.row.reviews)} مرة`;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "راجعت";
    button.addEventListener("click", () => reviewStar(id));
    card.append(lit, took, reviews, button);
  } else {
    const partial = document.createElement("p");
    partial.textContent = `قيد الحفظ: ${ar(Math.min(info.row.pages, info.slice.pages))} من ${ar(info.slice.pages)} صفحة`;
    card.append(partial);
  }
}

function reviewStar(id) {
  const [memberId, juzNumber, surahNumber] = id.split(":");
  const key = `${memberId}:${juzNumber}:${surahNumber}`;
  const prev = state.reviews.get(key) || { date: data.today, n: 0 };
  state.reviews.set(key, { date: data.today, n: prev.n + 1 });
  if (memberId === "fahd") state.holeGone = true;
  showWorld();
  openStar(id);
  toastMessage("عادت إضاءة النجم");
}

function toastMessage(text) {
  toast.hidden = false;
  toast.textContent = text;
  clearTimeout(toastMessage.timer);
  toastMessage.timer = setTimeout(() => { toast.hidden = true; }, 2200);
}

async function replay() {
  if (state.replaying) return;
  state.replaying = true;
  document.getElementById("replay").disabled = true;
  const completions = data.events.filter((event) => event.m === you.id && event.k === "c").sort((a, b) => a.d.localeCompare(b.d));
  const dim = world.stars.map((star) => ({ ...star, r: 0.04, g: 0.04, b: 0.06, size: 0.35 }));
  sky.setAtmosphere(0.05, 0);
  sky.setWorld({ ...world, stars: dim, clouds: world.clouds.map((cloud) => ({ ...cloud, opacity: 0.04 })) });
  for (let i = 0; i < completions.length; i += 1) {
    if (!state.replaying) return;
    const event = completions[i];
    const id = `${you.id}:${event.j}:${event.s}`;
    const star = dim.find((item) => item.id === id);
    if (star) {
      const [r, g, b] = mix(you.color, 1);
      star.r = r; star.g = g; star.b = b; star.size = 1.7;
      sky.paint(dim);
    }
    replayDate.hidden = false;
    replayDate.textContent = prettyDate(event.d);
    sky.setAtmosphere(Math.min(0.85, 0.08 + (i + 1) / completions.length), 0);
    const delay = i < 6 ? 640 : i < 18 ? 280 : i < 40 ? 120 : 48;
    await wait(reduced ? 16 : delay);
  }
  replayDate.hidden = true;
  state.replaying = false;
  document.getElementById("replay").disabled = false;
  state.asOf = data.today;
  showWorld();
}

function openCalendar() {
  state.calMonth = null;
  calendar.hidden = false;
  paintCalendar();
}
function paintCalendar() {
  calendar.replaceChildren();
  const head = document.createElement("div");
  head.className = "cal-head";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "إغلاق";
  close.addEventListener("click", () => { calendar.hidden = true; });
  head.append(close);
  if (state.calMonth) {
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "الأشهر";
    back.addEventListener("click", () => { state.calMonth = null; paintCalendar(); });
    head.append(back);
  } else {
    for (const year of [2024, 2025, 2026]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = ar(year);
      button.className = year === state.calYear ? "is-on" : "";
      button.addEventListener("click", () => { state.calYear = year; paintCalendar(); });
      head.append(button);
    }
  }
  calendar.append(head);
  const grid = document.createElement("div");
  grid.className = state.calMonth ? "day-grid" : "month-grid";
  if (!state.calMonth) {
    MONTHS.forEach((name, index) => {
      if (state.calYear === 2026 && index > 10) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "month";
      const pages = pagesInMonth(state.calYear, index + 1);
      button.innerHTML = `<span>${name}</span><small>${pages ? ar(pages) : ""}</small>`;
      button.addEventListener("click", () => { state.calMonth = index + 1; paintCalendar(); });
      grid.append(button);
    });
  } else {
    const count = new Date(Date.UTC(state.calYear, state.calMonth, 0)).getUTCDate();
    for (let day = 1; day <= count; day += 1) {
      const iso = `${state.calYear}-${String(state.calMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const pages = pagesOn(iso);
      const button = document.createElement("button");
      button.type = "button";
      button.className = pages ? "day has" : "day";
      const orbs = document.createElement("span");
      orbs.className = "orbs";
      for (let i = 0; i < Math.min(pages, 4); i += 1) {
        const orb = document.createElement("i");
        orbs.append(orb);
      }
      button.append(document.createTextNode(ar(day)), orbs);
      button.addEventListener("click", () => showDay(iso));
      grid.append(button);
    }
  }
  calendar.append(grid);
  const detail = document.createElement("div");
  detail.id = "day-detail";
  calendar.append(detail);
}
function viewerEvents(iso) {
  return data.events.filter((event) => event.m === you.id && event.d === iso && event.k === "m");
}
function pagesOn(iso) {
  return viewerEvents(iso).length;
}
function pagesInMonth(year, month) {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  return data.events.filter((event) => event.m === you.id && event.k === "m" && event.d.startsWith(prefix)).length;
}
function showDay(iso) {
  const detail = document.getElementById("day-detail");
  const events = viewerEvents(iso);
  detail.replaceChildren();
  const title = document.createElement("h3");
  title.textContent = prettyDate(iso);
  detail.append(title);
  if (!events.length) {
    const empty = document.createElement("p");
    empty.textContent = "لا حفظ في هذا اليوم";
    detail.append(empty);
    return;
  }
  const seen = new Set();
  for (const event of events) {
    const key = `${event.j}:${event.s}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const count = events.filter((item) => item.j === event.j && item.s === event.s).length;
    const line = document.createElement("p");
    line.textContent = `${surahBy.get(event.s).name} · ${ar(count)} صفحة`;
    detail.append(line);
  }
}

async function sendMeteor() {
  const input = document.getElementById("meteor-text");
  const message = input.value.trim() || "ثبّت، نحن معك";
  document.getElementById("meteor").hidden = true;
  const from = world.anchors.find((item) => item.id === "you") || { x: 0, y: 0, z: 8 };
  const to = world.anchors.find((item) => item.id === "fahd") || { x: 4, y: 0, z: -4 };
  await sky.launchMeteor(
    { clone() { return this; }, x: from.x, y: from.y, z: from.z },
    { clone() { return this; }, x: to.x, y: to.y, z: to.z }
  );
  toastMessage(`شهاب إلى فهد: ${message}`);
}

function onPick(item) {
  if (!item || state.replaying) return;
  if (item.kind === "star") openStar(item.id);
  else if (item.kind === "map") {
    const surah = surahBy.get(item.surah);
    card.hidden = false;
    card.innerHTML = `<h2>${surah.name}</h2><p>${surahLit(surah.n) ? "حفظتها المجرة" : "لم تكتمل في المجرة بعد"}</p>`;
  } else if (item.kind === "team-star") {
    const juz = juzBy.get(item.juz);
    card.hidden = false;
    card.innerHTML = `<h2>جزء ${juz.label}</h2><p>من سديم الختمة</p>`;
  } else if (item.kind === "cloud" || item.kind === "team") focusCloud(item.id);
}

document.getElementById("own").addEventListener("click", openOwn);
document.getElementById("join-open").addEventListener("click", () => { join.hidden = false; });
document.getElementById("join-go").addEventListener("click", () => {
  const code = document.getElementById("code").value.trim().toUpperCase();
  const error = document.getElementById("join-error");
  if (code === data.galaxy.code) {
    error.hidden = true;
    openGalaxy(data.galaxy.name, data.galaxy.code, data.galaxy.members);
    return;
  }
  error.hidden = false;
  error.textContent = "لا توجد مجرة بهذا الرمز";
});
document.getElementById("create-go").addEventListener("click", () => {
  const name = document.getElementById("new-name").value.trim() || "مجرتي";
  const code = `H${100 + (name.length * 37) % 900}`;
  openGalaxy(name, code, [you]);
  toastMessage(`رمز الدعوة ${code}`);
});
document.getElementById("back").addEventListener("click", backOut);
document.getElementById("to-map").addEventListener("click", showMap);
document.getElementById("to-team").addEventListener("click", () => focusCloud("team"));
document.getElementById("to-cal").addEventListener("click", openCalendar);
document.getElementById("replay").addEventListener("click", () => { replay(); });
document.getElementById("meteor-open").addEventListener("click", () => { document.getElementById("meteor").hidden = false; });
document.getElementById("meteor-send").addEventListener("click", () => { sendMeteor(); });
document.getElementById("scrub").addEventListener("input", (event) => {
  if (state.replaying) return;
  const month = months[Number(event.target.value)];
  state.asOf = month.end;
  showWorld();
});
document.getElementById("scrub").max = String(months.length - 1);
document.getElementById("scrub").value = String(months.length - 1);

let drag = null;
canvas.addEventListener("pointerdown", (event) => {
  if (state.introRunning && performance.now() - introStarted > 1200) {
    skipIntro();
    return;
  }
  drag = { x: event.clientX, y: event.clientY, moved: false };
});
window.addEventListener("pointermove", (event) => {
  if (!drag) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (Math.hypot(dx, dy) > 5) drag.moved = true;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (state.screen === "world" && !state.replaying) sky.drag(dx, dy);
});
window.addEventListener("pointerup", (event) => {
  if (!drag) return;
  const moved = drag.moved;
  drag = null;
  if (moved || state.screen !== "world") return;
  let best = null;
  let bestD = 70;
  for (const item of [...world.stars, ...world.clouds]) {
    const point = sky.project(item.x, item.y, item.z);
    if (!point || point.behind) continue;
    const dist = Math.hypot(point.x - event.clientX, point.y - event.clientY);
    const limit = item.kind === "star" || item.kind === "map" || item.kind === "team-star" ? 24 : 54;
    if (dist < limit && dist < bestD) {
      best = item;
      bestD = dist;
    }
  }
  onPick(best);
});
window.addEventListener("wheel", (event) => {
  if (event.target.closest("input, #calendar, #card, #join, #meteor, #gate")) return;
  if (state.screen === "world") sky.zoom(event.deltaY > 0 ? 1.08 : 0.92);
}, { passive: true });

logoHit.addEventListener("click", async () => {
  if (state.introRunning || state.finale || state.replaying) return;
  state.finale = true;
  logoHit.hidden = true;
  hud.hidden = true;
  timeline.hidden = true;
  card.hidden = true;
  calendar.hidden = true;
  gate.hidden = true;
  join.hidden = true;
  const swallowed = await sky.blackHole();
  if (!swallowed) { state.finale = false; return; }
  await sky.formLine("صدق الله العظيم", 0.42);
  sky.hideScript();
  finaleB.hidden = true;
  finale.hidden = false;
  await wait(reduced ? 250 : 800);
  finaleB.hidden = false;
  await wait(reduced ? 250 : 1100);
  finale.hidden = true;
  finaleB.hidden = true;
  await sky.shatterLines(["صدق الله العظيم", "جزاك الله خيراً"]);
  state.finale = false;
  await runIntro();
});

let introStarted = 0;
async function runIntro() {
  const token = ++state.introToken;
  state.introRunning = true;
  state.screen = "boot";
  introStarted = performance.now();
  gate.hidden = true;
  join.hidden = true;
  hud.hidden = true;
  timeline.hidden = true;
  labels.hidden = true;
  logoHit.hidden = true;
  logo.style.opacity = "0";
  sky.prepareIntro();
  const skyOk = await sky.revealSky();
  if (!skyOk || token !== state.introToken) return;
  logo.style.opacity = "1";
  await wait(reduced ? 180 : 800);
  if (token !== state.introToken) return;
  const settled = sky.showStarLogo();
  logo.style.opacity = "0";
  await settled;
  if (token !== state.introToken) return;
  state.introRunning = false;
  state.screen = "gate";
  gate.hidden = false;
  logoHit.hidden = false;
}
function skipIntro() {
  if (!state.introRunning || performance.now() - introStarted < 1200) return;
  state.introToken += 1;
  state.introRunning = false;
  sky.stop();
  sky.showLogo(1);
  sky.setAtmosphere(0.72, 0);
  state.screen = "gate";
  gate.hidden = false;
  logo.style.opacity = "0";
  logoHit.hidden = false;
}

function frame() {
  paintLabels();
  requestAnimationFrame(frame);
}
frame();
window.addEventListener("resize", () => sky.resize());

logo.addEventListener("load", () => {
  sky.setLogo(logo);
  logo.style.opacity = "0";
  runIntro();
});
logo.src = `${BASE}/assets/logo-transparent.png`;
window.__hifz = { data, state, openOwn, openGalaxy };
