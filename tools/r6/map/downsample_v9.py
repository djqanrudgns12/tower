"""V9 2x 슈퍼샘플 PNG(*_ss.png)를 Lanczos 축소해 최종 마스터(3x/2x/1x)로 정리한다."""

from __future__ import annotations

import argparse
import subprocess
from pathlib import Path

from PIL import Image

BIOMES = ("meadow", "river", "ochre", "snow")
V9_3X_SIZE = (3072, 1911)
V7_HIGH_SIZE = (2048, 1274)
V7_NORM_SIZE = (1440, 896)
MAX_MASTER_PNG_BYTES = 20 * 1024 * 1024


def save_master(img: Image.Image, png_path: Path) -> Path:
    """PNG로 저장하되 20MB를 넘으면 무손실 WebP로 전환하고 PNG를 삭제한다."""
    img.save(png_path, "PNG", optimize=True)
    webp_path = png_path.with_suffix(".webp")
    if png_path.stat().st_size > MAX_MASTER_PNG_BYTES:
        subprocess.run(["cwebp", "-quiet", "-lossless", "-z", "9", str(png_path), "-o", str(webp_path)], check=True)
        png_path.unlink(missing_ok=True)
        return webp_path
    if webp_path.exists():
        webp_path.unlink()
    return png_path


def downsample_biome(source: Path, biome: str):
    guides = source / "guides"

    # 1) 지형 6144×3822 -> 3072×1911 (3x) 및 호환 2048×1274 (2x)
    for theme in ("day", "dark"):
        ss_path = source / f"{biome}-{theme}-3x_ss.png"
        if not ss_path.exists():
            continue
        with Image.open(ss_path).convert("RGB") as im:
            master_3x = im.resize(V9_3X_SIZE, Image.Resampling.LANCZOS)
            out_3x = save_master(master_3x, source / f"{biome}-{theme}-3x.png")
            master_2x = master_3x.resize(V7_HIGH_SIZE, Image.Resampling.LANCZOS)
            master_2x.save(source / f"{biome}-{theme}-2x.png", "PNG", optimize=True)
        ss_path.unlink()
        print(f"[downsample_v9] {out_3x.name} ({out_3x.stat().st_size // 1024} KiB)")

    # 2) 성문 앞/뒤(주·야간) 6144×3822 -> 3072×1911(3x), 2048×1274(2x), 1440×896(1x) (RGBA)
    for layer in ("gate-back", "gate-front", "gate-back-dark", "gate-front-dark"):
        ss_path = guides / f"{layer}-3x_ss.png"
        if not ss_path.exists():
            continue
        with Image.open(ss_path).convert("RGBA") as im:
            g3 = im.resize(V9_3X_SIZE, Image.Resampling.LANCZOS)
            g3.save(guides / f"{layer}-3x.png", "PNG", optimize=True)
            g2 = g3.resize(V7_HIGH_SIZE, Image.Resampling.LANCZOS)
            g2.save(guides / f"{layer}-2x.png", "PNG", optimize=True)
            g1 = g3.resize(V7_NORM_SIZE, Image.Resampling.LANCZOS)
            g1.save(guides / f"{layer}-1x.png", "PNG", optimize=True)
        ss_path.unlink()
        print(f"[downsample_v9] {layer} 3x/2x/1x 완료")

    # 3) 설치대 패드 384×288 -> 192×144(3x), 128×96(2x), 64×48(1x)
    for theme in ("day", "dark"):
        for selected in (False, True):
            sel = "-selected" if selected else ""
            ss_path = guides / f"pad-{biome}-{theme}{sel}-3x_ss.png"
            if not ss_path.exists():
                continue
            with Image.open(ss_path).convert("RGBA") as im:
                p3 = im.resize((192, 144), Image.Resampling.LANCZOS)
                p2 = im.resize((128, 96), Image.Resampling.LANCZOS)
                p1 = im.resize((64, 48), Image.Resampling.LANCZOS)
                for suffix, p_img in (("-3x", p3), ("-2x", p2), ("", p1)):
                    fname = f"pad-{biome}-{theme}{sel}{suffix}.png"
                    p_img.save(guides / fname, "PNG", optimize=True)
                    if biome == "meadow":
                        compat = f"pad-{theme}{sel}{suffix}.png"
                        p_img.save(guides / compat, "PNG", optimize=True)
            ss_path.unlink()

    # 4) 홈 프리뷰 1920×1152 -> 960×576
    plateau_ss = source / "meadow-plateau_ss.png"
    if plateau_ss.exists():
        with Image.open(plateau_ss).convert("RGB") as im:
            im.resize((960, 576), Image.Resampling.LANCZOS).save(source / "meadow-plateau.png", "PNG", optimize=True)
        plateau_ss.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--biome", choices=BIOMES, default=None)
    parser.add_argument("--all", action="store_true")
    args = parser.parse_args()
    targets = BIOMES if args.all else ((args.biome,) if args.biome else BIOMES)
    for b in targets:
        downsample_biome(args.source.resolve(), b)


if __name__ == "__main__":
    main()
