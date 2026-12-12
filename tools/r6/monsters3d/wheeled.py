"""두 차축은 지면을 따라 구르고, 현가된 차체만 요철에 따라 들썩인다."""

import math
from dataclasses import dataclass

from mathutils import Matrix, Vector

from kit import Pose, Rig, smoothstep


@dataclass
class WheeledBody:
    radius: float
    track: float       # 중심에서 바퀴 중심까지
    wheelbase: float
    half_width: float  # 넘어질 때 땅에 닿는 바퀴 바깥 면
    spokes: int = 6
    steps: int = 3     # 한 주기 동안 지나가는 바퀴살 수

    @property
    def stride(self):
        return self.radius * math.tau * self.steps / self.spokes

    def wheels(self):
        for axle, x in (("front", self.wheelbase/2), ("rear", -self.wheelbase/2)):
            for side, sign in (("L", 1), ("R", -1)):
                yield f"{axle}_{side}", x, sign


def build_skeleton(rig: Rig, b: WheeledBody):
    rig.joint("axles", None, (0, 0, b.radius))
    rig.joint("body", "axles")
    for name, x, sign in b.wheels():
        rig.joint(name, "axles", (x, sign*b.track, 0))


def _roll(b, distance):
    pose = Pose()
    # +X 전진은 +Y 회전이다. 접점에서 회전의 선속도가 전진 속도를 상쇄한다.
    for name, _, _ in b.wheels():
        pose.rot[name] = (0, distance / b.radius, 0)
    return pose


def walk(b, frame, frames):
    phase = frame / frames
    a = math.tau * phase
    pose = _roll(b, phase * b.stride)
    pose.move["body"] = (0, 0, .014 * math.sin(2*a))
    pose.rot["body"] = (.038 * math.sin(a), .045 * math.cos(2*a+.4), 0)
    return pose


def hit(b, frame, frames):
    curve = (.8, 1, .59, .21, -.09, 0)
    r = curve[round((len(curve)-1)*frame/max(1, frames-1))]
    dx = -.065 * r
    pose = _roll(b, dx)
    pose.move["axles"] = (dx, 0, 0)
    pose.move["body"] = (0, 0, .053*r)
    pose.rot["body"] = (.098*r, -.24*r, .04*r)
    return pose


def fall(b, frame, frames):
    t = frame / max(1, frames-1)
    travel = min(1, t/.7)
    dx = .145 * (2*travel - travel*travel)
    pose = _roll(b, dx)
    drop = min(1, t/.7)
    bounce = smoothstep((t-.7)/.08) * (1-smoothstep((t-.78)/.12))
    a = math.pi/2 * drop**2 - .105*bounce
    # 회전축은 오른쪽 바퀴의 바깥 접지선이다. 마지막 두 프레임은 완전히 정지한다.
    pivot = Vector((0, -b.track-b.half_width, 0))
    pose.root = (Matrix.Translation(pivot + Vector((dx, 0, 0))) @ Matrix.Rotation(a, 4, "X")
                 @ Matrix.Translation(-pivot))
    pose.rot["body"] = (0, -.12*math.sin(math.pi*drop), 0)
    return pose
