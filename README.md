# تَفَسَر

معرض آيات وتفسيرها من سلسلة عماد الغامدي.

الموقع المنشور: https://emadowado.github.io/tafsir/

المحتوى في `content/series.json` و`content/verses.json` و`content/assets/`. كل سلسلة شرائح قاعة واحدة، والآيات ذات `series: null` تبقى مستقلة. طريقة الإضافة في [HOW-TO-ADD.md](HOW-TO-ADD.md).

```bash
npm ci
npm run build
npm run preview
```

البناء يخرج موقعًا ثابتًا في `dist/`، وGitHub Pages ينشره من فرع `main` عبر workflow.
