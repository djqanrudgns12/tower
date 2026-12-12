"""곡사 포대 키트를 조립해 몸체·포두·발사 동작을 고정 카메라에서 렌더한다."""

import json
import math
import time

import bpy
from mathutils import Matrix, Vector

from mortar_kit import Part, SLOTS, YAW_HEIGHTS, build_kit


TILE = 576
VIEW = 7.04
CENTER_HEIGHT = 1.67
MORTAR_CENTER = 1.94
CAMERA_RAY = Vector((6.1, -8.2, 6.05)).normalized()
DIRECTIONS = 16
REVIEW_DIRECTION = 8
DIR_ANGLE = math.tau / DIRECTIONS
IDLE_PITCHES = (31, 43, 11, 8)
FIRE_PITCH = (0, .29, .71, 1, .76, .41, .12, 0)
ELEVATION_HEIGHTS = (.66, .66, .90, 1.03)
KICK = (0, 0, 0, 1.0, .65, .36, .12, 0)
SURFACES = {"steel": "slate", "alloy": "line", "ceramic": "silver", "gold-trim": "silver"}
BANDS = (.74, .88, 1.0, 1.12)
# 기단과 포상이 같은 비율로 커져 기존 고정발·완충기의 연결을 유지한다.
CHASSIS_SCALE = (.75, .78, .81, .85, .88, .90, .94, .98, 1.02, 1.06, 1.09)
CHASSIS_HEIGHT = .73
AMBER_BANDS = (.58, .74, .88, 0.98)
MUZZLES = (((0, 1.68, 0),), ((0, 2.01, 0),), ((-.66, 1.49, .02), (.66, 1.49, .02)),
           tuple((x, 1.28, z) for x in (-.71, .71) for z in (-.38, .45)))

# V8 개선 팔레트: 저레벨(Lv1~5) 어두운 진흙색을 걷어내고 명도 Y >= 0.28 · 세련된 딥 네이비 스틸 톤 유지
V8_PALETTE = {
    "carbon": (26, 33, 44),
    "slate": (78, 92, 112),
    "line": (128, 142, 162),
    "silver": (216, 222, 230),
    "amber": (242, 174, 48),
    "teal": (56, 200, 180),
}

MATERIAL_PROFILES = {
    "carbon": {"spec": 0.06, "power": 12.0, "rim": 0.08, "emit": 0.0, "grain": 0.04},
    "slate": {"spec": 0.18, "power": 16.0, "rim": 0.19, "emit": 0.0, "grain": 0.06},
    "line": {"spec": 0.30, "power": 24.0, "rim": 0.24, "emit": 0.0, "grain": 0.07},
    "silver": {"spec": 0.24, "power": 22.0, "rim": 0.22, "emit": 0.0, "grain": 0.05},
    "amber": {"spec": 0.34, "power": 30.0, "rim": 0.24, "emit": 0.18, "grain": 0.04},
    "teal": {"spec": 0.20, "power": 20.0, "rim": 0.28, "emit": 0.30, "grain": 0.03},
}


def camera_axes():
    right = Vector((0, 0, 1)).cross(CAMERA_RAY).normalized()
    up = CAMERA_RAY.cross(right).normalized()
    return right, up


def project_offset_1x(point, head_pivot, center_height=CENTER_HEIGHT):
    """head 공간 좌표(point)를 1x headPivot 대비 [dx, dy] 픽셀 오프셋으로 투영한다."""
    right, up = camera_axes()
    vec = Vector(point)
    px = TILE * (0.5 + right.dot(vec) / VIEW)
    py = TILE * (0.5 - up.dot(vec - Vector((0, 0, center_height))) / VIEW)
    scale = TILE / 192
    return [round((px - head_pivot[0]) / scale, 1), round((py - head_pivot[1]) / scale, 1)]


