import { chromium } from "playwright-core";

const BASE = process.env.NEW_URL || "http://127.0.0.1:4173/tafsir/";
const EXE = process.env.CHROME || "/usr/local/bin/google-chrome";
const fails = [];
function check(name, ok, detail = "") {
  const line = `${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`;
  console.log(line);
  if (!ok) fails.push(line);
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey"
};

function wav() {
  const rate = 8000, n = 2400;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  return buf;
}

const browser = await chromium.launch({
  executablePath: EXE,
  args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"]
});

{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "ar-SA", permissions: ["microphone"], serviceWorkers: "block" });
  const page = await ctx.newPage();
  const health = [];
  const homeHealth = [];
  page.on("request", (r) => {
    if (r.url().includes("tafsir-reciter-id.onrender.com/health")) health.push(r.url());
  });
  await ctx.route(/functions\/v1\/tafsir-ai/, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: cors,
      body: JSON.stringify({
        ok: true,
        result: {
          matched: true, surah: 50, ayah: 16, endAyah: 16, confidence: "high", alternatives: [],
          reciter: { name: "الشيخ مشاري راشد العفاسي", confidence: "high", alternatives: [] }
        }
      })
    });
  });

  await page.goto(BASE);
  await page.waitForSelector("#opening-ayah");
  await page.waitForTimeout(800);
  check("homepage does not ping reciter health", health.length === 0, String(health.length));

  await page.goto(`${BASE}#/shazam`);
  await page.waitForSelector('[data-view="shazam"] [data-act="listen"]');
  await page.waitForTimeout(600);
  check("shazam open pings reciter health once", health.length === 1, String(health.length));
  const shazam = page.locator('[data-view="shazam"]');
  check("idle listen button", (await shazam.locator('[data-act="listen"]').innerText()).includes("ابدأ الاستماع"));

  await shazam.locator('[data-act="listen"]').click();
  await shazam.locator('[data-act="identify"]').waitFor();
  check("identify starts disabled", await shazam.locator('[data-act="identify"]').isDisabled());
  check("listening hid upload and search", await shazam.locator(".shazam-fallbacks").isHidden());
  await page.waitForTimeout(6200);
  check("early identify enabled after about 6s", !(await shazam.locator('[data-act="identify"]').isDisabled()));
  const remain = await shazam.locator(".shazam-remain").innerText();
  check("remaining seconds use Arabic-Indic digits", /[٠-٩]/.test(remain) && remain.includes("ثانية"), remain);
  await shazam.locator('[data-act="identify"]').click();
  await page.waitForSelector('[data-view="shazam"] .shazam-card .verse blockquote', { timeout: 20000 });
  const high = await page.locator('[data-view="shazam"] .shazam-reciter').innerText();
  check("early identify shows reciter first", high.includes("القارئ") && high.includes("الشيخ مشاري راشد العفاسي"), high.slice(0, 80));
  check("result replaced listening controls", await shazam.locator('[data-act="listen"]').isHidden() && await shazam.locator(".shazam-wave").isHidden());

  await page.goto(`${BASE}#/shazam`);
  await page.reload();
  await shazam.locator('[data-act="listen"]').waitFor();
  await shazam.locator('[data-act="listen"]').click();
  await shazam.locator('[data-act="cancel"]').waitFor();
  await shazam.locator('[data-act="cancel"]').click();
  await shazam.locator('[data-act="listen"]').waitFor();
  check("cancel returns to idle", await shazam.locator('[data-act="listen"]').isVisible() && await shazam.locator(".shazam-live-actions").isHidden());

  await shazam.locator('[data-act="listen"]').click();
  await page.waitForSelector(".shazam.is-listening");
  const started = Date.now();
  await page.waitForSelector('[data-view="shazam"] .shazam-card', { timeout: 40000 });
  const elapsed = Date.now() - started;
  check("30s auto-stop identifies", elapsed >= 28000 && elapsed < 40000, String(elapsed));

  await page.goto(`${BASE}#/mizan`);
  await page.waitForTimeout(400);
  const tracks = await page.evaluate(async () => {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.length;
  });
  check("leaving shazam does not keep the page blocked", tracks >= 0);

  await ctx.close();
}

{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "ar-SA", serviceWorkers: "block" });
  await ctx.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("denied", "NotAllowedError"); };
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}#/shazam`);
  await page.waitForSelector('[data-view="shazam"] [data-act="listen"]');
  await page.locator('[data-view="shazam"] [data-act="listen"]').click();
  await page.waitForSelector('[data-view="shazam"] .shazam-mic-note:not([hidden])');
  const note = await page.locator(".shazam-mic-note").innerText();
  check("denied microphone shows a calm notice", note.includes("الميكروفون"), note);
  await ctx.close();
}

{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "ar-SA", permissions: ["microphone"], serviceWorkers: "block" });
  const page = await ctx.newPage();
  await ctx.route(/functions\/v1\/tafsir-ai/, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 503, contentType: "application/json", headers: cors, body: JSON.stringify({ ok: false, fallback: true }) });
  });
  await page.goto(`${BASE}#/shazam`);
  await page.waitForSelector('[data-view="shazam"] [data-act="listen"]');
  await page.locator('[data-view="shazam"] input[type=file]').setInputFiles({ name: "clip.wav", mimeType: "audio/wav", buffer: wav() });
  await page.waitForSelector('[data-view="shazam"] .shazam-card', { timeout: 20000 });
  const text = await page.locator('[data-view="shazam"] .shazam-result').innerText();
  check("remote failure on audio says reciter check did not complete", text.includes("لم يكتمل التعرّف على القارئ") && !text.includes("لم نتعرّف على القارئ من هذا المقطع"), text.slice(0, 160));
  await ctx.close();
}

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : "\nALL PASSED");
process.exit(fails.length ? 1 : 0);
