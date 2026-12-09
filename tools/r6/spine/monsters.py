"""R6 종족 단위 Spine 파츠 준비, 프로젝트 왕복, 공용 아틀라스 출력."""

import argparse
from contextlib import contextmanager
import hashlib
import json
import math
import os
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageChops, ImageOps

from mesh_weights import audit_mesh_budget, build_soft_mesh, build_two_bone_limb_mesh
from parts import extract, load_part, suggest_pivot
from pilot import SKINS, write_json
from relight import relight_part
from rigs import (
    VARIANTS,
    Slot,
    _limb_phase_offset,
    add_secondary_motion_tracks,
    boss_skill_style,
    fall_style_of,
    layout,
    stride_px,
    world_bones,
)
from slot_plan import draw_plan


SPECIES = ("elf", "human", "machine", "insect", "stone")
FAMILIES = tuple(VARIANTS)[:-1]
ACTORS = {**{family: SKINS for family in FAMILIES}, **{f"boss-t{i}": (skin,) for i, skin in enumerate(SKINS, 1)}}
LIMIT = 2048


@contextmanager
def new_directory(out):
    if out.exists():
        raise ValueError(f"새 출력 경로가 필요합니다 · {out}")
    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=f".{out.name}-", dir=out.parent) as temp:
        stage = Path(temp)
        yield stage
        if out.exists():
            raise ValueError(f"출력 경로가 이미 생성됐습니다 · {out}")
        stage.rename(out)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_config(source):
    config = read_json(source / "species.json")
    species = config["species"]
    if species not in SPECIES:
        raise ValueError("종족 키는 elf·human·machine·insect·stone 중 하나여야 합니다.")
    canvas, root = tuple(config["canvas"]), tuple(config["root"])
    if (len(canvas) != 2 or len(root) != 2
            or any(type(size) != int or not 1 <= size <= LIMIT for size in canvas)
            or any(type(value) != int or not 0 <= value < size for value, size in zip(root, canvas))):
        raise ValueError("캔버스와 발밑 원점을 확인하세요.")
    ppu = config["pixelsPerUnit"]
    if type(ppu) not in (int, float) or not .25 <= ppu <= 32:
        raise ValueError("pixelsPerUnit은 0.25~32 사이 숫자여야 합니다.")
    profiles = config.get("rigs", {})
    if not isinstance(profiles, dict) or set(profiles) - ACTORS.keys():
        raise ValueError("rigs에는 계통 또는 boss-t1~boss-t4 키만 지정할 수 있습니다.")
    return species, canvas, root, ppu, profiles


def base_rig(family, profile, canvas, root, ppu, *, species=None, entry=None):
    variant, bones, slots, animations = layout(family, profile, species=species, entry=entry)
    anchors = world_bones(bones)
    offsets = profile.get("pivots", {})
    if not isinstance(offsets, dict) or set(offsets) - anchors.keys() or "root" in offsets:
        raise ValueError("pivots에는 해당 틀에 있는 뼈 이름만 지정할 수 있습니다.")
    positions = {}
    for name, (x, y) in anchors.items():
        point = offsets.get(name, [root[0] + x * ppu, root[1] - y * ppu])
        if (not isinstance(point, list) or len(point) != 2
                or any(type(value) not in (int, float) or not 0 <= value < size
                       for value, size in zip(point, canvas))):
            raise ValueError(f"{name} 뼈의 기준점이 캔버스 밖입니다 · {point}")
        positions[name] = tuple(point)
    return variant, bones, slots, animations, positions


def slots_for_skin(slots, profile, skin):
    if skin in profile.get("armlessSkins", []):
        return [slot for slot in slots if not slot.name.startswith("arm-")]
    return slots


def load_skin(folder, slots, canvas):
    parts = {path.stem: path for path in folder.glob("*.png")}
    missing = {slot.name for slot in slots if slot.required} - parts.keys()
    unknown = parts.keys() - {slot.name for slot in slots}
    if missing or unknown:
        raise ValueError(f"{folder} · 누락 {sorted(missing)} · 알 수 없는 슬롯 {sorted(unknown)}")
    return {name: load_part(path, canvas) for name, path in parts.items()}


