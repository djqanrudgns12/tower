"""완성 타워 시트를 V8 규격(cwebp q90 + 타이트 크롭 + 16방향 muzzles + Type A/B 분리)으로 발행한다."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess

from PIL import Image

from pack import finish_cell
from check import file_size_errors, read_image, v8_sprite_quality
from mortar_pack import read_cells


STARTING_TOWERS = ("rail", "mortar", "cryo")
TOWERS = (*STARTING_TOWERS, "prism", "hangar", "bastion")
TILE = 384
TEX_RATIO = 2 / 3
TILE_1X = 128
TILE_2X = 256
SCALE = 0.90
MAX_FILE_BYTES = 512 * 1024

TYPE_A_PROCEDURAL = {
    "rail": {"mode": "procedural", "fps": 20, "recoilPx": 7, "recoverMs": 220, "pitchKick": 0.04},
    "mortar": {"mode": "procedural", "fps": 20, "recoilPx": 7.5, "recoverMs": 280, "pitchKick": 0.11},
}


def resize_cells(cells, target_px):
    return [cell.resize((target_px, target_px), Image.Resampling.LANCZOS) for cell in cells]


def cells_from_sheet(folder, asset):
    sprite = asset["sprite"]
    width, height = sprite["frameWidth"], sprite["frameHeight"]
    source = read_image(folder / asset["file"])
    columns = source.width // width
    for i in range(sprite["frameCount"]):
        x, y = i % columns * width, i // columns * height
        yield source.crop((x, y, x + width, y + height))


def write_sheet(folder, name, cells, columns, quality=84, sharp_yuv=True):
    width, height = cells[0].size
    rows = (len(cells) + columns - 1) // columns
    atlas = Image.new("RGBA", (columns * width, rows * height))
    for i, cell in enumerate(cells):
        atlas.paste(cell, (i % columns * width, i // columns * height))
    path = folder / f"{name}.webp"
    tmp = folder / f"{name}.tmp.png"
    atlas.save(tmp, "PNG")
    try:
        q = quality
        while True:
            cmd = ["cwebp", "-quiet", "-q", str(q), "-alpha_q", "100"]
            if sharp_yuv:
                cmd.append("-sharp_yuv")
            cmd.extend(["-m", "6", str(tmp), "-o", str(path)])
            subprocess.run(cmd, check=True)
            if path.stat().st_size <= MAX_FILE_BYTES or q <= 50:
                break
            q = max(50, q - 6)
    finally:
        tmp.unlink(missing_ok=True)
    return path


def crop_1x(cells, pivot_1x):
    """1x 전용 셀 목록을 타이트 바운딩 박스로 자르고 보정된 pivot을 반환한다."""
    px, py = pivot_1x
    max_w, max_h = cells[0].size
    bounds = [cell.getbbox() for cell in cells if cell.getbbox()]
    bounds += [(px, py, px + 1, py + 1)]
    left = max(0, min(b[0] for b in bounds) - 2)
    top = max(0, min(b[1] for b in bounds) - 2)
    right = min(max_w, max(b[2] for b in bounds) + 2)
    bottom = min(max_h, max(b[3] for b in bounds) + 2)
    box = (left, top, right, bottom)
    return [cell.crop(box) for cell in cells], [px - left, py - top]


def crop_pair(base, high, pivot_1x, extra_points_1x=()):
    """1x·2x 셀 목록을 공통 타이트 크롭 박스로 자르고 보정된 pivot·오프셋(left, top)을 반환한다."""
    px, py = pivot_1x
    max_w, max_h = base[0].size
    bounds = [cell.getbbox() for cell in base if cell.getbbox()]
    bounds += [(px, py, px + 1, py + 1)]
    for ex, ey in extra_points_1x:
        bounds.append((ex, ey, ex + 1, ey + 1))
    bounds += [
        (bx // 2, by // 2, (br + 1) // 2, (bb + 1) // 2)
        for bx, by, br, bb in (cell.getbbox() for cell in high) if (bx, by, br, bb)
    ]
    left = max(0, min(b[0] for b in bounds) - 2)
    top = max(0, min(b[1] for b in bounds) - 2)
    right = min(max_w, max(b[2] for b in bounds) + 2)
    bottom = min(max_h, max(b[3] for b in bounds) + 2)
    box_1x = (left, top, right, bottom)
    box_2x = (left * 2, top * 2, right * 2, bottom * 2)
    return (
        [cell.crop(box_1x) for cell in base],
        [cell.crop(box_2x) for cell in high],
        [px - left, py - top],
        (left, top),
    )


def publish_sheet(
    sheets, folder, name, base, high, columns, pivot,
    check_luma=False, base_q=84, high_q=70, base_sharp_yuv=True, high_sharp_yuv=False,
):
    file = write_sheet(folder, name, base, columns, quality=base_q, sharp_yuv=base_sharp_yuv)
    checked = [file.name]
    width, height = base[0].size
    entry = {
        "file": f"towers/{folder.name}/{file.name}",
        "width": width, "height": height, "count": len(base), "pivot": pivot,
        "artifactHash": hashlib.sha256(file.read_bytes()).hexdigest(),
    }
    if high is not None:
        file2x = write_sheet(folder, f"{name}-2x", high, columns, quality=high_q, sharp_yuv=high_sharp_yuv)
        checked.append(file2x.name)
        entry["file2x"] = f"towers/{folder.name}/{file2x.name}"
        entry["artifactHash2x"] = hashlib.sha256(file2x.read_bytes()).hexdigest()
    size_errs = file_size_errors(folder, tuple(checked), MAX_FILE_BYTES)
    if size_errs:
        raise ValueError(f"{name}: " + "; ".join(size_errs))
    if check_luma:
        q = v8_sprite_quality(read_image(file))
        if not q["pass"]:
            raise ValueError(f"{name} V8 품질 기준 미달: {', '.join(q['reasons'])}")
    sheets[name] = entry


def publish_attacks(sheets, folder, attack_source, level, fps, pivot2x):
    count = 8
    raw0 = read_cells(attack_source, f"attack-{level}-0", {
        "tile": TILE, "grids": {f"attack-{level}-0": {"columns": count, "rows": 8, "frames": count * 8}},
    })
    raw1 = read_cells(attack_source, f"attack-{level}-1", {
        "tile": TILE, "grids": {f"attack-{level}-1": {"columns": count, "rows": 8, "frames": count * 8}},
    })
    base_all = [[finish_cell(cell.resize((TILE_1X, TILE_1X), Image.Resampling.LANCZOS), outline_px=1) for cell in raw]
                for raw in (raw0, raw1)]
    ids = []
    px, py = (round(v * TEX_RATIO / 2) for v in pivot2x)
    for half in range(2):
        base = base_all[half]
        for start in range(0, len(base), count):
            if len({cell.tobytes() for cell in base[start:start + count - 1]}) < 2:
                raise ValueError(f"Lv{level}: 공격 프레임에 동작 변화가 없습니다.")
        c_base, c_pivot = crop_1x(base, [px, py])
        name = f"{folder.name}-attack-lv{level}-{half}"
        publish_sheet(sheets, folder, name, c_base, None, count, c_pivot, base_q=70, base_sharp_yuv=False)
        ids.append(name)
    return {"fps": fps, "sheets": ids, "frames": count}


def publish_drone(sheets, folder, tech, assets):
    base = resize_cells(cells_from_sheet(tech, assets["hangar-drone"]), TILE_1X)
    high = resize_cells(cells_from_sheet(tech, assets["hangar-drone-2x"]), TILE_2X)
    drone_pivot = [round(v * TEX_RATIO) for v in assets["hangar-drone"]["sprite"]["pivot"]]
    c_base, c_high, c_pivot, _ = crop_pair(base, high, drone_pivot)
    publish_sheet(
        sheets, folder, "hangar-flight", c_base, c_high, 8, c_pivot,
        base_q=84, high_q=72, base_sharp_yuv=True, high_sharp_yuv=False,
    )


def publish_tower(tower, tech, attacks, out, sheets):
    folder = out / tower
    folder.mkdir(parents=True, exist_ok=True)
    # 이전 배포의 구형 스프라이트 제거 (초상화 파일만 유지; build_portraits가 별도 갱신)
    for old in folder.glob("*.webp"):
        if not old.name.endswith("-portraits.webp"):
            old.unlink()

    source = json.loads((tech / "manifest.json").read_text())
    assets = {asset["id"]: asset for asset in source["assets"]}
    body = f"{tower}-bodies"
    body_base = resize_cells(cells_from_sheet(tech, assets[body]), TILE_1X)
    body_high = resize_cells(cells_from_sheet(tech, assets[body + "-2x"]), TILE_2X)
    body_pivot = [round(v * TEX_RATIO) for v in assets[body]["sprite"]["pivot"]]
    raw_mounts = [[round(v * TEX_RATIO / 2) for v in anchor] for anchor in source["headAnchors2x"]]
    c_body_b, c_body_h, c_body_pivot, (bleft, btop) = crop_pair(body_base, body_high, body_pivot, raw_mounts)
    publish_sheet(
        sheets, folder, body, c_body_b, c_body_h, len(c_body_b), c_body_pivot,
        check_luma=True, base_q=84, high_q=72, base_sharp_yuv=True, high_sharp_yuv=False,
    )

    directions = source["directions"]
    heads = {}
    for group in source["headSheets"]:
        base_asset, high_asset = (assets[group[key]] for key in ("asset", "asset2x"))
        base = resize_cells(cells_from_sheet(tech, base_asset), TILE_1X)
        high = resize_cells(cells_from_sheet(tech, high_asset), TILE_2X)
        head_pivot = [round(v * TEX_RATIO) for v in base_asset["sprite"]["pivot"]]
        for index, level in enumerate(group["levels"]):
            start, end = index * directions, (index + 1) * directions
            head = f"{tower}-lv{level}-heads"
            c_h_b, c_h_h, c_h_p, _ = crop_pair(base[start:end], high[start:end], head_pivot)
            publish_sheet(
                sheets, folder, head, c_h_b, c_h_h, 4, c_h_p,
                base_q=84, high_q=72, base_sharp_yuv=True, high_sharp_yuv=False,
            )
            heads[level] = head

    clips = {}
    if tower in TYPE_A_PROCEDURAL:
        procedural = TYPE_A_PROCEDURAL[tower]
        for weapon in source["weapons"]:
            clips[weapon["level"]] = procedural
    else:
        layout_path = attacks / "layout.json" if attacks else None
        attack_pivot = json.loads(layout_path.read_text())["pivot2x"] if layout_path and layout_path.exists() else None
        head_pivot2x = assets[source["headSheets"][0]["asset2x"]]["sprite"]["pivot"]
        # Lv20 파일이 존재하면 Lv20 전용 공격 시트를 포함해 Lv20 부위 소실을 막는다.
        levels_available = [lvl for lvl in source["levels"] if attacks and (attacks / f"attack-{lvl}-0.png").exists()]
        fps_by_level = {lvl: source["weapons"][min(3, lvl // 6)]["attack"]["fps"] for lvl in source["levels"]}
        for level in levels_available:
            clips[level] = publish_attacks(
                sheets, folder, attacks, level, fps_by_level[level], attack_pivot or head_pivot2x
            )

    if tower == "hangar":
        publish_drone(sheets, folder, tech, assets)

    muzzles_all = source.get("muzzles")
    forms = []
    for index, level in enumerate(source["levels"]):
        weapon_level = max(start for start in clips if start <= level)
        entry = {
            "body": body,
            "bodyFrame": index,
            "head": heads[level],
            "mount": [raw_mounts[index][0] - bleft, raw_mounts[index][1] - btop],
            "scale": SCALE,
            "attack": clips[weapon_level],
        }
        if muzzles_all:
            entry["muzzles"] = [
                [[round(x * TEX_RATIO, 1), round(y * TEX_RATIO, 1)] for x, y in dir_pts]
                for dir_pts in muzzles_all[index]
            ]
        forms.append(entry)
    return forms


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="기술 시트가 있는 타워별 폴더의 상위 폴더")
    parser.add_argument("attacks", type=Path, help="게임용 공격 렌더의 타워별 폴더가 있는 상위 폴더")
    parser.add_argument("manifest", type=Path, help="지도와 종족 항목을 이어받을 매니페스트")
    parser.add_argument("out", type=Path, help="게임 폴더에 반영할 새 출력 폴더")
    parser.add_argument("--tower", choices=TOWERS, action="append")
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text())
    for tower in dict.fromkeys(args.tower or STARTING_TOWERS):
        # 이전 타워 시트(특히 제거된 Type A attack-* 시트) 항목을 정리한 뒤 갱신
        for stale_key in [k for k in manifest["sheets"] if k.startswith(f"{tower}-")]:
            del manifest["sheets"][stale_key]
        sheets = {}
        attack_dir = None if tower in TYPE_A_PROCEDURAL else (args.attacks / tower)
        forms = publish_tower(tower, args.source / tower, attack_dir, args.out / "towers", sheets)
        if tower in STARTING_TOWERS:
            manifest["sheets"].update(sheets)
            manifest["towers"][tower] = forms
        else:
            folder = args.out / "towers" / tower
            (folder / "pack.json").write_text(json.dumps({"forms": forms, "sheets": sheets}, indent=2) + "\n")
            lazy = manifest.setdefault("lazyTowers", [])
            if tower not in lazy:
                lazy.append(tower)
    (args.out / "manifest-v2.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
