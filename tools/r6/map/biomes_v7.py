"""V7 Blender 5.2.3 LTS 세라믹 미니어처 디오라마 지형·성문·소품 메쉬 및 바이옴 빌더."""

from __future__ import annotations

import json
import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parents[3]
SPEC = json.loads((ROOT / "src/game/r6/mapProjection.json").read_text())
MAPS = json.loads((ROOT / "docs/contracts/maps.candidate.v0.4.json").read_text())["maps"]
PLATEAU = next(m for m in MAPS if m["id"] == "garden_u")

CAMERA_RAY = Vector(SPEC["cameraRay"]).normalized()
PPC = SPEC["pixelsPerCell"]
RIGHT = Vector((0, 0, 1)).cross(CAMERA_RAY).normalized()
BACK = Vector((CAMERA_RAY.x, CAMERA_RAY.y, 0)).normalized()
LIGHT_DIR = (CAMERA_RAY * 0.27 - RIGHT * 0.74 + Vector((0, 0, 0.72))).normalized()
WORLD_LOGICAL = (960, 576)
V7_HIGH_SIZE = (2048, 1274)

# 도로·슬롯과 겹치지 않는 검증된 등불 안전 좌표
LANTERN_SPOTS: tuple[tuple[float, float], ...] = (
    (1.55, 0.55),
    (5.00, 2.38),
    (10.25, 2.38),
    (7.45, 4.38),
    (7.20, 6.38),
    (13.45, 6.45),
)

MEADOW_WATER_SPOTS: tuple[dict, ...] = (
    {"x": 4.95, "y": 9.85, "kind": "waterfall"},
    {"x": 5.85, "y": 10.20, "kind": "stream"},
    {"x": 6.95, "y": 10.55, "kind": "stream"},
)

RIVER_WATER_SPOTS: tuple[dict, ...] = (
    {"x": 7.50, "y": -0.45, "kind": "waterfall"},
    {"x": 7.25, "y": 2.45, "kind": "stream"},
    {"x": 6.35, "y": 4.45, "kind": "stream"},
    {"x": 5.95, "y": 6.45, "kind": "stream"},
    {"x": 4.80, "y": 9.65, "kind": "waterfall"},
)

OCHRE_WATER_SPOTS: tuple[dict, ...] = ()

SNOW_WATER_SPOTS: tuple[dict, ...] = (
    {"x": 6.10, "y": 10.15, "kind": "stream"},
    {"x": 7.75, "y": 10.45, "kind": "waterfall"},
)

BIOME_WATER_SPOTS: dict[str, tuple[dict, ...]] = {
    "meadow": MEADOW_WATER_SPOTS,
    "river": RIVER_WATER_SPOTS,
    "ochre": OCHRE_WATER_SPOTS,
    "snow": SNOW_WATER_SPOTS,
}

# 4학년(river) 남북 S-커브 운하 중심선(화면 바깥까지 연장해 직선 절단면 제거, 등불·20개 슬롯과 비충돌)
RIVER_CANAL_PTS: tuple[tuple[float, float], ...] = (
    (9.40, -7.80),
    (7.85, -4.60),
    (7.55, -1.20),
    (7.45, 0.50),
    (7.25, 2.50),
    (6.40, 4.50),
    (5.95, 6.50),
    (5.55, 9.35),
    (6.25, 11.40),
    (7.60, 14.20),
)


