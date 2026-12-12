"""여러 다리 보행체(네 발 짐승·거미·벌레): 다리마다 3D 2관절 IK, 디딤(발 고정)·흔듦 주기, 몸 오르내림·기울기.

두 발 보행(biped.py)과 같은 원칙: 디딤 동안 발은 땅에 고정되어 몸이 나아간 만큼 뒤로 밀리고(stride × duty),
흔듦 동안 들어 올려 앞으로 옮긴다. 다리는 pole 방향(관절 공간이 아니라 몸 공간)으로 굽는다 —
짐승 앞다리는 뒤(-X), 뒷다리는 앞(+X), 거미 다리는 바깥·위로 굽힌다.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from mathutils import Matrix, Vector

from kit import Pose, Rig, euler, leg_chain, smoothstep


@dataclass
class LegSpec:
    name: str
    hip: tuple[float, float, float]     # 몸 공간 엉덩이 위치
    foot: tuple[float, float]           # 중립 발 위치(캐릭터 공간 x, y; 땅 z=0)
    upper: float
    lower: float
    pole: tuple[float, float, float]    # 몸 공간 굽힘 방향
    phase: float                        # 보행 위상(0~1)
    ankle: float = 0.03                 # 발목 관절 높이(발바닥 위)


@dataclass
class LeggedBody:
    height: float                       # 몸 관절 높이(서 있을 때)
    legs: list[LegSpec] = field(default_factory=list)
    stride: float = 0.5                 # 보행 한 주기 동안 나아가는 칸
    duty: float = 0.62                  # 디딤 비율
    lift: float = 0.07
    bob: float = 0.015
    bob_waves: int = 2                  # 한 주기 동안 몸이 오르내리는 횟수(속보 2, 거미 물결 걸음 3~4)
    sway: float = 0.03                  # 좌우 흔들림(롤)
    pitch: float = 0.02                 # 앞뒤 끄덕임
    head_counter: float = 0.6           # 머리가 몸 흔들림을 얼마나 상쇄하는지(0~1)
    belly: float = 0.10                 # 쓰러져 배가 닿을 때 몸 관절 높이


def build_skeleton(rig: Rig, b: LeggedBody, head_offset=(0.2, 0.0, 0.05), tail_offset: tuple[float, float, float] | None = None) -> None:
    rig.joint("body", None, (0.0, 0.0, b.height))
    rig.joint("head", "body", head_offset)
    if tail_offset is not None:
        rig.joint("tail", "body", tail_offset)
    for leg in b.legs:
        rig.joint(f"{leg.name}_a", "body", leg.hip)
        rig.joint(f"{leg.name}_b", f"{leg.name}_a", (0.0, 0.0, -leg.upper))
        rig.joint(f"{leg.name}_c", f"{leg.name}_b", (0.0, 0.0, -leg.lower))


def _body_world(b: LeggedBody, z: float, x: float, rot: tuple[float, float, float]) -> Matrix:
    return Matrix.Translation(Vector((x, 0.0, z))) @ euler(rot).to_4x4()


def _solve_legs(pose: Pose, b: LeggedBody, body: Matrix, feet: dict[str, tuple[float, float, float]], flat: Matrix | None = None) -> None:
    for leg in b.legs:
        fx, fy, fz = feet[leg.name]
        target = Vector((fx, fy, fz + leg.ankle))
        pole = body.to_3x3() @ Vector(leg.pole)
        leg_chain(pose, (f"{leg.name}_a", f"{leg.name}_b", f"{leg.name}_c"), body, Vector(leg.hip), target,
                  leg.upper, leg.lower, pole, flat)


def _set_body(pose: Pose, b: LeggedBody, z: float, x: float, rot: tuple[float, float, float]) -> Matrix:
    pose.move["body"] = (x, 0.0, z - b.height)
    pose.rot["body"] = rot
    return _body_world(b, z, x, rot)


def walk(b: LeggedBody, frame: int, frames: int) -> Pose:
    p = frame / frames
    pose = Pose()
    z = b.height - b.bob * (1 - math.cos(2 * math.pi * b.bob_waves * p)) / 2
    rot = (b.sway * math.sin(2 * math.pi * p), b.pitch * math.sin(2 * math.pi * b.bob_waves * p), 0.0)
    body = _set_body(pose, b, z, 0.0, rot)
    span = b.stride * b.duty
    feet = {}
    for leg in b.legs:
        q = (p + leg.phase) % 1.0
        if q < b.duty:
            u = q / b.duty
            fx, fz = leg.foot[0] + span / 2 - u * span, 0.0
        else:
            u = (q - b.duty) / (1 - b.duty)
            fx = leg.foot[0] - span / 2 + span * (1 - math.cos(math.pi * u)) / 2
            fz = b.lift * math.sin(math.pi * u) ** 1.3
        feet[leg.name] = (fx, leg.foot[1], fz)
    _solve_legs(pose, b, body, feet)
    pose.rot["head"] = (-b.head_counter * rot[0], -b.head_counter * rot[1] + 0.02 * math.sin(2 * math.pi * p + 1.0), 0.06 * math.sin(2 * math.pi * p))
    pose.rot["tail"] = (0.0, 0.05 * math.sin(2 * math.pi * b.bob_waves * p), 0.18 * math.sin(2 * math.pi * p + 0.8))
    return pose


HIT_CURVE = (0.78, 1.0, 0.72, 0.40, 0.14, -0.05)


def hit(b: LeggedBody, frame: int, frames: int) -> Pose:
    """발은 땅에 둔 채 몸이 뒤로 밀리며 앞이 들리고(머리 젖힘) 낮게 움츠렸다 돌아온다."""
    r = HIT_CURVE[min(frame, len(HIT_CURVE) - 1)] if frames == len(HIT_CURVE) else math.sin(math.pi * frame / max(1, frames - 1))
    pose = Pose()
    z = b.height - 0.03 * max(0.0, r)
    body = _set_body(pose, b, z, -0.05 * r, (0.05 * r, -0.16 * r, 0.04 * r))
    _solve_legs(pose, b, body, {leg.name: (leg.foot[0], leg.foot[1], 0.0) for leg in b.legs})
    pose.rot["head"] = (0.08 * r, -0.30 * r, 0.12 * r)
    pose.rot["tail"] = (0.0, -0.3 * r, 0.2 * r)
    return pose


def fall(b: LeggedBody, frame: int, frames: int) -> Pose:
    """다리가 바깥으로 미끄러지며 배를 땅에 박고, 옆으로 기울어 한 번 튄 뒤 다리가 오그라든다."""
    t = frame / max(1, frames - 1)
    pose = Pose()
    drop = smoothstep(t / 0.45) ** 1.6
    settle = max(0.0, (t - 0.45) / 0.55)
    bounce = 0.03 * math.sin(math.pi * min(1.0, settle * 1.8)) * (1 - settle)
    z = b.height + (b.belly - b.height) * drop + bounce
    roll = 0.42 * smoothstep((t - 0.25) / 0.6)
    body = _set_body(pose, b, z, 0.02 * drop, (roll, 0.10 * drop, 0.06 * drop))
    curl = smoothstep((t - 0.55) / 0.45)
    feet = {}
    for leg in b.legs:
        fx, fy = leg.foot
        spread = 1.0 + 0.35 * drop
        # 쓰러진 뒤 발이 몸 쪽으로 오그라든다(죽은 벌레처럼).
        k = spread * (1 - 0.35 * curl)
        feet[leg.name] = (fx * (1 + 0.15 * drop), fy * k, 0.10 * curl * (1 if fy * roll >= 0 else 0.4))
    _solve_legs(pose, b, body, feet)
    pose.rot["head"] = (0.1 * drop, 0.25 * drop + 0.15 * curl, 0.1)
    pose.rot["tail"] = (0.0, 0.2 * drop, 0.0)
    return pose