def load_hd_parts(folder):
    hd_dir = folder / "hd"
    if not hd_dir.is_dir():
        return {}
    loaded = {}
    for path in hd_dir.glob("*.png"):
        with Image.open(path) as img:
            loaded[path.stem] = img.convert("RGBA")
    return loaded


def compose_rig(source, textures, canvas, root, ppu, rig_id, family, entry, skins, profile, *, species=None, hd_caps=(5.0, 4.5)):
    variant, bones, slots, animations, points = base_rig(family, profile, canvas, root, ppu, species=species, entry=entry)
    views = profile.get("views", {})
    layers, hd_layers, plans = {}, {}, {}
    for skin in skins:
        view = views.get(skin, {})
        if set(view) - {"headFront", "gearBone", "rearGear"} or (
                view.get("gearBone") is not None and view["gearBone"] not in bones):
            raise ValueError(f"{rig_id}/{skin} · 부착 순서나 장비 뼈를 확인하세요.")
        expected = slots_for_skin(slots, profile, skin)
        if view.get("rearGear"):
            expected = [*expected, Slot("gear-rear", "arm-hand-near")]
        layers[skin] = load_skin(source / entry / skin, expected, canvas)
        hd_layers[skin] = load_hd_parts(source / entry / skin)
        plans[skin] = draw_plan(slots, view)
    reference = layers[skins[0]]
    for slot in slots:
        if slot.name == slot.bone and slot.name in reference and slot.bone not in profile.get("pivots", {}):
            points[slot.bone] = suggest_pivot(reference[slot.name], points[slot.bone], 3 * ppu)

    # _guides 불변성을 유지하기 위해 레이아웃 이후 가상 무릎·날개 팁 본을 삽입한다.
    active_bones = {slot.bone for skin in skins for slot in plans[skin] if slot.part in layers[skin]}
    knee_phases, tip_phases = {}, {}
    virtual_distal, reparent_foot = {}, {}
    new_bones = {}
    bend_deg = -16.0 if (family == "armored" or species == "stone") else -22.0 if family == "runner" else -18.0
    for bname, spec in bones.items():
        new_bones[bname] = spec
        if bname.startswith("leg-") and "-foot-" not in bname and bname in active_bones:
            parts_name = bname.split("-")
            station, side = (parts_name[1], parts_name[2]) if len(parts_name) == 3 else ("", parts_name[1])
            knee_name = f"{bname.rsplit('-', 1)[0]}-knee-{side}"
            foot_name = f"{bname.rsplit('-', 1)[0]}-foot-{side}"
            if knee_name not in bones:
                lx, ly = points[bname]
                if foot_name in points:
                    fx, fy = points[foot_name]
                    if fy - ly < 4.0 * ppu / 3.0:
                        continue
                    points[knee_name] = (round(0.45 * lx + 0.55 * fx, 3), round(0.45 * ly + 0.55 * fy, 3))
                    reparent_foot[foot_name] = knee_name
                else:
                    points[knee_name] = (round(lx, 3), round(ly + 12.0 * ppu / 3.0, 3))
                new_bones[knee_name] = (bname, 0, 0)
                virtual_distal[bname] = knee_name
                knee_phases[knee_name] = (_limb_phase_offset(family, variant, station, side, 0), bend_deg)
        elif variant == "flying" and bname in ("wing-far", "wing-near") and bname in active_bones:
            tip_name = f"{bname}-tip"
            if tip_name not in bones:
                px, py = points[bname]
                ref_part = reference.get(bname)
                bbox = ref_part.getbbox() if ref_part is not None else None
                if bbox:
                    cx, cy = (bbox[0] + bbox[2]) / 2.0, (bbox[1] + bbox[3]) / 2.0
                    dx, dy = (cx - px) * 1.05, (cy - py) * 1.05
                else:
                    dx, dy = 0.0, 0.0
                if math.hypot(dx, dy) < 2.0:
                    dx, dy = -8.0 * ppu / 3.0, 2.0 * ppu / 3.0
                points[tip_name] = (round(px + dx, 3), round(py + dy, 3))
                new_bones[tip_name] = (bname, 0, 0)
                virtual_distal[bname] = tip_name
                tip_phases[tip_name] = (0.08 if bname == "wing-far" else 0.00, 12.0)
    bones = {bname: (reparent_foot.get(bname, parent), x, y) for bname, (parent, x, y) in new_bones.items()}

    # 원점을 유지한 상태에서 절대 화소 좌표를 부모 뼈 기준 Spine 좌표로 변환한다.
    skeleton_bones = []
    for name, (parent, _, _) in bones.items():
        bone = {"name": name}
        if parent:
            px, py = points[parent]
            x, y = points[name]
            bone.update(parent=parent, x=(x - px) / ppu, y=(py - y) / ppu)
        skeleton_bones.append(bone)
    bone_index = {bone["name"]: idx for idx, bone in enumerate(skeleton_bones)}
    # 스킨별 슬롯을 공용 순서에 삽입한다. 같은 개체에는 각 부품의 슬롯이 하나만 켜진다.
    plan = draw_plan(slots, {"headFront": True, "rearGear": True})
    plan.insert(next(i for i, slot in enumerate(plan) if slot.name == "armor"),
                next(slot for slot in draw_plan(slots, {}) if slot.name == "head"))
    alternates = {slot.name: slot for skin in skins for slot in plans[skin] if slot.name.startswith("gear-on-")}
    plan[-1:-1] = alternates.values()
    active = {slot.name for skin in skins for slot in plans[skin] if slot.part in layers[skin]}
    setup_slots = [{"name": slot.name, "bone": slot.bone, "attachment": slot.part} for slot in plan
                   if slot.name in active]
    cap_ppu = hd_caps[0 if family == "boss" else 1]
    skeleton_skins = []
    previews = {}
    for skin, parts in layers.items():
        attachments = {}
        preview = Image.new("RGBA", canvas)
        for slot in plans[skin]:
            part = parts.get(slot.part)
            if part is None:
                continue
            if slot.part != "shadow":
                preview.alpha_composite(part)
            left, top, right, bottom = part.getbbox()
            pw, ph = right - left, bottom - top
            path = f"{rig_id}-{skin.lower()}-{slot.part}"
            hd = hd_layers[skin].get(slot.part)
            if hd is not None:
                img = hd.copy()
                max_w = max(1, round(pw * (cap_ppu / ppu)))
                max_h = max(1, round(ph * (cap_ppu / ppu)))
                if img.width > max_w or img.height > max_h:
                    img = ImageOps.contain(img, (max_w, max_h), Image.Resampling.LANCZOS)
            else:
                img = part.crop((left, top, right, bottom))
            if slot.part != "shadow" and species:
                img = relight_part(img, species)
            img.save(textures / f"{path}.png")
            px, py = points[slot.bone]
            att_x = ((left + right) / 2 - px) / ppu
            att_y = (py - (top + bottom) / 2) / ppu
            scale_x = pw / (ppu * img.width)
            scale_y = ph / (ppu * img.height)
            dist_name = virtual_distal.get(slot.bone) if slot.name == slot.bone else None
            if dist_name is not None and slot.bone.startswith("leg-"):
                dx_sp = (points[dist_name][0] - px) / ppu
                dy_sp = (py - points[dist_name][1]) / ppu
                att = build_two_bone_limb_mesh(
                    path, img.width, img.height, att_x, att_y, scale_x, scale_y,
                    bone_index[slot.bone], bone_index[dist_name], rows=3, cols=1, dist_offset=(dx_sp, dy_sp),
                )
            elif dist_name is not None and slot.bone.startswith("wing-"):
                dx_sp = (points[dist_name][0] - px) / ppu
                dy_sp = (py - points[dist_name][1]) / ppu
                att = build_soft_mesh(
                    path, img.width, img.height, att_x, att_y, scale_x, scale_y,
                    bone_index[slot.bone], bone_index[dist_name], rows=4, cols=1, dist_offset=(dx_sp, dy_sp),
                )
            else:
                att = {
                    "path": path, "x": att_x, "y": att_y,
                    "width": img.width, "height": img.height, "scaleX": scale_x, "scaleY": scale_y,
                }
            attachments[slot.name] = {slot.part: att}
        skeleton_skins.append({"name": skin, "attachments": attachments})
        previews[skin] = preview
    rig = {
        "skeleton": {"spine": "4.3.26", "images": "../parts/"},
        "bones": skeleton_bones, "slots": setup_slots, "skins": skeleton_skins, "animations": animations,
    }
    add_secondary_motion_tracks(rig, knee_phases, tip_phases, species=species)
    violations = audit_mesh_budget(rig, is_boss=(family == "boss"))
    if violations:
        raise ValueError(f"{rig_id} · 스켈레톤/메시 예산 초과: {violations}")
    return rig, previews, {"variant": variant, "pivots": points, "root": root}


