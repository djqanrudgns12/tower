import json
import math
import unittest

from PIL import Image

from pack import (
    HIGH_SIZE,
    MAX_BYTES,
    NORM_SIZE,
    ROOT,
    V7_HIGH_SIZE,
    V7_NORM_SIZE,
    V9_3X_SIZE,
    V9_MAX_1X_BYTES,
    V9_MAX_2X_BYTES,
    V9_MAX_3X_BYTES,
    VRAM_BUDGET_BYTES,
)


ASSETS = ROOT / "public/assets/r6/map"
SPEC = json.loads((ROOT / "src/game/r6/mapProjection.json").read_text())
MAPS = json.loads((ROOT / "docs/contracts/maps.candidate.v0.4.json").read_text())["maps"]
GARDEN = next(m for m in MAPS if m["id"] == "garden_u")


def road_pixel(x, y):
    ray_x, ray_y, ray_z = SPEC["cameraRay"]
    horizontal = math.hypot(ray_x, ray_y)
    squash = ray_z / math.hypot(horizontal, ray_z)
    x, y = x - 7, y - 4
    scale = SPEC["pixelsPerCell"] / horizontal
    origin_x, origin_y = SPEC["center"]
    return (
        round(origin_x + scale * (-ray_y * x - ray_x * y)),
        round(origin_y + scale * squash * (ray_x * x - ray_y * y)),
    )


