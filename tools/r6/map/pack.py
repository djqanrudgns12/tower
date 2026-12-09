"""Blender R6 V2 다층 지형·설치대·성문 2패스·공용 아우라 시트를 제품 WebP 및 메타데이터로 패킹한다."""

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
VRAM_BUDGET_BYTES = 12 * 1024 * 1024  # 12 MiB
NORM_SIZE = (1492, 934)
HIGH_SIZE = (2090, 1308)
V7_NORM_SIZE = (1440, 896)
V7_HIGH_SIZE = (2048, 1274)
V7_MAX_2X_BYTES = 420 * 1024
V7_MAX_1X_BYTES = 220 * 1024


def encode_cwebp(img: Image.Image, out_path: Path, quality: int = 92, lossless: bool = False) -> int:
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


def pack_gate_layer(src_path: Path, out_path: Path, expected_size: tuple[int, int] = HIGH_SIZE) -> dict:
    with Image.open(src_path).convert("RGBA") as full:
        assert full.size == expected_size, f"{src_path.name}: 예상 {expected_size}, 실제 {full.size}"
        bbox = full.getbbox()
        if not bbox:
            raise ValueError(f"{src_path.name}: 성문 알파가 비어 있습니다.")
        x0, y0, x1, y1 = bbox
        # 2px 여유 포함 크롭 후 512×256 이하 POT 캔버스에 정렬 저장해 무손실 밉맵 지원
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
        encode_cwebp(sheet, out_path, lossless=True)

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
    # 256×256 POT 시트 (2×2 각 128×128: [0] 햇살 보케, [1] 빛가루/꽃잎, [2] 별빛 글린트, [3] 황혼 불티)
    sheet = Image.new("RGBA", (256, 256), (0, 0, 0, 0))

    # [0] 부드러운 원형 글로우
    c0 = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d0 = ImageDraw.Draw(c0)
    d0.ellipse((24, 24, 104, 104), fill=(255, 255, 255, 210))
    c0 = c0.filter(ImageFilter.GaussianBlur(14))
    sheet.paste(c0, (0, 0))

    # [1] 대각선 바람결/꽃잎 조각
    c1 = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d1 = ImageDraw.Draw(c1)
    d1.polygon([(36, 78), (64, 34), (92, 52), (62, 92)], fill=(255, 255, 255, 225))
    c1 = c1.filter(ImageFilter.GaussianBlur(3))
    sheet.paste(c1, (128, 0))

    # [2] 4각 별빛 글린트
    c2 = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(c2)
    d2.polygon([(64, 14), (74, 54), (114, 64), (74, 74), (64, 114), (54, 74), (14, 64), (54, 54)], fill=(255, 255, 255, 240))
    c2 = c2.filter(ImageFilter.GaussianBlur(2.5))
    sheet.paste(c2, (0, 128))

    # [3] 포털 에너지 링
    c3 = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d3 = ImageDraw.Draw(c3)
    d3.ellipse((18, 18, 110, 110), outline=(255, 255, 255, 230), width=10)
    c3 = c3.filter(ImageFilter.GaussianBlur(3.5))
    sheet.paste(c3, (128, 128))

    size = encode_cwebp(sheet, out_path, quality=92)
    return {"file": out_path.name, "size": [256, 256], "bytes": size, "vramBytes": 256 * 256 * 4}


