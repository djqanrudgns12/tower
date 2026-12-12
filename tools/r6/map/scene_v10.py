"""Blender -b -t 6 --python-exit-code 1 -P tools/r6/map/scene_v10.py -- --biome meadow

이후 downsample_v9.py asset-source/r6/map-v10 --biome meadow,
pack.py asset-source/r6/map-v10 --v9 (파일럿은 --pilot meadow).
"""

import argparse
import shutil
import sys
from pathlib import Path

import bmesh
import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import biomes_v9 as base
import scene_v9 as render
from biomes_v10 import PALETTES, Plateau, pad
from gate_v10 import render_gate_v10

OUT = base.ROOT / "asset-source/r6/map-v10"


def materials(biome, theme):
    mats = render.build_biome_materials_v9(biome, theme)
    dark = theme == "dark"
    for key, color in zip(("tips", "wood", "flag"), PALETTES[biome][7:]):
        rgb = tuple(bytes.fromhex(color))
        if dark:
            rgb = tuple(int(c*.55) for c in rgb)
        mats[key] = render._make_pbr_mat("V10_"+key, rgb)
    mats["etch"] = render._make_pbr_mat("V10_십자", (160, 185, 192) if dark else (123, 121, 108))
    mat = mats["terrain"]
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    # 지층·흙길·풀의 색은 높이장에서 가져오고 재질의 미세 요철과 접촉 AO는 유지한다.
    attr = nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "ground"
    scale = nodes.new("ShaderNodeVectorMath")
    scale.operation = "MULTIPLY"
    links.new(attr.outputs["Color"], scale.inputs[0])
    scale.inputs[1].default_value = (.14, .23, .5) if dark else (1, 1, 1)
    ao = next(n for n in nodes if n.type == "AMBIENT_OCCLUSION")
    ao.inputs["Distance"].default_value = .35
    ao.samples = 3
    mix = ao.outputs["AO"].links[0].to_node
    # 작은 흙 알갱이와 잔디 결을 큰 색면 위에 얹는다.
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 10.
    noise.inputs["Detail"].default_value = 3.
    coord = nodes.new("ShaderNodeTexCoord")
    links.new(coord.outputs["Object"], noise.inputs["Vector"])
    grain = nodes.new("ShaderNodeMix")
    grain.data_type = "RGBA"
    grain.blend_type = "OVERLAY"
    grain.inputs["Factor"].default_value = .46
    links.new(scale.outputs[0], grain.inputs["A"])
    links.new(noise.outputs["Fac"], grain.inputs["B"])
    links.new(grain.outputs["Result"], mix.inputs["B"])
    if dark:
        for node in mats["water"].node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                node.inputs["Emission Strength"].default_value = .115
    return mats


def lights(sc, biome, theme, ground):
    render._setup_world_and_lights_v9(sc, theme, ground.sculpt, biome, lambda x, y, _: ground.at(x, y))
    sun = bpy.data.lights["V9_주광"]
    if theme == "day":
        if biome == "meadow":
            sun.color = (1., .898, .742)
        sun.angle = .086
    else:
        # 갓 안에 가려지지 않도록 광원 반경을 기둥 폭보다 크게 둔다.
        sky = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
        sky.inputs["Strength"].default_value = .85
        for light in bpy.data.lights:
            if light.name.startswith("V9_등불광"):
                light.energy = 59
                light.shadow_soft_size = .23
                light.color = (1., .51, .14)


def save(scene, path):
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def landscape(biome, theme, out):
    ov = base.SPEC["overview"]
    sc = render._setup_camera_scene_v9(
        *base.V9_SUPERSAMPLE_SIZE, ov["width"], ov["height"], (7.5, -4.5, 0), base.SPEC["center"],
        frame_center=(ov["x"]+ov["width"]/2, ov["y"]+ov["height"]/2),
        samples=20 if theme == "day" else 28, exposure=.08 if theme == "day" else .18)
    sc.cycles.adaptive_threshold = .028
    ground = Plateau(biome)
    base.validate_lantern_spots(ground.road, ground.slot)
    mats = materials(biome, theme)
    ground.mesh(mats["terrain"], sc.collection)
    ground.bridge_decks(mats, sc.collection)
    base.build_inlaid_road_v9(mats, sc.collection)
    bm = bmesh.new()
    base._add_sockets_and_lanterns_v9(bm, lambda x, y, _: ground.at(x, y), ground.sculpt, 12, 8, 3, 4, 5, True)
    base._link_bmesh(bm, "V10_기단과등불", base._prop_mats_list(mats), sc.collection)
    props = ground.props(mats, sc.collection)
    lights(sc, biome, theme, ground)
    save(sc, out / f"{biome}-{theme}-3x_ss.png")
    if theme == "day":
        # 지형에 가려진 부분은 검게 그려 실제 보이는 소품만 비교한다.
        black = render._make_flat_mat("바탕", (0, 0, 0, 1))
        white = render._make_flat_mat("소품", (1, 1, 1, 1))
        for obj in sc.collection.objects:
            if obj.type == "MESH":
                for slot in obj.material_slots:
                    slot.material = white if obj == props else black
        sc.render.resolution_x, sc.render.resolution_y = base.V7_HIGH_SIZE
        sc.cycles.samples = 4
        sc.cycles.use_denoising = False
        sc.view_settings.view_transform = "Standard"
        sc.view_settings.look = "None"
        sc.view_settings.exposure = 0
        save(sc, out / "guides" / f"mask-props-{biome}-2x.png")
    for selected in (False, True):
        w, h = base.SPEC["padSize"]
        sc = render._setup_camera_scene_v9(w*6, h*6, w, h, (0, 0, 0), base.SPEC["padPivot"],
                                          transparent=True, samples=40)
        pad(materials(biome, theme), selected)
        lights(sc, biome, "day", ground)
        sel = "-selected" if selected else ""
        save(sc, out / "guides" / f"pad-{biome}-{theme}{sel}-3x_ss.png")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--biome", choices=PALETTES, nargs="+", default=list(PALETTES))
    parser.add_argument("--theme", choices=("day", "dark"))
    parser.add_argument("--gate-only", action="store_true", help="V10 최종 관문 앞/뒤 주·야간 레이어만 다시 렌더한다.")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    out = args.out.resolve()
    (out / "guides").mkdir(parents=True, exist_ok=True)
    source = base.ROOT / "asset-source/r6/map-v9"
    for name in ("mask-road-2x.png", "mask-slots-2x.png"):
        shutil.copyfile(source / "guides" / name, out / "guides" / name)
    shutil.copyfile(source / "v7-spots.json", out / "v7-spots.json")
    themes = (args.theme,) if args.theme else ("day", "dark")
    render_gate_v10(out, themes=themes)
    if args.gate_only:
        return
    for biome in args.biome:
        for theme in themes:
            landscape(biome, theme, out)


if __name__ == "__main__":
    main()
