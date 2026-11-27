import torch, torchaudio, soundfile as sf, json, re
import torchaudio.functional as F, torchaudio.transforms as T
S='/private/tmp/claude-502/-Users-john-hartnup-crab/4e1e28fb-46bc-4043-8565-4f3996ee6da4/scratchpad/'
tl=json.load(open('/Users/john.hartnup/crab/public/timeline.json'))
b=torchaudio.pipelines.WAV2VEC2_ASR_BASE_960H
model=b.get_model().eval(); labels=b.get_labels(); d={c:i for i,c in enumerate(labels)}
v,sr=sf.read(S+'vocals.wav'); v=v.mean(1).astype('float32')
W=T.Resample(sr,16000)(torch.from_numpy(v)[None])
def norm(t):
    t=re.sub(r'\([^)]*\)',lambda m:m.group(0)[1:-1],t)
    return [x for x in re.sub(r"[^A-Za-z' ]",' ',t).upper().split() if x]
PRE=0.5
out=[]
for s in tl['sections']:
    if not s['lines'] or s['id'] in('badada',): continue
    a=max(0,s['start']-PRE); e=s['end']
    seg=W[:,int(a*16000):int(e*16000)]
    words=[];owner=[]
    for i,l in enumerate(s['lines']):
        for x in norm(l['text']): words.append(x);owner.append(i)
    toks=[];tw=[]
    for wi,x in enumerate(words):
        for ch in x:
            if ch in d: toks.append(d[ch]);tw.append(wi)
        if wi<len(words)-1: toks.append(d['|']);tw.append(-1)
    with torch.no_grad(): em,_=model(seg)
    em=torch.log_softmax(em,-1)
    if em.shape[1]<len(toks)*1.2: print('skip too short',s['id']);continue
    al,sc=F.forced_align(em,torch.tensor([toks],dtype=torch.int32),blank=0)
    sp=F.merge_tokens(al[0],sc[0].exp()); fr=seg.shape[1]/em.shape[1]/16000
    st={};en={};cf={}
    for p,wi in zip(sp,tw):
        if wi<0: continue
        st[wi]=min(st.get(wi,1e9),a+p.start*fr); en[wi]=max(en.get(wi,0),a+p.end*fr); cf.setdefault(wi,[]).append(p.score)
    for i,l in enumerate(s['lines']):
        ws=[k for k in range(len(words)) if owner[k]==i]
        c=sum(sum(cf[k])/len(cf[k]) for k in ws)/len(ws)
        out.append({"section":s['id'],"text":l['text'],"cur":[l['start'],l['end']],"start":round(st[ws[0]],2),"end":round(en[ws[-1]],2),"conf":round(c,2)})
        print(f"{s['id']:8s} cur {l['start']:7.2f}-{l['end']:7.2f} ali {out[-1]['start']:7.2f}-{out[-1]['end']:7.2f} conf {c:.2f} {l['text'][:30]}")
json.dump(out,open(S+'aligned2.json','w'),indent=1)
