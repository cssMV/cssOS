import sys,torch,subprocess as sp,numpy as np,soundfile as sf,time
from demucs.pretrained import get_model
from demucs.apply import apply_model
m=get_model('htdemucs');d='mps' if torch.backends.mps.is_available() else 'cpu'
r=sp.check_output(['ffmpeg','-v','error','-i',sys.argv[1],'-ac','2','-ar','44100','-f','f32le','-']);w=torch.tensor(np.frombuffer(r,'f4').reshape(-1,2).T.copy())
t=time.time();mu,sd=w.mean(),w.std()
o=apply_model(m,((w-mu)/sd)[None],device=d,overlap=.25,shifts=2)[0][m.sources.index('vocals')]*sd+mu
sf.write(sys.argv[2],o.mean(0).cpu().numpy(),44100);print(d,time.time()-t)
