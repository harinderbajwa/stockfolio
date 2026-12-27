"""Speaks the script of the home page film, one file for each scene, with the open Kokoro voice (Apache 2.0).

    python3 -m venv /tmp/v && /tmp/v/bin/pip install kokoro-onnx soundfile
    kokoro-v1.0.onnx and voices-v1.0.bin: github.com/thewh1teagle/kokoro-onnx, release model-files-v1.0
    /tmp/v/bin/python scripts/home-film/voice.py <folder with those two> /tmp/film

Prints the seconds of each line. Sentences are spoken one by one, with a pause that suits the scene between them.
It also writes voice.json, from which render.mjs makes the captions.
"""
import json, sys
from pathlib import Path
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
model, out = Path(sys.argv[1]), Path(sys.argv[2])
VOICE, SPEED, GAP = "af_heart", .95, .38
LINES = [  # "Stock folio" in two words, or the voice swallows the first half
    ["It drops eight percent overnight.", "And you try to remember why you bought it."],
    ["Stock folio remembers.", "And it keeps watch, while you live your life."],
    ["Look up a stock, and get the short answer first.", "Then the reasons, in plain words. Good and bad."],
    ["See how far it may move, so a normal bad week stays a normal bad week."],
    ["Tap why you want it.", "And what would change your mind.", "We check every day, and email you when it happens."],
    ["See what a rough market could cost you, before it does.", "And what you really own, inside your funds."],
    ["Behind it are our own algorithms.", "They read thousands of company reports, and thirty years of prices, so you don't have to.", "What is left is a short answer you can understand."],
    ["We publish how often our ranges hold. Misses included.", "We don't trade for you. And we never sell your data."],
    ["No more ten open tabs. No more guessing at midnight.", "The homework is done, and your plan is watched for you.", "Think of the last time you sold in a panic.", "What would a clear head have been worth?"],
    ["Stock folio.", "Know your stocks. Keep to your own plan."],
]
k = Kokoro(str(model / "kokoro-v1.0.onnx"), str(model / "voices-v1.0.bin"))
spoken = []
for i, lines in enumerate(LINES, 1):
    whole, marks = [], []
    for s in lines:
        x, rate = k.create(s, voice=VOICE, speed=SPEED, lang="en-us")
        loud = np.flatnonzero(np.abs(x) > .01); x = x[max(0, loud[0] - 600):loud[-1] + 2400]
        if whole: whole.append(np.zeros(int(GAP * rate)))
        a = sum(map(len, whole)) / rate; whole.append(x); marks.append([s.replace("Stock folio", "Stockfolio"), round(a, 2), round(a + len(x) / rate, 2)])
    x = np.concatenate(whole); sf.write(out / f"voice-{i}.wav", x, rate); print(i, round(len(x) / rate, 2)); spoken.append(marks)
(out / "voice.json").write_text(json.dumps(spoken))
