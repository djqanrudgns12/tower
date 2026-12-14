import type Phaser from 'phaser';
import type { Species } from '../../contracts/balanceV2';
import type { R6Sheet } from './manifest';
import type { MapBiome } from './mapPhase';
import { monster3dMeta, type Monster3dDensity } from './monsters3d';
import type { Vfx3dDensity } from './vfxTiming';

export const R6_GROUND_KEY = 'r6.ground';
export const R6_PAD_KEY = 'r6.map.pad';
export const R6_GATE_BACK_KEY = 'r6.gate.back';
export const R6_GATE_FRONT_KEY = 'r6.gate.front';
export const R6_AURA_KEY = 'r6.map.aura';
export const R6_MAP_FX_KEY = 'r6.map.fx';
export const R6_MAP_META_KEY = 'r6.map.v2meta';
export const R6_VFX_ATLAS_KEY = 'r6.vfx.atlas';
/** 3D 프리렌더 이펙트 플립북 아틀라스(tools/r6/vfx3d). 고밀도가 실리면 저밀도 대신 그것을 쓴다. */
export const R6_VFX3D_KEYS: Readonly<Record<Vfx3dDensity, string>> = { hi: 'r6.vfx3d.hi', lo: 'r6.vfx3d.lo' };
export const HANGAR_FLIGHT = 'hangar-flight';

export interface MapV2LayerMeta {
  readonly file: string;
  readonly worldX: number;
  readonly worldY: number;
  readonly displayW: number;
  readonly displayH: number;
}

export interface MapFxAtlasMeta {
  readonly file: string;
  readonly size: readonly [number, number];
  readonly frames: Readonly<Record<string, readonly [number, number, number, number]>>;
}

export interface MapWaterSpotMeta {
  readonly x: number;
  readonly y: number;
  readonly kind: 'stream' | 'waterfall';
}

export interface MapForegroundTreeMeta {
  readonly x: number;
  readonly y: number;
  readonly frame: string;
  readonly w: number;
  readonly h: number;
}

export interface MapV2GateTierMeta {
  readonly back: MapV2LayerMeta;
  readonly front: MapV2LayerMeta;
}

export interface MapV2Meta {
  readonly version: number;
  readonly overview: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly gatePlaneY: number;
  readonly portalInteriorCells: readonly [number, number];
  readonly gateBack: MapV2LayerMeta;
  readonly gateFront: MapV2LayerMeta;
  /** 주간/야간 × 1x/2x/3x 성문 앞·뒤판 배치 정보. 없으면 gateBack/gateFront를 폴백으로 쓴다. */
  readonly gates?: Readonly<Partial<Record<'day' | 'dark', Partial<Record<'1x' | '2x' | '3x', MapV2GateTierMeta>>>>>;
  readonly aura: { readonly file: string; readonly size: readonly [number, number] };
  readonly fxAtlas?: MapFxAtlasMeta;
  readonly biomePads?: Readonly<Record<string, boolean>>;
  readonly lanternSpots?: ReadonlyArray<readonly [number, number]>;
  readonly waterSpots?: ReadonlyArray<MapWaterSpotMeta>;
  readonly foregroundTrees?: ReadonlyArray<MapForegroundTreeMeta>;
  /** 설치대 시트 파일명 → 크기 정보. 3x 시트가 있는지 확인하는 데 쓴다. */
  readonly pads?: Readonly<Record<string, unknown>>;
  /** `<biome>-<day|dark>` → 단계별 지형 파일 정보. `3x` 키가 있을 때만 3x를 쓴다. */
  readonly terrains?: Readonly<Record<string, Partial<Record<'1x' | '2x' | '3x', unknown>>>>;
}

/** 지형 원본 단계. 1x=1440×896, 2x=2048×1274, 3x=3072×1911(모두 overview 730×454 world 전체를 덮는다). */
export type TerrainTier = 1 | 2 | 3;
/** 단계별 texel/world 밀도(overview 폭 730 기준). 화면의 물리 px/world와 비교해 확대 블러가 없는 가장 작은 단계를 고른다. */
export const TERRAIN_TIER_DENSITY: Readonly<Record<TerrainTier, number>> = { 1: 1440 / 730, 2: 2048 / 730, 3: 3072 / 730 };

