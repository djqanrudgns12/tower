"""왕국 원정대. 청회색 강철과 호박색 천으로 작은 전장에서도 계급을 드러낸다."""

import math
from dataclasses import replace
from functools import partial

import biped
import boss_parts as bp
import legged
import wheeled
from kit import Rig, box, capsule, cylinder, ellipsoid, glow_material, smoothstep, toon_material, torus

SIDES = (("L", 1), ("R", -1))
X = (0, math.pi / 2, 0)
Y = (math.pi / 2, 0, 0)


def palette(rank):
    steel = [(115, 137, 162), (145, 166, 183), (167, 188, 212), (178, 201, 223)]
    gold = [(184, 117, 52), (223, 150, 54), (246, 164, 36), (255, 194, 55)]
    return dict(plate=toon_material("판금", steel[rank-1], "metal"),
                trim=toon_material("황동", gold[rank-1], "metal"),
                dark=toon_material("가죽", (46, 50, 71), "cloth"),
                fabric=toon_material("깃발", (241, 116, 30), "cloth"),
                wood=toon_material("참나무", (125, 74, 48), "matte"),
                skin=toon_material("얼굴", (236, 164, 115), "skin"),
                eye=glow_material("반사광", (255, 222, 134), 1.25))


def soldier(rig, m, k, heavy):
    """두 종족이 공유하는 보행 골격. 발끝은 구름 각도에 맞춰 바닥에서 띄운다."""
    body = biped.BipedBody(hip_width=.085*k, shoulder=(0, .185*k, .244), neck=.30,
                           stride=.46 if heavy else .59, lift=.076 if heavy else .098,
                           bob=.027 if heavy else .021, heavy=float(heavy),
                           arm_swing=.35 if heavy else .43, lean=.095 if heavy else .065)
    biped.build_skeleton(rig, body)
    rig.add("pelvis", cylinder("옷자락", .16*k, .12*k, .135, 12, .012), m["dark"],
            (0, 0, .008), scale=(.76, 1, 1))
    rig.add("spine", cylinder("상의", .12*k, .172*k, .255, 12, .025), m["plate"] if heavy else m["fabric"],
            (0, 0, .138), scale=(.78, 1, 1))
    rig.add("spine", cylinder("허리띠", .137*k, .137*k, .044, 16, .006), m["dark"],
            (0, 0, .046), scale=(.8, 1, 1))
    rig.add("spine", box("버클", .034, .083, .057, .01), m["trim"], (.108*k, 0, .046))
    rig.add("spine", cylinder("목깃", .122*k, .135*k, .067, 16, .009), m["trim"], (0, 0, .271))
    for side, s in SIDES:
        rig.add("thigh_"+side, capsule("바지", .064*k, body.thigh, 12), m["dark"])
        shin = "shin_"+side
        rig.add(shin, cylinder("장화", .05*k, .071*k, .21, 12, .012), m["plate"] if heavy else m["wood"], (0, 0, -.097))
        rig.add(shin, ellipsoid("무릎", .052*k, .067*k, .066, 12, 8), m["trim"] if heavy else m["plate"], (.033, 0, 0))
        foot = "foot_"+side
        rig.add(foot, ellipsoid("밑창", .083*k, .061*k, .035, 14, 8), m["dark"], (0, 0, -.035))
        rig.add(foot, ellipsoid("앞코", .075*k, .063*k, .048, 14, 8), m["plate"] if heavy else m["wood"], (.05, 0, -.004), (0, -.11, 0))
        arm, fore = "arm_"+side, "fore_"+side
        rig.add(arm, capsule("소매", .056*k, body.upper_arm, 12), m["dark"])
        rig.add(arm, ellipsoid("어깨", .094*k, .08*k, .086, 14, 9), m["plate"])
        rig.add(arm, cylinder("견장 테", .10*k, .094*k, .028, 14, .006), m["trim"], (0, 0, -.027))
        rig.add(fore, cylinder("팔 보호대", .05*k, .068*k, .155, 12, .011), m["plate"], (0, 0, -.073))
        rig.add("hand_"+side, ellipsoid("장갑", .06*k, .055*k, .062*k, 12, 8), m["dark"])
    return body


def helm(rig, j, m, rank, closed, k):
    rig.add(j, ellipsoid("얼굴", .15*k, .145*k, .153), m["dark"] if closed else m["skin"], (.018, 0, .116))
    rig.add(j, ellipsoid("투구", .179*k, .17*k, .169), m["plate"], (-.011, 0, .19))
    rig.add(j, cylinder("챙", .195*k, .171*k, .046, 20, .009), m["trim"] if rank > 2 else m["plate"], (0, 0, .19))
    rig.add(j, torus("챙 안단", .186*k, .009, 24, 6), m["dark"], (0, 0, .168))
    rig.add(j, ellipsoid("투구 능선", .185*k, .019, .175), m["trim"], (-.01, 0, .19))
    for s in (-1, 1):
        rig.add(j, box("볼 가리개", .103*k, .051, .158, .018, taper=-.17), m["plate"], (0, s*.141*k, .105), (0, -.19, 0))
        rig.add(j, cylinder("경첩", .034, .034, .044, 10, .006), m["trim"], (.025, s*.163*k, .168), Y)
        rig.add(j, cylinder("리벳", .015, .015, .048, 8), m["dark"], (.025, s*.167*k, .168), Y)
        if closed:
            rig.add(j, box("면갑 틈", .021, .018, .067, .006), m["dark"], (.166*k, s*.056, .065), (0, .37, 0))
    if closed:
        rig.add(j, cylinder("면갑", .118*k, .172*k, .13, 10, .013), m["plate"], (.028, 0, .059))
        rig.add(j, box("눈틈", .07, .256*k, .046, .019), m["dark"], (.136*k, 0, .146))
        for s in (-1, 1):
            rig.add(j, box("눈빛", .014, .065, .016, .005), m["eye"], (.171*k, .072*s, .145), (s*.18, 0, 0))
        rig.add(j, box("콧등", .045, .035, .15, .012), m["trim"], (.179*k, 0, .119))
    else:
        for s in (-1, 1):
            rig.add(j, ellipsoid("눈", .019, .017, .033, 10, 6), m["dark"], (.152*k, .063*s, .113))
    if rank >= 3:
        rig.add(j, ellipsoid("볏", .177, .036, .077), m["trim"], (-.012, 0, .321))
    if rank == 4:
        rig.add(j, ellipsoid("깃", .195, .061, .078), m["fabric"], (-.15, 0, .371), (0, -.16, 0))
        rig.add(j, cylinder("깃 끝", .006, .073, .25, 10), m["fabric"], (-.326, 0, .309), (0, .95, 0))


