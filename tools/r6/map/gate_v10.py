"""V10 최종 관문(요새 성문) 고디테일 3D 빌더 및 주/야간 2x 슈퍼샘플 렌더러.

실행 예:
  /Applications/Blender.app/Contents/MacOS/Blender -b -t 6 --python-exit-code 1 \
    -P tools/r6/map/gate_v10.py -- --out asset-source/r6/map-v10
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import biomes_v9 as v9
import scene_v9 as render
from biomes_v10 import Plateau

OUT = v9.ROOT / "asset-source/r6/map-v10"


def _add_rot_box(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    w: float,
    h: float,
    z0: float,
    z1: float,
    yaw_rad: float,
    mat_idx: int,
    bevel: float = 0.014,
    segments: int = 2,
):
    """중심 (cx, cy), Z 범위 [z0, z1]에 수평 회전(yaw_rad)이 적용된 모따기 상자를 추가한다."""
    cz = (z0 + z1) * 0.5
    sx, sy, sz = w, h, z1 - z0
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    edges = list({e for v in verts for e in v.link_edges})
    faces = list({f for v in verts for f in v.link_faces})
    rot = Matrix.Rotation(yaw_rad, 3, "Z")
    for v in verts:
        p = rot @ Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
        v.co.x = p.x + cx
        v.co.y = p.y - cy
        v.co.z = p.z + cz
    for f in faces:
        f.material_index = mat_idx
        f.smooth = True
    extra = []
    if bevel > 0.0:
        bev = bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=min(bevel, sx * 0.25, sy * 0.25, sz * 0.25),
            segments=segments,
            affect="EDGES",
            clamp_overlap=True,
        )
        extra = bev.get("faces", [])
    for f in (*faces, *extra):
        if f.is_valid:
            f.material_index = mat_idx
            f.smooth = True


def _add_hipped_roof(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    w_bot: float,
    h_bot: float,
    w_top: float,
    h_top: float,
    z0: float,
    z1: float,
    mat_idx: int,
):
    """사각 모임지붕(첨탑 지붕) 절두체를 추가한다."""
    hb = [
        bm.verts.new(v9.xyz(cx - w_bot * 0.5, cy - h_bot * 0.5, z0)),
        bm.verts.new(v9.xyz(cx + w_bot * 0.5, cy - h_bot * 0.5, z0)),
        bm.verts.new(v9.xyz(cx + w_bot * 0.5, cy + h_bot * 0.5, z0)),
        bm.verts.new(v9.xyz(cx - w_bot * 0.5, cy + h_bot * 0.5, z0)),
    ]
    ht = [
        bm.verts.new(v9.xyz(cx - w_top * 0.5, cy - h_top * 0.5, z1)),
        bm.verts.new(v9.xyz(cx + w_top * 0.5, cy - h_top * 0.5, z1)),
        bm.verts.new(v9.xyz(cx + w_top * 0.5, cy + h_top * 0.5, z1)),
        bm.verts.new(v9.xyz(cx - w_top * 0.5, cy + h_top * 0.5, z1)),
    ]
    for i in range(4):
        ni = (i + 1) % 4
        f = bm.faces.new((hb[i], hb[ni], ht[ni], ht[i]))
        f.material_index = mat_idx
        f.smooth = False
    ft = bm.faces.new(ht)
    ft.material_index = mat_idx
    ft.smooth = False
    fb = bm.faces.new(list(reversed(hb)))
    fb.material_index = mat_idx


def _add_banner(
    bm: bmesh.types.BMesh,
    x: float,
    y: float,
    z_base: float,
    pole_h: float,
    flag_len: float,
    flag_h: float,
    mat_pole: int,
    mat_flag: int,
    mat_gold: int,
    dir_x: float = 0.82,
    dir_y: float = -0.57,
):
    """단조 깃대·금색 첨두·물결치는 왕실 깃발을 추가한다."""
    v9._add_cylinder_prism(bm, x, y, z_base, z_base + pole_h, 0.026, 0.018, 8, mat_pole, smooth=True)
    v9._add_cylinder_prism(bm, x, y, z_base + pole_h - 0.02, z_base + pole_h + 0.075, 0.045, 0.008, 8, mat_gold, smooth=True)
    v9._add_bevel_box(bm, x, y, 0.065, 0.065, z_base + pole_h - 0.045, z_base + pole_h - 0.01, mat_gold, bevel=0.007, segments=2)

    z_top = z_base + pole_h - 0.05
    z_bot = z_top - flag_h
    norm_x, norm_y = -dir_y, dir_x
    steps = 5
    thick = 0.014
    prev_top = prev_bot = None
    for i in range(steps + 1):
        t = i / steps
        dist = t * flag_len
        wave = math.sin(t * math.pi * 1.45) * 0.05 * t
        taper = 1.0 - 0.24 * t
        mid_z = (z_top + z_bot) * 0.5 - 0.035 * (t ** 1.6)
        half_z = flag_h * 0.5 * taper
        px = x + dir_x * dist + norm_x * wave
        py = y + dir_y * dist + norm_y * wave
        vt_f = bm.verts.new(v9.xyz(px + norm_x * thick, py + norm_y * thick, mid_z + half_z))
        vb_f = bm.verts.new(v9.xyz(px + norm_x * thick, py + norm_y * thick, mid_z - half_z))
        vt_b = bm.verts.new(v9.xyz(px - norm_x * thick, py - norm_y * thick, mid_z + half_z))
        vb_b = bm.verts.new(v9.xyz(px - norm_x * thick, py - norm_y * thick, mid_z - half_z))
        if prev_top is not None:
            pt_f, pt_b = prev_top
            pb_f, pb_b = prev_bot
            for verts, mi in (
                ((pt_f, vt_f, vb_f, pb_f), mat_flag),
                ((vt_b, pt_b, pb_b, vb_b), mat_flag),
                ((pt_b, vt_b, vt_f, pt_f), mat_gold),
                ((pb_f, vb_f, vb_b, pb_b), mat_gold),
            ):
                f = bm.faces.new(verts)
                f.material_index = mi
                f.smooth = True
        prev_top = (vt_f, vt_b)
        prev_bot = (vb_f, vb_b)
    if prev_top is not None:
        f_end = bm.faces.new((prev_top[0], prev_top[1], prev_bot[1], prev_bot[0]))
        f_end.material_index = mat_flag


def _add_brazier(
    bm: bmesh.types.BMesh,
    x: float,
    y: float,
    z: float,
    mat_iron: int,
    mat_flame: int,
    scale: float = 1.0,
):
    """단조 철제 화로 받침·그릇·타오르는 불꽃을 추가한다."""
    s = scale
    v9._add_cylinder_prism(bm, x, y, z, z + 0.075 * s, 0.090 * s, 0.062 * s, 8, mat_iron, smooth=False)
    v9._add_cylinder_prism(bm, x, y, z + 0.065 * s, z + 0.145 * s, 0.072 * s, 0.125 * s, 8, mat_iron, smooth=False)
    v9._add_cylinder_prism(bm, x, y, z + 0.13 * s, z + 0.23 * s, 0.088 * s, 0.020 * s, 7, mat_flame, smooth=True)
    v9._add_cylinder_prism(bm, x + 0.014 * s, y - 0.01 * s, z + 0.165 * s, z + 0.275 * s, 0.048 * s, 0.008 * s, 6, mat_flame, smooth=True)


def _add_merlons_ring(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    half_x: float,
    half_y: float,
    z0: float,
    z1: float,
    merlon_w: float,
    mat_stone: int,
    mat_cap: int,
    skip_sides: tuple[str, ...] = (),
):
    """성탑/성벽 상단 흉벽(여장·총안) 링과 갓돌을 배치한다."""
    def place(mx: float, my: float, sx: float, sy: float):
        v9._add_bevel_box(bm, mx, my, sx, sy, z0, z1 - 0.018, mat_stone, bevel=0.012, segments=2)
        v9._add_bevel_box(bm, mx, my, sx + 0.022, sy + 0.022, z1 - 0.020, z1 + 0.010, mat_cap, bevel=0.009, segments=2)

    for sx_sign in (-1, 1):
        for sy_sign in (-1, 1):
            place(cx + sx_sign * half_x, cy + sy_sign * half_y, merlon_w, merlon_w)
    if "west" not in skip_sides:
        place(cx - half_x, cy, merlon_w * 0.9, merlon_w * 1.05)
    if "east" not in skip_sides:
        place(cx + half_x, cy, merlon_w * 0.9, merlon_w * 1.05)
    if "north" not in skip_sides:
        place(cx, cy - half_y, merlon_w * 1.05, merlon_w * 0.9)
    if "south" not in skip_sides:
        place(cx, cy + half_y, merlon_w * 1.05, merlon_w * 0.9)


def build_gate_materials_v10(theme: str) -> list[bpy.types.Material]:
    """4개 바이옴과 낮/밤 모두에서 조화를 이루는 요새 성문 전용 PBR 재질 목록을 만든다."""
    dark = theme == "dark"
    if not dark:
        stone_main = render._make_stone_mat_v9(
            "V10_성문주석_낮", (196, 200, 196), rough_range=(0.58, 0.82),
            noise_scale=26.0, noise_amp=0.09, bump_strength=0.22, bevel_r=0.012, crack_strength=0.09,
        )
        stone_dark = render._make_stone_mat_v9(
            "V10_성문기단_낮", (78, 89, 98), rough_range=(0.64, 0.86),
            noise_scale=30.0, noise_amp=0.10, bump_strength=0.22, bevel_r=0.011, crack_strength=0.08,
        )
        stone_trim = render._make_stone_mat_v9(
            "V10_성문테두리_낮", (152, 160, 166), rough_range=(0.56, 0.78),
            noise_scale=28.0, noise_amp=0.08, bump_strength=0.18, bevel_r=0.012, crack_strength=0.07,
        )
        roof_slate = render._make_stone_mat_v9(
            "V10_성문지붕_낮", (56, 72, 86), rough_range=(0.50, 0.72),
            noise_scale=34.0, noise_amp=0.08, bump_strength=0.16, bevel_r=0.010, crack_strength=0.05,
        )
        wood_door = render._make_pbr_mat(
            "V10_성문문짝_낮", (150, 96, 56), roughness=0.72, specular=0.22, noise_scale=36.0, noise_amp=0.12, bevel_r=0.008,
        )
        iron_metal = render._make_pbr_mat(
            "V10_성문흑철_낮", (62, 72, 84), roughness=0.40, specular=0.56, noise_scale=30.0, noise_amp=0.07, bevel_r=0.006,
        )
        gold_trim = render._make_pbr_mat(
            "V10_성문황동_낮", (228, 170, 56), roughness=0.34, specular=0.62, noise_scale=24.0, noise_amp=0.06, bevel_r=0.006,
        )
        banner_red = render._make_pbr_mat(
            "V10_성문깃발_낮", (202, 62, 46), roughness=0.74, specular=0.15, noise_scale=20.0, noise_amp=0.08,
        )
        flame_emit = render._make_pbr_mat(
            "V10_성문불꽃_낮", (255, 178, 66), roughness=0.25, emit_rgb=(255, 168, 52), emit_strength=3.6,
        )
        teal_rune = render._make_pbr_mat(
            "V10_성문룬_낮", (96, 236, 224), roughness=0.25, emit_rgb=(110, 244, 234), emit_strength=2.4,
        )
        portal_veil = render._make_pbr_mat(
            "V10_성문포털_낮", (102, 240, 232), roughness=0.22, emit_rgb=(116, 248, 238), emit_strength=2.5, alpha=0.66,
        )
        recess_dark = render._make_pbr_mat(
            "V10_성문음영_낮", (24, 30, 38), roughness=0.92, specular=0.05, noise_scale=20.0, noise_amp=0.04,
        )
    else:
        stone_main = render._make_stone_mat_v9(
            "V10_성문주석_밤", (112, 128, 148), rough_range=(0.58, 0.82),
            noise_scale=26.0, noise_amp=0.10, bump_strength=0.22, bevel_r=0.012, crack_strength=0.09,
        )
        stone_dark = render._make_stone_mat_v9(
            "V10_성문기단_밤", (46, 58, 74), rough_range=(0.64, 0.86),
            noise_scale=30.0, noise_amp=0.10, bump_strength=0.22, bevel_r=0.011, crack_strength=0.08,
        )
        stone_trim = render._make_stone_mat_v9(
            "V10_성문테두리_밤", (84, 100, 118), rough_range=(0.56, 0.78),
            noise_scale=28.0, noise_amp=0.09, bump_strength=0.18, bevel_r=0.012, crack_strength=0.07,
        )
        roof_slate = render._make_stone_mat_v9(
            "V10_성문지붕_밤", (34, 48, 68), rough_range=(0.50, 0.72),
            noise_scale=34.0, noise_amp=0.08, bump_strength=0.16, bevel_r=0.010, crack_strength=0.05,
        )
        wood_door = render._make_pbr_mat(
            "V10_성문문짝_밤", (96, 62, 42), roughness=0.72, specular=0.22, noise_scale=36.0, noise_amp=0.12, bevel_r=0.008,
        )
        iron_metal = render._make_pbr_mat(
            "V10_성문흑철_밤", (42, 52, 66), roughness=0.40, specular=0.56, noise_scale=30.0, noise_amp=0.07, bevel_r=0.006,
        )
        gold_trim = render._make_pbr_mat(
            "V10_성문황동_밤", (194, 140, 48), roughness=0.34, specular=0.62, noise_scale=24.0, noise_amp=0.06, bevel_r=0.006,
        )
        banner_red = render._make_pbr_mat(
            "V10_성문깃발_밤", (138, 48, 40), roughness=0.74, specular=0.15, noise_scale=20.0, noise_amp=0.08,
        )
        flame_emit = render._make_pbr_mat(
            "V10_성문불꽃_밤", (255, 176, 58), roughness=0.20, emit_rgb=(255, 158, 42), emit_strength=5.4,
        )
        teal_rune = render._make_pbr_mat(
            "V10_성문룬_밤", (96, 240, 230), roughness=0.22, emit_rgb=(112, 248, 240), emit_strength=3.2,
        )
        portal_veil = render._make_pbr_mat(
            "V10_성문포털_밤", (102, 244, 236), roughness=0.20, emit_rgb=(114, 250, 242), emit_strength=3.2, alpha=0.74,
        )
        recess_dark = render._make_pbr_mat(
            "V10_성문음영_밤", (14, 18, 26), roughness=0.92, specular=0.05, noise_scale=20.0, noise_amp=0.04,
        )

    for m, metal in ((iron_metal, 0.72), (gold_trim, 0.68)):
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                n.inputs["Metallic"].default_value = metal

    return [
        stone_main,   # 0
        stone_dark,   # 1
        stone_trim,   # 2
        roof_slate,   # 3
        wood_door,    # 4
        iron_metal,   # 5
        gold_trim,    # 6
        banner_red,   # 7
        flame_emit,   # 8
        teal_rune,    # 9
        portal_veil,  # 10
        recess_dark,  # 11
    ]


def build_gate_v10(theme: str = "day") -> tuple[bpy.types.Object, bpy.types.Object, list[tuple[str, tuple[float, float, float], float, tuple[float, float, float]]]]:
    """V10 최종 관문(요새 성문) 앞/뒤 2패스 메쉬와 국소 광원 목록을 생성한다.

    배치 계약(1칸 = 52 world px, overview = [135..865] × [43..497]):
      - 합집합 폭 2.6~3.0칸(목표 ~2.85칸), 합집합 높이 2.2~2.6칸(목표 ~2.45칸) — 대장 t4(2.0칸)보다 확실히 높음.
      - 설치대 s14(13.5,5.5)·s20(14.5,8.5)·s10(14.5,3.5) 0px 침범.
      - 하단 overview 경계(497) 비잘림.
      - gateBack 3x 크롭 ≤ 1024×512 POT(2.67MiB), gateFront 3x 크롭 ≤ 256×512 POT(0.67MiB).
    """
    gate_mats = build_gate_materials_v10(theme)
    col_back = bpy.data.collections.new("gate_back")
    col_front = bpy.data.collections.new("gate_front")
    bpy.context.scene.collection.children.link(col_back)
    bpy.context.scene.collection.children.link(col_front)

    # 기준점: 도로 끝 출구 중심 (gx=15.04, gy=7.50 -> s14 하단 413 및 s20 우측 673 완전 비침범)
    gx, gy = 15.04, 7.50
    box = v9._add_bevel_box

    # =========================================================================
    # 1) GATE BACK (북측 주망루 + 동북 성벽 날개 + 뒤쪽 문기둥 + 두꺼운 쌍문짝 + 포털 막)
    # =========================================================================
    bm_back = bmesh.new()

    # 1-a. 도로 입구 바닥 문지방 석판 + 청록 방향 화살표 3개 (x=14.42..15.22)
    box(bm_back, gx - 0.04, gy, 0.34, 0.94, -0.03, 0.026, 1, bevel=0.012, segments=2)
    box(bm_back, gx + 0.16, gy, 0.24, 0.88, -0.03, 0.022, 2, bevel=0.010, segments=2)
    for i in range(3):
        p = gx - 0.56 + i * 0.16
        pts = [
            (p, gy - 0.105),
            (p + 0.10, gy),
            (p, gy + 0.105),
            (p + 0.06, gy + 0.105),
            (p + 0.165, gy),
            (p + 0.06, gy - 0.105),
        ]
        f = bm_back.faces.new([bm_back.verts.new(v9.xyz(u, v, 0.014)) for u, v in pts])
        f.material_index = 9

    # 1-b. 북측(뒤쪽) 문기둥 & 부벽 (x=15.04, y=7.02, z=-0.08..0.88 -> s14 완전 회피)
    py_back = gy - 0.48
    box(bm_back, gx, py_back, 0.48, 0.30, -0.08, 0.12, 1, bevel=0.020, segments=3)
    for k, (z0, z1) in enumerate(((0.12, 0.36), (0.365, 0.60), (0.605, 0.84))):
        box(bm_back, gx, py_back, 0.38 - k * 0.012, 0.24, z0, z1, 0 if k != 1 else 2, bevel=0.018, segments=3)
    box(bm_back, gx - 0.16, py_back + 0.08, 0.06, 0.06, 0.16, 0.76, 9, bevel=0.008, segments=2)

    # 1-c. 두꺼운 철제 띠 쌍문짝(카메라 +x/+y 방향에서도 참나무 판재·단조 철띠·황동 고리가 뚜렷하게 보이도록 반열림 배치)
    # 북측 문짝(힌지 gx+0.10, gy-0.38 -> +x 안쪽으로 ~26도 열려 문 안쪽 청록 포털을 감싼다)
    _add_rot_box(bm_back, gx + 0.22, gy - 0.24, 0.11, 0.36, 0.02, 0.78, -0.44, 4, bevel=0.012, segments=2)
    for hz in (0.14, 0.40, 0.65):
        _add_rot_box(bm_back, gx + 0.23, gy - 0.24, 0.13, 0.34, hz, hz + 0.055, -0.44, 5, bevel=0.006, segments=2)
    # 황동 손잡이 고리 & 문장 보스
    _add_rot_box(bm_back, gx + 0.27, gy - 0.13, 0.14, 0.08, 0.35, 0.47, -0.44, 6, bevel=0.008, segments=2)

    # 남측 문짝(힌지 gx+0.10, gy+0.38 -> +x 안쪽으로 ~26도 열림)
    _add_rot_box(bm_back, gx + 0.22, gy + 0.24, 0.11, 0.36, 0.02, 0.78, 0.44, 4, bevel=0.012, segments=2)
    for hz in (0.14, 0.40, 0.65):
        _add_rot_box(bm_back, gx + 0.23, gy + 0.24, 0.13, 0.34, hz, hz + 0.055, 0.44, 5, bevel=0.006, segments=2)
    _add_rot_box(bm_back, gx + 0.27, gy + 0.13, 0.14, 0.08, 0.35, 0.47, 0.44, 6, bevel=0.008, segments=2)

    # 성문 개구부 안쪽 어두운 석재 볼트 테두리(상부만 덮어 통로를 막지 않는다!) + 청록 에너지 포털 장막
    box(bm_back, gx + 0.24, gy, 0.42, 0.90, 0.76, 0.88, 1, bevel=0.014, segments=2)
    f_portal = bm_back.faces.new([
        bm_back.verts.new(v9.xyz(gx + 0.26, gy - 0.32, 0.02)),
        bm_back.verts.new(v9.xyz(gx + 0.26, gy + 0.32, 0.02)),
        bm_back.verts.new(v9.xyz(gx + 0.26, gy + 0.32, 0.76)),
        bm_back.verts.new(v9.xyz(gx + 0.26, gy - 0.32, 0.76)),
    ])
    f_portal.material_index = 10

    # 아치 상단에서 북측 대망루로 이어지는 공중 회랑 교량(z=0.78..0.94만 이어 통로를 완전히 열어 둔다!)
    box(bm_back, 15.36, 7.22, 0.48, 0.66, 0.78, 0.90, 0, bevel=0.016, segments=2)
    box(bm_back, 15.36, 7.22, 0.52, 0.70, 0.89, 0.95, 2, bevel=0.012, segments=2)
    # 북측 문기둥 뒤쪽 지지 부벽(도로 밖 y=6.92에만 배치해 통로 비침범)
    box(bm_back, 15.42, 6.94, 0.40, 0.28, -0.10, 0.80, 1, bevel=0.018, segments=2)

    # 1-d. 북측 대망루(주 성탑) — s14(724)와 s10(779) 사이의 완전 개방 회랑!
    # 최상단 z=1.94 -> worldY ≈ 370 (총 성문 높이 ~2.41칸, gateBack 3x ≤ 506px -> POT 1024×512!)
    ntx, nty = 15.58, 6.48
    box(bm_back, ntx, nty, 0.94, 0.90, -0.14, 0.08, 1, bevel=0.024, segments=3)
    box(bm_back, ntx, nty, 0.84, 0.82, 0.08, 0.24, 1, bevel=0.022, segments=3)
    for dx in (-0.40, 0.40):
        for dy in (-0.39, 0.39):
            box(bm_back, ntx + dx, nty + dy, 0.20, 0.20, -0.10, 0.60, 1, bevel=0.018, segments=2)
    box(bm_back, ntx, nty, 0.72, 0.72, 0.24, 0.68, 0, bevel=0.022, segments=3)
    box(bm_back, ntx, nty, 0.77, 0.77, 0.66, 0.74, 2, bevel=0.014, segments=2)
    box(bm_back, ntx, nty, 0.68, 0.68, 0.74, 1.12, 0, bevel=0.020, segments=3)
    # 카메라 정면(+x, +y) 및 전장 방향(-x) 깊은 총안과 성문 문장 방패
    box(bm_back, ntx - 0.345, nty, 0.05, 0.11, 0.80, 1.04, 11, bevel=0.005, segments=1)
    box(bm_back, ntx, nty + 0.345, 0.11, 0.05, 0.80, 1.04, 11, bevel=0.005, segments=1)
    box(bm_back, ntx + 0.345, nty, 0.05, 0.11, 0.80, 1.04, 11, bevel=0.005, segments=1)
    # 카메라 방향(+y) 황동·청록 성채 문장
    box(bm_back, ntx, nty + 0.36, 0.22, 0.05, 0.40, 0.60, 6, bevel=0.008, segments=2)
    box(bm_back, ntx, nty + 0.375, 0.12, 0.04, 0.45, 0.55, 9, bevel=0.006, segments=2)

    box(bm_back, ntx, nty, 0.78, 0.78, 1.10, 1.18, 2, bevel=0.016, segments=2)
    box(bm_back, ntx, nty, 0.84, 0.84, 1.17, 1.25, 1, bevel=0.016, segments=2)
    _add_merlons_ring(bm_back, ntx, nty, 0.36, 0.36, 1.25, 1.38, 0.14, 0, 2)

    _add_hipped_roof(bm_back, ntx, nty, 0.70, 0.70, 0.14, 0.14, 1.34, 1.62, 3)
    box(bm_back, ntx, nty, 0.17, 0.17, 1.60, 1.66, 6, bevel=0.009, segments=2)

    _add_banner(bm_back, ntx, nty, 1.63, 0.27, 0.44, 0.17, 5, 7, 6, dir_x=0.80, dir_y=-0.60)
    _add_brazier(bm_back, ntx - 0.33, nty + 0.33, 1.25, 5, 8, scale=0.88)

    # 1-e. 동북측 성벽 날개 & 외곽 보루 (x=16.08..16.42, y=6.04..6.56 — s10 아래 안전 여유, 지면에 착지!)
    wx, wy = 16.08, 6.24
    box(bm_back, wx, wy, 0.82, 0.56, -0.18, 0.12, 1, bevel=0.022, segments=3)
    box(bm_back, wx, wy, 0.74, 0.48, 0.12, 0.74, 0, bevel=0.020, segments=3)
    box(bm_back, wx, wy, 0.80, 0.54, 0.72, 0.81, 2, bevel=0.014, segments=2)
    # 성벽 끝단 작은 각루(보루)
    bx2, by2 = 16.32, 6.12
    box(bm_back, bx2, by2, 0.44, 0.46, -0.18, 0.14, 1, bevel=0.020, segments=3)
    box(bm_back, bx2, by2, 0.36, 0.38, 0.14, 0.86, 0, bevel=0.018, segments=3)
    box(bm_back, bx2, by2, 0.42, 0.44, 0.84, 0.92, 2, bevel=0.014, segments=2)
    _add_merlons_ring(bm_back, bx2, by2, 0.15, 0.16, 0.92, 1.04, 0.10, 0, 2)
    for ox in (-0.14, 0.08):
        box(bm_back, wx + ox, wy + 0.20, 0.13, 0.11, 0.81, 0.93, 0, bevel=0.010, segments=2)
        box(bm_back, wx + ox, wy + 0.20, 0.15, 0.13, 0.92, 0.95, 2, bevel=0.008, segments=2)
    _add_banner(bm_back, bx2, by2, 0.92, 0.30, 0.32, 0.14, 5, 7, 6, dir_x=0.84, dir_y=-0.54)

    back_obj = v9._link_bmesh(bm_back, "V10_성문뒤", gate_mats, col_back, smooth=True)

    # =========================================================================
    # 2) GATE FRONT (남측 전방 보루 망루 + 아치 상인방·쐐기돌·흉벽 교량 — 적이 이 뒤로 통과!)
    # =========================================================================
    bm_front = bmesh.new()

    # 2-a. 남측(앞쪽) 문기둥 (x=15.04, y=7.96, z=-0.06..0.84 -> s20 우측 및 하단 497 완전 비침범!)
    py_front = gy + 0.46
    box(bm_front, gx, py_front, 0.46, 0.28, -0.06, 0.12, 1, bevel=0.020, segments=3)
    for k, (z0, z1) in enumerate(((0.12, 0.36), (0.365, 0.60), (0.605, 0.84))):
        box(bm_front, gx, py_front, 0.38 - k * 0.012, 0.24, z0, z1, 0 if k != 1 else 2, bevel=0.018, segments=3)
    box(bm_front, gx - 0.16, py_front - 0.07, 0.06, 0.06, 0.16, 0.76, 9, bevel=0.008, segments=2)

    # 2-b. 아치 상인방(5단 쐐기돌 + 대형 키스톤 + 청록 방어 문장 + 상부 흉벽)
    # 상단 z <= 1.06 (worldY >= 421 > s14 하단 413!) -> s14 0px 침범 보장!
    for oy, z0, z1, mat_i in (
        (-0.40, 0.74, 0.90, 0),
        (-0.21, 0.79, 0.94, 2),
        (0.00, 0.81, 0.98, 0),
        (0.21, 0.79, 0.94, 2),
        (0.40, 0.74, 0.90, 0),
    ):
        box(bm_front, gx + 0.02, gy + oy, 0.40, 0.24, z0, z1, mat_i, bevel=0.018, segments=3)
    # 중앙 대형 쐐기돌(키스톤) + 황동 테두리 + 청록 핵심 룬
    box(bm_front, gx - 0.02, gy, 0.44, 0.28, 0.79, 1.01, 2, bevel=0.020, segments=3)
    box(bm_front, gx - 0.20, gy, 0.06, 0.19, 0.83, 0.99, 6, bevel=0.008, segments=2)
    box(bm_front, gx - 0.22, gy, 0.05, 0.11, 0.86, 0.96, 9, bevel=0.006, segments=2)
    # 아치 위 흉벽 갓돌 + 여장 (북쪽 끝을 gy-0.28로 당겨 s14 하단 0px 침범!)
    box(bm_front, gx + 0.04, gy + 0.04, 0.42, 0.94, 0.90, 0.96, 1, bevel=0.012, segments=2)
    for oy in (-0.28, 0.04, 0.36):
        box(bm_front, gx - 0.06, gy + oy, 0.11, 0.15, 0.96, 1.03, 0, bevel=0.010, segments=2)
        box(bm_front, gx - 0.06, gy + oy, 0.13, 0.17, 1.02, 1.045, 2, bevel=0.007, segments=2)

    # 2-c. 남측 전방 보루 망루 (x=15.32, y=7.96 — s20 우측 clear, 하단 worldY ≈ 491 <= 497!)
    stx, sty = 15.32, 7.96
    box(bm_front, stx, sty, 0.58, 0.48, -0.06, 0.12, 1, bevel=0.020, segments=3)
    box(bm_front, stx, sty, 0.50, 0.42, 0.12, 0.26, 1, bevel=0.018, segments=3)
    for dx in (-0.24, 0.24):
        box(bm_front, stx + dx, sty + 0.20, 0.14, 0.14, -0.04, 0.52, 1, bevel=0.014, segments=2)
    box(bm_front, stx, sty, 0.48, 0.40, 0.26, 0.84, 0, bevel=0.020, segments=3)
    box(bm_front, stx, sty, 0.52, 0.44, 0.54, 0.61, 2, bevel=0.012, segments=2)
    box(bm_front, stx - 0.245, sty, 0.04, 0.09, 0.64, 0.79, 11, bevel=0.004, segments=1)
    box(bm_front, stx, sty + 0.205, 0.09, 0.04, 0.64, 0.79, 11, bevel=0.004, segments=1)
    box(bm_front, stx, sty, 0.56, 0.48, 0.83, 0.91, 2, bevel=0.014, segments=2)
    _add_merlons_ring(bm_front, stx, sty, 0.22, 0.18, 0.91, 1.03, 0.11, 0, 2)
    # 남측 망루 꼭대기 타오르는 화로 + 보조 깃발
    _add_brazier(bm_front, stx - 0.06, sty + 0.03, 0.91, 5, 8, scale=0.84)
    _add_banner(bm_front, stx + 0.15, sty - 0.08, 0.91, 0.30, 0.32, 0.15, 5, 7, 6, dir_x=0.82, dir_y=-0.57)

    front_obj = v9._link_bmesh(bm_front, "V10_성문앞", gate_mats, col_front, smooth=True)

    # 화로 2곳 + 포털 내부(문짝 조명을 겸한) 국소 광원
    gate_lights = [
        ("V10_북망루화로광", (ntx - 0.33, -(nty + 0.33), 1.50), 32.0 if theme == "dark" else 8.0, (1.0, 0.56, 0.16)),
        ("V10_남망루화로광", (stx - 0.06, -(sty + 0.03), 1.16), 34.0 if theme == "dark" else 8.0, (1.0, 0.56, 0.16)),
        ("V10_성문포털광", (gx + 0.32, -gy, 0.44), 56.0 if theme == "dark" else 24.0, (0.34, 0.96, 0.92)),
        ("V10_문짝보조광", (gx + 0.48, -(gy + 0.24), 0.48), 22.0 if theme == "dark" else 18.0, (1.0, 0.86, 0.66)),
    ]
    return back_obj, front_obj, gate_lights


def render_gate_v10(out: Path, themes: tuple[str, ...] = ("day", "dark"), samples_day: int = 32, samples_dark: int = 40):
    """V10 최종 관문 앞/뒤 2패스를 주간·야간 6144×3822 2x 슈퍼샘플 RGBA로 렌더한다."""
    guides = out / "guides"
    guides.mkdir(parents=True, exist_ok=True)
    ov = v9.SPEC["overview"]
    ov_center = (ov["x"] + ov["width"] / 2.0, ov["y"] + ov["height"] / 2.0)
    ground = Plateau("meadow")

    for theme in themes:
        sc = render._setup_camera_scene_v9(
            *v9.V9_SUPERSAMPLE_SIZE,
            ov["width"],
            ov["height"],
            (7.5, -4.5, 0),
            v9.SPEC["center"],
            frame_center=ov_center,
            transparent=True,
            samples=samples_day if theme == "day" else samples_dark,
            agx=True,
            exposure=0.08 if theme == "day" else 0.18,
        )
        sc.cycles.adaptive_threshold = 0.022
        sc.render.film_transparent = True
        sc.render.image_settings.color_mode = "RGBA"
        # 성문이 놓이는 우하단 영역만 렌더하되 출력 해상도는 6144×3822 전체 좌표를 유지한다(use_crop_to_border=False).
        sc.render.use_border = True
        sc.render.use_crop_to_border = False
        sc.render.border_min_x = 0.64
        sc.render.border_max_x = 1.00
        sc.render.border_min_y = 0.00
        sc.render.border_max_y = 0.48

        render._setup_world_and_lights_v9(sc, theme, ground.sculpt, "meadow", lambda x, y, _: ground.at(x, y))
        sun = bpy.data.lights["V9_주광"]
        if theme == "day":
            sun.color = (1.0, 0.92, 0.80)
            sun.angle = 0.086
        else:
            sky = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
            sky.inputs["Strength"].default_value = 0.78

        back_obj, front_obj, gate_lights = build_gate_v10(theme)
        for name, loc, energy, col in gate_lights:
            pt = bpy.data.lights.new(name, type="POINT")
            pt.color = col
            pt.energy = energy
            pt.shadow_soft_size = 0.18
            po = bpy.data.objects.new(name, pt)
            po.location = loc
            sc.collection.objects.link(po)

        suffix = "" if theme == "day" else "-dark"

        back_obj.hide_render = False
        front_obj.hide_render = True
        sc.render.filepath = str(guides / f"gate-back{suffix}-3x_ss.png")
        bpy.ops.render.render(write_still=True)

        back_obj.hide_render = True
        front_obj.hide_render = False
        sc.render.filepath = str(guides / f"gate-front{suffix}-3x_ss.png")
        bpy.ops.render.render(write_still=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--theme", choices=("day", "dark"), nargs="+", default=["day", "dark"])
    parser.add_argument("--samples-day", type=int, default=32)
    parser.add_argument("--samples-dark", type=int, default=40)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
    render_gate_v10(args.out.resolve(), tuple(args.theme), args.samples_day, args.samples_dark)


if __name__ == "__main__":
    main()
