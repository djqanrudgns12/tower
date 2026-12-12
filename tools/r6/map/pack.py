"""Blender R6 V2/V7/V9 다층 지형·설치대·성문 2패스·공용 아우라 시트를 제품 WebP 및 메타데이터로 패킹한다."""

import argparse
import json
import math
import subprocess
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from fx_atlas import build_fx_atlas

ROOT = Path(__file__).resolve().parents[3]
V3_MASTERS = ROOT / "asset-source/r6/map-v3"
SPEC = json.loads((ROOT / "src/game/r6/mapProjection.json").read_text())
MAX_BYTES = 150_000
VRAM_BUDGET_BYTES = 12 * 1024 * 1024  # V3/V7 호환 참조 상수 (V9는 보고만 수행)
NORM_SIZE = (1492, 934)
HIGH_SIZE = (2090, 1308)
V7_NORM_SIZE = (1440, 896)
V7_HIGH_SIZE = (2048, 1274)
V9_3X_SIZE = (3072, 1911)
V7_MAX_2X_BYTES = 420 * 1024
V7_MAX_1X_BYTES = 220 * 1024
V9_MAX_3X_BYTES = 3 * 1024 * 1024
V9_MAX_2X_BYTES = 2 * 1024 * 1024
V9_MAX_1X_BYTES = 1 * 1024 * 1024


def encode_cwebp(img: Image.Image, out_path: Path, quality: int = 95, lossless: bool = False) -> int:
    tmp_png = out_path.with_suffix(".tmp.png")
    img.save(tmp_png, "PNG")
    cmd = ["cwebp", "-quiet", "-m", "6"]
    if lossless:
        cmd += ["-lossless", "-z", "9"]
    else:
        cmd += ["-q", str(quality), "-sharp_yuv", "-alpha_q", "100"]
    cmd += [str(tmp_png), "-o", str(out_path)]
    try:
        subprocess.run(cmd, check=True)
    finally:
        tmp_png.unlink(missing_ok=True)
    return out_path.stat().st_size


def pack_gate_layer(
    src_path: Path,
    out_path: Path,
    expected_size: tuple[int, int] = HIGH_SIZE,
    *,
    lossless: bool = False,
    quality: int = 94,
) -> dict:
    with Image.open(src_path).convert("RGBA") as full:
        assert full.size == expected_size, f"{src_path.name}: 예상 {expected_size}, 실제 {full.size}"
        bbox = full.getbbox()
        if not bbox:
            raise ValueError(f"{src_path.name}: 성문 알파가 비어 있습니다.")
        x0, y0, x1, y1 = bbox
        x0 = max(0, x0 - 2)
        y0 = max(0, y0 - 2)
        x1 = min(full.width, x1 + 2)
        y1 = min(full.height, y1 + 2)
        cropped = full.crop((x0, y0, x1, y1))
        cw, ch = cropped.size
        pot_w = 1 << math.ceil(math.log2(max(1, cw)))
        pot_h = 1 << math.ceil(math.log2(max(1, ch)))
        sheet = Image.new("RGBA", (pot_w, pot_h), (0, 0, 0, 0))
        sheet.paste(cropped, (0, 0))
        encode_cwebp(sheet, out_path, quality=quality, lossless=lossless)

        ov = SPEC["overview"]
        world_x = ov["x"] + (x0 / full.width) * ov["width"]
        world_y = ov["y"] + (y0 / full.height) * ov["height"]
        disp_w = (pot_w / full.width) * ov["width"]
        disp_h = (pot_h / full.height) * ov["height"]
        return {
            "file": out_path.name,
            "potSize": [pot_w, pot_h],
            "contentSize": [cw, ch],
            "worldX": round(world_x, 3),
            "worldY": round(world_y, 3),
            "displayW": round(disp_w, 3),
            "displayH": round(disp_h, 3),
            "bytes": out_path.stat().st_size,
            "vramBytes": pot_w * pot_h * 4,
        }


