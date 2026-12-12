"""Blender 5.2.3 LTS Cycles(Metal GPU) 기반 V9 초선명·다중질감 2x 슈퍼샘플링 씬 렌더러."""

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

from biomes_v9 import (
    BIOME_HEIGHT_FNS,
    BIOME_PROP_BUILDERS_V9,
    BIOME_WATER_SPOTS,
    CAMERA_RAY,
    LANTERN_SPOTS,
    LIGHT_DIR,
    MEADOW_WATER_SPOTS,
    PPC,
    SPEC,
    V7_HIGH_SIZE,
    V9_SUPERSAMPLE_SIZE,
    WORLD_LOGICAL,
    build_gate_v9,
    build_ground_scatter_v9,
    build_inlaid_road_v9,
    build_meadow_props_v9,
    build_pad_mesh_v9,
    build_slot_mask_obj,
    build_terrain_object_v9,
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
        _srgb_to_lin(min(1.0, max(0.0, rgb[0] / 255.0 * mul))),
        _srgb_to_lin(min(1.0, max(0.0, rgb[1] / 255.0 * mul))),
        _srgb_to_lin(min(1.0, max(0.0, rgb[2] / 255.0 * mul))),
        1.0,
    )


def _set_input(node: bpy.types.Node, name: str, val):
    inp = node.inputs.get(name)
    if inp is not None:
        inp.default_value = val


def _enable_cycles_gpu(sc: bpy.types.Scene, samples: int = 48, threshold: float = 0.016):
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = threshold
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = "OPENIMAGEDENOISE"
        sc.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        sc.cycles.denoising_prefilter = "ACCURATE"
    except Exception:
        pass
    sc.cycles.max_bounces = 4
    sc.cycles.diffuse_bounces = 2
    sc.cycles.glossy_bounces = 2
    sc.cycles.transmission_bounces = 2
    sc.cycles.transparent_max_bounces = 4
    sc.cycles.seed = 20261212

    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.refresh_devices()
        has_gpu = any(d.type == "METAL" for d in prefs.devices)
        for d in prefs.devices:
            d.use = d.type == "METAL"
        sc.cycles.device = "GPU" if has_gpu else "CPU"
    except Exception:
        sc.cycles.device = "CPU"


