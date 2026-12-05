import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL || "https://emadowado.github.io/tafsir/";
const OUT = path.join(process.cwd(), "tests", "artifacts");
fs.mkdirSync(OUT, { recursive: true });

const failures = [];
function check(name, ok, detail = "") {
  const line = `${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`;
  console.log(line);
  if (!ok) failures.push(line);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
}

async function settle(page, ms = 700) {
  await page.waitForTimeout(ms);
}

async function openHome(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#app h1");
}

async function errorsOf(page) {
  return page._errs.filter((text) => !/favicon|Download the React DevTools|net::ERR_ABORTED/.test(text));
}

function attach(page) {
  page._errs = [];
  page.on("pageerror", (error) => page._errs.push(String(error)));
  page.on("console", (msg) => {
    if (msg.type() === "error") page._errs.push(msg.text());
  });
}

async function runSize(browser, width, height, label) {
  const page = await browser.newPage({ viewport: { width, height } });
  attach(page);
  await openHome(page);
  await settle(page, 1200);
  const title = await page.locator("#app h1").first().innerText();
  check(`${label} home title`, title.includes("تفسّر"), title);
  check(`${label} home console`, (await errorsOf(page)).length === 0, (await errorsOf(page)).slice(0, 2).join(" | "));
  const cards = await page.locator(".service").count();
  check(`${label} service cards`, cards >= 12, String(cards));
  await shot(page, `${label}-home`);

  const services = await page.locator(".service").allInnerTexts();
  for (const raw of services) {
    const name = raw.split("\n")[0].trim();
    await page.locator(".service", { hasText: name }).first().click();
    await settle(page, name.includes("مراجعة") || name.includes("مقارنة") ? 1600 : 500);
    const heading = await page.locator("#app h1, #app h2").first().textContent().catch(() => "");
    const reader = await page.locator("#reader").isVisible().catch(() => false);
    const back = await page.locator("#back").isVisible();
    check(`${label} open ${name}`, Boolean(heading || reader), heading || "no heading");
    check(`${label} back visible ${name}`, back);
    await shot(page, `${label}-${name.replace(/\s+/g, "-").slice(0, 24)}`);
    if (await page.locator("#home-btn").isVisible()) await page.locator("#home-btn").click({ force: true });
    await page.waitForSelector("#app h1");
    await settle(page, 200);
  }

  await page.locator("#q").fill("الله لا إله إلا هو");
  await page.locator("#q").dispatchEvent("input");
  await settle(page, 200);
  const hit = page.locator("#results button").first();
  const hitText = await hit.innerText();
  check(`${label} search kursi`, /٢:٢٥٥|2:255|البقرة/.test(hitText), hitText.slice(0, 80));
  await hit.click();
  await page.waitForSelector("#reader", { state: "visible" });
  await page.waitForFunction(() => document.querySelectorAll(".w").length > 10, null, { timeout: 8000 });
  await settle(page, 400);
  const ayah = await page.locator("#ayah-text").innerText();
  check(`${label} reader kursi`, ayah.includes("ٱللَّه") || ayah.includes("الله"), ayah.slice(0, 40));
  const words = await page.locator(".w").count();
  const art = await page.locator(".page-art").evaluate((img) => img.complete && img.naturalWidth > 0);
  check(`${label} mushaf words`, words > 20, String(words));
  check(`${label} mushaf image`, art);
  const selectable = await page.evaluate(() => {
    const el = document.querySelector(".w");
    return el ? getComputedStyle(el).userSelect : "missing";
  });
  check(`${label} text selectable`, selectable !== "none" && selectable !== "missing", selectable);
  await shot(page, `${label}-reader`);

  const before = await page.locator("#where-ayah").innerText();
  for (const target of ["1/1/", "18/1/", "114/1/"]) {
    await page.goto(`${BASE}${target}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelectorAll(".w").length > 10, null, { timeout: 8000 });
    const n = await page.locator(".w").count();
    check(`${label} page ${target}`, n > 10, String(n));
  }
  const page300 = await page.evaluate(async (base) => {
    const meta = await fetch(`${base}assets/quran/meta.json`).then((res) => res.json());
    const row = meta.ayahs.find((item) => item[2] === 300);
    const last = meta.ayahs.find((item) => item[2] === 604);
    return { a: `${row[0]}/${row[1]}/`, b: `${last[0]}/${last[1]}/` };
  }, BASE);
  for (const target of [page300.a, page300.b]) {
    await page.goto(`${BASE}${target}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelectorAll(".w").length > 5, null, { timeout: 8000 });
    check(`${label} spread ${target}`, (await page.locator(".w").count()) > 5);
  }

  await page.goto(`${BASE}2/255/`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelectorAll(".w").length > 5);
  await page.locator("#next").click();
  await settle(page, 400);
  const after = await page.locator("#where-ayah").innerText();
  check(`${label} next ayah`, before !== after, `${before} -> ${after}`);
  await page.locator("#prev").click();
  await settle(page, 300);

  if (label === "1440") {
    await page.locator("#tabs button", { hasText: "المكتبة" }).click();
    await settle(page, 300);
    const books = page.locator(".book-card:not(.soon)");
    const count = await books.count();
    check(`${label} library books`, count >= 20, String(count));
    let broken = 0;
    for (let i = 0; i < count; i += 1) {
      const card = books.nth(i);
      const labelText = (await card.innerText()).split("\n")[0];
      await card.click();
      await settle(page, 1400);
      const study = await page.locator("#study").innerText();
      const ok = study.replace(/\s/g, "").length > 20 && !study.includes("تعذر") && !study.includes("غير متوفر");
      if (!ok) broken += 1;
      check(`${label} tafsir ${labelText}`, ok, study.slice(0, 70).replace(/\n/g, " "));
      if (i < count - 1) {
        await page.locator("#tabs button", { hasText: "المكتبة" }).click();
        await settle(page, 150);
      }
    }
    check(`${label} broken tafsirs`, broken === 0, String(broken));
  }

  await page.goto(`${BASE}112/1`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#study");
  await settle(page, 1500);
  await page.locator("#balagha-btn").click();
  await settle(page, 400);
  const underlined = await page.locator(".bword.lit").count();
  check(`${label} balagha underlines`, underlined > 0, String(underlined));
  await page.locator(".legend .chip").first().click();
  await settle(page, 200);

  await page.locator("#q").fill("قل هو الله احد").catch(async () => {
    await page.locator("#home-btn").click();
    await page.locator("#q").fill("قل هو الله احد");
  });

  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#q");
  for (const query of ["قل هو الله احد", "2:255", "الكهف"]) {
    await page.locator("#q").fill(query);
    await page.locator("#q").dispatchEvent("input");
    await settle(page, 150);
    const n = await page.locator("#results button").count();
    check(`${label} search ${query}`, n > 0, String(n));
  }

  await page.goto(`${BASE}1/1`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#play");
  await settle(page, 800);
  const chips = await page.locator("#reciter-chips button").count();
  check(`${label} reciter chips`, chips >= 5, String(chips));
  await page.locator("#play").click();
  await settle(page, 2000);
  const playing = await page.evaluate(() => {
    const audio = document.querySelector("audio") || [...document.querySelectorAll("*")].find(() => false);
    const el = document.querySelector("#app") && window;
    return null;
  });
  const heard = await page.evaluate(() => {
    const audio = [...document.querySelectorAll("audio")][0];
    return audio ? { paused: audio.paused, time: audio.currentTime, src: audio.currentSrc } : null;
  });
  check(`${label} audio plays`, Boolean(heard && !heard.paused && heard.time >= 0 && heard.src), JSON.stringify(heard));
  const glow = await page.locator(".spoken").count();
  check(`${label} word glow`, glow > 0, String(glow));
  const src1 = heard?.src || "";
  await page.locator("#reciter-chips button").nth(1).click();
  await page.locator("#play").click();
  await settle(page, 1500);
  const src2 = await page.evaluate(() => document.querySelector("audio")?.currentSrc || "");
  check(`${label} reciter switch`, src2 && src2 !== src1, src2.slice(-40));
  await page.locator("#repeat-btn").click();
  const rep = await page.locator("#repeat-btn").innerText();
  check(`${label} repeat`, rep.includes("٣") || rep.includes("3"), rep);

  await page.locator("#menu-btn").click();
  await page.locator("#fav").click();
  await page.locator("#drawer").click({ position: { x: 8, y: 8 } });
  await page.locator("#theme-btn").click();
  const theme = await page.evaluate(() => document.documentElement.dataset.theme || "light");
  check(`${label} theme`, theme === "dark" || theme === "light", theme);
  await page.locator("#theme-btn").click();

  await page.keyboard.press("?");
  await settle(page, 300);
  const help = await page.getByRole("heading", { name: "المساعدة" }).count();
  check(`${label} help key`, help > 0, String(help));

  check(`${label} console end`, (await errorsOf(page)).length === 0, (await errorsOf(page)).slice(0, 3).join(" | "));
  await page.close();
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"]
});
try {
  await runSize(browser, 1440, 900, "1440");
  await runSize(browser, 390, 844, "390");
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "report.txt"), failures.join("\n"));
console.log(`\n${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
