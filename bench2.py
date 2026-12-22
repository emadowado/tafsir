
import json, numpy as np, glob, os, sys, itertools
from common import *
R=json.load(open('reciters.json'))
keys=sorted(k for k in R if os.path.isdir('audio/enroll/'+k))
models=sys.argv[1:]
cache={}
for m in models:
    ex=load_extractor('models/'+m,4)
    en={}; te={}
    for k in keys:
        en[k]={os.path.basename(f): embed_file(ex,f)[0] for f in sorted(glob.glob(f'audio/enroll/{k}/*.mp3'))}
        te[k]={os.path.basename(f): embed_file(ex,f) for f in sorted(glob.glob(f'audio/test/{k}/*.mp3'))}
    cache[m]=(en,te)
np.save('cache_keys.npy', np.array(keys))

def run(ms, enroll_drop_basmala=True, outlier=True):
    # build prints
    VP={}
    for m in ms:
        en,_=cache[m]; V=[]
        for k in keys:
            items=[(f,v) for f,v in en[k].items() if v is not None and not (enroll_drop_basmala and f=='001001.mp3')]
            E=np.array([v for _,v in items])
            if outlier and len(E)>3:
                c=E.mean(0); c/=np.linalg.norm(c)
                s=E@c
                med=np.median(s)
                keep=s>=med-0.25
                E=E[keep]
            c=E.mean(0); V.append(c/np.linalg.norm(c))
        VP[m]=np.array(V)
    rows=[]
    _,te0=cache[ms[0]]
    for k in keys:
        for f,(v0,dur) in te0[k].items():
            if v0 is None: continue
            sc=np.zeros(len(keys))
            for m in ms:
                v=cache[m][1][k][f][0]
                sc+= VP[m]@v
            sc/=len(ms)
            o=np.argsort(-sc)
            rows.append(dict(true=k,f=f,pred=keys[o[0]],s1=sc[o[0]],s2=sc[o[1]],second=keys[o[1]],dur=dur,correct=keys[o[0]]==k, rank=int(np.where(o==keys.index(k))[0][0])))
    return rows

for ms in [ (m,) for m in models] + list(itertools.combinations(models,2)) + [tuple(models)]:
    rows=run(ms)
    ok=[r for r in rows if r['correct']]
    acc=len(ok)/len(rows)
    long=[r for r in rows if r['dur']>=3]
    print(f"{'+'.join(x[:14] for x in ms):50s} n={len(rows)} top1={acc:.3f} top1(dur>=3s)={np.mean([r['correct'] for r in long]):.3f} of {len(long)}")
    for r in rows:
        if not r['correct']:
            print(f"    WRONG {r['f']} {R[r['true']]} -> {R[r['pred']]} s1={r['s1']:.3f} rank={r['rank']} dur={r['dur']:.1f}")
    if len(ms)>1:
        json.dump([{**r,'s1':float(r['s1']),'s2':float(r['s2'])} for r in rows], open('rows_'+'+'.join(x[:10] for x in ms)+'.json','w'), ensure_ascii=False)
