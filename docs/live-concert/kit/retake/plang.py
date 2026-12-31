# python plang.py 3b  -> edl-3b.txt : original film's cut list carried over to another take of the same song
import json,sys,re,glob,subprocess as sp,os
T=sys.argv[1];P=T[0];A=json.load(open(f'ga-{P}a.json'));B=json.load(open(f'ga-{T}.json'))
SEG={l.split()[0]:float(l.split()[1]) for l in open(f'../seg{P}.txt') if l.strip()}
def path(c): return f'../vd/v-{c}.mp4'
_d={}
def dur(c):
  if c not in _d: _d[c]=float(sp.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','stream=duration','-of','csv=p=0',path(c)]).split()[0])
  return _d[c]
E0=[l.split() for l in open(f'../edl{P}.txt') if l.strip()]
SONG=float(re.findall(r'time=00:(\d+):([\d.]+)',sp.run(['ffmpeg','-nostdin','-i',f'm/{T}.wav','-f','null','-'],capture_output=True,text=True).stderr)[-1][0])*60+float(re.findall(r'time=00:(\d+):([\d.]+)',sp.run(['ffmpeg','-nostdin','-i',f'm/{T}.wav','-f','null','-'],capture_output=True,text=True).stderr)[-1][1])
s0=lambda o:o['c'][0][0]
s1=lambda o:o['c'][-1][1]
# source index for every target line: n-th occurrence of the same words, extra repeats reuse the last one
seen={};SRC=[]
for o in B:
  c=[i for i,x in enumerate(A) if x['t']==o['t']];n=seen.get(o['t'],0);seen[o['t']]=n+1;SRC.append(c[min(n,len(c)-1)])
shots=[];x=[0.];y=[0.]
for k,j in enumerate(SRC):
  if s0(A[j])>x[-1]+.05: x+=[s0(A[j]),s1(A[j])];y+=[s0(B[k]),s1(B[k])]
x.append(float(E0[-1][0]));y.append(SONG)
import numpy as np
def norm(o):
  o=list(o);return [o[0] if o else '0','-',o[1] if len(o)>1 else '1',o[2] if len(o)>2 else '.5',o[3] if len(o)>3 else '.5']
for r,n in zip(E0,E0[1:]):
  a,b=float(r[0]),float(n[0]);c=r[1];sing=c in SEG
  if sing:
    li=[j for j in range(len(A)) if min(b,s1(A[j]))-max(a,s0(A[j]))>.62*(s1(A[j])-s0(A[j]))]
    tl=[k for j in li for k in [k for k,q in enumerate(SRC) if q==j][:1]]
    if not tl: print('no line for',c,a,b);continue
    ok=lambda k:.42<(A[SRC[k]]['c'][-1][0]-A[SRC[k]]['c'][0][0])/max(.2,B[k]['c'][-1][0]-B[k]['c'][0][0])<1.72
    bad=[k for k in tl if not ok(k)]
    if bad: print('too fast/slow, no mouth:',c,[(k,B[k]['t'][:5],round((A[SRC[k]]['c'][-1][0]-A[SRC[k]]['c'][0][0])/(B[k]['c'][-1][0]-B[k]['c'][0][0]),2)) for k in bad])
    tl=[k for k in tl if ok(k)]
    if not tl: shots.append(dict(sing=0,c='',a=0,b=0,w=0));continue
    li=[SRC[k] for k in tl];z0=SEG[c];z1=z0+dur(c)
    lead=min(.6,max(.12,s0(A[li[0]])-a));lead=min(lead,max(.02,s0(A[li[0]])-z0-.02));tail=min(1.2,max(-1.6,b-s1(A[li[-1]])));tail=min(tail,z1-s1(A[li[-1]])-.05)
    gr=[[tl[0]]]   # long rests between lines get pictures of their own
    for u,v in zip(tl,tl[1:]):
      gt=s0(B[v])-s1(B[u]);gs=s0(A[SRC[v]])-s1(A[SRC[u]])
      if gt>1.6 and gt>gs*1.6: gr.append([v])
      else: gr[-1].append(v)
    for g,q in enumerate(gr):
      shots.append(dict(sing=1,c=c,a=s0(B[q[0]])-(lead if g==0 else .2),b=s1(B[q[-1]])+(tail if g==len(gr)-1 else .12),tl=q,w=b-a,opt=norm(r[2:])))
  else:
    shots.append(dict(sing=0,c=c,a=float(np.interp(a,x,y)),b=float(np.interp(b,x,y)),w=b-a,opt=norm(r[2:])))
shots=[s for s in shots if s['c']]
json.dump(dict(song=SONG,src=SRC),open(f'plan-{T}.json','w'))
S=[s for s in shots if s['sing']]
for u,v in zip(S,S[1:]):
  if u['b']>v['a']:
    m=(s1(B[u['tl'][-1]])+s0(B[v['tl'][0]]))/2;u['b']=v['a']=m
# fill what is between the singing shots
used={};out=[];pool=[s['c'] for s in shots if not s['sing']]
VAR=[(1.3,.3,.4),(1.35,.6,.45),(1.25,.5,.6),(1.4,.4,.35)]
def ins(s): return float(s['opt'][0]) if s['opt'] and s['opt'][0]!='-' else 0.
def fill(g0,g1,cand):
  G=g1-g0
  if G<=0.02: return
  c=[dict(s) for s in cand]
  while len(c)>1 and G/len(c)<2.3:
    k=min(range(len(c)),key=lambda i:(c[i]['c'] not in used,ins(c[i])==0,c[i]['w'])) ;c.pop(k)
  last=g1>=SONG-.01;cap=lambda s:min(9.5,(min(dur(s['c'])-.08,float(s['opt'][1]) if s['opt'][1]!='-' else 99)-ins(s))/(.62 if last and s is c[-1] else .8))
  tries=0
  while (not c or sum(map(cap,c))<G) and tries<8:
    tries+=1;now=[q['c'] for q in c]
    q=min((p for p in ([z for z in dict.fromkeys(pool) if z not in now and any(s['c']==z and s['a']<g0+12 for s in shots if not s['sing']) and z!=pool[-1]] or [z for z in dict.fromkeys(pool) if z not in now])),key=lambda p:max([1/(abs(t-g0)+1) for t in used.get(p,[])]+[1/(abs(s['a']-g0)+1) for s in shots if s['c']==p and not s['sing'] and s['a']>g0]+[0]))
    h=dur(q);v=VAR[(len(out)+tries)%4];c.insert(len(c)-1 if last else len(c),dict(c=q,w=3.5,opt=[f'{max(0,min(h*.45,h-3.2)):.2f}','-']+list(map(str,v)),new=1))
  w=np.array([s['w'] for s in c],float);cp=np.array(list(map(cap,c)));D=w/w.sum()*G
  for _ in range(20):
    over=D>cp;
    if not over.any(): break
    ex=(D-cp)[over].sum();D[over]=cp[over];fr=~(D>=cp-1e-6)
    if not fr.any(): D*=G/D.sum();break
    D[fr]+=ex*D[fr]/D[fr].sum()
  if len(c)>1:
    lo=min(1.95,G/len(c)*.9);need=np.clip(lo-D,0,None).sum();D=np.maximum(D,lo)
    if need>0: sp_=D>lo+.3;D[sp_]-=need*(D[sp_]-lo)/(D[sp_]-lo).sum()
  t=g0
  for s,d in zip(c,D): o=list(s['opt']);e=min(ins(s)+d,dur(s['c'])-.06,float(o[1]) if o[1]!='-' else 99);o[1]=f'{e:.2f}';out.append([t,s['c']]+o+(['#new'] if s.get('new') else []));used.setdefault(s['c'],[]).append(t);t+=d
prev=0.;buf=[]
for s in shots:
  if not s['sing']: buf.append(s);continue
  if 0<s['a']-prev<1.3 and out:   # too short for a picture of its own: neighbour singing shots meet
    m=prev+(s['a']-prev)*.5;s['a']=m if s['a']-m<.7 else s['a']-.6
    g=s['a']
  else: fill(prev,s['a'],buf)
  out.append([s['a'],s['c']]);prev=s['b'];buf=[]
fill(prev,SONG,buf);out.append([SONG,'END'])
with open(f'edl-{T}.txt','w') as f:
  for r in out: f.write(' '.join([f'{r[0]:.3f}']+[str(z) for z in r[1:] if z!='#new'])+(' #new' if '#new' in r else '')+'\n')
for r,n in zip(out,out[1:]): print('%.1f %.1fs %s %s'%(r[0],n[0]-r[0],r[1],' '.join(map(str,r[2:]))),'<<' if r[1] in SEG else '')