def toon_materials(palette, linear):
    """V8 5요소 하이브리드 PBR-Toon 셰이더(AO+방향광 B-Spline 5단 램프 · Blinn-Phong 금속광택 · 쿨 림라이트 · 미세 노이즈 · 코어 발광)."""
    right, _ = camera_axes()
    light = (CAMERA_RAY * .27 - right * .74 + Vector((0, 0, .72))).normalized()
    half_vec = (light + CAMERA_RAY).normalized()
    active_palette = {name: V8_PALETTE.get(name, rgb) for name, rgb in palette.items()}

    def shade_tinted(rgb, mul_r, mul_g, mul_b):
        return (
            linear(min(255, round(rgb[0] * mul_r))),
            linear(min(255, round(rgb[1] * mul_g))),
            linear(min(255, round(rgb[2] * mul_b))),
            1.0,
        )

    materials = {}
    for name, rgb in active_palette.items():
        prof = MATERIAL_PROFILES.get(name, MATERIAL_PROFILES["line"])
        material = bpy.data.materials.new(f"R04 · {name}")
        material.diffuse_color = shade_tinted(rgb, 1.0, 1.0, 1.0)
        material.use_nodes = True
        nodes = material.node_tree.nodes
        links = material.node_tree.links
        nodes.clear()

        geom = nodes.new("ShaderNodeNewGeometry")

        # 1. N · LIGHT_DIR Half-Lambert + Soft AO
        dot_l = nodes.new("ShaderNodeVectorMath")
        dot_l.operation = "DOT_PRODUCT"
        dot_l.inputs[1].default_value = light
        links.new(geom.outputs["Normal"], dot_l.inputs[0])

        half_l = nodes.new("ShaderNodeMath")
        half_l.operation = "MULTIPLY_ADD"
        half_l.inputs[1].default_value = 0.46
        half_l.inputs[2].default_value = 0.50
        links.new(dot_l.outputs["Value"], half_l.inputs[0])

        occlusion = nodes.new("ShaderNodeAmbientOcclusion")
        occlusion.samples = 8
        occlusion.inputs["Distance"].default_value = 0.40
        ao_bias = nodes.new("ShaderNodeMath")
        ao_bias.operation = "MULTIPLY_ADD"
        ao_bias.inputs[1].default_value = 0.34
        ao_bias.inputs[2].default_value = -0.34
        links.new(occlusion.outputs["AO"], ao_bias.inputs[0])

        lit_fac = nodes.new("ShaderNodeMath")
        lit_fac.operation = "ADD"
        lit_fac.use_clamp = True
        links.new(half_l.outputs["Value"], lit_fac.inputs[0])
        links.new(ao_bias.outputs["Value"], lit_fac.inputs[1])

        tone = nodes.new("ShaderNodeValToRGB")
        ramp = tone.color_ramp
        ramp.interpolation = "B_SPLINE"
        while len(ramp.elements) > 1:
            ramp.elements.remove(ramp.elements[1])
        ramp.elements[0].position = 0.05
        ramp.elements[0].color = shade_tinted(rgb, 0.66, 0.72, 0.84)
        for pos, mr, mg, mb in (
            (0.30, 0.82, 0.86, 0.94),
            (0.54, 1.00, 1.00, 1.00),
            (0.76, 1.10, 1.08, 1.03),
            (0.94, 1.20, 1.17, 1.09),
        ):
            el = ramp.elements.new(pos)
            el.color = shade_tinted(rgb, mr, mg, mb)
        links.new(lit_fac.outputs["Value"], tone.inputs[0])

        # 2. 오브젝트 공간 미세 재질 그레인 (±3.5%)
        tex_coord = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 22.0
        noise.inputs["Detail"].default_value = 4.0
        noise.inputs["Roughness"].default_value = 0.6
        links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

        grain_mul = nodes.new("ShaderNodeMath")
        grain_mul.operation = "MULTIPLY_ADD"
        grain_mul.inputs[1].default_value = prof["grain"]
        grain_mul.inputs[2].default_value = 1.0 - prof["grain"] * 0.5
        links.new(noise.outputs["Factor"], grain_mul.inputs[0])

        mix_grain = nodes.new("ShaderNodeMix")
        mix_grain.data_type = "RGBA"
        mix_grain.blend_type = "MULTIPLY"
        mix_grain.inputs[0].default_value = 1.0
        links.new(tone.outputs["Color"], mix_grain.inputs[6])
        links.new(grain_mul.outputs["Value"], mix_grain.inputs[7])

        # 3. Blinn-Phong 금속 스페큘러 (AO로 차폐)
        dot_h = nodes.new("ShaderNodeVectorMath")
        dot_h.operation = "DOT_PRODUCT"
        dot_h.inputs[1].default_value = half_vec
        links.new(geom.outputs["Normal"], dot_h.inputs[0])

        clamp_h = nodes.new("ShaderNodeMath")
        clamp_h.operation = "MAXIMUM"
        clamp_h.inputs[1].default_value = 0.0
        links.new(dot_h.outputs["Value"], clamp_h.inputs[0])

        pow_spec = nodes.new("ShaderNodeMath")
        pow_spec.operation = "POWER"
        pow_spec.inputs[1].default_value = prof["power"]
        links.new(clamp_h.outputs["Value"], pow_spec.inputs[0])

        spec_ao = nodes.new("ShaderNodeMath")
        spec_ao.operation = "MULTIPLY"
        links.new(pow_spec.outputs["Value"], spec_ao.inputs[0])
        links.new(occlusion.outputs["AO"], spec_ao.inputs[1])

        mix_spec = nodes.new("ShaderNodeMix")
        mix_spec.data_type = "RGBA"
        mix_spec.blend_type = "ADD"
        mix_spec.clamp_result = True
        spec_strength = nodes.new("ShaderNodeMath")
        spec_strength.operation = "MULTIPLY"
        spec_strength.inputs[1].default_value = prof["spec"]
        links.new(spec_ao.outputs["Value"], spec_strength.inputs[0])
        links.new(spec_strength.outputs["Value"], mix_spec.inputs[0])
        links.new(mix_grain.outputs[2], mix_spec.inputs[6])
        mix_spec.inputs[7].default_value = (1.0, 0.98, 0.92, 1.0)

        # 4. 쿨 스카이 Fresnel 림 라이트 (직교 카메라 기준 1 - N·V)
        dot_v = nodes.new("ShaderNodeVectorMath")
        dot_v.operation = "DOT_PRODUCT"
        dot_v.inputs[1].default_value = CAMERA_RAY
        links.new(geom.outputs["Normal"], dot_v.inputs[0])

        clamp_v = nodes.new("ShaderNodeMath")
        clamp_v.operation = "MAXIMUM"
        clamp_v.inputs[1].default_value = 0.0
        links.new(dot_v.outputs["Value"], clamp_v.inputs[0])

        inv_v = nodes.new("ShaderNodeMath")
        inv_v.operation = "SUBTRACT"
        inv_v.inputs[0].default_value = 1.0
        links.new(clamp_v.outputs["Value"], inv_v.inputs[1])

        pow_rim = nodes.new("ShaderNodeMath")
        pow_rim.operation = "POWER"
        pow_rim.inputs[1].default_value = 3.2
        links.new(inv_v.outputs["Value"], pow_rim.inputs[0])

        rim_strength = nodes.new("ShaderNodeMath")
        rim_strength.operation = "MULTIPLY"
        rim_strength.inputs[1].default_value = prof["rim"]
        links.new(pow_rim.outputs["Value"], rim_strength.inputs[0])

        mix_rim = nodes.new("ShaderNodeMix")
        mix_rim.data_type = "RGBA"
        mix_rim.blend_type = "ADD"
        mix_rim.clamp_result = True
        links.new(rim_strength.outputs["Value"], mix_rim.inputs[0])
        links.new(mix_spec.outputs[2], mix_rim.inputs[6])
        mix_rim.inputs[7].default_value = (0.74, 0.88, 1.0, 1.0)

        # 5. 에너지/금테 코어 발광 리프트
        matte = nodes.new("ShaderNodeEmission")
        matte.inputs["Strength"].default_value = 1.0 + prof["emit"]
        links.new(mix_rim.outputs[2], matte.inputs["Color"])
        links.new(matte.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
        materials[name] = material
    return materials


def configure(scene, cols=1, rows=1):
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 16
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.compression = 90
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    # 전체 실루엣에는 패킹 원형 외곽선을 쓰고, 면 경계는 부드러운 딥 네이비(#1E293B) 주름선으로 남긴다.
    scene.render.use_freestyle = True
    settings = scene.view_layers[0].freestyle_settings
    line = settings.linesets[0] if settings.linesets else settings.linesets.new("R04 윤곽")
    line.select_silhouette = True
    line.select_border = False
    line.select_crease = True
    settings.crease_angle = math.radians(48)
    line.linestyle = bpy.data.linestyles.new("R04 카본선")
    line.linestyle.color = (.015, .024, .044)
    line.linestyle.thickness = 0.65 * (TILE / 384)
    scene.render.resolution_x = TILE * cols
    scene.render.resolution_y = TILE * rows
    scene.render.resolution_percentage = 100
    camera_data = bpy.data.cameras.new("고정 직교 카메라")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = max(cols, rows) * VIEW
    camera = bpy.data.objects.new(camera_data.name, camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.rotation_euler = (-CAMERA_RAY).to_track_quat("-Z", "Y").to_euler()
    camera.location = CAMERA_RAY * 35 + Vector((0, 0, CENTER_HEIGHT))
    axes = camera.rotation_euler.to_matrix()
    return axes @ Vector((1, 0, 0)), axes @ Vector((0, 1, 0))


def space_parts(scene, materials):
    for slot_index, slot in enumerate(scene.collection.children):
        for i, part in enumerate(slot.children):
            offset = bpy.data.objects.new("편집용 부품 배치", None)
            part.objects.link(offset)
            offset.empty_display_size = .12
            offset.location = (6 * i, 6 * slot_index, 0)
            for mesh in (obj for obj in part.objects if obj.type == "MESH"):
                mesh.parent = offset
                mesh.data.materials.append(materials.get(mesh["color"], materials["line"]))


def lay_out_kit(stage, out, recipe, palette, linear):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kit = build_kit()
    materials = toon_materials(palette, linear)
    space_parts(kit, materials)
    scene = bpy.context.scene
    scene.name = "곡사 포대 · Lv20 조립"
    configure(scene)
    scene.camera.location.z += MORTAR_CENTER - CENTER_HEIGHT
    assemble(kit, materials, stage, scene.collection, Vector(), REVIEW_DIRECTION)
    scene["recipe"] = recipe.name
    for area in (bpy.context.screen.areas if bpy.context.screen else ()):
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
            area.spaces.active.shading.color_type = "MATERIAL"
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "mortar-kit.blend"), compress=True)


