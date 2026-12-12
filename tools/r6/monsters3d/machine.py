"""기계 종족 3D 모델(강체 부품). 계급(T1~T4)은 장갑 두께·장식·강조색으로 구분한다."""

from __future__ import annotations

import math

import hover
import legged
from biped import BipedBody, build_skeleton
from kit import Rig, box, capsule, cylinder, ellipsoid, glow_material, toon_material, torus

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

    # 2차 형태(품질 기준): 렌즈 갓, 몸통 이음선·나사, 뒤 배기관, 목 케이블, 번호판
    rig.add("head", box("렌즈 갓", 0.07, 0.22 * k, 0.025, bevel=0.008, taper=0.15), dark, at=(0.19 * k, 0.0, 0.235 * k), rot=(0.0, 0.18, 0.0))
    for y in (-1, 1):
        rig.add("head", box("몸통 이음선", 0.004, 0.006, 0.19 * k, bevel=0.0015), dark, at=(0.05, y * 0.126 * k, 0.13))
        for zx in ((0.13, 0.21), (-0.15, 0.21), (0.13, 0.05), (-0.15, 0.05)):
            rig.add("head", cylinder("나사", 0.008, 0.008, 0.006, segments=8), lens_rim,
                    at=(zx[0] * k, y * 0.127 * k, zx[1] * k), rot=(math.pi / 2, 0.0, 0.0))
        rig.add("head", cylinder("배기관", 0.018, 0.022, 0.07, segments=12, bevel=0.004), lens_rim,
                at=(-0.235 * k, y * 0.05 * k, 0.19 * k), rot=(0.0, math.pi / 2 - 0.5, 0.0))
        rig.add("pelvis", capsule("목 케이블", 0.011, 0.12), lens_rim, at=(-0.05, y * 0.05, 0.12), rot=(0.25, 0.3 * y, 0.0))
    rig.add("head", box("번호판", 0.004, 0.07, 0.035, bevel=0.002), accent, at=(-0.005, 0.127 * k, 0.07), rot=(0.0, 0.0, math.pi / 2))
    for side, sign in (("L", 1), ("R", -1)):
        rig.add(f"thigh_{side}", cylinder("허벅지 피스톤", 0.012, 0.012, 0.13, segments=10), lens_rim, at=(-0.045, sign * 0.03, -0.10))
        rig.add(f"thigh_{side}", box("허벅지 띠", 0.105 * k, 0.076 * k, 0.018, bevel=0.005), accent, at=(0.012, sign * 0.01, -0.035))
        rig.add(f"shin_{side}", box("정강이 장갑", 0.03, 0.06 * k, 0.10, bevel=0.012, taper=0.2), plate, at=(0.04, 0.0, -0.09))
        rig.add(f"shin_{side}", box("정강이 줄", 0.032, 0.062 * k, 0.012, bevel=0.003), accent, at=(0.042, 0.0, -0.06))
        rig.add(f"foot_{side}", box("발목 덮개", 0.06, 0.07 * k, 0.03, bevel=0.01), accent, at=(0.0, 0.0, -0.01))

    if tier in ("t3", "t4"):
        # 상위 계급: 카메라 옆에 작은 기관포 포드
        rig.add("head", box("옆 포드", 0.14, 0.05, 0.06, bevel=0.014), dark, at=(0.02, 0.155 * k, 0.10))
        rig.add("head", cylinder("포드 총열", 0.014, 0.014, 0.09, segments=10), lens_rim,
                at=(0.13, 0.155 * k, 0.10), rot=(0.0, math.pi / 2, 0.0))
    if tier == "t4":
        rig.add("head", box("지휘 볏", 0.12, 0.03, 0.05, bevel=0.012), accent, at=(0.04, 0.0, 0.29 * k))
    return rig, body


