"""R6 군체 벌레. 흑청 각질, 유광 이마와 금빛 성장선, 옥색 겹눈을 공유한다."""

from math import cos, sin, tau

import bmesh
from mathutils import Matrix, Vector

import kit
from insect_motion import Leg, Swarm

SIDES = (-1, 1)


def sweep(name, points, aspect=1, sides=10):
    """중심선에 반지름이 다른 단면을 잇는다. 직전 단면 축을 투영해 굽은 끝의 비틀림을 막는다."""
    bm = bmesh.new()
    path = [Vector(pt[:3]) for pt in points]
    rings = []
    axis = None
    for i, point in enumerate(path):
        tangent = (path[min(i+1, len(path)-1)] - path[max(0, i-1)]).normalized()
        if axis is None:
            axis = Vector((0, 0, 1) if abs(tangent.z) < .92 else (1, 0, 0))
        axis = (axis - tangent * axis.dot(tangent)).normalized()
        across = tangent.cross(axis)
        radius = points[i][3]
        ring = []
        for k in range(sides):
            a = tau*k/sides
            ring.append(bm.verts.new(point + radius * (axis * cos(a)*aspect + across*sin(a))))
        if rings:
            prev = rings[-1]
            for k in range(sides):
                bm.faces.new((prev[k-1], prev[k], ring[k], ring[k-1]))
        rings.append(ring)
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    return kit._finish(bm, name, smooth=True, sharp_deg=49)


def shield(length, width, height):
    """뒤로 뾰족하고 이마 쪽이 가파른 등딱지. 아래쪽은 납작하게 접어 겹판의 챙을 낸다."""
    bm = bmesh.new()
    rows = []
    for x, radius in ((-1,.09), (-.85,.55), (-.58,.85), (-.19,.99), (.26,1), (.61,.91),
                      (.84,.70), (.96,.44), (1,.15)):
        row = []
        for y, z in ((0,1), (-.48,.89), (-.82,.61), (-.98,.26), (-1,.08), (-.95,-.04),
                     (0,-.18), (.95,-.04), (1,.08), (.98,.26), (.82,.61), (.48,.89)):
            row.append(bm.verts.new((length*x, width*y*radius, height*(z*radius + .075*x))))
        if rows:
            prev = rows[-1]
            for i in range(len(row)):
                bm.faces.new((prev[i-1], prev[i], row[i], row[i-1]))
        rows.append(row)
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    return kit._finish(bm, "각질 겹판", True, 43)


