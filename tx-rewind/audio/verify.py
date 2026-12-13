"""Validate the selected pre-existing AI recording without claiming a new source script."""
from preview import ROOT, SR, FFMPEG, TAKES
from scipy.io import wavfile
import hashlib, subprocess, numpy as np, json

def wav(filename,n):
    rate,data=wavfile.read(ROOT/filename)
    assert rate==SR and data.shape==(n*SR,2)
    return data.astype(np.int32)
timing=json.loads((ROOT/'opening.json').read_text(encoding='utf-8'))
assert len(timing['segments'])==len(TAKES)
end=0
for seg,(idx,at,words) in zip(timing['segments'],TAKES):
    assert seg['source']==f'Yunxi{idx}.mp3' and seg['text']==words
    samples=np.frombuffer(subprocess.check_output([FFMPEG,'-v','error','-i',str(ROOT/'source'/seg['source']),
        '-ar',str(SR),'-ac','1','-f','f32le','-']),dtype='<f4')
    edges=np.flatnonzero(abs(samples)>.003)
    assert end<seg['start']==at<seg['end']<=17
    for j,key in [(0,'start'),(-1,'end')]:
        assert abs(seg['offset']+edges[j]/SR-seg[key])<.0001
    end=seg['end']
final=wav('final.wav',120)
assert np.array_equal(final[:17*SR],wav('preview.wav',17))
delta=final-wav('music.wav',120)-wav('sfx.wav',120)
delta[:17*SR]-=wav('voice.wav',17)
error=int(np.max(abs(delta)))
assert error<=5
files=['final.wav','preview.wav','voice.wav','music.wav','sfx.wav','opening.json']+['source/'+s['source'] for s in timing['segments']]
record={'recording':'Previously generated Yunxi takes selected by user for reuse','duration':120,'rate':SR,
'max_pcm_difference':error,'segments':timing['segments'],'identical_opening':True,
'sha256':{f:hashlib.sha256((ROOT/f).read_bytes()).hexdigest() for f in files}}
(ROOT.parent/'qa'/'audio-check.json').write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
print('PASS: 5 takes, all boundaries, sample-identical 17s opening, 120s, max stem difference',error)