def machine_runner(tier: str = "t1") -> tuple[Rig, "legged.LeggedBody"]:
    """원화 정체성: 둥근 갑각 몸통 + 청록 눈 띠 머리 + 가늘고 긴 네 다리(무릎이 위로 솟는 거미 다리)."""
    t = TIERS[tier]
    k = t["bulk"]
    legs = []
    for name, sx, sy, phase in (("FL", 1, 1, 0.0), ("FR", 1, -1, 0.5), ("BL", -1, 1, 0.5), ("BR", -1, -1, 0.0)):
        legs.append(legged.LegSpec(
            name=name, hip=(0.085 * sx * k, 0.075 * sy * k, -0.01), foot=(0.25 * sx * k, 0.27 * sy * k),
            upper=0.23 * k, lower=0.30 * k, pole=(0.25 * sx, 0.55 * sy, 1.0), phase=phase, ankle=0.012))
    body = legged.LeggedBody(height=0.30 * k, legs=legs, stride=0.62 * k, duty=0.58, lift=0.09, bob=0.016, bob_waves=2,
                             sway=0.035, pitch=0.025, head_counter=0.5, belly=0.09 * k)
    rig = Rig()
    legged.build_skeleton(rig, body, head_offset=(0.19 * k, 0.0, 0.0))

    shell = toon_material(f"기계 갑각 {tier}", t["plate"], "metal")
    dark = toon_material("기계 골격", (50, 56, 68), "metal")
    accent = toon_material(f"기계 강조 {tier}", t["accent"], "plate")
    rim = toon_material("기계 렌즈 테", (30, 36, 48), "metal")
    glow = glow_material(f"기계 눈 {tier}", t["glow"], 1.5)
    lamp = glow_material(f"기계 표시등 {tier}", t["accent"], 1.35)

    rig.add("body", ellipsoid("갑각", 0.24 * k, 0.17 * k, 0.12 * k, segments=32, rings=18), shell, at=(-0.03, 0.0, 0.03))
    rig.add("body", ellipsoid("갑각 이음", 0.245 * k, 0.03, 0.115 * k, segments=24, rings=12), dark, at=(-0.03, 0.0, 0.03))
    rig.add("body", box("배판", 0.30 * k, 0.20 * k, 0.05, bevel=0.02), dark, at=(-0.02, 0.0, -0.04))
    for y in (-1, 1):
        rig.add("body", box("옆 표시등", 0.08, 0.01, 0.02, bevel=0.004), lamp, at=(-0.02, y * 0.165 * k, 0.02))
    rig.add("head", ellipsoid("머리", 0.10 * k, 0.11 * k, 0.075 * k, segments=24, rings=14), shell, at=(0.0, 0.0, 0.0))
    rig.add("head", box("눈 띠 테", 0.05, 0.17 * k, 0.045, bevel=0.014), rim, at=(0.07 * k, 0.0, 0.005))
    rig.add("head", box("눈 띠", 0.02, 0.15 * k, 0.026, bevel=0.006), glow, at=(0.095 * k, 0.0, 0.006))
    rig.add("head", box("턱", 0.06, 0.10 * k, 0.03, bevel=0.01), dark, at=(0.06 * k, 0.0, -0.05))
    # 2차 형태(품질 기준): 겹친 등판 3장 + 등뼈 능선 + 리벳 + 뒤 추진기 + 턱 집게 + 머리 센서
    for i, (x, sx, sz) in enumerate(((0.07, 0.11, 0.050), (-0.04, 0.13, 0.060), (-0.15, 0.10, 0.045))):
        rig.add("body", ellipsoid("등판", sx * k, 0.15 * k, sz * k, segments=24, rings=12), shell, at=(x * k, 0.0, 0.10 * k + (0.01 if i == 1 else 0.0)))
        rig.add("body", ellipsoid("등판 테", sx * k * 1.02, 0.152 * k, 0.012, segments=24, rings=8), accent if i == 1 else dark,
                at=(x * k - sx * 0.55 * k, 0.0, 0.10 * k + sz * 0.15))
    rig.add("body", box("등뼈 능선", 0.34 * k, 0.022, 0.03, bevel=0.008, taper=0.3), dark, at=(-0.04 * k, 0.0, 0.16 * k))
    for i in range(5):
        x = (0.10 - i * 0.07) * k
        for y in (-1, 1):
            rig.add("body", ellipsoid("리벳", 0.009, 0.009, 0.007, segments=8, rings=5), rim, at=(x, y * 0.13 * k, 0.085 * k))
    for y in (-1, 1):
        rig.add("body", cylinder("추진기", 0.03 * k, 0.038 * k, 0.06, segments=16, bevel=0.006), rim,
                at=(-0.27 * k, y * 0.06 * k, 0.04), rot=(0.0, math.pi / 2, 0.0))
        rig.add("body", cylinder("추진기 불빛", 0.022 * k, 0.022 * k, 0.006, segments=14), lamp,
                at=(-0.30 * k, y * 0.06 * k, 0.04), rot=(0.0, math.pi / 2, 0.0))
        rig.add("body", box("옆 통풍구", 0.07, 0.01, 0.03, bevel=0.004), dark, at=(-0.12 * k, y * 0.16 * k, 0.05))
        rig.add("head", box("턱 집게", 0.09 * k, 0.018, 0.022, bevel=0.006, taper=0.5), accent,
                at=(0.10 * k, y * 0.045 * k, -0.045), rot=(0.0, 0.25, -0.35 * y))
        rig.add("head", cylinder("센서 기둥", 0.006, 0.006, 0.06, segments=8), rim, at=(0.0, y * 0.05 * k, 0.085 * k), rot=(0.0, -0.4, 0.0))
        rig.add("head", ellipsoid("센서 끝", 0.012, 0.012, 0.012, segments=10, rings=6), lamp, at=(-0.012, y * 0.05 * k, 0.115 * k))
    for i, y in enumerate((-0.05, 0.0, 0.05)):
        rig.add("head", ellipsoid("눈 렌즈", 0.012, 0.018, 0.016, segments=12, rings=8), glow_material("렌즈 하이라이트", (232, 255, 250), 1.6),
                at=(0.104 * k, y * k, 0.012))
    for leg in legs:
        n = leg.name
        rig.add(f"{n}_a", cylinder("윗다리 피스톤", 0.008, 0.008, leg.upper * 0.7, segments=8), rim, at=(-0.018, 0.0, -leg.upper * 0.45))
        rig.add(f"{n}_b", box("무릎 가시", 0.03, 0.02, 0.05, bevel=0.006, taper=0.6), accent, at=(0.0, 0.0, 0.03))
        rig.add(f"{n}_b", box("아랫다리 띠", 0.026, 0.026, 0.014, bevel=0.004), accent, at=(0.0, 0.0, -leg.lower * 0.3))
        for j in range(3):
            a_ = (j - 1) * 0.7
            rig.add(f"{n}_c", box("발톱", 0.035, 0.008, 0.008, bevel=0.002, taper=0.6), rim,
                    at=(math.cos(a_) * 0.012, math.sin(a_) * 0.012, -0.004), rot=(0.0, 0.5, a_))
    for leg in legs:
        n = leg.name
        rig.add(f"{n}_a", ellipsoid("다리 뿌리", 0.035, 0.035, 0.035, segments=14, rings=8), accent)
        rig.add(f"{n}_a", capsule("윗다리", 0.022 * k, leg.upper - 0.01), dark, at=(0.0, 0.0, -0.005))
        rig.add(f"{n}_a", box("윗다리 판", 0.028 * k, 0.045 * k, leg.upper * 0.55, bevel=0.01), shell, at=(0.012, 0.0, -leg.upper * 0.45))
        rig.add(f"{n}_b", ellipsoid("무릎", 0.03, 0.03, 0.03, segments=14, rings=8), accent)
        rig.add(f"{n}_b", cylinder("아랫다리", 0.018 * k, 0.008, leg.lower, segments=12), dark, at=(0.0, 0.0, -leg.lower / 2))
        rig.add(f"{n}_c", ellipsoid("발끝", 0.014, 0.014, 0.012, segments=10, rings=6), rim)
    if tier in ("t3", "t4"):
        rig.add("body", box("등 포탑", 0.10, 0.08, 0.05, bevel=0.015), dark, at=(-0.06, 0.0, 0.15 * k))
        rig.add("body", cylinder("등 포신", 0.012, 0.012, 0.10, segments=10), rim, at=(0.02, 0.0, 0.15 * k), rot=(0.0, math.pi / 2, 0.0))
    if tier == "t4":
        rig.add("body", box("등 볏", 0.20, 0.02, 0.04, bevel=0.008), accent, at=(-0.05, 0.0, 0.145 * k))
    return rig, body


