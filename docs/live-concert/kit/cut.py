# python3 cut.py 2|3 [all|idx,idx]   edl line: start clip [in] [zoom] [cx] [cy]; a scene that is too short is slowed down
import subprocess as sp,glob,sys,json
from concurrent.futures import ThreadPoolExecutor
P=sys.argv[1];O=f'cut{P}';sp.run(['mkdir','-p',O])
seg={l.split()[0]:list(map(float,l.split()[1:3])) for l in open(f'seg{P}.txt') if l.strip()}
def path(c): return (sorted(glob.glob(f'vd/v-{c}.mp4'),key=lambda f:__import__('os').path.getmtime(f)) or [None])[-1]
def pr(p): return json.loads(sp.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','stream=width,height,duration','-of','json',p]))['streams'][0]
R=[l.split() for l in open(f'edl{P}.txt') if l.strip()];J=[];miss=[]
for i,(r,n) in enumerate(zip(R,R[1:])):
  a,b=round(float(r[0])*60),round(float(n[0])*60);N=b-a;c=r[1];p=path(c)
  if not p: miss.append(c);continue
  m=pr(p);w,h,d=m['width'],m['height'],float(m['duration']);z=float(r[3]) if len(r)>3 else 1;cx=float(r[4]) if len(r)>4 else .5;cy=float(r[5]) if len(r)>5 else .5
  sing=c in seg
  ss=a/60-seg[c][0] if sing else float(r[2])
  ch=h/z;cw=min(w,ch*7/3);ch=cw*3/7;f=[];need=N/60;slow=False;sp_=1
  if ss<-.001: print('NEG',i,c,ss)
  if ss+need>d-.03:
    if sing: print('SHORT',i,c,round(ss+need-d,3))
    else: slow=True;sp_=(d-.06-ss)/need
  if slow:
    f+=[f'setpts=PTS/{sp_:.5f}','minterpolate=fps=60:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1']
    if sp_<.7: print('VERYSLOW',i,c,round(sp_,2))
  else: f.append('fps=60')
  f+=[f'crop={int(cw)//2*2}:{int(ch)//2*2}:{int((w-cw)*cx)}:{int((h-ch)*cy)}','scale=2520:1080:flags=lanczos','setsar=1','tpad=stop_mode=clone:stop_duration=1']
  if a==0: f.append('fade=t=in:st=0:d=2')
  if n[1]=='END': f.append(f'fade=t=out:st={N/60-3.2:.2f}:d=3')
  if len(sys.argv)>2: print(i,c,'%.2f-%.2f'%(a/60,b/60),'in %.2f'%ss,'x%.2f'%sp_ if slow else '',flush=True)
  J.append((slow,['ffmpeg','-nostdin','-v','error','-y','-ss',f'{max(ss,0):.4f}','-i',p,'-an','-vf',','.join(f)+',format=yuv420p','-frames:v',str(N),'-r','60','-c:v','libx264','-preset','medium','-crf','17','-g','120','-threads','2','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709',f'{O}/{i:02d}.mp4'],i,N))
print('missing',len(set(miss)),*sorted(set(miss)))
if len(sys.argv)>2:
  J=[j for j in J if sys.argv[2]=='all' or str(j[2]) in sys.argv[2].split(',')];J.sort(key=lambda j:-j[0])
  def go(j):
    q=sp.run(j[1],capture_output=True,text=True)
    n=int(sp.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','stream=nb_frames','-of','csv=p=0',f'{O}/{j[2]:02d}.mp4']).strip() or 0)
    if n!=j[3] or q.stderr: print('BAD',j[2],n,j[3],q.stderr[:200],flush=True)
  with ThreadPoolExecutor(6) as e: list(e.map(go,J))
  print('DONE',len(J))