class Chitin:
    def __init__(self, b):
        self.b = b
        self.rig = b.rig
        self.ink = kit.toon_material("키틴 틈", (29, 33, 51), "matte")
        self.hide = kit.toon_material("유연한 마디", (57, 64, 79), "skin")
        self.blue = kit.toon_material("쪽빛 갑각", (66, 85, 109), "plate")
        self.steel = kit.toon_material("경화 각질", (119, 141, 159), "metal")
        self.gold = kit.toon_material("호박색 성장선", (244, 155, 37), "metal")
        self.teal = kit.toon_material("옥빛 결정", (28, 182, 162), "plate")
        self.eye = kit.glow_material("겹눈", (56, 234, 205), 1.2)

    def oval(self, joint, mat, at, size, rot=(0,0,0)):
        self.rig.add(joint, kit.ellipsoid("마디", *size, segments=16, rings=10), mat, at, rot)

    def arc(self, joint, mat, points, aspect=1, sides=10):
        self.rig.add(joint, sweep("각질 곡면", points, aspect, sides), mat)

    def cap(self, joint, at, size, mat=None, trim=None, rot=(0,0,0)):
        x, y, z = at
        l, w, h = size
        self.rig.add(joint, shield(l, w, h), mat or self.blue, at, rot)
        self.rig.add(joint, shield(l*1.015, w*1.02, h*.77), trim or self.gold, (x,y,z-.023), rot)

    def face(self, joint="head", big=False, antenna=True):
        self.oval(joint, self.hide, (0,0,0), (.162,.174,.141))
        self.cap(joint, (-.012,0,.024), (.164,.18,.148), trim=self.ink)
        self.arc(joint, self.steel, [(-.10,0,.142,.024), (.025,0,.164,.044), (.12,0,.128,.034),
                                     (.163,0,.026,.016)])
        for s in SIDES:
            a = .086 if big else .061
            for mat, x, y, k in ((self.ink,.088,.125,1.24), (self.teal,.106,.134,1),
                                 (self.eye,.126,.15,.71)):
                self.oval(joint, mat, (x,s*y,.022), (a*k,a*.78*k,a*1.15*k), (0,-.36,s*.48))
            self.arc(joint, self.steel, [(.096,s*.084,-.046,.047),(.187,s*.098,-.075,.034),
                                         (.226,s*.046,-.060,.009)])
            if antenna:
                j = f"feel{s}"
                self.rig.joint(j, joint, (.012,s*.081,.123))
                self.arc(j, self.ink, [(0,0,0,.021), (.048,s*.064,.149,.016),
                                       (.165,s*.097,.21,.011), (.21,s*.13,.216,.009)])
                self.oval(j, self.gold, (.21,s*.13,.216), (.035,.019,.019))

    def legs(self, plated=False):
        for leg in self.b.legs:
            j, shin, toe = (leg.name + k for k in "abc")
            u, v = leg.upper, leg.lower
            self.rig.joint(j, leg.parent, leg.hip)
            self.rig.joint(shin, j, (0,0,-u))
            self.rig.joint(toe, shin, (0,0,-v))
            r = .069 if plated else .046
            self.arc(j, self.blue, [(0,0,0,r*.66), (0,0,-u*.38,r), (0,0,-u*.85,r*.91), (0,0,-u,r*.56)])
            self.oval(shin, self.gold if plated else self.hide, (0,0,0), (r*.84,)*3)
            self.arc(shin, self.ink, [(0,0,0,.034), (0,0,-v*.68,.029), (0,0,-v,.018)])
            self.arc(shin, self.steel if plated else self.blue,
                     [(0,0,-.014,r), (.012,0,-.074,r*1.09), (0,0,-v*.79,r*.51)])
            self.arc(toe, self.ink, [(-.019,0,0,.021),(.02,0,0,.023),(.065,0,-.015,.008)])
            if plated:
                self.arc(shin, self.ink, [(0,0,-v*.50,r*.90), (0,0,-v*.58,r*.83)])

    def arms(self, pincers=False):
        for s in SIDES:
            arm, jaw = f"arm{s}", f"jaw{s}"
            self.rig.joint(arm, "body", (.137,s*.158,.068))
            self.arc(arm, self.hide, [(0,0,0,.061), (.058,s*.125,-.088,.056), (.198,s*.156,.004,.044)])
            self.cap(arm, (.02,s*.056,.012), (.113,.106,.124))
            self.rig.joint(jaw, arm, (.19,s*.156,0))
            if pincers:
                self.oval(jaw, self.blue, (.057,0,0), (.125,.103,.101))
                for k in SIDES:
                    self.arc(jaw, self.steel if k == s else self.gold,
                             [(.066,k*.047,0,.062), (.157,k*.095,.012,.053),
                              (.236,k*.069,.026,.033), (.292,k*.013,.029,.009)], 1.36)
                    self.arc(jaw, self.ink, [(.155,k*.075,.011,.026), (.165,k*.024,.011,.009)])
            else:
                self.arc(jaw, self.steel, [(0,0,0,.064), (.142,s*.036,.096,.051),
                                           (.223,s*.013,.057,.033), (.28,-s*.044,-.139,.008)], 1.38)
                self.arc(jaw, self.gold, [(0,0,-.035,.024), (.132,s*.024,.048,.021),
                                          (.199,0,.024,.009)])

    def finish(self):
        print("[insect] 부품", sum(len(j.pieces) for j in self.rig.joints.values()))
        return self.rig, self.b


def tripod(height, heavy=False, boss=False):
    b = Swarm(kit.Rig(), height, .47 if heavy else .54, boss)
    for i, k in enumerate((1,0,-1)):
        for s in SIDES:
            leg = Leg(f"leg{i}_{s}", (.148*k, .142*s,-.039), (.312*k,(.41-.071*abs(k))*s),
                          .238,.339,(.56*k,.86*s,1.2), ((i + (s>0))%2)*.5, .023)
            b.legs.append(leg)
    m = Chitin(b)
    m.legs(heavy)
    return m


