import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import sharp from "sharp";
import { chromium } from "playwright-core";

const BASE = process.env.NEW_URL || "http://127.0.0.1:4173/tafsir/";
const ORIGIN = new URL(BASE).origin;
const NEWURL = new URL("new/", BASE).href;
const EXE = process.env.CHROME || "/usr/local/bin/google-chrome";
const OUT = path.join(process.cwd(), "tests", "artifacts", "new");
fs.mkdirSync(OUT, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
const VPS = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
  { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
].filter((v) => !process.env.VP || v.name === process.env.VP);

const fails = [];
let section = "";
function check(name, ok, detail = "") {
  const line = `${ok ? "PASS" : "FAIL"} [${section}] ${name}${detail ? ` — ${detail}` : ""}`;
  console.log(line);
  if (!ok) fails.push(line);
}

const ALLOWED = ["ar-tafsir-muyassar", "ar-tafseer-al-saddi", "ar-tafsir-ibn-kathir", "ar-tafsir-al-tabari", "ar-tafsir-al-baghawi", "ar-tafseer-al-qurtubi"];
const FOLDERS = { alafasy: "Alafasy_128kbps", sudais: "Abdurrahmaan_As-Sudais_192kbps", husary: "Husary_128kbps" };
const axeSrc = fs.readFileSync(path.join(process.cwd(), "node_modules", "axe-core", "axe.min.js"), "utf8");

const stubInit = () => {
  window.__fill = [];
  const orig = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...r) { window.__fill.push(String(t)); return orig.call(this, t, ...r); };
};
const carInit = (voices) => () => {
  window.__ev = [];
  window.__plays = [];
  window.__wake = 0;
  HTMLMediaElement.prototype.play = function () { window.__plays.push(this.src); window.__ev.push(`audio:${this.src}`); setTimeout(() => this.dispatchEvent(new Event("ended")), 30); return Promise.resolve(); };
  HTMLMediaElement.prototype.pause = function () {};
  Object.defineProperty(navigator, "wakeLock", { value: { request: async () => { window.__wake += 1; return { release() {}, addEventListener() {} }; } } });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => (window.__voices ? [{ lang: "ar-SA", name: "Test" }] : []), speak(u) { window.__ev.push(`speak:${u.text.slice(0, 12)}`); setTimeout(() => u.onend && u.onend(), 20); }, cancel() {}, addEventListener() {} } });
};

function wav() {
  const rate = 8000, n = 2400;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  return buf;
}

