"""V7 통합 동적 FX · 타워 접촉 그림자 POT 아틀라스(256×256)를 생성한다."""

from __future__ import annotations

import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ATLAS_SIZE = (256, 256)
MAX_FX_ATLAS_BYTES = 40 * 1024

# 각 프레임 배치: (x, y, w, h) — 2px 이상 투명 거터 확보
FX_RECTS: dict[str, tuple[int, int, int, int]] = {
    "cloud_soft": (2, 2, 128, 64),
    "contact_shadow": (134, 2, 64, 32),
    "water_shimmer": (134, 38, 64, 32),
    "splash_puff": (202, 2, 32, 32),
    "seed_mote": (202, 38, 32, 32),
    "lantern_glow": (2, 74, 64, 64),
    "portal_veil": (70, 74, 64, 64),
    "firefly_mist": (138, 74, 32, 32),
    "dust_wisp": (174, 74, 32, 32),
    "snow_flake": (138, 110, 32, 32),
}


def _encode_cwebp(img: Image.Image, out_path: Path, lossless: bool = True, quality: int = 94) -> int:
    tmp_png = out_path.with_suffix(".fx.tmp.png")
    img.save(tmp_png, "PNG")
    cmd = ["cwebp", "-quiet", "-m", "6"]
    if lossless:
        cmd += ["-lossless", "-z", "9"]
    else:
        cmd += ["-q", str(quality), "-alpha_q", "100"]
    cmd += [str(tmp_png), "-o", str(out_path)]
    try:
        subprocess.run(cmd, check=True)
    finally:
        tmp_png.unlink(missing_ok=True)
    return out_path.stat().st_size