def infantry(tier):
    ant, mantis, spear, crab = (tier == f"t{i}" for i in range(1,5))
    m = tripod(.354 if ant else .39, crab)
    m.rig.joint("tail", "body", (-.146,0,0))
    m.oval("tail", m.ink, (-.164,0,.038), (.235,.187,.178))
    for i in range(3):
        m.cap("tail", (-.308 + .106*i,0,.041), (.113,.174 if i == 0 else .199,.18),
              trim=m.gold if i == 1 else m.hide, rot=(0,-.29+.19*i,0))
    m.oval("body", m.hide, (0,0,0), (.238,.179,.165))
    m.cap("body", (.04,0,.034), (.208,.217,.22))
    m.rig.joint("head", "body", (.238,0,.122 if ant else .187))
    m.face(antenna=ant or mantis)
    if ant:
        for s in SIDES:
            m.rig.joint(f"jaw{s}", "head", (.119,s*.084,-.048))
            m.arc(f"jaw{s}", m.steel, [(0,0,0,.046),(.119,s*.061,-.042,.041),(.183,-s*.022,.042,.009)])
    elif spear:
        m.arc("head", m.gold, [(.044,0,.07,.082),(.16,0,.18,.054),(.259,0,.267,.026),
                              (.386,0,.412,.009)], 1.34)
        for s in SIDES:
            m.arc("body", m.steel, [(.022,s*.122,.116,.065),(-.099,s*.23,.25,.042),
                                    (-.173,s*.253,.324,.008)])
    else:
        m.arms(crab)
        if crab:
            for s in SIDES:
                m.arc("head", m.gold, [(-.035,s*.096,.075,.051),(-.093,s*.211,.154,.043),
                                       (-.083,s*.225,.293,.008)])
    return m.finish()


def wings(m, tier, queen):
    """날개의 앞맥·마디맥과 두 쌍의 서로 다른 막. 잠자리는 옆으로, 매미는 등 뒤로 길다."""
    membrane = kit.toon_material("막날개", (171,219,219) if tier != "t2" else (255,194,71), "plate")
    for s in SIDES:
        for i in range(2):
            j = f"wing{i}_{s}"
            m.rig.joint(j, "body", (.04-.145*i,s*.095,.116))
            x, y, w = {
                "t1": (-.46,.39,.105), "t2": (-.55,.32,.151),
                "t3": (-.34,.48,.109), "t4": (-.063,.595,.085)
            }[tier]
            if queen:
                x, y, w = -.38,.49,.146
            x -= .124*i
            y *= s*(1-.44*i if tier != "t4" else 1-.15*i)
            w *= 1-.24*i
            # 같은 뿌리에서 비스듬히 뻗는 앞맥과 두꺼운 막의 단면.
            m.arc(j, membrane if not i else m.teal,
                  [(0,0,0,.027), (.32*x,.32*y,.022,.68*w), (.74*x,.74*y,.044,w),
                   (.93*x,.93*y,.049,.69*w), (x,y,.046,.14*w)], .23, 12)
            m.arc(j, m.blue, [(0,0,.015,.016), (.38*x,.38*y,.043,.015),
                              (.76*x,.76*y,.066,.012), (x,y,.051,.009)])
            for u in (.49,.7):
                m.arc(j, m.gold if queen else m.steel,
                      [(u*x,u*y,.057,.011), ((u+.11)*x-.63*w*abs(y), (u+.11)*y+s*.69*w*x,.052,.008)])
            m.oval(j, m.gold, (.055*x,.055*y,.012), (.054,.049,.05))


