import io,contextlib,sys,os
sys.argv=['x']
with contextlib.redirect_stdout(io.StringIO()): exec(open('cutg.py').read())
D='pv'+T;os.makedirs(D,exist_ok=True)
def one(i):
  q,n=R[i],R[i+1];a,b=float(q[0]),float(n[0]);p=path(q[1])
  if q[1] in seg: t=float(tmap(q[1],np.array([(a+b)/2-.02,(a+b)/2]))[0][1]-seg[q[1]]);g=J[i][4]
  else: t=J[i][5]+(b-a)/2*(1 if len(q)<4 or q[3]=='-' else (float(q[3])-float(q[2]))/(b-a));g=[x for x in J[i][4] if x.startswith('crop')]
  sp.run(['ffmpeg','-nostdin','-v','error','-y','-ss',f'{max(0,t):.2f}','-i',p,'-frames:v','1','-vf',','.join([x for x in g if x.startswith('crop')]+['scale=280:120','setsar=1']),f'{D}/{i:02d}.jpg'])
with ThreadPoolExecutor(6) as e: list(e.map(one,range(len(R)-1)))
sp.run(['ffmpeg','-nostdin','-v','error','-y','-framerate','1','-i',f'{D}/%02d.jpg','-vf','tile=7x13','-frames:v','1',f'sheet-{T}.jpg'])
