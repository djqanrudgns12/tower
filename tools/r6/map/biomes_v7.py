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

# 좌하단 계곡 수로·폭포 좌표
MEADOW_WATER_SPOTS: tuple[dict, ...] = (
    {"x": 4.95, "y": 9.85, "kind": "waterfall"},
    {"x": 5.85, "y": 10.20, "kind": "stream"},
    {"x": 6.95, "y": 10.55, "kind": "stream"},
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


def build_terrain_object(mats: dict, sculpt_fn, height_fn, col: bpy.types.Collection) -> bpy.types.Object:
    """연속 Smooth SDF 고원 지형 메쉬를 생성한다."""
    bm = bmesh.new()
    step = 0.17
    xs = [round(-8.4 + i * step, 4) for i in range(int((24.6 - (-8.4)) / step) + 1)]
    ys = [round(-8.4 + j * step, 4) for j in range(int((16.8 - (-8.4)) / step) + 1)]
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