def flyer(tier, queen=False):
    mantis, cicada, wasp, dragon = (tier == f"t{i}" for i in range(1,5))
    b = Swarm(kit.Rig(), .39 if queen else .17, .82, queen, flying=True)
    m = Chitin(b)
    m.oval("body", m.hide, (0,0,0), (.209,.153,.152))
    m.cap("body", (0,0,.033), (.193,.173,.146))
    m.rig.joint("head", "body", (.225,0,.094 if queen else .062))
    m.face(big=dragon or cicada, antenna=not dragon)
    wings(m, tier, queen)
    m.rig.joint("tail", "body", (-.124,0,0))
    if dragon:
        for i in range(6):
            x = -.076*i
            m.arc("tail", m.teal if i%2 else m.blue, [(x,0,0,.057-.004*i), (x-.081,0,.006,.046-.004*i)])
        m.arc("tail", m.ink, [(-.43,0,0,.038),(-.52,0,.024,.013)])
    elif wasp or queen:
        for i, r in enumerate((.071,.137,.16,.148,.114,.068)):
            x = -.021-.064*i
            z = -i*i*(.0058 if queen else .0027)
            m.arc("tail", m.gold if i%2 else m.ink, [(x,0,z,r*.80),(x-.034,0,z-.012,r),
                                                    (x-.082,0,z-.028,r*.94)], 1.09, 16)
        m.arc("tail", m.steel, [(-.386,0,z-.014,.048),(-.485,0,z-.161 if queen else z-.094,.009)])
    else:
        m.oval("tail", m.hide, (-.161,0,0), (.227,.125,.123))
        for i in range(3):
            m.cap("tail", (-.32+i*.105,0,0), (.12,.104+i*.022,.12),
                  trim=m.teal if cicada else m.gold)
    for s in SIDES:
        for i in range(3):
            j = f"tarsus{i}_{s}"
            m.rig.joint(j, "body", (.13-.128*i,s*.088,-.037))
            x = .103-.136*i
            m.arc(j, m.hide, [(0,0,0,.036), (x*.54,s*.073,-.047,.032),
                              (x-.067,s*.102,-.13,.019), (x-.026,s*.114,-.158,.009)])
        if queen:
            m.arc("head", m.gold, [(-.057,s*.077,.078,.066),(-.118,s*.141,.21,.043),
                                   (-.079,s*.175,.303,.009)])
            m.arc("body", m.gold, [(.108,s*.102,.077,.052),(.025,s*.137,.145,.023),
                                   (-.161,s*.164,.18,.009)])
    if mantis or queen:
        m.arms()
    if queen:
        m.arc("head", m.gold, [(0,0,.136,.071),(.017,0,.226,.047),(-.044,0,.341,.01)])
        m.oval("head", m.teal, (.056,0,.22), (.037,.043,.059))
    return m.finish()


def queen(tier):
    return flyer(tier, queen=True)


def rhino(tier, king=False):
    round_back, thorn, fork, wall = (tier == f"t{i}" for i in range(1,5))
    m = tripod(.376 if king else .336, True, king)
    m.oval("body", m.ink, (-.076,0,.007), (.407,.301,.219))
    m.rig.joint("head", "body", (.279,0,.03))
    m.face(antenna=False)
    if wall or king:
        for i in range(3):
            m.cap("body", (-.339+i*.165,0,.077+i*.018), (.212,.311,.31+.029*i),
                  m.blue if i != 1 else m.hide, m.gold if i != 1 else m.steel)
            for s in SIDES:
                m.rig.add("body", kit.box("각판 흉벽", .139,.104,.11,.021,3,.21), m.steel,
                          (-.347+i*.165,s*.204,.315+i*.04), (s*-.43,0,0))
        m.cap("head", (-.021,0,.08), (.169,.219,.189), m.hide)
    else:
        m.cap("body", (-.128,0,.039), (.405,.325,.35), trim=m.steel if thorn else m.gold)
        m.cap("body", (.147,0,.049), (.188,.264,.254), m.hide)
        for s in SIDES:
            m.arc("body", m.gold if not thorn else m.ink,
                  [(-.479,s*.035,.18,.018),(-.342,s*.052,.334,.023),(-.079,s*.061,.394,.022),
                   (.096,s*.036,.362,.02),(.21,s*.028,.256,.019)])
    if thorn:
        for i in range(3):
            for s in SIDES:
                x = -.295+.165*i
                z = .233 if i == 0 else .294
                m.arc("body", m.steel, [(x,s*.166,z-.067,.076), (x-.044,s*.208,z+.048,.057),
                                        (x-.13,s*.282,z+.155,.009)], 1, 7)
    if fork or wall or king:
        m.arc("head", m.gold if king else m.steel,
              [(.07,0,.069,.096), (.214,0,.093,.077), (.313,0,.159,.047),
               (.361,0,.279,.035), (.353,0,.379,.009)], 1.33)
        for s in SIDES:
            if wall or king:
                m.arc("head", m.steel, [(.041,s*.102,.017,.071),(.172,s*.176,.013,.049),
                                        (.278,s*.221,.122,.009)])
            else:
                m.arc("head", m.gold, [(.293,0,.149,.04),(.36,s*.107,.253,.009)])
        if fork or king:
            m.arc("body", m.blue, [(.042,0,.245,.122),(.143,0,.413,.092),
                                   (.292,0,.531,.054),(.459,0,.559,.032),(.583,0,.49,.009)], 1.18)
    else:
        m.arc("head", m.steel, [(.096,0,.07,.072),(.179,0,.163,.041),(.18,0,.248,.008)])
    if king:
        for s in SIDES:
            m.rig.joint(f"jaw{s}", "head", (.074,s*.123,.016))
            m.arc(f"jaw{s}", m.gold, [(0,0,0,.073),(.137,s*.141,.035,.059),(.258,s*.089,.13,.04),
                                      (.304,-s*.028,.188,.009)])
            m.arc("body", m.gold, [(-.24,s*.122,.302,.081), (-.273,s*.204,.519,.055),
                                   (-.317,s*.235,.656,.009)])
    return m.finish()


