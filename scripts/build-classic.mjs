import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SHA = "d7f7d311348bde7800836939241f93798e9062cb";
const ROOT = process.cwd();

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed`);
}

function replaceExact(file, from, to) {
  const text = fs.readFileSync(file, "utf8");
  if (!text.includes(from)) throw new Error(`missing ${JSON.stringify(from)} in ${file}`);
  fs.writeFileSync(file, text.replace(from, to));
}

const RETURN_LINK = `<a id="return-hifz" href="/tafsir/" aria-label="الحفظ"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2.2l2.1 6.4h6.7l-5.4 3.9 2.1 6.4L12 15.1 6.5 18.9l2.1-6.4L3.2 8.6h6.7z"/></svg></a>`;

const RETURN_CSS = `
#return-hifz {
  position: fixed;
  z-index: 30;
  right: max(0.75rem, env(safe-area-inset-right));
  bottom: max(0.75rem, env(safe-area-inset-bottom));
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  color: rgba(252, 244, 223, 0.72);
  text-decoration: none;
  border-radius: 50%;
  border: 1px solid rgba(252, 244, 223, 0.22);
  background: rgba(6, 4, 16, 0.45);
}
#return-hifz:hover { color: #f0d7a6; }
`;

export function buildClassic(distDir) {
  const dir = path.join(os.tmpdir(), "tafsir-classic-src");
  spawnSync("git", ["worktree", "remove", "--force", dir], { cwd: ROOT, stdio: "ignore" });
  fs.rmSync(dir, { recursive: true, force: true });
  run("git", ["worktree", "add", "--detach", dir, SHA], ROOT);
  try {
    const modules = path.join(dir, "node_modules");
    if (!fs.existsSync(modules)) fs.symlinkSync(path.join(ROOT, "node_modules"), modules);
    replaceExact(path.join(dir, "scripts/build.mjs"), 'const BASE = "/tafsir";', 'const BASE = "/tafsir/classic";');
    replaceExact(path.join(dir, "scripts/build.mjs"), 'const SITE = "https://emadowado.github.io/tafsir";', 'const SITE = "https://emadowado.github.io/tafsir/classic";');
    replaceExact(path.join(dir, "src/main.js"), 'const BASE = "/tafsir";', 'const BASE = "/tafsir/classic";');
    run("node", ["scripts/build.mjs"], dir);
    const target = path.join(distDir, "classic");
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(path.join(dir, "dist"), target, { recursive: true });
    for (const name of ["index.html", "404.html"]) {
      const file = path.join(target, name);
      const html = fs.readFileSync(file, "utf8");
      if (!html.includes('src="/tafsir/classic/assets/app.js"')) throw new Error(`${name} is not rooted at /tafsir/classic/`);
      fs.writeFileSync(file, html.replace("</body>", `${RETURN_LINK}\n</body>`));
    }
    fs.appendFileSync(path.join(target, "assets", "app.css"), RETURN_CSS);
    const app = fs.readFileSync(path.join(target, "assets", "app.js"), "utf8");
    if (!app.includes('"/tafsir/classic"')) throw new Error("classic bundle has the wrong base path");
    if (app.includes('"/tafsir/assets/')) throw new Error("classic bundle still points at the hifz asset root");
    const catalog = JSON.parse(fs.readFileSync(path.join(target, "assets", "data.json"), "utf8"));
    if (catalog.verses.length !== 121) throw new Error("classic data is not the 121-verse starfield");
    const sample = catalog.verses.find((verse) => verse.id === "108-1");
    if (!sample || !sample.audio || !sample.audio[0].includes("everyayah.com")) throw new Error("classic verse is missing Sudais audio");
  } finally {
    spawnSync("git", ["worktree", "remove", "--force", dir], { cwd: ROOT, stdio: "ignore" });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
