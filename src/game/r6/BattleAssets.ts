import type Phaser from 'phaser';
import type { Enemy, RunState } from '../../domain/types';
import { R6_TOWERS, SPECIES, type EntityId, type R6TowerId, type Species } from '../../contracts/balanceV2';
import type { GameContext } from '../../domain/context';
import { previewR6Wave } from '../../domain/r6Mixer';
import elf from './monsters/elf.json';
import human from './monsters/human.json';
import insect from './monsters/insect.json';
import machine from './monsters/machine.json';
import stone from './monsters/stone.json';
import { biomeForGrade, type MapBiome } from './mapPhase';
import { r6Pad } from './mapProjection';
import { MONSTER3D_FALLBACK, monster3dDisplayScale, monster3dKey, monster3dMeta, monster3dSheetDensity, monster3dWavePlan, pickMonster3dDensity, planWaveMonster3dDensity, type Monster3dDensity, type Monster3dMeta } from './monsters3d';
import { monsterPackSchema, r6ManifestSchema, r6TowerPackSchema, towerPackPath, type R6Manifest, type R6Sheet } from './manifest';
import { pickVfx3dDensity, type Vfx3dDensity } from './vfxTiming';

const BASE = 'assets/r6/';
const MANIFEST_KEY = 'r6.manifest';
export const R6_GROUND_KEY = 'r6.ground';
const R6_GROUND_ALT_KEY = 'r6.ground.alt';
export const R6_PAD_KEY = 'r6.map.pad';
const R6_PAD_ALT_KEY = 'r6.map.pad.alt';
export const R6_GATE_BACK_KEY = 'r6.gate.back';
const R6_GATE_BACK_ALT_KEY = 'r6.gate.back.alt';
export const R6_GATE_FRONT_KEY = 'r6.gate.front';
const R6_GATE_FRONT_ALT_KEY = 'r6.gate.front.alt';
export const R6_AURA_KEY = 'r6.map.aura';
export const R6_MAP_FX_KEY = 'r6.map.fx';
export const R6_MAP_META_KEY = 'r6.map.v2meta';
export const R6_VFX_ATLAS_KEY = 'r6.vfx.atlas';
/** 3D 프리렌더 이펙트 플립북 아틀라스(tools/r6/vfx3d). 고밀도가 실리면 저밀도 대신 그것을 쓴다. */
export const R6_VFX3D_KEYS: Readonly<Record<Vfx3dDensity, string>> = { hi: 'r6.vfx3d.hi', lo: 'r6.vfx3d.lo' };
const MODEL_PIPELINE_SIZE = 4;
const TOWER_LRU_GRACE_MS = 30_000;
const TOWER_VRAM_SOFT_CAP_BYTES = 36 * 1024 * 1024;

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

function terrainFile(biome: MapBiome, lightTheme: boolean, tier: TerrainTier): string {
  return `map/${biome}-${lightTheme ? 'day' : 'dark'}-${tier}x.webp`;
}

function terrainSpec(biome: MapBiome, lightTheme: boolean, tier: TerrainTier): string {
  return `${biome}:${lightTheme ? 'day' : 'dark'}:${tier}x`;
}