def prepare(source, out, actor=None, *, available=None, hd_caps=(5.0, 4.5)):
    species, canvas, root, ppu, profiles = load_config(source)
    actors = ACTORS if available is None else available
    if actor:
        entry, skin = actor
        if skin not in ACTORS.get(entry, ()):
            raise ValueError(f"계통과 단계 조합을 확인하세요 · {entry}/{skin}")
        actors = {entry: (skin,)}
    specs, links, bindings = {}, {}, {}
    with new_directory(out) as stage:
        for directory in ("parts", "rigs", "silhouettes"):
            (stage / directory).mkdir()
        for entry, skins in actors.items():
            family = "boss" if entry.startswith("boss-") else entry
            rig_id = f"{species}-{entry}"
            profile = profiles.get(entry, {})
            if not isinstance(profile, dict) or set(profile) - {"variant", "proportions", "pivots", "scale", "armlessSkins", "views"}:
                raise ValueError(f"{entry} · 틀, 비례, 피벗 또는 표시 배율을 확인하세요.")
            armless = profile.get("armlessSkins", [])
            if (not isinstance(armless, list) or any(skin not in ACTORS[entry] for skin in armless)
                    or (armless and profile.get("variant", VARIANTS[family][0]) != "biped")):
                raise ValueError(f"{entry} · armlessSkins는 이족 계통의 단계 목록이어야 합니다.")
            scale = profile.get("scale", 1)
            if type(scale) not in (int, float) or not 0 < scale <= 8:
                raise ValueError(f"{entry} · 게임 표시 배율은 0 초과 8 이하여야 합니다.")
            rig, previews, binding = compose_rig(source, stage / "parts", canvas, root, ppu,
                                                rig_id, family, entry, skins, profile,
                                                species=species, hd_caps=hd_caps)
            write_json(stage / "rigs" / f"{rig_id}.json", rig)
            bindings[rig_id] = binding
            body_y = {"infantry": 26, "runner": 17, "armored": 19, "special": 24, "boss": 31}[family]
            if binding["variant"] == "wheeled":
                body_y = 14
            body_y = round(body_y * profile.get("proportions", {}).get("legLength", 1), 3)
            spec = {
                "file": f"{species}/{rig_id}.json",
                "scale": scale,
                "walk": "walk",
                "hit": "hit",
                "fall": "fall",
                "stridePx": stride_px(family, binding["variant"], body_y, species=species),
                "archetype": binding["variant"],
                "fallStyle": fall_style_of(species, binding["variant"]),
            }
            if family == "boss":
                spec["bossSkillStyle"] = boss_skill_style(species, entry)
                spec["bossEnter"] = "boss-enter"
            specs[rig_id] = spec
            for skin, img in previews.items():
                actor_id = rig_id if family == "boss" else f"{rig_id}-{skin.lower()}"
                links[actor_id] = {"rig": rig_id, "skin": skin}
                img.save(stage / "silhouettes" / f"{actor_id}.png")
        fallback = next(iter(links.values())).copy()
        if actor is None and available is None:
            fallback["tierSkins"] = list(SKINS)
        write_json(stage / "manifest-fragment.json", {
            "atlases": {species: f"{species}/{species}.atlas"}, "rigs": specs,
            "species": {species: {"atlas": species, "fallback": fallback, "entities": links}},
        })
        write_json(stage / "bindings.json", bindings)
    print(f"{species} · 뼈대 {len(specs)}개 · 개체 {len(links)}개 준비 완료")


