"""Blender 5.2 LTS에서 R6 V3 0px 분리 지형·도로/슬롯 정밀 마스크·성문 2패스·주간/야간 전용 설치대를 렌더한다."""

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[3]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "tools/r6/blender"))
from mortar_render import CAMERA_RAY

SPEC = json.loads((ROOT / "src/game/r6/mapProjection.json").read_text())
MAPS = json.loads((ROOT / "docs/contracts/maps.candidate.v0.4.json").read_text())["maps"]
PLATEAU = next(m for m in MAPS if m["id"] == "garden_u")

PALETTE = {
    "carbon": (18, 22, 27),
    "slate": (29, 36, 44),
    "line": (74, 85, 99),
    "silver": (184, 192, 200),
    "amber": (240, 174, 58),
    "teal": (54, 198, 178),
}

RIDGES = (
    (1.1, 1.9, 3.9, 2.3, 24),
    (10.7, 3.5, 4.6, 3.3, 25),
    (5.2, 7.5, 6.1, 3.4, 46),
    (6.0, 3.5, 2.4, 2.6, -30),
    (6.9, 2.04, 4.6, 0.68, 57),
    (7.7, 4.06, 4.3, 0.75, 52),
    (-5.2, 7.0, 5.1, 8.3, 41),
    (14.9, -1.4, 5.3, 3.9, 48),
    (1.0, -5.6, 7.4, 3.9, 76),
    (10.7, -4.7, 7.2, 3.7, 64),
    (5.7, 11.2, 4.4, 4.3, 31),
    (20.8, 7.4, 5.4, 5.7, 43),
)

CLUSTERS = (
    (5.45, 0.15), (14.35, 5.5), (4.25, 8.75), (0.3, 6.4), (-1.2, 2.1),
    (8.2, -3.5), (12.8, -0.55), (-1.1, 4.8), (15.3, 3.2),
)

TREE_SPOTS = (
    (-1.35, 1.95, 0.50), (-0.75, 3.10, 0.42), (-1.45, 3.85, 0.36),
    (1.65, -1.45, 0.44), (4.65, -2.05, 0.48), (6.50, -3.20, 0.44),
    (7.65, -3.75, 0.50), (9.05, -2.90, 0.42), (10.35, -2.25, 0.46),
    (12.25, -1.40, 0.48), (13.65, -0.10, 0.42), (15.40, 1.95, 0.46),
    (3.75, 10.65, 0.48), (5.05, 11.20, 0.42), (9.45, 10.45, 0.46),
    (10.85, 9.75, 0.40), (12.40, 9.10, 0.44), (1.35, 8.55, 0.42),
)

LANTERN_SPOTS = (
    (1.55, 0.38), (6.65, 2.28), (11.55, 2.28), (3.45, 4.28),
    (8.45, 6.28), (12.55, 6.32),
)

STEP = 0.25
LEVELS = (12, 22, 32, 42, 52, 62, 72, 82)
TREADS = (-1.52, -1.38, -1.22, -1.04, -0.84, -0.65, -0.46, -0.27, -0.09)
SHADOW_BAND = 2.0
WORLD = (960, 576)
HIGH_SIZE = (2090, 1308)
PPC = SPEC["pixelsPerCell"]
RIGHT = Vector((0, 0, 1)).cross(CAMERA_RAY).normalized()
LIGHT_DIR = (CAMERA_RAY * 0.27 - RIGHT * 0.74 + Vector((0, 0, 0.72))).normalized()
BACK = Vector((CAMERA_RAY.x, CAMERA_RAY.y, 0)).normalized()

