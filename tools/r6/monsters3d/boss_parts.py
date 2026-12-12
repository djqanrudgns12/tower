"""R6 보스 공용 부품(인간·엘프 대장 8개체): 천 판(망토·깃발·천막) 메시, 2차 동작 리그, 판금 팔다리 묶음.

동작 원형(biped·legged·hover·wheeled)은 그대로 쓰고, BossRig가 원형이 낸 자세를 읽어 2차 부위를 더한다.
- 망토·깃발·깃털·등롱은 몸보다 늦게 따라온다(걷기 위상으로 흔들리고, 피격 때 앞으로 튀고, 쓰러지면 몸에 붙어 눕는다).
- 무거운 무기를 든 팔은 흔들림을 줄이고 팔꿈치를 더 굽힌다. 다른 팔은 원형 그대로 크게 흔든다.
- 피격은 원형보다 상체를 더 크게 젖혔다 돌아온다(대장 타격감).
걷기 위상은 원형이 넣은 값에서 되읽는다(biped: 골반 비틀림=sin, 왼팔 흔들림=cos; wheeled: 바퀴 회전각).

좌표: +X 앞, +Y 왼쪽, +Z 위. 1 단위 = 전투 격자 1칸.
"""

from __future__ import annotations

import math
from dataclasses import replace
from functools import cached_property
from typing import Callable

import bmesh
import numpy as np
from mathutils import Matrix, Vector

import biped
from kit import Pose, Rig, _finish, box, capsule, cylinder, ellipsoid, euler, smoothstep, torus

SIDES = (("L", 1), ("R", -1))
X = (0.0, math.pi / 2, 0.0)   # Z축 원기둥 → X축
Y = (math.pi / 2, 0.0, 0.0)   # Z축 원기둥 → Y축


# ---------------------------------------------------------------- 천 판 메시