def xyz(x: float, y: float, z: float) -> tuple[float, float, float]:
    return (x, -y, z)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def _seg_dist(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    len2 = vx * vx + vy * vy
    if len2 <= 1e-9:
        return math.hypot(wx, wy)
    t = max(0.0, min(1.0, (wx * vx + wy * vy) / len2))
    return math.hypot(px - (ax + t * vx), py - (ay + t * vy))


def route_nodes() -> list[Vector]:
    cells = PLATEAU["pathCells"]
    points = [Vector((x + 0.5, y + 0.5)) for x, y in cells]
    ends = [
        points[0] - (points[1] - points[0]) * 0.85,
        points[-1] + (points[-1] - points[-2]) * 0.28,
    ]
    nodes = [ends[0]]
    for a, b, c in zip(points, points[1:], points[2:]):
        if b - a == c - b:
            continue
        start, end = b - (b - a) * 0.40, b + (c - b) * 0.40
        for i in range(9):
            t = i / 8.0
            nodes.append((1 - t) ** 2 * start + 2 * t * (1 - t) * b + t ** 2 * end)
    return [*nodes, ends[1]]


def make_sdf_distance():
    """도로 중심선과 20개 설치대 중심까지의 최단 거리를 반환하는 SDF 함수를 만든다."""
    nodes = route_nodes()
    segs = [((a.x, a.y), (b.x, b.y)) for a, b in zip(nodes, nodes[1:])]
    slots = [(s["x"] + 0.5, s["y"] + 0.5) for s in PLATEAU["slots"]]

    def road_dist(x: float, y: float) -> float:
        best = 1e9
        for (ax, ay), (bx, by) in segs:
            d = _seg_dist(x, y, ax, ay, bx, by)
            if d < best:
                best = d
        return best

    def slot_dist(x: float, y: float) -> float:
        best = 1e9
        for sx, sy in slots:
            d = math.hypot(x - sx, y - sy)
            if d < best:
                best = d
        return best

    def sculpt_factor(x: float, y: float) -> float:
        d_play = min(road_dist(x, y), slot_dist(x, y) - 0.10)
        return smoothstep(0.50, 1.32, d_play)

    return road_dist, slot_dist, sculpt_factor


def validate_lantern_spots(road_dist, slot_dist):
    for lx, ly in LANTERN_SPOTS:
        dr = road_dist(lx, ly)
        ds = slot_dist(lx, ly)
        assert 0.52 <= dr <= 1.05, f"등불 ({lx}, {ly}) 도로 거리 범위 이탈: {dr:.3f}"
        assert ds >= 0.70, f"등불 ({lx}, {ly}) 슬롯 침범: {ds:.3f}"


def _smooth_terrace(val: float, step: float = 0.34, sharpness: float = 4.2) -> float:
    q = val / step
    base = math.floor(q)
    frac = q - base
    blended = base + smoothstep(0.5 - 0.5 / sharpness, 0.5 + 0.5 / sharpness, frac)
    return blended * step


def meadow_height(x: float, y: float, sculpt: float) -> float:
    """SDF 평탄화 기반 초원 고원 높이를 계산한다."""
    # 완만한 내부 잔디 구릉 + 바깥쪽 계단식 고원 절벽
    mounds = (
        0.48 * math.exp(-((x - 10.6) / 3.4) ** 2 - ((y - (-2.3)) / 1.9) ** 2)
        + 0.42 * math.exp(-((x - 2.2) / 3.2) ** 2 - ((y - (-2.6)) / 1.8) ** 2)
        + 0.24 * math.exp(-((x - 4.2) / 1.6) ** 2 - ((y - 7.3) / 1.1) ** 2)
        + 0.36 * math.exp(-((x - 15.8) / 2.2) ** 2 - ((y - 2.2) / 2.2) ** 2)
    )
    # 외곽 낙차 (플레이 구역 밖은 2~3단 절벽으로 떨어짐)
    out_left = max(0.0, -0.7 - x)
    out_top = max(0.0, -0.8 - y)
    out_bot = max(0.0, y - 9.0)
    out_right = max(0.0, x - 15.4)
    cliff_drop = (
        0.55 * smoothstep(0.0, 2.2, out_left)
        + 0.42 * smoothstep(0.0, 2.4, out_top)
        + 0.65 * smoothstep(0.0, 2.3, out_bot)
        + 0.48 * smoothstep(0.0, 2.2, out_right)
    )
    # 좌하단 계곡 수로 깊이 파기: (3.85, 9.48) ~ (8.65, 11.05)
    stream_d = _seg_dist(x, y, 3.85, 9.48, 8.65, 11.05)
    stream_carve = 0.72 * (1.0 - smoothstep(0.28, 0.90, stream_d))

    raw_z = _smooth_terrace(mounds - cliff_drop, step=0.28, sharpness=3.8) - stream_carve
    # 미세한 유기적 지표 기복
    raw_z += 0.035 * math.sin(0.9 * x + 0.5 * y) * math.cos(0.7 * y - 0.3 * x)
    return sculpt * raw_z


def _link_bmesh(
    bm: bmesh.types.BMesh,
    name: str,
    materials: bpy.types.Material | list[bpy.types.Material],
    collection: bpy.types.Collection,
    smooth: bool = True,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    mat_list = materials if isinstance(materials, list) else [materials]
    for m in mat_list:
        mesh.materials.append(m)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    return obj


def _assign_mat(obj: bpy.types.Object, mats: list[bpy.types.Material]):
    # 이미 _link_bmesh에 전체 재료 슬롯이 연결됐을 때는 덮어쓰지 않는다.
    if len(obj.data.materials) == len(mats):
        for i, m in enumerate(mats):
            obj.data.materials[i] = m
        return
    obj.data.materials.clear()
    for m in mats:
        obj.data.materials.append(m)


def _polyline_dist(x: float, y: float, pts: tuple[tuple[float, float], ...]) -> float:
    best = 1e9
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        d = _seg_dist(x, y, ax, ay, bx, by)
        if d < best:
            best = d
    return best


def river_height(x: float, y: float, sculpt: float) -> float:
    """4학년 청류 수로 고도: 남북 관통 운하(도로 다리 아래 통과) + 남서/북동 습윤 구릉."""
    d_canal = _polyline_dist(x, y, RIVER_CANAL_PTS)
    # 도로 교차 지점에서도 운하가 다리 아래로 통과할 수 있게 운하 중심부는 항상 깊이 파낸다
    canal_carve = 0.68 * (1.0 - smoothstep(0.24, 0.72, d_canal))
    trib_d = _seg_dist(x, y, 0.60, 8.60, 5.75, 9.95)
    trib_carve = 0.58 * (1.0 - smoothstep(0.22, 0.68, trib_d))

    mounds = (
        0.54 * math.exp(-((x - 14.5) / 3.2) ** 2 - ((y - (-2.2)) / 2.2) ** 2)
        + 0.44 * math.exp(-((x - 1.2) / 2.8) ** 2 - ((y - (-2.5)) / 1.9) ** 2)
        + 0.38 * math.exp(-((x - 15.8) / 2.4) ** 2 - ((y - 4.8)) ** 2)
        + 0.32 * math.exp(-((x - 9.8) / 2.2) ** 2 - ((y - 10.6) / 1.6) ** 2)
    )
    out_drop = (
        0.50 * smoothstep(0.0, 2.2, max(0.0, -0.8 - x))
        + 0.42 * smoothstep(0.0, 2.2, max(0.0, -0.9 - y))
        + 0.58 * smoothstep(0.0, 2.3, max(0.0, y - 9.2))
        + 0.48 * smoothstep(0.0, 2.3, max(0.0, x - 15.5))
    )
    base_z = sculpt * _smooth_terrace(mounds - out_drop, step=0.26, sharpness=3.5)
    # 도로 아래 통과 교량 구간만 sculpt를 우회해 -0.58 깊이를 확보(단, 슬롯 중심 d_slot>=0.85 유지)
    return base_z - max(canal_carve, trib_carve) + 0.025 * sculpt * math.sin(0.8 * x - 0.6 * y)


def ochre_height(x: float, y: float, sculpt: float) -> float:
    """5학년 황토 분지 고도: 각진 적갈색 단층 메사(Mesa) & 건조 협곡."""
    mesas = (
        0.78 * math.exp(-((x - 1.5) / 2.4) ** 2 - ((y - (-2.6)) / 1.8) ** 2)
        + 0.84 * math.exp(-((x - 11.8) / 2.8) ** 2 - ((y - (-2.4)) / 1.9) ** 2)
        + 0.72 * math.exp(-((x - 16.0) / 2.3) ** 2 - ((y - 2.6) / 2.1) ** 2)
        + 0.62 * math.exp(-((x - 13.4) / 2.5) ** 2 - ((y - 9.8) / 1.6) ** 2)
    )
    canyon_sw = 0.74 * (1.0 - smoothstep(0.32, 0.96, _seg_dist(x, y, 1.4, 8.6, 5.2, 11.4)))
    canyon_ne = 0.60 * (1.0 - smoothstep(0.28, 0.85, _seg_dist(x, y, 14.8, -3.5, 16.5, 0.5)))
    raw = _smooth_terrace(mesas - canyon_sw - canyon_ne, step=0.22, sharpness=8.2)
    out_drop = (
        0.55 * smoothstep(0.0, 2.0, max(0.0, -1.0 - x))
        + 0.45 * smoothstep(0.0, 2.0, max(0.0, -1.1 - y))
        + 0.62 * smoothstep(0.0, 2.1, max(0.0, y - 9.3))
        + 0.52 * smoothstep(0.0, 2.0, max(0.0, x - 15.6))
    )
    return sculpt * (raw - _smooth_terrace(out_drop, step=0.22, sharpness=7.5))


def snow_height(x: float, y: float, sculpt: float) -> float:
    """6학년 설원 성채 고도: 직각 계단식 화강암 방벽 축대 & 남측 빙하 크레바스."""
    bastions = (
        0.74 * math.exp(-((x - (-0.8)) / 2.1) ** 2 - ((y - 0.5) / 2.0) ** 2)
        + 0.80 * math.exp(-((x - 8.8) / 3.0) ** 2 - ((y - (-2.8)) / 1.8) ** 2)
        + 0.72 * math.exp(-((x - 15.6) / 2.2) ** 2 - ((y - 5.0) / 2.4) ** 2)
        + 0.64 * math.exp(-((x - 11.8) / 2.4) ** 2 - ((y - 9.9) / 1.6) ** 2)
    )
    crevasse = 0.78 * (1.0 - smoothstep(0.28, 0.90, _seg_dist(x, y, 4.9, 9.8, 9.5, 10.9)))
    out_drop = (
        0.52 * smoothstep(0.0, 2.0, max(0.0, -1.0 - x))
        + 0.48 * smoothstep(0.0, 2.0, max(0.0, -1.0 - y))
        + 0.60 * smoothstep(0.0, 2.2, max(0.0, y - 9.3))
        + 0.50 * smoothstep(0.0, 2.0, max(0.0, x - 15.6))
    )
    raw = _smooth_terrace(bastions - crevasse - out_drop, step=0.25, sharpness=6.8)
    snow_drift = 0.09 * math.sin(0.95 * x + 0.7 * y) + 0.05 * math.cos(1.6 * y - 0.8 * x)
    return sculpt * (raw + snow_drift)


BIOME_HEIGHT_FNS = {
    "meadow": meadow_height,
    "river": river_height,
    "ochre": ochre_height,
    "snow": snow_height,
}


def build_terrain_object(mats: dict, sculpt_fn, height_fn, col: bpy.types.Collection) -> bpy.types.Object:
    """연속 Smooth SDF 고원 지형 메쉬를 생성한다(홈 프리뷰 960×576 모서리까지 완전 충진)."""
    bm = bmesh.new()
    step = 0.21
    xs = [round(-11.5 + i * step, 4) for i in range(int((27.5 - (-11.5)) / step) + 1)]
    ys = [round(-11.5 + j * step, 4) for j in range(int((19.5 - (-11.5)) / step) + 1)]
    grid = []
    for x in xs:
        row = []
        for y in ys:
            sc = sculpt_fn(x, y)
            z = height_fn(x, y, sc)
            row.append(bm.verts.new(xyz(x, y, z)))
        grid.append(row)
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            v00 = grid[i][j]
            v10 = grid[i + 1][j]
            v11 = grid[i + 1][j + 1]
            v01 = grid[i][j + 1]
            bm.faces.new((v00, v01, v11, v10))
    return _link_bmesh(bm, "V7_고원지형", mats["terrain"], col, smooth=True)


def _road_edge_points(nodes: list[Vector], offset: float) -> list[Vector]:
    widths: list[Vector] = []
    for i, point in enumerate(nodes):
        prev = nodes[max(0, i - 1)]
        nxt = nodes[min(len(nodes) - 1, i + 1)]
        tangent = (nxt - prev).normalized()
        normal = Vector((-tangent.y, tangent.x))
        widths.append(point + offset * normal)
    for _pass in range(4):
        changed = False
        for i in range(1, len(widths) - 1):
            cdir = nodes[i + 1] - nodes[i - 1]
            if cdir.length < 1e-6:
                continue
            if (widths[i] - widths[i - 1]).dot(cdir) < 0 or (widths[i + 1] - widths[i]).dot(cdir) < 0:
                widths[i] = (widths[i - 1] + widths[i + 1]) * 0.5
                changed = True
        if not changed:
            break
    out = list(widths)
    for i in range(1, len(out) - 1):
        seg = nodes[i + 1] - nodes[i - 1]
        if seg.length < 1e-6:
            continue
        seg_n = seg.normalized()
        if (out[i] - out[i - 1]).dot(seg_n) < 0:
            out[i] = out[i - 1] + seg_n * 0.002
    return out


def build_inlaid_road(mats: dict, col: bpy.types.Collection, mask_mode: bool = False) -> bpy.types.Object:
    """지면에 매립된 둥근 연석 석판 도로와 개별 타일 줄눈·입구 아치 관문을 생성한다."""
    bm = bmesh.new()
    nodes = route_nodes()
    # 매립형 단면: 바깥이 지면(-0.025)으로 부드럽게 묻히고 연석이 0.022 솟으며 상판이 0.008 평탄
    # material slot: 0=road, 1=curb, 2=joint, 3=gate_stone, 4=gate_trim, 5=amber
    profile = [
        (-0.365, -0.025, 1),
        (-0.345, 0.012, 1),
        (-0.322, 0.024, 1),
        (-0.298, 0.022, 1),
        (-0.292, 0.006, 0),
        (0.292, 0.006, 0),
        (0.298, 0.022, 1),
        (0.322, 0.024, 1),
        (0.345, 0.012, 1),
        (0.365, -0.025, 1),
    ]
    rings = [_road_edge_points(nodes, off) for off, _, _ in profile]
    verts_grid = []
    for r_idx, edge in enumerate(rings):
        z = profile[r_idx][1]
        verts_grid.append([bm.verts.new(xyz(p.x, p.y, z)) for p in edge])
    for r_idx in range(len(profile) - 1):
        mat_idx = profile[r_idx + 1][2]
        a_row = verts_grid[r_idx]
        b_row = verts_grid[r_idx + 1]
        for k in range(len(nodes) - 1):
            f = bm.faces.new((a_row[k], b_row[k], b_row[k + 1], a_row[k + 1]))
            f.material_index = mat_idx
            f.smooth = True

    if not mask_mode:
        # 석판 줄눈 & 미세 교차 타일 음영 (직선 구간)
        for idx, (a, b, c) in enumerate(zip(PLATEAU["pathCells"], PLATEAU["pathCells"][1:], PLATEAU["pathCells"][2:])):
            if (b[0] - a[0], b[1] - a[1]) != (c[0] - b[0], c[1] - b[1]):
                continue
            dx, dy = c[0] - b[0], c[1] - b[1]
            across = Vector((-dy, dx))
            fwd = Vector((dx, dy))
            center = Vector((b[0] + 0.5, b[1] + 0.5))
            if idx % 2 == 0:
                p0 = center - fwd * 0.21
                p1 = center + fwd * 0.21
                pts = [p0 - across * 0.278, p0 + across * 0.278, p1 + across * 0.278, p1 - across * 0.278]
                f = bm.faces.new([bm.verts.new(xyz(u.x, u.y, 0.008)) for u in pts])
                f.material_index = 6  # road_alt
            for step_off in (0.30, 0.80):
                jc = Vector((b[0] + step_off * dx + 0.5, b[1] + step_off * dy + 0.5))
                p0 = jc - fwd * 0.008
                p1 = jc + fwd * 0.008
                pts = [p0 - across * 0.282, p0 + across * 0.282, p1 + across * 0.282, p1 - across * 0.282]
                f = bm.faces.new([bm.verts.new(xyz(u.x, u.y, 0.009)) for u in pts])
                f.material_index = 2  # joint

        # 입구 관문 (0.04, 1.50): 절벽에 맞물린 두툼한 석조 아치 + 앰버 룬 + 바닥 3화살표
        ex, ey = 0.04, 1.50
        for sign in (-1, 1):
            sy = ey + 0.37 * sign
            _add_bevel_box(bm, ex, sy, 0.38, 0.18, -0.08, 0.08, 4, bevel=0.02)
            _add_bevel_box(bm, ex, sy, 0.24, 0.15, 0.08, 0.42, 3, bevel=0.025)
            _add_bevel_box(bm, ex + 0.05, sy, 0.10, 0.09, 0.26, 0.44, 5, bevel=0.015)
        _add_bevel_box(bm, ex, ey, 0.19, 0.94, 0.36, 0.50, 3, bevel=0.03)
        _add_bevel_box(bm, ex - 0.02, ey, 0.22, 0.56, 0.44, 0.54, 4, bevel=0.02)
        for i in range(3):
            p = ex + 0.22 + i * 0.19
            pts = [(p, ey - 0.105), (p + 0.12, ey), (p, ey + 0.105), (p + 0.07, ey + 0.105), (p + 0.19, ey), (p + 0.07, ey - 0.105)]
            f = bm.faces.new([bm.verts.new(xyz(u, v, 0.011)) for u, v in pts])
            f.material_index = 5

    road_mats = (
        [mats["road"]]
        if mask_mode
        else [mats["road"], mats["curb"], mats["joint"], mats["gate_stone"], mats["gate_trim"], mats["amber"], mats["road_alt"]]
    )
    obj = _link_bmesh(bm, "V7_매립도로", road_mats, col, smooth=True)
    return obj


def _add_bevel_box(bm: bmesh.types.BMesh, x: float, y: float, w: float, h: float, z0: float, z1: float, mat_idx: int, bevel: float = 0.02):
    cz = (z0 + z1) * 0.5
    sx, sy, sz = w, h, z1 - z0
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    edges = list({e for v in verts for e in v.link_edges})
    faces = list({f for v in verts for f in v.link_faces})
    for v in verts:
        v.co.x = v.co.x * sx + x
        v.co.y = v.co.y * sy - y
        v.co.z = v.co.z * sz + cz
    # bevel 전에 원래 면의 material_index를 먼저 지정해야 새로 분할된 중앙 면이 mat_idx를 상속한다!
    for f in faces:
        f.material_index = mat_idx
        f.smooth = True
    extra_faces = []
    if bevel > 0.0:
        bev = bmesh.ops.bevel(bm, geom=edges, offset=min(bevel, sx * 0.28, sy * 0.28, sz * 0.28), segments=2, affect="EDGES", clamp_overlap=True)
        extra_faces = bev.get("faces", [])
    for f in (*faces, *extra_faces):
        if f.is_valid:
            f.material_index = mat_idx
            f.smooth = True


def _add_uv_sphere_blob(bm: bmesh.types.BMesh, center: tuple[float, float, float], radii: tuple[float, float, float], mat_idx: int, subdiv: int = 2, seed: int = 1):
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    verts = ret["verts"]
    faces = list({f for v in verts for f in v.link_faces})
    cx, cy, cz = center
    rx, ry, rz = radii
    for idx, v in enumerate(verts):
        wobble = 1.0 + 0.09 * math.sin(v.co.x * 3.7 + seed * 1.9) * math.cos(v.co.y * 4.1 - seed)
        v.co.x = cx + v.co.x * rx * wobble
        v.co.y = -cy + v.co.y * ry * wobble
        v.co.z = cz + v.co.z * rz * wobble
    for f in faces:
        f.material_index = mat_idx
        f.smooth = True


def _add_cone_tier(bm: bmesh.types.BMesh, cx: float, cy: float, z0: float, z1: float, r_bot: float, r_top: float, segs: int, mat_idx: int):
    ret = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r_bot, radius2=r_top, depth=z1 - z0)
    verts = ret["verts"]
    faces = list({f for v in verts for f in v.link_faces})
    cz = (z0 + z1) * 0.5
    for v in verts:
        v.co.x += cx
        v.co.y += -cy
        v.co.z += cz
    for f in faces:
        f.material_index = mat_idx
        f.smooth = True


def build_meadow_props(mats: dict, sculpt_fn, col: bpy.types.Collection, include_sockets: bool = True):
    """초원 고원 전용 3D 소품(활엽수, 소나무, 이끼 바위, 등불, 계곡 물/아치교, 3D '가' 비석, 매립 슬롯 홈)을 생성한다."""
    bm = bmesh.new()
    # mats list:
    # 0=foliage_lo, 1=foliage_hi, 2=trunk, 3=rock, 4=gate_trim, 5=lantern,
    # 6=water, 7=water_foam, 8=curb, 9=road, 10=slate, 11=portal_core, 12=pad_socket, 13=flower_white, 14=flower_gold

    def ground_z(px: float, py: float) -> float:
        return meadow_height(px, py, sculpt_fn(px, py))

    # 1) 20개 설치대 자리: 이중 기둥 제거, 지면에 얕게 매립된 육각 석재 소켓 홈만 표시
    if include_sockets:
        hex_r = SPEC["padRadius"] * 1.03
        hex_pts = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
        for slot in PLATEAU["slots"]:
            sx, sy = slot["x"] + 0.5, slot["y"] + 0.5
            base_verts = [bm.verts.new((sx + px * hex_r, -sy + py * hex_r, 0.002)) for px, py in hex_pts]
            f = bm.faces.new(base_verts)
            f.material_index = 12
            f.smooth = False

    # 2) 활엽수 + 소나무 (외곽/모서리/내부 안전 위치, 28그루)
    broadleaf_spots = (
        (-1.45, 2.15, 0.48), (-1.20, 4.10, 0.42), (-0.65, -0.35, 0.45), (1.75, -1.65, 0.46),
        (4.80, -2.15, 0.50), (8.95, -2.75, 0.46), (12.10, -1.55, 0.50), (14.40, -0.35, 0.44),
        (15.65, 1.80, 0.46), (15.85, 4.90, 0.44), (3.85, 10.75, 0.48), (1.85, 10.35, 0.44),
        (9.35, 10.45, 0.46), (12.60, 9.20, 0.44), (1.40, 8.60, 0.42), (14.90, 9.35, 0.45),
    )
    pine_spots = (
        (-0.85, 3.15, 0.38), (3.20, -2.55, 0.42), (6.50, -3.10, 0.42), (7.75, -3.55, 0.46),
        (10.45, -2.35, 0.42), (13.70, -0.25, 0.40), (16.15, 3.30, 0.42), (16.65, 6.90, 0.42),
        (5.15, 11.20, 0.40), (10.95, 9.80, 0.40), (7.95, 11.75, 0.42), (13.85, 10.15, 0.40),
    )
    for idx, (px, py, r) in enumerate(broadleaf_spots):
        gz = ground_z(px, py)
        _add_cone_tier(bm, px, py, gz - 0.05, gz + 0.24, r * 0.16, r * 0.11, 8, 2)
        _add_uv_sphere_blob(bm, (px, py, gz + 0.34), (r * 0.92, r * 0.85, r * 0.62), 0, subdiv=2, seed=idx + 1)
        _add_uv_sphere_blob(bm, (px - r * 0.34, py + r * 0.18, gz + 0.40), (r * 0.62, r * 0.58, r * 0.48), 1, subdiv=2, seed=idx + 11)
        _add_uv_sphere_blob(bm, (px + r * 0.28, py - r * 0.22, gz + 0.44), (r * 0.64, r * 0.60, r * 0.50), 1, subdiv=2, seed=idx + 23)

    for idx, (px, py, r) in enumerate(pine_spots):
        gz = ground_z(px, py)
        _add_cone_tier(bm, px, py, gz - 0.05, gz + 0.22, r * 0.15, r * 0.10, 8, 2)
        for tier, (dz0, dz1, s0, s1, mi) in enumerate((
            (0.14, 0.38, 1.00, 0.36, 0),
            (0.30, 0.54, 0.78, 0.26, 1),
            (0.45, 0.70, 0.52, 0.06, 1),
        )):
            _add_cone_tier(bm, px, py, gz + dz0, gz + dz1, r * s0, r * s1, 9, mi)

    # 3) 바위 군락 & 들꽃 군락
    rock_clusters = (
        (5.55, 0.12), (14.40, 5.45), (4.20, 8.70), (-1.20, 1.95),
        (8.35, -3.40), (13.05, -0.55), (15.45, 6.20),
        (2.55, -2.15), (10.60, 10.75), (16.00, 8.40),
    )
    for ci, (cx, cy) in enumerate(rock_clusters):
        for j, (dx, dy, sr) in enumerate(((-0.16, -0.10, 0.20), (0.06, -0.02, 0.28), (0.18, 0.13, 0.15))):
            rx, ry = cx + dx, cy + dy
            gz = ground_z(rx, ry)
            _add_uv_sphere_blob(bm, (rx, ry, gz + sr * 0.28), (sr * 0.85, sr * 0.72, sr * 0.55), 3, subdiv=1, seed=ci * 7 + j)

    flower_patches = (
        (3.6, 7.6), (4.2, 6.9), (6.5, 4.3), (11.2, 2.2), (1.8, 0.3),
        (13.3, 3.2), (10.3, 6.3), (2.2, 8.5), (14.2, 8.2),
    )
    for fi, (fx, fy) in enumerate(flower_patches):
        gz = ground_z(fx, fy)
        for k in range(5):
            ang = k * 1.25 + fi * 0.7
            ox, oy = fx + math.cos(ang) * 0.22, fy + math.sin(ang) * 0.18
            oz = ground_z(ox, oy)
            _add_uv_sphere_blob(bm, (ox, oy, oz + 0.03), (0.045, 0.045, 0.035), 13 if (k + fi) % 2 == 0 else 14, subdiv=1, seed=fi + k)

    # 4) 안전 검증된 도로변 석조 등불 6개
    for lx, ly in LANTERN_SPOTS:
        lz = ground_z(lx, ly)
        _add_bevel_box(bm, lx, ly, 0.18, 0.18, lz - 0.03, lz + 0.07, 3, bevel=0.02)
        _add_bevel_box(bm, lx, ly, 0.10, 0.10, lz + 0.07, lz + 0.26, 4, bevel=0.015)
        _add_bevel_box(bm, lx, ly, 0.14, 0.14, lz + 0.26, lz + 0.37, 5, bevel=0.025)
        _add_bevel_box(bm, lx, ly, 0.20, 0.20, lz + 0.37, lz + 0.43, 4, bevel=0.03)

    # 5) 좌하단 터쿼이즈 계곡 수로 · 폭포 · 강변 바위 · 돌 아치교
    water_pts = [
        Vector((3.75, 9.42)),
        Vector((4.65, 9.76)),
        Vector((5.55, 10.00)),
        Vector((6.45, 10.30)),
        Vector((7.45, 10.68)),
        Vector((8.60, 11.08)),
    ]
    w_edges = [_road_edge_points(water_pts, off) for off in (-0.64, -0.22, 0.22, 0.64)]
    w_grid = [[bm.verts.new(xyz(p.x, p.y, -0.45)) for p in row] for row in w_edges]
    for r_i in range(3):
        mi = 7 if r_i == 1 else 6
        for k in range(len(water_pts) - 1):
            f = bm.faces.new((w_grid[r_i][k], w_grid[r_i + 1][k], w_grid[r_i + 1][k + 1], w_grid[r_i][k + 1]))
            f.material_index = mi
            f.smooth = True

    # 폭포 단차 바위 & 강변 자연 호안 바위 군락 (직선 물 절단면 가리기)
    bank_rocks = (
        (4.10, 9.52, 0.42), (4.42, 9.22, 0.28), (4.28, 9.88, 0.30),
        (5.25, 9.48, 0.26), (5.05, 10.35, 0.26), (7.15, 10.12, 0.28),
        (6.95, 10.92, 0.28), (8.25, 10.75, 0.32), (8.65, 11.18, 0.40),
        (8.80, 10.85, 0.34), (8.35, 11.42, 0.36),
    )
    for bi, (rx, ry, sr) in enumerate(bank_rocks):
        gz = ground_z(rx, ry)
        _add_uv_sphere_blob(bm, (rx, ry, max(-0.42, gz + 0.04)), (sr * 0.95, sr * 0.85, sr * 0.65), 3, subdiv=1, seed=200 + bi)
    _add_bevel_box(bm, 4.40, 9.68, 0.42, 0.98, -0.60, -0.20, 3, bevel=0.07)
    _add_uv_sphere_blob(bm, (4.76, 9.78, -0.39), (0.30, 0.26, 0.12), 7, subdiv=2, seed=91)
    _add_uv_sphere_blob(bm, (5.12, 9.92, -0.41), (0.20, 0.18, 0.08), 7, subdiv=2, seed=92)

    # 둥근 돌 아치교 (6.30, 10.32)
    bx, by = 6.30, 10.32
    _add_bevel_box(bm, bx, by - 0.48, 0.50, 0.24, -0.58, -0.10, 8, bevel=0.03)
    _add_bevel_box(bm, bx, by + 0.48, 0.50, 0.24, -0.58, -0.10, 8, bevel=0.03)
    _add_bevel_box(bm, bx, by, 0.46, 1.12, -0.16, -0.05, 9, bevel=0.03)
    for side_x in (bx - 0.19, bx + 0.19):
        _add_bevel_box(bm, side_x, by, 0.08, 1.06, -0.05, 0.04, 8, bevel=0.018)

    # 6) 좌하단 '가' 한글 석비 (화면 정면 축(RIGHT, -BACK) 기준 반듯한 3D '가' 부조)
    mx, my = 8.05, 10.22
    mz = ground_z(mx, my)
    _add_bevel_box(bm, mx, my, 0.74, 0.60, mz - 0.08, mz + 0.11, 4, bevel=0.03)
    _add_bevel_box(bm, mx, my, 0.54, 0.42, mz + 0.11, mz + 0.62, 10, bevel=0.04)
    _add_bevel_box(bm, mx, my, 0.46, 0.36, mz + 0.62, mz + 0.70, 8, bevel=0.025)
    # 화면 오른쪽=+RIGHT, 화면 위=-BACK 기준으로 '가' 4획 배치
    up_v = -BACK
    center_g = Vector((mx, -my, mz + 0.725))

    def _add_screen_stroke(u0: float, v0: float, u1: float, v1: float, thickness: float = 0.028):
        p0 = center_g + RIGHT * ((u0 + u1) * 0.5) + up_v * ((v0 + v1) * 0.5)
        dx_u = abs(u1 - u0) + thickness
        dy_v = abs(v1 - v0) + thickness
        pts2d = [
            p0 - RIGHT * (dx_u * 0.5) - up_v * (dy_v * 0.5),
            p0 + RIGHT * (dx_u * 0.5) - up_v * (dy_v * 0.5),
            p0 + RIGHT * (dx_u * 0.5) + up_v * (dy_v * 0.5),
            p0 - RIGHT * (dx_u * 0.5) + up_v * (dy_v * 0.5),
        ]
        bot = [bm.verts.new(pt + Vector((0, 0, -0.015))) for pt in pts2d]
        top = [bm.verts.new(pt + Vector((0, 0, 0.024))) for pt in pts2d]
        f_top = bm.faces.new(top)
        f_top.material_index = 11
        for k in range(4):
            nk = (k + 1) % 4
            fs = bm.faces.new((bot[k], bot[nk], top[nk], top[k]))
            fs.material_index = 11

    # 'ㄱ' 가로 + 세로
    _add_screen_stroke(-0.14, 0.08, -0.01, 0.08, 0.036)
    _add_screen_stroke(-0.025, 0.08, -0.025, -0.08, 0.036)
    # 'ㅏ' 세로 + 짧은 가로
    _add_screen_stroke(0.065, 0.11, 0.065, -0.11, 0.036)
    _add_screen_stroke(0.065, 0.0, 0.145, 0.0, 0.036)

    prop_mats = [
        mats["foliage_lo"], mats["foliage_hi"], mats["trunk"], mats["rock"],
        mats["gate_trim"], mats["lantern"], mats["water"], mats["water_foam"],
        mats["curb"], mats["road"], mats["slate"], mats["portal_core"],
        mats["pad_socket"], mats["flower_white"], mats["flower_gold"],
    ] if len(mats) > 1 else [mats["road"]] * 15
    return _link_bmesh(bm, "V7_초원소품", prop_mats, col, smooth=True)


def _add_sockets_and_lanterns(bm: bmesh.types.BMesh, height_fn, sculpt_fn, socket_mi: int, rock_mi: int, trim_mi: int, lantern_mi: int, include_sockets: bool):
    if include_sockets:
        hex_r = SPEC["padRadius"] * 1.03
        hex_pts = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
        for slot in PLATEAU["slots"]:
            sx, sy = slot["x"] + 0.5, slot["y"] + 0.5
            base_verts = [bm.verts.new((sx + px * hex_r, -sy + py * hex_r, 0.002)) for px, py in hex_pts]
            f = bm.faces.new(base_verts)
            f.material_index = socket_mi
            f.smooth = False
    for lx, ly in LANTERN_SPOTS:
        lz = height_fn(lx, ly, sculpt_fn(lx, ly))
        _add_bevel_box(bm, lx, ly, 0.18, 0.18, lz - 0.03, lz + 0.07, rock_mi, bevel=0.02)
        _add_bevel_box(bm, lx, ly, 0.10, 0.10, lz + 0.07, lz + 0.26, trim_mi, bevel=0.015)
        _add_bevel_box(bm, lx, ly, 0.14, 0.14, lz + 0.26, lz + 0.37, lantern_mi, bevel=0.025)
        _add_bevel_box(bm, lx, ly, 0.20, 0.20, lz + 0.37, lz + 0.43, trim_mi, bevel=0.03)


def _add_hangul_ga_stele(bm: bmesh.types.BMesh, mx: float, my: float, mz: float, trim_mi: int, slate_mi: int, cap_mi: int, rune_mi: int):
    _add_bevel_box(bm, mx, my, 0.74, 0.60, mz - 0.08, mz + 0.11, trim_mi, bevel=0.03)
    _add_bevel_box(bm, mx, my, 0.54, 0.42, mz + 0.11, mz + 0.62, slate_mi, bevel=0.04)
    _add_bevel_box(bm, mx, my, 0.46, 0.36, mz + 0.62, mz + 0.70, cap_mi, bevel=0.025)
    up_v = -BACK
    center_g = Vector((mx, -my, mz + 0.725))

    def _stroke(u0: float, v0: float, u1: float, v1: float, thickness: float = 0.034):
        p0 = center_g + RIGHT * ((u0 + u1) * 0.5) + up_v * ((v0 + v1) * 0.5)
        dx_u = abs(u1 - u0) + thickness
        dy_v = abs(v1 - v0) + thickness
        pts2d = [
            p0 - RIGHT * (dx_u * 0.5) - up_v * (dy_v * 0.5),
            p0 + RIGHT * (dx_u * 0.5) - up_v * (dy_v * 0.5),
            p0 + RIGHT * (dx_u * 0.5) + up_v * (dy_v * 0.5),
            p0 - RIGHT * (dx_u * 0.5) + up_v * (dy_v * 0.5),
        ]
        bot = [bm.verts.new(pt + Vector((0, 0, -0.015))) for pt in pts2d]
        top = [bm.verts.new(pt + Vector((0, 0, 0.024))) for pt in pts2d]
        f_top = bm.faces.new(top)
        f_top.material_index = rune_mi
        for k in range(4):
            nk = (k + 1) % 4
            fs = bm.faces.new((bot[k], bot[nk], top[nk], top[k]))
            fs.material_index = rune_mi

    _stroke(-0.14, 0.08, -0.01, 0.08)
    _stroke(-0.025, 0.08, -0.025, -0.08)
    _stroke(0.065, 0.11, 0.065, -0.11)
    _stroke(0.065, 0.0, 0.145, 0.0)


def _add_cylinder_prism(bm: bmesh.types.BMesh, cx: float, cy: float, z0: float, z1: float, r_bot: float, r_top: float, segs: int, mat_idx: int, tilt_x: float = 0.0, tilt_y: float = 0.0):
    ret = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r_bot, radius2=r_top, depth=z1 - z0)
    verts = ret["verts"]
    faces = list({f for v in verts for f in v.link_faces})
    cz = (z0 + z1) * 0.5
    rot = Euler((tilt_x, tilt_y, 0.0)).to_matrix()
    for v in verts:
        p = rot @ v.co
        v.co = Vector((p.x + cx, p.y - cy, p.z + cz))
    for f in faces:
        f.material_index = mat_idx
        f.smooth = False


