"""V10 고원. 모든 좌표는 V9와 같은 셀 단위이며 z만 위쪽이다."""

import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Vector

import biomes_v9 as v9


# 그늘, 풀밭, 양지, 마른 풀, 흙길, 암반, 층리, 수관 끝, 목책, 깃발
PALETTES = {
    "meadow": ("427847", "78ac45", "a5c850", "c6bf61", "ae804d", "836048", "cfab73", "d2d950", "b66d36", "e75b32"),
    "river": ("25675e", "48966b", "84bd70", "b4c369", "997e57", "515b60", "9c9780", "a4da68", "a05a35", "f7b233"),
    "ochre": ("a65836", "ce8044", "e5ab5e", "efc87b", "994927", "813829", "e68a4c", "e2ab34", "764128", "1eafa7"),
    "snow": ("7395b9", "aac4da", "d0e5f0", "e8f4ff", "688397", "445573", "8aaaba", "b2dbed", "87483a", "d64335"),
}
SLOTS = [(s["x"] + .5, s["y"] + .5) for s in v9.PLATEAU["slots"]]
BRIDGES = ((7.38, 1.5), (6.82, 3.5), (6.18, 5.5))
STELES = {"meadow": (8.05, 10.22), "river": (9.45, 9.95), "ochre": (6.20, 10.30), "snow": (10.85, 9.75)}
STREAMS = {
    "meadow": [[(1, 9.62), (3.85, 9.48), (5.55, 10.0), (6.45, 10.30), (8.65, 11.05), (12, 14.5)]],
    "river": [v9.RIVER_CANAL_PTS, [(0, 8.5), (2.75, 9.20), (4.25, 9.55), (5.85, 9.95)]],
    "ochre": [],
    "snow": [[(1, 9.0), (4.9, 9.8), (7.6, 10.58), (9.5, 10.9), (13, 14)]],
}
# 숲의 중심과 반경. 화면 위쪽 능선과 아래쪽 골짜기를 엇갈리게 배치한다.
GROVES = {
    "meadow": [(-1.5, 1.9, .58), (-.43, 5.12, .47), (2.5, -.84, .48),
               (5.13, -1.54, .64), (8.1, -3.6, .73), (10.75, -1.47, .6),
               (12.8, -.27, .47), (3.48, 8.67, .44), (6.2, 11.62, .63),
               (9.31, 9.54, .48), (11.9, 10.67, .63), (16.14, 5.92, .59)],
    "river": [(-1.6, 2.5, .68), (1.2, 6.39, .39), (1, -.59, .48),
              (4.12, -1.09, .55), (6.43, -2.57, .57), (9.34, -2.4, .66),
              (11.68, -.46, .55), (3.76, 10.34, .5), (7.39, 8.64, .43),
              (9.24, 11.69, .72), (12.6, 9.5, .54), (15.6, 4.33, .47)],
    "ochre": [(-1.3, 3.5, .64), (1.34, -.92, .44), (6.79, -1.45, .62),
              (10.34, -.72, .5), (4.37, 8.78, .45), (8.55, 10.2, .52),
              (11.0, 9.5, .48), (16.36, 6.71, .6)],
    "snow": [(-1.65, 1.25, .6), (-.52, 4.3, .61), (3.25, -.94, .53),
             (6.52, -2.28, .65), (8.71, -.81, .56), (10, -2.86, .72),
             (12.16, -.84, .53), (2.65, 8.74, .46), (5.94, 11.18, .69),
             (8.62, 9.32, .45), (10.09, 11.91, .72), (13.54, 10, .53), (15.6, 5, .59)],
}


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def soften(values):
    """셀 경계의 계단을 줄이는 분리형 이항 필터. 가장자리 표본은 반복한다."""
    for axis in (0, 1):
        pad = [(0, 0)]*values.ndim
        pad[axis] = (2, 2)
        ext = np.swapaxes(np.pad(values, pad, mode="edge"), axis, 0)
        filtered = (ext[:-4]+4*ext[1:-3]+6*ext[2:-2]+4*ext[3:-1]+ext[4:])/16
        values = np.swapaxes(filtered, 0, axis)
    return values


