"""황혼 숲 원정대. 비취색 잎·길게 뻗은 귀·수정의 능선을 공통으로 쓴다."""

import math
from functools import partial

import bpy
import hover
from human import SIDES, Y, gait_parts, mount, soldier
from kit import Rig, box, cylinder, ellipsoid, glow_material, toon_material, torus


def palette(rank):
    plate = [(71, 112, 112), (79, 100, 123), (67, 79, 103), (47, 62, 86)]
    leaf = [(38, 172, 140), (40, 185, 160), (23, 145, 140), (27, 119, 129)]
    trim = [(143, 198, 154), (209, 150, 70), (210, 176, 117), (251, 166, 48)]
    return dict(plate=toon_material("흑요석", plate[rank-1], "metal"),
                fabric=toon_material("비취", leaf[rank-1], "cloth"),
                trim=toon_material("잎맥", trim[rank-1], "plate"),
                dark=toon_material("밤하늘", (37, 41, 65), "cloth"),
                wood=toon_material("나무껍질", (101, 78, 70), "matte"),
                skin=toon_material("피부", (241, 178, 135) if rank == 1 else (175, 180, 202), "skin"),
                eye=glow_material("마력", (70, 249, 216), 1.22))


def leaf(length, width, depth, bend=0):
    """+Z로 뻗는 두꺼운 잎. 앞뒤로 볼록한 마름모 단면을 잇고 끝을 +X로 휜다."""
    mesh = bpy.data.meshes.new("잎")
    verts = [(0, 0, 0)]
    for t, w in ((.28, .83), (.57, 1), (.82, .59)):
        x = t*t*bend
        verts.extend([(x+u*depth*w, v*width*w, t*length) for u, v in ((1, 0), (0, 1), (-1, 0), (0, -1))])
    verts.append((bend, 0, length))
    faces = []
    for i in range(4):
        a, b = 1+i, 1+(i+1)%4
        faces.extend([(0, b, a), (a+8, b+8, 13)])
        for k in (0, 4):
            faces.append((a+k, b+k, b+k+4, a+k+4))
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    return mesh


def crown(rig, joint, m, width, base=.307):
    for _, s in SIDES:
        rig.add(joint, cylinder("사슴뿔", .038, .021, .157, 9), m["trim"], (-.044, s*width, base), (-s*.6, -.34, 0))
        rig.add(joint, cylinder("뿔 끝", .026, .003, .121, 9), m["trim"], (-.072, s*(width+.047), base+.104), (s*.105, .27, 0))
        rig.add(joint, cylinder("가지", .018, .002, .108, 8), m["trim"], (-.057, s*(width+.078), base+.054), (-s*1.04, .06, 0))


def guardian(tier, heavy=False):
    rank = int(tier[1])
    k = (.872+.043*rank) * (1.17 if heavy else 1)
    rig, m = Rig(), palette(rank)
    body = soldier(rig, m, k, heavy)
    masked = heavy or rank >= 3
    hood = m["fabric"] if not masked and rank == 1 else m["plate"]
    rig.add("head", ellipsoid("두건", .185, .179, .196), hood, (-.028, 0, .148))
    rig.add("head", ellipsoid("얼굴", .133, .143, .145), m["dark"] if masked else m["skin"], (.058, 0, .117))
    rig.add("head", leaf(.315, .144, .077, -.054), hood, (.14, 0, .17), (0, -1.05, 0))
    rig.add("spine", ellipsoid("스카프", .148, .178*k, .069), m["fabric"], (.012, 0, .275))
    rig.add("spine", leaf(.368, .146, .041, .065), m["fabric"], (-.096, 0, .263), (0, -2.67, 0))
    rig.add("spine", leaf(.305, .022, .013), m["trim"], (-.132, 0, .263), (0, -2.56, 0))
    rig.add("spine", leaf(.131, .046, .034), m["trim"], (.139, 0, .163))
    rig.add("head", leaf(.298, .077, .048, -.031), m["fabric"], (.116, 0, .282), (0, -1.46, 0))
    for side, s in SIDES:
        rig.add("head", leaf(.316, .063, .04, .084), m["plate"] if heavy else m["fabric"],
                (.107, s*.104, .213), (-s*.45, -1.6, 0))
        rig.add("head", leaf(.202, .027, .023, -.031), m["trim"], (.171, s*.015, .172), (-s*.81, -.93, 0))
        rig.add("head", torus("귀고리", .03, .009, 14, 6), m["trim"], (-.023, s*.176, .114), Y)
        rig.add("fore_"+side, cylinder("손목 띠", .054*k, .059*k, .029, 12, .006), m["trim"], (0, 0, -.128))
        if heavy:
            rig.add("arm_"+side, leaf(.228, .094, .057), m["plate"], (.097, s*.018, .036), (-s*.58, -1.32, 0))
            rig.add("shin_"+side, leaf(.163, .053, .032, .031), m["fabric"], (.048*k, 0, -.161))
        rig.add("head", cylinder("뾰족귀", .058, .002, .239, 8), m["skin"] if not masked else m["trim"],
                (-.053, s*.197, .174), (-s*1.03, -1.14, 0), scale=(.61, 1, 1))
        rig.add("head", ellipsoid("눈", .021, .044 if masked else .019, .018 if masked else .033, 12, 8),
                m["eye"] if masked else m["dark"], (.172, s*.064, .126), (.32*s, 0, s*.34))
        rig.add("head", leaf(.178, .043, .033), hood, (.133, s*.088, .23), (0, -2.85, s*.41))
        rig.add("arm_"+side, leaf(.207*k, .067, .049, .052), m["fabric"], (.074, s*.012, .018), (-s*.41, -1.22, 0))
    if masked:
        rig.add("head", leaf(.239, .058, .042, -.062), m["trim"], (.189, 0, .135))
    if rank == 4 or (heavy and rank >= 2):
        crown(rig, "head", m, .114)
    if heavy:
        rig.joint("shield", "hand_L", (.045, .09, .018))
        if rank == 1:
            rig.add("shield", cylinder("둥근 방패", .246, .246, .051, 24, .011), m["plate"], rot=Y)
            rig.add("shield", torus("테", .212, .015), m["trim"], (0, .024, 0), Y)
        else:
            for y, size, mat in ((0, .63, "trim"), (.024, .542, "plate")):
                rig.add("shield", leaf(size, size*.355, .039), m[mat], (0, y, -size/2), (0, 0, math.pi/2))
            if rank >= 3:
                for s in (-1, 1):
                    rig.add("shield", leaf(.44, .059, .036), m["fabric"], (0, .039, -.122), (0, s*.56, 0))
        rig.add("shield", leaf(.27, .081, .049), m["eye"], (0, .063, -.135), (0, 0, math.pi/2))
        if rank == 4:
            for s in (-1, 1):
                rig.add("shield", leaf(.513, .058, .034), m["trim"], (-.198*s, .042, -.21), (0, .88*s, 0))
    for side, s in SIDES:
        if heavy and side == "L":
            continue
        j = "hand_"+side
        rig.add(j, cylinder("손잡이", .021, .021, .192, 10), m["wood"], rot=(0, 1.27, 0))
        rig.add(j, leaf(.287 if heavy else .246, .034, .057, .052), m["trim"] if heavy else m["fabric"],
                (.055, 0, .018), (0, 1.27, 0))
    return rig, body


