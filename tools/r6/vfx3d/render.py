"""R6 전투 이펙트 3D 플립북 렌더러(Blender 5.2): 맵·타워·몬스터와 같은 직교 카메라·툰 단계 음영·외곽선.

왜 3D인가: 옛 이펙트는 128px 캔버스 그림(빛 원판·고리)을 가산 혼합으로 키워 그려서, 3x 지형·타워 옆에서 납작하고 흐렸다.
여기서는 불덩이·연기·얼음 조각을 실제 입체(덩어리 구름, 결정)로 만들고, 전장과 같은 카메라(cameraRay)에서
단계 음영(CONSTANT 램프)과 외곽선으로 그려 타워·몬스터와 같은 화풍의 손그림 플립북을 만든다.

사용: Blender -b --factory-startup -P tools/r6/vfx3d/render.py -- --out <폴더> [--only explosion,smoke]
출력: <폴더>/<이펙트>.png(한 줄 격자) + <폴더>/layout.json. 이어서 pack.py가 2밀도 아틀라스로 묶는다.

좌표: 1 Blender 단위 = 전투 격자 1칸 = 전장 화면 52 world px. +Z 위. 이펙트 원점(0,0,0)은 땅 위의 기준점이다.
밀도: 3 texel/world(고밀도). DPR2 큰 화면(약 2.8~3.0 물리px/world)에서 확대가 일어나지 않는다. 저밀도는 패커가 절반으로.
"""

from __future__ import annotations

import sys

sys.dont_write_bytecode = True  # 작업 폴더에 __pycache__를 남기지 않는다.

import argparse  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import random  # noqa: E402
import time  # noqa: E402
from dataclasses import dataclass, field  # noqa: E402
from pathlib import Path  # noqa: E402
from typing import Callable  # noqa: E402

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector, noise  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
SPEC = json.loads((ROOT / "src/game/r6/mapProjection.json").read_text())
CAMERA_RAY = Vector(SPEC["cameraRay"]).normalized()  # 장면 → 카메라 방향
PPC = SPEC["pixelsPerCell"]
TEXEL_PER_WORLD = 3.0
PX_PER_UNIT = PPC * TEXEL_PER_WORLD

# 화면 축(카메라 오른쪽·위). 몬스터 키트와 같은 정의라 빛 방향도 같다(왼쪽 위 앞에서 비춘다).
RIGHT = Vector((0, 0, 1)).cross(CAMERA_RAY).normalized()
UP = CAMERA_RAY.cross(RIGHT).normalized()
LIGHT = (CAMERA_RAY * .27 - RIGHT * .74 + Vector((0, 0, .72))).normalized()


def lin(c: float) -> float:
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgba(rgb: tuple[int, int, int]) -> tuple[float, float, float, float]:
    return (lin(rgb[0]), lin(rgb[1]), lin(rgb[2]), 1.0)


# ---------------------------------------------------------------- 재질: 모두 발광(조명 계산을 셰이더 안에서 한다)

FIRE_RAMP = ((0.00, (198, 60, 30)), (0.30, (241, 114, 34)), (0.47, (255, 168, 46)), (0.63, (255, 212, 88)), (0.80, (255, 245, 188)))
SMOKE_DARK = ((0.00, (76, 66, 74)), (0.42, (110, 98, 104)), (0.68, (148, 136, 136)), (0.90, (186, 176, 170)))
SMOKE_LIGHT = ((0.00, (146, 152, 168)), (0.42, (190, 196, 208)), (0.68, (226, 230, 237)), (0.90, (249, 250, 252)))
DUST = ((0.00, (156, 130, 102)), (0.42, (200, 176, 140)), (0.68, (230, 212, 180)), (0.90, (247, 239, 220)))
FROST_MIST = ((0.00, (118, 170, 214)), (0.40, (168, 212, 238)), (0.64, (210, 236, 250)), (0.86, (240, 250, 255)))
ICE = ((0.00, (44, 98, 168)), (0.34, (84, 160, 222)), (0.58, (150, 214, 246)), (0.82, (226, 248, 255)))
ROCK = ((0.00, (52, 44, 40)), (0.45, (92, 80, 70)), (0.75, (132, 118, 104)))
SPARK_RAMP = ((0.00, (214, 74, 22)), (0.28, (250, 138, 30)), (0.50, (255, 204, 70)), (0.74, (255, 246, 196)), (0.90, (255, 255, 246)))
PRISM_RAMP = ((0.00, (196, 104, 22)), (0.26, (236, 160, 38)), (0.50, (255, 214, 82)), (0.72, (255, 244, 176)), (0.88, (255, 255, 240)))
FROST_GLOW = ((0.00, (60, 140, 210)), (0.35, (120, 200, 244)), (0.62, (200, 240, 255)), (0.84, (250, 255, 255)))
HANGAR_RAMP = ((0.00, (16, 118, 102)), (0.34, (48, 212, 178)), (0.64, (168, 250, 234)), (0.86, (244, 255, 252)))
SHIELD_RAMP = ((0.00, (26, 98, 152)), (0.34, (52, 186, 228)), (0.64, (144, 238, 255)), (0.86, (244, 255, 255)))
BLAST_RAMP = ((0.00, (210, 62, 18)), (0.28, (248, 128, 26)), (0.52, (255, 198, 62)), (0.76, (255, 242, 174)), (0.90, (255, 255, 244)))


