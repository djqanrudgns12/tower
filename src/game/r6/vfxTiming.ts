import { evolutionAt } from '../../domain/r6Towers';

export const R6_HIT_MS = 60;
/** 처치 보상 표찰 전체 길이: 팝(120ms) 뒤 떠오르며 사라진다. */
export const R6_REWARD_MS = 640;
export const MORTAR_SCORCH_MS = 400;

export type R6BiomeAmbient = 'meadow' | 'river' | 'ochre' | 'snow';

const WEAPON_STAGE_SCALES = [1.0, 1.12, 1.25, 1.4] as const;

export const railLanes = (level: number) => evolutionAt(level).weapon + 1;
export const prismDelay = (index: number, reduced: boolean) => (reduced ? 0 : 55 + index * 55);

/** 바이옴·주야간에 맞춘 타워 공통 환경 색조(V6/V7 광원과 통일). */
export function towerAmbientTint(biome: R6BiomeAmbient, lightTheme: boolean): number {
  if (!lightTheme) return 0xe6eef8;
  if (biome === 'river') return 0xf4fbfc;
  if (biome === 'ochre') return 0xfff6eb;
  if (biome === 'snow') return 0xf2f7ff;
  return 0xfffcf5;
}

/** 무기 단계(I~IV)에 맞춘 VFX 크기 배수. */
export function weaponStageScale(level: number): number {
  const { weapon } = evolutionAt(level);
  return WEAPON_STAGE_SCALES[weapon] ?? 1.0;
}

/** 보스 처치 시 120ms 감쇠 카메라 미세 진동(품질 0 & !reduced 전용, 최대 ≤ 2.5px). */
export function bossPunchOffset(elapsedMs: number, quality: number, reduced: boolean): number {
  if (reduced || quality >= 1 || elapsedMs < 0 || elapsedMs >= 120) return 0;
  return Number((2.4 * (1 - elapsedMs / 120)).toFixed(3));
}

/** R6 전장 ID·학년에서 4대 월드 바이옴 외곽 입자 유형을 고른다. */
export function r6BiomeAmbientKind(mapId: string, grade?: number): R6BiomeAmbient {
  if (grade === 4) return 'river';
  if (grade === 5) return 'ochre';
  if (grade === 6) return 'snow';
  if (grade === 3) return 'meadow';
  const id = mapId.toLowerCase();
  if (id.startsWith('river')) return 'river';
  if (id.startsWith('ochre') || id.startsWith('courtyard')) return 'ochre';
  if (id.startsWith('snow')) return 'snow';
  return 'meadow';
}

export function fragmentCount(kind: 'rail' | 'kill', quality: number, reduced: boolean) {
  const limits = kind === 'rail' ? [4, 3, 2, 1] : [5, 3, 2, 1];
  return reduced ? 1 : limits[quality] ?? 1;
}

/** 품질 단계별 Graphics 계층 도형 호출 예산. */
export function vfxGraphicsBudget(quality: number): number {
  if (quality <= 0) return 280;
  if (quality === 1) return 140;
  return 70;
}

/** 품질·접근성 설정에 따른 풀링 Image 파티클 동시 활성 상한. */
export function vfxParticleCap(quality: number, reduced: boolean): number {
  if (reduced || quality >= 3) return 16;
  if (quality === 2) return 48;
  if (quality === 1) return 96;
  return 160;
}

export const SPECIES_KILL_TINTS: Readonly<Record<string, number>> = {
  elf: 0x2fb5a3,
  human: 0x7aa2d4,
  machine: 0xe69f24,
  insect: 0x8ac926,
  stone: 0xb8c0c8,
};

export function speciesKillTint(entityId: string | undefined): number {
  const species = entityId?.split('-')[0];
  return (species ? SPECIES_KILL_TINTS[species] : undefined) ?? 0xb8c0c8;
}

/** 화면 좌표에서 포탄이 오르는 거리는 중점에서 가장 높다. */
export function shellPoint(from: { x: number; y: number }, to: { x: number; y: number }, progress: number, height: number) {
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress - 4 * height * progress * (1 - progress),
  };
}