def export(work, cli, *, rig_cache=None, atlas_budget=None):
    fragment = read_json(work / "manifest-fragment.json")
    species, = fragment["species"]
    names = tuple(fragment["rigs"])
    with new_directory(work / "export") as stage:
        projects, runtime, imports = stage / "projects", stage / species, stage / "imports"
        for folder in (projects, runtime, imports):
            folder.mkdir()
        command = [cli]
        new_rigs = {}
        for name in names:
            project = projects / f"{name}.spine"
            import_file = imports / f"{name}.json"
            source = read_json(work / "rigs" / import_file.name)
            if rig_cache is not None:
                # 같은 뼈대·스킨·부착물은 종족 아틀라스를 다시 묶을 때도 편집기 왕복을 재사용한다.
                identity = hashlib.sha256((work / "rigs" / import_file.name).read_bytes())
                identity.update(Path(__file__).read_bytes())
                for texture in sorted((work / "parts").glob(f"{name}-*.png")):
                    identity.update(hashlib.sha256(texture.read_bytes()).digest())
                cached = rig_cache / name / identity.hexdigest()
                if cached.exists():
                    shutil.copyfile(cached / project.name, project)
                    shutil.copyfile(cached / import_file.name, runtime / import_file.name)
                    continue
                new_rigs[name] = cached
            source["skeleton"]["images"] = os.path.relpath(work / "parts", imports) + "/"
            write_json(import_file, source)
            command += ["-i", str(import_file), "-o", str(project), "-r",
                        "-i", str(project), "-o", str(runtime), "-e", "json"]
        command += [
            "-i", str(work / "parts"), "-o", str(runtime),
            "--set", "maxWidth=2048", "--set", "maxHeight=2048", "--set", "pot=true",
            "--set", "rotation=false", "--set", "useIndexes=false", "--set", "premultiplyAlpha=false",
            "--set", "alphaThreshold=0", "--set", "bleed=true", "--set", "duplicatePadding=true",
            "--set", "filterMin=MipMapLinearLinear", "--set", "filterMag=Linear", "-p", species,
        ]
        subprocess.run(command, check=True)
        for path in imports.iterdir():
            path.unlink()
        imports.rmdir()
        for name in names:
            source = read_json(work / "rigs" / f"{name}.json")
            final = read_json(runtime / f"{name}.json")
            for key in ("bones", "slots", "skins", "animations"):
                def names_of(data):
                    return set(data[key]) if key == "animations" else {value["name"] for value in data[key]}
                if names_of(final) != names_of(source):
                    raise ValueError(f"{name} · CLI 왕복 후 {key} 목록이 바뀌었습니다.")
        for name, cached in new_rigs.items():
            with new_directory(cached) as fresh:
                for folder, ext in ((projects, ".spine"), (runtime, ".json")):
                    shutil.copyfile(folder / (name + ext), fresh / (name + ext))
        stats = finish_atlas(runtime, species, atlas_budget)
        write_json(stage / "atlas-report.json", stats)
    print(f"{species} · Spine 프로젝트 {len(names)}개 · WebP {stats['width']}×{stats['height']} · {stats['bytes']}바이트")