def build_wave_aura(out_path: Path) -> dict:
    sheet = Image.new("RGBA", (256, 256), (0, 0, 0, 0))

    c0 = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d0 = ImageDraw.Draw(c0)
    d0.ellipse((24, 24, 104, 104), fill=(255, 255, 255, 210))
    c0 = c0.filter(ImageFilter.GaussianBlur(14))
    sheet.paste(c0, (0, 0))

    c1 = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d1 = ImageDraw.Draw(c1)
    d1.polygon([(36, 78), (64, 34), (92, 52), (62, 92)], fill=(255, 255, 255, 225))
    c1 = c1.filter(ImageFilter.GaussianBlur(3))
    sheet.paste(c1, (128, 0))

    c2 = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(c2)
    d2.polygon([(64, 14), (74, 54), (114, 64), (74, 74), (64, 114), (54, 74), (14, 64), (54, 54)], fill=(255, 255, 255, 240))
    c2 = c2.filter(ImageFilter.GaussianBlur(2.5))
    sheet.paste(c2, (0, 128))

    c3 = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d3 = ImageDraw.Draw(c3)
    d3.ellipse((18, 18, 110, 110), outline=(255, 255, 255, 230), width=10)
    c3 = c3.filter(ImageFilter.GaussianBlur(3.5))
    sheet.paste(c3, (128, 128))

    size = encode_cwebp(sheet, out_path, quality=92)
    return {"file": out_path.name, "size": [256, 256], "bytes": size, "vramBytes": 256 * 256 * 4}


def build_plateau_preview(master_day: Image.Image, source: Path) -> Image.Image:
    """홈 미리보기용 960×576 맵: 마스터 일러스트를 SPEC overview 좌표에 배치하고 외곽을 잇는다."""
    ov = SPEC["overview"]
    w, h = 960, 576
    bg_arr = np.asarray(master_day.convert("RGB"), dtype=np.float32)
    edge_rgb = tuple(int(v) for v in np.median(bg_arr[:24, :200], axis=(0, 1)))
    canvas = Image.new("RGBA", (w, h), edge_rgb + (255,))
    soft_bg = master_day.resize((w, h), Image.Resampling.BILINEAR).filter(ImageFilter.GaussianBlur(18)).convert("RGBA")
    canvas.paste(soft_bg, (0, 0))
    fg = master_day.convert("RGBA").resize((ov["width"], ov["height"]), Image.Resampling.LANCZOS)
    canvas.alpha_composite(fg, (ov["x"], ov["y"]))
    for gate_name in ("gate-back-3x.png", "gate-front-3x.png", "gate-back-2x.png", "gate-front-2x.png"):
        gpath = source / gate_name
        if gpath.exists():
            with Image.open(gpath).convert("RGBA") as gimg:
                gres = gimg.resize((ov["width"], ov["height"]), Image.Resampling.LANCZOS)
                canvas.alpha_composite(gres, (ov["x"], ov["y"]))
            if "3x" in gate_name and "front" in gate_name:
                break
    return canvas.convert("RGB")


def composite_terrain(master_path: Path, source: Path, is_dark: bool) -> Image.Image:
    """V3 마스터 일러스트 위에 Blender 도로 경계를 얇게 잠그고 받침 그림자만 정돈한다."""
    with Image.open(master_path).convert("RGB") as master_img:
        assert master_img.size == HIGH_SIZE, f"{master_path.name} 크기 불일치: {master_img.size}"
        base = np.asarray(master_img, dtype=np.float32)

    road_clean_path = source / "road-clean-2x.png"
    mask_road_path = source / "mask-road-2x.png"
    if road_clean_path.exists() and mask_road_path.exists():
        with Image.open(road_clean_path).convert("RGBA") as rc, Image.open(mask_road_path).convert("L") as mr:
            rc_arr = np.asarray(rc, dtype=np.float32)
            rc_rgb = rc_arr[..., :3]
            if is_dark:
                rc_rgb = rc_rgb * np.array([0.42, 0.50, 0.64], dtype=np.float32)[None, None, :]
            road_a = (rc_arr[..., 3:4] / 255.0) * (
                np.asarray(mr.filter(ImageFilter.GaussianBlur(1.8)), dtype=np.float32)[..., None] / 255.0
            )
            lock_strength = 0.14 if is_dark else 0.16
            alpha = np.clip(road_a * lock_strength, 0.0, lock_strength)
            base = base * (1.0 - alpha) + rc_rgb * alpha

    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB")


def _find_v9_master(source: Path, biome: str, theme: str) -> Path:
    for ext in (".png", ".webp"):
        cand = source / f"{biome}-{theme}-3x{ext}"
        if cand.exists():
            return cand
    raise FileNotFoundError(f"V9 3x 마스터를 찾을 수 없습니다: {source}/{biome}-{theme}-3x.{{png,webp}}")


