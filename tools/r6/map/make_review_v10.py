"""V9 원본 커밋과 V10 패킹 결과를 같은 3x 해상도에서 나란히 비교한다."""

import argparse
import io
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[3]
REL = Path("public/assets/r6/map")
REVIEW = ROOT / "asset-source/r6/map-v10/review"


def render(assets, rows, name):
    sides = []
    for label, file, box, size in rows:
        pair = []
        for version in ("V9", "V10"):
            if version == "V9":
                data = subprocess.check_output(["git", "show", f"e904b90a:{REL/file}"], cwd=ROOT)
                src = io.BytesIO(data)
            else:
                src = assets / file
            with Image.open(src) as image:
                roi = image.crop(box) if box else image
                thumb = roi.convert("RGBA").resize(size, Image.Resampling.LANCZOS)
            tile = Image.new("RGB", (size[0]+12, size[1]+36), "#171e24")
            tile.paste(thumb, (6, 30), thumb)
            ImageDraw.Draw(tile).text((12, 8), f"{version}    {label}", fill="#ffd98a", font_size=15)
            pair.append(tile)
        sides.append(pair)
    sheet = Image.new("RGB", (sides[0][0].width*2, sum(a.height for a, _ in sides)), "#171e24")
    y = 0
    for a, b in sides:
        sheet.paste(a, (0, y))
        sheet.paste(b, (a.width, y))
        y += a.height
    sheet.save(REVIEW / name)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--assets", type=Path, default=ROOT / REL)
    parser.add_argument("--pilot", action="store_true")
    args = parser.parse_args()
    REVIEW.mkdir(parents=True, exist_ok=True)
    if args.pilot:
        # 3x 원본 폭 3072를 DPR2 전장 폭 2190 물리 픽셀 기준으로 맞춘 뒤 1.5배 확대.
        rows = [(label, f"meadow-{theme}-3x.webp", (x, y, x+784, y+448), (840, 480))
                for label, theme, x, y in (("01", "day", 1470, 80), ("02", "day", 946, 620),
                                            ("03", "day", 460, 1360), ("04", "dark", 1110, 530))]
        rows.append(("05", "meadow-pads-3x.webp", None, (840, 315)))
        render(args.assets, rows, "compare-meadow-dpr2.png")
    else:
        for theme in ("day", "dark"):
            rows = [(biome, f"{biome}-{theme}-3x.webp", None, (912, 567))
                    for biome in ("meadow", "river", "ochre", "snow")]
            render(args.assets, rows, f"compare-{theme}.png")


if __name__ == "__main__":
    main()
