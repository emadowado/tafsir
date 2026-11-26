# «تَفَسَر» content dataset

Built from screenshots of Emad's three Canva decks (`/workspace/tafsir/canva/design1..3`). Tafsir text is transcribed exactly as written on the designs; nothing was paraphrased or invented. Unreadable words would be marked `[?]` (none were needed).

## Files
- `verses.json`: 117 entries in site order (design1, then design2, then design3, following deck order)
- `assets/logo.png`: the cleanest logo, cropped from design3 p58 (609×236, on its dark purple background)
- `assets/logo-transparent.png`: the same logo with a transparent background, original gradient kept
- `assets/logo-white.png`: a solid-white logo with transparency, for monochrome use
- `assets/verses/<surah>-<ayah>.webp`: 83 images for the secondary entries (1536 px wide, about 6 MB in total)

## Fields in verses.json
`id` (`surah-ayah`, e.g. `96-9-14`), `type` (`main` or `secondary`), `surah_name` (plain Arabic), `surah_name_uthmani`, `surah_name_en`, `surah_number`, `ayah` (a number, or the string `"a-b"` for a range), `verse_uthmani`, `verse_parts` (`[{ayah, text}]`), `tafsir` (paragraphs separated by `\n\n`; empty string for verse-only pages), `tafsir_lang` (`ar`, or `ur` for 7 Urdu cards), `image` (for secondary entries; null for main), `source_deck`, `source_page` (list), `notes`.

- **Canonical verse text:** taken from api.alquran.cloud (quran-uthmani edition). The Basmala prefix the API adds to ayah 1 was stripped. Ranges are joined with ﴿n﴾ markers, and `verse_parts` keeps each ayah separate.
- **Main entries:** a hero verse with rich tafsir, often across several slides (a question slide «ما معنى …؟», then the verse, then the tafsir). Story slides are merged into the main entry of their ayah.
- **Secondary entries:** compact cards and photo cards. The image is the full design page. The exception is the three-column Al-Muddaththir cards (pages 83–85), where each card is cropped to its own column.

## Counts
| | main | secondary | total |
|---|---|---|---|
| design1 | 6 | 17 | 23 |
| design2 | 9 | 26 | 35 |
| design3 | 19 | 40 | 59 |
| **total** | **34** | **83** | **117** |

- **Verse-only (5 entries, tafsir is `""`):** 93:1 (hero), 16:68, 78:13, 68:29, 34:52.
- **Urdu tafsir (7 entries, `tafsir_lang: "ur"`):** 67:30, 16:16, 15:22, 79:30-31, 39:21, 15:19, 18:21.

## Brand
- **Logo:** the word «تَفَسَر» in a geometric, Kufi-like style inside a rectangular frame.
  - On the design3 pages it is a horizontal gradient, from cream `#FCF4DF` through lavender `#A17CEF` to electric violet `#4201FF`.
  - On the design1 and design2 pages it appears smaller, in peach/gold tones, at the top centre of every slide.
- **Palette:**
  - Main background: midnight navy `#000022` / `#0C0C18`, and deep indigo `#1D014C` / `#120D2B`
  - Violet glow: `#360A7B`
  - Brand violet: `#4201FF`
  - Lavender: `#A17CEF`
  - Cream text: `#FCF4DF`
  - Sunset orange accents: `#CE4F36`
  - Gold: `#AA7E3D`, on `#2C2014`
  - Series background accents: crimson `#470917`, teal `#03202D`, forest green `#0B3028`
- **Mood:** cinematic and night-sky.
  - Backgrounds are dark, with nebula, aurora and silk waves, and light gradients in violet, blue, gold, sunset and teal.
  - Quran text is centred in white with a soft glow, framed by ornamental crescent brackets and rosettes.
  - Each ayah has its number in an ornate octagonal badge, with the surah name under a small fleuron at the bottom.
  - Tafsir sits in semi-transparent rounded boxes with curly ornaments on the left and right.
