"""V9 Blender 5.2.3 LTS 초고밀도 세라믹·석조 미니어처 디오라마 지형·도로·식생·성문·패드 빌더."""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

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
V9_3X_SIZE = (3072, 1911)
V9_SUPERSAMPLE_SIZE = (6144, 3822)

# 도로·슬롯과 겹치지 않는 검증된 등불 안전 좌표 (V7/V9 계약 고정)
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

# 4학년(river) 남북 S-커브 운하 중심선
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
    mounds = (
        0.48 * math.exp(-((x - 10.6) / 3.4) ** 2 - ((y - (-2.3)) / 1.9) ** 2)
        + 0.42 * math.exp(-((x - 2.2) / 3.2) ** 2 - ((y - (-2.6)) / 1.8) ** 2)
        + 0.24 * math.exp(-((x - 4.2) / 1.6) ** 2 - ((y - 7.3) / 1.1) ** 2)
        + 0.36 * math.exp(-((x - 15.8) / 2.2) ** 2 - ((y - 2.2) / 2.2) ** 2)
    )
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
    stream_d = _seg_dist(x, y, 3.85, 9.48, 8.65, 11.05)
    stream_carve = 0.72 * (1.0 - smoothstep(0.28, 0.90, stream_d))

    raw_z = _smooth_terrace(mounds - cliff_drop, step=0.28, sharpness=3.8) - stream_carve
    # 2중 주파수 유기적 기복으로 평면감 감소
    raw_z += 0.036 * math.sin(0.9 * x + 0.5 * y) * math.cos(0.7 * y - 0.3 * x)
    raw_z += 0.016 * math.sin(2.4 * x - 1.9 * y) * math.cos(2.1 * y + 1.4 * x)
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


def _polyline_dist(x: float, y: float, pts: tuple[tuple[float, float], ...]) -> float:
    best = 1e9
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        d = _seg_dist(x, y, ax, ay, bx, by)
        if d < best:
            best = d
    return best


def river_height(x: float, y: float, sculpt: float) -> float:
    """4학년 청류 수로 고도: 남북 관통 운하 + 습윤 구릉."""
    d_canal = _polyline_dist(x, y, RIVER_CANAL_PTS)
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
    ripple = sculpt * (0.025 * math.sin(0.8 * x - 0.6 * y) + 0.014 * math.cos(2.3 * x + 1.8 * y))
    return base_z - max(canal_carve, trib_carve) + ripple


def ochre_height(x: float, y: float, sculpt: float) -> float:
    """5학년 황토 분지 고도: 각진 적갈색 단층 메사 & 건조 협곡."""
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
    strata = 0.015 * math.sin(2.8 * x + 1.2 * y) * math.cos(1.7 * y)
    return sculpt * (raw - _smooth_terrace(out_drop, step=0.22, sharpness=7.5) + strata)


def snow_height(x: float, y: float, sculpt: float) -> float:
    """6학년 설원 성채 고도: 직각 계단식 화강암 방벽 축대 & 빙하 크레바스."""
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
    snow_drift = (
        0.09 * math.sin(0.95 * x + 0.7 * y)
        + 0.05 * math.cos(1.6 * y - 0.8 * x)
        + 0.018 * math.sin(3.0 * x - 2.4 * y)
    )
    return sculpt * (raw + snow_drift)


BIOME_HEIGHT_FNS = {
    "meadow": meadow_height,
    "river": river_height,
    "ochre": ochre_height,
    "snow": snow_height,
}


def build_terrain_object_v9(mats: dict, sculpt_fn, height_fn, col: bpy.types.Collection) -> bpy.types.Object:
    """V9 초고밀도 지형 메쉬 (step=0.12)를 생성한다."""
    bm = bmesh.new()
    step = 0.12
    nx = int((27.5 - (-11.5)) / step) + 1
    ny = int((19.5 - (-11.5)) / step) + 1
    xs = [round(-11.5 + i * step, 4) for i in range(nx)]
    ys = [round(-11.5 + j * step, 4) for j in range(ny)]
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
    return _link_bmesh(bm, "V9_고원지형", mats["terrain"], col, smooth=True)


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


def _resample_polyline(nodes: list[Vector], spacing: float) -> list[tuple[Vector, Vector, float]]:
    """폴리라인을 호 길이 등간격으로 리샘플링해 (위치, 단위법선, 누적호길이) 목록을 반환한다."""
    cum = [0.0]
    for a, b in zip(nodes, nodes[1:]):
        cum.append(cum[-1] + (b - a).length)
    total = cum[-1]
    n_steps = max(2, int(round(total / spacing)))
    samples: list[tuple[Vector, Vector]] = []
    seg_idx = 0
    for k in range(n_steps + 1):
        s = (k / n_steps) * total
        while seg_idx < len(cum) - 2 and cum[seg_idx + 1] < s:
            seg_idx += 1
        s0, s1 = cum[seg_idx], cum[seg_idx + 1]
        t = 0.0 if s1 - s0 < 1e-9 else (s - s0) / (s1 - s0)
        pos = nodes[seg_idx].lerp(nodes[seg_idx + 1], t)
        samples.append((pos, s))

    result: list[tuple[Vector, Vector, float]] = []
    for i, (pos, s) in enumerate(samples):
        prev = samples[max(0, i - 1)][0]
        nxt = samples[min(len(samples) - 1, i + 1)][0]
        tang = nxt - prev
        if tang.length < 1e-8:
            tang = Vector((1.0, 0.0))
        else:
            tang.normalize()
        norm = Vector((-tang.y, tang.x))
        result.append((pos, norm, s))
    return result


def _add_curved_stone_block(
    bm: bmesh.types.BMesh,
    p0: Vector,
    n0: Vector,
    p1: Vector,
    n1: Vector,
    u0: float,
    u1: float,
    z_bot: float,
    z_top: float,
    mat_idx: int,
    tilt_u: float = 0.0,
    tilt_v: float = 0.0,
    inset_top: float = 0.011,
    bevel_h: float = 0.0055,
):
    """도로 중심선과 법선 기반의 4각 사다리꼴 판석/연석 블록(상단 모따기 2단)을 생성한다."""
    mid_u = (u0 + u1) * 0.5
    half_u = max(0.015, (u1 - u0) * 0.5)

    def make_ring(inset: float, z_base: float, is_top: bool):
        pts2 = [
            p0 + n0 * (u0 + inset),
            p0 + n0 * (u1 - inset),
            p1 + n1 * (u1 - inset),
            p1 + n1 * (u0 + inset),
        ]
        # 코너 뒤틀림 방지: 사각형 대각 교차 시 중심 기준 안전 클램프
        t_dir = (p1 - p0)
        t_len = t_dir.length
        if t_len > 1e-6 and inset > 0.0:
            t_n = t_dir / t_len
            sh = min(inset, t_len * 0.25)
            pts2[0] = pts2[0] + t_n * sh
            pts2[1] = pts2[1] + t_n * sh
            pts2[2] = pts2[2] - t_n * sh
            pts2[3] = pts2[3] - t_n * sh
        ring = []
        for idx, pt in enumerate(pts2):
            du = (u0 if idx in (0, 3) else u1) - mid_u
            dv = -0.5 if idx < 2 else 0.5
            dz = (du * tilt_u + dv * tilt_v) if is_top else 0.0
            ring.append(bm.verts.new(xyz(pt.x, pt.y, z_base + dz)))
        return ring

    bot = make_ring(0.0, z_bot, False)
    mid = make_ring(inset_top * 0.25, max(z_bot + 0.002, z_top - bevel_h), True)
    top = make_ring(min(inset_top, half_u * 0.45), z_top, True)

    for k in range(4):
        nk = (k + 1) % 4
        f1 = bm.faces.new((bot[k], bot[nk], mid[nk], mid[k]))
        f1.material_index = mat_idx
        f1.smooth = False
        f2 = bm.faces.new((mid[k], mid[nk], top[nk], top[k]))
        f2.material_index = mat_idx
        f2.smooth = True
    ft = bm.faces.new(top)
    ft.material_index = mat_idx
    ft.smooth = True


def _add_bevel_box(bm: bmesh.types.BMesh, x: float, y: float, w: float, h: float, z0: float, z1: float, mat_idx: int, bevel: float = 0.02, segments: int = 2):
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
    for f in faces:
        f.material_index = mat_idx
        f.smooth = True
    extra_faces = []
    if bevel > 0.0:
        bev = bmesh.ops.bevel(bm, geom=edges, offset=min(bevel, sx * 0.28, sy * 0.28, sz * 0.28), segments=segments, affect="EDGES", clamp_overlap=True)
        extra_faces = bev.get("faces", [])
    for f in (*faces, *extra_faces):
        if f.is_valid:
            f.material_index = mat_idx
            f.smooth = True


