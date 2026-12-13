import type { SyntheticEvent } from 'react';
import { getR6Battle } from '../../application/balanceSession';
import { biomeForGrade, mapThemeLabel, type MapBiome } from '../../game/r6/mapPhase';

export const R6_MAP_NAME = getR6Battle().theme.maps.garden_u.name;
export const R6_MAP_PREVIEW = `${import.meta.env.BASE_URL}assets/r6/map/meadow-plateau.webp`;
export const R6_MAP_DIAGRAM = `${import.meta.env.BASE_URL}assets/r6/meadow-plateau.webp`;
export const R6_HOME_HERO = `${import.meta.env.BASE_URL}assets/r6/home/hero-meadow-daylight.webp`;
export const R6_HOME_CREST = `${import.meta.env.BASE_URL}assets/r6/home/brand-crest.webp`;
export const R6_HOME_CREATOR = `${import.meta.env.BASE_URL}assets/r6/home/chaltteok.webp`;
export const R6_HOME_ICONS = {
  note: `${import.meta.env.BASE_URL}assets/r6/home/icons/note.webp`,
  guide: `${import.meta.env.BASE_URL}assets/r6/home/icons/guide.webp`,
  qr: `${import.meta.env.BASE_URL}assets/r6/home/icons/qr.webp`,
  settings: `${import.meta.env.BASE_URL}assets/r6/home/icons/settings.webp`,
  trophy: `${import.meta.env.BASE_URL}assets/r6/home/icons/trophy.webp`,
  dice: `${import.meta.env.BASE_URL}assets/r6/home/icons/dice.webp`,
  tutorial: `${import.meta.env.BASE_URL}assets/r6/home/icons/tutorial-compass.webp`,
  lexicon: `${import.meta.env.BASE_URL}assets/r6/home/icons/lexicon-book.webp`,
  crown: `${import.meta.env.BASE_URL}assets/r6/home/icons/crown-gold.webp`,
} as const;

export interface R6BiomePreview {
  readonly grade: 3 | 4 | 5 | 6;
  readonly biome: MapBiome;
  readonly name: string;
  readonly short: string;
  readonly src: string;
  readonly fallbackSrc: string;
}

/** 선택한 학년·화면 밝기에 맞는 R6 전장 바이옴 미리보기 이미지와 한국어 이름을 반환한다. */
export function r6BiomePreview(grade: number, lightTheme = true, slot: 'home' | 'modal' = 'modal'): R6BiomePreview {
  const normalizedGrade: 3 | 4 | 5 | 6 = grade === 4 || grade === 5 || grade === 6 ? grade : 3;
  const biome = biomeForGrade(normalizedGrade);
  const label = mapThemeLabel(1, normalizedGrade);
  const tone = lightTheme ? 'day' : 'dark';
  const terrain = `${import.meta.env.BASE_URL}assets/r6/map/${biome}-${tone}-1x.webp`;
  const src = biome === 'meadow' && lightTheme
    ? (slot === 'home' ? R6_HOME_HERO : R6_MAP_PREVIEW)
    : terrain;
  return {
    grade: normalizedGrade,
    biome,
    name: label.biomeName,
    short: label.biomeShort,
    src,
    fallbackSrc: biome === 'meadow' ? R6_MAP_PREVIEW : terrain,
  };
}

export function showMapDiagram(event: SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget;
  const src = image.getAttribute('src') ?? '';
  if (src === R6_HOME_HERO) image.src = R6_MAP_PREVIEW;
  else if (src === R6_MAP_PREVIEW) image.src = R6_MAP_DIAGRAM;
  else if (src !== R6_MAP_DIAGRAM && image.dataset.fallbackFrom !== src) {
    image.dataset.fallbackFrom = src;
    image.src = R6_MAP_PREVIEW;
  }
}
