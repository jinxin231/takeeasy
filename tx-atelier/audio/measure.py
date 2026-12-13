"""Inspect all approved synthetic takes. No recorded words are rate shifted."""
import json,os,sys
import numpy as np
import subprocess,tempfile,shutil,hashlib
from pathlib import Path
from scipy.io import wavfile
from speak import texts,voice,filename,root,rate
SR=48000
exe=shutil.which("ffmpeg") or Path(tempfile.gettempdir())/"takeeasy-motion-check-ac"/"ffmpeg.exe"
def decode(i,s):
    source=filename(i,s)
    if not source.exists() or source.stat().st_size<4096:return None
    pcm=source.with_suffix('.npy')
    if not pcm.exists() or pcm.stat().st_mtime<source.stat().st_mtime:
        data=subprocess.check_output([str(exe),'-v','error','-i',str(source),'-ar',str(SR),'-ac','1','-f','f32le','-'])
        np.save(pcm,np.frombuffer(data,'<f4'))
    return np.load(pcm)
def load():
    result=[]
    for i,s in enumerate(texts):
        a=decode(i,s)
        if a is None:break
        hits=np.flatnonzero(abs(a)>.0015)
        start=hits[0];end=hits[-1]+1
        result.append((a,start,end))
    return result
if __name__=='__main__':
    clips=load()
    d=[round(float((j-i)/SR),3) for a,i,j in clips]
    print(len(d),'active secs',sum(d),'plus 310ms between takes',sum(d)+.31*len(d),'durations',d,flush=True)
    print('first 5 cumulative',np.cumsum(np.array(d[:5])+.31))