- **Typography:** the verses use an Uthmani naskh (Amiri or KFGQPC style). Titles use bold display Arabic, and tafsir uses a clean rounded sans (Tajawal or Cairo style). Some series titles, such as «أوهام لغوية» and «ثم عبس وبسر», are in hand-calligraphy.

## Design mismatches and uncertainties (shown in `notes`)
1. **39:21 (d3 p31):** the Urdu text explains Al-Kahf 18:21 (it is a copy of p33), not Az-Zumar 39:21. Show this card with the verse and image only.
2. **9:67 (d3 p100):** the header reads «الله يستهزئ بهم», copied from the 2:15 slide, but the body explains «نسوا الله فنسيهم». Use 9:67.
3. **55:76 (d2 p17):** the header «يُكْشَفُ عَن سَاقٍ» is copied from the 68:42 slide. The body explains 55:76.
4. **34:14 (d3 p60):** the ayah badge reads ٦. The verse is Saba 34:14.
5. **7:187 (d3 p76):** the ayah badge reads ٢٩ (expected ١٨٧). The text continues «قل إنما علمها عند ربي لا يجليها لوقتها إلا هو», which confirms 7:187, not 79:42.
6. **31:14:** the tafsir ends at «… في عامين يكون», which looks unfinished on the design.
7. **68:28:** «ونسبحهم» is kept as written (probably meant «ونسبحه»).
8. **Fragments:** several designs show only part of the ayah (21:78, 2:286, 7:156, 20:53, 47:15, 24:40, 18:21, 18:29, 39:6, 7:187). The canonical text is the full ayah.
9. **85:1 (d3 p23):** the tafsir line overflows the slide edge. The text is complete, but the page image is cropped.
10. **50:10:** the word «يتراص» is partly hidden behind a palm trunk. It is read with high confidence.
11. **Urdu transcriptions:** made carefully, but they should be proofread by an Urdu reader if possible.
12. **Duplicates:** no exact duplicates were found (MD5). The near-duplicates are:
    - design3: p7 and p9 are frames of p8; p11 is p16 on a green background.
    - design2: p38 and p39 are near-identical; p5/p6 and p29/p30 are paired story pages.
    - design1: the 93:9-11 cards appear on p4, p5 and p33.
13. **design3 file order:** the files are numbered by mtime, so the order is approximate. Entries are ordered by topic group, and each group's slides are listed in logical order in `source_page`.

## Suspected missing design3 content (Canva shows 109 pages; 100 were captured)
1. **22:31 «… في مكان سحيق»:** the teaser at p6 has no verse slide and no tafsir slide. About 2 pages are missing, probably right after p6 (around p6–p7).
2. **34:52 «التناوش»:** the verse slide at p10 has no «ما معنى التناوش؟» slide and no tafsir slide. About 1–2 pages are missing, around p9–p12. p12 is a black, broken capture and should be recaptured too.
3. **The «أوهام لغوية» title at p72 (blue-wave style):** no verse or tafsir follows it. About 2 pages are missing near p72–p74, in the gap between the 18:74 group (p70–73) and the 7:187 group (p75–77). p74 is a background-only frame.
4. **34:14 «منسأته» multilingual teasers (p22, p25):** these list 5 languages (Indonesian, Urdu, Bengali, Turkish, English). Their translated explanation pages do not appear in the capture. Some of the remaining missing pages may be these, around p22–p26.
5. **Non-content pages:**
   - p1 is a Canva UI modal, not a slide.
   - p12 is black.
   - p15, p58 and p87 are logo or intro pages.
   - p17 is a stats slide: «7 منشور لتفسير القرآن», «خمسون ألف مشاهدة».

All other groups are complete (question, verse, tafsir): 31:14, 20:39, 37:86, 20:22, Quraysh 1–4, 15:91, 39:6, 18:74, 7:187, Al-Muddaththir 18–30, 53:22, 18:29, 2:15 and 9:67.
