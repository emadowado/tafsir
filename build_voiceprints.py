
import json, numpy as np, glob, os
from common import *
MODEL = "wespeaker_en_voxceleb_resnet34_LM.onnx"
R = json.load(open("reciters.json"))
ex = load_extractor("models/" + MODEL, 4)
out = []
for k in sorted(R):
    if not os.path.isdir("audio/enroll/" + k):
        continue
    files = [f for f in sorted(glob.glob(f"audio/enroll/{k}/*.mp3")) if not f.endswith("001001.mp3")]
    E = [embed_file(ex, f)[0] for f in files]
    E = np.array([e for e in E if e is not None])
    c = E.mean(0); c /= np.linalg.norm(c)
    s = E @ c
    keep = s >= np.median(s) - 0.25
    E = E[keep]
    c = E.mean(0); c /= np.linalg.norm(c)
    out.append({"id": k, "name": R[k], "n": int(len(E)), "embedding": [round(float(x), 6) for x in c]})
    print(R[k], len(E), "of", len(files))
json.dump({"model": MODEL, "dim": len(out[0]["embedding"]), "reciters": out}, open("voiceprints.json", "w"), ensure_ascii=False)
print(len(out), os.path.getsize("voiceprints.json"))
