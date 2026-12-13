"""Validate the authorized new script, uncut takes and the 17 s transition."""
from measure import *
alignment=json.loads((root/'alignment.json').read_text(encoding='utf-8'))
items=alignment['segments']
assert texts==[s['text'] for s in items] and len(items)==23
r,a=wavfile.read(root/'yunxi-120.wav')
assert r==SR and a.shape==(SR*120,2)
v=a[:,0].astype(float)/32767.
end=0
def tc(t):
    ms=round(t*1000)
    return f"00:{ms//60000:02d}:{ms//1000%60:02d},{ms%1000:03d}"
srt=[]
files={}
for i,entry in enumerate(items):
    t,u=entry['start'],entry['end']
    assert 0<=end<t<u<120 and t-end<1
    raw=decode(i,texts[i])
    edge=np.flatnonzero(abs(raw)>.0015)
    assert abs((edge[-1]-edge[0]+1)/r-(u-t))<.0001
    voice=v[round(t*r):round(u*r)]
    assert np.std(voice)>.05
    fn=filename(i,texts[i])
    assert entry['file']==fn.name
    files[fn.name]=hashlib.sha256(fn.read_bytes()).hexdigest()
    end=u
    srt.append(f"{i+1}\n{tc(t)} --> {tc(u)}\n{texts[i]}\n\n")
# 「又过了两秒，消息才到」has a real comma pause near 17 s.
# Check the two sides separately and reject long holes anywhere in the narration.
assert np.std(v[16*r:17*r])>.05 and np.std(v[17*r:18*r])>.05
active=np.flatnonzero(np.std(v.reshape(-1,r//100),axis=1)>.008)
longest=float(np.max(np.diff(active)-1)/100)
assert longest<1.0 and active[-1]>11800
print('longest internal pause',longest)
rr,excerpt=wavfile.read(root/'excerpt-voice.wav')
assert rr==SR and excerpt.shape==(round(13.8*SR),2)
corr=float(np.corrcoef(v[13*SR:round(26.8*SR)],excerpt[:,0])[0,1])
assert corr>.999
(root/'yunxi-120.srt').write_text(''.join(srt),encoding='utf-8-sig')
files['yunxi-120.wav']=hashlib.sha256((root/'yunxi-120.wav').read_bytes()).hexdigest()
record=dict(pass_all=True,seconds=len(a)/r,segments=len(items),spoken_end=end,excerpt_correlation=corr,
            sha256=files,provenance=alignment['source'])
(root.parent/'qa'/'voice-check.json').write_text(json.dumps(record,indent=2),encoding='utf8')
print('PASS',len(items),len(a)/r,end,corr)
