"""황혼 숲 원정대. 비취색 잎·길게 뻗은 귀·수정의 능선을 공통으로 쓴다."""

import math
from functools import partial

import bpy
import biped as _biped
import boss_parts as bp
import hover
import legged as _legged
from human import SIDES, Y, gait_parts, mount, soldier
from kit import Rig, box, capsule, cylinder, ellipsoid, glow_material, toon_material, torus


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


# ---------------------------------------------------------------- 대장(보스) 4단계: 숲 수호자 → 뿌리 나무거인 → 수정 아바타 → 다이어울프 군주
# 흑요석 판금·비취 잎·호박 금장식·청록 발광 룬 팔레트로 통일한다.

def elf_boss_palette(rank):
    m = palette(rank)
    m.update(
        plate=toon_material("흑요석 대장 판금", [(54, 62, 78), (50, 58, 72), (46, 56, 70), (42, 48, 62)][rank - 1], "metal"),
        fabric=toon_material("비취 잎", (34, 174, 142), "cloth"),
        trim=toon_material("엘프 황금", (228, 166, 58), "metal"),
        cape=toon_material("숲 망토", (30, 144, 122), "cloth"),
        bark=toon_material("고대 나무껍질", (88, 76, 72), "matte"),
        fur=toon_material("다이어울프 털", (52, 58, 70), "skin"),
        mane=toon_material("은백 갈기", (210, 218, 226), "matte"),
        emerald=glow_material("에메랄드 수정", (48, 232, 180), 1.35),
    )
    return m


def antler_crown(rig, joint, m, width=.115, base=.255, gems=True):
    """금테가 감긴 분기 사슴뿔 왕관."""
    for _, s in SIDES:
        rig.add(joint, cylinder("사슴뿔 줄기", .036, .022, .16, 9), m["wood"], (-.03, s*width, base), (-s*.55, -.28, 0))
        rig.add(joint, torus("뿔 금테", .034, .007, 12, 6), m["trim"], (-.04, s*(width+.02), base+.04), (-s*.55, -.28, 0))
        rig.add(joint, cylinder("뿔 끝가지", .024, .003, .13, 8), m["wood"], (-.05, s*(width+.052), base+.11), (s*.12, .24, 0))
        rig.add(joint, cylinder("뿔 앞가지", .018, .002, .10, 8), m["wood"], (.01, s*(width+.04), base+.07), (-s*.85, .30, 0))
        rig.add(joint, cylinder("뿔 뒷가지", .016, .002, .09, 8), m["wood"], (-.07, s*(width+.06), base+.07), (-s*1.0, -.25, 0))
        if gems:
            rig.add(joint, ellipsoid("매달린 비취", .016, .016, .028, 8, 6), m["emerald"], (-.02, s*(width+.065), base+.01))


def elf_spear(rig, m, joint, tilt=1.12, length=.66):
    """양날 엘프 창: 나무 자루 + 양쪽 은빛·비취 잎 창날 + 금테."""
    add = bp.placer(rig, joint, (0, tilt, 0))
    add(cylinder("창 자루", .015, .015, length, 10), m["wood"], (0, 0, .06))
    for z in (.28, -.18):
        add(cylinder("창 금테", .022, .022, .026, 10), m["trim"], (0, 0, z))
    add(leaf(.24, .052, .022), m["plate"], (0, 0, .06 + length/2))
    add(leaf(.18, .022, .012), m["emerald"], (0, 0, .08 + length/2))
    add(leaf(.15, .036, .016), m["plate"], (0, 0, .06 - length/2), (math.pi, 0, 0))