def build_plateau_preview(master_day: Image.Image, source: Path) -> Image.Image:
    """홈 미리보기용 960×576 맵: V3 마스터 일러스트를 SPEC overview 좌표에 정확히 배치하고 외곽을 자연스럽게 잇는다."""
    ov = SPEC["overview"]
    w, h = 960, 576
    # 바깥 여유 영역은 마스터 외곽 잔디색 톤을 부드럽게 채운 바탕
    bg_arr = np.asarray(master_day.convert("RGB"), dtype=np.float32)
    edge_rgb = tuple(int(v) for v in np.median(bg_arr[:24, :200], axis=(0, 1)))
    canvas = Image.new("RGBA", (w, h), edge_rgb + (255,))
    # 전체 V3 마스터를 960×576으로 블러-연장해 이음새 없는 자연스러운 외곽 여백을 만든다.
    soft_bg = master_day.resize((w, h), Image.Resampling.BILINEAR).filter(ImageFilter.GaussianBlur(18)).convert("RGBA")
    canvas.paste(soft_bg, (0, 0))
    fg = master_day.convert("RGBA").resize((ov["width"], ov["height"]), Image.Resampling.LANCZOS)
    canvas.alpha_composite(fg, (ov["x"], ov["y"]))
    for gate_name in ("gate-back-2x.png", "gate-front-2x.png"):
        gpath = source / gate_name
        if gpath.exists():
            with Image.open(gpath).convert("RGBA") as gimg:
                gres = gimg.resize((ov["width"], ov["height"]), Image.Resampling.LANCZOS)
                canvas.alpha_composite(gres, (ov["x"], ov["y"]))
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
                # 야간 도로는 블렌더 기준 석재 명도를 달빛 슬레이트 톤으로 낮춰 일러스트와 어우러지게 한다.
                rc_rgb = rc_rgb * np.array([0.42, 0.50, 0.64], dtype=np.float32)[None, None, :]
            road_a = (rc_arr[..., 3:4] / 255.0) * (
                np.asarray(mr.filter(ImageFilter.GaussianBlur(1.8)), dtype=np.float32)[..., None] / 255.0
            )
            lock_strength = 0.14 if is_dark else 0.16
            alpha = np.clip(road_a * lock_strength, 0.0, lock_strength)
            base = base * (1.0 - alpha) + rc_rgb * alpha

    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB")