def distance(x, y, points):
    result = np.full_like(x, 1000.)
    for (ax, ay), (bx, by) in zip(points, points[1:]):
        u, v = bx - ax, by - ay
        t = np.clip(((x - ax) * u + (y - ay) * v) / (u * u + v * v), 0, 1)
        np.minimum(result, (x - ax - t*u)**2 + (y - ay - t*v)**2, out=result)
    return np.sqrt(result)


class Plateau:
    """조형과 소품이 하나의 높이장을 공유한다. 도로·소켓·등불·문은 고정한다."""

    step = .04
    x0, y0 = -6, -10

    def __init__(self, biome):
        self.biome = biome
        self.road, self.slot, self.sculpt = v9.make_sdf_distance()
        self.rng = random.Random(1729 + list(PALETTES).index(biome))
        p = self.rng.uniform(0, math.tau)
        x, y = np.meshgrid(np.arange(self.x0, 22, self.step), np.arange(self.y0, 19, self.step))
        self.x, self.y = x, y
        rd = distance(x, y, [tuple(node) for node in v9.route_nodes()])
        sd = np.full_like(x, 100.)
        for sx, sy in SLOTS:
            np.minimum(sd, np.hypot(x-sx, y-sy), out=sd)
        safe = np.minimum(rd, sd - .09)
        for lx, ly in v9.LANTERN_SPOTS:
            safe = np.minimum(safe, np.hypot(x-lx, y-ly) + .24)
        safe = np.minimum(safe, np.hypot(x-14.9, y-7.5) - .46)
        sin, cos = np.sin, np.cos
        ripple = .17*sin(x*2.1+y+p) + .1*cos(y*3-x*1.7) + .04*sin(x*4.3+y*5)
        # 맞은편은 두세 단으로 올리고 앞쪽은 계곡까지 내려 깎는다.
        ridge = np.maximum(-y + .34*cos(x*1.2+p), -x-.21) + ripple
        lip = np.maximum(y-8.63, x-15.27) + .22*cos(.9*x+p) + .64*ripple
        crest = (.37*smooth(.08, .21, ridge) + .49*smooth(1.09, 1.24, ridge)
                 + .46*smooth(2.62, 2.79, ridge) + .34*smooth(4, 4.18, ridge))
        z = crest - .48*smooth(0, .14, lip) - .42*smooth(2.72, 2.92, lip)
        for cx, cy, w, h, rise in [(1, 5.6, .72, 1.15, .22), (5.75, 7.91, 1.56, .71, .22),
                                   (10.1, 8.52, 1.49, .91, .28), (14.95, 4.89, .84, 1.3, .26),
                                   (9.8, -.32, 1.47, .81, .28), (4.92, -.24, 1.12, .95, .24)]:
            z += rise*smooth(1.05, .86, ((x-cx)/w)**2 + ((y-cy)/h)**2 + ripple)
        z += .026*sin(1.7*x+y)*sin(2*y-x) + .011*cos(4*x+3*y)
        z *= smooth(.57, 1.05, safe)
        if biome == "ochre":
            z *= 1.34
            z -= .69*smooth(.86, .49, distance(x, y, [(1.4, 8.6), (5.2, 11.4)]) + ripple*.4)
        self.water = np.full_like(x, 100.)
        for pts in STREAMS[biome]:
            self.water = np.minimum(self.water, distance(x, y, pts))
        # 하천은 판석 아래로만 흐르고 설치대와 등불 기단은 남긴다.
        bank = smooth(.42, .69, sd)
        for lx, ly in v9.LANTERN_SPOTS:
            bank *= smooth(.2, .45, np.hypot(x-lx, y-ly))
        z += (-1.19-z)*smooth(.77, .38, self.water+ripple*.22)*bank
        z = soften(z)
        # 연석 아래는 굴곡 없이 두고 수로 교차부의 교각 아래만 열어 둔다.
        z *= np.maximum(smooth(.4, .5, rd), smooth(.87, .73, self.water))
        z *= smooth(.405, .52, sd)
        for lx, ly in v9.LANTERN_SPOTS:
            old_z = v9.BIOME_HEIGHT_FNS[biome](lx, ly, self.sculpt(lx, ly))
            z += (old_z-z)*smooth(.23, .12, np.hypot(x-lx, y-ly))
        self.z = z

        # 초지의 큰 명암 덩어리와 길가 흙띠. 고도차가 큰 면에만 층리를 노출한다.
        n = (sin(1.44*x+1.92*y+p) + cos(2.6*x-1.1*y) + .55*sin(4*x+3.9*y)
             + .32*cos(7*y-5*x+p) + .15*sin(13*x+14*y) + .09*cos(26*y-17*x))
        palette = np.array([list(bytes.fromhex(s)) for s in PALETTES[biome]], dtype=float)

        def mix(a, b, fac):
            return a + (b-a)*fac[..., None]

        grass = mix(palette[0], palette[1], smooth(-2.55, -.6, n))
        grass = mix(grass, palette[2], smooth(-.18, 1.43, n))
        grass = mix(grass, palette[3], smooth(1.72, 2.56, n))
        shoulder = np.minimum(rd, sd+.055) + .042*n + .028*sin(14*x-8*y)
        grass = mix(grass, palette[4], .74*smooth(.59, .39, shoulder))
        grass = mix(grass, palette[4], .6*smooth(-2.12, -2.76, n))
        grass *= (1-.41*smooth(.49, .29, sd))[..., None]
        slope = np.hypot(*np.gradient(z, self.step))
        strata = .34 + .28*sin(11*z+ripple) + .11*sin(5*x+3*y)
        rock = mix(palette[5], palette[6], strata)
        self.colors = mix(grass, rock, soften(smooth(.42, 1.26, slope)))
        self.colors *= np.clip(.96 + .1*z, .69, 1.05)[..., None]

    def at(self, x, y, field=None):
        a, b = (x-self.x0)/self.step, (y-self.y0)/self.step
        i, j = int(a), int(b)
        u, v = a-i, b-j
        f = self.z if field is None else field
        return float((1-v)*((1-u)*f[j, i] + u*f[j, i+1]) + v*((1-u)*f[j+1, i] + u*f[j+1, i+1]))

    def mesh(self, mat, col):
        m = bpy.data.meshes.new("V10_암반")
        points = np.column_stack((self.x.ravel(), -self.y.ravel(), self.z.ravel()))
        rows, cols = self.z.shape
        k = np.arange(rows*cols).reshape(rows, cols)[:-1, :-1].ravel()
        m.from_pydata(points.tolist(), [], np.column_stack((k, k+cols, k+cols+1, k+1)).tolist())
        m.polygons.foreach_set("use_smooth", np.ones(len(k), dtype=bool))
        colors = m.color_attributes.new(name="ground", type="FLOAT_COLOR", domain="POINT")
        rgb = ((self.colors.reshape(-1, 3)/255 + .055)/1.055)**2.4
        colors.data.foreach_set("color", np.column_stack((rgb, np.ones(len(rgb)))).astype("f").ravel())
        m.materials.append(mat)
        col.objects.link(bpy.data.objects.new(m.name, m))

    def bridge_decks(self, mats, col):
        """수로를 지나는 판석 밑에 도로 폭 안쪽의 석재 상판을 받친다."""
        if self.biome != "river":
            return
        bm = bmesh.new()
        for x, y in BRIDGES:
            v9._add_bevel_box(bm, x, y, 1.68, .69, -.154, -.008, 0, .012)
        v9._link_bmesh(bm, "V10_도로하부상판", mats["gate_trim"], col, smooth=False)

    def clear(self, x, y, radius, height):
        """직교 투영에서 수관 끝까지 길과 설치대를 가리지 않는지 검사한다."""
        if self.at(x, y, self.water) < radius+.59:
            return False
        z = self.at(x, y)
        if STREAMS[self.biome] and z < -.5:
            return False
        if abs(z-self.at(x+.09, y)) + abs(z-self.at(x, y+.09)) > .146:
            return False
        rx, ry, rz = v9.SPEC["cameraRay"]
        for dz in (0, z, z+height*.55, z+height):
            px, py = x-dz*rx/rz, y+dz*ry/rz
            if self.road(px, py) < .425+radius or self.slot(px, py) < .5+radius:
                return False
            if any(math.hypot(px-a, py-b) < radius+.25 for a, b in v9.LANTERN_SPOTS):
                return False
            if math.hypot(px-14.9, py-7.5) < 1.05+radius:
                return False
        return True

    def woods(self, bm):
        rng = self.rng
        for group, (cx, cy, size) in enumerate(GROVES[self.biome]):
            planted = []
            count = rng.randint(3, 6)
            for i in range(48):
                angle = i*2.4 + group
                d = 0 if not i else rng.uniform(.52, 1.19)
                x, y = cx+d*math.cos(angle), cy+d*math.sin(angle)
                r = size*(1.13 if not i else rng.uniform(.53, .94))
                if any(math.hypot(x-a, y-b) < .66*(s+r) for a, b, s in planted):
                    continue
                if not self.clear(x, y, r*1.17, 2.12*r):
                    continue
                z = self.at(x, y)
                seed = group*100+i
                planted.append((x, y, r))
                top = 16 if rng.random() < .39 else 1
                if self.biome == "snow" or (self.biome == "meadow" and rng.random() < .38):
                    v9._add_tapered_trunk(bm, x, y, z-.14, z+.74*r, r*.17, r*.09, 10, 2)
                    for j in range(4):
                        bot = z+r*(.32+j*.39)
                        span = r*(1-.19*j)
                        v9._add_star_pine_tier(bm, x, y, bot, bot+.81*r, span, span*.12, 9,
                                               seed+j*.39, (0, 0, 15, 1)[j], jag=.22)
                        if self.biome == "snow":
                            v9._add_star_pine_tier(bm, x, y, bot+.18*r, bot+.86*r, span*.86,
                                                   span*.12, 9, seed+j*.39, 13, jag=.16)
                elif self.biome == "ochre":
                    v9._add_tapered_trunk(bm, x, y, z-.15, z+.95*r, .08, .042, 10, 2)
                    for j in range(5):
                        a = j*2.4
                        v9._add_leaf_cluster(bm, (x+.45*r*math.cos(a), y+.4*r*math.sin(a), z+r*(.92+j*.07)),
                                             (.68*r, .59*r, .32*r), (0, 15, 15, 1, top)[j], seed+j)
                else:
                    v9._add_broadleaf_tree_v9(bm, x, y, z, r, seed, 0, 15, top, 2)
                if len(planted) == count:
                    break

    def beds(self, bm):
        rng = self.rng
        # 도로 사이의 좁은 띠에는 낮은 꽃밭만, 외곽은 바위와 관목을 함께 둔다.
        centers = []
        for i in range(640):
            x, y = rng.uniform(-2, 17), rng.uniform(-4, 13)
            if i < 140:
                x, y = rng.uniform(.1, 14), rng.choice((.46, 2.49, 4.52, 6.5)) + rng.uniform(-.13, .13)
            if not self.clear(x, y, .1, .14) or any(math.hypot(x-a, y-b) < .79 for a, b in centers):
                continue
            centers.append((x, y))
            stone = rng.random() < .41
            petals = rng.choice((13, 14, 18))
            for j in range(rng.randint(6, 12)):
                a, b = x + rng.gauss(0, .23), y + rng.gauss(0, .17)
                r = rng.uniform(.109, .28) if j < 3 else rng.uniform(.048, .109)
                if not self.clear(a, b, r, 1.14*r):
                    continue
                z = self.at(a, b)
                if j < 3:
                    if stone:
                        v9._add_faceted_rock(bm, (a, b, z+.23*r), (r, .88*r, .66*r), 3, i*11+j)
                    else:
                        v9._add_leaf_cluster(bm, (a, b, z+.27*r), (r, .86*r, .77*r), (0, 15, 1)[j], i*11+j)
                else:
                    v9._add_grass_tuft(bm, a, b, z, 1.44, rng.choice((1, 16, 19)), rng)
                    if j % 3 and self.biome != "snow":
                        v9._add_flower_cluster_v9(bm, a, b, z+.037, petals, 14, 1, i*19+j)
        print(f"[V10] {self.biome} 군락 {len(centers)}개", flush=True)

    def landmarks(self, bm):
        box = v9._add_bevel_box
        prism = v9._add_cylinder_prism
        if STREAMS[self.biome]:
            # 절벽 아래의 호수까지 같은 수면을 이어 수로 끝이 공중에 잘리지 않게 한다.
            lake = [(-5, -9), (-5, 18), (21, 18), (21, -9)]
            bm.faces.new([bm.verts.new(v9.xyz(x, y, -.59)) for x, y in lake]).material_index = 6
            for i, spot in enumerate(v9.BIOME_WATER_SPOTS[self.biome]):
                x, y = spot["x"], spot["y"]
                if self.road(x, y) < .96 or self.slot(x, y) < .88:
                    continue
                for j, size in enumerate((.24, .15, .09)):
                    a, b = x-.36+j*.19, y-.25-j*.05
                    v9._add_faceted_rock(bm, (a, b, -.586), (size, size*.83, size*.82), 3, 400+i*5+j)
                    v9._add_leaf_cluster(bm, (a, b+.14, -.585), (size, size*.42, .023), 7, j)
                if spot["kind"] == "waterfall":
                    for j in range(5):
                        v9._add_leaf_cluster(bm, (x-.2+.11*j, y+.05*math.sin(j), -.58),
                                             (.08, .13, .044), 7, 300+j)
        if self.biome in ("meadow", "snow"):
            x, y = (6.3, 10.26) if self.biome == "meadow" else (7.4, 10.48)
            for j in range(13):
                box(bm, x, y+(j-6)*.138, .6, .133, -.48, -.39+.09*math.sin(j*math.pi/12), 17, .012)
            for dx in (-.28, .28):
                for dy in (-.78, 0, .78):
                    prism(bm, x+dx, y+dy, -.81, -.14, .057, .049, 8, 2)
                box(bm, x+dx, y, .055, 1.65, -.23, -.17, 17, .01)
            if self.biome == "snow":
                for a, b in ((4.86, -1.29), (10.4, -1.84), (5.21, 8.92), (15.72, 5.1)):
                    z = self.at(a, b)
                    for j, h in enumerate((.36, .64, .51, .28)):
                        prism(bm, a-.21+.145*j, b+.06*math.sin(j), z-.18, z+h,
                              .14, .009, 6, 6 if j else 7, tilt_y=.16*(j-1))
        elif self.biome == "river":
            # 교각을 카메라 쪽 보의 밑면에 받친다. 판석 아래를 가로지르면
            # 연석의 아랫단과 기둥 머리가 투영상 1~2px 겹친다.
            for bx, by in BRIDGES:
                for dx in (-.48, .48):
                    box(bm, bx+dx, by+.415, .2, .185, -.82, -.101, 4)
                box(bm, bx, by+.413, 1.3, .154, -.14, -.082, 8, .01)
            for lx, ly in ((7.4, -.5), (7.2, 2.45), (6.46, 4.43), (5.87, 6.65), (5.7, 8.5), (4, 9.52)):
                for j in range(5):
                    a, b = lx+.21*math.sin(j*2.4), ly+.25*math.cos(j*2.4)
                    prism(bm, a, b, -.605, -.568, .106, .106, 14, 15)
                    if j % 2:
                        v9._add_flower_cluster_v9(bm, a, b, -.568, 18, 14, 1, j)
        else:
            for x, y in ((8.85, -2.15), (4.05, 9.0)):
                z = self.at(x, y)
                for dx in (-.49, .49):
                    box(bm, x+dx, y, .38, .43, z-.55, z+.55, 3, .074, 3)
                box(bm, x, y, 1.53, .5, z+.49, z+.77, 3, .078, 3)
                box(bm, x, y, .28, .52, z+.44, z+.81, 10, .041)
            for cx, cy in ((5.7, -1.5), (9.53, -2.5), (7, 9.56), (16.23, 5.37)):
                for j in range(5):
                    x, y = cx+.42*math.sin(j*2.4), cy+.45*math.cos(j*2.4)
                    z = self.at(x, y)
                    height = .38+.15*(j%3)
                    if self.clear(x, y, .26, height):
                        prism(bm, x, y, z-.32, z+height, .225, .145, 7, 3, tilt_y=.12*math.cos(j))

        x, y = STELES[self.biome]
        v9._add_hangul_ga_stele(bm, x, y, self.at(x, y), 4, 10, 8, 11)
        # 오솔길의 목책과 갈라진 깃발. 기둥마다 지표를 다시 샘플링한다.
        for x, y in ((3.84, -.23), (9.14, -.13), (5, 7.34), (9.04, 8.3), (14.32, 5.22)):
            z = self.at(x, y)
            if not self.clear(x, y, .17, .38) or not self.clear(x+.38, y, .09, .28):
                continue
            if abs(self.at(x+.38, y)-z) > .14:
                continue
            for j in range(4):
                a = x+j*.38
                if not self.clear(a, y, .09, .28) or abs(self.at(a, y)-z) > .14:
                    break
                box(bm, a, y, .088, .088, z-.17, z+.296, 2, .013)
                box(bm, a, y, .093, .093, z+.286, z+.317, 17, .01)
                if j:
                    for h in (.085, .205):
                        box(bm, a-.19, y+.036, .39, .052, z+h, z+h+.061, 17, .009)
            if not self.clear(x, y, .34, .78):
                continue
            prism(bm, x, y, z-.11, z+.78, .032, .025, 8, 2)
            prism(bm, x, y, z+.76, z+.83, .052, .012, 8, 14)
            for side in (-1, 1):
                verts = [(0, 0, .59), (0, 0, .59+side*.128), (.31, .04, .63+side*.117),
                         (.46, 0, .6+side*.103), (.335, .02, .616)]
                f = bm.faces.new([bm.verts.new(v9.xyz(x+u, y+v, z+w)) for u, v, w in verts])
                f.material_index = 18

    def props(self, mats, col):
        bm = bmesh.new()
        self.landmarks(bm)
        self.woods(bm)
        self.beds(bm)
        palette = v9._prop_mats_list(mats) + [mats[k] for k in ("tips", "wood", "flag", "grass_hi")]
        return v9._link_bmesh(bm, "V10_숲과유적", palette, col, smooth=False)


