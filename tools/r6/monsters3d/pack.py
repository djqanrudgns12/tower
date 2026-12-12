"""몬스터 3D 렌더 격자를 제품 아틀라스(WebP 2밀도 + Phaser JSON Hash)와 색인으로 묶는다.

사용: <spine venv python> tools/r6/monsters3d/pack.py --src <render.py 출력 폴더> [--entity <id> ...]
- 칸마다 투명 여백을 잘라(trim) 선반 방식으로 채운다. 원래 칸 크기(sourceSize)와 위치(spriteSourceSize)를 남겨
  런타임 원점(발밑)이 프레임마다 흔들리지 않는다.
- 고밀도(@4: 4 texel/world)와 저밀도(@2)를 함께 만든다. 저밀도는 프레임별로 따로 줄여(premultiplied) 이웃 칸이 번지지 않는다.
- 색인: src/game/r6/monsters3d.json(번들), 그림: public/assets/r6/monsters3d/<종족>/
"""

from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "public/assets/r6/monsters3d"
INDEX = ROOT / "src/game/r6/monsters3d.json"
PORTRAIT_PX = 256
PAD = 4          # 고밀도 기준 투명 여백(짝수: 저밀도에서 2px)
GAP = 2          # 아틀라스 칸 사이 간격(고밀도)
MAX_W = 4096
WEBP_Q = 92


def even_floor(v: int) -> int:
    return v - (v % 2)


def even_ceil(v: int) -> int:
    return v + (v % 2)


def trim_box(cell: np.ndarray, size: int) -> tuple[int, int, int, int] | None:
    alpha = cell[:, :, 3]
    ys, xs = np.nonzero(alpha > 2)
    if len(xs) == 0:
        return None
    x0 = max(0, even_floor(int(xs.min()) - PAD))
    y0 = max(0, even_floor(int(ys.min()) - PAD))
    x1 = min(size, even_ceil(int(xs.max()) + 1 + PAD))
    y1 = min(size, even_ceil(int(ys.max()) + 1 + PAD))
    if x0 == 0 or y0 == 0 or x1 == size or y1 == size:
        raise SystemExit(f"[monsters3d] 프레임이 칸 가장자리에 닿음: 칸 크기 {size}, 상자 {(x0, y0, x1, y1)} — 렌더 칸을 키우세요")
    return x0, y0, x1 - x0, y1 - y0


def shelf_pack(sizes: list[tuple[int, int]]) -> tuple[list[tuple[int, int]], int, int]:
    """높이 내림차순 선반 채우기. 가장 정사각형에 가까운 폭을 고른다."""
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