def sheet(name: str, fn: Callable[[float, float], tuple[float, float, float]], cols: int = 10, rows: int = 10,
          thick: float = 0.016, sharp: float = 60.0):
    """fn(u, v) → (x, y, z) 곡면에 두께를 준 닫힌 판(u 가로, v 세로, 0~1). 테두리 띠가 외곽선을 또렷하게 한다."""
    grid = [[Vector(fn(i / cols, j / rows)) for i in range(cols + 1)] for j in range(rows + 1)]
    bm = bmesh.new()

    def normal(i: int, j: int) -> Vector:
        du = grid[j][min(i + 1, cols)] - grid[j][max(i - 1, 0)]
        dv = grid[min(j + 1, rows)][i] - grid[max(j - 1, 0)][i]
        n = du.cross(dv)
        return n.normalized() if n.length > 1e-9 else Vector((1.0, 0.0, 0.0))

    front = [[None] * (cols + 1) for _ in range(rows + 1)]
    back = [[None] * (cols + 1) for _ in range(rows + 1)]
    for j in range(rows + 1):
        for i in range(cols + 1):
            n = normal(i, j) * (thick / 2)
            front[j][i] = bm.verts.new(grid[j][i] + n)
            back[j][i] = bm.verts.new(grid[j][i] - n)
    for j in range(rows):
        for i in range(cols):
            bm.faces.new((front[j][i], front[j][i + 1], front[j + 1][i + 1], front[j + 1][i]))
            bm.faces.new((back[j][i], back[j + 1][i], back[j + 1][i + 1], back[j][i + 1]))
    loop = ([(0, i) for i in range(cols)] + [(j, cols) for j in range(rows)]
            + [(rows, i) for i in range(cols, 0, -1)] + [(j, 0) for j in range(rows, 0, -1)])
    for k, (j, i) in enumerate(loop):
        j2, i2 = loop[(k + 1) % len(loop)]
        bm.faces.new((front[j][i], front[j2][i2], back[j2][i2], back[j][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _finish(bm, name, smooth=True, sharp_deg=sharp)


def cape_mesh(name: str, top: float, bottom: float, length: float, back: float = 0.05, wrap: float = 0.07,
              flare: float = 0.10, folds: float = 2.5, fold: float = 0.022, hem: float = 0.025, notch: float = 0.0,
              thick: float = 0.018):
    """어깨(원점)에서 -Z로 늘어지는 망토. 가운데는 등 뒤로, 양 끝은 어깨를 감싸 앞으로 온다. 아래로 갈수록 넓고 주름진다."""
    def fn(u: float, v: float):
        s = 2 * u - 1
        w = top + (bottom - top) * v ** 0.8
        x = -back - flare * v * v + wrap * s * s * (1 - 0.65 * v) + fold * math.cos(s * math.pi * folds) * v
        z = -v * length * (1 - notch * (1 - abs(s)) * v ** 6) + hem * math.cos(s * math.pi * folds) * v ** 4
        return x, s * w, z
    return sheet(name, fn, 14, 9, thick)


def banner_mesh(name: str, width: float, length: float, tail: float = 0.22, wave: float = 0.03, waves: float = 1.3,
                thick: float = 0.014):
    """가로대(원점, Y축)에서 -Z로 늘어지는 제비꼬리 깃발. 아래로 갈수록 바람에 물결친다."""
    def fn(u: float, v: float):
        s = 2 * u - 1
        z = -v * length * (1 - tail * (1 - abs(s)) * v ** 3)
        return wave * math.sin(v * math.pi * waves + s * 1.3) * v, s * width / 2, z
    return sheet(name, fn, 8, 10, thick)


def pennant_mesh(name: str, length: float, height: float, tail: float = 0.3, wave: float = 0.025, thick: float = 0.012):
    """깃대(원점, Z축)에서 -X로 나부끼는 삼각 꼬리 기. v=0이 위 가장자리."""
    def fn(u: float, v: float):
        t = 2 * v - 1
        x = -u * length * (1 - tail * (1 - abs(t)) * u ** 3)
        z = -(v - 0.5) * height * (1 - 0.55 * u) - 0.5 * height
        return x, wave * math.sin(u * math.pi * 2.2) * u, z
    return sheet(name, fn, 10, 5, thick)


def lathe(name: str, profile: list[tuple[float, float]], segments: int = 20, sharp: float = 40.0):
    """(반지름, 높이) 단면을 Z축으로 돌린 회전체(투구·병·탑 지붕). 윗·아랫 끝은 막는다."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((max(r, 1e-4) * math.cos(2 * math.pi * i / segments),
                                    max(r, 1e-4) * math.sin(2 * math.pi * i / segments), z)) for i in range(segments)])
    for a, b in zip(rings, rings[1:]):
        for i in range(segments):
            bm.faces.new((a[i], a[(i + 1) % segments], b[(i + 1) % segments], b[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _finish(bm, name, smooth=True, sharp_deg=sharp)


def cone(name: str, r: float, length: float, segments: int = 8):
    """+Z로 뾰족한 원뿔(뿔·창끝·가시). 원점은 밑면 중심."""
    return lathe(name, [(r, 0.0), (r * 0.92, length * 0.08), (r * 0.02, length)], segments, 50)


# ---------------------------------------------------------------- 2차 동작 리그

class BossRig(Rig):
    """원형이 낸 자세를 hooks(원래 자세, 고칠 자세)로 고친 뒤 계층 변환한다. 원래 자세 객체는 건드리지 않는다."""

    def __init__(self) -> None:
        super().__init__()
        self.hooks: list[Callable[[Pose, Pose], None]] = []

    @cached_property
    def vertices(self) -> dict[str, np.ndarray]:
        """완성된 관절마다 부품의 실제 꼭짓점을 한 번만 모아 네 방향에서 재사용한다."""
        return {
            name: np.array([(*(piece.local @ v.co), 1.0) for piece in joint.pieces for v in piece.mesh.vertices])
            for name, joint in self.joints.items() if joint.pieces
        }

    def world(self, pose: Pose, root: Matrix) -> dict[str, Matrix]:
        if self.hooks:
            new = replace(pose, rot=dict(pose.rot), move=dict(pose.move), mat=dict(pose.mat))
            for hook in self.hooks:
                hook(pose, new)
            pose = new
        # 원형의 회전·반동까지 적용한 모델 좌표에서 지면을 검사한다.
        # 렌더 격자의 원점 이동과 배율은 접지 보정이 끝난 다음 한 번만 반영한다.
        mats = super().world(pose, pose.root)
        low = min(float((points @ np.asarray(mats[name][2])).min()) for name, points in self.vertices.items())
        placement = root @ pose.root.inverted() @ Matrix.Translation((0, 0, max(0.0, -low)))
        return {name: placement @ mat for name, mat in mats.items()}


def biped_state(pose: Pose, b: biped.BipedBody) -> tuple[str, float, float]:
    """biped 원형 자세 → (동작, 걷기 위상 θ=2πp 또는 쓰러짐 진행 0~1, 피격 세기 r)."""
    hx = pose.move.get("hips", (0.0, 0.0, 0.0))[0]
    if abs(hx) > 1e-9:
        return "hit", 0.0, -hx / 0.055
    spine = pose.rot.get("spine", (0.0, 0.0, 0.0))
    if abs(spine[1] - b.lean) < 1e-9:
        s = pose.rot.get("pelvis", (0.0, 0.0, 0.0))[2] / (0.11 + 0.05 * b.heavy)
        c = pose.rot.get("arm_L", (0.0, 0.0, 0.0))[1] / max(1e-6, b.arm_swing)
        return "walk", math.atan2(s, c), 0.0
    sin_a = max(-1.0, min(1.0, pose.root[0][2]))
    return "fall", math.asin(sin_a) / (math.pi / 2), 0.0


def placer(rig: Rig, joint: str, rot=(0.0, 0.0, 0.0), origin=(0.0, 0.0, 0.0)):
    """관절 안에 고정 회전한 부분 좌표계(무기 자루·깃대 축)를 만든다: add(mesh, mat, at, rot, scale)는 그 좌표계 기준이다."""
    frame = euler(rot)
    o = Vector(origin)

    def add(mesh, mat, at=(0.0, 0.0, 0.0), r=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0)) -> None:
        rig.add(joint, mesh, mat, tuple(o + frame @ Vector(at)), tuple((frame @ euler(r)).to_euler("XYZ")), scale)
    return add


def add_rot(pose: Pose, joint: str, d: tuple[float, float, float]) -> None:
    r = pose.rot.get(joint, (0.0, 0.0, 0.0))
    pose.rot[joint] = (r[0] + d[0], r[1] + d[1], r[2] + d[2])


def biped_hooks(rig: BossRig, b: biped.BipedBody, carry: dict[str, float] | None = None, hit_boost: float = 0.22,
                cloth: dict[str, tuple[float, float, float]] | None = None,
                drop: dict[str, tuple[float, float, float]] | None = None) -> None:
    """사람형 대장 2차 동작.
    carry: 팔 → 흔들림 비율(0~1). 무거운 무기·깃대를 든 팔은 덜 흔들고 팔꿈치를 더 굽힌다.
    cloth: 천 관절 → (기본 뒤로 들림, 걷기 흔들림, 피격 튐). 관절 rot y가 +면 아래 끝이 뒤로 간다.
    """
    carry = carry or {}
    cloth = cloth or {}
    drop = drop or {}

    def hook(src: Pose, dst: Pose) -> None:
        kind, th, r = biped_state(src, b)
        if kind == "walk":
            # 큰 철신은 발목을 축으로 발끝을 내리면 밑창이 잠긴다. 디딜 때는 평평하게,
            # 공중에서만 발끝을 내렸다가 올리고 내려놓기 전에 다시 수평으로 맞춘다.
            for side, sign in SIDES:
                swing = max(0.0, -sign * math.sin(th))
                toe = -0.32 * sign * math.cos(th) * swing ** 2
                angle = src.rot[f"thigh_{side}"][1] + src.rot[f"shin_{side}"][1]
                dst.rot[f"foot_{side}"] = (0.0, toe - angle, 0.0)
            for side, k in carry.items():
                a = src.rot[f"arm_{side}"]
                dst.rot[f"arm_{side}"] = (a[0], a[1] * k - 0.10 * (1 - k), a[2])
                f = src.rot[f"fore_{side}"]
                dst.rot[f"fore_{side}"] = (f[0], f[1] - 0.30 * (1 - k), f[2])
        if kind == "fall":
            # 쓰러지며 무기·깃대를 몸 옆으로 눕혀 땅에 박히지 않게 한다.
            for joint, (dx, dy, dz) in drop.items():
                e = smoothstep(th / 0.8)
                add_rot(dst, joint, (dx * e, dy * e, dz * e))
        if kind == "hit":
            # 원형보다 크게 젖힌다: 허리·고개·팔이 한 박자 더 뒤로 갔다가 돌아온다.
            add_rot(dst, "spine", (0.0, -hit_boost * r, 0.0))
            add_rot(dst, "head", (0.0, -0.10 * r, 0.0))
        # 앞뒤 허리 천은 나아가는 허벅지에 밀려 들린다(다리가 천을 뚫지 않게).
        legs = [src.rot.get(f"thigh_{side}", (0.0, 0.0, 0.0))[1] for side in ("L", "R")]
        if "tabard_F" in rig.joints:
            dst.rot["tabard_F"] = (0.0, 0.95 * min(0.0, *legs), 0.0)
        if "tabard_B" in rig.joints:
            dst.rot["tabard_B"] = (0.0, 0.95 * max(0.0, *legs), 0.0)
        for joint, (base, sway, kick) in cloth.items():
            if joint not in rig.joints:
                continue
            if kind == "walk":
                # 디딤마다(한 주기 두 번) 들렸다 가라앉고, 골반 흔들림보다 늦게 좌우로 너울댄다.
                lift = base + sway * (0.55 + 0.45 * math.cos(2 * th - 1.1))
                dst.rot[joint] = (0.35 * sway * math.sin(th - 1.2), lift, -0.25 * sway * math.sin(th - 0.6))
            elif kind == "hit":
                # 몸이 뒤로 밀리면 천은 제자리에 남아(관성) 몸 기준 앞으로 튄다.
                dst.rot[joint] = (0.0, base - kick * r + (hit_boost + 0.36) * 0.8 * max(0.0, r), 0.0)
            else:
                # 쓰러지며 펄럭였다가(등 위로 들림) 몸에 붙어 눕는다.
                t = th
                dst.rot[joint] = (0.0, base * (1 - t) + kick * 0.6 * math.sin(math.pi * min(1.0, t * 1.3)) - 0.06 * t, 0.0)
    rig.hooks.append(hook)


def legged_state(pose: Pose) -> tuple[str, float, float]:
    """legged 원형 자세 → (동작, 보행 위상 θ 또는 쓰러짐 진행 0~1, 피격 세기 r)."""
    hz = pose.rot.get("head", (0.0, 0.0, 0.0))[2]
    tz = pose.rot.get("tail", (0.0, 0.0, 0.0))[2]
    if abs(hz - 0.1) < 1e-9 and abs(tz) < 1e-9:
        roll = pose.rot.get("body", (0.0, 0.0, 0.0))[0]
        return "fall", min(1.0, max(0.0, roll / 0.42)), 0.0
    bx = pose.move.get("body", (0.0, 0.0, 0.0))[0]
    if abs(bx) > 1e-9:
        return "hit", 0.0, -bx / 0.05
    sin_th = hz / 0.06
    cos_th = (tz / 0.18 - sin_th * math.cos(0.8)) / math.sin(0.8)
    return "walk", math.atan2(sin_th, cos_th), 0.0


def legged_hooks(rig: BossRig, seat: str | None = None, seat_fall: float = 1.25,
                 arms: dict[str, tuple[float, float]] | None = None,
                 cloth: dict[str, tuple[float, float, float]] | None = None,
                 drop: dict[str, tuple[float, float, float]] | None = None) -> None:
    """네 발·거수형 대장 2차 동작(기수 허리·상체 팔·망토/깃발·무기 접기)."""
    arms = arms or {}
    cloth = cloth or {}
    drop = drop or {}

    def hook(src: Pose, dst: Pose) -> None:
        kind, th, r = legged_state(src)
        # 원형은 몸의 롤·피치를 발에도 물려준다. 디딤과 피격 중에는 발바닥을 지면에 고정한다.
        if kind != "fall":
            inverse = euler(src.rot["body"]).transposed()
            for name, mat in src.mat.items():
                if name.endswith("_c"):
                    dst.mat[name] = mat @ inverse
        roll, pitch, _ = src.rot.get("body", (0.0, 0.0, 0.0))
        if seat and seat in rig.joints:
            if kind == "walk":
                dst.rot[seat] = (-0.55 * roll, 0.95 * pitch + 0.03 * math.sin(2 * th), 0.04 * math.sin(th))
            elif kind == "hit":
                dst.rot[seat] = (-0.55 * roll, 0.95 * pitch - 0.24 * r, 0.08 * r)
            else:
                collapse = smoothstep((roll - 0.06) / 0.36)
                dst.rot[seat] = (seat_fall * collapse - 0.55 * roll, 0.95 * pitch, 0.12 * collapse)
        for side, amp in arms.items():
            arm_j, fore_j = f"arm_{side}", f"fore_{side}"
            if arm_j not in rig.joints:
                continue
            sign = 1 if side == "L" else -1
            swing, flex = amp
            if kind == "walk":
                a = sign * swing * math.cos(th)
                dst.rot[arm_j] = (sign * 0.10, a, 0.0)
                if fore_j in rig.joints:
                    dst.rot[fore_j] = (0.0, -(flex + 0.25 * max(0.0, -a / max(1e-6, swing))), 0.0)
            elif kind == "hit":
                dst.rot[arm_j] = (sign * (0.12 + 0.45 * max(0.0, r)), 0.38 * r, 0.0)
                if fore_j in rig.joints:
                    dst.rot[fore_j] = (0.0, -flex - 0.35 * max(0.0, r), 0.0)
            else:
                dst.rot[arm_j] = (sign * (0.15 + 0.35 * th), 0.45 * th, 0.0)
                if fore_j in rig.joints:
                    dst.rot[fore_j] = (0.0, -flex * (1 - 0.5 * th), 0.0)
        if kind == "fall":
            for joint, (dx, dy, dz) in drop.items():
                e = smoothstep(th / 0.85)
                add_rot(dst, joint, (dx * e, dy * e, dz * e))
        for joint, (base, sway, kick) in cloth.items():
            if joint not in rig.joints:
                continue
            if kind == "walk":
                lift = base + sway * (0.55 + 0.45 * math.cos(2 * th - 0.9))
                dst.rot[joint] = (0.32 * sway * math.sin(th - 1.0), lift, -0.22 * sway * math.sin(th - 0.5))
            elif kind == "hit":
                dst.rot[joint] = (0.0, base - kick * r + 0.35 * max(0.0, r), 0.0)
            else:
                dst.rot[joint] = (0.0, base * (1 - 0.75 * th) + kick * 0.4 * math.sin(math.pi * min(1.0, th * 1.2)), 0.0)
    rig.hooks.append(hook)


def wheeled_state(pose: Pose, b) -> tuple[str, float, float]:
    """wheeled 원형 자세 → (동작, 위상 θ 또는 쓰러짐 진행 0~1, 피격 세기 r)."""
    sin_a = pose.root[2][1]
    ax = pose.move.get("axles", (0.0, 0.0, 0.0))[0]
    by = pose.rot.get("body", (0.0, 0.0, 0.0))[1]
    if sin_a > 1e-6 or (abs(ax) < 1e-9 and abs(by) < 1e-9):
        return "fall", min(1.0, max(0.0, math.asin(min(1.0, max(0.0, sin_a))) / (math.pi / 2))), 0.0
    if abs(ax) > 1e-9:
        return "hit", 0.0, -ax / 0.065
    ang = pose.rot.get("front_L", (0.0, 0.0, 0.0))[1]
    return "walk", math.tau * ang * b.radius / max(1e-6, b.stride), 0.0


def wheeled_hooks(rig: BossRig, b, cloth: dict[str, tuple[float, float, float]] | None = None,
                  pendulums: list[str] | None = None) -> None:
    """바퀴 공성차 대장 2차 동작(성벽 깃발 물결·양옆 매달린 추 흔들림)."""
    cloth = cloth or {}
    pendulums = pendulums or []

    def hook(src: Pose, dst: Pose) -> None:
        kind, th, r = wheeled_state(src, b)
        for joint, (base, sway, kick) in cloth.items():
            if joint not in rig.joints:
                continue
            if kind == "walk":
                dst.rot[joint] = (0.25 * sway * math.sin(th), base + sway * math.sin(2 * th), -0.3 * sway * math.cos(th))
            elif kind == "hit":
                dst.rot[joint] = (0.0, base - kick * r, 0.1 * r)
            else:
                dst.rot[joint] = (0.45 * th, base * (1 - 0.5 * th), 0.0)
        for joint in pendulums:
            if joint not in rig.joints:
                continue
            if kind == "walk":
                dst.rot[joint] = (0.05 * math.sin(th), 0.08 * math.sin(2 * th + 0.5), 0.0)
            elif kind == "hit":
                dst.rot[joint] = (0.08 * r, 0.36 * r, 0.0)
            else:
                # 바닥 쪽 추는 지면을 따라 밀리고 위쪽 추만 중력 방향으로 늘어진다.
                dst.rot[joint] = ((0.24 if joint.endswith("_R") else -1.15) * th, 0.0, 0.0)
    rig.hooks.append(hook)


def hover_state(pose: Pose, b, spin_joint: str) -> tuple[str, float, float]:
    """hover 원형 자세 → (동작, 위상 θ 또는 쓰러짐 진행 0~1, 피격 세기 r)."""
    hz = pose.rot.get("head", (0.0, 0.0, 0.0))[2]
    if abs(hz) > 1e-9:
        return "hit", 0.0, hz / 0.1
    bx = pose.move.get("body", (0.0, 0.0, 0.0))[0]
    rx = pose.rot.get("body", (0.0, 0.0, 0.0))[0]
    if bx > 1e-9 or abs(rx) > b.sway + 1e-4 or pose.rot["head"][1] == 0:
        return "fall", min(1.0, max(0.0, rx / 0.9)), 0.0
    symmetry, turns = b.spins[spin_joint]
    return "walk", math.tau * pose.rot[spin_joint][2] / (symmetry * turns), 0.0


def hover_hooks(rig: BossRig, b, spin_joint: str,
                extra_flaps: dict[str, tuple[float, float]] | None = None,
                rings: dict[str, float] | None = None,
                vines: dict[str, float] | None = None) -> None:
    """부유형 대장 2차 동작(보조 날개 위상차 퍼덕임·내부 고리 회전·덩굴 촉수 흔들림)."""
    extra_flaps = extra_flaps or {}
    rings = rings or {}
    vines = vines or {}

    def hook(src: Pose, dst: Pose) -> None:
        kind, th, r = hover_state(src, b, spin_joint)
        for joint, (amp, phase_shift) in extra_flaps.items():
            if joint not in rig.joints:
                continue
            side = -1 if joint.endswith("_R") else 1
            if kind == "walk":
                dst.rot[joint] = (side * amp * math.sin(b.flap_waves * th + phase_shift), 0.0, 0.0)
            elif kind == "hit":
                dst.rot[joint] = (side * amp * 0.85 * r, 0.0, 0.0)
            else:
                settle = smoothstep((th - 0.55) / 0.45)
                dst.rot[joint] = (side * amp * (1 - th) * math.sin(3 * math.pi * th) - side * 0.42 * settle, 0.0, 0.0)
        for joint, turns in rings.items():
            if joint not in rig.joints:
                continue
            if kind == "walk":
                dst.rot[joint] = (0.0, turns * math.sin(th), 0.0)
            elif kind == "hit":
                dst.rot[joint] = (0.12 * r, -0.2 * r, 0.0)
            else:
                dst.rot[joint] = (0.0, turns * 0.5 * th, 0.0)
        for joint, amp in vines.items():
            if joint not in rig.joints:
                continue
            sign = -1 if joint.endswith("_R") else 1
            if kind == "walk":
                dst.rot[joint] = (sign * amp * math.sin(th + 0.6), 0.14 * math.sin(2 * th), 0.0)
            elif kind == "hit":
                dst.rot[joint] = (sign * 0.25 * r, -0.32 * r, 0.0)
            else:
                dst.rot[joint] = (sign * 0.35 * th, 0.45 * th, 0.0)
    rig.hooks.append(hook)


# ---------------------------------------------------------------- 판금 팔다리

def plate_arm(rig: Rig, m: dict, side: str, s: int, b: biped.BipedBody, k: float = 1.0, lames: int = 3,
              pauldron: float = 1.0, spikes: int = 0) -> None:
    """사슬 소매 + 겹견갑(돔과 겹판) + 윗팔판 + 팔꿈치 덮개(부채꼴) + 아랫팔판 + 손목 테 + 판금 장갑."""
    arm, fore, hand = f"arm_{side}", f"fore_{side}", f"hand_{side}"
    p = pauldron
    rig.add(arm, capsule("사슬 소매", .056 * k, b.upper_arm, 12), m["dark"])
    rig.add(arm, ellipsoid("견갑 돔", .13 * k * p, .124 * k * p, .088 * k * p, 20, 11), m["plate"], (-.004, s * .02, .03))
    rig.add(arm, ellipsoid("견갑 능선", .125 * k * p, .018, .094 * k * p, 16, 9), m["trim"], (-.004, s * .028, .034), (-s * .32, 0, 0))
    rig.add(arm, torus("견갑 테", .118 * k * p, .013, 22, 6), m["trim"], (0, s * .02, -.012), (-s * .38, 0, 0))
    for i in range(lames):
        r = (.128 - .008 * i) * k * p
        rig.add(arm, cylinder("겹견갑", r, r - .012, .042, 18, .008), m["trim"] if i == lames - 1 else m["plate"],
                (-.004, s * (.03 + .018 * i) * p, -.04 - .036 * i), (-s * (.32 + .1 * i), 0, 0))
    for i in range(spikes):
        rig.add(arm, cone("견갑 가시", .026, .11), m["trim"], (-.03 + .04 * i, s * .07 * p, .1 * p), (-s * .5, -.2, 0))
    rig.add(arm, cylinder("윗팔판", .066 * k, .06 * k, .1, 14, .01), m["plate"], (0, 0, -.11))
    rig.add(fore, ellipsoid("팔꿈치", .062 * k, .064 * k, .06 * k, 14, 9), m["plate"], (-.01, 0, 0))
    rig.add(fore, cylinder("팔꿈치 부채", .072 * k, .072 * k, .022, 16, .006), m["trim"], (-.016, s * .046 * k, .004), Y)
    rig.add(fore, cylinder("아랫팔판", .056 * k, .07 * k, b.fore_arm * .78, 14, .011), m["plate"], (0, 0, -b.fore_arm * .52))
    rig.add(fore, cylinder("손목 테", .075 * k, .075 * k, .026, 16, .006), m["trim"], (0, 0, -b.fore_arm * .9))
    rig.add(hand, ellipsoid("판금 장갑", .066 * k, .058 * k, .066 * k, 14, 9), m["plate"], (.008, 0, -.02))
    rig.add(hand, box("손등 판", .05 * k, .07 * k, .034 * k, .01), m["dark"], (.044 * k, 0, -.03))


def plate_leg(rig: Rig, m: dict, side: str, s: int, b: biped.BipedBody, k: float = 1.0, toe: float = 1.0) -> None:
    """사슬 바지 + 허벅지판 + 무릎 덮개(옆 부채) + 정강이판(능선) + 겹친 철신. 발바닥은 발목 아래 b.ankle에 닿는다."""
    thigh, shin, foot = f"thigh_{side}", f"shin_{side}", f"foot_{side}"
    rig.add(thigh, capsule("사슬 바지", .072 * k, b.thigh, 12), m["dark"])
    rig.add(thigh, cylinder("허벅지판", .086 * k, .074 * k, b.thigh * .7, 14, .012), m["plate"], (.008, 0, -b.thigh * .42))
    rig.add(shin, ellipsoid("무릎 덮개", .07 * k, .068 * k, .07 * k, 14, 9), m["plate"], (.026, 0, .004))
    rig.add(shin, cylinder("무릎 부채", .056 * k, .056 * k, .02, 14, .005), m["trim"], (.012, s * .058 * k, .004), Y)
    rig.add(shin, cylinder("정강이판", .066 * k, .078 * k, b.shin * .78, 14, .012), m["plate"], (.004, 0, -b.shin * .5))
    rig.add(shin, box("정강이 능선", .03, .036, b.shin * .62, .009), m["trim"], (.07 * k, 0, -b.shin * .5))
    a = b.ankle
    rig.add(foot, ellipsoid("철신 밑창", .108 * k * toe, .07 * k, .034, 16, 8), m["dark"], (.03, 0, -a + .034))
    for i, (x, rx, rz) in enumerate(((.0, .082, .056), (.052, .07, .045), (.092, .05, .034))):
        rig.add(foot, ellipsoid("철신 겹판", rx * k * toe, .064 * k * (1 - .1 * i), rz, 14, 8),
                m["trim"] if i == 1 else m["plate"], (x * toe, 0, -a + .046 + .006 * (2 - i)), (0, -.18, 0))
    rig.add(foot, cylinder("발목 테", .07 * k, .074 * k, .03, 14, .006), m["trim"], (0, 0, -a * .3))


def tassets(rig: Rig, m: dict, b: biped.BipedBody, k: float = 1.0, plates: int = 2) -> None:
    """허리 겹판(앞뒤) + 허벅지에 달린 허리 드리개: 다리와 함께 움직여 걸을 때 겹치지 않는다."""
    rig.add("pelvis", cylinder("허리 겹판", .17 * k, .19 * k, .07, 18, .01), m["plate"], (0, 0, -.01), scale=(.82, 1, 1))
    rig.add("pelvis", cylinder("허리 겹판", .185 * k, .2 * k, .05, 18, .008), m["trim"], (0, 0, -.055), scale=(.82, 1, 1))
    for side, s in SIDES:
        for i in range(plates):
            rig.add(f"thigh_{side}", box("허리 드리개", .02, .14 * k, .085, .01, taper=-.12),
                    m["plate"] if i % 2 == 0 else m["trim"], (.075 * k - .004 * i, s * .01, -.02 - .07 * i), (s * .12, -.22, 0))
