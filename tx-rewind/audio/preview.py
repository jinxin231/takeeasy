"""Build the 17-second direction preview with the approved, unmodified V2 voice takes."""
from pathlib import Path
import json
import math
import os
import re
import shutil
import subprocess
import tempfile

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt


ROOT = Path(__file__).resolve().parent
FFMPEG = os.getenv("FFMPEG") or shutil.which("ffmpeg") or str(
    Path(tempfile.gettempdir()) / "takeeasy-motion-check-ac" / "ffmpeg.exe"
)
SR = 48000
LENGTH = 17 * SR
TAKES = [
    (1, 0.26, "钱扣了，订单怎么还关了？"),
    (0, 2.89, "这副耳机，五十九块九。"),
    (2, 5.30, "你看，支付成功的消息，晚到了两秒。"),
    (3, 9.12, "就这两秒，订单到期，库存也放回去了。"),
    (4, 13.35, "现在，补发耳机，还是退款？"),
]
SFX = {
    "paid": 0.05, "closed": 1.34, "rewind": 2.44, "payment": 4.95,
    "stalled": 7.65, "due": 10.12, "released": 11.43, "arrived": 12.87,
    "ship": 14.35, "refund": 15.67,
}

def track():
    return np.zeros((LENGTH, 2), dtype=float)

def seconds(length):
    return np.arange(round(length * SR)) / SR

def place(stem, at, samples, pan=0):
    start = round(at * SR)
    region = stem[start:start+len(samples)]
    region += samples[:len(region), None] * np.sqrt([1-pan, 1+pan])