class Graph:
    """셰이더 노드를 짧게 잇는 도우미."""

    def __init__(self, name: str):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nodes = self.mat.node_tree.nodes
        self.links = self.mat.node_tree.links
        self.nodes.clear()

    def node(self, kind: str, **props):
        n = self.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.links.new(a, b)

    def math(self, op: str, a=None, b=None, c=None, clamp=False):
        n = self.node("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = float(v)
            else:
                self.link(v, n.inputs[i])
        return n.outputs[0]

    def ramp(self, value, stops) -> object:
        n = self.node("ShaderNodeValToRGB")
        r = n.color_ramp
        r.interpolation = "CONSTANT"
        while len(r.elements) > 1:
            r.elements.remove(r.elements[1])
        r.elements[0].position = stops[0][0]
        r.elements[0].color = rgba(stops[0][1])
        for pos, rgb in stops[1:]:
            el = r.elements.new(pos)
            el.color = rgba(rgb)
        self.link(value, n.inputs[0])
        return n.outputs["Color"]

    def mix(self, fac, a, b):
        n = self.node("ShaderNodeMix", data_type="RGBA", blend_type="MIX")
        self.link(fac, n.inputs[0])
        self.link(a, n.inputs[6])
        self.link(b, n.inputs[7])
        return n.outputs[2]

    def emit(self, color) -> bpy.types.Material:
        e = self.node("ShaderNodeEmission")
        e.inputs["Strength"].default_value = 1.0
        self.link(color, e.inputs["Color"])
        self.link(e.outputs[0], self.node("ShaderNodeOutputMaterial").inputs["Surface"])
        return self.mat

    def basics(self, noise_scale: float = 2.6):
        """빛(하프램버트), 정면도(1=카메라를 바라봄), 물체 색(R=열기, G=명도 보정), 잡음."""
        geom = self.node("ShaderNodeNewGeometry")
        dot_l = self.node("ShaderNodeVectorMath", operation="DOT_PRODUCT")
        dot_l.inputs[1].default_value = LIGHT
        self.link(geom.outputs["Normal"], dot_l.inputs[0])
        light = self.math("MULTIPLY_ADD", dot_l.outputs["Value"], 0.5, 0.5)
        dot_v = self.node("ShaderNodeVectorMath", operation="DOT_PRODUCT")
        dot_v.inputs[1].default_value = CAMERA_RAY
        self.link(geom.outputs["Normal"], dot_v.inputs[0])
        facing = self.math("MAXIMUM", dot_v.outputs["Value"], 0.0)
        info = self.node("ShaderNodeObjectInfo")
        sep = self.node("ShaderNodeSeparateColor")
        self.link(info.outputs["Color"], sep.inputs[0])
        tc = self.node("ShaderNodeTexCoord")
        tex = self.node("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = 2.0
        self.link(tc.outputs["Object"], tex.inputs["Vector"])
        jitter = self.math("SUBTRACT", tex.outputs[0], 0.5)
        return light, facing, sep.outputs["Red"], sep.outputs["Green"], jitter


def puff_material(name: str, smoke: tuple, fire: bool) -> bpy.types.Material:
    """덩어리 구름: 연기는 빛 방향 단계 음영, 불은 열기(R)×정면도로 노랑 심 → 주황 → 붉은 가장자리.
    열기가 식으면 가장자리부터 연기로 바뀐다(fireVal이 문턱 아래로 내려가는 곳)."""
    g = Graph(f"VFX · {name}")
    light, facing, heat, shade, jitter = g.basics()
    smoke_val = g.math("ADD", g.math("MULTIPLY_ADD", light, 0.86, shade), g.math("MULTIPLY", jitter, 0.08))
    smoke_col = g.ramp(smoke_val, smoke)
    if not fire:
        return g.emit(smoke_col)
    core = g.math("MULTIPLY_ADD", facing, 0.62, 0.38)
    fire_val = g.math("ADD", g.math("MULTIPLY", heat, core),
                      g.math("ADD", g.math("MULTIPLY", jitter, 0.12), g.math("MULTIPLY_ADD", light, 0.14, -0.07)))
    fire_col = g.ramp(fire_val, FIRE_RAMP)
    is_fire = g.math("GREATER_THAN", fire_val, 0.165)
    return g.emit(g.mix(is_fire, smoke_col, fire_col))


def solid_material(name: str, stops: tuple, rim: float = 0.0) -> bpy.types.Material:
    """얼음·돌 조각: 빛 방향 단계 음영(면마다 한 색, 평면 음영 메시와 함께 쓰면 결정처럼 보인다)."""
    g = Graph(f"VFX · {name}")
    light, facing, _heat, shade, jitter = g.basics(4.0)
    val = g.math("ADD", g.math("MULTIPLY_ADD", light, 0.92, shade), g.math("MULTIPLY", jitter, 0.10))
    if rim:
        val = g.math("ADD", val, g.math("MULTIPLY", g.math("SUBTRACT", 1.0, facing), rim))
    return g.emit(g.ramp(val, stops))


def glow_material(name: str, stops: tuple) -> bpy.types.Material:
    """빛 조각(불꽃·프리즘·포구 섬광): 열기(R)×정면도. 가장자리는 짙은 색 띠가 되어 외곽선 구실을 한다."""
    g = Graph(f"VFX · {name}")
    light, facing, heat, shade, jitter = g.basics(3.0)
    core = g.math("MULTIPLY_ADD", facing, 0.55, 0.45)
    val = g.math("ADD", g.math("MULTIPLY", heat, core), g.math("ADD", g.math("MULTIPLY", jitter, 0.08),
                                                                 g.math("MULTIPLY_ADD", light, 0.12, shade)))
    return g.emit(g.ramp(val, stops))


# ---------------------------------------------------------------- 메시

_MESHES: dict[str, bpy.types.Mesh] = {}


def _finish(bm: bmesh.types.BMesh, name: str, smooth: bool) -> bpy.types.Mesh:
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.shade_smooth()
    return me


def lumpy(seed: int, amp: float = 0.17, subdiv: int = 3) -> bpy.types.Mesh:
    """울퉁불퉁한 구름 덩이(반지름 1). 씨앗마다 모양이 달라 덩이가 복제처럼 보이지 않는다."""
    key = f"lumpy.{seed}.{amp}.{subdiv}"
    if key in _MESHES:
        return _MESHES[key]
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    off = Vector((seed * 3.17, seed * 1.31, seed * 2.07))
    for v in bm.verts:
        d = v.co.normalized()
        n = noise.noise(d * 1.9 + off) * 0.6 + noise.noise(d * 3.8 + off * 1.7) * 0.4
        v.co = d * (1.0 + amp * n)
    _MESHES[key] = _finish(bm, key, smooth=True)
    return _MESHES[key]


def crystal(seed: int) -> bpy.types.Mesh:
    """얼음 결정 조각: 한쪽으로 긴 불규칙 다면체(평면 음영)."""
    key = f"crystal.{seed}"
    if key in _MESHES:
        return _MESHES[key]
    rnd = random.Random(seed * 7919)
    bm = bmesh.new()
    pts = []
    for i in range(9):
        a = rnd.uniform(0, math.tau)
        z = rnd.uniform(-1.0, 1.0)
        r = 0.42 * (1 - abs(z) ** 1.6) + 0.06
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r * rnd.uniform(.6, 1.0), z)))
    pts += [Vector((0, 0, 1.15)), Vector((0, 0, -1.0))]
    for p in pts:
        bm.verts.new(p)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    _MESHES[key] = _finish(bm, key, smooth=False)
    return _MESHES[key]


def rock(seed: int) -> bpy.types.Mesh:
    key = f"rock.{seed}"
    if key in _MESHES:
        return _MESHES[key]
    rnd = random.Random(seed * 104729)
    bm = bmesh.new()
    for _ in range(10):
        bm.verts.new(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-.7, .7))).normalized() * rnd.uniform(.7, 1.0))
    bmesh.ops.convex_hull(bm, input=bm.verts)
    _MESHES[key] = _finish(bm, key, smooth=False)
    return _MESHES[key]


def diamond(sides: int = 4) -> bpy.types.Mesh:
    """양끝이 뾰족한 막대(+Z 방향 길이 1, 반지름 1): 불꽃 줄기·빛살·포구 꽃잎."""
    key = f"diamond.{sides}"
    if key in _MESHES:
        return _MESHES[key]
    bm = bmesh.new()
    tip = bm.verts.new((0, 0, 1.0))
    tail = bm.verts.new((0, 0, -0.18))
    ring = [bm.verts.new((math.cos(a), math.sin(a), 0.0)) for a in (i * math.tau / sides for i in range(sides))]
    for i in range(sides):
        a, b = ring[i], ring[(i + 1) % sides]
        bm.faces.new((a, b, tip))
        bm.faces.new((b, a, tail))
    _MESHES[key] = _finish(bm, key, smooth=sides > 4)
    return _MESHES[key]