class ProjectedMapAssetsTest(unittest.TestCase):
    def test_v10_uses_original_road_slots_and_upgraded_fortress_gate(self):
        originals = ROOT / "asset-source/r6/map-v9"
        current = ROOT / "asset-source/r6/map-v10"
        for name in ("mask-road-2x.png", "mask-slots-2x.png"):
            with self.subTest(guide=name):
                self.assertEqual((current / "guides" / name).read_bytes(), (originals / "guides" / name).read_bytes())
        for name in (
            "gate-back-3x.png", "gate-front-3x.png",
            "gate-back-2x.png", "gate-front-2x.png",
            "gate-back-1x.png", "gate-front-1x.png",
            "gate-back-dark-3x.png", "gate-front-dark-3x.png",
            "gate-back-dark-2x.png", "gate-front-dark-2x.png",
            "gate-back-dark-1x.png", "gate-front-dark-1x.png",
        ):
            with self.subTest(gate_guide=name):
                self.assertTrue((current / "guides" / name).is_file())
        meta = json.loads((ASSETS / "map-v2-meta.json").read_text())
        self.assertEqual(meta["version"], 4)
        self.assertEqual(meta["overview"], SPEC["overview"])
        for key, spots in json.loads((originals / "v7-spots.json").read_text()).items():
            self.assertEqual(meta[key], spots)
        self.assertEqual(set(meta["roadSamples"]), set(meta["terrains"]))
        for tiers in meta["terrains"].values():
            self.assertEqual(set(tiers), {"1x", "2x", "3x"})
            for entry in tiers.values():
                self.assertEqual(entry["bytes"], (ASSETS / entry["file"]).stat().st_size)
        # V10 성문 주/야간 1x/2x/3x 밀도 규칙 및 설치대 0px 겹침 검증
        self.assertIn("gates", meta)
        for theme in ("day", "dark"):
            self.assertEqual(set(meta["gates"][theme]), {"1x", "2x", "3x"})
            for tier in ("1x", "2x", "3x"):
                for side in ("back", "front"):
                    g = meta["gates"][theme][tier][side]
                    with Image.open(ASSETS / g["file"]) as gim:
                        self.assertEqual(list(gim.size), g["potSize"])
                        self.assertEqual(gim.mode, "RGBA")
                        self.assertIsNotNone(gim.getbbox())
        with Image.open(current / "guides/mask-slots-2x.png") as ms, \
             Image.open(current / "guides/gate-back-2x.png") as gb, \
             Image.open(current / "guides/gate-front-2x.png") as gf:
            slot_b = ms.convert("L").tobytes()
            for label, gim in (("back", gb), ("front", gf)):
                alpha_b = gim.convert("RGBA").getchannel("A").tobytes()
                overlap = sum(1 for s, a in zip(slot_b, alpha_b) if s > 128 and a > 32)
                self.assertEqual(overlap, 0, f"V10 성문 {label}가 설치대 마스크를 {overlap}px 가립니다.")

    def test_baked_road_covers_every_playable_cell_center(self):
        background = ASSETS / "meadow-plateau.webp"
        self.assertLessEqual(background.stat().st_size, MAX_BYTES)
        with Image.open(background) as image:
            self.assertEqual((image.format, image.size), ("WEBP", (960, 576)))
            for x, y in GARDEN["pathCells"]:
                with self.subTest(cell=(x, y)):
                    r, g, b = image.getpixel(road_pixel(x, y))
                    self.assertGreater(r + g + b, 155)

    def test_two_pad_frames_share_opaque_foot_and_transparent_padding(self):
        w, h = SPEC["padSize"]
        px, py = SPEC["padPivot"]
        meta = json.loads((ASSETS / "map-v2-meta.json").read_text())
        is_v9 = meta.get("version", 2) >= 4
        biomes = ("meadow", "river", "ochre", "snow") if is_v9 else ("meadow",)
        tiers = (("", 1), ("-2x", 2), ("-3x", 3)) if is_v9 else (("", 1),)
        for biome in biomes:
            for theme in ("", "-dark"):
                for suffix, scale in tiers:
                    fname = f"{biome}-pads{theme}{suffix}.webp"
                    tw, th = w * scale, h * scale
                    tpx, tpy = px * scale, py * scale
                    with self.subTest(pad=fname), Image.open(ASSETS / fname) as image:
                        self.assertEqual((image.format, image.size, image.mode), ("WEBP", (tw * 2, th), "RGBA"))
                        idle, active = (image.crop((i * tw, 0, (i + 1) * tw, th)) for i in range(2))
                        self.assertEqual(idle.getchannel("A").tobytes(), active.getchannel("A").tobytes())
                        self.assertEqual(idle.getpixel((0, 0))[3], 0)
                        self.assertEqual(idle.getpixel((tpx, tpy))[3], 255)
                        self.assertGreater(active.getpixel((tpx, tpy))[0], idle.getpixel((tpx, tpy))[0])

    def test_v2_multilayer_biomes_vram_and_gate_split(self):
        meta = json.loads((ASSETS / "map-v2-meta.json").read_text())
        is_v9 = meta.get("version", 2) >= 4
        if is_v9:
            self.assertGreater(meta["highVramMiB"], 0.0)
        else:
            self.assertLessEqual(meta["highVramMiB"] * 1024 * 1024, VRAM_BUDGET_BYTES)

        # 2× (및 V9 3×) 고해상도 주간·야간 설치대 검증
        w2, h2 = SPEC["padSize"][0] * 2, SPEC["padSize"][1] * 2
        for fname in ("meadow-pads-2x.webp", "meadow-pads-dark-2x.webp"):
            with self.subTest(pad2x=fname), Image.open(ASSETS / fname) as pads2x:
                self.assertEqual(pads2x.size, (w2 * 2, h2))
        if is_v9:
            w3, h3 = SPEC["padSize"][0] * 3, SPEC["padSize"][1] * 3
            for fname in ("meadow-pads-3x.webp", "meadow-pads-dark-3x.webp"):
                with self.subTest(pad3x=fname), Image.open(ASSETS / fname) as pads3x:
                    self.assertEqual(pads3x.size, (w3 * 2, h3))
                    self.assertIn(fname, meta["pads"])

        # V9 / V7 / V3 마스크: 도로와 설치대 0px 불투명 겹침 검증
        v10_guides = ROOT / "asset-source/r6/map-v10/guides"
        v9_guides = ROOT / "asset-source/r6/map-v9/guides"
        v7_guides = ROOT / "asset-source/r6/map-v7/guides"
        if is_v9 and (v10_guides / "mask-road-2x.png").exists():
            guides = v10_guides
        elif is_v9 and (v9_guides / "mask-road-2x.png").exists():
            guides = v9_guides
        elif meta.get("version", 2) >= 3 and (v7_guides / "mask-road-2x.png").exists():
            guides = v7_guides
        else:
            guides = ROOT / "asset-source/r6/map-v3/guides"

        with Image.open(guides / "mask-road-2x.png") as mr, Image.open(guides / "mask-slots-2x.png") as ms:
            r_bytes = mr.convert("L").tobytes()
            s_bytes = ms.convert("L").tobytes()
            overlap = sum(1 for a, b in zip(r_bytes, s_bytes) if a > 128 and b > 128)
            self.assertEqual(overlap, 0)

        # 4대 학년 바이옴 × 주간/다크 × 1x/2x/(V9 3x) 검증
        for biome in ("meadow", "river", "ochre", "snow"):
            for theme in ("day", "dark"):
                entry = meta["terrains"][f"{biome}-{theme}"]
                exp1 = tuple(entry["1x"]["size"])
                exp2 = tuple(entry["2x"]["size"])
                self.assertIn(exp1, (NORM_SIZE, V7_NORM_SIZE))
                self.assertIn(exp2, (HIGH_SIZE, V7_HIGH_SIZE))
                with Image.open(ASSETS / entry["1x"]["file"]) as img1x:
                    self.assertEqual(img1x.size, exp1)
                with Image.open(ASSETS / entry["2x"]["file"]) as img2x:
                    self.assertEqual(img2x.size, exp2)
                if is_v9 or "3x" in entry:
                    self.assertIn("3x", entry)
                    exp3 = tuple(entry["3x"]["size"])
                    self.assertEqual(exp3, V9_3X_SIZE)
                    p3 = ASSETS / entry["3x"]["file"]
                    self.assertLessEqual(p3.stat().st_size, V9_MAX_3X_BYTES)
                    self.assertLessEqual((ASSETS / entry["2x"]["file"]).stat().st_size, V9_MAX_2X_BYTES)
                    self.assertLessEqual((ASSETS / entry["1x"]["file"]).stat().st_size, V9_MAX_1X_BYTES)
                    with Image.open(p3) as img3x:
                        self.assertEqual(img3x.size, V9_3X_SIZE)

        # 성문 앞/뒤 투명 POT 및 경계 비잘림 검증
        ov = SPEC["overview"]
        for key in ("gateBack", "gateFront"):
            g = meta[key]
            with Image.open(ASSETS / g["file"]) as gate_img:
                self.assertEqual(list(gate_img.size), g["potSize"])
                self.assertEqual(gate_img.mode, "RGBA")
                self.assertIsNotNone(gate_img.getbbox())
            self.assertGreaterEqual(g["worldX"], ov["x"])
            self.assertGreaterEqual(g["worldY"], ov["y"])
            self.assertLessEqual(
                g["worldX"] + g["displayW"] * (g["contentSize"][0] / g["potSize"][0]),
                ov["x"] + ov["width"] + 1,
            )
            self.assertLessEqual(
                g["worldY"] + g["displayH"] * (g["contentSize"][1] / g["potSize"][1]),
                ov["y"] + ov["height"] + 1,
            )

        if "fxAtlas" in meta:
            fx = meta["fxAtlas"]
            with Image.open(ASSETS / fx["file"]) as fx_img:
                self.assertEqual(fx_img.size, (256, 256))
                self.assertLessEqual((ASSETS / fx["file"]).stat().st_size, 40 * 1024)
        with Image.open(ASSETS / "wave-aura.webp") as aura_img:
            self.assertEqual(aura_img.size, (256, 256))
            self.assertLessEqual((ASSETS / "wave-aura.webp").stat().st_size, 128 * 1024)


if __name__ == "__main__":
    unittest.main()
