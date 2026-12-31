# move cut points so no singing shot needs footage from before its first or after its last frame
import io,contextlib,sys,os
sys.argv=['x']
with contextlib.redirect_stdout(io.StringIO()): exec(open('cutg.py').read())
new={}
for i,(q,n) in enumerate(zip(R,R[1:])):
  if q[1] in seg:
    a,b=float(q[0]),float(n[0]);t=np.arange(round(a*60),round(b*60))/60;s=tmap(q[1],t)[0]-seg[q[1]];d=pr(path(q[1]))[2];ok=np.where((s>=0)&(s<=d-.04))[0]
    if ok[0]>0:
      if q[1]==R[i-1][1]: print('same clip before',i,q[1])
      new[i]=a+ok[0]/60
    if ok[-1]<len(t)-1: new[i+1]=t[ok[-1]]
for i,v in new.items(): print(R[i][1],R[i][0],'-> %.3f'%v);R[i][0]='%.3f'%v
open(f'edl-{T}.txt','w').write('\n'.join(' '.join(x) for x in R)+'\n')