def pack_entity(src: Path, entity: str) -> dict:
    layout = json.loads((src / f"{entity}.layout.json").read_text())
    species = entity.split("-", 1)[0]
    frames: list[dict] = []
    for grid_name, grid in layout["grids"].items():
        sheet = np.asarray(Image.open(src / grid["file"]).convert("RGBA"))
        size = grid["framePx"]
        for i, cell in enumerate(grid["cells"]):
            cx, cy = (i % grid["cols"]) * size, (i // grid["cols"]) * size
            px = sheet[cy:cy + size, cx:cx + size]
            box = trim_box(px, size)
            if box is None:
                raise SystemExit(f"[monsters3d] 빈 프레임: {entity} {cell}")
            x, y, w, h = box
            frames.append({"name": f"{cell['anim']}.{cell['dir']}.{cell['frame']}", "grid": grid_name, "size": size,
                           "trim": (x, y, w, h), "pixels": px[y:y + h, x:x + w].copy()})
    pos, width, height = shelf_pack([f["trim"][2:] for f in frames])

    # 몸 높이·너비(고밀도 texel, 발밑 기준): 체력 막대와 클릭 판정 위치에 쓴다.
    move = layout["grids"]["move"]
    ax, ay = move["anchor"]
    walk = [f for f in frames if f["name"].startswith("walk.")]
    top = min(f["trim"][1] + PAD for f in walk)
    half = max(max(ax - (f["trim"][0] + PAD), f["trim"][0] + f["trim"][2] - PAD - ax) for f in walk)

    OUT_DIR.joinpath(species).mkdir(parents=True, exist_ok=True)
    result = {}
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
            tpw = layout["texelPerWorld"] / k
            stem = f"{entity}@{int(tpw)}"
            png = Path(tmp) / f"{stem}.png"
            atlas.save(png)
            out_img = OUT_DIR / species / f"{stem}.webp"
            webp(png, out_img)
            out_json = OUT_DIR / species / f"{stem}.json"
            out_json.write_text(json.dumps({"frames": json_frames, "meta": {
                "image": out_img.name, "size": {"w": width // k, "h": height // k}, "scale": "1",
                "app": "tools/r6/monsters3d/pack.py"}}, ensure_ascii=False, separators=(",", ":")) + "\n")
            result[density] = {
                "texelPerWorld": tpw,
                "image": f"monsters3d/{species}/{out_img.name}",
                "atlas": f"monsters3d/{species}/{out_json.name}",
                "bytes": out_img.stat().st_size,
                "pixels": [width // k, height // k],
                "hash": sha(out_img),
            }
    # 초상화(웨이브 예고·도감): 남쪽(앞 3/4) 걷기 첫 프레임을 정사각 256px로. UI가 맵·타워와 같은 화풍을 쓰게 한다.
    face = next(f for f in frames if f["name"] in ("walk.s.0", "walk.e.0"))
    img = Image.fromarray(face["pixels"], "RGBA")
    side = int(max(img.width, img.height) * 1.12)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(img, ((side - img.width) // 2, side - img.height - int(side * 0.04)))
    with tempfile.TemporaryDirectory() as tmp:
        png = Path(tmp) / "portrait.png"
        square.convert("RGBa").resize((PORTRAIT_PX, PORTRAIT_PX), Image.Resampling.LANCZOS).convert("RGBA").save(png)
        out_img = OUT_DIR / species / f"{entity}-portrait.webp"
        webp(png, out_img)
    result["portrait"] = {"image": f"monsters3d/{species}/{out_img.name}", "bytes": out_img.stat().st_size, "hash": sha(out_img)}
    grids = layout["grids"]
    return {
        "archetype": layout["archetype"],
        "strideCells": layout["strideCells"],
        "bakedScale": layout.get("bakedScale", 1.0),
        "fps": layout["fps"],
        "frames": layout["frames"],
        "dirs": layout["directions"],
        "origin": {name: [round(g["anchor"][0] / g["framePx"], 5), round(g["anchor"][1] / g["framePx"], 5)] for name, g in grids.items()},
        # 아래 값은 모두 구운 크기(bakedScale) 기준이다. 런타임은 종족 표 배율 ÷ bakedScale만 더 곱한다.
        "bodyHeight": round((ay - top) / layout["texelPerWorld"], 2),
        "bodyHalfWidth": round(half / layout["texelPerWorld"], 2),
        **result,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, type=Path)
    ap.add_argument("--entity", action="append")
    args = ap.parse_args()
    entities = args.entity or sorted(p.name[:-len(".layout.json")] for p in args.src.glob("*.layout.json"))
    metas = {}
    for entity in entities:
        meta = pack_entity(args.src, entity)
        metas[entity] = meta
        print(f"[monsters3d] {entity}: hi {meta['hi']['pixels']} {meta['hi']['bytes'] // 1024}KiB · lo {meta['lo']['pixels']} {meta['lo']['bytes'] // 1024}KiB · 몸높이 {meta['bodyHeight']} world px")
    # 여러 작업자가 동시에 패킹해도 색인 항목을 잃지 않게: 잠근 채 다시 읽고 합쳐 원자적으로 쓴다.
    with open(INDEX.with_suffix(".lock"), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        index = json.loads(INDEX.read_text()) if INDEX.exists() else {"version": 1, "entities": {}}
        index["entities"].update(metas)
        index["entities"] = dict(sorted(index["entities"].items()))
        tmp = INDEX.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n")
        os.replace(tmp, INDEX)


if __name__ == "__main__":
    sys.exit(main())