def gem() -> bpy.types.Mesh:
    key = "gem"
    if key in _MESHES:
        return _MESHES[key]
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    for v in bm.verts:
        v.co.z *= 1.35
    _MESHES[key] = _finish(bm, key, smooth=False)
    return _MESHES[key]


def arc_wisp(seed: int, arc_rad: float, inner_r: float, outer_r: float, height: float = 0.055, segs: int = 10) -> bpy.types.Mesh:
    """지면(z=0) 위를 낮게 스치는 얇고 양끝이 뾰족한 초승달 충격파·먼지 리본."""
    ir = round(inner_r, 3)
    orr = round(outer_r, 3)
    ar = round(arc_rad, 3)
    ht = round(height, 3)
    key = f"arc_wisp.{seed}.{ar}.{ir}.{orr}.{ht}.{segs}"
    if key in _MESHES:
        return _MESHES[key]
    rnd = random.Random(seed * 3571 + 17)
    bm = bmesh.new()
    mid_r = (ir + orr) * 0.5
    half_w = max(0.005, (orr - ir) * 0.5)
    v_start = bm.verts.new((mid_r * math.cos(-ar * 0.5), mid_r * math.sin(-ar * 0.5), 0.0))
    rings: list[tuple] = []
    for k in range(1, segs):
        u = k / segs
        a = (u - 0.5) * ar
        taper = math.sin(u * math.pi) ** 0.75
        w = half_w * taper * rnd.uniform(0.88, 1.12)
        rm = mid_r * rnd.uniform(0.97, 1.03)
        ca, sa = math.cos(a), math.sin(a)
        vi = bm.verts.new(((rm - w) * ca, (rm - w) * sa, 0.0))
        vm = bm.verts.new((rm * ca, rm * sa, max(0.006, ht * taper)))
        vo = bm.verts.new(((rm + w) * ca, (rm + w) * sa, 0.0))
        rings.append((vi, vm, vo))
    v_end = bm.verts.new((mid_r * math.cos(ar * 0.5), mid_r * math.sin(ar * 0.5), 0.0))
    if rings:
        f0 = rings[0]
        bm.faces.new((v_start, f0[0], f0[1]))
        bm.faces.new((v_start, f0[1], f0[2]))
        bm.faces.new((v_start, f0[2], f0[0]))
        for i in range(len(rings) - 1):
            a0, a1, a2 = rings[i]
            b0, b1, b2 = rings[i + 1]
            bm.faces.new((a0, b0, b1, a1))
            bm.faces.new((a1, b1, b2, a2))
            bm.faces.new((a2, b2, b0, a0))
        fl = rings[-1]
        bm.faces.new((fl[0], v_end, fl[1]))
        bm.faces.new((fl[1], v_end, fl[2]))
        bm.faces.new((fl[2], v_end, fl[0]))
    _MESHES[key] = _finish(bm, key, smooth=False)
    return _MESHES[key]


def frost_plate(seed: int) -> bpy.types.Mesh:
    """땅에 납작하게 깔려 +X 방향으로 방사형으로 뻗는 날카로운 바닥 서리 결정 가시/판."""
    key = f"frost_plate.{seed}"
    if key in _MESHES:
        return _MESHES[key]
    rnd = random.Random(seed * 6133 + 29)
    bm = bmesh.new()
    length = rnd.uniform(0.88, 1.10)
    half_w = rnd.uniform(0.11, 0.15)
    h_peak = rnd.uniform(0.085, 0.125)
    pts = [
        Vector((0.0, 0.0, 0.0)),
        Vector((length * 0.24, -half_w, 0.0)),
        Vector((length * 0.28, half_w * 0.9, 0.0)),
        Vector((length * 0.34, 0.0, h_peak)),
        Vector((length * 0.66, -half_w * 0.62, 0.0)),
        Vector((length * 0.68, half_w * 0.56, 0.0)),
        Vector((length * 0.64, rnd.uniform(-0.02, 0.02), h_peak * 0.68)),
        Vector((length, rnd.uniform(-0.025, 0.025), 0.012)),
    ]
    for p in pts:
        bm.verts.new(p)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    _MESHES[key] = _finish(bm, key, smooth=False)
    return _MESHES[key]


def shield_arc(arc_rad: float, inner_r: float, outer_r: float, thick: float = 0.08, segs: int = 8) -> bpy.types.Mesh:
    """카메라 평면 기준 +X 방향을 향하는 각진 방벽 충격파 초승달 아크."""
    ar = round(arc_rad, 3)
    ir = round(inner_r, 3)
    orr = round(outer_r, 3)
    th = round(thick, 3)
    key = f"shield_arc.{ar}.{ir}.{orr}.{th}.{segs}"
    if key in _MESHES:
        return _MESHES[key]
    bm = bmesh.new()
    mid_r = (ir + orr) * 0.5
    half_w = max(0.01, (orr - ir) * 0.5)
    v_start = bm.verts.new(screen(mid_r * math.cos(-ar * 0.5), mid_r * math.sin(-ar * 0.5), 0.0))
    rings: list[tuple] = []
    for k in range(1, segs):
        u = k / segs
        a = (u - 0.5) * ar
        taper = math.sin(u * math.pi) ** 0.7
        w = half_w * taper
        ca, sa = math.cos(a), math.sin(a)
        vi = bm.verts.new(screen((mid_r - w) * ca, (mid_r - w) * sa, 0.0))
        vf = bm.verts.new(screen(mid_r * ca, mid_r * sa, th * taper))
        vo = bm.verts.new(screen((mid_r + w) * ca, (mid_r + w) * sa, 0.0))
        vb = bm.verts.new(screen(mid_r * ca, mid_r * sa, -th * 0.35 * taper))
        rings.append((vi, vf, vo, vb))
    v_end = bm.verts.new(screen(mid_r * math.cos(ar * 0.5), mid_r * math.sin(ar * 0.5), 0.0))
    if rings:
        f0 = rings[0]
        for j in range(4):
            bm.faces.new((v_start, f0[j], f0[(j + 1) % 4]))
        for i in range(len(rings) - 1):
            a_r, b_r = rings[i], rings[i + 1]
            for j in range(4):
                jn = (j + 1) % 4
                bm.faces.new((a_r[j], b_r[j], b_r[jn], a_r[jn]))
        fl = rings[-1]
        for j in range(4):
            bm.faces.new((fl[j], v_end, fl[(j + 1) % 4]))
    _MESHES[key] = _finish(bm, key, smooth=False)
    return _MESHES[key]


