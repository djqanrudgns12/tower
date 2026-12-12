"""떠다니는 몸(드론·떼·수정·날개 종족): 다리 없이 떠서 오르내리고, 프로펠러는 돌고 날개는 퍼덕인다.

걷기 주기 = 이동 거리 한 주기(stride). 회전체(프로펠러·바퀴처럼 대칭인 것)는 한 주기에 정수 번 대칭 각만큼 돌아
프레임이 이음매 없이 되풀이된다. 쓰러짐은 기울며 떨어져 땅에 부딪혀 튀고 멈춘다.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from mathutils import Matrix

from kit import Pose, Rig, smoothstep


@dataclass
class HoverBody:
    height: float                     # 떠 있는 몸 관절 높이
    stride: float = 0.9
    bob: float = 0.035
    lean: float = 0.14                # 나아가며 앞으로 숙임(라디안)
    sway: float = 0.05
    spins: dict[str, tuple[float, int]] = field(default_factory=dict)   # 관절 → (대칭 각, 한 주기 동안 대칭 각만큼 도는 횟수)
    flaps: dict[str, float] = field(default_factory=dict)               # 관절 → 퍼덕임 진폭(라디안, X축)
    flap_waves: int = 3               # 한 주기 동안 퍼덕이는 횟수
    ground: float = 0.10              # 떨어져 누웠을 때 몸 관절 높이


def build_skeleton(rig: Rig, b: HoverBody, joints: dict[str, tuple[str, tuple[float, float, float]]]) -> None:
    """joints: 이름 → (부모, 위치). 몸('body')은 자동."""
    rig.joint("body", None, (0.0, 0.0, b.height))
    for name, (parent, offset) in joints.items():
        rig.joint(name, parent, offset)


def _spin(pose: Pose, b: HoverBody, p: float, slow: float = 1.0) -> None:
    for name, (sym, turns) in b.spins.items():
        pose.rot[name] = (0.0, 0.0, sym * turns * p * slow)


def walk(b: HoverBody, frame: int, frames: int) -> Pose:
    p = frame / frames
    pose = Pose()
    pose.move["body"] = (0.0, 0.0, b.bob * math.sin(2 * math.pi * p))
    pose.rot["body"] = (b.sway * math.sin(2 * math.pi * p + 0.6), b.lean + 0.03 * math.sin(4 * math.pi * p), 0.03 * math.sin(2 * math.pi * p))
    _spin(pose, b, p)
    for name, amp in b.flaps.items():
        side = -1 if name.endswith("_R") else 1
        pose.rot[name] = (side * amp * math.sin(2 * math.pi * b.flap_waves * p), 0.0, 0.0)
    pose.rot["head"] = (0.0, -0.6 * b.lean, 0.0)
    return pose


HIT_CURVE = (0.78, 1.0, 0.72, 0.40, 0.14, -0.05)


def hit(b: HoverBody, frame: int, frames: int) -> Pose:
    r = HIT_CURVE[min(frame, len(HIT_CURVE) - 1)] if frames == len(HIT_CURVE) else math.sin(math.pi * frame / max(1, frames - 1))
    pose = Pose()
    pose.move["body"] = (-0.07 * r, 0.0, 0.03 * r)
    pose.rot["body"] = (0.14 * r, b.lean - 0.42 * r, 0.10 * r)
    _spin(pose, b, frame / max(1, frames) * 0.25)
    for name, amp in b.flaps.items():
        side = -1 if name.endswith("_R") else 1
        pose.rot[name] = (side * amp * 0.9 * r, 0.0, 0.0)
    pose.rot["head"] = (0.0, -0.25 * r, 0.1 * r)
    return pose


def fall(b: HoverBody, frame: int, frames: int) -> Pose:
    """추력을 잃고 기울며 떨어져(중력 가속) 땅에 부딪혀 튀고 옆으로 누워 멈춘다. 프로펠러는 점점 멈춘다."""
    t = frame / max(1, frames - 1)
    pose = Pose()
    drop = min(1.0, (t / 0.62) ** 2)
    settle = max(0.0, (t - 0.62) / 0.38)
    bounce = 0.05 * math.sin(math.pi * min(1.0, settle * 1.7)) * (1 - settle)
    z = (b.ground - b.height) * drop + bounce
    roll = 0.9 * smoothstep(t / 0.7)
    pose.move["body"] = (0.06 * drop, 0.0, z)
    pose.rot["body"] = (roll, b.lean + 0.35 * drop, 0.3 * t)
    # 프로펠러 감속: 각도 = 적분(1-t) — 마지막 프레임에서 멈춘다.
    _spin(pose, b, 0.6 * (t - t * t / 2))
    for name, amp in b.flaps.items():
        side = -1 if name.endswith("_R") else 1
        pose.rot[name] = (side * amp * (1 - t) * math.sin(6 * math.pi * t) - side * 0.5 * smoothstep(settle), 0.0, 0.0)
    pose.rot["head"] = (0.0, 0.3 * smoothstep(settle), 0.0)
    pose.root = Matrix.Identity(4)
    return pose
