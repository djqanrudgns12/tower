"""기계 종족 3D 모델(강체 부품). 계급(T1~T4)은 장갑 두께·장식·강조색으로 구분한다."""

from __future__ import annotations

import math

from biped import BipedBody, build_skeleton
from kit import Rig, box, capsule, cylinder, ellipsoid, glow_material, toon_material

# 밝은 초원·석판 길 위에서 읽히도록 중간 명도 강철 + 따뜻한 강조색 + 청록 발광.
TIERS = {
    "t1": {"plate": (112, 124, 142), "accent": (226, 142, 46), "glow": (76, 238, 214), "bulk": 1.00},
    "t2": {"plate": (98, 112, 136), "accent": (236, 112, 52), "glow": (96, 226, 255), "bulk": 1.06},
    "t3": {"plate": (84, 94, 116), "accent": (214, 72, 64), "glow": (255, 118, 92), "bulk": 1.12},
    "t4": {"plate": (70, 76, 92), "accent": (236, 186, 72), "glow": (255, 214, 96), "bulk": 1.20},
}


def machine_infantry(tier: str = "t1") -> tuple[Rig, BipedBody]:
    """원화(asset-source/r6/monsters/machine/infantry)의 정체성: 팔 없는 '카메라 머리' 두 발 보행 기계.
    상자형 카메라 몸통 앞에 큰 렌즈(청록 발광), 옆면 주황 표시등, 기계식 다리(피스톤 정강이·세 발가락 발)."""
    t = TIERS[tier]
    k = t["bulk"]
    body = BipedBody(thigh=0.20, shin=0.20, ankle=0.06, hip_width=0.075 * k, spine=0.0, neck=0.06,
                     shoulder=(0.0, 0.0, 0.0), upper_arm=0.01, fore_arm=0.01,
                     stride=0.60, lift=0.09, bob=0.026, arm_swing=0.0, lean=0.05, heavy=0.25 * (k - 1) * 5)
    rig = Rig()
    build_skeleton(rig, body)

    plate = toon_material(f"기계 장갑 {tier}", t["plate"], "plate")
    dark = toon_material("기계 골격", (50, 56, 68), "metal")
    accent = toon_material(f"기계 강조 {tier}", t["accent"], "plate")
    lens_rim = toon_material("기계 렌즈 테", (30, 36, 48), "metal")
    glow = glow_material(f"기계 눈 {tier}", t["glow"], 1.5)
    lamp = glow_material(f"기계 표시등 {tier}", t["accent"], 1.35)

    # 골반: 다리 두 개를 잇는 가로 축과 덮개
    rig.add("pelvis", cylinder("골반 축", 0.045, 0.045, 0.20 * k, segments=16, bevel=0.008), dark, rot=(math.pi / 2, 0.0, 0.0))
    rig.add("pelvis", box("골반 덮개", 0.13, 0.12 * k, 0.07, bevel=0.022), plate, at=(0.0, 0.0, 0.035))
    rig.add("spine", cylinder("목 회전대", 0.06, 0.07, 0.05, segments=18, bevel=0.008), dark, at=(0.0, 0.0, 0.07))

    # 머리 = 카메라 몸통(상자) + 앞 렌즈 + 위 손잡이·안테나. 걸을 때 고개처럼 까딱인다.
    rig.add("head", box("카메라 몸통", 0.33 * k, 0.25 * k, 0.21 * k, bevel=0.04, segments=3), plate, at=(-0.01, 0.0, 0.13))
    rig.add("head", box("몸통 띠", 0.335 * k, 0.255 * k, 0.04, bevel=0.012), dark, at=(-0.01, 0.0, 0.065))
    rig.add("head", box("뒤 배터리", 0.08, 0.20 * k, 0.15 * k, bevel=0.02), dark, at=(-0.19 * k, 0.0, 0.13))
    rig.add("head", cylinder("렌즈 통", 0.105 * k, 0.095 * k, 0.09, segments=28, bevel=0.012), lens_rim,
            at=(0.18 * k, 0.0, 0.135), rot=(0.0, math.pi / 2, 0.0))
    rig.add("head", cylinder("렌즈 유리", 0.075 * k, 0.075 * k, 0.012, segments=28), glow,
            at=(0.228 * k, 0.0, 0.135), rot=(0.0, math.pi / 2, 0.0))
    rig.add("head", cylinder("렌즈 동공", 0.036 * k, 0.036 * k, 0.006, segments=24), lens_rim,
            at=(0.2335 * k, 0.0, 0.135), rot=(0.0, math.pi / 2, 0.0))
    rig.add("head", ellipsoid("렌즈 반사", 0.012, 0.02, 0.02, segments=10, rings=6), glow_material("렌즈 하이라이트", (232, 255, 250), 1.6),
            at=(0.236 * k, 0.03, 0.165))
    for y in (-1, 1):
        rig.add("head", box("옆 표시등", 0.07, 0.012, 0.025, bevel=0.004), lamp, at=(0.06, y * 0.127 * k, 0.17))
        rig.add("head", box("옆 통풍구", 0.10, 0.01, 0.05, bevel=0.004), dark, at=(-0.07, y * 0.127 * k, 0.12))
    rig.add("head", box("손잡이", 0.16, 0.035, 0.03, bevel=0.01), dark, at=(-0.03, 0.0, 0.255 * k))
    rig.add("head", box("손잡이 다리", 0.03, 0.03, 0.04, bevel=0.006), dark, at=(-0.09, 0.0, 0.235 * k))
    rig.add("head", box("손잡이 다리", 0.03, 0.03, 0.04, bevel=0.006), dark, at=(0.03, 0.0, 0.235 * k))
    rig.add("head", cylinder("안테나", 0.007, 0.005, 0.14, segments=8), dark, at=(-0.14 * k, 0.07, 0.30 * k))
    rig.add("head", ellipsoid("안테나 끝", 0.016, 0.016, 0.016, segments=12, rings=8), lamp, at=(-0.14 * k, 0.07, 0.375 * k))

    for side, sign in (("L", 1), ("R", -1)):
        rig.add(f"thigh_{side}", ellipsoid("엉덩이 관절", 0.05, 0.045, 0.05, segments=16, rings=10), accent, at=(0.0, sign * 0.012, 0.0))
        rig.add(f"thigh_{side}", box("허벅지판", 0.10 * k, 0.072 * k, 0.17, bevel=0.024), plate, at=(0.012, sign * 0.01, -0.10))
        rig.add(f"shin_{side}", ellipsoid("무릎", 0.045, 0.05, 0.045, segments=14, rings=8), dark, at=(0.0, 0.0, 0.0))
        rig.add(f"shin_{side}", box("무릎 덮개", 0.05, 0.065 * k, 0.06, bevel=0.015), accent, at=(0.045, 0.0, 0.0))
        rig.add(f"shin_{side}", cylinder("정강이 실린더", 0.043, 0.036, 0.12, segments=16, bevel=0.007), plate, at=(0.0, 0.0, -0.07))
        rig.add(f"shin_{side}", cylinder("정강이 피스톤", 0.022, 0.022, 0.12, segments=12), lens_rim, at=(0.0, 0.0, -0.15))
        rig.add(f"foot_{side}", ellipsoid("발목", 0.03, 0.03, 0.03, segments=12, rings=8), dark, at=(0.0, 0.0, 0.0))
        rig.add(f"foot_{side}", box("발등", 0.13 * k, 0.075 * k, 0.04, bevel=0.014), plate, at=(0.025, 0.0, -0.035))
        for toe_y in (-0.028, 0.028):
            rig.add(f"foot_{side}", box("발가락", 0.075, 0.026, 0.022, bevel=0.008, taper=0.2), dark,
                    at=(0.115 * k, toe_y * k, -0.048), rot=(0.0, 0.0, toe_y * 4))
        rig.add(f"foot_{side}", box("뒤꿈치", 0.05, 0.03, 0.022, bevel=0.008), dark, at=(-0.06, 0.0, -0.048))

    if tier in ("t3", "t4"):
        # 상위 계급: 카메라 옆에 작은 기관포 포드
        rig.add("head", box("옆 포드", 0.14, 0.05, 0.06, bevel=0.014), dark, at=(0.02, 0.155 * k, 0.10))
        rig.add("head", cylinder("포드 총열", 0.014, 0.014, 0.09, segments=10), lens_rim,
                at=(0.13, 0.155 * k, 0.10), rot=(0.0, math.pi / 2, 0.0))
    if tier == "t4":
        rig.add("head", box("지휘 볏", 0.12, 0.03, 0.05, bevel=0.012), accent, at=(0.04, 0.0, 0.29 * k))
    return rig, body