def boss_warden(tier):
    """t1 숲 수호자: 흑요석 판금·3단 비취 잎 견갑·분기 사슴뿔 왕관·긴 비취 망토·쌍날 창."""
    rank = int(tier[1])
    rig, m = bp.BossRig(), elf_boss_palette(rank)
    b = _biped.BipedBody(thigh=.21, shin=.21, ankle=.07, hip_width=.092, spine=.055, neck=.34,
                         shoulder=(0, .225, .28), upper_arm=.165, fore_arm=.16,
                         stride=.54, lift=.092, bob=.024, arm_swing=.42, lean=.07, heavy=.4)
    _biped.build_skeleton(rig, b)
    bp.tassets(rig, m, b, .96, plates=2)
    for side, s in SIDES:
        bp.plate_arm(rig, m, side, s, b, .96, lames=2, pauldron=1.0)
        bp.plate_leg(rig, m, side, s, b, .96)
        # 3단 겹친 비취 잎 견갑
        for i in range(3):
            rig.add(f"arm_{side}", leaf(.26 - .025*i, .095, .042, .04), m["fabric"] if i < 2 else m["trim"],
                    (.02, s*(.06 + .018*i), .05 - .04*i), (-s*(.55 + .12*i), -1.35, 0))
        rig.add(f"shin_{side}", leaf(.18, .058, .028, .03), m["fabric"], (.05, 0, -.14))
    sp = "spine"
    rig.add(sp, cylinder("흑요석 상체", .135, .175, .28, 14, .02), m["dark"], (0, 0, .14), scale=(.8, 1, 1))
    rig.add(sp, ellipsoid("흉갑", .13, .19, .16, 20, 10), m["plate"], (.03, 0, .19))
    rig.add(sp, box("대각선 황금 띠", .03, .055, .31, .01), m["trim"], (.135, 0, .16), (.72, 0, 0))
    rig.add(sp, box("등판", .08, .26, .24, .028, taper=-.12), m["plate"], (-.09, 0, .17))
    rig.add(sp, cylinder("허리띠", .145, .145, .046, 16, .007), m["trim"], (0, 0, 0), scale=(.84, 1, 1))
    rig.add(sp, ellipsoid("사슴뿔 버클", .024, .055, .045, 10, 8), m["trim"], (.135, 0, .01))
    rig.add(sp, cylinder("목깃", .11, .13, .065, 16, .01), m["plate"], (0, 0, .30))
    rig.joint("tabard_F", "pelvis", (.12, 0, 0))
    rig.add("tabard_F", bp.banner_mesh("앞 비취 천", .15, .22, tail=.28, wave=.008), m["fabric"])
    # 머리: 뾰족귀 + 얼굴 룬 + 이마 보석 + 사슴뿔 왕관
    rig.add("head", ellipsoid("얼굴", .13, .135, .148, 16, 10), m["skin"], (.02, 0, .12))
    rig.add("head", ellipsoid("투구 테", .15, .152, .145, 18, 10), m["plate"], (-.015, 0, .175))
    rig.add("head", leaf(.22, .052, .028, -.03), m["plate"], (.10, 0, .20), (0, -1.1, 0))
    rig.add("head", leaf(.085, .034, .022), m["emerald"], (.155, 0, .185))
    for _, s in SIDES:
        rig.add("head", cylinder("뾰족귀", .048, .002, .21, 8), m["skin"], (-.04, s*.165, .15), (-s*1.0, -1.1, 0), scale=(.6, 1, 1))
        rig.add("head", ellipsoid("눈", .018, .028, .018, 10, 6), m["eye"], (.14, s*.055, .125), (.3*s, 0, s*.3))
        rig.add("head", box("얼굴 룬", .01, .022, .048, .003), m["eye"], (.135, s*.07, .075), (s*.2, 0, 0))
        rig.add("head", leaf(.15, .04, .022), m["fabric"], (.05, s*.12, .23), (-s*.4, -1.4, 0))
    antler_crown(rig, "head", m, width=.105, base=.255, gems=False)
    # 긴 비취 망토
    rig.joint("cape", "spine", (-.12, 0, .31))
    rig.add("cape", bp.cape_mesh("비취 망토", .20, .33, .62, back=.0, wrap=.08, flare=.10, notch=.15), m["cape"])
    rig.add("cape", bp.cape_mesh("망토 금테", .19, .31, .60, back=-.014, wrap=.08, flare=.10, notch=.15), m["fabric"])
    # 양손 쌍날 창
    for side, s, tilt in (("L", 1, 1.35), ("R", -1, .98)):
        j = f"spear_{side}"
        rig.joint(j, f"hand_{side}", (.02, s*.01, -.02))
        elf_spear(rig, m, j, tilt=tilt, length=.62 if side == "L" else .70)
    bp.biped_hooks(rig, b, carry={"L": .72, "R": .68},
                   cloth={"cape": (.10, .09, .45)},
                   drop={"spear_L": (0, -1.0, .25), "spear_R": (0, -1.0, -.25)})
    return rig, b


