"""몬스터 3D 렌더 격자를 제품 아틀라스(WebP 2~3밀도 + Phaser JSON Hash)와 색인으로 묶는다.

사용: <spine venv python> tools/r6/monsters3d/pack.py --src <render.py 출력 폴더> [--entity <id> ...]
- 칸마다 투명 여백을 잘라(trim) 선반 방식으로 채운다. 원래 칸 크기(sourceSize)와 위치(spriteSourceSize)를 남겨
  런타임 원점(발밑)이 프레임마다 흔들리지 않는다.
- 고밀도(@4: 4 texel/world)·중밀도(@3)·저밀도(@2)를 함께 만든다. 줄인 밀도는 프레임별로 따로 줄여(premultiplied) 이웃 칸이 번지지 않는다.
  중밀도는 DPR2 화면(약 2.7~3.2 물리 px/world)에서 거의 1:1로 맞아 가장 또렷하고 VRAM은 고밀도의 56%다(WebGL1이라 이 크기 아틀라스엔 밉맵이 없다).
- `--from-atlas`: 렌더 원본 없이 이미 낸 @4 아틀라스에서 칸을 되살려 중밀도(@3)만 더한다(@4·@2 파일은 그대로 둔다).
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
PAD = 4          # 고밀도 기준 투명 여백(저밀도에서 2px)
ALIGN = 4        # 칸 좌표 정렬: 4의 배수라야 @3(×3/4)·@2(×1/2) 좌표가 정수로 떨어져 발밑 원점이 흔들리지 않는다
GAP = 2          # 아틀라스 칸 사이 간격
# (이름, 고밀도 대비 배율 분자/4): @4·@3·@2
DENSITIES = (("hi", 4), ("md", 3), ("lo", 2))
MAX_W = 4096
WEBP_Q = 92


def even_floor(v: int) -> int:
    return v - (v % 2)


def even_ceil(v: int) -> int:
    return v + (v % 2)


def align_floor(v: int) -> int:
    return v - (v % ALIGN)


def align_ceil(v: int) -> int:
    return v + (-v % ALIGN)


def trim_box(cell: np.ndarray, size: int) -> tuple[int, int, int, int] | None:
    alpha = cell[:, :, 3]
    ys, xs = np.nonzero(alpha > 2)
    if len(xs) == 0:
        return None
    x0 = max(0, align_floor(int(xs.min()) - PAD))
    y0 = max(0, align_floor(int(ys.min()) - PAD))
    x1 = min(size, align_ceil(int(xs.max()) + 1 + PAD))
    y1 = min(size, align_ceil(int(ys.max()) + 1 + PAD))
    if x0 == 0 or y0 == 0 or x1 == size or y1 == size:
        raise SystemExit(f"[monsters3d] 프레임이 칸 가장자리에 닿음: 칸 크기 {size}, 상자 {(x0, y0, x1, y1)} — 렌더 칸을 키우세요")
    return x0, y0, x1 - x0, y1 - y0


def shelf_pack(sizes: list[tuple[int, int]]) -> tuple[list[tuple[int, int]], int, int]:
    """높이 내림차순 선반 채우기. 가장 정사각형에 가까운 폭을 고른다."""
    order = sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0]))
    area = sum((w + GAP) * (h + GAP) for w, h in sizes)
    best = None
    for width in range(256, MAX_W + 1, 32):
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


def frames_from_render(src: Path, entity: str) -> tuple[dict, list[dict]]:
    layout = json.loads((src / f"{entity}.layout.json").read_text())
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
    return layout, frames


def frames_from_atlas(entity: str, meta: dict) -> tuple[dict, list[dict]]:
    """이미 낸 @4 아틀라스에서 원래 칸을 되살린다(렌더 원본이 없는 개체에 중밀도를 더할 때)."""
    atlas_json = json.loads((ROOT / "public/assets/r6" / meta["hi"]["atlas"]).read_text())
    sheet = np.asarray(Image.open(ROOT / "public/assets/r6" / meta["hi"]["image"]).convert("RGBA"))
    grids: dict[str, dict] = {}
    frames: list[dict] = []
    for name, fr in atlas_json["frames"].items():
        grid_name = "fall" if name.startswith("fall.") else "move"
        size = fr["sourceSize"]["w"]
        grids.setdefault(grid_name, {"framePx": size, "anchor": [round(v * size) for v in meta["origin"][grid_name]]})
        f, o = fr["frame"], fr["spriteSourceSize"]
        cell = np.zeros((size, size, 4), np.uint8)
        cell[o["y"]:o["y"] + o["h"], o["x"]:o["x"] + o["w"]] = sheet[f["y"]:f["y"] + f["h"], f["x"]:f["x"] + f["w"]]
        box = trim_box(cell, size)
        if box is None:
            raise SystemExit(f"[monsters3d] 빈 프레임: {entity} {name}")
        x, y, w, h = box
        frames.append({"name": name, "grid": grid_name, "size": size, "trim": (x, y, w, h), "pixels": cell[y:y + h, x:x + w].copy()})
    layout = {"texelPerWorld": meta["hi"]["texelPerWorld"], "archetype": meta["archetype"], "strideCells": meta["strideCells"],
              "bakedScale": meta["bakedScale"], "fps": meta["fps"], "frames": meta["frames"], "directions": meta["dirs"], "grids": grids}
    return layout, frames


def pack_entity(entity: str, layout: dict, frames: list[dict], only: tuple[str, ...] = ()) -> dict:
    species = entity.split("-", 1)[0]
    # 몸 높이·너비(고밀도 texel, 발밑 기준): 체력 막대와 클릭 판정 위치에 쓴다.
    move = layout["grids"]["move"]
    ax, ay = move["anchor"]
    walk = [f for f in frames if f["name"].startswith("walk.")]
    top = min(f["trim"][1] + PAD for f in walk)
    half = max(max(ax - (f["trim"][0] + PAD), f["trim"][0] + f["trim"][2] - PAD - ax) for f in walk)

    OUT_DIR.joinpath(species).mkdir(parents=True, exist_ok=True)
    result = {}
    densities = DENSITIES
    _, w4, h4 = shelf_pack([f["trim"][2:] for f in frames])
    if max(w4, h4) > MAX_W:
        # 큰 보스(구운 배율 1.5배 이상): @4 아틀라스가 WebGL 최대 텍스처(4096)를 넘으면 @3을 최고 밀도로 쓰고 중밀도는 두지 않는다.
        densities = (("hi", 3), ("lo", 2))
    with tempfile.TemporaryDirectory() as tmp:
        for density, num in densities:
            if only and density not in only:
                continue
            sizes = [(f["trim"][2] * num // 4, f["trim"][3] * num // 4) for f in frames]
            pos, width, height = shelf_pack(sizes)
            if max(width, height) > MAX_W:
                raise SystemExit(f"[monsters3d] {entity} {density} 아틀라스 {width}x{height}가 {MAX_W}를 넘습니다: 모델(부피)을 줄이세요")
            atlas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            json_frames = {}
            for f, (px_, py_), (sw, sh) in zip(frames, pos, sizes):
                x, y, w, h = f["trim"]
                img = Image.fromarray(f["pixels"], "RGBA")
                if num != 4:
                    img = img.convert("RGBa").resize((sw, sh), Image.Resampling.LANCZOS).convert("RGBA")
                atlas.paste(img, (px_, py_))
                json_frames[f["name"]] = {
                    "frame": {"x": px_, "y": py_, "w": sw, "h": sh},
                    "rotated": False, "trimmed": True,
                    "spriteSourceSize": {"x": x * num // 4, "y": y * num // 4, "w": sw, "h": sh},
                    "sourceSize": {"w": f["size"] * num // 4, "h": f["size"] * num // 4},
                }
            tpw = layout["texelPerWorld"] * num / 4
            stem = f"{entity}@{int(tpw)}"
            png = Path(tmp) / f"{stem}.png"
            atlas.save(png)
            out_img = OUT_DIR / species / f"{stem}.webp"
            webp(png, out_img)
            out_json = OUT_DIR / species / f"{stem}.json"
            out_json.write_text(json.dumps({"frames": json_frames, "meta": {
                "image": out_img.name, "size": {"w": width, "h": height}, "scale": "1",
                "app": "tools/r6/monsters3d/pack.py"}}, ensure_ascii=False, separators=(",", ":")) + "\n")
            result[density] = {
                "texelPerWorld": tpw,
                "image": f"monsters3d/{species}/{out_img.name}",
                "atlas": f"monsters3d/{species}/{out_json.name}",
                "bytes": out_img.stat().st_size,
                "pixels": [width, height],
                "hash": sha(out_img),
            }
    if only:
        return result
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
    ap.add_argument("--src", type=Path, help="render.py 출력 폴더")
    ap.add_argument("--entity", action="append")
    ap.add_argument("--from-atlas", action="store_true", help="렌더 원본 없이 @4 아틀라스에서 중밀도(@3)만 더한다")
    args = ap.parse_args()
    metas = {}
    if args.from_atlas:
        index = json.loads(INDEX.read_text())["entities"]
        for entity in args.entity or sorted(k for k, v in index.items() if "md" not in v):
            # @3이 최고 밀도인 대장은 이미 @3 파일을 쓴다. @4로 간주해 다시 줄이면 안 된다.
            if index[entity]["hi"]["texelPerWorld"] != 4:
                continue
            layout, frames = frames_from_atlas(entity, index[entity])
            added = pack_entity(entity, layout, frames, only=("md",))
            if added:
                metas[entity] = {**index[entity], **added}
                print(f"[monsters3d] {entity}: md {added['md']['pixels']} {added['md']['bytes'] // 1024}KiB")
    else:
        if not args.src:
            raise SystemExit("--src 또는 --from-atlas가 필요합니다")
        entities = args.entity or sorted(p.name[:-len(".layout.json")] for p in args.src.glob("*.layout.json"))
        for entity in entities:
            layout, frames = frames_from_render(args.src, entity)
            meta = pack_entity(entity, layout, frames)
            metas[entity] = meta
            sizes = " · ".join(
                f"{key} {meta[key]['pixels']} {meta[key]['bytes'] // 1024}KiB"
                for key, _ in DENSITIES if key in meta
            )
            print(f"[monsters3d] {entity}: {sizes} · 몸높이 {meta['bodyHeight']} world px")
    if not metas:
        return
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
