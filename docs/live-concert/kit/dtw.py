# line by line: align vocal of take 2 line to vocal of take 1 line (same words) by spectral shape; out: path t2->t1
import json,re,numpy as np,soundfile as sf
from scipy.signal import stft
from scipy.fftpack import dct
SR=16000;H=160
def load(p):
  import subprocess as sp
  return np.frombuffer(sp.check_output(['ffmpeg','-v','error','-i',p,'-ac','1','-ar',str(SR),'-f','f32le','-']),'f4')
def feat(x):
  f,t,Z=stft(x,SR,nperseg=512,noverlap=512-H);P=np.abs(Z)**2
  m=lambda f:2595*np.log10(1+f/700);e=np.linspace(m(120),m(7600),42);c=700*(10**(e/2595)-1)
  F=np.stack([np.clip(np.minimum((f-c[i])/(c[i+1]-c[i]),(c[i+2]-f)/(c[i+2]-c[i+1])),0,None) for i in range(40)])
  L=np.log(F@P+1e-7);C=dct(L,axis=0,norm='ortho')[1:14];E=np.log(P.sum(0)+1e-7)
  return C,E
def L(f):
  o=[]
  for s in json.load(open(f))['languages'][0]['sections']:
    for l in s['lines']:
      t=''.join(x['char'] for x in l['tokens'])
      if 'Music' in t:continue
      o.append(dict(t=re.sub(r'\W','',t),a=l['tokens'][0]['t_start']/1e3,b=l['tokens'][-1]['t_end']/1e3,tag=s['tag']))
  return o
def dtw(A,B):
  D=np.sqrt(((A[:,:,None]-B[:,None,:])**2).sum(0));n,m=D.shape;C=np.full((n+1,m+1),1e9);C[0,0]=0;T=np.zeros((n,m),'i1')
  for i in range(n):
    for j in range(m):
      c=(C[i,j]+D[i,j]*1.,C[i,j+1]+D[i,j]*1.15,C[i+1,j]+D[i,j]*1.15);k=int(np.argmin(c));C[i+1,j+1]=c[k];T[i,j]=k
  i,j=n-1,m-1;P=[]
  while i>=0 and j>=0:
    P.append((i,j));k=T[i,j];i,j=(i-1,j-1) if k==0 else (i-1,j) if k==1 else (i,j-1)
  return P[::-1],C[n,m]/(n+m)