def build_inlaid_road_v9(mats: dict, col: bpy.types.Collection, mask_mode: bool = False) -> bpy.types.Object:
    """지면에 매립된 개별 판석·연석·줄눈 베드와 마름돌 입구 아치를 생성한다."""
    bm = bmesh.new()
    nodes = route_nodes()

    if mask_mode:
        profile = [(-0.365, -0.025), (-0.292, 0.006), (0.292, 0.006), (0.365, -0.025)]
        rings = [_road_edge_points(nodes, off) for off, _ in profile]
        verts_grid = [[bm.verts.new(xyz(p.x, p.y, z)) for p in edge] for (_, z), edge in zip(profile, rings)]
        for r_idx in range(len(profile) - 1):
            a_row, b_row = verts_grid[r_idx], verts_grid[r_idx + 1]
            for k in range(len(nodes) - 1):
                f = bm.faces.new((a_row[k], b_row[k], b_row[k + 1], a_row[k + 1]))
                f.material_index = 0
        return _link_bmesh(bm, "V9_도로마스크", [mats["road"]], col, smooth=False)

    # material slots:
    # 0=road, 1=curb, 2=joint, 3=gate_stone, 4=gate_trim, 5=amber, 6=road_alt, 7=road_warm, 8=curb_alt
    # 1) 하부 모르타르/줄눈 베드 (지면 아래에서 연석 바깥까지 연속 잠금)
    bed_profile = [
        (-0.372, -0.030, 2),
        (-0.352, 0.001, 2),
        (0.352, 0.001, 2),
        (0.372, -0.030, 2),
    ]
    bed_rings = [_road_edge_points(nodes, off) for off, _, _ in bed_profile]
    bed_grid = [[bm.verts.new(xyz(p.x, p.y, z)) for p in edge] for (_, z, _), edge in zip(bed_profile, bed_rings)]
    for r_idx in range(len(bed_profile) - 1):
        a_row, b_row = bed_grid[r_idx], bed_grid[r_idx + 1]
        for k in range(len(nodes) - 1):
            f = bm.faces.new((a_row[k], b_row[k], b_row[k + 1], a_row[k + 1]))
            f.material_index = 2
            f.smooth = True

    rng = random.Random(20261212)

    # 2) 개별 분할 연석 블록 (호 길이 ~0.24 간격)
    curb_samples = _resample_polyline(nodes, 0.24)
    for i in range(len(curb_samples) - 1):
        p0, n0, _ = curb_samples[i]
        p1, n1, _ = curb_samples[i + 1]
        seg_dir = (p1 - p0)
        if seg_dir.length < 0.04:
            continue
        # 블록 양 끝 줄눈 틈새
        gap = 0.009
        t_unit = seg_dir.normalized()
        c0 = p0 + t_unit * gap
        c1 = p1 - t_unit * gap
        if (c1 - c0).length < 0.03:
            continue
        for side in (-1.0, 1.0):
            u_inner = 0.289 * side
            u_outer = 0.356 * side
            u_a, u_b = (u_outer, u_inner) if side < 0 else (u_inner, u_outer)
            # 코너 안쪽에서는 연석 폭을 약간 축소해 자가교차 방지
            if i > 0 and i < len(curb_samples) - 2:
                d_inner = ((c1 + n1 * u_inner) - (c0 + n0 * u_inner)).dot(t_unit)
                if d_inner < 0.02:
                    continue
            z_top = 0.023 + rng.uniform(-0.003, 0.005)
            mi = 1 if (i + (0 if side < 0 else 1)) % 3 != 0 else 8
            _add_curved_stone_block(
                bm, c0, n0, c1, n1, u_a, u_b, -0.004, z_top, mi,
                tilt_u=rng.uniform(-0.008, 0.008),
                tilt_v=rng.uniform(-0.003, 0.003),
                inset_top=0.008, bevel_h=0.006,
            )

    # 3) 개별 판석 / 포석 (Running bond 교대 배열, 2열 ↔ 3열 교차)
    paver_samples = _resample_polyline(nodes, 0.21)
    road_mats_choices = (0, 0, 6, 7, 0, 6)
    for i in range(len(paver_samples) - 1):
        p0, n0, _ = paver_samples[i]
        p1, n1, _ = paver_samples[i + 1]
        seg_dir = p1 - p0
        seg_len = seg_dir.length
        if seg_len < 0.05:
            continue
        t_unit = seg_dir / seg_len
        gap_long = 0.009
        b0 = p0 + t_unit * gap_long
        b1 = p1 - t_unit * gap_long
        if (b1 - b0).length < 0.03:
            continue

        # 짝수/홀수 행 교대로 2분할 ↔ 3분할 (엇갈림 줄눈)
        if i % 2 == 0:
            splits = [-0.282, -0.095 + rng.uniform(-0.018, 0.018), 0.095 + rng.uniform(-0.018, 0.018), 0.282]
        else:
            splits = [-0.282, 0.0 + rng.uniform(-0.028, 0.028), 0.282]

        for j in range(len(splits) - 1):
            ua = splits[j] + (0.008 if j > 0 else 0.004)
            ub = splits[j + 1] - (0.008 if j < len(splits) - 2 else 0.004)
            if ub - ua < 0.05:
                continue
            # 급커브 안쪽 블록 최소 길이 확인
            if ((b1 + n1 * ua) - (b0 + n0 * ua)).dot(t_unit) < 0.025:
                continue
            if ((b1 + n1 * ub) - (b0 + n0 * ub)).dot(t_unit) < 0.025:
                continue
            z_top = 0.011 + rng.uniform(-0.0025, 0.004)
            mi = rng.choice(road_mats_choices)
            _add_curved_stone_block(
                bm, b0, n0, b1, n1, ua, ub, -0.002, z_top, mi,
                tilt_u=rng.uniform(-0.007, 0.007),
                tilt_v=rng.uniform(-0.0025, 0.0025),
                inset_top=0.010, bevel_h=0.0045,
            )

    # 4) 입구 관문 (0.04, 1.50): 3단 마름돌 석조 아치 + 쐐기돌 상인방 + 앰버 룬 + 바닥 3화살표
    ex, ey = 0.04, 1.50
    for sign in (-1, 1):
        sy = ey + 0.37 * sign
        _add_bevel_box(bm, ex, sy, 0.40, 0.20, -0.08, 0.08, 4, bevel=0.022, segments=3)
        # 3단 마름돌 기둥
        _add_bevel_box(bm, ex, sy, 0.26, 0.16, 0.08, 0.19, 3, bevel=0.02, segments=2)
        _add_bevel_box(bm, ex, sy, 0.24, 0.15, 0.195, 0.31, 8, bevel=0.02, segments=2)
        _add_bevel_box(bm, ex, sy, 0.25, 0.16, 0.315, 0.42, 3, bevel=0.02, segments=2)
        _add_bevel_box(bm, ex + 0.055, sy, 0.10, 0.09, 0.26, 0.43, 5, bevel=0.015, segments=2)
    # 상인방 3분할 쐐기돌 + 관문 지붕 캡
    for k, oy in enumerate((-0.30, 0.0, 0.30)):
        _add_bevel_box(bm, ex, ey + oy, 0.20, 0.29, 0.36, 0.50 if k != 1 else 0.53, 3 if k != 1 else 8, bevel=0.025, segments=3)
    _add_bevel_box(bm, ex - 0.02, ey, 0.24, 0.58, 0.46, 0.56, 4, bevel=0.022, segments=3)
    for i in range(3):
        p = ex + 0.22 + i * 0.19
        pts = [(p, ey - 0.105), (p + 0.12, ey), (p, ey + 0.105), (p + 0.07, ey + 0.105), (p + 0.19, ey), (p + 0.07, ey - 0.105)]
        f = bm.faces.new([bm.verts.new(xyz(u, v, 0.016)) for u, v in pts])
        f.material_index = 5

    road_mats = [
        mats["road"], mats["curb"], mats["joint"], mats["gate_stone"],
        mats["gate_trim"], mats["amber"], mats["road_alt"], mats["road_warm"], mats["curb_alt"],
    ]
    return _link_bmesh(bm, "V9_매립도로", road_mats, col, smooth=True)


