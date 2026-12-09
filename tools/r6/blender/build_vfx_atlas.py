"""512×512 POT 다층 VFX 아틀라스(128×128 × 16셀, 8px 투명 여백)를 생성한다."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
OUT_PATH = ROOT / "public/assets/r6/vfx/vfx-atlas.webp"
ATLAS_SIZE = 512
CELL = 128
GRID = 4
MARGIN = 8
MAX_BYTES = 64 * 1024

FRAMES = (
    "muzzle_star",
    "muzzle_cone",
    "ring_shock",
    "beam_core",
    "smoke_soft",
    "crater_decal",
    "hex_pulse",
    "frost_shard",
    "spark_streak",
    "glow_core",
    "debris_poly",
    "tower_shadow",
    "shell_orb",
    "prism_node",
    "buff_orb",
    "ember_dot",
)


def make_coords():
    """2배 슈퍼샘플링(256×256) 셀 좌표계(-1..1)를 반환한다."""
    n = CELL * 2
    lin = np.linspace(-1.0, 1.0, n, dtype=np.float32)
    yy, xx = np.meshgrid(lin, lin, indexing="ij")
    rr = np.hypot(xx, yy)
    ang = np.arctan2(yy, xx)
    return xx, yy, rr, ang


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def seg_dist(xx: np.ndarray, yy: np.ndarray, x0: float, y0: float, x1: float, y1: float) -> np.ndarray:
    vx, vy = x1 - x0, y1 - y0
    wx, wy = xx - x0, yy - y0
    denom = vx * vx + vy * vy + 1e-8
    proj = np.clip((wx * vx + wy * vy) / denom, 0.0, 1.0)
    return np.hypot(xx - (x0 + vx * proj), yy - (y0 + vy * proj))


def poly_sdf(xx: np.ndarray, yy: np.ndarray, pts: list[tuple[float, float]]) -> np.ndarray:
    """볼록/오목 다각형까지 거리(내부 0, 외부 양수)."""
    d = np.full_like(xx, 1e6)
    inside = np.zeros(xx.shape, dtype=bool)
    n = len(pts)
    for i in range(n):
        x0, y0 = pts[i]
        x1, y1 = pts[(i + 1) % n]
        d = np.minimum(d, seg_dist(xx, yy, x0, y0, x1, y1))
        cond = ((y0 > yy) != (y1 > yy)) & (xx < (x1 - x0) * (yy - y0) / (y1 - y0 + 1e-8) + x0)
        inside ^= cond
    return np.where(inside, 0.0, d)


def apply_margin_fade(alpha: np.ndarray, xx: np.ndarray, yy: np.ndarray, allow_wide_x: bool = False) -> np.ndarray:
    """셀 외곽 8px(1x 기준, 즉 정규화 |x|,|y| >= 1 - 16/128 = 0.875) 이전에서 부드럽게 0으로 감쇠시킨다."""
    if allow_wide_x:
        fx = 1.0 - smoothstep(0.80, 0.865, np.abs(xx))
        fy = 1.0 - smoothstep(0.62, 0.84, np.abs(yy))
        return alpha * fx * fy
    r_edge = np.maximum(np.abs(xx), np.abs(yy))
    return alpha * (1.0 - smoothstep(0.76, 0.855, r_edge))


def render_cell(name: str, xx: np.ndarray, yy: np.ndarray, rr: np.ndarray, ang: np.ndarray) -> np.ndarray:
    if name == "muzzle_star":
        core = np.exp(-rr * rr * 14.0)
        spike_h = np.exp(-(yy * yy) * (160.0 + 40.0 * np.abs(xx))) * np.exp(-(xx * xx) * 2.4)
        spike_v = np.exp(-(xx * xx) * (160.0 + 40.0 * np.abs(yy))) * np.exp(-(yy * yy) * 2.4)
        diag1 = np.exp(-((xx + yy) ** 2) * 180.0) * np.exp(-rr * rr * 9.0) * 0.55
        diag2 = np.exp(-((xx - yy) ** 2) * 180.0) * np.exp(-rr * rr * 9.0) * 0.55
        a = np.maximum.reduce([core * 0.95, spike_h * 0.96, spike_v * 0.96, diag1, diag2])
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy)

    if name == "muzzle_cone":
        # -0.62에서 시작해 +X로 퍼지는 원뿔형 포구 섬광 + 좌우 충격 날개
        tx = np.clip((xx + 0.56) / 1.38, 0.0, 1.0)
        in_x = smoothstep(-0.62, -0.45, xx) * (1.0 - smoothstep(0.45, 0.85, xx))
        half_w = 0.07 + 0.36 * (tx ** 0.72)
        cone = np.exp(-((yy / half_w) ** 2) * 2.2) * in_x
        wing = np.exp(-((xx + 0.38) ** 2) * 42.0) * np.exp(-(yy * yy) * 4.5) * 0.72
        core = np.exp(-(((xx + 0.34) ** 2) * 18.0 + (yy * yy) * 28.0)) * 0.98
        a = np.maximum(cone * 0.92, np.maximum(wing, core))
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy)

    if name == "ring_shock":
        ring = np.exp(-(((rr - 0.63) / 0.085) ** 2))
        inner_halo = np.exp(-(((rr - 0.55) / 0.14) ** 2)) * 0.36
        a = np.maximum(ring * 0.96, inner_halo)
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy)

    if name == "beam_core":
        # Stretched-Quad용 수평 빔: X [-0.85..0.85] 양끝 부드러운 캡, 수직 중심 고휘도 코어 + 글로우
        x_cap = 1.0 - smoothstep(0.68, 0.855, np.abs(xx))
        core = np.exp(-(yy * yy) * 52.0) * 0.98
        aura = np.exp(-(yy * yy) * 9.5) * 0.55
        a = np.maximum(core, aura) * x_cap
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy, allow_wide_x=True)

    if name == "smoke_soft":
        blobs = (
            (0.0, -0.08, 0.44, 0.75),
            (-0.26, 0.12, 0.36, 0.62),
            (0.27, 0.09, 0.35, 0.64),
            (-0.10, -0.25, 0.32, 0.54),
            (0.16, -0.20, 0.30, 0.52),
            (0.02, 0.23, 0.34, 0.55),
        )
        a = np.zeros_like(xx)
        for bx, by, br, amp in blobs:
            d = np.hypot(xx - bx, yy - by) / br
            puff = (np.maximum(0.0, 1.0 - d * d) ** 1.65) * amp
            a = 1.0 - (1.0 - a) * (1.0 - puff)
        return apply_margin_fade(np.clip(a * 0.95, 0.0, 1.0), xx, yy)

    if name == "crater_decal":
        # 중심 그을음 + 방사 균열 7갈래
        scorch = np.exp(-rr * rr * 4.8) * 0.48
        ring = np.exp(-(((rr - 0.44) / 0.11) ** 2)) * 0.62
        cracks = np.zeros_like(xx)
        angles = (0.12, 1.02, 1.98, 2.74, 3.66, 4.52, 5.45)
        for i, th in enumerate(angles):
            r0 = 0.14
            r1 = 0.78 - (i % 2) * 0.08
            xm = np.cos(th + 0.12) * ((r0 + r1) * 0.52)
            ym = np.sin(th + 0.12) * ((r0 + r1) * 0.52)
            d1 = seg_dist(xx, yy, np.cos(th) * r0, np.sin(th) * r0, xm, ym)
            d2 = seg_dist(xx, yy, xm, ym, np.cos(th - 0.06) * r1, np.sin(th - 0.06) * r1)
            d = np.minimum(d1, d2)
            cracks = np.maximum(cracks, (1.0 - smoothstep(0.015, 0.045, d)) * (1.0 - smoothstep(0.38, 0.80, rr)))
        a = np.maximum.reduce([scorch, ring, cracks * 0.92])
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy)

    if name == "hex_pulse":
        # 정육각형 이중 펄스 링
        a_norm = (np.abs(ang) % (np.pi / 3.0)) - (np.pi / 6.0)
        hex_r = rr * np.cos(a_norm) / np.cos(np.pi / 6.0)
        outer_ring = np.exp(-(((hex_r - 0.66) / 0.055) ** 2)) * 0.95
        inner_ring = np.exp(-(((hex_r - 0.44) / 0.045) ** 2)) * 0.68
        glow = np.exp(-(((hex_r - 0.64) / 0.14) ** 2)) * 0.25
        a = np.maximum.reduce([outer_ring, inner_ring, glow])
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy)

    if name == "frost_shard":
        d = np.full_like(xx, 1e6)
        for k in range(6):
            th = k * np.pi / 3.0
            ca, sa = np.cos(th), np.sin(th)
            d = np.minimum(d, seg_dist(xx, yy, 0.0, 0.0, ca * 0.72, sa * 0.72))
            bx, by = ca * 0.42, sa * 0.42
            for sign in (-1.0, 1.0):
                bth = th + sign * (np.pi / 3.2)
                d = np.minimum(d, seg_dist(xx, yy, bx, by, bx + np.cos(bth) * 0.24, by + np.sin(bth) * 0.24))
        core = np.exp(-rr * rr * 16.0) * 0.78
        crystal = 1.0 - smoothstep(0.025, 0.058, d)
        return apply_margin_fade(np.clip(np.maximum(crystal * 0.96, core), 0.0, 1.0), xx, yy)

    if name == "spark_streak":
        # 수평(+X) 고속 스파크 궤적
        d_x = np.exp(-((xx - 0.05) ** 2) * 3.8)
        d_y = np.exp(-(yy * yy) * (110.0 - 40.0 * smoothstep(-0.7, 0.5, xx)))
        head = np.exp(-(((xx - 0.34) ** 2) * 26.0 + (yy * yy) * 42.0))
        a = np.maximum(d_x * d_y * 0.96, head * 0.95)
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy, allow_wide_x=True)

    if name == "glow_core":
        g1 = np.exp(-rr * rr * 6.2)
        g2 = np.exp(-rr * rr * 22.0) * 0.55
        a = np.clip(g1 * 0.72 + g2 * 0.42, 0.0, 1.0)
        return apply_margin_fade(a, xx, yy)

    if name == "debris_poly":
        pts = [(-0.44, -0.22), (0.12, -0.52), (0.52, -0.10), (0.28, 0.46), (-0.34, 0.40), (-0.54, 0.08)]
        d = poly_sdf(xx, yy, pts)
        edge = 1.0 - smoothstep(0.0, 0.055, d)
        facet = np.clip(0.88 - 0.14 * xx + 0.10 * yy, 0.65, 1.0)
        return apply_margin_fade(np.clip(edge * facet, 0.0, 1.0), xx, yy)

    if name == "tower_shadow":
        # 타원형 접지 그림자 (세로 R6_MAP_SQUASH 비율에 가까운 0.62)
        er = np.hypot(xx / 0.78, yy / 0.50)
        a = np.exp(-er * er * 3.2) * (1.0 - smoothstep(0.75, 1.0, er))
        return apply_margin_fade(np.clip(a * 0.92, 0.0, 1.0), xx, yy)

    if name == "shell_orb":
        # +X 방향을 향하는 곡사 포탄 탄두 + 연소 꼬리
        head = np.exp(-(((xx - 0.34) ** 2) / 0.055 + (yy * yy) / 0.028)) * 0.98
        core_dot = np.exp(-(((xx - 0.42) ** 2) * 38.0 + (yy * yy) * 48.0))
        tail_mask = smoothstep(-0.78, 0.28, xx) * (1.0 - smoothstep(0.32, 0.62, xx))
        tail_w = 0.04 + 0.15 * np.clip((xx + 0.78) / 1.15, 0.0, 1.0)
        tail = np.exp(-((yy / tail_w) ** 2) * 1.9) * tail_mask * 0.78
        a = np.maximum.reduce([head, core_dot, tail])
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy)

    if name == "prism_node":
        # 마름모+원형 광학 굴절 노드
        diamond = np.exp(-((np.abs(xx) + np.abs(yy)) ** 2) * 9.5) * 0.95
        ring = np.exp(-(((rr - 0.48) / 0.065) ** 2)) * 0.75
        star = np.exp(-(xx * xx * 90.0 + yy * yy * 4.2)) * 0.65 + np.exp(-(yy * yy * 90.0 + xx * xx * 4.2)) * 0.65
        a = np.maximum.reduce([diamond, ring, np.clip(star, 0.0, 0.85)])
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy)

    if name == "buff_orb":
        core = np.exp(-rr * rr * 18.0) * 0.98
        halo = np.exp(-(((rr - 0.46) / 0.07) ** 2)) * 0.72
        outer = np.exp(-(((rr - 0.66) / 0.045) ** 2)) * 0.42
        a = np.maximum.reduce([core, halo, outer])
        return apply_margin_fade(np.clip(a, 0.0, 1.0), xx, yy)

    if name == "ember_dot":
        core = np.exp(-rr * rr * 22.0) * 0.98
        halo = np.exp(-rr * rr * 6.5) * 0.56
        a = np.clip(np.maximum(core, halo), 0.0, 1.0)
        return apply_margin_fade(a, xx, yy)

    raise ValueError(f"알 수 없는 VFX 셀: {name}")


def build_atlas(out_path: Path = OUT_PATH) -> dict:
    xx, yy, rr, ang = make_coords()
    atlas = Image.new("RGBA", (ATLAS_SIZE, ATLAS_SIZE), (0, 0, 0, 0))
    hi_size = CELL * 2

    for idx, name in enumerate(FRAMES):
        alpha_f = render_cell(name, xx, yy, rr, ang)
        rgba_hi = np.zeros((hi_size, hi_size, 4), dtype=np.uint8)
        rgba_hi[..., 0] = 255
        rgba_hi[..., 1] = 255
        rgba_hi[..., 2] = 255
        rgba_hi[..., 3] = np.round(np.clip(alpha_f, 0.0, 1.0) * 255.0).astype(np.uint8)

        cell_img = Image.fromarray(rgba_hi, "RGBA").resize((CELL, CELL), Image.Resampling.LANCZOS)
        # LANCZOS 필터 미세 오버슈트까지 제거해 사방 8px 완전 투명 보장
        arr = np.array(cell_img)
        arr[:MARGIN, :, :] = 0
        arr[-MARGIN:, :, :] = 0
        arr[:, :MARGIN, :] = 0
        arr[:, -MARGIN:, :] = 0
        # 알파 0 화소는 RGB도 (0,0,0)으로 맞춰 압축 손실·할로 제거, 가시 화소는 순백 (255,255,255) 유지
        vis = arr[..., 3] > 0
        arr[vis, 0] = 255
        arr[vis, 1] = 255
        arr[vis, 2] = 255
        arr[~vis, :3] = 0

        # 자가 검증: 8px 여백 침범 0 & 셀이 비어 있지 않음
        border_max = int(
            max(
                arr[:MARGIN, :, 3].max(),
                arr[-MARGIN:, :, 3].max(),
                arr[:, :MARGIN, 3].max(),
                arr[:, -MARGIN:, 3].max(),
            )
        )
        if border_max != 0:
            raise AssertionError(f"{name}: 8px 외곽 여백에 불투명 화소가 남아 있습니다({border_max}).")
        if int(arr[..., 3].max()) < 160:
            raise AssertionError(f"{name}: 셀이 너무 흐리거나 비어 있습니다.")

        col, row = idx % GRID, idx // GRID
        atlas.paste(Image.fromarray(arr, "RGBA"), (col * CELL, row * CELL))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_png = out_path.with_suffix(".tmp.png")
    atlas.save(tmp_png, "PNG")
    try:
        subprocess.run(
            ["cwebp", "-quiet", "-q", "90", "-alpha_q", "100", "-sharp_yuv", "-m", "6", str(tmp_png), "-o", str(out_path)],
            check=True,
        )
    finally:
        tmp_png.unlink(missing_ok=True)

    size_bytes = out_path.stat().st_size
    if size_bytes > MAX_BYTES:
        raise ValueError(f"vfx-atlas.webp 용량 상한 초과: {size_bytes} > {MAX_BYTES}")
    with Image.open(out_path) as check:
        if check.size != (ATLAS_SIZE, ATLAS_SIZE):
            raise ValueError(f"vfx-atlas.webp 크기 오류: {check.size}")

    info = {
        "file": str(out_path.relative_to(ROOT)),
        "sizeBytes": size_bytes,
        "frames": len(FRAMES),
        "dimensions": [ATLAS_SIZE, ATLAS_SIZE],
    }
    print(json.dumps(info, ensure_ascii=False))
    return info


if __name__ == "__main__":
    build_atlas()
