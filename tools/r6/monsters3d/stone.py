"""돌 종족. 쪼개진 현무암, 광맥, 쌍정 수정과 석조 건축 부재로 만든다."""

from functools import partial
from math import cos, sin, pi, tau

import bmesh
from mathutils import Vector

import biped
import hover
import legged
from kit import Rig, box, cylinder, torus, toon_material, glow_material, _finish
from stone_motion import Boulder, Motion

SIDES = (("L", 1), ("R", -1))
FRONT = (0, pi/2, 0)


def palette(lava=False):
    return dict(
        seam=toon_material("이음매", (40, 42, 53), "matte"),
        dark=toon_material("흑요석", (58, 64, 79), "matte"),
        rock=toon_material("현무암", (85, 91, 104) if not lava else (70, 66, 77), "matte"),
        edge=toon_material("쪼갠 면", (131, 140, 151) if not lava else (114, 99, 96), "plate"),
        iron=toon_material("적철광", (148, 123, 91), "metal"),
        gem=toon_material("홍옥" if lava else "녹주석", (240, 73, 21) if lava else (26, 178, 155), "plate"),
        tip=toon_material("결정면", (255, 159, 39) if lava else (112, 241, 207), "metal"),
        eye=glow_material("금빛", (255, 164, 43), 1.45),
        vein=glow_material("광맥", (255, 97, 13) if lava else (46, 228, 195), 1.28))


def cut(name, size, rings, sides=7, bevel=.009, skew=.07):
    """높이·폭·앞뒤 치우침이 다른 단면을 이어 맨 돌과 쌍정의 절리면을 깎는다."""
    x, y, z = size
    bm = bmesh.new()
    rows = []
    for h, k, dx in rings:
        row = []
        for i in range(sides):
            a = tau*(i+.5)/sides
            r = k*(1 + skew*sin(3*a + h))
            row.append(bm.verts.new((x*(dx + .5*r*cos(a)), y*.5*r*sin(a), z*h)))
        if rows:
            prev = rows[-1]
            for i in range(sides):
                bm.faces.new((prev[i-1], prev[i], row[i], row[i-1]))
        rows.append(row)
    bm.faces.new(list(reversed(rows[0])))
    bm.faces.new(rows[-1])
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2,
                        profile=.5, affect="EDGES", clamp_overlap=True)
    return _finish(bm, name, False)


def rock(size, name="절리암"):
    return cut(name, size, [(-.5, .62, .04), (-.19, 1, 0), (.23, .96, -.04), (.5, .63, .015)])


def shard(r, length, name="수정"):
    return cut(name, (2*r, 2*r, length), [(-.5, .54, 0), (-.27, 1, 0), (.24, .91, 0),
                                         (.5, .09, .055)], 6, .004, 0)


def plate(size, taper=.12, name="판석"):
    return box(name, *size, min(size)*.18, 2, taper)


def core(rig, joint, m, at, r, gold=False):
    x, y, z = at
    for i, (rad, depth, color) in enumerate(((1.23, .052, "seam"), (1, .044, "iron" if gold else "edge"),
                                             (.72, .039, "eye" if gold else "vein"))):
        rig.add(joint, cylinder("심장 테", r*rad, r*rad*.87, depth, 6, .005),
                m[color], (x+i*.018, y, z), FRONT)
    rig.add(joint, shard(.43*r, 1.21*r), m["tip"], (x+.061, y, z), (0, 0, .3))


def spire(rig, joint, m, at, r, h, rot=(0, 0, 0), stone=False):
    rig.add(joint, shard(r, h, "암봉" if stone else "결정"), m["rock" if stone else "gem"], at, rot)
    axis = Vector((sin(rot[1])*cos(rot[0]), -sin(rot[0]), cos(rot[0])*cos(rot[1])))
    rig.add(joint, cylinder("결정 띠", r*.995, r*.945, .027, 6, .004),
            m["edge" if stone else "tip"], Vector(at)-axis*(h*.17), rot)


