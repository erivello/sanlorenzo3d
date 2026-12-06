#!/usr/bin/env python3
"""
Keep the sharpest frame of every group of N consecutive frames.

Hand-held video always has some motion-blurred frames; COLMAP and the splat
training do much better without them. Sharpness = variance of a Laplacian on a
downscaled grayscale copy (higher = sharper).

Usage (needs: pip install numpy pillow):
    python3 pipeline/select_sharp.py <frames_dir> <out_dir> <prefix> [group=3]
Writes <out_dir>/<prefix>_00001.jpg … in the original order; prints a summary.
"""
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def sharpness(path: Path) -> float:
    img = Image.open(path).convert("L")
    img.thumbnail((640, 640))
    a = np.asarray(img, dtype=np.float32)
    lap = -4 * a[1:-1, 1:-1] + a[:-2, 1:-1] + a[2:, 1:-1] + a[1:-1, :-2] + a[1:-1, 2:]
    return float(lap.var())


def main() -> None:
    src, out, prefix = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
    group = int(sys.argv[4]) if len(sys.argv) > 4 else 3
    frames = sorted(src.glob("*.jpg"))
    out.mkdir(parents=True, exist_ok=True)
    kept, scores = 0, []
    for i in range(0, len(frames), group):
        chunk = frames[i : i + group]
        best = max(chunk, key=sharpness)
        scores.append(sharpness(best))
        kept += 1
        shutil.copy2(best, out / f"{prefix}_{kept:05d}.jpg")
    s = np.array(scores)
    print(f"{prefix}: kept {kept} of {len(frames)} frames; sharpness median {np.median(s):.0f}, "
          f"lowest 10% below {np.percentile(s, 10):.0f}")


if __name__ == "__main__":
    main()
