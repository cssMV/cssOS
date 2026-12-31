# where the two takes breathe differently: offset between footage time and song time jumps -> good place to cut to a closer framing
import json,sys
T=sys.argv[1];P=T[0];A=json.load(open(f'ga-{P}a.json'));B=json.load(open(f'ga-{T}.json'));W=json.load(open(f'warp-{T}.json'))
for w in W:
  x,y=A[w['j']],B[w['k']];n=len(x['c']);o=[]
  for i in range(1,n):
    da=x['c'][i][0]-x['c'][i-1][0];db=y['c'][i][0]-y['c'][i-1][0]
    if da>1.9*db+.25 or db>2*da+.45: o.append(f"{y['t'][i-1]}|{y['t'][i]} at {y['c'][i][0]:.2f} (footage {da:.2f}s, song {db:.2f}s)")
  if o: print(w['s'],w['k'],'; '.join(o))