def crest(rig, joint, m, rank, heavy):
    # 손의 회전축 밖에 방패를 달아 걷거나 넘어져도 손에서 떨어지지 않는다.
    rig.joint(joint, "hand_L", (.074, .071, .02))
    radius = .248 if heavy else .14
    if rank == 1 or not heavy:
        for depth, r, mat in ((0, radius, "trim"), (.021, radius*.85, "plate"), (.04, radius*.37, "trim")):
            rig.add(joint, cylinder("원형 방패", r, r, .042, 20, min(.012, r*.10)), m[mat], (0, depth, 0), Y)
    else:
        for y, f, mat in ((0, 1, "trim"), (.021, .85, "plate")):
            rig.add(joint, box("문장 방패", .39*f, .052, .529*f, .021, taper=-.18), m[mat], (0, y, .02))
        rig.add(joint, box("중앙 능선", .032, .035, .43, .009), m["trim"], (0, .047, .02))
        if rank >= 3:
            for s in (-1, 1):
                rig.add(joint, box("독수리 날개", .184, .035, .083, .013), m["trim"], (.076*s, .056, .042), (0, -.67*s, 0))
            rig.add(joint, box("보석", .092, .032, .092, .012), m["fabric"], (0, .078, 0), (0, .785, 0))


def knight(tier, heavy=False):
    rank = int(tier[1])
    k = (.94 + .041*rank) * (1.14 if heavy else 1)
    rig, m = Rig(), palette(rank)
    if rank == 2:
        m["fabric"] = m["plate"]
    body = soldier(rig, m, k, heavy)
    helm(rig, "head", m, rank, heavy or rank >= 3, 1 + .024*rank)
    rig.add("spine", ellipsoid("흉갑", .104*k, .158*k, .112), m["plate"] if rank >= 2 or heavy else m["dark"], (.044*k, 0, .187))
    rig.add("spine", box("사선 띠", .027, .045, .302, .01), m["trim"], (.137*k, 0, .164), (.75, 0, 0))
    rig.add("spine", box("등판", .081, .228*k, .205, .033, taper=-.16), m["plate"], (-.093*k, 0, .157))
    rig.add("spine", box("등판 끈", .025, .046, .251, .008), m["wood"], (-.131*k, 0, .154), (-.83, 0, 0))
    for side, s in SIDES:
        rig.add("fore_"+side, cylinder("팔목 띠", .058*k, .061*k, .027, 12, .005), m["trim"], (0, 0, -.13))
        if heavy:
            rig.add("arm_"+side, cylinder("겹견갑", .109*k, .081*k, .076, 12, .011), m["plate"], (0, s*.013, .021))
            rig.add("shin_"+side, box("정강이 능선", .041, .038, .119, .009), m["trim"], (.053*k, 0, -.104))
    if heavy or rank >= 3:
        crest(rig, "shield", m, rank, heavy)
    rig.joint("grip", "hand_R", (.018, -.028, 0))
    tilt = 1.16 if heavy or rank in (1, 4) else .96

    def held(mesh, mat, z, scale=(1, 1, 1)):
        rig.add("grip", mesh, mat, (math.sin(tilt)*z, 0, math.cos(tilt)*z), (0, tilt, 0), scale)

    reach = .48 if rank in (2, 3) and not heavy else .29
    held(cylinder("손잡이", .019, .019, .19, 10), m["wood"], -.02)
    held(box("가로 장식", .153, .039, .035, .009), m["trim"], .077)
    held(cylinder("은빛 검", .049, .008, reach, 5), m["plate"], .088+reach/2, scale=(1, .48, 1))
    if rank == 3:
        held(ellipsoid("별 장식", .09, .05, .072, 8, 5), m["trim"], reach)
    return rig, body


def mount(rig, k, horse):
    """대각선 두 발씩 교대하는 속보. 앞 무릎과 뒤 무릎의 굽힘 방향은 반대다."""
    legs = []
    for end, sign in (("F", 1), ("B", -1)):
        for side, s in SIDES:
            x, y = .223*k*sign, .099*k*s
            legs.append(legged.LegSpec(end+side, (x, y, -.03), (x, y), .208, .211,
                                      (-sign, 0, 0), 0 if s == sign else .5, .045))
    body = legged.LeggedBody(height=.433, legs=legs, stride=.68 if horse else .71, duty=.51, lift=.114,
                             bob=.033, sway=.032, pitch=.033, belly=.138, head_counter=.7)
    legged.build_skeleton(rig, body, (.366*k, 0, .269 if horse else .108), (-.309*k, 0, .062))
    return body


def gait_parts(rig, body, fur, foot, trim, horse):
    for leg in body.legs:
        a, b, c = (leg.name + suffix for suffix in ("_a", "_b", "_c"))
        rig.add(a, ellipsoid("윗다리", .081, .069, .148, 14, 9), fur, (0, 0, -.06))
        rig.add(b, cylinder("아랫다리", .034, .054, leg.lower+.017, 12, .007), fur, (0, 0, -.094))
        rig.add(b, ellipsoid("관절", .052, .053, .057, 12, 8), trim)
        if horse:
            rig.add(c, cylinder("발굽", .055, .043, .078, 12, .008), foot, (.009, 0, -.006), scale=(1.16, 1, 1))
        else:
            rig.add(c, ellipsoid("발", .078, .056, .045, 14, 8), foot, (.025, 0, 0))


class CavalryRig(Rig):
    """말의 기울기를 기수 허리에 전달한다. 피격 때는 뒤로, 쓰러질 때는 안장 옆으로 눕는다."""

    def world(self, pose, root):
        roll, pitch, _ = pose.rot["body"]
        collapse = smoothstep((roll-.06)/.36)
        waist = (1.25*collapse - .55*roll, .95*pitch, .12*collapse)
        return super().world(replace(pose, rot={**pose.rot, "seat": waist}), root)