def pack(source: Path, out: Path, v7: bool = False, pilot: str | None = None):
    out.mkdir(parents=True, exist_ok=True)
    guides_dir = source / "guides" if (source / "guides").exists() else source
    norm_size = V7_NORM_SIZE if v7 else NORM_SIZE
    high_size = V7_HIGH_SIZE if v7 else HIGH_SIZE
    master_dir = source if v7 else (V3_MASTERS if (V3_MASTERS / "meadow-day-master.png").exists() else source)

    prev_meta = {}
    meta_path = out / "map-v2-meta.json"
    if meta_path.exists():
        prev_meta = json.loads(meta_path.read_text())

    # 1) 홈 미리보기 + fallback 겸용 960×576 (test_pack.py ≤ 150,000B 검사 포함)
    if v7 and (source / "meadow-plateau.png").exists():
        with Image.open(source / "meadow-plateau.png") as background:
            assert background.size == (960, 576), f"meadow-plateau.png 크기 불일치: {background.size}"
            rgb = background.convert("RGB")
    elif (master_dir / "meadow-day-master.png").exists():
        with Image.open(master_dir / "meadow-day-master.png") as day_master:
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

    # 2) 설치대 주간/다크 1× (64×48×2) + 2× (128×96×2) 무손실 패킹
    pad_meta = dict(prev_meta.get("pads", {})) if (v7 and pilot) else {}
    target_biomes = (pilot,) if pilot else ("meadow", "river", "ochre", "snow")
    pad_prefixes = ["pad"] if not v7 else [b for b in target_biomes if (guides_dir / f"pad-{b}-day.png").exists() or b == "meadow"]
    for bname in (pad_prefixes if v7 else ["meadow"]):
        for theme in ("day", "dark"):
            for suffix, key_name in (("", f"{bname}-pads{'' if theme == 'day' else '-dark'}.webp"), ("-2x", f"{bname}-pads{'' if theme == 'day' else '-dark'}-2x.webp")):
                if v7 and (guides_dir / f"pad-{bname}-{theme}{suffix}.png").exists():
                    idle_path = guides_dir / f"pad-{bname}-{theme}{suffix}.png"
                    sel_path = guides_dir / f"pad-{bname}-{theme}-selected{suffix}.png"
                else:
                    idle_path = guides_dir / f"pad-{theme}{suffix}.png"
                    sel_path = guides_dir / f"pad-{theme}-selected{suffix}.png"
                    if not idle_path.exists() and theme == "day":
                        idle_path = guides_dir / f"pad{suffix}.png"
                        sel_path = guides_dir / f"pad-selected{suffix}.png"
                with Image.open(idle_path) as idle, Image.open(sel_path) as selected:
                    if idle.size != selected.size:
                        raise ValueError(f"두 설치대{suffix} 프레임 크기가 다릅니다.")
                    if v7:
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

    # 3) 4대 학년 바이옴 × 주간/다크 2× + 1×
    terrain_meta = dict(prev_meta.get("terrains", {})) if pilot else {}
    road_samples = dict(prev_meta.get("roadSamples", {})) if pilot else {}
    road_mask_arr = None
    if v7 and (guides_dir / "mask-road-2x.png").exists():
        with Image.open(guides_dir / "mask-road-2x.png").convert("L") as rm_img:
            if rm_img.size == high_size:
                road_mask_arr = np.asarray(rm_img) > 128
    for biome in target_biomes:
        for theme in ("day", "dark"):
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
                hex_rgb = "#{:02X}{:02X}{:02X}".format(*mean_rgb)
                road_samples[f"{biome}-{theme}"] = {"meanRgb": mean_rgb, "hex": hex_rgb}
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

    # 4) 성문 앞/뒤 2패스 + 통합 FX 아틀라스(+ 호환 aura)
    gate_back = pack_gate_layer(guides_dir / "gate-back-2x.png", out / "gate-back.webp", expected_size=high_size)
    gate_front = pack_gate_layer(guides_dir / "gate-front-2x.png", out / "gate-front.webp", expected_size=high_size)
    aura = build_wave_aura(out / "wave-aura.webp") if not (out / "wave-aura.webp").exists() else {
        "file": "wave-aura.webp", "size": [256, 256],
        "bytes": (out / "wave-aura.webp").stat().st_size, "vramBytes": 256 * 256 * 4,
    }
    fx_atlas = build_fx_atlas(out / "map-fx-atlas.webp") if v7 else prev_meta.get("fxAtlas")

    # 5) 고밀도 활성 세트 VRAM ≤ 12 MiB 수학 검증 (POT 밉맵 4/3 계수 포함)
    pot_mip = lambda b: (b * 4 + 2) // 3
    fx_vram = pot_mip(fx_atlas["vramBytes"]) if fx_atlas else aura["vramBytes"]
    pad_vram_entry = pad_meta.get("meadow-pads-2x.webp") or next(iter(pad_meta.values()))
    high_vram = (
        high_size[0] * high_size[1] * 4
        + pot_mip(gate_back["vramBytes"])
        + pot_mip(gate_front["vramBytes"])
        + pot_mip(pad_vram_entry["vramBytes"])
        + fx_vram
    )
    if high_vram > VRAM_BUDGET_BYTES:
        raise ValueError(f"고밀도 활성 VRAM {high_vram / (1024*1024):.2f} MiB > 상한 12.00 MiB")

    # gatePlaneY: 성문 중심 (14.62, 7.50)을 r6 투영한 발밑 Y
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
        "version": 3 if v7 else 2,
        "overview": SPEC["overview"],
        "gatePlaneY": round(gate_plane_y, 2),
        "portalInteriorCells": [15.70, 7.50],
        "highVramMiB": round(high_vram / (1024 * 1024), 3),
        "gateBack": gate_back,
        "gateFront": gate_front,
        "aura": aura,
        **({"fxAtlas": fx_atlas} if fx_atlas else {}),
        **({"biomePads": biome_pads} if any(biome_pads.values()) else {}),
        **({"roadSamples": road_samples} if road_samples else {}),
        **spots,
        "pads": pad_meta,
        "terrains": terrain_meta,
    }
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
    print(f"[pack] 완료({'V7' if v7 else 'V3'}{f' pilot={pilot}' if pilot else ''}): highVRAM = {meta['highVramMiB']} MiB (<= 12 MiB), gateBack={gate_back['potSize']}, gateFront={gate_front['potSize']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--out", type=Path, default=ROOT / "public/assets/r6/map")
    parser.add_argument("--v7", action="store_true", help="V7 2048×1274 / 1440×896 및 FX 아틀라스 규격 사용")
    parser.add_argument("--pilot", choices=("meadow", "river", "ochre", "snow"), default=None)
    args = parser.parse_args()
    pack(args.source, args.out, v7=args.v7, pilot=args.pilot)