BIOME_SPECS = {
    "meadow": {
        "day": {
            "land_lo": (140, 194, 118), "land_hi": (196, 228, 168),
            "lip_lo": (114, 166, 98), "lip_hi": (168, 206, 142),
            "riser": (74, 96, 86), "cliff": (54, 72, 68), "ledge": (106, 152, 92),
            "road": (238, 232, 218), "road_alt": (228, 221, 206), "curb": (204, 212, 220), "joint": (176, 178, 170),
            "line": (88, 102, 118), "carbon": (26, 32, 38), "rock": (122, 136, 146),
            "foliage_lo": (68, 142, 86), "foliage_hi": (118, 192, 114), "water": (48, 194, 182),
            "water_foam": (182, 246, 242), "survey": (132, 172, 122),
            "gate_stone": (214, 222, 228), "gate_trim": (62, 78, 92), "portal_core": (146, 248, 238),
            "lantern": (248, 196, 92), "pad_face": (222, 226, 230), "pad_rim": (168, 144, 102),
        },
        "dark": {
            "land_lo": (22, 34, 52), "land_hi": (44, 62, 88),
            "lip_lo": (46, 66, 94), "lip_hi": (72, 96, 128),
            "riser": (28, 40, 58), "cliff": (20, 28, 42), "ledge": (16, 24, 36),
            "road": (92, 108, 130), "road_alt": (84, 99, 120), "curb": (136, 154, 176), "joint": (62, 74, 92),
            "line": (68, 84, 104), "carbon": (14, 19, 28), "rock": (66, 82, 102),
            "foliage_lo": (24, 58, 72), "foliage_hi": (38, 88, 98), "water": (38, 158, 152),
            "water_foam": (124, 232, 222), "survey": (40, 56, 78),
            "gate_stone": (94, 112, 134), "gate_trim": (36, 48, 66), "portal_core": (118, 238, 228),
            "lantern": (255, 198, 88), "pad_face": (58, 72, 92), "pad_rim": (72, 166, 158),
        },
    },
    "river": {
        "day": {
            "land_lo": (136, 192, 182), "land_hi": (192, 226, 218),
            "lip_lo": (108, 166, 156), "lip_hi": (162, 206, 196),
            "riser": (64, 88, 96), "cliff": (48, 70, 78), "ledge": (102, 154, 144),
            "road": (233, 240, 242), "road_alt": (222, 231, 234), "curb": (196, 214, 218), "joint": (170, 188, 192),
            "line": (86, 108, 118), "carbon": (22, 30, 34), "rock": (112, 136, 142),
            "foliage_lo": (56, 140, 116), "foliage_hi": (102, 190, 156), "water": (40, 188, 180),
            "water_foam": (188, 248, 244), "survey": (124, 174, 164),
            "gate_stone": (204, 222, 226), "gate_trim": (52, 74, 82), "portal_core": (148, 248, 242),
            "lantern": (248, 196, 92), "pad_face": (218, 228, 230), "pad_rim": (98, 158, 152),
        },
        "dark": {
            "land_lo": (18, 36, 48), "land_hi": (38, 68, 84),
            "lip_lo": (42, 74, 90), "lip_hi": (68, 106, 124),
            "riser": (24, 44, 56), "cliff": (18, 30, 40), "ledge": (15, 26, 36),
            "road": (90, 114, 126), "road_alt": (82, 104, 116), "curb": (134, 164, 176), "joint": (58, 80, 90),
            "line": (66, 90, 102), "carbon": (14, 22, 28), "rock": (66, 90, 102),
            "foliage_lo": (22, 68, 72), "foliage_hi": (38, 102, 100), "water": (38, 162, 158),
            "water_foam": (124, 234, 228), "survey": (36, 60, 72),
            "gate_stone": (94, 116, 128), "gate_trim": (34, 52, 62), "portal_core": (124, 242, 236),
            "lantern": (255, 198, 88), "pad_face": (54, 74, 88), "pad_rim": (72, 174, 168),
        },
    },
    "ochre": {
        "day": {
            "land_lo": (204, 172, 128), "land_hi": (236, 214, 180),
            "lip_lo": (182, 146, 104), "lip_hi": (218, 188, 146),
            "riser": (122, 92, 68), "cliff": (96, 70, 52), "ledge": (168, 134, 98),
            "road": (242, 235, 222), "road_alt": (232, 222, 206), "curb": (214, 202, 184), "joint": (188, 176, 158),
            "line": (112, 94, 78), "carbon": (34, 26, 22), "rock": (148, 120, 96),
            "foliage_lo": (118, 146, 80), "foliage_hi": (162, 186, 106), "water": (54, 178, 168),
            "water_foam": (186, 238, 232), "survey": (186, 156, 120),
            "gate_stone": (222, 212, 198), "gate_trim": (86, 70, 58), "portal_core": (250, 212, 126),
            "lantern": (252, 192, 86), "pad_face": (228, 220, 208), "pad_rim": (184, 138, 82),
        },
        "dark": {
            "land_lo": (38, 30, 36), "land_hi": (68, 54, 60),
            "lip_lo": (72, 58, 62), "lip_hi": (106, 86, 88),
            "riser": (48, 38, 40), "cliff": (34, 26, 30), "ledge": (28, 22, 26),
            "road": (114, 104, 102), "road_alt": (104, 94, 92), "curb": (158, 146, 140), "joint": (78, 68, 66),
            "line": (90, 78, 76), "carbon": (20, 16, 20), "rock": (92, 76, 72),
            "foliage_lo": (48, 68, 54), "foliage_hi": (76, 100, 74), "water": (44, 150, 142),
            "water_foam": (126, 220, 210), "survey": (60, 48, 48),
            "gate_stone": (114, 104, 102), "gate_trim": (52, 42, 42), "portal_core": (246, 192, 92),
            "lantern": (255, 196, 88), "pad_face": (76, 66, 70), "pad_rim": (212, 154, 72),
        },
    },
    "snow": {
        "day": {
            "land_lo": (184, 204, 226), "land_hi": (230, 240, 250),
            "lip_lo": (156, 184, 212), "lip_hi": (208, 226, 242),
            "riser": (78, 96, 118), "cliff": (60, 76, 96), "ledge": (146, 174, 202),
            "road": (238, 243, 248), "road_alt": (228, 234, 242), "curb": (200, 214, 228), "joint": (176, 190, 208),
            "line": (90, 108, 128), "carbon": (22, 28, 36), "rock": (124, 142, 162),
            "foliage_lo": (68, 126, 136), "foliage_hi": (118, 176, 186), "water": (68, 198, 212),
            "water_foam": (208, 248, 255), "survey": (162, 186, 212),
            "gate_stone": (214, 226, 238), "gate_trim": (64, 80, 98), "portal_core": (162, 242, 255),
            "lantern": (252, 200, 96), "pad_face": (224, 232, 240), "pad_rim": (124, 164, 196),
        },
        "dark": {
            "land_lo": (22, 32, 48), "land_hi": (48, 66, 92),
            "lip_lo": (54, 74, 102), "lip_hi": (86, 112, 144),
            "riser": (30, 42, 60), "cliff": (22, 30, 44), "ledge": (18, 24, 38),
            "road": (102, 118, 140), "road_alt": (92, 108, 130), "curb": (150, 168, 192), "joint": (68, 84, 104),
            "line": (76, 94, 116), "carbon": (16, 20, 30), "rock": (78, 96, 120),
            "foliage_lo": (30, 66, 88), "foliage_hi": (50, 102, 128), "water": (52, 168, 188),
            "water_foam": (148, 238, 250), "survey": (44, 58, 78),
            "gate_stone": (104, 122, 144), "gate_trim": (40, 52, 70), "portal_core": (138, 236, 252),
            "lantern": (255, 202, 92), "pad_face": (58, 72, 94), "pad_rim": (110, 196, 224),
        },
    },
}


def lerp_rgb(a, b, t):
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def linear(value):
    s = value / 255.0
    return s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4