def pack(source: Path, out: Path, v7: bool = False, v9: bool = False, pilot: str | None = None, gate_only: bool = False):
    out.mkdir(parents=True, exist_ok=True)
    guides_dir = source / "guides" if (source / "guides").exists() else source
    is_modern = v7 or v9
    norm_size = V7_NORM_SIZE if is_modern else NORM_SIZE
    high_size = V7_HIGH_SIZE if is_modern else HIGH_SIZE
    master_dir = source if is_modern else (V3_MASTERS if (V3_MASTERS / "meadow-day-master.png").exists() else source)

    prev_meta = {}
    meta_path = out / "map-v2-meta.json"
    if meta_path.exists():
        prev_meta = json.loads(meta_path.read_text())

    # 1) 홈 미리보기 + fallback 겸용 960×576 (≤ 150,000B 유지)
    if is_modern and (source / "meadow-plateau.png").exists():
        with Image.open(source / "meadow-plateau.png") as background:
            assert background.size == (960, 576), f"meadow-plateau.png 크기 불일치: {background.size}"
            rgb = background.convert("RGB")
    elif (master_dir / "meadow-day-master.png").exists():
        with Image.open(master_dir / "meadow-day-master.png") as day_master:
            rgb = build_plateau_preview(day_master, guides_dir)
    elif v9 and ((source / "meadow-day-3x.png").exists() or (source / "meadow-day-3x.webp").exists()) and (not pilot or pilot == "meadow"):
        with Image.open(_find_v9_master(source, "meadow", "day")) as day_master:
            rgb = build_plateau_preview(day_master, guides_dir)
    elif (source / "meadow-day-2x.png").exists() and (not pilot or pilot == "meadow"):
        with Image.open(source / "meadow-day-2x.png") as day_master:
            rgb = build_plateau_preview(day_master, guides_dir)
    elif (out / "meadow-plateau.webp").exists() and pilot and pilot != "meadow":
        rgb = None
    else:
        with Image.open(guides_dir / "meadow-plateau.png") as background:
            assert background.size == (960, 576), f"meadow-plateau.png 크기 불일치: {background.size}"
            rgb = background.convert("RGB")

    if rgb is not None:
        encoded = BytesIO()
        for q in (90, 86, 82, 76):
            encoded = BytesIO()
            rgb.save(encoded, "WEBP", quality=q, method=6)
            if encoded.tell() <= MAX_BYTES:
                break
        if encoded.tell() > MAX_BYTES:
            raise ValueError(f"배경 예산 {MAX_BYTES}B 초과 · {encoded.tell()}B")
        (out / "meadow-plateau.webp").write_bytes(encoded.getvalue())

    # 2) 설치대 주간/다크 1× (128×48) + 2× (256×96) + V9 3× (384×144) 무손실 패킹
    if gate_only and prev_meta:
        pad_meta = dict(prev_meta.get("pads", {}))
        terrain_meta = dict(prev_meta.get("terrains", {}))
        road_samples = dict(prev_meta.get("roadSamples", {}))
    else:
        pad_meta = dict(prev_meta.get("pads", {})) if (is_modern and pilot) else {}
        target_biomes = (pilot,) if pilot else ("meadow", "river", "ochre", "snow")
        pad_prefixes = ["meadow"] if not is_modern else [b for b in target_biomes if (guides_dir / f"pad-{b}-day.png").exists() or b == "meadow"]
        pad_tiers = [("", ""), ("-2x", "-2x")]
        if v9:
            pad_tiers.append(("-3x", "-3x"))
        for bname in pad_prefixes:
            for theme in ("day", "dark"):
                for suffix, key_suffix in pad_tiers:
                    key_name = f"{bname}-pads{'' if theme == 'day' else '-dark'}{key_suffix}.webp"
                    if is_modern and (guides_dir / f"pad-{bname}-{theme}{suffix}.png").exists():
                        idle_path = guides_dir / f"pad-{bname}-{theme}{suffix}.png"
                        sel_path = guides_dir / f"pad-{bname}-{theme}-selected{suffix}.png"
                    else:
                        idle_path = guides_dir / f"pad-{theme}{suffix}.png"
                        sel_path = guides_dir / f"pad-{theme}-selected{suffix}.png"
                        if not idle_path.exists() and theme == "day":
                            idle_path = guides_dir / f"pad{suffix}.png"
                            sel_path = guides_dir / f"pad-selected{suffix}.png"
                    if not idle_path.exists():
                        continue
                    with Image.open(idle_path) as idle, Image.open(sel_path) as selected:
                        if idle.size != selected.size:
                            raise ValueError(f"두 설치대{suffix} 프레임 크기가 다릅니다.")
                        if is_modern:
                            selected = selected.copy()
                            selected.putalpha(idle.getchannel("A"))
                        sheet = Image.new("RGBA", (idle.width * 2, idle.height))
                        sheet.paste(idle, (0, 0))
                        sheet.paste(selected, (idle.width, 0))
                        encode_cwebp(sheet, out / key_name, lossless=True)
                        pad_meta[key_name] = {
                            "size": [sheet.width, sheet.height],
                            "vramBytes": sheet.width * sheet.height * 4,
                        }

        # 3) 4대 학년 바이옴 × 주간/다크 (V9: 3x + 2x + 1x 품질 우선 / V7: 2x + 1x)
        terrain_meta = dict(prev_meta.get("terrains", {})) if pilot else {}
        road_samples = dict(prev_meta.get("roadSamples", {})) if pilot else {}
        road_mask_arr = None
        if is_modern and (guides_dir / "mask-road-2x.png").exists():
            with Image.open(guides_dir / "mask-road-2x.png").convert("L") as rm_img:
                if rm_img.size == high_size:
                    road_mask_arr = np.asarray(rm_img) > 128

        for biome in target_biomes:
            for theme in ("day", "dark"):
                if v9:
                    master_3x_path = _find_v9_master(source, biome, theme)
                    with Image.open(master_3x_path).convert("RGB") as loaded_3x:
                        assert loaded_3x.size == V9_3X_SIZE, f"{master_3x_path.name} 크기 불일치: {loaded_3x.size} != {V9_3X_SIZE}"
                        img_3x = loaded_3x.copy()
                    img_2x = img_3x.resize(V7_HIGH_SIZE, Image.Resampling.LANCZOS)
                    img_1x = img_3x.resize(V7_NORM_SIZE, Image.Resampling.LANCZOS)

                    if road_mask_arr is not None:
                        arr_rgb = np.asarray(img_2x, dtype=np.float32)[road_mask_arr]
                        mean_rgb = [int(round(v)) for v in np.mean(arr_rgb, axis=0)]
                        road_samples[f"{biome}-{theme}"] = {"meanRgb": mean_rgb, "hex": "#{:02X}{:02X}{:02X}".format(*mean_rgb)}

                    # V9 품질 우선 인코딩 (q=95, sharp_yuv, m=6, 품질 하향 루프 없음)
                    f3x = f"{biome}-{theme}-3x.webp"
                    b3x = encode_cwebp(img_3x, out / f3x, quality=95)
                    if b3x > V9_MAX_3X_BYTES:
                        raise ValueError(f"{f3x} 폭주 상한 초과: {b3x}B > {V9_MAX_3X_BYTES}B")

                    f2x = f"{biome}-{theme}-2x.webp"
                    b2x = encode_cwebp(img_2x, out / f2x, quality=95)
                    if b2x > V9_MAX_2X_BYTES:
                        raise ValueError(f"{f2x} 폭주 상한 초과: {b2x}B > {V9_MAX_2X_BYTES}B")

                    f1x = f"{biome}-{theme}-1x.webp"
                    b1x = encode_cwebp(img_1x, out / f1x, quality=95)
                    if b1x > V9_MAX_1X_BYTES:
                        raise ValueError(f"{f1x} 폭주 상한 초과: {b1x}B > {V9_MAX_1X_BYTES}B")

                    terrain_meta[f"{biome}-{theme}"] = {
                        "1x": {"file": f1x, "size": list(V7_NORM_SIZE), "bytes": b1x, "vramBytes": V7_NORM_SIZE[0] * V7_NORM_SIZE[1] * 4},
                        "2x": {"file": f2x, "size": list(V7_HIGH_SIZE), "bytes": b2x, "vramBytes": V7_HIGH_SIZE[0] * V7_HIGH_SIZE[1] * 4},
                        "3x": {"file": f3x, "size": list(V9_3X_SIZE), "bytes": b3x, "vramBytes": V9_3X_SIZE[0] * V9_3X_SIZE[1] * 4},
                    }
                else:
                    v3_master = None if v7 else master_dir / f"{biome}-{theme}-master.png"
                    if v3_master is not None and v3_master.exists():
                        high_img = composite_terrain(v3_master, guides_dir, is_dark=(theme == "dark"))
                    else:
                        high_src = source / f"{biome}-{theme}-2x.png"
                        with Image.open(high_src).convert("RGB") as loaded:
                            assert loaded.size == high_size, f"{high_src.name} 크기 불일치: {loaded.size} != {high_size}"
                            high_img = loaded.copy()
                    if road_mask_arr is not None:
                        arr_rgb = np.asarray(high_img, dtype=np.float32)[road_mask_arr]
                        mean_rgb = [int(round(v)) for v in np.mean(arr_rgb, axis=0)]
                        road_samples[f"{biome}-{theme}"] = {"meanRgb": mean_rgb, "hex": "#{:02X}{:02X}{:02X}".format(*mean_rgb)}
                    f2x = f"{biome}-{theme}-2x.webp"
                    b2x = encode_cwebp(high_img, out / f2x, quality=90 if v7 else 92)
                    if v7 and b2x > V7_MAX_2X_BYTES:
                        for q in (86, 82, 78):
                            b2x = encode_cwebp(high_img, out / f2x, quality=q)
                            if b2x <= V7_MAX_2X_BYTES:
                                break
                    low_img = high_img.resize(norm_size, Image.Resampling.LANCZOS)
                    f1x = f"{biome}-{theme}-1x.webp"
                    b1x = encode_cwebp(low_img, out / f1x, quality=88 if v7 else 90)
                    if v7 and b1x > V7_MAX_1X_BYTES:
                        for q in (84, 80, 76):
                            b1x = encode_cwebp(low_img, out / f1x, quality=q)
                            if b1x <= V7_MAX_1X_BYTES:
                                break
                    terrain_meta[f"{biome}-{theme}"] = {
                        "1x": {"file": f1x, "size": list(norm_size), "bytes": b1x, "vramBytes": norm_size[0] * norm_size[1] * 4},
                        "2x": {"file": f2x, "size": list(high_size), "bytes": b2x, "vramBytes": high_size[0] * high_size[1] * 4},
                    }

    # 4) 성문 앞/뒤 2패스(V9/V10: 주·야간 × 1x/2x/3x 밀도 규칙) + 통합 FX 아틀라스(+ 호환 aura)
    gate_back_src = guides_dir / "gate-back-3x.png" if (v9 and (guides_dir / "gate-back-3x.png").exists()) else guides_dir / "gate-back-2x.png"
    gate_front_src = guides_dir / "gate-front-3x.png" if (v9 and (guides_dir / "gate-front-3x.png").exists()) else guides_dir / "gate-front-2x.png"
    gate_expected = V9_3X_SIZE if "3x" in gate_back_src.name else high_size
    gate_back = pack_gate_layer(gate_back_src, out / "gate-back.webp", expected_size=gate_expected)
    gate_front = pack_gate_layer(gate_front_src, out / "gate-front.webp", expected_size=gate_expected)

    gates_meta: dict[str, dict[str, dict[str, dict]]] = {}
    if v9:
        for theme in ("day", "dark"):
            theme_suf = "" if theme == "day" else "-dark"
            theme_entry: dict[str, dict[str, dict]] = {}
            for tier_label, exp_size, out_suf in (
                ("1x", V7_NORM_SIZE, "-1x"),
                ("2x", V7_HIGH_SIZE, "-2x"),
                ("3x", V9_3X_SIZE, ""),
            ):
                b_src = guides_dir / f"gate-back{theme_suf}-{tier_label}.png"
                f_src = guides_dir / f"gate-front{theme_suf}-{tier_label}.png"
                if not (b_src.exists() and f_src.exists()):
                    continue
                if theme == "day" and tier_label == "3x":
                    b_meta, f_meta = gate_back, gate_front
                else:
                    b_meta = pack_gate_layer(b_src, out / f"gate-back{theme_suf}{out_suf}.webp", expected_size=exp_size)
                    f_meta = pack_gate_layer(f_src, out / f"gate-front{theme_suf}{out_suf}.webp", expected_size=exp_size)
                theme_entry[tier_label] = {"back": b_meta, "front": f_meta}
            if theme_entry:
                gates_meta[theme] = theme_entry

    aura = build_wave_aura(out / "wave-aura.webp") if not (out / "wave-aura.webp").exists() else {
        "file": "wave-aura.webp", "size": [256, 256],
        "bytes": (out / "wave-aura.webp").stat().st_size, "vramBytes": 256 * 256 * 4,
    }
    fx_atlas = prev_meta.get("fxAtlas") if (gate_only and prev_meta.get("fxAtlas")) else (build_fx_atlas(out / "map-fx-atlas.webp") if is_modern else prev_meta.get("fxAtlas"))

    # 5) 활성 세트 VRAM 계산 (V9: 3x 기준 보고만, V3/V7: ≤ 12 MiB 검증)
    pot_mip = lambda b: (b * 4 + 2) // 3
    fx_vram = pot_mip(fx_atlas["vramBytes"]) if fx_atlas else aura["vramBytes"]
    if v9:
        pad_vram_entry = pad_meta.get("meadow-pads-3x.webp") or pad_meta.get("meadow-pads-2x.webp") or next(iter(pad_meta.values()))
        terrain_vram = V9_3X_SIZE[0] * V9_3X_SIZE[1] * 4
    else:
        pad_vram_entry = pad_meta.get("meadow-pads-2x.webp") or next(iter(pad_meta.values()))
        terrain_vram = high_size[0] * high_size[1] * 4

    high_vram = (
        terrain_vram
        + pot_mip(gate_back["vramBytes"])
        + pot_mip(gate_front["vramBytes"])
        + pot_mip(pad_vram_entry["vramBytes"])
        + fx_vram
    )
    if not v9 and high_vram > VRAM_BUDGET_BYTES:
        raise ValueError(f"고밀도 활성 VRAM {high_vram / (1024*1024):.2f} MiB > 상한 12.00 MiB")

    rx, ry, rz = SPEC["cameraRay"]
    horiz = math.hypot(rx, ry)
    right_y = rx / horiz
    right_x = -ry / horiz
    squash = rz / math.hypot(horiz, rz)
    scale = SPEC["pixelsPerCell"] / 64.0
    wx, wy = 14.62 * 64.0 - 480.0, 7.50 * 64.0 - 288.0
    gate_plane_y = SPEC["center"][1] + scale * squash * (right_y * wx + right_x * wy)

    spots_path = source / "v7-spots.json"
    spots = json.loads(spots_path.read_text()) if spots_path.exists() else {}
    biome_pads = {b: (out / f"{b}-pads-2x.webp").exists() for b in ("meadow", "river", "ochre", "snow") if b != "meadow"}

    meta = {
        "version": 4 if v9 else (3 if v7 else 2),
        "overview": SPEC["overview"],
        "gatePlaneY": round(gate_plane_y, 2),
        "portalInteriorCells": [15.70, 7.50],
        "highVramMiB": round(high_vram / (1024 * 1024), 3),
        "gateBack": gate_back,
        "gateFront": gate_front,
        **({"gates": gates_meta} if gates_meta else {}),
        "aura": aura,
        **({"fxAtlas": fx_atlas} if fx_atlas else {}),
        **({"biomePads": biome_pads} if any(biome_pads.values()) else {}),
        **({"roadSamples": road_samples} if road_samples else {}),
        **spots,
        "pads": pad_meta,
        "terrains": terrain_meta,
    }
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
    mode_tag = "V9" if v9 else ("V7" if v7 else "V3")
    print(f"[pack] 완료({mode_tag}{f' pilot={pilot}' if pilot else ''}): highVRAM = {meta['highVramMiB']} MiB, gateBack={gate_back['potSize']}, gateFront={gate_front['potSize']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--out", type=Path, default=ROOT / "public/assets/r6/map")
    parser.add_argument("--v7", action="store_true", help="V7 2048×1274 / 1440×896 및 FX 아틀라스 규격 사용")
    parser.add_argument("--v9", action="store_true", help="V9 3072×1911 3x 품질 우선 규격 사용")
    parser.add_argument("--pilot", choices=("meadow", "river", "ochre", "snow"), default=None)
    parser.add_argument("--gate-only", action="store_true", help="지형·설치대는 유지하고 성문 1x/2x/3x(주·야간)와 메타만 패킹한다.")
    args = parser.parse_args()
    pack(args.source, args.out, v7=args.v7, v9=args.v9, pilot=args.pilot, gate_only=args.gate_only)
