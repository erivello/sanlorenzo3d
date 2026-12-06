#!/usr/bin/env python3
"""
Remove obvious junk from a trained splat before compression.

Drops Gaussians that are
  - nearly invisible (opacity < --min-opacity),
  - huge and faint (largest axis > --max-faint-scale and opacity < 0.3): the
    haze / "floaters" that smear the view near the camera,
  - far outside the area the cameras covered (COLMAP camera centres + --margin).
All units are those of the reconstruction (COLMAP), same as the training .ply.

Usage (needs: pip install numpy):
    python3 pipeline/clean_splat.py <in.ply> <out.ply> [--colmap data/<scene>/colmap/sparse/0]
"""
import argparse
import struct
import sys
from pathlib import Path

import numpy as np

TYPES = {"float": "<f4", "uchar": "u1", "int": "<i4", "uint": "<u4", "double": "<f8"}


def read_ply(path: Path):
    with path.open("rb") as f:
        header = b""
        props, n = [], 0
        while True:
            line = f.readline()
            header += line
            text = line.decode().strip()
            if text.startswith("element vertex"):
                n = int(text.split()[2])
            elif text.startswith("property"):
                _, kind, name = text.split()
                props.append((name, TYPES[kind]))
            elif text == "end_header":
                break
        dtype = np.dtype(props)
        data = np.frombuffer(f.read(n * dtype.itemsize), dtype=dtype, count=n)
    return header, n, data


def camera_centres(sparse: Path) -> np.ndarray:
    """Camera centres from COLMAP images.bin."""
    centres = []
    with (sparse / "images.bin").open("rb") as f:
        (count,) = struct.unpack("<Q", f.read(8))
        for _ in range(count):
            _, qw, qx, qy, qz, tx, ty, tz, _ = struct.unpack("<idddddddi", f.read(64))
            while f.read(1) != b"\0":  # image name
                pass
            (points,) = struct.unpack("<Q", f.read(8))
            f.seek(points * 24, 1)
            w, x, y, z = qw, qx, qy, qz
            r = np.array([
                [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
                [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
                [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
            ])
            centres.append(-r.T @ np.array([tx, ty, tz]))
    return np.array(centres)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("input", type=Path)
    ap.add_argument("output", type=Path)
    ap.add_argument("--colmap", type=Path, help="COLMAP sparse model folder, for the camera box")
    ap.add_argument("--margin", type=float, default=4.0, help="box margin around the cameras")
    ap.add_argument("--min-opacity", type=float, default=0.02)
    ap.add_argument("--max-faint-scale", type=float, default=0.5)
    args = ap.parse_args()

    header, n, a = read_ply(args.input)
    opacity = 1 / (1 + np.exp(-a["opacity"]))
    scale = np.exp(np.stack([a["scale_0"], a["scale_1"], a["scale_2"]], 1)).max(1)
    keep = (opacity >= args.min_opacity) & ~((scale > args.max_faint_scale) & (opacity < 0.3))
    if args.colmap:
        c = camera_centres(args.colmap)
        lo, hi = c.min(0) - args.margin, c.max(0) + args.margin
        xyz = np.stack([a["x"], a["y"], a["z"]], 1)
        keep &= ((xyz > lo) & (xyz < hi)).all(1)

    out = a[keep]
    new_header = header.replace(b"element vertex %d" % n, b"element vertex %d" % len(out))
    args.output.write_bytes(new_header + out.tobytes())
    print(f"kept {len(out)} of {n} Gaussians ({100 * len(out) / n:.0f}%) → {args.output}", file=sys.stderr)


if __name__ == "__main__":
    main()
