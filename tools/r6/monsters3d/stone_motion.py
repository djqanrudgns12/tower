"""석조 몬스터의 접지와 파쇄. 이동 거리 주기는 기존 렌더러의 stride를 그대로 쓴다."""

import math
from dataclasses import dataclass

from mathutils import Matrix, Vector

import biped
import hover
import legged
from kit import Pose, euler, smoothstep


@dataclass
class Boulder:
    radius: float

    @property
    def stride(self):
        return math.tau * self.radius


class Motion:
    def __init__(self, rig, body, boss=False):
        self.rig = rig
        self.body = body
        self.boss = boss
        self.stride = body.stride
        # 파쇄 전에는 원래 관절을 따르고 파쇄 뒤에는 조각 중심을 축으로 돈다.
        self.fragments = []
        for name in tuple(rig.order):
            joint = rig.joints[name]
            for piece in joint.pieces:
                key = f"chip{len(self.fragments)}"
                center = piece.local.translation.copy()
                piece.local.translation = (0, 0, 0)
                rig.joint(key, name, tuple(center)).pieces.append(piece)
                vertices = [piece.local @ v.co for v in piece.mesh.vertices]
                self.fragments.append((key, name, center, vertices))
            joint.pieces.clear()
        print(f"[stone] 부품 {len(self.fragments)}개")


def roll(m, distance, lift=0):
    pose = Pose()
    pose.rot["shell"] = (0, distance / m.body.radius, 0)
    # 면과 모서리 사이의 높이 차이를 회전한 꼭짓점의 최저점으로 보정한다.
    down = euler(pose.rot["shell"])[2]
    bottom = min(down.dot(center+v) for _, _, center, vertices in m.fragments for v in vertices)
    pose.move["shell"] = (0, 0, lift - m.body.radius - bottom)
    return pose


def level_paws(pose, body):
    # legged 기본값은 발까지 몸의 피치·롤을 따른다. 넓은 바위 발바닥은 지면과 평행하게 둔다.
    inv = euler(pose.rot["body"]).transposed()
    for leg in body.legs:
        key = leg.name + "_c"
        pose.mat[key] = pose.mat[key] @ inv
    return pose


def brace(pose):
    # 방패와 철퇴를 든 손목은 팔꿈치의 굽힘을 상쇄한다.
    for side in ("L", "R"):
        upper = pose.rot["arm_" + side][1]
        lower = pose.rot["fore_" + side][1]
        pose.rot["hand_" + side] = (0, -.82 * (upper + lower), 0)
    return pose


def walk(m, frame, frames):
    b = m.body
    p = frame / frames
    a = math.tau * p
    if isinstance(b, Boulder):
        return roll(m, p * b.stride)
    if isinstance(b, legged.LeggedBody):
        return level_paws(legged.walk(b, frame, frames), b)
    if isinstance(b, hover.HoverBody):
        pose = hover.walk(b, frame, frames)
        pose.move["pulse"] = (0, 0, .037 * math.sin(2*a))
        return pose
    pose = biped.walk(b, frame, frames)
    # 넓은 돌발은 발끝으로 밀지 않는다. 발을 디딘 직후 한 프레임 더 눌린다.
    dip = .022 * max(0, math.cos(2*a - .63)) ** 3
    hip_z = biped._contact_height(b) + b.bob * math.sin(a)**2 - dip
    pose.move["hips"] = (0, 0, hip_z - (b.ankle + b.thigh + b.shin))
    for side, phase in (("L", 0), ("R", .5)):
        u = 2 * ((p + phase) % 1)
        if u <= 1:
            x, z = b.stride * (.25 - .5*u), 0
        else:
            x = -.25 * b.stride * math.cos(math.pi*(u-1))
            z = b.lift * math.sin(math.pi*(u-1))**1.4
        biped._place_leg(pose, b, side, hip_z, 0, x, z, 0)
    pose.rot["spine"] = (-.055*math.sin(a), b.lean + 1.9*dip, -.26*math.sin(a-.25))
    pose.rot["head"] = (0, -.045 - 2.5*dip, .08*math.sin(a))
    return brace(pose)


def hit(m, frame, frames):
    b = m.body
    r = (.78, 1, .61, .22, -.09, 0)[round(5 * frame / max(1, frames-1))]
    if isinstance(b, Boulder):
        pose = roll(m, -.13*r, .082*max(0, r))
        pose.move["shell"] = (-.13*r, 0, pose.move["shell"][2])
        return pose
    if isinstance(b, legged.LeggedBody):
        return level_paws(legged.hit(b, frame, frames), b)
    if isinstance(b, hover.HoverBody):
        pose = hover.hit(b, frame, frames)
        pose.move["pulse"] = (0, 0, .09*r)
        return pose
    pose = biped.hit(b, frame, frames)
    if m.boss:
        pose.rot["spine"] = (.12*r, -.48*r, -.19*r)
        pose.rot["head"] = (0, -.42*r, .20*r)
    return brace(pose)


def fall(m, frame, frames):
    """충격 뒤 접합부가 풀리고, 각 조각이 중력으로 낙하해 바닥에 한 번 튄다."""
    t = frame / max(1, frames-1)
    pose = hit(m, 1 if frame else 0, 6)
    if frame <= 1:
        return pose
    world = m.rig.world(pose, pose.root)
    for i, (key, parent, center, vertices) in enumerate(m.fragments):
        base = world[key]
        start = base.translation
        # 고정된 순번으로 분산 방향·회전량을 정해 네 방향과 재렌더가 일치한다.
        a = i * 2.39996323
        u = max(0, (t - .1 - .015*(i%5)) / .84)
        axis = Vector((math.sin(a), math.cos(a), .4))
        spin = Matrix.Rotation((1.35 + .46*(i%6))*smoothstep(u/.86), 3, axis)
        rot = spin @ base.to_3x3()
        floor = -min(rot[2].dot(v) for v in vertices)
        v0 = (.48 if m.boss else .31) + .085*(i%4)
        gravity = 3.1
        # 각 조각의 바닥 도달 시각을 구하고 작은 반발만 남긴다.
        contact = (v0 + math.sqrt(v0*v0 + 4*gravity*max(0, start.z-floor))) / (2*gravity)
        flight = min(u, contact)
        bounce = max(0, u-contact)
        z = max(floor, start.z + flight*(v0-gravity*flight))
        z += max(0, bounce*(.56-gravity*bounce))
        spread = smoothstep(min(1, u/(contact+.15)))
        drift = (.19 + .045*(i%6)) * (1.28 if m.boss else 1)
        end = Vector((start.x*.58 + drift*math.cos(a), start.y*.62 + drift*math.sin(a), z))
        dest = start.lerp(end, spread)
        dest.z = z
        inv = world[parent].inverted()
        pose.move[key] = tuple(inv @ dest - center)
        pose.mat[key] = inv.to_3x3() @ rot
    return pose
