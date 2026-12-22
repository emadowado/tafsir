import fs from "node:fs";
import path from "node:path";

const bad = /kashshaf|kashaf|razi|muqatil|الكشاف|الرازي|مقاتل/i;
const back = /الرجوع للموقع الرئيسي|الموقع الرئيسي|home-link/;
let n = 0;

function fail(msg, file) {
  console.log(msg, file);
  n += 1;
}

(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) {
      if (p.includes("vendor")) continue;
      walk(p);
    } else if (/\.(js|html|json|css)$/.test(f) && (p.includes(`${path.sep}new`) || p.includes(`${path.sep}data`) || p.endsWith(`${path.sep}index.html`) || p.endsWith(`${path.sep}404.html`) || p.includes(`${path.sep}assets${path.sep}new`))) {
      const t = fs.readFileSync(p, "utf8");
      if (!p.endsWith("quran.min.json") && bad.test(t)) fail("FORBIDDEN in", p);
      if (/\.(html|css|js)$/.test(f) && back.test(t) && !p.includes(`${path.sep}hifz${path.sep}`) && !p.includes(`${path.sep}classic${path.sep}`) && !p.includes(`${path.sep}mushaf-v1${path.sep}`)) fail("BACK LINK in", p);
    }
  }
})("dist");

const root = fs.readFileSync("dist/index.html", "utf8");
if (!root.includes("أدوات الفهم")) fail("ROOT is not the new site", "dist/index.html");
if (root.includes("/tafsir/new/")) fail("ROOT still points at /new/", "dist/index.html");
if (!root.includes('href="/tafsir/assets/new.css"') || !root.includes('src="/tafsir/assets/new.js"')) fail("ROOT asset paths", "dist/index.html");

const redirect = fs.readFileSync("dist/new/index.html", "utf8");
if (!redirect.includes('http-equiv="refresh"') || !redirect.includes('url=../')) fail("NEW redirect meta", "dist/new/index.html");
if (!redirect.includes("window.location.replace('../' + location.hash)")) fail("NEW redirect script", "dist/new/index.html");
if (redirect.includes("أدوات الفهم")) fail("NEW still serves the app", "dist/new/index.html");

process.exit(n ? 1 : 0);
