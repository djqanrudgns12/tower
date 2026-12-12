"""기계 종족 장갑(armored)·대장(boss) 8개체: 강체 부품 모델 + 중량 다리 보행(이 모듈이 동작 원형도 낸다).

왜 legged.py를 그대로 쓰지 않나: 장갑·대장은 "무겁게" 보여야 한다. 이 모듈의 walk/hit/fall은 legged와 같은 IK·디딤 원칙
(디딤 동안 발은 땅에 고정되어 stride × duty만큼 뒤로 밀린다 → 런타임이 이동 거리로 프레임을 골라 미끄럼 없음)을 따르되
- 발마다 디딤 충격(쿵)으로 몸이 꺼지고 앞뒤·좌우로 출렁인다(bob·sway를 발 디딤 시각에 맞춘 충격 곡선으로).
- 디딘 발은 몸이 기울어도 땅과 평행하게 둔다(legged는 몸 방향을 따라 발이 기운다).
- 방패·포탑·날개·결정 같은 2차 부위가 몸보다 늦게 따라오고, 피격 때 튀고, 쓰러질 때 눈(발광)이 깜빡이다 꺼진다.
- 쓰러짐은 실제 부품 꼭짓점으로 땅 높이를 계산해 몸이 땅에 박히거나 뜨지 않고 눕는다.

render.py는 BUILDERS의 동작 모듈 이름("machine_heavy")으로 이 파일의 walk/hit/fall을 부른다.
좌표: +X 앞, +Y 왼쪽, +Z 위. 1 단위 = 전투 격자 1칸.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Callable

import bmesh
import numpy as np
from mathutils import Matrix, Vector

import legged
from kit import (Pose, Rig, _finish, box, capsule, cylinder, ellipsoid, glow_material, leg_chain, smoothstep,
                 toon_material, torus)
from legged import LegSpec, LeggedBody

X = (0.0, math.pi / 2, 0.0)   # Z축 원기둥 → X축
Y = (math.pi / 2, 0.0, 0.0)   # Z축 원기둥 → Y축
SIDES = (("L", 1), ("R", -1))


def _tiers() -> dict:
    # machine.py가 이 모듈을 불러 BUILDERS를 합치므로 순환 import를 피해 늦게 읽는다.
    from machine import TIERS
    return TIERS


# ---------------------------------------------------------------- 동작(중량 다리 보행)

@dataclass
class HeavyBody(LeggedBody):
    hit_k: float = 1.0                 # 피격 세기(대장 1.5~1.9)
    stomp: float = 1.0                 # 디딤 충격으로 기우는 정도(라디안 배율)
    surge: float = 0.010               # 디딤마다 몸이 뒤로 붙들렸다 나가는 양(칸)
    toe_lift: float = 0.30             # 흔듦 동안 발끝 드는 각
    lean: float = 0.0                  # 걷는 동안 상시 앞 숙임
    foot_yaw: dict[str, float] = field(default_factory=dict)
    fall_side: int = 1                 # 쓰러질 때 기우는 쪽(+1 왼쪽)
    fall_roll: float = 0.20
    fall_pitch: float = 0.12           # 쓰러진 뒤 앞으로 숙인 각(앞다리가 먼저 꺾인다)
    fall_spread: float = 0.30          # 쓰러질 때 발이 바깥으로 벌어지는 비율
    eye_hide: tuple[float, float, float] = (-0.03, 0.0, 0.0)
    extra: Callable | None = None      # (pose, anim, t, r) → 2차 부위 동작
    rig: Rig | None = None


def _impulse(tau: float, a: float = 0.055) -> float:
    """디딤 충격: 닿는 순간 0 → a 뒤 최대 → 느리게 풀림."""
    s = tau / a
    return s * math.exp(1.0 - s)


def _contact_wave(b: HeavyBody, p: float) -> tuple[float, float, float]:
    """(꺼짐, 앞뒤 끄덕임, 좌우 기울기) 충격 합. 각 다리의 디딤 시각(q=0)을 기준으로 한다."""
    sink = nod = roll = 0.0
    for leg in b.legs:
        c = (1.0 - leg.phase) % 1.0
        imp = _impulse((p - c) % 1.0)
        sink += imp
        nod += imp * (1.0 if leg.hip[0] > 0.02 else -1.0 if leg.hip[0] < -0.02 else 0.0)
        roll += imp * (-1.0 if leg.hip[1] > 0.02 else 1.0 if leg.hip[1] < -0.02 else 0.0)
    return sink, nod, roll


def _wave_norm(b: HeavyBody) -> float:
    return max(1e-6, max(_contact_wave(b, i / 240)[0] for i in range(240)))


def _flat(b: HeavyBody, leg: LegSpec, pitch: float = 0.0) -> Matrix:
    return Matrix.Rotation(b.foot_yaw.get(leg.name, 0.0), 3, "Z") @ Matrix.Rotation(pitch, 3, "Y")


def _solve(pose: Pose, b: HeavyBody, body: Matrix, feet: dict[str, tuple[float, float, float, float]]) -> None:
    for leg in b.legs:
        fx, fy, fz, pitch = feet[leg.name]
        target = Vector((fx, fy, fz + leg.ankle))
        pole = body.to_3x3() @ Vector(leg.pole)
        leg_chain(pose, (f"{leg.name}_a", f"{leg.name}_b", f"{leg.name}_c"), body, Vector(leg.hip), target,
                  leg.upper, leg.lower, pole, _flat(b, leg, pitch))


def walk(b: HeavyBody, frame: int, frames: int) -> Pose:
    p = frame / frames
    pose = Pose()
    norm = _wave_norm(b)
    sink, nod, roll = _contact_wave(b, p)
    z = b.height - b.bob * sink / norm
    rot = (b.sway * math.sin(2 * math.pi * p) + 0.5 * b.stomp * b.sway * roll / norm,
           b.lean + b.pitch * nod / norm, 0.012 * math.sin(2 * math.pi * p))
    body = legged._set_body(pose, b, z, -b.surge * sink / norm, rot)
    span = b.stride * b.duty
    feet = {}
    for leg in b.legs:
        q = (p + leg.phase) % 1.0
        if q < b.duty:
            u = q / b.duty
            feet[leg.name] = (leg.foot[0] + span / 2 - u * span, leg.foot[1], 0.0, 0.0)
        else:
            u = (q - b.duty) / (1 - b.duty)
            fx = leg.foot[0] - span / 2 + span * (1 - math.cos(math.pi * u)) / 2
            # 일찍 들어 올리고(최고점 u≈0.44) 빨리 내려 디딘다 — 무거운 발 구름.
            fz = b.lift * math.sin(math.pi * u ** 0.85)
            feet[leg.name] = (fx, leg.foot[1], fz, -b.toe_lift * math.sin(math.pi * u))
    _solve(pose, b, body, feet)
    pose.rot["head"] = (-0.6 * rot[0], -0.55 * (rot[1] - b.lean) + 0.025 * math.sin(2 * math.pi * p + 1.0),
                        0.05 * math.sin(2 * math.pi * p))
    if b.extra:
        b.extra(pose, "walk", p, 0.0)
    return pose


HIT_CURVE = (0.78, 1.0, 0.72, 0.40, 0.14, -0.05)


def hit(b: HeavyBody, frame: int, frames: int) -> Pose:
    """발은 땅에 둔 채 몸이 뒤로 밀리며 앞이 들리고 낮게 움츠렸다가 살짝 넘쳐 돌아온다(대장은 hit_k배)."""
    r = HIT_CURVE[min(frame, len(HIT_CURVE) - 1)] if frames == len(HIT_CURVE) else math.sin(math.pi * frame / max(1, frames - 1))
    k = b.hit_k
    pose = Pose()
    z = b.height - 0.028 * k * max(0.0, r)
    rot = (0.05 * k * r * b.fall_side, -0.15 * k * r, 0.05 * k * r)
    body = legged._set_body(pose, b, z, -0.045 * k * r, rot)
    _solve(pose, b, body, {leg.name: (leg.foot[0], leg.foot[1], 0.0, 0.0) for leg in b.legs})
    pose.rot["head"] = (0.08 * k * r, -0.22 * k * r, 0.10 * k * r)
    if b.extra:
        b.extra(pose, "hit", frame / max(1, frames - 1), r * k)
    return pose


def fall(b: HeavyBody, frame: int, frames: int) -> Pose:
    """맞아 젖힘 → 앞다리부터 꺾이며 중력 가속으로 주저앉음 → 배가 땅에 부딪혀 한 번 튀고 → 다리가 처지고 멈춘다.
    끝 세 프레임은 같은 자세다(런타임이 마지막 프레임을 붙든다)."""
    t = frame / max(1, frames - 1)
    pose = Pose()
    rear = smoothstep(t / 0.18) * (1 - smoothstep((t - 0.18) / 0.22))
    drop = min(1.0, max(0.0, (t - 0.12) / 0.50)) ** 2
    settle = min(1.0, max(0.0, (t - 0.62) / 0.18))
    sag = smoothstep((t - 0.62) / 0.18)
    bounce = 0.035 * b.hit_k * math.sin(math.pi * settle) * (1 - settle) if 0.0 < settle < 1.0 else 0.0
    side = b.fall_side
    rot = (side * b.fall_roll * smoothstep((t - 0.25) / 0.45) + 0.04 * side * rear,
           -0.16 * b.hit_k * rear + b.fall_pitch * drop - 0.03 * bounce / 0.035,
           0.06 * side * drop)
    feet = {}
    for leg in b.legs:
        fx, fy = leg.foot
        spread = b.fall_spread * (drop + 0.25 * sag)
        feet[leg.name] = (fx * (1 + 0.35 * spread), fy * (1 + spread), 0.0, 0.0)
    # 몸 높이: 서 있는 높이 → 땅(부품 꼭짓점으로 계산) 사이를 가속 낙하, 부딪힌 뒤 튐.
    x = -0.05 * b.hit_k * rear + 0.03 * drop
    z_stand = b.height - 0.02 * rear
    z = z_stand + (0.0 - z_stand) * drop
    body = legged._set_body(pose, b, z, x, rot)
    _solve(pose, b, body, feet)
    pose.rot["head"] = (0.12 * side * drop, -0.2 * rear + 0.18 * drop + 0.12 * sag, 0.10 * side * sag)
    if b.extra:
        b.extra(pose, "fall", t, drop)
    # 발광 눈: 넘어지며 깜빡이다(0.6 꺼짐 · 0.7 켜짐) 꺼진다.
    if t >= 0.55 and not (0.65 <= t < 0.75):
        pose.move["eye"] = b.eye_hide
    # 땅 맞춤: 다리(발 제외)·몸·머리 어느 꼭짓점도 땅 아래로 내려가지 않게 몸을 올린다. 다 내려온 뒤에는 땅에 붙인다.
    for _ in range(3):
        low = lowest(b.rig, pose, skip_feet=True)
        lift = -low if low < 0 else (-low if drop >= 1.0 and settle <= 0.0 else 0.0)
        if drop >= 1.0:
            lift = -low  # 다 떨어진 뒤에는 정확히 땅에 닿게(뜨지도 박히지도 않게)
        if abs(lift) < 1e-4:
            break
        z += lift
        body = legged._set_body(pose, b, z, x, rot)
        _solve(pose, b, body, feet)
    if bounce:
        body = legged._set_body(pose, b, z + bounce, x, rot)
        _solve(pose, b, body, feet)
    return pose


# ---------------------------------------------------------------- 부품 꼭짓점 기반 땅 높이

_VERTS: dict[int, dict[str, np.ndarray]] = {}


def joint_verts(rig: Rig) -> dict[str, np.ndarray]:
    key = id(rig)
    if key not in _VERTS:
        out = {}
        for name in rig.order:
            pts = []
            for pc in rig.joints[name].pieces:
                n = len(pc.mesh.vertices)
                co = np.empty(n * 3, dtype=np.float64)
                pc.mesh.vertices.foreach_get("co", co)
                co = co.reshape(-1, 3)
                m = np.array(pc.local)
                pts.append(co @ m[:3, :3].T + m[:3, 3])
            if pts:
                out[name] = np.vstack(pts)
        _VERTS[key] = out
    return _VERTS[key]


def lowest(rig: Rig, pose: Pose, skip_feet: bool = False, only: tuple[str, ...] | None = None) -> float:
    mats = rig.world(pose, Matrix.Identity(4))
    low = math.inf
    for name, v in joint_verts(rig).items():
        if skip_feet and name.endswith("_c"):
            continue
        if only is not None and name not in only:
            continue
        m = np.array(mats[name])
        low = min(low, float((v @ m[2, :3] + m[2, 3]).min()))
    return low


# ---------------------------------------------------------------- 메시 도구(이 종족 전용)

def prism(name: str, pts: list[tuple[float, float]], depth: float, plane: str = "xz", bevel: float = 0.0,
          segments: int = 2, smooth: bool = True) -> "bpy.types.Mesh":
    """평면 다각형을 두께 depth로 밀어낸 판(가운데 정렬). plane: xz면 Y로, xy면 Z로, yz면 X로 민다."""
    bm = bmesh.new()

    def place(a: float, c: float, s: float) -> tuple[float, float, float]:
        d = s * depth / 2
        return {"xz": (a, d, c), "xy": (a, c, d), "yz": (d, a, c)}[plane]

    front = [bm.verts.new(place(a, c, 1)) for a, c in pts]
    back = [bm.verts.new(place(a, c, -1)) for a, c in pts]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], back[i], back[j], front[j]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segments, profile=0.5, affect="EDGES", clamp_overlap=True)
    return _finish(bm, name, smooth=smooth and bevel > 0, sharp_deg=50)


def crystal(name: str, r: float, length: float, tip: float, sides: int = 6, base_tip: float = 0.0) -> "bpy.types.Mesh":
    """각진 결정 기둥(Z축, 밑면 z=0): 측면 각이 커서 면마다 윤곽선이 들어간다."""
    bm = bmesh.new()
    lo = [bm.verts.new((r * math.cos(2 * math.pi * i / sides), r * math.sin(2 * math.pi * i / sides), 0.0)) for i in range(sides)]
    hi = [bm.verts.new((r * 0.92 * math.cos(2 * math.pi * i / sides), r * 0.92 * math.sin(2 * math.pi * i / sides), length)) for i in range(sides)]
    apex = bm.verts.new((0.0, 0.0, length + tip))
    for i in range(sides):
        j = (i + 1) % sides
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
        bm.faces.new((hi[i], hi[j], apex))
    if base_tip > 0:
        bottom = bm.verts.new((0.0, 0.0, -base_tip))
        for i in range(sides):
            bm.faces.new((lo[(i + 1) % sides], lo[i], bottom))
    else:
        bm.faces.new(list(reversed(lo)))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return _finish(bm, name, smooth=False)


# 어두운 상위 계급(t3·t4)은 큰 판을 조금 밝혀 어두운 맵에서도 덩어리가 읽히게 한다(색상·계급 차이는 그대로).
PLATE_LIFT = {"t1": 1.0, "t2": 1.0, "t3": 1.08, "t4": 1.14}


def palette(tier: str) -> dict:
    t = _tiers()[tier]
    plate = tuple(min(255, int(c * PLATE_LIFT[tier])) for c in t["plate"])
    hi = tuple(min(255, int(c * 1.18 + 14)) for c in plate)
    return {
        "plate": toon_material(f"중장갑 {tier}", plate, "plate"),
        "hi": toon_material(f"중장갑 밝은 테 {tier}", hi, "plate"),
        "dark": toon_material("중장갑 골격", (52, 58, 70), "metal"),
        "rim": toon_material("중장갑 테두리", (30, 36, 48), "metal"),
        "accent": toon_material(f"중장갑 강조 {tier}", t["accent"], "plate"),
        "rubber": toon_material("중장갑 발바닥", (38, 40, 46), "matte"),
        "piston": toon_material("중장갑 피스톤", (178, 188, 200), "metal"),
        "glow": glow_material(f"중장갑 눈 {tier}", t["glow"], 1.5),
        "lamp": glow_material(f"중장갑 표시등 {tier}", t["accent"], 1.35),
        "shine": glow_material("렌즈 하이라이트", (232, 255, 250), 1.6),
        "k": t["bulk"],
    }


def rivets(rig: Rig, joint: str, m, p0, p1, n: int, r: float = 0.009, axis=(0.0, 0.0, 0.0)) -> None:
    for i in range(n):
        f = (i + 0.5) / n
        at = tuple(a + (b_ - a) * f for a, b_ in zip(p0, p1))
        rig.add(joint, cylinder("리벳", r, r * 0.8, 0.007, segments=8), m, at=at, rot=axis)


def mech_leg(rig: Rig, leg: LegSpec, m: dict, k: float, heavy: float = 1.0, claws: int = 3, toe_len: float = 0.075) -> None:
    """유압 기계 다리: 엉덩이 작동기·허벅지 장갑·피스톤·무릎 덮개(굽는 쪽 +X)·정강이 장갑·넓은 발과 발톱.
    발바닥은 발 관절 아래 ankle 깊이에 정확히 놓는다(디딤 때 땅에 닿고 박히지 않음)."""
    a, b_, c = f"{leg.name}_a", f"{leg.name}_b", f"{leg.name}_c"
    up, lo, an = leg.upper, leg.lower, leg.ankle
    w = 0.072 * k * heavy
    rig.add(a, cylinder("엉덩이 작동기", 0.050 * heavy, 0.050 * heavy, 0.085 * heavy, segments=18, bevel=0.008), m["dark"], rot=Y)
    rig.add(a, cylinder("작동기 덮개", 0.036 * heavy, 0.036 * heavy, 0.092 * heavy, segments=14, bevel=0.004), m["rim"], rot=Y)
    rig.add(a, box("허벅지 장갑", 0.075 * heavy, w, up * 0.78, bevel=0.018, taper=-0.12), m["plate"], at=(0.012, 0.0, -up * 0.48))
    rig.add(a, box("허벅지 등판", 0.03, w * 0.7, up * 0.55, bevel=0.008), m["hi"], at=(0.048 * heavy, 0.0, -up * 0.45))
    rig.add(a, cylinder("허벅지 실린더", 0.016 * heavy, 0.016 * heavy, up * 0.55, segments=10, bevel=0.003), m["dark"], at=(-0.045 * heavy, 0.0, -up * 0.32))
    rig.add(a, cylinder("허벅지 피스톤", 0.009 * heavy, 0.009 * heavy, up * 0.5, segments=8), m["piston"], at=(-0.045 * heavy, 0.0, -up * 0.72))
    rig.add(a, box("허벅지 띠", 0.08 * heavy, w * 1.06, 0.016, bevel=0.004), m["accent"], at=(0.012, 0.0, -up * 0.2))
    rig.add(b_, cylinder("무릎 축", 0.040 * heavy, 0.040 * heavy, w * 1.15, segments=16, bevel=0.006), m["dark"], rot=Y)
    rig.add(b_, box("무릎 덮개", 0.045 * heavy, w * 0.95, 0.075 * heavy, bevel=0.014, taper=0.25), m["accent"], at=(0.040 * heavy, 0.0, 0.004), rot=(0.0, -0.25, 0.0))
    rig.add(b_, box("정강이 장갑", 0.07 * heavy, w * 0.92, lo * 0.66, bevel=0.016, taper=0.18), m["plate"], at=(0.006, 0.0, -lo * 0.42))
    rig.add(b_, box("정강이 줄", 0.072 * heavy, w * 0.95, 0.014, bevel=0.003), m["rim"], at=(0.006, 0.0, -lo * 0.30))
    rig.add(b_, cylinder("정강이 피스톤", 0.012 * heavy, 0.012 * heavy, lo * 0.55, segments=10), m["piston"], at=(-0.04 * heavy, 0.0, -lo * 0.55))
    rig.add(b_, cylinder("발목 완충기", 0.022 * heavy, 0.02 * heavy, 0.05, segments=12, bevel=0.004), m["dark"], at=(0.0, 0.0, -lo * 0.86))
    # 발: 관절 축은 캐릭터 축(앞 +X)과 나란하다.
    rig.add(c, ellipsoid("발목 볼", 0.032 * heavy, 0.034 * heavy, 0.03 * heavy, segments=14, rings=8), m["dark"], at=(0.0, 0.0, 0.0))
    sole_h = 0.026
    fw = 0.13 * heavy
    rig.add(c, box("발바닥", 0.15 * heavy, fw, sole_h, bevel=0.009), m["rubber"], at=(0.012, 0.0, -an + sole_h / 2))
    rig.add(c, box("발등", 0.11 * heavy, fw * 0.8, 0.035, bevel=0.012, taper=0.3), m["plate"], at=(0.006, 0.0, -an + sole_h + 0.012))
    for i in range(claws):
        yy = (i - (claws - 1) / 2) * fw * 0.36
        rig.add(c, box("발톱", toe_len * heavy, 0.026 * heavy, 0.022, bevel=0.007, taper=0.45), m["rim"],
                at=(0.075 * heavy + toe_len * 0.45, yy, -an + 0.011), rot=(0.0, 0.0, yy * 1.6))
    rig.add(c, box("뒤꿈치 박차", 0.05 * heavy, 0.04 * heavy, 0.02, bevel=0.006, taper=0.4), m["rim"], at=(-0.075 * heavy, 0.0, -an + 0.01))


def insect_leg(rig: Rig, leg: LegSpec, m: dict, k: float, heavy: float = 1.0, prongs: int = 3, knee: str = "rim") -> None:
    """곤충·거미형 장갑 다리(무릎이 위·바깥으로 솟는다): 마디 장갑·능선·가시·피스톤, 끝은 갈퀴 발톱.
    관절 +X는 굽는 쪽(위·바깥)이라 능선·가시를 그쪽에 단다. 발톱 끝은 ankle 깊이에서 땅에 닿는다."""
    a, b_, c = f"{leg.name}_a", f"{leg.name}_b", f"{leg.name}_c"
    up, lo, an = leg.upper, leg.lower, leg.ankle
    h = heavy
    rig.add(a, ellipsoid("다리 뿌리", 0.048 * h, 0.048 * h, 0.048 * h, segments=16, rings=10), m["dark"])
    rig.add(a, cylinder("다리 뿌리 테", 0.05 * h, 0.05 * h, 0.03, segments=16, bevel=0.005), m["plate"], rot=Y)
    rig.add(a, box("윗다리 뼈대", 0.04 * h, 0.044 * h, up * 0.92, bevel=0.01), m["dark"], at=(0.0, 0.0, -up * 0.5))
    rig.add(a, box("윗다리 장갑", 0.052 * h, 0.074 * h * k, up * 0.74, bevel=0.016, taper=-0.18), m["plate"], at=(0.02 * h, 0.0, -up * 0.48))
    rig.add(a, box("윗다리 능선", 0.02, 0.03 * h, up * 0.62, bevel=0.006), m["hi"], at=(0.05 * h, 0.0, -up * 0.48))
    rig.add(a, box("윗다리 띠", 0.058 * h, 0.08 * h * k, 0.016, bevel=0.004), m["accent"], at=(0.02 * h, 0.0, -up * 0.2))
    rig.add(a, cylinder("윗다리 피스톤", 0.009 * h, 0.009 * h, up * 0.62, segments=8), m["piston"], at=(-0.032 * h, 0.0, -up * 0.52))
    rig.add(b_, ellipsoid("무릎", 0.04 * h, 0.042 * h, 0.04 * h, segments=14, rings=8), m["dark"])
    rig.add(b_, box("무릎 가시", 0.05 * h, 0.03 * h, 0.075 * h, bevel=0.008, taper=0.75), m[knee], at=(0.035 * h, 0.0, 0.03 * h), rot=(0.0, -0.55, 0.0))
    rig.add(b_, cylinder("아랫다리 뼈", 0.022 * h, 0.012 * h, lo * 0.92, segments=12), m["dark"], at=(0.0, 0.0, -lo * 0.48))
    rig.add(b_, box("아랫다리 장갑", 0.05 * h, 0.06 * h * k, lo * 0.62, bevel=0.014, taper=0.42), m["plate"], at=(0.014 * h, 0.0, -lo * 0.36))
    rig.add(b_, box("정강이 띠", 0.054 * h, 0.064 * h * k, 0.014, bevel=0.003), m["rim"], at=(0.014 * h, 0.0, -lo * 0.2))
    for i, f in enumerate((0.45, 0.66)):
        rig.add(b_, box("정강이 가시", 0.04 * h, 0.016 * h, 0.022 * h, bevel=0.004, taper=0.7), m["rim"],
                at=(0.04 * h, 0.0, -lo * f), rot=(0.0, -0.9 + 0.2 * i, 0.0))
    rig.add(c, ellipsoid("발목", 0.024 * h, 0.024 * h, 0.022 * h, segments=12, rings=8), m["dark"])
    rig.add(c, cylinder("발끝", 0.010, 0.026 * h, an, segments=10), m["rim"], at=(0.0, 0.0, -an / 2))
    for i in range(prongs):
        a_ = 2 * math.pi * i / prongs
        rig.add(c, box("갈퀴", 0.045 * h, 0.012 * h, 0.012, bevel=0.003, taper=0.6), m["rim"],
                at=(math.cos(a_) * 0.024 * h, math.sin(a_) * 0.024 * h, -an + 0.0088), rot=(0.0, 0.12, a_))


def visor(rig: Rig, head: str, m: dict, at, w: float, h: float, depth: float = 0.03, lens: str = "glow") -> None:
    """눈(시야 띠): 머리에 어두운 테 상자, 눈 관절('eye')에 발광 띠. 쓰러지면 눈 관절이 테 안으로 들어가 꺼진다."""
    x, y, z = at
    rig.add(head, box("시야 테", depth, w + 0.022, h + 0.02, bevel=0.007), m["rim"], at=(x - depth / 2, y, z))
    rig.joint("eye", head, (x, y, z))
    rig.add("eye", box("시야 띠", 0.012, w, h, bevel=min(0.004, h / 3)), m[lens], at=(0.003, 0.0, 0.0))
    rig.add("eye", ellipsoid("시야 반사", 0.005, min(0.016, w / 4), min(0.008, h / 2.5), segments=8, rings=5), m["shine"],
            at=(0.0095, w * 0.28, h * 0.18))


def fan(rig: Rig, joint: str, m: dict, r: float, blades: int, axis=(0.0, 0.0, 0.0), ring: bool = True, hub=None) -> None:
    """덕트 팬: 테·날·허브(관절 Z축으로 돈다)."""
    if ring:
        rig.add(joint, torus("팬 테", r, 0.012 + r * 0.06, segments=32, ring=10), m["dark"], rot=axis)
    for i in range(blades):
        a_ = 2 * math.pi * i / blades
        rig.add(joint, box("팬 날", r * 0.92, 0.022 + r * 0.12, 0.006, bevel=0.002), m["piston"],
                at=(math.cos(a_) * r * 0.48, math.sin(a_) * r * 0.48, 0.0), rot=(0.35, 0.0, a_))
    rig.add(joint, cylinder("팬 허브", r * 0.22, r * 0.16, 0.03, segments=14, bevel=0.004), hub or m["accent"])


def spin(pose: Pose, joint: str, angle: float, axis: str = "z") -> None:
    pose.rot[joint] = {"x": (angle, 0.0, 0.0), "y": (0.0, angle, 0.0), "z": (0.0, 0.0, angle)}[axis]


def spin_angle(anim: str, t: float, sym: float, turns: int) -> float:
    """대칭 각 sym을 걷기 한 주기에 turns번 돈다(이음매 없음). 피격은 조금, 쓰러짐은 감속해 멈춘다."""
    if anim == "walk":
        return sym * turns * t
    if anim == "hit":
        return sym * turns * 0.2 * t
    u = min(1.0, t / 0.8)  # 0.8에서 완전히 멈춘다(끝 세 프레임 정지)
    return sym * turns * 0.6 * (u - u * u / 2)


def lag(t: float, amp: float, delay: float = 0.1, waves: int = 1) -> float:
    return amp * math.sin(2 * math.pi * waves * (t - delay))


def quad_legs(hip: tuple[float, float, float], foot: tuple[float, float], upper: float, lower: float, ankle: float,
              out: float = 0.35, up: float = 0.25, knees: str = "out", gait: str = "walk") -> list[LegSpec]:
    """네 다리. walk: 측대보(BL 0 · FL .25 · BR .5 · FR .75 — 늘 세 발이 땅), trot: 대각 짝(FL·BR 0, FR·BL .5).
    knees: out = 앞다리 무릎 앞·뒷다리 무릎 뒤('< >' 버팀), back = 모두 뒤(짐승형 고속 보행)."""
    phases = {"walk": {"BL": 0.0, "FL": 0.25, "BR": 0.5, "FR": 0.75}, "trot": {"FL": 0.0, "BR": 0.0, "FR": 0.5, "BL": 0.5}}[gait]
    legs = []
    for name, sx, sy in (("BL", -1, 1), ("FL", 1, 1), ("BR", -1, -1), ("FR", 1, -1)):
        px = sx if knees == "out" else -1.0
        legs.append(LegSpec(name=name, hip=(hip[0] * sx, hip[1] * sy, hip[2]), foot=(foot[0] * sx, foot[1] * sy),
                            upper=upper, lower=lower, pole=(px, out * sy, up), phase=phases[name], ankle=ankle))
    return legs


def hexa_legs(hips, feet, upper: float, lower: float, ankle: float, splay: float = 0.4, gait: str = "wave") -> list[LegSpec]:
    """여섯 다리(앞·가운데·뒤 × 좌우), 무릎은 위·바깥. tripod: L1·R2·L3 / R1·L2·R3 교대, wave: 뒤→앞 물결(좌우 반 주기 차)."""
    if gait == "tripod":
        ph = {"L1": 0.0, "R2": 0.0, "L3": 0.0, "R1": 0.5, "L2": 0.5, "R3": 0.5}
    else:
        ph = {"L3": 0.0, "L2": 1 / 3, "L1": 2 / 3, "R3": 0.5, "R2": 5 / 6, "R1": 1 / 6}
    legs = []
    for i, (hx, hy, hz) in enumerate(hips):
        fx, fy = feet[i]
        for side, sy in SIDES:
            name = f"{side}{i + 1}"
            px = splay * (1 if hx > 0.02 else -1 if hx < -0.02 else 0)
            legs.append(LegSpec(name=name, hip=(hx, hy * sy, hz), foot=(fx, fy * sy), upper=upper, lower=lower,
                                pole=(px, 0.9 * sy, 1.0), phase=ph[name], ankle=ankle))
    return legs


def hazard(rig: Rig, joint: str, m: dict, at, length: float, height: float, n: int, axis: str = "y", depth: float = 0.008) -> None:
    """경고 줄무늬: 강조색·테두리색 빗살을 번갈아 둔다."""
    x, y, z = at
    for i in range(n):
        f = (i + 0.5) / n - 0.5
        pos = (x, y + f * length, z) if axis == "y" else (x + f * length, y, z)
        size = (depth, length / n * 0.98, height) if axis == "y" else (length / n * 0.98, depth, height)
        rig.add(joint, box("경고 줄", *size, bevel=0.002), m["accent"] if i % 2 == 0 else m["rim"], at=pos,
                rot=(0.5 if axis == "y" else 0.0, 0.0 if axis == "y" else 0.5, 0.0))


# ---------------------------------------------------------------- 장갑 T1: 방패 4족 기계체

def armored_t1(tier: str = "t1"):
    """원화 정체성: 상자형 몸통 + 머리 위 청록 시야 띠 + 앞을 덮는 큰 진압 방패(시야 틈) + 네 기계 다리."""
    m = palette(tier)
    k = m["k"]
    legs = quad_legs(hip=(0.15, 0.14, -0.035), foot=(0.19, 0.20), upper=0.185, lower=0.215, ankle=0.04)
    body = HeavyBody(height=0.35, legs=legs, stride=0.36, duty=0.75, lift=0.065, bob=0.024, sway=0.035, pitch=0.035,
                     hit_k=1.0, fall_side=1, fall_roll=0.26, fall_pitch=0.14, eye_hide=(-0.03, 0.0, 0.0))
    rig = Rig()
    legged.build_skeleton(rig, body, head_offset=(0.07, 0.075, 0.16))
    rig.joint("shield", "body", (0.35, -0.03, 0.0))
    rig.joint("antenna", "body", (-0.20, 0.10, 0.12))

    rig.add("body", box("몸통", 0.44 * k, 0.30 * k, 0.17, bevel=0.035, segments=3, taper=0.14), m["plate"], at=(-0.02, 0.0, 0.035))
    rig.add("body", box("배판", 0.36 * k, 0.24 * k, 0.06, bevel=0.02), m["dark"], at=(-0.02, 0.0, -0.065))
    rig.add("body", box("윗판", 0.30 * k, 0.22 * k, 0.03, bevel=0.012, taper=0.12), m["hi"], at=(-0.04, 0.0, 0.128))
    rig.add("body", box("윗판 이음", 0.006, 0.225 * k, 0.034, bevel=0.002), m["rim"], at=(-0.04, 0.0, 0.13))
    for sy in (1, -1):
        rig.add("body", box("옆 치마", 0.40 * k, 0.035, 0.12, bevel=0.012, taper=0.05), m["plate"],
                at=(-0.03, sy * 0.163 * k, 0.005), rot=(sy * 0.14, 0.0, 0.0))
        rig.add("body", box("치마 띠", 0.405 * k, 0.038, 0.018, bevel=0.004), m["accent"], at=(-0.03, sy * 0.167 * k, 0.04), rot=(sy * 0.14, 0.0, 0.0))
        rivets(rig, "body", m["rim"], (-0.20, sy * 0.183 * k, -0.025), (0.14, sy * 0.183 * k, -0.025), 5, axis=Y)
        rig.add("body", box("옆 표시등", 0.07, 0.01, 0.018, bevel=0.003), m["lamp"], at=(0.09, sy * 0.185 * k, 0.07))
        rig.add("body", box("어깨 덮개", 0.12, 0.09, 0.05, bevel=0.016, taper=0.3), m["hi"], at=(0.15, sy * 0.13 * k, 0.07), rot=(sy * 0.3, 0.0, 0.0))
        rig.add("body", box("엉덩이 덮개", 0.11, 0.09, 0.045, bevel=0.015, taper=0.3), m["plate"], at=(-0.16, sy * 0.13 * k, 0.065), rot=(sy * 0.3, 0.0, 0.0))
        rig.add("body", cylinder("배기관", 0.018, 0.022, 0.09, segments=12, bevel=0.004), m["rim"],
                at=(-0.27 * k, sy * 0.07 * k, 0.14), rot=(0.0, -0.45, 0.0))
    rig.add("body", box("동력팩", 0.11, 0.22 * k, 0.13, bevel=0.02), m["dark"], at=(-0.255 * k, 0.0, 0.04))
    for i in range(4):
        rig.add("body", box("냉각핀", 0.03, 0.012, 0.10, bevel=0.003), m["rim"], at=(-0.31 * k, (i - 1.5) * 0.05 * k, 0.045))
    rig.add("body", box("번호판", 0.004, 0.08, 0.035, bevel=0.002), m["accent"], at=(-0.31 * k, 0.07, 0.10))
    rig.add("body", box("방패 받침", 0.10, 0.14, 0.06, bevel=0.016), m["dark"], at=(0.21, -0.02, 0.03))
    rig.add("shield", box("방패 팔", 0.12, 0.05, 0.05, bevel=0.012), m["dark"], at=(-0.08, 0.0, 0.0))
    for sz in (1, -1):
        rig.add("shield", cylinder("방패 실린더", 0.012, 0.012, 0.10, segments=10), m["piston"], at=(-0.07, 0.035 * sz, 0.04 * sz), rot=X)

    # 방패(정체성 과장): 가운데 판 + 뒤로 꺾인 양 날개 판, 테두리·주황 띠 두 줄·시야 틈·능선·리벳
    z0, z1 = -0.08, 0.37
    rig.add("shield", prism("방패 판", [(-0.125, z0), (0.125, z0), (0.125, z1 - 0.03), (0.10, z1), (-0.10, z1), (-0.125, z1 - 0.03)],
                            0.032, plane="yz", bevel=0.008), m["plate"])
    for sy in (1, -1):
        wing = [(0.0, z0 + 0.02), (0.10, z0 + 0.05), (0.10, z1 - 0.06), (0.0, z1 - 0.03)]
        rig.add("shield", prism("방패 날개", [(sy * a, c) for a, c in wing], 0.028, plane="yz", bevel=0.007), m["plate"],
                at=(-0.016, sy * 0.12, 0.0), rot=(0.0, 0.0, sy * 0.45))
        rig.add("shield", box("날개 테", 0.034, 0.016, z1 - z0 - 0.07, bevel=0.005), m["rim"],
                at=(-0.058, sy * 0.21, (z0 + z1) / 2 + 0.005), rot=(0.0, 0.0, sy * 0.45))
    rig.add("shield", box("방패 윗테", 0.042, 0.21, 0.024, bevel=0.007), m["rim"], at=(0.004, 0.0, z1 - 0.004))
    rig.add("shield", box("방패 아랫테", 0.042, 0.255, 0.032, bevel=0.008), m["rim"], at=(0.004, 0.0, z0 + 0.01))
    rig.add("shield", box("시야 틈 테", 0.038, 0.17, 0.045, bevel=0.009), m["dark"], at=(0.006, 0.0, z1 - 0.07))
    rig.add("shield", box("시야 틈", 0.012, 0.14, 0.016, bevel=0.003), m["rim"], at=(0.022, 0.0, z1 - 0.07))
    for zz in (0.15, 0.105):
        rig.add("shield", box("방패 띠", 0.036, 0.25, 0.024, bevel=0.005), m["accent"], at=(0.004, 0.0, zz))
    rig.add("shield", box("방패 중앙 능선", 0.03, 0.032, 0.34, bevel=0.01, taper=0.1), m["hi"], at=(0.02, 0.0, 0.10))
    for zz in (-0.04, 0.22, 0.32):
        for yy in (-0.095, 0.095):
            rig.add("shield", cylinder("방패 리벳", 0.01, 0.008, 0.008, segments=8), m["rim"], at=(0.02, yy, zz), rot=X)

    # 머리: 목 회전대 + 감지 상자 + 청록 시야 띠 + 이마판·귀 센서
    rig.add("body", cylinder("목 회전대", 0.06, 0.07, 0.05, segments=18, bevel=0.008), m["dark"], at=(0.07, 0.075, 0.135))
    rig.add("head", box("머리", 0.15 * k, 0.15 * k, 0.10, bevel=0.025, segments=3, taper=0.1), m["plate"], at=(0.0, 0.0, 0.045))
    rig.add("head", box("머리 띠", 0.155 * k, 0.155 * k, 0.02, bevel=0.006), m["dark"], at=(0.0, 0.0, 0.004))
    visor(rig, "head", m, (0.081 * k, 0.0, 0.052), 0.10 * k, 0.02)
    rig.add("head", box("이마판", 0.10, 0.16 * k, 0.025, bevel=0.008, taper=0.2), m["hi"], at=(0.02, 0.0, 0.10), rot=(0.0, 0.12, 0.0))
    rig.add("head", box("이마 줄", 0.03, 0.12 * k, 0.012, bevel=0.003), m["accent"], at=(0.07, 0.0, 0.088), rot=(0.0, 0.12, 0.0))
    for sy in (1, -1):
        rig.add("head", cylinder("귀 센서", 0.022, 0.022, 0.03, segments=12, bevel=0.004), m["dark"], at=(-0.01, sy * 0.085 * k, 0.05), rot=Y)
        rig.add("head", cylinder("귀 센서 불빛", 0.012, 0.012, 0.006, segments=10), m["lamp"], at=(-0.01, sy * 0.101 * k, 0.05), rot=Y)
    rig.add("antenna", cylinder("안테나", 0.007, 0.005, 0.18, segments=8), m["dark"], at=(0.0, 0.0, 0.09))
    rig.add("antenna", ellipsoid("안테나 끝", 0.016, 0.016, 0.016, segments=12, rings=8), m["lamp"], at=(0.0, 0.0, 0.185))
    rig.add("antenna", cylinder("안테나 받침", 0.02, 0.024, 0.03, segments=12), m["rim"])
    for leg in legs:
        mech_leg(rig, leg, m, k)

    def extra(pose: Pose, anim: str, t: float, r: float) -> None:
        if anim == "walk":
            pose.rot["shield"] = (lag(t, 0.035, 0.12), lag(t, 0.03, 0.05, 2), lag(t, 0.025, 0.15))
            pose.rot["antenna"] = (lag(t, 0.12, 0.2), lag(t, 0.08, 0.1, 2), 0.0)
        elif anim == "hit":
            pose.move["shield"] = (-0.035 * r, 0.0, 0.0)
            pose.rot["shield"] = (0.06 * r, -0.22 * r, 0.05 * r)
            pose.rot["antenna"] = (0.2 * r, -0.35 * r, 0.0)
        else:
            pose.rot["shield"] = (0.15 * r, 0.30 * r, -0.12 * r)
            pose.move["shield"] = (0.02 * r, 0.0, -0.06 * r)
            pose.rot["antenna"] = (0.5 * r, 0.4 * r, 0.0)

    body.extra, body.rig = extra, rig
    return rig, body


# ---------------------------------------------------------------- 장갑 T2: 장갑 갑충 드론

def armored_t2(tier: str = "t2"):
    """갑충 드론: 낮고 넓은 여섯 다리 + 두 장의 딱지날개 장갑(주황 갑옷 띠) + 앞 V자 충각 + 날개 밑에 숨은 양력 팬 둘.
    걸을 때 딱지날개가 살짝 들려 팬이 윙윙 돌고, 맞으면 활짝 젖혀진다."""
    m = palette(tier)
    k = m["k"]
    legs = hexa_legs(hips=[(0.14, 0.12, -0.02), (0.0, 0.14, -0.02), (-0.14, 0.12, -0.02)],
                     feet=[(0.25, 0.26), (0.02, 0.31), (-0.23, 0.27)], upper=0.18, lower=0.23, ankle=0.028, gait="tripod")
    body = HeavyBody(height=0.25, legs=legs, stride=0.34, duty=0.6, lift=0.07, bob=0.016, sway=0.028, pitch=0.02,
                     toe_lift=0.0, hit_k=1.15, fall_side=-1, fall_roll=0.22, fall_pitch=0.08, fall_spread=0.25,
                     foot_yaw={"L1": 0.5, "R1": -0.5, "L3": -0.5, "R3": 0.5}, eye_hide=(-0.028, 0.0, 0.0))
    rig = Rig()
    legged.build_skeleton(rig, body, head_offset=(0.21, 0.0, 0.06))
    for side, sy in SIDES:
        rig.joint(f"elytra_{side}", "body", (0.10, sy * 0.012, 0.07))
        rig.joint(f"fan_{side}", "body", (-0.06, sy * 0.075, 0.075))
    rig.joint("feeler_L", "head", (0.04, 0.045, 0.05))
    rig.joint("feeler_R", "head", (0.04, -0.045, 0.05))

    # 몸: 가슴 덩어리 + 배 마디 + 배판, 팬 받침
    rig.add("body", ellipsoid("가슴", 0.20 * k, 0.15 * k, 0.085, segments=28, rings=14), m["dark"], at=(0.04, 0.0, 0.0))
    rig.add("body", box("배판", 0.40 * k, 0.20 * k, 0.04, bevel=0.016, taper=0.05), m["rim"], at=(-0.02, 0.0, -0.055))
    for i, (x, rx, rz) in enumerate(((-0.10, 0.10, 0.075), (-0.17, 0.085, 0.065), (-0.23, 0.065, 0.05))):
        rig.add("body", ellipsoid("배 마디", rx * k, (0.14 - 0.022 * i) * k, rz, segments=22, rings=12), m["plate"] if i % 2 == 0 else m["hi"],
                at=(x * k, 0.0, -0.01 - 0.006 * i))
    rig.add("body", cylinder("꼬리 침", 0.02, 0.004, 0.08, segments=10), m["rim"], at=(-0.29 * k, 0.0, -0.02), rot=(0.0, -math.pi / 2 - 0.2, 0.0))
    for sy in (1, -1):
        rig.add("body", cylinder("팬 받침", 0.032, 0.03, 0.05, segments=14, bevel=0.004), m["dark"], at=(-0.06, sy * 0.075, 0.045))
        rig.add("body", box("옆 표시등", 0.08, 0.01, 0.016, bevel=0.003), m["lamp"], at=(0.02, sy * 0.15 * k, -0.01), rot=(0.0, 0.0, sy * 0.1))
        fan(rig, f"fan_{side_name(sy)}", m, 0.062, 3)

    # 앞가슴 장갑 + V자 충각(주황 쐐기 줄 두 줄)
    rig.add("body", box("앞가슴판", 0.16, 0.25 * k, 0.10, bevel=0.022, taper=0.28), m["plate"], at=(0.13, 0.0, 0.045))
    rig.add("body", box("앞가슴 능선", 0.17, 0.03, 0.03, bevel=0.01, taper=0.3), m["hi"], at=(0.13, 0.0, 0.10))
    for sy in (1, -1):
        rig.add("body", box("충각판", 0.032, 0.17 * k, 0.15, bevel=0.01, taper=0.1), m["hi"],
                at=(0.245, sy * 0.062 * k, 0.012), rot=(0.0, 0.18, sy * 0.62))
        for j, zz in enumerate((0.03, -0.012)):
            rig.add("body", box("충각 줄", 0.036, 0.15 * k, 0.018, bevel=0.004), m["accent"],
                    at=(0.248 + 0.004 * j, sy * 0.062 * k, zz), rot=(0.0, 0.18, sy * 0.62))
        rig.add("body", box("충각 테", 0.036, 0.17 * k, 0.014, bevel=0.004), m["rim"], at=(0.24, sy * 0.062 * k, -0.06), rot=(0.0, 0.18, sy * 0.62))
    rig.add("body", box("충각 코", 0.05, 0.04, 0.16, bevel=0.012, taper=0.2), m["rim"], at=(0.30, 0.0, 0.012), rot=(0.0, 0.18, 0.0))

    # 딱지날개: 반 타원 껍데기 + 바깥 테 + 주황 줄 + 등 징(관절이 X축으로 열린다)
    for side, sy in SIDES:
        e = f"elytra_{side}"
        rig.add(e, ellipsoid("딱지날개", 0.25 * k, 0.108 * k, 0.125, segments=32, rings=18), m["plate"], at=(-0.16, sy * 0.062 * k, -0.025))
        rig.add(e, ellipsoid("딱지날개 테", 0.252 * k, 0.112 * k, 0.04, segments=32, rings=10), m["rim"], at=(-0.16, sy * 0.066 * k, -0.06))
        rig.add(e, box("날개 봉합선", 0.40 * k, 0.012, 0.014, bevel=0.004), m["rim"], at=(-0.16, sy * 0.004, 0.096))
        rig.add(e, box("날개 줄", 0.30 * k, 0.026, 0.016, bevel=0.005), m["accent"], at=(-0.15, sy * 0.112 * k, 0.05), rot=(sy * -0.75, 0.0, 0.0))
        rig.add(e, box("날개 줄", 0.24 * k, 0.022, 0.014, bevel=0.005), m["accent"], at=(-0.16, sy * 0.132 * k, 0.012), rot=(sy * -1.0, 0.0, 0.0))
        rig.add(e, box("날개 능선", 0.34 * k, 0.018, 0.02, bevel=0.006), m["hi"], at=(-0.16, sy * 0.06 * k, 0.098))
        for i in range(4):
            rig.add(e, ellipsoid("등 징", 0.012, 0.012, 0.008, segments=8, rings=5), m["rim"], at=(-0.04 - i * 0.075, sy * 0.095 * k, 0.085))
        rig.add(e, box("날개 끝 표시등", 0.03, 0.03, 0.012, bevel=0.004), m["lamp"], at=(-0.39 * k, sy * 0.06 * k, 0.01))
        rig.add(e, box("날개 경첩", 0.05, 0.03, 0.03, bevel=0.008), m["dark"], at=(0.0, sy * 0.02, -0.015))

    # 머리: 감지 상자 + 하늘색 시야 띠 + 큰턱 집게 둘 + 더듬이
    rig.add("head", box("머리", 0.11, 0.14 * k, 0.085, bevel=0.022, segments=3, taper=0.16), m["plate"], at=(0.0, 0.0, 0.03))
    rig.add("head", box("머리 덮개", 0.09, 0.15 * k, 0.025, bevel=0.008, taper=0.2), m["hi"], at=(-0.005, 0.0, 0.078))
    visor(rig, "head", m, (0.058, 0.0, 0.032), 0.10 * k, 0.022)
    for side, sy in SIDES:
        rig.add("head", box("큰턱", 0.10, 0.022, 0.026, bevel=0.006, taper=0.5), m["rim"], at=(0.08, sy * 0.045, -0.015), rot=(0.0, 0.2, -sy * 0.45))
        rig.add("head", box("큰턱 날", 0.05, 0.012, 0.02, bevel=0.003, taper=0.6), m["accent"], at=(0.12, sy * 0.022, -0.022), rot=(0.0, 0.2, -sy * 1.1))
        f = f"feeler_{side}"
        rig.add(f, cylinder("더듬이", 0.006, 0.004, 0.13, segments=8), m["dark"], at=(0.03, sy * 0.02, 0.055), rot=(sy * -0.35, 0.55, 0.0))
        rig.add(f, ellipsoid("더듬이 끝", 0.013, 0.013, 0.013, segments=10, rings=6), m["lamp"], at=(0.066, sy * 0.042, 0.11))
    for leg in legs:
        insect_leg(rig, leg, m, k, heavy=0.92)

    def extra(pose: Pose, anim: str, t: float, r: float) -> None:
        if anim == "walk":
            buzz = 0.10 + 0.025 * math.sin(2 * math.pi * 4 * t)
            ang = spin_angle(anim, t, 2 * math.pi / 3, 4)
        elif anim == "hit":
            buzz = 0.10 + 0.38 * r
            ang = spin_angle(anim, t, 2 * math.pi / 3, 4)
        else:
            buzz = 0.10 + 0.55 * smoothstep(r * 1.5) - 0.35 * smoothstep((t - 0.55) / 0.25)
            ang = spin_angle(anim, t, 2 * math.pi / 3, 4)
        for side, sy in SIDES:
            pose.rot[f"elytra_{side}"] = (sy * buzz, -0.25 * (buzz - 0.10), sy * 0.12 * (buzz - 0.10))
            spin(pose, f"fan_{side}", sy * ang)
            pose.rot[f"feeler_{side}"] = (0.0, lag(t, 0.12, 0.15, 2) if anim == "walk" else -0.4 * r, 0.0)

    body.extra, body.rig = extra, rig
    return rig, body


def side_name(sy: int) -> str:
    return "L" if sy > 0 else "R"


# ---------------------------------------------------------------- 장갑 T3: 중장갑 벙커 보행기

def armored_t3(tier: str = "t3"):
    """벙커 보행기: 경사 장갑 토치카 몸통 + 겹친 측면 장갑판 + 정면 방벽(사격 틈 두 개와 볼 마운트 기관총) +
    지붕 잠망경 포탑(붉은 시야) + 굵고 짧은 네 다리. 가장 느리고 가장 크게 흔들린다."""
    m = palette(tier)
    k = m["k"]
    legs = quad_legs(hip=(0.17, 0.17, -0.04), foot=(0.21, 0.25), upper=0.17, lower=0.20, ankle=0.045)
    body = HeavyBody(height=0.33, legs=legs, stride=0.30, duty=0.78, lift=0.05, bob=0.03, sway=0.042, pitch=0.045,
                     surge=0.014, hit_k=1.1, fall_side=-1, fall_roll=0.22, fall_pitch=0.10, eye_hide=(-0.028, 0.0, 0.0))
    rig = Rig()
    legged.build_skeleton(rig, body, head_offset=(-0.04, 0.0, 0.165))
    rig.joint("shield", "body", (0.34, 0.0, -0.01))
    rig.joint("gun", "shield", (0.03, -0.07, 0.11))
    rig.joint("light", "head", (0.0, -0.085, 0.05))

    # 토치카 몸통: 경사 상자 + 앞 경사판 + 지붕판 + 측면 겹 장갑(두 줄) + 펜더
    rig.add("body", box("토치카", 0.50 * k, 0.40 * k, 0.19, bevel=0.03, segments=3, taper=0.22), m["plate"], at=(-0.02, 0.0, 0.04))
    rig.add("body", box("배판", 0.42 * k, 0.32 * k, 0.06, bevel=0.02), m["dark"], at=(-0.02, 0.0, -0.065))
    rig.add("body", prism("앞 경사판", [(0.17, -0.05), (0.28, -0.03), (0.28, 0.03), (0.17, 0.13)], 0.34 * k, bevel=0.012), m["hi"], at=(0.0, 0.0, 0.0))
    rig.add("body", box("지붕판", 0.32 * k, 0.28 * k, 0.034, bevel=0.012, taper=0.06), m["hi"], at=(-0.04, 0.0, 0.142))
    rig.add("body", box("지붕 테", 0.33 * k, 0.29 * k, 0.012, bevel=0.004), m["rim"], at=(-0.04, 0.0, 0.124))
    for sy in (1, -1):
        for row, (zz, tilt) in enumerate(((0.0, 0.22), (0.075, 0.30))):
            for i, xx in enumerate((-0.17, -0.02, 0.13)):
                rig.add("body", box("겹 장갑", 0.145 * k, 0.032, 0.085, bevel=0.012, taper=0.08), m["plate"] if (i + row) % 2 == 0 else m["hi"],
                        at=(xx * k + 0.02 * row, sy * (0.205 - 0.025 * row) * k, zz), rot=(sy * tilt, 0.0, 0.0))
        rig.add("body", box("장갑 띠", 0.44 * k, 0.036, 0.02, bevel=0.005), m["accent"], at=(-0.02, sy * 0.21 * k, 0.04), rot=(sy * 0.22, 0.0, 0.0))
        rivets(rig, "body", m["rim"], (-0.22, sy * 0.225 * k, -0.02), (0.18, sy * 0.225 * k, -0.02), 6, axis=Y)
        for xx in (0.17, -0.17):
            rig.add("body", box("펜더", 0.15, 0.12, 0.04, bevel=0.014, taper=0.25), m["plate"], at=(xx, sy * 0.17 * k, 0.085), rot=(sy * 0.32, 0.0, 0.0))
            rig.add("body", box("펜더 테", 0.152, 0.03, 0.012, bevel=0.003), m["accent"], at=(xx, sy * 0.225 * k, 0.07), rot=(sy * 0.32, 0.0, 0.0))
    # 뒤: 기관실 덮개·환기 격자·배기통·연료통
    rig.add("body", box("기관실", 0.12, 0.30 * k, 0.12, bevel=0.02), m["dark"], at=(-0.28 * k, 0.0, 0.05))
    for i in range(5):
        rig.add("body", box("환기 격자", 0.10, 0.012, 0.012, bevel=0.003), m["rim"], at=(-0.27 * k, (i - 2) * 0.05 * k, 0.115))
    for sy in (1, -1):
        rig.add("body", cylinder("배기통", 0.026, 0.03, 0.12, segments=14, bevel=0.005), m["rim"], at=(-0.31 * k, sy * 0.11 * k, 0.15), rot=(0.0, -0.2, 0.0))
        rig.add("body", cylinder("배기통 테", 0.032, 0.032, 0.016, segments=14), m["accent"], at=(-0.322 * k, sy * 0.11 * k, 0.2), rot=(0.0, -0.2, 0.0))
        rig.add("body", box("연료통", 0.06, 0.05, 0.08, bevel=0.012), m["accent"], at=(-0.33 * k, sy * 0.06 * k, 0.03))
    rig.add("body", box("번호판", 0.004, 0.08, 0.035, bevel=0.002), m["lamp"], at=(-0.345 * k, 0.0, 0.03))
    rig.add("body", box("방벽 받침", 0.10, 0.22, 0.07, bevel=0.016), m["dark"], at=(0.27, 0.0, 0.02))

    # 정면 방벽(정체성 과장): 넓은 판 + 윗모서리 깎기 + 굵은 테 + 사격 틈 둘(붉은 불빛) + 아래 경고 줄 + 볼 마운트 기관총
    z0, z1 = -0.06, 0.30
    sh = [(-0.25, z0), (0.25, z0), (0.25, z1 - 0.06), (0.19, z1), (-0.19, z1), (-0.25, z1 - 0.06)]
    rig.add("shield", prism("방벽", [(a * k, c) for a, c in sh], 0.045, plane="yz", bevel=0.012), m["plate"])
    rig.add("shield", prism("방벽 테", [(a * k * 1.03, c) for a, c in sh], 0.026, plane="yz", bevel=0.008), m["rim"], at=(-0.004, 0.0, 0.0))
    rig.add("shield", prism("방벽 뒷판", [(a * k * 0.9, c * 0.92 + 0.012) for a, c in sh], 0.02, plane="yz", bevel=0.006), m["hi"], at=(-0.028, 0.0, 0.0))
    for yy in (-0.15, 0.0, 0.15):
        rig.add("shield", box("방벽 버팀대", 0.03, 0.03, z1 - z0 - 0.06, bevel=0.008), m["dark"], at=(-0.045, yy * k, (z0 + z1) / 2))
    for zz, ww in ((z1 - 0.012, 0.36), (z0 + 0.016, 0.48)):
        rig.add("shield", box("방벽 띠", 0.05, ww * k, 0.026, bevel=0.007), m["rim"], at=(0.006, 0.0, zz))
    for yy in (-0.12, 0.12):
        rig.add("shield", box("사격 틈 테", 0.05, 0.13, 0.05, bevel=0.01), m["dark"], at=(0.01, yy * k, 0.20))
        rig.add("shield", box("사격 틈", 0.012, 0.10, 0.016, bevel=0.003), m["lamp"], at=(0.031, yy * k, 0.20))
    hazard(rig, "shield", m, (0.028, 0.0, z0 + 0.05), 0.44 * k, 0.035, 9)
    rig.add("shield", box("방벽 능선", 0.03, 0.035, z1 - z0 - 0.12, bevel=0.01), m["hi"], at=(0.028, 0.10 * k, (z0 + z1) / 2 + 0.01))
    for zz in (0.02, 0.26):
        for yy in (-0.21, 0.21):
            rig.add("shield", cylinder("방벽 볼트", 0.013, 0.01, 0.01, segments=8), m["rim"], at=(0.027, yy * k, zz), rot=X)
    rig.add("shield", ellipsoid("볼 마운트", 0.045, 0.045, 0.045, segments=16, rings=10), m["dark"], at=(0.02, -0.07, 0.11))
    rig.add("gun", cylinder("기관총 총열", 0.011, 0.011, 0.13, segments=10), m["rim"], at=(0.065, 0.0, 0.0), rot=X)
    rig.add("gun", cylinder("총열 덮개", 0.018, 0.018, 0.06, segments=10, bevel=0.003), m["dark"], at=(0.03, 0.0, 0.0), rot=X)
    rig.add("gun", cylinder("소염기", 0.015, 0.015, 0.025, segments=10), m["piston"], at=(0.13, 0.0, 0.0), rot=X)

    # 지붕 잠망경 포탑(머리): 원통 + 해치 + 잠망경 상자 + 붉은 시야 + 탐조등 + 안테나
    rig.add("head", cylinder("포탑", 0.10, 0.09, 0.07, segments=20, bevel=0.012), m["plate"], at=(0.0, 0.0, 0.03))
    rig.add("head", cylinder("포탑 테", 0.104, 0.104, 0.016, segments=20, bevel=0.004), m["accent"], at=(0.0, 0.0, 0.0))
    rig.add("head", cylinder("해치", 0.055, 0.05, 0.022, segments=16, bevel=0.005), m["hi"], at=(-0.03, 0.02, 0.075))
    rig.add("head", box("잠망경", 0.09, 0.08, 0.06, bevel=0.012, taper=0.1), m["dark"], at=(0.04, 0.0, 0.09))
    visor(rig, "head", m, (0.085, 0.0, 0.092), 0.06, 0.018, depth=0.025)
    rig.add("head", cylinder("안테나", 0.006, 0.004, 0.17, segments=8), m["dark"], at=(-0.06, -0.04, 0.15), rot=(0.0, -0.15, 0.0))
    rig.add("head", ellipsoid("안테나 끝", 0.014, 0.014, 0.014, segments=10, rings=6), m["lamp"], at=(-0.073, -0.04, 0.235))
    rig.add("light", cylinder("탐조등", 0.028, 0.032, 0.05, segments=14, bevel=0.005), m["dark"], at=(0.02, 0.0, 0.0), rot=X)
    rig.add("light", cylinder("탐조등 렌즈", 0.024, 0.024, 0.006, segments=14), m["shine"], at=(0.046, 0.0, 0.0), rot=X)
    for leg in legs:
        mech_leg(rig, leg, m, k, heavy=1.22)

    def extra(pose: Pose, anim: str, t: float, r: float) -> None:
        if anim == "walk":
            pose.rot["shield"] = (lag(t, 0.03, 0.12), lag(t, 0.035, 0.06, 2), lag(t, 0.02, 0.15))
            pose.rot["head"] = (pose.rot["head"][0], pose.rot["head"][1], 0.28 * math.sin(2 * math.pi * t))
            pose.rot["gun"] = (0.0, lag(t, 0.06, 0.0, 2), lag(t, 0.12, 0.25))
        elif anim == "hit":
            pose.move["shield"] = (-0.04 * r, 0.0, 0.0)
            pose.rot["shield"] = (0.05 * r, -0.2 * r, 0.04 * r)
            pose.move["gun"] = (-0.03 * r, 0.0, 0.0)
            pose.rot["gun"] = (0.0, -0.3 * r, 0.0)
        else:
            pose.rot["shield"] = (-0.1 * r, 0.32 * r, 0.1 * r)
            pose.move["shield"] = (0.025 * r, 0.0, -0.07 * r)
            pose.rot["gun"] = (0.0, 0.45 * r, 0.2 * r)

    body.extra, body.rig = extra, rig
    return rig, body


# ---------------------------------------------------------------- 장갑 T4: 공성 실드 워커

def armored_t4(tier: str = "t4"):
    """공성 실드 워커: 앞을 V자로 가르는 금테 방패 두 장 + 등 위 2연장 공성포 포탑(포탑이 머리 — 몸이 흔들려도 수평 유지) +
    탄약 드럼·굴뚝 + 굵은 네 다리. 장갑 계열 최상위라 금색 테와 부피로 구분한다."""
    m = palette(tier)
    k = m["k"]
    legs = quad_legs(hip=(0.17, 0.16, -0.04), foot=(0.22, 0.23), upper=0.20, lower=0.23, ankle=0.045)
    body = HeavyBody(height=0.39, legs=legs, stride=0.34, duty=0.76, lift=0.07, bob=0.03, sway=0.04, pitch=0.04,
                     surge=0.012, hit_k=1.2, fall_side=1, fall_roll=0.24, fall_pitch=0.12, eye_hide=(-0.03, 0.0, 0.0))
    rig = Rig()
    legged.build_skeleton(rig, body, head_offset=(-0.03, 0.0, 0.15))
    rig.joint("guns", "head", (0.10, 0.0, 0.06))
    for side, sy in SIDES:
        rig.joint(f"shield_{side}", "body", (0.30, sy * 0.06, 0.0))

    rig.add("body", box("몸통", 0.46 * k, 0.34 * k, 0.20, bevel=0.035, segments=3, taper=0.16), m["plate"], at=(-0.02, 0.0, 0.04))
    rig.add("body", box("배판", 0.38 * k, 0.26 * k, 0.06, bevel=0.02), m["dark"], at=(-0.02, 0.0, -0.07))
    rig.add("body", box("가슴판", 0.12, 0.26 * k, 0.14, bevel=0.022, taper=0.2), m["hi"], at=(0.18, 0.0, 0.03), rot=(0.0, -0.25, 0.0))
    rig.add("body", box("등판", 0.30 * k, 0.24 * k, 0.03, bevel=0.012, taper=0.12), m["hi"], at=(-0.06, 0.0, 0.142))
    for sy in (1, -1):
        rig.add("body", box("옆 장갑", 0.40 * k, 0.04, 0.14, bevel=0.014, taper=0.06), m["plate"], at=(-0.03, sy * 0.18 * k, 0.02), rot=(sy * 0.16, 0.0, 0.0))
        rig.add("body", box("옆 금테", 0.405 * k, 0.044, 0.02, bevel=0.005), m["accent"], at=(-0.03, sy * 0.186 * k, 0.075), rot=(sy * 0.16, 0.0, 0.0))
        rig.add("body", box("옆 아랫테", 0.405 * k, 0.044, 0.016, bevel=0.004), m["rim"], at=(-0.03, sy * 0.176 * k, -0.045), rot=(sy * 0.16, 0.0, 0.0))
        rivets(rig, "body", m["rim"], (-0.22, sy * 0.20 * k, 0.02), (0.15, sy * 0.20 * k, 0.02), 6, axis=Y)
        rig.add("body", cylinder("탄약 드럼", 0.06, 0.06, 0.07, segments=20, bevel=0.01), m["dark"], at=(-0.10, sy * 0.225 * k, 0.07), rot=Y)
        rig.add("body", cylinder("드럼 금띠", 0.064, 0.064, 0.016, segments=20), m["accent"], at=(-0.10, sy * 0.225 * k, 0.07), rot=Y)
        rig.add("body", cylinder("드럼 마개", 0.026, 0.026, 0.012, segments=12), m["rim"], at=(-0.10, sy * 0.262 * k, 0.07), rot=Y)
        rig.add("body", cylinder("굴뚝", 0.024, 0.028, 0.16, segments=14, bevel=0.005), m["rim"], at=(-0.25 * k, sy * 0.10 * k, 0.17), rot=(0.0, -0.25, 0.0))
        rig.add("body", cylinder("굴뚝 금테", 0.03, 0.03, 0.016, segments=14), m["accent"], at=(-0.272 * k, sy * 0.10 * k, 0.245), rot=(0.0, -0.25, 0.0))
        rig.add("body", box("어깨 덮개", 0.14, 0.10, 0.05, bevel=0.016, taper=0.3), m["hi"], at=(0.15, sy * 0.15 * k, 0.085), rot=(sy * 0.35, 0.0, 0.0))
        rig.add("body", box("엉덩이 덮개", 0.12, 0.10, 0.05, bevel=0.016, taper=0.3), m["plate"], at=(-0.17, sy * 0.15 * k, 0.08), rot=(sy * 0.35, 0.0, 0.0))
        rig.add("body", box("옆 표시등", 0.06, 0.01, 0.016, bevel=0.003), m["lamp"], at=(0.06, sy * 0.198 * k, 0.11))
    rig.add("body", box("동력팩", 0.10, 0.24 * k, 0.14, bevel=0.02), m["dark"], at=(-0.27 * k, 0.0, 0.04))
    hazard(rig, "body", m, (-0.322 * k, 0.0, -0.01), 0.22 * k, 0.03, 7)
    for sy in (1, -1):
        rig.add("body", box("방패 받침", 0.10, 0.06, 0.06, bevel=0.016), m["dark"], at=(0.25, sy * 0.07, 0.0))

    # V자 방패(정체성 과장): 가운데 틈(포신이 지난다)을 두고 바깥이 뒤로 젖혀진 두 장, 금테·시야 틈·리벳
    z0, z1 = -0.09, 0.27
    for side, sy in SIDES:
        j = f"shield_{side}"
        pts = [(0.0, z0), (0.18, z0 + 0.03), (0.19, z1 - 0.07), (0.14, z1), (0.0, z1 - 0.02)]
        rot = (-sy * 0.16, 0.0, sy * 0.58)
        rig.add(j, prism("V 방패", [(sy * a, c) for a, c in pts], 0.036, plane="yz", bevel=0.009), m["plate"], rot=rot)
        rig.add(j, prism("V 방패 금테", [(sy * a, c) for a, c in ((0.15, z1 - 0.005), (0.20, z1 - 0.07), (0.20, z0 + 0.03), (0.175, z0 + 0.03), (0.175, z1 - 0.075), (0.135, z1 - 0.025))],
                         0.042, plane="yz", bevel=0.005), m["accent"], rot=rot)
        rig.add(j, prism("V 방패 윗테", [(sy * a, c) for a, c in ((0.0, z1 - 0.02), (0.14, z1), (0.14, z1 - 0.025), (0.0, z1 - 0.045))],
                         0.042, plane="yz", bevel=0.005), m["accent"], rot=rot)
        for a_, c_ in ((0.09, 0.17), (0.09, 0.0)):
            p = Matrix.Rotation(rot[2], 3, "Z") @ Matrix.Rotation(rot[0], 3, "X") @ Vector((0.022, sy * a_, c_))
            rig.add(j, box("시야 틈" if c_ > 0.1 else "방패 띠", 0.02, 0.10 if c_ > 0.1 else 0.13, 0.016 if c_ > 0.1 else 0.024, bevel=0.004),
                    m["rim"] if c_ > 0.1 else m["dark"], at=tuple(p), rot=rot)
        for a_, c_ in ((0.04, 0.22), (0.15, 0.17), (0.04, -0.05), (0.15, -0.03)):
            p = Matrix.Rotation(rot[2], 3, "Z") @ Matrix.Rotation(rot[0], 3, "X") @ Vector((0.022, sy * a_, c_))
            rig.add(j, cylinder("방패 리벳", 0.01, 0.008, 0.008, segments=8), m["rim"], at=tuple(p), rot=(0.0, math.pi / 2, sy * 0.58))

    # 포탑(머리): 회전대 + 각진 포탑 + 금테 + 금빛 시야 + 2연장 공성포(관절 guns: 피격 때 반동)
    rig.add("head", cylinder("포탑 회전대", 0.11, 0.12, 0.04, segments=22, bevel=0.008), m["dark"], at=(0.0, 0.0, 0.0))
    rig.add("head", box("포탑", 0.24, 0.20 * k, 0.11, bevel=0.025, segments=3, taper=0.22), m["plate"], at=(0.0, 0.0, 0.07))
    rig.add("head", box("포탑 덮개", 0.17, 0.16 * k, 0.025, bevel=0.008, taper=0.2), m["hi"], at=(-0.01, 0.0, 0.13))
    rig.add("head", box("포탑 금테", 0.245, 0.205 * k, 0.016, bevel=0.004), m["accent"], at=(0.0, 0.0, 0.03))
    rig.add("head", box("방패판", 0.05, 0.16 * k, 0.09, bevel=0.012, taper=0.15), m["hi"], at=(0.12, 0.0, 0.065), rot=(0.0, -0.3, 0.0))
    visor(rig, "head", m, (0.16, 0.0, -0.002), 0.11, 0.02, depth=0.05)
    rig.add("head", box("사격 통제기", 0.06, 0.05, 0.05, bevel=0.012), m["dark"], at=(-0.04, 0.075, 0.15))
    rig.add("head", cylinder("통제기 렌즈", 0.014, 0.014, 0.008, segments=10), m["lamp"], at=(-0.008, 0.075, 0.155), rot=X)
    rig.add("head", cylinder("안테나", 0.006, 0.004, 0.16, segments=8), m["dark"], at=(-0.10, -0.06, 0.20), rot=(0.0, -0.2, 0.0))
    rig.add("head", ellipsoid("안테나 끝", 0.014, 0.014, 0.014, segments=10, rings=6), m["lamp"], at=(-0.116, -0.06, 0.28))
    for sy in (1, -1):
        rig.add("guns", cylinder("포신", 0.022, 0.02, 0.30, segments=14, bevel=0.003), m["rim"], at=(0.17, sy * 0.042, 0.0), rot=X)
        rig.add("guns", cylinder("포신 덮개", 0.032, 0.03, 0.10, segments=14, bevel=0.005), m["dark"], at=(0.06, sy * 0.042, 0.0), rot=X)
        rig.add("guns", box("포구 제퇴기", 0.05, 0.05, 0.036, bevel=0.008), m["dark"], at=(0.335, sy * 0.042, 0.0))
        rig.add("guns", cylinder("포구 금테", 0.025, 0.025, 0.012, segments=14), m["accent"], at=(0.30, sy * 0.042, 0.0), rot=X)
    rig.add("guns", box("포 방패", 0.05, 0.14, 0.07, bevel=0.014), m["plate"], at=(0.0, 0.0, 0.0))
    for leg in legs:
        mech_leg(rig, leg, m, k, heavy=1.18, claws=3)

    def extra(pose: Pose, anim: str, t: float, r: float) -> None:
        if anim == "walk":
            for side, sy in SIDES:
                pose.rot[f"shield_{side}"] = (lag(t, 0.03, 0.12 + 0.25 * (sy > 0)), lag(t, 0.03, 0.05, 2), 0.0)
            pose.rot["guns"] = (0.0, -0.05 + lag(t, 0.035, 0.1, 2), 0.0)
        elif anim == "hit":
            for side, sy in SIDES:
                pose.move[f"shield_{side}"] = (-0.03 * r, 0.0, 0.0)
                pose.rot[f"shield_{side}"] = (sy * 0.06 * r, -0.2 * r, -sy * 0.06 * r)
            pose.move["guns"] = (-0.045 * max(0.0, r), 0.0, 0.0)
            pose.rot["guns"] = (0.0, -0.05 - 0.2 * r, 0.0)
        else:
            for side, sy in SIDES:
                pose.rot[f"shield_{side}"] = (-sy * 0.18 * r, 0.30 * r, sy * 0.1 * r)
                pose.move[f"shield_{side}"] = (0.02 * r, 0.0, -0.06 * r)
            pose.rot["guns"] = (0.0, 0.35 * r, 0.12 * r)

    body.extra, body.rig = extra, rig
    return rig, body



# ---------------------------------------------------------------- 대장 공용

def turbofan(rig: Rig, joint: str, m: dict, r: float, blades: int) -> None:
    """앞(+X)을 보는 터보팬: X축으로 도는 날(관절 X 회전)과 흡입구 테·허브."""
    rig.add(joint, torus("흡입구 테", r, 0.014 + r * 0.08, segments=32, ring=10), m["accent"], rot=X)
    for i in range(blades):
        a_ = 2 * math.pi * i / blades
        rig.add(joint, box("팬 날", 0.006, r * 0.9, 0.034, bevel=0.002), m["piston"],
                at=(0.0, math.cos(a_) * r * 0.47, math.sin(a_) * r * 0.47), rot=(a_, 0.35, 0.0))
    rig.add(joint, cylinder("팬 허브", r * 0.26, r * 0.12, 0.05, segments=14, bevel=0.004), m["dark"], at=(0.012, 0.0, 0.0), rot=X)


def escort_drone(rig: Rig, joint: str, m: dict, s: float = 1.0) -> None:
    """호위 드론(기함 위를 떠다닌다): 작은 동체 + 눈 + 좌우 보호 테 프로펠러 + 아래 불빛."""
    rig.add(joint, box("드론 동체", 0.09 * s, 0.065 * s, 0.036 * s, bevel=0.013 * s, segments=2, taper=0.15), m["hi"])
    rig.add(joint, box("드론 띠", 0.092 * s, 0.067 * s, 0.01, bevel=0.003), m["accent"], at=(0.0, 0.0, -0.008 * s))
    rig.add(joint, box("드론 눈", 0.008, 0.04 * s, 0.012 * s, bevel=0.003), m["glow"], at=(0.046 * s, 0.0, 0.002))
    rig.add(joint, box("드론 아래 불빛", 0.02 * s, 0.02 * s, 0.008, bevel=0.003), m["lamp"], at=(0.0, 0.0, -0.022 * s))
    for sy in (1, -1):
        rig.add(joint, box("드론 팔", 0.016 * s, 0.05 * s, 0.012 * s, bevel=0.004), m["dark"], at=(0.0, sy * 0.045 * s, 0.006 * s))
        rig.add(joint, torus("드론 테", 0.032 * s, 0.006 * s, segments=24, ring=8), m["dark"], at=(0.0, sy * 0.072 * s, 0.01 * s))
        rig.add(joint, cylinder("드론 날", 0.028 * s, 0.028 * s, 0.003, segments=20), m["piston"], at=(0.0, sy * 0.072 * s, 0.012 * s))


def tri_legs(upper: float, lower: float, ankle: float) -> list[LegSpec]:
    """세 다리: 앞 둘(바깥·위로 무릎) + 뒤 하나. 0 · 1/3 · 2/3 위상이라 늘 두 발 이상이 땅에 있다."""
    return [
        LegSpec(name="FL", hip=(0.10, 0.15, -0.03), foot=(0.27, 0.31), upper=upper, lower=lower, pole=(0.4, 0.8, 1.0), phase=0.0, ankle=ankle),
        LegSpec(name="FR", hip=(0.10, -0.15, -0.03), foot=(0.27, -0.31), upper=upper, lower=lower, pole=(0.4, -0.8, 1.0), phase=1 / 3, ankle=ankle),
        LegSpec(name="BB", hip=(-0.18, 0.0, -0.03), foot=(-0.40, 0.0), upper=upper, lower=lower, pole=(-0.9, 0.0, 1.0), phase=2 / 3, ankle=ankle),
    ]


def placed(rot, local) -> tuple[float, float, float]:
    """rot(오일러 X→Y→Z)로 돌린 판 위 local 점의 관절 좌표."""
    return tuple(Matrix.Rotation(rot[2], 3, "Z") @ Matrix.Rotation(rot[1], 3, "Y") @ Matrix.Rotation(rot[0], 3, "X") @ Vector(local))


# ---------------------------------------------------------------- 대장 T1: 3족 결정 포행기

def boss_t1(tier: str = "t1"):
    """3족 결정 포행기: 육각 장갑 노심 위로 솟은 청록 결정 무리(동력원) + 앞으로 뻗은 결정 포신(회전 집속 고리 셋) +
    위·바깥으로 무릎이 솟는 긴 세 다리로 기어간다. 쓰러지면 노심 불빛과 눈이 꺼진다."""
    m = palette(tier)
    k = m["k"]
    m["crystal"] = toon_material("결정", (70, 212, 196), "plate")
    m["crystal2"] = toon_material("밝은 결정", (156, 244, 230), "plate")
    legs = tri_legs(0.26, 0.31, 0.03)
    body = HeavyBody(height=0.32, legs=legs, stride=0.42, duty=0.72, lift=0.09, bob=0.03, sway=0.045, pitch=0.035,
                     toe_lift=0.0, hit_k=1.7, fall_side=1, fall_roll=0.30, fall_pitch=0.10, fall_spread=0.30,
                     foot_yaw={"FL": 0.7, "FR": -0.7, "BB": math.pi}, eye_hide=(-0.03, 0.0, 0.0))
    rig = Rig()
    legged.build_skeleton(rig, body, head_offset=(0.17, 0.0, 0.055))
    rig.joint("crystal", "body", (-0.025, 0.0, 0.16))
    rig.joint("core", "crystal", (0.0, 0.0, 0.0))
    for i, x in enumerate((0.11, 0.20, 0.29)):
        rig.joint(f"ring{i + 1}", "head", (x, 0.0, 0.0))
    rig.joint("eye", "body", (0.195, 0.0, -0.025))

    hexrot = (0.0, 0.0, math.pi / 6)
    rig.add("body", cylinder("육각 노심", 0.19, 0.16, 0.17, segments=6, bevel=0.012), m["plate"], at=(0.0, 0.0, 0.03), rot=hexrot, scale=(1.12, 1.0, 1.0))
    rig.add("body", cylinder("노심 아래", 0.15, 0.19, 0.06, segments=6, bevel=0.01), m["dark"], at=(0.0, 0.0, -0.065), rot=hexrot, scale=(1.12, 1.0, 1.0))
    rig.add("body", cylinder("노심 윗테", 0.172, 0.172, 0.022, segments=6, bevel=0.005), m["accent"], at=(0.0, 0.0, 0.118), rot=hexrot, scale=(1.12, 1.0, 1.0))
    rig.add("body", cylinder("노심 허리띠", 0.195, 0.195, 0.024, segments=6, bevel=0.005), m["rim"], at=(0.0, 0.0, -0.035), rot=hexrot, scale=(1.12, 1.0, 1.0))
    for phi in (math.pi / 3, 2 * math.pi / 3, math.pi, 4 * math.pi / 3, 5 * math.pi / 3):
        rig.add("body", box("면 장갑", 0.03, 0.13, 0.11, bevel=0.012, taper=0.12), m["hi"],
                at=(math.cos(phi) * 0.168 * 1.12, math.sin(phi) * 0.168, 0.03), rot=(0.0, -0.1, phi))
        rig.add("body", box("면 장갑 줄", 0.034, 0.10, 0.014, bevel=0.004), m["rim"],
                at=(math.cos(phi) * 0.172 * 1.12, math.sin(phi) * 0.172, 0.055), rot=(0.0, -0.1, phi))
    for sy in (1, -1):
        rig.add("body", box("어깨 덮개", 0.13, 0.09, 0.07, bevel=0.02, taper=0.3), m["plate"], at=(0.07, sy * 0.155, 0.08), rot=(sy * 0.4, 0.0, sy * 0.3))
        rig.add("body", box("어깨 불빛", 0.07, 0.012, 0.02, bevel=0.004), m["lamp"], at=(0.10, sy * 0.198, 0.085), rot=(sy * 0.4, 0.0, sy * 0.3))
        rig.add("body", capsule("동력 케이블", 0.014, 0.16), m["rim"], at=(-0.08, sy * 0.09, 0.16), rot=(sy * 0.5, -0.9, 0.0))
    rig.add("body", box("뒤 장갑", 0.10, 0.10, 0.09, bevel=0.02, taper=0.3), m["plate"], at=(-0.19, 0.0, 0.06))
    for i in range(4):
        rig.add("body", box("방열판", 0.06, 0.012, 0.09, bevel=0.003), m["rim"], at=(-0.23, (i - 1.5) * 0.03, 0.04))
    # 결정 받침(노심 위): 육각 받침 + 발광 고리
    rig.add("body", cylinder("결정 받침", 0.11, 0.135, 0.05, segments=6, bevel=0.008), m["dark"], at=(-0.025, 0.0, 0.145), rot=hexrot)
    rig.add("core", torus("노심 고리", 0.10, 0.013, segments=36, ring=10), m["glow"], at=(0.0, 0.0, 0.012))
    rig.add("core", ellipsoid("노심 빛", 0.07, 0.07, 0.06, segments=20, rings=12), m["glow"], at=(0.0, 0.0, 0.02))

    # 결정 무리(정체성 과장): 큰 기둥 하나 + 바깥으로 기운 작은 결정들
    rig.add("crystal", crystal("결정 기둥", 0.068, 0.30, 0.11), m["crystal"], at=(0.0, 0.0, 0.0), rot=(0.0, -0.10, 0.25))
    for deg, tilt, r_, ln, tp, mat in ((35, 0.48, 0.044, 0.21, 0.07, "crystal2"), (125, 0.55, 0.040, 0.17, 0.06, "crystal"),
                                       (200, 0.42, 0.048, 0.23, 0.08, "crystal2"), (285, 0.52, 0.038, 0.16, 0.06, "crystal"),
                                       (330, 0.36, 0.030, 0.12, 0.05, "crystal2"), (85, 0.30, 0.028, 0.11, 0.04, "crystal"),
                                       (245, 0.75, 0.026, 0.10, 0.04, "crystal2")):
        a_ = math.radians(deg)
        rig.add("crystal", crystal("곁 결정", r_, ln, tp), m[mat], at=(math.cos(a_) * 0.05, math.sin(a_) * 0.05, -0.01), rot=(0.0, tilt, a_))

    # 결정 포신(머리 관절 = 안정된 포가): 받침 + 결정 창 + 레일 + 집속 고리 셋(관절마다 X축으로 돈다)
    rig.add("head", box("포가", 0.13, 0.11, 0.08, bevel=0.022, taper=0.15), m["dark"], at=(0.0, 0.0, 0.0))
    for sy in (1, -1):
        rig.add("head", box("포가 죔쇠", 0.08, 0.02, 0.06, bevel=0.008), m["accent"], at=(0.02, sy * 0.06, 0.0))
        rig.add("head", box("포신 레일", 0.30, 0.014, 0.014, bevel=0.004), m["rim"], at=(0.17, sy * 0.05, 0.0))
    rig.add("head", crystal("결정 포신", 0.042, 0.33, 0.10), m["crystal2"], at=(0.03, 0.0, 0.0), rot=(0.0, math.pi / 2, 0.0))
    rig.add("head", ellipsoid("포신 노심", 0.05, 0.03, 0.03, segments=14, rings=8), m["glow"], at=(0.07, 0.0, 0.0))
    for i in range(3):
        j = f"ring{i + 1}"
        rr = 0.072 - 0.008 * i
        rig.add(j, torus("집속 고리", rr, 0.013, segments=32, ring=10), m["hi"], rot=X)
        for n in range(3):
            a_ = 2 * math.pi * n / 3
            rig.add(j, box("고리 마디", 0.024, 0.02, 0.02, bevel=0.005), m["lamp"] if n == 0 else m["rim"],
                    at=(0.0, math.cos(a_) * rr, math.sin(a_) * rr), rot=(a_, 0.0, 0.0))

    # 눈: 노심 앞면의 렌즈 셋(테는 몸, 발광은 눈 관절)
    for yy, zz, rr in ((-0.05, -0.005, 0.022), (0.05, -0.005, 0.022), (0.0, -0.05, 0.026)):
        rig.add("body", cylinder("렌즈 테", rr + 0.008, rr + 0.008, 0.03, segments=16, bevel=0.004), m["rim"], at=(0.18, yy, zz + 0.025 - 0.025), rot=X)
        rig.add("eye", cylinder("렌즈", rr, rr, 0.01, segments=16), m["glow"], at=(0.0, yy, zz), rot=X)
    rig.add("eye", ellipsoid("렌즈 반사", 0.004, 0.008, 0.006, segments=8, rings=5), m["shine"], at=(0.006, 0.058, 0.004))
    for leg in legs:
        insect_leg(rig, leg, m, k, heavy=1.3, knee="crystal")

    def extra(pose: Pose, anim: str, t: float, r: float) -> None:
        if anim == "walk":
            pose.rot["crystal"] = (lag(t, 0.05, 0.15), lag(t, 0.04, 0.1, 3), 0.0)
            pose.move["core"] = (0.0, 0.0, 0.004 * math.sin(2 * math.pi * 3 * t))
        elif anim == "hit":
            pose.rot["crystal"] = (0.12 * r, -0.16 * r, 0.10 * r)
            pose.move["head"] = (-0.04 * r, 0.0, 0.01 * r)
        else:
            pose.rot["crystal"] = (0.25 * r, 0.12 * r, 0.0)
            pose.rot["head"] = (0.1 * r, 0.32 * r, 0.12 * r)
            if t >= 0.55 and not (0.65 <= t < 0.75):
                pose.move["core"] = (0.0, 0.0, -0.075)
        for i in range(3):
            spin(pose, f"ring{i + 1}", (-1) ** i * spin_angle(anim, t, 2 * math.pi / 3, i + 1), "x")

    body.extra, body.rig = extra, rig
    return rig, body


# ---------------------------------------------------------------- 대장 T2: 고속 스텔스 파괴자

def boss_t2(tier: str = "t2"):
    """고속 스텔스 파괴자: 각진 스텔스 동체·뾰족한 기수 + 크게 젖힌 삼각 날개(주황 앞전·미사일) + 바깥으로 기운 쌍 꼬리날개 +
    뒤 쌍 엔진 불꽃, 무릎이 뒤로 꺾이는 짐승형 네 다리로 길게 성큼성큼 달린다(대각 짝 보행)."""
    m = palette(tier)
    k = m["k"]
    legs = quad_legs(hip=(0.20, 0.11, -0.03), foot=(0.24, 0.17), upper=0.22, lower=0.25, ankle=0.035, out=0.3, up=0.25,
                     knees="back", gait="trot")
    body = HeavyBody(height=0.37, legs=legs, stride=0.60, duty=0.6, lift=0.09, bob=0.02, sway=0.02, pitch=0.03, lean=0.05,
                     toe_lift=0.4, surge=0.006, hit_k=1.7, fall_side=1, fall_roll=0.32, fall_pitch=0.10, fall_spread=0.35,
                     eye_hide=(0.0, 0.0, -0.024))
    rig = Rig()
    legged.build_skeleton(rig, body, head_offset=(0.17, 0.0, 0.085))
    for side, sy in SIDES:
        rig.joint(f"wing_{side}", "body", (-0.02, sy * 0.10, 0.045))
        rig.joint(f"fin_{side}", "body", (-0.27, sy * 0.06, 0.075))
    rig.joint("plume", "body", (-0.47, 0.0, 0.035))

    hull = [(0.40, 0.0), (0.24, 0.075), (0.02, 0.125), (-0.34, 0.12), (-0.42, 0.07), (-0.42, -0.07), (-0.34, -0.12), (0.02, -0.125), (0.24, -0.075)]
    rig.add("body", prism("동체", [(x, y * k) for x, y in hull], 0.085, plane="xy", bevel=0.014), m["plate"], at=(0.0, 0.0, 0.035))
    rig.add("body", prism("등줄기", [(0.28, 0.0), (0.10, 0.055), (-0.30, 0.065), (-0.36, 0.04), (-0.36, -0.04), (-0.30, -0.065), (0.10, -0.055)],
                          0.05, plane="xy", bevel=0.014), m["hi"], at=(0.0, 0.0, 0.08))
    rig.add("body", prism("배", [(0.30, 0.0), (0.10, 0.09), (-0.32, 0.09), (-0.32, -0.09), (0.10, -0.09)], 0.04, plane="xy", bevel=0.012), m["dark"], at=(0.0, 0.0, -0.02))
    rig.add("body", prism("기수", [(0.28, -0.02), (0.60, 0.012), (0.28, 0.07)], 0.10, plane="xz", bevel=0.01), m["plate"])
    rig.add("body", prism("기수 아래", [(0.28, -0.035), (0.52, 0.0), (0.28, 0.0)], 0.07, plane="xz", bevel=0.006), m["dark"])
    rig.add("body", box("기수 줄", 0.20, 0.012, 0.012, bevel=0.004), m["accent"], at=(0.42, 0.0, 0.043), rot=(0.0, -0.09, 0.0))
    rig.add("body", box("기수 센서", 0.05, 0.04, 0.012, bevel=0.004), m["lamp"], at=(0.46, 0.0, -0.012), rot=(0.0, 0.1, 0.0))
    for sy in (1, -1):
        rig.add("body", box("흡입구", 0.14, 0.035, 0.055, bevel=0.01, taper=0.2), m["dark"], at=(0.07, sy * 0.115 * k, 0.03), rot=(0.0, 0.0, sy * 0.12))
        rig.add("body", box("흡입구 입술", 0.016, 0.04, 0.06, bevel=0.004), m["accent"], at=(0.145, sy * 0.108 * k, 0.03), rot=(0.0, 0.0, sy * 0.12))
        rig.add("body", cylinder("엔진 노즐", 0.042, 0.034, 0.07, segments=16, bevel=0.006), m["rim"], at=(-0.44, sy * 0.05, 0.035), rot=(0.0, -math.pi / 2, 0.0))
        rig.add("body", cylinder("노즐 불빛", 0.028, 0.028, 0.006, segments=16), m["glow"], at=(-0.476, sy * 0.05, 0.035), rot=X)
        rig.add("plume", cylinder("엔진 불꽃", 0.026, 0.004, 0.11, segments=12), m["glow"], at=(-0.055, sy * 0.05, 0.0), rot=(0.0, -math.pi / 2, 0.0))
        rig.add("body", box("다리 받침", 0.10, 0.07, 0.05, bevel=0.014), m["dark"], at=(0.20, sy * 0.10, -0.04))
        rig.add("body", box("다리 받침", 0.10, 0.07, 0.05, bevel=0.014), m["dark"], at=(-0.20, sy * 0.10, -0.04))
        rig.add("body", box("항법등", 0.02, 0.02, 0.01, bevel=0.004), m["lamp"], at=(-0.30, sy * 0.12 * k, 0.07))
        rig.add("body", box("동체 금", 0.30, 0.006, 0.006, bevel=0.002), m["rim"], at=(-0.10, sy * 0.06, 0.106))

    # 캐노피(머리): 어두운 유리 + 발광 띠(눈 관절, 쓰러지면 유리 속으로 내려가 꺼진다) + 틀
    rig.add("head", ellipsoid("캐노피", 0.125, 0.052, 0.036, segments=24, rings=12), m["rim"])
    rig.joint("eye", "head", (0.0, 0.0, 0.0))
    rig.add("eye", ellipsoid("캐노피 불빛", 0.095, 0.036, 0.03, segments=20, rings=10), m["glow"], at=(0.0, 0.0, 0.012))
    rig.add("head", box("캐노피 틀", 0.012, 0.11, 0.05, bevel=0.003), m["accent"], at=(0.02, 0.0, 0.01))
    rig.add("eye", ellipsoid("캐노피 반사", 0.03, 0.012, 0.006, segments=10, rings=6), m["shine"], at=(0.03, 0.018, 0.04))

    # 삼각 날개(정체성 과장): 큰 날개판 + 어두운 안판 + 주황 앞전 + 날개끝 등 + 미사일
    wing = [(0.16, 0.0), (-0.20, 0.36), (-0.29, 0.36), (-0.30, 0.0)]
    inner = [(0.06, 0.03), (-0.17, 0.27), (-0.24, 0.27), (-0.25, 0.03)]
    for side, sy in SIDES:
        w = f"wing_{side}"
        rig.add(w, prism("날개", [(x, sy * y) for x, y in wing], 0.024, plane="xy", bevel=0.007), m["plate"])
        rig.add(w, prism("날개 안판", [(x, sy * y) for x, y in inner], 0.027, plane="xy", bevel=0.004), m["dark"])
        rig.add(w, prism("앞전", [(x, sy * y) for x, y in ((0.17, 0.0), (-0.20, 0.37), (-0.215, 0.345), (0.13, 0.0))], 0.03,
                         plane="xy", bevel=0.006), m["accent"])
        rig.add(w, box("날개끝", 0.09, 0.022, 0.03, bevel=0.007), m["rim"], at=(-0.245, sy * 0.36, 0.0))
        rig.add(w, box("날개끝 등", 0.03, 0.012, 0.014, bevel=0.004), m["lamp"], at=(-0.21, sy * 0.372, 0.0))
        rig.add(w, box("미사일 걸이", 0.10, 0.016, 0.03, bevel=0.005), m["dark"], at=(-0.10, sy * 0.17, -0.025))
        rig.add(w, cylinder("미사일", 0.017, 0.017, 0.17, segments=12, bevel=0.003), m["hi"], at=(-0.10, sy * 0.17, -0.052), rot=X)
        rig.add(w, cylinder("미사일 머리", 0.017, 0.002, 0.04, segments=12), m["accent"], at=(0.005, sy * 0.17, -0.052), rot=(0.0, math.pi / 2, 0.0))
        for fz in (1, -1):
            rig.add(w, box("미사일 날개", 0.03, 0.004, 0.024, bevel=0.001), m["dark"], at=(-0.175, sy * 0.17, -0.052 + fz * 0.016))
        f = f"fin_{side}"
        frot = (-sy * 0.45, 0.0, 0.0)
        rig.add(f, prism("꼬리날개", [(0.0, 0.0), (-0.12, 0.17), (-0.19, 0.17), (-0.16, 0.0)], 0.018, plane="xz", bevel=0.005), m["plate"], rot=frot)
        rig.add(f, prism("꼬리 앞전", [(0.012, 0.0), (-0.115, 0.18), (-0.14, 0.18), (-0.022, 0.0)], 0.024, plane="xz", bevel=0.005),
                m["accent"], rot=frot)
    for leg in legs:
        mech_leg(rig, leg, m, k, heavy=0.95, claws=3, toe_len=0.095)

    def extra(pose: Pose, anim: str, t: float, r: float) -> None:
        pose.rot["head"] = (0.0, 0.0, 0.0)
        if anim == "walk":
            flex = 0.04 * math.sin(2 * math.pi * 2 * (t - 0.08))
            for side, sy in SIDES:
                pose.rot[f"wing_{side}"] = (sy * flex, 0.0, 0.0)
                pose.rot[f"fin_{side}"] = (0.0, lag(t, 0.03, 0.1, 2), 0.0)
            pose.move["plume"] = (0.012 * math.sin(2 * math.pi * 3 * t), 0.0, 0.0)
        elif anim == "hit":
            for side, sy in SIDES:
                pose.rot[f"wing_{side}"] = (sy * 0.30 * r, -0.05 * r, 0.0)
                pose.rot[f"fin_{side}"] = (0.0, -0.2 * r, 0.0)
            pose.move["plume"] = (0.04 * r, 0.0, 0.0)
        else:
            for side, sy in SIDES:
                pose.rot[f"wing_{side}"] = (sy * (0.25 * smoothstep(r * 2) - 0.32 * smoothstep((t - 0.5) / 0.3)), 0.0, 0.0)
            if t >= 0.55:
                pose.move["plume"] = (0.09, 0.0, 0.0)  # 불꽃이 노즐 안으로 꺼진다

    body.extra, body.rig = extra, rig
    return rig, body


# ---------------------------------------------------------------- 대장 T3: 항공 드론 기함

def boss_t3(tier: str = "t3"):
    """항공 드론 기함: 비행갑판(착륙 표시)을 얹은 긴 선체 + 갑판 가운데 열린 발진 격납고(붉은 불빛·승강대 위 드론) +
    좌현 함교 탑(레이더 회전) + 뒤 쌍 터보팬 + 위를 맴도는 호위 드론 둘, 착륙 다리 넷으로 걷는다."""
    m = palette(tier)
    k = m["k"]
    legs = quad_legs(hip=(0.20, 0.15, -0.05), foot=(0.23, 0.22), upper=0.22, lower=0.25, ankle=0.045, out=0.55)
    body = HeavyBody(height=0.42, legs=legs, stride=0.32, duty=0.76, lift=0.07, bob=0.03, sway=0.035, pitch=0.035,
                     surge=0.012, hit_k=1.6, fall_side=-1, fall_roll=0.26, fall_pitch=0.10, eye_hide=(-0.03, 0.0, 0.0))
    rig = Rig()
    legged.build_skeleton(rig, body, head_offset=(-0.08, 0.085, 0.125))
    rig.joint("radar", "head", (-0.01, 0.0, 0.215))
    for side, sy in SIDES:
        rig.joint(f"fan_{side}", "body", (-0.235, sy * 0.20, 0.035))
    rig.joint("drone_1", "body", (0.18, -0.07, 0.27))
    rig.joint("drone_2", "body", (-0.22, -0.05, 0.31))
    rig.joint("lift", "body", (0.0, -0.035, 0.10))

    rig.add("body", box("선체", 0.80 * k, 0.32 * k, 0.15, bevel=0.03, segments=3, taper=0.10), m["plate"], at=(0.0, 0.0, 0.035))
    rig.add("body", box("용골", 0.68 * k, 0.24 * k, 0.06, bevel=0.02), m["dark"], at=(0.0, 0.0, -0.06))
    rig.add("body", prism("함수", [(0.38, -0.045), (0.53, 0.0), (0.49, 0.08), (0.38, 0.112)], 0.28 * k, plane="xz", bevel=0.012), m["hi"])
    rig.add("body", box("함미", 0.08, 0.28 * k, 0.12, bevel=0.02), m["dark"], at=(-0.42 * k, 0.0, 0.03))
    # 비행갑판: 어두운 판 + 가장자리 선 + 가운데 점선 + 착륙 원 + 갑판등
    m["deck"] = toon_material("비행갑판", (88, 96, 112), "matte")
    rig.add("body", box("비행갑판", 0.76 * k, 0.27 * k, 0.018, bevel=0.006), m["deck"], at=(0.0, 0.0, 0.118))
    for sy in (1, -1):
        rig.add("body", box("갑판 선", 0.72 * k, 0.012, 0.02, bevel=0.004), m["hi"], at=(0.0, sy * 0.125 * k, 0.12))
        rig.add("body", box("갑판등", 0.016, 0.016, 0.012, bevel=0.004), m["lamp"], at=(0.36 * k, sy * 0.11 * k, 0.13))
        rig.add("body", box("갑판등", 0.016, 0.016, 0.012, bevel=0.004), m["lamp"], at=(-0.36 * k, sy * 0.11 * k, 0.13))
    for i in range(4):
        rig.add("body", box("갑판 점선", 0.05, 0.012, 0.02, bevel=0.004), m["accent"], at=((0.36 - i * 0.075) * k, -0.035, 0.12))
    rig.add("body", torus("착륙 원", 0.055, 0.006, segments=28, ring=6), m["hi"], at=(-0.30 * k, -0.035, 0.128))
    # 발진 격납고(정체성 과장): 갑판 가운데 뚫린 구멍 + 붉은 속불빛 + 양쪽으로 열린 문 + 승강대 위 드론
    rig.add("body", box("격납고 테", 0.25, 0.17, 0.03, bevel=0.008), m["accent"], at=(0.0, -0.035, 0.117))
    rig.add("body", box("격납고 속", 0.22, 0.14, 0.03, bevel=0.004), m["rim"], at=(0.0, -0.035, 0.12))
    rig.add("body", box("격납고 불빛", 0.20, 0.12, 0.006), m["lamp"], at=(0.0, -0.035, 0.106))
    for sy in (1, -1):
        rig.add("body", box("격납고 문", 0.22, 0.075, 0.014, bevel=0.005), m["hi"], at=(0.0, -0.035 + sy * 0.105, 0.15), rot=(sy * 1.05, 0.0, 0.0))
        rig.add("body", box("문 경첩", 0.22, 0.018, 0.018, bevel=0.005), m["dark"], at=(0.0, -0.035 + sy * 0.078, 0.128))
    rig.add("lift", box("승강대", 0.14, 0.10, 0.012, bevel=0.004), m["dark"], at=(0.0, 0.0, 0.0))
    for sx_ in (1, -1):
        rig.add("lift", cylinder("승강 기둥", 0.008, 0.008, 0.06, segments=8), m["piston"], at=(sx_ * 0.05, 0.0, -0.03))
    escort_drone(rig, "lift", m, 0.9)
    # 옆 격납고(붉은 불빛 창) + 선체 띠·리벳·현창·번호판
    for sy in (1, -1):
        rig.add("body", box("옆 격납고 테", 0.30, 0.014, 0.075, bevel=0.008), m["rim"], at=(0.02, sy * 0.163 * k, 0.04))
        rig.add("body", box("옆 격납고 불빛", 0.26, 0.012, 0.045), m["lamp"], at=(0.02, sy * 0.166 * k, 0.04))
        rig.add("body", box("옆 격납고 윗테", 0.31, 0.02, 0.014, bevel=0.004), m["accent"], at=(0.02, sy * 0.166 * k, 0.082))
        rig.add("body", box("선체 띠", 0.76 * k, 0.012, 0.016, bevel=0.004), m["hi"], at=(0.0, sy * 0.163 * k, -0.01))
        rivets(rig, "body", m["rim"], (-0.36 * k, sy * 0.166 * k, 0.09), (-0.16 * k, sy * 0.166 * k, 0.09), 4, axis=Y)
        rivets(rig, "body", m["rim"], (0.20 * k, sy * 0.166 * k, 0.09), (0.36 * k, sy * 0.166 * k, 0.09), 3, axis=Y)
        rig.add("body", cylinder("근접 방어포", 0.026, 0.03, 0.03, segments=14, bevel=0.005), m["hi"], at=(0.30 * k, sy * 0.10 * k, 0.142))
        rig.add("body", cylinder("방어포 총열", 0.006, 0.006, 0.07, segments=8), m["rim"], at=(0.34 * k, sy * 0.10 * k, 0.15), rot=(0.0, math.pi / 2 - 0.2, 0.0))
    # 쌍 터보팬: 엔진 통 + 기둥 + 배기 불빛 (앞 팬은 관절에서 돈다)
    for side, sy in SIDES:
        y = sy * 0.20
        rig.add("body", cylinder("엔진 통", 0.075, 0.068, 0.20, segments=22, bevel=0.012), m["plate"], at=(-0.335, y, 0.035), rot=X)
        rig.add("body", cylinder("엔진 띠", 0.079, 0.079, 0.02, segments=22), m["accent"], at=(-0.36, y, 0.035), rot=X)
        rig.add("body", cylinder("배기구", 0.058, 0.046, 0.05, segments=18, bevel=0.005), m["rim"], at=(-0.455, y, 0.035), rot=X)
        rig.add("body", cylinder("배기 불빛", 0.04, 0.04, 0.006, segments=16), m["glow"], at=(-0.481, y, 0.035), rot=X)
        rig.add("body", box("엔진 기둥", 0.12, 0.08, 0.035, bevel=0.01), m["dark"], at=(-0.33, sy * 0.15, 0.05))
        turbofan(rig, f"fan_{side}", m, 0.062, 5)

    # 함교 탑(머리): 기울어진 탑 + 함교 창(눈) + 지붕 + 돛대·레이더(회전)·안테나
    rig.add("head", box("함교 탑", 0.15, 0.10, 0.15, bevel=0.022, segments=3, taper=0.2), m["plate"], at=(0.0, 0.0, 0.075))
    rig.add("head", box("함교 지붕", 0.13, 0.11, 0.022, bevel=0.007, taper=0.1), m["hi"], at=(0.005, 0.0, 0.158))
    rig.add("head", box("함교 띠", 0.155, 0.105, 0.016, bevel=0.004), m["accent"], at=(0.0, 0.0, 0.02))
    visor(rig, "head", m, (0.073, 0.0, 0.118), 0.075, 0.022, depth=0.03)
    rig.add("head", cylinder("돛대", 0.009, 0.007, 0.07, segments=8), m["dark"], at=(-0.01, 0.0, 0.19))
    rig.add("head", cylinder("안테나", 0.005, 0.004, 0.12, segments=8), m["dark"], at=(-0.05, -0.03, 0.22), rot=(0.0, -0.15, 0.0))
    rig.add("head", ellipsoid("안테나 끝", 0.012, 0.012, 0.012, segments=10, rings=6), m["lamp"], at=(-0.059, -0.03, 0.28))
    rig.add("radar", box("레이더 판", 0.016, 0.11, 0.045, bevel=0.006, taper=0.1), m["hi"], at=(0.012, 0.0, 0.0), rot=(0.0, -0.25, 0.0))
    rig.add("radar", box("레이더 팔", 0.03, 0.012, 0.012, bevel=0.003), m["dark"], at=(0.0, 0.0, -0.008))
    rig.add("radar", box("레이더 등", 0.008, 0.10, 0.008, bevel=0.002), m["lamp"], at=(0.022, 0.0, 0.0), rot=(0.0, -0.25, 0.0))

    # 호위 드론 둘
    escort_drone(rig, "drone_1", m, 1.05)
    escort_drone(rig, "drone_2", m, 0.95)
    for leg in legs:
        mech_leg(rig, leg, m, k, heavy=1.12, claws=4, toe_len=0.05)

    def extra(pose: Pose, anim: str, t: float, r: float) -> None:
        if anim == "walk":
            pose.move["drone_1"] = (0.015 * math.sin(2 * math.pi * t), 0.0, 0.02 * math.sin(2 * math.pi * t + 0.5))
            pose.move["drone_2"] = (0.0, 0.012 * math.sin(2 * math.pi * t + 2.0), 0.022 * math.sin(2 * math.pi * t + 2.6))
            pose.rot["drone_1"] = (0.08 * math.sin(2 * math.pi * t), 0.10, 0.0)
            pose.rot["drone_2"] = (0.08 * math.sin(2 * math.pi * t + 2.0), 0.10, 0.15 * math.sin(2 * math.pi * t))
            pose.move["lift"] = (0.0, 0.0, 0.012 * (1 - math.cos(2 * math.pi * t)) / 2)
        elif anim == "hit":
            pose.move["drone_1"] = (-0.06 * r, -0.02 * r, 0.05 * r)
            pose.move["drone_2"] = (-0.05 * r, 0.02 * r, 0.06 * r)
            pose.rot["drone_1"] = (0.4 * r, -0.3 * r, 0.0)
            pose.rot["drone_2"] = (-0.4 * r, -0.3 * r, 0.0)
        else:
            # 추락: 드론 둘이 비틀거리며 갑판(또는 그 옆 땅)으로 떨어져 멈춘다.
            d = smoothstep(t / 0.7)
            pose.move["drone_1"] = (0.04 * d, -0.10 * d, -0.30 * d)
            pose.move["drone_2"] = (-0.06 * d, 0.0, -0.17 * d)
            pose.rot["drone_1"] = (1.2 * d, 0.3 * d, 0.0)
            pose.rot["drone_2"] = (-0.6 * d, 0.2 * d, 0.4 * d)
            pose.rot["head"] = (-0.12 * r, 0.18 * r, 0.0)
        pose.rot["radar"] = (0.0, 0.0, 2 * math.pi * t if anim == "walk" else spin_angle(anim, t, 2 * math.pi, 1) if anim == "fall" else 0.3 * t)
        for side, sy in SIDES:
            spin(pose, f"fan_{side}", sy * spin_angle(anim, t, 2 * math.pi / 5, 2), "x")

    body.extra, body.rig = extra, rig
    return rig, body


# ---------------------------------------------------------------- 대장 T4: 다족 공성 거대기체

def boss_t4(tier: str = "t4"):
    """다족 공성 거대기체: 넓은 장갑 차체 위로 솟은 금테 V자 방패 볏 + 앞 2연장 공성포 포탑 + 굴뚝 셋 +
    여섯 개의 굵은 다리가 뒤에서 앞으로 물결치듯 디딘다. 가장 크고 가장 무겁게 흔들린다."""
    m = palette(tier)
    k = m["k"]
    legs = hexa_legs(hips=[(0.22, 0.17, -0.04), (0.0, 0.20, -0.04), (-0.22, 0.17, -0.04)],
                     feet=[(0.27, 0.26), (0.02, 0.31), (-0.26, 0.26)], upper=0.22, lower=0.26, ankle=0.045, splay=0.25, gait="wave")
    body = HeavyBody(height=0.36, legs=legs, stride=0.30, duty=0.72, lift=0.07, bob=0.03, sway=0.03, pitch=0.03,
                     surge=0.012, hit_k=1.9, fall_side=1, fall_roll=0.22, fall_pitch=0.10, fall_spread=0.22,
                     foot_yaw={"L1": 0.5, "R1": -0.5, "L3": -0.5, "R3": 0.5}, eye_hide=(-0.03, 0.0, 0.0))
    rig = Rig()
    legged.build_skeleton(rig, body, head_offset=(0.40, 0.0, 0.01))
    rig.joint("crest", "body", (-0.10, 0.0, 0.16))
    rig.joint("turret", "body", (0.17, 0.0, 0.17))
    rig.joint("guns", "turret", (0.10, 0.0, 0.035))

    rig.add("body", box("차체", 0.64 * k, 0.42 * k, 0.20, bevel=0.035, segments=3, taper=0.14), m["plate"], at=(0.0, 0.0, 0.04))
    rig.add("body", box("배판", 0.54 * k, 0.32 * k, 0.06, bevel=0.02), m["dark"], at=(0.0, 0.0, -0.07))
    rig.add("body", box("윗판", 0.50 * k, 0.32 * k, 0.03, bevel=0.012, taper=0.1), m["hi"], at=(-0.02, 0.0, 0.148))
    rig.add("body", prism("앞 경사판", [(0.26, -0.06), (0.37, -0.025), (0.37, 0.04), (0.26, 0.14)], 0.36 * k, plane="xz", bevel=0.012), m["hi"])
    hazard(rig, "body", m, (0.372, 0.0, 0.008), 0.30 * k, 0.03, 9)
    for sy in (1, -1):
        rig.add("body", box("옆 치마", 0.60 * k, 0.04, 0.15, bevel=0.014, taper=0.05), m["plate"], at=(0.0, sy * 0.215 * k, 0.02), rot=(sy * 0.18, 0.0, 0.0))
        rig.add("body", box("치마 금테", 0.605 * k, 0.044, 0.022, bevel=0.005), m["accent"], at=(0.0, sy * 0.222 * k, 0.078), rot=(sy * 0.18, 0.0, 0.0))
        rig.add("body", box("치마 아랫테", 0.605 * k, 0.044, 0.016, bevel=0.004), m["rim"], at=(0.0, sy * 0.208 * k, -0.05), rot=(sy * 0.18, 0.0, 0.0))
        rivets(rig, "body", m["rim"], (-0.27 * k, sy * 0.236 * k, 0.02), (0.27 * k, sy * 0.236 * k, 0.02), 7, axis=Y)
        for i in range(4):
            rig.add("body", cylinder("포탄", 0.018, 0.018, 0.07, segments=12, bevel=0.003), m["accent"], at=((-0.20 + i * 0.045) * k, sy * 0.15 * k, 0.185))
            rig.add("body", cylinder("포탄 머리", 0.018, 0.004, 0.03, segments=12), m["rim"], at=((-0.20 + i * 0.045) * k, sy * 0.15 * k, 0.235))
        rig.add("body", box("옆 표시등", 0.07, 0.01, 0.016, bevel=0.003), m["lamp"], at=(0.18, sy * 0.232 * k, 0.11))
    rig.add("body", box("기관실", 0.10, 0.30 * k, 0.14, bevel=0.02), m["dark"], at=(-0.33 * k, 0.0, 0.05))
    for i, yy in enumerate((-0.09, 0.0, 0.09)):
        h_ = 0.17 if i == 1 else 0.14
        rig.add("body", cylinder("굴뚝", 0.028, 0.032, h_, segments=14, bevel=0.005), m["rim"], at=(-0.33 * k, yy * k, 0.13 + h_ / 2), rot=(0.0, -0.12, 0.0))
        rig.add("body", cylinder("굴뚝 금테", 0.035, 0.035, 0.016, segments=14), m["accent"], at=(-0.33 * k - 0.12 * h_, yy * k, 0.12 + h_), rot=(0.0, -0.12, 0.0))
        rig.add("body", cylinder("굴뚝 불씨", 0.022, 0.022, 0.006, segments=12), m["lamp"], at=(-0.33 * k - 0.12 * h_ - 0.004, yy * k, 0.13 + h_), rot=(0.0, -0.12, 0.0))

    # V자 방패 볏(정체성 과장): 바깥으로 기운 두 장 + 금테(윗변·앞변) + 패널 선 + 리벳 + 불빛
    for sy in (1, -1):
        rot = (-sy * 0.5, 0.0, 0.0)
        h_ = 0.38
        base = Vector((0.0, sy * 0.05, 0.0))
        c_ = base + Vector(placed(rot, (0.0, 0.0, h_ / 2)))
        rig.add("crest", box("볏 판", 0.30, 0.05, h_, bevel=0.014, segments=2, taper=0.28), m["plate"], at=tuple(c_), rot=rot)
        top = base + Vector(placed(rot, (0.0, 0.0, h_ - 0.012)))
        rig.add("crest", box("볏 금테", 0.23, 0.062, 0.03, bevel=0.008), m["accent"], at=tuple(top), rot=rot)
        front = base + Vector(placed(rot, (0.13, 0.0, h_ * 0.5)))
        rig.add("crest", box("볏 앞 금테", 0.028, 0.062, h_ * 0.92, bevel=0.007), m["accent"], at=tuple(front), rot=(rot[0], -0.30, 0.0))
        for f in (0.33, 0.62):
            pl = base + Vector(placed(rot, (-0.01, sy * 0.027, h_ * f)))
            rig.add("crest", box("볏 패널선", 0.24 - 0.08 * f, 0.006, 0.01, bevel=0.002), m["rim"], at=tuple(pl), rot=rot)
        for lx, lz in ((-0.07, 0.12), (0.06, 0.12), (-0.04, 0.26)):
            pr = base + Vector(placed(rot, (lx, sy * 0.028, lz)))
            rig.add("crest", cylinder("볏 리벳", 0.011, 0.009, 0.008, segments=8), m["rim"], at=tuple(pr), rot=(rot[0] + sy * math.pi / 2, 0.0, 0.0))
        lamp = base + Vector(placed(rot, (-0.02, sy * 0.028, h_ * 0.80)))
        rig.add("crest", box("볏 불빛", 0.10, 0.006, 0.016, bevel=0.003), m["lamp"], at=tuple(lamp), rot=rot)
    rig.add("crest", box("볏 뿌리", 0.30, 0.16, 0.05, bevel=0.016), m["dark"], at=(0.0, 0.0, 0.0))

    # 공성포 포탑 + 2연장 포
    rig.add("turret", cylinder("포탑 회전대", 0.10, 0.11, 0.04, segments=22, bevel=0.008), m["dark"])
    rig.add("turret", box("포탑", 0.22, 0.22, 0.10, bevel=0.025, segments=3, taper=0.22), m["plate"], at=(0.0, 0.0, 0.06))
    rig.add("turret", box("포탑 덮개", 0.15, 0.17, 0.022, bevel=0.007, taper=0.2), m["hi"], at=(-0.01, 0.0, 0.115))
    rig.add("turret", box("포탑 금테", 0.225, 0.225, 0.016, bevel=0.004), m["accent"], at=(0.0, 0.0, 0.025))
    rig.add("turret", box("사격 통제기", 0.05, 0.05, 0.045, bevel=0.012), m["dark"], at=(-0.04, -0.08, 0.13))
    rig.add("turret", cylinder("통제기 렌즈", 0.013, 0.013, 0.008, segments=10), m["lamp"], at=(-0.012, -0.08, 0.135), rot=X)
    rig.add("guns", box("포 방패", 0.06, 0.16, 0.08, bevel=0.016, taper=0.12), m["hi"])
    for sy in (1, -1):
        rig.add("guns", cylinder("포신", 0.028, 0.025, 0.30, segments=16, bevel=0.003), m["rim"], at=(0.18, sy * 0.05, 0.0), rot=X)
        rig.add("guns", cylinder("포신 덮개", 0.038, 0.035, 0.10, segments=16, bevel=0.006), m["dark"], at=(0.07, sy * 0.05, 0.0), rot=X)
        rig.add("guns", cylinder("포 금테", 0.031, 0.031, 0.014, segments=16), m["accent"], at=(0.24, sy * 0.05, 0.0), rot=X)
        rig.add("guns", box("포구 제퇴기", 0.055, 0.058, 0.045, bevel=0.01), m["dark"], at=(0.355, sy * 0.05, 0.0))

    # 머리(감지 턱): 앞 경사판 앞에 붙은 낮은 상자 + 금빛 시야 + 이마판
    rig.add("head", box("감지 턱", 0.10, 0.17, 0.075, bevel=0.022, segments=3, taper=0.15), m["plate"], at=(0.0, 0.0, 0.0))
    rig.add("head", box("감지 이마", 0.08, 0.18, 0.022, bevel=0.007, taper=0.2), m["accent"], at=(0.0, 0.0, 0.042), rot=(0.0, 0.15, 0.0))
    visor(rig, "head", m, (0.052, 0.0, -0.002), 0.13, 0.024, depth=0.03)
    for leg in legs:
        mech_leg(rig, leg, m, k, heavy=1.15, claws=4, toe_len=0.05)

    def extra(pose: Pose, anim: str, t: float, r: float) -> None:
        if anim == "walk":
            pose.rot["crest"] = (lag(t, 0.025, 0.15), lag(t, 0.02, 0.1, 2), 0.0)
            pose.rot["turret"] = (0.0, 0.0, 0.07 * math.sin(2 * math.pi * t))
            pose.rot["guns"] = (0.0, -0.06 + lag(t, 0.03, 0.05, 2), 0.0)
        elif anim == "hit":
            pose.rot["crest"] = (0.07 * r, -0.10 * r, 0.04 * r)
            pose.rot["turret"] = (0.0, -0.05 * r, 0.08 * r)
            pose.move["guns"] = (-0.05 * max(0.0, r), 0.0, 0.0)
            pose.rot["guns"] = (0.0, -0.06 - 0.16 * r, 0.0)
        else:
            pose.rot["crest"] = (0.18 * r, 0.10 * r, 0.0)
            pose.rot["turret"] = (0.0, 0.0, 0.25 * r)
            pose.rot["guns"] = (0.0, 0.30 * r, 0.0)

    body.extra, body.rig = extra, rig
    return rig, body


# 개체 → (모델 함수, 동작 모듈, 모델 배율). 배율은 크기 시험(구운 크기 몸높이 26~84·너비 20~110 world px) 안에서 가장 크게.
HEAVY_BUILDERS = {
    "machine-armored-t1": (armored_t1, "machine_heavy", 1.30),
    "machine-armored-t2": (armored_t2, "machine_heavy", 1.48),
    "machine-armored-t3": (armored_t3, "machine_heavy", 1.28),
    "machine-armored-t4": (armored_t4, "machine_heavy", 1.20),
    "machine-boss-t1": (boss_t1, "machine_heavy", 1.38),
    "machine-boss-t2": (boss_t2, "machine_heavy", 1.25),
    "machine-boss-t3": (boss_t3, "machine_heavy", 1.16),
    "machine-boss-t4": (boss_t4, "machine_heavy", 1.00),
}
