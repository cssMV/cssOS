import warnings;warnings.filterwarnings('ignore')
import numpy as np,json,re
from numba import njit
import dtw as d
d.feat.__globals__['np']=np
def feat(x):
  f,t,Z=d.stft(x.astype('f8'),d.SR,nperseg=640,noverlap=640-d.H);P=np.abs(Z)**2
  m=lambda f:2595*np.log10(1+f/700);e=np.linspace(m(150),m(7000),38);c=700*(10**(e/2595)-1)
  F=np.stack([np.clip(np.minimum((f-c[i])/(c[i+1]-c[i]),(c[i+2]-f)/(c[i+2]-c[i+1])),0,None) for i in range(36)])
  M=np.einsum('ij,jk->ik',F,P);L=np.log(M+1e-6);C=d.dct(L,axis=0,norm='ortho')[1:13];return C,np.log(P.sum(0)+1e-6)
@njit
def go(D,pen):
  n,m=D.shape;C=np.full((n+1,m+1),1e9);C[0,0]=0;T=np.zeros((n,m),np.int8)
  for i in range(n):
    for j in range(m):
      a=C[i,j]+D[i,j];b=C[i,j+1]+D[i,j]+pen;c=C[i+1,j]+D[i,j]+pen;k=0;v=a
      if b<v:v=b;k=1
      if c<v:v=c;k=2
      C[i+1,j+1]=v;T[i,j]=k
  P=[];i=n-1;j=m-1
  while i>=0 and j>=0:
    P.append((i,j));k=T[i,j]
    if k==0:i-=1;j-=1
    elif k==1:i-=1
    else:j-=1
  return P[::-1],C[n,m]/(n+m)
import os,glob
T=os.environ['TK'];P=T[0];A=json.load(open(f'ga-{P}a.json'));B=json.load(open(f'ga-{T}.json'))
Ca,Ea=feat(d.load(f'{P}a-vox.wav'));Cb,Eb=feat(d.load(f'{T}-vox.wav'))
def ref(E):return np.percentile(E,95)
def block(C,E,a,b):
  i,j=int(a*100),int(b*100);X=C[:,i:j];X=(X-X.mean(1,keepdims=True))/(X.std(1,keepdims=True)+1e-6)
  e=np.clip((E[i:j]-ref(E))/2.2+1.5,-2,1.5);dx=np.gradient(X,axis=1)*1.5
  return np.vstack([X*.8,dx*.8,np.tile(e*1.6,(4,1))/2])

SEG={l.split()[0]:(float(l.split()[1]),float(l.split()[2])) for l in open(f'../seg{P}.txt') if l.strip()}
R=[l.split('#')[0].split() for l in open(f'edl-{T}.txt') if l.strip()];out=[]
from cutdur import dur
for r,n in zip(R,R[1:]):
  c=r[1]
  if c not in SEG: continue
  a,b=float(r[0]),float(n[0]);z0=SEG[c][0];z1=z0+dur(c)
  for k,o in enumerate(B):
    q=o['c'];ov=min(b,q[-1][1])-max(a,q[0][0])
    if ov<.25: continue
    cand=[j for j,x in enumerate(A) if x['t']==o['t'] and min(z1,x['c'][-1][1])-max(z0,x['c'][0][0])>.4*(x['c'][-1][1]-x['c'][0][0])]
    if not cand: print('!! no words for',c,k,o['t'],'%.1f'%q[0][0],'overlap %.1f'%ov);continue
    j=max(cand,key=lambda j:min(z1,A[j]['c'][-1][1])-max(z0,A[j]['c'][0][0]));p=A[j]['c']
    nx=lambda Z,k,d_:min(1.1,(Z[k+1]['c'][0][0]-Z[k]['c'][-1][1])/2) if k+1<len(Z) else 1.1
    pv=lambda Z,k:min(.6,(Z[k]['c'][0][0]-Z[k-1]['c'][-1][1])/2) if k else .6
    a0,a1=p[0][0]-max(.03,pv(A,j)),p[-1][1]+max(.03,nx(A,j,0));b0,b1=q[0][0]-max(.03,pv(B,k)),q[-1][1]+max(.03,nx(B,k,0))
    X,Y=block(Ca,Ea,a0,a1),block(Cb,Eb,b0,b1);D=np.sqrt(((X[:,:,None]-Y[:,None,:])**2).sum(0))
    # char onsets of both singers, only where both alignments are trustworthy
    g=[(v[0],u[0]) for u,v in zip(p,q) if min(u[2],v[2])>.05] or [(q[0][0],p[0][0])]
    c2=[g[0][0]-9]+[x for x,_ in g]+[max(q[-1][1],g[-1][0]+.05)];c1=[g[0][1]-9]+[y for _,y in g]+[max(p[-1][1],g[-1][1]+.05)]
    tb=np.arange(Y.shape[1])/100+b0;pr=np.interp(tb,c2,c1);pr=np.where(tb>c2[-1],c1[-1]+tb-c2[-1],pr)
    dv=np.abs((np.arange(X.shape[1])/100+a0)[:,None]-pr[None]);PP,cst=go(D+6*np.clip(dv-.1,0,None),.9);PP=np.array(PP)
    ta=np.array([PP[PP[:,1]==i][:,0].mean() for i in range(Y.shape[1])]);w_=np.hanning(15);w_/=w_.sum();sm=np.convolve(np.pad(ta,7,'edge'),w_,'valid')
    out.append(dict(s=c,k=k,j=j,b0=b0,t1=(sm/100+a0).round(4).tolist()));sp=np.gradient(sm)
    print(c,k,j,o['t'][:6],'%.1f<-%.1f'%(q[0][0],p[0][0]),'match %.2f rand %.2f'%(D[ta.astype(int),np.arange(len(ta))].mean(),np.median(D)),'speed',np.percentile(sp,[10,50,90]).round(2))
json.dump(out,open(f'warp-{T}.json','w'))
