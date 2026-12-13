"""Rebuild the complete narration and the clock-tower audition from the timed takes."""
from measure import *
from scipy.signal import butter,sosfilt
import re
clips=load()
assert len(clips)==len(texts)==23
durations=np.array([int(e-s)/SR for a,s,e in clips])
gaps=np.array([.24,.40,.45,.42,.48,.51,.63,.42,.78,.42,.53,.67,.38,.42,.46,.56,.42,.53,.72,.50,.53,.66,.55])
gaps[6:]*=(120-sum(durations)-sum(gaps[:6])-1.18)/sum(gaps[6:])
assert min(gaps[1:])>.28
track=np.zeros(SR*120)
at=0
segments=[]
for i,((a,u,v),pause,s) in enumerate(zip(clips,gaps,texts)):
    at+=round(SR*pause)
    start=at-u
    assert start>=0
    lo=max(0,u-round(.105*SR))
    hi=min(len(a),v+round(.155*SR))
    assert start+hi<=len(track)
    data=a[lo:hi].copy().astype(float)
    data*=np.minimum(1,np.arange(len(data))/.01/SR)*np.minimum(1,np.arange(len(data))[::-1]/.045/SR)
    rms=np.mean(a[u:v]**2)**.5
    data=sosfilt(butter(2,74,fs=SR,btype='highpass',output='sos'),data*.141/rms)
    track[start+lo:start+hi]=.58*np.tanh(data/.58)
    segments.append(dict(id=i,text=s,start=round(at/SR,5),end=round((at+v-u)/SR,5),file=filename(i,s).name))
    at+=v-u
assert at<=len(track) and len(track)-at<1.2*SR
def save(name,data):
    assert abs(data).max()<1
    wavfile.write(root/name,SR,np.rint(data*32767).astype('<i2'))
def level(data):
    r=subprocess.run([str(exe),'-nostats','-hide_banner','-f','f32le','-ar','48000','-ac','2','-i','-','-af','ebur128=peak=true:framelog=verbose','-f','null','-'],input=data.astype('<f4').tobytes(),stderr=subprocess.PIPE,check=True)
    t=r.stderr.decode('utf8','replace')
    return (float(re.findall(r'I:\s+([-\d.]+) LUFS',t)[-1]),float(re.findall(r'Peak:\s+([-\d.]+) dBFS',t)[-1]))
dry=np.stack([track,track],axis=1)
lu,pk=level(dry)
dry*=10**(min(-15.1-lu,-2.1-pk)/20)
save('yunxi-120.wav',dry)
meta={'duration':120,'source':'AI script written with explicit user permission, 2026-12-13','voice':voice,'rate':rate,'segments':segments}
(root/'alignment.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2),encoding='utf8')
print('Voice',level(dry),[(s['start'],s['end']) for s in segments],flush=True)
a,b=13,26.8
spoken=dry[a*SR:round(b*SR)].copy()
spoken[:int(.07*SR)]=0
assert segments[2]['end']<=a<segments[3]['start'] and segments[5]['end']<b<segments[6]['start']
sound=np.zeros_like(spoken)
fx=np.zeros_like(sound)
rng=np.random.default_rng(120)
def place(dst,at,data,pan):
    sl=dst[round(SR*at):round(SR*at)+len(data)]
    sl+=data[:len(sl),None]*np.sqrt([1-pan,1+pan])
def tone(dst,at,f,d,g,pan,damp,attack=.009):
    t=np.arange(round(SR*d))/SR
    wave=np.sin(2*np.pi*f*t)+.25*np.sin(2*np.pi*f*2.002*t)+.09*np.sin(2*np.pi*f*3.01*t)
    place(dst,at,wave*np.exp(-damp*t)*np.minimum(1,t/attack)*np.minimum(1,(d-t)/.09)*g,pan)
for i,(bass,upper) in enumerate([(73.42,[220,329.63,440]),(58.27,[233.08,293.66,349.23]),(87.31,[220,329.63,392]),(65.41,[196,293.66,329.63])]):
    tone(sound,i*3.5,bass,4.1,.041,0,.29,.44)
    for k,n in enumerate(upper):
        tone(sound,i*3.5+k*.44,n,3,.021,-.34+.31*k,1.42)
        tone(sound,i*3.5+k*.44+.34,n*1.002,3,.008,.48,1.63)
        tone(sound,i*3.5,n/2,4,.011,.28*k-.35,.31,.78)
for i in range(5):
    tone(fx,.13+i,880 if i%2 else 698.46,.16,.022,.31,38,.002)
for hz,g in [(440,.048),(880,.014),(1100,.009),(1764,.006)]:
    tone(fx,2.27,hz,2.72,g,.23,1.86)
for at,f in [(2.26,61),(4.33,110),(5.58,70),(8.55,82),(11.06,90)]:
    tone(fx,at,f,.55,.067,-.23,9)
    t=np.arange(int(.48*SR))/SR
    air=sosfilt(butter(2,[320,3600],fs=SR,btype='bandpass',output='sos'),rng.normal(size=len(t)))
    place(fx,at-.36,air*np.sin(np.pi*t/.48)**4*.028,.32)
for data in [sound,fx]:
    data[-SR:]*=np.linspace(1,0,SR)[:,None]
mix=spoken+sound+fx
lu,pk=level(mix)
gain=10**(min(-14.1-lu,-1.8-pk)/20)
for name,sig in [('excerpt-voice',spoken),('excerpt-score',sound),('excerpt-sfx',fx),('preview',mix)]:
    save(name+'.wav',sig*gain)
print('Preview',level(mix*gain))