def hex_bar() -> bpy.types.Mesh:
    """방패 섬광의 육각형 변 조각 1개(+Z 방향 길이 1, 얇은 베벨 막대)."""
    key = "hex_bar"
    if key in _MESHES:
        return _MESHES[key]
    bm = bmesh.new()
    pts = [
        Vector((0.0, 0.0, -0.52)),
        Vector((0.075, 0.02, -0.40)),
        Vector((0.075, 0.02, 0.40)),
        Vector((0.0, 0.0, 0.52)),
        Vector((-0.075, 0.02, 0.40)),
        Vector((-0.075, 0.02, -0.40)),
        Vector((0.0, 0.055, 0.0)),
        Vector((0.0, -0.03, 0.0)),
    ]
    for p in pts:
        bm.verts.new(p)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    _MESHES[key] = _finish(bm, key, smooth=False)
    return _MESHES[key]


# ---------------------------------------------------------------- 장면 조각

@dataclass
class Part:
    mesh: bpy.types.Mesh
    material: bpy.types.Material
    matrix: Matrix
    color: tuple[float, float, float, float] = (0.0, 0.0, 0.0, 1.0)  # R=열기 G=명도 보정
    outline: bool = True


def at(pos: Vector, scale, rot: Matrix | None = None) -> Matrix:
    s = scale if isinstance(scale, (tuple, list, Vector)) else (scale, scale, scale)
    m = Matrix.Translation(pos)
    if rot is not None:
        m = m @ rot.to_4x4()
    return m @ Matrix.Diagonal((s[0], s[1], s[2], 1.0))


def aim(direction: Vector, roll: float = 0.0) -> Matrix:
    """+Z를 direction으로 돌리는 회전."""
    q = direction.normalized().to_track_quat("Z", "Y")
    return (q.to_matrix().to_4x4() @ Matrix.Rotation(roll, 4, "Z")).to_3x3()


def screen(x: float, y: float, z: float = 0.0) -> Vector:
    """카메라 평면 좌표(오른쪽·위·카메라 쪽) → 월드."""
    return RIGHT * x + UP * y + CAMERA_RAY * z


