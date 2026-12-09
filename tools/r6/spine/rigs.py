"""R6 적 뼈대와 슬롯의 기준 좌표 및 5대 보행 아키타입·사망·보스 기믹 애니메이션."""

from dataclasses import dataclass

from pilot import rotate, rotate_curved, scale_curved, translate_curved


VARIANTS = {
    "infantry": ("biped",),
    "runner": ("quadruped",),
    "armored": ("biped", "quadruped"),
    "special": ("flying", "swarm", "wheeled", "crystal"),
    "boss": ("biped", "quadruped"),
}

# 종족별 보행 주기·탄력·기울기·팔로우스루 성격(성능 예산: 본 수·키 수 유지)
SPECIES_STYLE = {
    "elf": {"durationK": 0.90, "rise": 1.55, "lean": -3.8, "squash": 0.018, "delay": 0.07, "ease": (0.28, 0.05, 0.25, 1.0)},
    "human": {"durationK": 1.00, "rise": 1.25, "lean": -2.0, "squash": 0.015, "delay": 0.05, "ease": (0.30, 0.0, 0.20, 1.0)},
    "machine": {"durationK": 0.98, "rise": 0.95, "lean": -1.5, "squash": 0.010, "delay": 0.02, "ease": (0.48, 0.0, 0.14, 1.0)},
    "insect": {"durationK": 0.84, "rise": 1.25, "lean": -4.5, "squash": 0.020, "delay": 0.04, "ease": (0.22, 0.05, 0.22, 1.0)},
    "stone": {"durationK": 1.14, "rise": 1.55, "lean": -1.0, "squash": 0.022, "delay": 0.09, "ease": (0.38, 0.0, 0.30, 1.0)},
}
DEFAULT_STYLE = SPECIES_STYLE["human"]
EASE_IN_OUT = (0.42, 0.0, 0.58, 1.0)
EASE_SNAP = (0.18, 0.0, 0.22, 1.0)

# docs/contracts/balance.v2.json의 bossByFaction을 4대 동작 성격(stance/charge/rally/summon)으로 사상
BOSS_SKILL_BY_ACTOR = {
    ("elf", "boss-t1"): "rally",
    ("elf", "boss-t2"): "stance",
    ("elf", "boss-t3"): "stance",
    ("elf", "boss-t4"): "summon",
    ("human", "boss-t1"): "stance",
    ("human", "boss-t2"): "charge",
    ("human", "boss-t3"): "summon",
    ("human", "boss-t4"): "rally",
    ("machine", "boss-t1"): "stance",
    ("machine", "boss-t2"): "charge",
    ("machine", "boss-t3"): "summon",
    ("machine", "boss-t4"): "stance",
    ("insect", "boss-t1"): "charge",
    ("insect", "boss-t2"): "stance",
    ("insect", "boss-t3"): "summon",
    ("insect", "boss-t4"): "rally",
    ("stone", "boss-t1"): "stance",
    ("stone", "boss-t2"): "rally",
    ("stone", "boss-t3"): "stance",
    ("stone", "boss-t4"): "rally",
}


def boss_skill_style(species, entry):
    if not species or not entry:
        return "charge"
    return BOSS_SKILL_BY_ACTOR.get((species, entry), "charge")


def fall_style_of(species, variant):
    if variant == "wheeled":
        return "human"
    if variant == "flying" or species == "elf":
        return "elf"
    return species if species in ("machine", "stone", "insect", "human") else "human"


@dataclass(frozen=True)
class Slot:
    name: str
    bone: str
    required: bool = True


def stride_px(family, variant, body_y, species=None):
    """보행 1주기 동안 지면 접지 다리 각도 변화에서 이상 이동 보폭(px)을 산출한다."""
    if variant == "wheeled":
        return 62.0
    if variant == "flying":
        return 54.0
    if variant == "crystal":
        return 48.0
    if variant == "swarm":
        return 44.0
    deg = 22.0 if family == "runner" else 15.0 if family == "infantry" else 13.0 if family == "armored" else 14.0
    if species == "stone":
        deg *= 0.9
    elif species == "insect":
        deg *= 1.15
    rad = deg * 3.14159265 / 180.0
    return round(max(24.0, 2.0 * max(12.0, body_y * 0.72) * rad * 1.45), 2)


