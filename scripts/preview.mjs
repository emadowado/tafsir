import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const DIST = path.join(process.cwd(), "dist");
const BASE = "/tafsir";
const PORT = Number(process.env.PORT || 4173);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml"
};

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || "/").split("?")[0]);
  if (url === "/") {
    res.writeHead(302, { Location: `${BASE}/` });
    res.end();
    return;
  }
  if (!url.startsWith(BASE)) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  let rel = url.slice(BASE.length) || "/";
  if (!rel.endsWith("/") && !path.extname(rel)) {
    const asDir = path.join(DIST, rel);
    if (fs.existsSync(asDir) && fs.statSync(asDir).isDirectory()) {
      res.writeHead(302, { Location: `${url}/` });
      res.end();
      return;
    }
  }
  let file = path.join(DIST, rel);
  if (rel.endsWith("/")) file = path.join(file, "index.html");
  if (!file.startsWith(DIST)) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(DIST, "404.html");
    res.statusCode = 404;
  }
  res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`preview http://127.0.0.1:${PORT}${BASE}/`);
});