def pad(mats, selected):
    """석판 상면은 기존 피벗에 두고 아래쪽으로 기단을 확장한다."""
    bm = bmesh.new()
    r = v9.SPEC["padRadius"]
    palette = [mats["pad_base"], mats["active_rim" if selected else "pad_rim"],
               mats["active_face" if selected else "pad_face"], mats["active_cross" if selected else "etch"],
               mats["rock"], mats["grass_mid"], mats["tips"]]
    axes = [v9.RIGHT*math.cos(i*math.tau/6) - v9.BACK*math.sin(i*math.tau/6) for i in range(6)]
    prev = None
    for z, radius, mi in [(-.103, .92, 0), (-.086, 1, 0), (-.055, 1, 4), (-.048, .95, 0),
                          (-.041, .984, 0), (-.009, .984, 4), (.012, .915, 1),
                          (.012, .775, 1), (.006, .735, 0), (.006, .692, 0), (.015, .646, 2)]:
        ring = [bm.verts.new(vec*(radius*r) + Vector((0, 0, z))) for vec in axes]
        if prev:
            for i in range(6):
                bm.faces.new((prev[i-1], prev[i], ring[i], ring[i-1])).material_index = mi
        prev = ring
    bm.faces.new(ring).material_index = 2
    for vec in axes:
        tangent = Vector((-vec.y, vec.x, 0))
        cuts = [(.74, .009, .013), (.9, .011, .013), (.982, .006, -.003)]
        pts = [bm.verts.new(vec*(s*r)+tangent*(w*sign)+Vector((0, 0, z)))
               for sign in (1, -1) for s, w, z in cuts[::sign]]
        bm.faces.new(pts).material_index = 0
    for direction in (v9.RIGHT, v9.BACK):
        across = Vector((-direction.y, direction.x, 0))
        bm.faces.new([bm.verts.new(direction*u+across*v+Vector((0, 0, .017)))
                      for u, v in ((-.096,-.017),(.096,-.017),(.096,.017),(-.096,.017))]).material_index = 3
    for a, b, s in ((-.22, .2, .028), (-.18, .223, .021), (-.165, .201, .012), (.29, -.063, .02), (.258, -.078, .013)):
        p = v9.RIGHT*a + v9.BACK*b
        v9._add_leaf_cluster(bm, (p.x, -p.y, .013), (s, s, s*.56), 5 if s>.02 else 6)
    return v9._link_bmesh(bm, "V10_층석받침", palette, bpy.context.scene.collection, smooth=False)