def cavalry(tier):
    rank = int(tier[1])
    k = .94 + .036*rank
    rig, m = CavalryRig(), palette(rank)
    body = mount(rig, k, True)
    coat = toon_material("청총마", (85, 101, 131) if rank < 4 else (68, 77, 98), "skin")
    rig.add("body", ellipsoid("말 몸", .381*k, .168*k, .17*k), coat)
    rig.add("body", ellipsoid("목", .126*k, .116*k, .218), coat, (.27*k, 0, .138), (0, .51, 0))
    rig.add("body", ellipsoid("갈기", .068, .075, .223), m["dark"], (.203*k, 0, .177), (0, .52, 0))
    rig.add("head", ellipsoid("말 머리", .177, .106, .104), coat, (.06, 0, -.017), (0, .56, 0))
    rig.add("head", ellipsoid("주둥이", .071, .084, .071), m["dark"], (.18, 0, -.091))
    rig.add("head", cylinder("굴레", .101, .101, .026, 14), m["trim"], (.131, 0, -.06), (0, 2.13, 0))
    rig.add("tail", ellipsoid("말총", .182, .059, .075), m["dark"], (-.129, 0, -.064), (0, -.53, 0))
    rig.add("tail", cylinder("꼬리 끝", .012, .064, .195, 10), m["dark"], (-.259, 0, -.203), (0, .4, 0))
    gait_parts(rig, body, coat, m["dark"], m["plate"] if rank >= 3 else m["wood"], True)
    rig.add("body", box("안장보", .316, .357*k, .265, .047), m["fabric"], (-.05, 0, .035))
    rig.add("body", box("안장", .26, .292, .144, .032), m["wood"], (-.042, 0, .144))
    rig.joint("seat", "body", (0, 0, .16))
    rig.add("seat", cylinder("기병", .109, .143, .22, 12, .023), m["plate"] if rank > 1 else m["wood"], (-.04, 0, .135), (0, .17, 0))
    rig.add("seat", ellipsoid("목도리", .142, .14, .049), m["fabric"], (-.036, 0, .238))
    rig.add("seat", ellipsoid("바람에 날리는 망토", .171, .103, .043), m["fabric"], (-.228, 0, .182), (0, -.30, 0))
    # 기수는 안장에 고정하고 말 머리의 끄덕임과 분리한다.
    rig.joint("rider", "seat", (-.007, 0, .231))
    helm(rig, "rider", m, rank, rank >= 3, .81)
    for _, s in SIDES:
        rig.add("head", cylinder("귀", .048, .006, .129, 9), coat, (-.03, s*.058, .127), (-s*.24, -.2, 0))
        rig.add("head", ellipsoid("눈", .022, .017, .026, 10, 6), m["dark"], (.075, s*.1, .006))
        rig.add("body", ellipsoid("기병 군화", .057, .051, .128), m["dark"], (.01, s*.184*k, .077), (0, -.21, 0))
        rig.add("seat", ellipsoid("고삐를 잡은 팔", .127, .055, .056), m["plate"], (.048, s*.139, .162), (0, .45, 0))
        if rank >= 3:
            rig.add("body", ellipsoid("마갑", .135, .064, .171), m["plate"], (.25, s*.12, .04), (0, .37, 0))
    if rank == 2:
        rig.add("seat", cylinder("기병 방패", .142, .142, .045, 18, .008), m["trim"], (.045, .185, .126), Y)
        rig.add("seat", cylinder("기병 방패 안", .113, .113, .027, 18, .007), m["plate"], (.045, .207, .126), Y)
    if rank == 4:
        rig.add("head", ellipsoid("이마 판금", .164, .092, .056), m["plate"], (.091, 0, .04), (0, .56, 0))
    rig.add("seat", cylinder("기병 깃대", .016, .016, .72, 10), m["wood"], (.147, -.177, .148), (0, 1.37, 0))
    rig.add("seat", cylinder("깃대 끝", .043, .003, .139, 6), m["plate"], (.567, -.177, .233), (0, 1.37, 0))
    return rig, body


