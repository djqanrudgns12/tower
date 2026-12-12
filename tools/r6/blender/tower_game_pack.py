"""완성 타워 시트를 V9 규격(1x/2x/3x · cwebp q92 sharp_yuv · 타이트 크롭 · 16방향 muzzles · Type A/B 분리)으로 발행한다."""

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
TILE = 576
TILE_1X = 128
TEX_RATIO = TILE_1X / 192
TILE_2X = 256
TILE_3X = 384
SCALE = 0.90
# 기존 1x·2x는 512KiB를 유지하고 3x에만 1MiB까지 허용한다.
MAX_FILE_BYTES_1X_2X = 512 * 1024
MAX_FILE_BYTES_3X = 1024 * 1024
MAX_ATLAS_DIM = 4096
# 16방향 공격은 8방향씩 두 장을 동시에 적재한다. 3x 한 장이 11.5MiB를 넘으면
# 해당 단계의 두 장 모두 2x까지 발행해 전장 320MiB 예산을 지킨다.
MAX_ATTACK_HALF_BYTES = 23 * 1024 * 1024 // 2

TYPE_A_PROCEDURAL = {
    "rail": {"mode": "procedural", "fps": 20, "recoilPx": 7, "recoverMs": 220, "pitchKick": 0.04},
    "mortar": {"mode": "procedural", "fps": 20, "recoilPx": 7.5, "recoverMs": 280, "pitchKick": 0.11},
}


def resize_cells(cells, target_px):
    return [cell if cell.size == (target_px, target_px) else cell.resize((target_px, target_px), Image.Resampling.LANCZOS)
            for cell in cells]


def cells_from_sheet(folder, asset):
    sprite = asset["sprite"]
    width, height = sprite["frameWidth"], sprite["frameHeight"]
    source = read_image(folder / asset["file"])
    columns = source.width // width
    for i in range(sprite["frameCount"]):
        x, y = i % columns * width, i // columns * height
        yield source.crop((x, y, x + width, y + height))