def build_river_props(mats: dict, sculpt_fn, col: bpy.types.Collection, include_sockets: bool = True):
    """4학년 청류 수로 전용 소품(S-커브 운하 · 도로 위 3대 석조 교량 · 물레방아 수차 · 연잎 · 버드나무 · 석비)."""
    bm = bmesh.new()
    gz = lambda x, y: river_height(x, y, sculpt_fn(x, y))
    _add_sockets_and_lanterns(bm, river_height, sculpt_fn, 12, 3, 4, 5, include_sockets)

    # 1) 남북 관통 S-커브 에메랄드 운하 + 지류 수로
    c_vecs = [Vector(pt) for pt in RIVER_CANAL_PTS]
    c_edges = [_road_edge_points(c_vecs, off) for off in (-0.52, -0.16, 0.16, 0.52)]
    c_grid = [[bm.verts.new(xyz(p.x, p.y, -0.44)) for p in row] for row in c_edges]
    for r_i in range(3):
        mi = 7 if r_i == 1 else 6
        for k in range(len(c_vecs) - 1):
            f = bm.faces.new((c_grid[r_i][k], c_grid[r_i + 1][k], c_grid[r_i + 1][k + 1], c_grid[r_i][k + 1]))
            f.material_index = mi
            f.smooth = True

    trib_vecs = [Vector((0.60, 8.60)), Vector((2.75, 9.20)), Vector((4.25, 9.55)), Vector((5.85, 9.95))]
    t_edges = [_road_edge_points(trib_vecs, off) for off in (-0.42, -0.14, 0.14, 0.42)]
    t_grid = [[bm.verts.new(xyz(p.x, p.y, -0.42)) for p in row] for row in t_edges]
    for r_i in range(3):
        mi = 7 if r_i == 1 else 6
        for k in range(len(trib_vecs) - 1):
            f = bm.faces.new((t_grid[r_i][k], t_grid[r_i + 1][k], t_grid[r_i + 1][k + 1], t_grid[r_i][k + 1]))
            f.material_index = mi
            f.smooth = True

    # 2) 도로 3곳 교차 아치 교량(교각 + 도로 옆 낮은 석조 난간, 통행 경로 0가림)
    for bx, by in ((7.38, 1.50), (6.82, 3.50), (6.18, 5.50)):
        _add_bevel_box(bm, bx - 0.54, by, 0.22, 0.88, -0.58, -0.02, 4, bevel=0.02)
        _add_bevel_box(bm, bx + 0.54, by, 0.22, 0.88, -0.58, -0.02, 4, bevel=0.02)
        _add_bevel_box(bm, bx, by - 0.355, 1.16, 0.08, 0.015, 0.105, 8, bevel=0.015)
        _add_bevel_box(bm, bx, by + 0.355, 1.16, 0.08, 0.015, 0.105, 8, bevel=0.015)

    # 3) 좌하단 목조 물레방아 수차 건축물 (4.65, 9.15) & 남서 폭포 거품
    wx, wy = 4.65, 9.05
    wz = -0.10
    _add_bevel_box(bm, wx, wy - 0.30, 0.72, 0.48, wz - 0.35, wz + 0.34, 2, bevel=0.02)
    _add_bevel_box(bm, wx, wy - 0.30, 0.84, 0.58, wz + 0.34, wz + 0.48, 8, bevel=0.025)
    # 원형 수차 바퀴 (12날개 느낌의 팔각 링 + 허브)
    _add_cylinder_prism(bm, wx, wy + 0.05, wz + 0.04, wz + 0.14, 0.32, 0.32, 12, 2, tilt_x=math.pi / 2)
    _add_uv_sphere_blob(bm, (4.85, 9.72, -0.37), (0.34, 0.28, 0.12), 7, subdiv=2, seed=301)
    _add_uv_sphere_blob(bm, (7.50, -0.35, -0.38), (0.28, 0.24, 0.10), 7, subdiv=2, seed=302)

    # 4) 수면 연잎(초록 원반) & 연꽃
    for li, (lx, ly) in enumerate(((7.2, 2.3), (6.5, 4.3), (5.8, 6.7), (5.6, 8.6), (3.8, 9.5), (6.1, 10.6))):
        for k in range(3):
            ox, oy = lx + math.cos(k * 2.1 + li) * 0.18, ly + math.sin(k * 2.1 + li) * 0.16
            _add_cylinder_prism(bm, ox, oy, -0.43, -0.415, 0.095, 0.095, 10, 1)
        _add_uv_sphere_blob(bm, (lx + 0.06, ly, -0.405), (0.045, 0.045, 0.03), 13 if li % 2 == 0 else 14, subdiv=1, seed=li + 50)

    # 5) 늘어진 버드나무 (낮고 풍성한 다층 수관, meadow 나무 좌표와 완벽 분리)
    willows = (
        (-0.85, 6.20, 0.48), (1.05, -1.85, 0.46), (5.20, -2.55, 0.46),
        (11.30, -2.40, 0.48), (14.80, 1.45, 0.50), (15.70, 6.45, 0.46),
        (2.35, 10.30, 0.48), (8.70, 9.95, 0.48), (13.45, 9.90, 0.44),
        (-1.15, 0.85, 0.44), (14.20, -1.35, 0.44), (9.80, 10.95, 0.44),
    )
    for idx, (tx, ty, r) in enumerate(willows):
        tz = gz(tx, ty)
        _add_cone_tier(bm, tx, ty, tz - 0.06, tz + 0.22, r * 0.17, r * 0.11, 8, 2)
        _add_uv_sphere_blob(bm, (tx, ty, tz + 0.30), (r * 1.05, r * 0.95, r * 0.52), 0, subdiv=2, seed=400 + idx)
        _add_uv_sphere_blob(bm, (tx - r * 0.32, ty + r * 0.24, tz + 0.26), (r * 0.68, r * 0.65, r * 0.55), 1, subdiv=2, seed=420 + idx)
        _add_uv_sphere_blob(bm, (tx + r * 0.30, ty - r * 0.20, tz + 0.32), (r * 0.70, r * 0.64, r * 0.52), 1, subdiv=2, seed=440 + idx)

    # 6) 이끼 낀 수변 바위 군락
    for ci, (rx, ry) in enumerate((
        (6.75, -1.35), (8.25, -0.35), (5.05, 8.35), (6.55, 8.85),
        (3.15, 9.00), (15.10, 4.10), (0.65, 7.60), (11.95, 10.45),
    )):
        for j, (dx, dy, sr) in enumerate(((-0.14, -0.08, 0.22), (0.10, 0.06, 0.26), (0.02, -0.14, 0.15))):
            bgz = gz(rx + dx, ry + dy)
            _add_uv_sphere_blob(bm, (rx + dx, ry + dy, bgz + sr * 0.25), (sr * 0.9, sr * 0.78, sr * 0.58), 3, subdiv=1, seed=500 + ci * 5 + j)

    # 7) '가' 석비 (우하단 강 건너 9.45, 9.95)
    mx, my = 9.45, 9.95
    _add_hangul_ga_stele(bm, mx, my, gz(mx, my), 4, 10, 8, 11)

    prop_mats = [
        mats["foliage_lo"], mats["foliage_hi"], mats["trunk"], mats["rock"],
        mats["gate_trim"], mats["lantern"], mats["water"], mats["water_foam"],
        mats["curb"], mats["road"], mats["slate"], mats["portal_core"],
        mats["pad_socket"], mats["flower_white"], mats["flower_gold"],
    ] if len(mats) > 1 else [mats["road"]] * 15
    return _link_bmesh(bm, "V7_수로소품", prop_mats, col, smooth=True)