def ease_out(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1 - (1 - t) ** 3


def smooth(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def fade(t: float, start: float, end: float = 1.0) -> float:
    """start 이전 1, end에서 0으로 줄어드는 크기 배수."""
    if t <= start:
        return 1.0
    return max(0.0, 1.0 - smooth((t - start) / max(1e-6, end - start)))


# ---------------------------------------------------------------- 이펙트

@dataclass
class Effect:
    name: str
    frames: int
    frame_px: int
    anchor: tuple[float, float]
    line_px: float
    line_rgb: tuple[int, int, int]
    build: Callable[[int, int], list[Part]]
    crease: bool = False
    peak: int = 0  # 움직임 줄이기에서 멈춰 보일 대표 프레임
    mats: dict = field(default_factory=dict)


MATS: dict[str, bpy.types.Material] = {}


def mat(name: str) -> bpy.types.Material:
    if name not in MATS:
        MATS[name] = {
            "fire": lambda: puff_material("fire", SMOKE_DARK, True),
            "smoke": lambda: puff_material("smoke", SMOKE_LIGHT, False),
            "dust": lambda: puff_material("dust", DUST, False),
            "mist": lambda: puff_material("mist", FROST_MIST, False),
            "ice": lambda: solid_material("ice", ICE, rim=0.18),
            "rock": lambda: solid_material("rock", ROCK),
            "spark": lambda: glow_material("spark", SPARK_RAMP),
            "prism": lambda: glow_material("prism", PRISM_RAMP),
            "frostglow": lambda: glow_material("frostglow", FROST_GLOW),
            "hangar": lambda: glow_material("hangar", HANGAR_RAMP),
            "shield": lambda: glow_material("shield", SHIELD_RAMP),
            "shield_solid": lambda: solid_material("shield_solid", SHIELD_RAMP, rim=0.22),
            "blast": lambda: glow_material("blast", BLAST_RAMP),
        }[name]()
    return MATS[name]


def explosion(f: int, n: int) -> list[Part]:
    """곡사 포탄 폭발: 흰 섬광 별 → 불덩이 구름이 부풀며 솟음 → 가장자리부터 식어 그을음 연기 → 연기 기둥이 올라가며 흩어짐.
    땅에는 낮게 깔려 밀려나는 먼지 치마, 공중에는 돌 파편. 반경 0.95칸 착탄을 기준으로 만든다."""
    t = f / (n - 1)
    rnd = random.Random(11)
    parts: list[Part] = []
    # 섬광 별(첫 두 프레임): 하얀 심 + 뾰족한 빛살.
    if f <= 1:
        k = 0.70 if f == 0 else 1.0
        parts.append(Part(lumpy(1, .04), mat("spark"), at(Vector((0, 0, .32)), .46 * k), (1.0, 0.0, 0, 1), False))
        for i in range(8):
            a = i * math.tau / 8 + .2
            d = screen(math.cos(a), math.sin(a) * .9 + .15)
            L = (.92 if i % 2 == 0 else .60) * k
            parts.append(Part(diamond(4), mat("spark"), at(Vector((0, 0, .32)) + d * .14, (.12 * k, .06 * k, L), aim(d)), (0.95, 0, 0, 1), False))
    # 불덩이(16덩이): 바깥·위로 부풀고, 열기가 식으며 가장자리부터 그을음 연기로.
    for i in range(16):
        a = i * math.tau / 16 + rnd.uniform(-.25, .25)
        up = rnd.uniform(.20, .95)
        d = Vector((math.cos(a), math.sin(a), up)).normalized()
        reach = rnd.uniform(.34, .64)
        r0 = rnd.uniform(.26, .36)
        born = rnd.uniform(0.0, 0.10)
        shrink_at = rnd.uniform(.50, .70)
        if t < born:
            continue
        tt = (t - born) / (1 - born)
        grow = ease_out(min(1.0, tt * 2.6))
        pos = Vector((0, 0, .28)) + d * reach * ease_out(min(1.0, tt * 1.8)) + Vector((0, 0, .70 * tt ** 1.3))
        r = r0 * (.45 + .75 * grow) * (.30 + .70 * fade(tt, shrink_at, 1.0))
        heat = max(0.0, 1.10 - tt * 1.50 - rnd.uniform(0, .16))
        parts.append(Part(lumpy(i + 3), mat("fire"), at(pos, r), (heat, -0.02, 0, 1)))
    # 가운데 큰 덩이(심): 가장 오래 뜨겁다.
    if t > 0.04:
        r = .50 * (.55 + .5 * ease_out(min(1.0, t * 2.2))) * (.30 + .70 * fade(t, .55, 1.0))
        heat = max(0.0, 1.18 - t * 1.30)
        parts.append(Part(lumpy(2), mat("fire"), at(Vector((0, 0, .34 + .70 * t ** 1.3)), r), (heat, 0.0, 0, 1)))
    # 연기 기둥(위로 솟는 그을음 7덩이).
    for i in range(7):
        born = .16 + i * .05
        if t < born:
            continue
        tt = (t - born) / (1 - born)
        a = i * 2.1 + .4
        pos = Vector((math.cos(a) * .20, math.sin(a) * .16, .62 + 1.0 * ease_out(tt) * (0.65 + 0.35 * (i % 3) / 2)))
        r = (.22 + .05 * (i % 3)) * (.55 + .6 * ease_out(min(1.0, tt * 2))) * (.35 + .65 * fade(tt, .5, 1.0))
        parts.append(Part(lumpy(20 + i), mat("fire"), at(pos, r), (max(0.0, .55 - tt * 1.3), -0.06, 0, 1)))
    # 땅에 낮게 깔린 얇은 충격파·먼지 띠(구슬 고리 대신 얇게 퍼지며 0으로 소멸).
    if 0.04 <= t <= 0.72:
        wt = (t - 0.04) / 0.68
        for i in range(7):
            ang = i * math.tau / 7 + 0.18 + (i % 2) * 0.12
            reach = 0.28 + 0.64 * ease_out(wt)
            thick = (0.16 - 0.11 * wt) * fade(wt, 0.45, 1.0)
            if thick > 0.015:
                ir = max(0.05, reach - thick)
                orr = reach + thick * 0.65
                rot = Matrix.Rotation(ang, 3, "Z")
                parts.append(Part(arc_wisp(40 + i, 0.72 - 0.18 * wt, ir, orr, 0.052 * (1 - 0.55 * wt)),
                                  mat("dust"), at(Vector((0, 0, 0.015)), (1.0, 0.92, 1.0), rot), (0, -0.06, 0, 1)))
    # 돌 파편(포물선).
    for i in range(8):
        a = i * math.tau / 8 + .5
        v = rnd.uniform(1.5, 2.1)
        vz = rnd.uniform(2.4, 3.3)
        tt = t * .55
        pos = Vector((math.cos(a) * v * tt, math.sin(a) * v * tt, .2 + vz * tt - 4.9 * tt * tt))
        if pos.z < 0 or t < .06:
            continue
        s = .085 * fade(t, .7, 1.0) * (1 + (i % 2) * .4)
        if s > .01:
            rot = Matrix.Rotation(t * 9 + i, 3, Vector((1, i % 2, .5)).normalized())
            parts.append(Part(rock(i), mat("rock"), at(pos, s, rot), (0, 0, 0, 1)))
    return parts


def smoke(f: int, n: int) -> list[Part]:
    """연기 덩이: 일곱 덩이가 겹쳐 부풀며 위로 오르고, 서로 다른 때에 줄어 흩어진다(밝은 회색, 런타임에서 색조를 입힌다)."""
    t = f / (n - 1)
    parts = []
    spots = ((0, 0, 0, .27), (.22, .05, .10, .21), (-.21, -.02, .12, .22), (.10, .02, .32, .23),
             (-.10, .0, .38, .20), (.02, -.03, .56, .18), (.20, .0, .30, .15))
    for i, (x, y, z, r0) in enumerate(spots):
        grow = ease_out(min(1.0, t * 2.4 + i * .04))
        rise = .36 * ease_out(t) + .05 * i * t
        r = r0 * (.50 + .60 * grow) * (.35 + .65 * fade(t, .40 + (i % 4) * .08, 1.0))
        parts.append(Part(lumpy(60 + i), mat("smoke"), at(Vector((x * (1 + t * .5), y, .26 + z + rise)), r), (0, 0, 0, 1)))
    return parts


def spark(f: int, n: int) -> list[Part]:
    """불꽃 튐(레일 피격): 흰 섬광 + 사방으로 튀며 길어졌다 짧아지는 불꽃 줄기 + 작은 불똥."""
    t = f / (n - 1)
    rnd = random.Random(5)
    parts = []
    if f <= 2:
        k = (.75, 1.0, .55)[f]
        parts.append(Part(lumpy(7, .05, 2), mat("spark"), at(Vector((0, 0, 0)), .19 * k), (1.0, 0, 0, 1), False))
    for i in range(11):
        a = i * math.tau / 11 + rnd.uniform(-.2, .2)
        d = (screen(math.cos(a), math.sin(a)) + CAMERA_RAY * rnd.uniform(-.3, .5)).normalized()
        speed = rnd.uniform(.32, .52)
        dist = speed * ease_out(t * 1.15)
        pos = d * (.06 + dist) + Vector((0, 0, -0.10 * t * t))
        L = (.12 + .30 * math.sin(math.pi * min(1.0, t * 1.25))) * (1.0 if i % 3 else .7)
        w = .032 * fade(t, .55, 1.0)
        if w > .004 and L > .02:
            heat = max(.25, 1.0 - t * .9)
            parts.append(Part(diamond(4), mat("spark"), at(pos - d * L * .6, (w, w, L), aim(d)), (heat, 0, 0, 1), False))
    for i in range(6):
        a = i * 1.7 + .3
        d = screen(math.cos(a), math.sin(a) * .8 + .3).normalized()
        pos = d * (.10 + .34 * ease_out(t)) + Vector((0, 0, -.25 * t * t))
        r = .028 * fade(t, .6, 1.0)
        if r > .004 and f >= 1:
            parts.append(Part(lumpy(80 + i, .02, 1), mat("spark"), at(pos, r), (.7 - t * .4, 0, 0, 1), False))
    return parts


def shatter(f: int, n: int) -> list[Part]:
    """냉각 파쇄: 서리 섬광 + 얇은 바닥 충격파 → 공중 얼음 결정 파편 + 방사형 바닥 서리 결정이 돋았다 부서져 사라짐."""
    t = f / (n - 1)
    rnd = random.Random(23)
    parts = []
    if f <= 1:
        k = .7 if f == 0 else 1.0
        parts.append(Part(lumpy(9, .05, 2), mat("frostglow"), at(Vector((0, 0, .32)), .24 * k), (1.0, 0, 0, 1), False))
        for i in range(6):
            a = i * math.tau / 6
            d = screen(math.cos(a), math.sin(a))
            parts.append(Part(diamond(4), mat("frostglow"), at(Vector((0, 0, .32)) + d * .1, (.07 * k, .035 * k, .52 * k), aim(d)), (.9, 0, 0, 1), False))
    # f=0..3: 바닥을 얇게 가르는 서리 충격파 아크(눈덩이 고리 제거).
    if f <= 3:
        wt = f / 3.0
        for i in range(4):
            a = i * math.tau / 4 + 0.35
            reach = 0.20 + 0.44 * ease_out(wt)
            thick = 0.068 * (1.0 - 0.65 * wt)
            if thick > 0.012:
                rot = Matrix.Rotation(a, 3, "Z")
                parts.append(Part(arc_wisp(100 + i, 1.05 - 0.25 * wt, max(0.05, reach - thick), reach + thick * 0.5, 0.025),
                                  mat("frostglow"), at(Vector((0, 0, 0.004)), (1.0, 0.9, 1.0), rot), (0.95 - 0.45 * wt, 0, 0, 1), False))
    # 공중 얼음 결정 파편(0까지 깔끔히 소멸).
    for i in range(8):
        a = i * math.tau / 8 + rnd.uniform(-.25, .25)
        v = rnd.uniform(.46, .88)
        vz = rnd.uniform(1.2, 1.95)
        tt = t * .60
        pos = Vector((math.cos(a) * v * tt, math.sin(a) * v * tt, .28 + vz * tt - 4.6 * tt * tt))
        pos.z = max(pos.z, .04)
        s = rnd.uniform(.095, .15) * min(1.0, .6 + t * 4) * fade(t, .58, .96)
        rot = Matrix.Rotation(t * 7 * (1 if i % 2 else -1) + i, 3, Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), .4)).normalized())
        if f >= 1 and s > 0.015:
            parts.append(Part(crystal(i), mat("ice"), at(pos, (s * 1.15, s * 1.15, s * 1.6), rot), (0, 0.05, 0, 1)))
    # 바닥 서리 결정 가시 8개: 방사형으로 돋아났다가 제각각 부서지며 0으로 소멸.
    if 1 <= f <= 8:
        for i in range(8):
            a = i * math.tau / 8 + (i % 2) * 0.14 + rnd.uniform(-0.1, 0.1)
            grow = ease_out(min(1.0, (t - 0.08) * 3.6))
            shrink = fade(t, 0.56 + (i % 4) * 0.08, 0.96)
            len_k = (0.42 + (i % 3) * 0.11) * grow * shrink
            if len_k > 0.03:
                rot = Matrix.Rotation(a, 3, "Z")
                pos = Vector((math.cos(a) * 0.10, math.sin(a) * 0.10 * 0.9, 0.025))
                parts.append(Part(frost_plate(i), mat("ice"), at(pos, (len_k, len_k * 0.9, len_k * 1.05), rot), (0, 0.04, 0, 1)))
    return parts