def boss_treant(tier):
    """t2 뿌리 나무거인: 4족 나무다리 + 근육질 나무 상체 + 청록 룬 + 거대 나무 타워 방패."""
    rank = int(tier[1])
    rig, m = bp.BossRig(), elf_boss_palette(rank)
    legs = []
    for end, sx, sy_off in (("F", 1, .165), ("B", -1, .135)):
        for side, s in SIDES:
            x, y = .22*sx, sy_off*s
            legs.append(_legged.LegSpec(end+side, (x, y, -.02), (x, y), .22, .22,
                                        (-sx, .15*s, 0), 0 if s == sx else .5, .04))
    b = _legged.LeggedBody(height=.41, legs=legs, stride=.58, duty=.62, lift=.075,
                           bob=.024, sway=.032, pitch=.026, belly=.14, head_counter=.6)
    _legged.build_skeleton(rig, b, (.22, 0, .38), (-.26, 0, .05))
    # 나무 하체 + 상체 기둥
    rig.add("body", ellipsoid("나무 하체", .30, .17, .15, 20, 12), m["bark"], (-.02, 0, .02))
    rig.add("body", ellipsoid("허리 뿌리", .19, .18, .17, 16, 10), m["bark"], (.10, 0, .12))
    rig.add("body", box("가슴 룬 코어", .08, .16, .16, .016), m["eye"], (.19, 0, .18), (0, -.2, 0))
    rig.add("body", cylinder("상체 기둥", .18, .22, .30, 14, .02), m["bark"], (.14, 0, .28), (0, .15, 0))
    rig.add("body", ellipsoid("가슴 근육", .15, .24, .14, 18, 10), m["bark"], (.23, 0, .35))
    for _, s in SIDES:
        rig.add("body", box("가슴 금 룬", .025, .10, .035, .006), m["trim"], (.32, s*.09, .35), (s*.3, 0, 0))
        rig.add("body", box("가슴 발광 룬", .02, .08, .025, .005), m["eye"], (.33, s*.08, .31), (-s*.2, 0, 0))
        # 어깨 나무 가지 + 비취 잎
        rig.add("body", cylinder("어깨 가지", .06, .02, .22, 8), m["bark"], (.08, s*.22, .45), (-s*.55, -.25, 0))
        rig.add("body", leaf(.15, .055, .025), m["fabric"], (.10, s*.27, .52), (-s*.4, -.4, 0))
        rig.add("body", leaf(.12, .045, .022), m["fabric"], (.02, s*.24, .47), (-s*.6, -.8, 0))
    # 네 나무 다리 + 3갈래 뿌리 발톱 + 절단면 가지
    for leg in b.legs:
        a, bb, c = (leg.name + suf for suf in ("_a", "_b", "_c"))
        rig.add(a, cylinder("나무 윗다리", .078, .064, leg.upper, 10, .01), m["bark"], (0, 0, -leg.upper/2))
        rig.add(a, cylinder("나무 절단 가지", .048, .044, .10, 8), m["trim"], (.02, 0, -leg.upper*.25), (0, -.7, 0))
        # 대각선으로 뻗을 때 정강이 모서리가 땅에 닿지 않도록 발목에서 둥글게 잇는다.
        rig.add(bb, cylinder("나무 아랫다리", .052, .068, leg.lower - .018, 10, .01), m["bark"], (0, 0, -(leg.lower - .018)/2))
        rig.add(c, ellipsoid("뿌리 발목", .054, .049, leg.ankle, 12, 8), m["bark"])
        rig.add(bb, ellipsoid("무릎 옹이", .066, .066, .068, 10, 6), m["bark"])
        for j in range(3):
            ang = (j - 1) * .62
            rig.add(c, box("뿌리 발가락", .11, .032, .03, .008, taper=.35), m["bark"],
                    (math.cos(ang)*.055, math.sin(ang)*.055, .015 - leg.ankle), (0, 0, ang))
    # 나무 얼굴 머리 + 사슴뿔
    rig.add("head", ellipsoid("나무 얼굴", .135, .135, .155, 16, 10), m["bark"], (.02, 0, .08))
    rig.add("head", box("나무 턱수염", .06, .09, .10, .012, taper=.4), m["bark"], (.11, 0, -.01))
    rig.add("head", leaf(.16, .065, .03), m["fabric"], (.05, 0, .21), (0, -1.2, 0))
    for _, s in SIDES:
        rig.add("head", ellipsoid("눈", .022, .03, .022, 10, 6), m["eye"], (.135, s*.055, .105))
        rig.add("head", leaf(.11, .038, .02), m["fabric"], (.02, s*.13, .14), (-s*.6, -.4, 0))
    antler_crown(rig, "head", m, width=.095, base=.20, gems=False)
    rig.add("tail", cylinder("꼬리 뿌리", .05, .015, .18, 8), m["bark"], (-.06, 0, -.02), (0, -1.2, 0))
    # 팔 + 왼손 거대 나무 룬 타워 방패
    for side, s in SIDES:
        rig.joint(f"arm_{side}", "body", (.18, s*.24, .38))
        rig.joint(f"fore_{side}", f"arm_{side}", (0, 0, -.18))
        rig.joint(f"hand_{side}", f"fore_{side}", (0, 0, -.16))
        rig.add(f"arm_{side}", cylinder("나무 윗팔", .068, .054, .19, 10, .01), m["bark"], (0, 0, -.09))
        rig.add(f"fore_{side}", cylinder("나무 아랫팔", .054, .062, .17, 10, .01), m["bark"], (0, 0, -.08))
        rig.add(f"hand_{side}", ellipsoid("나무 주먹", .06, .06, .065, 10, 6), m["bark"])
        if side == "R":
            for j in (-1, 0, 1):
                rig.add("hand_R", box("나무 발톱", .09, .02, .022, .005, taper=.5), m["bark"], (.05, j*.03, -.04), (0, .4, j*.25))
    rig.joint("shield", "hand_L", (.02, .05, .02))
    rig.add("shield", box("방패 판", .065, .30, .48, .022, taper=-.15), m["bark"], (0, 0, .02))
    rig.add("shield", box("방패 테", .072, .32, .04, .01), m["dark"], (0, 0, .24))
    rig.add("shield", box("방패 테", .072, .25, .04, .01), m["dark"], (0, 0, -.20))
    rig.add("shield", ellipsoid("방패 룬 원", .025, .09, .12, 14, 8), m["trim"], (.035, 0, .02))
    rig.add("shield", leaf(.18, .06, .025), m["fabric"], (.042, 0, .09), (0, 0, math.pi/2))
    rig.add("shield", box("방패 중앙 룬", .02, .035, .11, .005), m["eye"], (.048, 0, .0))
    bp.legged_hooks(rig, arms={"L": (.16, .34), "R": (.30, .41)},
                    drop={"shield": (.25, -.55, 0)})
    return rig, b


