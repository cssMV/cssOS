import subprocess as sp,glob,json,sys,os,numpy as np
from concurrent.futures import ThreadPoolExecutor
T=os.environ['TK'];P=T[0];OUT='cut'+T;os.makedirs(OUT,exist_ok=True)
seg={l.split()[0]:float(l.split()[1]) for l in open(f'../seg{P}.txt') if l.strip()}
def path(c): return f'../vd/v-{c}.mp4'
def pr(p): s=json.loads(sp.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','stream=width,height,duration','-of','json',p]))['streams'][0];return s['width'],s['height'],float(s['duration'])
W={}
for w in json.load(open(f'warp-{T}.json')):
  if all(x['k']!=w['k'] for x in W.setdefault(w['s'],[])): W[w['s']].append(w)
def tmap(c,t):   # song time ♪2 -> song time ♪1, slopes limited so the hall never freezes or races
  xs,ys=[],[]
  for w in sorted(W[c],key=lambda w:w['b0']): xs+=[w['b0']+i/100 for i in range(len(w['t1']))];ys+=w['t1']
  xs,ys=np.array(xs),np.array(ys);r=np.interp(t,xs,ys);r=np.where(t<xs[0],ys[0]-(xs[0]-t),r);r=np.where(t>xs[-1],ys[-1]+(t-xs[-1]),r)
  h=1/60;lo,hi=.45*h,2*h;f=r.copy();b=r.copy()
  for i in range(1,len(r)): f[i]=min(max(r[i],f[i-1]+lo),f[i-1]+hi)
  for i in range(len(r)-2,-1,-1): b[i]=max(min(r[i],b[i+1]-lo),b[i+1]-hi)
  g=(f+b)/2;return g,np.abs(g-r)
R=[l.split('#')[0].split() for l in open(f'edl-{T}.txt') if l.strip()];J=[]
for i,(r,n) in enumerate(zip(R,R[1:])):
  a,b=round(float(r[0])*60),round(float(n[0])*60);N=b-a;c=r[1];p=path(c);w,h,d=pr(p)
  fl=lambda k,df:float(r[k]) if len(r)>k and r[k]!='-' else df
  z,cx,cy=fl(4,1),fl(5,.5),fl(6,.5);ch=h/z;cw=min(w,ch*7/3);ch=cw*3/7
  geo=[f'crop={int(cw)//2*2}:{int(ch)//2*2}:{int((w-cw)*cx)}:{int((h-ch)*cy)}','scale=2520:1080:flags=lanczos','setsar=1'];mi='minterpolate=fps=60:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1'
  if c in seg:
    s1,dev=tmap(c,np.arange(a,b)/60);s1=s1-seg[c]
    if s1[0]<0 or s1[-1]>d-.03: print('RANGE',i,c,'%.2f %.2f of %.2f'%(s1[0],s1[-1],d))
    J.append((i,N,'sing',p,geo,s1,mi));print(i,c,'%.2f-%.2f'%(a/60,b/60),'src %.2f-%.2f/%.2f'%(s1[0],s1[-1],d),'limit moved ms p95 %.0f'%(np.percentile(dev,95)*1e3))
  else:
    ss=fl(2,0);end=fl(3,None) if len(r)>3 and r[3]!='-' else min(d-.06,ss+N/60);sp_=(end-ss)/(N/60)
    if len(r)==5 and r[3]!='-': geo=geo
    f=([f'setpts=PTS/{sp_:.5f}',mi] if sp_<.985 else ['fps=60'])+geo+['tpad=stop_mode=clone:stop_duration=1']
    if a==0:f.append('fade=t=in:st=0:d=2')
    if n[1]=='END':f.append(f'fade=t=out:st={N/60-3.5:.2f}:d=3.3')
    J.append((i,N,'x',p,f,ss,None));print(i,c,'%.2f-%.2f'%(a/60,b/60),'x%.2f'%sp_)
enc=lambda i:['-r','60','-c:v','libx264','-preset','medium','-crf','17','-g','120','-threads','2','-pix_fmt','yuv420p','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709',f'{OUT}/{i:02d}.mp4']
def go(j):
  i,N,k,p,f,s,mi=j
  if k=='x':
    q=sp.run(['ffmpeg','-nostdin','-v','error','-y','-ss',str(s),'-i',p,'-an','-vf',','.join(f)+',format=yuv420p','-frames:v',str(N)]+enc(i),capture_output=True,text=True);e=q.stderr
  else:
    s=np.clip(s,0,None);s0=max(0,int(s[0]*30-2)/30);FS=2520*1080*3//2
    D=sp.Popen(['ffmpeg','-nostdin','-v','error','-ss',f'{s0:.5f}','-t',f'{s[-1]-s0+.3:.3f}','-i',p,'-an','-vf',','.join([mi]+f)+',format=yuv420p,tpad=stop_mode=clone:stop_duration=1','-f','rawvideo','-'],stdout=sp.PIPE)
    E=sp.Popen(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pix_fmt','yuv420p','-s','2520x1080','-r','60','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-i','-']+enc(i),stdin=sp.PIPE)
    have=-1;cur=b''
    for t in s:
      want=int(round((t-s0)*60))
      while have<want:
        x=D.stdout.read(FS)
        if len(x)<FS:break
        cur=x;have+=1
      E.stdin.write(cur)
    E.stdin.close();E.wait();D.stdout.close();D.wait();e=''
  n=int(sp.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','stream=nb_frames','-of','csv=p=0',f'{OUT}/{i:02d}.mp4']).strip() or 0)
  print('BAD' if n!=N or e else 'ok',i,n,N,e[:150],flush=True)
if len(sys.argv)>1:
  J=[j for j in J if sys.argv[1]=='all' or str(j[0]) in sys.argv[1].split(',')];J.sort(key=lambda j:-(j[2]=='sing'))
  with ThreadPoolExecutor(int(os.environ.get('NP','4'))) as e: list(e.map(go,J))
  print('DONE')