def build_ochre_props(mats: dict, sculpt_fn, col: bpy.types.Collection, include_sockets: bool = True):
    """5학년 황토 분지 전용 소품(사암 자연 아치 · 선돌 모뉴먼트 · 협곡 목석교 · 우산 아카시아 · 사암 '가' 석비)."""
    bm = bmesh.new()
    gz = lambda x, y: ochre_height(x, y, sculpt_fn(x, y))
    _add_sockets_and_lanterns(bm, ochre_height, sculpt_fn, 12, 3, 4, 5, include_sockets)

    # 1) 풍화 적갈 사암 자연 아치 2곳 (북동 11.4,-2.1 / 남서 3.4,9.8)
    for ax, ay, yaw in ((11.4, -2.05, 0.35), (3.5, 9.75, -0.4)):
        az = gz(ax, ay)
        px_off, py_off = math.cos(yaw) * 0.56, math.sin(yaw) * 0.56
        _add_bevel_box(bm, ax - px_off, ay - py_off, 0.42, 0.38, az - 0.15, az + 0.58, 3, bevel=0.06)
        _add_bevel_box(bm, ax + px_off, ay + py_off, 0.42, 0.38, az - 0.15, az + 0.58, 3, bevel=0.06)
        _add_bevel_box(bm, ax, ay, 1.48, 0.42, az + 0.52, az + 0.78, 10, bevel=0.08)

    # 2) 고대 사암 선돌 원형 군락 (북쪽 4.6,-2.0 & 남동 12.8,9.8)
    for cx, cy, base_r in ((4.6, -2.0, 0.75), (12.8, 9.8, 0.72)):
        for k in range(5):
            ang = k * math.tau / 5 + 0.3
            sx, sy = cx + math.cos(ang) * base_r, cy + math.sin(ang) * base_r * 0.8
            sz = gz(sx, sy)
            h = 0.46 + (k % 3) * 0.14
            _add_cylinder_prism(bm, sx, sy, sz - 0.08, sz + h, 0.16, 0.11, 6, 3 if k % 2 == 0 else 10, tilt_x=0.06 * math.sin(k), tilt_y=0.06 * math.cos(k))

    # 3) 남서 건조 협곡 목석교 (2.8, 8.95)
    bx, by = 2.85, 8.95
    _add_bevel_box(bm, bx, by - 0.50, 0.52, 0.24, -0.78, -0.22, 3, bevel=0.04)
    _add_bevel_box(bm, bx, by + 0.50, 0.52, 0.24, -0.78, -0.22, 3, bevel=0.04)
    _add_bevel_box(bm, bx, by, 0.48, 1.18, -0.26, -0.14, 2, bevel=0.025)
    for beam_y in (-0.35, 0.0, 0.35):
        _add_bevel_box(bm, bx, by + beam_y, 0.54, 0.10, -0.15, -0.10, 8, bevel=0.015)

    # 4) 넓은 우산형 건조 아카시아 관목 (meadow/river와 겹치지 않는 좌표)
    acacias = (
        (-1.10, 5.10, 0.52), (1.35, -2.35, 0.56), (7.60, -2.95, 0.54),
        (14.55, 0.65, 0.52), (16.10, 4.30, 0.55), (15.40, 9.05, 0.52),
        (0.95, 9.15, 0.50), (7.80, 10.65, 0.54), (10.50, 9.65, 0.48),
        (3.75, 2.48, 0.36), (14.90, -0.45, 0.44),
    )
    for idx, (ax, ay, r) in enumerate(acacias):
        az = gz(ax, ay)
        _add_cone_tier(bm, ax, ay, az - 0.06, az + 0.34, r * 0.14, r * 0.08, 7, 2)
        _add_uv_sphere_blob(bm, (ax, ay, az + 0.36), (r * 1.18, r * 0.96, r * 0.26), 0, subdiv=2, seed=600 + idx)
        _add_uv_sphere_blob(bm, (ax + r * 0.35, ay - r * 0.18, az + 0.40), (r * 0.85, r * 0.72, r * 0.22), 1, subdiv=2, seed=620 + idx)

    # 5) 붉은 사암 암석 노두 & 사막 풀꽃 (우하단 성문 출구 비침범)
    for ci, (rx, ry) in enumerate((
        (0.55, -0.95), (9.30, -1.95), (15.30, 1.95), (15.35, 8.25),
        (5.40, 10.40), (8.95, 10.20), (-0.75, 2.55), (11.50, 10.70),
    )):
        for j, (dx, dy, sr) in enumerate(((-0.18, 0.06, 0.26), (0.12, -0.05, 0.32), (0.0, 0.16, 0.18))):
            _add_bevel_box(bm, rx + dx, ry + dy, sr * 1.4, sr * 1.1, gz(rx + dx, ry + dy) - 0.08, gz(rx + dx, ry + dy) + sr * 0.75, 3, bevel=0.05)

    for fi, (fx, fy) in enumerate(((4.2, 2.3), (10.8, 2.4), (3.8, 4.4), (11.8, 4.6), (6.3, 6.4), (13.6, 6.7))):
        for k in range(4):
            ang = k * 1.57 + fi
            ox, oy = fx + math.cos(ang) * 0.18, fy + math.sin(ang) * 0.15
            _add_uv_sphere_blob(bm, (ox, oy, gz(ox, oy) + 0.03), (0.045, 0.045, 0.035), 14, subdiv=1, seed=700 + fi + k)

    # 6) 사암 '가' 석비 (6.20, 10.30)
    mx, my = 6.20, 10.30
    _add_hangul_ga_stele(bm, mx, my, gz(mx, my), 4, 10, 8, 11)

    prop_mats = [
        mats["foliage_lo"], mats["foliage_hi"], mats["trunk"], mats["rock"],
        mats["gate_trim"], mats["lantern"], mats["water"], mats["water_foam"],
        mats["curb"], mats["road"], mats["slate"], mats["portal_core"],
        mats["pad_socket"], mats["flower_white"], mats["flower_gold"],
    ] if len(mats) > 1 else [mats["road"]] * 15
    return _link_bmesh(bm, "V7_황토소품", prop_mats, col, smooth=True)