def _make_contact_shadow(w: int = 64, h: int = 32) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx + 0.5 - w * 0.5) / (w * 0.44)
    ny = (yy + 0.5 - h * 0.5) / (h * 0.42)
    r2 = nx * nx + ny * ny
    alpha = np.where(r2 >= 1.0, 0.0, np.exp(-r2 * 2.8) * np.maximum(0.0, 1.0 - r2) ** 1.1)
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[..., 0] = 16
    rgba[..., 1] = 20
    rgba[..., 2] = 24
    rgba[..., 3] = np.clip(alpha * 218.0, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def _make_cloud_soft(w: int = 128, h: int = 64) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    blobs = (
        (0.32, 0.56, 0.25, 0.30, 0.65),
        (0.50, 0.44, 0.30, 0.36, 0.85),
        (0.68, 0.56, 0.24, 0.28, 0.70),
        (0.50, 0.62, 0.36, 0.24, 0.55),
    )
    acc = np.zeros((h, w), dtype=np.float32)
    for bx, by, rx, ry, weight in blobs:
        dx = (xx + 0.5 - bx * w) / (rx * w)
        dy = (yy + 0.5 - by * h) / (ry * h)
        r2 = dx * dx + dy * dy
        b = np.where(r2 >= 1.0, 0.0, (np.maximum(0.0, 1.0 - r2) ** 1.8) * weight)
        acc = 1.0 - (1.0 - acc) * (1.0 - b)
    edge_x = np.minimum(xx / 8.0, (w - 1 - xx) / 8.0)
    edge_y = np.minimum(yy / 8.0, (h - 1 - yy) / 8.0)
    fade = np.clip(np.minimum(edge_x, edge_y), 0.0, 1.0)
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[..., 0] = 28
    rgba[..., 1] = 36
    rgba[..., 2] = 32
    rgba[..., 3] = np.clip(acc * fade * 210.0, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def _make_lantern_glow(w: int = 64, h: int = 64) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx + 0.5 - w * 0.5) / (w * 0.45)
    ny = (yy + 0.5 - h * 0.5) / (h * 0.45)
    r2 = nx * nx + ny * ny
    core = np.where(r2 >= 1.0, 0.0, np.exp(-r2 * 4.5) * np.maximum(0.0, 1.0 - r2))
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[..., 0] = 255
    rgba[..., 1] = 224
    rgba[..., 2] = 132
    rgba[..., 3] = np.clip(core * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def _alpha_tinted(mask_l: Image.Image, rgb: tuple[int, int, int]) -> Image.Image:
    """검은 프린지 없이 단일 RGB에 부드러운 알파 마스크만 입힌다."""
    w, h = mask_l.size
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[..., 0] = rgb[0]
    rgba[..., 1] = rgb[1]
    rgba[..., 2] = rgb[2]
    rgba[..., 3] = np.asarray(mask_l, dtype=np.uint8)
    return Image.fromarray(rgba, "RGBA")


def _make_water_shimmer(w: int = 64, h: int = 32) -> Image.Image:
    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    draw.line([(8, 12), (34, 8), (54, 10)], fill=215, width=3)
    draw.line([(12, 21), (36, 18), (56, 20)], fill=165, width=2)
    return _alpha_tinted(mask.filter(ImageFilter.GaussianBlur(1.4)), (235, 252, 255))


def _make_splash_puff(w: int = 32, h: int = 32) -> Image.Image:
    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    for cx, cy, r, a in ((16, 15, 6, 215), (10, 19, 4, 175), (22, 18, 4, 180)):
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=a)
    return _alpha_tinted(mask.filter(ImageFilter.GaussianBlur(1.5)), (240, 253, 255))


def _make_portal_veil(w: int = 64, h: int = 64) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx + 0.5 - w * 0.5) / (w * 0.44)
    ny = (yy + 0.5 - h * 0.5) / (h * 0.46)
    mask = np.clip(1.0 - nx * nx, 0.0, 1.0) ** 1.3 * np.clip(1.0 - ny * ny, 0.0, 1.0) ** 1.2
    streak = 0.72 + 0.28 * np.sin(nx * 9.0 + ny * 3.0)
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[..., 0] = 135
    rgba[..., 1] = 248
    rgba[..., 2] = 238
    rgba[..., 3] = np.clip(mask * streak * 215.0, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def _make_seed_mote(w: int = 32, h: int = 32) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.hypot(xx + 0.5 - 16.0, yy + 0.5 - 16.0) / 13.0
    a = np.where(r >= 1.0, 0.0, np.exp(-r * r * 5.2) * np.maximum(0.0, 1.0 - r))
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[..., :3] = 255
    rgba[..., 3] = np.clip(a * 245.0, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def _make_firefly_mist(w: int = 32, h: int = 32) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.hypot(xx + 0.5 - 16.0, yy + 0.5 - 16.0) / 13.5
    a = np.where(r >= 1.0, 0.0, np.exp(-r * r * 4.2) * np.maximum(0.0, 1.0 - r))
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[..., 0] = 186
    rgba[..., 1] = 252
    rgba[..., 2] = 232
    rgba[..., 3] = np.clip(a * 240.0, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def _make_dust_wisp(w: int = 32, h: int = 32) -> Image.Image:
    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    draw.polygon([(6, 20), (14, 10), (26, 12), (18, 22)], fill=220)
    return _alpha_tinted(mask.filter(ImageFilter.GaussianBlur(1.8)), (255, 240, 208))


def _make_snow_flake(w: int = 32, h: int = 32) -> Image.Image:
    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    cx, cy = w * 0.5, h * 0.5
    for k in range(6):
        ang = k * math.tau / 6.0
        x2 = cx + math.cos(ang) * 9.0
        y2 = cy + math.sin(ang) * 9.0
        draw.line([(cx, cy), (x2, y2)], fill=235, width=2)
    draw.ellipse((cx - 3, cy - 3, cx + 3, cy + 3), fill=248)
    return _alpha_tinted(mask.filter(ImageFilter.GaussianBlur(1.0)), (250, 253, 255))


def build_fx_atlas(out_path: Path) -> dict:
    """256×256 POT 통합 FX 아틀라스를 생성하고 메타데이터를 반환한다."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet = Image.new("RGBA", ATLAS_SIZE, (0, 0, 0, 0))
    builders = {
        "cloud_soft": _make_cloud_soft,
        "contact_shadow": _make_contact_shadow,
        "water_shimmer": _make_water_shimmer,
        "splash_puff": _make_splash_puff,
        "seed_mote": _make_seed_mote,
        "lantern_glow": _make_lantern_glow,
        "portal_veil": _make_portal_veil,
        "firefly_mist": _make_firefly_mist,
        "dust_wisp": _make_dust_wisp,
        "snow_flake": _make_snow_flake,
    }
    for name, (x, y, w, h) in FX_RECTS.items():
        part = builders[name](w, h)
        assert part.size == (w, h), f"{name} 크기 불일치: {part.size}"
        sheet.paste(part, (x, y))

    size = _encode_cwebp(sheet, out_path, lossless=True)
    if size > MAX_FX_ATLAS_BYTES:
        size = _encode_cwebp(sheet, out_path, lossless=False, quality=94)
    if size > MAX_FX_ATLAS_BYTES:
        raise ValueError(f"map-fx-atlas.webp 예산 초과: {size}B > {MAX_FX_ATLAS_BYTES}B")

    return {
        "file": out_path.name,
        "size": list(ATLAS_SIZE),
        "bytes": size,
        "vramBytes": ATLAS_SIZE[0] * ATLAS_SIZE[1] * 4,
        "frames": {name: list(rect) for name, rect in FX_RECTS.items()},
    }


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[3]
    meta = build_fx_atlas(root / "public/assets/r6/map/map-fx-atlas.webp")
    print(f"[fx_atlas] 생성 완료: {meta['bytes']}B, frames={len(meta['frames'])}")