/** 화면 밀도(물리 px/world)에 맞는 지형 단계. 수요를 모르면(0) 고밀도 여부로 1x/2x를 고른다. */
export function pickTerrainTier(demand: number, high: boolean, has3x: boolean): TerrainTier {
  if (!(demand > 0)) return high ? 2 : 1;
  // 3% 여유: 1.03배 이하 확대는 눈에 띄지 않는다.
  const need = demand / 1.03;
  if (need <= TERRAIN_TIER_DENSITY[1]) return 1;
  if (need <= TERRAIN_TIER_DENSITY[2] || !has3x) return 2;
  return 3;
}

export function terrainFile(biome: MapBiome, lightTheme: boolean, tier: TerrainTier): string {
  return `map/${biome}-${lightTheme ? 'day' : 'dark'}-${tier}x.webp`;
}

export function terrainSpec(biome: MapBiome, lightTheme: boolean, tier: TerrainTier): string {
  return `${biome}:${lightTheme ? 'day' : 'dark'}:${tier}x`;
}

export function padPrefix(biome: MapBiome, biomePads?: Readonly<Record<string, boolean>>): string {
  return biome !== 'meadow' && biomePads?.[biome] ? biome : 'meadow';
}

/**
 * 설치대 시트 단계별 texel/world 밀도(칸 64 world = 1x 64px). 지형(1x=1.97)과 밀도가 달라 지형 단계를 그대로 따르면
 * DPR1 노트북(물리 1.6 px/world)에서 1x 설치대가 1.6배 확대돼 흐려진다. 그래서 화면 밀도로 따로 고른다.
 */
export const PAD_TIER_DENSITY: Readonly<Record<TerrainTier, number>> = { 1: 1, 2: 2, 3: 3 };

/** 화면 밀도(물리 px/world)에 맞는 설치대 시트 단계. 수요를 모르면(0) 고밀도 여부로 1x/2x를 고른다. */
export function pickPadTier(demand: number, high: boolean, has3x: boolean): TerrainTier {
  if (!(demand > 0)) return high ? 2 : 1;
  const need = demand / 1.03;
  if (need <= PAD_TIER_DENSITY[1]) return 1;
  if (need <= PAD_TIER_DENSITY[2] || !has3x) return 2;
  return 3;
}

export function padFile(biome: MapBiome, lightTheme: boolean, tier: TerrainTier, biomePads?: Readonly<Record<string, boolean>>): string {
  const prefix = padPrefix(biome, biomePads);
  const suffix = tier === 1 ? '' : `-${tier}x`;
  return lightTheme ? `map/${prefix}-pads${suffix}.webp` : `map/${prefix}-pads-dark${suffix}.webp`;
}

export function padSpecOf(biome: MapBiome, lightTheme: boolean, tier: TerrainTier, biomePads?: Readonly<Record<string, boolean>>): string {
  return `${padPrefix(biome, biomePads)}:${lightTheme ? 'day' : 'dark'}:${tier}x`;
}

/** 성문 앞·뒤판 파일 경로(3x는 접미사 없음, 1x/2x는 -1x/-2x, 야간은 -dark). */
export function gateFile(side: 'back' | 'front', lightTheme: boolean, tier: TerrainTier): string {
  const tone = lightTheme ? '' : '-dark';
  const suffix = tier === 3 ? '' : `-${tier}x`;
  return `map/gate-${side}${tone}${suffix}.webp`;
}

export function gateSpecOf(lightTheme: boolean, tier: TerrainTier): string {
  return `${lightTheme ? 'day' : 'dark'}:${tier}x`;
}

/** 메타에 단계·테마별 성문 배치가 있으면 그것을, 없으면 기본 gateBack/gateFront를 돌려준다. */
export function gateLayerMeta(meta: MapV2Meta, lightTheme: boolean, tier: TerrainTier): MapV2GateTierMeta {
  const tone = lightTheme ? 'day' : 'dark';
  const key = `${tier}x` as const;
  return meta.gates?.[tone]?.[key]
    ?? meta.gates?.[tone]?.['3x']
    ?? meta.gates?.day?.[key]
    ?? { back: meta.gateBack, front: meta.gateFront };
}

