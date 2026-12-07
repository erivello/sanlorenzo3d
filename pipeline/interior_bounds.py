#!/usr/bin/env python3
"""
Walkable volume for the viewer (VITE_INTERIOR_BOUNDS) from the capture path.

Takes the COLMAP camera centres, drops misplaced ones (outside the 2–98 %
range, widened by 10 %), and fits a rectangle along the main direction of the
path (the nave) plus a height range. Output is in the viewer's scene
coordinates (splat flipped: x, -y, -z).

Usage (needs numpy):
    python3 pipeline/interior_bounds.py data/<scene>/colmap/sparse/0 [--margin 0.25]
"""
import argparse
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from clean_splat import camera_centres  # noqa: E402


def robust(values: np.ndarray, widen: float = 0.03) -> np.ndarray:
    lo, hi = np.percentile(values, [2, 98])
    pad = (hi - lo) * widen
    return (values >= lo - pad) & (values <= hi + pad)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sparse", type=Path, help="COLMAP sparse model folder")
    ap.add_argument("--margin", type=float, default=0.25, help="extra room around the path")
    ap.add_argument("--headroom", type=float, default=0.5, help="extra height above the highest camera")
    args = ap.parse_args()

    s = camera_centres(args.sparse) * np.array([1, -1, -1])
    xz = s[:, [0, 2]]
    u = np.linalg.svd(xz - xz.mean(0))[2][0]
    v = np.array([-u[1], u[0]])
    keep = robust((xz - xz.mean(0)) @ u) & robust((xz - xz.mean(0)) @ v) & robust(s[:, 1])
    s, xz = s[keep], xz[keep]
    print(f"{keep.sum()} of {len(keep)} cameras used", file=sys.stderr)

    m = xz.mean(0)
    u = np.linalg.svd(xz - m)[2][0]
    v = np.array([-u[1], u[0]])
    a0, a1 = np.percentile((xz - m) @ u, [0.2, 99.8])
    b0, b1 = np.percentile((xz - m) @ v, [0.2, 99.8])
    y0, y1 = np.percentile(s[:, 1], [0.5, 99.5])
    g = args.margin
    corners = [m + u * a + v * b for a, b in [(a0 - g, b0 - g), (a1 + g, b0 - g), (a1 + g, b1 + g), (a0 - g, b1 + g)]]
    polygon = ";".join(f"{x:.2f},{z:.2f}" for x, z in corners)
    print(f"VITE_INTERIOR_BOUNDS={y0 - g:.2f},{y1 + args.headroom:.2f};{polygon}")


if __name__ == "__main__":
    main()