def king(tier):
    return rhino(tier, king=True)


def brood(m, x, y, size, offset, count):
    """마디 양옆의 숨구멍과 바닥에 닿는 배발은 같은 관절에 붙인다."""
    line = []
    for i in range(count):
        j = f"grub{len(m.b.larvae)}_{i}"
        m.rig.joint(j, "body", (x-.146*i*size,y,.179*size-m.b.height))
        line.append(j)
        w = size*(1-.09*max(0,i-count+3))
        m.oval(j, m.hide, (0,0,0), (.159*size,.189*w,.149*w))
        m.cap(j, (0,0,.049*w), (.154*size,.197*w,.158*w),
              m.blue if i%2 == 0 else m.hide, m.gold if i < 2 else m.steel, (0,-.22,0))
        for s in SIDES:
            m.oval(j, m.ink, (0,s*.116*w,-.123*size), (.069*size,.066*size,.056*size))
            m.oval(j, m.teal, (.014,s*.182*w,.018*size), (.037*size,.019*size,.03*size))
        if i == 0:
            h = j+"head"
            m.rig.joint(h, j, (.151*size,0,.065*size))
            m.face(h, antenna=False)
            for s in SIDES:
                m.arc(h, m.gold, [(.042,s*.061,.092,.031),(.068,s*.123,.186,.024),
                                  (.054,s*.169,.249,.009)])
            for piece in m.rig.joints[h].pieces:
                piece.local = Matrix.Scale(size, 4) @ piece.local
    m.b.larvae.append((line,offset,size))
    return line


def chrysalis(m, joint, s, i, giant=False):
    """육각 포낭이 벌어진 꽃받침 위로 솟고 옥색 알의 밝은 핵이 겉으로 비친다."""
    x = -.08*i
    w = .155 if giant else .119
    h = .485 if giant else .364
    m.arc(joint, m.ink, [(0,s*.062,.08,w), (x,s*.144,.21,w*1.11), (x-.035,s*.195,.25,w*.93)], 1, 7)
    m.arc(joint, m.gold, [(x,s*.143,.196,w*1.11), (x-.028,s*.17,.249,w*1.05)], 1, 7)
    m.arc(joint, m.teal, [(x,s*.124,.211,w*.88),(x-.043,s*.18,h*.84,w),
                          (x-.11,s*.23,h,.042)], 1, 7)
    m.arc(joint, m.eye, [(x+.039,s*.203,.267,.038), (x-.017,s*.239,h*.85,.041),
                         (x-.099,s*.244,h,.009)], .86, 6)


