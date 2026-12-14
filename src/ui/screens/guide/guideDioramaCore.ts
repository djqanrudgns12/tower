import { MAPS } from '../../../content';
import type { EntityId, R6TowerId, Species } from '../../../contracts/balanceV2';
import { evolutionAt } from '../../../domain/r6Towers';
import type { R6Manifest, R6TowerPack, TowerFormArt } from '../../../game/r6/manifest';
import { biomeForGrade, type MapBiome } from '../../../game/r6/mapPhase';
import { projectField, r6Pad, R6_MAP_SCALE, R6_MAP_SQUASH } from '../../../game/r6/mapProjection';
import {
  monster3dDisplayScale,
  monster3dFrameName,
  monster3dMeta,
  type Monster3dDir,
} from '../../../game/r6/monsters3d';
import { towerAttackMotion, towerDeployMotion, type TowerAttackMotionResult, type TowerDeployMotionResult } from '../../../game/r6/towerKinematics';
import { R6_TOWER_SCALES } from '../../../game/r6/towerScale';
import {
  ensureDioramaSharedAssets,
  getLoadedDioramaImage,
  loadDioramaImage,
  type DioramaAssets,
  type DioramaGrade,
  type DioramaStaticWorld,
  type MonsterAtlasJson,
  type StageCoordMapper,
} from '../home/HomeDioramaEngine';

export type { DioramaGrade, StageCoordMapper };

export interface GuideSlotInfo {
  readonly id: string;
  readonly gx: number;
  readonly gy: number;
  readonly wx: number;
  readonly wy: number;
}

export interface GuidePathCellInfo {
  readonly gx: number;
  readonly gy: number;
  readonly wx: number;
  readonly wy: number;
}

export interface GuideAssets extends DioramaAssets {
  readonly loadedAllTowers: boolean;
}

export interface GuidePlacedTower {
  readonly slotId: string;
  readonly type: R6TowerId;
  readonly level: number;
  readonly placedAtMs: number;
}

export interface GuideFlowRenderOpts {
  readonly grade: DioramaGrade;
  readonly lightTheme: boolean;
  readonly beat: 0 | 1 | 2 | 3;
  readonly timeMs: number;
  readonly animate: boolean;
  readonly highContrastMap: boolean;
  readonly placedTowers: readonly GuidePlacedTower[];
  readonly hoveredSlotId: string | null;
  readonly goldPulseMs: number;
}

export interface GuideSandboxRenderOpts {
  readonly grade: DioramaGrade;
  readonly lightTheme: boolean;
  readonly towerId: R6TowerId;
  readonly level: number;
  readonly rangeMilli: number;
  readonly slotId: string;
  readonly hoveredSlotId: string | null;
  readonly timeMs: number;
  readonly animate: boolean;
  readonly highContrastMap: boolean;
  readonly placedAtMs: number;
  readonly sellFlashMs: number;
}

export interface GuideQuizMiniOpts {
  readonly grade: DioramaGrade;
  readonly lightTheme: boolean;
  readonly streakCount: number;
  readonly boostTier: 0 | 1 | 2;
  readonly timeMs: number;
  readonly animate: boolean;
  readonly rewardFlashMs: number;
}

export interface GuideSpeciesShowcaseOpts {
  readonly grade: DioramaGrade;
  readonly lightTheme: boolean;
  readonly species: Species;
  readonly focusedIndex: number;
  readonly timeMs: number;
  readonly animate: boolean;
}

export const GUIDE_DEFAULT_SANDBOX_SLOT = 'garden_u-s12';
export const GUIDE_FEATURED_SLOTS: readonly string[] = [
  'garden_u-s02',
  'garden_u-s08',
  'garden_u-s09',
  'garden_u-s12',
  'garden_u-s13',
  'garden_u-s16',
];

export const SPECIES_SHOWCASE_LINEUP: Readonly<Record<Species, readonly [EntityId, EntityId, EntityId]>> = {
  elf: ['elf-infantry-t1', 'elf-special-t1', 'elf-boss-t1'],
  human: ['human-infantry-t1', 'human-special-t1', 'human-boss-t1'],
  machine: ['machine-infantry-t1', 'machine-special-t1', 'machine-boss-t1'],
  insect: ['insect-infantry-t1', 'insect-special-t1', 'insect-boss-t1'],
  stone: ['stone-infantry-t1', 'stone-special-t1', 'stone-boss-t1'],
};