def xyz(x, y, z):
    return (x, -y, z)


def build_palette(biome, theme):
    spec = BIOME_SPECS[biome][theme]
    colors = {
        "carbon": spec["carbon"],
        "slate": PALETTE["slate"],
        "line": spec["line"],
        "silver": PALETTE["silver"],
        "amber": PALETTE["amber"],
        "teal": PALETTE["teal"],
        "cliff": spec["cliff"],
        "curb": spec["curb"],
        "road": spec["road"],
        "road_alt": spec["road_alt"],
        "joint": spec["joint"],
        "pad": spec["pad_face"],
        "pad_rim": spec["pad_rim"],
        "active_pad": lerp_rgb(PALETTE["amber"], (255, 255, 255), 0.80) if theme == "day" else lerp_rgb(PALETTE["teal"], (255, 255, 255), 0.72),
        "rock": spec["rock"],
        "survey": spec["survey"],
        "riser": spec["riser"],
        "ledge_shadow": spec["ledge"],
        "water": spec["water"],
        "water_foam": spec["water_foam"],
        "gate_stone": spec["gate_stone"],
        "gate_trim": spec["gate_trim"],
        "portal_core": spec["portal_core"],
        "foliage_lo": spec["foliage_lo"],
        "foliage_hi": spec["foliage_hi"],
        "lantern": spec["lantern"],
    }
    n = max(1, len(TREADS) - 1)
    for level in range(len(TREADS)):
        t = level / n
        colors[f"land{level}"] = lerp_rgb(spec["land_lo"], spec["land_hi"], t)
        colors[f"lip{level}"] = lerp_rgb(spec["lip_lo"], spec["lip_hi"], t)
    return colors


def shade_rgb(rgb, band):
    return (*[linear(min(255, round(v * band))) for v in rgb], 1.0)


