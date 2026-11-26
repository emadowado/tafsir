# «تَفَسَر» content dataset

Built from screenshots of Emad's three Canva decks (`/workspace/tafsir/canva/design1..3`). Tafsir text is transcribed exactly as written on the designs; nothing was paraphrased or invented. Unreadable words would be marked `[?]` (none were needed).

## Files
- `series.json`: 28 series (exhibits), see below
- `assets/series/<series-id>/NN.webp`: the full slide pages of each series, in reading order (about 7 MB)
- `verses.json`: 121 entries in site order (design1, then design2, then design3, following deck order)
- `assets/logo.png`: the cleanest logo, cropped from design3 p58 (609×236, on its dark purple background)
- `assets/logo-transparent.png`: the same logo with a transparent background, original gradient kept
- `assets/logo-white.png`: a solid-white logo with transparency, for monochrome use
- `assets/verses/<surah>-<ayah>.webp`: 87 images for the secondary entries (1536 px wide, about 6 MB in total)

## Fields in verses.json
`id` (`surah-ayah`, e.g. `96-9-14`), `type` (`main` or `secondary`), `surah_name` (plain Arabic), `surah_name_uthmani`, `surah_name_en`, `surah_number`, `ayah` (a number, or the string `"a-b"` for a range), `verse_uthmani`, `verse_parts` (`[{ayah, text}]`), `tafsir` (paragraphs separated by `\n\n`; empty string for verse-only pages), `tafsir_lang` (`ar`, or `ur` for 7 Urdu cards), `image` (for secondary entries; null for main), `source_deck`, `source_page` (list), `notes`.

- **Canonical verse text:** taken from api.alquran.cloud (quran-uthmani edition). The Basmala prefix the API adds to ayah 1 was stripped. Ranges are joined with ﴿n﴾ markers, and `verse_parts` keeps each ayah separate.
- **Main entries:** a hero verse with rich tafsir, often across several slides (a question slide «ما معنى …؟», then the verse, then the tafsir). Story slides are merged into the main entry of their ayah.
- **Secondary entries:** compact cards and photo cards. The image is the full design page. The exception is the three-column Al-Muddaththir cards (pages 83–85), where each card is cropped to its own column.

## Series (exhibits): series.json
A tafsir that spans several consecutive slides (a hero title, a question slide, the verse, then tafsir boxes) is ONE exhibit, a **series**. There are 28 series covering 83 entries; the other 38 entries are standalone cards and have `series: null`.

