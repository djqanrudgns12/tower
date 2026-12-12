"""V7(HEAD) vs V9 전후 1440×900 DPR2 기준 확대 비교 PNG를 asset-source/r6/map-v9/review/에 생성한다."""

from __future__ import annotations

import argparse
import io
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[3]
ASSETS_DIR = ROOT / "public/assets/r6/map"
DEFAULT_OUT = ROOT / "asset-source/r6/map-v9/review"


def _load_git_head_webp(rel_path: str) -> Image.Image:
    res = subprocess.run(["git", "show", f"HEAD:{rel_path}"], cwd=ROOT, capture_output=True, check=True)
    return Image.open(io.BytesIO(res.stdout)).convert("RGBA")


def _crop_norm(img: Image.Image, box_norm: tuple[float, float, float, float], target_size: tuple[int, int]) -> Image.Image:
    """정규화 좌표(x0, y0, x1, y1 in 0..1)를 잘라 target_size(1440×900 DPR2 등)로 리샘플한다."""
    w, h = img.size
    x0, y0, x1, y1 = box_norm
    crop = img.crop((int(round(x0 * w)), int(round(y0 * h)), int(round(x1 * w)), int(round(y1 * h))))
    return crop.resize(target_size, Image.Resampling.LANCZOS)


def _label_box(draw: ImageDraw.ImageDraw, x: int, y: int, text: str, bg=(18, 22, 27, 220), fg=(240, 244, 248, 255)):
    tw = len(text) * 8 + 18
    draw.rectangle((x, y, x + tw, y + 26), fill=bg)
    draw.text((x + 9, y + 7), text, fill=fg)


def build_meadow_detail_compare(out_dir: Path):
    """초원 주간 4개 핵심 영역(판석+등불 / 나무+바위+잔디 / 계곡+다리+'가' / 입구+소켓) V7 vs V9 확대 비교."""
    v7 = _load_git_head_webp("public/assets/r6/map/meadow-day-2x.webp").convert("RGB")
    v9 = Image.open(ASSETS_DIR / "meadow-day-3x.webp").convert("RGB")

    # 1440×900 DPR2(2880×1800)에서 overview는 2190×1362 물리픽셀(3.0x).
    # 각 ROI(전체 너비 28%, 높이 32%)를 2x 확대 뷰(1120×780)로 선명하게 대조.
    rois = (
        ("Road Paving + Lantern + Grass Edge", (0.36, 0.25, 0.62, 0.56)),
        ("Broadleaf/Pine + Rocks + Flowers", (0.52, 0.02, 0.80, 0.34)),
        ("Stream + Stone Bridge + Ga Stele", (0.04, 0.64, 0.32, 0.96)),
        ("Entrance Gate + Curb + Hex Socket", (0.09, 0.04, 0.37, 0.36)),
    )
    tile_w, tile_h = 840, 560
    pad = 24
    cols = 2
    rows = len(rois)
    canvas = Image.new("RGB", (pad + cols * (tile_w + pad), pad + rows * (tile_h + pad) + 32), (18, 22, 27))
    draw = ImageDraw.Draw(canvas)
    draw.text((pad, 10), "R6 Map Remaster Compare (1440x900 DPR2 Zoom) - Left: V7 (2048x1274) | Right: V9 (3072x1911, 2x SS)", fill=(230, 159, 36))

    for ri, (label, box) in enumerate(rois):
        y = 36 + pad + ri * (tile_h + pad)
        c7 = _crop_norm(v7, box, (tile_w, tile_h))
        c9 = _crop_norm(v9, box, (tile_w, tile_h))
        canvas.paste(c7, (pad, y))
        canvas.paste(c9, (pad + tile_w + pad, y))
        _label_box(draw, pad + 8, y + 8, f"V7 | {label}")
        _label_box(draw, pad + tile_w + pad + 8, y + 8, f"V9 3x | {label}")

    out_path = out_dir / "compare-meadow-day-dpr2.png"
    canvas.save(out_path, "PNG", optimize=True)
    print(f"[review] saved {out_path}")


def build_all_biomes_compare(out_dir: Path):
    """4바이옴 주간 + 초원 야간 중앙부 DPR2 확대 V7 vs V9 비교."""
    cases = (
        ("meadow-day", (0.28, 0.24, 0.68, 0.64)),
        ("meadow-dark", (0.22, 0.22, 0.62, 0.62)),
        ("river-day", (0.35, 0.20, 0.75, 0.60)),
        ("ochre-day", (0.05, 0.56, 0.45, 0.96)),
        ("snow-day", (0.06, 0.58, 0.46, 0.98)),
    )
    tile_w, tile_h = 840, 520
    pad = 22
    canvas = Image.new("RGB", (pad * 3 + tile_w * 2, 36 + pad + len(cases) * (tile_h + pad)), (18, 22, 27))
    draw = ImageDraw.Draw(canvas)
    draw.text((pad, 10), "All Biomes DPR2 Detail Compare - Left: V7 2x | Right: V9 3x", fill=(47, 181, 163))

    for ri, (name, box) in enumerate(cases):
        v7 = _load_git_head_webp(f"public/assets/r6/map/{name}-2x.webp").convert("RGB")
        v9 = Image.open(ASSETS_DIR / f"{name}-3x.webp").convert("RGB")
        y = 36 + pad + ri * (tile_h + pad)
        canvas.paste(_crop_norm(v7, box, (tile_w, tile_h)), (pad, y))
        canvas.paste(_crop_norm(v9, box, (tile_w, tile_h)), (pad * 2 + tile_w, y))
        _label_box(draw, pad + 8, y + 8, f"V7 2x | {name}")
        _label_box(draw, pad * 2 + tile_w + 8, y + 8, f"V9 3x | {name}")

    out_path = out_dir / "compare-all-biomes-dpr2.png"
    canvas.save(out_path, "PNG", optimize=True)
    print(f"[review] saved {out_path}")


def build_pads_compare(out_dir: Path):
    """4바이옴 설치대 패드 V7 2x(256x96) vs V9 3x(384x144) 확대 비교."""
    biomes = ("meadow", "river", "ochre", "snow")
    tile_w, tile_h = 576, 216
    pad = 20
    canvas = Image.new("RGBA", (pad * 3 + tile_w * 2, 36 + pad + len(biomes) * (tile_h + pad)), (28, 34, 42, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text((pad, 10), "Tower Pads Compare - Left: V7 2x (256x96) | Right: V9 3x (384x144)", fill=(230, 159, 36, 255))

    for ri, b in enumerate(biomes):
        v7 = _load_git_head_webp(f"public/assets/r6/map/{b}-pads-2x.webp").resize((tile_w, tile_h), Image.Resampling.LANCZOS)
        v9 = Image.open(ASSETS_DIR / f"{b}-pads-3x.webp").convert("RGBA").resize((tile_w, tile_h), Image.Resampling.LANCZOS)
        y = 36 + pad + ri * (tile_h + pad)
        canvas.alpha_composite(v7, (pad, y))
        canvas.alpha_composite(v9, (pad * 2 + tile_w, y))
        _label_box(draw, pad + 8, y + 8, f"V7 2x | {b}-pads")
        _label_box(draw, pad * 2 + tile_w + 8, y + 8, f"V9 3x | {b}-pads")

    out_path = out_dir / "compare-pads-v7-vs-v9.png"
    canvas.convert("RGB").save(out_path, "PNG", optimize=True)
    print(f"[review] saved {out_path}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    build_meadow_detail_compare(args.out)
    build_all_biomes_compare(args.out)
    build_pads_compare(args.out)


if __name__ == "__main__":
    main()