def _make_terrain_mat_v9(
    name: str,
    col_shadow: tuple[int, int, int],
    col_mid: tuple[int, int, int],
    col_hi: tuple[int, int, int],
    side_col: tuple[int, int, int],
    moss_col: tuple[int, int, int],
    bump_strength: float = 0.20,
    micro_scale: float = 42.0,
) -> bpy.types.Material:
    """3스케일 노이즈 + Voronoi + 경사 암벽 지층 + 접촉 AO + 러프니스 변조 V9 지형 셰이더."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set_input(bsdf, "Specular IOR Level", 0.22)

    geom = nodes.new("ShaderNodeNewGeometry")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(geom.outputs["Normal"], sep.inputs["Vector"])

    slope_ramp = nodes.new("ShaderNodeValToRGB")
    slope_ramp.color_ramp.elements[0].position = 0.60
    slope_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    slope_ramp.color_ramp.elements[1].position = 0.82
    slope_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    links.new(sep.outputs["Z"], slope_ramp.inputs["Fac"])

    tex_coord = nodes.new("ShaderNodeTexCoord")

    macro_noise = nodes.new("ShaderNodeTexNoise")
    macro_noise.inputs["Scale"].default_value = 1.65
    macro_noise.inputs["Detail"].default_value = 4.0
    macro_noise.inputs["Roughness"].default_value = 0.58
    links.new(tex_coord.outputs["Object"], macro_noise.inputs["Vector"])

    mid_noise = nodes.new("ShaderNodeTexNoise")
    mid_noise.inputs["Scale"].default_value = 9.5
    mid_noise.inputs["Detail"].default_value = 7.0
    mid_noise.inputs["Roughness"].default_value = 0.62
    links.new(tex_coord.outputs["Object"], mid_noise.inputs["Vector"])

    micro_noise = nodes.new("ShaderNodeTexNoise")
    micro_noise.inputs["Scale"].default_value = micro_scale
    micro_noise.inputs["Detail"].default_value = 9.0
    micro_noise.inputs["Roughness"].default_value = 0.68
    links.new(tex_coord.outputs["Object"], micro_noise.inputs["Vector"])

    vor = nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "F1"
    vor.inputs["Scale"].default_value = 28.0
    links.new(tex_coord.outputs["Object"], vor.inputs["Vector"])

    mix_fac = nodes.new("ShaderNodeMix")
    mix_fac.data_type = "FLOAT"
    mix_fac.inputs["Factor"].default_value = 0.42
    links.new(macro_noise.outputs["Fac"], mix_fac.inputs["A"])
    links.new(mid_noise.outputs["Fac"], mix_fac.inputs["B"])

    top_ramp = nodes.new("ShaderNodeValToRGB")
    cr = top_ramp.color_ramp
    cr.elements[0].position = 0.25
    cr.elements[0].color = _rgb255(col_shadow)
    e_mid = cr.elements.new(0.52)
    e_mid.color = _rgb255(col_mid)
    cr.elements[-1].position = 0.78
    cr.elements[-1].color = _rgb255(col_hi)
    links.new(mix_fac.outputs["Result"], top_ramp.inputs["Fac"])

    micro_mix = nodes.new("ShaderNodeMix")
    micro_mix.data_type = "RGBA"
    micro_mix.inputs["A"].default_value = _rgb255(col_shadow, 0.88)
    micro_mix.inputs["B"].default_value = _rgb255(col_hi, 1.08)
    links.new(micro_noise.outputs["Fac"], micro_mix.inputs["Factor"])

    top_final = nodes.new("ShaderNodeMix")
    top_final.data_type = "RGBA"
    top_final.inputs["Factor"].default_value = 0.28
    links.new(top_ramp.outputs["Color"], top_final.inputs["A"])
    links.new(micro_mix.outputs["Result"], top_final.inputs["B"])

    wave = nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "Z"
    wave.inputs["Scale"].default_value = 4.2
    wave.inputs["Distortion"].default_value = 3.8
    wave.inputs["Detail"].default_value = 5.0
    links.new(tex_coord.outputs["Object"], wave.inputs["Vector"])

    side_mix = nodes.new("ShaderNodeMix")
    side_mix.data_type = "RGBA"
    side_mix.inputs["A"].default_value = _rgb255(side_col, 0.75)
    side_mix.inputs["B"].default_value = _rgb255(side_col, 1.12)
    links.new(wave.outputs["Fac"], side_mix.inputs["Factor"])

    surf_mix = nodes.new("ShaderNodeMix")
    surf_mix.data_type = "RGBA"
    links.new(slope_ramp.outputs["Color"], surf_mix.inputs["Factor"])
    links.new(side_mix.outputs["Result"], surf_mix.inputs["A"])
    links.new(top_final.outputs["Result"], surf_mix.inputs["B"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 4
    ao.inputs["Distance"].default_value = 0.50
    ao_mix = nodes.new("ShaderNodeMix")
    ao_mix.data_type = "RGBA"
    ao_mix.inputs["A"].default_value = _rgb255(moss_col, 0.72)
    links.new(ao.outputs["AO"], ao_mix.inputs["Factor"])
    links.new(surf_mix.outputs["Result"], ao_mix.inputs["B"])
    links.new(ao_mix.outputs["Result"], bsdf.inputs["Base Color"])

    rough_ramp = nodes.new("ShaderNodeMapRange")
    rough_ramp.inputs["From Min"].default_value = 0.25
    rough_ramp.inputs["From Max"].default_value = 0.78
    rough_ramp.inputs["To Min"].default_value = 0.64
    rough_ramp.inputs["To Max"].default_value = 0.90
    links.new(mid_noise.outputs["Fac"], rough_ramp.inputs["Value"])
    links.new(rough_ramp.outputs["Result"], bsdf.inputs["Roughness"])

    bump_h = nodes.new("ShaderNodeMix")
    bump_h.data_type = "FLOAT"
    bump_h.inputs["Factor"].default_value = 0.35
    links.new(micro_noise.outputs["Fac"], bump_h.inputs["A"])
    links.new(vor.outputs["Distance"], bump_h.inputs["B"])

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.032
    links.new(bump_h.outputs["Result"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _make_stone_mat_v9(
    name: str,
    rgb: tuple[int, int, int],
    rough_range: tuple[float, float] = (0.58, 0.84),
    specular: float = 0.24,
    noise_scale: float = 34.0,
    noise_amp: float = 0.08,
    bump_strength: float = 0.16,
    bevel_r: float = 0.0,
    crack_scale: float = 16.0,
    crack_strength: float = 0.08,
) -> bpy.types.Material:
    """매크로 얼룩 + 마이크로 돌결 + 노이즈 왜곡 미세 균열 + AO 틈새 음영 석재 셰이더."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set_input(bsdf, "Specular IOR Level", specular)

    tex_coord = nodes.new("ShaderNodeTexCoord")

    macro = nodes.new("ShaderNodeTexNoise")
    macro.inputs["Scale"].default_value = 5.5
    macro.inputs["Detail"].default_value = 4.0
    links.new(tex_coord.outputs["Object"], macro.inputs["Vector"])

    micro = nodes.new("ShaderNodeTexNoise")
    micro.inputs["Scale"].default_value = noise_scale
    micro.inputs["Detail"].default_value = 8.0
    micro.inputs["Roughness"].default_value = 0.65
    links.new(tex_coord.outputs["Object"], micro.inputs["Vector"])

    # Voronoi 좌표를 노이즈로 왜곡해 인위적 다각형 세포선을 방지
    warp = nodes.new("ShaderNodeTexNoise")
    warp.inputs["Scale"].default_value = 4.2
    warp.inputs["Detail"].default_value = 3.0
    links.new(tex_coord.outputs["Object"], warp.inputs["Vector"])

    warp_mix = nodes.new("ShaderNodeMix")
    warp_mix.data_type = "VECTOR"
    warp_mix.inputs["Factor"].default_value = 0.26
    links.new(tex_coord.outputs["Object"], warp_mix.inputs["A"])
    links.new(warp.outputs["Color"], warp_mix.inputs["B"])

    vor = nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = crack_scale
    links.new(warp_mix.outputs["Result"], vor.inputs["Vector"])

    crack_ramp = nodes.new("ShaderNodeValToRGB")
    crack_ramp.color_ramp.elements[0].position = 0.0
    crack_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    crack_ramp.color_ramp.elements[1].position = 0.045
    crack_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    links.new(vor.outputs["Distance"], crack_ramp.inputs["Fac"])

    mix_grain = nodes.new("ShaderNodeMix")
    mix_grain.data_type = "FLOAT"
    mix_grain.inputs["Factor"].default_value = 0.55
    links.new(macro.outputs["Fac"], mix_grain.inputs["A"])
    links.new(micro.outputs["Fac"], mix_grain.inputs["B"])

    col_mix = nodes.new("ShaderNodeMix")
    col_mix.data_type = "RGBA"
    col_mix.inputs["A"].default_value = _rgb255(rgb, 1.0 - noise_amp)
    col_mix.inputs["B"].default_value = _rgb255(rgb, 1.0 + noise_amp * 0.75)
    links.new(mix_grain.outputs["Result"], col_mix.inputs["Factor"])

    crack_mix = nodes.new("ShaderNodeMix")
    crack_mix.data_type = "RGBA"
    crack_mix.inputs["A"].default_value = _rgb255(rgb, 1.0 - crack_strength)
    links.new(crack_ramp.outputs["Color"], crack_mix.inputs["Factor"])
    links.new(col_mix.outputs["Result"], crack_mix.inputs["B"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 4
    ao.inputs["Distance"].default_value = 0.22
    ao_mix = nodes.new("ShaderNodeMix")
    ao_mix.data_type = "RGBA"
    ao_mix.inputs["A"].default_value = _rgb255(rgb, 0.65)
    links.new(ao.outputs["AO"], ao_mix.inputs["Factor"])
    links.new(crack_mix.outputs["Result"], ao_mix.inputs["B"])

    geom = nodes.new("ShaderNodeNewGeometry")
    pt_ramp = nodes.new("ShaderNodeValToRGB")
    pt_ramp.color_ramp.elements[0].position = 0.53
    pt_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    pt_ramp.color_ramp.elements[1].position = 0.66
    pt_ramp.color_ramp.elements[1].color = (0.24, 0.24, 0.24, 1.0)
    links.new(geom.outputs["Pointiness"], pt_ramp.inputs["Fac"])

    wear_mix = nodes.new("ShaderNodeMix")
    wear_mix.data_type = "RGBA"
    wear_mix.inputs["B"].default_value = _rgb255(rgb, 1.12)
    links.new(pt_ramp.outputs["Color"], wear_mix.inputs["Factor"])
    links.new(ao_mix.outputs["Result"], wear_mix.inputs["A"])
    links.new(wear_mix.outputs["Result"], bsdf.inputs["Base Color"])

    rough_map = nodes.new("ShaderNodeMapRange")
    rough_map.inputs["From Min"].default_value = 0.25
    rough_map.inputs["From Max"].default_value = 0.78
    rough_map.inputs["To Min"].default_value = rough_range[0]
    rough_map.inputs["To Max"].default_value = rough_range[1]
    links.new(micro.outputs["Fac"], rough_map.inputs["Value"])
    links.new(rough_map.outputs["Result"], bsdf.inputs["Roughness"])

    bump_h = nodes.new("ShaderNodeMix")
    bump_h.data_type = "FLOAT"
    bump_h.inputs["Factor"].default_value = 0.18
    links.new(micro.outputs["Fac"], bump_h.inputs["A"])
    links.new(crack_ramp.outputs["Color"], bump_h.inputs["B"])

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.02
    links.new(bump_h.outputs["Result"], bump.inputs["Height"])
    if bevel_r > 0.0:
        bevel = nodes.new("ShaderNodeBevel")
        bevel.samples = 2
        bevel.inputs["Radius"].default_value = bevel_r
        links.new(bevel.outputs["Normal"], bump.inputs["Normal"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _make_foliage_mat_v9(name: str, rgb: tuple[int, int, int], subsurface: float = 0.10, bump_s: float = 0.24) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set_input(bsdf, "Specular IOR Level", 0.16)
    _set_input(bsdf, "Subsurface Weight", subsurface)

    tex_coord = nodes.new("ShaderNodeTexCoord")
    n_macro = nodes.new("ShaderNodeTexNoise")
    n_macro.inputs["Scale"].default_value = 8.0
    n_macro.inputs["Detail"].default_value = 4.0
    links.new(tex_coord.outputs["Object"], n_macro.inputs["Vector"])

    n_leaf = nodes.new("ShaderNodeTexNoise")
    n_leaf.inputs["Scale"].default_value = 38.0
    n_leaf.inputs["Detail"].default_value = 7.0
    links.new(tex_coord.outputs["Object"], n_leaf.inputs["Vector"])

    col_mix = nodes.new("ShaderNodeMix")
    col_mix.data_type = "RGBA"
    col_mix.inputs["A"].default_value = _rgb255(rgb, 0.84)
    col_mix.inputs["B"].default_value = _rgb255(rgb, 1.14)
    links.new(n_leaf.outputs["Fac"], col_mix.inputs["Factor"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 4
    ao.inputs["Distance"].default_value = 0.35
    ao_mix = nodes.new("ShaderNodeMix")
    ao_mix.data_type = "RGBA"
    ao_mix.inputs["A"].default_value = _rgb255(rgb, 0.56)
    links.new(ao.outputs["AO"], ao_mix.inputs["Factor"])
    links.new(col_mix.outputs["Result"], ao_mix.inputs["B"])
    links.new(ao_mix.outputs["Result"], bsdf.inputs["Base Color"])

    rough_map = nodes.new("ShaderNodeMapRange")
    rough_map.inputs["From Min"].default_value = 0.25
    rough_map.inputs["From Max"].default_value = 0.75
    rough_map.inputs["To Min"].default_value = 0.56
    rough_map.inputs["To Max"].default_value = 0.84
    links.new(n_macro.outputs["Fac"], rough_map.inputs["Value"])
    links.new(rough_map.outputs["Result"], bsdf.inputs["Roughness"])

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_s
    bump.inputs["Distance"].default_value = 0.028
    links.new(n_leaf.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _make_bark_mat_v9(name: str, rgb: tuple[int, int, int]) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set_input(bsdf, "Roughness", 0.88)
    _set_input(bsdf, "Specular IOR Level", 0.12)

    tex_coord = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.0, 1.0, 0.24)
    links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])

    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 26.0
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.7
    links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    col_mix = nodes.new("ShaderNodeMix")
    col_mix.data_type = "RGBA"
    col_mix.inputs["A"].default_value = _rgb255(rgb, 0.68)
    col_mix.inputs["B"].default_value = _rgb255(rgb, 1.14)
    links.new(noise.outputs["Fac"], col_mix.inputs["Factor"])
    links.new(col_mix.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.32
    bump.inputs["Distance"].default_value = 0.032
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _make_water_mat_v9(
    name: str,
    rgb_deep: tuple[int, int, int],
    rgb_foam: tuple[int, int, int],
    roughness: float = 0.12,
    emit_rgb: tuple[int, int, int] | None = None,
    emit_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set_input(bsdf, "Roughness", roughness)
    _set_input(bsdf, "Specular IOR Level", 0.72)
    if emit_rgb is not None and emit_strength > 0.0:
        _set_input(bsdf, "Emission Color", _rgb255(emit_rgb))
        _set_input(bsdf, "Emission Strength", emit_strength)

    tex_coord = nodes.new("ShaderNodeTexCoord")
    ripple = nodes.new("ShaderNodeTexNoise")
    ripple.inputs["Scale"].default_value = 18.0
    ripple.inputs["Detail"].default_value = 6.0
    ripple.inputs["Distortion"].default_value = 1.4
    links.new(tex_coord.outputs["Object"], ripple.inputs["Vector"])

    wave = nodes.new("ShaderNodeTexWave")
    wave.wave_type = "RINGS"
    wave.inputs["Scale"].default_value = 5.5
    wave.inputs["Distortion"].default_value = 5.0
    wave.inputs["Detail"].default_value = 4.0
    links.new(tex_coord.outputs["Object"], wave.inputs["Vector"])

    foam_ramp = nodes.new("ShaderNodeValToRGB")
    foam_ramp.color_ramp.elements[0].position = 0.66
    foam_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    foam_ramp.color_ramp.elements[1].position = 0.85
    foam_ramp.color_ramp.elements[1].color = (0.58, 0.58, 0.58, 1.0)
    links.new(ripple.outputs["Fac"], foam_ramp.inputs["Fac"])

    col_mix = nodes.new("ShaderNodeMix")
    col_mix.data_type = "RGBA"
    col_mix.inputs["A"].default_value = _rgb255(rgb_deep)
    col_mix.inputs["B"].default_value = _rgb255(rgb_foam)
    links.new(foam_ramp.outputs["Color"], col_mix.inputs["Factor"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 4
    ao.inputs["Distance"].default_value = 0.42
    ao_mix = nodes.new("ShaderNodeMix")
    ao_mix.data_type = "RGBA"
    ao_mix.inputs["A"].default_value = _rgb255(rgb_deep, 0.50)
    links.new(ao.outputs["AO"], ao_mix.inputs["Factor"])
    links.new(col_mix.outputs["Result"], ao_mix.inputs["B"])
    links.new(ao_mix.outputs["Result"], bsdf.inputs["Base Color"])

    bump_h = nodes.new("ShaderNodeMix")
    bump_h.data_type = "FLOAT"
    bump_h.inputs["Factor"].default_value = 0.45
    links.new(ripple.outputs["Fac"], bump_h.inputs["A"])
    links.new(wave.outputs["Fac"], bump_h.inputs["B"])

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.14
    bump.inputs["Distance"].default_value = 0.02
    links.new(bump_h.outputs["Result"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _make_pbr_mat(
    name: str,
    rgb: tuple[int, int, int],
    roughness: float = 0.72,
    specular: float = 0.24,
    noise_scale: float = 28.0,
    noise_amp: float = 0.08,
    bevel_r: float = 0.0,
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
    if emit_rgb is not None and alpha >= 0.999 and emit_strength >= 1.0:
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

    tex_coord = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.62
    links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 4
    ao.inputs["Distance"].default_value = 0.34
    mix_noise = nodes.new("ShaderNodeMix")
    mix_noise.data_type = "RGBA"
    mix_noise.inputs["A"].default_value = _rgb255(rgb, 1.0 - noise_amp - 0.06)
    mix_noise.inputs["B"].default_value = _rgb255(rgb, 1.0 + noise_amp)
    links.new(noise.outputs["Fac"], mix_noise.inputs["Factor"])

    mix_ao = nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.inputs["A"].default_value = _rgb255(rgb, 0.58)
    links.new(ao.outputs["AO"], mix_ao.inputs["Factor"])
    links.new(mix_noise.outputs["Result"], mix_ao.inputs["B"])
    links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.12
    bump.inputs["Distance"].default_value = 0.02
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    if bevel_r > 0.0:
        bevel = nodes.new("ShaderNodeBevel")
        bevel.samples = 2
        bevel.inputs["Radius"].default_value = bevel_r
        links.new(bevel.outputs["Normal"], bump.inputs["Normal"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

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


def build_meadow_materials_v9(theme: str) -> dict[str, bpy.types.Material]:
    if theme == "day":
        return {
            "terrain": _make_terrain_mat_v9("V9_지형_낮", (98, 150, 62), (140, 188, 84), (178, 212, 108), (116, 92, 72), (62, 102, 54), bump_strength=0.22),
            "road": _make_stone_mat_v9("V9_판석1_낮", (242, 236, 224), rough_range=(0.56, 0.80), noise_scale=36.0, noise_amp=0.07, bump_strength=0.16, crack_strength=0.07),
            "road_alt": _make_stone_mat_v9("V9_판석2_낮", (228, 222, 208), rough_range=(0.60, 0.84), noise_scale=40.0, noise_amp=0.08, bump_strength=0.18, crack_strength=0.08),
            "road_warm": _make_stone_mat_v9("V9_판석3_낮", (246, 238, 224), rough_range=(0.54, 0.78), noise_scale=34.0, noise_amp=0.07, bump_strength=0.15, crack_strength=0.06),
            "curb": _make_stone_mat_v9("V9_연석1_낮", (202, 204, 196), rough_range=(0.54, 0.78), noise_scale=30.0, noise_amp=0.09, bump_strength=0.18, crack_strength=0.08),
            "curb_alt": _make_stone_mat_v9("V9_연석2_낮", (184, 188, 180), rough_range=(0.56, 0.80), noise_scale=32.0, noise_amp=0.09, bump_strength=0.18, crack_strength=0.08),
            "joint": _make_stone_mat_v9("V9_줄눈_낮", (152, 146, 134), rough_range=(0.78, 0.94), specular=0.10, noise_scale=48.0, noise_amp=0.10, bump_strength=0.20, crack_strength=0.08),
            "gate_stone": _make_stone_mat_v9("V9_성문돌_낮", (202, 210, 214), rough_range=(0.56, 0.80), noise_scale=28.0, noise_amp=0.08, bump_strength=0.18, bevel_r=0.014, crack_strength=0.07),
            "gate_trim": _make_stone_mat_v9("V9_성문기단_낮", (86, 100, 110), rough_range=(0.62, 0.84), noise_scale=32.0, noise_amp=0.09, bump_strength=0.18, bevel_r=0.012, crack_strength=0.07),
            "teal": _make_pbr_mat("V9_청록룬_낮", (62, 212, 196), roughness=0.35, emit_rgb=(74, 224, 208), emit_strength=1.8),
            "portal_core": _make_pbr_mat("V9_포털_낮", (112, 246, 236), roughness=0.25, emit_rgb=(124, 248, 238), emit_strength=2.4, alpha=0.78),
            "amber": _make_pbr_mat("V9_앰버_낮", (245, 178, 56), roughness=0.38, emit_rgb=(248, 184, 64), emit_strength=1.45),
            "lantern": _make_pbr_mat("V9_등불_낮", (255, 196, 86), emit_rgb=(255, 196, 86), emit_strength=2.8),
            "foliage_lo": _make_foliage_mat_v9("V9_수관저_낮", (56, 124, 62)),
            "foliage_mid": _make_foliage_mat_v9("V9_수관중_낮", (86, 158, 78)),
            "foliage_hi": _make_foliage_mat_v9("V9_수관고_낮", (126, 190, 92)),
            "grass_lo": _make_foliage_mat_v9("V9_잔디저_낮", (88, 146, 58), subsurface=0.24, bump_s=0.14),
            "grass_mid": _make_foliage_mat_v9("V9_잔디중_낮", (122, 176, 74), subsurface=0.24, bump_s=0.14),
            "grass_hi": _make_foliage_mat_v9("V9_잔디고_낮", (156, 200, 94), subsurface=0.24, bump_s=0.14),
            "trunk": _make_bark_mat_v9("V9_나무줄기_낮", (96, 68, 46)),
            "rock": _make_stone_mat_v9("V9_바위_낮", (134, 142, 144), rough_range=(0.64, 0.88), noise_scale=24.0, noise_amp=0.13, bump_strength=0.26, crack_scale=12.0, crack_strength=0.11),
            "water": _make_water_mat_v9("V9_물_낮", (42, 166, 170), (190, 244, 244), roughness=0.11, emit_rgb=(38, 160, 164), emit_strength=0.18),
            "water_foam": _make_pbr_mat("V9_물거품_낮", (222, 250, 248), roughness=0.42, noise_scale=36.0, noise_amp=0.10, emit_rgb=(208, 248, 246), emit_strength=0.38),
            "slate": _make_stone_mat_v9("V9_석비_낮", (86, 100, 110), rough_range=(0.60, 0.84), noise_scale=28.0, noise_amp=0.09, bump_strength=0.20, crack_strength=0.08),
            "pad_socket": _make_stone_mat_v9("V9_패드홈_낮", (166, 162, 134), rough_range=(0.74, 0.90), noise_scale=38.0, noise_amp=0.10, bump_strength=0.18, crack_strength=0.07),
            "flower_white": _make_pbr_mat("V9_흰꽃", (250, 248, 238), roughness=0.58, emit_rgb=(244, 240, 228), emit_strength=0.16),
            "flower_gold": _make_pbr_mat("V9_노란꽃", (250, 206, 78), roughness=0.58, emit_rgb=(248, 204, 78), emit_strength=0.22),
            "pad_base": _make_stone_mat_v9("V9_패드기단_낮", (72, 82, 92), rough_range=(0.62, 0.82), noise_scale=34.0, bump_strength=0.16, crack_strength=0.06),
            "pad_rim": _make_stone_mat_v9("V9_패드림_낮", (168, 156, 136), rough_range=(0.52, 0.74), noise_scale=32.0, noise_amp=0.10, bump_strength=0.18, crack_strength=0.06),
            "pad_face": _make_stone_mat_v9("V9_패드면_낮", (226, 228, 224), rough_range=(0.50, 0.72), noise_scale=38.0, noise_amp=0.08, bump_strength=0.14, crack_strength=0.05),
            "pad_cross": _make_pbr_mat("V9_패드십자_낮", (102, 114, 128), roughness=0.62),
            "active_rim": _make_pbr_mat("V9_패드활성림_낮", (236, 174, 58), roughness=0.42, emit_rgb=(236, 174, 58), emit_strength=0.58),
            "active_face": _make_pbr_mat("V9_패드활성면_낮", (254, 246, 224), roughness=0.42, emit_rgb=(252, 242, 214), emit_strength=0.95),
            "active_cross": _make_pbr_mat("V9_패드활성십자_낮", (242, 166, 44), emit_rgb=(246, 174, 48), emit_strength=1.50),
        }
    return {
        "terrain": _make_terrain_mat_v9("V9_지형_밤", (26, 44, 54), (42, 68, 78), (60, 92, 98), (28, 36, 48), (18, 28, 38), bump_strength=0.22),
        "road": _make_stone_mat_v9("V9_판석1_밤", (134, 146, 162), rough_range=(0.56, 0.80), noise_scale=36.0, noise_amp=0.10, bump_strength=0.18, crack_strength=0.07),
        "road_alt": _make_stone_mat_v9("V9_판석2_밤", (120, 132, 148), rough_range=(0.60, 0.84), noise_scale=40.0, noise_amp=0.10, bump_strength=0.20, crack_strength=0.08),
        "road_warm": _make_stone_mat_v9("V9_판석3_밤", (142, 152, 166), rough_range=(0.56, 0.78), noise_scale=34.0, noise_amp=0.09, bump_strength=0.17, crack_strength=0.06),
        "curb": _make_stone_mat_v9("V9_연석1_밤", (156, 170, 186), rough_range=(0.54, 0.78), noise_scale=30.0, noise_amp=0.10, bump_strength=0.20, crack_strength=0.08),
        "curb_alt": _make_stone_mat_v9("V9_연석2_밤", (142, 156, 172), rough_range=(0.56, 0.80), noise_scale=32.0, noise_amp=0.10, bump_strength=0.20, crack_strength=0.08),
        "joint": _make_stone_mat_v9("V9_줄눈_밤", (74, 86, 102), rough_range=(0.78, 0.94), specular=0.10, noise_scale=48.0, noise_amp=0.10, bump_strength=0.20, crack_strength=0.08),
        "gate_stone": _make_stone_mat_v9("V9_성문돌_밤", (122, 140, 160), rough_range=(0.56, 0.80), noise_scale=28.0, noise_amp=0.10, bump_strength=0.20, bevel_r=0.014, crack_strength=0.07),
        "gate_trim": _make_stone_mat_v9("V9_성문기단_밤", (52, 66, 82), rough_range=(0.62, 0.84), noise_scale=32.0, noise_amp=0.09, bump_strength=0.20, bevel_r=0.012, crack_strength=0.07),
        "teal": _make_pbr_mat("V9_청록룬_밤", (64, 224, 210), emit_rgb=(74, 232, 218), emit_strength=2.6),
        "portal_core": _make_pbr_mat("V9_포털_밤", (110, 246, 236), emit_rgb=(118, 248, 238), emit_strength=3.2, alpha=0.82),
        "amber": _make_pbr_mat("V9_앰버_밤", (252, 184, 62), emit_rgb=(252, 188, 68), emit_strength=2.4),
        "lantern": _make_pbr_mat("V9_등불_밤", (255, 206, 98), emit_rgb=(255, 208, 102), emit_strength=6.8),
        "foliage_lo": _make_foliage_mat_v9("V9_수관저_밤", (26, 62, 68)),
        "foliage_mid": _make_foliage_mat_v9("V9_수관중_밤", (36, 80, 84)),
        "foliage_hi": _make_foliage_mat_v9("V9_수관고_밤", (50, 102, 100)),
        "grass_lo": _make_foliage_mat_v9("V9_잔디저_밤", (24, 48, 56), subsurface=0.20, bump_s=0.14),
        "grass_mid": _make_foliage_mat_v9("V9_잔디중_밤", (36, 68, 76), subsurface=0.20, bump_s=0.14),
        "grass_hi": _make_foliage_mat_v9("V9_잔디고_밤", (50, 86, 92), subsurface=0.20, bump_s=0.14),
        "trunk": _make_bark_mat_v9("V9_나무줄기_밤", (54, 44, 40)),
        "rock": _make_stone_mat_v9("V9_바위_밤", (78, 92, 108), rough_range=(0.64, 0.88), noise_scale=24.0, noise_amp=0.13, bump_strength=0.26, crack_scale=12.0, crack_strength=0.10),
        "water": _make_water_mat_v9("V9_물_밤", (38, 152, 156), (144, 232, 234), roughness=0.11, emit_rgb=(42, 178, 176), emit_strength=0.65),
        "water_foam": _make_pbr_mat("V9_물거품_밤", (166, 244, 240), roughness=0.45, emit_rgb=(156, 242, 238), emit_strength=0.95),
        "slate": _make_stone_mat_v9("V9_석비_밤", (54, 68, 84), rough_range=(0.60, 0.84), noise_scale=28.0, noise_amp=0.09, bump_strength=0.20, crack_strength=0.08),
        "pad_socket": _make_stone_mat_v9("V9_패드홈_밤", (56, 74, 86), rough_range=(0.74, 0.90), noise_scale=38.0, noise_amp=0.10, bump_strength=0.18, crack_strength=0.07),
        "flower_white": _make_pbr_mat("V9_흰꽃_밤", (184, 202, 214), roughness=0.62),
        "flower_gold": _make_pbr_mat("V9_노란꽃_밤", (226, 188, 98), roughness=0.62, emit_rgb=(226, 188, 98), emit_strength=0.45),
        "pad_base": _make_stone_mat_v9("V9_패드기단_밤", (32, 42, 54), rough_range=(0.62, 0.82), noise_scale=34.0, bump_strength=0.16, crack_strength=0.06),
        "pad_rim": _make_pbr_mat("V9_패드림_밤", (84, 174, 166), roughness=0.52, noise_scale=32.0, noise_amp=0.10, emit_rgb=(74, 164, 158), emit_strength=0.35),
        "pad_face": _make_stone_mat_v9("V9_패드면_밤", (66, 80, 98), rough_range=(0.54, 0.74), noise_scale=38.0, noise_amp=0.09, bump_strength=0.16, crack_strength=0.05),
        "pad_cross": _make_pbr_mat("V9_패드십자_밤", (112, 134, 156), roughness=0.62),
        "active_rim": _make_pbr_mat("V9_패드활성림_밤", (246, 186, 66), emit_rgb=(246, 188, 70), emit_strength=0.95),
        "active_face": _make_pbr_mat("V9_패드활성면_밤", (250, 246, 234), emit_rgb=(248, 242, 224), emit_strength=1.05),
        "active_cross": _make_pbr_mat("V9_패드활성십자_밤", (250, 182, 54), emit_rgb=(250, 184, 56), emit_strength=1.75),
    }


def build_biome_materials_v9(biome: str, theme: str) -> dict[str, bpy.types.Material]:
    mats = build_meadow_materials_v9(theme)
    if biome == "meadow":
        return mats

    if biome == "river":
        if theme == "day":
            mats["terrain"] = _make_terrain_mat_v9("V9_수로지형_낮", (68, 132, 92), (102, 166, 118), (142, 196, 138), (74, 88, 86), (46, 94, 76), bump_strength=0.22)
            mats["road"] = _make_stone_mat_v9("V9_수로판석1_낮", (234, 240, 236), rough_range=(0.56, 0.80), noise_scale=36.0, noise_amp=0.07, bump_strength=0.16, crack_strength=0.07)
            mats["road_alt"] = _make_stone_mat_v9("V9_수로판석2_낮", (220, 228, 224), rough_range=(0.60, 0.84), noise_scale=40.0, noise_amp=0.08, bump_strength=0.18, crack_strength=0.08)
            mats["road_warm"] = _make_stone_mat_v9("V9_수로판석3_낮", (240, 244, 240), rough_range=(0.54, 0.78), noise_scale=34.0, noise_amp=0.07, bump_strength=0.15, crack_strength=0.06)
            mats["curb"] = _make_stone_mat_v9("V9_수로연석1_낮", (174, 190, 186), rough_range=(0.54, 0.78), noise_scale=30.0, noise_amp=0.09, bump_strength=0.18, crack_strength=0.08)
            mats["curb_alt"] = _make_stone_mat_v9("V9_수로연석2_낮", (158, 174, 170), rough_range=(0.56, 0.80), noise_scale=32.0, noise_amp=0.09, bump_strength=0.18, crack_strength=0.08)
            mats["foliage_lo"] = _make_foliage_mat_v9("V9_버드저_낮", (38, 112, 84))
            mats["foliage_mid"] = _make_foliage_mat_v9("V9_버드중_낮", (66, 146, 108))
            mats["foliage_hi"] = _make_foliage_mat_v9("V9_버드고_낮", (102, 178, 128))
            mats["grass_lo"] = _make_foliage_mat_v9("V9_습지풀저_낮", (62, 126, 86), subsurface=0.24, bump_s=0.14)
            mats["grass_mid"] = _make_foliage_mat_v9("V9_습지풀중_낮", (90, 154, 106), subsurface=0.24, bump_s=0.14)
            mats["grass_hi"] = _make_foliage_mat_v9("V9_습지풀고_낮", (126, 182, 124), subsurface=0.24, bump_s=0.14)
            mats["water"] = _make_water_mat_v9("V9_운하물_낮", (28, 152, 162), (176, 240, 242), roughness=0.10, emit_rgb=(30, 148, 156), emit_strength=0.24)
            mats["rock"] = _make_stone_mat_v9("V9_수변암_낮", (108, 122, 124), rough_range=(0.64, 0.88), noise_scale=24.0, noise_amp=0.13, bump_strength=0.26, crack_scale=12.0, crack_strength=0.11)
            mats["flower_white"] = _make_pbr_mat("V9_연꽃_낮", (250, 212, 224), roughness=0.56, emit_rgb=(246, 206, 220), emit_strength=0.25)
            mats["pad_socket"] = _make_stone_mat_v9("V9_수로홈_낮", (128, 152, 140), rough_range=(0.74, 0.90), noise_scale=38.0, bump_strength=0.18, crack_strength=0.07)
            mats["pad_rim"] = _make_stone_mat_v9("V9_수로패드림_낮", (88, 164, 158), rough_range=(0.52, 0.74), noise_scale=32.0, noise_amp=0.10, bump_strength=0.18, crack_strength=0.06)
            mats["pad_face"] = _make_stone_mat_v9("V9_수로패드면_낮", (218, 228, 228), rough_range=(0.50, 0.72), noise_scale=38.0, noise_amp=0.08, bump_strength=0.14, crack_strength=0.05)
        else:
            mats["terrain"] = _make_terrain_mat_v9("V9_수로지형_밤", (18, 38, 48), (30, 58, 68), (46, 80, 88), (22, 30, 42), (14, 34, 40), bump_strength=0.22)
            mats["foliage_lo"] = _make_foliage_mat_v9("V9_버드저_밤", (20, 56, 62))
            mats["foliage_mid"] = _make_foliage_mat_v9("V9_버드중_밤", (28, 74, 80))
            mats["foliage_hi"] = _make_foliage_mat_v9("V9_버드고_밤", (40, 96, 98))
            mats["grass_lo"] = _make_foliage_mat_v9("V9_습지풀저_밤", (18, 42, 50), subsurface=0.20, bump_s=0.14)
            mats["grass_mid"] = _make_foliage_mat_v9("V9_습지풀중_밤", (28, 60, 68), subsurface=0.20, bump_s=0.14)
            mats["grass_hi"] = _make_foliage_mat_v9("V9_습지풀고_밤", (42, 80, 86), subsurface=0.20, bump_s=0.14)
            mats["pad_rim"] = _make_pbr_mat("V9_수로패드림_밤", (66, 172, 168), roughness=0.52, noise_scale=32.0, noise_amp=0.10, emit_rgb=(58, 162, 158), emit_strength=0.40)
        return mats

    if biome == "ochre":
        if theme == "day":
            mats["terrain"] = _make_terrain_mat_v9("V9_황토지형_낮", (178, 124, 70), (206, 154, 92), (228, 182, 118), (140, 70, 42), (108, 60, 38), bump_strength=0.24, micro_scale=46.0)
            mats["road"] = _make_stone_mat_v9("V9_황토판석1_낮", (242, 228, 206), rough_range=(0.58, 0.82), noise_scale=36.0, noise_amp=0.07, bump_strength=0.17, crack_strength=0.07)
            mats["road_alt"] = _make_stone_mat_v9("V9_황토판석2_낮", (226, 212, 188), rough_range=(0.62, 0.84), noise_scale=40.0, noise_amp=0.08, bump_strength=0.19, crack_strength=0.08)
            mats["road_warm"] = _make_stone_mat_v9("V9_황토판석3_낮", (246, 232, 208), rough_range=(0.56, 0.80), noise_scale=34.0, noise_amp=0.07, bump_strength=0.16, crack_strength=0.06)
            mats["curb"] = _make_stone_mat_v9("V9_황토연석1_낮", (204, 168, 128), rough_range=(0.56, 0.80), noise_scale=30.0, noise_amp=0.09, bump_strength=0.20, crack_strength=0.08)
            mats["curb_alt"] = _make_stone_mat_v9("V9_황토연석2_낮", (186, 150, 112), rough_range=(0.58, 0.82), noise_scale=32.0, noise_amp=0.09, bump_strength=0.20, crack_strength=0.08)
            mats["joint"] = _make_stone_mat_v9("V9_황토줄눈_낮", (152, 126, 98), rough_range=(0.78, 0.94), specular=0.10, noise_scale=48.0, noise_amp=0.10, bump_strength=0.20, crack_strength=0.08)
            mats["foliage_lo"] = _make_foliage_mat_v9("V9_아카저_낮", (102, 124, 54))
            mats["foliage_mid"] = _make_foliage_mat_v9("V9_아카중_낮", (132, 150, 70))
            mats["foliage_hi"] = _make_foliage_mat_v9("V9_아카고_낮", (162, 174, 84))
            mats["grass_lo"] = _make_foliage_mat_v9("V9_건조풀저_낮", (136, 128, 62), subsurface=0.18, bump_s=0.16)
            mats["grass_mid"] = _make_foliage_mat_v9("V9_건조풀중_낮", (166, 148, 76), subsurface=0.18, bump_s=0.16)
            mats["grass_hi"] = _make_foliage_mat_v9("V9_건조풀고_낮", (192, 166, 92), subsurface=0.18, bump_s=0.16)
            mats["trunk"] = _make_bark_mat_v9("V9_아카줄기_낮", (90, 58, 40))
            mats["rock"] = _make_stone_mat_v9("V9_사암_낮", (172, 94, 58), rough_range=(0.66, 0.88), noise_scale=22.0, noise_amp=0.14, bump_strength=0.28, crack_scale=11.0, crack_strength=0.12)
            mats["slate"] = _make_stone_mat_v9("V9_선돌사암_낮", (152, 92, 62), rough_range=(0.62, 0.86), noise_scale=26.0, noise_amp=0.10, bump_strength=0.22, crack_strength=0.09)
            mats["gate_trim"] = _make_stone_mat_v9("V9_황토기단_낮", (122, 80, 54), rough_range=(0.62, 0.84), noise_scale=30.0, bump_strength=0.20, bevel_r=0.012, crack_strength=0.07)
            mats["portal_core"] = _make_pbr_mat("V9_황토룬_낮", (248, 186, 66), emit_rgb=(250, 190, 72), emit_strength=2.2)
            mats["pad_socket"] = _make_stone_mat_v9("V9_황토홈_낮", (178, 136, 90), rough_range=(0.74, 0.90), noise_scale=38.0, bump_strength=0.18, crack_strength=0.07)
            mats["pad_rim"] = _make_stone_mat_v9("V9_황토패드림_낮", (190, 142, 76), rough_range=(0.54, 0.76), noise_scale=32.0, noise_amp=0.10, bump_strength=0.18, crack_strength=0.06)
            mats["pad_face"] = _make_stone_mat_v9("V9_황토패드면_낮", (232, 220, 198), rough_range=(0.50, 0.72), noise_scale=38.0, noise_amp=0.08, bump_strength=0.14, crack_strength=0.05)
        else:
            mats["terrain"] = _make_terrain_mat_v9("V9_황토지형_밤", (46, 32, 28), (64, 46, 38), (84, 60, 48), (36, 24, 22), (24, 18, 16), bump_strength=0.24)
            mats["road"] = _make_stone_mat_v9("V9_황토판석1_밤", (142, 132, 122), rough_range=(0.58, 0.82), noise_scale=36.0, noise_amp=0.10, bump_strength=0.18, crack_strength=0.07)
            mats["road_alt"] = _make_stone_mat_v9("V9_황토판석2_밤", (128, 118, 108), rough_range=(0.62, 0.84), noise_scale=40.0, noise_amp=0.10, bump_strength=0.20, crack_strength=0.08)
            mats["road_warm"] = _make_stone_mat_v9("V9_황토판석3_밤", (150, 138, 126), rough_range=(0.56, 0.80), noise_scale=34.0, noise_amp=0.09, bump_strength=0.17, crack_strength=0.06)
            mats["curb"] = _make_stone_mat_v9("V9_황토연석1_밤", (164, 140, 116), rough_range=(0.56, 0.80), noise_scale=30.0, bump_strength=0.20, crack_strength=0.08)
            mats["curb_alt"] = _make_stone_mat_v9("V9_황토연석2_밤", (148, 124, 102), rough_range=(0.58, 0.82), noise_scale=32.0, bump_strength=0.20, crack_strength=0.08)
            mats["foliage_lo"] = _make_foliage_mat_v9("V9_아카저_밤", (40, 48, 30))
            mats["foliage_mid"] = _make_foliage_mat_v9("V9_아카중_밤", (54, 62, 40))
            mats["foliage_hi"] = _make_foliage_mat_v9("V9_아카고_밤", (68, 76, 48))
            mats["grass_lo"] = _make_foliage_mat_v9("V9_건조풀저_밤", (44, 38, 28), subsurface=0.16, bump_s=0.14)
            mats["grass_mid"] = _make_foliage_mat_v9("V9_건조풀중_밤", (58, 48, 34), subsurface=0.16, bump_s=0.14)
            mats["grass_hi"] = _make_foliage_mat_v9("V9_건조풀고_밤", (74, 60, 42), subsurface=0.16, bump_s=0.14)
            mats["rock"] = _make_stone_mat_v9("V9_사암_밤", (92, 56, 44), rough_range=(0.66, 0.88), noise_scale=22.0, noise_amp=0.13, bump_strength=0.26, crack_scale=11.0, crack_strength=0.10)
            mats["slate"] = _make_stone_mat_v9("V9_선돌사암_밤", (84, 54, 44), rough_range=(0.62, 0.86), noise_scale=26.0, bump_strength=0.22, crack_strength=0.08)
            mats["portal_core"] = _make_pbr_mat("V9_황토룬_밤", (252, 192, 74), emit_rgb=(254, 196, 80), emit_strength=2.8)
            mats["pad_rim"] = _make_pbr_mat("V9_황토패드림_밤", (184, 136, 72), roughness=0.52, noise_scale=32.0, emit_rgb=(176, 126, 64), emit_strength=0.35)
        return mats

    # snow (6학년 설원 성채)
    if theme == "day":
        mats["terrain"] = _make_terrain_mat_v9("V9_설원지형_낮", (178, 198, 218), (208, 224, 238), (238, 244, 250), (98, 116, 140), (76, 98, 126), bump_strength=0.16, micro_scale=36.0)
        mats["road"] = _make_stone_mat_v9("V9_설원판석1_낮", (234, 240, 248), rough_range=(0.54, 0.78), noise_scale=36.0, noise_amp=0.07, bump_strength=0.16, crack_strength=0.07)
        mats["road_alt"] = _make_stone_mat_v9("V9_설원판석2_낮", (220, 228, 238), rough_range=(0.58, 0.80), noise_scale=40.0, noise_amp=0.08, bump_strength=0.18, crack_strength=0.08)
        mats["road_warm"] = _make_stone_mat_v9("V9_설원판석3_낮", (240, 245, 252), rough_range=(0.52, 0.76), noise_scale=34.0, noise_amp=0.06, bump_strength=0.15, crack_strength=0.06)
        mats["curb"] = _make_stone_mat_v9("V9_설원연석1_낮", (162, 178, 198), rough_range=(0.52, 0.76), noise_scale=30.0, noise_amp=0.09, bump_strength=0.18, crack_strength=0.08)
        mats["curb_alt"] = _make_stone_mat_v9("V9_설원연석2_낮", (146, 162, 182), rough_range=(0.54, 0.78), noise_scale=32.0, noise_amp=0.09, bump_strength=0.18, crack_strength=0.08)
        mats["joint"] = _make_stone_mat_v9("V9_설원줄눈_낮", (134, 148, 168), rough_range=(0.76, 0.92), specular=0.10, noise_scale=48.0, noise_amp=0.10, bump_strength=0.20, crack_strength=0.08)
        mats["foliage_lo"] = _make_foliage_mat_v9("V9_설송저_낮", (38, 82, 90))
        mats["foliage_mid"] = _make_foliage_mat_v9("V9_설송중_낮", (52, 102, 110))
        mats["foliage_hi"] = _make_foliage_mat_v9("V9_설송고_낮", (68, 122, 128))
        mats["grass_lo"] = _make_foliage_mat_v9("V9_서리풀저_낮", (132, 158, 178), subsurface=0.18, bump_s=0.14)
        mats["grass_mid"] = _make_foliage_mat_v9("V9_서리풀중_낮", (166, 188, 206), subsurface=0.18, bump_s=0.14)
        mats["grass_hi"] = _make_foliage_mat_v9("V9_서리풀고_낮", (204, 220, 234), subsurface=0.18, bump_s=0.14)
        mats["rock"] = _make_stone_mat_v9("V9_화강암_낮", (116, 130, 150), rough_range=(0.62, 0.86), noise_scale=24.0, noise_amp=0.13, bump_strength=0.26, crack_scale=12.0, crack_strength=0.11)
        mats["water"] = _make_water_mat_v9("V9_빙청수정_낮", (92, 206, 240), (218, 246, 254), roughness=0.09, emit_rgb=(88, 202, 236), emit_strength=0.52)
        mats["water_foam"] = _make_pbr_mat("V9_서리얼음_낮", (218, 246, 254), roughness=0.24, emit_rgb=(198, 240, 252), emit_strength=0.65)
        mats["flower_white"] = _make_pbr_mat("V9_설층_낮", (242, 247, 252), roughness=0.64, emit_rgb=(236, 244, 250), emit_strength=0.14)
        mats["portal_core"] = _make_pbr_mat("V9_빙청룬_낮", (112, 236, 254), emit_rgb=(122, 242, 255), emit_strength=2.4)
        mats["pad_socket"] = _make_stone_mat_v9("V9_설원홈_낮", (162, 180, 204), rough_range=(0.74, 0.90), noise_scale=38.0, bump_strength=0.18, crack_strength=0.07)
        mats["pad_rim"] = _make_stone_mat_v9("V9_설원패드림_낮", (104, 162, 202), rough_range=(0.50, 0.72), noise_scale=32.0, noise_amp=0.10, bump_strength=0.18, crack_strength=0.06)
        mats["pad_face"] = _make_stone_mat_v9("V9_설원패드면_낮", (226, 236, 246), rough_range=(0.48, 0.70), noise_scale=38.0, noise_amp=0.08, bump_strength=0.14, crack_strength=0.05)
    else:
        mats["terrain"] = _make_terrain_mat_v9("V9_설원지형_밤", (34, 48, 70), (52, 72, 100), (72, 96, 128), (28, 36, 54), (20, 28, 44), bump_strength=0.20)
        mats["road"] = _make_stone_mat_v9("V9_설원판석1_밤", (136, 150, 170), rough_range=(0.54, 0.78), noise_scale=36.0, noise_amp=0.10, bump_strength=0.18, crack_strength=0.07)
        mats["road_alt"] = _make_stone_mat_v9("V9_설원판석2_밤", (122, 136, 156), rough_range=(0.58, 0.82), noise_scale=40.0, noise_amp=0.10, bump_strength=0.20, crack_strength=0.08)
        mats["road_warm"] = _make_stone_mat_v9("V9_설원판석3_밤", (144, 158, 178), rough_range=(0.52, 0.76), noise_scale=34.0, noise_amp=0.09, bump_strength=0.17, crack_strength=0.06)
        mats["curb"] = _make_stone_mat_v9("V9_설원연석1_밤", (152, 170, 194), rough_range=(0.52, 0.76), noise_scale=30.0, bump_strength=0.20, crack_strength=0.08)
        mats["curb_alt"] = _make_stone_mat_v9("V9_설원연석2_밤", (138, 156, 180), rough_range=(0.54, 0.78), noise_scale=32.0, bump_strength=0.20, crack_strength=0.08)
        mats["foliage_lo"] = _make_foliage_mat_v9("V9_설송저_밤", (22, 48, 64))
        mats["foliage_mid"] = _make_foliage_mat_v9("V9_설송중_밤", (30, 62, 80))
        mats["foliage_hi"] = _make_foliage_mat_v9("V9_설송고_밤", (40, 78, 96))
        mats["grass_lo"] = _make_foliage_mat_v9("V9_서리풀저_밤", (32, 46, 66), subsurface=0.16, bump_s=0.14)
        mats["grass_mid"] = _make_foliage_mat_v9("V9_서리풀중_밤", (44, 62, 86), subsurface=0.16, bump_s=0.14)
        mats["grass_hi"] = _make_foliage_mat_v9("V9_서리풀고_밤", (58, 80, 108), subsurface=0.16, bump_s=0.14)
        mats["water"] = _make_water_mat_v9("V9_빙청수정_밤", (76, 198, 238), (184, 238, 252), roughness=0.10, emit_rgb=(82, 212, 246), emit_strength=1.20)
        mats["water_foam"] = _make_pbr_mat("V9_서리얼음_밤", (184, 238, 252), roughness=0.28, emit_rgb=(176, 234, 250), emit_strength=1.00)
        mats["portal_core"] = _make_pbr_mat("V9_빙청룬_밤", (118, 242, 255), emit_rgb=(128, 246, 255), emit_strength=3.0)
        mats["pad_rim"] = _make_pbr_mat("V9_설원패드림_밤", (96, 168, 218), roughness=0.50, noise_scale=32.0, emit_rgb=(86, 158, 208), emit_strength=0.45)
    return mats


def _setup_world_and_lights_v9(sc: bpy.types.Scene, theme: str, sculpt_fn, biome: str = "meadow", height_fn=meadow_height):
    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT":
            bpy.data.objects.remove(obj, do_unlink=True)

    world = sc.world or bpy.data.worlds.new("V9_월드")
    sc.world = world
    world.use_nodes = True
    wnodes = world.node_tree.nodes
    wlinks = world.node_tree.links
    wnodes.clear()
    bg = wnodes.new("ShaderNodeBackground")
    wout = wnodes.new("ShaderNodeOutputWorld")
    wlinks.new(bg.outputs["Background"], wout.inputs["Surface"])

    sun_data = bpy.data.lights.new("V9_주광", type="SUN")
    sun_obj = bpy.data.objects.new("V9_주광", sun_data)
    sc.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (-LIGHT_DIR).to_track_quat("-Z", "Y").to_euler()

    if theme == "day":
        if biome == "ochre":
            bg.inputs["Color"].default_value = _rgb255((206, 182, 150))
            bg.inputs["Strength"].default_value = 0.54
            sun_data.color = (1.0, 0.90, 0.74)
            sun_data.energy = 3.75
        elif biome == "snow":
            bg.inputs["Color"].default_value = _rgb255((176, 204, 232))
            bg.inputs["Strength"].default_value = 0.54
            sun_data.color = (0.94, 0.97, 1.0)
            sun_data.energy = 3.10
        elif biome == "river":
            bg.inputs["Color"].default_value = _rgb255((158, 206, 218))
            bg.inputs["Strength"].default_value = 0.54
            sun_data.color = (0.99, 0.98, 0.94)
            sun_data.energy = 3.65
        else:
            bg.inputs["Color"].default_value = _rgb255((162, 202, 222))
            bg.inputs["Strength"].default_value = 0.54
            sun_data.color = (1.0, 0.96, 0.88)
            sun_data.energy = 3.70
        sun_data.angle = math.radians(2.6)

        fill_data = bpy.data.lights.new("V9_하늘보조광", type="SUN")
        fill_data.color = (0.78, 0.89, 1.0) if biome != "ochre" else (0.96, 0.88, 0.80)
        fill_data.energy = 0.42
        fill_data.use_shadow = False
        fill_obj = bpy.data.objects.new("V9_하늘보조광", fill_data)
        sc.collection.objects.link(fill_obj)
        fill_dir = (-LIGHT_DIR + Vector((0, 0, 1.2))).normalized()
        fill_obj.rotation_euler = (-fill_dir).to_track_quat("-Z", "Y").to_euler()
    elif theme == "dark":
        if biome == "ochre":
            bg.inputs["Color"].default_value = _rgb255((56, 46, 60))
            sun_data.color = (0.78, 0.72, 0.94)
        elif biome == "snow":
            bg.inputs["Color"].default_value = _rgb255((48, 70, 106))
            sun_data.color = (0.62, 0.80, 1.0)
        else:
            bg.inputs["Color"].default_value = _rgb255((42, 60, 88))
            sun_data.color = (0.58, 0.76, 1.0)
        bg.inputs["Strength"].default_value = 0.50
        sun_data.energy = 1.25
        sun_data.angle = math.radians(4.0)
        for idx, (lx, ly) in enumerate(LANTERN_SPOTS):
            lz = height_fn(lx, ly, sculpt_fn(lx, ly)) + 0.34
            pt = bpy.data.lights.new(f"V9_등불광_{idx}", type="POINT")
            pt.color = (1.0, 0.72, 0.30)
            pt.energy = 70.0
            pt.shadow_soft_size = 0.14
            po = bpy.data.objects.new(f"V9_등불광_{idx}", pt)
            po.location = (lx, -ly, lz)
            sc.collection.objects.link(po)
        stele_locs = {
            "meadow": (8.05, -10.22, 0.78),
            "river": (9.45, -9.95, 0.78),
            "ochre": (6.20, -10.30, 0.78),
            "snow": (10.85, -9.75, 0.78),
        }
        for name, loc, energy, col in (
            ("V9_성문광", (14.55, -7.50, 0.34), 38.0, (0.24, 0.92, 0.86)),
            ("V9_비석광", stele_locs[biome], 22.0, (1.0, 0.74, 0.28) if biome == "ochre" else (0.24, 0.92, 0.86)),
        ):
            pt = bpy.data.lights.new(name, type="POINT")
            pt.color = col
            pt.energy = energy
            pt.shadow_soft_size = 0.22
            po = bpy.data.objects.new(name, pt)
            po.location = loc
            sc.collection.objects.link(po)
    else:
        bg.inputs["Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        bg.inputs["Strength"].default_value = 0.0
        sun_data.energy = 0.0


def _setup_camera_scene_v9(
    res_x: int,
    res_y: int,
    logical_w: float,
    logical_h: float,
    target: tuple[float, float, float],
    pivot: tuple[float, float],
    frame_center=None,
    transparent: bool = False,
    samples: int = 48,
    agx: bool = True,
    exposure: float = 0.06,
) -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    _enable_cycles_gpu(sc, samples=samples, threshold=0.016)
    sc.render.film_transparent = transparent
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    sc.render.resolution_x = res_x
    sc.render.resolution_y = res_y
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX" if agx else "Standard"
    if agx:
        try:
            sc.view_settings.look = "AgX - Medium High Contrast"
        except Exception:
            sc.view_settings.look = "None"
        sc.view_settings.exposure = exposure
    else:
        sc.view_settings.look = "None"

    cam_data = bpy.data.cameras.new("V9_카메라")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = max(logical_w, logical_h) / PPC
    cam = bpy.data.objects.new("V9_카메라", cam_data)
    sc.collection.objects.link(cam)
    cam.rotation_euler = (-CAMERA_RAY).to_track_quat("-Z", "Y").to_euler()
    axes = cam.rotation_euler.to_matrix()
    vc_x, vc_y = frame_center if frame_center else (logical_w / 2.0, logical_h / 2.0)
    cam.location = Vector(target) + CAMERA_RAY * 36.0
    cam.location -= axes @ Vector(((pivot[0] - vc_x) / PPC, (vc_y - pivot[1]) / PPC, 0.0))
    sc.camera = cam
    return sc


def render_biome_v9(biome: str, out: Path, include_gate_and_masks: bool = False):
    out.mkdir(parents=True, exist_ok=True)
    guides = out / "guides"
    guides.mkdir(parents=True, exist_ok=True)
    ov = SPEC["overview"]
    ov_center = (ov["x"] + ov["width"] / 2.0, ov["y"] + ov["height"] / 2.0)

    road_dist, slot_dist, sculpt_fn = make_sdf_distance()
    validate_lantern_spots(road_dist, slot_dist)
    height_fn = BIOME_HEIGHT_FNS[biome]
    prop_fn = BIOME_PROP_BUILDERS_V9[biome]

    for theme in ("day", "dark"):
        samples = 48 if theme == "day" else 64
        exposure = 0.06 if theme == "day" else 0.08
        sc = _setup_camera_scene_v9(
            *V9_SUPERSAMPLE_SIZE,
            ov["width"],
            ov["height"],
            (7.5, -4.5, 0),
            SPEC["center"],
            frame_center=ov_center,
            transparent=False,
            samples=samples,
            agx=True,
            exposure=exposure,
        )
        mats = build_biome_materials_v9(biome, theme)
        main_col = sc.collection
        build_terrain_object_v9(mats, sculpt_fn, height_fn, main_col)
        build_inlaid_road_v9(mats, main_col, mask_mode=False)
        prop_fn(mats, sculpt_fn, main_col)
        build_ground_scatter_v9(biome, mats, road_dist, slot_dist, sculpt_fn, main_col)
        _setup_world_and_lights_v9(sc, theme, sculpt_fn, biome=biome, height_fn=height_fn)
        sc.render.filepath = str(out / f"{biome}-{theme}-3x_ss.png")
        bpy.ops.render.render(write_still=True)

        if theme == "day":
            if include_gate_and_masks:
                back_obj, front_obj = build_gate_v9(mats)
                for obj in main_col.objects:
                    if obj.type == "MESH":
                        obj.hide_render = True
                sc.render.film_transparent = True
                sc.render.image_settings.color_mode = "RGBA"
                sc.cycles.samples = 32

                back_obj.hide_render = False
                front_obj.hide_render = True
                sc.render.filepath = str(guides / "gate-back-3x_ss.png")
                bpy.ops.render.render(write_still=True)

                back_obj.hide_render = True
                front_obj.hide_render = False
                sc.render.filepath = str(guides / "gate-front-3x_ss.png")
                bpy.ops.render.render(write_still=True)

            sc_mask = _setup_camera_scene_v9(
                *V7_HIGH_SIZE,
                ov["width"],
                ov["height"],
                (7.5, -4.5, 0),
                SPEC["center"],
                frame_center=ov_center,
                transparent=False,
                samples=8,
                agx=False,
            )
            sc_mask.cycles.use_denoising = False
            _setup_world_and_lights_v9(sc_mask, "mask", sculpt_fn, biome=biome, height_fn=height_fn)
            flat_white = _make_flat_mat("V9_mask_white", (1.0, 1.0, 1.0, 1.0))
            props_m = prop_fn({"road": flat_white}, sculpt_fn, sc_mask.collection, include_sockets=False)
            if include_gate_and_masks:
                road_m = build_inlaid_road_v9({"road": flat_white}, sc_mask.collection, mask_mode=True)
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

    for theme in ("day", "dark"):
        w_ss, h_ss = SPEC["padSize"][0] * 6, SPEC["padSize"][1] * 6
        for selected in (False, True):
            sc_pad = _setup_camera_scene_v9(
                w_ss,
                h_ss,
                SPEC["padSize"][0],
                SPEC["padSize"][1],
                (0, 0, 0),
                SPEC["padPivot"],
                transparent=True,
                samples=40,
                agx=True,
                exposure=0.06,
            )
            pad_mats = build_biome_materials_v9(biome, theme)
            build_pad_mesh_v9(pad_mats, selected)
            _setup_world_and_lights_v9(sc_pad, "day", sculpt_fn, biome=biome, height_fn=height_fn)
            bname = f"pad-{biome}-{theme}" + ("-selected" if selected else "") + "-3x_ss.png"
            sc_pad.render.filepath = str(guides / bname)
            bpy.ops.render.render(write_still=True)

    print(f"[scene_v9] {biome} 슈퍼샘플 렌더 완료 -> {out}")


def render_meadow_plateau_v9(out: Path):
    road_dist, slot_dist, sculpt_fn = make_sdf_distance()
    sc_full = _setup_camera_scene_v9(
        WORLD_LOGICAL[0] * 2,
        WORLD_LOGICAL[1] * 2,
        *WORLD_LOGICAL,
        (7.5, -4.5, 0),
        SPEC["center"],
        transparent=False,
        samples=40,
        agx=True,
        exposure=0.06,
    )
    full_mats = build_biome_materials_v9("meadow", "day")
    build_terrain_object_v9(full_mats, sculpt_fn, meadow_height, sc_full.collection)
    build_inlaid_road_v9(full_mats, sc_full.collection, mask_mode=False)
    build_meadow_props_v9(full_mats, sculpt_fn, sc_full.collection)
    build_ground_scatter_v9("meadow", full_mats, road_dist, slot_dist, sculpt_fn, sc_full.collection)
    build_gate_v9(full_mats)
    _setup_world_and_lights_v9(sc_full, "day", sculpt_fn, biome="meadow", height_fn=meadow_height)
    sc_full.render.filepath = str(out / "meadow-plateau_ss.png")
    bpy.ops.render.render(write_still=True)


def render_pads_only_v9(biome: str, out: Path):
    guides = out / "guides"
    guides.mkdir(parents=True, exist_ok=True)
    _, _, sculpt_fn = make_sdf_distance()
    height_fn = BIOME_HEIGHT_FNS[biome]
    for theme in ("day", "dark"):
        w_ss, h_ss = SPEC["padSize"][0] * 6, SPEC["padSize"][1] * 6
        for selected in (False, True):
            sc_pad = _setup_camera_scene_v9(
                w_ss, h_ss, SPEC["padSize"][0], SPEC["padSize"][1],
                (0, 0, 0), SPEC["padPivot"], transparent=True, samples=40, agx=True, exposure=0.06,
            )
            pad_mats = build_biome_materials_v9(biome, theme)
            build_pad_mesh_v9(pad_mats, selected)
            _setup_world_and_lights_v9(sc_pad, "day", sculpt_fn, biome=biome, height_fn=height_fn)
            bname = f"pad-{biome}-{theme}" + ("-selected" if selected else "") + "-3x_ss.png"
            sc_pad.render.filepath = str(guides / bname)
            bpy.ops.render.render(write_still=True)


def write_v9_spots(out: Path):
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
    parser.add_argument("--biomes", type=str, default=None, help="쉼표 구분 바이옴 목록")
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--refresh-plateau", action="store_true")
    parser.add_argument("--pads-only", action="store_true")
    parser.add_argument("--out", type=Path, default=ROOT / "asset-source/r6/map-v9")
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
            sc = _setup_camera_scene_v9(*V9_SUPERSAMPLE_SIZE, ov["width"], ov["height"], (7.5, -4.5, 0), SPEC["center"], frame_center=ov_center, transparent=False, samples=8, agx=True)
            mats = build_biome_materials_v9(b, "day")
            t = build_terrain_object_v9(mats, sf, BIOME_HEIGHT_FNS[b], sc.collection)
            r = build_inlaid_road_v9(mats, sc.collection, mask_mode=False)
            pr = BIOME_PROP_BUILDERS_V9[b](mats, sf, sc.collection)
            gs = build_ground_scatter_v9(b, mats, rd, sd, sf, sc.collection)
            gb, gf = build_gate_v9(mats)
            p0 = build_pad_mesh_v9(mats, False)
            p1 = build_pad_mesh_v9(mats, True)
            for o in (t, r, pr, gs, gb, gf, p0, p1):
                used = sorted({poly.material_index for poly in o.data.polygons})
                print(f"DRY_RUN[{b}] {o.name}: verts={len(o.data.vertices)} polys={len(o.data.polygons)} mats={len(o.data.materials)} used={used} look={sc.view_settings.look}")
                if o in (r, pr, gs, gb, gf, p0, p1):
                    assert len(used) >= 2, f"{b}:{o.name} material_index 손실!"
        return

    out = args.out.resolve()
    if args.pads_only:
        for b in targets:
            render_pads_only_v9(b, out)
        return
    for b in targets:
        render_biome_v9(b, out, include_gate_and_masks=(b == "meadow"))
    if args.refresh_plateau or "meadow" in targets:
        render_meadow_plateau_v9(out)
    write_v9_spots(out)


if __name__ == "__main__":
    main()