def _add_faceted_rock(bm: bmesh.types.BMesh, center: tuple[float, float, float], radii: tuple[float, float, float], mat_idx: int, seed: int = 1):
    """Subdiv=3 구에 다중 평면 절삭 및 노이즈를 가해 자연스럽고 각진 암석을 생성한다."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    verts = ret["verts"]
    faces = list({f for v in verts for f in v.link_faces})
    cx, cy, cz = center
    rx, ry, rz = radii
    rng = random.Random(seed)
    planes = []
    for _ in range(5):
        v = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.3, 1.0))).normalized()
        d = rng.uniform(0.62, 0.85)
        planes.append((v, d))
    for v in verts:
        p = v.co.copy()
        for pn, pd in planes:
            proj = p.dot(pn)
            if proj > pd:
                p -= pn * (proj - pd) * 0.72
        n1 = 0.08 * math.sin(p.x * 4.5 + seed) * math.cos(p.y * 4.1 - seed * 0.7)
        n2 = 0.04 * math.cos(p.z * 7.2 + p.x * 5.3 + seed)
        p *= (1.0 + n1 + n2)
        v.co.x = cx + p.x * rx
        v.co.y = -cy + p.y * ry
        v.co.z = cz + p.z * rz
    for f in faces:
        f.material_index = mat_idx
        f.smooth = False


def _add_leaf_cluster(bm: bmesh.types.BMesh, center: tuple[float, float, float], radii: tuple[float, float, float], mat_idx: int, seed: int = 1):
    """이중 주파수 변위로 잎덩이 요철을 살린 고밀도 수관 클러스터."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    verts = ret["verts"]
    faces = list({f for v in verts for f in v.link_faces})
    cx, cy, cz = center
    rx, ry, rz = radii
    for v in verts:
        p = v.co
        wobble = (
            1.0
            + 0.14 * math.sin(p.x * 4.2 + seed * 1.7) * math.cos(p.y * 4.6 - seed)
            + 0.07 * math.sin(p.z * 8.4 + p.x * 6.1 + seed * 2.3)
        )
        v.co.x = cx + p.x * rx * wobble
        v.co.y = -cy + p.y * ry * wobble
        v.co.z = cz + p.z * rz * wobble
    for f in faces:
        f.material_index = mat_idx
        f.smooth = True


def _add_star_pine_tier(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    z0: float,
    z1: float,
    r_bot: float,
    r_top: float,
    segs: int,
    yaw: float,
    mat_idx: int,
    jag: float = 0.28,
):
    """짝수/홀수 꼭짓점 반경을 교차해 침엽수 가지 삐죽거림이 살아나는 별모양 원뿔 층."""
    n = segs * 2
    ring_bot = []
    ring_top = []
    for k in range(n):
        ang = yaw + k * math.tau / n
        scale = 1.0 if k % 2 == 0 else (1.0 - jag)
        ca, sa = math.cos(ang), math.sin(ang)
        dz_tip = -0.025 * r_bot if k % 2 == 0 else 0.015 * r_bot
        ring_bot.append(bm.verts.new((cx + ca * r_bot * scale, -cy + sa * r_bot * scale, z0 + dz_tip)))
        ring_top.append(bm.verts.new((cx + ca * r_top * (0.85 + 0.15 * scale), -cy + sa * r_top * (0.85 + 0.15 * scale), z1)))

    for k in range(n):
        nk = (k + 1) % n
        fs = bm.faces.new((ring_bot[k], ring_bot[nk], ring_top[nk], ring_top[k]))
        fs.material_index = mat_idx
        fs.smooth = True
    f_bot = bm.faces.new(list(reversed(ring_bot)))
    f_bot.material_index = mat_idx
    f_top = bm.faces.new(ring_top)
    f_top.material_index = mat_idx