export const TICK_MS = 1000 / 30;
export const FALLBACK_PROJECTION: R6Manifest['projection'] = { zeroBearingDeg: -135, squashY: R6_MAP_SQUASH };
export const GUIDE_FEATURED_SLOT_SET: ReadonlySet<string> = new Set(GUIDE_FEATURED_SLOTS);
export const EMPTY_SLOT_SET: ReadonlySet<string> = new Set();
export const QUIZ_OCCUPIED_SET: ReadonlySet<string> = new Set(['garden_u-s12']);
export const ROLE_ACCENT: Readonly<Record<R6TowerId, string>> = {
  rail: '#45C7B3',
  mortar: '#E49D52',
  cryo: '#7DB8E8',
  prism: '#B59AE8',
  hangar: '#7CC46E',
  bastion: '#EAB04A',
};
export const SCRATCH_OCCUPIED_SET = new Set<string>();
const PROJECTED_CELL_CACHE = new Map<string, { readonly x: number; readonly y: number }>();
const COVERED_CELLS_CACHE = new Map<string, readonly GuidePathCellInfo[]>();
const TMP_DEPLOY_MOTION: TowerDeployMotionResult = { bodyScaleX: 1, bodyScaleY: 1, headDropPx: 0 };
const TMP_ATTACK_MOTION: TowerAttackMotionResult = {
  recoilOffsetPx: 0, bodyScaleX: 1, bodyScaleY: 1, headScaleX: 1, headScaleY: 1, muzzleReflectAlpha: 0,
};

function projectCell(cx: number, cy: number): { readonly x: number; readonly y: number } {
  const key = `${cx},${cy}`;
  let pt = PROJECTED_CELL_CACHE.get(key);
  if (!pt) {
    pt = projectField((cx + 0.5) * 64, (cy + 0.5) * 64);
    PROJECTED_CELL_CACHE.set(key, pt);
  }
  return pt;
}

let cachedSlots: readonly GuideSlotInfo[] | null = null;
let cachedPathCells: readonly GuidePathCellInfo[] | null = null;

/** 실제 15×9 garden_u 설치 받침 20개의 격자·투영 월드 좌표를 반환한다. */
export function getGuideSlots(): readonly GuideSlotInfo[] {
  if (cachedSlots) return cachedSlots;
  const garden = MAPS.find(m => m.id === 'garden_u') ?? MAPS[0]!;
  cachedSlots = garden.slots.map(s => {
    const p = projectCell(s.x, s.y);
    return { id: s.id, gx: s.x, gy: s.y, wx: p.x, wy: p.y };
  });
  return cachedSlots;
}

/** 실제 15×9 garden_u 길 40칸의 격자·투영 월드 좌표를 반환한다. */
export function getGuidePathCells(): readonly GuidePathCellInfo[] {
  if (cachedPathCells) return cachedPathCells;
  const garden = MAPS.find(m => m.id === 'garden_u') ?? MAPS[0]!;
  cachedPathCells = garden.pathCells.map(([gx, gy]) => {
    const p = projectCell(gx, gy);
    return { gx, gy, wx: p.x, wy: p.y };
  });
  return cachedPathCells;
}

/** 특정 설치 받침에 사거리(rangeMilli) 타워를 놓았을 때 사거리 안에 들어오는 실제 길 칸들을 반환한다. */
export function coveredPathCellsForSlot(slotId: string, rangeMilli: number): readonly GuidePathCellInfo[] {
  const cacheKey = `${slotId}:${rangeMilli}`;
  const cached = COVERED_CELLS_CACHE.get(cacheKey);
  if (cached) return cached;
  const slot = getGuideSlots().find(s => s.id === slotId);
  if (!slot) return [];
  const maxDist = rangeMilli / 1000;
  const maxDist2 = maxDist * maxDist + 1e-6;
  const result = getGuidePathCells().filter(cell => {
    const dx = cell.gx - slot.gx;
    const dy = cell.gy - slot.gy;
    return dx * dx + dy * dy <= maxDist2;
  });
  COVERED_CELLS_CACHE.set(cacheKey, result);
  return result;
}

