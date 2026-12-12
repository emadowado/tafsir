import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { stripBasmala } from "./new-common.mjs";

const OUT = path.join(process.cwd(), "content", "quran-uthmani.json");
const SUM = path.join(process.cwd(), "content", "quran-uthmani.sha256");
if (fs.existsSync(OUT) && fs.existsSync(SUM) && process.env.FORCE !== "1") {
  console.log("quran-uthmani snapshot present");
  process.exit(0);
}
const res = await fetch("https://api.alquran.cloud/v1/quran/quran-uthmani");
if (!res.ok) throw new Error(`quran-uthmani ${res.status}`);
const json = JSON.parse((await res.text()).replace(/^\uFEFF/, ""));
const surahs = json.data.surahs.map((s) => s.ayahs.map((a) => stripBasmala(a.text, s.number, a.numberInSurah)));
const body = JSON.stringify({ edition: "quran-uthmani (api.alquran.cloud)", surahs });
fs.writeFileSync(OUT, body);
fs.writeFileSync(SUM, crypto.createHash("sha256").update(body).digest("hex") + "\n");
console.log("wrote", OUT);
