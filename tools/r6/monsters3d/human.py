"""왕국 원정대. 청회색 강철과 호박색 천으로 작은 전장에서도 계급을 드러낸다."""

import math
from dataclasses import replace
from functools import partial

import biped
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