def prism(f: int, n: int) -> list[Part]:
    """프리즘 빛 터짐: 회전하는 보석 심 + 화면 평면으로 뻗었다 줄어드는 빛살 여섯 + 흩어지는 작은 다이아몬드."""
    t = f / (n - 1)
    parts = []
    k = math.sin(math.pi * min(1.0, (t + .12) / 1.0))
    s = .20 * (.6 + .6 * ease_out(t * 3)) * fade(t, .55, 1.0)
    if s > .01:
        rot = Matrix.Rotation(t * 2.4, 3, "Z") @ Matrix.Rotation(.5, 3, "X")
        parts.append(Part(gem(), mat("prism"), at(Vector((0, 0, 0)), s, rot), (1.0 - t * .3, 0, 0, 1)))
    for i in range(6):
        a = i * math.tau / 6 + t * .5 + (math.pi / 6 if i % 2 else 0)
        d = screen(math.cos(a), math.sin(a))
        L = (.55 if i % 2 == 0 else .36) * k
        w = .055 * fade(t, .5, 1.0)
        if w > .004 and L > .03:
            parts.append(Part(diamond(4), mat("prism"), at(d * .06, (w, w * .45, L), aim(d, roll=0)), (.95 - t * .3, 0, 0, 1)))
    for i in range(6):
        a = i * math.tau / 6 + .5
        d = screen(math.cos(a), math.sin(a))
        pos = d * (.16 + .40 * ease_out(t))
        r = .045 * fade(t, .55, 1.0) * (1 if f >= 1 else 0)
        if r > .005:
            parts.append(Part(gem(), mat("prism"), at(pos, r, Matrix.Rotation(t * 5 + i, 3, "Z")), (.8, 0, 0, 1)))
    return parts


def dust(f: int, n: int) -> list[Part]:
    """먼지 충격파(처치·착지): 얇고 비대칭으로 퍼지는 충격파·먼지 띠와 낮게 스치는 먼지 줄기(구슬 고리 없음)."""
    t = f / (n - 1)
    parts = []
    # 초기 중심 타격 볼륨(후반엔 완전히 0으로 소멸).
    if t < 0.56:
        for i in range(2):
            r = (0.17 - 0.03 * i) * ease_out(min(1.0, t * 3.5)) * fade(t, 0.22 + i * 0.08, 0.56)
            if r > 0.015:
                pos = Vector(((i - 0.5) * 0.14, 0, 0.08 + 0.18 * ease_out(t)))
                parts.append(Part(lumpy(140 + i, 0.15, 2), mat("dust"), at(pos, (r * 1.1, r * 1.1, r * 0.65)), (0, 0.04, 0, 1)))
    # 6개의 비대칭 arc_wisp 충격파 띠(퍼지며 얇아지고 제각각 0으로 사라짐).
    for i in range(6):
        end_at = 0.70 + (i % 3) * 0.13
        if t > end_at:
            continue
        wt = t / end_at
        ang = i * math.tau / 6 + 0.28 + (i % 2) * 0.14
        reach = 0.16 + 0.70 * ease_out(wt)
        thick = (0.14 - 0.095 * wt) * fade(wt, 0.48, 1.0)
        if thick > 0.014:
            ir = max(0.04, reach - thick)
            orr = reach + thick * 0.6
            rot = Matrix.Rotation(ang, 3, "Z")
            parts.append(Part(arc_wisp(120 + i, 0.80 - 0.22 * wt, ir, orr, 0.05 * (1.0 - 0.5 * wt)),
                              mat("dust"), at(Vector((0, 0, 0.015 + 0.04 * wt)), (1.0, 0.9, 1.0), rot), (0, 0.02 * (1 - wt), 0, 1)))
    # 낮게 스치는 먼지 줄기 5개.
    if t < 0.84:
        for i in range(5):
            a = i * math.tau / 5 + 0.42
            d = Vector((math.cos(a), math.sin(a) * 0.88, 0.22)).normalized()
            pos = d * (0.14 + 0.52 * ease_out(t * 1.2))
            L = 0.24 * math.sin(math.pi * min(1.0, t / 0.84))
            w = 0.032 * fade(t, 0.42, 0.84)
            if L > 0.02 and w > 0.005:
                parts.append(Part(diamond(4), mat("dust"), at(pos, (w, w * 0.7, L), aim(d)), (0, 0.05, 0, 1), False))
    return parts


def launch(f: int, n: int) -> list[Part]:
    """격납고 드론 출격 섬광: 에메랄드 수직 이륙 코어 + 갑판 추진 후폭풍 + V자 블레이드 + 금색 유도 불꽃."""
    t = f / (n - 1)
    parts = []
    if f <= 2:
        k = (0.78, 1.0, 0.58)[f]
        parts.append(Part(lumpy(170, 0.04, 2), mat("hangar"), at(Vector((0, 0, 0.14)), 0.16 * k), (1.0 - f * 0.15, 0, 0, 1), False))
    if f <= 5:
        wt = f / 6.0
        for i in range(4):
            a = i * math.tau / 4 + 0.4
            reach = 0.14 + 0.42 * ease_out(wt)
            thick = 0.068 * (1.0 - 0.62 * wt)
            if thick > 0.010:
                rot = Matrix.Rotation(a, 3, "Z")
                parts.append(Part(arc_wisp(180 + i, 0.95 - 0.22 * wt, max(0.04, reach - thick), reach + thick * 0.5, 0.028),
                                  mat("hangar"), at(Vector((0, 0, 0.012)), (1.0, 0.9, 1.0), rot), (0.95 - wt * 0.55, 0, 0, 1), False))
    for i in range(6):
        a = (i - 2.5) * 0.34
        d = screen(math.sin(a) * 0.62, math.cos(a) * 0.88 + 0.16).normalized()
        dist = 0.05 + 0.25 * ease_out(t)
        L = (0.20 + 0.18 * math.sin(math.pi * min(1.0, t * 1.2))) * fade(t, 0.58, 0.96)
        w = 0.036 * fade(t, 0.48, 0.94)
        if L > 0.02 and w > 0.005:
            parts.append(Part(diamond(4), mat("hangar"), at(Vector((0, 0, 0.10)) + d * dist, (w, w * 0.6, L), aim(d)), (0.95 - t * 0.45, 0, 0, 1), False))
    if 1 <= f <= 6:
        for i in range(3):
            a = (i - 1) * 0.62
            d = screen(math.sin(a) * 0.65, 0.82 + 0.15 * (i % 2)).normalized()
            pos = Vector((0, 0, 0.14)) + d * (0.12 + 0.30 * ease_out(t))
            s = 0.032 * fade(t, 0.50, 0.92)
            if s > 0.005:
                parts.append(Part(gem(), mat("prism"), at(pos, s, Matrix.Rotation(t * 6 + i, 3, "Z")), (0.95 - t * 0.3, 0, 0, 1), False))
    return parts