export function loadAsyncImage(url: string): Promise<HTMLImageElement> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    timer = setTimeout(() => {
      img.src = '';
      reject(new Error(`image timeout: ${url}`));
    }, 10000);
    img.decoding = 'async';
    img.src = url;
    if (typeof img.decode === 'function') {
      img.decode().then(() => resolve(img), () => {
        if (img.complete && img.naturalWidth > 0) resolve(img);
        else reject(new Error(`image decode failed: ${url}`));
      });
      return;
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image load failed: ${url}`));
  }).finally(() => clearTimeout(timer));
}

/** 타워 시트 해상도. 1=1x 프레임, 2=2x, 3=3x(픽셀만 배수, 피벗·좌표 계약은 1x 기준). */
export type SheetDensity = 1 | 2 | 3;
const sheetKeyCache = new Map<string, readonly [string, string, string]>();
export const sheetKey = (id: string, density: SheetDensity | boolean = 1): string => {
  let triple = sheetKeyCache.get(id);
  if (!triple) {
    triple = [`r6.sheet.${id}`, `r6.sheet.${id}.2x`, `r6.sheet.${id}.3x`] as const;
    sheetKeyCache.set(id, triple);
  }
  const d = density === true ? 2 : density === false ? 1 : density;
  return triple[d - 1]!;
};

export interface ModelAtlas {
  frames: Record<string, {
    frame: { x: number; y: number; w: number; h: number };
    spriteSourceSize: { x: number; y: number; w: number; h: number };
    sourceSize: { w: number; h: number };
  }>;
}

export interface ModelJob {
  id: string;
  density: Monster3dDensity;
  retries: number;
  retryAt: number;
  pending?: AbortController;
  ready?: { image: HTMLImageElement; atlas: ModelAtlas };
}

/** 최저 밀도도 한도를 넘는 대장은 GPU에 보내기 전에 축소한다. 잘린 프레임과 원래 칸의 피벗을 함께 보정한다. */
export function fitModelAtlas(image: HTMLImageElement, atlas: ModelAtlas, limit: number) {
  const scale = limit / Math.max(image.width, image.height);
  if (scale >= 1) return image;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const px = (n: number) => Math.round(n * scale);
  for (const { frame, sourceSize, spriteSourceSize } of Object.values(atlas.frames)) {
    frame.w = spriteSourceSize.w = px(frame.x + frame.w) - px(frame.x);
    frame.h = spriteSourceSize.h = px(frame.y + frame.h) - px(frame.y);
    frame.x = px(frame.x);
    frame.y = px(frame.y);
    sourceSize.w = px(sourceSize.w);
    sourceSize.h = px(sourceSize.h);
    spriteSourceSize.x = px(spriteSourceSize.x);
    spriteSourceSize.y = px(spriteSourceSize.y);
  }
  return canvas;
}

/**
 * 각 칸에서 알파가 1이라도 있는 픽셀과 선형 필터용 투명 테두리 1px을 보존한다.
 * 높이가 비슷한 것끼리 한 줄에 놓고 GPU 한도 안에서 가장 작은 직사각형을 택한다.
 * 원래 번호·크기·오프셋을 Phaser trim 정보로 돌려주므로 피벗과 방향 계산은 그대로다.
 */
export function towerAtlasLayout(
  pixels: ImageData, w: number, h: number, count: number, limit: number,
) {
  const { width, height, data } = pixels;
  const cols = width / w;
  if (!Number.isInteger(cols) || Math.ceil(count / cols) * h > height) return null;
  const cells = Array.from({ length: count }, (_, index) => {
    const sx = (index % cols) * w, sy = Math.floor(index / cols) * h;
    let left = w, top = h, right = -1, bottom = -1;
    for (let y = 0; y < h; y++) {
      const row = ((sy + y) * width + sx) * 4 + 3;
      let x = 0;
      while (x < w && !data[row + x * 4]) x++;
      if (x === w) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      bottom = y;
      x = w - 1;
      while (!data[row + x * 4]) x--;
      right = Math.max(right, x);
    }
    const x = Math.max(0, left - 1), y = Math.max(0, top - 1);
    const cw = Math.max(1, Math.min(w, right + 2) - x);
    const ch = Math.max(1, Math.min(h, bottom + 2) - y);
    return { index, sx: sx + x, sy: sy + y, x, y, w: cw, h: ch, dx: 0, dy: 0 };
  }).sort((a, b) => b.h - a.h);

  const arrange = (maxWidth: number) => {
    let x = 0, y = 0, rowHeight = 0, used = 0;
    for (const cell of cells) {
      if (x + cell.w > maxWidth) {
        x = 0;
        y += rowHeight;
      }
      if (!x) rowHeight = cell.h;
      cell.dx = x;
      cell.dy = y;
      x += cell.w;
      used = Math.max(used, x);
    }
    return { width: used, height: y + rowHeight };
  };
  let best = 0, area = width * height;
  for (let span = Math.max(...cells.map(c => c.w)); span <= Math.min(limit, 4096); span += 16) {
    const box = arrange(span);
    if (box.height > limit || box.width * box.height >= area) continue;
    area = box.width * box.height;
    best = span;
  }
  return best ? { ...arrange(best), cells } : null;
}

/** WebGL 업로드 전에 한 번만 재배치한다. 원본과 압축본을 GPU에 동시에 올리지 않는다. */
export function packTowerSheet(image: HTMLImageElement, w: number, h: number, count: number, limit: number) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const layout = towerAtlasLayout(ctx.getImageData(0, 0, image.width, image.height), w, h, count, limit);
  if (!layout) return null;
  canvas.width = layout.width;
  canvas.height = layout.height;
  const frames: Record<string, ModelAtlas['frames'][string] & { trimmed: true }> = {};
  for (const cell of layout.cells) {
    const { index, x, y, dx, dy, sx, sy, w: cw, h: ch } = cell;
    ctx.drawImage(image, sx, sy, cw, ch, dx, dy, cw, ch);
    frames[index] = {
      trimmed: true, frame: { x: dx, y: dy, w: cw, h: ch },
      sourceSize: { w, h }, spriteSourceSize: { x, y, w: cw, h: ch },
    };
  }
  return { canvas, frames };
}

export interface SpeciesCacheEntry {
  atlases: Set<string>;
  rigs: Set<string>;
  m3d: Set<string>;
}

/**
 * 화면 밀도(물리 px/world)를 덮는 가장 작은 시트 해상도. 1x 프레임은 약 1.1 texel/world라
 * 수요가 1.15 이하면 1x, 2.3 이하면 2x, 그 위는 3x(있을 때)를 쓴다. 수요를 모르면 고밀도 여부로 고른다.
 */
export function pickTowerSheetDensity(
  id: string,
  spec: R6Sheet,
  demand: number,
  useHighSheets: boolean,
  maxTextureSize: number,
  failedTowerSheets: ReadonlySet<string>,
): SheetDensity {
  const want: SheetDensity = demand > 0 ? (demand <= 1.15 ? 1 : demand <= 2.3 ? 2 : 3) : useHighSheets ? 2 : 1;
  // 패커의 행·열 수. 구형 몸체는 한 줄, 3x 세트는 6열 2행이다.
  const columns = id.endsWith('-bodies') ? (spec.file3x ? 6 : spec.count) : id.endsWith('-heads') ? 4 : 8;
  const side = Math.max(columns * spec.width, Math.ceil(spec.count / columns) * spec.height);
  if (want === 3 && side * 3 <= maxTextureSize && spec.file3x && !failedTowerSheets.has(sheetKey(id, 3))) return 3;
  if (want >= 2 && side * 2 <= maxTextureSize && spec.file2x && !failedTowerSheets.has(sheetKey(id, 2))) return 2;
  return 1;
}

/** 최근 사용하지 않은 미활성 종족 아틀라스·리그·3D 텍스처 캐시를 LRU 순으로 회수한다. */
export function evictSpeciesCaches(
  scene: Phaser.Scene,
  speciesOrder: Map<Species, number>,
  speciesKeys: Map<Species, SpeciesCacheEntry>,
  requested: Set<string>,
  jobs: Map<string, ModelJob>,
  retired: Set<string>,
  activeSpecies: ReadonlySet<Species>,
  maxCached = 3,
  onBeforeEvict?: (species: Species) => void,
): Species[] {
  if (speciesOrder.size <= maxCached) return [];
  const candidates = [...speciesOrder.keys()]
    .filter(sp => !activeSpecies.has(sp))
    .sort((a, b) => (speciesOrder.get(a) ?? 0) - (speciesOrder.get(b) ?? 0));
  const spinePlugin = scene.spine as unknown as {
    atlasCache?: { remove?: (k: string) => void };
    skeletonDataCache?: { remove?: (k: string) => void };
  } | undefined;
  const evicted: Species[] = [];
  for (const sp of candidates) {
    if (speciesOrder.size <= maxCached) break;
    onBeforeEvict?.(sp);
    const keys = speciesKeys.get(sp);
    if (keys) {
      const usedElsewhere = (kind: 'atlases' | 'rigs', keyStr: string) => {
        for (const [otherSp, otherKeys] of speciesKeys) {
          if (otherSp !== sp && otherKeys[kind].has(keyStr)) return true;
        }
        return false;
      };
      for (const aKey of keys.atlases) {
        if (usedElsewhere('atlases', aKey)) continue;
        requested.delete(aKey);
        spinePlugin?.atlasCache?.remove?.(aKey);
        scene.cache?.text?.remove?.(aKey);
        if (scene.textures?.getTextureKeys && scene.textures?.remove) {
          for (const texKey of scene.textures.getTextureKeys()) {
            if (texKey.startsWith(`${aKey}!`)) scene.textures.remove(texKey);
          }
        }
      }
      for (const mKey of keys.m3d) {
        jobs.get(mKey)?.pending?.abort();
        jobs.delete(mKey);
        retired.delete(mKey);
        if (scene.textures?.exists?.(mKey)) scene.textures.remove(mKey);
      }
      const spPrefix = `r6.m3d.${sp}-`;
      for (const rKey of retired) {
        if (!rKey.startsWith(spPrefix)) continue;
        jobs.get(rKey)?.pending?.abort();
        jobs.delete(rKey);
        if (scene.textures?.exists?.(rKey)) scene.textures.remove(rKey);
        retired.delete(rKey);
      }
      for (const rKey of keys.rigs) {
        if (usedElsewhere('rigs', rKey)) continue;
        requested.delete(rKey);
        scene.cache?.json?.remove?.(rKey);
        for (const aKey of keys.atlases) {
          spinePlugin?.skeletonDataCache?.remove?.(`${rKey}\0${aKey}`);
        }
      }
    }
    speciesKeys.delete(sp);
    speciesOrder.delete(sp);
    evicted.push(sp);
  }
  return evicted;
}

/** 3D 프리렌더 몬스터 이미지·아틀라스 JSON을 비동기 적재·디코딩해 job.ready에 적재한다. */
export async function fetchModelJob(base: string, job: ModelJob): Promise<void> {
  const sheet = monster3dMeta(job.id)![job.density]!;
  const controller = new AbortController();
  job.pending = controller;
  const timer = setTimeout(() => controller.abort(), 10000);
  const read = async (path: string) => {
    const response = await fetch(base + path, { signal: controller.signal });
    if (!response.ok) throw Error(path);
    return response;
  };
  try {
    const [blob, atlas] = await Promise.all([
      read(sheet.image).then(r => r.blob()),
      read(sheet.atlas).then(r => r.json() as Promise<ModelAtlas>),
    ]);
    if (!atlas.frames?.['walk.s.0']) throw Error(sheet.atlas);
    const url = URL.createObjectURL(blob);
    try {
      const image = await loadAsyncImage(url);
      if (!controller.signal.aborted) job.ready = { image, atlas };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    controller.abort();
    // 낮은 밀도부터 다시 시도한다. 최저 밀도도 끊겼으면 표시 중인 대역을 유지하고 간격을 늘린다.
    if (job.density !== 'lo') job.density = 'lo';
    else job.retryAt = performance.now() + Math.min(10000, 500 * 2 ** job.retries++);
  } finally {
    clearTimeout(timer);
    delete job.pending;
  }
}
