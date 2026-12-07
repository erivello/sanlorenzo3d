#!/usr/bin/env python3
"""
Remove a milky veil (lens smudge / glare) from frames before training.

Dark-channel-prior dehazing (He et al. 2009) adapted for indoor glare:
  - the veil colour is fixed to white for every frame, so all views get a
    consistent correction (per-frame estimates make the splat flicker);
  - the transmission map is refined with a guided filter (no halos at edges);
  - only luminance is restored, chroma is kept, so no green/cyan casts appear.

Usage (needs numpy + pillow, see pipeline/README.md):
    python3 pipeline/dehaze.py <in_dir> <out_dir> [--strength 0.85] [--tmin 0.35] [--preview a.jpg]
"""
import argparse
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


def box(a: np.ndarray, r: int) -> np.ndarray:
    """Mean filter of radius r (integral image), same shape as a."""
    pad = np.pad(a, r + 1, mode="edge")
    c = pad.cumsum(0).cumsum(1)
    k = 2 * r + 1
    s = c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]
    return s[: a.shape[0], : a.shape[1]] / (k * k)


def guided(guide: np.ndarray, src: np.ndarray, r: int, eps: float) -> np.ndarray:
    mi, ms = box(guide, r), box(src, r)
    cov = box(guide * src, r) - mi * ms
    var = box(guide * guide, r) - mi * mi
    a = cov / (var + eps)
    b = ms - a * mi
    return box(a, r) * guide + box(b, r)


def dehaze(img: Image.Image, strength: float, tmin: float) -> Image.Image:
    rgb = np.asarray(img.convert("RGB"), np.float32) / 255
    h, w, _ = rgb.shape
    # Transmission at half resolution (the veil is low-frequency), airlight = white.
    half = img.convert("RGB").resize((w // 2, h // 2), Image.BILINEAR)
    dark = half.split()
    dmin = Image.fromarray(np.minimum.reduce([np.asarray(c) for c in dark])).filter(ImageFilter.MinFilter(15))
    t = 1 - strength * np.asarray(dmin, np.float32) / 255
    gray = np.asarray(half.convert("L"), np.float32) / 255
    t = guided(gray, t, 30, 1e-3)
    t = np.asarray(Image.fromarray(t.astype(np.float32)).resize((w, h), Image.BILINEAR))
    t = np.clip(t, tmin, 1)[..., None]

    y = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
    y_new = np.clip((y[..., None] - 1) / t + 1, 0, 1)
    # Keep chroma: scale the colour around its luminance by the luminance gain.
    out = np.clip(y_new + (rgb - y[..., None]) * (y_new / np.maximum(y[..., None], 1e-3)) ** 0.5, 0, 1)
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8))


def work(job):
    src, dst, strength, tmin = job
    dehaze(Image.open(src), strength, tmin).save(dst, quality=95)
    return src.name


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("input", type=Path)
    ap.add_argument("output", type=Path)
    ap.add_argument("--strength", type=float, default=0.85, help="how much veil to remove (0-1)")
    ap.add_argument("--tmin", type=float, default=0.35, help="max gain = 1/tmin, limits noise in dense veil")
    ap.add_argument("--preview", nargs="*", help="only these file names, side by side with the original")
    args = ap.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)

    if args.preview:
        for name in args.preview:
            im = Image.open(args.input / name)
            out = dehaze(im, args.strength, args.tmin)
            both = Image.new("RGB", (im.width * 2, im.height))
            both.paste(im.convert("RGB"), (0, 0))
            both.paste(out, (im.width, 0))
            both.resize((im.width, im.height // 2)).save(args.output / f"preview_{name}")
        return

    files = sorted(p for p in args.input.iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png"))
    jobs = [(f, args.output / f.name, args.strength, args.tmin) for f in files]
    with ProcessPoolExecutor() as pool:
        for i, _ in enumerate(pool.map(work, jobs, chunksize=8), 1):
            if i % 100 == 0 or i == len(jobs):
                print(f"dehazed {i}/{len(jobs)}", file=sys.stderr)


if __name__ == "__main__":
    main()
