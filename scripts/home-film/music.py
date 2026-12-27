"""Makes the quiet music under the home page film, note by note, so there is nothing to license. Run by make.sh.

    python3 music.py <work folder>/music.wav      (the lengths come from scenes.json)
"""
import json, sys, wave
from pathlib import Path
import numpy as np
out, scenes = sys.argv[1], json.loads((Path(__file__).parent / "scenes.json").read_text())["scenes"]
lengths, at_scene = [x["seconds"] for x in scenes], {x["name"]: i for i, x in enumerate(scenes)}
SR, total = 44100, sum(lengths) + 2.5
start = np.concatenate([[0], np.cumsum(lengths)])
mix = np.zeros((int(total * SR), 2))
rng = np.random.default_rng(7)
hz = lambda n: 440 * 2 ** ((n - 69) / 12)

def put(at, sound, pan=0.0, gain=1.0):
    i = int(at * SR); n = min(len(sound), len(mix) - i)
    if n > 0:
        mix[i:i + n, 0] += sound[:n] * gain * np.sqrt((1 - pan) / 2); mix[i:i + n, 1] += sound[:n] * gain * np.sqrt((1 + pan) / 2)

def pad(note, dur, soft=1.4):
    t = np.arange(int((dur + 1.5) * SR)) / SR; f = hz(note)
    x = sum(np.sin(2 * np.pi * f * k * t * (1 + d) + p) / k ** 2.2 for k in (1, 2, 3, 4) for d, p in ((-.0015, 0), (.0017, 1.3)))
    return x * np.minimum(1, t / soft) * np.minimum(1, np.maximum(0, (dur + 1.5 - t) / 1.5))

def felt(note, dur=2.6):  # a soft piano
    t = np.arange(int(dur * SR)) / SR; f = hz(note)
    x = sum(np.sin(2 * np.pi * f * k * np.sqrt(1 + .0004 * k * k) * t) * np.exp(-t * (1.6 + 1.1 * k)) / k ** 1.5 for k in range(1, 7))
    return x * np.minimum(1, t / .006)

# the night: one low note, a slow pulse like a heart, and a fall
night = start[1]
put(0, pad(38, night - .3, 2.0), gain=.11); put(0, pad(45, night - .3, 2.5), .3, .05)
for b in np.arange(.5, night - .6, .9):
    t = np.arange(int(.35 * SR)) / SR; put(b, np.sin(2 * np.pi * (48 + 30 * np.exp(-t * 30)) * t) * np.exp(-t * 14), gain=.30)
for k, n in enumerate((74, 72, 69, 65)): put(3 + k * .28, felt(n), .2, .10)

# the day: four warm chords, going round, with a slow figure on top
chords = [(50, 57, 62, 66, 69), (47, 54, 62, 66, 71), (43, 55, 59, 62, 69), (45, 52, 61, 64, 69)]
NOISE = at_scene["noise"]
day, end, BAR = night + .7, start[-1], 3.2
bars = int(np.ceil((end - day) / BAR))
for b in range(bars):
    at, c = day + b * BAR, chords[b % 4] if b < bars - 1 else chords[0]
    for k, n in enumerate(c): put(at, pad(n, BAR, .9), (k - 2) * .22, .042 if k else .07)
    calm = start[NOISE] + 2.4 < at < start[NOISE] + lengths[NOISE] * .66       # room for the question
    for k, step in enumerate((0, 2, 3, 4, 3, 2) if not calm else (4,)):
        put(at + k * BAR / 6 + rng.uniform(0, .012), felt(c[step] + 12), rng.uniform(-.35, .35), .085 if k else .12)
for k, n in enumerate((62, 69, 74, 78)): put(start[-2] + 1.2 + k * .16, felt(n, 4.5), 0, .13)

# a large room
n = int(2.4 * SR); tail = rng.normal(size=(n, 2)) * np.exp(-np.arange(n) / SR * 2.6)[:, None]
size = 2 ** int(np.ceil(np.log2(len(mix) + n)))
wet = np.stack([np.fft.irfft(np.fft.rfft(mix[:, c], size) * np.fft.rfft(np.convolve(tail[:, c], np.ones(12) / 12, "same"), size), size)[:len(mix)] for c in (0, 1)], 1)
mix = mix + wet / np.abs(wet).max() * np.abs(mix).max() * .45
t = np.arange(len(mix)) / SR
mix *= np.minimum(1, np.maximum(0, (total - t) / 3))[:, None]
mix = np.tanh(mix / np.abs(mix).max() * 1.1) * .8
with wave.open(out, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype("<i2").tobytes())
