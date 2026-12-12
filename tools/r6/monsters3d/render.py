"""몬스터 3D 시트 렌더 진입점.

사용: Blender -b --factory-startup -P tools/r6/monsters3d/render.py -- --entity machine-infantry-t1 --out <폴더> [--dirs e,s] [--anims walk,hit,fall]
출력: <폴더>/<entity>-move.png(보행·피격 격자), <entity>-fall.png(쓰러짐 격자), <entity>.layout.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

THIS = Path(__file__).resolve().parent
if str(THIS) not in sys.path:
    sys.path.insert(0, str(THIS))

import bpy  # noqa: E402

import importlib  # noqa: E402

import kit  # noqa: E402

# 종족 모듈(<종족>.py)마다 BUILDERS = {"<종족>-<역할>": (모델 함수, 동작 모듈 이름, 모델 배율)}를 둔다.
# 동작 모듈은 같은 폴더의 <이름>.py(biped·legged·hover·wheeled …)이며 walk/hit/fall(body, f, n)을 낸다.
# 종족·동작을 더할 때 이 파일은 고치지 않는다(여러 작업자가 동시에 종족을 늘려도 충돌하지 않게).


def resolve(entity: str):
    """종족 모듈의 BUILDERS에서 개체 id(예: human-boss-t2)를 먼저, 없으면 종족-역할(human-boss)을 찾는다.
    단계마다 원형이 다른 보스(장군 → 전차)는 개체 id 항목으로 원형을 따로 준다."""
    species = entity.split("-", 1)[0]
    table = importlib.import_module(species).BUILDERS
    builder, archetype, model_scale = table.get(entity) or table[entity.rsplit("-", 1)[0]]
    return builder, archetype, model_scale, importlib.import_module(archetype)

# 종족 표 크기 배율 중 이 값을 넘는 부분은 렌더에 굽는다(런타임 확대로 흐려지지 않게). 보스 2.2 → 1.69배로 렌더.
BAKE_ABOVE = 1.3
CATALOG = Path(__file__).resolve().parents[3] / "src/game/r6/monsters"

MOVE_FRAME_PX = 384
MOVE_ANCHOR = (0.5, 0.72)
FALL_FRAME_PX = 512
FALL_ANCHOR = (0.5, 0.60)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--entity", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--dirs", default="e,s,w,n")
    ap.add_argument("--anims", default="walk,hit,fall")
    args = ap.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    base, tier = args.entity.rsplit("-", 1)
    builder, archetype, model_scale, motion = resolve(args.entity)
    rig, body = builder(tier)
    species = args.entity.split("-", 1)[0]
    entities = json.loads((CATALOG / f"{species}.json").read_text())["entities"]
    catalog_scale = entities.get(args.entity, {}).get("scale", 1.0)
    baked = round(max(1.0, catalog_scale / BAKE_ABOVE), 3)
    move_px = int(round(MOVE_FRAME_PX * baked / 4) * 4)
    fall_px = int(round(FALL_FRAME_PX * baked / 4) * 4)
    total_scale = model_scale * baked
    spec = kit.MotionSpec(stride=body.stride)
    dirs = [d for d in args.dirs.split(",") if d]
    anims = [a for a in args.anims.split(",") if a]
    frames = {"walk": spec.walk_frames, "hit": spec.hit_frames, "fall": spec.fall_frames}


    def pose(anim: str, f: int, n: int):
        return getattr(motion, anim)(body, f, n)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    grids = {}
    move = [kit.Cell(a, d, f, pose(a, f, frames[a])) for a in anims if a != "fall" for d in dirs for f in range(frames[a])]
    if move:
        grids["move"] = kit.render_grid(rig, move, out / f"{args.entity}-move.png", move_px, MOVE_ANCHOR,
                                        line_px=1.3, cols=max(frames[a] for a in anims if a != "fall"), model_scale=total_scale)
    if "fall" in anims:
        fall = [kit.Cell("fall", d, f, pose("fall", f, frames["fall"])) for d in dirs for f in range(frames["fall"])]
        grids["fall"] = kit.render_grid(rig, fall, out / f"{args.entity}-fall.png", fall_px, FALL_ANCHOR,
                                        line_px=1.3, cols=frames["fall"], model_scale=total_scale)
    layout = {
        "entity": args.entity, "archetype": archetype, "texelPerWorld": kit.TEXEL_PER_WORLD,
        "pxPerUnit": kit.PX_PER_UNIT, "strideCells": round(body.stride * total_scale, 4), "modelScale": model_scale, "bakedScale": baked, "fps": spec.fps,
        "frames": {a: frames[a] for a in anims}, "directions": dirs, "grids": grids,
    }
    (out / f"{args.entity}.layout.json").write_text(json.dumps(layout, ensure_ascii=False, indent=2) + "\n")
    print(f"[monsters3d] {args.entity} 완료 · " + ", ".join(f"{k} {v['seconds']}s" for k, v in grids.items()))


main()