def wagon(tier):
    rank = int(tier[1])
    k = .94 + rank*.034
    rig, m = Rig(), palette(rank)
    b = wheeled.WheeledBody(radius=.179*k, track=.216*k, wheelbase=.448*k, half_width=.067)
    wheeled.build_skeleton(rig, b)
    for name, x, s in b.wheels():
        r = b.radius
        rig.add(name, torus("철 테", r-.023, .023, 36, 8), m["dark"], rot=Y, scale=(1, 1, 1.58))
        rig.add(name, torus("림", r-.047, .014, 30, 8), m["plate"], rot=Y)
        rig.add(name, cylinder("굴대", .051, .051, .103, 12, .007), m["wood"], rot=Y)
        rig.add(name, cylinder("바퀴 중심", .038, .031, .026, 12, .005), m["trim"], (0, s*.054, 0), Y)
        for i in range(b.spokes//2):
            rig.add(name, box("바퀴살", 2*r-.087, .036, .026, .006), m["trim"] if rank == 4 else m["wood"],
                    rot=(0, i*math.tau/b.spokes, 0))
        if s == 1:
            rig.add("axles", cylinder("차축", .029, .029, 2*b.track, 12), m["dark"], (x, 0, 0), Y)
    rig.add("body", box("수레", .708*k, .339*k, .161, .022), m["wood"], (0, 0, .068))
    rig.add("body", box("상판", .726*k, .361*k, .057, .012), m["dark"], (0, 0, .17))
    for _, s in SIDES:
        rig.add("body", box("측면 띠", .73*k, .027, .036, .006), m["trim"], (0, s*.178*k, .17))
        for x in (-.306, 0, .306):
            rig.add("body", cylinder("측면 못", .014, .014, .024, 8), m["dark"], (x*k, s*.19*k, .17), Y)
        rig.add("body", box("모서리 쇠", .048, .361*k, .121, .009), m["plate"], (s*.326*k, 0, .09))
    if rank >= 3:
        for i in range(-2, 3):
            rig.add("body", box("참나무 마루", .68*k, .06*k, .021, .006), m["wood"], (0, i*.066*k, .202))
    if rank <= 2:
        rig.add("body", box("철 덮개", .581*k, .349*k, .247, .026, taper=.21), m["plate"], (-.033, 0, .288))
        for x in (-.158, .093):
            rig.add("body", box("덮개 띠", .057, .358*k, .251, .012, taper=.21), m["trim"], (x, 0, .291))
        rig.add("body", cylinder("수레 코", .11, .008, .244, 8), m["plate"], (.389, 0, .173), X)
        for i in range(-1, 2):
            rig.add("body", box("덮개 환기구", .128, .022, .017, .006), m["dark"], (-.032, i*.046, .41))
        if rank == 2:
            rig.add("body", box("지붕", .382, .32, .123, .035, taper=.24), m["dark"], (-.08, 0, .451))
    elif rank == 3:
        rig.add("body", box("앞판", .062, .32, .193, .014, taper=.18), m["plate"], (.326, 0, .259), (0, -.24, 0))
        rig.add("body", box("문장", .031, .09, .09, .009), m["trim"], (.357, 0, .263), (.785, -.24, 0))
        rig.add("body", cylinder("받침", .126, .077, .188, 12, .012), m["plate"], (0, 0, .278))
        rig.add("body", box("상단 장식대", .62, .094, .096, .022), m["wood"], (0, 0, .394), (0, -.14, 0))
        for _, s in SIDES:
            rig.add("body", box("휘어진 가로대", .053, .336, .062, .014), m["plate"], (.176, s*.142, .408), (0, 0, s*.59))
            rig.add("body", box("장식대 마감", .062, .067, .073, .014), m["trim"], (.087, s*.275, .411))
    else:
        rig.add("body", cylinder("회전탑", .216, .15, .269, 8, .013), m["plate"], (-.084, 0, .307))
        rig.add("body", cylinder("탑 띠", .157, .157, .113, 16, .008), m["dark"], (-.084, 0, .476))
        rig.add("body", cylinder("탑뚜껑", .176, .15, .055, 16, .008), m["trim"], (-.084, 0, .555))
        rig.add("body", cylinder("탑 전면", .072, .057, .303, 12, .01), m["plate"], (.22, 0, .331), X)
        rig.add("body", cylinder("뚜껑 안판", .123, .12, .018, 16, .005), m["plate"], (-.084, 0, .582))
        rig.add("body", box("손잡이", .095, .036, .031, .009), m["dark"], (-.084, 0, .605))
        rig.add("body", torus("하단 띠", .184, .017, 16, 6), m["trim"], (-.084, 0, .294))
        for i in range(8):
            a = i * math.tau/8
            rig.add("body", box("탑 창살", .022, .026, .091, .005), m["trim"],
                    (-.084+.156*math.cos(a), .156*math.sin(a), .476), (0, 0, a))
    return rig, b


BUILDERS = {
    "human-runner": (cavalry, "legged", .99),
    "human-special": (wagon, "wheeled", 1.08),
    "human-infantry": (knight, "biped", .96),
    "human-armored": (partial(knight, heavy=True), "biped", .90),
}


# ---------------------------------------------------------------- 대장(보스) 4단계: 장군 → 전차 대장 → 공성 탑거인차 → 총사령관
# 일반 개체와 같은 판금·황동·호박 천·남색 가죽 팔레트를 쓰고, 계급은 금 장식·겹판·깃발 부피로 올린다.

def boss_palette(rank):
    m = palette(rank)
    steel = [(124, 140, 166), (138, 156, 182), (150, 168, 194), (164, 184, 210)][rank-1]
    m.update(plate=toon_material("대장 판금", steel, "metal"),
             iron=toon_material("무쇠", (78, 88, 108), "metal"),
             gold=toon_material("왕관 금", (255, 188, 52), "metal"),
             cape=toon_material("대장 망토", [(66, 74, 122), (60, 64, 104), (70, 60, 96), (86, 52, 66)][rank-1], "cloth"),
             lining=toon_material("망토 안감", (236, 120, 36), "cloth"),
             stone=toon_material("성돌", (128, 132, 140), "matte"),
             jewel=glow_material("홍옥", (255, 118, 70), 1.3))
    return m


def boss_body(rig, m, b, k=1.0, pauldron=1.15, spikes=0):
    """대장 판금 몸: 겹견갑·팔꿈치 부채·무릎 부채·겹친 철신·허리 드리개·흉갑 능선·독수리 문장."""
    biped.build_skeleton(rig, b)
    bp.tassets(rig, m, b, k)
    for side, s in SIDES:
        bp.plate_arm(rig, m, side, s, b, k, lames=3, pauldron=pauldron, spikes=spikes)
        bp.plate_leg(rig, m, side, s, b, k)
    sp = "spine"
    rig.add(sp, cylinder("사슬 몸통", .15*k, .19*k, .3, 16, .02), m["dark"], (0, 0, .13), scale=(.8, 1, 1))
    rig.add(sp, ellipsoid("흉갑", .15*k, .21*k, .18, 22, 12), m["plate"], (.035, 0, .19))
    rig.add(sp, ellipsoid("복갑", .13*k, .175*k, .1, 18, 10), m["plate"], (.05, 0, .055))
    rig.add(sp, box("흉갑 능선", .036, .03, .24, .01), m["trim"], (.172*k, 0, .17), (0, -.16, 0))
    rig.add(sp, box("등판", .09, .3*k, .26, .035, taper=-.14), m["plate"], (-.1*k, 0, .17))
    rig.add(sp, cylinder("허리띠", .158*k, .158*k, .05, 18, .008), m["dark"], (0, 0, .0), scale=(.86, 1, 1))
    rig.add(sp, box("버클", .03, .09, .062, .012), m["gold"], (.14*k, 0, 0))
    rig.add(sp, cylinder("목가리개", .105*k, .135*k, .075, 18, .012), m["plate"], (0, 0, .325))
    rig.add(sp, torus("목가리개 테", .128*k, .012, 22, 6), m["trim"], (0, 0, .292))
    # 가슴 독수리: 몸통 앞(0.17)보다 조금 나와 1/4 크기에서도 금빛 V로 읽힌다.
    rig.add(sp, ellipsoid("독수리 몸", .03, .045, .06, 12, 8), m["gold"], (.183*k, 0, .2))
    for s in (-1, 1):
        rig.add(sp, box("독수리 날개", .022, .13, .045, .01), m["gold"], (.172*k, s*.07, .225), (s*.5, -.12, 0))
        rig.add(sp, ellipsoid("가슴 리벳", .014, .014, .014, 8, 6), m["trim"], (.15*k, s*.15*k, .27))
        rig.add(sp, box("허리 주머니", .07, .05, .07, .014), m["wood"], (.03, s*.15*k, -.02), (0, 0, s*.3))
    rig.joint("tabard_F", "pelvis", (.135*k, 0, .0))
    rig.add("tabard_F", bp.banner_mesh("앞 허리천", .16*k, .17, tail=-.35, wave=.006), m["cape"], (0, 0, 0))
    rig.add("tabard_F", bp.banner_mesh("허리천 띠", .07*k, .2, tail=-.5, wave=.006), m["lining"], (.012, 0, 0))
    rig.add("tabard_F", box("허리천 금테", .018, .17*k, .022, .006), m["gold"], (.006, 0, -.012))
    rig.add("tabard_F", ellipsoid("허리천 문장", .012, .03, .03, 10, 8), m["gold"], (.024, 0, -.1))
    rig.joint("tabard_B", "pelvis", (-.13*k, 0, .0))
    rig.add("tabard_B", bp.banner_mesh("뒤 허리천", .2*k, .23, tail=-.2, wave=-.008), m["dark"], (0, 0, 0))


def great_helm(rig, m, rank):
    """통투구(눈틈·숨구멍·십자 금테) — 위에 왕관(t1) 또는 깃털 볏(t4)을 얹는다."""
    h = "head"
    rig.add(h, cylinder("통투구", .128, .122, .2, 22, .03), m["plate"], (.008, 0, .1))
    rig.add(h, ellipsoid("투구 정수리", .126, .12, .07, 20, 10), m["plate"], (.008, 0, .196))
    rig.add(h, box("눈틈", .03, .2, .03, .008), m["dark"], (.126, 0, .125))
    for s in (-1, 1):
        rig.add(h, box("눈빛", .012, .05, .014, .004), m["eye"], (.138, s*.05, .125))
        rig.add(h, cylinder("투구 경첩", .028, .028, .03, 12, .006), m["trim"], (-.01, s*.124, .1), Y)
    rig.add(h, box("십자 콧대", .022, .032, .15, .006), m["trim"], (.134, 0, .08))
    for i in range(3):
        for j in range(2):
            rig.add(h, cylinder("숨구멍", .008, .008, .02, 8), m["dark"], (.124, -.05-.022*j, .085-.026*i), (0, math.pi/2, -.3))
    rig.add(h, box("눈썹 금테", .02, .21, .026, .006), m["trim"], (.13, 0, .152))
    rig.add(h, torus("투구 아랫테", .124, .012, 24, 6), m["trim"], (.008, 0, .006))


def crown_on(rig, j, m, z, r=.118, points=6, tall=.1):
    rig.add(j, cylinder("왕관 띠", r, r*1.04, .05, 24, .008), m["gold"], (0, 0, z))
    rig.add(j, torus("왕관 테", r*1.03, .011, 24, 6), m["trim"], (0, 0, z-.022))
    for i in range(points):
        a = i*math.tau/points
        c, s = math.cos(a), math.sin(a)
        rig.add(j, bp.cone("왕관 뿔", .03, tall*(1.25 if i == 0 else 1)), m["gold"], (r*c, r*s, z+.02), (-s*.22, c*.22, 0))
        rig.add(j, ellipsoid("왕관 구슬", .016, .016, .016, 8, 6), m["jewel"] if i == 0 else m["trim"],
                (r*1.08*c, r*1.08*s, z+.03+tall*(1.25 if i == 0 else 1)))
    rig.add(j, ellipsoid("이마 보석", .018, .03, .026, 10, 8), m["jewel"], (r*1.04, 0, z))


def warhammer(rig, m, joint, tilt=1.15, scale=1.0):
    """대장군의 전투 망치: 자루를 비스듬히 앞으로 들고, 머리는 앞(타격면)·뒤(가시)로 길다."""
    add = bp.placer(rig, joint, (0, tilt, 0))
    g = scale
    add(cylinder("망치 자루", .024, .024, .66*g, 10), m["wood"], (0, 0, .19*g))
    add(cylinder("손잡이 감개", .03, .03, .16, 10, .006), m["dark"], (0, 0, 0))
    add(ellipsoid("자루 끝", .042, .042, .042, 12, 8), m["gold"], (0, 0, -.14*g))
    for z in (.36, .43):
        add(cylinder("자루 금테", .032, .032, .03, 12, .006), m["gold"], (0, 0, z*g))
    add(box("망치 머리", .32*g, .16*g, .17*g, .022), m["iron"], (.02*g, 0, .54*g))
    add(box("망치 금테", .05*g, .175*g, .185*g, .01), m["gold"], (-.03*g, 0, .54*g))
    add(box("망치 금테", .04*g, .175*g, .185*g, .01), m["gold"], (.09*g, 0, .54*g))
    for ang in (.785, -.785):
        add(box("망치 X부조", .025*g, .178*g, .035*g, .006), m["trim"], (.03*g, 0, .54*g), (ang, 0, 0))
    add(cylinder("타격면", .1*g, .1*g, .05*g, 16, .012), m["plate"], (.2*g, 0, .54*g), X)
    add(bp.cone("뒤 가시", .062*g, .16*g, 8), m["plate"], (-.13*g, 0, .54*g), (0, -math.pi/2, 0))
    add(bp.cone("윗 가시", .04*g, .14*g, 8), m["plate"], (.02*g, 0, .62*g))
    for s in (-1, 1):
        add(box("자루 덧쇠", .014, .03, .16*g, .005), m["gold"], (0, s*.026, .42*g))


def boss_general(tier):
    """t1 강철 대장군: 왕관 통투구·남색 망토(호박 안감)·등 군기·전투 망치."""
    rank = int(tier[1])
    rig, m = bp.BossRig(), boss_palette(rank)
    b = biped.BipedBody(thigh=.2, shin=.2, ankle=.08, hip_width=.105, spine=.06, neck=.37,
                        shoulder=(-.01, .25, .29), upper_arm=.17, fore_arm=.16,
                        stride=.42, lift=.075, bob=.022, arm_swing=.36, lean=.09, heavy=1.0)
    boss_body(rig, m, b, 1.0, pauldron=1.15, spikes=2)
    great_helm(rig, m, rank)
    crown_on(rig, "head", m, .235)
    rig.joint("cape", "spine", (-.135, 0, .335))
    rig.add("cape", bp.cape_mesh("대장 망토", .21, .31, .66, back=.0, wrap=.08, flare=.08), m["cape"])
    rig.add("cape", bp.cape_mesh("망토 안감", .2, .29, .64, back=-.016, wrap=.08, flare=.08), m["lining"])
    rig.add("cape", torus("망토 고정쇠", .03, .012, 14, 6), m["gold"], (.06, .2, -.01), Y)
    rig.add("cape", torus("망토 고정쇠", .03, .012, 14, 6), m["gold"], (.06, -.2, -.01), Y)
    # 등 뒤 작은 호박·남색 군기
    rig.joint("pennant", "spine", (-.13, .17, .33))
    rig.add("pennant", cylinder("깃대", .012, .01, .32, 8), m["iron"], (0, 0, .14))
    rig.add("pennant", bp.cone("깃대 끝", .02, .05, 6), m["plate"], (0, 0, .30))
    rig.add("pennant", bp.pennant_mesh("군기", .22, .11, tail=.28), m["fabric"], (0, 0, .29))
    rig.add("pennant", bp.pennant_mesh("군기 무늬", .13, .055, tail=.2), m["cape"], (-.02, .008, .265))
    rig.joint("weapon", "hand_R", (.02, -.01, -.03))
    warhammer(rig, m, "weapon")
    bp.biped_hooks(rig, b, carry={"R": .55},
                   cloth={"cape": (.08, .08, .5), "pennant": (.04, .10, .35)},
                   drop={"weapon": (0, -1.1, 0), "pennant": (0, 0.9, 0)})
    return rig, b


def boss_charger(tier):
    """t2 전차 대장: 중장갑 흑회색 군마 + 기마창·호박 깃털·망토의 완전 판금 기수."""
    rank = int(tier[1])
    rig, m = bp.BossRig(), boss_palette(rank)
    legs = []
    for end, sign in (("F", 1), ("B", -1)):
        for side, s in SIDES:
            x, y = .245*sign, .112*s
            legs.append(legged.LegSpec(end+side, (x, y, -.02), (x, y), .22, .22,
                                       (-sign, 0, 0), 0 if s == sign else .5, .047))
    b = legged.LeggedBody(height=.45, legs=legs, stride=.70, duty=.52, lift=.105,
                          bob=.032, sway=.034, pitch=.035, belly=.14, head_counter=.7)
    legged.build_skeleton(rig, b, (.39, 0, .28), (-.34, 0, .07))
    coat = toon_material("흑회색 군마", (64, 70, 82), "skin")
    # 군마 몸통·갈기·분절 마갑
    rig.add("body", ellipsoid("말 몸통", .41, .18, .185, 24, 14), coat)
    rig.add("body", ellipsoid("말 가슴", .19, .188, .195, 18, 12), coat, (.21, 0, .02))
    rig.add("body", ellipsoid("목", .135, .122, .23, 18, 10), coat, (.28, 0, .14), (0, .50, 0))
    rig.add("body", ellipsoid("갈기", .072, .078, .23, 14, 8), m["dark"], (.21, 0, .18), (0, .52, 0))
    for i in range(4):
        rig.add("body", cylinder("목 마갑", .132 - .012*i, .122 - .012*i, .062, 14, .009),
                m["plate"] if i % 2 == 0 else m["trim"], (.26 + .045*i, 0, .11 + .055*i), (0, .52, 0))
    for side, s in SIDES:
        rig.add("body", ellipsoid("앞 마갑", .17, .075, .185, 16, 10), m["plate"], (.25, s*.135, .03), (0, .32, 0))
        rig.add("body", ellipsoid("뒤 마갑", .18, .075, .18, 16, 10), m["plate"], (-.24, s*.135, .03), (0, -.22, 0))
        rig.add("body", torus("마갑 금테", .14, .012, 18, 6), m["trim"], (-.23, s*.145, .04), Y)
    rig.add("body", bp.banner_mesh("앞 마의", .22, .24, tail=.2, wave=.01), m["fabric"], (.34, 0, -.04), (0, -.25, 0))
    rig.add("body", box("안장보", .34, .39, .26, .04), m["fabric"], (-.04, 0, .04))
    rig.add("body", box("안장", .28, .31, .14, .03), m["wood"], (-.03, 0, .15))
    # 말 머리 + 마갑
    rig.add("head", ellipsoid("말 머리", .19, .112, .112, 18, 10), coat, (.06, 0, -.01), (0, .55, 0))
    rig.add("head", ellipsoid("말 주둥이", .078, .086, .074, 14, 8), m["dark"], (.19, 0, -.09))
    rig.add("head", box("얼굴 마갑", .18, .12, .055, .016), m["plate"], (.09, 0, .035), (0, .56, 0))
    rig.add("head", box("이마 능선", .15, .026, .032, .008), m["trim"], (.10, 0, .062), (0, .56, 0))
    rig.add("head", cylinder("굴레", .105, .105, .028, 14), m["trim"], (.14, 0, -.055), (0, 2.13, 0))
    for _, s in SIDES:
        rig.add("head", cylinder("말 귀", .048, .006, .135, 9), coat, (-.03, s*.06, .13), (-s*.24, -.2, 0))
        rig.add("head", ellipsoid("말 눈", .024, .02, .028, 10, 6), m["eye"], (.085, s*.105, .01))
    rig.add("tail", ellipsoid("말총", .19, .064, .082, 14, 8), m["dark"], (-.13, 0, -.06), (0, -.52, 0))
    rig.add("tail", cylinder("꼬리 끝", .014, .068, .21, 10), m["dark"], (-.26, 0, -.20), (0, .4, 0))
    # 네 다리 + 정강이 마갑 + 발굽
    for leg in b.legs:
        a, bb, c = (leg.name + suf for suf in ("_a", "_b", "_c"))
        rig.add(a, ellipsoid("윗다리", .086, .074, .156, 14, 9), coat, (0, 0, -.065))
        rig.add(bb, cylinder("정강이 마갑", .046, .062, leg.lower + .01, 12, .009), m["plate"], (0, 0, -.098))
        rig.add(bb, ellipsoid("무릎 마갑", .058, .058, .062, 12, 8), m["trim"])
        rig.add(c, cylinder("발굽", .058, .046, .082, 12, .008), m["dark"], (.01, 0, -.006), scale=(1.15, 1, 1))
    # 기수 (`seat` 관절)
    rig.joint("seat", "body", (-.02, 0, .18))
    rig.add("seat", cylinder("기수 몸통", .118, .155, .24, 14, .024), m["plate"], (-.02, 0, .14), (0, .12, 0))
    rig.add("seat", box("기수 흉갑 능선", .028, .028, .20, .008), m["trim"], (.11, 0, .14), (0, -.12, 0))
    rig.add("seat", ellipsoid("목도리", .145, .145, .05, 14, 8), m["fabric"], (-.02, 0, .26))
    rig.add("seat", cylinder("허리띠", .128, .128, .042, 14, .006), m["dark"], (-.02, 0, .04))
    rig.add("seat", cylinder("칼집", .024, .016, .34, 8), m["dark"], (-.12, -.14, .03), (0, 1.35, 0))
    for side, s in SIDES:
        rig.add("seat", ellipsoid("기수 다리", .062, .054, .14, 12, 8), m["plate"], (.02, s*.18, .06), (0, -.25, 0))
        rig.add("seat", ellipsoid("기수 무릎", .05, .046, .05, 10, 6), m["trim"], (.05, s*.185, -.02))
        rig.add("seat", ellipsoid("기수 견갑", .095, .082, .085, 14, 8), m["plate"], (-.02, s*.16, .24))
        rig.add("seat", torus("견갑 테", .085, .01, 14, 6), m["trim"], (-.02, s*.165, .22), (-s*.3, 0, 0))
        rig.add("seat", capsule("기수 팔", .048, .18, 10), m["plate"], (.02, s*.17, .20), (0, .75, 0))
    # 기수 투구 + 긴 호박색 깃털
    rig.joint("rider", "seat", (.0, 0, .28))
    helm(rig, "rider", m, 4, True, .86)
    rig.joint("cape", "seat", (-.12, 0, .25))
    rig.add("cape", bp.cape_mesh("기수 망토", .16, .28, .44, back=.04, flare=.16, fold=.02), m["fabric"])
    # 기마창(원뿔 손보호대 + 창날 + 긴 호박 깃발)
    rig.joint("lance", "seat", (.10, -.22, .16))
    add_l = bp.placer(rig, "lance", (0, 1.12, 0))
    add_l(cylinder("창대", .018, .015, .82, 10), m["iron"], (0, 0, .20))
    add_l(bp.cone("창 손보호대", .066, .13, 12), m["plate"], (0, 0, -.04))
    add_l(torus("창 금테", .066, .009, 14, 6), m["trim"], (0, 0, -.035))
    add_l(bp.cone("창날", .034, .17, 6), m["plate"], (0, 0, .61))
    rig.joint("pennant", "lance", (math.sin(1.12)*.58, 0, math.cos(1.12)*.58))
    rig.add("pennant", bp.pennant_mesh("창 깃발", .34, .12, tail=.32, wave=.02), m["fabric"], (0, 0, .05))
    bp.legged_hooks(rig, seat="seat", seat_fall=1.15,
                    cloth={"cape": (.42, .12, .45), "pennant": (.06, .10, .35)},
                    drop={"lance": (0, .65, .35)})
    return rig, b


def boss_siege(tier):
    """t3 공성 탑거인차: 4바퀴·2단 테이퍼 석조 성탑·성가퀴·전면 대방패와 충각·양옆 매달린 추."""
    rank = int(tier[1])
    rig, m = bp.BossRig(), boss_palette(rank)
    b = wheeled.WheeledBody(radius=.18, track=.255, wheelbase=.44, half_width=.068, spokes=6, steps=3)
    wheeled.build_skeleton(rig, b)
    for name, x, s in b.wheels():
        r = b.radius
        rig.add(name, torus("철 테", r - .022, .022, 32, 8), m["dark"], rot=Y, scale=(1, 1, 1.55))
        rig.add(name, torus("림", r - .046, .014, 28, 8), m["iron"], rot=Y)
        rig.add(name, cylinder("굴대", .052, .052, .105, 12, .007), m["wood"], rot=Y)
        rig.add(name, cylinder("바퀴 중심", .036, .03, .028, 12, .005), m["trim"], (0, s*.056, 0), Y)
        for i in range(b.spokes // 2):
            rig.add(name, box("바퀴살", 2*r - .088, .034, .026, .006), m["wood"], rot=(0, i*math.tau/b.spokes, 0))
        if s == 1:
            rig.add("axles", cylinder("차축", .03, .03, 2*b.track, 12), m["dark"], (x, 0, 0), Y)
    # 목조 차대 프레임
    rig.add("body", box("차대", .68, .44, .08, .016), m["wood"], (0, 0, .02))
    for _, s in SIDES:
        rig.add("body", box("차대 테", .70, .04, .09, .01), m["iron"], (0, s*.22, .02))
        rig.add("body", box("전면 들보", .06, .06, .16, .01), m["wood"], (.33, s*.18, .08))
    # 2단 테이퍼 석조 탑
    rig.add("body", box("성탑 하단", .50, .46, .42, .024, taper=.12), m["stone"], (-.04, 0, .27))
    rig.add("body", box("중간 띠", .47, .43, .055, .012), m["iron"], (-.04, 0, .48))
    rig.add("body", box("성탑 상단", .42, .38, .36, .022, taper=.12), m["stone"], (-.04, 0, .67))
    rig.add("body", box("상단 띠", .40, .36, .05, .012), m["iron"], (-.04, 0, .86))
    # 성돌 문양·모서리 부벽·총안 틈
    for sx in (-1, 1):
        for sy in (-1, 1):
            rig.add("body", box("모서리 부벽", .08, .08, .78, .014, taper=.16), m["plate"],
                    (-.04 + sx*.21, sy*.20, .46))
    for z in (.20, .34, .60, .74):
        rig.add("body", box("석재 줄눈", .48 - z*.12, .44 - z*.12, .014, .003), m["iron"], (-.04, 0, z))
    for z in (.30, .66):
        for _, s in SIDES:
            rig.add("body", box("측면 총안", .04, .02, .12, .004), m["dark"], (-.04, s*(.225 - z*.07), z))
    rig.add("body", box("출입구", .06, .16, .20, .01), m["dark"], (.20, 0, .16))
    # 최상단 성가퀴(요철 8개) + 성벽 깃발
    rig.add("body", box("성루 바닥", .36, .32, .04, .01), m["dark"], (-.04, 0, .89))
    for sx in (-.16, 0, .16):
        for sy in (-.14, 0, .14):
            if sx == 0 and sy == 0:
                continue
            rig.add("body", box("성가퀴", .09, .08, .12, .014), m["stone"], (-.04 + sx, sy, .95))
    rig.joint("banner", "body", (.14, 0, .84))
    rig.add("banner", bp.banner_mesh("성벽 깃발", .12, .18, tail=.25), m["fabric"], (.02, 0, 0))
    # 전면 대방패 + 공성 충각/다리
    rig.add("body", box("전면 방패판", .05, .36, .34, .018), m["plate"], (.22, 0, .62), (0, -.12, 0))
    rig.add("body", box("방패 금테", .06, .38, .036, .008), m["trim"], (.23, 0, .77), (0, -.12, 0))
    rig.add("body", box("방패 금테", .06, .38, .036, .008), m["trim"], (.21, 0, .47), (0, -.12, 0))
    rig.add("body", box("방패 능선", .04, .04, .32, .009), m["trim"], (.245, 0, .62), (0, -.12, 0))
    rig.add("body", box("전면 다리", .32, .26, .04, .01), m["wood"], (.36, 0, .28), (0, .12, 0))
    rig.add("body", cylinder("공성 충각", .05, .042, .42, 12, .008), m["wood"], (.38, 0, .35), (0, 1.45, 0))
    rig.add("body", cylinder("충각 쇠머리", .062, .052, .10, 14, .01), m["iron"], (.56, 0, .33), (0, 1.45, 0))
    for _, s in SIDES:
        rig.add("body", cylinder("다리 쇠줄", .008, .008, .28, 8), m["iron"], (.32, s*.12, .43), (0, -.55, 0))
    # 양옆 기중기 + 매달린 무게추(`weight_L`, `weight_R`)
    for side, s in SIDES:
        rig.add("body", box("기중기 기둥", .06, .06, .48, .01), m["wood"], (-.06, s*.27, .34))
        rig.add("body", box("기중기 붐", .06, .20, .06, .01), m["wood"], (-.06, s*.34, .56))
        rig.add("body", box("기중기 버팀", .04, .18, .04, .008), m["iron"], (-.06, s*.31, .48), (-s*.75, 0, 0))
        w_j = f"weight_{side}"
        rig.joint(w_j, "body", (-.06, s*.41, .53))
        rig.add(w_j, cylinder("추 줄", .01, .01, .16, 8), m["iron"], (0, 0, -.08))
        rig.add(w_j, box("무게추", .14, .12, .16, .022, taper=.15), m["iron"], (0, 0, -.20))
        rig.add(w_j, box("추 띠", .146, .05, .168, .008), m["fabric"], (0, 0, -.20))
    bp.wheeled_hooks(rig, b, cloth={"banner": (.08, .12, .30)}, pendulums=["weight_L", "weight_R"])
    return rig, b


def halberd(rig, m, joint, tilt=1.18, scale=1.0):
    """총사령관의 양날 전투도끼(할버드): 긴 자루 + 금테 + 양쪽 초승달 도끼날 + 창끝."""
    add = bp.placer(rig, joint, (0, tilt, 0))
    g = scale
    add(cylinder("도끼 자루", .022, .022, .86*g, 10), m["dark"], (0, 0, .20*g))
    add(ellipsoid("자루 끝", .036, .036, .036, 12, 8), m["plate"], (0, 0, -.24*g))
    for z in (-.12, .05, .28, .44):
        add(cylinder("자루 금테", .028, .028, .026, 12, .005), m["gold"], (0, 0, z*g))
    add(box("도끼 머리통", .10*g, .055*g, .16*g, .014), m["plate"], (0, 0, .54*g))
    add(bp.cone("창끝", .045*g, .20*g, 8), m["plate"], (0, 0, .62*g))
    for s in (-1, 1):
        add(box("초승달 도끼날", .22*g, .024*g, .24*g, .01, taper=-.25), m["plate"], (s*.14*g, 0, .54*g), (0, s*.18, 0))
        add(box("도끼 금테", .14*g, .034*g, .16*g, .007), m["gold"], (s*.08*g, 0, .54*g), (0, s*.18, 0))


def boss_commander(tier):
    """t4 총사령관: 왕관+깃털 투구·날개 겹견갑·등 쌍둥이 군기·거대 양날 할버드."""
    rank = int(tier[1])
    rig, m = bp.BossRig(), boss_palette(rank)
    b = biped.BipedBody(thigh=.21, shin=.21, ankle=.08, hip_width=.115, spine=.06, neck=.38,
                        shoulder=(-.01, .265, .30), upper_arm=.17, fore_arm=.17,
                        stride=.42, lift=.075, bob=.023, arm_swing=.38, lean=.09, heavy=1.0)
    boss_body(rig, m, b, 1.06, pauldron=1.18)
    great_helm(rig, m, rank)
    crown_on(rig, "head", m, .22, r=.116, points=6, tall=.085)
    # 투구 위 풍성한 호박색 깃털 볏
    rig.add("head", ellipsoid("깃털 볏", .19, .058, .085, 16, 10), m["fabric"], (-.08, 0, .33), (0, -.18, 0))
    rig.add("head", cylinder("깃털 꼬리", .012, .07, .22, 10), m["fabric"], (-.24, 0, .28), (0, .92, 0))
    # 양 어깨 다중 깃털 날개 장식
    for side, s in SIDES:
        for i in range(4):
            rig.add(f"arm_{side}", box("견갑 날개 깃", .036, .085, .24 - .025*i, .01, taper=.35),
                    m["gold"] if i == 0 else m["plate"],
                    (-.05 - .025*i, s*(.08 + .02*i), .14 - .02*i), (-s*.32, -.28 - .12*i, 0))
        rig.add(f"arm_{side}", ellipsoid("날개 문장", .045, .035, .055, 12, 8), m["gold"], (.03, s*.09, .07))
    # 등 뒤 쌍둥이 대형 군기(호박/남색 제비꼬리)
    for side, s in SIDES:
        bj = f"banner_{side}"
        rig.joint(bj, "spine", (-.13, s*.14, .31))
        add_b = bp.placer(rig, bj, (-s*.34, -.36, 0))
        add_b(cylinder("쌍둥이 깃대", .016, .014, .52, 10), m["wood"], (0, 0, .20))
        add_b(bp.cone("깃대 창끝", .026, .07, 6), m["plate"], (0, 0, .46))
        add_b(cylinder("가로대", .012, .012, .16, 8), m["gold"], (0, 0, .42), Y)
        add_b(bp.banner_mesh("쌍둥이 군기", .15, .36, tail=.25, wave=.02), m["fabric"], (-.015, s*.02, .42))
        add_b(bp.banner_mesh("군기 반쪽", .075, .34, tail=.22, wave=.02), m["cape"], (-.02, s*.05, .42))
    rig.joint("cape", "spine", (-.14, 0, .33))
    rig.add("cape", bp.cape_mesh("사령관 망토", .23, .34, .62, back=.0, wrap=.09, flare=.09), m["cape"])
    rig.add("cape", bp.cape_mesh("망토 안감", .21, .32, .60, back=-.016, wrap=.09, flare=.09), m["lining"])
    rig.joint("weapon", "hand_R", (.02, -.02, -.02))
    halberd(rig, m, "weapon", scale=.92)
    bp.biped_hooks(rig, b, carry={"R": .55},
                   cloth={"cape": (.08, .08, .48), "banner_L": (.04, .09, .32), "banner_R": (.04, .09, .32)},
                   drop={"weapon": (0, -1.05, 0), "banner_L": (.45, .95, 0), "banner_R": (-.45, .95, 0)})
    return rig, b


BUILDERS.update({
    "human-boss-t1": (boss_general, "biped", .88),
    "human-boss-t2": (boss_charger, "legged", .78),
    "human-boss-t3": (boss_siege, "wheeled", .80),
    "human-boss-t4": (boss_commander, "biped", .64),
})