def golem(tier, role="infantry"):
    k = int(tier[-1])
    boss = role == "boss"
    wall = role == "armored"
    lava = (boss and k == 3) or (role == "infantry" and k == 4)
    m, rig = palette(lava), Rig()
    b = biped.BipedBody(thigh=.188, shin=.18, ankle=.072, hip_width=.133, spine=.079,
                        neck=.319, shoulder=(.003, .333 if wall or boss else .307, .244),
                        upper_arm=.208, fore_arm=.204, stride=.61, lift=.093, bob=.031,
                        arm_swing=.47 if wall else .61, lean=.081, heavy=1)
    biped.build_skeleton(rig, b)
    rig.add("pelvis", rock((.332, .419, .208), "골반"), m["dark"])
    rig.add("spine", rock((.388, .467, .36)), m["seam"], (0, 0, .15))
    rig.add("spine", rock((.42, .572, .277), "흉곽"), m["gem" if lava else "rock"], (-.012, 0, .24))
    for i in range(2):
        rig.add("spine", plate((.178, .264+.042*i, .091), -.12), m["rock" if i else "dark"],
                (.106, 0, .002+.087*i), (0, -.19, 0))
    # 눈썹과 턱을 독립된 쐐기로 깎아 작은 눈구멍의 명암을 유지한다.
    rig.add("head", rock((.298, .312, .299), "두개"), m["rock"], (.068, 0, .102))
    rig.add("head", plate((.089, .236, .101)), m["seam"], (.182, 0, .095))
    rig.add("head", plate((.14, .194, .082), -.18), m["edge"], (.179, 0, .026))
    for side, s in SIDES:
        arm, fore, hand = "arm_"+side, "fore_"+side, "hand_"+side
        rig.add("head", plate((.042, .078, .033)), m["vein" if wall and k==4 else "eye"],
                (.224, s*.058, .094), (s*.19, 0, -s*.23))
        rig.add("head", rock((.127, .166, .092), "눈썹돌"), m["edge" if wall else "rock"],
                (.188, s*.069, .146), (s*.22, 0, -s*.26))
        rig.add("head", plate((.093, .05, .12)), m["dark"], (.147, s*.119, .057), (0, -.19, 0))
        rig.add("spine", rock((.176, .25, .215), "가슴판"), m["gem" if boss and k==2 else "edge"],
                (.146, s*.132, .235), (-s*.24, .07, -s*.38))
        rig.add("spine", rock((.165, .282, .241)), m["dark"], (-.156, s*.119, .223), (s*.22, 0, s*.3))
        rig.add(arm, rock((.197, .184, .295)), m["dark"], (0, 0, -.087))
        rig.add(arm, rock((.353, .321, .286), "어깨 바위"), m["rock"], (0, s*.029, .026))
        rig.add(arm, rock((.257, .248, .155), "덧돌"), m["edge"], (-.022, s*.055, .103), (-s*.25, -.15, 0))
        rig.add(fore, rock((.166, .16, .167), "팔꿈치"), m["seam"])
        rig.add(fore, rock((.235, .218, .269), "아래팔"),
                m["gem" if role=="infantry" and k==2 else "rock"], (0, 0, -.102))
        rig.add(fore, plate((.14, .071, .189)), m["edge"], (0, s*.083, -.095), (0, -.13, 0))
        rig.add(hand, rock((.219, .211, .208), "주먹"), m["dark"], (.026, 0, -.049))
        for i in (-1, 0, 1):
            rig.add(hand, plate((.093, .056, .104), .2), m["rock"], (.106, i*.057, -.066), (0, -.25, 0))
        rig.add(hand, rock((.095, .082, .12), "엄지"), m["edge"], (.062, -s*.079, -.026))
        rig.add("thigh_"+side, rock((.217, .211, .263)), m["rock"], (0, 0, -.085))
        rig.add("shin_"+side, plate((.189, .178, .219), .14), m["dark"], (0, 0, -.076))
        rig.add("shin_"+side, rock((.109, .172, .141), "무릎"), m["edge"], (.078, 0, -.01))
        rig.add("foot_"+side, plate((.278, .206, .135), .27, "발판"), m["rock"], (.041, 0, -.0045))
        for j in (-1, 1):
            rig.add("foot_"+side, plate((.09, .088, .081)), m["edge"], (.144, j*.047, -.027))
    core(rig, "spine", m, (.212, 0, .171), .079 if boss else .063, lava or k==2)
    if wall:
        rampart(rig, m, k)
    elif boss:
        giant(rig, m, k)
    else:
        infantry(rig, m, k)
    return rig, Motion(rig, b, boss)