def build_snow_props(mats: dict, sculpt_fn, col: bpy.types.Collection, include_sockets: bool = True):
    """6학년 설원 성채 전용 소품(빙청 수정 첨탑 5군락 · 화강암 요새 성벽/망루 · 빙하 다리 · 설송 · 빙청 '가' 석비)."""
    bm = bmesh.new()
    gz = lambda x, y: snow_height(x, y, sculpt_fn(x, y))
    _add_sockets_and_lanterns(bm, snow_height, sculpt_fn, 12, 3, 4, 5, include_sockets)

    # 1) 반투명 빙청 수정 첨탑(Crystal Spires) 5군락
    crystal_clusters = (
        (2.45, -1.75), (9.45, -2.55), (15.65, 2.35), (4.65, 9.95), (12.45, 9.75),
    )
    for ci, (cx, cy) in enumerate(crystal_clusters):
        cz = gz(cx, cy)
        _add_bevel_box(bm, cx, cy, 0.65, 0.58, cz - 0.10, cz + 0.14, 3, bevel=0.05)
        for j, (dx, dy, h, r, tx, ty) in enumerate((
            (0.0, 0.0, 0.74, 0.15, 0.06, -0.05),
            (-0.18, 0.12, 0.50, 0.11, -0.18, 0.14),
            (0.19, -0.10, 0.46, 0.10, 0.16, 0.18),
            (0.08, 0.18, 0.36, 0.085, 0.12, -0.20),
        )):
            _add_cylinder_prism(bm, cx + dx, cy + dy, cz + 0.04, cz + 0.04 + h, r, 0.015, 6, 6 if j < 2 else 7, tilt_x=tx, tilt_y=ty)

    # 2) 화강암 설원 요새 성벽 & 성가퀴 블록 (북서 -0.95,0.2 / 북동 13.7,-0.7 / 남서 0.9,8.1 / 남동 15.5,7.1)
    for wx, wy, ang in ((-0.95, 0.20, 0.25), (13.65, -0.80, -0.35), (0.85, 8.15, 0.15), (15.45, 7.10, -0.20)):
        wz = gz(wx, wy)
        _add_bevel_box(bm, wx, wy, 1.15, 0.44, wz - 0.12, wz + 0.44, 4, bevel=0.03)
        for m_off in (-0.38, 0.0, 0.38):
            _add_bevel_box(bm, wx + m_off * math.cos(ang), wy + m_off * math.sin(ang), 0.22, 0.34, wz + 0.44, wz + 0.58, 8, bevel=0.02)
        _add_bevel_box(bm, wx, wy, 0.96, 0.38, wz + 0.42, wz + 0.48, 13, bevel=0.03)

    # 3) 남측 얼어붙은 빙하 계곡 & 빙판 다리 & 빙하 호안 바위 (5.1..9.3, y=10.3)
    ice_pts = [Vector((5.05, 9.92)), Vector((6.20, 10.22)), Vector((7.60, 10.58)), Vector((8.95, 10.88))]
    i_edges = [_road_edge_points(ice_pts, off) for off in (-0.44, -0.15, 0.15, 0.44)]
    i_grid = [[bm.verts.new(xyz(p.x, p.y, -0.44)) for p in row] for row in i_edges]
    for r_i in range(3):
        mi = 7 if r_i == 1 else 6
        for k in range(len(ice_pts) - 1):
            f = bm.faces.new((i_grid[r_i][k], i_grid[r_i + 1][k], i_grid[r_i + 1][k + 1], i_grid[r_i][k + 1]))
            f.material_index = mi
            f.smooth = True
    for ri, (rx, ry, sr) in enumerate((
        (5.00, 9.75, 0.34), (5.25, 10.22, 0.32), (8.95, 10.72, 0.36), (8.75, 11.15, 0.32),
        (-1.40, 2.05, 0.34), (-1.15, 5.10, 0.30),
    )):
        rgz = gz(rx, ry)
        _add_uv_sphere_blob(bm, (rx, ry, max(-0.38, rgz + sr * 0.22)), (sr * 0.9, sr * 0.8, sr * 0.62), 3, subdiv=1, seed=820 + ri)
    bx, by = 7.40, 10.48
    _add_bevel_box(bm, bx, by, 0.46, 1.10, -0.20, -0.06, 8, bevel=0.03)
    _add_bevel_box(bm, bx - 0.18, by, 0.08, 1.04, -0.06, 0.04, 13, bevel=0.02)
    _add_bevel_box(bm, bx + 0.18, by, 0.08, 1.04, -0.06, 0.04, 13, bevel=0.02)

    # 4) 눈 덮인 설송 (4단 설송: 짙은 침엽층 아래 + 흰 눈 얹힌 윗층)
    snow_pines = (
        (-1.25, 3.60, 0.44), (5.85, -2.75, 0.48), (11.65, -2.05, 0.46),
        (15.20, 0.15, 0.44), (16.25, 4.95, 0.48), (14.40, 9.95, 0.44),
        (2.55, 10.45, 0.46), (9.80, 10.85, 0.44), (-0.85, 6.95, 0.42),
        (3.85, -2.25, 0.42), (7.70, -3.45, 0.46),
    )
    for idx, (px, py, r) in enumerate(snow_pines):
        pz = gz(px, py)
        _add_cone_tier(bm, px, py, pz - 0.05, pz + 0.22, r * 0.15, r * 0.10, 8, 2)
        for dz0, dz1, s0, s1, mi in (
            (0.14, 0.36, 1.02, 0.42, 0),
            (0.28, 0.44, 0.82, 0.34, 13),
            (0.38, 0.56, 0.72, 0.24, 1),
            (0.49, 0.72, 0.54, 0.05, 13),
        ):
            _add_cone_tier(bm, px, py, pz + dz0, pz + dz1, r * s0, r * s1, 9, mi)

    # 5) 빙청 '가' 석비 (10.85, 9.75)
    mx, my = 10.85, 9.75
    _add_hangul_ga_stele(bm, mx, my, gz(mx, my), 4, 10, 8, 11)

    prop_mats = [
        mats["foliage_lo"], mats["foliage_hi"], mats["trunk"], mats["rock"],
        mats["gate_trim"], mats["lantern"], mats["water"], mats["water_foam"],
        mats["curb"], mats["road"], mats["slate"], mats["portal_core"],
        mats["pad_socket"], mats["flower_white"], mats["flower_gold"],
    ] if len(mats) > 1 else [mats["road"]] * 15
    return _link_bmesh(bm, "V7_설원소품", prop_mats, col, smooth=True)