def is_in_layer(part, layer):
    return layer == "form" or (part["mount"] == "ground") == (layer == "body")


def head_transforms(stage, direction=0, layer="form", frame=0):
    weapon = stage["weaponStage"] - 1
    idle = IDLE_PITCHES[weapon]
    kick = KICK[frame]
    raise_fraction = FIRE_PITCH[frame]
    pitch = math.radians(idle + 15 * raise_fraction)
    size = CHASSIS_SCALE[stage["level"] // 2]
    sizing = Matrix.Diagonal((.95 * size, .95 * size, CHASSIS_HEIGHT * size, 1))
    if layer == "head":
        pivot = Matrix.Translation((0, 0, CENTER_HEIGHT))
        sizing = pivot @ sizing @ pivot.inverted()
    sink = -.09 * YAW_HEIGHTS[stage["materialStage"]] * kick
    press = Matrix.Translation((0, 0, sink))
    yaw = Matrix.Rotation(direction * DIR_ANGLE, 4, "Z")
    mount_height = CENTER_HEIGHT if layer == "head" else YAW_HEIGHTS[stage["materialStage"]]
    head = press @ Matrix.Translation((0, 0, mount_height)) @ yaw
    lift = .40 * raise_fraction if weapon >= 2 else 0
    elevation = head @ Matrix.Translation((0, 0, ELEVATION_HEIGHTS[weapon] + lift)) @ Matrix.Rotation(pitch, 4, "X")
    recoil = elevation @ Matrix.Translation((0, -stage["attack"]["recoil"] * kick, 0))
    return sizing, press, sink, {"yaw": head, "elevation": elevation, "recoil": recoil}


def assemble(kit, materials, stage, group, tile, direction=0, layer="form", frame=0):
    weapon = stage["weaponStage"] - 1
    sizing, press, sink, mounts = head_transforms(stage, direction, layer, frame)
    world_pos = Matrix.Translation(tile) @ sizing
    recoil = mounts["recoil"]
    finish = SURFACES[stage["materialStage"]]
    for slot in SLOTS:
        for name in stage["slots"].get(slot, []):
            part = kit.collection.children[slot].children[f"mortar/{name}"]
            if not is_in_layer(part, layer):
                continue
            if slot == "base":
                transform = Matrix.Identity(4)
            elif name == "hydraulic-legs":
                foot = Matrix.Translation((0, 0, .49))
                transform = foot @ Matrix.Diagonal((1, 1, 1 + sink / 1.11, 1)) @ foot.inverted()
            else:
                transform = mounts.get(part["mount"], press)
            for source in part.objects:
                if source.type != "MESH":
                    continue
                obj = source.copy()
                obj.parent = None
                group.objects.link(obj)
                obj.matrix_world = world_pos @ transform @ source.matrix_basis
                obj.material_slots[0].link = "OBJECT"
                color = source["color"]
                if color == "surface":
                    color = "line" if name == "side-skirt" and stage["materialStage"] == "gold-trim" else finish
                obj.material_slots[0].material = materials[color]
    if frame in (3, 4):
        p = Part(group)
        radius = (.27 if stage["weaponStage"] > 2 else .48) + .13 * (frame - 3)
        for muzzle in MUZZLES[weapon]:
            obj = p.lathe("발사 폭압 고리", muzzle,
                          [(.08, radius), (.115, radius + .02), (.130, radius - .025),
                           (.115, radius - .047)], "line", steps=12, closed=True, forward=True)
            obj.data.materials.append(materials["line"])
            obj.matrix_world = world_pos @ recoil @ obj.matrix_basis


def extract_muzzles(stages, head_pivot):
    all_muzzles = []
    for stage in stages:
        weapon = stage["weaponStage"] - 1
        dirs = []
        for direction in range(DIRECTIONS):
            sizing, _, _, mounts = head_transforms(stage, direction, "head", 0)
            xf = sizing @ mounts["recoil"]
            pts = [project_offset_1x(xf @ Vector(m), head_pivot, CENTER_HEIGHT) for m in MUZZLES[weapon]]
            dirs.append(pts)
        all_muzzles.append(dirs)
    return all_muzzles


def batch(kit, materials, path, cells, cols, assemble_cell=assemble, center_height=CENTER_HEIGHT):
    started = time.monotonic()
    rows = math.ceil(len(cells) / cols)
    scene = bpy.data.scenes.new(path.stem)
    right, up = configure(scene, cols, rows)
    scene.camera.location.z += center_height - CENTER_HEIGHT
    for i, (stage, direction, layer, frame) in enumerate(cells):
        x = i % cols - (cols - 1) / 2
        y = (rows - 1) / 2 - i // cols
        tile = VIEW * (right * x + up * y)
        assemble_cell(kit, materials, stage, scene.collection, tile, direction, layer, frame)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True, scene=scene.name)
    seconds = round(time.monotonic() - started, 3)
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.scenes.remove(scene)
    return {"columns": cols, "rows": rows, "frames": len(cells), "seconds": seconds}