def _add_tapered_trunk(bm: bmesh.types.BMesh, cx: float, cy: float, z0: float, z1: float, r_bot: float, r_top: float, segs: int, mat_idx: int, lean_x: float = 0.0, lean_y: float = 0.0):
    """뿌리 플레어(flare)와 2단 굽힘이 있는 14각 나무 기둥."""
    rings = []
    for t, r_mul in ((0.0, 1.45), (0.28, 1.02), (0.68, 0.85), (1.0, 0.72)):
        z = z0 + (z1 - z0) * t
        r = (r_bot * (1 - t) + r_top * t) * r_mul
        ox = lean_x * (t * t)
        oy = lean_y * (t * t)
        ring = []
        for k in range(segs):
            ang = k * math.tau / segs
            flute = 1.0 + (0.14 * math.sin(ang * 5.0) if t < 0.35 else 0.04 * math.sin(ang * 4.0))
            ring.append(bm.verts.new((cx + ox + math.cos(ang) * r * flute, -cy + oy + math.sin(ang) * r * flute, z)))
        rings.append(ring)
    for r_i in range(len(rings) - 1):
        a, b = rings[r_i], rings[r_i + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            f = bm.faces.new((a[k], a[nk], b[nk], b[k]))
            f.material_index = mat_idx
            f.smooth = True
    ft = bm.faces.new(rings[-1])
    ft.material_index = mat_idx


def _add_broadleaf_tree_v9(bm: bmesh.types.BMesh, px: float, py: float, gz: float, r: float, idx: int, m_lo: int, m_mid: int, m_hi: int, m_trunk: int):
    rng = random.Random(1000 + idx)
    lx = rng.uniform(-0.05, 0.05) * r
    ly = rng.uniform(-0.05, 0.05) * r
    _add_tapered_trunk(bm, px, py, gz - 0.06, gz + 0.30, r * 0.18, r * 0.10, 14, m_trunk, lx, ly)
    # 작은 가지 2개
    for b_i, (ang, b_len) in enumerate(((0.9 + idx, r * 0.34), (3.8 + idx, r * 0.30))):
        bx, by = px + math.cos(ang) * b_len * 0.45, py + math.sin(ang) * b_len * 0.45
        _add_tapered_trunk(bm, bx, by, gz + 0.16, gz + 0.34, r * 0.07, r * 0.04, 8, m_trunk, math.cos(ang) * 0.08, math.sin(ang) * 0.08)

    # 11개 다층 잎 클러스터 (하단 어두움 → 중간 → 상단 햇빛 하이라이트)
    clusters = (
        (0.0, 0.0, 0.34, 0.68, 0.64, 0.44, m_lo),
        (-0.34, 0.20, 0.32, 0.50, 0.46, 0.36, m_lo),
        (0.32, 0.24, 0.33, 0.48, 0.45, 0.35, m_lo),
        (0.28, -0.26, 0.36, 0.50, 0.46, 0.38, m_mid),
        (-0.26, -0.28, 0.37, 0.46, 0.44, 0.36, m_mid),
        (0.04, 0.36, 0.35, 0.45, 0.42, 0.34, m_mid),
        (-0.38, -0.02, 0.40, 0.44, 0.42, 0.34, m_mid),
        (0.38, 0.02, 0.41, 0.44, 0.40, 0.34, m_hi),
        (-0.14, 0.12, 0.47, 0.46, 0.42, 0.34, m_hi),
        (0.16, -0.14, 0.49, 0.44, 0.42, 0.34, m_hi),
        (0.0, 0.0, 0.56, 0.38, 0.35, 0.28, m_hi),
    )
    for ci, (dx, dy, dz, sx, sy, sz, mi) in enumerate(clusters):
        _add_leaf_cluster(
            bm,
            (px + dx * r, py + dy * r, gz + dz * (r / 0.45)),
            (r * sx, r * sy, r * sz),
            mi,
            seed=idx * 31 + ci,
        )


def _add_pine_tree_v9(bm: bmesh.types.BMesh, px: float, py: float, gz: float, r: float, idx: int, m_lo: int, m_mid: int, m_hi: int, m_trunk: int, snow_cap: int | None = None):
    _add_tapered_trunk(bm, px, py, gz - 0.06, gz + 0.26, r * 0.17, r * 0.09, 12, m_trunk)
    tiers = (
        (0.12, 0.32, 1.06, 0.48, m_lo, 0.26),
        (0.23, 0.44, 0.90, 0.38, m_lo, 0.28),
        (0.34, 0.55, 0.74, 0.28, m_mid, 0.28),
        (0.45, 0.65, 0.58, 0.18, m_mid, 0.26),
        (0.55, 0.76, 0.40, 0.06, m_hi, 0.22),
    )
    for ti, (dz0, dz1, s0, s1, mi, jag) in enumerate(tiers):
        yaw = idx * 0.7 + ti * 0.42
        _add_star_pine_tier(bm, px, py, gz + dz0, gz + dz1, r * s0, r * s1, 8, yaw, mi, jag=jag)
        if snow_cap is not None and ti in (1, 3, 4):
            _add_star_pine_tier(bm, px, py, gz + dz0 + 0.06, gz + dz1 + 0.025, r * s0 * 0.86, r * s1 * 0.96, 8, yaw + 0.1, snow_cap, jag=jag * 0.8)


def _add_cylinder_prism(bm: bmesh.types.BMesh, cx: float, cy: float, z0: float, z1: float, r_bot: float, r_top: float, segs: int, mat_idx: int, tilt_x: float = 0.0, tilt_y: float = 0.0, smooth: bool = False):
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
        f.smooth = smooth


def _add_lantern_v9(bm: bmesh.types.BMesh, lx: float, ly: float, lz: float, rock_mi: int, trim_mi: int, lantern_mi: int):
    # 팔각 기단
    _add_cylinder_prism(bm, lx, ly, lz - 0.04, lz + 0.06, 0.125, 0.105, 8, rock_mi, smooth=False)
    # 홈 파인 석주
    _add_cylinder_prism(bm, lx, ly, lz + 0.06, lz + 0.25, 0.056, 0.048, 8, trim_mi, smooth=False)
    # 등불 상부 받침
    _add_bevel_box(bm, lx, ly, 0.16, 0.16, lz + 0.24, lz + 0.28, trim_mi, bevel=0.015)
    # 발광 코어 + 4모서리 기둥 프레임
    _add_bevel_box(bm, lx, ly, 0.115, 0.115, lz + 0.28, lz + 0.375, lantern_mi, bevel=0.012)
    for sx in (-0.062, 0.062):
        for sy in (-0.062, 0.062):
            _add_bevel_box(bm, lx + sx, ly + sy, 0.022, 0.022, lz + 0.275, lz + 0.38, trim_mi, bevel=0.004)
    # 이중 처마 지붕 + 보주
    _add_bevel_box(bm, lx, ly, 0.22, 0.22, lz + 0.375, lz + 0.415, trim_mi, bevel=0.022)
    _add_bevel_box(bm, lx, ly, 0.14, 0.14, lz + 0.415, lz + 0.445, rock_mi, bevel=0.02)
    _add_cylinder_prism(bm, lx, ly, lz + 0.445, lz + 0.48, 0.032, 0.012, 8, trim_mi, smooth=True)


def _add_sockets_and_lanterns_v9(bm: bmesh.types.BMesh, height_fn, sculpt_fn, socket_mi: int, curb_mi: int, rock_mi: int, trim_mi: int, lantern_mi: int, include_sockets: bool):
    if include_sockets:
        hex_r = SPEC["padRadius"] * 1.03
        inner_r = hex_r * 0.87
        hex_pts = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
        for slot in PLATEAU["slots"]:
            sx, sy = slot["x"] + 0.5, slot["y"] + 0.5
            outer_b = [bm.verts.new((sx + px * hex_r, -sy + py * hex_r, -0.006)) for px, py in hex_pts]
            outer_t = [bm.verts.new((sx + px * hex_r * 0.98, -sy + py * hex_r * 0.98, 0.005)) for px, py in hex_pts]
            inner_t = [bm.verts.new((sx + px * inner_r, -sy + py * inner_r, 0.004)) for px, py in hex_pts]
            inner_b = [bm.verts.new((sx + px * inner_r * 0.92, -sy + py * inner_r * 0.92, -0.003)) for px, py in hex_pts]
            for k in range(6):
                nk = (k + 1) % 6
                f1 = bm.faces.new((outer_b[k], outer_b[nk], outer_t[nk], outer_t[k]))
                f1.material_index = curb_mi
                f2 = bm.faces.new((outer_t[k], outer_t[nk], inner_t[nk], inner_t[k]))
                f2.material_index = curb_mi
                f3 = bm.faces.new((inner_t[k], inner_t[nk], inner_b[nk], inner_b[k]))
                f3.material_index = socket_mi
            fc = bm.faces.new(inner_b)
            fc.material_index = socket_mi
            fc.smooth = False

    for lx, ly in LANTERN_SPOTS:
        lz = height_fn(lx, ly, sculpt_fn(lx, ly))
        _add_lantern_v9(bm, lx, ly, lz, rock_mi, trim_mi, lantern_mi)


def _add_hangul_ga_stele(bm: bmesh.types.BMesh, mx: float, my: float, mz: float, trim_mi: int, slate_mi: int, cap_mi: int, rune_mi: int):
    _add_bevel_box(bm, mx, my, 0.78, 0.64, mz - 0.08, mz + 0.06, trim_mi, bevel=0.025, segments=3)
    _add_bevel_box(bm, mx, my, 0.66, 0.52, mz + 0.06, mz + 0.14, cap_mi, bevel=0.025, segments=3)
    _add_bevel_box(bm, mx, my, 0.54, 0.42, mz + 0.14, mz + 0.62, slate_mi, bevel=0.04, segments=3)
    _add_bevel_box(bm, mx, my, 0.46, 0.36, mz + 0.62, mz + 0.70, cap_mi, bevel=0.025, segments=3)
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


def _add_water_ribbon_v9(bm: bmesh.types.BMesh, pts: list[Vector], half_width: float, z_base: float, water_mi: int):
    """단일 water 머티리얼 + 폭 9분할 + 잔물결 요철을 가진 자연스러운 수면 리본."""
    samples = _resample_polyline(pts, 0.22)
    offsets = [(-1.0 + 2.0 * i / 8.0) * half_width for i in range(9)]
    grid = []
    for o_idx, off in enumerate(offsets):
        row = []
        for s_idx, (pos, norm, arc) in enumerate(samples):
            pt = pos + norm * off
            ripple = 0.008 * math.sin(arc * 4.5 + off * 5.0) * math.cos(arc * 2.1 - off * 3.0)
            row.append(bm.verts.new(xyz(pt.x, pt.y, z_base + ripple)))
        grid.append(row)
    for r_i in range(len(offsets) - 1):
        for k in range(len(samples) - 1):
            f = bm.faces.new((grid[r_i][k], grid[r_i + 1][k], grid[r_i + 1][k + 1], grid[r_i][k + 1]))
            f.material_index = water_mi
            f.smooth = True


def _add_flower_cluster_v9(bm: bmesh.types.BMesh, ox: float, oy: float, oz: float, petal_mi: int, center_mi: int, leaf_mi: int, seed: int):
    """잎사귀 받침 + 5개 꽃잎 + 중앙 꽃술로 이루어진 미세 3D 꽃."""
    rng = random.Random(seed)
    yaw = rng.uniform(0, math.tau)
    # 작은 녹색 잎 받침 2장
    for li in range(2):
        ang = yaw + li * 2.4
        vx = math.cos(ang) * 0.045
        vy = math.sin(ang) * 0.045
        nx, ny = -math.sin(ang) * 0.016, math.cos(ang) * 0.016
        f = bm.faces.new([
            bm.verts.new(xyz(ox, oy, oz + 0.006)),
            bm.verts.new(xyz(ox + vx * 0.5 + nx, oy + vy * 0.5 + ny, oz + 0.018)),
            bm.verts.new(xyz(ox + vx, oy + vy, oz + 0.012)),
            bm.verts.new(xyz(ox + vx * 0.5 - nx, oy + vy * 0.5 - ny, oz + 0.018)),
        ])
        f.material_index = leaf_mi
    # 5개 꽃잎
    z_fl = oz + 0.028
    for pi in range(5):
        ang = yaw + pi * math.tau / 5.0
        ca, sa = math.cos(ang), math.sin(ang)
        na, nb = -sa * 0.015, ca * 0.015
        f = bm.faces.new([
            bm.verts.new(xyz(ox + ca * 0.008, oy + sa * 0.008, z_fl)),
            bm.verts.new(xyz(ox + ca * 0.025 + na, oy + sa * 0.025 + nb, z_fl + 0.008)),
            bm.verts.new(xyz(ox + ca * 0.042, oy + sa * 0.042, z_fl + 0.005)),
            bm.verts.new(xyz(ox + ca * 0.025 - na, oy + sa * 0.025 - nb, z_fl + 0.008)),
        ])
        f.material_index = petal_mi
        f.smooth = True
    # 중앙 꽃술
    _add_leaf_cluster(bm, (ox, oy, z_fl + 0.006), (0.014, 0.014, 0.010), center_mi, seed=seed + 9)


def _add_grass_tuft(bm: bmesh.types.BMesh, gx: float, gy: float, gz: float, scale: float, mat_idx: int, rng: random.Random):
    """3~4장의 굽고 부드러운 풀잎 칼날로 구성된 3D 풀포기 (과도한 가시 돌출 방지)."""
    n_blades = rng.randint(3, 4)
    base_yaw = rng.uniform(0.0, math.tau)
    for b in range(n_blades):
        ang = base_yaw + b * (math.tau / n_blades) + rng.uniform(-0.28, 0.28)
        h = scale * rng.uniform(0.042, 0.078)
        reach = scale * rng.uniform(0.045, 0.075)
        w = scale * 0.022
        ca, sa = math.cos(ang), math.sin(ang)
        px, py = -sa * w, ca * w
        p0 = bm.verts.new(xyz(gx - px, gy - py, gz - 0.008))
        p1 = bm.verts.new(xyz(gx + px, gy + py, gz - 0.008))
        m0 = bm.verts.new(xyz(gx + ca * reach * 0.48 - px * 0.72, gy + sa * reach * 0.48 - py * 0.72, gz + h * 0.58))
        m1 = bm.verts.new(xyz(gx + ca * reach * 0.48 + px * 0.72, gy + sa * reach * 0.48 + py * 0.72, gz + h * 0.58))
        tip = bm.verts.new(xyz(gx + ca * reach, gy + sa * reach, gz + h * 0.92))
        f1 = bm.faces.new((p0, p1, m1, m0))
        f2 = bm.faces.new((m0, m1, tip))
        f1.material_index = mat_idx
        f2.material_index = mat_idx
        f1.smooth = True
        f2.smooth = True


def build_ground_scatter_v9(biome: str, mats: dict, road_dist, slot_dist, sculpt_fn, col: bpy.types.Collection):
    """프롭 마스크와 독립된 지표 식생·길가 풀 겹침·자갈·꽃 군락 오브젝트를 생성한다."""
    bm = bmesh.new()
    height_fn = BIOME_HEIGHT_FNS[biome]
    rng = random.Random({"meadow": 901, "river": 902, "ochre": 903, "snow": 904}[biome])

    # material slots: 0=foliage_lo, 1=foliage_mid, 2=foliage_hi, 3=rock, 4=flower_white, 5=flower_gold
    # 바이옴별 겹침 밀도 및 재질 가중치
    edge_target = {"meadow": 240, "river": 210, "ochre": 150, "snow": 140}[biome]
    field_target = {"meadow": 360, "river": 310, "ochre": 210, "snow": 200}[biome]
    pebble_target = {"meadow": 160, "river": 180, "ochre": 260, "snow": 200}[biome]

    def can_scatter(x: float, y: float) -> bool:
        if biome == "river":
            if _polyline_dist(x, y, RIVER_CANAL_PTS) < 0.78:
                return False
            if _seg_dist(x, y, 0.60, 8.60, 5.75, 9.95) < 0.65:
                return False
        if biome == "meadow" and _seg_dist(x, y, 3.85, 9.48, 8.65, 11.05) < 0.85:
            return False
        if biome == "snow" and _seg_dist(x, y, 4.9, 9.8, 9.5, 10.9) < 0.78:
            return False
        return True

    # 1) 길가 가장자리 풀 겹침 (연석 바깥 0.345 ~ 0.56 구간에 살짝 기대어 겹침)
    placed = 0
    tries = 0
    while placed < edge_target and tries < edge_target * 35:
        tries += 1
        x = rng.uniform(-0.8, 15.2)
        y = rng.uniform(-1.0, 9.5)
        dr = road_dist(x, y)
        if not (0.345 <= dr <= 0.56):
            continue
        if slot_dist(x, y) < 0.44 or not can_scatter(x, y):
            continue
        gz = height_fn(x, y, sculpt_fn(x, y))
        mi = rng.choice((0, 1, 2, 1))
        _add_grass_tuft(bm, x, y, gz, rng.uniform(0.85, 1.35), mi, rng)
        placed += 1

    # 2) 전역 잔디/들풀/서리풀 군락
    placed = 0
    tries = 0
    while placed < field_target and tries < field_target * 25:
        tries += 1
        x = rng.uniform(-2.2, 16.5)
        y = rng.uniform(-3.0, 11.5)
        if road_dist(x, y) < 0.52 or slot_dist(x, y) < 0.48 or not can_scatter(x, y):
            continue
        gz = height_fn(x, y, sculpt_fn(x, y))
        mi = rng.choice((0, 1, 2, 1))
        _add_grass_tuft(bm, x, y, gz, rng.uniform(0.75, 1.30), mi, rng)
        placed += 1

    # 3) 길가 및 바위·지표 작은 자갈(조약돌)
    placed = 0
    tries = 0
    while placed < pebble_target and tries < pebble_target * 25:
        tries += 1
        x = rng.uniform(-1.5, 16.0)
        y = rng.uniform(-2.5, 11.0)
        dr = road_dist(x, y)
        if dr < 0.365 or slot_dist(x, y) < 0.46 or not can_scatter(x, y):
            continue
        # 절반 이상은 길 근처(0.37~0.85)에 배치해 길가 자연스러움 강화
        if placed < pebble_target * 0.55 and dr > 0.85:
            continue
        gz = height_fn(x, y, sculpt_fn(x, y))
        sr = rng.uniform(0.025, 0.058)
        _add_faceted_rock(bm, (x, y, gz + sr * 0.25), (sr * 1.15, sr * 0.90, sr * 0.52), 3, seed=5000 + placed)
        placed += 1

    # 4) 바이옴별 3D 꽃 군락
    flower_patches = {
        "meadow": ((3.6, 7.6), (4.2, 6.9), (6.5, 4.3), (11.2, 2.2), (1.8, 0.3), (13.3, 3.2), (10.3, 6.3), (2.2, 8.5), (14.2, 8.2), (5.6, 0.5), (9.1, 4.3)),
        "river": ((2.2, 4.4), (4.8, 6.4), (9.2, 2.4), (11.5, 4.5), (13.2, 6.4), (1.4, 2.2)),
        "ochre": ((4.2, 2.3), (10.8, 2.4), (3.8, 4.4), (11.8, 4.6), (6.3, 6.4), (13.6, 6.7)),
        "snow": (),
    }[biome]
    for fi, (fx, fy) in enumerate(flower_patches):
        for k in range(6):
            ang = k * 1.05 + fi * 0.7
            ox, oy = fx + math.cos(ang) * 0.23, fy + math.sin(ang) * 0.19
            if road_dist(ox, oy) < 0.42 or slot_dist(ox, oy) < 0.46:
                continue
            oz = height_fn(ox, oy, sculpt_fn(ox, oy))
            p_mi = 4 if (k + fi) % 2 == 0 else 5
            c_mi = 5 if p_mi == 4 else 4
            _add_flower_cluster_v9(bm, ox, oy, oz, p_mi, c_mi, 1, seed=7000 + fi * 13 + k)

    scatter_mats = [
        mats["grass_lo"], mats["grass_mid"], mats["grass_hi"],
        mats["rock"], mats["flower_white"], mats["flower_gold"],
    ]
    return _link_bmesh(bm, f"V9_지표식생_{biome}", scatter_mats, col, smooth=True)


def _prop_mats_list(mats: dict) -> list[bpy.types.Material]:
    if len(mats) <= 1:
        return [mats["road"]] * 16
    return [
        mats["foliage_lo"], mats["foliage_hi"], mats["trunk"], mats["rock"],
        mats["gate_trim"], mats["lantern"], mats["water"], mats["water_foam"],
        mats["curb"], mats["road"], mats["slate"], mats["portal_core"],
        mats["pad_socket"], mats["flower_white"], mats["flower_gold"], mats["foliage_mid"],
    ]


def build_meadow_props_v9(mats: dict, sculpt_fn, col: bpy.types.Collection, include_sockets: bool = True):
    """V9 초원 고원 전용 고밀도 3D 소품."""
    bm = bmesh.new()
    # 0=foliage_lo, 1=foliage_hi, 2=trunk, 3=rock, 4=gate_trim, 5=lantern, 6=water, 7=water_foam,
    # 8=curb, 9=road, 10=slate, 11=portal_core, 12=pad_socket, 13=flower_white, 14=flower_gold, 15=foliage_mid
    gz = lambda px, py: meadow_height(px, py, sculpt_fn(px, py))
    _add_sockets_and_lanterns_v9(bm, meadow_height, sculpt_fn, 12, 8, 3, 4, 5, include_sockets)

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
        _add_broadleaf_tree_v9(bm, px, py, gz(px, py), r, idx, 0, 15, 1, 2)
    for idx, (px, py, r) in enumerate(pine_spots):
        _add_pine_tree_v9(bm, px, py, gz(px, py), r, idx, 0, 15, 1, 2)

    # 각진 다면 바위 군락
    rock_clusters = (
        (5.55, 0.12), (14.40, 5.45), (4.20, 8.70), (-1.20, 1.95),
        (8.35, -3.40), (13.05, -0.55), (15.45, 6.20),
        (2.55, -2.15), (10.60, 10.75), (16.00, 8.40),
    )
    for ci, (cx, cy) in enumerate(rock_clusters):
        for j, (dx, dy, sr) in enumerate(((-0.16, -0.10, 0.21), (0.06, -0.02, 0.29), (0.18, 0.13, 0.15), (-0.06, 0.16, 0.11))):
            rx, ry = cx + dx, cy + dy
            _add_faceted_rock(bm, (rx, ry, gz(rx, ry) + sr * 0.26), (sr * 0.90, sr * 0.76, sr * 0.56), 3, seed=ci * 17 + j)

    # 좌하단 계곡 수로 · 폭포 · 강변 바위 · 돌 아치교
    water_pts = [
        Vector((3.75, 9.42)), Vector((4.65, 9.76)), Vector((5.55, 10.00)),
        Vector((6.45, 10.30)), Vector((7.45, 10.68)), Vector((8.60, 11.08)),
    ]
    _add_water_ribbon_v9(bm, water_pts, 0.65, -0.45, 6)

    bank_rocks = (
        (4.10, 9.52, 0.42), (4.42, 9.22, 0.28), (4.28, 9.88, 0.30),
        (5.25, 9.48, 0.26), (5.05, 10.35, 0.26), (7.15, 10.12, 0.28),
        (6.95, 10.92, 0.28), (8.25, 10.75, 0.32), (8.65, 11.18, 0.40),
        (8.80, 10.85, 0.34), (8.35, 11.42, 0.36),
    )
    for bi, (rx, ry, sr) in enumerate(bank_rocks):
        _add_faceted_rock(bm, (rx, ry, max(-0.42, gz(rx, ry) + 0.04)), (sr * 0.95, sr * 0.85, sr * 0.64), 3, seed=200 + bi)
    _add_bevel_box(bm, 4.40, 9.68, 0.42, 0.98, -0.60, -0.20, 3, bevel=0.07, segments=3)
    # 폭포 거품 (작고 흩뿌려진 물보라)
    for fi, (fx, fy, fr) in enumerate((
        (4.66, 9.64, 0.11), (4.74, 9.75, 0.13), (4.82, 9.86, 0.10),
        (4.88, 9.72, 0.09), (4.96, 9.82, 0.08), (5.06, 9.90, 0.07),
    )):
        _add_leaf_cluster(bm, (fx, fy, -0.425), (fr * 1.15, fr * 0.85, fr * 0.24), 7, seed=91 + fi)

    # 둥근 돌 아치교 (6.30, 10.32) — 촘촘한 상판 판석과 기둥
    bx, by = 6.30, 10.32
    _add_bevel_box(bm, bx, by - 0.48, 0.50, 0.24, -0.58, -0.10, 8, bevel=0.03, segments=3)
    _add_bevel_box(bm, bx, by + 0.48, 0.50, 0.24, -0.58, -0.10, 8, bevel=0.03, segments=3)
    _add_bevel_box(bm, bx, by, 0.44, 1.08, -0.18, -0.11, 4, bevel=0.02, segments=2)
    for k in range(5):
        py_b = by - 0.44 + k * 0.22
        _add_bevel_box(bm, bx, py_b, 0.46, 0.214, -0.115, -0.05, 9 if k % 2 == 0 else 8, bevel=0.015, segments=2)
    for side_x in (bx - 0.19, bx + 0.19):
        _add_bevel_box(bm, side_x, by, 0.08, 1.06, -0.05, 0.045, 8, bevel=0.018, segments=2)

    mx, my = 8.05, 10.22
    _add_hangul_ga_stele(bm, mx, my, gz(mx, my), 4, 10, 8, 11)
    return _link_bmesh(bm, "V9_초원소품", _prop_mats_list(mats), col, smooth=True)


def build_river_props_v9(mats: dict, sculpt_fn, col: bpy.types.Collection, include_sockets: bool = True):
    """V9 4학년 청류 수로 전용 고밀도 3D 소품."""
    bm = bmesh.new()
    gz = lambda x, y: river_height(x, y, sculpt_fn(x, y))
    _add_sockets_and_lanterns_v9(bm, river_height, sculpt_fn, 12, 8, 3, 4, 5, include_sockets)

    # 1) 남북 관통 S-커브 운하 + 지류 수로 (연속 9분할 수면)
    _add_water_ribbon_v9(bm, [Vector(pt) for pt in RIVER_CANAL_PTS], 0.52, -0.44, 6)
    _add_water_ribbon_v9(bm, [Vector((0.60, 8.60)), Vector((2.75, 9.20)), Vector((4.25, 9.55)), Vector((5.85, 9.95))], 0.42, -0.42, 6)

    # 2) 도로 3곳 교차 아치 교량 (교각 + 난간 기둥)
    for bx, by in ((7.38, 1.50), (6.82, 3.50), (6.18, 5.50)):
        _add_bevel_box(bm, bx - 0.54, by, 0.22, 0.88, -0.58, -0.02, 4, bevel=0.02, segments=3)
        _add_bevel_box(bm, bx + 0.54, by, 0.22, 0.88, -0.58, -0.02, 4, bevel=0.02, segments=3)
        for sy in (by - 0.355, by + 0.355):
            _add_bevel_box(bm, bx, sy, 1.16, 0.08, 0.015, 0.095, 8, bevel=0.015, segments=2)
            for px_off in (-0.52, 0.0, 0.52):
                _add_bevel_box(bm, bx + px_off, sy, 0.11, 0.11, 0.015, 0.135, 4, bevel=0.015, segments=2)

    # 3) 목조 물레방아 수차 건축물 + 거품
    wx, wy = 4.65, 9.05
    wz = -0.10
    _add_bevel_box(bm, wx, wy - 0.30, 0.72, 0.48, wz - 0.35, wz + 0.34, 2, bevel=0.02, segments=3)
    _add_bevel_box(bm, wx, wy - 0.30, 0.84, 0.58, wz + 0.34, wz + 0.48, 8, bevel=0.025, segments=3)
    _add_cylinder_prism(bm, wx, wy + 0.05, wz + 0.04, wz + 0.14, 0.32, 0.32, 16, 2, tilt_x=math.pi / 2)
    for fi, (fx, fy, fr) in enumerate(((4.85, 9.72, 0.24), (5.05, 9.80, 0.16), (7.50, -0.35, 0.22))):
        _add_leaf_cluster(bm, (fx, fy, -0.38), (fr * 1.1, fr * 0.9, fr * 0.42), 7, seed=301 + fi)

    # 4) 연잎 & 연꽃
    for li, (lx, ly) in enumerate(((7.2, 2.3), (6.5, 4.3), (5.8, 6.7), (5.6, 8.6), (3.8, 9.5), (6.1, 10.6))):
        for k in range(3):
            ox, oy = lx + math.cos(k * 2.1 + li) * 0.18, ly + math.sin(k * 2.1 + li) * 0.16
            _add_cylinder_prism(bm, ox, oy, -0.43, -0.415, 0.095, 0.095, 14, 15, smooth=True)
        _add_flower_cluster_v9(bm, lx + 0.06, ly, -0.415, 13 if li % 2 == 0 else 14, 14, 1, seed=50 + li)

    # 5) 늘어진 버드나무 (다층 잎 클러스터)
    willows = (
        (-0.85, 6.20, 0.48), (1.05, -1.85, 0.46), (5.20, -2.55, 0.46),
        (11.30, -2.40, 0.48), (14.80, 1.45, 0.50), (15.70, 6.45, 0.46),
        (2.35, 10.30, 0.48), (8.70, 9.95, 0.48), (13.45, 9.90, 0.44),
        (-1.15, 0.85, 0.44), (14.20, -1.35, 0.44), (9.80, 10.95, 0.44),
    )
    for idx, (tx, ty, r) in enumerate(willows):
        tz = gz(tx, ty)
        _add_tapered_trunk(bm, tx, ty, tz - 0.06, tz + 0.25, r * 0.18, r * 0.10, 14, 2)
        for ci, (dx, dy, dz, sx, sy, sz, mi) in enumerate((
            (0.0, 0.0, 0.30, 0.92, 0.84, 0.46, 0),
            (-0.34, 0.24, 0.25, 0.58, 0.56, 0.48, 15),
            (0.32, -0.22, 0.28, 0.60, 0.56, 0.46, 15),
            (0.24, 0.30, 0.24, 0.52, 0.50, 0.44, 0),
            (-0.22, -0.26, 0.34, 0.52, 0.48, 0.38, 1),
            (0.06, 0.02, 0.42, 0.54, 0.48, 0.34, 1),
        )):
            _add_leaf_cluster(bm, (tx + dx * r, ty + dy * r, tz + dz), (r * sx, r * sy, r * sz), mi, seed=400 + idx * 11 + ci)

    # 6) 수변 각진 바위 군락
    for ci, (rx, ry) in enumerate((
        (6.75, -1.35), (8.25, -0.35), (5.05, 8.35), (6.55, 8.85),
        (3.15, 9.00), (15.10, 4.10), (0.65, 7.60), (11.95, 10.45),
    )):
        for j, (dx, dy, sr) in enumerate(((-0.14, -0.08, 0.22), (0.10, 0.06, 0.26), (0.02, -0.14, 0.15))):
            bgz = gz(rx + dx, ry + dy)
            _add_faceted_rock(bm, (rx + dx, ry + dy, bgz + sr * 0.25), (sr * 0.9, sr * 0.78, sr * 0.58), 3, seed=500 + ci * 7 + j)

    mx, my = 9.45, 9.95
    _add_hangul_ga_stele(bm, mx, my, gz(mx, my), 4, 10, 8, 11)
    return _link_bmesh(bm, "V9_수로소품", _prop_mats_list(mats), col, smooth=True)


def build_ochre_props_v9(mats: dict, sculpt_fn, col: bpy.types.Collection, include_sockets: bool = True):
    """V9 5학년 황토 분지 전용 고밀도 3D 소품."""
    bm = bmesh.new()
    gz = lambda x, y: ochre_height(x, y, sculpt_fn(x, y))
    _add_sockets_and_lanterns_v9(bm, ochre_height, sculpt_fn, 12, 8, 3, 4, 5, include_sockets)

    # 1) 풍화 사암 자연 아치 2곳
    for ax, ay, yaw in ((11.4, -2.05, 0.35), (3.5, 9.75, -0.4)):
        az = gz(ax, ay)
        px_off, py_off = math.cos(yaw) * 0.56, math.sin(yaw) * 0.56
        _add_bevel_box(bm, ax - px_off, ay - py_off, 0.42, 0.38, az - 0.15, az + 0.58, 3, bevel=0.06, segments=3)
        _add_bevel_box(bm, ax + px_off, ay + py_off, 0.42, 0.38, az - 0.15, az + 0.58, 3, bevel=0.06, segments=3)
        _add_bevel_box(bm, ax, ay, 1.48, 0.42, az + 0.52, az + 0.78, 10, bevel=0.08, segments=3)

    # 2) 고대 사암 선돌 원형 군락
    for cx, cy, base_r in ((4.6, -2.0, 0.75), (12.8, 9.8, 0.72)):
        for k in range(5):
            ang = k * math.tau / 5 + 0.3
            sx, sy = cx + math.cos(ang) * base_r, cy + math.sin(ang) * base_r * 0.8
            sz = gz(sx, sy)
            h = 0.46 + (k % 3) * 0.14
            _add_cylinder_prism(bm, sx, sy, sz - 0.08, sz + h, 0.16, 0.11, 7, 3 if k % 2 == 0 else 10, tilt_x=0.06 * math.sin(k), tilt_y=0.06 * math.cos(k))

    # 3) 남서 건조 협곡 목석교
    bx, by = 2.85, 8.95
    _add_bevel_box(bm, bx, by - 0.50, 0.52, 0.24, -0.78, -0.22, 3, bevel=0.04, segments=3)
    _add_bevel_box(bm, bx, by + 0.50, 0.52, 0.24, -0.78, -0.22, 3, bevel=0.04, segments=3)
    for k in range(5):
        _add_bevel_box(bm, bx, by - 0.44 + k * 0.22, 0.48, 0.20, -0.26, -0.14, 2, bevel=0.02, segments=2)
    for beam_y in (-0.35, 0.0, 0.35):
        _add_bevel_box(bm, bx, by + beam_y, 0.54, 0.10, -0.15, -0.10, 8, bevel=0.015, segments=2)

    # 4) 다층 우산형 건조 아카시아
    acacias = (
        (-1.10, 5.10, 0.52), (1.35, -2.35, 0.56), (7.60, -2.95, 0.54),
        (14.55, 0.65, 0.52), (16.10, 4.30, 0.55), (15.40, 9.05, 0.52),
        (0.95, 9.15, 0.50), (7.80, 10.65, 0.54), (10.50, 9.65, 0.48),
        (3.75, 2.48, 0.36), (14.90, -0.45, 0.44),
    )
    for idx, (ax, ay, r) in enumerate(acacias):
        az = gz(ax, ay)
        _add_tapered_trunk(bm, ax, ay, az - 0.06, az + 0.34, r * 0.15, r * 0.08, 12, 2)
        for ci, (dx, dy, dz, sx, sy, sz, mi) in enumerate((
            (0.0, 0.0, 0.34, 1.12, 0.92, 0.22, 0),
            (0.34, -0.18, 0.38, 0.80, 0.68, 0.19, 15),
            (-0.30, 0.20, 0.37, 0.72, 0.62, 0.18, 15),
            (0.10, 0.04, 0.43, 0.74, 0.62, 0.16, 1),
        )):
            _add_leaf_cluster(bm, (ax + dx * r, ay + dy * r, az + dz), (r * sx, r * sy, r * sz), mi, seed=600 + idx * 7 + ci)

    # 5) 붉은 사암 암석 노두
    for ci, (rx, ry) in enumerate((
        (0.55, -0.95), (9.30, -1.95), (15.30, 1.95), (15.35, 8.25),
        (5.40, 10.40), (8.95, 10.20), (-0.75, 2.55), (11.50, 10.70),
    )):
        for j, (dx, dy, sr) in enumerate(((-0.18, 0.06, 0.26), (0.12, -0.05, 0.32), (0.0, 0.16, 0.18))):
            _add_faceted_rock(bm, (rx + dx, ry + dy, gz(rx + dx, ry + dy) + sr * 0.30), (sr * 1.1, sr * 0.88, sr * 0.72), 3, seed=680 + ci * 5 + j)

    mx, my = 6.20, 10.30
    _add_hangul_ga_stele(bm, mx, my, gz(mx, my), 4, 10, 8, 11)
    return _link_bmesh(bm, "V9_황토소품", _prop_mats_list(mats), col, smooth=True)


def build_snow_props_v9(mats: dict, sculpt_fn, col: bpy.types.Collection, include_sockets: bool = True):
    """V9 6학년 설원 성채 전용 고밀도 3D 소품."""
    bm = bmesh.new()
    gz = lambda x, y: snow_height(x, y, sculpt_fn(x, y))
    _add_sockets_and_lanterns_v9(bm, snow_height, sculpt_fn, 12, 8, 3, 4, 5, include_sockets)

    # 1) 빙청 수정 첨탑 5군락
    crystal_clusters = (
        (2.45, -1.75), (9.45, -2.55), (15.65, 2.35), (4.65, 9.95), (12.45, 9.75),
    )
    for ci, (cx, cy) in enumerate(crystal_clusters):
        cz = gz(cx, cy)
        _add_faceted_rock(bm, (cx, cy, cz + 0.04), (0.36, 0.32, 0.14), 3, seed=800 + ci)
        for j, (dx, dy, h, r, tx, ty) in enumerate((
            (0.0, 0.0, 0.74, 0.15, 0.06, -0.05),
            (-0.18, 0.12, 0.50, 0.11, -0.18, 0.14),
            (0.19, -0.10, 0.46, 0.10, 0.16, 0.18),
            (0.08, 0.18, 0.36, 0.085, 0.12, -0.20),
        )):
            _add_cylinder_prism(bm, cx + dx, cy + dy, cz + 0.04, cz + 0.04 + h, r, 0.015, 6, 6 if j < 2 else 7, tilt_x=tx, tilt_y=ty)

    # 2) 화강암 설원 요새 성벽 & 성가퀴
    for wx, wy, ang in ((-0.95, 0.20, 0.25), (13.65, -0.80, -0.35), (0.85, 8.15, 0.15), (15.45, 7.10, -0.20)):
        wz = gz(wx, wy)
        _add_bevel_box(bm, wx, wy, 1.15, 0.44, wz - 0.12, wz + 0.44, 4, bevel=0.03, segments=3)
        for m_off in (-0.38, 0.0, 0.38):
            _add_bevel_box(bm, wx + m_off * math.cos(ang), wy + m_off * math.sin(ang), 0.22, 0.34, wz + 0.44, wz + 0.58, 8, bevel=0.02, segments=2)
        _add_bevel_box(bm, wx, wy, 0.96, 0.38, wz + 0.42, wz + 0.48, 13, bevel=0.03, segments=2)

    # 3) 남측 빙하 계곡 & 빙판 다리 & 호안 바위
    _add_water_ribbon_v9(bm, [Vector((5.05, 9.92)), Vector((6.20, 10.22)), Vector((7.60, 10.58)), Vector((8.95, 10.88))], 0.44, -0.44, 6)
    for ri, (rx, ry, sr) in enumerate((
        (5.00, 9.75, 0.34), (5.25, 10.22, 0.32), (8.95, 10.72, 0.36), (8.75, 11.15, 0.32),
        (-1.40, 2.05, 0.34), (-1.15, 5.10, 0.30),
    )):
        rgz = gz(rx, ry)
        _add_faceted_rock(bm, (rx, ry, max(-0.38, rgz + sr * 0.22)), (sr * 0.9, sr * 0.8, sr * 0.62), 3, seed=820 + ri)
    bx, by = 7.40, 10.48
    _add_bevel_box(bm, bx, by, 0.46, 1.10, -0.20, -0.06, 8, bevel=0.03, segments=3)
    _add_bevel_box(bm, bx - 0.18, by, 0.08, 1.04, -0.06, 0.04, 13, bevel=0.02, segments=2)
    _add_bevel_box(bm, bx + 0.18, by, 0.08, 1.04, -0.06, 0.04, 13, bevel=0.02, segments=2)

    # 4) 눈 덮인 5단 별모양 설송
    snow_pines = (
        (-1.25, 3.60, 0.44), (5.85, -2.75, 0.48), (11.65, -2.05, 0.46),
        (15.20, 0.15, 0.44), (16.25, 4.95, 0.48), (14.40, 9.95, 0.44),
        (2.55, 10.45, 0.46), (9.80, 10.85, 0.44), (-0.85, 6.95, 0.42),
        (3.85, -2.25, 0.42), (7.70, -3.45, 0.46),
    )
    for idx, (px, py, r) in enumerate(snow_pines):
        _add_pine_tree_v9(bm, px, py, gz(px, py), r, idx, 0, 15, 1, 2, snow_cap=13)

    mx, my = 10.85, 9.75
    _add_hangul_ga_stele(bm, mx, my, gz(mx, my), 4, 10, 8, 11)
    return _link_bmesh(bm, "V9_설원소품", _prop_mats_list(mats), col, smooth=True)


BIOME_PROP_BUILDERS_V9 = {
    "meadow": build_meadow_props_v9,
    "river": build_river_props_v9,
    "ochre": build_ochre_props_v9,
    "snow": build_snow_props_v9,
}


def build_gate_v9(mats: dict) -> tuple[bpy.types.Object, bpy.types.Object]:
    """V9 고디테일 성문 앞/뒤 마름돌 아치 쌍기둥과 청록 에너지 장막 (overview 0px 비잘림)."""
    gx, gy = 14.62, 7.50
    col_back = bpy.data.collections.new("gate_back")
    col_front = bpy.data.collections.new("gate_front")
    bpy.context.scene.collection.children.link(col_back)
    bpy.context.scene.collection.children.link(col_front)

    # mats: 0=gate_stone, 1=gate_trim, 2=teal, 3=portal_core, 4=curb
    bm_back = bmesh.new()
    for i in range(3):
        p = gx - 0.68 + i * 0.18
        pts = [(p, gy - 0.10), (p + 0.11, gy), (p, gy + 0.10), (p + 0.065, gy + 0.10), (p + 0.18, gy), (p + 0.065, gy - 0.10)]
        f = bm_back.faces.new([bm_back.verts.new(xyz(u, v, 0.010)) for u, v in pts])
        f.material_index = 2
    for x, y, w, h, z in ((14.62, 6.84, 0.62, 0.36, 0.24), (14.96, 6.86, 0.38, 0.30, 0.40)):
        _add_bevel_box(bm_back, x, y, w, h, -0.14, 0.04, 1, bevel=0.03, segments=3)
        _add_bevel_box(bm_back, x, y, w * 0.84, h * 0.80, 0.04, z, 0, bevel=0.03, segments=3)
        _add_bevel_box(bm_back, x - 0.06, y, 0.07, h * 0.48, z, z + 0.03, 2, bevel=0.01, segments=2)

    side_back = gy - 0.42
    _add_bevel_box(bm_back, gx, side_back, 0.44, 0.22, -0.14, 0.09, 1, bevel=0.03, segments=3)
    for k, (z0, z1) in enumerate(((0.09, 0.24), (0.245, 0.40), (0.405, 0.56))):
        _add_bevel_box(bm_back, gx, side_back, 0.29 - k * 0.01, 0.19, z0, z1, 0 if k != 1 else 4, bevel=0.025, segments=3)
    _add_bevel_box(bm_back, gx + 0.04, side_back, 0.14, 0.13, 0.36, 0.58, 2, bevel=0.02, segments=2)

    f_portal = bm_back.faces.new([
        bm_back.verts.new(xyz(gx + 0.03, gy - 0.33, 0.02)),
        bm_back.verts.new(xyz(gx + 0.03, gy + 0.33, 0.02)),
        bm_back.verts.new(xyz(gx + 0.03, gy + 0.33, 0.48)),
        bm_back.verts.new(xyz(gx + 0.03, gy - 0.33, 0.48)),
    ])
    f_portal.material_index = 3
    gate_mats = [mats["gate_stone"], mats["gate_trim"], mats["teal"], mats["portal_core"], mats["curb"]]
    back_obj = _link_bmesh(bm_back, "V9_성문뒤", gate_mats, col_back, smooth=True)

    bm_front = bmesh.new()
    side_front = gy + 0.42
    _add_bevel_box(bm_front, gx, side_front, 0.44, 0.22, -0.14, 0.09, 1, bevel=0.03, segments=3)
    for k, (z0, z1) in enumerate(((0.09, 0.24), (0.245, 0.40), (0.405, 0.56))):
        _add_bevel_box(bm_front, gx, side_front, 0.29 - k * 0.01, 0.19, z0, z1, 0 if k != 1 else 4, bevel=0.025, segments=3)
    _add_bevel_box(bm_front, gx + 0.04, side_front, 0.14, 0.13, 0.36, 0.58, 2, bevel=0.02, segments=2)

    # 아치 상인방 3단 쐐기돌 + 키스톤
    for k, oy in enumerate((-0.34, 0.0, 0.34)):
        _add_bevel_box(bm_front, gx, gy + oy, 0.24, 0.33, 0.46, 0.62 if k != 1 else 0.65, 0 if k != 1 else 4, bevel=0.03, segments=3)
    _add_bevel_box(bm_front, gx, gy, 0.28, 0.44, 0.52, 0.66, 4, bevel=0.03, segments=3)
    _add_bevel_box(bm_front, gx - 0.01, gy, 0.12, 0.30, 0.62, 0.69, 3, bevel=0.02, segments=2)
    front_obj = _link_bmesh(bm_front, "V9_성문앞", gate_mats, col_front, smooth=True)
    return back_obj, front_obj


def build_pad_mesh_v9(mats: dict, selected: bool) -> bpy.types.Object:
    """V9 고디테일 세공 육각 설치대 메쉬 (idle과 selected 외곽 실루엣 꼭짓점 100% 일치 보장)."""
    bm = bmesh.new()
    points = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
    radius = SPEC["padRadius"]
    # 0=pad_base, 1=pad_rim, 2=pad_face, 3=pad_cross
    # 주의: 최외곽 링(rings[0], rings[1])은 V7과 동일 반경·동일 z를 유지해 알파 실루엣 100% 일치 보장!
    layers = [
        (-0.044, radius * 1.00, 0),
        (-0.008, radius * 0.98, 1),
        (0.006, radius * 0.86, 1),
        (0.002, radius * 0.78, 0),  # 안쪽 홈 음각 라인
        (0.013, radius * 0.72, 2),
        (0.015, radius * 0.65, 2),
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

    # 림 위 6개의 미세 석재 이음새 홈(상단 평탄부 0.78~0.85 내부에만 밀착)
    for k in range(6):
        ang = k * math.tau / 6
        dx, dy = (RIGHT * math.cos(ang) - BACK * math.sin(ang))[:2]
        nx, ny = -dy, dx
        p_in = (dx * radius * 0.77, dy * radius * 0.77)
        p_out = (dx * radius * 0.855, dy * radius * 0.855)
        w = 0.007
        f_g = bm.faces.new([
            bm.verts.new((p_in[0] - nx * w, p_in[1] - ny * w, 0.0035)),
            bm.verts.new((p_out[0] - nx * w, p_out[1] - ny * w, 0.0065)),
            bm.verts.new((p_out[0] + nx * w, p_out[1] + ny * w, 0.0065)),
            bm.verts.new((p_in[0] + nx * w, p_in[1] + ny * w, 0.0035)),
        ])
        f_g.material_index = 0

    # 입체 베벨 '+' 심볼 (바닥에서 돌출)
    for direction in (RIGHT, BACK):
        across = Vector((-direction.y, direction.x, 0))
        bot_pts = [
            direction * u + across * v + Vector((0, 0, 0.015))
            for u, v in ((-0.106, -0.023), (0.106, -0.023), (0.106, 0.023), (-0.106, 0.023))
        ]
        top_pts = [
            direction * u + across * v + Vector((0, 0, 0.021))
            for u, v in ((-0.098, -0.017), (0.098, -0.017), (0.098, 0.017), (-0.098, 0.017))
        ]
        vb = [bm.verts.new(p) for p in bot_pts]
        vt = [bm.verts.new(p) for p in top_pts]
        for k in range(4):
            nk = (k + 1) % 4
            fs = bm.faces.new((vb[k], vb[nk], vt[nk], vt[k]))
            fs.material_index = 3
        ft = bm.faces.new(vt)
        ft.material_index = 3

    pad_mats = (
        [mats["pad_base"], mats["active_rim"], mats["active_face"], mats["active_cross"]]
        if selected
        else [mats["pad_base"], mats["pad_rim"], mats["pad_face"], mats["pad_cross"]]
    )
    return _link_bmesh(bm, "V9_설치대", pad_mats, bpy.context.scene.collection, smooth=True)


def build_slot_mask_obj(flat_white_mat: bpy.types.Material) -> bpy.types.Object:
    bm = bmesh.new()
    points = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
    radius = SPEC["padRadius"] * 1.02
    for slot in PLATEAU["slots"]:
        sx, sy = slot["x"] + 0.5, slot["y"] + 0.5
        f = bm.faces.new([bm.verts.new((sx + px * radius, -sy + py * radius, 0.02)) for px, py in points])
        f.material_index = 0
    return _link_bmesh(bm, "V9_슬롯마스크", flat_white_mat, bpy.context.scene.collection, smooth=False)
