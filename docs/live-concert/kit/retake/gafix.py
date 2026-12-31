# lines the aligner is not sure of (choir over the voice): take the subtitle's word times when those look sane
import json,sys,re,numpy as np
T=sys.argv[1];G=json.load(open(f'ga-{T}.json'));A=json.load(open(f'ga-{T[0]}a.json'))
S=[[(x['t_start']/1e3,x['t_end']/1e3) for x in l['tokens'] if re.sub(r'\W','',x['char'])] for s in json.load(open(T+'.json'))['languages'][0]['sections'] for l in s['lines'] if 'Music' not in ''.join(x['char'] for x in l['tokens'])]
for k,(g,s) in enumerate(zip(G,S)):
  m=np.mean([c[2] for c in g['c']]);src=[x['c'][-1][0]-x['c'][0][0] for x in A if x['t']==g['t']] or [9]
  d=s[-1][0]-s[0][0]
  if m<.13 and len(s)==len(g['c']) and .55<d/src[0]<1.6:
    print(k,g['t'][:6],'%.2f'%m,'ga %.1f-%.1f -> sub %.1f-%.1f'%(g['c'][0][0],g['c'][-1][1],s[0][0],s[-1][1]));g['c']=[(a,b,.14) for a,b in s]
json.dump(G,open(f'ga-{T}.json','w'),ensure_ascii=False)
