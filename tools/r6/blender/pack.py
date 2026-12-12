"""Blender 그리드를 원형 AA 외곽선(#1E293B)이 있는 WebP 시트와 검수용 비교판으로 묶는다."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "qa"))
from check import R04, manifest_errors, read_image, v8_sprite_quality

OUTLINE_RGB = (30, 41, 59)  # #1E293B (V8 통합 카본-네이비 윤곽선)


def finish_cell(cell, outline_px=1):
    """23색 강제 스냅·사각 MaxFilter를 제거하고 원형 안티앨리어싱 #1E293B 외곽선을 합성한다."""
    arr = np.array(cell.convert("RGBA"), dtype=np.uint8)
    alpha = arr[..., 3]
    nz_y, nz_x = np.nonzero(alpha >= 8)
    if nz_x.size == 0:
        raise ValueError("비어 있는 칸이 있습니다.")
    min_x, max_x = int(nz_x.min()), int(nz_x.max())
    min_y, max_y = int(nz_y.min()), int(nz_y.max())
    if min(min_x, min_y) <= 0 or max_x >= cell.width - 1 or max_y >= cell.height - 1:
        raise ValueError("외곽선을 그릴 여백이 없는 칸이 있습니다.")

    # LANCZOS 리샘플링의 3% 미만 알파 링잉을 제거해 유령 테두리 번짐을 막는다.
    a_f = np.where(alpha >= 8, alpha, 0).astype(np.float32) / 255.0
    radius = 1.35 if outline_px <= 1 else 1.125 * outline_px
    pad = int(math.ceil(radius))
    dilated = np.zeros_like(a_f)
    h, w = a_f.shape
    padded = np.pad(a_f, pad, mode="constant", constant_values=0.0)
    for dy in range(-pad, pad + 1):
        for dx in range(-pad, pad + 1):
            dist = math.hypot(dx, dy)
            if dist > radius:
                continue
            weight = 1.0 if dist <= radius - 0.65 else max(0.0, (radius - dist) / 0.65)
            shifted = padded[pad + dy : pad + dy + h, pad + dx : pad + dx + w]
            np.maximum(dilated, shifted * weight, out=dilated)

    out_a = np.clip(a_f + (1.0 - a_f) * dilated, 0.0, 1.0)
    safe_a = np.where(out_a > 1e-5, out_a, 1.0)
    fg_rgb = arr[..., :3].astype(np.float32)
    bg_rgb = np.array(OUTLINE_RGB, dtype=np.float32)
    comp_rgb = (fg_rgb * a_f[..., None] + bg_rgb[None, None, :] * (dilated * (1.0 - a_f))[..., None]) / safe_a[..., None]

    out = np.zeros_like(arr)
    vis = out_a > (0.5 / 255.0)
    out[vis, :3] = np.clip(np.round(comp_rgb[vis]), 0, 255).astype(np.uint8)
    out[vis, 3] = np.clip(np.round(out_a[vis] * 255.0), 1, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def pack_grid(cells, columns):
    size_w, size_h = cells[0].size
    sheet = Image.new("RGBA", (columns * size_w, math.ceil(len(cells) / columns) * size_h))
    for index, cell in enumerate(cells):
        sheet.paste(cell, (index % columns * size_w, index // columns * size_h))
    return sheet


def pack(out):
    layout = json.loads((out / "layout.json").read_text())
    source = read_image(out / "tower-grid.png")
    size, directions = layout["tile"], layout["directions"]
    levels = layout["levels"]
    if source.size != (len(levels) * size, (directions + 2) * size):
        raise ValueError("Blender 시트 크기와 레이아웃이 다릅니다.")

    def cell(column, row):
        x, y = column * size, row * size
        return finish_cell(source.crop((x, y, x + size, y + size)))

    assets = []

    def save(name, cells, columns, pivot):
        sheet = pack_grid(cells, columns)
        filename = f"{name}.webp"
        path = out / filename
        sheet.save(path, lossless=True, method=6)
        q = v8_sprite_quality(read_image(path))
        if not q["pass"]:
            raise ValueError(f"{name} V8 품질 기준 미달: {', '.join(q['reasons'])}")
        assets.append({
            "id": name, "file": filename, "width": sheet.width, "height": sheet.height,
            "artifactHash": hashlib.sha256(path.read_bytes()).hexdigest(),
            "sprite": {"frameWidth": size, "frameHeight": size, "frameCount": len(cells), "pivot": pivot},
        })

    bodies = [cell(i, 0) for i in range(len(levels))]
    save("rail-bodies", bodies, len(levels), layout["bodyPivot"])
    last_heads = []
    forms = []
    for i, (level, body) in enumerate(zip(levels, bodies)):
        heads = [cell(i, direction + 1) for direction in range(directions)]
        save(f"rail-lv{level}-heads", heads, 4, layout["headPivot"])
        forms.append(Image.alpha_composite(body, heads[2]))
        last_heads = heads
    attacks = [cell(i, directions + 1) for i in range(layout["attack"]["frames"])]
    save("rail-lv20-attack", attacks, len(attacks), layout["headPivot"])
    if len({form.tobytes() for form in forms}) != len(levels):
        raise ValueError("같은 이미지로 렌더된 진화 단계가 있습니다.")

    manifest = {"assets": assets}
    errors = manifest_errors(manifest, out)
    if errors:
        raise ValueError("\n".join(errors))
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")

    board = Image.new("RGBA", (size * len(levels), size * 4), R04[1])
    draw = ImageDraw.Draw(board)
    rows = [
        (forms, [f"Lv{level}" for level in levels]),
        ([Image.alpha_composite(bodies[-1], head) for head in last_heads[:8]], [f"{i * 22.5:g}°" for i in range(8)]),
        ([Image.alpha_composite(bodies[-1], head) for head in last_heads[8:]], [f"{i * 22.5:g}°" for i in range(8, 16)]),
        ([Image.alpha_composite(bodies[-1], head) for head in attacks], [str(i + 1) for i in range(len(attacks))]),
    ]
    for y, (cells, labels) in enumerate(rows):
        for x, (sprite, label) in enumerate(zip(cells, labels)):
            board.alpha_composite(sprite, (x * size, y * size))
            draw.text((x * size + size // 2, (y + 1) * size - 2), label, fill=R04[3], anchor="ms")
    board.save(out / "tower-review.webp", lossless=True, method=6)
    print(json.dumps({
        "assets": len(assets), "forms": len(forms), "bytes": sum((out / a["file"]).stat().st_size for a in assets),
        "headSheets": sum((out / a["file"]).stat().st_size for a in assets if a["id"].endswith("-heads")),
        "attackDistinctFrames": len({frame.tobytes() for frame in attacks}),
    }, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Blender 출력 폴더")
    parser.add_argument("--out", type=Path, help="WebP 출력 폴더")
    parser.add_argument("--reference", type=Path, help="타워 바이블 원화(선택)")
    parser.add_argument("--font", type=Path, help="비교판의 한글 글꼴")
    args = parser.parse_args()
    if args.out:
        from mortar_pack import DEFAULT_FONT, pack_mortar

        layout = json.loads((args.source / "layout.json").read_text())
        pack_assets = pack_mortar
        if layout["towerId"] in ("rail", "cryo", "prism", "hangar", "bastion"):
            from tower_pack import pack_tower

            pack_assets = pack_tower
        pack_assets(
            args.source.resolve(),
            args.out.resolve(),
            args.reference.resolve() if args.reference else None,
            args.font or DEFAULT_FONT,
        )
    elif args.reference or args.font:
        parser.error("비교판 패킹에는 --out이 필요합니다.")
    else:
        pack(args.source.resolve())
