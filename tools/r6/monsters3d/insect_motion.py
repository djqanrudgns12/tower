"""군체의 삼각 보행·날갯짓·연동 운동. 발 좌표는 흔들리는 갑각과 독립적으로 푼다."""

from dataclasses import dataclass, field
from math import cos, pi, sin, tau

from mathutils import Matrix, Vector

from kit import Pose, Rig, leg_chain, smoothstep
from legged import LegSpec


@dataclass
class Leg(LegSpec):
    parent: str = "body"


@dataclass
class Swarm:
    rig: Rig
    height: float
    stride: float
    boss: bool = False
    flying: bool = False
    legs: list[Leg] = field(default_factory=list)
    # 앞마디부터 순서대로 붙인 지네 등판. 각 마디 좌표는 몸 기준이다.
    segments: list[str] = field(default_factory=list)
    # 유충 한 줄마다 (마디 관절들, 위상차, 크기).
    larvae: list[tuple[list[str], float, float]] = field(default_factory=list)
    hull: dict = field(default_factory=dict)

    def __post_init__(self):
        self.rig.joint("body", None, (0, 0, self.height))


def _feet(b, pose, p, force, fold):
    """앞·뒤 한쪽과 가운데 반대쪽이 한 조다. 지네는 앞에서 뒤로 디딤 위상을 늦춘다."""
    world = b.rig.world(pose, Matrix.Identity(4))
    duty = .56
    for leg in b.legs:
        names = tuple(leg.name + k for k in "abc")
        parent = world[b.rig.joints[names[0]].parent]
        x, y = leg.foot
        phase = (p + leg.phase) % 1
        z = leg.ankle
        if phase <= duty:
            x += b.stride * (duty / 2 - phase)
        else:
            u = (phase - duty) / (1 - duty)
            x -= b.stride * duty * cos(pi * u) / 2
            z += (.065 if b.segments else .092) * sin(pi * u) ** 1.4
        if force:
            x, y = leg.foot
            z = leg.ankle
        flat = Matrix.Identity(3)
        target = Vector((x, y, z))
        if fold:
            # 전복 중에도 굽힘 방향은 각 마디의 바깥쪽. 발톱을 배 쪽으로 말아 쥔다.
            flat = parent.to_3x3()
            rest = Vector(leg.hip)
            rest.y *= 1.55
            rest.z -= leg.lower * .73
            target = target.lerp(parent @ rest, fold)
        leg_chain(pose, names, parent, Vector(leg.hip), target, leg.upper, leg.lower,
                  parent.to_3x3() @ Vector(leg.pole), flat)


def _wave(b, pose, p, r, fold):
    for i, name in enumerate(b.segments):
        a = tau * (p - i * .115)
        pose.move[name] = (0, .048 * sin(a), .027 * cos(a) + fold * .009 * i)
        pose.rot[name] = (.066 * sin(a), .083 * sin(a) - .25 * r, .21 * cos(a))
    for row, offset, size in b.larvae:
        for i, name in enumerate(row):
            q = (p + offset - .17 * i) % 1
            # 배발로 지면을 붙잡은 반 주기에는 월드 이동량을 정확히 상쇄한다.
            dx = b.stride * (.25 - q) if q <= .5 else -.25 * b.stride * cos(tau * (q - .5))
            arch = max(0, -sin(tau * q))
            wave = sin(tau * q)
            pose.move[name] = (dx * (1-fold), .016 * size * arch, size * (.070 * arch + .018 * i * fold))
            pose.rot[name] = (0, 0, .07 * arch)
            if i == 0:
                pose.rot[name + "head"] = (0, -.32 * r - .10 * wave + .38 * fold, .12 * wave)


def _appendages(b, pose, p, r, fold):
    a = tau * p
    pose.rot["head"] = (.08*r, .051*sin(2*a) - .24*r + .42*fold, .07*sin(a))
    pose.rot["tail"] = (0, .099*cos(a) + .38*r - .28*fold, .11*sin(a))
    for s in (-1, 1):
        pose.rot[f"jaw{s}"] = (0, .08*cos(a) - .26*r, s*(.13*sin(2*a) + .36*r - .29*fold))
        pose.rot[f"feel{s}"] = (s*.10*cos(a), .17*sin(a+s) + .48*fold, s*.12*sin(a))
        pose.rot[f"arm{s}"] = (s*.11, s*.34*sin(a) - .56*r + .77*fold, s*(.12*sin(a) + .28*r))
        if b.flying:
            for i in range(2):
                beat = sin(3*a - .58*i)
                angle = (.39 + .61*beat + .31*r) * (1-fold) - .14*fold
                pose.rot[f"wing{i}_{s}"] = (s*angle, .15*cos(3*a), s*(.10*beat + .95*fold))
            for i in range(3):
                pose.rot[f"tarsus{i}_{s}"] = (s*.12, .16*sin(a + i + s) - .35*r + .8*fold, 0)


def _clearance(b, pose, minimum, bounce=0):
    """몸이 뒤집히는 동안 뿔·날개까지 실제 꼭짓점으로 바닥 접촉 높이를 구한다."""
    if not b.hull:
        for name, joint in b.rig.joints.items():
            if joint.pieces:
                b.hull[name] = [piece.local @ v.co for piece in joint.pieces for v in piece.mesh.vertices]
    world = b.rig.world(pose, Matrix.Identity(4))
    low = min(min(axis.dot(v) for v in verts) + world[name].translation.z
              for name, verts in b.hull.items() for axis in [world[name].to_3x3()[2]])
    pose.root = Matrix.Translation((0, 0, max(minimum, -low) + bounce))


def walk(b, frame, frames):
    pose = Pose()
    p = frame / frames
    a = tau*p
    if b.flying:
        pose.move["body"] = (0, 0, .034*sin(a))
        pose.rot["body"] = (.065*sin(a), .09 + .05*cos(2*a), .052*sin(a))
    elif not b.larvae:
        pose.move["body"] = (0, .013*sin(a), .016*cos(2*a))
        pose.rot["body"] = (.064*sin(a), .04*sin(2*a), .042*cos(a))
    _wave(b, pose, p, 0, 0)
    _appendages(b, pose, p, 0, 0)
    _feet(b, pose, p, False, 0)
    return pose


def hit(b, frame, frames):
    pose = Pose()
    r = (.81, 1, .64, .28, -.09, 0)[frame] * (1.28 if b.boss else 1)
    pose.move["body"] = (-.063*r, 0, (.06 if b.flying or b.larvae else -.022)*r)
    pose.rot["body"] = (.093*r, (-.31 if b.flying else -.15)*r, .063*r)
    _wave(b, pose, 0, r, 0)
    _appendages(b, pose, frame/12, r, 0)
    _feet(b, pose, 0, True, 0)
    if b.larvae or b.flying:
        _clearance(b, pose, 0)
    return pose


def fall(b, frame, frames):
    pose = Pose()
    t = frame / (frames - 1)
    turn = smoothstep((t - .08) / .64)
    fold = smoothstep(t / .45)
    impact = max(0, (t - .7) / .3)
    kick = sin(pi * min(t / .7, 1))
    bounce = sin(pi * impact) * (1-impact)
    pose.rot["body"] = (pi*turn + .24*bounce, -.26*kick, -.23*turn)
    pose.move["body"] = (-.066*kick, .054*turn, -b.height*turn)
    _wave(b, pose, .42*t, 0, fold)
    _appendages(b, pose, .46*t, 0, fold)
    _feet(b, pose, 0, False, fold)
    _clearance(b, pose, (.32 if b.boss else .23)*kick, (.17 if b.boss else .11)*bounce)
    return pose
