# whole-song forced alignment: words of the lyric sheet vs separated voice, subtitles only give the word order
import torch,torchaudio,json,sys,re,numpy as np,torchaudio.functional as TF
from pypinyin import lazy_pinyin
import dtw as d
torch.set_num_threads(3)
f,wav,out=sys.argv[1:4];L=d.L(f)
b=torchaudio.pipelines.MMS_FA;m=b.get_model();D=b.get_dict()
x=torch.tensor(d.load(wav).copy());C=16000*30;P=16000*2;E=[]
with torch.inference_mode():
  for i in range(0,len(x),C):
    a=max(0,i-P);z=min(len(x),i+C+P);w=x[a:z];w=w/(w.abs().max()+1e-6)
    if len(w)<4000: break
    e=torch.log_softmax(m(w[None])[0][0],-1);r=len(w)/len(e);s=round((i-a)/r);n=round((min(i+C,len(x))-i)/r);E.append(e[s:s+n])
em=torch.cat(E)
if em.shape[1]==len(D)-1: em=torch.cat([em,torch.zeros(len(em),1)],1)
T=[];own=[];st=D['*']
for k,l in enumerate(L):
  T.append(st);own.append(None)
  for j,p in enumerate(lazy_pinyin(l['t'])):
    for ch in re.sub('[^a-z]','',p.replace('ü','u').lower()): T.append(D[ch]);own.append((k,j))
T.append(st);own.append(None)
al,sc=TF.forced_align(em[None],torch.tensor([T],dtype=torch.int32),blank=0);sp=TF.merge_tokens(al[0],sc[0].exp());R=len(x)/16000/len(em)
O=[dict(t=l['t'],tag=l['tag'],sa=l['a'],sb=l['b'],c=[None]*len(l['t'])) for l in L]
assert len(sp)==len(T)
for s,o in zip(sp,own):
  if o:
    k,j=o;c=O[k]['c'][j];O[k]['c'][j]=[s.start*R,s.end*R,s.score*(s.end-s.start),s.end-s.start] if c is None else [c[0],s.end*R,c[2]+s.score*(s.end-s.start),c[3]+s.end-s.start]
for o in O: o['c']=[(round(c[0],3),round(c[1],3),round(float(c[2]/c[3]),2)) for c in o['c']]
json.dump(O,open(out,'w'),ensure_ascii=False)
print(f,'mean %.2f'%np.mean([c[2] for o in O for c in o['c']]))
for k,o in enumerate(O): print(k,o['t'][:8],'%.1f-%.1f'%(o['c'][0][0],o['c'][-1][1]),'sub %.1f-%.1f'%(o['sa'],o['sb']),'%.2f'%np.mean([c[2] for c in o['c']]))