BIOME_PROP_BUILDERS = {
    "meadow": build_meadow_props,
    "river": build_river_props,
    "ochre": build_ochre_props,
    "snow": build_snow_props,
}


def build_gate_v7(mats: dict) -> tuple[bpy.types.Object, bpy.types.Object]:
    """성문 앞/뒤 석조 아치 쌍기둥과 청록 에너지 장막을 생성한다(overview 0px 비잘림 보장)."""
    gx, gy = 14.62, 7.50
    col_back = bpy.data.collections.new("gate_back")
    col_front = bpy.data.collections.new("gate_front")
    bpy.context.scene.collection.children.link(col_back)
    bpy.context.scene.collection.children.link(col_front)

    # mats list: 0=gate_stone, 1=gate_trim, 2=teal, 3=portal_core, 4=curb
    bm_back = bmesh.new()
    for i in range(3):
        p = gx - 0.68 + i * 0.18
        pts = [(p, gy - 0.10), (p + 0.11, gy), (p, gy + 0.10), (p + 0.065, gy + 0.10), (p + 0.18, gy), (p + 0.065, gy - 0.10)]
        f = bm_back.faces.new([bm_back.verts.new(xyz(u, v, 0.010)) for u, v in pts])
        f.material_index = 2
    # 뒤쪽 지지 석조 계단단 (하단 z=-0.14로 제한해 overview 하단 잘림 방지)
    for x, y, w, h, z in ((14.62, 6.84, 0.62, 0.36, 0.24), (14.96, 6.86, 0.38, 0.30, 0.40)):
        _add_bevel_box(bm_back, x, y, w, h, -0.14, 0.04, 1, bevel=0.03)
        _add_bevel_box(bm_back, x, y, w * 0.84, h * 0.80, 0.04, z, 0, bevel=0.03)
        _add_bevel_box(bm_back, x - 0.06, y, 0.07, h * 0.48, z, z + 0.03, 2, bevel=0.01)

    side_back = gy - 0.42
    _add_bevel_box(bm_back, gx, side_back, 0.44, 0.22, -0.14, 0.09, 1, bevel=0.03)
    _add_bevel_box(bm_back, gx, side_back, 0.28, 0.19, 0.09, 0.56, 0, bevel=0.03)
    _add_bevel_box(bm_back, gx + 0.04, side_back, 0.14, 0.13, 0.36, 0.58, 2, bevel=0.02)
    # 반투명 청록 에너지 포털 장막
    f_portal = bm_back.faces.new([
        bm_back.verts.new(xyz(gx + 0.03, gy - 0.33, 0.02)),
        bm_back.verts.new(xyz(gx + 0.03, gy + 0.33, 0.02)),
        bm_back.verts.new(xyz(gx + 0.03, gy + 0.33, 0.48)),
        bm_back.verts.new(xyz(gx + 0.03, gy - 0.33, 0.48)),
    ])
    f_portal.material_index = 3
    gate_mats = [mats["gate_stone"], mats["gate_trim"], mats["teal"], mats["portal_core"], mats["curb"]]
    back_obj = _link_bmesh(bm_back, "V7_성문뒤", gate_mats, col_back, smooth=True)

    bm_front = bmesh.new()
    side_front = gy + 0.42
    _add_bevel_box(bm_front, gx, side_front, 0.44, 0.22, -0.14, 0.09, 1, bevel=0.03)
    _add_bevel_box(bm_front, gx, side_front, 0.28, 0.19, 0.09, 0.56, 0, bevel=0.03)
    _add_bevel_box(bm_front, gx + 0.04, side_front, 0.14, 0.13, 0.36, 0.58, 2, bevel=0.02)
    # 아치 상인방 & 중앙 키스톤 룬
    _add_bevel_box(bm_front, gx, gy, 0.24, 1.04, 0.46, 0.62, 0, bevel=0.035)
    _add_bevel_box(bm_front, gx, gy, 0.28, 0.44, 0.52, 0.66, 4, bevel=0.03)
    _add_bevel_box(bm_front, gx - 0.01, gy, 0.12, 0.30, 0.62, 0.69, 3, bevel=0.02)
    front_obj = _link_bmesh(bm_front, "V7_성문앞", gate_mats, col_front, smooth=True)
    return back_obj, front_obj


