#!/usr/bin/env bash
# Extract frames from one or more capture videos of the same scene, for SfM.
# Usage: pipeline/01_extract_frames.sh <video> [<video>...] <scene>
#   env: FPS=2        frames kept per second of video
#        SHARP=3      extract FPS×SHARP and keep the sharpest of each SHARP frames
#                    (needs python3 with numpy + pillow, or PYTHON=/path/to/python); SHARP=1 disables
#        MAX_SIDE=1920
# Frames are named <clip>_<n>.jpg (c1_00001.jpg…), so clips stay in order for sequential matching.
set -euo pipefail

if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <video> [<video>...] <scene>" >&2
  exit 1
fi

SCENE="${@: -1}"
VIDEOS=("${@:1:$#-1}")
FPS="${FPS:-2}"
SHARP="${SHARP:-3}"
MAX_SIDE="${MAX_SIDE:-1920}"
PYTHON="${PYTHON:-python3}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/data/$SCENE/input"
TMP="$ROOT/data/$SCENE/frames_all"

if (( SHARP > 1 )) && ! "$PYTHON" -c "import numpy, PIL" 2>/dev/null; then
  echo "numpy/pillow not found for $PYTHON: extracting without sharpness selection (SHARP=1)." >&2
  SHARP=1
fi

mkdir -p "$OUT"
rm -f "$OUT"/*.jpg

i=0
for VIDEO in "${VIDEOS[@]}"; do
  i=$((i + 1))
  CLIP="c$i"
  rm -rf "$TMP" && mkdir -p "$TMP"
  # ffmpeg applies the phone's rotation metadata, so portrait videos stay portrait.
  ffmpeg -hide_banner -loglevel error -i "$VIDEO" \
    -vf "fps=$((FPS * SHARP)),scale='if(gt(iw,ih),min($MAX_SIDE,iw),-2)':'if(gt(iw,ih),-2,min($MAX_SIDE,ih))'" \
    -qscale:v 2 "$TMP/f_%05d.jpg"
  if (( SHARP > 1 )); then
    "$PYTHON" "$ROOT/pipeline/select_sharp.py" "$TMP" "$OUT" "$CLIP" "$SHARP"
  else
    n=0
    for f in "$TMP"/*.jpg; do n=$((n + 1)); mv "$f" "$OUT/$(printf '%s_%05d.jpg' "$CLIP" "$n")"; done
    echo "$CLIP: $n frames"
  fi
done
rm -rf "$TMP"

COUNT=$(find "$OUT" -name '*.jpg' | wc -l | tr -d ' ')
echo "Extracted $COUNT frames from ${#VIDEOS[@]} video(s) → $OUT"
if (( COUNT < 80 )); then
  echo "Warning: few frames; consider a higher FPS or a longer capture." >&2
fi