def larva(tier, mother=False):
    b = Swarm(kit.Rig(), .179, .208 if tier == "t2" else .259, mother)
    m = Chitin(b)
    if tier == "t2":
        brood(m, .265,-.169,.79,0,5)
        brood(m, .143,.169,.79,.5,5)
    else:
        row = brood(m, .28,0,1,0,5)
        if tier == "t3" and not mother:
            for i, j in enumerate(row[1:4]):
                r = (.125,.184,.143)[i]
                m.oval(j, m.gold, (0,0,.192), (r*.96,r,.086))
                m.oval(j, m.teal, (-.026,0,.274), (r,r,1.22*r))
                for s in SIDES:
                    m.oval(j, m.eye, (-.025,s*.835*r,.322), (.048,.034,.056))
        if tier == "t4" or mother:
            for s in SIDES:
                for i in range(2):
                    chrysalis(m, row[1+2*i], s, i, mother)
            m.arc(row[2],m.steel, [(0,0,.142,.091),(-.048,0,.366,.072),
                                    (-.141,0,.513 if mother else .435,.01)])
        if mother:
            for s in SIDES:
                brood(m, .202,.348*s,.455,.25*s,3)
                m.arc(row[0], m.gold, [(0,s*.108,.083,.071),(.064,s*.17,.301,.042),
                                       (-.065,s*.178,.446,.011)])
    return m.finish()


def matriarch(tier):
    return larva(tier, mother=True)


def centipede(tier):
    b = Swarm(kit.Rig(), .31, .313, True)
    m = Chitin(b)
    for i in range(7):
        j = f"ring{i}"
        x = .398-.151*i
        h = .25*max(0, 1-i/3)**2
        b.segments.append(j)
        m.rig.joint(j, "body", (x,0,h))
        w = .199-.012*i
        m.oval(j, m.hide, (0,0,0), (.161,w,.136))
        m.cap(j, (0,0,.016), (.174,w+.038,.176), m.blue if i%2 else m.hide,
              m.gold if i%2 == 0 else m.steel, (0,-.28,0))
        m.arc(j, m.gold, [(0,0,.147,.055),(-.068,0,.197,.044),(-.165,0,.23,.009)])
        for s in SIDES:
            m.arc(j, m.steel, [(0,s*w*.71,.065,.053),(-.058,s*(w+.04),.123,.047),
                               (-.152,s*(w+.105),.164,.009)])
            b.legs.append(Leg(f"leg{i}_{s}", (0,s*w*.68,-.048), (x-.017*i,s*(w+.174)),
                              .226+h*.47,.307+h*.55,(.21,.82*s,1.36), (.5*(s>0)-.17*i)%1,.023,j))
    m.legs()
    m.rig.joint("head", "ring0", (.104,0,.061))
    m.face(antenna=False)
    for s in SIDES:
        m.arc("head", m.gold, [(0,s*.092,.11,.074),(-.058,s*.207,.207,.054),
                               (-.174,s*.255,.317,.009)])
        m.rig.joint(f"jaw{s}", "head", (.099,s*.123,-.064))
        m.arc(f"jaw{s}", m.gold, [(0,0,0,.073),(.112,s*.086,-.065,.058),
                                  (.207,s*.048,-.084,.039),(.245,-s*.062,.046,.009)])
        m.arc("ring6", m.steel, [(-.06,s*.07,.053,.069),(-.157,s*.154,.116,.054),
                                 (-.252,s*.183,.261,.009)])
    m.arc("head", m.steel, [(0,0,.136,.067),(-.108,0,.259,.053),(-.179,0,.36,.01)])
    return m.finish()


# 매미의 뒤로 긴 날개와 사마귀 앞다리는 피격 때 칸 가장자리까지 뻗는다.
# 지네왕은 2.2배 중 렌더에 굽는 배율까지 포함해 너비 110 world px 안에 둔다.
BUILDERS = {
    "insect-infantry": (infantry, "insect_motion", 1.08),
    "insect-runner": (flyer, "insect_motion", 1.07),
    "insect-runner-t1": (flyer, "insect_motion", 1.02),
    "insect-runner-t2": (flyer, "insect_motion", .965),
    "insect-armored": (rhino, "insect_motion", 1.04),
    "insect-special": (larva, "insect_motion", 1.13),
    "insect-boss-t1": (queen, "insect_motion", .96),
    "insect-boss-t2": (king, "insect_motion", .94),
    "insect-boss-t3": (matriarch, "insect_motion", .99),
    "insect-boss-t4": (centipede, "insect_motion", .728),
}
