import { BASE } from "./data.js";

const V = `${BASE}/assets/vendor/tesseract`;
let loader;
function loadScript() {
  loader ||= new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve(window.Tesseract);
    const s = document.createElement("script");
    s.src = `${V}/tesseract.min.js`;
    s.onload = () => resolve(window.Tesseract);
    s.onerror = () => reject(new Error("tesseract"));
    document.head.append(s);
  });
  return loader;
}

async function downscale(file) {
  const bmp = await createImageBitmap(file);
  const max = 2000;
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

export async function ocrImage(file, onProgress) {
  onProgress(0.02, "تحميل محرك القراءة");
  const T = await loadScript();
  const canvas = await downscale(file);
  const worker = await T.createWorker("ara", 1, {
    workerPath: `${V}/worker.min.js`,
    corePath: `${V}/core`,
    langPath: `${V}/lang`,
    workerBlobURL: false,
    gzip: true,
    logger: (m) => {
      if (m.status === "recognizing text") onProgress(0.2 + 0.8 * m.progress, "قراءة النص");
      else if (m.status === "loading language traineddata") onProgress(0.05 + 0.1 * m.progress, "تحميل نموذج العربية");
      else if (m.status === "initializing api") onProgress(0.18, "تهيئة المحرك");
    }
  });
  try {
    const { data } = await worker.recognize(canvas);
    return data.text || "";
  } finally {
    await worker.terminate();
  }
}