def make_materials(colors):
    materials = {}
    bands = (0.80, 0.91, 1.00, 1.09)
    amber_bands = (0.70, 0.84, 0.96, 1.06)
    soft_bands = (0.88, 0.95, 1.00, 1.06)

    for name, rgb in colors.items():
        mat = bpy.data.materials.new(f"R6V3 · {name}")
        mat.diffuse_color = shade_rgb(rgb, 1.0)
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        nodes.clear()

        if name in ("portal_core", "teal", "amber", "active_pad", "lantern"):
            emit = nodes.new("ShaderNodeEmission")
            boost = 1.24 if name == "portal_core" else 1.18 if name == "active_pad" else 1.12
            emit.inputs["Color"].default_value = shade_rgb(rgb, boost)
            emit.inputs["Strength"].default_value = 1.15 if name in ("portal_core", "active_pad") else 1.05
            links.new(emit.outputs["Emission"], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
            materials[name] = mat
            continue

        dot = nodes.new("ShaderNodeVectorMath")
        dot.operation = "DOT_PRODUCT"
        dot.inputs[1].default_value = LIGHT_DIR
        links.new(nodes.new("ShaderNodeNewGeometry").outputs["Normal"], dot.inputs[0])

        ao = nodes.new("ShaderNodeAmbientOcclusion")
        ao.inputs["Distance"].default_value = 0.42
        ao_map = nodes.new("ShaderNodeMath")
        ao_map.operation = "MULTIPLY_ADD"
        ao_map.inputs[1].default_value = 0.65
        ao_map.inputs[2].default_value = -0.65
        links.new(ao.outputs["AO"], ao_map.inputs[0])

        tex_coord = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 24.0 if (name.startswith("land") or name.startswith("road")) else 36.0
        noise.inputs["Detail"].default_value = 4.5
        noise.inputs["Roughness"].default_value = 0.58
        links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

        noise_bias = nodes.new("ShaderNodeMath")
        noise_bias.operation = "MULTIPLY_ADD"
        noise_bias.inputs[1].default_value = 0.10
        noise_bias.inputs[2].default_value = -0.05
        links.new(noise.outputs["Fac"], noise_bias.inputs[0])

        light_sum = nodes.new("ShaderNodeMath")
        light_sum.operation = "ADD"
        links.new(dot.outputs["Value"], light_sum.inputs[0])
        links.new(ao_map.outputs[0], light_sum.inputs[1])

        light_textured = nodes.new("ShaderNodeMath")
        light_textured.operation = "ADD"
        links.new(light_sum.outputs[0], light_textured.inputs[0])
        links.new(noise_bias.outputs[0], light_textured.inputs[1])

        ramp_node = nodes.new("ShaderNodeValToRGB")
        ramp = ramp_node.color_ramp
        ramp.interpolation = "B_SPLINE"
        use_bands = amber_bands if name == "amber" else soft_bands if (name.startswith("land") or name.startswith("road")) else bands
        ramp.elements.remove(ramp.elements[1])
        ramp.elements[0].color = shade_rgb(rgb, use_bands[0])
        for thr, b in zip((0.15, 0.50, 0.80), use_bands[1:]):
            ramp.elements.new(thr).color = shade_rgb(rgb, b)
        links.new(light_textured.outputs[0], ramp_node.inputs["Fac"])

        emit = nodes.new("ShaderNodeEmission")
        links.new(ramp_node.outputs["Color"], emit.inputs["Color"])
        links.new(emit.outputs["Emission"], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
        materials[name] = mat
    return materials


def update_materials(materials, colors):
    bands = (0.80, 0.91, 1.00, 1.09)
    amber_bands = (0.70, 0.84, 0.96, 1.06)
    soft_bands = (0.88, 0.95, 1.00, 1.06)
    for name, rgb in colors.items():
        mat = materials[name]
        mat.diffuse_color = shade_rgb(rgb, 1.0)
        nodes = mat.node_tree.nodes
        if name in ("portal_core", "teal", "amber", "active_pad", "lantern"):
            for n in nodes:
                if n.type == "EMISSION":
                    boost = 1.24 if name == "portal_core" else 1.18 if name == "active_pad" else 1.12
                    n.inputs["Color"].default_value = shade_rgb(rgb, boost)
            continue
        use_bands = amber_bands if name == "amber" else soft_bands if (name.startswith("land") or name.startswith("road")) else bands
        for n in nodes:
            if n.type == "VALTORGB":
                for elem, b in zip(n.color_ramp.elements, use_bands):
                    elem.color = shade_rgb(rgb, b)


def setup_scene(res_x, res_y, logical_w, logical_h, target, pivot, frame_center=None, transparent=False, freestyle=False, line_scale=1.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = 16
    sc.render.film_transparent = transparent
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    sc.render.resolution_x = res_x
    sc.render.resolution_y = res_y
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    if freestyle:
        sc.render.use_freestyle = True
        vl = sc.view_layers[0]
        vl.freestyle_settings.crease_angle = math.radians(65)
        ls = vl.freestyle_settings.linesets[0] if vl.freestyle_settings.linesets else vl.freestyle_settings.linesets.new("R6V3 윤곽")
        ls.select_silhouette = True
        ls.select_crease = True
        ls.select_border = False
        ls.linestyle = bpy.data.linestyles.new("R6V3 카본")
        ls.linestyle.color = (0.015, 0.020, 0.028)
        ls.linestyle.thickness = 0.55 * line_scale

    cam_data = bpy.data.cameras.new("R6V3 카메라")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = max(logical_w, logical_h) / PPC
    cam = bpy.data.objects.new("R6V3 카메라", cam_data)
    sc.collection.objects.link(cam)
    cam.rotation_euler = (-CAMERA_RAY).to_track_quat("-Z", "Y").to_euler()
    axes = cam.rotation_euler.to_matrix()
    vc_x, vc_y = frame_center if frame_center else (logical_w / 2.0, logical_h / 2.0)
    cam.location = Vector(target) + CAMERA_RAY * 36.0
    cam.location -= axes @ Vector(((pivot[0] - vc_x) / PPC, (vc_y - pivot[1]) / PPC, 0.0))
    sc.camera = cam
    return sc


class Mesh:
    def __init__(self, materials):
        self.materials = materials
        self.vertices, self.faces, self.colors = [], [], []

    def face(self, coords, material):
        if len(coords) < 3 or not material:
            return
        self.faces.append(tuple(range(len(self.vertices), len(self.vertices) + len(coords))))
        self.vertices.extend(coords)
        self.colors.append(material)

    def finish(self, name, collection=None):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        target_col = collection or bpy.context.scene.collection
        target_col.objects.link(obj)
        indices = {}
        for poly, color in zip(mesh.polygons, self.colors):
            if color not in indices:
                indices[color] = len(indices)
                mesh.materials.append(self.materials[color])
            poly.material_index = indices[color]
        return obj


def clip(poly, level, above):
    points = []
    for a, b in zip(poly, (*poly[1:], poly[0])):
        inside = (a[2] >= level) == above
        if inside:
            points.append(a)
        if inside != ((b[2] >= level) == above):
            t = (level - a[2]) / (b[2] - a[2])
            points.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, level))
    return points


def height(x, y):
    ridge = sum(a * math.exp(-((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2) for cx, cy, rx, ry, a in RIDGES)
    return 20 + ridge + 3.8 * math.sin(1.1 * x - 0.66 * y) + 2.5 * math.cos(0.79 * y + 0.38 * x)


def build_terrain(materials):
    mesh = Mesh(materials)
    samples = {(i, j): (i * STEP, j * STEP, height(i * STEP, j * STEP)) for i in range(-44, 105) for j in range(-56, 93)}
    bounds = (-1e9, *LEVELS, 1e9)
    for i in range(-44, 104):
        for j in range(-56, 92):
            a, b, c, d = (samples[k] for k in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)))
            for tri in ((a, b, c), (a, c, d)):
                lower = min(p[2] for p in tri)
                upper = max(p[2] for p in tri)
                for level, (lo, hi) in enumerate(zip(bounds, bounds[1:])):
                    if upper < lo or lower >= hi:
                        continue
                    section = clip(clip(tri, lo, True), hi, False)
                    if len(section) < 3:
                        continue
                    mesh.face([xyz(x, y, TREADS[level]) for x, y, _ in section], f"land{level}")
                    if level < len(LEVELS) and upper >= hi - SHADOW_BAND:
                        shadow = clip(section, hi - SHADOW_BAND, True)
                        mesh.face([xyz(x, y, TREADS[level] + 0.002) for x, y, _ in shadow], "ledge_shadow")
                    if level == 0:
                        continue
                    for p, q in zip(section, (*section[1:], section[0])):
                        if p[2] != lo or q[2] != lo:
                            continue
                        x, y = p[:2]
                        u, v = q[:2]
                        z = TREADS[level]
                        mesh.face([xyz(u, v, z), xyz(x, y, z), xyz(x, y, z - 0.045), xyz(u, v, z - 0.045)], f"lip{level}")
                        mesh.face([xyz(u, v, z - 0.045), xyz(x, y, z - 0.045), xyz(x, y, TREADS[level - 1]), xyz(u, v, TREADS[level - 1])], "riser")
    return mesh.finish("V3 고원 지형")


def route():
    cells = PLATEAU["pathCells"]
    points = [Vector((x + 0.5, y + 0.5)) for x, y in cells]
    ends = [points[0] - (points[1] - points[0]) * 0.85, points[-1] + (points[-1] - points[-2]) * 0.55]
    nodes = [ends[0]]
    for a, b, c in zip(points, points[1:], points[2:]):
        if b - a == c - b:
            continue
        start, end = b - (b - a) * 0.45, b + (c - b) * 0.45
        for i in range(9):
            t = i / 8.0
            nodes.append((1 - t) ** 2 * start + 2 * t * (1 - t) * b + t ** 2 * end)
    return [*nodes, ends[1]]


def road_edges(nodes, offset):
    widths = []
    for i, point in enumerate(nodes):
        prev = nodes[max(0, i - 1)]
        nxt = nodes[min(len(nodes) - 1, i + 1)]
        tangent = (nxt - prev).normalized()
        normal = Vector((-tangent.y, tangent.x))
        widths.append(point + offset * normal)
    for _pass in range(4):
        changed = False
        for i in range(1, len(widths) - 1):
            center_dir = nodes[i + 1] - nodes[i - 1]
            if center_dir.length < 1e-6:
                continue
            d1 = (widths[i] - widths[i - 1]).dot(center_dir)
            d2 = (widths[i + 1] - widths[i]).dot(center_dir)
            if d1 < 0 or d2 < 0:
                widths[i] = (widths[i - 1] + widths[i + 1]) * 0.5
                changed = True
        if not changed:
            break
    out = list(widths)
    for i in range(1, len(out) - 1):
        seg = nodes[i + 1] - nodes[i - 1]
        if seg.length < 1e-6:
            continue
        seg_n = seg.normalized()
        if (out[i] - out[i - 1]).dot(seg_n) < 0:
            out[i] = out[i - 1] + seg_n * 0.002
    return out


def ribbon(mesh, nodes, rings):
    edges = [road_edges(nodes, offset) for offset, _, _ in rings]
    for j, (a, b) in enumerate(zip(edges, edges[1:])):
        _, z0, _ = rings[j]
        _, z1, ink = rings[j + 1]
        for p, q, r, s in zip(a, a[1:], b[1:], b):
            mesh.face([xyz(*q, z0), xyz(*p, z0), xyz(*s, z1), xyz(*r, z1)], ink)


def ring(mesh, points, layers, cap):
    for (z0, s0, _), (z1, s1, ink) in zip(layers, layers[1:]):
        for p, q in zip(points, (*points[1:], points[0])):
            mesh.face([(*[v * s0 for v in p], z0), (*[v * s0 for v in q], z0), (*[v * s1 for v in q], z1), (*[v * s1 for v in p], z1)], ink)
    z, s, _ = layers[-1]
    mesh.face([(*[v * s for v in p], z) for p in points], cap)


def bevel_box(mesh, x, y, w, h, bottom, top, cap, side="line", top_rim="cliff", cut=0.09):
    a, b = w / 2, h / 2
    k = min(a * 0.65, b * 0.65, cut)
    outline = [(-a + k, -b), (a - k, -b), (a, -b + k), (a, b - k), (a - k, b), (-a + k, b), (-a, b - k), (-a, -b + k)]
    layers = [(bottom, 1.0, ""), (top - min(0.045, (top - bottom) / 3), 1.0, side), (top, 0.90, top_rim)]
    first = len(mesh.vertices)
    ring(mesh, outline, layers, cap)
    mesh.vertices[first:] = [(px + x, py - y, pz) for px, py, pz in mesh.vertices[first:]]


def build_road_and_entry(materials):
    mesh = Mesh(materials)
    nodes = route()
    # V3 0px 침범 방지 슬림 도로: 평탄 상판 ±0.295, 연석 ±0.340, 자연 석조 옹벽(-0.15)
    cross_section = [
        (-0.360, -0.15, ""),
        (-0.360, -0.09, "carbon"),
        (-0.345, -0.05, "cliff"),
        (-0.335, -0.03, "line"),
        (-0.325, 0.020, "curb"),
        (-0.300, 0.020, "line"),
        (-0.295, 0.0, "curb"),
        (0.295, 0.0, "road"),
        (0.300, 0.020, "curb"),
        (0.325, 0.020, "line"),
        (0.335, -0.03, "curb"),
        (0.345, -0.05, "line"),
        (0.360, -0.09, "cliff"),
        (0.360, -0.15, "carbon"),
    ]
    ribbon(mesh, nodes, cross_section)

    # 교차 블록 음영 + 석판 타일 줄눈 (연석 내측 0.28 폭, 격자 0.5칸 분할)
    for idx, (a, b, c) in enumerate(zip(PLATEAU["pathCells"], PLATEAU["pathCells"][1:], PLATEAU["pathCells"][2:])):
        if (b[0] - a[0], b[1] - a[1]) != (c[0] - b[0], c[1] - b[1]):
            continue
        dx, dy = c[0] - b[0], c[1] - b[1]
        across = Vector((-dy, dx))
        # 석판 미세 명도 차이 블록
        if idx % 2 == 0:
            p0 = Vector((b[0] + 0.5, b[1] + 0.5)) - Vector((dx, dy)) * 0.22
            p1 = Vector((b[0] + 0.5, b[1] + 0.5)) + Vector((dx, dy)) * 0.22
            ribbon(mesh, [p0, p1], [(-0.275, 0.002, ""), (0.275, 0.002, "road_alt")])
        for step_off in (0.30, 0.80):
            px, py = b[0] + step_off * dx + 0.5, b[1] + step_off * dy + 0.5
            p = Vector((px, py)) - across * 0.27
            q = Vector((px, py)) + across * 0.27
            ribbon(mesh, [p, q], [(-0.007, 0.003, ""), (0.007, 0.003, "joint")])

    # 입구 (0.04, 1.50): 슬림 도로폭(±0.36)에 맞춘 앰버 룬 아치 + 바닥 3연속 화살표
    ex, ey = 0.04, 1.50
    for sign in (-1, 1):
        side = ey + 0.36 * sign
        bevel_box(mesh, ex, side, 0.34, 0.16, -0.15, 0.065, "gate_trim", "cliff")
        bevel_box(mesh, ex, side, 0.20, 0.14, 0.065, 0.40, "gate_stone", "line")
        bevel_box(mesh, ex + 0.04, side, 0.09, 0.08, 0.28, 0.415, "amber", "joint")
    bevel_box(mesh, ex, ey, 0.15, 0.90, 0.35, 0.47, "gate_stone", "gate_trim")
    for i in range(3):
        p = ex + 0.20 + i * 0.19
        pts = [(p, ey - 0.105), (p + 0.12, ey), (p, ey + 0.105), (p + 0.07, ey + 0.105), (p + 0.19, ey), (p + 0.07, ey - 0.105)]
        mesh.face([xyz(u, v, 0.006) for u, v in pts], "amber")
    return mesh.finish("도로 및 입구 아치")


def build_diorama_props(mesh):
    # 바위 군락 (슬롯 안전 구역 밖)
    for i, (x, y) in enumerate(CLUSTERS):
        for j, (dx, dy, size) in enumerate(((-0.18, -0.12, 0.22), (0.05, -0.02, 0.31), (0.20, 0.14, 0.16), (-0.12, 0.19, 0.13))):
            px, py = x + dx, y + dy
            points = [(math.cos(j * 0.96 + k * math.tau / 6) * size * 0.68, math.sin(j * 0.96 + k * math.tau / 6) * size * 0.52) for k in range(6)]
            z = TREADS[sum(height(px, py) >= level for level in LEVELS)]
            first = len(mesh.vertices)
            ring(mesh, points, [(z - 0.06, 1.18, ""), (z + size * 0.26, 0.98, "cliff"), (z + size * (0.58 + 0.08 * (i % 2)), 0.65, "land5")], "rock")
            mesh.vertices[first:] = [(a + px, b - py, c) for a, b, c in mesh.vertices[first:]]

    # 풍부한 층상 소나무/수목 군락 (18그루)
    for px, py, r in TREE_SPOTS:
        z = TREADS[sum(height(px, py) >= level for level in LEVELS)]
        bevel_box(mesh, px, py, r * 0.24, r * 0.24, z - 0.04, z + 0.20, "cliff", "carbon", cut=0.02)
        for tier, (dz, scale_k, ink) in enumerate(((0.16, 1.0, "foliage_lo"), (0.33, 0.78, "foliage_hi"), (0.48, 0.52, "foliage_hi"))):
            pts = [(math.cos(k * math.tau / 7 + tier * 0.4) * r * scale_k, math.sin(k * math.tau / 7 + tier * 0.4) * r * scale_k) for k in range(7)]
            first = len(mesh.vertices)
            ring(mesh, pts, [(z + dz, 1.0, ""), (z + dz + 0.13, 0.68, ink)], ink)
            mesh.vertices[first:] = [(a + px, b - py, c) for a, b, c in mesh.vertices[first:]]

    # 도로변 석조 랜턴 (야간 발광 포인트 + 주간 장식)
    for lx, ly in LANTERN_SPOTS:
        lz = TREADS[sum(height(lx, ly) >= level for level in LEVELS)]
        bevel_box(mesh, lx, ly, 0.16, 0.16, lz - 0.02, lz + 0.08, "cliff", "carbon", cut=0.02)
        bevel_box(mesh, lx, ly, 0.09, 0.09, lz + 0.08, lz + 0.28, "gate_trim", "line", cut=0.015)
        bevel_box(mesh, lx, ly, 0.12, 0.12, lz + 0.28, lz + 0.38, "lantern", "amber", cut=0.02)
        bevel_box(mesh, lx, ly, 0.16, 0.16, lz + 0.38, lz + 0.43, "gate_trim", "carbon", cut=0.03)

    # 좌하단 터쿼이즈 폭포·수로·아치교
    stream_nodes = [Vector((4.60, 9.75)), Vector((5.60, 10.15)), Vector((6.55, 10.45)), Vector((7.55, 10.72))]
    ribbon(mesh, stream_nodes, [(-0.44, -0.58, ""), (-0.40, -0.42, "cliff"), (-0.33, -0.40, "water"), (0.33, -0.40, "water"), (0.40, -0.42, "cliff"), (0.44, -0.58, "carbon")])
    ribbon(mesh, stream_nodes[1:3], [(-0.17, -0.39, ""), (0.17, -0.39, "water_foam")])
    for wx, wy in ((4.55, 9.72), (7.62, 10.75)):
        bevel_box(mesh, wx, wy, 0.40, 0.82, -0.62, -0.34, "rock", "cliff", cut=0.14)
        bevel_box(mesh, wx + 0.08, wy, 0.18, 0.50, -0.44, -0.32, "water_foam", "water", cut=0.06)
    bx, by = 6.32, 10.42
    bevel_box(mesh, bx, by - 0.42, 0.42, 0.17, -0.56, -0.24, "curb", "cliff")
    bevel_box(mesh, bx, by + 0.42, 0.42, 0.17, -0.56, -0.24, "curb", "cliff")
    bevel_box(mesh, bx, by, 0.38, 0.92, -0.26, -0.17, "road", "curb")

    # 좌하단 '가' 한글 모놀리스
    mx, my = 8.05, 10.35
    mz = TREADS[sum(height(mx, my) >= level for level in LEVELS)]
    bevel_box(mesh, mx, my, 0.68, 0.54, mz - 0.08, mz + 0.11, "gate_trim", "cliff")
    bevel_box(mesh, mx, my, 0.48, 0.36, mz + 0.11, mz + 0.66, "slate", "line")
    bevel_box(mesh, mx, my, 0.36, 0.26, mz + 0.66, mz + 0.74, "carbon", "gate_stone")
    gx, gy, gz = mx, my, mz + 0.755
    mesh.face([xyz(gx - 0.10, gy - 0.075, gz), xyz(gx + 0.02, gy - 0.075, gz), xyz(gx + 0.02, gy - 0.038, gz), xyz(gx - 0.10, gy - 0.038, gz)], "portal_core")
    mesh.face([xyz(gx - 0.02, gy - 0.075, gz), xyz(gx + 0.02, gy - 0.075, gz), xyz(gx + 0.02, gy + 0.075, gz), xyz(gx - 0.02, gy + 0.075, gz)], "portal_core")
    mesh.face([xyz(gx + 0.05, gy - 0.085, gz), xyz(gx + 0.09, gy - 0.085, gz), xyz(gx + 0.09, gy + 0.085, gz), xyz(gx + 0.05, gy + 0.085, gz)], "portal_core")
    mesh.face([xyz(gx + 0.09, gy - 0.02, gz), xyz(gx + 0.135, gy - 0.02, gz), xyz(gx + 0.135, gy + 0.02, gz), xyz(gx + 0.09, gy + 0.02, gz)], "portal_core")

    # 20개 설치대 지면 밀착 석조 소켓(화면 상하 평행 flat-top 육각형, 돌출 기둥 없음)
    radius = SPEC["padRadius"]
    hex_pts = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
    for slot in PLATEAU["slots"]:
        sx, sy = slot["x"] + 0.5, slot["y"] + 0.5
        sz = TREADS[sum(height(sx, sy) >= level for level in LEVELS)]
        z_top = max(sz + 0.014, -0.11)
        first = len(mesh.vertices)
        ring(mesh, hex_pts, [
            (sz - 0.03, radius * 1.03, ""),
            (sz - 0.03, radius * 1.01, "rock"),
            (z_top - 0.025, radius * 0.99, "cliff"),
            (z_top, radius * 0.95, "line"),
        ], "survey")
        mesh.vertices[first:] = [(vx + sx, vy - sy, vz) for vx, vy, vz in mesh.vertices[first:]]


def build_gate_layers(materials):
    # 우측 성문 (14.62, 7.50) — overview(133,41,734,459) 비잘림 + s20(14,8) 분리
    gx, gy = 14.62, 7.50
    col_back = bpy.data.collections.new("gate_back")
    col_front = bpy.data.collections.new("gate_front")
    bpy.context.scene.collection.children.link(col_back)
    bpy.context.scene.collection.children.link(col_front)

    back = Mesh(materials)
    for i in range(3):
        p = gx - 0.68 + i * 0.18
        pts = [(p, gy - 0.10), (p + 0.11, gy), (p, gy + 0.10), (p + 0.065, gy + 0.10), (p + 0.18, gy), (p + 0.065, gy - 0.10)]
        back.face([xyz(u, v, 0.007) for u, v in pts], "teal")
    for x, y, w, h, z in ((14.62, 6.78, 0.72, 0.46, 0.30), (15.02, 6.80, 0.44, 0.36, 0.48)):
        bevel_box(back, x, y, w, h, -0.58, 0.03, "gate_trim", "cliff")
        bevel_box(back, x, y, w * 0.86, h * 0.82, 0.03, z, "gate_stone", "gate_trim")
        bevel_box(back, x - 0.07, y, 0.06, h * 0.52, z, z + 0.02, "teal", "gate_trim")
    side_back = gy - 0.42
    bevel_box(back, gx, side_back, 0.44, 0.20, -0.52, 0.07, "gate_trim", "cliff")
    bevel_box(back, gx, side_back, 0.25, 0.18, 0.07, 0.60, "gate_stone", "gate_trim")
    bevel_box(back, gx + 0.05, side_back, 0.13, 0.12, 0.40, 0.62, "teal", "portal_core")
    back.face([xyz(gx + 0.04, gy - 0.32, 0.04), xyz(gx + 0.04, gy + 0.32, 0.04), xyz(gx + 0.04, gy + 0.32, 0.50), xyz(gx + 0.04, gy - 0.32, 0.50)], "portal_core")
    back_obj = back.finish("성문 · 뒤 기둥 및 에너지 포털", col_back)

    front = Mesh(materials)
    side_front = gy + 0.42
    bevel_box(front, gx, side_front, 0.44, 0.20, -0.44, 0.07, "gate_trim", "cliff")
    bevel_box(front, gx, side_front, 0.25, 0.18, 0.07, 0.60, "gate_stone", "gate_trim")
    bevel_box(front, gx + 0.05, side_front, 0.13, 0.12, 0.40, 0.62, "teal", "portal_core")
    bevel_box(front, gx, gy, 0.20, 1.02, 0.50, 0.65, "gate_stone", "gate_trim")
    bevel_box(front, gx - 0.02, gy, 0.11, 0.36, 0.65, 0.71, "portal_core", "teal")
    front_obj = front.finish("성문 · 앞 기둥 및 상인방", col_front)
    return back_obj, front_obj


def pad_mesh(materials, selected):
    mesh = Mesh(materials)
    # 0° 정렬: 상·하변이 화면 수평(flat-top/bottom)으로 도로와 평행하게 마주 봐 침범 0px
    points = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
    radius = SPEC["padRadius"]
    layers = [
        (-0.070, radius * 1.01, ""),
        (-0.046, radius * 1.01, "carbon"),
        (-0.020, radius * 0.98, "active_pad" if selected else "pad_rim"),
        (-0.004, radius * 0.84, "amber" if selected else "curb"),
        (0.0, radius * 0.76, "pad_rim" if selected else "line"),
    ]
    ring(mesh, points, layers, "active_pad" if selected else "pad")
    for direction in (RIGHT, BACK):
        across = Vector((-direction.y, direction.x, 0))
        mesh.face([tuple(direction * u + across * v + Vector((0, 0, 0.002))) for u, v in ((-0.068, -0.011), (0.068, -0.011), (0.068, 0.011), (-0.068, 0.011))], "amber" if selected else "line")
    return mesh.finish("설치대 · 선택" if selected else "설치대")


def build_slot_masks(materials):
    mesh = Mesh(materials)
    points = [tuple((RIGHT * math.cos(a) - BACK * math.sin(a))[:2]) for i in range(6) for a in (i * math.tau / 6,)]
    radius = SPEC["padRadius"] * 1.02
    for slot in PLATEAU["slots"]:
        sx, sy = slot["x"] + 0.5, slot["y"] + 0.5
        first = len(mesh.vertices)
        ring(mesh, points, [(-0.02, radius, ""), (0.01, radius, "mask_white")], "mask_white")
        mesh.vertices[first:] = [(vx + sx, vy - sy, vz) for vx, vy, vz in mesh.vertices[first:]]
    return mesh.finish("슬롯 마스크")


def make_flat_white_material():
    mat = bpy.data.materials.new("R6V3 · mask_white")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    emit = nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    nodes.new("ShaderNodeOutputMaterial")
    mat.node_tree.links.new(emit.outputs["Emission"], nodes["Material Output"].inputs["Surface"])
    return mat


def render(out):
    assert (CAMERA_RAY - Vector(SPEC["cameraRay"]).normalized()).length < 1e-6
    ov = SPEC["overview"]
    ov_center = (ov["x"] + ov["width"] / 2.0, ov["y"] + ov["height"] / 2.0)

    # 1) 2090×1308 3D 가이드 + 도로 레이어 + 마스크 패스 (freestyle=False로 CAD 등고선 제거)
    sc = setup_scene(*HIGH_SIZE, ov["width"], ov["height"], (7.5, -4.5, 0), SPEC["center"], frame_center=ov_center, transparent=False, freestyle=False)
    base_colors = build_palette("meadow", "day")
    materials = make_materials(base_colors)
    materials["mask_white"] = make_flat_white_material()

    terrain_obj = build_terrain(materials)
    road_obj = build_road_and_entry(materials)
    static_mesh = Mesh(materials)
    build_diorama_props(static_mesh)
    static_obj = static_mesh.finish("디오라마 소품")
    back_obj, front_obj = build_gate_layers(materials)

    # 지형 3D 가이드(주간 4바이옴 + 초원 다크) — 성문 숨김
    back_obj.hide_render = True
    front_obj.hide_render = True
    for biome, theme in (("meadow", "day"), ("meadow", "dark"), ("river", "day"), ("ochre", "day"), ("snow", "day")):
        update_materials(materials, build_palette(biome, theme))
        sc.render.filepath = str(out / f"guide-{biome}-{theme}-2x.png")
        bpy.ops.render.render(write_still=True)

    # 도로 단독 투명 RGBA (오버페인트 위 정밀 도로 락 합성용)
    update_materials(materials, build_palette("meadow", "day"))
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    terrain_obj.hide_render = True
    static_obj.hide_render = True
    road_obj.hide_render = False
    sc.render.filepath = str(out / "road-clean-2x.png")
    bpy.ops.render.render(write_still=True)

    # 성문 앞/뒤 투명 RGBA 패스
    road_obj.hide_render = True
    back_obj.hide_render = False
    front_obj.hide_render = True
    sc.render.filepath = str(out / "gate-back-2x.png")
    bpy.ops.render.render(write_still=True)

    back_obj.hide_render = True
    front_obj.hide_render = False
    sc.render.filepath = str(out / "gate-front-2x.png")
    bpy.ops.render.render(write_still=True)

    # 도로 마스크 & 슬롯 마스크 (완전 흑/백)
    front_obj.hide_render = True
    road_obj.hide_render = False
    for poly in road_obj.data.polygons:
        pass
    # 투명 알파에서 마스크 추출 가능하도록 동일 투명 렌더 + 20개 슬롯 마스크 단독 렌더
    slot_mask_obj = build_slot_masks(materials)
    road_obj.hide_render = True
    slot_mask_obj.hide_render = False
    sc.render.filepath = str(out / "slots-clean-2x.png")
    bpy.ops.render.render(write_still=True)

    # 2) 홈/테스트 fallback 960×576 (성문 포함)
    sc_full = setup_scene(*WORLD, *WORLD, (7.5, -4.5, 0), SPEC["center"], transparent=False, freestyle=False)
    full_mats = make_materials(build_palette("meadow", "day"))
    build_terrain(full_mats)
    build_road_and_entry(full_mats)
    full_static = Mesh(full_mats)
    build_diorama_props(full_static)
    full_static.finish("전체 · 소품")
    build_gate_layers(full_mats)
    sc_full.render.filepath = str(out / "meadow-plateau.png")
    bpy.ops.render.render(write_still=True)

    # 3) 주간/야간 전용 설치대 1× (64×48) & 2× (128×96) 투명 RGBA
    for theme in ("day", "dark"):
        pad_colors = build_palette("meadow", theme)
        for suffix, mult in (("", 1), ("-2x", 2)):
            w, h = SPEC["padSize"][0] * mult, SPEC["padSize"][1] * mult
            for selected in (False, True):
                frame = setup_scene(w, h, SPEC["padSize"][0], SPEC["padSize"][1], (0, 0, 0), SPEC["padPivot"], transparent=True, freestyle=False)
                pad_mesh(make_materials(pad_colors), selected)
                name = f"pad-{theme}" + ("-selected" if selected else "") + suffix + ".png"
                frame.render.filepath = str(out / name)
                bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    args.out.mkdir(parents=True, exist_ok=True)
    render(args.out.resolve())
