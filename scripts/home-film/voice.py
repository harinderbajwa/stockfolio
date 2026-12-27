"""Speaks the words of scenes.json, one file for each scene, with the open Kokoro voice (Apache 2.0). Run by make.sh.

    python voice.py <folder with kokoro-v1.0.onnx and voices-v1.0.bin> <work folder>

Prints the seconds of each scene's words, and says when a scene is too short for them. Sentences are spoken one by one with
a pause between. Also writes voice.json, from which render.mjs makes the captions. "Stockfolio" is spoken as two words, or
the voice swallows the first half.
"""
import json, sys
from pathlib import Path
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
model, out = Path(sys.argv[1]), Path(sys.argv[2])
VOICE, SPEED, GAP = "af_heart", .95, .38
SCENES = json.loads((Path(__file__).parent / "scenes.json").read_text())["scenes"]
k = Kokoro(str(model / "kokoro-v1.0.onnx"), str(model / "voices-v1.0.bin"))
spoken = []
for i, scene in enumerate(SCENES, 1):
    whole, marks = [], []
    for s in scene["say"]:
        x, rate = k.create(s.replace("Stockfolio", "Stock folio"), voice=VOICE, speed=SPEED, lang="en-us")
        loud = np.flatnonzero(np.abs(x) > .01); x = x[max(0, loud[0] - 600):loud[-1] + 2400]
        if whole: whole.append(np.zeros(int(GAP * rate)))
        a = sum(map(len, whole)) / rate; whole.append(x); marks.append([s, round(a, 2), round(a + len(x) / rate, 2)])
    x = np.concatenate(whole); sf.write(out / f"voice-{i}.wav", x, rate); print(i, round(len(x) / rate, 2)); spoken.append(marks)
    room = scene["seconds"] - scene["speakAt"] - len(x) / rate
    if room < .3: print(f"   too long: give {scene['name']} at least {scene['seconds'] + .3 - room:.1f} seconds in scenes.json")
(out / "voice.json").write_text(json.dumps(spoken))