def faults(rig, m, large):
    """교차하는 뜨거운 이음선과 식은 용암 껍질."""
    for side, s in SIDES:
        for j, z in enumerate((.074, .193, .284)):
            rig.add("spine", plate((.031, .153, .026)), m["eye" if j==1 else "vein"],
                    (.213, s*(.074+.013*j), z), ((-1)**j*s*.36, .11, -s*.24))
        for joint, z, radius in (("arm_", .015, .17), ("fore_", -.103, .116), ("shin_", -.112, .108)):
            rig.add(joint+side, cylinder("용암 틈", radius, radius*.98, .034, 8, .004),
                    m["vein"], (0, 0, z), (.22*s, -.14, 0))
        rig.add("head", plate((.028, .032, .117)), m["eye"], (.198, s*.061, .198), (s*.37, -.51, 0))
        if large:
            for i in range(3):
                h = (.55, .384, .27)[i]
                x, y = -.149, s*(.155+.107*i)
                rig.add("spine", cut("화산", (.24, .22, h), [(-.5, 1, 0), (.08, .82, 0), (.5, .53, -.09)]),
                        m["dark"], (x, y, .319+h*.25), (-s*.28, -.24, 0))
                rig.add("spine", cylinder("분화구", .072, .056, .054, 7, .005), m["eye"],
                        (x-.13*h-.024, y+s*.13*h, .318+h*.72), (-s*.28, -.24, 0))
                rig.add("spine", plate((.025, .026, .64*h)), m["vein"],
                        (x+.072, y+s*.074*h, .339+h*.32), (-s*.31, -.4, 0))


def infantry(rig, m, k):
    for side, s in SIDES:
        if k == 1:
            for i in range(3):
                rig.add("arm_"+side, rock((.095, .082, .089), "자갈"), m["edge" if i==1 else "dark"],
                        (.095-.107*i, s*.132, .036+.031*(i%2)))
        elif k == 2:
            rig.add("spine", plate((.082, .32, .233), -.065), m["dark"],
                    (.151, s*.14, .242), (s*.38, 0, -s*.36))
            rig.add("spine", plate((.035, .29, .029)), m["eye"], (.207, s*.14, .257), (s*.38, 0, -s*.36))
            spire(rig, "arm_"+side, m, (-.033, s*.116, .095), .116, .316, (-s*.74, -.36, 0), True)
        elif k == 3:
            column(rig, "spine", m, (-.147, s*.174, .389), .079, .458, s*.19)
            for z in (-.044, -.176):
                rig.add("fore_"+side, cylinder("철광석 띠", .129, .127, .052, 9, .009), m["iron"], (0, 0, z))
        else:
            rig.add("arm_"+side, plate((.316, .275, .137), .25), m["dark"], (0, s*.039, .137), (-s*.27, 0, 0))
            spire(rig, "spine", m, (-.142, s*.197, .373), .123, .367, (-s*.41, -.36, 0))
    if k == 4:
        faults(rig, m, False)


def column(rig, joint, m, at, r, h, tilt=0):
    x, y, z = at
    rig.add(joint, cylinder("기둥", r, r*.9, h, 8, .009), m["edge"], at, (-tilt, 0, 0))
    for s in (-1, 1):
        rig.add(joint, plate((2.29*r, 2.29*r, .067), .04, "주두"), m["rock"],
                (x, y+s*h*.43*sin(tilt), z+s*h*.43*cos(tilt)), (-tilt, 0, 0))
    for s in (-1, 1):
        rig.add(joint, plate((.016, .019, .63*h)), m["dark"], (x+.88*r, y+s*.28*r, z), (-tilt, 0, 0))


def battlement(rig, joint, m, at, r):
    x, y, z = at
    rig.add(joint, cylinder("성벽", r*.89, r, .105, 8, .008), m["edge"], at)
    for i in range(6):
        a = tau*i/6
        rig.add(joint, plate((.51*r, .59*r, .071)), m["rock"],
                (x+.71*r*cos(a), y+.71*r*sin(a), z+.068), (0, 0, a))