// ---------------------------------------------------------------- 3D 플립북 이펙트(tools/r6/vfx3d)

export interface Vfx3dSpec {
  /** 프레임 수(아틀라스 `<이름>.<i>`). */
  readonly frames: number;
  /** 원점(칸 안 비율): 폭발·먼지·연기는 땅 기준점, 포구 섬광은 포구, 나머지는 가운데. */
  readonly origin: readonly [number, number];
  /** 움직임 줄이기에서 멈춰 보일 대표 프레임. */
  readonly peak: number;
  /** 기본 재생 시간(ms). */
  readonly ms: number;
}

/**
 * 3D 프리렌더 이펙트 표. 렌더러(tools/r6/vfx3d/render.py)의 EFFECTS와 같아야 하고,
 * tests/unit/r6-vfx3d.test.ts가 아틀라스 meta.effects와 대조한다. 크기 1은 렌더에서 만든 크기 그대로다.
 */
export const VFX3D_EFFECTS = {
  explosion: { frames: 12, origin: [0.5, 0.7], peak: 3, ms: 560 },
  smoke: { frames: 10, origin: [0.5, 0.8], peak: 3, ms: 700 },
  spark: { frames: 8, origin: [0.5, 0.5], peak: 1, ms: 220 },
  shatter: { frames: 10, origin: [0.5, 0.62], peak: 2, ms: 340 },
  prism: { frames: 8, origin: [0.5, 0.5], peak: 2, ms: 260 },
  dust: { frames: 8, origin: [0.5, 0.62], peak: 2, ms: 340 },
  muzzle: { frames: 4, origin: [0.22, 0.5], peak: 1, ms: 84 },
  launch: { frames: 8, origin: [0.5, 0.68], peak: 1, ms: 230 },
  microblast: { frames: 8, origin: [0.5, 0.55], peak: 1, ms: 220 },
  shieldwave: { frames: 8, origin: [0.2, 0.5], peak: 2, ms: 240 },
  shieldflash: { frames: 8, origin: [0.5, 0.5], peak: 1, ms: 220 },
} as const satisfies Record<string, Vfx3dSpec>;
export type Vfx3dEffect = keyof typeof VFX3D_EFFECTS;
export const VFX3D_ORDER = Object.keys(VFX3D_EFFECTS) as Vfx3dEffect[];
export type Vfx3dDensity = 'hi' | 'lo';
/** 아틀라스 밀도(texel/world). 고밀도는 DPR2 큰 화면(약 2.8~3.0 물리px/world)을 덮는다. */
export const VFX3D_TEXEL: Readonly<Record<Vfx3dDensity, number>> = { hi: 3, lo: 1.5 };
/** 폭발 플립북을 만든 기준 착탄 반경(칸). 실제 반경과의 비로 크기를 맞춘다. */
export const VFX3D_EXPLOSION_RADIUS_CELLS = 0.95;

/** 화면 밀도(물리 px/world)에 맞는 플립북 밀도. 저밀도 texel의 1.15배를 넘게 확대되면 고밀도를 쓴다. 수요를 모르면 고해상도 화면 여부로. */
export function pickVfx3dDensity(demand: number, high: boolean): Vfx3dDensity {
  if (!(demand > 0)) return high ? 'hi' : 'lo';
  return demand > VFX3D_TEXEL.lo * 1.15 ? 'hi' : 'lo';
}

/** 수명 비율 t(0..1)의 플립북 프레임. 움직임 줄이기면 대표 프레임에 멈춘다(투명도만 바뀐다). */
export function flipFrameAt(t: number, frames: number, reduced: boolean, peak: number): number {
  const last = Math.max(0, frames - 1);
  if (reduced) return Math.min(last, Math.max(0, peak));
  return Math.min(last, Math.max(0, Math.floor(t * frames)));
}

/** 플립북 투명도 배수: 그림이 스스로 흩어지므로 마지막 18%에서만 옅어진다. 움직임 줄이기는 처음부터 선형으로 옅어진다. */
export function flipAlpha(t: number, reduced: boolean): number {
  if (reduced) return Math.max(0, 1 - t);
  return t <= 0.82 ? 1 : Math.max(0, (1 - t) / 0.18);
}