def finish_atlas(runtime, species, budget=None):
    atlas = runtime / f"{species}.atlas"
    text = atlas.read_text(encoding="utf-8")
    png = runtime / f"{species}.png"
    pages = sorted(runtime.glob("*.png"))
    if pages != [png] or text.splitlines()[0] != png.name:
        raise ValueError(f"종족 아틀라스 2048×2048 1장 초과 또는 페이지 이름 불일치 · {[p.name for p in pages]}")
    webp = png.with_suffix(".webp")
    with Image.open(png) as image:
        width, height = image.size
        if max(width, height) > LIMIT:
            raise ValueError(f"아틀라스 크기 초과 · {width}×{height}")
        rgba = image.convert("RGBA")
        rgba.save(webp, lossless=True, method=6, exact=True)
    if budget is not None and webp.stat().st_size > budget:
        # 전송 예산을 넘긴 경우 -sharp_yuv로 색도 번짐을 줄이며 RGB만 압축하고 투명 경계는 무손실 유지한다.
        for q in ("92", "90", "88", "85"):
            subprocess.run(["cwebp", "-quiet", "-q", q, "-alpha_q", "100", "-m", "6", "-sharp_yuv", "-exact",
                            "-o", webp, "--", png], check=True)
            with Image.open(webp) as packed:
                if ImageChops.difference(packed.getchannel("A"), rgba.getchannel("A")).getbbox():
                    raise ValueError(f"{species} · WebP 변환 후 알파가 바뀌었습니다.")
            if webp.stat().st_size <= budget:
                break
        if webp.stat().st_size > budget:
            raise ValueError(f"{species} · 아틀라스 전송 예산 초과 {webp.stat().st_size}")
    png.unlink()
    atlas.write_text(text.replace(png.name + "\n", webp.name + "\n", 1), encoding="utf-8")
    return {"width": width, "height": height, "bytes": webp.stat().st_size,
            "rgbaBytes": width * height * 4, "sha256": hashlib.sha256(webp.read_bytes()).hexdigest()}


