import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = process.cwd();
const body = fs.readFileSync(path.join(ROOT, "content", "quran-uthmani.json"), "utf8");
const sum = fs.readFileSync(path.join(ROOT, "content", "quran-uthmani.sha256"), "utf8").trim();
if (crypto.createHash("sha256").update(body).digest("hex") !== sum) throw new Error("quran-uthmani sha256 mismatch");
const { surahs } = JSON.parse(body);
if (surahs.length !== 114) throw new Error("expected 114 surahs");
const demo = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "hifz-demo.json"), "utf8"));
let total = 0;
surahs.forEach((ayahs, i) => {
  total += ayahs.length;
  if (ayahs.length !== demo.surahs[i].ayahs) throw new Error(`surah ${i + 1} count ${ayahs.length} != ${demo.surahs[i].ayahs}`);
  ayahs.forEach((text, j) => {
    if (!text || !text.trim()) throw new Error(`empty ayah ${i + 1}:${j + 1}`);
    if (text.includes("\uFEFF")) throw new Error(`BOM at ${i + 1}:${j + 1}`);
    if (j === 0 && i !== 0 && /^بِسْمِ ٱللَّهِ/.test(text)) throw new Error(`basmala left at ${i + 1}:1`);
  });
});
if (total !== 6236) throw new Error(`expected 6236 ayahs, got ${total}`);
console.log("verify-quran: 114 surahs, 6236 ayahs, sha256 ok");