/** 폭발 크기 배수: 실제 착탄 반경 ÷ 기준 반경(0.8~1.25로 묶어 확대 흐림을 막는다) × 무기 단계의 절반만큼. */
export function explosionSize(radiusCells: number, stageScale: number): number {
  const fit = Math.min(1.25, Math.max(0.8, radiusCells / VFX3D_EXPLOSION_RADIUS_CELLS));
  return Number((fit * (1 + (stageScale - 1) * 0.5)).toFixed(4));
}

/** 처치 먼지 크기 배수: 몸집(크기 배율)에 비례, 대장은 더 크게. */
export function killDustSize(boss: boolean, bodyScale = 1): number {
  return Number(((boss ? 1.65 : 0.9) * Math.min(1.6, Math.max(0.7, bodyScale))).toFixed(4));
}

// ---------------------------------------------------------------- 타격감: 카메라 흔들림·짧은 섬광

/** 흔들림 길이(ms). 120ms 안에 감쇠해 끝난다. */
export const IMPACT_SHAKE_MS = 120;
/** 곡사 착탄 흔들림 최소 간격(ms): 여러 포가 연달아 터져도 화면이 계속 떨리지 않게. */
export const MORTAR_SHAKE_GAP_MS = 420;
/** 단일 대상 강타(레일 첫 대상) 흰 섬광 길이(ms). */
export const HEAVY_HIT_FLASH_MS = 70;

/** 카메라 흔들림 진폭(CSS px): 곡사 착탄 2, 보스 처치 3. 움직임 줄이기·화질 1단계 이상이면 0(끔). */
export function impactShakePx(kind: 'mortar' | 'boss', quality: number, reduced: boolean): number {
  if (reduced || quality >= 1) return 0;
  return kind === 'boss' ? 3 : 2;
}

/**
 * Phaser 흔들림 세기(축 하나): Shake.js는 변위 = 세기 × 축 길이 × zoom을 구하고 카메라 행렬이 다시 zoom을 곱하므로
 * 캔버스 px 변위 = 세기 × 축 길이 × zoom². 화면 CSS px = 캔버스 px × scale.zoom. 원하는 CSS px에서 세기를 거꾸로 구한다.
 */
export function shakeIntensity(cssPx: number, axisPx: number, camZoom: number, scaleZoom: number): number {
  const denom = axisPx * camZoom * camZoom * scaleZoom;
  return denom > 0 && cssPx > 0 ? cssPx / denom : 0;
}

/** 흔들림 감쇠(진행 0..1 → 세기 배수): 처음이 가장 세고 끝에서 0. */
export function shakeDecay(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return (1 - p) * (1 - p);
}

// ---------------------------------------------------------------- 처치 보상 표찰

/** 팝 길이(ms): 0.6 → 1.08(70ms) → 1(120ms). 그다음 떠오르며 사라진다. */
export const CALLOUT_POP_MS = 120;
const CALLOUT_POP_PEAK_MS = 70;

/** 보상 표찰 팝 배율(움직임 줄이기는 늘 1). */
export function calloutPopScale(ms: number, reduced: boolean): number {
  if (reduced) return 1;
  if (ms <= 0) return 0.6;
  if (ms < CALLOUT_POP_PEAK_MS) {
    const t = ms / CALLOUT_POP_PEAK_MS;
    return 0.6 + 0.48 * (1 - (1 - t) * (1 - t));
  }
  if (ms < CALLOUT_POP_MS) return 1.08 - 0.08 * ((ms - CALLOUT_POP_PEAK_MS) / (CALLOUT_POP_MS - CALLOUT_POP_PEAK_MS));
  return 1;
}

/** 보상 표찰 글자 크기(world px). 화면 13px 하한(cssPerWorld로 환산)을 지키고, 골드 숫자는 그 1.4배로 굵게 키운다. */
export function calloutFontPx(minCssPx: number, cssPerWorld: number): { gold: number; point: number } {
  const point = Math.max(minCssPx, Math.ceil(minCssPx / Math.max(0.01, cssPerWorld)));
  return { gold: Math.round(point * 1.4), point };
}
