import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { chromium } from "playwright-core";

const BASE = process.env.NEW_URL || "http://127.0.0.1:4173/tafsir/";
const EXE = process.env.CHROME || "/usr/local/bin/google-chrome";
const OUT = path.join(process.cwd(), "tests", "artifacts", "new-ai");
fs.mkdirSync(OUT, { recursive: true });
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

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey"
};

function aiFulfill(route, spec) {
  if (route.request().method() === "OPTIONS") {
    return route.fulfill({ status: 204, headers: cors });
  }
  return route.fulfill({
    status: spec.status,
    contentType: "application/json",
    headers: cors,
    body: JSON.stringify(spec.body)
  });
}

const stubInit = () => {
  window.__fill = [];
  const orig = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...r) { window.__fill.push(String(t)); return orig.call(this, t, ...r); };
};

function wav() {
  const rate = 8000, n = 2400;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  return buf;
}

function shazamResult(reciter) {
  return {
    matched: true,
    surah: 50,
    ayah: 16,
    endAyah: 16,
    confidence: "high",
    heardWords: "ونحن أقرب إليه من حبل الوريد",
    alternatives: [],
    reciter
  };
}

const carInit = () => {
  window.__ev = [];
  window.__spoken = [];
  HTMLMediaElement.prototype.play = function () { setTimeout(() => this.dispatchEvent(new Event("ended")), 20); return Promise.resolve(); };
  HTMLMediaElement.prototype.pause = function () {};
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  Object.defineProperty(window, "speechSynthesis", {
    value: {
      getVoices: () => [{ lang: "ar-SA", name: "Test" }],
      speak(u) { window.__spoken.push(u.text); window.__ev.push(`speak:${u.text}`); setTimeout(() => u.onend && u.onend(), 20); },
      cancel() {},
      addEventListener() {}
    }
  });
};

async function borderHits(file, hex) {
  const rawc = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const border = hex.match(/../g).map((h) => parseInt(h, 16));
  let hit = 0;
  const ch = rawc.info.channels;
  for (let y = 24; y < 220; y += 2) {
    const i = (y * rawc.info.width + 8) * ch;
    const d = Math.abs(rawc.data[i] - border[0]) + Math.abs(rawc.data[i + 1] - border[1]) + Math.abs(rawc.data[i + 2] - border[2]);
    if (d < 48) hit += 1;
  }
  return hit;
}

