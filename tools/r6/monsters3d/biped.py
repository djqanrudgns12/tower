"""두 발 보행체 골격과 절차적 동작(보행·피격·쓰러짐).

보행은 발을 땅에 고정한 IK 주기다. 디딤 반주기 동안 발은 한 걸음(stride/2)만큼 뒤로 미끄러지지 않고 밀리며
(몸이 그만큼 앞으로 간다), 흔듦 반주기에 들어 올려 앞으로 옮긴다. 엉덩이는 두 발 지지 순간에 가장 낮고
한 발 지지 중간에 가장 높으며, 골반 비틀림·상체 역회전·팔 반대 흔들기·팔꿈치 굽힘·고개 안정화를 함께 넣는다.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from mathutils import Matrix, Vector

from kit import Pose, Rig, leg_ik, smoothstep


@dataclass
class BipedBody:
    thigh: float = 0.19
    shin: float = 0.19
    ankle: float = 0.07       # 발목 관절 높이(발바닥 위)
    hip_width: float = 0.085  # 엉덩이 관절 좌우 간격(반)
    spine: float = 0.05       # 엉덩이 → 몸통 회전축
    neck: float = 0.33        # 몸통 회전축 → 목
    shoulder: tuple[float, float, float] = (0.0, 0.205, 0.27)
    upper_arm: float = 0.15
    fore_arm: float = 0.15
    stride: float = 0.56      # 보행 한 주기(두 걸음) 동안 나아가는 칸
    lift: float = 0.085       # 발 들림 높이
    bob: float = 0.022        # 엉덩이 오르내림
    arm_swing: float = 0.42   # 팔 흔들기(라디안)
    lean: float = 0.07        # 걷는 동안 상체 앞 기울기(라디안)
    heavy: float = 0.0        # 0~1: 무거운 체형일수록 보폭 대비 골반 흔들림·발 구름을 키운다


def build_skeleton(rig: Rig, b: BipedBody) -> None:
    hip_h = b.ankle + b.thigh + b.shin
    rig.joint("hips", None, (0.0, 0.0, hip_h))
    rig.joint("pelvis", "hips")
    rig.joint("spine", "pelvis", (0.0, 0.0, b.spine))
    rig.joint("head", "spine", (0.0, 0.0, b.neck))
    for side, sign in (("L", 1), ("R", -1)):
        sx, sy, sz = b.shoulder
        rig.joint(f"arm_{side}", "spine", (sx, sign * sy, sz))
        rig.joint(f"fore_{side}", f"arm_{side}", (0.0, 0.0, -b.upper_arm))
        rig.joint(f"hand_{side}", f"fore_{side}", (0.0, 0.0, -b.fore_arm))
        rig.joint(f"thigh_{side}", "hips", (0.0, sign * b.hip_width, 0.0))
        rig.joint(f"shin_{side}", f"thigh_{side}", (0.0, 0.0, -b.thigh))
        rig.joint(f"foot_{side}", f"shin_{side}", (0.0, 0.0, -b.shin))


def _place_leg(pose: Pose, b: BipedBody, side: str, hip_z: float, hip_x: float, foot_x: float, foot_z: float, toe: float) -> None:
    """발목 목표(땅 기준)를 엉덩이 기준으로 바꿔 IK를 풀고, 발은 toe만큼만 기울인 채 땅과 평행하게 둔다."""
    tx = foot_x - hip_x
    tz = (b.ankle + foot_z) - hip_z
    phi, knee = leg_ik(tx, tz, b.thigh, b.shin)
    pose.rot[f"thigh_{side}"] = (0.0, -phi, 0.0)
    pose.rot[f"shin_{side}"] = (0.0, knee, 0.0)
    pose.rot[f"foot_{side}"] = (0.0, phi - knee + toe, 0.0)


def _contact_height(b: BipedBody) -> float:
    reach = b.thigh + b.shin
    half = b.stride / 4
    return b.ankle + math.sqrt(max(0.0, reach * reach - half * half)) * 0.965


def walk(b: BipedBody, frame: int, frames: int) -> Pose:
    p = frame / frames
    pose = Pose()
    base = _contact_height(b)
    hip_z = base + b.bob * (1 - math.cos(4 * math.pi * p)) / 2
    step = b.stride / 2
    pose.move["hips"] = (0.0, 0.0, hip_z - (b.ankle + b.thigh + b.shin))
    for side, phase in (("L", 0.0), ("R", 0.5)):
        q = (p + phase) % 1.0
        if q < 0.5:
            u = q / 0.5
            fx, fz = step / 2 - u * step, 0.0
            # 디딤 끝에서 발뒤꿈치를 들어 발끝으로 민다.
            toe = 0.38 * smoothstep((u - 0.72) / 0.28)
        else:
            u = (q - 0.5) / 0.5
            fx = -step / 2 + step * (1 - math.cos(math.pi * u)) / 2
            fz = b.lift * math.sin(math.pi * u) ** 1.4
            # 발을 들 때는 발끝이 내려가 있다가, 내디딜 때 발끝을 들어 뒤꿈치로 닿는다.
            toe = 0.38 * (1 - smoothstep(u / 0.35)) - 0.22 * smoothstep((u - 0.55) / 0.45)
        _place_leg(pose, b, side, hip_z, 0.0, fx, fz, toe)
    swing = math.sin(2 * math.pi * p)
    yaw = (0.11 + 0.05 * b.heavy) * swing
    pose.rot["pelvis"] = ((0.045 + 0.04 * b.heavy) * swing, 0.0, yaw)
    pose.rot["spine"] = (-0.5 * (0.045 + 0.04 * b.heavy) * swing, b.lean, -0.75 * yaw)
    pose.rot["head"] = (0.0, -0.4 * b.lean - 0.03 * math.cos(4 * math.pi * p), 0.35 * yaw)
    c = math.cos(2 * math.pi * p)
    for side, sign in (("L", 1), ("R", -1)):
        # 왼발이 앞에 있을 때(p=0) 왼팔은 뒤로 간다.
        a = sign * b.arm_swing * c
        pose.rot[f"arm_{side}"] = (sign * 0.12, a, 0.0)
        pose.rot[f"fore_{side}"] = (0.0, -(0.42 + 0.28 * max(0.0, -a / max(1e-6, b.arm_swing))), 0.0)
    return pose


HIT_CURVE = (0.78, 1.0, 0.72, 0.40, 0.14, -0.05)


def hit(b: BipedBody, frame: int, frames: int) -> Pose:
    """맞은 쪽(정면)에서 밀려 상체가 뒤로 젖히고 팔이 튀었다가 살짝 넘쳐 돌아온다."""
    r = HIT_CURVE[min(frame, len(HIT_CURVE) - 1)] if frames == len(HIT_CURVE) else math.sin(math.pi * frame / max(1, frames - 1))
    pose = Pose()
    base = _contact_height(b)
    hip_x = -0.055 * r
    hip_z = base - 0.035 * max(0.0, r)
    pose.move["hips"] = (hip_x, 0.0, hip_z - (b.ankle + b.thigh + b.shin))
    for side, fx in (("L", 0.07), ("R", -0.06)):
        _place_leg(pose, b, side, hip_z, hip_x, fx, 0.0, 0.0)
    pose.rot["pelvis"] = (0.0, -0.10 * r, 0.04 * r)
    pose.rot["spine"] = (0.05 * r, -0.36 * r, -0.08 * r)
    pose.rot["head"] = (0.0, -0.30 * r, 0.10 * r)
    for side, sign in (("L", 1), ("R", -1)):
        # 충격에 팔이 뒤·바깥으로 튄다(앞으로 뻗으면 '좀비 팔'처럼 보인다).
        pose.rot[f"arm_{side}"] = (sign * (0.12 + 0.62 * max(0.0, r)), 0.42 * r, 0.0)
        pose.rot[f"fore_{side}"] = (0.0, -0.35 - 0.45 * max(0.0, r), 0.0)
    return pose


def fall(b: BipedBody, frame: int, frames: int, backward: bool = False) -> Pose:
    """비틀(무릎 꺾임·상체 숙임) → 중력 가속으로 앞으로 고꾸라짐(다리는 펴지며 땅에 눕는다) → 부딪혀 한 번 튀고 멈춤."""
    t = frame / max(1, frames - 1)
    pose = Pose()
    base = _contact_height(b)
    stagger = smoothstep(t / 0.28)
    topple = max(0.0, min(1.0, (t - 0.22) / 0.50))
    straighten = smoothstep(topple)
    hip_z = base - 0.07 * stagger * (1 - straighten)
    pose.move["hips"] = (0.0, 0.0, hip_z - (b.ankle + b.thigh + b.shin))
    for side, fx in (("L", 0.05), ("R", -0.04)):
        crouch_x = fx * (1 - straighten)
        crouch_z = hip_z * (1 - straighten) + (b.ankle + b.thigh + b.shin) * straighten
        _place_leg(pose, b, side, crouch_z, 0.0, crouch_x, 0.0, 0.25 * straighten)
    # 중력처럼 점점 빨라지다(t²) 땅에 닿으면(90°) 살짝 튀었다 가라앉는다.
    angle = (math.pi / 2) * topple * topple
    settle = max(0.0, (t - 0.72) / 0.28)
    bounce = 0.035 * math.sin(math.pi * min(1.0, settle * 1.6)) * (1 - settle)
    rebound = 0.10 * math.sin(math.pi * min(1.0, settle * 1.4)) * (1 - settle)
    angle -= rebound
    pose.rot["pelvis"] = (0.06 * stagger, 0.0, 0.08 * stagger)
    pose.rot["spine"] = (0.0, 0.32 * stagger * (1 - 0.6 * straighten), 0.10 * stagger)
    pose.rot["head"] = (0.0, 0.30 * stagger - 0.55 * smoothstep(settle), 0.25 * stagger)
    for side, sign in (("L", 1), ("R", -1)):
        flail = math.sin(math.pi * topple)
        pose.rot[f"arm_{side}"] = (sign * (0.15 + 0.45 * stagger + 0.35 * flail), 0.25 + 0.9 * flail * (1 - settle), 0.0)
        pose.rot[f"fore_{side}"] = (0.0, -0.35 - 0.5 * flail, 0.0)
    direction = -1 if backward else 1
    pivot = Vector((direction * 0.05, 0.0, 0.15))
    pose.root = (Matrix.Translation(Vector((0.0, 0.0, bounce))) @ Matrix.Translation(pivot)
                 @ Matrix.Rotation(direction * angle, 4, "Y") @ Matrix.Translation(-pivot))
    return pose