def machine_special(tier: str = "t1") -> tuple[Rig, "hover.HoverBody"]:
    """원화 정체성: 각진 동체 + 청록 눈, 좌우 보호 테 안의 두 프로펠러로 떠다니는 정찰 드론."""
    t = TIERS[tier]
    k = t["bulk"]
    # 비행 높이(0.19칸)는 런타임이 더한다(끌어내리면 0). 여기서는 땅에 닿지 않을 만큼만 띄운다.
    body = hover.HoverBody(height=0.17, stride=0.9, bob=0.025, lean=0.16, sway=0.05,
                           spins={"rotor_L": (math.pi / 2, 5), "rotor_R": (math.pi / 2, -5)}, ground=0.06)
    rig = Rig()
    hover.build_skeleton(rig, body, {
        "head": ("body", (0.15 * k, 0.0, 0.0)),
        "rotor_L": ("body", (-0.02, 0.27 * k, 0.07)),
        "rotor_R": ("body", (-0.02, -0.27 * k, 0.07)),
    })
    shell = toon_material(f"기계 동체 {tier}", t["plate"], "plate")
    dark = toon_material("기계 골격", (50, 56, 68), "metal")
    accent = toon_material(f"기계 강조 {tier}", t["accent"], "plate")
    rim = toon_material("기계 렌즈 테", (30, 36, 48), "metal")
    glow = glow_material(f"기계 눈 {tier}", t["glow"], 1.5)
    lamp = glow_material(f"기계 표시등 {tier}", t["accent"], 1.35)
    blade = toon_material("프로펠러 날", (196, 204, 216), "metal")

    rig.add("body", box("동체", 0.30 * k, 0.17 * k, 0.12 * k, bevel=0.035, segments=3, taper=0.12), shell)
    rig.add("body", box("동체 띠", 0.305 * k, 0.175 * k, 0.025, bevel=0.01), dark, at=(0.0, 0.0, -0.035))
    rig.add("body", box("뒤 날개판", 0.08, 0.20 * k, 0.02, bevel=0.008), accent, at=(-0.16 * k, 0.0, 0.035))
    rig.add("body", box("아래 센서", 0.08, 0.06, 0.04, bevel=0.012), dark, at=(0.03, 0.0, -0.08))
    rig.add("body", ellipsoid("아래 센서 눈", 0.022, 0.022, 0.016, segments=12, rings=8), glow, at=(0.05, 0.0, -0.10))
    for y in (-1, 1):
        rig.add("body", box("팔", 0.05, 0.14 * k, 0.03, bevel=0.01), dark, at=(-0.02, y * 0.15 * k, 0.04))
        rig.add("body", box("옆 표시등", 0.06, 0.01, 0.018, bevel=0.004), lamp, at=(0.03, y * 0.088 * k, 0.01))
    rig.add("head", box("머리", 0.09, 0.14 * k, 0.09 * k, bevel=0.025), shell)
    rig.add("head", box("눈 테", 0.03, 0.12 * k, 0.04, bevel=0.01), rim, at=(0.045, 0.0, 0.0))
    rig.add("head", box("눈", 0.012, 0.10 * k, 0.022, bevel=0.005), glow, at=(0.058, 0.0, 0.0))
    for side in ("L", "R"):
        j = f"rotor_{side}"
        rig.add(j, torus("보호 테", 0.15 * k, 0.016, segments=36, ring=10), dark)
        rig.add(j, cylinder("축", 0.03, 0.025, 0.04, segments=14), accent)
        for i in range(4):
            a = i * math.pi / 2
            rig.add(j, box("날", 0.13 * k, 0.03, 0.006, bevel=0.003), blade,
                    at=(math.cos(a) * 0.07 * k, math.sin(a) * 0.07 * k, 0.012), rot=(0.12, 0.0, a))
        for i in range(3):
            a = i * 2 * math.pi / 3 + 0.5
            rig.add(j, box("테 살", 0.13 * k, 0.012, 0.012, bevel=0.003), dark,
                    at=(math.cos(a) * 0.08 * k, math.sin(a) * 0.08 * k, -0.01), rot=(0.0, 0.0, a))
    # 2차 형태(품질 기준)
    rig.add("body", ellipsoid("캐노피", 0.09 * k, 0.07 * k, 0.045 * k, segments=20, rings=12), rim, at=(0.04 * k, 0.0, 0.06 * k))
    rig.add("body", ellipsoid("캐노피 반사", 0.03, 0.03, 0.012, segments=10, rings=6), glow_material("렌즈 하이라이트", (232, 255, 250), 1.4),
            at=(0.07 * k, 0.025, 0.095 * k))
    rig.add("body", box("등 이음선", 0.006, 0.175 * k, 0.005, bevel=0.002), dark, at=(-0.06 * k, 0.0, 0.062 * k))
    rig.add("body", cylinder("추진기", 0.035, 0.045, 0.07, segments=18, bevel=0.006), dark, at=(-0.18 * k, 0.0, -0.005), rot=(0.0, math.pi / 2, 0.0))
    rig.add("body", cylinder("추진기 불빛", 0.026, 0.026, 0.006, segments=16), glow, at=(-0.218 * k, 0.0, -0.005), rot=(0.0, math.pi / 2, 0.0))
    rig.add("body", ellipsoid("짐벌", 0.04, 0.04, 0.035, segments=16, rings=10), dark, at=(0.10 * k, 0.0, -0.075))
    rig.add("body", cylinder("짐벌 렌즈", 0.018, 0.018, 0.01, segments=14), glow, at=(0.135 * k, 0.0, -0.08), rot=(0.0, math.pi / 2, 0.0))
    for y in (-1, 1):
        rig.add("body", box("흡기구", 0.06, 0.012, 0.035, bevel=0.005), dark, at=(-0.07 * k, y * 0.087 * k, 0.0))
        rig.add("body", box("착지대", 0.24 * k, 0.012, 0.012, bevel=0.004), dark, at=(0.0, y * 0.07 * k, -0.105))
        for x in (-0.07, 0.07):
            rig.add("body", box("착지대 다리", 0.012, 0.012, 0.05, bevel=0.003), dark, at=(x * k, y * 0.07 * k, -0.08))
        rig.add("body", box("팔 경고 줄", 0.052, 0.04 * k, 0.032, bevel=0.006), accent, at=(-0.02, y * 0.19 * k, 0.04))
    for side in ("L", "R"):
        j = f"rotor_{side}"
        rig.add(j, cylinder("모터", 0.04, 0.045, 0.05, segments=18, bevel=0.006), dark, at=(0.0, 0.0, -0.035))
        rig.add(j, cylinder("코 원뿔", 0.022, 0.004, 0.03, segments=14), accent, at=(0.0, 0.0, 0.035))

    if tier in ("t3", "t4"):
        rig.add("body", cylinder("아래 포", 0.015, 0.015, 0.12, segments=10), rim, at=(0.10, 0.0, -0.07), rot=(0.0, math.pi / 2, 0.0))
    if tier == "t4":
        rig.add("body", box("등 안테나판", 0.10, 0.02, 0.06, bevel=0.008), accent, at=(-0.06, 0.0, 0.09))
    return rig, body


# 개체 → (모델 함수, 동작 모듈, 모델 배율). 배율은 크기 배율 1에서 몸높이를 약 1칸에 맞춘다(render.py가 찾는다).
BUILDERS = {
    "machine-infantry": (machine_infantry, "biped", 1.18),
    "machine-runner": (machine_runner, "legged", 1.18),
    "machine-special": (machine_special, "hover", 1.15),
}

# 장갑·대장 8개체는 machine_heavy.py(모델과 중량 보행 동작 원형)에 있다.
from machine_heavy import HEAVY_BUILDERS  # noqa: E402

BUILDERS.update(HEAVY_BUILDERS)