def microblast(f: int, n: int) -> list[Part]:
    """드론 소형 폭발: 백금-앰버 별 섬광 + 컴팩트한 화염 + 금빛 충격 아크 + 불똥 화살표(적을 가리지 않게 빨리 흩어짐)."""
    t = f / (n - 1)
    rnd = random.Random(31)
    parts = []
    if f <= 1:
        k = 0.75 if f == 0 else 1.0
        parts.append(Part(lumpy(190, 0.05, 2), mat("blast"), at(Vector((0, 0, 0.16)), 0.22 * k), (1.0, 0, 0, 1), False))
        for i in range(6):
            a = i * math.tau / 6 + 0.25
            d = screen(math.cos(a), math.sin(a))
            parts.append(Part(diamond(4), mat("blast"), at(Vector((0, 0, 0.16)) + d * 0.06, (0.055 * k, 0.03 * k, 0.42 * k), aim(d)), (0.98, 0, 0, 1), False))
    if 1 <= f <= 6:
        wt = (f - 1) / 5.5
        for i in range(6):
            a = i * math.tau / 6 + rnd.uniform(-0.2, 0.2)
            reach = rnd.uniform(0.14, 0.28) * ease_out(wt * 1.4)
            pos = Vector((math.cos(a) * reach, math.sin(a) * reach * 0.85, 0.16 + rnd.uniform(0.04, 0.22) * wt))
            r = rnd.uniform(0.11, 0.16) * (0.65 + 0.5 * ease_out(wt * 2)) * fade(wt, 0.45, 1.0)
            if r > 0.015:
                parts.append(Part(lumpy(200 + i, 0.22, 2), mat("fire"), at(pos, r), (max(0.0, 1.05 - wt * 1.25), 0, 0, 1)))
    if f <= 5:
        wt = f / 5.5
        for i in range(3):
            a = i * math.tau / 3 + 0.5
            reach = 0.18 + 0.36 * ease_out(wt)
            thick = 0.055 * (1.0 - 0.65 * wt)
            if thick > 0.008:
                rot = Matrix.Rotation(a, 3, "Z")
                parts.append(Part(arc_wisp(210 + i, 1.0 - 0.25 * wt, max(0.04, reach - thick), reach + thick * 0.5, 0.025),
                                  mat("blast"), at(Vector((0, 0, 0.04)), (1.0, 0.9, 1.0), rot), (0.95 - 0.45 * wt, 0, 0, 1), False))
    for i in range(5):
        a = i * math.tau / 5 + 0.3
        d = screen(math.cos(a), math.sin(a)).normalized()
        pos = Vector((0, 0, 0.14)) + d * (0.10 + 0.34 * ease_out(t))
        L = 0.20 * math.sin(math.pi * min(1.0, t * 1.08))
        w = 0.026 * fade(t, 0.55, 0.98)
        if L > 0.018 and w > 0.004:
            parts.append(Part(diamond(4), mat("blast"), at(pos - d * L * 0.4, (w, w * 0.6, L), aim(d)), (0.95 - t * 0.5, 0, 0, 1), False))
    return parts


def shieldwave(f: int, n: int) -> list[Part]:
    """방벽 전방 충격파(+X 방향, 런타임 회전): 각진 시안 방벽 초승달 + 내부 발광 호 + 금색 파편."""
    t = f / (n - 1)
    parts = []
    if f <= 6:
        wt = f / 7.0
        reach = 0.18 + 0.68 * ease_out(wt)
        thick = (0.17 - 0.11 * wt) * fade(wt, 0.65, 1.0)
        if thick > 0.012:
            ir = max(0.05, reach - thick * 0.6)
            orr = reach + thick * 0.6
            parts.append(Part(shield_arc(1.55 - 0.25 * wt, ir, orr, 0.075 * (1 - 0.4 * wt)),
                              mat("shield_solid"), at(Vector((0, 0, 0)), 1.0), (0, 0.04 * (1 - wt), 0, 1), True))
            parts.append(Part(shield_arc(1.15 - 0.20 * wt, max(0.04, ir - 0.04), max(0.08, orr - 0.06), 0.045),
                              mat("shield"), at(screen(-0.04, 0, 0.03), 1.0), (0.98 - wt * 0.45, 0, 0, 1), False))
    for i in range(4):
        ang = (i - 1.5) * 0.34
        d = screen(math.cos(ang), math.sin(ang))
        dist = 0.12 + 0.62 * ease_out(t)
        L = 0.18 * math.sin(math.pi * min(1.0, t * 1.12))
        w = 0.028 * fade(t, 0.55, 0.96)
        if L > 0.015 and w > 0.004:
            parts.append(Part(diamond(4), mat("prism"), at(d * dist, (w, w * 0.6, L), aim(d)), (0.92 - t * 0.4, 0, 0, 1), False))
    return parts


def shieldflash(f: int, n: int) -> list[Part]:
    """방벽 방패 섬광(명중·아군 버프 착지): 육각 코어 번쩍임 + 벌어지는 6개 육각 방패 변 + 꼭짓점 금색 섬광."""
    parts = []
    if f <= 1:
        k = 0.72 if f == 0 else 1.0
        parts.append(Part(gem(), mat("shield"), at(Vector((0, 0, 0)), 0.16 * k, Matrix.Rotation(0.4, 3, "Z")), (1.0, 0, 0, 1), False))
    if f <= 6:
        wt = f / 7.0
        r = 0.14 + 0.34 * ease_out(wt)
        bar_len = (0.96 * r) * fade(wt, 0.68, 1.0)
        bar_w = (1.1 - 0.65 * wt) * fade(wt, 0.62, 1.0)
        if bar_len > 0.03 and bar_w > 0.05:
            for i in range(6):
                ang = i * math.tau / 6
                mid = screen(math.cos(ang) * r, math.sin(ang) * r)
                # 육각형 변은 반지름 방향에 수직.
                tangent = screen(-math.sin(ang), math.cos(ang))
                parts.append(Part(hex_bar(), mat("shield_solid"),
                                  at(mid, (bar_w, bar_w, bar_len), aim(tangent)), (0, 0.06 * (1 - wt), 0, 1), True))
                # 꼭짓점 금색 섬광.
                ca = ang + math.pi / 6
                cd = screen(math.cos(ca), math.sin(ca))
                L = 0.15 * math.sin(math.pi * min(1.0, wt * 1.1))
                w = 0.025 * fade(wt, 0.55, 1.0)
                if L > 0.015 and w > 0.004:
                    parts.append(Part(diamond(4), mat("prism"), at(cd * (r * 1.12), (w, w * 0.55, L), aim(cd)), (0.95 - wt * 0.45, 0, 0, 1), False))
    return parts


