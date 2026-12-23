import fs from "node:fs";
import assert from "node:assert/strict";
import { buildLayout, buildTrigrams } from "../src/new/index-core.js";
import { normalise } from "../scripts/new-common.mjs";
import { splitAyahClaim, alignQuote, groundClaim } from "../src/new/engine.js";
import { parseCarCommand } from "../src/new/car-voice.js";
import { matchHeardLocal, parseReciter, reciterPresentation } from "../src/new/shazam.js";

const quran = JSON.parse(fs.readFileSync("content/quran-uthmani.json", "utf8"));
const L = buildLayout(quran.surahs);
const map = buildTrigrams(L);
const words = (s) => s.split(/\s+/).filter(Boolean).map((raw) => ({ raw, n: normalise(raw) })).filter((w) => w.n);

const merged = "قُلْ هُوَ ٱللَّهُ ٱلصَّمَدُ";
const death = `${merged}\nأي الله سوف يموت`;
const exactDeath = "قُلْ هُوَ ٱللَّهُ أَحَدٌ\nأي الله سوف يموت";
const exactGood = "قُلْ هُوَ ٱللَّهُ أَحَدٌ\nأي الله واحد لا شريك له";
const cut = "لَا تَقْرَبُوا الصَّلَاةَ";

const d1 = splitAyahClaim(death);
assert.equal(normalise(d1.ayah).includes("الصمد") || normalise(d1.ayah).includes("الصمد"), true);
assert.match(d1.claim, /يموت/);
const a1 = alignQuote(words(d1.ayah), L, map);
assert.equal(a1.letterError, true, "merged ayah must be a letter error");
assert.ok(a1.verses.some((v) => v.s === 112 && v.a === 1));
assert.ok(a1.verses.some((v) => v.s === 112 && v.a === 2), "correction must include الإخلاص ٢");

const d2 = splitAyahClaim(exactDeath);
const a2 = alignQuote(words(d2.ayah), L, map);
assert.equal(a2.letterError, false, "exact ikhlas 1 is not distorted");
assert.equal(a2.verses.length, 1);
assert.equal(a2.verses[0].a, 1);
const gDeath = groundClaim(words(d2.claim).map((w) => w.n), `${a2.verses[0].text} هو الله المتفرد لا يشاركه أحد`);
assert.equal(gDeath.status, "wrong");
assert.ok([...gDeath.aliens, ...gDeath.danger].some((w) => w.includes("يموت")));

const d3 = splitAyahClaim(exactGood);
const a3 = alignQuote(words(d3.ayah), L, map);
assert.equal(a3.letterError, false);
const gGood = groundClaim(words(d3.claim).map((w) => w.n), `${a3.verses[0].text} الله المتفرد بالألوهية لا يشاركه أحد وتنزيه عن شرك`);
assert.equal(gGood.status, "ok", JSON.stringify(gGood));
assert.equal(gGood.flips.length, 0);

const a4 = alignQuote(words(cut), L, map);
assert.equal(a4.letterError, false);
assert.equal(a4.verses[0].s, 4);
assert.equal(a4.verses[0].a, 43);
assert.ok(a4.g1 < L.vStart[L.verseOf[a4.g1] + 1] - 1, "truncated quote must not consume the whole ayah");

assert.equal(parseCarCommand("وديني لتفسير سورة البقرة").type, "go");
assert.equal(parseCarCommand("وديني لتفسير سورة البقرة").surah, "البقره");
assert.equal(parseCarCommand("غيّر الشيخ للعفاسي").type, "reciter");
assert.equal(parseCarCommand("غيّر الشيخ للعفاسي").id, "alafasy");
assert.equal(parseCarCommand("خل التفسير السعدي").type, "tafsir");
assert.equal(parseCarCommand("خل التفسير السعدي").id, "ar-tafseer-al-saddi");
assert.equal(parseCarCommand("وقف").type, "pause");
assert.equal(parseCarCommand("آية الكرسي").ayah, 255);
assert.equal(parseCarCommand("ابي آية استدلال عن بر الوالدين").type, "dalil");

const heard = matchHeardLocal(L, "ونحن أقرب إليه من حبل الوريد");
assert.equal(heard.matched, true);
assert.equal(heard.surah, 50);
assert.equal(heard.ayah, 16);
assert.equal(heard.endAyah, 16);
const two = matchHeardLocal(L, "حبل الوريد");
assert.equal(two.matched, true);
assert.equal(two.surah, 50);
assert.equal(two.ayah, 16);
const short = matchHeardLocal(L, "الوريد");
assert.equal(short.matched, false);

assert.deepEqual(parseReciter(null), { name: null, confidence: "unknown", alternatives: [] });
assert.equal(parseReciter({ name: "  الشيخ مشاري راشد العفاسي  ", confidence: "high", alternatives: ["الشيخ ماهر المعيقلي", "الشيخ مشاري راشد العفاسي"] }).name, "الشيخ مشاري راشد العفاسي");
assert.deepEqual(parseReciter({ name: "  الشيخ مشاري راشد العفاسي  ", confidence: "high", alternatives: ["الشيخ ماهر المعيقلي", "الشيخ مشاري راشد العفاسي"] }).alternatives, ["الشيخ ماهر المعيقلي"]);
assert.equal(reciterPresentation({ name: "الشيخ مشاري راشد العفاسي", confidence: "high" }, true).label, "الشيخ مشاري راشد العفاسي");
assert.equal(reciterPresentation({ name: "الشيخ مشاري راشد العفاسي", confidence: "medium", alternatives: ["الشيخ ماهر المعيقلي"] }, true).label, "الأقرب: الشيخ مشاري راشد العفاسي");
assert.equal(reciterPresentation({ name: "الشيخ مشاري راشد العفاسي", confidence: "low", alternatives: ["الشيخ ماهر المعيقلي"] }, true).label, "الأقرب: الشيخ مشاري راشد العفاسي");
assert.equal(reciterPresentation({ name: null, confidence: "unknown" }, true).label, "لم نتعرّف على القارئ من هذا المقطع");
assert.equal(reciterPresentation({ name: null, confidence: "unknown" }, false).kind, "none");
assert.equal(reciterPresentation({ name: "الشيخ ماهر المعيقلي", confidence: "unknown" }, false).label, "الأقرب: الشيخ ماهر المعيقلي");
assert.equal(reciterPresentation(null, true, true).label, "لم يكتمل التعرّف على القارئ");

console.log("mizan-guard: ok");