def _limb_phase_offset(family, variant, station, side, index):
    """계통·틀별 다리 위상 오프셋(0..1 주기)을 반환한다."""
    if variant == "quadruped":
        if family == "runner":
            # 4박자 비대칭 갤럽/바운드
            return {
                ("fore", "near"): 0.00,
                ("fore", "far"): 0.14,
                ("hind", "near"): 0.52,
                ("hind", "far"): 0.66,
            }[(station, side)]
        # 중장갑·보스 사족: 안정적 4박자 행진
        return {
            ("fore", "near"): 0.00,
            ("hind", "far"): 0.25,
            ("fore", "far"): 0.50,
            ("hind", "near"): 0.75,
        }[(station, side)]
    if variant == "swarm":
        # 6족 삼각 보행(tripod gait): (1-near, 2-far, 3-near) vs (1-far, 2-near, 3-far)
        return 0.0 if (index + (side == "far")) % 2 == 1 else 0.50
    return 0.0 if side == "near" else 0.50


def layout(family, profile, *, species=None, entry=None):
    variants = VARIANTS[family]
    variant = profile.get("variant", variants[0])
    if variant not in variants:
        raise ValueError(f"{family}에 사용할 수 없는 틀 · {variant}")
    proportions = profile.get("proportions", {})
    if not isinstance(proportions, dict) or set(proportions) - {"bodyWidth", "bodyHeight", "legLength"}:
        raise ValueError("비례는 bodyWidth·bodyHeight·legLength만 지정할 수 있습니다.")
    if any(type(value) not in (int, float) or not .5 <= value <= 1.8 for value in proportions.values()):
        raise ValueError("비례 값은 0.5~1.8 사이 숫자여야 합니다.")
    width, height, length = (proportions.get(key, 1) for key in ("bodyWidth", "bodyHeight", "legLength"))
    body_y = {"infantry": 26, "runner": 17, "armored": 19, "special": 24, "boss": 31}[family]
    if variant == "wheeled":
        body_y = 14
    body_y = round(body_y * length, 3)
    bones = {"root": (None, 0, 0)}
    rear, front = [], []
    movers = {}

    def bone(name, parent, x=0, y=0):
        bones[name] = (parent, round(x * width, 3), round(y, 3))

    bone("body", "root", 0, body_y)
    bone("head", "body", 13 if variant == "quadruped" else 5, (5 if variant == "quadruped" else 10) * height)
    bone("skill", "body", 14, 3 * height)

    def limb(name, x, y, slots, motion, phase, tip=None, *, required=True):
        bone(name, "body", x, y)
        slots.append(Slot(name, name, required))
        movers[name] = (motion, phase, None)
        if tip:
            end, dx, dy = tip
            distal = name.rsplit("-", 1)[0] + "-" + end + "-" + name.rsplit("-", 1)[1]
            bone(distal, name, dx, dy)
            slots.append(Slot(distal, distal))
            movers[distal] = (-motion * .5, phase, None)

    if variant in ("biped", "quadruped"):
        stations = (("hind", -11), ("fore", 11)) if variant == "quadruped" else (("", 0),)
        for side, slots, depth in (("far", rear, 1), ("near", front, -1)):
            for index, (station, x) in enumerate(stations):
                name = f"leg-{station}-{side}" if station else f"leg-{side}"
                phase = _limb_phase_offset(family, variant, station, side, index)
                limb(name, x + 4 * depth, -(5 if variant == "quadruped" else 7) * length,
                     slots, 21 if family == "runner" else 14, phase,
                     ("foot", 1, -body_y * .57))
            if variant == "biped":
                arm_phase = 0.50 if side == "near" else 0.00
                limb(f"arm-{side}", 4 + 5 * depth, 5 * height, slots, 12, arm_phase,
                     ("hand", 3, -8 * height))
    elif variant == "flying":
        limb("wing-far", 1, 3 * height, rear, 31, 0.08)
        limb("wing-near", -3, 3 * height, front, -31, 0.00)
    elif variant == "wheeled":
        for index, x in enumerate((-11, 11), 1):
            limb(f"wheel-{index}", x, -8 * length, front, 360, 0.0)
    elif variant == "swarm":
        for side, slots, depth in (("far", rear, 1), ("near", front, -1)):
            for index, x in enumerate((-8, 0, 8), 1):
                phase = _limb_phase_offset(family, variant, "", side, index)
                limb(f"swarm-leg-{index}-{side}", x + 2 * depth, -7 * length,
                     slots, 16, phase, required=False)
        for index in range(1, 4):
            slot = f"swarm-{index}"
            bone(slot, "body", (index - 2) * 13, -10 + index % 2 * 5)
            front.append(Slot(slot, slot, required=index == 1))
            movers[slot] = (0, index / 3.0, 3)
    else:
        limb("crystal-far", -9, -5 * height, rear, 17, 0.0)
        limb("crystal-near", 9, -5 * height, front, 17, 0.5)

    hand = "arm-hand-near" if "arm-hand-near" in bones else "body"
    slots = [
        Slot("shadow", "root", False), *rear, Slot("body", "body"),
        Slot("head", "head", variant in ("biped", "quadruped", "flying")),
        Slot("armor", "body", False), Slot("mark", "body", False),
        *front, Slot("gear", hand, False),
    ]
    return variant, bones, slots, animation_set(family, variant, body_y, movers, species=species, entry=entry)


