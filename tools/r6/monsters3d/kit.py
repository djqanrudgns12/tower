"""R6 몬스터 3D 키트(Blender 5.2): 강체 부품 계층 + 절차적 IK 보행·피격·쓰러짐 + 전장과 같은 직교 카메라 렌더.

왜 3D인가: 2D 원화를 13조각으로 잘라 Spine에 붙인 옛 방식은 관절이 없어 걷기가 ±12° 흔들림("동동거림")에 그쳤고,
Blender로 그린 맵·타워와 화풍이 달랐다. 여기서는 몬스터도 맵·타워와 같은 카메라(cameraRay)·툰 셰이더·카본 외곽선으로
그리고, 다리는 2관절 IK로 발을 땅에 고정한 보행 주기를 계산한다. 런타임은 이동 거리로 프레임을 골라 발이 미끄러지지 않는다.

좌표: 캐릭터 로컬 +X 앞, +Y 왼쪽, +Z 위. 1 Blender 단위 = 전투 격자 1칸(지도 장면과 같다).

모델 품질 기준(2026-12-12, 사용자 "AI slop 같다"는 지적 뒤 — 모든 종족·보스 공통, 검수 때 이 목록으로 본다):
- 목표 세부 밀도: 옛 2D 초상화(public/assets/ui/study/r6.portrait.<종족>.01.webp)와 홈 대표 그림
  (public/assets/r6/home/hero-meadow-daylight.webp)의 정보량. "기본 도형 장난감"으로 보이면 반려다.
- 주 몸체를 맨 상자·원기둥 하나로 끝내지 않는다: 가늘어짐(taper)·베벨(segments 2 이상)·겹친 판으로 덩어리를 깎는다.
- 부위마다 2차 형태를 단다: 테두리 판·이음선·리벳·끈·벨트·장식·무늬·손잡이. 개체당 부품 30개 이상, 보스 60개 이상.
- 재질 3~5종을 섞는다(판금·천·가죽·피부·돌·발광 등 MATERIAL_PROFILES). 계급(t1→t4)은 색만이 아니라 장식·갑옷 조각을 더해 구분.
- 1/4 축소에서도 실루엣이 읽혀야 한다: 아주 얇은 부품은 최소 두께 0.012 이상, 머리·무기·방패 같은 정체성 부위는 과장한다.
"""

from __future__ import annotations

import json
import math
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[3]
SPEC = json.loads((ROOT / "src/game/r6/mapProjection.json").read_text())
CAMERA_RAY = Vector(SPEC["cameraRay"]).normalized()
PPC = SPEC["pixelsPerCell"]  # world px per 칸(투영면 기준)
# 고해상도 원본 밀도: 4 texel/world. DPR2 전장(약 2.8~3.0 물리px/world)에서 축소만 일어난다.
TEXEL_PER_WORLD = 4.0
PX_PER_UNIT = PPC * TEXEL_PER_WORLD

# 그리드 방향(전투 격자) → 캐릭터 정면 yaw. 격자 +y는 Blender -Y다(지도 장면과 같다).
DIRECTIONS = {"e": 0.0, "s": -math.pi / 2, "w": math.pi, "n": math.pi / 2}


def srgb_to_linear(c: float) -> float:
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def camera_axes():
    right = Vector((0, 0, 1)).cross(CAMERA_RAY).normalized()
    up = CAMERA_RAY.cross(right).normalized()
    return right, up


# ---------------------------------------------------------------- 재질(타워 V8 툰과 같은 조명 모델)

MATERIAL_PROFILES = {
    "matte": {"spec": 0.06, "power": 12.0, "rim": 0.10, "emit": 0.0, "grain": 0.05},
    "metal": {"spec": 0.30, "power": 26.0, "rim": 0.22, "emit": 0.0, "grain": 0.06},
    "plate": {"spec": 0.20, "power": 18.0, "rim": 0.18, "emit": 0.0, "grain": 0.05},
    "skin": {"spec": 0.08, "power": 10.0, "rim": 0.16, "emit": 0.0, "grain": 0.03},
    "cloth": {"spec": 0.03, "power": 8.0, "rim": 0.12, "emit": 0.0, "grain": 0.09},
}