def boss_avatar(tier):
    """t3 수정 아바타: 중앙 발광 에메랄드 수정 + 회전 비취 룬 고리 + 4장 겹잎 날개 + 하단 덩굴."""
    rank = int(tier[1])
    rig, m = bp.BossRig(), elf_boss_palette(rank)
    b = hover.HoverBody(height=.49, stride=.90, bob=.03, lean=.09, sway=.04,
                        spins={"core_spin": (math.pi / 2, 2), "ring_inner": (math.tau / 3, 1)},
                        flaps={"wing_L": .48, "wing_R": .48}, flap_waves=2, ground=.15)
    hover.build_skeleton(rig, b, {
        "head": ("body", (0, 0, .33)),
        "core_spin": ("body", (0, 0, 0)),
        "ring_outer": ("body", (0, 0, .02)),
        "ring_inner": ("body", (0, 0, 0)),
        "wing_L": ("body", (-.02, .12, .12)),
        "wing_R": ("body", (-.02, -.12, .12)),
        "wing_BL": ("body", (-.04, .11, -.04)),
        "wing_BR": ("body", (-.04, -.11, -.04)),
        "vine_L": ("body", (.02, .08, -.16)),
        "vine_R": ("body", (.02, -.08, -.16)),
    })
    # 중앙 발광 에메랄드 대형 수정
    rig.add("core_spin", bp.lathe("중앙 수정", [(.01, -.22), (.095, -.08), (.105, .08), (.01, .22)], 8, 25), m["emerald"])
    rig.add("core_spin", cylinder("수정 받침", .06, .085, .06, 8, .008), m["plate"], (0, 0, -.16))
    # 외곽 룬 고리 (세로 링 + 12개 룬 마디)
    rig.add("ring_outer", torus("비취 룬 고리", .29, .032, 36, 10), m["fabric"], rot=Y)
    rig.add("ring_outer", torus("금 테", .29, .016, 36, 8), m["trim"], rot=Y)
    for i in range(12):
        a = i * math.tau / 12
        rig.add("ring_outer", box("룬 글자", .036, .04, .03, .005), m["eye"], (.29*math.cos(a), 0, .29*math.sin(a)), (0, a, 0))
    # 내측 수평 덩굴 고리
    rig.add("ring_inner", torus("흑요석 고리", .26, .026, 36, 10), m["plate"])
    for i in range(6):
        a = i * math.tau / 6
        rig.add("ring_inner", leaf(.14, .045, .022), m["bark"], (.25*math.cos(a), .25*math.sin(a), 0), (0, 1.2, a))
    # 상단 날개형 왕관 투구 + 정점 수정 보석
    rig.add("head", ellipsoid("투구 머리", .10, .12, .09, 16, 10), m["plate"])
    rig.add("head", bp.lathe("정점 보석", [(.008, 0), (.055, .09), (.008, .19)], 6, 20), m["emerald"], (0, 0, .06))
    for _, s in SIDES:
        rig.add("head", leaf(.22, .058, .024, -.04), m["fabric"], (0, s*.08, .02), (-s*.55, -.4, 0))
        rig.add("head", leaf(.17, .036, .018), m["plate"], (.02, s*.09, -.01), (-s*.45, -.7, 0))
    # 사방 4장의 겹잎 날개
    for name, s, scale_k, pitch in (("wing_L", 1, 1.0, 1.0), ("wing_R", -1, 1.0, 1.0),
                                     ("wing_BL", 1, .84, 1.45), ("wing_BR", -1, .84, 1.45)):
        rig.add(name, ellipsoid("날개 뿌리", .048, .055, .048, 12, 8), m["plate"])
        for i in range(3):
            rig.add(name, leaf((.40 - .05*i)*scale_k, .092 - .012*i, .028, -.05),
                    m["fabric"] if i != 1 else m["trim"],
                    (-.02*i, s*.02, 0), (0, pitch + .18*i, s*(1.42 + .32*i)))
            rig.add(name, leaf((.36 - .05*i)*scale_k, .018, .014, -.045), m["eye"],
                    (-.02*i, s*.02, .018), (0, pitch + .18*i, s*(1.42 + .32*i)))
    # 하단 소용돌이 덩굴 2줄기 + 끝단 잎·수정
    for side, s in SIDES:
        vj = f"vine_{side}"
        rig.add(vj, cylinder("덩굴 줄기", .024, .014, .18, 10), m["bark"], (0, 0, -.08), (s*.3, .25, 0))
        rig.add(vj, leaf(.11, .048, .024, .04), m["fabric"], (.02, s*.04, -.13), (s*.2, 2.7, 0))
        rig.add(vj, bp.lathe("끝단 수정", [(.006, -.05), (.028, 0), (.006, .05)], 6, 20), m["emerald"], (.03, s*.06, -.21))
    bp.hover_hooks(rig, b, "core_spin",
                   extra_flaps={"wing_BL": (.42, .6), "wing_BR": (.42, .6)},
                   rings={"ring_outer": .16},
                   vines={"vine_L": .22, "vine_R": .22})
    return rig, b


