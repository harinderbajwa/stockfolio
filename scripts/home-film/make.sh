#!/usr/bin/env bash
# Makes the whole home page film: voice, music, pictures, captions. The result goes to public/film.
#   npm run build && bash scripts/home-film/make.sh <work folder>
# Needs node with playwright, python3 with numpy, and ffmpeg. The first run puts the voice in the work folder.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); work=${1:?work folder}; mkdir -p "$work/voice"
export NODE_PATH=${NODE_PATH:-$(npm root -g)}
from=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
for f in kokoro-v1.0.onnx voices-v1.0.bin; do
  [ -f "$work/voice/$f" ] || { curl -fsSL -o "$work/voice/$f.part" "$from/$f" && mv "$work/voice/$f.part" "$work/voice/$f"; }
done
[ -f "$work/env/ready" ] || { python3 -m venv "$work/env" && "$work/env/bin/pip" -q install kokoro-onnx soundfile && touch "$work/env/ready"; }
"$work/env/bin/python" "$here/voice.py" "$work/voice" "$work"
python3 "$here/music.py" "$work/music.wav"
node "$here/render.mjs" film "$work"
node "$here/render.mjs" mix "$work"
ls -l "$here/../../public/film"