/** 캔버스 CSS 좌표에서 가장 가까운 설치 받침 ID를 찾는다. */
export function hitTestGuideSlot(
  mapper: StageCoordMapper | null,
  cssX: number,
  cssY: number,
  maxDistPx = 28,
): string | null {
  if (!mapper) return null;
  let bestId: string | null = null;
  let bestDist = maxDistPx;
  for (const s of getGuideSlots()) {
    const sx = mapper.toX(s.wx);
    const sy = mapper.toY(s.wy);
    const d = Math.hypot(cssX - sx, cssY - sy);
    if (d < bestDist) {
      bestDist = d;
      bestId = s.id;
    }
  }
  return bestId;
}

/** 길 위 진행률(0..1)의 월드 좌표와 방향을 샘플링한다. */
export function sampleWorldPath(world: DioramaStaticWorld, t01: number): { x: number; y: number; dx: number; dy: number; cellProg: number } {
  const clamped = Math.max(0, Math.min(1, t01));
  const d = clamped * world.totalPathDist;
  for (const s of world.pathSegs) {
    if (d <= s.end || s === world.pathSegs[world.pathSegs.length - 1]) {
      const u = s.len > 0 ? (d - s.start) / s.len : 0;
      return {
        x: s.a.x + (s.b.x - s.a.x) * u,
        y: s.a.y + (s.b.y - s.a.y) * u,
        dx: s.b.x - s.a.x,
        dy: s.b.y - s.a.y,
        cellProg: clamped * world.pathLength,
      };
    }
  }
  return { x: 0, y: 0, dx: 1, dy: 0, cellProg: 0 };
}

// -----------------------------------------------------------------------------
// 자산 로더 (HomeDioramaEngine 캐시 공용 + 6종 타워·5종 몬스터·받침 시트 확장)
// -----------------------------------------------------------------------------
const guideJsonCache = new Map<string, unknown>();
const guideJsonPending = new Map<string, Promise<unknown>>();
let cachedGuideAssets: GuideAssets | null = null;
let guideAssetsPending: Promise<GuideAssets | null> | null = null;