def beast(tier):
    rank = int(tier[1])
    k = .928 + rank*.041
    rig, m = Rig(), palette(rank)
    body = mount(rig, k, False)
    wolf = rank < 3
    fur = toon_material("달빛 털", (194, 208, 221) if wolf else (60, 73, 100), "skin")
    bib = toon_material("목털", (230, 236, 234) if wolf else (90, 107, 138), "matte")
    gait_parts(rig, body, fur, bib if wolf else m["dark"], m["fabric"], False)
    rig.add("body", ellipsoid("몸", .373*k, .147*k, .144*k), fur)
    rig.add("body", ellipsoid("가슴", .164*k, .172*k, .202*k), bib, (.214, 0, .025))
    rig.add("head", ellipsoid("머리", .173*k, .153*k, .156*k), fur)
    rig.add("head", ellipsoid("주둥이", .12 if wolf else .088, .098, .074), bib, (.129, 0, -.041))
    rig.add("head", ellipsoid("코", .04, .054, .036, 12, 8), m["dark"], (.225 if wolf else .196, 0, -.019))
    for _, s in SIDES:
        if wolf:
            rig.add("head", cylinder("늑대 귀", .077, .002, .203, 7), fur, (-.045, s*.096, .151), (-s*.37, -.31, 0))
            rig.add("head", leaf(.142, .044, .016), m["fabric"], (.022, s*.077, .092), (-s*.38, -.56, 0))
        else:
            rig.add("head", ellipsoid("표범 귀", .051, .063, .071, 12, 8), m["plate"], (-.051, s*.116, .102))
            rig.add("body", torus("옆구리 무늬", .055, .014, 16, 6), m["fabric"], (-.16, s*.13*k, .031), Y)
        for r, mat in ((.049, "dark"), (.032, "eye")):
            rig.add("head", ellipsoid("눈", .023, r, r*.65, 12, 8), m[mat],
                    (.121 if mat == "dark" else .135, s*(.096 if mat == "dark" else .11), .025),
                    (.4*s, 0, s*.63))
        for i in range(3):
            rig.add("body", leaf(.264-i*.026, .088, .044, .059), m["trim"] if i == 0 and rank > 1 else m["fabric"],
                    (.273-.053*i, s*(.072+i*.016), .094-i*.028), (-s*(.3+i*.18), -1.13-i*.26, 0))
    if wolf:
        rig.add("tail", ellipsoid("풍성한 꼬리", .19, .067, .093), fur, (-.137, 0, -.042), (0, -.27, 0))
        rig.add("tail", leaf(.237, .069, .067, .094), m["fabric"], (-.22, 0, -.081), (0, -1.31, 0))
    else:
        rig.add("tail", cylinder("꼬리", .033, .021, .293, 12), fur, (-.128, 0, -.04), (0, -1.85, 0))
        rig.add("tail", cylinder("꼬리 끝", .023, .018, .18, 12), fur, (-.286, 0, -.014), (0, -.27, 0))
        rig.add("tail", leaf(.142, .041, .034, .061), m["fabric"], (-.305, 0, .064), (0, -.46, 0))
    if rank == 3:
        crown(rig, "head", m, .099, .147)
    if rank == 4:
        rig.add("body", box("안장", .284, .28, .087, .026), m["trim"], (-.009, 0, .139))
        rig.add("head", leaf(.264, .09, .034), m["trim"], (.145, 0, .046), (0, -.98, 0))
        for i in range(3):
            rig.add("head", leaf(.264, .077, .049, .042), m["fabric"], (.04, 0, .099-i*.047), (0, -.95-i*.37, 0))
    return rig, body


