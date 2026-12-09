"""Blender 5.2.3 LTS Cycles(Metal GPU) 기반 V7 세라믹 미니어처 디오라마 씬 렌더러."""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from biomes_v7 import (
    BIOME_HEIGHT_FNS,
    BIOME_PROP_BUILDERS,
    BIOME_WATER_SPOTS,
    CAMERA_RAY,
    LANTERN_SPOTS,
    LIGHT_DIR,
    MEADOW_WATER_SPOTS,
    PPC,
    SPEC,
    V7_HIGH_SIZE,
    WORLD_LOGICAL,
    build_gate_v7,
    build_inlaid_road,
    build_meadow_props,
    build_pad_mesh_v7,
    build_slot_mask_obj,
    build_terrain_object,
    make_sdf_distance,
    meadow_height,
    validate_lantern_spots,
)

ALL_BIOMES = ("meadow", "river", "ochre", "snow")

ROOT = Path(__file__).resolve().parents[3]


def _srgb_to_lin(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _rgb255(rgb: tuple[int, int, int], mul: float = 1.0) -> tuple[float, float, float, float]:
    return (
        _srgb_to_lin(min(1.0, rgb[0] / 255.0 * mul)),
        _srgb_to_lin(min(1.0, rgb[1] / 255.0 * mul)),
        _srgb_to_lin(min(1.0, rgb[2] / 255.0 * mul)),
        1.0,
    )


def _set_input(node: bpy.types.Node, name: str, val):
    inp = node.inputs.get(name)
    if inp is not None:
        inp.default_value = val


def _enable_cycles_gpu(sc: bpy.types.Scene, samples: int = 56):
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.025
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    sc.cycles.max_bounces = 4
    sc.cycles.diffuse_bounces = 2
    sc.cycles.glossy_bounces = 2
    sc.cycles.transmission_bounces = 2
    sc.cycles.transparent_max_bounces = 4
    sc.cycles.seed = 20261210

    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.refresh_devices()
        has_gpu = any(d.type == "METAL" for d in prefs.devices)
        for d in prefs.devices:
            d.use = d.type == "METAL"
        if has_gpu:
            sc.cycles.device = "GPU"
        else:
            sc.cycles.device = "CPU"
    except Exception:
        sc.cycles.device = "CPU"


def _make_pbr_mat(
    name: str,
    rgb: tuple[int, int, int],
    roughness: float = 0.76,
    specular: float = 0.24,
    noise_scale: float = 28.0,
    noise_amp: float = 0.04,
    bevel_r: float = 0.025,
    emit_rgb: tuple[int, int, int] | None = None,
    emit_strength: float = 0.0,
    alpha: float = 1.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    if emit_rgb is not None and alpha >= 0.999 and emit_strength > 0.0:
        em = nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = _rgb255(emit_rgb)
        em.inputs["Strength"].default_value = emit_strength
        links.new(em.outputs["Emission"], out.inputs["Surface"])
        return mat

    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set_input(bsdf, "Roughness", roughness)
    _set_input(bsdf, "Specular IOR Level", specular)
    _set_input(bsdf, "Alpha", alpha)
    if emit_rgb is not None and emit_strength > 0.0:
        _set_input(bsdf, "Emission Color", _rgb255(emit_rgb))
        _set_input(bsdf, "Emission Strength", emit_strength)

    # 미세 절차 결 + 접촉 AO
    tex_coord = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 3.5
    noise.inputs["Roughness"].default_value = 0.55
    links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.inputs["Distance"].default_value = 0.42
    ao.inputs["Color"].default_value = _rgb255(rgb)

    dark_col = _rgb255(rgb, 1.0 - noise_amp - 0.14)
    light_col = _rgb255(rgb, 1.0 + noise_amp)

    mix_noise = nodes.new("ShaderNodeMix")
    mix_noise.data_type = "RGBA"
    mix_noise.inputs["A"].default_value = dark_col
    mix_noise.inputs["B"].default_value = light_col
    links.new(noise.outputs["Fac"], mix_noise.inputs["Factor"])

    mix_ao = nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.inputs["A"].default_value = _rgb255(rgb, 0.58)
    links.new(ao.outputs["AO"], mix_ao.inputs["Factor"])
    links.new(mix_noise.outputs["Result"], mix_ao.inputs["B"])
    links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])

    if bevel_r > 0.0:
        bevel = nodes.new("ShaderNodeBevel")
        bevel.samples = 4
        bevel.inputs["Radius"].default_value = bevel_r
        links.new(bevel.outputs["Normal"], bsdf.inputs["Normal"])

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _make_terrain_mat(name: str, top_lo: tuple[int, int, int], top_hi: tuple[int, int, int], side_col: tuple[int, int, int], moss_col: tuple[int, int, int]) -> bpy.types.Material:
    """Normal.Z 경사도 기반 평탄 잔디 ↔ 측면 암벽/토양 ↔ 접촉 AO 이끼를 블렌딩하는 세라믹 지형 셰이더."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set_input(bsdf, "Roughness", 0.80)
    _set_input(bsdf, "Specular IOR Level", 0.18)

    geom = nodes.new("ShaderNodeNewGeometry")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(geom.outputs["Normal"], sep.inputs["Vector"])

    slope_ramp = nodes.new("ShaderNodeValToRGB")
    slope_ramp.color_ramp.elements[0].position = 0.64
    slope_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    slope_ramp.color_ramp.elements[1].position = 0.84
    slope_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    links.new(sep.outputs["Z"], slope_ramp.inputs["Fac"])

    tex_coord = nodes.new("ShaderNodeTexCoord")
    macro_noise = nodes.new("ShaderNodeTexNoise")
    macro_noise.inputs["Scale"].default_value = 3.2
    macro_noise.inputs["Detail"].default_value = 2.5
    links.new(tex_coord.outputs["Object"], macro_noise.inputs["Vector"])

    micro_noise = nodes.new("ShaderNodeTexNoise")
    micro_noise.inputs["Scale"].default_value = 24.0
    micro_noise.inputs["Detail"].default_value = 4.0
    links.new(tex_coord.outputs["Object"], micro_noise.inputs["Vector"])

    top_mix = nodes.new("ShaderNodeMix")
    top_mix.data_type = "RGBA"
    top_mix.inputs["A"].default_value = _rgb255(top_lo)
    top_mix.inputs["B"].default_value = _rgb255(top_hi)
    links.new(macro_noise.outputs["Fac"], top_mix.inputs["Factor"])

    # 세밀한 세라믹 점토·잔디 결 믹스 & 미약 범프
    top_detail = nodes.new("ShaderNodeMix")
    top_detail.data_type = "RGBA"
    top_detail.inputs["A"].default_value = _rgb255(top_lo, 0.90)
    top_detail.inputs["B"].default_value = _rgb255(top_hi, 1.08)
    links.new(micro_noise.outputs["Fac"], top_detail.inputs["Factor"])

    top_final = nodes.new("ShaderNodeMix")
    top_final.data_type = "RGBA"
    top_final.inputs["Factor"].default_value = 0.28
    links.new(top_mix.outputs["Result"], top_final.inputs["A"])
    links.new(top_detail.outputs["Result"], top_final.inputs["B"])

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.035
    bump.inputs["Distance"].default_value = 0.04
    links.new(micro_noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    side_mix = nodes.new("ShaderNodeMix")
    side_mix.data_type = "RGBA"
    side_mix.inputs["A"].default_value = _rgb255(side_col, 0.84)
    side_mix.inputs["B"].default_value = _rgb255(side_col, 1.06)
    links.new(micro_noise.outputs["Fac"], side_mix.inputs["Factor"])

    surf_mix = nodes.new("ShaderNodeMix")
    surf_mix.data_type = "RGBA"
    links.new(slope_ramp.outputs["Color"], surf_mix.inputs["Factor"])
    links.new(side_mix.outputs["Result"], surf_mix.inputs["A"])
    links.new(top_final.outputs["Result"], surf_mix.inputs["B"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.inputs["Distance"].default_value = 0.50
    ao_mix = nodes.new("ShaderNodeMix")
    ao_mix.data_type = "RGBA"
    ao_mix.inputs["A"].default_value = _rgb255(moss_col, 0.72)
    links.new(ao.outputs["AO"], ao_mix.inputs["Factor"])
    links.new(surf_mix.outputs["Result"], ao_mix.inputs["B"])

    links.new(ao_mix.outputs["Result"], bsdf.inputs["Base Color"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _make_flat_mat(name: str, rgba: tuple[float, float, float, float]) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    em = nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = rgba
    em.inputs["Strength"].default_value = 1.0
    out = nodes.new("ShaderNodeOutputMaterial")
    mat.node_tree.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat


def build_meadow_materials(theme: str) -> dict[str, bpy.types.Material]:
    if theme == "day":
        return {
            "terrain": _make_terrain_mat("V7_지형_낮", (128, 178, 86), (176, 212, 114), (118, 96, 78), (74, 116, 68)),
            "road": _make_pbr_mat("V7_도로_낮", (236, 230, 216), roughness=0.72, specular=0.22, noise_scale=30.0, noise_amp=0.03, bevel_r=0.022),
            "road_alt": _make_pbr_mat("V7_도로교차_낮", (226, 219, 203), roughness=0.74, specular=0.22, noise_scale=32.0, noise_amp=0.03, bevel_r=0.022),
            "curb": _make_pbr_mat("V7_연석_낮", (202, 205, 198), roughness=0.70, specular=0.26, noise_scale=28.0, noise_amp=0.03, bevel_r=0.03),
            "joint": _make_pbr_mat("V7_줄눈_낮", (164, 160, 150), roughness=0.84, specular=0.12, bevel_r=0.005),
            "gate_stone": _make_pbr_mat("V7_성문돌_낮", (196, 204, 208), roughness=0.68, specular=0.28, noise_scale=24.0, noise_amp=0.04, bevel_r=0.03),
            "gate_trim": _make_pbr_mat("V7_성문기단_낮", (84, 98, 108), roughness=0.74, specular=0.22, noise_scale=28.0, noise_amp=0.04, bevel_r=0.025),
            "teal": _make_pbr_mat("V7_청록룬_낮", (62, 212, 196), roughness=0.35, emit_rgb=(74, 224, 208), emit_strength=1.8),
            "portal_core": _make_pbr_mat("V7_포털_낮", (112, 246, 236), roughness=0.25, emit_rgb=(124, 248, 238), emit_strength=2.5, alpha=0.76),
            "amber": _make_pbr_mat("V7_앰버_낮", (245, 178, 56), roughness=0.38, emit_rgb=(248, 184, 64), emit_strength=1.4),
            "lantern": _make_pbr_mat("V7_등불_낮", (255, 196, 86), emit_rgb=(255, 196, 86), emit_strength=2.6),
            "foliage_lo": _make_pbr_mat("V7_수관저_낮", (64, 134, 72), roughness=0.78, specular=0.14, noise_scale=14.0, noise_amp=0.06, bevel_r=0.0),
            "foliage_hi": _make_pbr_mat("V7_수관고_낮", (112, 182, 92), roughness=0.74, specular=0.16, noise_scale=14.0, noise_amp=0.06, bevel_r=0.0),
            "trunk": _make_pbr_mat("V7_나무줄기_낮", (102, 74, 52), roughness=0.86, specular=0.10, noise_scale=24.0, bevel_r=0.01),
            "rock": _make_pbr_mat("V7_바위_낮", (134, 142, 144), roughness=0.80, specular=0.18, noise_scale=18.0, noise_amp=0.06, bevel_r=0.02),
            "water": _make_pbr_mat("V7_물_낮", (56, 196, 192), roughness=0.22, specular=0.55, noise_scale=16.0, noise_amp=0.05, emit_rgb=(48, 184, 180), emit_strength=0.25),
            "water_foam": _make_pbr_mat("V7_물거품_낮", (212, 250, 248), roughness=0.45, emit_rgb=(200, 248, 246), emit_strength=0.45),
            "slate": _make_pbr_mat("V7_석비_낮", (86, 100, 110), roughness=0.72, specular=0.24, noise_scale=22.0, bevel_r=0.03),
            "pad_socket": _make_pbr_mat("V7_패드홈_낮", (152, 166, 134), roughness=0.82, specular=0.14, bevel_r=0.01),
            "flower_white": _make_pbr_mat("V7_흰꽃", (248, 246, 236), roughness=0.65, emit_rgb=(245, 242, 230), emit_strength=0.18),
            "flower_gold": _make_pbr_mat("V7_노란꽃", (248, 206, 86), roughness=0.65, emit_rgb=(248, 206, 86), emit_strength=0.22),
            "pad_base": _make_pbr_mat("V7_패드기단_낮", (72, 82, 92), roughness=0.74, bevel_r=0.02),
            "pad_rim": _make_pbr_mat("V7_패드림_낮", (162, 152, 134), roughness=0.68, specular=0.26, bevel_r=0.02),
            "pad_face": _make_pbr_mat("V7_패드면_낮", (222, 224, 222), roughness=0.62, specular=0.28, bevel_r=0.015),
            "pad_cross": _make_pbr_mat("V7_패드십자_낮", (112, 124, 136), roughness=0.70),
            "active_rim": _make_pbr_mat("V7_패드활성림_낮", (236, 174, 58), roughness=0.45, emit_rgb=(236, 174, 58), emit_strength=0.65),
            "active_face": _make_pbr_mat("V7_패드활성면_낮", (254, 246, 224), roughness=0.45, emit_rgb=(252, 242, 214), emit_strength=1.15),
            "active_cross": _make_pbr_mat("V7_패드활성십자_낮", (242, 166, 44), emit_rgb=(246, 174, 48), emit_strength=1.55),
        }
    return {
        "terrain": _make_terrain_mat("V7_지형_밤", (34, 54, 64), (56, 84, 92), (32, 40, 52), (22, 34, 44)),
        "road": _make_pbr_mat("V7_도로_밤", (126, 138, 154), roughness=0.72, specular=0.24, noise_scale=30.0, noise_amp=0.03, bevel_r=0.022),
        "road_alt": _make_pbr_mat("V7_도로교차_밤", (116, 128, 144), roughness=0.74, specular=0.24, noise_scale=32.0, noise_amp=0.03, bevel_r=0.022),
        "curb": _make_pbr_mat("V7_연석_밤", (152, 166, 182), roughness=0.68, specular=0.28, noise_scale=28.0, noise_amp=0.03, bevel_r=0.03),
        "joint": _make_pbr_mat("V7_줄눈_밤", (80, 92, 108), roughness=0.84, specular=0.12, bevel_r=0.005),
        "gate_stone": _make_pbr_mat("V7_성문돌_밤", (116, 134, 154), roughness=0.68, specular=0.28, noise_scale=24.0, noise_amp=0.04, bevel_r=0.03),
        "gate_trim": _make_pbr_mat("V7_성문기단_밤", (50, 64, 80), roughness=0.74, specular=0.22, noise_scale=28.0, noise_amp=0.04, bevel_r=0.025),
        "teal": _make_pbr_mat("V7_청록룬_밤", (64, 224, 210), emit_rgb=(74, 232, 218), emit_strength=2.6),
        "portal_core": _make_pbr_mat("V7_포털_밤", (110, 246, 236), emit_rgb=(118, 248, 238), emit_strength=3.2, alpha=0.82),
        "amber": _make_pbr_mat("V7_앰버_밤", (252, 184, 62), emit_rgb=(252, 188, 68), emit_strength=2.4),
        "lantern": _make_pbr_mat("V7_등불_밤", (255, 206, 98), emit_rgb=(255, 208, 102), emit_strength=6.4),
        "foliage_lo": _make_pbr_mat("V7_수관저_밤", (30, 68, 74), roughness=0.80, specular=0.14, noise_scale=14.0, noise_amp=0.06, bevel_r=0.0),
        "foliage_hi": _make_pbr_mat("V7_수관고_밤", (46, 98, 96), roughness=0.76, specular=0.16, noise_scale=14.0, noise_amp=0.06, bevel_r=0.0),
        "trunk": _make_pbr_mat("V7_나무줄기_밤", (56, 46, 42), roughness=0.86, specular=0.10, noise_scale=24.0, bevel_r=0.01),
        "rock": _make_pbr_mat("V7_바위_밤", (78, 92, 108), roughness=0.80, specular=0.18, noise_scale=18.0, noise_amp=0.06, bevel_r=0.02),
        "water": _make_pbr_mat("V7_물_밤", (46, 178, 174), roughness=0.20, specular=0.60, emit_rgb=(48, 190, 186), emit_strength=0.85),
        "water_foam": _make_pbr_mat("V7_물거품_밤", (166, 244, 240), roughness=0.45, emit_rgb=(156, 242, 238), emit_strength=1.15),
        "slate": _make_pbr_mat("V7_석비_밤", (54, 68, 84), roughness=0.72, specular=0.24, noise_scale=22.0, bevel_r=0.03),
        "pad_socket": _make_pbr_mat("V7_패드홈_밤", (48, 66, 78), roughness=0.82, specular=0.14, bevel_r=0.01),
        "flower_white": _make_pbr_mat("V7_흰꽃_밤", (184, 202, 214), roughness=0.65),
        "flower_gold": _make_pbr_mat("V7_노란꽃_밤", (226, 188, 98), roughness=0.65, emit_rgb=(226, 188, 98), emit_strength=0.45),
        "pad_base": _make_pbr_mat("V7_패드기단_밤", (32, 42, 54), roughness=0.74, bevel_r=0.02),
        "pad_rim": _make_pbr_mat("V7_패드림_밤", (84, 174, 166), roughness=0.58, emit_rgb=(74, 164, 158), emit_strength=0.35, bevel_r=0.02),
        "pad_face": _make_pbr_mat("V7_패드면_밤", (66, 80, 98), roughness=0.62, bevel_r=0.015),
        "pad_cross": _make_pbr_mat("V7_패드십자_밤", (112, 134, 156), roughness=0.66),
        "active_rim": _make_pbr_mat("V7_패드활성림_밤", (246, 186, 66), emit_rgb=(246, 188, 70), emit_strength=0.95),
        "active_face": _make_pbr_mat("V7_패드활성면_밤", (250, 246, 234), emit_rgb=(248, 242, 224), emit_strength=1.05),
        "active_cross": _make_pbr_mat("V7_패드활성십자_밤", (250, 182, 54), emit_rgb=(250, 184, 56), emit_strength=1.75),
    }


def build_biome_materials(biome: str, theme: str) -> dict[str, bpy.types.Material]:
    mats = build_meadow_materials(theme)
    if biome == "meadow":
        return mats

    if biome == "river":
        if theme == "day":
            mats["terrain"] = _make_terrain_mat("V7_수로지형_낮", (86, 152, 114), (130, 188, 134), (78, 92, 90), (54, 108, 88))
            mats["road"] = _make_pbr_mat("V7_수로도로_낮", (226, 232, 228), roughness=0.72, specular=0.22, noise_scale=30.0, noise_amp=0.03, bevel_r=0.022)
            mats["road_alt"] = _make_pbr_mat("V7_수로교차_낮", (216, 222, 218), roughness=0.74, specular=0.22, noise_scale=32.0, noise_amp=0.03, bevel_r=0.022)
            mats["curb"] = _make_pbr_mat("V7_수로연석_낮", (166, 182, 178), roughness=0.68, specular=0.26, noise_scale=28.0, bevel_r=0.03)
            mats["foliage_lo"] = _make_pbr_mat("V7_버드저_낮", (46, 126, 98), roughness=0.78, specular=0.14, noise_scale=14.0, noise_amp=0.06, bevel_r=0.0)
            mats["foliage_hi"] = _make_pbr_mat("V7_버드고_낮", (92, 168, 126), roughness=0.74, specular=0.16, noise_scale=14.0, noise_amp=0.06, bevel_r=0.0)
            mats["water"] = _make_pbr_mat("V7_운하물_낮", (36, 178, 182), roughness=0.18, specular=0.62, noise_scale=16.0, emit_rgb=(36, 172, 176), emit_strength=0.35)
            mats["rock"] = _make_pbr_mat("V7_수변암_낮", (108, 122, 124), roughness=0.78, specular=0.20, noise_scale=18.0, bevel_r=0.02)
            mats["flower_white"] = _make_pbr_mat("V7_연꽃_낮", (250, 214, 226), roughness=0.58, emit_rgb=(246, 206, 220), emit_strength=0.28)
            mats["pad_socket"] = _make_pbr_mat("V7_수로홈_낮", (118, 146, 134), roughness=0.82, bevel_r=0.01)
            mats["pad_rim"] = _make_pbr_mat("V7_수로패드림_낮", (88, 164, 158), roughness=0.62, specular=0.28, bevel_r=0.02)
            mats["pad_face"] = _make_pbr_mat("V7_수로패드면_낮", (216, 226, 226), roughness=0.60, specular=0.28, bevel_r=0.015)
        else:
            mats["terrain"] = _make_terrain_mat("V7_수로지형_밤", (22, 46, 56), (40, 74, 84), (24, 34, 46), (18, 42, 48))
            mats["foliage_lo"] = _make_pbr_mat("V7_버드저_밤", (22, 62, 68), roughness=0.80, noise_scale=14.0, bevel_r=0.0)
            mats["foliage_hi"] = _make_pbr_mat("V7_버드고_밤", (36, 92, 96), roughness=0.76, noise_scale=14.0, bevel_r=0.0)
            mats["pad_rim"] = _make_pbr_mat("V7_수로패드림_밤", (66, 172, 168), emit_rgb=(58, 162, 158), emit_strength=0.40, bevel_r=0.02)
        return mats

    if biome == "ochre":
        if theme == "day":
            mats["terrain"] = _make_terrain_mat("V7_황토지형_낮", (202, 150, 88), (224, 176, 110), (150, 78, 48), (118, 66, 42))
            mats["road"] = _make_pbr_mat("V7_황토도로_낮", (234, 221, 198), roughness=0.74, specular=0.20, noise_scale=30.0, noise_amp=0.03, bevel_r=0.022)
            mats["road_alt"] = _make_pbr_mat("V7_황토교차_낮", (224, 210, 186), roughness=0.76, specular=0.20, noise_scale=32.0, noise_amp=0.03, bevel_r=0.022)
            mats["curb"] = _make_pbr_mat("V7_황토연석_낮", (198, 164, 122), roughness=0.70, specular=0.24, noise_scale=28.0, bevel_r=0.03)
            mats["joint"] = _make_pbr_mat("V7_황토줄눈_낮", (152, 124, 96), roughness=0.84, bevel_r=0.005)
            mats["foliage_lo"] = _make_pbr_mat("V7_아카저_낮", (112, 134, 64), roughness=0.80, noise_scale=14.0, noise_amp=0.06, bevel_r=0.0)
            mats["foliage_hi"] = _make_pbr_mat("V7_아카고_낮", (156, 168, 82), roughness=0.76, noise_scale=14.0, noise_amp=0.06, bevel_r=0.0)
            mats["trunk"] = _make_pbr_mat("V7_아카줄기_낮", (92, 60, 42), roughness=0.86, bevel_r=0.01)
            mats["rock"] = _make_pbr_mat("V7_사암_낮", (174, 96, 62), roughness=0.78, specular=0.20, noise_scale=18.0, noise_amp=0.07, bevel_r=0.025)
            mats["slate"] = _make_pbr_mat("V7_선돌사암_낮", (152, 92, 64), roughness=0.76, noise_scale=22.0, bevel_r=0.03)
            mats["gate_trim"] = _make_pbr_mat("V7_황토기단_낮", (124, 82, 56), roughness=0.74, bevel_r=0.025)
            mats["portal_core"] = _make_pbr_mat("V7_황토룬_낮", (248, 186, 66), emit_rgb=(250, 190, 72), emit_strength=2.2)
            mats["pad_socket"] = _make_pbr_mat("V7_황토홈_낮", (178, 138, 92), roughness=0.82, bevel_r=0.01)
            mats["pad_rim"] = _make_pbr_mat("V7_황토패드림_낮", (192, 146, 78), roughness=0.64, specular=0.28, bevel_r=0.02)
            mats["pad_face"] = _make_pbr_mat("V7_황토패드면_낮", (232, 222, 200), roughness=0.62, bevel_r=0.015)
        else:
            mats["terrain"] = _make_terrain_mat("V7_황토지형_밤", (54, 40, 34), (78, 56, 46), (40, 26, 24), (30, 22, 20))
            mats["road"] = _make_pbr_mat("V7_황토도로_밤", (134, 124, 114), roughness=0.74, bevel_r=0.022)
            mats["road_alt"] = _make_pbr_mat("V7_황토교차_밤", (124, 114, 104), roughness=0.76, bevel_r=0.022)
            mats["curb"] = _make_pbr_mat("V7_황토연석_밤", (162, 138, 114), roughness=0.70, bevel_r=0.03)
            mats["foliage_lo"] = _make_pbr_mat("V7_아카저_밤", (44, 52, 34), roughness=0.80, bevel_r=0.0)
            mats["foliage_hi"] = _make_pbr_mat("V7_아카고_밤", (66, 74, 46), roughness=0.76, bevel_r=0.0)
            mats["rock"] = _make_pbr_mat("V7_사암_밤", (94, 58, 46), roughness=0.78, bevel_r=0.025)
            mats["slate"] = _make_pbr_mat("V7_선돌사암_밤", (84, 54, 44), roughness=0.76, bevel_r=0.03)
            mats["portal_core"] = _make_pbr_mat("V7_황토룬_밤", (252, 192, 74), emit_rgb=(254, 196, 80), emit_strength=2.8)
            mats["pad_rim"] = _make_pbr_mat("V7_황토패드림_밤", (184, 136, 72), emit_rgb=(176, 126, 64), emit_strength=0.35, bevel_r=0.02)
        return mats

    # snow (6학년 설원 성채)
    if theme == "day":
        mats["terrain"] = _make_terrain_mat("V7_설원지형_낮", (206, 220, 234), (232, 240, 248), (112, 128, 150), (88, 108, 134))
        mats["road"] = _make_pbr_mat("V7_설원도로_낮", (222, 229, 238), roughness=0.70, specular=0.26, noise_scale=30.0, noise_amp=0.03, bevel_r=0.022)
        mats["road_alt"] = _make_pbr_mat("V7_설원교차_낮", (212, 220, 230), roughness=0.72, specular=0.26, noise_scale=32.0, noise_amp=0.03, bevel_r=0.022)
        mats["curb"] = _make_pbr_mat("V7_설원연석_낮", (152, 168, 190), roughness=0.66, specular=0.30, noise_scale=28.0, bevel_r=0.03)
        mats["joint"] = _make_pbr_mat("V7_설원줄눈_낮", (134, 148, 168), roughness=0.82, bevel_r=0.005)
        mats["foliage_lo"] = _make_pbr_mat("V7_설송저_낮", (46, 92, 98), roughness=0.78, noise_scale=14.0, bevel_r=0.0)
        mats["foliage_hi"] = _make_pbr_mat("V7_설송고_낮", (66, 118, 124), roughness=0.74, noise_scale=14.0, bevel_r=0.0)
        mats["rock"] = _make_pbr_mat("V7_화강암_낮", (118, 132, 152), roughness=0.76, specular=0.22, noise_scale=18.0, bevel_r=0.025)
        mats["water"] = _make_pbr_mat("V7_빙청수정_낮", (102, 218, 246), roughness=0.14, specular=0.72, emit_rgb=(98, 214, 244), emit_strength=0.65)
        mats["water_foam"] = _make_pbr_mat("V7_서리얼음_낮", (216, 246, 254), roughness=0.26, emit_rgb=(196, 238, 252), emit_strength=0.75)
        mats["flower_white"] = _make_pbr_mat("V7_설층_낮", (244, 248, 252), roughness=0.66, emit_rgb=(236, 244, 250), emit_strength=0.18)
        mats["portal_core"] = _make_pbr_mat("V7_빙청룬_낮", (112, 236, 254), emit_rgb=(122, 242, 255), emit_strength=2.4)
        mats["pad_socket"] = _make_pbr_mat("V7_설원홈_낮", (166, 184, 206), roughness=0.80, bevel_r=0.01)
        mats["pad_rim"] = _make_pbr_mat("V7_설원패드림_낮", (108, 166, 204), roughness=0.58, specular=0.32, bevel_r=0.02)
        mats["pad_face"] = _make_pbr_mat("V7_설원패드면_낮", (224, 234, 244), roughness=0.58, bevel_r=0.015)
    else:
        mats["terrain"] = _make_terrain_mat("V7_설원지형_밤", (42, 56, 78), (66, 86, 114), (30, 38, 56), (24, 34, 50))
        mats["road"] = _make_pbr_mat("V7_설원도로_밤", (128, 142, 162), roughness=0.70, bevel_r=0.022)
        mats["road_alt"] = _make_pbr_mat("V7_설원교차_밤", (118, 132, 152), roughness=0.72, bevel_r=0.022)
        mats["curb"] = _make_pbr_mat("V7_설원연석_밤", (148, 166, 190), roughness=0.66, bevel_r=0.03)
        mats["foliage_lo"] = _make_pbr_mat("V7_설송저_밤", (24, 52, 68), roughness=0.80, bevel_r=0.0)
        mats["foliage_hi"] = _make_pbr_mat("V7_설송고_밤", (38, 76, 94), roughness=0.76, bevel_r=0.0)
        mats["water"] = _make_pbr_mat("V7_빙청수정_밤", (84, 212, 246), roughness=0.14, emit_rgb=(88, 218, 250), emit_strength=1.35)
        mats["water_foam"] = _make_pbr_mat("V7_서리얼음_밤", (184, 238, 252), roughness=0.28, emit_rgb=(176, 234, 250), emit_strength=1.10)
        mats["portal_core"] = _make_pbr_mat("V7_빙청룬_밤", (118, 242, 255), emit_rgb=(128, 246, 255), emit_strength=3.0)
        mats["pad_rim"] = _make_pbr_mat("V7_설원패드림_밤", (96, 168, 218), emit_rgb=(86, 158, 208), emit_strength=0.45, bevel_r=0.02)
    return mats


def _setup_world_and_lights(sc: bpy.types.Scene, theme: str, sculpt_fn, biome: str = "meadow", height_fn=meadow_height):
    # 기존 라이트 정리
    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT":
            bpy.data.objects.remove(obj, do_unlink=True)

    world = sc.world or bpy.data.worlds.new("V7_월드")
    sc.world = world
    world.use_nodes = True
    wnodes = world.node_tree.nodes
    wlinks = world.node_tree.links
    wnodes.clear()
    bg = wnodes.new("ShaderNodeBackground")
    wout = wnodes.new("ShaderNodeOutputWorld")
    wlinks.new(bg.outputs["Background"], wout.inputs["Surface"])

    sun_data = bpy.data.lights.new("V7_주광", type="SUN")
    sun_obj = bpy.data.objects.new("V7_주광", sun_data)
    sc.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (-LIGHT_DIR).to_track_quat("-Z", "Y").to_euler()

    if theme == "day":
        if biome == "ochre":
            bg.inputs["Color"].default_value = _rgb255((214, 190, 158))
            bg.inputs["Strength"].default_value = 0.72
            sun_data.color = (1.0, 0.88, 0.72)  # 4800K 석양 황금빛
            sun_data.energy = 3.25
        elif biome == "snow":
            bg.inputs["Color"].default_value = _rgb255((184, 210, 236))
            bg.inputs["Strength"].default_value = 0.72
            sun_data.color = (0.93, 0.97, 1.0)
            sun_data.energy = 2.65
        elif biome == "river":
            bg.inputs["Color"].default_value = _rgb255((164, 212, 222))
            bg.inputs["Strength"].default_value = 0.76
            sun_data.color = (0.98, 0.98, 0.94)
            sun_data.energy = 3.15
        else:
            bg.inputs["Color"].default_value = _rgb255((168, 206, 224))
            bg.inputs["Strength"].default_value = 0.78
            sun_data.color = (1.0, 0.96, 0.88)
            sun_data.energy = 3.2
        sun_data.angle = math.radians(7.5)
    elif theme == "dark":
        if biome == "ochre":
            bg.inputs["Color"].default_value = _rgb255((62, 52, 66))
            sun_data.color = (0.78, 0.72, 0.94)
        elif biome == "snow":
            bg.inputs["Color"].default_value = _rgb255((54, 76, 112))
            sun_data.color = (0.62, 0.80, 1.0)
        else:
            bg.inputs["Color"].default_value = _rgb255((48, 66, 94))
            sun_data.color = (0.58, 0.76, 1.0)
        bg.inputs["Strength"].default_value = 0.72
        sun_data.energy = 1.05
        sun_data.angle = math.radians(10.0)
        # 야간 등불 포인트 라이트
        for idx, (lx, ly) in enumerate(LANTERN_SPOTS):
            lz = height_fn(lx, ly, sculpt_fn(lx, ly)) + 0.34
            pt = bpy.data.lights.new(f"V7_등불광_{idx}", type="POINT")
            pt.color = (1.0, 0.72, 0.30)
            pt.energy = 58.0
            pt.shadow_soft_size = 0.18
            po = bpy.data.objects.new(f"V7_등불광_{idx}", pt)
            po.location = (lx, -ly, lz)
            sc.collection.objects.link(po)
        # 성문 & 비석 라이트
        stele_locs = {
            "meadow": (8.05, -10.22, 0.78),
            "river": (9.45, -9.95, 0.78),
            "ochre": (6.20, -10.30, 0.78),
            "snow": (10.85, -9.75, 0.78),
        }
        for name, loc, energy, col in (
            ("V7_성문광", (14.55, -7.50, 0.34), 36.0, (0.24, 0.92, 0.86)),
            ("V7_비석광", stele_locs[biome], 20.0, (1.0, 0.74, 0.28) if biome == "ochre" else (0.24, 0.92, 0.86)),
        ):
            pt = bpy.data.lights.new(name, type="POINT")
            pt.color = col
            pt.energy = energy
            pt.shadow_soft_size = 0.25
            po = bpy.data.objects.new(name, pt)
            po.location = loc
            sc.collection.objects.link(po)
    else:  # mask
        bg.inputs["Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        bg.inputs["Strength"].default_value = 0.0
        sun_data.energy = 0.0


def _setup_camera_scene(res_x: int, res_y: int, logical_w: float, logical_h: float, target: tuple[float, float, float], pivot: tuple[float, float], frame_center=None, transparent: bool = False, samples: int = 56, agx: bool = True) -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    _enable_cycles_gpu(sc, samples=samples)
    sc.render.film_transparent = transparent
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    sc.render.resolution_x = res_x
    sc.render.resolution_y = res_y
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX" if agx else "Standard"
    try:
        sc.view_settings.look = "AgX - Medium High Contrast" if agx else "None"
    except Exception:
        sc.view_settings.look = "None"
    if agx:
        sc.view_settings.exposure = 0.08

    cam_data = bpy.data.cameras.new("V7_카메라")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = max(logical_w, logical_h) / PPC
    cam = bpy.data.objects.new("V7_카메라", cam_data)
    sc.collection.objects.link(cam)
    cam.rotation_euler = (-CAMERA_RAY).to_track_quat("-Z", "Y").to_euler()
    axes = cam.rotation_euler.to_matrix()
    vc_x, vc_y = frame_center if frame_center else (logical_w / 2.0, logical_h / 2.0)
    cam.location = Vector(target) + CAMERA_RAY * 36.0
    cam.location -= axes @ Vector(((pivot[0] - vc_x) / PPC, (vc_y - pivot[1]) / PPC, 0.0))
    sc.camera = cam
    return sc


def render_biome(biome: str, out: Path, include_gate_and_masks: bool = False):
    out.mkdir(parents=True, exist_ok=True)
    guides = out / "guides"
    guides.mkdir(parents=True, exist_ok=True)
    ov = SPEC["overview"]
    ov_center = (ov["x"] + ov["width"] / 2.0, ov["y"] + ov["height"] / 2.0)

    road_dist, slot_dist, sculpt_fn = make_sdf_distance()
    validate_lantern_spots(road_dist, slot_dist)
    height_fn = BIOME_HEIGHT_FNS[biome]
    prop_fn = BIOME_PROP_BUILDERS[biome]

    # 1) 지형 + 도로 + 바이옴 전용 소품 (주간 & 야간)
    for theme in ("day", "dark"):
        sc = _setup_camera_scene(*V7_HIGH_SIZE, ov["width"], ov["height"], (7.5, -4.5, 0), SPEC["center"], frame_center=ov_center, transparent=False, samples=40, agx=True)
        mats = build_biome_materials(biome, theme)
        main_col = sc.collection
        build_terrain_object(mats, sculpt_fn, height_fn, main_col)
        build_inlaid_road(mats, main_col, mask_mode=False)
        prop_fn(mats, sculpt_fn, main_col)
        _setup_world_and_lights(sc, theme, sculpt_fn, biome=biome, height_fn=height_fn)
        sc.render.filepath = str(out / f"{biome}-{theme}-2x.png")
        bpy.ops.render.render(write_still=True)

        if theme == "day":
            if include_gate_and_masks:
                back_obj, front_obj = build_gate_v7(mats)
                for obj in main_col.objects:
                    if obj.type == "MESH":
                        obj.hide_render = True
                sc.render.film_transparent = True
                sc.render.image_settings.color_mode = "RGBA"

                back_obj.hide_render = False
                front_obj.hide_render = True
                sc.render.filepath = str(guides / "gate-back-2x.png")
                bpy.ops.render.render(write_still=True)

                back_obj.hide_render = True
                front_obj.hide_render = False
                sc.render.filepath = str(guides / "gate-front-2x.png")
                bpy.ops.render.render(write_still=True)

            # 마스크 패스 (비경로 소품은 모든 바이옴, 도로/슬롯은 필요 시 함께)
            sc_mask = _setup_camera_scene(*V7_HIGH_SIZE, ov["width"], ov["height"], (7.5, -4.5, 0), SPEC["center"], frame_center=ov_center, transparent=False, samples=8, agx=False)
            sc_mask.cycles.use_denoising = False
            _setup_world_and_lights(sc_mask, "mask", sculpt_fn, biome=biome, height_fn=height_fn)
            flat_white = _make_flat_mat("V7_mask_white", (1.0, 1.0, 1.0, 1.0))
            props_m = prop_fn({"road": flat_white}, sculpt_fn, sc_mask.collection, include_sockets=False)
            if include_gate_and_masks:
                road_m = build_inlaid_road({"road": flat_white}, sc_mask.collection, mask_mode=True)
                slot_m = build_slot_mask_obj(flat_white)
                slot_m.hide_render = True
                props_m.hide_render = True
                sc_mask.render.filepath = str(guides / "mask-road-2x.png")
                bpy.ops.render.render(write_still=True)

                road_m.hide_render = True
                slot_m.hide_render = False
                sc_mask.render.filepath = str(guides / "mask-slots-2x.png")
                bpy.ops.render.render(write_still=True)

                slot_m.hide_render = True
                props_m.hide_render = False
            sc_mask.render.filepath = str(guides / f"mask-props-{biome}-2x.png")
            bpy.ops.render.render(write_still=True)

    # 2) 설치대 주간/야간 × 1x/2x × idle/selected 투명 RGBA (pad-{biome}-* + 호환 pad-*)
    for theme in ("day", "dark"):
        for suffix, mult in (("", 1), ("-2x", 2)):
            w, h = SPEC["padSize"][0] * mult, SPEC["padSize"][1] * mult
            for selected in (False, True):
                sc_pad = _setup_camera_scene(w, h, SPEC["padSize"][0], SPEC["padSize"][1], (0, 0, 0), SPEC["padPivot"], transparent=True, samples=28, agx=True)
                pad_mats = build_biome_materials(biome, theme)
                build_pad_mesh_v7(pad_mats, selected)
                _setup_world_and_lights(sc_pad, "day", sculpt_fn, biome=biome, height_fn=height_fn)
                bname = f"pad-{biome}-{theme}" + ("-selected" if selected else "") + suffix + ".png"
                sc_pad.render.filepath = str(guides / bname)
                bpy.ops.render.render(write_still=True)
                if biome == "meadow":
                    compat = f"pad-{theme}" + ("-selected" if selected else "") + suffix + ".png"
                    (guides / compat).write_bytes((guides / bname).read_bytes())

    print(f"[scene_v7] {biome} 렌더 완료 -> {out}")


def render_meadow_plateau(out: Path):
    _, _, sculpt_fn = make_sdf_distance()
    sc_full = _setup_camera_scene(*WORLD_LOGICAL, *WORLD_LOGICAL, (7.5, -4.5, 0), SPEC["center"], transparent=False, samples=32, agx=True)
    full_mats = build_biome_materials("meadow", "day")
    build_terrain_object(full_mats, sculpt_fn, meadow_height, sc_full.collection)
    build_inlaid_road(full_mats, sc_full.collection, mask_mode=False)
    build_meadow_props(full_mats, sculpt_fn, sc_full.collection)
    build_gate_v7(full_mats)
    _setup_world_and_lights(sc_full, "day", sculpt_fn, biome="meadow", height_fn=meadow_height)
    sc_full.render.filepath = str(out / "meadow-plateau.png")
    bpy.ops.render.render(write_still=True)


def write_v7_spots(out: Path):
    spots = {
        "lanternSpots": [list(pt) for pt in LANTERN_SPOTS],
        "waterSpots": list(MEADOW_WATER_SPOTS),
        "biomes": {
            b: {
                "lanternSpots": [list(pt) for pt in LANTERN_SPOTS],
                "waterSpots": list(BIOME_WATER_SPOTS[b]),
            }
            for b in ALL_BIOMES
        },
    }
    (out / "v7-spots.json").write_text(json.dumps(spots, ensure_ascii=False, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--biome", choices=ALL_BIOMES, default="meadow")
    parser.add_argument("--biomes", type=str, default=None, help="쉼표 구분 바이옴 목록 (예: river,ochre,snow)")
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--refresh-plateau", action="store_true")
    parser.add_argument("--out", type=Path, default=ROOT / "asset-source/r6/map-v7")
    parser.add_argument("--dry-run", action="store_true")
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    args = parser.parse_args(argv)
    targets = ALL_BIOMES if args.all else (tuple(args.biomes.split(",")) if args.biomes else (args.biome,))
    for b in targets:
        assert b in ALL_BIOMES, f"지원하지 않는 바이옴: {b}"

    if args.dry_run:
        ov = SPEC["overview"]
        ov_center = (ov["x"] + ov["width"] / 2.0, ov["y"] + ov["height"] / 2.0)
        rd, sd, sf = make_sdf_distance()
        validate_lantern_spots(rd, sd)
        for b in targets:
            sc = _setup_camera_scene(*V7_HIGH_SIZE, ov["width"], ov["height"], (7.5, -4.5, 0), SPEC["center"], frame_center=ov_center, transparent=False, samples=8, agx=True)
            mats = build_biome_materials(b, "day")
            t = build_terrain_object(mats, sf, BIOME_HEIGHT_FNS[b], sc.collection)
            r = build_inlaid_road(mats, sc.collection, mask_mode=False)
            pr = BIOME_PROP_BUILDERS[b](mats, sf, sc.collection)
            gb, gf = build_gate_v7(mats)
            p0 = build_pad_mesh_v7(mats, False)
            p1 = build_pad_mesh_v7(mats, True)
            for o in (t, r, pr, gb, gf, p0, p1):
                used = sorted({poly.material_index for poly in o.data.polygons})
                print(f"DRY_RUN[{b}] {o.name}: verts={len(o.data.vertices)} mats={len(o.data.materials)} used={used}")
                if o in (r, pr, gb, gf, p0, p1):
                    assert len(used) >= 2, f"{b}:{o.name} material_index 손실!"
        return

    out = args.out.resolve()
    for b in targets:
        render_biome(b, out, include_gate_and_masks=(b == "meadow"))
    if args.refresh_plateau or "meadow" in targets:
        render_meadow_plateau(out)
    write_v7_spots(out)


if __name__ == "__main__":
    main()