def rampart(rig, m, k):
    # 방패는 손을 덮고, 각각 판석·기둥문·쌍성벽·쌍비석으로 커진다.
    for side, s in SIDES:
        if k == 2:
            column(rig, "arm_"+side, m, (0, s*.058, -.021), .151, .354)
            column(rig, "fore_"+side, m, (0, 0, -.087), .126, .236)
        if k == 3:
            column(rig, "spine", m, (-.157, s*.18, .367), .096, .432)
            battlement(rig, "spine", m, (-.157, s*.209, .579), .113)
        if k == 4:
            spire(rig, "head", m, (0, s*.091, .221), .07, .237, (-s*.28, -.17, 0), True)
            rig.add("arm_"+side, plate((.369, .19, .364), .29), m["edge"], (0, s*.089, .073), (-s*.31, 0, 0))
        if k < 3 and s == -1:
            continue
        j = "shield_"+side
        rig.joint(j, "hand_"+side, (.176, s*.055, .053))
        rig.add(j, plate((.116, .364, .607), -.062, "방패"), m["dark"])
        rig.add(j, plate((.068, .323, .556), -.068), m["edge"], (.053, 0, 0))
        rig.add(j, plate((.051, .273, .487), -.055), m["rock"], (.077, 0, 0))
        if k in (1, 4):
            core(rig, j, m, (.105, 0, 0), .087)
            for t in (-1, 1):
                for d in (-1, 1):
                    rig.add(j, plate((.027, .031, .181)), m["vein" if k==4 else "dark"],
                            (.107, d*.071, t*.162), (-d*t*.72, 0, 0))
        else:
            for t in (-1, 1):
                column(rig, j, m, (.098, t*.119, 0), .044, .521)
            for t in (-1, 0, 1):
                rig.add(j, plate((.117, .089, .104)), m["edge"], (.045, t*.134, .317))
    if k == 2:
        battlement(rig, "head", m, (.063, 0, .229), .164)


def giant(rig, m, k):
    if k == 1:
        # 쇄석 철퇴의 덩어리는 팔을 내렸을 때도 바닥과 떨어지도록 손 위쪽에 둔다.
        j = "maul"
        rig.joint(j, "hand_R", (.143, -.056, .014))
        rig.add(j, cylinder("돌자루", .034, .041, .67, 9, .006), m["iron"], (0, 0, .133))
        rig.add(j, rock((.371, .358, .359), "쇄석추"), m["dark"], (0, 0, .442))
        for t in (-1, 1):
            rig.add(j, cylinder("추 테", .164, .16, .054, 8, .008), m["iron"], (0, 0, .442+t*.091))
        for i in range(7):
            a = tau*i/7
            rig.add(j, shard(.072, .178, "돌기"), m["edge"], (.185*cos(a), .185*sin(a), .442), (0, pi/2, a))
        spire(rig, j, m, (0, 0, .61), .084, .197, stone=True)
        for i in range(3):
            spire(rig, "arm_L", m, (0, .06+i*.058, .141-i*.02), .077, .23, (-.35-i*.41, 0, 0), True)
    elif k == 2:
        for i in range(7):
            a = tau*i/7
            spire(rig, "head", m, (.05+.126*cos(a), .126*sin(a), .284),
                  .049, .243+.064*cos(a), (-.29*sin(a), .29*cos(a), 0))
        for side, s in SIDES:
            for i in range(3):
                spire(rig, "arm_"+side, m, (-.063, s*(.042+i*.061), .179-i*.037),
                      .093, .424-i*.074, (-s*(.39+i*.42), -.23, 0))
            spire(rig, "fore_"+side, m, (0, s*.121, -.037), .072, .254, (-s*.59, .21, 0))
    elif k == 3:
        faults(rig, m, True)
    else:
        battlement(rig, "spine", m, (-.122, 0, .549), .174)
        for side, s in SIDES:
            column(rig, "arm_"+side, m, (-.01, s*.039, .088), .157, .259)
            for i in range(3):
                spire(rig, "spine", m, (-.135, s*(.206+i*.102), .446-i*.046),
                      .121-i*.014, .533-i*.092, (-s*(.22+.29*i), -.19, 0), i==1)
            for i in range(2):
                spire(rig, "fore_"+side, m, (-.047+i*.085, s*.128, .022-i*.036),
                      .063, .311-.08*i, (-s*.59, -.27, 0))
        spire(rig, "head", m, (.143, 0, .252), .069, .191)


def boulder(tier):
    """열두 접지면의 외접 반경과 구름 주기를 맞추고 옆면에는 광맥을 노출한다."""
    rig, m = Rig(), palette(True)
    b = Boulder(.36)
    rig.joint("shell", None, (0, 0, b.radius))
    rig.add("shell", cylinder("용암 속돌", .305, .305, .292, 12, .032),
            m["gem"], rot=(pi/2, 0, 0))
    for i in range(12):
        a = tau*i/12
        for row in (-1, 0, 1):
            angle = a + .21*row
            r = .286 if row==0 else .236
            stone = plate((.183 if not row else .151, .195, .148), .08, "구름 면")
            mat = ("rock", "dark", "rock", "edge", "rock")[(i+row*2)%5]
            rig.add("shell", stone, m[mat], (r*sin(angle), row*.181, r*cos(angle)), (-row*.704, angle, 0))
    for _, s in SIDES:
        rig.add("shell", rock((.432, .213, .438)), m["dark"], (0, s*.245, 0))
        rig.add("shell", cylinder("광맥", .131, .131, .042, 7, .005), m["vein"], (0, s*.321, 0), (pi/2, 0, 0))
        rig.add("shell", rock((.223, .077, .211)), m["rock"], (0, s*.339, 0))
        for i in range(3):
            a = tau*i/3
            rig.add("shell", plate((.041, .031, .136)), m["eye"],
                    (.139*sin(a), s*.308, .139*cos(a)), (0, a+.36, 0))
    return rig, Motion(rig, b)


