"""V7/V9 전장 맵 자동 기하·결함·선명도·VRAM·바이옴 차별화 검증기 및 단위 시험."""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
MAPS = json.loads((ROOT / "docs/contracts/maps.candidate.v0.4.json").read_text())["maps"]
GARDEN = next(m for m in MAPS if m["id"] == "garden_u")
SPEC = json.loads((ROOT / "src/game/r6/mapProjection.json").read_text())

V9_3X_SIZE = (3072, 1911)
V7_HIGH_SIZE = (2048, 1274)
V7_NORM_SIZE = (1440, 896)
SW_MAX_BYTES = 1_048_576
MAX_2X_BYTES = 420 * 1024
MAX_1X_BYTES = 220 * 1024
V9_MAX_3X_BYTES = 3 * 1024 * 1024
V9_MAX_2X_BYTES = 2 * 1024 * 1024
V9_MAX_1X_BYTES = 1 * 1024 * 1024
MAX_PLATEAU_BYTES = 150_000
MAX_FX_BYTES = 40 * 1024
VRAM_BUDGET_BYTES = 12 * 1024 * 1024
ALL_BIOMES = ("meadow", "river", "ochre", "snow")


def _srgb_to_lstar(rgb: np.ndarray) -> np.ndarray:
    """sRGB uint8 (..., 3) 배열을 CIE L* (0..100)로 변환한다."""
    s = rgb.astype(np.float32) / 255.0
    lin = np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)
    y = 0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2]
    return np.where(y > 0.008856, 116.0 * np.cbrt(y) - 16.0, 903.3 * y)


def detect_edge_smear(
    img_path: Path,
    margin: int = 48,
    min_run: int = 8,
    jump_thresh: float = 1.65,
    ortho4_thresh: float = 2.4,
    aniso_ratio: float = 1.8,
) -> list[dict]:
    """상·하·좌·우 가장자리에서 4행/4열 직교 변화량 이방성이 높은 줄 복제(smear) 구간을 찾는다."""
    with Image.open(img_path).convert("RGB") as im:
        arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    findings: list[dict] = []

    def scan(diffs1: np.ndarray, jumps4: np.ndarray, orthos4: np.ndarray, edge_name: str, base_idx: int, edge_len: int):
        touches_border = lambda start_i, length: (
            start_i <= 4 if edge_name in ("top", "left") else (base_idx + start_i + length) >= edge_len - 5
        )
        run_start = None
        run_mads: list[float] = []
        for idx, (d1, j4, o4) in enumerate(zip(diffs1, jumps4, orthos4)):
            ratio = float(o4) / max(float(j4), 0.05)
            if j4 < jump_thresh and o4 >= ortho4_thresh and ratio >= aniso_ratio:
                if run_start is None:
                    run_start = idx
                    run_mads = [float(d1)]
                else:
                    run_mads.append(float(d1))
            else:
                if run_start is not None and len(run_mads) >= min_run and touches_border(run_start, len(run_mads)):
                    findings.append({
                        "edge": edge_name,
                        "offset": base_idx + run_start,
                        "run": len(run_mads),
                        "min_mad": round(min(run_mads), 4),
                    })
                run_start = None
                run_mads = []
        if run_start is not None and len(run_mads) >= min_run and touches_border(run_start, len(run_mads)):
            findings.append({
                "edge": edge_name,
                "offset": base_idx + run_start,
                "run": len(run_mads),
                "min_mad": round(min(run_mads), 4),
            })

    top_d1 = np.mean(np.abs(arr[1 : margin + 1] - arr[:margin]), axis=(1, 2))
    top_j4 = np.mean(np.abs(arr[4 : margin + 4] - arr[:margin]), axis=(1, 2))
    top_o4 = np.mean(np.abs(arr[:margin, 4:] - arr[:margin, :-4]), axis=(1, 2))

    bs = max(0, h - margin - 1)
    bot_d1 = np.mean(np.abs(arr[bs + 1 : h] - arr[bs : h - 1]), axis=(1, 2))
    bot_j4 = np.mean(np.abs(arr[bs + 1 : h] - arr[max(0, bs - 3) : h - 4]), axis=(1, 2))
    bot_o4 = np.mean(np.abs(arr[bs : h - 1, 4:] - arr[bs : h - 1, :-4]), axis=(1, 2))

    left_d1 = np.mean(np.abs(arr[:, 1 : margin + 1] - arr[:, :margin]), axis=(0, 2))
    left_j4 = np.mean(np.abs(arr[:, 4 : margin + 4] - arr[:, :margin]), axis=(0, 2))
    left_o4 = np.mean(np.abs(arr[4:, :margin] - arr[:-4, :margin]), axis=(0, 2))

    rs = max(0, w - margin - 1)
    right_d1 = np.mean(np.abs(arr[:, rs + 1 : w] - arr[:, rs : w - 1]), axis=(0, 2))
    right_j4 = np.mean(np.abs(arr[:, rs + 1 : w] - arr[:, max(0, rs - 3) : w - 4]), axis=(0, 2))
    right_o4 = np.mean(np.abs(arr[4:, rs : w - 1] - arr[:-4, rs : w - 1]), axis=(0, 2))

    scan(top_d1, top_j4, top_o4, "top", 0, h)
    scan(bot_d1, bot_j4, bot_o4, "bottom", bs, h)
    scan(left_d1, left_j4, left_o4, "left", 0, w)
    scan(right_d1, right_j4, right_o4, "right", rs, w)
    return findings