def toon_material(name: str, rgb: tuple[int, int, int], profile: str = "plate") -> bpy.types.Material:
    """방향광 하프램버트 + AO + B-Spline 5단 램프 + 블린퐁 광택 + 쿨 림 + 미세 그레인(타워 셰이더와 같은 구성)."""
    right, _ = camera_axes()
    light = (CAMERA_RAY * .27 - right * .74 + Vector((0, 0, .72))).normalized()
    half_vec = (light + CAMERA_RAY).normalized()
    prof = MATERIAL_PROFILES[profile]

    def tinted(mr, mg, mb):
        return (srgb_to_linear(min(255, rgb[0] * mr)), srgb_to_linear(min(255, rgb[1] * mg)),
                srgb_to_linear(min(255, rgb[2] * mb)), 1.0)

    mat = bpy.data.materials.new(f"M3D · {name}")
    mat.diffuse_color = tinted(1, 1, 1)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    geom = nodes.new("ShaderNodeNewGeometry")

    dot_l = nodes.new("ShaderNodeVectorMath"); dot_l.operation = "DOT_PRODUCT"
    dot_l.inputs[1].default_value = light
    links.new(geom.outputs["Normal"], dot_l.inputs[0])
    half_l = nodes.new("ShaderNodeMath"); half_l.operation = "MULTIPLY_ADD"
    half_l.inputs[1].default_value = 0.48; half_l.inputs[2].default_value = 0.50
    links.new(dot_l.outputs["Value"], half_l.inputs[0])
    occ = nodes.new("ShaderNodeAmbientOcclusion"); occ.samples = 12
    occ.inputs["Distance"].default_value = 0.18
    ao_bias = nodes.new("ShaderNodeMath"); ao_bias.operation = "MULTIPLY_ADD"
    ao_bias.inputs[1].default_value = 0.40; ao_bias.inputs[2].default_value = -0.40
    links.new(occ.outputs["AO"], ao_bias.inputs[0])
    lit = nodes.new("ShaderNodeMath"); lit.operation = "ADD"; lit.use_clamp = True
    links.new(half_l.outputs["Value"], lit.inputs[0]); links.new(ao_bias.outputs["Value"], lit.inputs[1])

    tone = nodes.new("ShaderNodeValToRGB")
    ramp = tone.color_ramp
    ramp.interpolation = "B_SPLINE"
    while len(ramp.elements) > 1:
        ramp.elements.remove(ramp.elements[1])
    ramp.elements[0].position = 0.05
    ramp.elements[0].color = tinted(0.58, 0.64, 0.80)
    for pos, mr, mg, mb in ((0.30, 0.80, 0.84, 0.94), (0.54, 1.0, 1.0, 1.0), (0.76, 1.12, 1.10, 1.04), (0.94, 1.24, 1.20, 1.10)):
        el = ramp.elements.new(pos); el.color = tinted(mr, mg, mb)
    links.new(lit.outputs["Value"], tone.inputs[0])

    tc = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 38.0
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Roughness"].default_value = 0.6
    links.new(tc.outputs["Object"], noise.inputs["Vector"])
    grain = nodes.new("ShaderNodeMath"); grain.operation = "MULTIPLY_ADD"
    grain.inputs[1].default_value = prof["grain"]; grain.inputs[2].default_value = 1.0 - prof["grain"] * 0.5
    links.new(noise.outputs["Fac"] if "Fac" in noise.outputs else noise.outputs[0], grain.inputs[0])
    mix_g = nodes.new("ShaderNodeMix"); mix_g.data_type = "RGBA"; mix_g.blend_type = "MULTIPLY"
    mix_g.inputs[0].default_value = 1.0
    links.new(tone.outputs["Color"], mix_g.inputs[6]); links.new(grain.outputs["Value"], mix_g.inputs[7])

    dot_h = nodes.new("ShaderNodeVectorMath"); dot_h.operation = "DOT_PRODUCT"
    dot_h.inputs[1].default_value = half_vec
    links.new(geom.outputs["Normal"], dot_h.inputs[0])
    clamp_h = nodes.new("ShaderNodeMath"); clamp_h.operation = "MAXIMUM"; clamp_h.inputs[1].default_value = 0.0
    links.new(dot_h.outputs["Value"], clamp_h.inputs[0])
    pow_s = nodes.new("ShaderNodeMath"); pow_s.operation = "POWER"; pow_s.inputs[1].default_value = prof["power"]
    links.new(clamp_h.outputs["Value"], pow_s.inputs[0])
    spec_ao = nodes.new("ShaderNodeMath"); spec_ao.operation = "MULTIPLY"
    links.new(pow_s.outputs["Value"], spec_ao.inputs[0]); links.new(occ.outputs["AO"], spec_ao.inputs[1])
    spec_k = nodes.new("ShaderNodeMath"); spec_k.operation = "MULTIPLY"; spec_k.inputs[1].default_value = prof["spec"]
    links.new(spec_ao.outputs["Value"], spec_k.inputs[0])
    mix_s = nodes.new("ShaderNodeMix"); mix_s.data_type = "RGBA"; mix_s.blend_type = "ADD"; mix_s.clamp_result = True
    links.new(spec_k.outputs["Value"], mix_s.inputs[0]); links.new(mix_g.outputs[2], mix_s.inputs[6])
    mix_s.inputs[7].default_value = (1.0, 0.98, 0.92, 1.0)

    dot_v = nodes.new("ShaderNodeVectorMath"); dot_v.operation = "DOT_PRODUCT"
    dot_v.inputs[1].default_value = CAMERA_RAY
    links.new(geom.outputs["Normal"], dot_v.inputs[0])
    clamp_v = nodes.new("ShaderNodeMath"); clamp_v.operation = "MAXIMUM"; clamp_v.inputs[1].default_value = 0.0
    links.new(dot_v.outputs["Value"], clamp_v.inputs[0])
    inv_v = nodes.new("ShaderNodeMath"); inv_v.operation = "SUBTRACT"; inv_v.inputs[0].default_value = 1.0
    links.new(clamp_v.outputs["Value"], inv_v.inputs[1])
    pow_r = nodes.new("ShaderNodeMath"); pow_r.operation = "POWER"; pow_r.inputs[1].default_value = 3.0
    links.new(inv_v.outputs["Value"], pow_r.inputs[0])
    rim_k = nodes.new("ShaderNodeMath"); rim_k.operation = "MULTIPLY"; rim_k.inputs[1].default_value = prof["rim"]
    links.new(pow_r.outputs["Value"], rim_k.inputs[0])
    mix_r = nodes.new("ShaderNodeMix"); mix_r.data_type = "RGBA"; mix_r.blend_type = "ADD"; mix_r.clamp_result = True
    links.new(rim_k.outputs["Value"], mix_r.inputs[0]); links.new(mix_s.outputs[2], mix_r.inputs[6])
    mix_r.inputs[7].default_value = (0.78, 0.90, 1.0, 1.0)

    emit = nodes.new("ShaderNodeEmission")
    emit.inputs["Strength"].default_value = 1.0 + prof["emit"]
    links.new(mix_r.outputs[2], emit.inputs["Color"])
    links.new(emit.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
    return mat


def glow_material(name: str, rgb: tuple[int, int, int], strength: float = 1.6) -> bpy.types.Material:
    """눈·코어처럼 빛나는 면: 조명과 무관한 밝은 단색(Standard 변환에서 하얗게 타지 않게 1.6 이하)."""
    mat = bpy.data.materials.new(f"M3D · glow · {name}")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    emit = nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = tuple(srgb_to_linear(c) for c in rgb) + (1.0,)
    emit.inputs["Strength"].default_value = strength
    links.new(emit.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
    return mat


# ---------------------------------------------------------------- 메시 원형

def _finish(bm: bmesh.types.BMesh, name: str, smooth: bool, sharp_deg: float = 38.0) -> bpy.types.Mesh:
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(sharp_deg))
    return me


def box(name: str, sx: float, sy: float, sz: float, bevel: float = 0.0, segments: int = 2, taper: float = 0.0) -> bpy.types.Mesh:
    """모서리를 깎은 상자. taper>0이면 윗면을 좁혀 사다리꼴 갑판을 만든다."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        k = 1.0 - taper * (v.co.z + 0.5)
        v.co = Vector((v.co.x * sx * k, v.co.y * sy * k, v.co.z * sz))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segments, profile=0.5, affect="EDGES", clamp_overlap=True)
    return _finish(bm, name, smooth=bevel > 0, sharp_deg=50)


def ellipsoid(name: str, rx: float, ry: float, rz: float, segments: int = 24, rings: int = 14) -> bpy.types.Mesh:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))
    return _finish(bm, name, smooth=True, sharp_deg=80)


def cylinder(name: str, r1: float, r2: float, depth: float, segments: int = 18, bevel: float = 0.0) -> bpy.types.Mesh:
    """Z축 원기둥(원뿔대). 중심이 원점, 높이 depth."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r1, radius2=r2, depth=depth)
    if bevel > 0:
        rims = [e for e in bm.edges if all(abs(abs(v.co.z) - depth / 2) < 1e-5 for v in e.verts)]
        bmesh.ops.bevel(bm, geom=rims, offset=bevel, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
    return _finish(bm, name, smooth=True, sharp_deg=40)


def torus(name: str, major: float, minor: float, segments: int = 32, ring: int = 10) -> bpy.types.Mesh:
    """XY 평면 고리(Z축 둘레): 프로펠러 보호 테·바퀴 테."""
    bm = bmesh.new()
    rows = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        row = []
        for j in range(ring):
            b = 2 * math.pi * j / ring
            r = major + minor * math.cos(b)
            row.append(bm.verts.new((r * math.cos(a), r * math.sin(a), minor * math.sin(b))))
        rows.append(row)
    for i in range(segments):
        for j in range(ring):
            a, b = rows[i][j], rows[(i + 1) % segments][j]
            c, d = rows[(i + 1) % segments][(j + 1) % ring], rows[i][(j + 1) % ring]
            bm.faces.new((a, b, c, d))
    return _finish(bm, name, smooth=True, sharp_deg=80)


def capsule(name: str, radius: float, length: float, segments: int = 18) -> bpy.types.Mesh:
    """Z축 캡슐: 관절 사이 팔다리용. 원점은 윗 끝, -Z로 length만큼 내려간다."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=12, radius=radius)
    for v in bm.verts:
        if v.co.z < 0:
            v.co.z -= length
    return _finish(bm, name, smooth=True, sharp_deg=80)


# ---------------------------------------------------------------- 부품 계층(강체 FK)

@dataclass
class Piece:
    mesh: bpy.types.Mesh
    material: bpy.types.Material
    local: Matrix = field(default_factory=lambda: Matrix.Identity(4))


@dataclass
class Joint:
    name: str
    parent: str | None
    offset: tuple[float, float, float]  # 부모 관절 공간에서의 위치
    pieces: list[Piece] = field(default_factory=list)


class Rig:
    def __init__(self) -> None:
        self.joints: dict[str, Joint] = {}
        self.order: list[str] = []

    def joint(self, name: str, parent: str | None, offset=(0.0, 0.0, 0.0)) -> Joint:
        j = Joint(name, parent, offset)
        self.joints[name] = j
        self.order.append(name)
        return j

    def add(self, joint: str, mesh: bpy.types.Mesh, material: bpy.types.Material,
            at=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0)) -> None:
        m = Matrix.Translation(Vector(at)) @ euler(rot).to_4x4() @ Matrix.Diagonal((*scale, 1.0))
        self.joints[joint].pieces.append(Piece(mesh, material, m))

    def world(self, pose: "Pose", root: Matrix) -> dict[str, Matrix]:
        out: dict[str, Matrix] = {}
        for name in self.order:
            j = self.joints[name]
            parent = out[j.parent] if j.parent else root
            move = pose.move.get(name, (0.0, 0.0, 0.0))
            local = pose.mat[name] if name in pose.mat else euler(pose.rot.get(name, (0.0, 0.0, 0.0)))
            out[name] = parent @ Matrix.Translation(Vector(j.offset) + Vector(move)) @ local.to_4x4()
        return out


def euler(rot) -> Matrix:
    """(x, y, z) 라디안을 X→Y→Z 순으로 적용한 3×3 회전."""
    rx, ry, rz = rot
    return Matrix.Rotation(rz, 3, "Z") @ Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X")


@dataclass
class Pose:
    rot: dict[str, tuple[float, float, float]] = field(default_factory=dict)
    move: dict[str, tuple[float, float, float]] = field(default_factory=dict)
    # 3D IK가 직접 푼 관절 회전(3×3, 부모 공간). 있으면 rot보다 먼저 쓴다.
    mat: dict[str, Matrix] = field(default_factory=dict)
    root: Matrix = field(default_factory=lambda: Matrix.Identity(4))


# ---------------------------------------------------------------- 2관절 IK(시상면)

def leg_ik(target_x: float, target_z: float, thigh: float, shin: float) -> tuple[float, float]:
    """엉덩이 기준 발목 목표(x 앞, z 위)로 (허벅지 앞 회전, 무릎 굽힘)을 라디안으로 푼다. 무릎은 앞으로 굽는다."""
    d = math.hypot(target_x, target_z)
    d = min(max(d, abs(thigh - shin) + 1e-4), thigh + shin - 1e-4)
    alpha = math.atan2(target_x, -target_z)
    beta = math.acos(max(-1.0, min(1.0, (thigh * thigh + d * d - shin * shin) / (2 * thigh * d))))
    gamma = math.acos(max(-1.0, min(1.0, (thigh * thigh + shin * shin - d * d) / (2 * thigh * shin))))
    return alpha + beta, math.pi - gamma


def smoothstep(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def ease_out_back(t: float, s: float = 1.6) -> float:
    t = max(0.0, min(1.0, t)) - 1
    return t * t * ((s + 1) * t + s) + 1


# ---------------------------------------------------------------- 렌더

def configure(scene: bpy.types.Scene, cols: int, rows: int, frame_px: int, line_px: float) -> tuple[Vector, Vector]:
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 32
    scene.render.film_transparent = True
    scene.render.filter_size = 1.2
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.compression = 60
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.use_freestyle = True
    scene.render.line_thickness_mode = "ABSOLUTE"
    settings = scene.view_layers[0].freestyle_settings
    settings.crease_angle = math.radians(52)
    line = settings.linesets[0] if settings.linesets else settings.linesets.new("몬스터 윤곽")
    line.select_silhouette = True
    line.select_border = False
    line.select_crease = True
    line.linestyle = bpy.data.linestyles.new("몬스터 카본선")
    line.linestyle.color = (.012, .018, .032)
    line.linestyle.thickness = line_px
    scene.render.resolution_x = frame_px * cols
    scene.render.resolution_y = frame_px * rows
    scene.render.resolution_percentage = 100
    cam_data = bpy.data.cameras.new("전장 직교 카메라")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = max(cols, rows) * frame_px / PX_PER_UNIT
    cam = bpy.data.objects.new(cam_data.name, cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.rotation_euler = (-CAMERA_RAY).to_track_quat("-Z", "Y").to_euler()
    cam.location = CAMERA_RAY * 40
    axes = cam.rotation_euler.to_matrix()
    return axes @ Vector((1, 0, 0)), axes @ Vector((0, 1, 0))


@dataclass
class Cell:
    anim: str
    direction: str
    frame: int
    pose: Pose


def render_grid(rig: Rig, cells: list[Cell], out_png: Path, frame_px: int, anchor: tuple[float, float],
                line_px: float = 1.25, cols: int | None = None, model_scale: float = 1.0) -> dict:
    """모든 칸(방향×프레임)을 한 장면에 복제 배치해 한 번에 그린다. anchor는 칸 안 발밑 기준점(0~1)."""
    started = time.monotonic()
    cols = cols or math.ceil(math.sqrt(len(cells)))
    rows = math.ceil(len(cells) / cols)
    scene = bpy.data.scenes.new(out_png.stem)
    right, up = configure(scene, cols, rows, frame_px, line_px)
    unit = frame_px / PX_PER_UNIT
    for i, cell in enumerate(cells):
        cx = i % cols - (cols - 1) / 2
        cy = (rows - 1) / 2 - i // cols
        # 칸 중심에서 발밑 기준점까지(화면 오른쪽·위 방향 단위).
        offset = right * ((anchor[0] - 0.5) * unit) + up * ((0.5 - anchor[1]) * unit)
        origin = unit * (right * cx + up * cy) + offset
        root = (Matrix.Translation(origin) @ Matrix.Rotation(DIRECTIONS[cell.direction], 4, "Z")
                @ Matrix.Diagonal((model_scale, model_scale, model_scale, 1.0)) @ cell.pose.root)
        mats = rig.world(cell.pose, root)
        for name in rig.order:
            for k, piece in enumerate(rig.joints[name].pieces):
                ensure_slot(piece.mesh, piece.material)
                obj = bpy.data.objects.new(f"{cell.anim}.{cell.direction}.{cell.frame}.{name}.{k}", piece.mesh)
                scene.collection.objects.link(obj)
                obj.matrix_world = mats[name] @ piece.local
                obj.material_slots[0].link = "OBJECT"
                obj.material_slots[0].material = piece.material
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True, scene=scene.name)
    seconds = round(time.monotonic() - started, 2)
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.scenes.remove(scene)
    return {
        "file": out_png.name, "cols": cols, "rows": rows, "framePx": frame_px,
        "anchor": [round(anchor[0] * frame_px, 2), round(anchor[1] * frame_px, 2)],
        "cells": [{"anim": c.anim, "dir": c.direction, "frame": c.frame} for c in cells],
        "seconds": seconds,
    }


def ensure_slot(mesh: bpy.types.Mesh, material: bpy.types.Material) -> None:
    if not mesh.materials:
        mesh.materials.append(material)


# ---------------------------------------------------------------- 공통 애니메이션 묶음

@dataclass
class MotionSpec:
    """보행·피격·쓰러짐 길이와 프레임 수. stride는 보행 한 주기(두 걸음) 동안 몸이 나아가는 칸 수."""
    stride: float
    walk_frames: int = 12
    hit_frames: int = 6
    fall_frames: int = 11
    fps: int = 30


def build_cells(pose_fn: Callable[[str, int, int], Pose], spec: MotionSpec, anims: tuple[str, ...]) -> list[Cell]:
    frames = {"walk": spec.walk_frames, "hit": spec.hit_frames, "fall": spec.fall_frames}
    cells = []
    for anim in anims:
        for d in DIRECTIONS:
            for f in range(frames[anim]):
                cells.append(Cell(anim, d, f, pose_fn(anim, f, frames[anim])))
    return cells


# ---------------------------------------------------------------- 3D 2관절 IK(여러 다리 공용)

def solve_two_bone(hip: Vector, target: Vector, upper: float, lower: float, pole: Vector) -> tuple[Vector, Vector]:
    """엉덩이→발 목표로 무릎 위치를 푼다(pole 쪽으로 굽힘). 반환: (무릎, 실제 발끝)."""
    d = target - hip
    dist = d.length
    dist = min(max(dist, abs(upper - lower) + 1e-4), upper + lower - 1e-4)
    dn = d.normalized()
    along = (upper * upper - lower * lower + dist * dist) / (2 * dist)
    h = math.sqrt(max(0.0, upper * upper - along * along))
    perp = pole - dn * pole.dot(dn)
    if perp.length < 1e-6:
        perp = Vector((1.0, 0.0, 0.0)) - dn * dn.x
    perp.normalize()
    knee = hip + dn * along + perp * h
    foot = hip + dn * dist
    return knee, foot


def aim(rest: Vector, direction: Vector, up_hint: Vector | None = None) -> Matrix:
    """rest 방향(관절 공간)을 direction으로 돌리는 3×3 회전. up_hint가 있으면 비틀림을 그쪽(관절 +X)으로 고정한다."""
    if up_hint is None:
        return rest.rotation_difference(direction).to_matrix()
    z = -direction.normalized()  # 관절 -Z가 뼈 방향
    x = (up_hint - z * up_hint.dot(z))
    if x.length < 1e-6:
        return rest.rotation_difference(direction).to_matrix()
    x.normalize()
    y = z.cross(x)
    return Matrix((x, y, z)).transposed()


def leg_chain(pose: Pose, names: tuple[str, str, str], parent_world: Matrix, hip_local: Vector, target_world: Vector,
              upper: float, lower: float, pole_world: Vector, foot_world_rot: Matrix | None = None) -> None:
    """부모(몸) 세계 행렬 기준으로 허벅지·정강이·발 세 관절의 회전을 pose.mat에 넣는다. 발은 foot_world_rot(기본: 몸 방향)으로 둔다."""
    pw3 = parent_world.to_3x3()
    hip_world = parent_world @ hip_local
    knee, foot = solve_two_bone(hip_world, target_world, upper, lower, pole_world)
    inv_p = pw3.inverted()
    up_hint = inv_p @ pole_world
    thigh = aim(Vector((0, 0, -1)), inv_p @ (knee - hip_world), up_hint)
    thigh_world = pw3 @ thigh
    shin = aim(Vector((0, 0, -1)), thigh_world.inverted() @ (foot - knee), thigh_world.inverted() @ pole_world)
    shin_world = thigh_world @ shin
    flat = foot_world_rot if foot_world_rot is not None else pw3
    pose.mat[names[0]] = thigh
    pose.mat[names[1]] = shin
    pose.mat[names[2]] = shin_world.inverted() @ flat