def muzzle(f: int, n: int) -> list[Part]:
    """포구 섬광: 화면 오른쪽(+x)을 향한 꽃잎 섬광. 런타임에서 발사 방향으로 돌린다. 원점 = 포구."""
    k = (.62, 1.0, 1.04, .62)[f]
    heat = (1.0, .95, .62, .42)[f]
    parts = [Part(lumpy(160, .05, 2), mat("spark"), at(screen(.10, 0), .16 * k), (heat, 0, 0, 1), False)]
    for ang, length, width in ((0, .62, .10), (.62, .34, .07), (-.62, .34, .07), (1.25, .20, .05), (-1.25, .20, .05)):
        d = screen(math.cos(ang), math.sin(ang))
        L = length * k * (1.12 if f == 2 and ang == 0 else 1.0)
        parts.append(Part(diamond(5), mat("spark"), at(screen(.06, 0), (width * k, width * .55 * k, L), aim(d)), (heat * .95, 0, 0, 1), False))
    return parts


EFFECTS = [
    Effect("explosion", 12, 480, (0.5, 0.70), 1.6, (58, 41, 30), explosion, peak=3),
    Effect("smoke", 10, 256, (0.5, 0.80), 1.4, (58, 41, 30), smoke, peak=3),
    Effect("spark", 8, 192, (0.5, 0.5), 1.2, (120, 48, 12), spark, peak=1),
    Effect("shatter", 10, 256, (0.5, 0.62), 1.3, (24, 42, 76), shatter, peak=2),
    Effect("prism", 8, 224, (0.5, 0.5), 1.2, (110, 58, 10), prism, peak=2),
    Effect("dust", 8, 320, (0.5, 0.62), 1.2, (58, 41, 30), dust, peak=2),
    Effect("muzzle", 4, 160, (0.22, 0.5), 1.1, (120, 48, 12), muzzle, peak=1),
    Effect("launch", 8, 240, (0.5, 0.68), 1.1, (18, 66, 62), launch, peak=1),
    Effect("microblast", 8, 192, (0.5, 0.55), 1.2, (96, 38, 14), microblast, peak=1),
    Effect("shieldwave", 8, 224, (0.20, 0.5), 1.2, (20, 56, 86), shieldwave, peak=2),
    Effect("shieldflash", 8, 208, (0.5, 0.5), 1.2, (20, 56, 86), shieldflash, peak=1),
]


# ---------------------------------------------------------------- 렌더

def configure(scene: bpy.types.Scene, cols: int, frame_px: int, line_px: float, line_rgb, crease: bool) -> None:
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 32
    scene.render.film_transparent = True
    scene.render.filter_size = 1.2
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.compression = 60
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.resolution_x = frame_px * cols
    scene.render.resolution_y = frame_px
    scene.render.resolution_percentage = 100
    scene.render.use_freestyle = True
    scene.render.line_thickness_mode = "ABSOLUTE"
    outlined = bpy.data.collections.new(f"{scene.name}·외곽선")
    plain = bpy.data.collections.new(f"{scene.name}·빛")
    scene.collection.children.link(outlined)
    scene.collection.children.link(plain)
    settings = scene.view_layers[0].freestyle_settings
    settings.crease_angle = math.radians(70)
    line = settings.linesets[0] if settings.linesets else settings.linesets.new("이펙트 윤곽")
    line.select_silhouette = True
    line.select_border = False
    line.select_crease = crease
    line.select_by_collection = True
    line.collection = outlined
    style = bpy.data.linestyles.new(f"{scene.name}·선")
    style.color = tuple(lin(c) for c in line_rgb)
    style.thickness = line_px
    line.linestyle = style
    cam_data = bpy.data.cameras.new(f"{scene.name}·카메라")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = cols * frame_px / PX_PER_UNIT
    cam = bpy.data.objects.new(cam_data.name, cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.rotation_euler = (-CAMERA_RAY).to_track_quat("-Z", "Y").to_euler()
    cam.location = CAMERA_RAY * 40
    return outlined, plain


def render_effect(effect: Effect, out: Path) -> dict:
    started = time.monotonic()
    scene = bpy.data.scenes.new(effect.name)
    outlined, plain = configure(scene, effect.frames, effect.frame_px, effect.line_px, effect.line_rgb, effect.crease)
    unit = effect.frame_px / PX_PER_UNIT
    count = 0
    for f in range(effect.frames):
        cx = f - (effect.frames - 1) / 2
        offset = RIGHT * ((effect.anchor[0] - 0.5) * unit) + UP * ((0.5 - effect.anchor[1]) * unit)
        origin = RIGHT * (cx * unit) + offset
        for k, part in enumerate(effect.build(f, effect.frames)):
            if not part.mesh.materials:
                part.mesh.materials.append(part.material)
            obj = bpy.data.objects.new(f"{effect.name}.{f}.{k}", part.mesh)
            (outlined if part.outline else plain).objects.link(obj)
            obj.matrix_world = Matrix.Translation(origin) @ part.matrix
            obj.material_slots[0].link = "OBJECT"
            obj.material_slots[0].material = part.material
            obj.color = part.color
            count += 1
    path = out / f"{effect.name}.png"
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True, scene=scene.name)
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.scenes.remove(scene)
    seconds = round(time.monotonic() - started, 2)
    print(f"[vfx3d] {effect.name}: {effect.frames}프레임 · 물체 {count}개 · {seconds}s")
    return {"file": path.name, "frames": effect.frames, "framePx": effect.frame_px,
            "anchor": list(effect.anchor), "peak": effect.peak, "seconds": seconds}


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", default="")
    args = ap.parse_args(argv)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    only = {s for s in args.only.split(",") if s}
    layout_path = out / "layout.json"
    layout = json.loads(layout_path.read_text()) if layout_path.exists() else {}
    layout.setdefault("effects", {})
    layout["texelPerWorld"] = TEXEL_PER_WORLD
    layout["pxPerUnit"] = PX_PER_UNIT
    for effect in EFFECTS:
        if only and effect.name not in only:
            continue
        layout["effects"][effect.name] = render_effect(effect, out)
    layout["order"] = [e.name for e in EFFECTS]
    layout_path.write_text(json.dumps(layout, ensure_ascii=False, indent=2) + "\n")


main()