def beast(tier):
    k = int(tier[-1])
    rig, m = Rig(), palette()
    legs = []
    bulk = .91+.055*(k-2)
    for end, sign in (("F", 1), ("B", -1)):
        for side, s in SIDES:
            x, y = sign*.235, s*.127
            legs.append(legged.LegSpec(end+side, (x, y, -.027), (x, y+s*.017), .216, .216,
                                       (-sign, s*.085, 0), 0 if sign==s else .5, .046))
    b = legged.LeggedBody(.438, legs, stride=.707, duty=.51, lift=.115, bob=.044, pitch=.041, sway=.044)
    legged.build_skeleton(rig, b, (.347, 0, .075), (-.341, 0, .04))
    rig.add("body", rock((.841, .414*bulk, .443*bulk), "몸통"), m["dark"])
    rig.add("body", rock((.474, .461*bulk, .528*bulk), "흉부"), m["rock"], (.158, 0, .04))
    rig.add("body", rock((.357, .365, .329)), m["rock"], (-.248, 0, .01))
    for leg in legs:
        s = 1 if leg.name.endswith("L") else -1
        front = leg.name.startswith("F")
        a, lower, paw = (leg.name+suffix for suffix in ("_a", "_b", "_c"))
        rig.add(a, rock((.207, .151, .328), "허벅지"), m["rock"], (0, 0, -.072))
        rig.add(a, rock((.182, .102, .254), "겉판"), m["edge"], (0, s*(-1 if front else 1)*.07, -.047))
        rig.add(lower, rock((.133, .129, .262)), m["dark"], (0, 0, -.102))
        rig.add(lower, rock((.147, .143, .133), "발꿈치"), m["rock"])
        rig.add(paw, plate((.165, .129, .092), .23), m["rock"], (.026, 0, 0))
        for d in (-1, 0, 1):
            rig.add(paw, plate((.078, .038, .059), .31), m["gem" if k==4 else "edge"],
                    (.093, d*.04, -.014), (0, .075, 0))
    rig.add("head", rock((.364, .345, .306), "쐐기 두개"), m["rock"], (.086, 0, .018))
    rig.add("head", plate((.231, .211, .099)), m["dark"], (.218, 0, -.107), (0, -.08, 0))
    rig.add("head", rock((.238, .226, .163), "주둥이"), m["edge"], (.231, 0, -.023))
    rig.add("head", plate((.079, .162, .075), -.12), m["seam"], (.329, 0, -.003))
    for side, s in SIDES:
        rig.add("head", plate((.108, .041, .039)), m["eye"], (.177, s*.125, .048), (0, .35, -s*.42))
        rig.add("head", rock((.22, .121, .082)), m["dark"], (.127, s*.118, .106), (0, .31, -s*.21))
        rig.add("head", shard(.067, .217, "귀"), m["edge"], (-.013, s*.114, .149), (-s*.31, -.61, 0))
        rig.add("head", shard(.033, .113, "송곳니"), m["tip" if k==4 else "edge"],
                (.253, s*.098, -.073), (0, pi-.18, 0))
        rig.add("body", rock((.29, .162, .353)), m["rock"], (.199, s*.187, .049), (0, -.34, 0))
        if k >= 3:
            spire(rig, "body", m, (.164, s*.261, .091), .054, .193, (-s*.21, -.58, 0))
            spire(rig, "head", m, (.286, s*.078, .099), .062, .218, (-s*.22, .91, 0), k==3)
        else:
            rig.add("body", plate((.32, .032, .029)), m["eye"], (.072, s*.136, .223), (0, -.26, s*.18))
    for i in range(k+1):
        x = .202-.125*i
        h = (.182, .33, .532)[k-2]*(1-.132*i)
        spire(rig, "body", m, (x, 0, .197+.291*h-.022*i), .116-.011*i, h, (0, -.61, 0), k<4)
    rig.add("tail", rock((.273, .116, .119)), m["dark"], (-.094, 0, 0), (0, -.18, 0))
    rig.add("tail", shard(.074, .214, "꼬리끝"), m["gem" if k==4 else "edge"], (-.224, 0, .018), (0, -1.21, 0))
    return rig, Motion(rig, b)


