# python ep.py 3b  < edits: "@a b" removes entries starting in [a,b), following lines are inserted
import sys
T=sys.argv[1];L=[l.split('#')[0].split() for l in open(f'edl-{T}.txt') if l.strip()];N=[]
for l in sys.stdin:
  l=l.split()
  if not l: continue
  if l[0].startswith('@'): a,b=float(l[0][1:]),float(l[1]);L=[x for x in L if x[1]=='END' or not a<=float(x[0])<b]
  else: N.append(l)
L=sorted(L+N,key=lambda x:float(x[0]));open(f'edl-{T}.txt','w').write('\n'.join(' '.join(x) for x in L)+'\n')