def template(source, entry):
    _, canvas, root, ppu, profiles = load_config(source)
    family = "boss" if entry.startswith("boss-") else entry
    variant, _, slots, _, pivots = base_rig(family, profiles.get(entry, {}), canvas, root, ppu)
    print(json.dumps({"variant": variant, "canvas": canvas, "root": root, "pivots": pivots,
                      "slots": {slot.name: {"bone": slot.bone, "required": slot.required} for slot in slots}},
                     indent=2, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    build = commands.add_parser("prepare", help="공통 캔버스 PNG를 읽어 저작 JSON을 만든다.")
    build.add_argument("source", type=Path)
    build.add_argument("out", type=Path)
    build.add_argument("--actor", nargs=2, metavar=("계통", "단계"), help="한 개체만 시범용으로 준비한다.")
    pack = commands.add_parser("export", help="Spine CLI로 왕복하고 종족 아틀라스 한 장을 출력한다.")
    pack.add_argument("work", type=Path)
    pack.add_argument("--cli", default="spine-cli")
    guide = commands.add_parser("template", help="선택한 틀의 슬롯·피벗을 출력한다.")
    guide.add_argument("source", type=Path)
    guide.add_argument("entry", choices=ACTORS)
    masks = commands.add_parser("extract", help="시트 또는 개체 그림에서 마스크로 파츠를 분리한다.")
    masks.add_argument("sheet", type=Path)
    masks.add_argument("spec", type=Path)
    masks.add_argument("out", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "prepare":
            prepare(args.source.resolve(), args.out.resolve(), args.actor)
        elif args.command == "export":
            export(args.work.resolve(), args.cli)
        elif args.command == "template":
            template(args.source.resolve(), args.entry)
        else:
            extract(args.sheet.resolve(), args.spec.resolve(), args.out.resolve())
    except subprocess.CalledProcessError as error:
        parser.exit(error.returncode, f"Spine CLI 종료 코드 · {error.returncode}\n")
    except (ValueError, TypeError, KeyError, OSError) as error:
        parser.exit(1, f"처리 실패 · {error}\n")


if __name__ == "__main__":
    main()
