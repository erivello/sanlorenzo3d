#!/usr/bin/env bash
# Compress the trained splat for the web (.sog) and place it where the viewer serves it.
# Usage: pipeline/04_compress.sh <scene> [input.ply]   (default: newest .ply in data/<scene>/train)
#   env: CLEAN=1   remove faint/huge/outlying Gaussians first (clean_splat.py; CLEAN=0 to skip)
#        PYTHON=python3 with numpy (default: data/venv/bin/python if present)
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <scene> [input.ply]" >&2
  exit 1
fi

SCENE="$1"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
INPUT="${2:-$(ls -t "$ROOT/data/$SCENE/train"/*.ply 2>/dev/null | head -1)}"
OUT="$ROOT/apps/web/public/splats/$SCENE.sog"

[[ -f "$INPUT" ]] || { echo "No input .ply found — run 03_train.sh first" >&2; exit 1; }

PYTHON="${PYTHON:-$([[ -x "$ROOT/data/venv/bin/python" ]] && echo "$ROOT/data/venv/bin/python" || echo python3)}"
if [[ "${CLEAN:-1}" == 1 ]]; then
  if "$PYTHON" -c "import numpy" 2>/dev/null; then
    CLEANED="$ROOT/data/$SCENE/clean.ply"  # outside train/, so it never becomes the "newest export"
    SPARSE="$ROOT/data/$SCENE/colmap/sparse/0"
    COLMAP_ARGS=()
    [[ -f "$SPARSE/images.bin" ]] && COLMAP_ARGS=(--colmap "$SPARSE")
    "$PYTHON" "$ROOT/pipeline/clean_splat.py" "$INPUT" "$CLEANED" ${COLMAP_ARGS[@]+"${COLMAP_ARGS[@]}"}
    INPUT="$CLEANED"
  else
    echo "numpy not found for $PYTHON: compressing without cleanup (see pipeline/README.md)." >&2
  fi
fi

# SOG v2: Spark 2.4 renders SOG v3 (splat-transform's default since 3.x) washed out and blurry.
# splat-transform needs Node >= 18 (npx from an older nvm default fails with "spawn … EACCES").
npx --yes @playcanvas/splat-transform@3 -w "$INPUT" "$OUT" --sog-version 2

echo "$(du -h "$OUT" | cut -f1)  $OUT"
echo "Set in apps/web/.env.local:  VITE_SPLAT_URL=/splats/$SCENE.sog"