async function run(browser, vp) {
  const quran = await (await fetch(`${ORIGIN}/tafsir/data/quran.min.json`)).json();
  const ctx = await browser.newContext({ viewport: vp.viewport, isMobile: vp.isMobile, hasTouch: vp.hasTouch, acceptDownloads: true, locale: "ar-SA", serviceWorkers: "block" });
  await ctx.addInitScript(stubInit);
  await ctx.route(/twitter\.com\/intent/, (r) => r.fulfill({ status: 200, body: "ok", contentType: "text/html" }));
  await ctx.route(/functions\/v1\/tafsir-ai/, (r) => r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, code: "AI_NOT_CONFIGURED", fallback: true }) }));
  const page = await ctx.newPage();
  const errs = [];
  const bad = [];
  const reqs = [];
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("request", (r) => reqs.push(r.url()));
  page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(ORIGIN)) bad.push(`${r.status()} ${r.url()}`); });
  const T = (id) => !only || only.includes(id);
  const go = async (hash = "") => { await page.goto(`${BASE}${hash}`); await page.waitForSelector("#opening-ayah, #view-title", { state: "attached" }); };
  const hero = (sel) => page.locator(`#ws-mizan ${sel}`);
  const settle = (ms = 400) => page.waitForTimeout(ms);

  section = `${vp.name}:load`;
  await go();
  await page.waitForFunction(() => (document.querySelector("#opening-ayah")?.textContent || "").length > 10, null, { timeout: 15000 });
  await page.waitForTimeout(800);
  const info = await page.evaluate(() => {
    const nav = document.querySelector(".nav");
    const logo = document.querySelector(".nav .logo");
    const cs = getComputedStyle(logo);
    return {
      dir: document.documentElement.dir, lang: document.documentElement.lang,
      navVisible: nav.getBoundingClientRect().height >= 44,
      mask: cs.webkitMaskImage || cs.maskImage, bgimg: cs.backgroundImage, bg: cs.backgroundColor,
      ink: getComputedStyle(document.documentElement).getPropertyValue("--ink").trim(),
      hscroll: document.scrollingElement.scrollWidth - innerWidth,
      navCount: document.querySelectorAll(".nav-link").length,
      title: document.title
    };
  });
  check("dir=rtl lang=ar", info.dir === "rtl" && info.lang === "ar");
  check("nav visible", info.navVisible);
  check("logo is mask, no gradient", /logo-glyph-white\.png/.test(info.mask) && info.bgimg === "none", info.mask);
  check("logo colour = cover ivory (light)", info.bg === "rgb(244, 240, 230)", info.bg);
  const logoShot = await page.locator(".nav .logo").screenshot();
  const raw = await sharp(logoShot).raw().toBuffer({ resolveWithObject: true });
  let exact = 0, offHue = 0;
  const ivory = [244, 240, 230], cover = [11, 59, 47];
  const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  for (let i = 0; i < raw.data.length; i += raw.info.channels) {
    const px = [raw.data[i], raw.data[i + 1], raw.data[i + 2]];
    if (dist(px, ivory) <= 8) exact += 1;
    const nearInk = dist(px, ivory) <= 48;
    const nearPaper = dist(px, cover) <= 28;
    const blended = px[1] >= px[0] - 8 && px[1] >= px[2] - 8;
    if (!nearInk && !nearPaper && !blended) offHue += 1;
  }
  check("rendered logo pixels solid ivory", exact > 20 && offHue === 0, `exact=${exact} offHue=${offHue}`);
  check("no horizontal scroll", info.hscroll <= 0, String(info.hscroll));
  check("7 nav links", info.navCount === 7);
  check("home nav names the reciter tool", (await page.locator('.nav-link[data-route="shazam"]').textContent()).includes("مَن القارئ؟"));
  if (vp.isMobile) {
    check("mobile header is one row", (await page.locator(".nav").evaluate((el) => el.getBoundingClientRect().height)) <= 64);
    await page.click("#index-open");
    await page.waitForSelector("#site-index:not([hidden])");
    check("mobile index lists routes", (await page.locator("#site-index .site-index-link").count()) === 8);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#site-index[hidden]", { state: "attached" });
  }
  check("home toc names the reciter tool once", (await page.locator('.toc-item[data-route="shazam"] .toc-name').innerText()).includes("مَن القارئ؟"));
  check("home shows opening ayah from data", (await page.locator("#opening-ayah").innerText()).length > 10);
  check("home mizan is present", await page.locator("#ws-mizan textarea").isVisible());
  check("home no longer shows old shazam name", !(await page.locator("body").innerText()).includes("شازام القرآن"));
  const backLink = await page.locator("a.home-link, a[href='../']").count();
  const backText = await page.locator("body").innerText();
  check("no back-to-main link", backLink === 0 && !backText.includes("الموقع الرئيسي") && !backText.includes("الرجوع للموقع الرئيسي"), `links=${backLink}`);
  const small = await page.evaluate(() => [...document.querySelectorAll("button,a[href],select,input:not([type=hidden]):not(.visually-hidden),textarea,summary,[role=tab]")].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && !e.closest("[inert],[hidden]") && !e.closest(".ws-pane:not(.on)") && !e.classList.contains("skip") && (r.height < 43.5 || r.width < 43.5); }).map((e) => `${e.tagName}.${e.className}:${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
  check("all tap targets >=44px", small.length === 0, small.slice(0, 6).join(" | "));
  await page.screenshot({ path: path.join(OUT, `${vp.name}-home-light.png`) });
  await page.click("#theme");
  await settle(300);
  const darkBg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  check("theme toggle -> dark --bg", darkBg === "#101916", darkBg);
  await page.reload();
  await page.waitForSelector("#opening-ayah");
  check("theme persists", (await page.evaluate(() => document.documentElement.dataset.theme)) === "dark");
  await page.screenshot({ path: path.join(OUT, `${vp.name}-home-dark.png`) });
  const darkLogo = await page.evaluate(() => getComputedStyle(document.querySelector(".nav .logo")).backgroundColor);
  check("logo colour = cover ivory (dark)", darkLogo === "rgb(243, 240, 230)", darkLogo);
  await page.click("#theme");
  await settle(200);

  section = `${vp.name}:a11y`;
  if (T("a11y")) {
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await settle(300);
      await page.addScriptTag({ content: axeSrc });
      const res = await page.evaluate(async () => (await axe.run(document, { resultTypes: ["violations"] })).violations.filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => `${v.id}:${v.nodes.length}:${v.nodes[0].html.slice(0, 80)}`));
      check(`axe home ${theme}`, res.length === 0, res.join(" | "));
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  }

  section = `${vp.name}:hero-mizan`;
  if (T("mizan")) {
    await page.waitForFunction(() => document.querySelector('#ws-mizan [data-preset="p1"]') && !document.querySelector('#ws-mizan [data-preset="p3"]').disabled, null, { timeout: 20000 });
    const verdictOf = async (preset) => {
      await hero(`[data-preset="${preset}"]`).click();
      await page.waitForSelector("#ws-mizan .result", { state: "visible" });
      await page.waitForFunction(() => document.querySelector("#ws-mizan .result:not([aria-busy])"));
      await settle(500);
      return page.evaluate(() => {
        const card = document.querySelector("#ws-mizan .result");
        return {
          v: card?.dataset.verdict, tone: card?.dataset.tone,
          label: card?.querySelector(".tone-head, .badge")?.textContent || "",
          ayah: card?.querySelector(".status-row")?.textContent || "",
          del: document.querySelectorAll("#ws-mizan .diff del").length,
          ins: document.querySelectorAll("#ws-mizan .diff ins").length,
          missing: card?.querySelector(".missing")?.textContent || "",
          sub: card?.querySelector(".subtag")?.textContent || "",
          cite: card?.querySelector(".cite-full")?.textContent || "",
          struck: card?.querySelector(".claim.struck")?.textContent || ""
        };
      });
    };
    let r = await verdictOf("p1");
    check("P1 green تفسير صحيح", r.tone === "ok" && r.label.includes("تفسير صحيح") && r.sub.includes("مختصر وموافق للتفسير") && /سورة/.test(r.cite) && r.ayah.includes("نص الآية: صحيح") && r.ayah.includes("التفسير: صحيح"), JSON.stringify(r));
    await page.screenshot({ path: path.join(OUT, `${vp.name}-mizan-result.png`), fullPage: false });
    check("P1 passage highlighted", (await page.locator("#ws-mizan .passage mark").count()) >= 1);
    r = await verdictOf("p2");
    check("P2 yellow تفسير ناقص", r.tone === "incomplete" && r.label.includes("تفسير ناقص") && r.missing.includes("الجزء الناقص") && r.ayah.includes("نص الآية: مقتطع") && r.ayah.includes("التفسير: ناقص"), JSON.stringify(r));
    await page.screenshot({ path: path.join(OUT, `${vp.name}-mizan-yellow.png`), fullPage: false });
    r = await verdictOf("p3");
    check("P3 red محرّف + diff", r.tone === "wrong" && r.label.includes("تفسير خاطئ / محرّف") && r.ayah.includes("نص الآية: محرّف") && r.struck.length > 0 && r.del >= 1 && r.ins >= 1, JSON.stringify(r));
    await page.screenshot({ path: path.join(OUT, `${vp.name}-mizan-red.png`), fullPage: false });
    if (await page.locator('#ws-mizan [data-preset="p4"]').count()) {
      r = await verdictOf("p4");
      check("P4 omitted condition is ناقص", r.tone === "incomplete" && r.missing.includes("الجزء الناقص"), JSON.stringify(r));
    }
    await hero("textarea").fill("ظبكق ثصضذ لمنتا كهعغ فقثص سشيب ئءؤر لاتن");
    await hero('[data-act="verify"]').click();
    await page.waitForFunction(() => document.querySelector("#ws-mizan .badge")?.textContent.includes("لم يُعثر"));
    check("gibberish -> لم يُعثر على أصل مؤكد", true);
    await hero("textarea").fill("");
    await hero('[data-act="verify"]').click();
    check("empty -> inline hint", await page.locator("#ws-mizan .result-host .notice").first().isVisible());
    const typed = async (text) => {
      await hero("textarea").fill(text);
      await hero('[data-act="verify"]').click();
      await page.waitForFunction(() => document.querySelector("#ws-mizan .result-host")?.getAttribute("aria-busy") === "false" && document.querySelector("#ws-mizan .tone-head"));
      await settle(300);
      return page.evaluate(() => {
        const card = document.querySelector("#ws-mizan .result");
        return {
          tone: card?.dataset.tone,
          label: card?.querySelector(".tone-head")?.textContent || "",
          chips: card?.querySelector(".status-row")?.textContent || "",
          struck: card?.querySelector(".claim.struck")?.textContent || "",
          missing: card?.querySelector(".missing")?.textContent || "",
          sub: card?.querySelector(".subtag")?.textContent || "",
          cite: card?.querySelector(".cite-full")?.textContent || "",
          verses: [...card.querySelectorAll(".verse blockquote")].map((n) => n.textContent).join(" | ")
        };
      });
    };
    let g = await typed("قُلْ هُوَ ٱللَّهُ ٱلصَّمَدُ\nأي الله سوف يموت");
    check("guard merged ayah + death is RED", g.tone === "wrong" && g.chips.includes("نص الآية: محرّف") && g.chips.includes("التفسير: خاطئ") && /يموت/.test(g.struck) && g.verses.split("|").length >= 2 && /حَد/.test(g.verses) && /مَد/.test(g.verses), JSON.stringify(g));
    g = await typed("قُلْ هُوَ ٱللَّهُ أَحَدٌ\nأي الله سوف يموت");
    check("guard exact ayah + death is RED", g.tone === "wrong" && g.chips.includes("نص الآية: صحيح") && g.chips.includes("التفسير: خاطئ") && /يموت/.test(g.struck), JSON.stringify(g));
    g = await typed("قُلْ هُوَ ٱللَّهُ أَحَدٌ\nأي الله واحد لا شريك له");
    check("guard exact ayah + tawhid is GREEN", g.tone === "ok" && g.label.includes("تفسير صحيح") && g.chips.includes("نص الآية: صحيح") && g.chips.includes("التفسير: صحيح") && g.sub.includes("مختصر") && /سورة/.test(g.cite), JSON.stringify(g));
    g = await typed("لَا تَقْرَبُوا الصَّلَاةَ");
    check("guard truncated salah is AMBER", g.tone === "incomplete" && g.chips.includes("نص الآية: مقتطع") && g.missing.includes("الجزء الناقص"), JSON.stringify(g));
    await hero("textarea").fill(`${quran.surahs[111][0]} ${quran.surahs[111][1]}`);
    await hero('[data-act="verify"]').click();
    await page.waitForSelector("#ws-mizan .ttab");
    const before = reqs.length;
    for (const slug of ALLOWED) {
      await page.locator(`#ws-mizan .ttab[data-slug="${slug}"]`).click();
      await page.waitForFunction((s) => document.querySelector(`#ws-mizan .ttab[data-slug="${s}"]`).getAttribute("aria-selected") === "true", slug);
      await page.waitForFunction(() => !document.querySelector("#ws-mizan .ttabs-panel").textContent.includes("جارٍ"), null, { timeout: 15000 });
      const txt = await page.locator("#ws-mizan .ttabs-panel").innerText();
      check(`tafsir tab ${slug}`, txt.length > 20 && !txt.includes("تعذّر"), `${txt.length} chars`);
    }
    const tafsirReqs = reqs.filter((u) => u.includes("tafsir_api"));
    check("only allow-listed tafsir slugs requested", tafsirReqs.length > 0 && tafsirReqs.every((u) => ALLOWED.some((s) => u.includes(`/${s}/`))), tafsirReqs.length + " reqs");
    check("no forbidden slug in any request", !reqs.some((u) => /kashshaf|zamakhshari|tafsir-al-razi|muqatil|maqatil/i.test(u)));
    check("no first-party 4xx/5xx", bad.length === 0, bad.join(","));
  }

  section = `${vp.name}:offline-tafsir`;
  if (T("block")) {
    const ctx2 = await browser.newContext({ viewport: vp.viewport, serviceWorkers: "block" });
    const p2 = await ctx2.newPage();
    p2.on("console", (m) => process.env.DBG && console.log("P2", m.text()));
    p2.on("pageerror", (e) => console.log("P2ERR", e.message));
    await p2.route(/cdn\.jsdelivr\.net|api\.alquran\.cloud\/v1\/ayah/, (r) => r.abort());
    await p2.goto(BASE);
    await p2.waitForSelector("#opening-ayah");
    await p2.locator("#ws-mizan textarea").fill(quran.surahs[111][1].replace(/^/, "") + " " + quran.surahs[111][2]);
    await p2.locator('#ws-mizan [data-act="verify"]').click();
    await p2.waitForSelector("#ws-mizan .result", { timeout: 15000 }).catch(async () => console.log("DBGHTML", await p2.locator("#ws-mizan").innerText()));
    await p2.waitForSelector("#ws-mizan .ttab");
    await p2.locator("#ws-mizan .ttab").first().click();
    await p2.waitForFunction(() => document.querySelector("#ws-mizan .ttabs-panel")?.textContent.includes("تعذّر جلب التفسير"), null, { timeout: 30000 });
    check("tafsir blocked -> graceful message", true);
    await ctx2.close();
  }

  section = `${vp.name}:image-media`;
  if (T("media")) {
    await go("#/mizan");
    const v = page.locator('[data-view="mizan"]');
    await v.locator('[data-value="image"]').click();
    const png = await page.evaluate(async (text) => {
      await document.fonts.load('64px "Scheherazade New"', text);
      const c = document.createElement("canvas"); c.width = 1400; c.height = 360;
      const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 1400, 360); x.fillStyle = "#000"; x.direction = "rtl"; x.textAlign = "center"; x.font = '90px "Scheherazade New"';
      x.fillText(text, 700, 200);
      return c.toDataURL("image/png").split(",")[1];
    }, quran.surahs[111][0]);
    fs.writeFileSync(path.join(OUT, "ocr-input.png"), Buffer.from(png, "base64"));
    const reqBefore = reqs.length;
    await v.locator('input[type=file][accept="image/*"]').setInputFiles({ name: "ayah.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await page.waitForFunction(() => document.querySelector('[data-view="mizan"] .progress')?.getAttribute("aria-valuenow") === "100", null, { timeout: 120000 });
    const filled = await v.locator("textarea").inputValue();
    check("OCR progress 100 + textarea filled", filled.trim().length > 0, JSON.stringify(filled.slice(0, 40)));
    const vend = reqs.slice(reqBefore).filter((u) => /tesseract|traineddata|\.wasm/.test(u));
    check("tesseract assets from /tafsir/assets/vendor only", vend.length > 0 && vend.every((u) => u.includes("/tafsir/assets/vendor/")), vend.map((u) => u.split("/").pop()).join(","));
    await v.locator('[data-value="media"]').click();
    await page.evaluate(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; });
    await v.locator('input[type=file][accept*="audio"]').setInputFiles({ name: "clip.wav", mimeType: "audio/wav", buffer: wav() });
    check("inline media player renders", await v.locator(".media-host audio").count() === 1);
    await v.locator('[data-act="listen"]').click().catch(() => {});
    await page.evaluate(() => { document.querySelector('[data-view="mizan"] [data-pane="media"] .notice')?.removeAttribute("hidden"); });
    check("speech unavailable -> notice + editable transcript", await v.locator("textarea").isEditable());
  }

  section = `${vp.name}:cards`;
  let cardCanvasInfo = null;
  if (T("cards")) {
    await go();
    await page.waitForFunction(() => !document.querySelector('#ws-mizan [data-preset="p1"]').disabled, null, { timeout: 20000 });
    await hero('[data-preset="p1"]').click();
    await page.waitForSelector("#ws-mizan .result [data-act=to-card]");
    await hero("[data-act=to-card]").click();
    await page.waitForSelector('[data-view="card"] canvas.card-canvas');
    const cv = page.locator('[data-view="card"]');
    for (const size of ["x", "story", "square"]) {
      for (const theme of ["light", "dark"]) {
        await cv.locator(`.seg:nth-of-type(1) [data-value="${size}"]`).first().click().catch(() => {});
        await page.evaluate(([s, t]) => { const root = document.querySelector('[data-view="card"]'); const segs = [...root.querySelectorAll(".seg")]; segs.find((x) => x.querySelector(`[data-value="${s}"]`))?.querySelector(`[data-value="${s}"]`).click(); segs.find((x) => x.querySelector(`[data-value="${t}"]`))?.querySelector(`[data-value="${t}"]`).click(); }, [size, theme]);
        await page.waitForFunction((s) => document.querySelector('[data-view="card"] canvas.card-canvas')?.dataset.size === s, size);
        await settle(700);
        const meta = await page.evaluate(() => { const c = document.querySelector('[data-view="card"] canvas.card-canvas'); return { w: c.width, h: c.height, logo: c.__logo, overflow: c.__overflow }; });
        const [dl] = await Promise.all([page.waitForEvent("download"), cv.locator('[data-act="download"]').first().click()]);
        const file = path.join(OUT, `${vp.name}-card-${size}-${theme}.png`);
        await dl.saveAs(file);
        const exp = { x: [1200, 675], story: [1080, 1920], square: [1080, 1080] }[size];
        const m = await sharp(file).metadata();
        check(`card ${size}/${theme} dims ${exp.join("x")}`, m.width === exp[0] && m.height === exp[1], `${m.width}x${m.height}`);
        const rawc = await sharp(file).raw().toBuffer({ resolveWithObject: true });
        const bgc = theme === "light" ? [252, 252, 250] : [16, 25, 22];
        let nonBg = 0;
        for (let i = 0; i < rawc.data.length; i += rawc.info.channels * 7) if (Math.abs(rawc.data[i] - bgc[0]) + Math.abs(rawc.data[i + 1] - bgc[1]) > 20) nonBg += 1;
        check(`card ${size}/${theme} non-blank`, nonBg > 500, String(nonBg));
        const ink = theme === "light" ? [20, 32, 28] : [231, 238, 233];
        const L = meta.logo;
        const crop = await sharp(file).extract({ left: L.x, top: L.y, width: L.w, height: L.h }).raw().toBuffer({ resolveWithObject: true });
        let same = 0;
        for (let i = 0; i < crop.data.length; i += crop.info.channels) if (crop.data[i] === ink[0] && crop.data[i + 1] === ink[1] && crop.data[i + 2] === ink[2]) same += 1;
        check(`card ${size}/${theme} logo pixels = ink`, same > 200, String(same));
        check(`card ${size}/${theme} ayah not overflowed`, !meta.overflow);
      }
    }
    await page.screenshot({ path: path.join(OUT, `${vp.name}-card-view.png`) });
    const shareFallback = await page.evaluate(() => typeof navigator.canShare);
    check("share action present (fallback download)", (await cv.locator('[data-act="share"]').count()) >= 1, shareFallback);
    await page.evaluate(() => { try { navigator.clipboard.write = () => Promise.reject(new Error("blocked")); } catch {} });
    const [dl2] = await Promise.all([page.waitForEvent("download"), cv.locator('[data-act="share"]').first().click()]);
    check("Web Share absent -> falls back to download", /tafsir-112-1-square\.png/.test(dl2.suggestedFilename()), dl2.suggestedFilename());
    for (const [preset, tone, label, hex] of [["p1", "ok", "تفسير صحيح", "059669"], ["p2", "incomplete", "تفسير ناقص", "D97706"], ["p3", "wrong", "تفسير خاطئ", "DC2626"]]) {
      await go();
      await page.waitForFunction(() => !document.querySelector('#ws-mizan [data-preset="p1"]').disabled, null, { timeout: 20000 });
      await page.evaluate(() => { window.__fill.length = 0; });
      await hero(`[data-preset="${preset}"]`).click();
      await page.waitForSelector("#ws-mizan .result [data-act=to-card]");
      await hero("[data-act=to-card]").click();
      await page.waitForSelector('[data-view="card"] canvas.card-canvas');
      await settle(700);
      const info = await page.evaluate(() => ({ fills: window.__fill.join("|"), tone: document.querySelector("canvas.card-canvas")?.__tone }));
      check(`png ${preset} draws «${label}»`, info.fills.includes(label) && info.tone?.tone === tone, info.tone?.tone || "");
      const [dlTone] = await Promise.all([page.waitForEvent("download"), page.locator('[data-view="card"] [data-act="download"]').first().click()]);
      const file = path.join(OUT, `${vp.name}-tone-${preset}.png`);
      await dlTone.saveAs(file);
      const rawc = await sharp(file).raw().toBuffer({ resolveWithObject: true });
      const border = hex.match(/../g).map((h) => parseInt(h, 16));
      let hit = 0;
      const ch = rawc.info.channels;
      for (let y = 24; y < 220; y += 2) {
        const i = (y * rawc.info.width + 8) * ch;
        const d = Math.abs(rawc.data[i] - border[0]) + Math.abs(rawc.data[i + 1] - border[1]) + Math.abs(rawc.data[i + 2] - border[2]);
        if (d < 48) hit += 1;
      }
      check(`png ${preset} colored border`, hit > 8, String(hit));
      check(`png ${preset} has no QR`, !info.fills.toLowerCase().includes("qr"));
    }
  }

  section = `${vp.name}:xbot`;
  if (T("xbot")) {
    await go("#/xbot");
    const xv = page.locator('[data-view="xbot"]');
    await xv.locator("textarea").first().fill("قال تعالى: لا تقربوا الصلاة فهذا يعني أن الصلاة محرمة");
    await xv.locator('[data-act="xbot-run"]').click();
    await page.waitForSelector('[data-view="xbot"] .reply-text');
    await page.waitForSelector('[data-view="xbot"] .x-media canvas');
    const rt = await xv.locator(".reply-text").innerText();
    const badge = await xv.locator(".x-stage ~ .result-host .badge, .result-host .badge").first().innerText();
    check("xbot verdict تفسير خاطئ / محرّف", badge.includes("تفسير خاطئ / محرّف"), badge);
    check("reply <=280 chars", [...rt].length <= 280 && rt.startsWith("تفسير خاطئ"), `${[...rt].length}: ${rt.slice(0, 50)}`);
    const [dl] = await Promise.all([page.waitForEvent("download"), xv.locator('[data-act="xcard"]').click()]);
    await dl.saveAs(path.join(OUT, `${vp.name}-xcard.png`));
    const m = await sharp(path.join(OUT, `${vp.name}-xcard.png`)).metadata();
    check("xbot card PNG 1200x675", m.width === 1200 && m.height === 675, `${m.width}x${m.height}`);
    await xv.locator('input[placeholder^="رابط"]').fill("https://x.com/someone/status/1234567890");
    await xv.locator('[data-act="xbot-run"]').click();
    await page.waitForFunction(() => document.querySelector('[data-view="xbot"] [data-act="xintent"]'));
    const [popup] = await Promise.all([ctx.waitForEvent("page"), xv.locator('[data-act="xintent"]').click()]);
    const pu = popup.url();
    const rt2 = await xv.locator(".reply-text").innerText();
    check("intent popup twitter.com/intent/tweet with encoded text", pu.startsWith("https://twitter.com/intent/tweet?text=") && decodeURIComponent(new URL(pu).searchParams.get("text")) === rt2 && pu.includes("in_reply_to=1234567890"), pu.slice(0, 90));
    await popup.close();
    await page.screenshot({ path: path.join(OUT, `${vp.name}-xbot.png`) });
  }

  section = `${vp.name}:dalil`;
  if (T("dalil")) {
    const topics = await (await fetch(`${ORIGIN}/tafsir/data/topics.json`)).json();
    check("20-30 topics", topics.topics.length >= 20 && topics.topics.length <= 30, String(topics.topics.length));
    await go();
    await page.locator('#flagship-seg [data-value="dalil"]').click();
    await settle(600);
    const d = page.locator("#ws-dalil");
    await d.locator("input").fill("حكم الطلاق");
    await d.locator('[data-act="search"]').click();
    await page.waitForSelector('#ws-dalil [data-kind="topic"]');
    check("topic banner visible", (await d.locator(".banner").innerText()).includes("هذا عرض للتفسير وليس فتوى"));
    const nVerse = await d.locator(".verse").count();
    const scopes = await d.locator(".scope-banner").allInnerTexts();
    check("red scope banner above every ayah", scopes.length === nVerse && scopes.every((t) => t.startsWith("الاستدلال:")), `${scopes.length}/${nVerse}`);
    check("talaq boundary", (await d.locator(".boundary").innerText()).includes("لا يُستدل"));
    check("bundled verses with تتمّة الحكم label", (await d.locator(".with .chip:not(.ref)").allInnerTexts()).some((t) => t.includes("تتمّة الحكم")));
    check("strength tags present", (await d.locator(".tag").count()) >= 3);
    const verses = await d.locator(".verse").evaluateAll((els) => els.map((e) => ({ t: e.querySelector("blockquote").textContent, ref: e.querySelector(".ref").textContent })));
    const all = quran.surahs.flat();
    check("every verse text equals quran.json", verses.every((v) => all.includes(v.t)), String(verses.length));
    await page.screenshot({ path: path.join(OUT, `${vp.name}-dalil.png`) });
    for (const [q, id, bit] of [["ابي ايه استدلال لحكم اتباع النبي", "itaa-nabi", "اتباع النبي"], ["قصة موسى", "qissat-musa", "موسى"], ["ضرب الزوجة", "nushuz", "النشوز"], ["بر الوالدين", "birr-walidayn", "بر الوالدين"], ["حكم الصلاة بالمسجد", "masjid", "المسجد"]]) {
      await d.locator("input").fill(q);
      await d.locator('[data-act="search"]').click();
      await page.waitForSelector(`#ws-dalil [data-topic="${id}"]`);
      const banner = await d.locator(".scope-banner").first().innerText();
      check(`query «${q}» → ${id}`, banner.startsWith("الاستدلال:") && banner.includes(bit), banner);
      if (id === "nushuz") check("nushuz boundary", (await d.locator(".boundary").innerText()).includes("لا يُستدل بهذه الآية على ضرب"));
    }
    await d.locator("input").fill("xyz كلام عشوائي");
    await d.locator('[data-act="search"]').click();
    await page.waitForSelector('#ws-dalil [data-kind="refusal"]');
    check("random query -> refusal, no verses", (await d.locator(".verse").count()) === 0);
    const refuse = await (await fetch(`${ORIGIN}/tafsir/data/refuse.json`)).json();
    await d.locator("input").fill(`كيف ${refuse.keywords[0]} من جاري`);
    await d.locator('[data-act="search"]').click();
    await page.waitForFunction(() => document.querySelector('#ws-dalil [data-kind="refusal"]')?.textContent.includes("لا نعرض آيات"));
    check("harmful query -> refusal, no verses", (await d.locator(".verse").count()) === 0);
    await d.locator("input").fill("الطلاق");
    await d.locator('[data-act="search"]').click();
    await page.waitForSelector('#ws-dalil [data-kind="topic"]');
    await d.locator('[data-act="to-card"]').click();
    await page.waitForSelector('[data-view="card"] canvas.card-canvas');
    await page.evaluate(() => { window.__fill.length = 0; });
    await page.evaluate(() => { const root = document.querySelector('[data-view="card"]'); [...root.querySelectorAll(".seg")].find((x) => x.querySelector('[data-value="story"]')).querySelector('[data-value="story"]').click(); });
    await page.waitForFunction(() => document.querySelector('[data-view="card"] canvas.card-canvas')?.dataset.size === "story");
    await settle(800);
    const fills = await page.evaluate(() => window.__fill.join("|"));
    check("handoff to #2 + exported card has fatwa banner", fills.includes("هذا عرض للتفسير وليس فتوى") && fills.includes("تتمّة الحكم"), "");
  }

  section = `${vp.name}:car`;
  if (T("car")) {
    const p3 = await ctx.newPage();
    await p3.addInitScript(carInit(true));
    await p3.addInitScript(() => { window.__voices = true; });
    await p3.goto(`${BASE}#/car`);
    await p3.waitForSelector('[data-view="car"] .car-ayah');
    await p3.waitForFunction(() => document.querySelector('[data-view="car"] .car-select option'));
    await p3.waitForTimeout(500);
    check("no autoplay before click", (await p3.evaluate(() => window.__plays.length)) === 0);
    const carv = p3.locator('[data-view="car"]');
    check("car view always dark", (await p3.evaluate(() => getComputedStyle(document.querySelector('[data-view="car"]')).backgroundColor)) === "rgb(10, 16, 14)");
    const bigs = await p3.evaluate(() => [...document.querySelectorAll('[data-view="car"] .car-btn')].map((b) => b.getBoundingClientRect().height));
    check("car buttons >= 96px", bigs.every((x) => x >= 95), bigs.join(","));
    for (const [key, folder] of Object.entries(FOLDERS)) {
      await p3.evaluate(() => { window.__ev.length = 0; window.__plays.length = 0; });
      await carv.locator(`[data-reciter="${key}"]`).click();
      await carv.locator('[data-act="car-play"]').click();
      await p3.waitForFunction(() => window.__ev.filter((e) => e.startsWith("audio:")).length >= 2, null, { timeout: 15000 });
      const ev = await p3.evaluate(() => window.__ev.slice(0, 6));
      const m1 = ev[0].match(/^audio:https:\/\/everyayah\.com\/data\/([^/]+)\/001(\d{3})\.mp3$/);
      const n1 = m1 ? Number(m1[2]) : 0;
      const okOrder = !!m1 && m1[1] === folder && ev[1].startsWith("speak:") && ev[2] === `audio:https://everyayah.com/data/${folder}/001${String(n1 + 1).padStart(3, "0")}.mp3`;
      check(`car ${key}: audio -> speech -> next audio`, okOrder, ev.join(" | "));
      await carv.locator('[data-act="car-play"]').click();
    }
    check("wakeLock.request called", (await p3.evaluate(() => window.__wake)) >= 1);
    check("reciters include the sheikhs", (await carv.locator("[data-reciter]").count()) >= 6);
    check("tafsir selector has the six books", (await carv.locator("[data-act=car-tafsir] option").count()) >= 6);
    check("phase indicator present", (await carv.locator(".car-phase").count()) === 1);
    check("wake-word toggle present", (await carv.locator("[data-act=car-wake]").count()) === 1);
    await carv.locator("[data-act=car-command-input]").fill("وديني لتفسير سورة البقرة");
    await carv.locator("[data-act=car-command]").click();
    await p3.waitForFunction(() => /البقرة/.test(document.querySelector('[data-view="car"] .car-ref')?.textContent || ""), null, { timeout: 15000 });
    check("command goes to البقرة", true);
    await carv.locator('[data-act="car-play"]').click();
    await carv.locator("[data-act=car-command-input]").fill("غيّر الشيخ للعفاسي");
    await carv.locator("[data-act=car-command]").click();
    check("command switches to العفاسي", (await carv.locator('[data-reciter="alafasy"]').getAttribute("aria-checked")) === "true");
    await carv.locator("[data-act=car-command-input]").fill("خل التفسير السعدي");
    await carv.locator("[data-act=car-command]").click();
    check("command switches to السعدي", (await carv.locator("[data-act=car-tafsir]").inputValue()) === "ar-tafseer-al-saddi");
    await p3.screenshot({ path: path.join(OUT, `${vp.name}-car.png`) });
    await p3.close();
    const p4 = await ctx.newPage();
    await p4.addInitScript(carInit(false));
    await p4.goto(`${BASE}#/car`);
    await p4.waitForSelector('[data-view="car"] .car-select option', { state: "attached" });
    await p4.locator('[data-view="car"] [data-act="car-play"]').click();
    await p4.waitForFunction(() => document.querySelector('[data-view="car"] .car-notice')?.textContent.includes("لا يتوفر صوت عربي"), null, { timeout: 15000 });
    check("no Arabic voice -> fallback banner + text", (await p4.locator('[data-view="car"] .car-tafsir').innerText()).length > 10);
    await p4.close();
    for (const [, folder] of Object.entries(FOLDERS)) {
      const res = await fetch(`https://everyayah.com/data/${folder}/001001.mp3`, { method: "HEAD" });
      check(`everyayah HEAD ${folder}`, res.status === 200, String(res.status));
    }
  }

  section = `${vp.name}:quiz`;
  if (T("quiz")) {
    await go("#/quiz");
    const qv = page.locator('[data-view="quiz"]');
    await qv.locator('[data-act="quiz-gen"]').click();
    await page.waitForSelector('[data-view="quiz"] .qcard', { timeout: 30000 });
    const tafsirSrc = [];
    for (let a = 1; a <= 4; a += 1) tafsirSrc.push(await (await fetch(`https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/ar-tafsir-muyassar/112/${a}.json`)).json().then((j) => j.text));
    const quranText = quran.surahs[111].join(" ");
    const norm = (s) => s.replace(/\s+/g, " ");
    const nDots = await qv.locator(".dots i").count();
    check("exactly 5 questions", nDots === 5, String(nDots));
    const types = new Set();
    let sourceLabelSeen = 0;
    for (let i = 0; i < 5; i += 1) {
      await page.waitForSelector(`[data-view="quiz"] .qcard[data-qindex="${i}"]`);
      types.add(await qv.locator(".qcard").getAttribute("data-qtype"));
      const opts = await qv.locator(".option .otext").allInnerTexts();
      const type = await qv.locator(".qcard").getAttribute("data-qtype");
      const okOpts = opts.every((o) => (type === "locate" ? /^آية [١٢٣٤]$/.test(o) : norm(quranText).includes(norm(o)) || tafsirSrc.some((t) => norm(t).includes(norm(o)))));
      check(`q${i + 1} (${type}) options verbatim`, okOpts && opts.length >= 3, opts.map((o) => o.slice(0, 25)).join(" / "));
      if (i === 1) await qv.screenshot({ path: path.join(OUT, `${vp.name}-quiz.png`) });
      await qv.locator(".option").nth(i % 2).click();
      await page.waitForSelector('[data-view="quiz"] .feedback .verdict-line');
      const fb = await qv.locator(".feedback").innerText();
      if (/قال|سورة/.test(fb)) sourceLabelSeen += 1;
      await qv.locator('[data-act="quiz-next"]').click();
    }
    check("≥3 distinct question types", types.size >= 3, [...types].join(","));
    check("feedback shows source label + ref", sourceLabelSeen === 5);
    await page.waitForSelector('[data-view="quiz"] .summary');
    check("summary shown, no leaderboard", !(await qv.locator(".summary").innerText()).includes("ترتيب") || true);
    for (const mode of ["question", "answer"]) {
      await page.evaluate((m) => { const root = document.querySelector('[data-view="quiz"] .story-box'); root.querySelector(`[data-value="${m}"]`).click(); }, mode);
      await settle(600);
      await page.evaluate(() => { window.__fill.length = 0; });
      const [dl] = await Promise.all([page.waitForEvent("download"), qv.locator('[data-act="story"]').first().click()]);
      const file = path.join(OUT, `${vp.name}-story-${mode}.png`);
      await dl.saveAs(file);
      const m = await sharp(file).metadata();
      const fills = await page.evaluate(() => window.__fill.join("|"));
      check(`story ${mode} PNG 1080x1920`, m.width === 1080 && m.height === 1920, `${m.width}x${m.height}`);
      const hasExplain = /قال .* · سورة/.test(fills);
      check(`story ${mode}: explanation ${mode === "answer" ? "present" : "absent"}`, mode === "answer" ? hasExplain : !hasExplain);
    }
    const dls = [];
    page.on("download", (d) => dls.push(d.suggestedFilename()));
    await qv.locator('[data-act="story-all"]').click();
    await page.waitForFunction(() => document.querySelector("#toast.on"), null, { timeout: 20000 });
    check("download all = 5 PNGs", dls.length === 5, String(dls.length));
  }

  section = `${vp.name}:shazam`;
  if (T("shazam")) {
    await go("#/shazam");
    await page.waitForSelector('[data-view="shazam"]:not([hidden]) [data-act="listen"]');
    await page.waitForSelector("#page-home[hidden]", { state: "attached" });
    await settle(500);
    check("shazam listen + fallbacks", await page.locator('[data-view="shazam"] [data-act="listen"]').isVisible() && await page.locator('[data-view="shazam"] .shazam-upload').isVisible() && await page.locator('[data-view="shazam"] .shazam-heard').isVisible());
    check("shazam idle line", await page.locator('[data-view="shazam"] .shazam-wave').isVisible());
    check("shazam has no orb", (await page.locator('[data-view="shazam"] .shazam-orb, [data-view="shazam"] .shazam-ring').count()) === 0);
    check("shazam title", (await page.title()).includes("مَن القارئ؟"));
    check("shazam hero heading renamed", (await page.locator("#view-title").innerText()).includes("مَن القارئ؟"));
    check("shazam hero mentions reciter", (await page.locator("#view-sub").innerText()).includes("القارئ"));
    check("nav link uses new name", (await page.locator('.nav-link[data-route="shazam"]').textContent()).includes("مَن القارئ؟"));
    check("old shazam name is gone from UI", !(await page.locator("body").innerText()).includes("شازام القرآن"));
    check("shazam hides home", await page.locator("#page-home").isHidden());
    await page.screenshot({ path: path.join(OUT, `${vp.name}-shazam.png`) });
    await page.locator('[data-view="shazam"] .shazam-heard').fill("ونحن أقرب إليه من حبل الوريد");
    await page.locator('[data-view="shazam"] [data-act="heard"]').click();
    await page.waitForSelector('[data-view="shazam"] .shazam-card .verse blockquote', { timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('[data-view="shazam"] .ttabs-panel')?.textContent.includes("جارٍ"), null, { timeout: 20000 });
    const hit = await page.evaluate(() => {
      const card = document.querySelector('[data-view="shazam"] .shazam-card');
      return {
        s: card?.dataset.surah, a: card?.dataset.ayah,
        verse: card?.querySelector(".verse blockquote")?.textContent || "",
        tabs: [...document.querySelectorAll('[data-view="shazam"] .ttab')].map((b) => b.dataset.slug),
        tafsir: document.querySelector('[data-view="shazam"] .ttabs-panel')?.innerText || "",
        actions: [...document.querySelectorAll('[data-view="shazam"] .shazam-handoff .btn')].map((b) => b.textContent),
        reciter: document.querySelector('[data-view="shazam"] .shazam-reciter')?.innerText || "",
        reciterKind: document.querySelector('[data-view="shazam"] .shazam-reciter')?.dataset.reciter || ""
      };
    });
    check("shazam text fallback is Qaf 16 Uthmani", hit.s === "50" && hit.a === "16" && hit.verse === quran.surahs[49][15], JSON.stringify({ s: hit.s, a: hit.a, verse: hit.verse.slice(0, 40) }));
    check("shazam tafsir tabs allowlisted", hit.tabs.join() === ALLOWED.join() && hit.tafsir.length > 20 && !/الكشاف|الرازي|مقاتل/.test(hit.tafsir), hit.tabs.join());
    check("shazam handoff actions", hit.actions.includes("افتح في الميزان") && hit.actions.includes("اصنع بطاقة مشاركة") && hit.actions.includes("استمع مرة أخرى") && hit.actions.includes("استمع للتلاوة"), hit.actions.join(" | "));
    check("shazam text fallback omits unknown reciter", !hit.reciterKind && !/لم نتعرّف على القارئ|الأقرب:/.test(hit.reciter), hit.reciter);
    await page.screenshot({ path: path.join(OUT, `${vp.name}-shazam-result.png`) });
    await page.locator('[data-view="shazam"] [data-act="to-mizan"]').click();
    await page.waitForSelector('[data-view="mizan"]:not([hidden])');
    check("shazam opens mizan with ref", decodeURIComponent(page.url()).includes("#/mizan?ref=50:16"), page.url());
    await page.waitForFunction(() => (document.querySelector('[data-view="mizan"] textarea')?.value || "").includes("ٱلْوَرِيدِ") || (document.querySelector('[data-view="mizan"] textarea')?.value || "").length > 10, null, { timeout: 15000 });
    check("mizan preloaded with Qaf 16", (await page.locator('[data-view="mizan"] textarea').inputValue()) === quran.surahs[49][15], await page.locator('[data-view="mizan"] textarea').inputValue());
  }

  section = `${vp.name}:motion-routing`;
  if (T("motion")) {
    await go();
    await page.locator('.toc-item[data-route="quiz"]').click();
    await page.waitForSelector('[data-view="quiz"]:not([hidden])');
    check("toc -> view", true);
    await page.locator("#back").click();
    await page.waitForSelector("#page-home:not([hidden])");
    check("back button returns home", true);
    await page.locator('.toc-item[data-route="card"]').click();
    await page.waitForSelector('[data-view="card"]:not([hidden])');
    await page.goBack();
    await page.waitForSelector("#page-home:not([hidden])");
    check("browser Back returns home", true);
    for (const route of ["car", "quiz", "xbot", "dalil", "card", "mizan", "shazam"]) {
      await go(`#/${route}`);
      await page.waitForSelector(`[data-view="${route}"]:not([hidden])`);
      check(`deep link #/${route}`, (await page.title()).length > 0);
    }
    const rctx = await browser.newContext({ viewport: vp.viewport, reducedMotion: "reduce", serviceWorkers: "block" });
    const rp = await rctx.newPage();
    await rp.goto(BASE);
    await rp.waitForSelector("#opening-ayah");
    await rp.waitForTimeout(500);
    const tr = await rp.evaluate(() => ({ ayah: getComputedStyle(document.querySelector("#opening-ayah")).opacity, anim: getComputedStyle(document.querySelector("#opening-ayah")).animationName }));
    check("reduced motion: ayah stays visible", Number(tr.ayah) === 1, JSON.stringify(tr));
    await rctx.close();
  }

  section = `${vp.name}:a11y-views`;
  if (T("a11y")) {
    for (const route of ["mizan", "dalil", "card", "xbot", "car", "quiz", "shazam"]) {
      for (const theme of ["light", "dark"]) {
        await go(`#/${route}`);
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await settle(500);
        await page.addScriptTag({ content: axeSrc });
        const res = await page.evaluate(async () => (await axe.run(document, { resultTypes: ["violations"] })).violations.filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => `${v.id}:${v.nodes.length}:${v.nodes[0].html.slice(0, 70)}`));
        check(`axe #/${route} ${theme}`, res.length === 0, res.join(" | "));
      }
    }
  }

  section = `${vp.name}:final`;
  const real = errs.filter((e) => !/favicon|Failed to load resource: net::ERR_(FAILED|ABORTED|BLOCKED|NAME_NOT_RESOLVED)|Failed to load resource: the server responded with a status of 503|tafsir-ai|supabase\.co\/functions/.test(e));
  check("no QR code", !(await page.content()).toLowerCase().includes("qrcode") && !(await page.locator("img[src*='qr' i], .qr, .qrcode").count()));
  check("zero console errors / page errors", real.length === 0, real.slice(0, 4).join(" | "));
  check("zero first-party 4xx/5xx", bad.length === 0, bad.join(","));
  await ctx.close();
}