Each series: `id` (`s-<surah>-<firstAyah>[-<lastAyah>]`), `title` (the series' own hero title as written on the design), `subtitle` (the keyword for «أوهام لغوية» series, else null), `surah_name`, `surah_name_uthmani`, `surah_number`, `ayah_range` (string, e.g. `"18-30"`), `kind`, `source_deck`, `source_pages` (the original screenshot numbers, in reading order), `pages` (ordered slide images, paths relative to `content/`), `entries` (ordered verse ids from verses.json), `notes`.

`kind`:
- `story`: narrative slides plus cards (96:9-18, 90:5-10, 68:10-16, 68:17-29, 74:18-30)
- `question`: «ما معنى …؟», then the verse, then the tafsir (also «غريب المحاريب»)
- `awham`: the «أوهام لغوية» series, one word per series, title, verse and tafsir
- `cards`: a hero title followed by verse cards (93, 108, 69, 56, 106)

`verses.json` entries got a new field `series` (series id or null). Entries of a series are contiguous and in series order, and the series appear in site order (design1, design2, design3). Nothing else in the schema changed. Pages exclude animation duplicates, background-only frames, broken renders, closing logo slides, the «عبيدو» wordmark slide and Canva UI captures. Slide order inside a design3 series is inferred from the content (hero/question, then verse, then tafsir), because those files were numbered by capture time.

| series id | title | surah / ayahs | pages | entries |
|---|---|---|---|---|
| s-93-1-11 | والضحى | الضحى 1-11 | 4 | 11 |
| s-108-1-3 | الكوثر | الكوثر 1-3 | 5 | 3 |
| s-96-9-18 | أرأيت الذي ينهى | العلق 9-18 | 7 | 2 |
| s-69-25-32 | خذوه فغلوه | الحاقة 25-32 | 5 | 7 |
| s-90-5-10 | وهديناه النجدين | البلد 5-10 | 6 | 4 |
| s-12-20 | أوهام لغوية (وشروه) | يوسف 20 | 3 | 1 |
| s-68-42 | أوهام لغوية (يكشف عن ساق) | القلم 42 | 3 | 1 |
| s-55-76 | أوهام لغوية (رفرف) | الرحمن 76 | 3 | 1 |
| s-56-1-7 | وكنتم أزواجا ثلاثة | الواقعة 1-7 | 4 | 7 |
| s-68-10-16 | سنسمه على الخرطوم | القلم 10-16 | 7 | 4 |
| s-43-32 | أوهام لغوية (سخريا) | الزخرف 32 | 3 | 1 |
| s-68-17-29 | ولا يستثنون | القلم 17-29 | 9 | 13 |
| s-34-13 | غريب المحاريب | سبإ 13 | 2 | 1 |
| s-31-14 | ما معنى وهنا على وهن وفصاله في عامين؟ | لقمان 14 | 3 | 1 |
| s-20-39 | ما معنى ولتصنع على عيني؟ | طه 39 | 3 | 1 |
| s-37-86 | ما معنى أئفكا آلهة؟ | الصافات 86 | 3 | 1 |
| s-20-22 | ما معنى واضمم يدك إلى جناحك؟ | طه 22 | 3 | 1 |
| s-106-1-4 | لإيلاف قريش | قريش 1-4 | 5 | 3 |
| s-34-14 | ما معنى منسأته؟ | سبإ 14 | 5 | 1 |
| s-15-91 | ما معنى عضين؟ | الحجر 91 | 3 | 1 |
| s-39-6 | ما معنى في ظلمات ثلاث؟ | الزمر 6 | 3 | 1 |
| s-18-74 | ما معنى نفسا زكية بغير نفس؟ | الكهف 74 | 3 | 1 |
| s-74-18-30 | ثم عبس وبسر | المدثر 18-30 | 8 | 11 |
| s-7-187 | أوهام لغوية (أيان مرساها) | الأعراف 187 | 4 | 1 |
| s-53-22 | أوهام لغوية (ضيزى) | النجم 22 | 3 | 1 |
| s-18-29 | أوهام لغوية (سرادقها) | الكهف 29 | 3 | 1 |
| s-2-15 | أوهام لغوية (الله يستهزئ بهم) | البقرة 15 | 3 | 1 |
| s-9-67 | أوهام لغوية (نسوا الله فنسيهم) | التوبة 67 | 3 | 1 |

Still not covered: the title-only slide «قُتل الخراصون» (design2 p53) has no content slides, so it is not in the dataset. design1 p32/p33 are an alternate purple version of the الضحى slides and were left out.

## Counts
| | main | secondary | total |
|---|---|---|---|
| design1 | 6 | 17 | 23 |
| design2 | 9 | 26 | 35 |
| design3 | 19 | 44 | 63 |
| **total** | **34** | **87** | **121** |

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

## design3 recapture (Canva pages 6-14, 22-28, 72-80)
- **Added (secondary, `source_page` = Canva page number):** 43:15 (p025), 18:47 (p026), 56:88-89 (p027), 15:48 (p028).
- **Already in the dataset, nothing new:** 2:286 (p007/p008 frames), 34:52 verse slide (p009; still no tafsir slide exists), 34:13 (p011/p014 with tafsir; p012 is the title «غريب المحاريب»), 23:50 (p022), 34:14 teasers (p023/p024), and p072-p080 (39:6, 18:74, «أوهام لغوية» title p076, 7:187 group; p079 is a background-only frame).
- **Not content:** p006 («في مكان سحيق» 22:31 teaser, title only, no verse/tafsir slide exists), p010 (broken render), p013 (black «عبيدو» wordmark).
- **Still absent from the captures:** the translated «منسأته» pages (5 languages) and any 34:52 tafsir.