function assetBase(): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.endsWith('/') ? base : `${base}/`}assets/r6/`;
}

function loadGuideJson<T>(url: string): Promise<T | null> {
  if (guideJsonCache.has(url)) return Promise.resolve(guideJsonCache.get(url) as T);
  const inflight = guideJsonPending.get(url);
  if (inflight) return inflight as Promise<T | null>;
  const p = fetch(url)
    .then(async r => {
      if (!r.ok) return null;
      const data = (await r.json()) as T;
      guideJsonCache.set(url, data);
      return data;
    })
    .catch(() => null);
  guideJsonPending.set(url, p);
  return p;
}

/** 기본 매니페스트 + 지연 타워 팩(prism·hangar·bastion) 전체를 병합해 적재한다. */
export async function ensureGuideAssets(): Promise<GuideAssets | null> {
  if (cachedGuideAssets) return cachedGuideAssets;
  if (guideAssetsPending) return guideAssetsPending;

  const base = assetBase();
  guideAssetsPending = Promise.all([
    ensureDioramaSharedAssets(),
    loadGuideJson<R6TowerPack>(`${base}towers/hangar/pack.json`),
    loadGuideJson<R6TowerPack>(`${base}towers/bastion/pack.json`),
  ]).then(([shared, hangarPack, bastionPack]) => {
    if (!shared) {
      guideAssetsPending = null;
      return null;
    }
    const sheets: R6Manifest['sheets'] = {
      ...shared.sheets,
      ...(hangarPack?.sheets ?? {}),
      ...(bastionPack?.sheets ?? {}),
    };
    const towers: Record<string, readonly TowerFormArt[]> = {
      ...shared.towers,
      ...(hangarPack ? { hangar: hangarPack.forms } : {}),
      ...(bastionPack ? { bastion: bastionPack.forms } : {}),
    };
    cachedGuideAssets = {
      ...shared,
      sheets,
      towers,
      loadedAllTowers: Boolean(hangarPack && bastionPack),
    };
    return cachedGuideAssets;
  });

  return guideAssetsPending;
}

/** 특정 학년 바이옴·주야간 지형·성문·받침·VFX 이미지를 적재한다. */
export async function ensureGuideBiomeResources(grade: DioramaGrade, lightTheme: boolean): Promise<GuideAssets | null> {
  const assets = await ensureGuideAssets();
  if (!assets) return null;
  const base = assetBase();
  const biome: MapBiome = biomeForGrade(grade);
  const tone = lightTheme ? 'day' : 'dark';
  const suffix = lightTheme ? '-1x.webp' : '-dark-1x.webp';
  const padFile = lightTheme ? `${biome}-pads.webp` : `${biome}-pads-dark.webp`;

  const urls = [
    `${base}map/${biome}-${tone}-1x.webp`,
    `${base}map/${padFile}`,
    `${base}map/gate-back${suffix}`,
    `${base}map/gate-front${suffix}`,
    `${base}map/map-fx-atlas.webp`,
    `${base}vfx/vfx3d-lo.webp`,
  ];
  await Promise.all(urls.map(loadDioramaImage));
  return assets;
}

/** 지정 타워 목록·단계의 본체/포두 시트를 적재한다. */
export async function ensureGuideTowerForms(
  assets: GuideAssets,
  items: ReadonlyArray<{ type: R6TowerId; level: number }>,
): Promise<void> {
  const base = assetBase();
  const urls = new Set<string>();
  for (const item of items) {
    const stage = evolutionAt(Math.max(1, Math.min(20, Math.round(item.level)))).stage;
    const form = assets.towers[item.type]?.[stage];
    if (!form) continue;
    const bodySheet = assets.sheets[form.body];
    const headSheet = assets.sheets[form.head];
    if (bodySheet) urls.add(`${base}${bodySheet.file}`);
    if (headSheet) urls.add(`${base}${headSheet.file}`);
  }
  await Promise.all([...urls].map(loadDioramaImage));
}

/** 지정 3D 몬스터 개체들의 이미지·아틀라스 JSON을 적재한다. */
export async function ensureGuideMonsters(entityIds: readonly EntityId[]): Promise<void> {
  const base = assetBase();
  await Promise.all(
    entityIds.map(async id => {
      const meta = monster3dMeta(id);
      if (!meta) return;
      await Promise.all([
        loadDioramaImage(`${base}${meta.lo.image}`),
        loadGuideJson<MonsterAtlasJson>(`${base}${meta.lo.atlas}`),
      ]);
    }),
  );
}

// -----------------------------------------------------------------------------
// 공통 그리기 헬퍼
// -----------------------------------------------------------------------------
export function setupCanvas(canvas: HTMLCanvasElement, fallbackW = 640, fallbackH = 380) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(240, Math.round(rect.width || canvas.clientWidth || fallbackW));
  const cssH = Math.max(140, Math.round(rect.height || canvas.clientHeight || fallbackH));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, cssW, cssH };
}

export function createOverviewMapper(
  world: DioramaStaticWorld,
  cssW: number,
  cssH: number,
  mode: 'cover' | 'contain' = 'contain',
): StageCoordMapper {
  const ov = world.overview;
  const fitScale = mode === 'cover'
    ? Math.max(cssW / ov.width, cssH / ov.height)
    : Math.min(cssW / ov.width, cssH / ov.height);
  const drawW = ov.width * fitScale;
  const drawH = ov.height * fitScale;
  const offX = (cssW - drawW) * 0.5 - ov.x * fitScale;
  const offY = (cssH - drawH) * 0.5 - ov.y * fitScale;
  return {
    toX: (wx: number) => wx * fitScale + offX,
    toY: (wy: number) => wy * fitScale + offY,
    fitScale,
  };
}

function drawSheetFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | undefined,
  cellW: number,
  cellH: number,
  frameIdx: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  if (!img || !img.naturalWidth) return;
  const cols = Math.max(1, Math.round(img.naturalWidth / cellW));
  const scaleX = img.naturalWidth / (cols * cellW);
  const col = frameIdx % cols;
  const row = Math.floor(frameIdx / cols);
  ctx.drawImage(
    img,
    col * cellW * scaleX,
    row * cellH * scaleX,
    cellW * scaleX,
    cellH * scaleX,
    dx,
    dy,
    dw,
    dh,
  );
}

export function drawTerrainBase(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  world: DioramaStaticWorld,
  assets: GuideAssets,
  mapper: StageCoordMapper,
  grade: DioramaGrade,
  lightTheme: boolean,
  timeMs: number,
  highContrastMap: boolean,
): void {
  const base = assetBase();
  const biome = biomeForGrade(grade);
  const tone = lightTheme ? 'day' : 'dark';
  const mapImg = getLoadedDioramaImage(`${base}map/${biome}-${tone}-1x.webp`);
  const fxAtlasImg = getLoadedDioramaImage(`${base}map/map-fx-atlas.webp`);
  const ov = world.overview;

  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = lightTheme ? '#DFD6C3' : '#181512';
  ctx.fillRect(0, 0, cssW, cssH);

  if (mapImg) {
    ctx.drawImage(
      mapImg,
      mapper.toX(ov.x),
      mapper.toY(ov.y),
      ov.width * mapper.fitScale,
      ov.height * mapper.fitScale,
    );
  }

  // 고대비 모드: 길 윤곽선 보강
  if (highContrastMap) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = lightTheme ? 'rgba(35, 30, 24, 0.72)' : 'rgba(255, 246, 216, 0.72)';
    ctx.lineWidth = Math.max(2, 3.2 * mapper.fitScale);
    ctx.beginPath();
    for (let i = 0; i < world.pathSegs.length; i++) {
      const seg = world.pathSegs[i]!;
      if (i === 0) ctx.moveTo(mapper.toX(seg.a.x), mapper.toY(seg.a.y));
      ctx.lineTo(mapper.toX(seg.b.x), mapper.toY(seg.b.y));
    }
    ctx.stroke();
    ctx.restore();
  }

  // 가로등 광원 & 수면 반짝임
  if (fxAtlasImg && assets.mapV2Meta.fxAtlas) {
    const frames = assets.mapV2Meta.fxAtlas.frames;
    const bioMeta = assets.mapV2Meta.biomes[biome];
    const lg = frames.lantern_glow;
    if (lg && bioMeta?.lanternSpots) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = lightTheme ? 0.2 : 0.48;
      for (const [cx, cy] of bioMeta.lanternSpots) {
        const p = projectCell(cx, cy);
        const sz = 42 * mapper.fitScale;
        ctx.drawImage(fxAtlasImg, lg[0], lg[1], lg[2], lg[3], mapper.toX(p.x) - sz / 2, mapper.toY(p.y) - sz * 0.72, sz, sz);
      }
      ctx.restore();
    }
    const ws = frames.water_shimmer;
    if (ws && bioMeta?.waterSpots?.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < bioMeta.waterSpots.length; i++) {
        const spot = bioMeta.waterSpots[i]!;
        const p = projectCell(spot.x, spot.y);
        ctx.globalAlpha = 0.25 + 0.16 * Math.sin(timeMs * 0.003 + i * 1.4);
        const sw = 46 * mapper.fitScale;
        const sh = 22 * mapper.fitScale;
        ctx.drawImage(fxAtlasImg, ws[0], ws[1], ws[2], ws[3], mapper.toX(p.x) - sw / 2, mapper.toY(p.y) - sh / 2, sw, sh);
      }
      ctx.restore();
    }
  }
}

export function drawPads(
  ctx: CanvasRenderingContext2D,
  mapper: StageCoordMapper,
  grade: DioramaGrade,
  lightTheme: boolean,
  occupiedSlots: ReadonlySet<string>,
  highlightedSlots: ReadonlySet<string>,
  selectedSlotId: string | null,
  hoveredSlotId: string | null,
  highContrastMap: boolean,
  timeMs: number,
  animate: boolean,
): void {
  const base = assetBase();
  const biome = biomeForGrade(grade);
  const padFile = lightTheme ? `${biome}-pads.webp` : `${biome}-pads-dark.webp`;
  const padImg = getLoadedDioramaImage(`${base}map/${padFile}`);
  const pw = r6Pad.size[0]!;
  const ph = r6Pad.size[1]!;
  const px = r6Pad.pivot[0]!;
  const py = r6Pad.pivot[1]!;
  const pulse = animate ? 0.5 + 0.5 * Math.sin(timeMs * 0.0055) : 0.75;

  for (const s of getGuideSlots()) {
    const cx = mapper.toX(s.wx);
    const cy = mapper.toY(s.wy);
    const isOccupied = occupiedSlots.has(s.id);
    const isSelected = selectedSlotId === s.id;
    const isHovered = hoveredSlotId === s.id;
    const isFeatured = highlightedSlots.has(s.id);

    if (padImg && padImg.naturalWidth >= pw * 2) {
      const frame = isSelected || isHovered ? 1 : 0;
      ctx.drawImage(
        padImg,
        frame * pw,
        0,
        pw,
        ph,
        cx - px * mapper.fitScale,
        cy - py * mapper.fitScale,
        pw * mapper.fitScale,
        ph * mapper.fitScale,
      );
    }

    if (highContrastMap && !isOccupied) {
      ctx.save();
      ctx.strokeStyle = lightTheme ? '#231E18' : '#FFF6D8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r6Pad.radius * mapper.fitScale, r6Pad.radius * R6_MAP_SQUASH * mapper.fitScale, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (!isOccupied && (isFeatured || isHovered || isSelected)) {
      ctx.save();
      const ringColor = isSelected || isHovered ? '#EAB04A' : '#45C7B3';
      ctx.strokeStyle = ringColor;
      ctx.fillStyle = isSelected || isHovered ? 'rgba(234, 176, 74, 0.24)' : `rgba(69, 199, 179, ${0.12 + pulse * 0.14})`;
      ctx.lineWidth = isSelected || isHovered ? 2.2 : 1.5;
      const rad = (r6Pad.radius * (isHovered ? 1.08 : 0.96 + pulse * 0.08)) * mapper.fitScale;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad, rad * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (isFeatured && !isSelected) {
        const cross = 4.5 * mapper.fitScale;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx - cross, cy);
        ctx.lineTo(cx + cross, cy);
        ctx.moveTo(cx, cy - cross * R6_MAP_SQUASH);
        ctx.lineTo(cx, cy + cross * R6_MAP_SQUASH);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

export function drawTowerSprite(
  ctx: CanvasRenderingContext2D,
  assets: GuideAssets,
  mapper: StageCoordMapper,
  type: R6TowerId,
  level: number,
  wx: number,
  wy: number,
  dir: number,
  deployAgeMs: number,
  attackAgeMs: number,
  boostRing: boolean,
): { mx: number; my: number } {
  const base = assetBase();
  const stage = evolutionAt(Math.max(1, Math.min(20, Math.round(level)))).stage;
  const form = assets.towers[type]?.[stage];
  const cx = mapper.toX(wx);
  const cy = mapper.toY(wy);

  if (!form) {
    return { mx: wx, my: wy - 16 };
  }
  const bodySheet = assets.sheets[form.body];
  const headSheet = assets.sheets[form.head];
  if (!bodySheet || !headSheet) {
    return { mx: wx, my: wy - 16 };
  }

  const bodyImg = getLoadedDioramaImage(`${base}${bodySheet.file}`);
  const headImg = getLoadedDioramaImage(`${base}${headSheet.file}`);
  const baseScale = R6_TOWER_SCALES[type][stage] ?? form.scale;
  const sc = baseScale * mapper.fitScale;

  const deploy = towerDeployMotion(deployAgeMs, false, TMP_DEPLOY_MOTION);
  const atk = towerAttackMotion(type, attackAgeMs, 1, form.attack, false, 0, TMP_ATTACK_MOTION);

  if (boostRing) {
    ctx.save();
    ctx.strokeStyle = '#EAB04A';
    ctx.fillStyle = 'rgba(234, 176, 74, 0.22)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1, 24 * sc, 13.5 * sc, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 접지 그림자
  ctx.save();
  ctx.fillStyle = 'rgba(18, 22, 27, 0.34)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2 * mapper.fitScale, 20 * sc, 11 * sc, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const bSx = deploy.bodyScaleX * atk.bodyScaleX;
  const bSy = deploy.bodyScaleY * atk.bodyScaleY;
  drawSheetFrame(
    ctx,
    bodyImg,
    bodySheet.width,
    bodySheet.height,
    form.bodyFrame,
    cx - bodySheet.pivot[0] * sc * bSx,
    cy - bodySheet.pivot[1] * sc * bSy,
    bodySheet.width * sc * bSx,
    bodySheet.height * sc * bSy,
  );

  const hx = cx + (form.mount[0] - bodySheet.pivot[0]) * sc * bSx;
  const hy = cy + (form.mount[1] - bodySheet.pivot[1]) * sc * bSy - deploy.headDropPx * sc;
  drawSheetFrame(
    ctx,
    headImg,
    headSheet.width,
    headSheet.height,
    dir,
    hx - headSheet.pivot[0] * sc * atk.headScaleX - atk.recoilOffsetPx * 0.2,
    hy - headSheet.pivot[1] * sc * atk.headScaleY,
    headSheet.width * sc * atk.headScaleX,
    headSheet.height * sc * atk.headScaleY,
  );

  const headWorldX = wx + (form.mount[0] - bodySheet.pivot[0]) * baseScale;
  const headWorldY = wy + (form.mount[1] - bodySheet.pivot[1]) * baseScale;
  const mPt = form.muzzles?.[dir]?.[0] ?? [0, -6];
  return {
    mx: headWorldX + mPt[0] * baseScale,
    my: headWorldY + mPt[1] * baseScale,
  };
}

export function drawMonsterSprite(
  ctx: CanvasRenderingContext2D,
  mapper: StageCoordMapper,
  entityId: EntityId,
  wx: number,
  wy: number,
  dir: Monster3dDir,
  cellProg: number,
  hpRatio: number,
  opts: {
    boss?: boolean;
    flying?: boolean;
    slowed?: boolean;
    isHit?: boolean;
    spotlight?: boolean;
    scaleMul?: number;
  } = {},
): void {
  const meta = monster3dMeta(entityId);
  if (!meta) return;
  const base = assetBase();
  const img = getLoadedDioramaImage(`${base}${meta.lo.image}`);
  const aData = guideJsonCache.get(`${base}${meta.lo.atlas}`) as MonsterAtlasJson | undefined;
  const dispScale = (monster3dDisplayScale(entityId) || 0.85) * (opts.scaleMul ?? 1);
  const cx = mapper.toX(wx);
  const cy = mapper.toY(wy);
  const liftY = opts.flying ? 16 * mapper.fitScale : 0;

  if (opts.spotlight) {
    ctx.save();
    ctx.strokeStyle = '#EAB04A';
    ctx.fillStyle = 'rgba(234, 176, 74, 0.2)';
    ctx.lineWidth = 2;
    const sr = (opts.boss ? 28 : 20) * mapper.fitScale * (opts.scaleMul ?? 1);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2, sr, sr * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 그림자
  ctx.save();
  ctx.fillStyle = opts.slowed ? 'rgba(56, 189, 248, 0.38)' : 'rgba(18, 22, 27, 0.32)';
  const r = (opts.boss ? 20 : 12) * mapper.fitScale * (opts.scaleMul ?? 1);
  ctx.beginPath();
  ctx.ellipse(cx, cy, r, r * 0.56, 0, 0, Math.PI * 2);
  ctx.fill();
  if (opts.flying) {
    ctx.strokeStyle = 'rgba(69, 199, 179, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.restore();

  if (img && aData) {
    const anim: 'walk' | 'hit' = opts.isHit ? 'hit' : 'walk';
    const fIdx = anim === 'hit'
      ? 0
      : Math.floor((((cellProg / meta.strideCells) % 1) * meta.frames.walk + meta.frames.walk) % meta.frames.walk);
    const fd = aData.frames[monster3dFrameName(anim, dir, fIdx)] ?? aData.frames[monster3dFrameName('walk', dir, 0)];
    if (fd) {
      const drawSc = ((dispScale * 0.92) / meta.lo.texelPerWorld) * mapper.fitScale;
      const orig = meta.origin.move;
      const ox = fd.sourceSize.w * orig[0];
      const oy = fd.sourceSize.h * orig[1];
      const dx = cx + (fd.spriteSourceSize.x - ox) * drawSc;
      const dy = cy - liftY + (fd.spriteSourceSize.y - oy) * drawSc;
      ctx.drawImage(img, fd.frame.x, fd.frame.y, fd.frame.w, fd.frame.h, dx, dy, fd.frame.w * drawSc, fd.frame.h * drawSc);
      if (opts.isHit) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28;
        ctx.drawImage(img, fd.frame.x, fd.frame.y, fd.frame.w, fd.frame.h, dx, dy, fd.frame.w * drawSc, fd.frame.h * drawSc);
        ctx.restore();
      }
    }
  }

  // 체력 바
  if (hpRatio > 0) {
    const barW = (opts.boss ? 34 : 22) * mapper.fitScale * (opts.scaleMul ?? 1);
    const bx = cx - barW / 2;
    const by = cy - liftY - (opts.boss ? 54 : 38) * mapper.fitScale * (opts.scaleMul ?? 1);
    ctx.fillStyle = '#181410';
    ctx.fillRect(bx - 1, by - 1, barW + 2, 5);
    ctx.fillStyle = opts.boss ? '#F59E0B' : '#2FB5A3';
    ctx.fillRect(bx, by, Math.max(2, barW * Math.min(1, hpRatio)), 3);
  }
}

export function drawVfxFrame(
  ctx: CanvasRenderingContext2D,
  assets: GuideAssets,
  mapper: StageCoordMapper,
  kind: string,
  wx: number,
  wy: number,
  progress01: number,
  scale: number,
  rot = 0,
): void {
  if (progress01 < 0 || progress01 >= 1) return;
  const vfxImg = getLoadedDioramaImage(`${assetBase()}vfx/vfx3d-lo.webp`);
  if (!vfxImg || !assets.vfx3dAtlas) return;
  const eff = assets.vfx3dAtlas.meta.effects[kind];
  if (!eff) return;
  const fIdx = Math.min(eff.frames - 1, Math.floor(progress01 * eff.frames));
  const fd = assets.vfx3dAtlas.frames[`${kind}.${fIdx}`];
  if (!fd) return;
  const sc = (scale / assets.vfx3dAtlas.meta.texelPerWorld) * mapper.fitScale;
  const ox = fd.sourceSize.w * eff.origin[0];
  const oy = fd.sourceSize.h * eff.origin[1];
  ctx.save();
  ctx.translate(mapper.toX(wx), mapper.toY(wy));
  if (rot) ctx.rotate(rot);
  ctx.drawImage(
    vfxImg,
    fd.frame.x,
    fd.frame.y,
    fd.frame.w,
    fd.frame.h,
    (fd.spriteSourceSize.x - ox) * sc,
    (fd.spriteSourceSize.y - oy) * sc,
    fd.frame.w * sc,
    fd.frame.h * sc,
  );
  ctx.restore();
}

export function drawRangeOverlay(
  ctx: CanvasRenderingContext2D,
  mapper: StageCoordMapper,
  wx: number,
  wy: number,
  rangeMilli: number,
  coveredCells: readonly GuidePathCellInfo[],
  accent = '#45C7B3',
  fillRgba = 'rgba(69, 199, 179, 0.14)',
  cellRgba = 'rgba(69, 199, 179, 0.28)',
): void {
  const rx = (rangeMilli / 1000) * 64 * R6_MAP_SCALE * mapper.fitScale;
  const ry = rx * R6_MAP_SQUASH;
  const cx = mapper.toX(wx);
  const cy = mapper.toY(wy);

  // 사거리 안의 실제 길 칸 표시
  ctx.save();
  for (const c of coveredCells) {
    const px = mapper.toX(c.wx);
    const py = mapper.toY(c.wy);
    const cr = 18 * mapper.fitScale;
    ctx.fillStyle = cellRgba;
    ctx.beginPath();
    ctx.ellipse(px, py, cr, cr * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = fillRgba;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function drawGate(
  ctx: CanvasRenderingContext2D,
  assets: GuideAssets,
  mapper: StageCoordMapper,
  lightTheme: boolean,
  part: 'back' | 'front',
): void {
  const base = assetBase();
  const tone = lightTheme ? 'day' : 'dark';
  const suffix = lightTheme ? '-1x.webp' : '-dark-1x.webp';
  const img = getLoadedDioramaImage(`${base}map/gate-${part}${suffix}`);
  if (!img) return;
  const slice = assets.mapV2Meta.gates[tone]['1x'][part];
  ctx.drawImage(
    img,
    mapper.toX(slice.worldX),
    mapper.toY(slice.worldY),
    slice.displayW * mapper.fitScale,
    slice.displayH * mapper.fitScale,
  );
}
