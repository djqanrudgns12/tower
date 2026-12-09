"""R6 몬스터 아틀라스 파츠용 오프라인 컬러드 라인아트 및 미세 림·접지 AO 후처리기."""

import numpy as np
from PIL import Image


SPECIES_INK_TINTS = {
    "elf": (20.0, 38.0, 32.0),
    "human": (27.0, 34.0, 48.0),
    "machine": (24.0, 32.0, 40.0),
    "stone": (36.0, 30.0, 27.0),
    "insect": (28.0, 36.0, 24.0),
}


def relight_part(image, species, strength=0.40):
    """원본 알파를 100% 보존하면서 종족별 딥 틴트 선화와 좌상 림/하단 AO를 부드럽게 적용한다."""
    rgba = image.convert("RGBA")
    arr = np.asarray(rgba, dtype=np.float32).copy()
    orig_a = np.asarray(rgba.getchannel("A"), dtype=np.uint8)
    opaque = orig_a >= 128
    if not opaque.any():
        return rgba

    tint = np.array(SPECIES_INK_TINTS.get(species, (24.0, 30.0, 38.0)), dtype=np.float32)
    rgb = arr[:, :, :3]
    lum = (0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]) / 255.0
    ink_mask = opaque & (lum < 0.14)
    if ink_mask.any():
        rgb[ink_mask] = rgb[ink_mask] * (1.0 - strength) + tint * strength

    padded = np.pad(opaque, 1, mode="constant", constant_values=False)
    top_edge = opaque & (~padded[:-2, 1:-1])
    left_edge = opaque & (~padded[1:-1, :-2])
    bottom_edge = opaque & (~padded[2:, 1:-1])

    rim_mask = (top_edge | left_edge) & (~ink_mask)
    if rim_mask.any():
        rgb[rim_mask] = rgb[rim_mask] * 1.07 + np.array([4.0, 3.0, 0.0], dtype=np.float32)

    ao_mask = bottom_edge & (~ink_mask)
    if ao_mask.any():
        rgb[ao_mask] = rgb[ao_mask] * 0.94

    arr[:, :, :3] = np.clip(np.rint(rgb), 0.0, 255.0)
    arr[:, :, 3] = orig_a.astype(np.float32)
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")
