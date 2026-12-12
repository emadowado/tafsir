import fs from "node:fs";import path from "node:path";
const bad=/kashshaf|kashaf|razi|muqatil|الكشاف|الرازي|مقاتل/i;let n=0;
(function walk(d){for(const f of fs.readdirSync(d)){const p=path.join(d,f);if(fs.statSync(p).isDirectory()){if(p.includes("vendor"))continue;walk(p)}else if(/\.(js|html|json|css)$/.test(f)&&p.includes("new")||p.includes("data")){const t=fs.readFileSync(p,"utf8");if(!p.endsWith("quran.min.json")&&bad.test(t)){console.log("FORBIDDEN in",p);n++}}}})("dist");
process.exit(n?1:0);