def spirit(tier):
    k = int(tier[-1])
    rig, m = Rig(), palette()
    b = hover.HoverBody(height=.567, stride=.91, bob=.059, lean=.038, sway=.096,
                        spins={"pulse": (tau/6, 1), "orbit": (pi, -1)})
    hover.build_skeleton(rig, b, {"pulse": ("body", (0, 0, .055)), "orbit": ("body", (0, 0, 0))})
    radius = (.187, .124, .119, .105)[k-1]
    height = (.745, .541, .463, .725)[k-1]
    z = (0, 0, .079, .119)[k-1]
    rig.add("pulse", shard(radius, height), m["gem"], (0, 0, z))
    for i in range(6):
        a = i*tau/6
        rig.add("pulse", shard(.021, .453*height), m["tip"],
                (.906*radius*cos(a), .906*radius*sin(a), z), (0, -.033, a))
    for s in (-1, 1):
        rig.add("orbit", rock((.234, .253, .261), "위성암"), m["rock"], (0, s*.354, -.071))
        rig.add("orbit", rock((.156, .172, .104)), m["dark"], (0, s*.354, -.161))
        spire(rig, "orbit", m, (0, s*.372, .072), .067, .203, (-s*.3, 0, 0))
        for i in range(3):
            rig.add("orbit", rock((.059, .065, .074)), m["edge"], (s*(.193+i*.052), s*.236, -.12+.104*i))
    if k == 1:
        for i in range(6):
            a = tau*i/6
            rig.add("pulse", shard(.055, .166), m["tip" if i%2 else "dark"],
                    (.135*cos(a), .135*sin(a), -.191), (0, .49, a))
            rig.add("pulse", plate((.037, .044, .059), .2, "띠 고정석"), m["iron"],
                    (.181*cos(a), .181*sin(a), -.033), (0, 0, a))
        rig.add("body", torus("결정 띠", .187, .014, 12, 6), m["iron"], (0, 0, .021))
    if k == 2:
        for i in range(12):
            a = i*tau/12
            rig.add("body", plate((.123, .139, .177), .16), m["edge" if i%3==0 else "dark"],
                    (0, .254*sin(a), .042+.356*cos(a)), (-a, 0, 0))
        rig.add("body", torus("공명륜", .265, .016, 24, 6), m["vein"], (.021, 0, .042),
                FRONT, (1.33, 1, 1))
    if k >= 3:
        for i in range(3):
            r = (.231 if k==3 else .324) - .035*i
            rig.add("body", cylinder("층단", r, r+.026, .106, 8, .011), m["dark" if i%2==0 else "rock"],
                    (0, 0, -.269+.096*i))
            rig.add("body", cylinder("층단 테", r+.028, r+.029, .023, 8, .004),
                    m["iron" if k==4 else "vein"], (0, 0, -.228+.096*i))
        for i in range(6):
            a = i*tau/6
            spire(rig, "body", m, (.149*cos(a), .149*sin(a), .066),
                  .062, .343 if k==3 else .206, (-.37*sin(a), .37*cos(a), 0))
        if k == 4:
            for i in range(12):
                a = i*tau/12
                rig.add("orbit", plate((.079, .112, .093)), m["edge" if i%3 else "gem"],
                        (.249*cos(a), .249*sin(a), .279), (0, .14, a))
            rig.add("orbit", torus("천구", .25, .016, 24, 6), m["vein"], (0, 0, .279))
    return rig, Motion(rig, b)


BUILDERS = {
    "stone-infantry": (golem, "stone_motion", .92),
    "stone-armored": (partial(golem, role="armored"), "stone_motion", .85),
    **{f"stone-boss-t{k}": (partial(golem, role="boss"), "stone_motion", scale)
       for k, scale in enumerate((.79, .78, .652, .681), 1)},
    "stone-runner-t1": (boulder, "stone_motion", 1.12),
    "stone-runner": (beast, "stone_motion", .97),
    "stone-special": (spirit, "stone_motion", 1.04),
}