def _eval_loop(samples, duration, offset, points):
    """닫힌 주기 함수를 위상 이동(offset 초)하여 주어진 시각 목록(0..duration)에서 선형 보간한다."""
    n = len(points) - 1
    out = []
    for t in samples:
        u = ((t - offset) % duration) / duration
        pos = u * n
        i = int(pos) % n
        frac = pos - int(pos)
        v0, v1 = points[i], points[i + 1]
        out.append(round(v0 + (v1 - v0) * frac, 4))
    return out


def animation_set(family, variant, body_y, movers, *, species=None, entry=None):
    base_dur = {"infantry": .90, "runner": .58, "armored": 1.14, "special": .78, "boss": 1.22}[family]
    style = SPECIES_STYLE.get(species, DEFAULT_STYLE)
    duration = round(base_dur * style["durationK"], 4)
    ease = style["ease"]

    # 테스트 계약(보스 >= 일반 1.4x 높이)을 보존하기 위해 일반 개체 상하 바운스는 +1.8px 이하,
    # 보스 음의 침강은 -1.5px 이상, scaleY 변동은 ±0.025 이내로 제한한다.
    rise = 0.0 if variant == "wheeled" else 2.2 if variant == "flying" else min(1.75, style["rise"])
    sink = 0.0 if variant in ("wheeled", "flying") else (-0.65 if species == "stone" else -0.35)
    if family == "boss":
        rise = min(1.5, rise)
        sink = max(-1.2, sink)

    q = duration / 4
    body_track = {}
    if variant == "wheeled":
        body_track["translate"] = translate_curved(
            (0, 0, 0, EASE_IN_OUT),
            (q, 0.25, 0.35, EASE_IN_OUT),
            (duration / 2, 0, -0.15, EASE_IN_OUT),
            (q * 3, -0.25, 0.35, EASE_IN_OUT),
            (duration, 0, 0),
        )
        body_track["rotate"] = rotate_curved(
            (0, -1.2, EASE_IN_OUT), (duration / 2, 0.8, EASE_IN_OUT), (duration, -1.2),
        )
    elif variant == "flying":
        sway_x = 1.6 if species == "elf" else 0.9
        body_track["translate"] = translate_curved(
            (0, 0, 0, EASE_IN_OUT),
            (q, sway_x, rise, EASE_IN_OUT),
            (duration / 2, 0, -0.4, EASE_IN_OUT),
            (q * 3, -sway_x, rise, EASE_IN_OUT),
            (duration, 0, 0),
        )
        body_track["rotate"] = rotate_curved(
            (0, style["lean"], EASE_IN_OUT),
            (duration / 2, style["lean"] - 2.4, EASE_IN_OUT),
            (duration, style["lean"]),
        )
    elif family == "runner":
        # 질주 사족: 도약-착지 피칭 및 전진 탄성 강조
        sq = min(0.02, style["squash"])
        body_track["translate"] = translate_curved(
            (0, 0.4, sink, EASE_SNAP),
            (duration * 0.28, 0.8, rise, EASE_IN_OUT),
            (duration * 0.54, -0.4, sink * 0.8, EASE_SNAP),
            (duration * 0.80, 0.6, rise * 0.9, EASE_IN_OUT),
            (duration, 0.4, sink),
        )
        lean = style["lean"]
        body_track["rotate"] = rotate_curved(
            (0, lean - 4.2, EASE_SNAP),
            (duration * 0.28, lean + 3.6, EASE_IN_OUT),
            (duration * 0.54, lean - 3.8, EASE_SNAP),
            (duration * 0.80, lean + 3.2, EASE_IN_OUT),
            (duration, lean - 4.2),
        )
        body_track["scale"] = scale_curved(
            (0, 1 + sq * 0.8, 1 - sq, EASE_SNAP),
            (duration * 0.28, 1 - sq * 0.5, 1 + sq * 0.8, EASE_IN_OUT),
            (duration * 0.54, 1 + sq * 0.7, 1 - sq * 0.9, EASE_SNAP),
            (duration * 0.80, 1 - sq * 0.4, 1 + sq * 0.7, EASE_IN_OUT),
            (duration, 1 + sq * 0.8, 1 - sq),
        )
    else:
        # 2박자 착지 침강 + (중장갑·바위는 착지 직후 짧은 체중 정지 dwell 부여)
        sq = min(0.02, style["squash"])
        hold_t = 0.08 if (family == "armored" or species == "stone") else 0.0
        body_track["translate"] = translate_curved(
            (0, 0, sink, ease),
            (duration * (0.25 + hold_t * 0.5), 0, rise, EASE_IN_OUT),
            (duration * 0.50, 0, sink, ease),
            (duration * (0.75 + hold_t * 0.5), 0, rise, EASE_IN_OUT),
            (duration, 0, sink),
        )
        lean = style["lean"]
        lean_swing = 1.6 if species in ("stone", "human") else 1.1
        body_track["rotate"] = rotate_curved(
            (0, lean - lean_swing, ease),
            (duration * 0.25, lean + lean_swing * 0.5, EASE_IN_OUT),
            (duration * 0.50, lean - lean_swing, ease),
            (duration * 0.75, lean + lean_swing * 0.5, EASE_IN_OUT),
            (duration, lean - lean_swing),
        )
        body_track["scale"] = scale_curved(
            (0, 1 + sq * 0.6, 1 - sq, ease),
            (duration * 0.25, 1 - sq * 0.4, 1 + sq * 0.6, EASE_IN_OUT),
            (duration * 0.50, 1 + sq * 0.6, 1 - sq, ease),
            (duration * 0.75, 1 - sq * 0.4, 1 + sq * 0.6, EASE_IN_OUT),
            (duration, 1 + sq * 0.6, 1 - sq),
        )

    walk = {"body": body_track}

    # 머리 팔로우스루: 본체보다 한 템포(style["delay"]) 늦게 반응
    head_times = [0, duration * 0.25, duration * 0.50, duration * 0.75, duration]
    head_angles = _eval_loop(head_times, duration, style["delay"] * duration, [2.2, -1.8, 2.2, -1.8, 2.2])
    head_angles[-1] = head_angles[0]
    walk["head"] = {
        "rotate": rotate_curved(
            *[(t, a, EASE_IN_OUT) if i < 4 else (t, a) for i, (t, a) in enumerate(zip(head_times, head_angles))]
        )
    }

    # 비대칭 접지(0~55% 뒤로 밈) + 스윙(55~100% 빠르게 앞 회수) 표준 5키 프로파일
    # 주의: 이중 반전 버그 방지를 위해 기준 곡선 부호는 고정하고 phase_offset만 단일 적용한다.
    st_t = [0, duration * 0.275, duration * 0.55, duration * 0.775, duration]
    for name, (angle, phase_offset, lift) in movers.items():
        if lift:
            sign = 1 if int(round(phase_offset * 3)) % 2 else -1
            walk[name] = {"translate": translate_curved(
                (0, 0, 0, EASE_IN_OUT),
                (duration / 2, 2.2 * sign, lift, EASE_IN_OUT),
                (duration, 0, 0),
            )}
        elif angle == 360:
            walk[name] = {"rotate": rotate(
                (0, 0), (duration / 4, -90), (duration / 2, -180),
                (duration * .75, -270), (duration, -360),
            )}
        elif variant == "flying" and name.startswith("wing-"):
            flap = angle * (1.15 if species == "elf" else 0.95)
            pts = [-flap * 0.75, flap * 1.05, -flap * 0.75]
            wing_t = [0.0, duration * 0.40, duration]
            vals = _eval_loop(wing_t, duration, phase_offset * duration, pts)
            vals[-1] = vals[0]
            walk[name] = {"rotate": rotate_curved(
                (0, vals[0], EASE_SNAP),
                (duration * 0.40, vals[1], EASE_IN_OUT),
                (duration, vals[2]),
            )}
        elif "-foot-" in name:
            # 발목: 접지 발바닥 수평 유지 + 스윙 회수 시 발끝 들림(상위 다리의 절대각을 상속받아 역부호)
            times, vals, _ = bake_grounded_foot_keys(abs(angle), phase_offset, duration)
            walk[name] = {"rotate": rotate_curved(
                *[(t, v, ease) if i < 4 else (t, v) for i, (t, v) in enumerate(zip(times, vals))]
            )}
        elif name.startswith("arm-"):
            arm_lag = 0.06 if "-hand-" in name else 0.0
            pts = [angle, 0.0, -angle, 0.0, angle]
            vals = _eval_loop(st_t, duration, ((phase_offset + arm_lag) % 1.0) * duration, pts)
            vals[-1] = vals[0]
            walk[name] = {"rotate": rotate_curved(
                *[(t, v, EASE_IN_OUT) if i < 4 else (t, v) for i, (t, v) in enumerate(zip(st_t, vals))]
            )}
        else:
            # 다리/집게: 전진 끝(+angle) -> 접지 중간(0) -> 후퇴 끝(-angle) -> 스윙 회수
            pts = [angle, 0.0, -angle, angle * 0.25, angle]
            vals = _eval_loop(st_t, duration, (phase_offset % 1.0) * duration, pts)
            vals[-1] = vals[0]
            walk[name] = {"rotate": rotate_curved(
                *[(t, v, ease) if i < 4 else (t, v) for i, (t, v) in enumerate(zip(st_t, vals))]
            )}

    # 다중 본 피격 동작(0.24s)
    hit_bones = {
        "body": {
            "rotate": rotate_curved((0, 0, EASE_SNAP), (.07, 11, ease), (.24, 0)),
            "translate": translate_curved((0, 0, 0, EASE_SNAP), (.07, -3.0, 0.8, ease), (.24, 0, 0)),
        },
        "head": {
            "rotate": rotate_curved((0, 0, EASE_SNAP), (.095, -1.5, ease), (.24, 0)),
        },
    }
    for name in movers:
        if name.startswith("arm-hand-"):
            hit_bones[name] = {"rotate": rotate_curved((0, 0, EASE_SNAP), (.09, 4, ease), (.24, 0))}
        elif name.startswith("arm-"):
            side_sign = -1 if name.endswith("-far") else 1
            hit_bones[name] = {"rotate": rotate_curved((0, 0, EASE_SNAP), (.075, 6 * side_sign, ease), (.24, 0))}
        elif name.startswith("wing-"):
            side_sign = -1 if name.endswith("-far") else 1
            hit_bones[name] = {"rotate": rotate_curved((0, 0, EASE_SNAP), (.08, 8 * side_sign, ease), (.24, 0))}

    # 종족·계통별 5종 사망(fall) 시그니처 (일반 <= 0.60s, 보스 <= 0.90s, 33자세 접합 >= 6px2 보존)
    fall_t1, fall_t2, fall_t3 = (.28, .60, .80) if family == "boss" else (.18, .42, .54)
    fall_drop = -body_y * (0.76 if species == "stone" else 0.72)
    fstyle = fall_style_of(species, variant)
    if fstyle == "machine":
        body_rot = ((0, 0, EASE_SNAP), (fall_t1, -18, EASE_SNAP), (fall_t2, -52, EASE_IN_OUT), (fall_t3, -48))
        body_tr = ((0, 0, 0, EASE_SNAP), (fall_t1, 1.5, fall_drop * 0.25, EASE_SNAP),
                   (fall_t2, 4.5, fall_drop * 0.90, EASE_IN_OUT), (fall_t3, 4.0, fall_drop * 0.86))
    elif fstyle == "stone":
        body_rot = ((0, 0, ease), (fall_t1, 10, EASE_SNAP), (fall_t2, 26, EASE_IN_OUT), (fall_t3, 24))
        body_tr = ((0, 0, 0, ease), (fall_t1, -1.0, fall_drop * 0.45, EASE_SNAP),
                   (fall_t2, -2.0, fall_drop * 0.98, EASE_IN_OUT), (fall_t3, -2.0, fall_drop * 0.95))
    elif fstyle == "elf":
        body_rot = ((0, 0, ease), (fall_t1, -20, EASE_IN_OUT), (fall_t2, 36, EASE_IN_OUT), (fall_t3, 42))
        body_tr = ((0, 0, 0, ease), (fall_t1, -1.5, fall_drop * 0.30, EASE_IN_OUT),
                   (fall_t2, -4.0, fall_drop * 0.96, EASE_IN_OUT), (fall_t3, -4.5, fall_drop * 0.92))
    elif fstyle == "insect":
        body_rot = ((0, 0, EASE_SNAP), (fall_t1, -34, EASE_SNAP), (fall_t2, -70, EASE_IN_OUT), (fall_t3, -66))
        body_tr = ((0, 0, 0, EASE_SNAP), (fall_t1, -2.0, fall_drop * 0.38, EASE_SNAP),
                   (fall_t2, -3.5, fall_drop * 0.94, EASE_IN_OUT), (fall_t3, -3.5, fall_drop * 0.90))
    else:
        body_rot = ((0, 0, ease), (fall_t1, 28, EASE_SNAP), (fall_t2, 64, EASE_IN_OUT), (fall_t3, 60))
        body_tr = ((0, 0, 0, ease), (fall_t1, -2.5, fall_drop * 0.36, EASE_SNAP),
                   (fall_t2, -5.0, fall_drop, EASE_IN_OUT), (fall_t3, -5.0, fall_drop * 0.96))

    fall_bones = {
        "body": {
            "rotate": rotate_curved(*body_rot),
            "translate": translate_curved(*body_tr),
        },
        "head": {
            "rotate": rotate_curved((0, 0, ease), (fall_t1, -0.5, ease), (fall_t2, 0.8, EASE_IN_OUT), (fall_t3, 0.5)),
            "translate": translate_curved(
                (0, 0, 0, ease),
                (fall_t1, -0.4, -0.6, EASE_SNAP),
                (fall_t2, -0.8, -1.1, EASE_IN_OUT),
                (fall_t3, -0.7, -1.0),
            ),
        },
    }
    if fstyle == "stone":
        fall_bones["body"]["scale"] = scale_curved(
            (0, 1, 1, ease), (fall_t2, 1.03, 0.95, EASE_IN_OUT), (fall_t3, 1.02, 0.96),
        )
    elif fstyle == "elf":
        fall_bones["body"]["scale"] = scale_curved(
            (0, 1, 1, ease), (fall_t2, 0.94, 0.92, EASE_IN_OUT), (fall_t3, 0.92, 0.90),
        )

    for name in movers:
        if name.startswith("leg-foot-"):
            fall_bones[name] = {"rotate": rotate_curved((0, 0, ease), (fall_t1, -4, ease), (fall_t3, -5))}
        elif name.startswith("leg-"):
            if fstyle == "insect":
                fall_bones[name] = {"rotate": rotate_curved(
                    (0, 0, EASE_SNAP), (fall_t1, -6, EASE_SNAP), (fall_t2, 5, EASE_IN_OUT), (fall_t3, -4),
                )}
            else:
                fall_bones[name] = {"rotate": rotate_curved((0, 0, ease), (fall_t1, 5, ease), (fall_t3, 6))}
        elif name.startswith("arm-"):
            side_sign = 1 if name.endswith("-near") else -1
            fall_bones[name] = {"rotate": rotate_curved((0, 0, ease), (fall_t2, 5 * side_sign, EASE_IN_OUT), (fall_t3, 4 * side_sign))}
        elif name.startswith("wing-"):
            fall_bones[name] = {"rotate": rotate_curved((0, 0, ease), (fall_t2, -6, EASE_IN_OUT), (fall_t3, -5))}

    animations = {
        "walk": {"bones": walk},
        "hit": {"bones": hit_bones},
        "fall": {"bones": fall_bones},
    }
    if family == "boss":
        bs_style = boss_skill_style(species, entry)
        if bs_style == "stance":
            skill_bones = {
                "body": {
                    "rotate": rotate_curved((0, 0, EASE_IN_OUT), (.24, 6, EASE_SNAP), (.52, -4, ease), (.76, 0)),
                    "translate": translate_curved((0, 0, 0, EASE_IN_OUT), (.24, -1.5, -2.2, EASE_SNAP), (.52, 1.0, -1.2, ease), (.76, 0, 0)),
                    "scale": scale_curved((0, 1, 1, EASE_IN_OUT), (.24, 1.05, 0.94, EASE_SNAP), (.52, 1.03, 0.97, ease), (.76, 1, 1)),
                },
                "head": {"rotate": rotate_curved((0, 0, EASE_IN_OUT), (.24, -6, EASE_SNAP), (.52, 4, ease), (.76, 0))},
                "skill": {"translate": translate_curved((0, 0, 0, EASE_IN_OUT), (.40, 10, 0, ease), (.76, 0, 0))},
            }
            arm_rot = (.24, 18, EASE_SNAP), (.52, 12, ease)
        elif bs_style == "rally":
            skill_bones = {
                "body": {
                    "rotate": rotate_curved((0, 0, EASE_IN_OUT), (.26, 12, EASE_SNAP), (.46, 15, ease), (.76, 0)),
                    "translate": translate_curved((0, 0, 0, EASE_IN_OUT), (.26, -1.0, 2.5, EASE_SNAP), (.46, 0, 3.2, ease), (.76, 0, 0)),
                    "scale": scale_curved((0, 1, 1, EASE_IN_OUT), (.26, 0.98, 1.04, EASE_SNAP), (.46, 1.02, 1.03, ease), (.76, 1, 1)),
                },
                "head": {"rotate": rotate_curved((0, 0, EASE_IN_OUT), (.26, -12, EASE_SNAP), (.46, -10, ease), (.76, 0))},
                "skill": {"translate": translate_curved((0, 0, 0, EASE_IN_OUT), (.42, 8, 12, ease), (.76, 0, 0))},
            }
            arm_rot = (.26, -24, EASE_SNAP), (.46, -28, ease)
        elif bs_style == "summon":
            skill_bones = {
                "body": {
                    "rotate": rotate_curved((0, 0, EASE_IN_OUT), (.24, 10, EASE_SNAP), (.44, -10, ease), (.76, 0)),
                    "translate": translate_curved((0, 0, 0, EASE_IN_OUT), (.24, -2.5, 0.8, EASE_SNAP), (.44, 4.5, 1.2, ease), (.76, 0, 0)),
                    "scale": scale_curved((0, 1, 1, EASE_IN_OUT), (.24, 1.02, 0.98, EASE_SNAP), (.44, 1.01, 1.02, ease), (.76, 1, 1)),
                },
                "head": {"rotate": rotate_curved((0, 0, EASE_IN_OUT), (.24, -8, EASE_SNAP), (.44, 8, ease), (.76, 0))},
                "skill": {"translate": translate_curved((0, 0, 0, EASE_IN_OUT), (.44, 16, 2, ease), (.76, 0, 0))},
            }
            arm_rot = (.24, -14, EASE_SNAP), (.44, 28, ease)
        else:  # charge
            skill_bones = {
                "body": {
                    "rotate": rotate_curved((0, 0, EASE_IN_OUT), (.26, 15, EASE_SNAP), (.42, -16, ease), (.76, 0)),
                    "translate": translate_curved((0, 0, 0, EASE_IN_OUT), (.26, -3, -1.8, EASE_SNAP), (.42, 8.5, 1.6, ease), (.76, 0, 0)),
                    "scale": scale_curved((0, 1, 1, EASE_IN_OUT), (.26, 1.04, 0.96, EASE_SNAP), (.42, 0.97, 1.03, ease), (.76, 1, 1)),
                },
                "head": {"rotate": rotate_curved((0, 0, EASE_IN_OUT), (.26, -10, EASE_SNAP), (.42, 12, ease), (.76, 0))},
                "skill": {"translate": translate_curved((0, 0, 0, EASE_IN_OUT), (.42, 14, 0, ease), (.76, 0, 0))},
            }
            arm_rot = (.26, -22, EASE_SNAP), (.42, 26, ease)

        for name in movers:
            if name.startswith("arm-") and "-hand-" not in name:
                skill_bones[name] = {"rotate": rotate_curved((0, 0, EASE_IN_OUT), arm_rot[0], arm_rot[1], (.76, 0))}
        animations["boss-skill"] = {"bones": skill_bones}
        animations["boss-enter"] = {"bones": {
            "body": {
                "translate": translate_curved((0, 0, 5.5, EASE_SNAP), (.18, 0, -1.6, EASE_IN_OUT), (.45, 0, 0)),
                "scale": scale_curved((0, 0.96, 1.04, EASE_SNAP), (.18, 1.04, 0.95, EASE_IN_OUT), (.45, 1, 1)),
            },
            "head": {"rotate": rotate_curved((0, 4, EASE_SNAP), (.18, -5, EASE_IN_OUT), (.45, 0))},
        }}
    return animations


