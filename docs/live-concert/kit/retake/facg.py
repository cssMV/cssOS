import io,contextlib,sys,json
sys.argv=['x']
with contextlib.redirect_stdout(io.StringIO()): exec(open('cutg.py').read())
A,B=json.load(open(f'ga-{P}a.json')),json.load(open(f'ga-{T}.json'));J_=json.load(open(f'warp-{T}.json'));al=[]
for i,(q,n) in enumerate(zip(R,R[1:])):
  if q[1] in seg:
    a,b=float(q[0]),float(n[0]);t=np.arange(round(a*60),round(b*60))/60;g,_=tmap(q[1],t)
    for k,(x,y) in [(w['k'],(A[w['j']],B[w['k']])) for w in J_ if w['s']==q[1]]:
      o=[(ch,round(1e3*(np.interp(v[0],t,g)-u[0])),min(u[2],v[2])) for ch,u,v in zip(x['t'],x['c'],y['c']) if a<v[0]<b]
      if len(o)>2:
        al+=[m for _,m,s in o if s>.3];print(i,q[1],k,' '.join(f'{c}{m:+d}'+('' if s>.3 else '?') for c,m,s in o),'| median',int(np.median([m for _,m,_ in o])),'conf %.2f'%np.mean([s for *_,s in o]))
print('chars',len(al),'within 80ms %.0f%%'%(100*np.mean(np.abs(al)<=80)),'within 150 %.0f%%'%(100*np.mean(np.abs(al)<=150)))
