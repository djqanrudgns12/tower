"""이펙트 플립북 렌더 격자를 제품 아틀라스(WebP 2밀도 + Phaser JSON Hash)로 묶는다.

사용: <spine venv python> tools/r6/vfx3d/pack.py --src <render.py 출력 폴더>
- 프레임마다 투명 여백을 잘라(trim) 선반 방식으로 채운다. 원래 칸 크기(sourceSize)와 자리(spriteSourceSize)를 남겨
  런타임 원점(땅 기준점·포구)이 프레임마다 흔들리지 않는다.
- 고밀도(hi: 3 texel/world)와 저밀도(lo: 1.5)를 함께 만든다. 저밀도는 프레임별로 따로 줄여(premultiplied) 이웃이 번지지 않는다.
- meta.effects에 이펙트별 프레임 수·원점·대표 프레임을 적는다. 런타임 표(src/game/r6/vfxTiming.ts VFX3D_EFFECTS)와
  같아야 하며 tests/unit/r6-vfx3d.test.ts가 대조한다.
- 그림: public/assets/r6/vfx/vfx3d-hi.webp·json, vfx3d-lo.webp·json (투명도 무손실, 색 q92)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "public/assets/r6/vfx"
PAD = 4      # 고밀도 투명 여백(짝수: 저밀도 2px)
GAP = 2      # 아틀라스 칸 사이 간격(고밀도)
MAX_W = 4096
WEBP_Q = 92


def even_floor(v: int) -> int:
    return v - (v % 2)


def even_ceil(v: int) -> int:
    return v + (v % 2)


def trim_box(cell: np.ndarray, size: int, label: str) -> tuple[int, int, int, int]:
    alpha = cell[:, :, 3]
    edge = max(int(alpha[0].max()), int(alpha[-1].max()), int(alpha[:, 0].max()), int(alpha[:, -1].max()))
    if edge > 2:
        raise SystemExit(f"[vfx3d] {label}: 그림이 칸 가장자리에 닿음(알파 {edge}) — 렌더 칸을 키우거나 이펙트를 줄이세요")
    ys, xs = np.nonzero(alpha > 2)
    if len(xs) == 0:
        # 다 흩어진 마지막 프레임: 칸 가운데 투명 4px 조각으로 둔다(원래 칸 크기·원점은 그대로).
        print(f"[vfx3d] {label}: 빈 프레임 → 투명 조각")
        c = even_floor(size // 2)
        return c, c, 4, 4
    x0 = max(0, even_floor(int(xs.min()) - PAD))
    y0 = max(0, even_floor(int(ys.min()) - PAD))
    x1 = min(size, even_ceil(int(xs.max()) + 1 + PAD))
    y1 = min(size, even_ceil(int(ys.max()) + 1 + PAD))
    return x0, y0, x1 - x0, y1 - y0


def shelf_pack(sizes: list[tuple[int, int]]) -> tuple[list[tuple[int, int]], int, int]:
    """높이 내림차순 선반 채우기. 폭은 64 단위 후보 중 넓이·정사각에 가장 가까운 것."""
    order = sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0]))
    area = sum((w + GAP) * (h + GAP) for w, h in sizes)
    best = None
    for width in range(512, MAX_W + 1, 64):
        if width < max(w for w, _ in sizes) + GAP:
            continue
        pos = [(0, 0)] * len(sizes)
        x = y = shelf = 0
        for i in order:
            w, h = sizes[i]
            if x + w > width:
                x, y = 0, y + shelf + GAP
                shelf = 0
            pos[i] = (x, y)
            x += w + GAP
            shelf = max(shelf, h)
        height = even_ceil(y + shelf)
        score = max(width, height) * 4 + width * height / max(1, area)
        if best is None or score < best[0]:
            best = (score, pos, width, height)
    assert best is not None
    return best[1], best[2], best[3]


def webp(png: Path, out: Path) -> None:
    exe = shutil.which("cwebp")
    if not exe:
        raise SystemExit("cwebp가 없습니다(brew install webp)")
    subprocess.run([exe, "-quiet", "-q", str(WEBP_Q), "-alpha_q", "100", "-m", "6", "-exact", str(png), "-o", str(out)], check=True)


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, type=Path)
    args = ap.parse_args()
    layout = json.loads((args.src / "layout.json").read_text())
    frames: list[dict] = []
    effects_meta = {}
    for name in layout["order"]:
        eff = layout["effects"][name]
        sheet = np.asarray(Image.open(args.src / eff["file"]).convert("RGBA"))
        size = eff["framePx"]
        if sheet.shape[1] != size * eff["frames"] or sheet.shape[0] != size:
            raise SystemExit(f"[vfx3d] {name}: 격자 크기가 맞지 않음 {sheet.shape}")
        boxes = []
        for i in range(eff["frames"]):
            px = sheet[:, i * size:(i + 1) * size]
            x, y, w, h = trim_box(px, size, f"{name}.{i}")
            boxes.append((x, y, w, h))
            frames.append({"name": f"{name}.{i}", "size": size, "trim": (x, y, w, h), "pixels": px[y:y + h, x:x + w].copy()})
        ax, ay = eff["anchor"]
        # 원점(땅 기준점)에서 가장 먼 그림 끝(고밀도 texel): 화면 밖 판정·검수용.
        left = min(b[0] for b in boxes)
        right = max(b[0] + b[2] for b in boxes)
        top = min(b[1] for b in boxes)
        bottom = max(b[1] + b[3] for b in boxes)
        effects_meta[name] = {
            "frames": eff["frames"], "origin": [ax, ay], "peak": eff["peak"], "sourcePx": size,
            "extent": [round((ax * size - left) / layout["texelPerWorld"], 1), round((ay * size - top) / layout["texelPerWorld"], 1),
                       round((right - ax * size) / layout["texelPerWorld"], 1), round((bottom - ay * size) / layout["texelPerWorld"], 1)],
        }
    pos, width, height = shelf_pack([f["trim"][2:] for f in frames])
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    report = {}
    with tempfile.TemporaryDirectory() as tmp:
        for density, k in (("hi", 1), ("lo", 2)):
            atlas = Image.new("RGBA", (width // k, height // k), (0, 0, 0, 0))
            json_frames = {}
            for f, (px_, py_) in zip(frames, pos):
                x, y, w, h = f["trim"]
                img = Image.fromarray(f["pixels"], "RGBA")
                if k > 1:
                    img = img.convert("RGBa").resize((w // k, h // k), Image.Resampling.LANCZOS).convert("RGBA")
                atlas.paste(img, (px_ // k, py_ // k))
                json_frames[f["name"]] = {
                    "frame": {"x": px_ // k, "y": py_ // k, "w": w // k, "h": h // k},
                    "rotated": False, "trimmed": True,
                    "spriteSourceSize": {"x": x // k, "y": y // k, "w": w // k, "h": h // k},
                    "sourceSize": {"w": f["size"] // k, "h": f["size"] // k},
                }
            png = Path(tmp) / f"vfx3d-{density}.png"
            atlas.save(png)
            out_img = OUT_DIR / f"vfx3d-{density}.webp"
            webp(png, out_img)
            (OUT_DIR / f"vfx3d-{density}.json").write_text(json.dumps({"frames": json_frames, "meta": {
                "image": out_img.name, "size": {"w": width // k, "h": height // k}, "scale": "1",
                "texelPerWorld": layout["texelPerWorld"] / k, "effects": effects_meta,
                "hash": sha(out_img), "app": "tools/r6/vfx3d/pack.py"}}, ensure_ascii=False, separators=(",", ":")) + "\n")
            report[density] = (width // k, height // k, out_img.stat().st_size)
    for name, meta in effects_meta.items():
        print(f"[vfx3d] {name}: {meta['frames']}프레임 · 원점 {meta['origin']} · 범위(world px 좌·위·우·아래) {meta['extent']}")
    for density, (w, h, b) in report.items():
        print(f"[vfx3d] {density}: {w}×{h} · {b / 1024:.0f}KiB · VRAM {w * h * 4 / 1048576:.1f}MiB")


if __name__ == "__main__":
    main()