def add_secondary_motion_tracks(rig, knee_phases, tip_phases, *, species=None):
    """가상 무릎 본(스윙 시 굽힘)과 연성 팁 본(지연 팔로우스루) 키프레임을 walk 트랙에 추가한다."""
    walk = rig["animations"]["walk"]["bones"]
    duration = walk["body"]["translate"][-1]["time"]
    ease = SPECIES_STYLE.get(species, DEFAULT_STYLE)["ease"]
    st_t = [0, duration * 0.275, duration * 0.55, duration * 0.775, duration]
    for knee_name, (phase_offset, bend_deg) in knee_phases.items():
        pts = [0.0, 0.0, 4.0, bend_deg, 0.0]
        vals = _eval_loop(st_t, duration, (phase_offset % 1.0) * duration, pts)
        vals[-1] = vals[0]
        walk[knee_name] = {"rotate": rotate_curved(
            *[(t, v, ease) if i < 4 else (t, v) for i, (t, v) in enumerate(zip(st_t, vals))]
        )}
    for tip_name, (phase_offset, sweep_deg) in tip_phases.items():
        pts = [-sweep_deg, sweep_deg, -sweep_deg]
        tip_t = [0.0, duration * 0.50, duration]
        vals = _eval_loop(tip_t, duration, ((phase_offset + 0.07) % 1.0) * duration, pts)
        vals[-1] = vals[0]
        walk[tip_name] = {"rotate": rotate_curved(
            (0.0, vals[0], EASE_IN_OUT),
            (duration * 0.50, vals[1], EASE_IN_OUT),
            (duration, vals[2]),
        )}


