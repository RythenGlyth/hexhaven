#!/usr/bin/env python3
"""Prepare seamless ocean, sky dome, and transparent distant island assets in public/assets/env/."""

from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "assets" / "env"
OUT_DIR.mkdir(parents=True, exist_ok=True)

RAW_DIR = ROOT / "raw_env"
OCEAN_SRC = RAW_DIR / "ocean_water.jpg"
SKY_SRC = RAW_DIR / "sky_clouds_seamless.jpg"
ISLANDS_SRC = RAW_DIR / "horizon_islands.jpg"


def make_seamless_ocean() -> None:
    im = Image.open(OCEAN_SRC).convert("RGB")
    arr = np.array(im, dtype=np.float32)
    h, w, _ = arr.shape

    # Remove very-low-frequency brightness drift via large Gaussian blur so tiles never show seams
    blur = np.array(im.filter(ImageFilter.GaussianBlur(radius=64)), dtype=np.float32)
    mean_rgb = arr.mean(axis=(0, 1), keepdims=True)
    leveled = np.clip(arr - (blur - mean_rgb) * 0.75, 0, 255)

    # Cross-fade 10% borders for mathematical wrap-around continuity
    pad = int(w * 0.1)
    rolled_x = np.roll(leveled, w // 2, axis=1)
    wx = np.ones((1, w, 1), dtype=np.float32)
    ramp = np.linspace(0, 1, pad, dtype=np.float32)[None, :, None]
    # Blend near left/right edge using centered content from rolled_x
    wx[:, :pad, :] = ramp
    wx[:, -pad:, :] = ramp[:, ::-1, :]
    blended_x = leveled * wx + rolled_x * (1.0 - wx)

    rolled_y = np.roll(blended_x, h // 2, axis=0)
    wy = np.ones((h, 1, 1), dtype=np.float32)
    rampy = np.linspace(0, 1, pad, dtype=np.float32)[:, None, None]
    wy[:pad, :, :] = rampy
    wy[-pad:, :, :] = rampy[::-1, :, :]
    final = np.clip(blended_x * wy + rolled_y * (1.0 - wy), 0, 255).astype(np.uint8)

    Image.fromarray(final).save(OUT_DIR / "ocean_water.jpg", quality=92)
    print("Saved ocean_water.jpg", final.shape)


def make_seamless_sky_dome() -> None:
    im_raw = Image.open(SKY_SRC).convert("RGB")
    rw, rh = im_raw.size
    # Trim bottom 10% pale haze so the fluffy clouds sit closer to the horizon (visible in low views!)
    im_crop = im_raw.crop((0, 0, rw, int(rh * 0.88))).resize((1024, 1024), Image.Resampling.LANCZOS)
    arr_half = np.array(im_crop, dtype=np.float32)

    # Ping-pong mirror wrap [img | flip_x(img)] -> mathematically 100% seamless at BOTH u=0 and u=0.5!
    arr = np.concatenate([arr_half, arr_half[:, ::-1, :]], axis=1)
    h, w, _ = arr.shape

    # Softly blend only the bottom 5% to calm horizon blue (#9bc9e4 = 155, 201, 228)
    horizon_rgb = np.array([155.0, 201.0, 228.0], dtype=np.float32)[None, None, :]
    fade_h = int(h * 0.06)
    fy = np.linspace(0.0, 1.0, fade_h, dtype=np.float32)[:, None, None] ** 1.6
    arr[-fade_h:, :, :] = arr[-fade_h:, :, :] * (1.0 - fy) + horizon_rgb * fy

    out = np.clip(arr, 0, 255).astype(np.uint8)
    Image.fromarray(out).save(OUT_DIR / "sky_dome.jpg", quality=92)
    print("Saved sky_dome.jpg", out.shape)


def extract_islands() -> None:
    im = Image.open(ISLANDS_SRC).convert("RGB")
    arr = np.array(im, dtype=np.float32)
    h, w, _ = arr.shape

    # Measure vertical background gradient from left/right margin strips (island-free columns)
    bg_strip = 0.5 * (arr[:, :40, :].mean(axis=1) + arr[:, -40:, :].mean(axis=1))  # (h, 3)
    bg_full = bg_strip[:, None, :]
    dist = np.linalg.norm(arr - bg_full, axis=2)

    # Smooth alpha ramp: background dist < 11 -> alpha 0, > 30 -> alpha 1
    alpha = np.clip((dist - 11.0) / (30.0 - 11.0), 0.0, 1.0)

    # Decontaminate pale-blue background fringe on semi-transparent edge pixels
    rgb_clean = arr.copy()
    semi = (alpha > 0.02) & (alpha < 0.98)
    # Un-premultiply color against local sky bg
    a_safe = np.maximum(alpha[:, :, None], 0.15)
    unmixed = (arr - bg_full * (1.0 - alpha[:, :, None])) / a_safe
    rgb_clean[semi] = np.clip(unmixed[semi], 0, 255)

    # Locate the 3 horizontal island segments cleanly
    col_active = (alpha.max(axis=0) > 0.15)
    segs = []
    in_seg = False
    start = 0
    for x in range(w):
        if col_active[x] and not in_seg:
            start = x
            in_seg = True
        elif not col_active[x] and in_seg:
            if x - start > 40:
                segs.append((start, x))
            in_seg = False
    if in_seg and w - start > 40:
        segs.append((start, w))

    print(f"Found {len(segs)} islands: {segs}")
    for idx, (x0, x1) in enumerate(segs):
        sub_a = alpha[:, x0:x1]
        ys = np.where(sub_a.max(axis=1) > 0.08)[0]
        y0 = max(0, int(ys.min()) - 6)
        y1 = min(h, int(ys.max()) + 3)
        px0 = max(0, x0 - 8)
        px1 = min(w, x1 + 8)

        crop_rgb = np.clip(rgb_clean[y0:y1, px0:px1], 0, 255).astype(np.uint8)
        crop_a = sub_a_pad = alpha[y0:y1, px0:px1].copy()

        # Soft 6px horizon mist fade at bottom so shoreline sits gently on the sea
        fade_bot = min(7, crop_a.shape[0] // 4)
        crop_a[-fade_bot:, :] *= np.linspace(1.0, 0.15, fade_bot, dtype=np.float32)[:, None]

        rgba = np.dstack([crop_rgb, np.clip(crop_a * 255.0, 0, 255).astype(np.uint8)])
        Image.fromarray(rgba, mode="RGBA").save(OUT_DIR / f"island_{idx}.png")
        print(f"  Saved island_{idx}.png size={rgba.shape[1]}x{rgba.shape[0]}")


if __name__ == "__main__":
    make_seamless_ocean()
    make_seamless_sky_dome()
    extract_islands()
