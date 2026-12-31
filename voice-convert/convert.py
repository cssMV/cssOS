"""Change the singer of a finished song, keep melody and timing.
convert.py song ref_song ref_start ref_end shift outprefix [clip_start clip_end] [steps]
ref_start = auto picks the best 18 s of the reference voice; shift = auto matches the median pitch (semitones)."""
import sys,os,time,subprocess as sp,numpy as np,torch,soundfile as sf
os.environ.setdefault('HF_HOME','/srv/svc/hf');sys.path.insert(0,'/srv/svc/repo');os.chdir('/srv/svc/repo')
torch.set_num_threads(8)
song,ref,rs,re_,shift,out=sys.argv[1:7];
clip=list(map(float,sys.argv[7:9]));steps=int(sys.argv[9]) if len(sys.argv)>9 else 32
def dec(f,sr,ch,a=None,b=None):
    c=['ffmpeg','-nostdin','-v','error']+(['-ss',str(a),'-t',str(b-a)] if a is not None else [])+['-i',f,'-ac',str(ch),'-ar',str(sr),'-f','f32le','-']
    return np.frombuffer(sp.check_output(c),'f4').reshape(-1,ch).T.copy()
T=time.time();log=lambda *a:print('%.0fs'%(time.time()-T),*a,flush=True)
def pick(v):
    x=v.mean(0);h=4410;e=np.sqrt((x[:len(x)//h*h].reshape(-1,h)**2).mean(1));on=(e>.25*np.percentile(e,95)).astype(float)
    n=min(180,len(on));k=int(np.convolve(on,np.ones(n),'valid').argmax());return k/10,(k+n)/10
def sep(f):
    c='/srv/svc/work/'+os.path.splitext(os.path.basename(f))[0]+'.sep.npz'
    if os.path.exists(c):
        try: d=np.load(c);return d['v'],d['i']
        except Exception: os.remove(c)          # unreadable cache: separate again
    from demucs.pretrained import get_model
    from demucs.apply import apply_model
    m=get_model('htdemucs');w=torch.tensor(dec(f,44100,2));mu,sd=w.mean(),w.std()
    v=(apply_model(m,((w-mu)/sd)[None],device='cpu',overlap=.25,shifts=2)[0][m.sources.index('vocals')]*sd).numpy()
    i=w.numpy()-v;
    with open(c+'.part','wb') as o: np.savez(o,v=v,i=i)
    os.replace(c+'.part',c);return v,i          # a cut-off write never looks like a finished cache
v,inst=sep(song);log('separated song');rv,_=sep(ref);log('separated ref')
if len(clip)==2: s,e=[int(c*44100) for c in clip];v,inst=v[:,s:e],inst[:,s:e]
import librosa
from preprocess.tools.f0_extraction import RMVPE
if rs=='auto': rs,re_=pick(rv)
rs,re_=float(rs),float(re_)
rs24=lambda x:librosa.resample(x.mean(0),orig_sr=44100,target_sr=24000).astype('f4')
pt=rs24(rv[:,int(rs*44100):int(re_*44100)]);gt=rs24(v);pt=pt*(.15/np.sqrt((pt**2).mean()))
R=RMVPE('/srv/svc/w/rmvpe.pt',False,'cpu')
def f0(x):
    a=librosa.resample(x,orig_sr=24000,target_sr=16000);f=R.infer_from_audio(a,thred=.03)
    n=int(np.ceil(len(x)/480));t=np.arange(n)*.02;k=np.minimum((t*100).round().astype(int),len(f)-1);f=f[k].astype('f4')
    e=librosa.feature.rms(y=x,frame_length=1920,hop_length=480)[0][:n];e=np.pad(e,(0,n-len(e)));f[e<.004]=0;return f
pf,gf=f0(pt),f0(gt)
if not (pf>0).any() or not (gf>0).any(): sys.exit('no singing found in the '+('song' if (pf>0).any() else 'reference'))
med=lambda f:np.median(f[f>0]);shift=int(np.round(12*np.log2(med(pf)/med(gf)))) if shift=='auto' else int(shift);log('f0 median ref %.0f song %.0f auto shift %.1f used %d'%(med(pf),med(gf),12*np.log2(med(pf)/med(gf)),shift))
from cli.inference_svc import build_model
from soulxsinger.utils.file_utils import load_config
c=load_config('soulxsinger/config/soulxsinger.yaml');m=build_model('/srv/svc/w/model-svc.pt',c,'cpu');log('model')
th=lambda a:torch.from_numpy(a)[None]
with torch.inference_mode(): g,_=m.infer(pt_wav=th(pt),gt_wav=th(gt),pt_f0=th(pf),gt_f0=th(gf),auto_shift=False,pitch_shift=shift,n_steps=steps,cfg=3.0)
g=g.squeeze().float().numpy();log('converted',len(g)/24000,'s');log('RESULT shift=%d ref=%.1f-%.1f'%(shift,rs,re_))
of=f0(g.astype('f4'));k=min(len(of),len(gf));o=(of[:k]>0)&(gf[:k]>0);d=12*np.log2(of[:k][o]/gf[:k][o])-shift
log('pitch check: median error %.2f semitone, within 0.5: %.0f%%'%(np.median(np.abs(d)),100*(np.abs(d)<.5).mean()))
import pedalboard as pb
g=librosa.resample(g,orig_sr=24000,target_sr=44100).astype('f4');n=inst.shape[1];g=np.pad(g,(0,max(0,n-len(g))))[:n]
vm=v.mean(0)
def gate(src,sr=44100):                      # 1 where the original sings, 0 where it is silent: the model can invent a held note there
    h=sr//50;k=len(src)//h+1;e=np.sqrt((np.pad(src,(0,k*h-len(src))).reshape(k,h)**2).mean(1))
    on=(np.convolve(e>.03*np.percentile(e,95),np.ones(17),'same')>0).astype(float)   # keep 0.16 s on both sides
    on=np.convolve(np.pad(on,3,'edge'),np.ones(7)/7,'valid')                          # 0.14 s fade
    return np.interp(np.arange(len(src)),(np.arange(k)+.5)*h,on).astype('f4')
g*=gate(vm)
act=np.abs(vm)>.05*np.abs(vm).max()   # relative, so quiet recordings work too
if not act.any() or not (g[act]**2).any(): sys.exit('converted vocal is silent')
g*=np.sqrt((vm[act]**2).mean())/np.sqrt((g[act]**2).mean())
wet=pb.Pedalboard([pb.HighpassFilter(80),pb.Compressor(-18,2.5),pb.Reverb(room_size=.35,damping=.6,wet_level=.13,dry_level=.95,width=1)])(np.stack([g,g]),44100)
wet*=np.sqrt((vm[act]**2).mean())/np.sqrt((wet.mean(0)[act]**2).mean())
ins=pb.time_stretch(inst.astype('f4'),44100,1.0,float(shift),high_quality=True) if shift else inst
ins=np.pad(ins,((0,0),(0,max(0,n-ins.shape[1]))))[:,:n]
mix=ins+wet;mix*=min(1,.97/np.abs(mix).max())
sf.write(out+'-vox.wav',g,44100);sf.write(out+'.wav',mix.T,44100)
sp.check_call(['ffmpeg','-nostdin','-v','error','-y','-i',out+'.wav','-b:a','256k',out+'.mp3']);log('DONE',out)
