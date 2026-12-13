"""Build the two-minute score from the existing, authorized Yunxi edit."""
from pathlib import Path
import json,subprocess,shutil,re
import numpy as np
from scipy.signal import butter,sosfilt
from scipy.io import wavfile
root=Path(__file__).resolve().parent
exe=shutil.which('ffmpeg')
SR=48000
def save(name,data):
    assert abs(data).max()<1
    wavfile.write(root/name,SR,np.rint(data*32767).astype('<i2'))
def level(data):
    r=subprocess.run([str(exe),'-nostats','-hide_banner','-f','f32le','-ar','48000','-ac','2','-i','-','-af','ebur128=peak=true:framelog=verbose','-f','null','-'],input=data.astype('<f4').tobytes(),stderr=subprocess.PIPE,check=True)
    t=r.stderr.decode('utf8','replace')
    return (float(re.findall(r'I:\s+([-\d.]+) LUFS',t)[-1]),float(re.findall(r'Peak:\s+([-\d.]+) dBFS',t)[-1]))

def place(dst,at,data,pan):
    sl=dst[round(SR*at):round(SR*at)+len(data)]
    sl+=data[:len(sl),None]*np.sqrt([1-pan,1+pan])
def tone(dst,at,f,d,g,pan,damp,attack=.009):
    t=np.arange(round(SR*d))/SR
    wave=np.sin(2*np.pi*f*t)+.25*np.sin(2*np.pi*f*2.002*t)+.09*np.sin(2*np.pi*f*3.01*t)
    place(dst,at,wave*np.exp(-damp*t)*np.minimum(1,t/attack)*np.minimum(1,(d-t)/.09)*g,pan)

def read(name):
    rate,data=wavfile.read(root/name)
    assert rate==SR
    return data.astype(float)/32767
voice=read('yunxi-120.wav')
assert voice.shape==(SR*120,2)
sound=np.zeros_like(voice)
fx=np.zeros_like(voice)
rng=np.random.default_rng(7301)
cues=json.loads(subprocess.check_output(['node','--input-type=module','-e','import {CUES} from "./timeline.js";console.log(JSON.stringify(CUES))'],cwd=root.parent))
def hz(note):
    return 440*2**((note-69)/12)
# Reprise the audition's four chords, with different voicings and rests.
chords=[[38,57,64,69],[34,58,62,65],[41,57,64,67],[36,55,62,64],[31,55,62,70],[33,57,64,72],[38,57,62,66]]
def chord(start,d,n,style):
    bass,*up=chords[n]
    tone(sound,start,hz(bass),d+.5,.039,0,.32,.35)
    for k,note in enumerate(up):
        for j in [-1,1]:
            tone(sound,start+.04*k,hz(note)/2+j*.32,d+.46,.007,j*.72,.23,.63)
    for j,k in enumerate([[0,1,2],[1,2,0,1,0],[2,0,1],[0,1,2,0]][style]):
        t=start+[0,.45,.88,1.76,2.42][j]
        if t>start+d-.3:break
        n=up[k]+(12 if style==2 and j==0 else 0)
        tone(sound,t,hz(n),2.65,.022,.27*(k-1),1.6)
        tone(sound,t+.30,hz(n)*1.0018,2.32,.007,.31*(1-k),1.89)
    if style==1:
        for i in range(3):
            tone(sound,start+i+.2,hz(bass+12),.46,.018,-.15,6,.017)
for start,end,seq,style in [
 (0,13,[0,1,2,3],0),(26.8,34.4,[0,5],2),(34.4,46.32,[4,1,3,5],1),
 (46.32,51.56,[0,5],0),(51.56,65,[4,5,1,3],1),(65,79.19,[2,3,0,1],3),
 (79.19,83.53,[2],2),(83.53,85.38,[4],1),(87.43,103.64,[0,4,5,1,3],1),
 (103.64,111.32,[0,3],0),(111.32,120,[1,2,6],3)]:
    d=(end-start)/len(seq)
    for i,n in enumerate(seq):chord(start+i*d,d,n,style)
sound[12*SR:13*SR]*=np.linspace(1,0,SR)[:,None]
lo,hi=13*SR,round(26.8*SR)
g=np.std(read('excerpt-voice.wav'))/np.std(voice[lo:hi])
sound[lo:hi]=read('excerpt-score.wav')/g
fx[lo:hi]=read('excerpt-sfx.wav')/g
def rustle(t,length,gain,pan,band):
    u=np.arange(round(SR*length))/SR
    air=sosfilt(butter(2,band,fs=SR,btype='bandpass',output='sos'),rng.normal(size=len(u)))
    place(fx,t,air*np.sin(np.pi*u/length)**3*gain,pan)
for name,t in cues.items():
    if 13<t<26.8:continue
    if name in ['paid','payment','check','verified','stock','repay','confirm','plus','finish']:
        for j,note in enumerate([74,81,86]):
            tone(fx,t+j*.087,hz(note),1.22,.046/(j+1),.28,4,.006)
    elif name in ['crash','closed','refuse','late','lost','missing','again','reuse','lock']:
        tone(fx,t,75,.61,.085,-.18,9,.004)
        for dt in [0,.046]:rustle(t+dt,.059,.093,.17,[220,2960])
        tone(fx,t+.043,244,.28,.051,.31,21,.002)
    else:
        rustle(t-.29,.38,.026,-.24,[320,2800])
        tone(fx,t,90,.5,.056,.1,8)
        tone(fx,t,366,.22,.027,-.38,17)
for t in [2.68,8.4,32.1,34.41,46.32,51.56,59.18,65,69.76,79.19,83.53,87.43,95.08,103.64,111.32]:
    rustle(t-.44,.61,.023,.24,[142,1340])
for t in [5.32,6.32,7.32,8.32,37,38,39,40,42,43,47,48]:
    tone(fx,t,655,.16,.024,.21,31,.002)
for a in [sound,fx]:a[-SR*2:]*=np.linspace(1,0,SR*2)[:,None]**2
mix=voice+sound+fx
loud,pk=level(mix)
gain=10**(min(-14.1-loud,-1.8-pk)/20)
for name,w in [('voice',voice),('score',sound),('sfx',fx),('final',mix)]:
    save(name+'.wav',w*gain)
print('Master LUFS, peak',level(read('final.wav')))
assert np.max(abs(read('final.wav')-read('voice.wav')-read('score.wav')-read('sfx.wav')))<.0001
# Measure pause candidates for human subtitle breaks, never infer word times.
s=np.std(voice[:,0].reshape(-1,480),axis=1)
for item in json.loads((root/'alignment.json').read_text('utf8'))['segments']:
    a,b=round(item['start']*100),round(item['end']*100)
    idx=np.where(s[a:b]>.009)[0]+a
    print(item['id'],[round((x+y)/200,2) for x,y in zip(idx,idx[1:]) if y-x>=15])
