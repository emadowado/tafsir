import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SITE = "https://emadowado.github.io/tafsir";

function esc(value) {
  return String(value).replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[char]));
}

export async function buildPlatform(dist) {
  const assets = path.join(dist, "assets");
  fs.mkdirSync(path.join(assets, "fonts"), { recursive: true });
  fs.mkdirSync(path.join(assets, "quran", "juz"), { recursive: true });
  const fonts = [
    ["@fontsource/scheherazade-new/files/scheherazade-new-arabic-400-normal.woff2", "scheherazade-new-arabic-400-normal.woff2"],
    ["@fontsource/amiri/files/amiri-arabic-400-normal.woff2", "amiri-arabic-400-normal.woff2"],
    ["@fontsource/reem-kufi/files/reem-kufi-arabic-500-normal.woff2", "reem-kufi-arabic-500-normal.woff2"],
    ["@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2", "noto-naskh-arabic-arabic-400-normal.woff2"],
    ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2", "ibm-plex-sans-arabic-arabic-400-normal.woff2"],
    ["@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2", "ibm-plex-sans-arabic-arabic-600-normal.woff2"]
  ];
  for (const [from, name] of fonts) {
    fs.copyFileSync(path.join(ROOT, "node_modules", from), path.join(assets, "fonts", name));
  }
  fs.copyFileSync(path.join(ROOT, "src", "platform.css"), path.join(assets, "platform.css"));
  fs.copyFileSync(path.join(ROOT, "content", "quran", "meta.json"), path.join(assets, "quran", "meta.json"));
  fs.copyFileSync(path.join(ROOT, "content", "quran", "roots.json"), path.join(assets, "quran", "roots.json"));
  for (const file of fs.readdirSync(path.join(ROOT, "content", "quran", "juz"))) {
    fs.copyFileSync(path.join(ROOT, "content", "quran", "juz", file), path.join(assets, "quran", "juz", file));
  }
  const bundled = spawnSync("npx", ["esbuild", "src/platform.js", "--bundle", "--format=esm", "--outfile=dist/assets/platform.js", "--minify"], {
    cwd: ROOT,
    stdio: "inherit"
  });
  if (bundled.status !== 0) process.exit(bundled.status || 1);

  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "quran", "meta.json"), "utf8"));
  const names = new Map(meta.surahs.map((surah) => [surah.n, surah.name]));
  const shell = (head, seo) => `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0e0f12">
  ${head}
  <link rel="manifest" href="/tafsir/manifest.webmanifest">
  <link rel="icon" href="/tafsir/hifz/assets/favicon-32.png">
  <link rel="stylesheet" href="/tafsir/assets/platform.css">
</head>
<body>
  ${seo || ""}
  <div id="app"></div>
  <script type="module" src="/tafsir/assets/platform.js"></script>
</body>
</html>`;
  fs.writeFileSync(path.join(dist, "index.html"), shell(
    `<title>تفسّر</title><meta name="description" content="مصحف التفسير"><link rel="canonical" href="${SITE}/">`,
    ""
  ));
  fs.writeFileSync(path.join(dist, "404.html"), shell(
    `<title>تفسّر</title>`,
    ""
  ));
  const urls = [`${SITE}/`];
  for (const [surah, ayah, , text] of meta.ayahs) {
    const dir = path.join(dist, String(surah), String(ayah));
    fs.mkdirSync(dir, { recursive: true });
    const name = names.get(surah);
    const title = `سورة ${name} ${surah}:${ayah}`;
    fs.writeFileSync(path.join(dir, "index.html"), shell(
      `<title>${esc(title)} · تفسّر</title>
  <meta name="description" content="${esc(text.slice(0, 160))}">
  <link rel="canonical" href="${SITE}/${surah}/${ayah}">
  <script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    isPartOf: `${SITE}/`,
    breadcrumb: { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "تفسّر", item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name: `سورة ${name}`, item: `${SITE}/${surah}/1` },
      { "@type": "ListItem", position: 3, name: title }
    ] }
  })}</script>`,
      `<article id="seo"><h1>${esc(title)}</h1><p>${esc(text)}</p></article>`
    ));
    urls.push(`${SITE}/${surah}/${ayah}`);
  }
  fs.writeFileSync(path.join(dist, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `<url><loc>${url}</loc></url>`).join("\n")}\n</urlset>\n`);
  fs.writeFileSync(path.join(dist, "manifest.webmanifest"), JSON.stringify({
    name: "تفسّر",
    short_name: "تفسّر",
    start_url: "/tafsir/",
    scope: "/tafsir/",
    display: "standalone",
    background_color: "#0e0f12",
    theme_color: "#0e0f12",
    lang: "ar",
    dir: "rtl"
  }, null, 2));
  fs.writeFileSync(path.join(dist, "sw.js"), `const CACHE = "tafsir-platform-1";
const SHELL = ["/tafsir/", "/tafsir/assets/platform.js", "/tafsir/assets/platform.css", "/tafsir/assets/quran/meta.json"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith("/tafsir/")) return;
  event.respondWith(fetch(event.request).then((response) => {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(event.request, copy));
    return response;
  }).catch(() => caches.match(event.request)));
});
`);
  console.log(`platform: ${meta.ayahs.length} ayah pages`);
}