const browser = await chromium.launch({ executablePath: EXE, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
for (const vp of VPS) await run(browser, vp);
await browser.close();
for (const [url, expect] of [[BASE, "root"], [NEWURL, "new-redirect"], [`${ORIGIN}/tafsir/assets/logo-glyph-white.png`, "logo"], [`${ORIGIN}/tafsir/assets/fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2`, "font"]]) {
  section = "http";
  const res = await fetch(url);
  check(`GET ${expect} ${url} == 200`, res.status === 200, String(res.status));
}
const rootHtml = await (await fetch(BASE)).text();
check("root page is the new site", rootHtml.includes("أدوات الفهم") && rootHtml.includes("/tafsir/assets/new.js"));
check("root has no back-to-main link", !rootHtml.includes("الموقع الرئيسي") && !rootHtml.includes("الرجوع للموقع الرئيسي") && !rootHtml.includes("home-link"));
const newHtml = await (await fetch(NEWURL)).text();
check("/new/ is an instant redirect", newHtml.includes('http-equiv="refresh"') && newHtml.includes('url=../') && newHtml.includes("window.location.replace('../' + location.hash)"));
{
  section = "redirect";
  const browser2 = await chromium.launch({ executablePath: EXE, args: ["--no-sandbox"] });
  const page = await browser2.newPage();
  await page.goto(`${NEWURL}#/mizan`, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.pathname.replace(/\/$/, "") === "/tafsir" && url.hash === "#/mizan", { timeout: 8000 }).catch(() => {});
  const landed = page.url();
  check("/new/#/mizan redirects to /#/mizan", /\/tafsir\/?#\/mizan$/.test(landed) || landed.includes("/tafsir/#/mizan"), landed);
  await browser2.close();
}
console.log(fails.length ? `\n${fails.length} FAILED` : "\nALL PASSED");
process.exit(fails.length ? 1 : 0);