def speech():
    stem = track()
    segments = []
    for number, at, text in TAKES:
        source = ROOT / "source" / f"Yunxi{number}.mp3"
        decoded = subprocess.check_output([
            FFMPEG, "-v", "error", "-i", str(source), "-ac", "1", "-ar", str(SR),
            "-f", "f32le", "-",
        ])
        samples = np.frombuffer(decoded, "<f4").astype(float)
        # Locate voiced edges per take. Leave the unvoiced release and intake intact.
        active = np.flatnonzero(abs(samples) > 0.003)
        start = round(at * SR) - active[0]
        end = (start + active[-1]) / SR
        assert start >= 0 and end < 17
        if segments:
            assert segments[-1]["end"] < at
        stop = min(len(samples), LENGTH - start)
        assert np.max(abs(samples[stop:]), initial=0) < 0.003
        gain = 0.111 / np.sqrt(np.mean(samples[active[0]:active[-1]+1] ** 2))
        place(stem, start / SR, samples[:stop] * gain)
        segments.append({
            "id": f"s{len(segments)+1}", "text": text, "start": at,
            "end": round(end, 4), "source": source.name,
            "offset": round(start / SR, 5),
        })
    timing = {"duration": 17, "segments": segments, "effects": SFX}
    (ROOT / "opening.json").write_text(
        json.dumps(timing, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return stem

def window(t, length, fade_in, fade_out):
    attack = np.clip(t / fade_in, 0, 1)
    release = np.clip((length - t) / fade_out, 0, 1)
    return np.sin(attack * math.pi/2) ** 2 * np.sin(release * math.pi/2) ** 2


def band(rng, length, low, high):
    signal = rng.standard_normal(round(length * SR))
    filtered = sosfilt(butter(3, [low, high], btype="bandpass", fs=SR, output="sos"), signal)
    return filtered / np.std(filtered)


def resonance(frequency, length, falloff, strike=.003):
    t = seconds(length)
    return np.sin(math.tau*frequency*t) * np.exp(-falloff*t) * window(t, length, strike, .04)


def score():
    bed = track()
    rng = np.random.default_rng(734)
    # Muted piano harmonics open out into a lower, filtered machine-room drone.
    for at, length, root, gain in [
        (0, 2.43, 73.42, .038), (2.87, 2.07, 110, .014), (4.95, 2.7, 55, .061),
        (8.21, 1.90, 58.27, .046), (10.12, 2.75, 55, .064), (12.87, 4.13, 73.42, .044)
    ]:
        t = seconds(length)
        env = gain * window(t, length, .24, .25 if at < 12 else .9)
        pulse = .78 + .22*np.cos(math.tau*.78*t-.9)
        fundamental = np.sin(math.tau*root*t)
        place(bed, at, env*pulse*(fundamental + .34*np.sin(math.tau*root*2*t)))
        for direction in [-1, 1]:
            air = band(rng, length, 170, 600)
            shimmer = np.sin(math.tau*(root*3+direction*.47)*t)
            place(bed, at, env*(.175*shimmer + .085*air), .7*direction)
    # A halting two-note ostinato leaves an intentional vacuum at the stalled packet.
    for at, hz in [(0,293.66), (1.34,220), (3.9,440), (5.04,220), (6.46,207.65),
                   (8.67,233.08), (9.39,220), (10.12,146.83), (11.43,164.81),
                   (12.87,293.66), (14.35,329.63), (15.67,293.66)]:
        key = resonance(hz, 1.25, 3.9, .013) + .23*resonance(hz*2.005, 1.25, 8)
        place(bed, at, key*.034, -.32)
        place(bed, at+.17, key*.011, .48)
    return bed


def effects():
    fx = track()
    rng = np.random.default_rng(117)
    def impact(at, strength, base, length):
        t = seconds(length)
        phase = math.tau*(base*t + 2.1*(1-np.exp(-27*t)))
        hit = (np.sin(phase) + .34*np.sin(2*phase) + .12*np.sin(3*phase))
        place(fx, at, strength*hit*np.exp(-5*t/length)*window(t,length,.005,.05))

    def latch(at, strength, pan):
        t = seconds(.22)
        attack = band(rng,.22,440,3600) * np.exp(-105*t)
        ring = resonance(344,.22,23) + .38*resonance(765,.22,36)
        place(fx, at, strength*(attack*.45+ring*.67),pan)
        place(fx, at+.032, strength*.43*resonance(207,.22,21),-pan)

    impact(SFX["paid"], .103, 76, .34)
    latch(SFX["paid"], .051, -.2)
    latch(SFX["closed"], .088, .16)
    # Accelerating ratchet, reverse motor, then a hard stop before the next sentence.
    t = seconds(.335)
    motor = np.sin(math.tau*(155*t+1030*t*t))
    spooling = band(rng, .335, 480, 2000)*.33 + motor*.37
    place(fx, SFX["rewind"], .122*spooling*window(t,.335,.065,.019), -.35)
    for offset in [0,.077,.14,.191,.233,.266,.292]:
        place(fx, SFX["rewind"]+offset, .067*resonance(736,.032,92,.001), .45)
    latch(SFX["rewind"]+.308,.082,-.05)
    # Cut from the foreground UI to a much larger acoustic space.
    t = seconds(.28)
    place(fx,SFX["payment"]-.28,band(rng,.28,80,490)*.051*window(t,.28,.235,.018), .4)
    impact(SFX["payment"],.206,48,.86)
    latch(SFX["payment"],.08,-.18)
    for at in [5.67, 6.34, 6.98, 7.38]:
        latch(at,.033, .32 if at<6.7 else -.32)
    for offset in [.29, .155, .073, .031]:
        t = seconds(.035)
        place(fx, SFX["stalled"]-offset, .043*band(rng,.035,900,2700)*window(t,.035,.007,.016))
    latch(SFX["stalled"],.105,.03)
    impact(SFX["stalled"],.12,61,.13)
    # Two mechanical stops, followed by a much brighter incoming transient.
    latch(SFX["due"],.177,-.22)
    impact(SFX["due"],.235,52,.6)
    latch(SFX["due"]+.081,.106,.22)
    latch(SFX["released"],.091,.33)
    impact(SFX["released"],.088,94,.35)
    t = seconds(.33)
    place(fx,SFX["arrived"]-.33,band(rng,.33,480,1390)*.033*window(t,.33,.29,.02),-.4)
    for hz, level in [(587,.083), (881,.032), (1468,.013)]:
        place(fx,SFX["arrived"], level*resonance(hz,.91,6,.004),.23)
    impact(SFX["arrived"],.09,88,.35)
    latch(SFX["ship"],.039,-.51)
    latch(SFX["refund"],.039,.51)
    # Only the server room has a diffuse tail. Stop its reflections at the freeze.
    room = sosfilt(butter(2,[135,2100],fs=SR,btype="bandpass",output="sos"),fx,axis=0)
    for start, end in [(4.95,7.65),(8.2,13.85)]:
        for delay, gain in [(.065,.19),(.117,.138),(.195,.094),(.288,.06),(.411,.035)]:
            first = round(start*SR)
            stop = round((end-delay)*SR)
            shift = round(delay*SR)
            fx[first+shift:stop+shift] += room[first:stop,::-1]*gain
    return fx


def write(name, data):
    assert np.all(np.isfinite(data)) and np.max(abs(data)) < 1
    wavfile.write(ROOT / name, SR, np.rint(data * 32767).astype("<i2"))

def level(mix):
    result = subprocess.run([
        FFMPEG, "-nostats", "-hide_banner", "-f", "f32le", "-ar", str(SR),
        "-ac", "2", "-i", "-", "-af", "ebur128=peak=true:framelog=verbose",
        "-f", "null", "-",
    ], input=mix.astype("<f4").tobytes(), stderr=subprocess.PIPE, check=True)
    report = result.stderr.decode("utf-8", "replace")
    return (float(re.findall(r"I:\s+([-\d.]+) LUFS",report)[-1]),
            float(re.findall(r"Peak:\s+([-\d.]+) dBFS",report)[-1]))

if __name__ == "__main__":
    spoken = speech()
    music = score()
    fx = effects()
    speech_level = sosfilt(butter(2,4,fs=SR,output="sos"),spoken[:,0]**2)
    music *= (1-.38*np.clip(speech_level/.005,0,1))[:,None]
    music[-SR:] *= np.linspace(1,0,SR)[:,None]
    # Smooth only the largest speech peaks to retain headroom for the cues.
    spoken = .67*np.tanh(spoken/.67)
    mix = spoken + music + fx
    loudness, peak = level(mix)
    gain = 10**(min(-14.0-loudness,-1.5-peak)/20)
    write("opening-voice.wav",spoken)
    write("opening-music.wav",music)
    write("opening-sfx.wav",fx)
    write("preview.wav",mix*gain)
    print("Opening preview LUFS/dBTP", level(mix*gain))