def build_pad_mesh_v7(mats: dict, selected: bool) -> bpy.types.Object:
    """지면 매립형 세라믹/석재 육각 설치대 메쉬를 생성한다(idle과 selected가 동일 외곽 실루엣 유지)."""
    bm = bmesh.new()
    points = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
    radius = SPEC["padRadius"]
    # idle/selected가 정확히 같은 외부 꼭짓점을 공유해야 alpha 채널 바이트 일치가 보장된다!
    # 0=pad_base, 1=pad_rim, 2=pad_face, 3=pad_cross
    layers = [
        (-0.044, radius * 1.00, 0),
        (-0.008, radius * 0.98, 1),
        (0.006, radius * 0.84, 1),
        (0.012, radius * 0.72, 2),
    ]
    rings = [[bm.verts.new((px * s, py * s, z)) for px, py in points] for z, s, _ in layers]
    for idx in range(len(layers) - 1):
        mi = layers[idx + 1][2]
        r0, r1 = rings[idx], rings[idx + 1]
        for k in range(6):
            nk = (k + 1) % 6
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            f.material_index = mi
            f.smooth = True
    top_face = bm.faces.new(rings[-1])
    top_face.material_index = 2
    top_face.smooth = False

    # 중앙 '+' 표식 (카메라 위에서도 선명하게 보이도록 두께·높이 강화)
    for direction in (RIGHT, BACK):
        across = Vector((-direction.y, direction.x, 0))
        pts = [
            direction * u + across * v + Vector((0, 0, 0.015))
            for u, v in ((-0.105, -0.022), (0.105, -0.022), (0.105, 0.022), (-0.105, 0.022))
        ]
        f = bm.faces.new([bm.verts.new(p) for p in pts])
        f.material_index = 3

    pad_mats = (
        [mats["pad_base"], mats["active_rim"], mats["active_face"], mats["active_cross"]]
        if selected
        else [mats["pad_base"], mats["pad_rim"], mats["pad_face"], mats["pad_cross"]]
    )
    return _link_bmesh(bm, "V7_설치대", pad_mats, bpy.context.scene.collection, smooth=True)


def build_slot_mask_obj(flat_white_mat: bpy.types.Material) -> bpy.types.Object:
    bm = bmesh.new()
    points = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
    radius = SPEC["padRadius"] * 1.02
    for slot in PLATEAU["slots"]:
        sx, sy = slot["x"] + 0.5, slot["y"] + 0.5
        f = bm.faces.new([bm.verts.new((sx + px * radius, -sy + py * radius, 0.02)) for px, py in points])
        f.material_index = 0
    return _link_bmesh(bm, "V7_슬롯마스크", flat_white_mat, bpy.context.scene.collection, smooth=False)
