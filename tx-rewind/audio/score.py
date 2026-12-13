"""Score and foley for the final cut. The existing five takes remain sample-identical."""
import json
import subprocess
import numpy as np
from scipy.io import wavfile
from preview import SR, ROOT, seconds, place, resonance, band, level, write, window

js = 'import {cues,DROPS,DUR} from "./timeline.js";console.log(JSON.stringify([cues,DROPS,DUR]))'
events, cuts, duration = json.loads(subprocess.check_output(
    ['node', '--input-type=module', '-e', js], cwd=ROOT.parent))
rng = np.random.default_rng(5902)
music, fx = [np.zeros((duration*SR,2)) for _ in range(2)]
tau = np.pi*2
def freq(n):
    return 440*2**((n-69)/12)
def keys(at,n,gain,pan):
    f = freq(n)
    tone = resonance(f,2.4,2.45,.012)+.29*resonance(f*2.003,2.4,4.6,.005)+.08*resonance(f*4.02,2.4,9)
    for shift, amount, side in [(0,1,pan),(.375,.23,-pan),(.75,.092,pan)]:
        place(music,at+shift,tone*gain*amount,side)
def drum(track,at,gain,duration=.48,f0=52):
    t=seconds(duration)
    phase=tau*(f0*t+1.8*(1-np.exp(-36*t)))
    place(track,at,gain*window(t,duration,.004,.06)*np.exp(-5*t/duration)*(np.sin(phase)+.25*np.sin(phase*2)))
def chord(at,length,notes,energy):
    root,*upper=notes
    t=seconds(length+.63)
    env=window(t,length+.63,.25,.78)
    wobble=1-.12*np.exp(-7*(t%.5))
    for i,n in enumerate(upper):
        f=freq(n)
        for d in [-1,1]:
            p=tau*((f+d*(.16+i*.12))*t+.1*np.sin(t*2+i))
            place(music,at,energy*env*wobble*(np.sin(p)+.21*np.sin(2*p)+.11*np.sin(3*p))*.014,d*.74)
    for j in range(length):
        u=seconds(1.03)
        f=freq(root if j%4!=3 else root+12)
        phase=tau*u*f
        pulse=.65+.35*np.exp(-3*u)
        place(music,at+j,.075*window(u,1.03,.05,.19)*pulse*(np.sin(phase)+.45*np.sin(phase*2)+.15*np.sin(phase*3)))
        if 21<=at+j<112:
            drum(music,at+j,.079*energy)
            for k in range(2):
                tick=band(rng,.095,3900,8300)*window(seconds(.095),.095,.006,.076)
                place(music,at+j+.25+.5*k,tick*.005*energy,(-1)**k*.47)
            if j%2==1:
                place(music,at+j+.5,.011*band(rng,.19,960,3200)*window(seconds(.19),.19,.008,.152),.14)
    motif=[(0,0),(.75,1),(1.5,3),(2.5,2),(3.25,1)]
    if at>=112 or at<21: motif=[(0,1),(.5,2),(1,3),(2,1)]
    for offset,k in motif:
        if offset<length:
            keys(at+offset,upper[k]+(12 if k==0 else 0),.039*energy,(-1)**k*.39)

dm=[38,50,57,65,76]
bb=[34,50,57,65,72]
gm=[31,50,58,65,69]
am=[33,52,57,64,72]
fmaj=[29,48,57,64,72]
cm=[36,52,55,62,72]
# D minor ostinato, with the high register opened out at the refund.
for start,stop,sequence,amp in [
    (17,31,[dm,bb,gm,am],.87),(31,49,[dm,bb,am,gm,am],1.08),
    (49,65,[gm,am,bb,am],.89),(65,83,[dm,bb,fmaj,cm,am],1.04),
    (83,101,[gm,bb,dm,am,cm],1.15),(101,112,[bb,cm,am],.89),
    (112,120,[fmaj,[38,50,57,66,76]],.79)]:
    for i,n in enumerate(sequence):
        at=start+4*i
        chord(at,min(4,stop-at),n,amp)
for cut in cuts:
    if cut<17: continue
    a,b=round((cut-.44)*SR),round(cut*SR)
    music[a:b] *= np.maximum(.075,np.linspace(1,-.92,b-a))[:,None]
    t=seconds(.48)
    place(fx,cut-.48,.013*band(rng,.48,92,1150)*window(t,.48,.42,.042),-.24)
    drum(fx,cut,.22,.86,49)
for name,at in events.items():
    success=name in ('verify','check','complete','release','confirm','paidFirst')
    stop=name in ('dropReq','dropReply','crash','undo','lateJob','lateNotice','again','duplicate')
    if stop:
        u=seconds(.37)
        place(fx,at,.048*band(rng,.37,230,2300)*np.exp(-32*u)*window(u,.37,.003,.08),.35)
        drum(fx,at,.171,.38,65)
        place(fx,at+.054,.062*resonance(218,.18,24),-.21)
    else:
        for i,hz in enumerate([587.33,880,1174.66] if success else [293.66,440]):
            place(fx,at+i*.085,(.092 if i==0 else .05)*resonance(hz,1.18,5.3 if success else 13,.006),.23*(-1)**i)
        drum(fx,at,.113,.42,73)
    if name in ('dispatch','restart','undo','compensate','complete'):
        t=seconds(.4)
        place(fx,at-.4,.028*band(rng,.4,430,1720)*window(t,.4,.345,.03),.44)
music[-2*SR:] *= np.cos(np.linspace(0,np.pi/2,2*SR))[:,None]**2
def read(name):
    rate,data=wavfile.read(ROOT/name)
    assert rate==SR
    return data/32767.
opening=read("preview.wav")
start=len(opening)
assert start==SR*17
loudness,peak=level((music+fx)[start:])
gain=10**((-14.4-loudness)/20)
music*=gain
fx*=gain
mix=music+fx
mix[:start]=opening
# Scale both stems equally at the largest transients.
limit=.79
trim=np.minimum(1,limit/np.maximum(1e-7,np.max(abs(mix),axis=1)))
trim[:start]=1
voice=read('opening-voice.wav')
bed=read('opening-music.wav')
foley=read('opening-sfx.wav')
total=voice+bed+foley
g=np.sum(opening*total)/np.sum(total*total)
music[:start]=bed*g
fx[:start]=foley*g
write('voice.wav',voice*g)
for name,data in [('music.wav',music),('sfx.wav',fx),('final.wav',mix)]:
    write(name,data*trim[:,None])
assert np.array_equal(read("final.wav")[:start],opening)
print('Full mix LUFS/dBTP:',level(read("final.wav")), 'gain',gain, 'peak trim samples',sum(trim<1))