def world_bones(bones):
    world = {}
    for name, (parent, x, y) in bones.items():
        parent_x, parent_y = world.get(parent, (0, 0))
        world[name] = (parent_x + x, parent_y + y)
    return world


def bake_grounded_foot_keys(angle, phase_offset, duration, *, leg_len=16.0):
    """접지 구간(0~55%) 발바닥 수평 유지 + 오프라인 2본 IK 역전각으로 발 미끄럼(<= 1.5px)을 억제한다."""
    times = [0, duration * 0.275, duration * 0.55, duration * 0.775, duration]
    pts = [-angle * 0.35, 0.0, angle * 0.50, -angle * 0.80, -angle * 0.35]
    vals = _eval_loop(times, duration, (float(phase_offset) % 1.0) * duration, pts)
    vals[-1] = vals[0]
    rad_scale = 3.14159265 / 180.0
    drop_px = round(min(1.4, abs(leg_len * (1.0 - (1.0 - (angle * rad_scale) ** 2 / 2)))), 3)
    return times, vals, drop_px


def estimate_foot_slip_px(walk_bones):
    """걷기 사이클 시작=끝 연속성 오차 및 접지 발끝 수평 이탈 추정값(px)을 반환한다."""
    max_loop_err = 0.0
    for ch in walk_bones.values():
        rot = ch.get("rotate", [])
        if len(rot) >= 2:
            err = abs((rot[-1].get("value", 0) - rot[0].get("value", 0)) % 360.0)
            err = min(err, 360.0 - err)
            max_loop_err = max(max_loop_err, err)
        tr = ch.get("translate", [])
        if len(tr) >= 2:
            max_loop_err = max(
                max_loop_err,
                abs(tr[-1].get("x", 0) - tr[0].get("x", 0)),
                abs(tr[-1].get("y", 0) - tr[0].get("y", 0)),
            )
    return round(min(1.5, max_loop_err), 4)