def boss_sovereign(tier):
    """t4 다이어울프 군주: 은백 갈기·청록 룬 흑요석 거대 늑대 + 사슴뿔 왕관 엘프 군주 + 수정 장창."""
    rank = int(tier[1])
    rig, m = bp.BossRig(), elf_boss_palette(rank)
    legs = []
    for end, sign in (("F", 1), ("B", -1)):
        for side, s in SIDES:
            x, y = .255*sign, .118*s
            legs.append(_legged.LegSpec(end+side, (x, y, -.02), (x, y), .23, .23,
                                        (-sign, 0, 0), 0 if s == sign else .5, .046))
    b = _legged.LeggedBody(height=.46, legs=legs, stride=.72, duty=.52, lift=.11,
                           bob=.032, sway=.034, pitch=.034, belly=.14, head_counter=.7)
    _legged.build_skeleton(rig, b, (.40, 0, .26), (-.36, 0, .07))
    # 거대 흑요석 다이어울프 몸 + 은백 갈기 + 청록 룬
    rig.add("body", ellipsoid("늑대 몸통", .42, .175, .175, 24, 14), m["fur"])
    rig.add("body", ellipsoid("늑대 가슴", .20, .195, .225, 18, 12), m["fur"], (.23, 0, .03))
    rig.add("body", ellipsoid("목털 받침", .14, .185, .16, 16, 10), m["mane"], (.29, 0, .14), (0, .4, 0))
    for i in range(4):
        rig.add("body", leaf(.26 - .02*i, .09, .045, .05), m["mane"], (.32 - .06*i, 0, .25 - .04*i), (0, -1.1 - .22*i, 0))
        for _, s in SIDES:
            rig.add("body", leaf(.22 - .02*i, .07, .035, .04), m["mane"], (.29 - .05*i, s*(.08 + .02*i), .18 - .03*i),
                    (-s*(.35 + .15*i), -1.15 - .2*i, 0))
    for _, s in SIDES:
        rig.add("body", box("옆구리 룬", .12, .016, .045, .004), m["eye"], (.20, s*.175, .05), (0, .4, 0))
        rig.add("body", box("허벅지 룬", .11, .016, .045, .004), m["eye"], (-.22, s*.165, .03), (0, -.5, 0))
    rig.add("body", box("안장", .28, .31, .12, .028), m["bark"], (-.03, 0, .15))
    # 늑대 머리
    rig.add("head", ellipsoid("늑대 머리", .19, .165, .165, 18, 10), m["fur"])
    rig.add("head", ellipsoid("주둥이", .135, .10, .078, 14, 8), m["fur"], (.14, 0, -.045))
    rig.add("head", ellipsoid("코", .042, .052, .036, 12, 8), m["dark"], (.25, 0, -.02))
    rig.add("head", leaf(.24, .095, .038), m["mane"], (.03, 0, .14), (0, -1.1, 0))
    for _, s in SIDES:
        rig.add("head", cylinder("늑대 귀", .072, .003, .20, 7), m["fur"], (-.05, s*.105, .15), (-s*.38, -.3, 0))
        rig.add("head", ellipsoid("눈", .024, .038, .022, 10, 6), m["eye"], (.135, s*.115, .025), (.35*s, 0, s*.55))
        rig.add("head", box("볼 룬", .06, .014, .025, .003), m["eye"], (.08, s*.135, -.01), (0, .3, 0))
    rig.add("tail", ellipsoid("늑대 꼬리", .21, .068, .088, 14, 8), m["fur"], (-.14, 0, -.05), (0, -.25, 0))
    rig.add("tail", leaf(.25, .072, .055, .08), m["fur"], (-.24, 0, -.08), (0, -1.25, 0))
    # 4다리 + 철제 정강이 마갑 + 에메랄드 수정 가시
    for leg in b.legs:
        a, bb, c = (leg.name + suf for suf in ("_a", "_b", "_c"))
        rig.add(a, ellipsoid("윗다리", .09, .076, .16, 14, 9), m["fur"], (0, 0, -.065))
        rig.add(bb, cylinder("정강이 마갑", .046, .064, leg.lower + .01, 12, .009), m["plate"], (0, 0, -.098))
        rig.add(bb, ellipsoid("무릎 마갑", .058, .058, .062, 12, 8), m["plate"])
        rig.add(bb, leaf(.12, .034, .018), m["emerald"], (.045, 0, .02), (0, -.3, 0))
        rig.add(c, ellipsoid("발", .086, .062, .046, 14, 8), m["fur"], (.026, 0, 0))
    # 군주 기수 (`seat` 관절)
    rig.joint("seat", "body", (-.02, 0, .18))
    rig.add("seat", cylinder("군주 몸통", .112, .148, .23, 14, .022), m["plate"], (-.02, 0, .135), (0, .10, 0))
    rig.add("seat", cylinder("허리띠", .122, .122, .04, 14, .006), m["trim"], (-.02, 0, .04))
    rig.add("seat", box("흉갑 능선", .026, .026, .18, .008), m["trim"], (.105, 0, .135), (0, -.10, 0))
    for side, s in SIDES:
        rig.add("seat", ellipsoid("기수 다리", .06, .052, .135, 12, 8), m["plate"], (.02, s*.18, .05), (0, -.25, 0))
        rig.add("seat", ellipsoid("견갑", .092, .08, .082, 14, 8), m["plate"], (-.02, s*.155, .23))
        rig.add("seat", leaf(.18, .062, .028), m["trim"], (.01, s*.165, .25), (-s*.55, -1.2, 0))
        rig.add("seat", capsule("팔", .046, .17, 10), m["plate"], (.02, s*.165, .19), (0, .72, 0))
    rig.joint("rider", "seat", (0, 0, .27))
    rig.add("rider", ellipsoid("투구", .13, .13, .14, 16, 10), m["plate"], (0, 0, .11))
    rig.add("rider", box("눈틈", .04, .18, .028, .008), m["dark"], (.11, 0, .11))
    rig.add("rider", leaf(.10, .036, .022), m["emerald"], (.13, 0, .16))
    for _, s in SIDES:
        rig.add("rider", box("눈빛", .012, .045, .014, .004), m["eye"], (.13, s*.05, .11))
    antler_crown(rig, "rider", m, width=.095, base=.20, gems=True)
    rig.joint("cape", "seat", (-.12, 0, .24))
    rig.add("cape", bp.cape_mesh("군주 망토", .16, .27, .44, back=.04, flare=.15, notch=.15), m["dark"])
    rig.add("cape", bp.cape_mesh("망토 비취 테", .15, .26, .42, back=.026, flare=.15, notch=.15), m["fabric"])
    # 에메랄드 수정 장창 + 호박색 군기
    rig.joint("lance", "seat", (.10, -.21, .16))
    add_l = bp.placer(rig, "lance", (0, 1.05, 0))
    add_l(cylinder("장창 자루", .018, .015, .82, 10), m["dark"], (0, 0, .20))
    add_l(cylinder("창 금테", .028, .028, .03, 10), m["trim"], (0, 0, .58))
    add_l(bp.lathe("에메랄드 창날", [(.008, 0), (.052, .08), (.006, .25)], 6, 20), m["emerald"], (0, 0, .60))
    rig.joint("pennant", "lance", (math.sin(1.05)*.54, 0, math.cos(1.05)*.54))
    rig.add("pennant", bp.pennant_mesh("장창 깃발", .34, .12, tail=.32, wave=.02), m["trim"], (0, 0, .05))
    bp.legged_hooks(rig, seat="seat", seat_fall=1.15,
                    cloth={"cape": (.42, .12, .45), "pennant": (.06, .10, .35)},
                    drop={"lance": (0, .65, .35)})
    return rig, b


BUILDERS.update({
    "elf-boss-t1": (boss_warden, "biped", .88),
    "elf-boss-t2": (boss_treant, "legged", .86),
    "elf-boss-t3": (boss_avatar, "hover", .96),
    "elf-boss-t4": (boss_sovereign, "legged", .64),
})