def validate_kit(kit, stages):
    for stage in stages:
        for slot, names in stage["slots"].items():
            for name in names:
                part = kit.collection.children[slot].children.get(f"mortar/{name}")
                if not part or not any(obj.type == "MESH" for obj in part.objects):
                    raise ValueError(f'Lv{stage["level"]} {slot} 슬롯에 {name} 메시가 없습니다.')
    if any(stage["attack"]["frames"] != len(FIRE_PITCH) for stage in stages):
        raise ValueError("레시피의 발사 프레임 수와 곡사 포대 키프레임 수가 다릅니다.")


def render(recipe_file, out, kit_file, palette, linear, forms_only=False):
    stages = json.loads(recipe_file.read_text())["stages"]
    tiers = [next(stage for stage in stages if stage["weaponStage"] == tier) for tier in range(1, 5)]
    out.mkdir(parents=True, exist_ok=False)
    if kit_file:
        bpy.ops.wm.open_mainfile(filepath=str(kit_file))
    else:
        lay_out_kit(stages[-1], out, recipe_file, palette, linear)
    kit = bpy.data.scenes["곡사 포대 · 부품"]
    materials = {name: bpy.data.materials[f"R04 · {name}"] for name in palette}
    validate_kit(kit, stages)

    def project(z, center):
        up_z = math.sqrt(1 - CAMERA_RAY.z ** 2)
        return [TILE // 2, round(TILE * (.5 - (z - center) * up_z / VIEW))]

    head_pivot = project(CENTER_HEIGHT, CENTER_HEIGHT)
    # 576px 셀(3x) 기준으로 포두 시트를 두 장으로 분할해 렌더한다.
    head_groups = {"heads": [stage for stage in stages if stage["weaponStage"] <= 2],
                   "heads-armored": [stage for stage in stages if stage["weaponStage"] >= 3]}
    specs = {
        "bodies": ([(stage, 0, "body", 0) for stage in stages], 6),
        **{name: ([(stage, direction, "head", 0) for stage in group for direction in range(DIRECTIONS)], 10)
           for name, group in head_groups.items()},
        "attack": ([(stage, REVIEW_DIRECTION, "form", frame)
                    for stage in tiers for frame in range(stage["attack"]["frames"])], len(FIRE_PITCH)),
        "forms": ([(stage, REVIEW_DIRECTION, "form", 0) for stage in stages], 6),
    }
    if forms_only:
        specs = {"forms": specs["forms"]}
    layout = {
        "towerId": "mortar",
        "tile": TILE, "levels": [stage["level"] for stage in stages],
        "bodyPivot": project(0, MORTAR_CENTER), "headPivot": head_pivot,
        "headAnchors": [project(YAW_HEIGHTS[stage["materialStage"]] * CHASSIS_HEIGHT * CHASSIS_SCALE[stage["level"] // 2], MORTAR_CENTER)
                        for stage in stages],
        "headSheets": {name: [stage["level"] for stage in group] for name, group in head_groups.items()},
        "directions": DIRECTIONS, "reviewDirection": REVIEW_DIRECTION,
        "muzzles": extract_muzzles(stages, head_pivot),
        "weapons": [{"stage": stage["weaponStage"], "level": stage["level"], "attack": stage["attack"]}
                    for stage in tiers],
        "grids": {name: batch(kit, materials, out / f"{name}.png", cells, cols,
                              center_height=CENTER_HEIGHT if name in head_groups else MORTAR_CENTER)
                  for name, (cells, cols) in specs.items()},
    }
    (out / "layout.json").write_text(json.dumps(layout, ensure_ascii=False, indent=2) + "\n")