function padPrefix(biome: MapBiome, biomePads?: Readonly<Record<string, boolean>>): string {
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

function padFile(biome: MapBiome, lightTheme: boolean, tier: TerrainTier, biomePads?: Readonly<Record<string, boolean>>): string {
  const prefix = padPrefix(biome, biomePads);
  const suffix = tier === 1 ? '' : `-${tier}x`;
  return lightTheme ? `map/${prefix}-pads${suffix}.webp` : `map/${prefix}-pads-dark${suffix}.webp`;
}

function padSpecOf(biome: MapBiome, lightTheme: boolean, tier: TerrainTier, biomePads?: Readonly<Record<string, boolean>>): string {
  return `${padPrefix(biome, biomePads)}:${lightTheme ? 'day' : 'dark'}:${tier}x`;
}

/** 성문 앞·뒤판 파일 경로(3x는 접미사 없음, 1x/2x는 -1x/-2x, 야간은 -dark). */
export function gateFile(side: 'back' | 'front', lightTheme: boolean, tier: TerrainTier): string {
  const tone = lightTheme ? '' : '-dark';
  const suffix = tier === 3 ? '' : `-${tier}x`;
  return `map/gate-${side}${tone}${suffix}.webp`;
}

function gateSpecOf(lightTheme: boolean, tier: TerrainTier): string {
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

function loadAsyncImage(url: string): Promise<HTMLImageElement> {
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
type SheetDensity = 1 | 2 | 3;
const sheetKeyCache = new Map<string, readonly [string, string, string]>();
const sheetKey = (id: string, density: SheetDensity | boolean = 1): string => {
  let triple = sheetKeyCache.get(id);
  if (!triple) {
    triple = [`r6.sheet.${id}`, `r6.sheet.${id}.2x`, `r6.sheet.${id}.3x`] as const;
    sheetKeyCache.set(id, triple);
  }
  const d = density === true ? 2 : density === false ? 1 : density;
  return triple[d - 1]!;
};
const SPECIES_SET = new Set<string>(SPECIES);
const atlasKey = (id: string) => `r6.atlas.${id}`;
const rigKey = (id: string) => `r6.rig.${id}`;
export const HANGAR_FLIGHT = 'hangar-flight';
type SpeciesPack = NonNullable<R6Manifest['species'][Species]>;
const catalogs = { elf, human, insect, machine, stone };
const monsterPacks = new Map(SPECIES.map(species => [species, monsterPackSchema.parse(catalogs[species])]));

type EnemyRef = { faction?: string; entityId?: string | undefined };

interface ModelAtlas {
  frames: Record<string, {
    frame: { x: number; y: number; w: number; h: number };
    spriteSourceSize: { x: number; y: number; w: number; h: number };
    sourceSize: { w: number; h: number };
  }>;
}

interface ModelJob {
  id: string;
  density: Monster3dDensity;
  retries: number;
  retryAt: number;
  pending?: AbortController;
  ready?: { image: HTMLImageElement; atlas: ModelAtlas };
}

/** 최저 밀도도 한도를 넘는 대장은 GPU에 보내기 전에 축소한다. 잘린 프레임과 원래 칸의 피벗을 함께 보정한다. */
function fitModelAtlas(image: HTMLImageElement, atlas: ModelAtlas, limit: number) {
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
function packTowerSheet(image: HTMLImageElement, w: number, h: number, count: number, limit: number) {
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

export class R6BattleAssets {
  private readonly maxTextureSize: number;
  private readonly jobs = new Map<string, ModelJob>();
  private readonly retired = new Set<string>();
  private terrainRetryAt = 0;
  private terrainFailures = 0;
  manifest: R6Manifest | null = null;
  /** 적을 대역으로 그리는 중이면 새 파일이 준비됐을 때만 Spine으로 교체한다. */
  revision = 0;
  private readonly requested = new Set<string>();
  private readonly baseTowerSheets = new Set<string>();
  private readonly stagedTowerSheets = new Set<string>();
  private readonly failedTowerSheets = new Set<string>();
  private readonly sheetLastUsed = new Map<string, number>();
  private readonly sheetVramBytes = new Map<string, number>();
  private readonly speciesOrder = new Map<Species, number>();
  private readonly speciesKeys = new Map<Species, { atlases: Set<string>; rigs: Set<string>; m3d: Set<string> }>();
  private speciesTouchSeq = 0;
  private lastKeepNowMs = 0;
  private currentTerrainKey = R6_GROUND_KEY;
  private currentTerrainSpec = '';
  private terrainSwapSeq = 0;
  private cancelPendingTerrainSwap: (() => void) | null = null;
  private currentPadKey = R6_PAD_KEY;
  private currentPadSpec = '';
  private currentGateBackKey = R6_GATE_BACK_KEY;
  private currentGateFrontKey = R6_GATE_FRONT_KEY;
  private currentGateSpec = '';
  private currentGateTier: TerrainTier = 3;
  private pendingSwapSig = '';
  /** 화면의 물리 px/world. BattleScene.layout()이 갱신한다(0이면 아직 모름). */
  private terrainDemand = 0;
  private currentBiome: MapBiome = 'meadow';
  private currentLight = true;
  private cachedDensityCheckDemand = -1;
  private cachedDensityCheckHigh = false;
  private cachedDensityCheckHasMeta = false;
  private cachedDensityCheckBiome: MapBiome = 'meadow';
  private cachedDensityCheckLight = true;
  private cachedDensityCheckSpec = '';
  private cachedDensityCheckPadSpec = '';
  private cachedDensityCheckGateSpec = '';
  private cachedDensityChanged = false;
  private lastLruSweepMs = -Infinity;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly useHighSheets: () => boolean,
    private readonly SpriteSheetFile?: typeof Phaser.Loader.FileTypes.SpriteSheetFile,
  ) {
    const renderer = scene.renderer as Phaser.Renderer.WebGL.WebGLRenderer | undefined;
    this.maxTextureSize = renderer?.getMaxTextureSize?.() || 4096;
    scene.load.on('loaderror', (file: Phaser.Loader.File) => {
      if (!file.key.startsWith('r6.sheet.')) return;
      this.stagedTowerSheets.delete(file.key);
      this.sheetVramBytes.delete(file.key);
      this.failedTowerSheets.add(file.key);
    });
  }

  get mapMeta(): MapV2Meta | null {
    const raw = this.scene.cache?.json?.get(R6_MAP_META_KEY) as MapV2Meta | undefined;
    return raw && typeof raw.gatePlaneY === 'number' ? raw : null;
  }

  get loadedGateTier(): TerrainTier {
    return this.currentGateTier;
  }

  preload(mapId: string, owned: readonly string[], grade = 3, lightTheme = true) {
    const { load } = this.scene;
    if (mapId === 'garden_u') {
      const biome = biomeForGrade(grade);
      // 메타를 읽기 전이라 3x 여부를 모른다. 1x/2x로 시작하고 layout()이 수요를 알려 주면 3x로 올린다.
      const tier: TerrainTier = this.useHighSheets() && this.maxTextureSize >= 2048 ? 2 : 1;
      const high = tier >= 2;
      this.currentBiome = biome;
      this.currentLight = lightTheme;
      this.currentTerrainKey = R6_GROUND_KEY;
      this.currentTerrainSpec = terrainSpec(biome, lightTheme, tier);
      this.currentPadKey = R6_PAD_KEY;
      this.currentPadSpec = padSpecOf(biome, lightTheme, tier);
      this.currentGateBackKey = R6_GATE_BACK_KEY;
      this.currentGateFrontKey = R6_GATE_FRONT_KEY;
      this.currentGateTier = tier;
      this.currentGateSpec = gateSpecOf(lightTheme, tier);
      load.once(`filecomplete-json-${R6_MAP_META_KEY}`, (_k: string, _t: string, raw: unknown) => {
        const meta = raw as MapV2Meta | undefined;
        if (!meta?.fxAtlas) return;
        this.queueFxAtlas(meta.fxAtlas);
      });
      load.json(R6_MAP_META_KEY, BASE + 'map/map-v2-meta.json');
      // 느린 첫 요청 한 건 때문에 장면 생성까지 여러 번 기다리지 않는다. 이후 재시도는 비동기 교체 경로가 맡는다.
      const retries = load.maxRetries;
      load.maxRetries = 0;
      load.image(R6_GROUND_KEY, BASE + terrainFile(biome, lightTheme, tier), { responseType: 'blob', timeout: 2000 });
      load.maxRetries = retries;
      const padScale = high ? 2 : 1;
      load.spritesheet(R6_PAD_KEY, BASE + padFile(biome, lightTheme, tier), {
        frameWidth: r6Pad.size[0]! * padScale, frameHeight: r6Pad.size[1]! * padScale,
      });
      load.image(R6_GATE_BACK_KEY, BASE + gateFile('back', lightTheme, tier));
      load.image(R6_GATE_FRONT_KEY, BASE + gateFile('front', lightTheme, tier));
      load.spritesheet(R6_AURA_KEY, BASE + 'map/wave-aura.webp', { frameWidth: 128, frameHeight: 128 });
    }
    load.image(R6_VFX_ATLAS_KEY, BASE + 'vfx/vfx-atlas.webp');
    // 화면 밀도를 아직 모른다: 고해상도 화면이면 고밀도, 아니면 저밀도로 시작하고 layout()이 수요를 알려 주면 올린다.
    this.queueVfx3d(pickVfx3dDensity(0, this.useHighSheets()));
    load.once(`filecomplete-json-${MANIFEST_KEY}`, (_key: string, _type: string, data: unknown) => {
      const result = r6ManifestSchema.safeParse(data);
      if (!result.success) return;
      this.manifest = result.data;
      const map = this.manifest.maps[mapId];
      if (map && mapId !== 'garden_u') load.image(R6_GROUND_KEY, BASE + map);
      for (const id of R6_TOWERS) if (owned.includes(id)) this.queueTowerIcon(id);
    });
    load.json(MANIFEST_KEY, BASE + 'manifest-v2.json');
  }

  private queueFxAtlas(fxAtlas: MapFxAtlasMeta) {
    const { load, textures } = this.scene;
    if (textures.exists(R6_MAP_FX_KEY) || this.requested.has(R6_MAP_FX_KEY)) return;
    this.requested.add(R6_MAP_FX_KEY);
    load.once(`filecomplete-image-${R6_MAP_FX_KEY}`, () => {
      const tex = textures.get(R6_MAP_FX_KEY);
      if (!tex || typeof tex.add !== 'function') return;
      for (const [name, rect] of Object.entries(fxAtlas.frames)) {
        if (!tex.has?.(name)) tex.add(name, 0, rect[0], rect[1], rect[2], rect[3]);
      }
    });
    load.image(R6_MAP_FX_KEY, BASE + 'map/' + fxAtlas.file);
    if (!load.isLoading()) load.start();
  }

  /** 화면 밀도(물리 px/world)를 알린다. 지형 단계가 바뀌면 다음 update에서 교체한다. */
  setTerrainDemand(physPerWorld: number) {
    this.terrainDemand = Number.isFinite(physPerWorld) && physPerWorld > 0 ? physPerWorld : 0;
    // 이펙트 플립북: 저밀도로 시작했는데 화면이 커서 확대 흐림이 생기면 고밀도를 더 싣는다(내리지는 않는다).
    if (pickVfx3dDensity(this.terrainDemand, this.useHighSheets()) === 'hi' && !this.requested.has(R6_VFX3D_KEYS.hi)) {
      this.queueVfx3d('hi');
      const { load } = this.scene;
      if (this.requested.has(R6_VFX3D_KEYS.hi) && load && !load.isLoading()) load.start();
    }
  }

  /** 이펙트 플립북 아틀라스 한 밀도를 싣는다(고밀도가 이미 있으면 저밀도는 싣지 않는다). */
  private queueVfx3d(density: Vfx3dDensity) {
    if (density === 'lo' && this.requested.has(R6_VFX3D_KEYS.hi)) return;
    const key = R6_VFX3D_KEYS[density];
    const load = this.scene.load as Partial<Phaser.Loader.LoaderPlugin> | undefined;
    if (typeof load?.atlas !== 'function') return; // 적재기가 없는 시험용 장면
    this.queue(key, () => load.atlas!(key, `${BASE}vfx/vfx3d-${density}.webp`, `${BASE}vfx/vfx3d-${density}.json`));
  }

  private terrainTier(biome: MapBiome, lightTheme: boolean): TerrainTier {
    const meta = this.mapMeta;
    const has3x = Boolean(meta?.terrains?.[`${biome}-${lightTheme ? 'day' : 'dark'}`]?.['3x']);
    const tier = pickTerrainTier(this.terrainDemand, this.useHighSheets(), has3x && this.maxTextureSize >= 3072);
    return this.maxTextureSize < 2048 ? 1 : tier;
  }

  /** 첫 지형 요청이 실패해도 투영 좌표는 유지하고 다음 update에서 진짜 지형을 다시 받는다. */
  retryMissingGround() {
    this.currentTerrainSpec = 'missing';
  }

  /** 화면 밀도 변화로 현재 적재된 지형·설치대·성문 단계와 요구 단계가 어긋났는지 반환한다. */
  terrainDensityChanged(): boolean {
    if (!this.currentTerrainSpec) return false;
    if (this.terrainRetryAt > 0 && performance.now() < this.terrainRetryAt) return false;
    const high = this.useHighSheets();
    const meta = this.mapMeta;
    const hasMeta = meta !== null;
    const { currentBiome: biome, currentLight: light } = this;
    if (
      this.cachedDensityCheckDemand === this.terrainDemand
      && this.cachedDensityCheckHigh === high
      && this.cachedDensityCheckHasMeta === hasMeta
      && this.cachedDensityCheckBiome === biome
      && this.cachedDensityCheckLight === light
      && this.cachedDensityCheckSpec === this.currentTerrainSpec
      && this.cachedDensityCheckPadSpec === this.currentPadSpec
      && this.cachedDensityCheckGateSpec === this.currentGateSpec
    ) {
      return this.cachedDensityChanged;
    }
    this.cachedDensityCheckDemand = this.terrainDemand;
    this.cachedDensityCheckHigh = high;
    this.cachedDensityCheckHasMeta = hasMeta;
    this.cachedDensityCheckBiome = biome;
    this.cachedDensityCheckLight = light;
    this.cachedDensityCheckSpec = this.currentTerrainSpec;
    this.cachedDensityCheckPadSpec = this.currentPadSpec;
    this.cachedDensityCheckGateSpec = this.currentGateSpec;
    const gateChanged = Boolean(meta?.gates)
      && this.currentGateSpec !== gateSpecOf(light, this.gateTier(light));
    this.cachedDensityChanged = this.currentTerrainSpec !== terrainSpec(biome, light, this.terrainTier(biome, light))
      || this.currentPadSpec !== padSpecOf(biome, light, this.padTier(biome, light), meta?.biomePads)
      || gateChanged;
    return this.cachedDensityChanged;
  }

  private gateTier(lightTheme: boolean): TerrainTier {
    const meta = this.mapMeta;
    const tone = lightTheme ? 'day' : 'dark';
    const has3x = Boolean(meta?.gates?.[tone]?.['3x']);
    const tier = pickTerrainTier(this.terrainDemand, this.useHighSheets(), has3x && this.maxTextureSize >= 2048);
    return this.maxTextureSize < 1024 ? 1 : tier;
  }

  private padTier(biome: MapBiome, lightTheme: boolean): TerrainTier {
    const meta = this.mapMeta;
    const has3x = Boolean(meta?.pads?.[padFile(biome, lightTheme, 3, meta.biomePads).slice(4)]);
    return pickPadTier(this.terrainDemand, this.useHighSheets(), has3x);
  }

  /** 주간/야간 또는 1x/2x/3x 지형·설치대·성문을 비동기 교체하고 이전 텍스처를 먼저 해제해 VRAM 스왑 피크를 억제한다. */
  swapMapTheme(
    grade: number,
    lightTheme: boolean,
    onSwapped: (groundKey: string, padKey: string, gateBackKey?: string, gateFrontKey?: string, gateTier?: TerrainTier) => void,
  ) {
    const biome = biomeForGrade(grade);
    this.currentBiome = biome;
    this.currentLight = lightTheme;
    const tier = this.terrainTier(biome, lightTheme);
    const padTier = this.padTier(biome, lightTheme);
    const hasGateVariants = Boolean(this.mapMeta?.gates);
    const gTier = hasGateVariants ? this.gateTier(lightTheme) : this.currentGateTier;
    const spec = terrainSpec(biome, lightTheme, tier);
    const pSpec = padSpecOf(biome, lightTheme, padTier, this.mapMeta?.biomePads);
    const gSpec = hasGateVariants ? gateSpecOf(lightTheme, gTier) : this.currentGateSpec;
    const swapSig = `${spec}|${pSpec}|${gSpec}`;
    if (swapSig === this.pendingSwapSig) return;
    if (spec === this.currentTerrainSpec && pSpec === this.currentPadSpec && gSpec === this.currentGateSpec) {
      if (this.cancelPendingTerrainSwap) {
        this.cancelPendingTerrainSwap();
        this.cancelPendingTerrainSwap = null;
        this.pendingSwapSig = '';
        this.terrainSwapSeq++;
      }
      return;
    }
    this.cancelPendingTerrainSwap?.();
    this.cancelPendingTerrainSwap = null;

    const seq = ++this.terrainSwapSeq;
    const { load, textures } = this.scene;
    const nextKey = this.currentTerrainKey === R6_GROUND_KEY ? R6_GROUND_ALT_KEY : R6_GROUND_KEY;
    const needPadSwap = pSpec !== this.currentPadSpec;
    const nextPadKey = needPadSwap
      ? (this.currentPadKey === R6_PAD_KEY ? R6_PAD_ALT_KEY : R6_PAD_KEY)
      : this.currentPadKey;
    const needGateSwap = hasGateVariants && gSpec !== this.currentGateSpec;
    const nextGateBackKey = needGateSwap
      ? (this.currentGateBackKey === R6_GATE_BACK_KEY ? R6_GATE_BACK_ALT_KEY : R6_GATE_BACK_KEY)
      : this.currentGateBackKey;
    const nextGateFrontKey = needGateSwap
      ? (this.currentGateFrontKey === R6_GATE_FRONT_KEY ? R6_GATE_FRONT_ALT_KEY : R6_GATE_FRONT_KEY)
      : this.currentGateFrontKey;
    this.pendingSwapSig = swapSig;

    const texMgr = textures as unknown as {
      exists: (k: string) => boolean;
      remove: (k: string) => void;
      addImage?: (k: string, src: HTMLImageElement) => unknown;
      addSpriteSheet?: (k: string, src: HTMLImageElement, cfg: { frameWidth: number; frameHeight: number }) => unknown;
    };
    const canOffThread = typeof Image === 'function'
      && typeof texMgr.addImage === 'function'
      && typeof texMgr.addSpriteSheet === 'function';

    if (canOffThread) {
      let aborted = false;
      this.cancelPendingTerrainSwap = () => { aborted = true; };
      const terrainUrl = BASE + terrainFile(biome, lightTheme, tier);
      const padUrl = BASE + padFile(biome, lightTheme, padTier, this.mapMeta?.biomePads);
      const gateBackUrl = BASE + gateFile('back', lightTheme, gTier);
      const gateFrontUrl = BASE + gateFile('front', lightTheme, gTier);
      const terrainPromise = loadAsyncImage(terrainUrl);
      const padPromise = needPadSwap ? loadAsyncImage(padUrl) : Promise.resolve<HTMLImageElement | null>(null);
      const gateBackPromise = needGateSwap ? loadAsyncImage(gateBackUrl) : Promise.resolve<HTMLImageElement | null>(null);
      const gateFrontPromise = needGateSwap ? loadAsyncImage(gateFrontUrl) : Promise.resolve<HTMLImageElement | null>(null);
      void Promise.all([terrainPromise, padPromise, gateBackPromise, gateFrontPromise]).then(
        ([terrainImg, padImg, gateBackImg, gateFrontImg]) => {
          if (aborted || seq !== this.terrainSwapSeq || this.pendingSwapSig !== swapSig || this.scene.sys?.isActive?.() === false) {
            if (seq === this.terrainSwapSeq) {
              this.pendingSwapSig = '';
              this.cancelPendingTerrainSwap = null;
            }
            return;
          }
          this.terrainFailures = this.terrainRetryAt = 0;
          this.cancelPendingTerrainSwap = null;
          const prevKey = this.currentTerrainKey;
          const prevPadKey = this.currentPadKey;
          const prevGateBackKey = this.currentGateBackKey;
          const prevGateFrontKey = this.currentGateFrontKey;
          if (prevKey !== nextKey && texMgr.exists(prevKey)) texMgr.remove(prevKey);
          if (needPadSwap && prevPadKey !== nextPadKey && texMgr.exists(prevPadKey)) texMgr.remove(prevPadKey);
          if (needGateSwap && prevGateBackKey !== nextGateBackKey && texMgr.exists(prevGateBackKey)) texMgr.remove(prevGateBackKey);
          if (needGateSwap && prevGateFrontKey !== nextGateFrontKey && texMgr.exists(prevGateFrontKey)) texMgr.remove(prevGateFrontKey);
          if (texMgr.exists(nextKey)) texMgr.remove(nextKey);
          texMgr.addImage!(nextKey, terrainImg);
          if (needPadSwap && padImg) {
            if (texMgr.exists(nextPadKey)) texMgr.remove(nextPadKey);
            const padScale = padTier;
            texMgr.addSpriteSheet!(nextPadKey, padImg, {
              frameWidth: r6Pad.size[0]! * padScale,
              frameHeight: r6Pad.size[1]! * padScale,
            });
          }
          if (needGateSwap && gateBackImg && gateFrontImg) {
            if (texMgr.exists(nextGateBackKey)) texMgr.remove(nextGateBackKey);
            if (texMgr.exists(nextGateFrontKey)) texMgr.remove(nextGateFrontKey);
            texMgr.addImage!(nextGateBackKey, gateBackImg);
            texMgr.addImage!(nextGateFrontKey, gateFrontImg);
          }
          this.currentTerrainKey = nextKey;
          this.currentTerrainSpec = spec;
          this.currentPadKey = nextPadKey;
          this.currentPadSpec = pSpec;
          if (needGateSwap) {
            this.currentGateBackKey = nextGateBackKey;
            this.currentGateFrontKey = nextGateFrontKey;
            this.currentGateSpec = gSpec;
            this.currentGateTier = gTier;
          }
          this.pendingSwapSig = '';
          if (needGateSwap) {
            onSwapped(nextKey, nextPadKey, nextGateBackKey, nextGateFrontKey, gTier);
          } else {
            onSwapped(nextKey, nextPadKey);
          }
        },
        () => {
          if (seq === this.terrainSwapSeq) {
            this.terrainRetryAt = performance.now() + Math.min(8000, 500 * 2 ** this.terrainFailures++);
            this.pendingSwapSig = '';
            this.cancelPendingTerrainSwap = null;
          }
        },
      );
      return;
    }

    if (textures.exists(nextKey)) textures.remove(nextKey);
    if (needPadSwap && textures.exists(nextPadKey)) textures.remove(nextPadKey);
    if (needGateSwap && textures.exists(nextGateBackKey)) textures.remove(nextGateBackKey);
    if (needGateSwap && textures.exists(nextGateFrontKey)) textures.remove(nextGateFrontKey);

    let pendingCount = 1 + (needPadSwap ? 1 : 0) + (needGateSwap ? 2 : 0);
    const terrainEvent = `filecomplete-image-${nextKey}`;
    const padEvent = `filecomplete-spritesheet-${nextPadKey}`;
    const gateBackEvent = `filecomplete-image-${nextGateBackKey}`;
    const gateFrontEvent = `filecomplete-image-${nextGateFrontKey}`;
    const cleanupPending = () => {
      load.off?.('loaderror', onFileError);
      load.off?.(terrainEvent, commitIfReady);
      if (needPadSwap) load.off?.(padEvent, commitIfReady);
      if (needGateSwap) {
        load.off?.(gateBackEvent, commitIfReady);
        load.off?.(gateFrontEvent, commitIfReady);
      }
      if (seq === this.terrainSwapSeq) {
        if (nextKey !== this.currentTerrainKey && textures.exists(nextKey)) textures.remove(nextKey);
        if (needPadSwap && nextPadKey !== this.currentPadKey && textures.exists(nextPadKey)) textures.remove(nextPadKey);
        if (needGateSwap && nextGateBackKey !== this.currentGateBackKey && textures.exists(nextGateBackKey)) textures.remove(nextGateBackKey);
        if (needGateSwap && nextGateFrontKey !== this.currentGateFrontKey && textures.exists(nextGateFrontKey)) textures.remove(nextGateFrontKey);
      }
    };
    const onFileError = (file: Phaser.Loader.File) => {
      const match = file.key === nextKey
        || (needPadSwap && file.key === nextPadKey)
        || (needGateSwap && (file.key === nextGateBackKey || file.key === nextGateFrontKey));
      if (!match) return;
      if (seq === this.terrainSwapSeq) {
        this.pendingSwapSig = '';
        this.cancelPendingTerrainSwap = null;
      }
      cleanupPending();
    };
    const commitIfReady = () => {
      pendingCount--;
      if (pendingCount > 0) return;
      load.off?.('loaderror', onFileError);
      if (seq !== this.terrainSwapSeq || this.pendingSwapSig !== swapSig || this.scene.sys?.isActive?.() === false) {
        if (seq === this.terrainSwapSeq) {
          this.pendingSwapSig = '';
          this.cancelPendingTerrainSwap = null;
        }
        cleanupPending();
        return;
      }
      this.cancelPendingTerrainSwap = null;
      const prevKey = this.currentTerrainKey;
      const prevPadKey = this.currentPadKey;
      const prevGateBackKey = this.currentGateBackKey;
      const prevGateFrontKey = this.currentGateFrontKey;
      this.currentTerrainKey = nextKey;
      this.currentTerrainSpec = spec;
      this.currentPadKey = nextPadKey;
      this.currentPadSpec = pSpec;
      if (needGateSwap) {
        this.currentGateBackKey = nextGateBackKey;
        this.currentGateFrontKey = nextGateFrontKey;
        this.currentGateSpec = gSpec;
        this.currentGateTier = gTier;
      }
      this.pendingSwapSig = '';
      if (needGateSwap) {
        onSwapped(nextKey, nextPadKey, nextGateBackKey, nextGateFrontKey, gTier);
      } else {
        onSwapped(nextKey, nextPadKey);
      }
      if (prevKey !== nextKey && textures.exists(prevKey)) textures.remove(prevKey);
      if (needPadSwap && prevPadKey !== nextPadKey && textures.exists(prevPadKey)) textures.remove(prevPadKey);
      if (needGateSwap && prevGateBackKey !== nextGateBackKey && textures.exists(prevGateBackKey)) textures.remove(prevGateBackKey);
      if (needGateSwap && prevGateFrontKey !== nextGateFrontKey && textures.exists(prevGateFrontKey)) textures.remove(prevGateFrontKey);
    };

    this.cancelPendingTerrainSwap = () => { cleanupPending(); };
    load.on('loaderror', onFileError);
    load.once(terrainEvent, commitIfReady);
    load.image(nextKey, BASE + terrainFile(biome, lightTheme, tier));
    if (needPadSwap) {
      const padScale = padTier;
      load.once(padEvent, commitIfReady);
      load.spritesheet(nextPadKey, BASE + padFile(biome, lightTheme, padTier, this.mapMeta?.biomePads), {
        frameWidth: r6Pad.size[0]! * padScale, frameHeight: r6Pad.size[1]! * padScale,
      });
    }
    if (needGateSwap) {
      load.once(gateBackEvent, commitIfReady);
      load.once(gateFrontEvent, commitIfReady);
      load.image(nextGateBackKey, BASE + gateFile('back', lightTheme, gTier));
      load.image(nextGateFrontKey, BASE + gateFile('front', lightTheme, gTier));
    }
    if (!load.isLoading()) load.start();
  }

  towerUnlocked(id: R6TowerId, onReady: () => void) {
    if (!this.queueTowerIcon(id)) return;
    const { load } = this.scene;
    load.once('complete', onReady);
    if (!load.isLoading()) load.start();
  }

  private queueTowerIcon(id: R6TowerId) {
    const { manifest, scene: { load } } = this;
    if (!manifest) return false;
    const first = manifest.towers[id]?.[0];
    if (!first) {
      const key = `r6.tower-pack.${id}`;
      if (!manifest.lazyTowers?.includes(id) || this.requested.has(key)) return false;
      this.queue(key, () => load.json(key, BASE + towerPackPath(id)));
      load.once(`filecomplete-json-${key}`, (_key: string, _type: string, data: unknown) => {
        const pack = r6TowerPackSchema.safeParse(data);
        if (!pack.success) return;
        Object.assign(manifest.sheets, pack.data.sheets);
        manifest.towers[id] = pack.data.forms;
        this.queueTowerIcon(id);
      });
      return true;
    }
    if (this.baseTowerSheets.has(sheetKey(first.body))) return false;
    for (const sheet of [first.body, first.head]) {
      const key = sheetKey(sheet);
      this.baseTowerSheets.add(key);
      if (!this.stagedTowerSheets.delete(key)) this.loadTowerSheet(key, manifest.sheets[sheet]!, 1);
    }
    return true;
  }

  /** 새 해상도가 로드될 때까지 기존 시트를 계속 쓴다. 실제 프레임 크기는 이 키에만 영향을 준다. */
  towerTexture(id: string, keep?: Set<string>): string | undefined {
    const spec = this.manifest?.sheets[id];
    if (!spec) return undefined;
    const density = this.sheetDensity(id, spec);
    const k1 = sheetKey(id, 1);
    const k2 = sheetKey(id, 2);
    const k3 = sheetKey(id, 3);
    const wanted = density === 3 ? k3 : density === 2 ? k2 : k1;
    keep?.add(wanted);
    const { textures } = this.scene;
    // 원하는 해상도가 오기 전에는 이미 있는 가장 가까운 해상도를 쓴다(배열·클로저 할당 없음).
    let ready: string | undefined;
    if (density === 3) {
      ready = textures.exists(k3) ? k3 : textures.exists(k2) ? k2 : textures.exists(k1) ? k1 : undefined;
    } else if (density === 2) {
      ready = textures.exists(k2) ? k2 : textures.exists(k3) ? k3 : textures.exists(k1) ? k1 : undefined;
    } else {
      ready = textures.exists(k1) ? k1 : textures.exists(k2) ? k2 : textures.exists(k3) ? k3 : undefined;
    }
    if (ready) keep?.add(ready);
    return ready;
  }

  /**
   * 화면 밀도(물리 px/world)를 덮는 가장 작은 시트 해상도. 1x 프레임은 약 1.1 texel/world라
   * 수요가 1.15 이하면 1x, 2.3 이하면 2x, 그 위는 3x(있을 때)를 쓴다. 수요를 모르면 고밀도 여부로 고른다.
   */
  private sheetDensity(id: string, spec: R6Sheet): SheetDensity {
    const demand = this.terrainDemand;
    const want: SheetDensity = demand > 0 ? (demand <= 1.15 ? 1 : demand <= 2.3 ? 2 : 3) : this.useHighSheets() ? 2 : 1;
    // 패커의 행·열 수. 구형 몸체는 한 줄, 3x 세트는 6열 2행이다.
    const columns = id.endsWith('-bodies') ? (spec.file3x ? 6 : spec.count) : id.endsWith('-heads') ? 4 : 8;
    const side = Math.max(columns * spec.width, Math.ceil(spec.count / columns) * spec.height);
    if (want === 3 && side * 3 <= this.maxTextureSize && spec.file3x && !this.failedTowerSheets.has(sheetKey(id, 3))) return 3;
    if (want >= 2 && side * 2 <= this.maxTextureSize && spec.file2x && !this.failedTowerSheets.has(sheetKey(id, 2))) return 2;
    return 1;
  }

  /** 설치된 단계의 몸체와 모든 방향의 공격 시트를 미리 준비한다. */
  prepareTowerStage(towerId: R6TowerId, stageIndex: number, reduced: boolean) {
    const { manifest } = this;
    if (!manifest) return;
    const forms = manifest.towers[towerId];
    const form = forms?.[stageIndex];
    if (!form) return;
    const { load } = this.scene;
    let added = false;
    const now = this.lastKeepNowMs || Date.now();
    const warm = (id: string) => {
      const spec = manifest.sheets[id];
      if (!spec) return;
      const density = this.sheetDensity(id, spec);
      const key = sheetKey(id, density);
      this.sheetLastUsed.set(key, now);
      if (this.baseTowerSheets.has(key) || this.stagedTowerSheets.has(key) || this.failedTowerSheets.has(key)) return;
      this.stagedTowerSheets.add(key);
      this.loadTowerSheet(key, spec, density);
      added = true;
    };
    warm(form.body);
    warm(form.head);
    if (!reduced && 'sheets' in form.attack) {
      warm(form.attack.sheets[0]);
      warm(form.attack.sheets[1]);
    }
    if (added && !load.isLoading()) load.start();
  }

  /** 추정 타워 GPU VRAM 사용량(RGBA8888 바이트 합계). */
  estimatedTowerVramBytes(): number {
    let total = 0;
    for (const key of this.baseTowerSheets) total += this.sheetVramBytes.get(key) ?? 0;
    for (const key of this.stagedTowerSheets) total += this.sheetVramBytes.get(key) ?? 0;
    return total;
  }

  /** 전장에 쓰는 해상도만 적재하고 30초 LRU 히스테리시스·36 MiB 소프트 캡으로 GPU 텍스처를 관리한다. */
  keepTowerSheets(keys: ReadonlySet<string>, nowMs = 0) {
    const { manifest } = this;
    if (!manifest) return;
    const { load, textures } = this.scene;
    if (nowMs > 0) this.lastKeepNowMs = nowMs;
    const stamp = nowMs > 0 ? nowMs : this.lastKeepNowMs;
    let added = false;
    for (const key of keys) {
      if (stamp > 0) this.sheetLastUsed.set(key, stamp);
      if (this.baseTowerSheets.has(key) || this.stagedTowerSheets.has(key) || this.failedTowerSheets.has(key)) continue;
      const [, , id, density] = key.split('.');
      const spec = id && manifest.sheets[id];
      if (!spec) continue;
      this.stagedTowerSheets.add(key);
      this.loadTowerSheet(key, spec, density === '3x' ? 3 : density === '2x' ? 2 : 1);
      added = true;
    }

    // 1차: 만료된 미사용 시트(또는 nowMs === 0 즉시 회수 모드) 정리.
    // nowMs > 0 일반 프레임에서는 500ms 간격으로 LRU 만료를 검사해 정상 프레임 반복 비용을 줄인다.
    const shouldSweep = nowMs <= 0 || added || stamp - this.lastLruSweepMs >= 500 || this.estimatedTowerVramBytes() > TOWER_VRAM_SOFT_CAP_BYTES;
    if (shouldSweep && this.stagedTowerSheets.size > 0) {
      if (nowMs > 0) this.lastLruSweepMs = stamp;
      let vram = this.estimatedTowerVramBytes();
      for (const key of this.stagedTowerSheets) {
        if (keys.has(key) || !textures.exists(key)) continue;
        const last = this.sheetLastUsed.get(key) ?? 0;
        const expired = nowMs <= 0 || stamp - last >= TOWER_LRU_GRACE_MS;
        if (!expired && vram <= TOWER_VRAM_SOFT_CAP_BYTES) continue;
        textures.remove(key);
        this.stagedTowerSheets.delete(key);
        this.sheetLastUsed.delete(key);
        vram -= this.sheetVramBytes.get(key) ?? 0;
        this.sheetVramBytes.delete(key);
      }

      // 2차: 소프트 캡(36 MiB) 초과 시 가장 오래전에 쓰인 미사용 시트 추가 회수
      while (vram > TOWER_VRAM_SOFT_CAP_BYTES) {
        let oldestKey: string | null = null;
        let oldestTime = Infinity;
        for (const key of this.stagedTowerSheets) {
          if (keys.has(key) || !textures.exists(key)) continue;
          const last = this.sheetLastUsed.get(key) ?? 0;
          if (last < oldestTime) {
            oldestTime = last;
            oldestKey = key;
          }
        }
        if (!oldestKey) break;
        textures.remove(oldestKey);
        this.stagedTowerSheets.delete(oldestKey);
        this.sheetLastUsed.delete(oldestKey);
        vram -= this.sheetVramBytes.get(oldestKey) ?? 0;
        this.sheetVramBytes.delete(oldestKey);
      }
    }
    if (added && !load.isLoading()) load.start();
  }

  addTowerIcons(icons: Record<string, string>) {
    if (!this.manifest) return;
    const { textures } = this.scene;
    for (const id of R6_TOWERS) {
      const form = this.manifest.towers[id]?.[0];
      if (!form) continue;
      const body = sheetKey(form.body), head = sheetKey(form.head);
      if (textures.exists(body)) icons[`tower.${id}`] = textures.getBase64(body, form.bodyFrame);
      if (textures.exists(head)) icons[`tower.${id}.weapon`] = textures.getBase64(head, 0);
    }
  }

  prepareWave(ctx: GameContext, state: RunState) {
    const { load, spine } = this.scene;
    const { manifest } = this;
    if (!manifest || !ctx.balance.r6 || state.phase === 'GAME_OVER' || state.wave < 1) return;
    const refs: EnemyRef[] = state.battle
      ? [...state.enemies.filter(e => e.alive), ...state.battle.spawnList.slice(state.battle.spawnIndex)]
      : previewR6Wave(ctx.balance.r6.rules, ctx.map.id, state.config.seed, state.wave).map(m => ({ faction: m.species, entityId: m.id }));
    const before = this.requested.size;
    const active = new Set(refs.map(ref => ref.faction));
    // 종족마다: 이번 웨이브 개체(+대장 호위)가 모두 3D면 옛 Spine 아틀라스·리그를 내려받지 않는다.
    const plans = new Map<Species, ReturnType<typeof monster3dWavePlan>>();
    for (const species of SPECIES) {
      if (active.has(species)) plans.set(species, monster3dWavePlan(species, refs.filter(r => r.faction === species).map(r => r.entityId)));
    }
    for (const species of SPECIES) {
      if (!active.has(species)) continue;
      const pack = manifest.species[species];
      if (!pack) continue;
      this.speciesOrder.set(species, ++this.speciesTouchSeq);
      let entryKeys = this.speciesKeys.get(species);
      if (!entryKeys) {
        entryKeys = { atlases: new Set(), rigs: new Set(), m3d: new Set() };
        this.speciesKeys.set(species, entryKeys);
      }
      if (!spine || plans.get(species)?.skipSpine) continue;
      const primaryAtlas = atlasKey(pack.atlas);
      entryKeys.atlases.add(primaryAtlas);
      this.queue(primaryAtlas, () => load.spineAtlas(primaryAtlas, BASE + manifest.atlases[pack.atlas]!));
      const monsters = monsterPacks.get(species);
      if (monsters && pack.atlas !== species && Object.keys(monsters.rigs).length) {
        const spAtlas = atlasKey(species);
        entryKeys.atlases.add(spAtlas);
        this.queue(spAtlas, () => load.spineAtlas(spAtlas, BASE + monsters.atlas));
        for (const [id, rig] of Object.entries(monsters.rigs)) {
          const rk = rigKey(id);
          entryKeys.rigs.add(rk);
          this.queue(rk, () => load.spineSkeleton(rk, BASE + rig.file));
        }
      }
      // 분열·호위 파생체도 같은 종족 묶음에서 준비한다.
      for (const child of [pack.fallback, ...Object.values(pack.entities)]) {
        const rk = rigKey(child.rig);
        entryKeys.rigs.add(rk);
        this.queue(rk, () => load.spineSkeleton(rk, BASE + manifest.rigs[child.rig]!.file));
      }
    }
    // 3D 프리렌더 몬스터: 이번 웨이브에 나오는 개체만, 화면 밀도에 맞는 아틀라스 한 벌을 싣는다.
    // 이미 출현한 목록을 빼고 현재 남은 개체에만 VRAM을 배분한다.
    const counts = new Map<string, number>();
    for (const ref of refs) if (ref.entityId) counts.set(ref.entityId, (counts.get(ref.entityId) ?? 0) + 1);
    const waveMetas = new Map<string, { species: Species; meta: Monster3dMeta }>();
    for (const [species, plan] of plans) {
      for (const id of plan.load3d) waveMetas.set(id, { species, meta: monster3dMeta(id)! });
    }
    const baseDensity = this.monster3dDensity();
    const planned = planWaveMonster3dDensity(baseDensity, [...waveMetas].map(([id, { meta }]) => ({
      id, meta, count: counts.get(id) ?? 1, boss: id.includes('-boss-'),
    })), undefined, this.maxTextureSize);
    // 같은 웨이브의 PREP_QUIZ → BATTLE 전환에서 이미 실렸거나 요청 중인 유효 밀도가 있으면 그대로 유지해 이중 다운로드를 막는다.
    if (state.wave === this.lastPreparedWave && baseDensity === this.lastPreparedBaseDensity) {
      for (const [id, nextDensity] of planned) {
        const prevDensity = this.waveDensity.get(id);
        if (!prevDensity || prevDensity === nextDensity) continue;
        const prevKey = monster3dKey(id, prevDensity);
        if (this.scene.textures.exists(prevKey) || this.jobs.has(prevKey)) {
          planned.set(id, prevDensity);
        }
      }
    }
    this.lastPreparedWave = state.wave;
    this.lastPreparedBaseDensity = baseDensity;
    this.waveDensity = planned;
    // 종족이 매번 등장해도 개체·밀도는 달라진다. 지난 시트와 지연 응답을 웨이브 너머로 쌓지 않는다.
    const wanted = new Set<string>();
    for (const [id, density] of this.waveDensity) {
      const key = monster3dKey(id, density);
      wanted.add(key);
      this.retired.delete(key);
      this.speciesKeys.get(waveMetas.get(id)!.species)?.m3d.add(key);
      if (!this.scene.textures.exists(key) && !this.jobs.has(key)) {
        this.jobs.set(key, { id, density, retries: 0, retryAt: 0 });
      }
    }
    for (const keys of this.speciesKeys.values()) {
      for (const key of keys.m3d) {
        if (wanted.has(key)) continue;
        keys.m3d.delete(key);
        this.jobs.get(key)?.pending?.abort();
        this.jobs.delete(key);
        this.retired.add(key);
      }
    }
    if (this.requested.size === before) return;
    load.once('complete', () => this.revision++);
    if (!load.isLoading()) load.start();
  }

  /** 다음 장면으로 넘어가거나 종족이 퇴출된 뒤에는 늦은 응답을 등록하지 않는다. */
  shutdown() {
    this.cancelPendingTerrainSwap?.();
    for (const job of this.jobs.values()) job.pending?.abort();
    this.jobs.clear();
  }

  private async fetchModel(job: ModelJob) {
    const sheet = monster3dMeta(job.id)![job.density]!;
    const controller = new AbortController();
    job.pending = controller;
    const timer = setTimeout(() => controller.abort(), 10000);
    const read = async (path: string) => {
      const response = await fetch(BASE + path, { signal: controller.signal });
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

  /** 디코딩까지 최대 네 장만 병렬로 준비하고, WebGL 업로드는 update당 한 장만 허용한다. */
  updateModels(inUse: (key: string) => boolean) {
    for (const key of this.retired) {
      if (inUse(key)) continue;
      if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
      this.retired.delete(key);
    }
    if (!this.jobs.size || (this.scene.renderer as Phaser.Renderer.WebGL.WebGLRenderer).contextLost) return;
    const { textures } = this.scene;
    let busy = 0;
    let uploaded = false;
    for (const [key, job] of this.jobs) {
      if (job.ready && !uploaded) {
        const { image, atlas } = job.ready;
        const actual = monster3dKey(job.id, job.density);
        this.retired.delete(actual);
        if (!textures.exists(actual)) {
          const fitted = fitModelAtlas(image, atlas, this.maxTextureSize);
          const source = fitted === image ? image : textures.create(actual, fitted)!;
          textures.addAtlas(actual, source, atlas);
        }
        if (key !== actual) {
          for (const keys of this.speciesKeys.values()) {
            if (keys.m3d.delete(key)) keys.m3d.add(actual);
          }
        }
        this.jobs.delete(key);
        this.revision++;
        uploaded = true;
      } else if (job.pending || job.ready) busy++;
    }
    for (const job of this.jobs.values()) {
      if (busy >= MODEL_PIPELINE_SIZE) break;
      if (job.pending || job.ready || performance.now() < job.retryAt) continue;
      busy++;
      void this.fetchModel(job);
    }
  }

  /** 최근 사용하지 않은 미활성 종족 아틀라스·리그 캐시를 LRU 순으로 회수한다(활성·로딩 중 종족 보호). */
  evictUnusedSpecies(
    activeSpecies: ReadonlySet<Species>,
    maxCached = 3,
    onBeforeEvict?: (species: Species) => void,
  ): Species[] {
    if (this.speciesOrder.size <= maxCached) return [];
    const candidates = [...this.speciesOrder.keys()]
      .filter(sp => !activeSpecies.has(sp))
      .sort((a, b) => (this.speciesOrder.get(a) ?? 0) - (this.speciesOrder.get(b) ?? 0));
    const spinePlugin = this.scene.spine as unknown as {
      atlasCache?: { remove?: (k: string) => void };
      skeletonDataCache?: { remove?: (k: string) => void };
    } | undefined;
    const evicted: Species[] = [];
    for (const sp of candidates) {
      if (this.speciesOrder.size <= maxCached) break;
      onBeforeEvict?.(sp);
      const keys = this.speciesKeys.get(sp);
      if (keys) {
        const usedElsewhere = (kind: 'atlases' | 'rigs', keyStr: string) => {
          for (const [otherSp, otherKeys] of this.speciesKeys) {
            if (otherSp !== sp && otherKeys[kind].has(keyStr)) return true;
          }
          return false;
        };
        for (const aKey of keys.atlases) {
          if (usedElsewhere('atlases', aKey)) continue;
          this.requested.delete(aKey);
          spinePlugin?.atlasCache?.remove?.(aKey);
          this.scene.cache?.text?.remove?.(aKey);
          if (this.scene.textures?.getTextureKeys && this.scene.textures?.remove) {
            for (const texKey of this.scene.textures.getTextureKeys()) {
              if (texKey.startsWith(`${aKey}!`)) this.scene.textures.remove(texKey);
            }
          }
        }
        for (const mKey of keys.m3d) {
          this.jobs.get(mKey)?.pending?.abort();
          this.jobs.delete(mKey);
          this.retired.delete(mKey);
          if (this.scene.textures?.exists?.(mKey)) this.scene.textures.remove(mKey);
        }
        const spPrefix = `r6.m3d.${sp}-`;
        for (const rKey of this.retired) {
          if (!rKey.startsWith(spPrefix)) continue;
          this.jobs.get(rKey)?.pending?.abort();
          this.jobs.delete(rKey);
          if (this.scene.textures?.exists?.(rKey)) this.scene.textures.remove(rKey);
          this.retired.delete(rKey);
        }
        for (const rKey of keys.rigs) {
          if (usedElsewhere('rigs', rKey)) continue;
          this.requested.delete(rKey);
          this.scene.cache?.json?.remove?.(rKey);
          for (const aKey of keys.atlases) {
            spinePlugin?.skeletonDataCache?.remove?.(`${rKey}\0${aKey}`);
          }
        }
      }
      this.speciesKeys.delete(sp);
      this.speciesOrder.delete(sp);
      evicted.push(sp);
    }
    return evicted;
  }

  /** 이번 웨이브 개체별 3D 시트 밀도(planWaveMonster3dDensity). 없는 개체는 화면 밀도를 따른다. */
  private waveDensity = new Map<string, Monster3dDensity>();
  private renderQualityLevel = 0;
  private lastPreparedWave = -1;
  private lastPreparedBaseDensity: Monster3dDensity | null = null;

  /** 화질 단계(0~3)를 반영해 저화질·가벼운 화면에서 고밀도 3D 시트 적재를 막는다. */
  setQuality(level: number) {
    this.renderQualityLevel = level;
  }

  private monster3dDensity(): Monster3dDensity {
    return pickMonster3dDensity(this.terrainDemand, this.useHighSheets(), this.renderQualityLevel);
  }

  /** 이 적이 3D 프리렌더 몬스터로 그려질 개체인지(아직 못 실었어도). */
  hasModel3d(enemy: Enemy): boolean {
    return monster3dMeta(enemy.entityId) !== null;
  }

  /** 실린 3D 아틀라스(원하는 밀도 → 다른 밀도 순). 아직 없으면 null. */
  enemyModel3d(enemy: Enemy): { key: string; meta: Monster3dMeta; texelPerWorld: number; scale: number } | null {
    const meta = monster3dMeta(enemy.entityId);
    if (!meta || !enemy.entityId) return null;
    const scale = monster3dDisplayScale(enemy.entityId, enemy.derived);
    const want = monster3dSheetDensity(meta, this.waveDensity.get(enemy.entityId) ?? this.monster3dDensity());
    for (const d of MONSTER3D_FALLBACK[want]) {
      const sheet = meta[d];
      const key = monster3dKey(enemy.entityId, d);
      if (sheet && !this.retired.has(key) && this.scene.textures.exists(key)) {
        const fit = Math.min(1, this.maxTextureSize / Math.max(...sheet.pixels));
        return { key, meta, texelPerWorld: sheet.texelPerWorld * fit, scale };
      }
    }
    return null;
  }

  enemyArt(enemy: Enemy) {
    const { manifest, scene } = this;
    const species = (SPECIES_SET.has(enemy.faction) ? enemy.faction : undefined) as Species | undefined;
    const pack = manifest && species && manifest.species[species];
    if (!manifest || !pack || !species) return null;
    const monsters = monsterPacks.get(species);
    const mapped = enemy.entityId && monsters?.entities[enemy.entityId];
    if (mapped && monsters && enemy.entityId && !pack.entities[enemy.entityId]) {
      const data = rigKey(mapped.rig);
      const atlas = atlasKey(species);
      if (scene.cache.json.exists(data) && scene.cache.text.exists(atlas) && scene.textures.exists(atlas + '!' + species + '.webp')) {
        return { data, atlas, skin: mapped.skin, rig: monsters.rigs[mapped.rig]!, scale: mapped.scale };
      }
      if (scene.load.isLoading()) return null;
    }
    const actor = this.actor(pack, enemy.entityId);
    const data = rigKey(actor.rig);
    const atlas = atlasKey(pack.atlas);
    if (!scene.cache.json.exists(data) || !scene.cache.text.exists(atlas)) return null;
    const rig = manifest.rigs[actor.rig]!;
    return { data, atlas, skin: actor.skin, rig, scale: rig.scale * (enemy.kind === 'boss' ? 1.5 : 1) };
  }

  private actor(pack: SpeciesPack, entityId: EntityId | undefined) {
    const actor = entityId && pack.entities[entityId];
    if (actor) return actor;
    const { rig, skin, tierSkins } = pack.fallback;
    const tier = Number(entityId?.at(-1)) - 1;
    return { rig, skin: tierSkins?.[tier] ?? skin };
  }

  private loadTowerSheet(key: string, spec: R6Sheet, density: SheetDensity) {
    const w = spec.width * density;
    const h = spec.height * density;
    this.sheetVramBytes.set(key, w * h * spec.count * 4);
    const file = density === 3 ? spec.file3x! : density === 2 ? spec.file2x! : spec.file;
    const { load, textures } = this.scene;
    const config = { frameWidth: w, frameHeight: h, endFrame: spec.count - 1 };
    // 1x 아이콘과 일반 2x는 기존 경로를 유지한다. 3x가 없는 대형 공격 시트는 2x가 최고 밀도다.
    if (!this.SpriteSheetFile || density === 1 || (density === 2 && spec.file3x)) {
      load.spritesheet(key, BASE + file, config);
      return;
    }
    const sheet = new this.SpriteSheetFile(load, key, BASE + file, config);
    const original = sheet.addToCache.bind(sheet);
    sheet.addToCache = () => {
      const packed = packTowerSheet(sheet.data, w, h, spec.count, this.maxTextureSize);
      if (!packed) return original();
      const { canvas, frames } = packed;
      const texture = textures.create(key, canvas);
      if (!texture) return;
      textures.addAtlas(key, texture, { frames });
      this.sheetVramBytes.set(key, canvas.width * canvas.height * 4);
    };
    load.addFile(sheet);
  }

  private queue(key: string, add: () => void) {
    if (this.requested.has(key)) return;
    this.requested.add(key);
    add();
  }
}
