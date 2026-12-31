# every singing clip that could mouth each line of this take, with how much faster the footage must run
import json,sys
from cutdur import dur
T=sys.argv[1];P=T[0];A=json.load(open(f'ga-{P}a.json'));B=json.load(open(f'ga-{T}.json'))
SEG={l.split()[0]:float(l.split()[1]) for l in open(f'../seg{P}.txt') if l.strip()}
D={c:dur(c) for c in SEG if c!='S13'}
for k,o in enumerate(B):
  r=[]
  for c,z in SEG.items():
    z1=z+D.get(c,8.2)
    for x in A:
      if x['t']!=o['t']: continue
      n=[i for i,q in enumerate(x['c']) if z-.05<=q[0] and q[1]<z1+.1]
      if len(n)>=4 and n[0]==0: 
        n=n[-1];q=(x['c'][n][0]-x['c'][0][0])/max(.2,o['c'][n][0]-o['c'][0][0]);r.append((abs(q-1),f"{c}{'' if n==len(o['t'])-1 else '(first %d of %d)'%(n+1,len(o['t']))} x{q:.2f}"))
  print(k,o['t'][:7],'%.1f-%.1f'%(o['c'][0][0],o['c'][-1][1]),' '.join(y for _,y in sorted(r)) or '--')