def spirit(tier):
    rank = int(tier[1])
    k = .91 + rank*.05
    rig, m = Rig(), palette(rank)
    # 런타임이 비행 고도를 더한다. 접힌 날개가 바닥에 닿는 높이는 렌더에만 남긴다.
    body = hover.HoverBody(height=.17, stride=.92, lean=.10, bob=.031, ground=.105,
                           flaps={"wing_L": .65, "wing_R": .65}, flap_waves=2)
    hover.build_skeleton(rig, body, {
        "head": ("body", (0, 0, .185)),
        "wing_L": ("body", (-.016, .073, .155)),
        "wing_R": ("body", (-.016, -.073, .155)),
        "wreath": ("body", (0, 0, .13)),
    })
    if rank == 1:
        rig.add("body", ellipsoid("솔방울", .138, .134, .207), m["wood"], (0, 0, .083))
        for row in range(3):
            for i in range(6):
                a = (i+.5*(row%2))*math.tau/6
                rig.add("body", ellipsoid("솔방울 비늘", .054, .069, .068, 10, 6), m["wood"] if row != 1 else m["plate"],
                        (.109*math.cos(a), .109*math.sin(a), .125-.072*row), (0, .42, a))
        rig.add("head", ellipsoid("복면", .081, .124, .102), m["dark"], (.083, 0, .029))
        for _, s in SIDES:
            rig.add("head", ellipsoid("눈", .017, .03, .019, 10, 6), m["eye"], (.152, .053*s, .039))
            rig.add("head", leaf(.199, .06, .049), m["fabric"], (0, .039*s, .056), (-.57*s, -.56, 0))
    else:
        # 다섯 갈래 꽃받침과 떠 있는 구슬들이 한 주기에 두 칸씩 돈다.
        body.spins["wreath"] = (math.tau/5, 2)
        for i in range(5):
            a = i*math.tau/5
            x, y = math.cos(a), math.sin(a)
            rig.add("wreath", leaf(.228, .067, .039, -.081), m["plate"],
                    (.036*x, .036*y, -.184), (0, 1.04, a))
            rig.add("wreath", ellipsoid("금속 구슬", .033, .033, .033, 12, 8), m["trim"], (.209*x, .209*y, .058))
            rig.add("wreath", ellipsoid("빛 구슬", .019, .019, .019, 10, 6), m["eye"], (.209*x, .209*y, .086))
            rig.add("head", leaf(.154, .042, .026, -.043), m["trim"],
                    (.119*x, .119*y, .009), (0, .49, a))
        rig.add("head", leaf(.488*k, .149*k, .143*k), m["fabric"], (0, 0, -.268))
        rig.add("head", leaf(.254, .074, .049, -.047), m["eye"], (.105*k, 0, -.129))
        rig.add("body", torus("수정 고리", .192*k, .024), m["plate"], (0, 0, .107), (.42, .16, 0))
        if rank >= 3:
            rig.add("body", torus("교차 고리", .245*k, .018), m["trim"], (0, 0, .154), (-.96, -.24, 0))
        if rank == 4:
            rig.add("body", torus("왕관", .192, .027), m["dark"], (0, 0, .31))
    for side, s in SIDES:
        rig.add("wing_"+side, ellipsoid("날개 마디", .058, .081, .063, 12, 8), m["plate"], (0, s*.065, 0))
        rig.add("wing_"+side, torus("금테", .061, .012, 14, 6), m["trim"], (0, s*.071, 0), Y)
        for i in range(2 if rank < 3 else 3):
            yaw = s*(1.51+.38*i)
            pitch = 1.13+.137*i
            length = (.494-.063*i)*k
            j = "wing_"+side
            rig.add(j, leaf(length, .108-.015*i, .032, -.064), m["fabric"] if i != 1 else m["trim"],
                    (-.038*i, 0, 0), (0, pitch, yaw))
            rig.add(j, leaf(length*.93, .013, .017, -.058), m["eye"], (-.038*i, 0, .029), (0, pitch, yaw))
    return rig, body


BUILDERS = {
    "elf-runner": (beast, "legged", 1.04),
    "elf-special": (spirit, "hover", 1.08),
    "elf-infantry": (guardian, "biped", .94),
    "elf-armored": (partial(guardian, heavy=True), "biped", .90),
}