def write_sheet(folder, name, cells, columns):
    width, height = cells[0].size
    rows = (len(cells) + columns - 1) // columns
    atlas_w, atlas_h = columns * width, rows * height
    if atlas_w > MAX_ATLAS_DIM or atlas_h > MAX_ATLAS_DIM:
        raise ValueError(f"{name}: 아틀라스 크기 초과 ({atlas_w}x{atlas_h} > {MAX_ATLAS_DIM})")
    atlas = Image.new("RGBA", (atlas_w, atlas_h))
    for i, cell in enumerate(cells):
        atlas.paste(cell, (i % columns * width, i // columns * height))
    path = folder / f"{name}.webp"
    tmp = folder / f"{name}.tmp.png"
    atlas.save(tmp, "PNG")
    try:
        subprocess.run(["cwebp", "-quiet", "-q", "92", "-alpha_q", "100", "-sharp_yuv",
                        "-m", "6", str(tmp), "-o", str(path)], check=True)
    finally:
        tmp.unlink(missing_ok=True)
    return path


def crop_triple(base, high, ultra, pivot_1x, extra_points_1x=()):
    """1x·2x·3x 셀 목록을 공통 타이트 크롭 박스로 자르고 보정된 pivot·오프셋(left, top)을 반환한다."""
    px, py = pivot_1x
    max_w, max_h = base[0].size
    bounds = [(x, y, x + 1, y + 1) for x, y in (pivot_1x, *extra_points_1x)]
    for density, cells in enumerate((base, high, ultra), 1):
        for cell in cells:
            box = cell.getbbox()
            if not box:
                raise ValueError("타워 시트에 빈 프레임이 있습니다.")
            x, y, right, bottom = box
            bounds.append((x // density, y // density, (right + density - 1) // density,
                           (bottom + density - 1) // density))
    left = max(0, min(b[0] for b in bounds) - 2)
    top = max(0, min(b[1] for b in bounds) - 2)
    right = min(max_w, max(b[2] for b in bounds) + 2)
    bottom = min(max_h, max(b[3] for b in bounds) + 2)
    box_1x = (left, top, right, bottom)
    box_2x = (left * 2, top * 2, right * 2, bottom * 2)
    box_3x = (left * 3, top * 3, right * 3, bottom * 3)
    return (
        [cell.crop(box_1x) for cell in base],
        [cell.crop(box_2x) for cell in high],
        [cell.crop(box_3x) for cell in ultra],
        [px - left, py - top],
        (left, top),
    )


def publish_sheet(sheets, folder, name, base, high, ultra, columns, pivot, check_luma=False):
    width, height = base[0].size
    entry = {"width": width, "height": height, "count": len(base), "pivot": pivot}
    tiers = (base, high, ultra) if ultra is not None else (base, high)
    for density, cells in enumerate(tiers, 1):
        if len(cells) != len(base) or any(c.size != (width * density, height * density) for c in cells):
            raise ValueError(f"{name}: {density}x 프레임 수나 치수가 다릅니다.")
        suffix = "" if density == 1 else f"{density}x"
        file = write_sheet(folder, f"{name}-{suffix}" if suffix else name, cells, columns)
        entry[f"file{suffix}"] = f"towers/{folder.name}/{file.name}"
        entry[f"artifactHash{suffix}"] = hashlib.sha256(file.read_bytes()).hexdigest()
        limit = MAX_FILE_BYTES_3X if density == 3 else MAX_FILE_BYTES_1X_2X
        errors = file_size_errors(folder, (file.name,), limit)
        if errors:
            raise ValueError(f"{name}: " + "; ".join(errors))
        if check_luma:
            q = v8_sprite_quality(read_image(file))
            if not q["pass"]:
                raise ValueError(f"{name} {density}x V8 품질 기준 미달: {', '.join(q['reasons'])}")
    sheets[name] = entry


def attack_fits_3x(width, height):
    return (width * 3) * (height * 3) * 64 * 4 <= MAX_ATTACK_HALF_BYTES


def publish_attacks(sheets, folder, attack_source, level, fps, attack_pivot):
    count = 8
    halves = []
    px, py = (round(v * TILE_1X / TILE) for v in attack_pivot)
    for half in range(2):
        key = f"attack-{level}-{half}"
        raw = read_cells(attack_source, key, {
            "tile": TILE, "grids": {key: {"columns": count, "rows": 8, "frames": count * 8}},
        })
        # 정지 포두와 같은 해상도에서 외곽선을 합성해 공격 시작 시 선 두께가 튀지 않게 한다.
        base, high, ultra = (
            resize_cells((finish_cell(cell, outline_px=d) for cell in resize_cells(raw, 192 * d)), TILE_1X * d)
            for d in (1, 2, 3)
        )
        for start in range(0, len(base), count):
            if len({cell.tobytes() for cell in base[start:start + count - 1]}) < 2:
                raise ValueError(f"Lv{level}: 공격 프레임에 동작 변화가 없습니다.")
        c_base, c_high, c_ultra, c_pivot, _ = crop_triple(base, high, ultra, [px, py])
        halves.append((c_base, c_high, c_ultra, c_pivot))

    allow_3x = all(attack_fits_3x(*base[0].size) for base, _, _, _ in halves)
    ids = []
    for half, (base, high, ultra, pivot) in enumerate(halves):
        name = f"{folder.name}-attack-lv{level}-{half}"
        publish_sheet(sheets, folder, name, base, high, ultra if allow_3x else None, count, pivot)
        ids.append(name)
    return {"fps": fps, "sheets": ids, "frames": count}


def publish_drone(sheets, folder, tech, assets):
    base = resize_cells(cells_from_sheet(tech, assets["hangar-drone"]), TILE_1X)
    high = resize_cells(cells_from_sheet(tech, assets["hangar-drone-2x"]), TILE_2X)
    ultra = resize_cells(cells_from_sheet(tech, assets["hangar-drone-3x"]), TILE_3X)
    drone_pivot = [round(v * TEX_RATIO) for v in assets["hangar-drone"]["sprite"]["pivot"]]
    c_base, c_high, c_ultra, c_pivot, _ = crop_triple(base, high, ultra, drone_pivot)
    publish_sheet(sheets, folder, "hangar-flight", c_base, c_high, c_ultra, 8, c_pivot)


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
    body_ultra = resize_cells(cells_from_sheet(tech, assets[body + "-3x"]), TILE_3X)
    body_pivot = [round(v * TEX_RATIO) for v in assets[body]["sprite"]["pivot"]]
    raw_mounts = [[round(v * TILE_1X / TILE) for v in anchor] for anchor in source["headAnchors3x"]]
    c_body_b, c_body_h, c_body_u, c_body_pivot, (bleft, btop) = crop_triple(
        body_base, body_high, body_ultra, body_pivot, raw_mounts,
    )
    # 3x bodies 아틀라스가 4096px를 넘지 않도록 6열×2행으로 패킹한다.
    publish_sheet(sheets, folder, body, c_body_b, c_body_h, c_body_u, 6, c_body_pivot, check_luma=True)

    directions = source["directions"]
    heads = {}
    for group in source["headSheets"]:
        base_asset, high_asset, ultra_asset = (assets[group[key]] for key in ("asset", "asset2x", "asset3x"))
        base = resize_cells(cells_from_sheet(tech, base_asset), TILE_1X)
        high = resize_cells(cells_from_sheet(tech, high_asset), TILE_2X)
        ultra = resize_cells(cells_from_sheet(tech, ultra_asset), TILE_3X)
        head_pivot = [round(v * TEX_RATIO) for v in base_asset["sprite"]["pivot"]]
        for index, level in enumerate(group["levels"]):
            start, end = index * directions, (index + 1) * directions
            head = f"{tower}-lv{level}-heads"
            c_h_b, c_h_h, c_h_u, c_h_p, _ = crop_triple(base[start:end], high[start:end], ultra[start:end], head_pivot)
            publish_sheet(sheets, folder, head, c_h_b, c_h_h, c_h_u, 4, c_h_p)
            heads[level] = head

    clips = {}
    if tower in TYPE_A_PROCEDURAL:
        procedural = TYPE_A_PROCEDURAL[tower]
        for weapon in source["weapons"]:
            clips[weapon["level"]] = procedural
    else:
        attack_meta = json.loads((attacks / "layout.json").read_text())
        if attack_meta["tile"] != TILE:
            raise ValueError(f"{tower}: 공격 렌더가 {TILE}px가 아닙니다.")
        levels_available = [weapon["level"] for weapon in source["weapons"]] + [20]
        fps_by_level = {lvl: source["weapons"][min(3, lvl // 6)]["attack"]["fps"] for lvl in source["levels"]}
        for level in levels_available:
            clips[level] = publish_attacks(
                sheets, folder, attacks, level, fps_by_level[level], attack_meta["pivot"],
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
