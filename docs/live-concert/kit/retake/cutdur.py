import subprocess as sp,glob,os
def path(c): return f'../vd/v-{c}.mp4'
def dur(c): return float(sp.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','stream=duration','-of','csv=p=0',path(c)]).split()[0])
