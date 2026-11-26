# تَفَسَر

معرض آيات وتفسيرها من سلسلة عماد الغامدي.

الموقع المنشور: https://emadowado.github.io/tafsir/

حقل نجوم ثلاثي الأبعاد. المحتوى في `content/verses.json` و`content/series.json` و`content/word-meanings.json` و`content/scenes.json`. طريقة الإضافة في [HOW-TO-ADD.md](HOW-TO-ADD.md).

```bash
npm ci
npm run build
npm run preview
```

البناء يخرج موقعًا ثابتًا في `dist/`، وGitHub Pages ينشره من فرع `main` عبر workflow.
