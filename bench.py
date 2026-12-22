
import os, sys, json, glob, time, numpy as np
from common import *
R = json.load(open("reciters.json"))
models = sys.argv[1:]
test_mode = os.environ.get("TESTMODE", "ayah")  # ayah | file
keys = sorted([k for k in R if os.path.isdir("audio/enroll/"+k)])
for m in models:
    ex = load_extractor("models/"+m, threads=4)
    # enrollment
    vp = {}; enroll_embs = {}
    t0=time.time()
    for k in keys:
        es=[]
        for f in sorted(glob.glob(f"audio/enroll/{k}/*.mp3")):
            v,_ = embed_file(ex, f)
            if v is not None: es.append(v)
        enroll_embs[k]=np.array(es)
        v=np.mean(es,axis=0); vp[k]=v/np.linalg.norm(v)
    M = np.array([vp[k] for k in keys])
    # similarity between reciters
    S = M@M.T; np.fill_diagonal(S,0)
    rows=[]
    for k in keys:
        files = sorted(glob.glob(f"audio/test/{k}/*.mp3"))
        for f in files:
            v,dur = embed_file(ex,f)
            if v is None: continue
            sc = M@v
            order = np.argsort(-sc)
            top = keys[order[0]]
            rows.append(dict(true=k, pred=top, s1=float(sc[order[0]]), s2=float(sc[order[1]]), second=keys[order[1]], correct=top==k, dur=dur, f=os.path.basename(f), true_score=float(sc[keys.index(k)])))
    acc = np.mean([r["correct"] for r in rows])
    qaf=[r for r in rows if r["f"]=="050016.mp3"]
    qacc=np.mean([r["correct"] for r in qaf])
    cs=[r["s1"] for r in rows if r["correct"]]; ws=[r["s1"] for r in rows if not r["correct"]]
    print(f"\n=== {m}  enroll {time.time()-t0:.0f}s  reciters={len(keys)} tests={len(rows)}  top1={acc:.3f}  qaf16 top1={qacc:.3f} ({sum(r['correct'] for r in qaf)}/{len(qaf)})")
    print(f"correct s1: min {min(cs):.3f} p5 {np.percentile(cs,5):.3f} median {np.median(cs):.3f}; wrong preds: {len(ws)} " + (f"max {max(ws):.3f}" if ws else ""))
    print("max inter-reciter sim:", round(float(S.max()),3), [(R[keys[i]],R[keys[j]],round(float(S[i,j]),3)) for i,j in zip(*np.where(np.triu(S,1)>np.percentile(S[np.triu_indices(len(keys),1)],98)))])
    for r in rows:
        if not r["correct"]:
            print(f"  WRONG {r['f']} true={R[r['true']]} pred={R[r['pred']]} s1={r['s1']:.3f} true_score={r['true_score']:.3f} dur={r['dur']:.1f}")
    json.dump(rows, open(f"bench_{m}.json","w"), ensure_ascii=False)