def validate_v7_assets(
    assets_dir: Path,
    source_dir: Path | None,
    biomes: tuple[str, ...],
    *,
    report: bool = False,
) -> list[str]:
    """V7/V9 맵 에셋의 모든 기하·해상도·폭주상한·VRAM·명도·차별화 게이트를 검증하고 오류 목록을 반환한다."""
    errors: list[str] = []
    meta_path = assets_dir / "map-v2-meta.json"
    if not meta_path.exists():
        return [f"메타 파일 없음: {meta_path}"]
    meta = json.loads(meta_path.read_text())
    is_v9 = meta.get("version", 2) >= 4 or any("3x" in v for v in meta.get("terrains", {}).values())
    max_tex = 4096 if is_v9 else 2048

    tiers = (
        (("1x", V7_NORM_SIZE, V9_MAX_1X_BYTES), ("2x", V7_HIGH_SIZE, V9_MAX_2X_BYTES), ("3x", V9_3X_SIZE, V9_MAX_3X_BYTES))
        if is_v9
        else (("1x", V7_NORM_SIZE, MAX_1X_BYTES), ("2x", V7_HIGH_SIZE, MAX_2X_BYTES))
    )

    # 1) 지형 크기, smear, 폭주 상한 검사
    for biome in biomes:
        for theme in ("day", "dark"):
            key = f"{biome}-{theme}"
            entry = meta.get("terrains", {}).get(key)
            if not entry:
                errors.append(f"terrains 누락: {key}")
                continue
            for tier, exp_size, max_b in tiers:
                if tier not in entry:
                    errors.append(f"tier 누락: {key}.{tier}")
                    continue
                fpath = assets_dir / entry[tier]["file"]
                if not fpath.exists():
                    errors.append(f"파일 없음: {fpath.name}")
                    continue
                fsize = fpath.stat().st_size
                if not is_v9 and fsize >= SW_MAX_BYTES:
                    errors.append(f"SW 1MiB 상한 초과: {fpath.name} ({fsize}B)")
                if fsize > max_b:
                    errors.append(f"폭주 상한 초과: {fpath.name} ({fsize}B > {max_b}B)")
                with Image.open(fpath) as im:
                    if im.size != exp_size:
                        errors.append(f"치수 불일치: {fpath.name} {im.size} != {exp_size}")
                    if max(im.size) > max_tex:
                        errors.append(f"MAX_TEXTURE_SIZE {max_tex} 초과: {fpath.name} {im.size}")
                if tier in ("2x", "3x"):
                    smears = detect_edge_smear(fpath)
                    if smears:
                        errors.append(f"가장자리 smear 검출: {fpath.name} -> {smears[0]}")

    # 2) 홈 프리뷰 & FX 아틀라스
    plateau = assets_dir / "meadow-plateau.webp"
    if not plateau.exists() or plateau.stat().st_size > MAX_PLATEAU_BYTES:
        errors.append("meadow-plateau.webp 누락 또는 150KB 초과")

    fx_meta = meta.get("fxAtlas")
    if not fx_meta:
        errors.append("map-v2-meta.json fxAtlas 메타 누락")
    else:
        fx_path = assets_dir / fx_meta["file"]
        if not fx_path.exists() or fx_path.stat().st_size > MAX_FX_BYTES:
            errors.append(f"map-fx-atlas.webp 누락 또는 {MAX_FX_BYTES}B 초과")
        else:
            with Image.open(fx_path) as fx_im:
                if fx_im.size != (256, 256) or fx_im.mode != "RGBA":
                    errors.append(f"fxAtlas POT/RGBA 불일치: {fx_im.size} {fx_im.mode}")

    # 3) 성문 & 패드 POT + 2048 이하
    for gkey in ("gateBack", "gateFront"):
        gm = meta.get(gkey)
        if not gm:
            errors.append(f"{gkey} 메타 누락")
            continue
        gp = assets_dir / gm["file"]
        if not gp.exists():
            errors.append(f"{gm['file']} 없음")
            continue
        with Image.open(gp) as gim:
            w, h = gim.size
            if (w & (w - 1)) != 0 or (h & (h - 1)) != 0 or max(w, h) > 2048:
                errors.append(f"{gm['file']} 비POT 또는 2048 초과: {gim.size}")

    # 4) VRAM 계산 (V7: 12 MiB 상한, V9: 3x 기준 보고만)
    terrain_bytes = (V9_3X_SIZE[0] * V9_3X_SIZE[1] * 4) if is_v9 else (V7_HIGH_SIZE[0] * V7_HIGH_SIZE[1] * 4)
    gate_vram = (meta["gateBack"]["vramBytes"] + meta["gateFront"]["vramBytes"]) * 4 // 3
    pad_key = "meadow-pads-3x.webp" if is_v9 and "meadow-pads-3x.webp" in meta.get("pads", {}) else "meadow-pads-2x.webp"
    pad_vram = meta.get("pads", {}).get(pad_key, {}).get("vramBytes", 0) * 4 // 3
    fx_vram = (fx_meta.get("vramBytes", 256 * 256 * 4) * 4 // 3) if fx_meta else 0
    total_vram = terrain_bytes + gate_vram + pad_vram + fx_vram
    if not is_v9 and total_vram > VRAM_BUDGET_BYTES:
        errors.append(f"고밀도 활성 VRAM 12 MiB 초과: {total_vram / (1024 * 1024):.3f} MiB")

    # 5) 소스 마스크 & 도로 명도 & 바이옴 다양성
    if source_dir is not None and source_dir.exists():
        road_mask_p = source_dir / "mask-road-2x.png"
        slots_mask_p = source_dir / "mask-slots-2x.png"
        if road_mask_p.exists() and slots_mask_p.exists():
            rm = np.asarray(Image.open(road_mask_p).convert("L")) > 128
            sm = np.asarray(Image.open(slots_mask_p).convert("L")) > 128
            overlap = int(np.sum(rm & sm))
            if report:
                print(f"도로-슬롯 겹침 {overlap}px")
            if overlap > 0:
                errors.append(f"도로-슬롯 마스크 겹침: {overlap}px")

            ov = SPEC["overview"]
            rx, ry, rz = SPEC["cameraRay"]
            horiz = float(np.hypot(rx, ry))
            right_x, right_y = -ry / horiz, rx / horiz
            squash = rz / float(np.hypot(horiz, rz))
            scale = SPEC["pixelsPerCell"] / 64.0
            lantern_errors = 0
            for lx, ly in meta.get("lanternSpots", []):
                wx, wy = lx * 64.0 - 480.0, ly * 64.0 - 288.0
                sx = SPEC["center"][0] + scale * (right_x * wx - right_y * wy)
                sy = SPEC["center"][1] + scale * squash * (right_y * wx + right_x * wy)
                px = int(round((sx - ov["x"]) / ov["width"] * V7_HIGH_SIZE[0]))
                py = int(round((sy - ov["y"]) / ov["height"] * V7_HIGH_SIZE[1]))
                if 2 <= px < V7_HIGH_SIZE[0] - 2 and 2 <= py < V7_HIGH_SIZE[1] - 2:
                    if np.any(rm[py - 2 : py + 3, px - 2 : px + 3]):
                        lantern_errors += 1
                        errors.append(f"등불 도로 클리핑: ({lx}, {ly}) -> px({px}, {py})")
            if report:
                print(f"등불 클리핑 {lantern_errors}건 / {len(meta.get('lanternSpots', []))}개")

            for biome in biomes:
                day_p = assets_dir / f"{biome}-day-2x.webp"
                if day_p.exists():
                    day_arr = np.asarray(Image.open(day_p).convert("RGB"))
                    if day_arr.shape[:2] == rm.shape:
                        l_vals = _srgb_to_lstar(day_arr[rm])
                        mean_l = float(np.mean(l_vals))
                        if report:
                            print(f"{biome} 주간 도로 L* {mean_l:.2f}")
                        if not (72.0 <= mean_l <= 93.0):
                            errors.append(f"{biome}-day-2x 도로 평균 L* 범위 이탈: {mean_l:.2f}")

        if len(biomes) >= 2:
            masks = {}
            for biome in biomes:
                mp = source_dir / f"mask-props-{biome}-2x.png"
                if mp.exists():
                    masks[biome] = np.asarray(Image.open(mp).convert("L")) > 128
            for i, b1 in enumerate(biomes):
                for b2 in biomes[i + 1 :]:
                    if b1 in masks and b2 in masks:
                        m1, m2 = masks[b1], masks[b2]
                        inter = int(np.sum(m1 & m2))
                        union = int(np.sum(m1 | m2))
                        iou = inter / max(1, union)
                        if report:
                            print(f"{b1} / {b2} 소품 IoU {iou:.3f}")
                        if iou > 0.65:
                            errors.append(f"바이옴 차별화 미달({b1} vs {b2}): IoU {iou:.3f} > 0.65")

    return errors


class ValidateMapV7Tests(unittest.TestCase):
    def test_detect_edge_smear_catches_replicated_rows_and_passes_clean_gradient(self):
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            rng = np.random.default_rng(7)
            clean = rng.integers(30, 220, (128, 128, 3), dtype=np.uint8)
            clean_p = tdir / "clean.png"
            Image.fromarray(clean, "RGB").save(clean_p)
            self.assertEqual(detect_edge_smear(clean_p), [])

            smeared = clean.copy()
            smeared[114:128, :, :] = smeared[113:114, :, :]
            smeared_p = tdir / "smeared.png"
            Image.fromarray(smeared, "RGB").save(smeared_p)
            findings = detect_edge_smear(smeared_p)
            self.assertTrue(any(f["edge"] == "bottom" and f["run"] >= 8 for f in findings), findings)

    def test_validate_v9_assets_rejects_oversize_and_passes_valid_synthetic_bundle(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            assets = root / "assets"
            src = root / "src"
            assets.mkdir()
            src.mkdir()

            def make_noise_webp(path: Path, size: tuple[int, int], base: tuple[int, int, int]):
                yy, xx = np.mgrid[0 : size[1], 0 : size[0]].astype(np.float32)
                wave = (np.sin(xx * 0.08 + yy * 0.11) * 20.0 + np.cos(xx * 0.05 - yy * 0.09) * 14.0)[..., None]
                arr = np.clip(np.array(base, dtype=np.float32)[None, None, :] + wave, 0, 255).astype(np.uint8)
                Image.fromarray(arr, "RGB").save(path, "WEBP", quality=90)

            make_noise_webp(assets / "meadow-day-3x.webp", V9_3X_SIZE, (218, 214, 202))
            make_noise_webp(assets / "meadow-day-2x.webp", V7_HIGH_SIZE, (218, 214, 202))
            make_noise_webp(assets / "meadow-day-1x.webp", V7_NORM_SIZE, (218, 214, 202))
            make_noise_webp(assets / "meadow-dark-3x.webp", V9_3X_SIZE, (32, 42, 54))
            make_noise_webp(assets / "meadow-dark-2x.webp", V7_HIGH_SIZE, (32, 42, 54))
            make_noise_webp(assets / "meadow-dark-1x.webp", V7_NORM_SIZE, (32, 42, 54))
            make_noise_webp(assets / "meadow-plateau.webp", (960, 576), (160, 190, 120))
            Image.new("RGBA", (256, 256), (255, 255, 255, 200)).save(assets / "map-fx-atlas.webp", "WEBP")
            Image.new("RGBA", (256, 256), (120, 140, 160, 255)).save(assets / "gate-back.webp", "WEBP")
            Image.new("RGBA", (128, 256), (120, 140, 160, 255)).save(assets / "gate-front.webp", "WEBP")

            road = np.zeros((V7_HIGH_SIZE[1], V7_HIGH_SIZE[0]), dtype=np.uint8)
            road[300:360, 400:700] = 255
            Image.fromarray(road, "L").save(src / "mask-road-2x.png")
            slots = np.zeros((V7_HIGH_SIZE[1], V7_HIGH_SIZE[0]), dtype=np.uint8)
            slots[500:540, 400:440] = 255
            Image.fromarray(slots, "L").save(src / "mask-slots-2x.png")

            meta = {
                "version": 4,
                "overview": SPEC["overview"],
                "gatePlaneY": 462.33,
                "portalInteriorCells": [15.7, 7.5],
                "gateBack": {"file": "gate-back.webp", "vramBytes": 256 * 256 * 4},
                "gateFront": {"file": "gate-front.webp", "vramBytes": 128 * 256 * 4},
                "fxAtlas": {"file": "map-fx-atlas.webp", "size": [256, 256], "vramBytes": 256 * 256 * 4, "frames": {}},
                "pads": {"meadow-pads-3x.webp": {"vramBytes": 384 * 144 * 4}},
                "terrains": {
                    "meadow-day": {"1x": {"file": "meadow-day-1x.webp"}, "2x": {"file": "meadow-day-2x.webp"}, "3x": {"file": "meadow-day-3x.webp"}},
                    "meadow-dark": {"1x": {"file": "meadow-dark-1x.webp"}, "2x": {"file": "meadow-dark-2x.webp"}, "3x": {"file": "meadow-dark-3x.webp"}},
                },
            }
            (assets / "map-v2-meta.json").write_text(json.dumps(meta))
            self.assertEqual(validate_v7_assets(assets, src, ("meadow",)), [])

            # 치수 불일치 오류 검출 확인
            make_noise_webp(assets / "meadow-day-3x.webp", (2090, 1308), (218, 214, 202))
            errs = validate_v7_assets(assets, src, ("meadow",))
            self.assertTrue(any("치수 불일치" in e for e in errs), errs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=ROOT / "public/assets/r6/map")
    parser.add_argument("--source", type=Path, default=None)
    parser.add_argument("--pilot", choices=ALL_BIOMES, default=None)
    parser.add_argument("--all", action="store_true")
    args, unknown = parser.parse_known_args()
    if not args.pilot and not args.all:
        unittest.main(argv=[sys.argv[0], *unknown])
        return
    source = args.source
    v10_guides = ROOT / "asset-source/r6/map-v10/guides"
    if source is None:
        source = next((ROOT / f"asset-source/r6/map-v{v}/guides" for v in (10, 9)
                       if (ROOT / f"asset-source/r6/map-v{v}/guides").is_dir()),
                      ROOT / "asset-source/r6/map-v7/guides")
    biomes = ALL_BIOMES if args.all else (args.pilot,)
    masks = {}
    for key in ["road", "slots", *(f"props-{b}" for b in biomes)]:
        path = source / f"mask-{key}-2x.png"
        if not path.is_file():
            parser.error(f"검증 마스크 누락: {path}")
        with Image.open(path) as mask:
            masks[key] = np.asarray(mask.convert("L")) > 128
            if mask.size != V7_HIGH_SIZE or not masks[key].any():
                parser.error(f"검증 마스크 치수 또는 내용 오류: {path}")
    errs = validate_v7_assets(args.assets, source, biomes, report=True)
    if source.resolve() == v10_guides.resolve():
        for biome in biomes:
            for key in ("road", "slots"):
                overlap = np.count_nonzero(masks[f"props-{biome}"] & masks[key])
                print(f"{biome} 소품-{key} 겹침 {overlap}px")
                if overlap:
                    errs.append(f"{biome} 소품-{key} 겹침 {overlap}px")
    if errs:
        print(f"[validate_map_v7] FAIL ({len(errs)}건):")
        for e in errs:
            print(" -", e)
        sys.exit(1)
    print(f"[validate_map_v7] PASS: biomes={','.join(biomes)}")


if __name__ == "__main__":
    main()