async function run(browser, vp) {
  const ctx = await browser.newContext({ viewport: vp.viewport, isMobile: vp.isMobile, hasTouch: vp.hasTouch, acceptDownloads: true, locale: "ar-SA", serviceWorkers: "block" });
  await ctx.addInitScript(stubInit);
  const page = await ctx.newPage();
  const errs = [];
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  const go = async (hash = "") => { await page.goto(`${BASE}${hash}`); await page.waitForSelector("#opening-ayah, #view-title", { state: "attached" }); };
  const hero = (sel) => page.locator(`#ws-mizan ${sel}`);

  const mockAi = async (handler) => {
    await ctx.unroute(/functions\/v1\/tafsir-ai/).catch(() => {});
    await ctx.route(/functions\/v1\/tafsir-ai/, handler);
  };

  section = `${vp.name}:ai-200`;
  await mockAi((route) => {
    let payload = {};
    try { payload = route.request().postDataJSON() || {}; } catch {}
    if (payload.mode === "car_qa") {
      return aiFulfill(route, {
        status: 200,
        body: { ok: true, ai: true, result: { spokenAnswer: "الصمد هو السيد الذي يُقصد في الحوائج.", citedSource: "التفسير الميسر" } }
      });
    }
    if (payload.mode === "shazam") {
      const reciter = payload.audioBase64
        ? { name: "الشيخ مشاري راشد العفاسي", confidence: "high", alternatives: [] }
        : { name: null, confidence: "unknown", alternatives: [] };
      return aiFulfill(route, { status: 200, body: { ok: true, ai: true, result: shazamResult(reciter) } });
    }
    const claim = String(payload.claimText || payload.userInput || "");
    let result = {
      verdict: "valid",
      ayahStatus: "valid",
      tafsirStatus: "valid",
      isConcise: true,
      explanation: "المعنى موافق للتفسير المعتمد.",
      missingPart: null,
      citedSource: "التفسير الميسر",
      citedScholar: "نخبة من العلماء"
    };
    if (/يموت|الله هو 2/.test(claim) || payload.ayahStatus === "distorted") {
      result = { ...result, verdict: "wrong", tafsirStatus: "wrong", isConcise: false, explanation: "الادعاء يناقض التفسير المعتمد." };
    } else if (!/واحد لا شريك|الأحد المنفرد|مختصر/.test(claim)) {
      result = { ...result, verdict: "incomplete", ayahStatus: payload.ayahStatus === "truncated" ? "truncated" : "valid", tafsirStatus: "incomplete", isConcise: false, explanation: "سقط قيد يتم المعنى.", missingPart: "القيد الذي يتم المعنى" };
    }
    return aiFulfill(route, { status: 200, body: { ok: true, cached: false, ai: true, result } });
  });

  await go();
  await page.waitForFunction(() => document.querySelector('#ws-mizan [data-preset="p1"]') && !document.querySelector('#ws-mizan [data-preset="p1"]').disabled, null, { timeout: 20000 });

  const verifyText = async (text) => {
    await hero("textarea").fill(text);
    await hero('[data-act="verify"]').click();
    await page.waitForFunction(() => document.querySelector("#ws-mizan .result-host")?.getAttribute("aria-busy") === "false" && document.querySelector("#ws-mizan .result"), null, { timeout: 30000 });
    return page.evaluate(() => {
      const card = document.querySelector("#ws-mizan .result");
      return {
        tone: card?.dataset.tone,
        verdict: card?.dataset.verdict,
        badge: card?.querySelector(".ai-badge")?.textContent || "",
        note: card?.querySelector(".result-note")?.textContent || "",
        label: card?.querySelector(".tone-head, .badge")?.textContent || "",
        chips: card?.querySelector(".status-row")?.textContent || ""
      };
    });
  };

  let r = await verifyText("قُلْ هُوَ ٱللَّهُ أَحَدٌ\nأي الله واحد لا شريك له");
  check("AI 200 mizan green + AI badge", r.tone === "ok" && r.badge.includes("AI مقيّد بالتفاسير المعتمدة") && /موافق/.test(r.note), JSON.stringify(r));
  await page.screenshot({ path: path.join(OUT, `${vp.name}-mizan-ai-green.png`) });

  await hero("[data-act=to-card]").click();
  await page.waitForSelector('[data-view="card"] canvas.card-canvas');
  await page.waitForTimeout(500);
  const greenFill = await page.evaluate(() => window.__fill.join("|"));
  check("AI 200 green PNG has no AI badge", !greenFill.includes("AI مقيّد") && greenFill.includes("تفسير صحيح"), greenFill.slice(0, 80));
  const [dlG] = await Promise.all([page.waitForEvent("download"), page.locator('[data-view="card"] [data-act="download"]').first().click()]);
  const greenPng = path.join(OUT, `${vp.name}-ai-green.png`);
  await dlG.saveAs(greenPng);
  check("AI 200 green PNG border", (await borderHits(greenPng, "059669")) > 8);

  await go();
  await page.waitForFunction(() => document.querySelector('#ws-mizan [data-preset="p1"]') && !document.querySelector('#ws-mizan [data-preset="p1"]').disabled, null, { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#ws-mizan [data-preset="p4"]') && !document.querySelector('#ws-mizan [data-preset="p4"]').disabled, null, { timeout: 20000 });
  await hero('[data-preset="p4"]').click();
  await page.waitForFunction(() => document.querySelector("#ws-mizan .result-host")?.getAttribute("aria-busy") === "false" && document.querySelector("#ws-mizan .result"), null, { timeout: 30000 });
  r = await page.evaluate(() => {
    const card = document.querySelector("#ws-mizan .result");
    return {
      tone: card?.dataset.tone,
      verdict: card?.dataset.verdict,
      badge: card?.querySelector(".ai-badge")?.textContent || "",
      note: card?.querySelector(".result-note")?.textContent || "",
      label: card?.querySelector(".tone-head, .badge")?.textContent || "",
      chips: card?.querySelector(".status-row")?.textContent || ""
    };
  });
  const amberClaim = await hero("textarea").inputValue();
  check("AI 200 mizan amber + AI badge", r.tone === "incomplete" && r.badge.includes("AI مقيّد بالتفاسير المعتمدة"), JSON.stringify(r));
  await hero("[data-act=to-card]").click();
  await page.waitForSelector('[data-view="card"] canvas.card-canvas');
  await page.waitForTimeout(500);
  const [dlA] = await Promise.all([page.waitForEvent("download"), page.locator('[data-view="card"] [data-act="download"]').first().click()]);
  const amberPng = path.join(OUT, `${vp.name}-ai-amber.png`);
  await dlA.saveAs(amberPng);
  check("AI 200 amber PNG border", (await borderHits(amberPng, "D97706")) > 8);

  await go();
  await page.waitForFunction(() => document.querySelector('#ws-mizan [data-preset="p1"]') && !document.querySelector('#ws-mizan [data-preset="p1"]').disabled, null, { timeout: 20000 });
  r = await verifyText("قُلْ هُوَ ٱللَّهُ أَحَدٌ\nأي الله سوف يموت");
  check("AI 200 mizan red + AI badge", r.tone === "wrong" && r.badge.includes("AI مقيّد بالتفاسير المعتمدة") && r.chips.includes("التفسير: خاطئ"), JSON.stringify(r));
  await hero("[data-act=to-card]").click();
  await page.waitForSelector('[data-view="card"] canvas.card-canvas');
  await page.waitForTimeout(500);
  const redFill = await page.evaluate(() => window.__fill.join("|"));
  check("AI 200 red PNG has no AI badge", !redFill.includes("AI مقيّد"));
  const [dlR] = await Promise.all([page.waitForEvent("download"), page.locator('[data-view="card"] [data-act="download"]').first().click()]);
  const redPng = path.join(OUT, `${vp.name}-ai-red.png`);
  await dlR.saveAs(redPng);
  check("AI 200 red PNG border", (await borderHits(redPng, "DC2626")) > 8);

  await go("#/xbot");
  const xv = page.locator('[data-view="xbot"]');
  await xv.locator("textarea").first().fill("قُلْ هُوَ ٱللَّهُ أَحَدٌ أي الله واحد لا شريك له");
  await xv.locator('[data-act="xbot-run"]').click();
  await page.waitForSelector('[data-view="xbot"] .reply-text', { timeout: 30000 });
  const xGreen = await page.evaluate(() => ({
    tone: document.querySelector('[data-view="xbot"] .result')?.dataset.tone,
    badge: document.querySelector('[data-view="xbot"] .ai-badge')?.textContent || "",
    reply: document.querySelector('[data-view="xbot"] .reply-text')?.textContent || ""
  }));
  check("AI 200 xbot green + badge", xGreen.tone === "ok" && xGreen.badge.includes("AI مقيّد بالتفاسير المعتمدة") && xGreen.reply.includes("تفسير صحيح"), JSON.stringify(xGreen));
  await xv.locator("textarea").first().fill(amberClaim);
  await xv.locator('[data-act="xbot-run"]').click();
  await page.waitForFunction(() => document.querySelector('[data-view="xbot"] .result')?.dataset.tone === "incomplete", null, { timeout: 30000 });
  check("AI 200 xbot amber", (await xv.locator(".ai-badge").innerText()).includes("AI مقيّد"));
  await xv.locator("textarea").first().fill("قُلْ هُوَ ٱللَّهُ أَحَدٌ\nأي الله سوف يموت");
  await xv.locator('[data-act="xbot-run"]').click();
  await page.waitForFunction(() => document.querySelector('[data-view="xbot"] .result')?.dataset.tone === "wrong", null, { timeout: 30000 });
  check("AI 200 xbot red", (await xv.locator(".reply-text").innerText()).startsWith("تفسير خاطئ"));
  await page.screenshot({ path: path.join(OUT, `${vp.name}-xbot-ai.png`) });

  const carPage = await ctx.newPage();
  await carPage.addInitScript(carInit);
  const carErrs = [];
  carPage.on("console", (m) => { if (m.type() === "error") carErrs.push(m.text()); });
  carPage.on("pageerror", (e) => carErrs.push(`pageerror: ${e.message}`));
  await carPage.goto(`${BASE}#/car`);
  await carPage.waitForSelector('[data-view="car"] .car-select option', { state: "attached" });
  await carPage.locator('[data-view="car"] [data-act="car-command-input"]').fill("ما معنى هذه الآية؟");
  await carPage.locator('[data-view="car"] [data-act="car-command"]').click();
  await carPage.waitForFunction(() => /الصمد هو السيد/.test(document.querySelector('[data-view="car"] .car-reply')?.textContent || ""), null, { timeout: 30000 });
  const spokenAi = await carPage.evaluate(() => window.__spoken.join(" | "));
  check("AI 200 car QA speaks cited answer", /الصمد هو السيد/.test(spokenAi) && /الميسر/.test(spokenAi), spokenAi.slice(0, 120));
  await carPage.close();

  section = `${vp.name}:ai-shazam-reciter`;
  const readReciter = async () => page.evaluate(() => {
    const box = document.querySelector('[data-view="shazam"] .shazam-reciter');
    return {
      kind: box?.dataset.reciter || "",
      name: box?.dataset.reciterName || "",
      text: box?.innerText || "",
      verse: document.querySelector('[data-view="shazam"] .shazam-card .verse blockquote')?.textContent || ""
    };
  });
  await go("#/shazam");
  await page.waitForSelector('[data-view="shazam"] [data-act="listen"]');
  check("shazam route keeps working with new name", (await page.locator("#view-title").innerText()).includes("مَن القارئ؟") && (await page.title()).includes("مَن القارئ؟"));
  await page.locator('[data-view="shazam"] input[type=file]').setInputFiles({ name: "clip.wav", mimeType: "audio/wav", buffer: wav() });
  await page.waitForSelector('[data-view="shazam"] .shazam-card .verse blockquote', { timeout: 20000 });
  let rec = await readReciter();
  check("AI shazam high reciter badge", rec.kind === "high" && rec.text.includes("الشيخ مشاري راشد العفاسي") && rec.verse.length > 10, JSON.stringify(rec));
  await page.screenshot({ path: path.join(OUT, `${vp.name}-shazam-reciter-high.png`) });

  await mockAi((route) => {
    let payload = {};
    try { payload = route.request().postDataJSON() || {}; } catch {}
    if (payload.mode === "shazam") {
      return aiFulfill(route, {
        status: 200,
        body: { ok: true, ai: true, result: shazamResult({ name: "الشيخ مشاري راشد العفاسي", confidence: "medium", alternatives: ["الشيخ ماهر المعيقلي"] }) }
      });
    }
    return aiFulfill(route, { status: 200, body: { ok: true, result: { verdict: "valid" } } });
  });
  await go("#/shazam");
  await page.locator('[data-view="shazam"] input[type=file]').setInputFiles({ name: "clip.wav", mimeType: "audio/wav", buffer: wav() });
  await page.waitForSelector('[data-view="shazam"] .shazam-card .verse blockquote', { timeout: 20000 });
  rec = await readReciter();
  check("AI shazam medium reciter is honest", rec.kind === "likely" && rec.text.includes("الأقرب: الشيخ مشاري راشد العفاسي") && rec.text.includes("الشيخ ماهر المعيقلي"), JSON.stringify(rec));
  await page.screenshot({ path: path.join(OUT, `${vp.name}-shazam-reciter-medium.png`) });

  await mockAi((route) => {
    let payload = {};
    try { payload = route.request().postDataJSON() || {}; } catch {}
    if (payload.mode === "shazam") {
      return aiFulfill(route, {
        status: 200,
        body: { ok: true, ai: true, result: shazamResult({ name: null, confidence: "unknown", alternatives: [] }) }
      });
    }
    return aiFulfill(route, { status: 200, body: { ok: true, result: { verdict: "valid" } } });
  });
  await go("#/shazam");
  await page.locator('[data-view="shazam"] input[type=file]').setInputFiles({ name: "clip.wav", mimeType: "audio/wav", buffer: wav() });
  await page.waitForSelector('[data-view="shazam"] .shazam-card .verse blockquote', { timeout: 20000 });
  rec = await readReciter();
  check("AI shazam unknown audio reciter stays unnamed", rec.kind === "unknown" && rec.text.includes("لم نتعرّف على القارئ من هذا المقطع") && !/العفاسي|المعيقلي/.test(rec.text), JSON.stringify(rec));
  await page.screenshot({ path: path.join(OUT, `${vp.name}-shazam-reciter-unknown.png`) });

  await page.locator('[data-view="shazam"] .shazam-heard').fill("ونحن أقرب إليه من حبل الوريد");
  await page.locator('[data-view="shazam"] [data-act="heard"]').click();
  await page.waitForSelector('[data-view="shazam"] .shazam-card .verse blockquote', { timeout: 20000 });
  rec = await readReciter();
  check("AI shazam text fallback omits reciter note", rec.kind === "" && rec.text === "", JSON.stringify(rec));

  await mockAi((route) => {
    let payload = {};
    try { payload = route.request().postDataJSON() || {}; } catch {}
    if (payload.mode === "shazam") {
      return aiFulfill(route, {
        status: 200,
        body: { ok: true, ai: true, result: shazamResult({ name: "الشيخ مشاري راشد العفاسي", confidence: "low", alternatives: ["الشيخ ماهر المعيقلي"] }) }
      });
    }
    return aiFulfill(route, { status: 200, body: { ok: true, result: { verdict: "valid" } } });
  });
  await go("#/shazam");
  await page.locator('[data-view="shazam"] input[type=file]').setInputFiles({ name: "clip.wav", mimeType: "audio/wav", buffer: wav() });
  await page.waitForSelector('[data-view="shazam"] .shazam-card .verse blockquote', { timeout: 20000 });
  rec = await readReciter();
  check("AI shazam low reciter is honest", rec.kind === "likely" && rec.text.includes("الأقرب: الشيخ مشاري راشد العفاسي") && rec.text.includes("الشيخ ماهر المعيقلي"), JSON.stringify(rec));

  await mockAi((route) => {
    let payload = {};
    try { payload = route.request().postDataJSON() || {}; } catch {}
    if (payload.mode === "shazam") {
      return aiFulfill(route, {
        status: 200,
        body: { ok: true, ai: true, result: { matched: false, reason: "لم نتعرّف على الآية من هذا المقطع.", reciter: { name: "الشيخ مشاري راشد العفاسي", confidence: "high", alternatives: [] } } }
      });
    }
    return aiFulfill(route, { status: 200, body: { ok: true, result: { verdict: "valid" } } });
  });
  await go("#/shazam");
  await page.locator('[data-view="shazam"] input[type=file]').setInputFiles({ name: "clip.wav", mimeType: "audio/wav", buffer: wav() });
  await page.waitForSelector('[data-view="shazam"] .shazam-card[data-matched="false"]', { timeout: 20000 });
  rec = await readReciter();
  const miss = await page.locator('[data-view="shazam"] .shazam-ayah-miss').innerText();
  check("AI shazam unmatched still shows reciter", rec.kind === "high" && rec.text.includes("الشيخ مشاري راشد العفاسي") && /آية/.test(miss), JSON.stringify({ rec, miss }));

  await mockAi((route) => aiFulfill(route, { status: 503, body: { ok: false, fallback: true } }));
  await go("#/shazam");
  await page.locator('[data-view="shazam"] .shazam-heard').fill("ونحن أقرب إليه من حبل الوريد");
  await page.locator('[data-view="shazam"] [data-act="heard"]').click();
  await page.waitForSelector('[data-view="shazam"] .shazam-card .verse blockquote', { timeout: 20000 });
  rec = await readReciter();
  check("AI shazam remote failure on text does not invent a reciter", rec.kind === "" && rec.verse.length > 10, JSON.stringify(rec));

  section = `${vp.name}:ai-503`;
  await mockAi((route) => aiFulfill(route, { status: 503, body: { ok: false, code: "AI_NOT_CONFIGURED", fallback: true } }));
  await go();
  await page.waitForFunction(() => document.querySelector('#ws-mizan [data-preset="p1"]') && !document.querySelector('#ws-mizan [data-preset="p1"]').disabled, null, { timeout: 20000 });
  r = await verifyText("قُلْ هُوَ ٱللَّهُ أَحَدٌ\nأي الله واحد لا شريك له");
  check("AI 503 mizan falls back locally", r.tone === "ok" && r.badge.includes("تحقق محلي"), JSON.stringify(r));
  r = await verifyText("قُلْ هُوَ ٱللَّهُ ٱلصَّمَدُ\nأي الله سوف يموت");
  check("AI 503 merged ayah + death stays RED", r.tone === "wrong" && r.chips.includes("نص الآية: محرّف") && r.badge.includes("تحقق محلي"), JSON.stringify(r));
  r = await verifyText("قُلْ هُوَ ٱللَّهُ أَحَدٌ\nالله هو 2");
  check("AI 503 الله هو 2 stays RED", r.tone === "wrong" && r.badge.includes("تحقق محلي"), JSON.stringify(r));
  await page.screenshot({ path: path.join(OUT, `${vp.name}-mizan-fallback-red.png`) });

  await go("#/xbot");
  await xv.locator("textarea").first().fill("قُلْ هُوَ ٱللَّهُ ٱلصَّمَدُ\nأي الله سوف يموت");
  await xv.locator('[data-act="xbot-run"]').click();
  await page.waitForSelector('[data-view="xbot"] .result', { timeout: 30000 });
  const xFall = await page.evaluate(() => ({
    tone: document.querySelector('[data-view="xbot"] .result')?.dataset.tone,
    badge: document.querySelector('[data-view="xbot"] .ai-badge')?.textContent || "",
    reply: document.querySelector('[data-view="xbot"] .reply-text')?.textContent || ""
  }));
  check("AI 503 xbot fallback stays RED", xFall.tone === "wrong" && xFall.badge.includes("تحقق محلي") && xFall.reply.startsWith("تفسير خاطئ"), JSON.stringify(xFall));

  const car2 = await ctx.newPage();
  await car2.addInitScript(carInit);
  const car2Errs = [];
  car2.on("console", (m) => { if (m.type() === "error") car2Errs.push(m.text()); });
  car2.on("pageerror", (e) => car2Errs.push(`pageerror: ${e.message}`));
  await car2.goto(`${BASE}#/car`);
  await car2.waitForSelector('[data-view="car"] .car-select option', { state: "attached" });
  await car2.locator('[data-view="car"] [data-act="car-command-input"]').fill("ما معنى هذه الآية؟");
  await car2.locator('[data-view="car"] [data-act="car-command"]').click();
  await car2.waitForFunction(() => {
    const t = document.querySelector('[data-view="car"] .car-reply')?.textContent || "";
    return t.length > 12 && !t.includes("جاري التحقق");
  }, null, { timeout: 30000 });
  const fallbackReply = await car2.locator('[data-view="car"] .car-reply').innerText();
  const spokenFb = await car2.evaluate(() => window.__spoken.join(" | "));
  check("AI 503 car QA falls back to local tafsir", fallbackReply.length > 12 && spokenFb.length > 8 && !/الصمد هو السيد الذي يُقصد/.test(fallbackReply), fallbackReply.slice(0, 80));
  await car2.close();

  const real = [...errs, ...carErrs, ...car2Errs].filter((e) => !/favicon|Failed to load resource: the server responded with a status of 503|Failed to load resource: net::ERR_(FAILED|ABORTED|BLOCKED|NAME_NOT_RESOLVED)/.test(e));
  check("zero console/page errors", real.length === 0, real.slice(0, 6).join(" | "));
  check("no QR code", !(await page.content()).toLowerCase().includes("qrcode"));
  await ctx.close();
}

const browser = await chromium.launch({ executablePath: EXE, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
for (const vp of VPS) await run(browser, vp);
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : "\nALL PASSED");
process.exit(fails.length ? 1 : 0);
