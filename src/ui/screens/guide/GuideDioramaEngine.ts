import { MAPS } from '../../../content';
import { R6_TOWERS, type EntityId, type R6TowerId, type Species } from '../../../contracts/balanceV2';
import { evolutionAt } from '../../../domain/r6Towers';
import { headDirection, type R6Manifest, type R6TowerPack, type TowerFormArt } from '../../../game/r6/manifest';
import { biomeForGrade, type MapBiome } from '../../../game/r6/mapPhase';
import { projectField, r6Pad, R6_MAP_SCALE, R6_MAP_SQUASH } from '../../../game/r6/mapProjection';
import {
  monster3dDir,
  monster3dDisplayScale,
  monster3dFrameName,
  monster3dMeta,
  type Monster3dDir,
} from '../../../game/r6/monsters3d';
import { towerAttackMotion, towerDeployMotion, type TowerAttackMotionResult, type TowerDeployMotionResult } from '../../../game/r6/towerKinematics';
import { R6_TOWER_SCALES } from '../../../game/r6/towerScale';
import {
  BIOME_MONSTER_LINEUP,
  ensureDioramaSharedAssets,
  getDioramaStaticWorld,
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

const TICK_MS = 1000 / 30;
const FALLBACK_PROJECTION: R6Manifest['projection'] = { zeroBearingDeg: -135, squashY: R6_MAP_SQUASH };
const GUIDE_FEATURED_SLOT_SET: ReadonlySet<string> = new Set(GUIDE_FEATURED_SLOTS);
const EMPTY_SLOT_SET: ReadonlySet<string> = new Set();
const QUIZ_OCCUPIED_SET: ReadonlySet<string> = new Set(['garden_u-s12']);
const ROLE_ACCENT: Readonly<Record<R6TowerId, string>> = {
  rail: '#45C7B3',
  mortar: '#E49D52',
  cryo: '#7DB8E8',
  prism: '#B59AE8',
  hangar: '#7CC46E',
  bastion: '#EAB04A',
};
const SCRATCH_OCCUPIED_SET = new Set<string>();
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
function sampleWorldPath(world: DioramaStaticWorld, t01: number): { x: number; y: number; dx: number; dy: number; cellProg: number } {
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
function setupCanvas(canvas: HTMLCanvasElement, fallbackW = 640, fallbackH = 380) {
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

function createOverviewMapper(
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

function drawTerrainBase(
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

function drawPads(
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

function drawTowerSprite(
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

function drawMonsterSprite(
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

function drawVfxFrame(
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

function drawRangeOverlay(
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

function drawGate(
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

// -----------------------------------------------------------------------------
// 1장 렌더러: 실전 4대 바이옴 4박 인터랙티브 전장
// -----------------------------------------------------------------------------
export function renderGuideFlowStage(
  canvas: HTMLCanvasElement,
  assets: GuideAssets,
  opts: GuideFlowRenderOpts,
): StageCoordMapper | null {
  const setup = setupCanvas(canvas, 640, 390);
  if (!setup) return null;
  const { ctx, cssW, cssH } = setup;
  const world = getDioramaStaticWorld();
  const mapper = createOverviewMapper(world, cssW, cssH, 'cover');

  drawTerrainBase(ctx, cssW, cssH, world, assets, mapper, opts.grade, opts.lightTheme, opts.timeMs, opts.highContrastMap);

  const activeTowers = opts.beat === 0 ? [] : opts.placedTowers;
  const occupied = SCRATCH_OCCUPIED_SET;
  occupied.clear();
  for (let i = 0; i < activeTowers.length; i++) occupied.add(activeTowers[i]!.slotId);
  const featured = opts.beat === 1 ? GUIDE_FEATURED_SLOT_SET : EMPTY_SLOT_SET;
  drawPads(
    ctx,
    mapper,
    opts.grade,
    opts.lightTheme,
    occupied,
    featured,
    null,
    opts.hoveredSlotId,
    opts.highContrastMap,
    opts.timeMs,
    opts.animate,
  );

  // 1단계(설치) 또는 호버 시 사거리 표시
  if (opts.beat === 1) {
    for (const tw of activeTowers) {
      const pos = world.slotMap.get(tw.slotId);
      if (!pos) continue;
      const rangeMilli = tw.type === 'cryo' ? 2000 : tw.type === 'mortar' ? 2400 : 2500;
      const covered = coveredPathCellsForSlot(tw.slotId, rangeMilli);
      drawRangeOverlay(ctx, mapper, pos.x, pos.y, rangeMilli, covered);
    }
  } else if (opts.hoveredSlotId) {
    const ht = activeTowers.find(t => t.slotId === opts.hoveredSlotId);
    const pos = ht ? world.slotMap.get(ht.slotId) : null;
    if (ht && pos) {
      const rangeMilli = ht.type === 'cryo' ? 2000 : ht.type === 'mortar' ? 2400 : 2500;
      drawRangeOverlay(ctx, mapper, pos.x, pos.y, rangeMilli, coveredPathCellsForSlot(ht.slotId, rangeMilli));
    }
  }

  // 0단계(준비): 길 입구 방향 표시
  if (opts.beat === 0) {
    const startPt = sampleWorldPath(world, 0.03);
    const nextPt = sampleWorldPath(world, 0.08);
    const pulse = opts.animate ? 0.5 + 0.5 * Math.sin(opts.timeMs * 0.006) : 0.7;
    ctx.save();
    ctx.strokeStyle = '#EAB04A';
    ctx.fillStyle = `rgba(234, 176, 74, ${0.22 + pulse * 0.16})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(startPt.x), mapper.toY(startPt.y), 20 * mapper.fitScale, 12 * mapper.fitScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(mapper.toX(startPt.x), mapper.toY(startPt.y));
    ctx.lineTo(mapper.toX(nextPt.x), mapper.toY(nextPt.y));
    ctx.stroke();
    ctx.restore();
  }

  // 2단계(전투): 실제 3D 적 행군
  const mLineup = BIOME_MONSTER_LINEUP[opts.grade];
  const cycleT = opts.animate ? ((opts.timeMs % 9000) / 9000) : 0.44;
  interface FlowEnemy {
    entityId: EntityId;
    boss: boolean;
    wx: number;
    wy: number;
    dir: Monster3dDir;
    cellProg: number;
    hpRatio: number;
    slowed: boolean;
    isHit: boolean;
  }
  const enemies: FlowEnemy[] = [];
  if (opts.beat === 2) {
    const specs: ReadonlyArray<{ idx: number; offset: number; span: number; boss: boolean }> = [
      { idx: 0, offset: 0.12, span: 0.68, boss: false },
      { idx: 1, offset: 0.24, span: 0.62, boss: false },
      { idx: 0, offset: 0.03, span: 0.65, boss: false },
      { idx: 2, offset: 0.0, span: 0.52, boss: true },
    ];
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i]!;
      const t01 = (sp.offset + cycleT * sp.span) % 0.88;
      const pt = sampleWorldPath(world, t01);
      const hpRatio = Math.max(0.22, 1 - t01 * (sp.boss ? 0.52 : 0.85));
      enemies.push({
        entityId: mLineup[sp.idx]!,
        boss: sp.boss,
        wx: pt.x,
        wy: pt.y,
        dir: monster3dDir(pt.dx, pt.dy, 'e'),
        cellProg: pt.cellProg,
        hpRatio,
        slowed: i === 1 && t01 > 0.25,
        isHit: i === 0 && opts.animate && ((opts.timeMs % 950) > 740),
      });
    }
  }

  // Y-Sort 렌더링 (성문 뒤 · 타워 · 3D 적 · 성문 앞)
  type QItem =
    | { y: number; kind: 'gateBack' }
    | { y: number; kind: 'gateFront' }
    | { y: number; kind: 'tower'; tw: GuidePlacedTower; wx: number; wy: number }
    | { y: number; kind: 'enemy'; e: FlowEnemy };

  const queue: QItem[] = [
    { y: assets.mapV2Meta.gatePlaneY - 0.5, kind: 'gateBack' },
    { y: assets.mapV2Meta.gatePlaneY + 18, kind: 'gateFront' },
  ];
  for (const tw of activeTowers) {
    const pos = world.slotMap.get(tw.slotId);
    if (pos) queue.push({ y: pos.y, kind: 'tower', tw, wx: pos.x, wy: pos.y });
  }
  for (const e of enemies) queue.push({ y: e.wy, kind: 'enemy', e });
  queue.sort((a, b) => a.y - b.y);

  const muzzles = new Map<string, { mx: number; my: number }>();
  const lead = enemies[0];
  const shotPhase = opts.animate ? ((opts.timeMs % 950) / 950) : 0.32;

  for (const item of queue) {
    if (item.kind === 'gateBack') {
      drawGate(ctx, assets, mapper, opts.lightTheme, 'back');
    } else if (item.kind === 'gateFront') {
      drawGate(ctx, assets, mapper, opts.lightTheme, 'front');
    } else if (item.kind === 'tower') {
      const target = lead;
      const dir = target
        ? headDirection(target.wx - item.wx, target.wy - item.wy, assets.projection ?? FALLBACK_PROJECTION)
        : 5;
      const deployAge = item.tw.placedAtMs > 0 ? Math.max(0, opts.timeMs - item.tw.placedAtMs) : -1;
      const attackAge = opts.beat === 2 ? shotPhase * 950 : 9999;
      const m = drawTowerSprite(
        ctx,
        assets,
        mapper,
        item.tw.type,
        item.tw.level,
        item.wx,
        item.wy,
        dir,
        deployAge,
        attackAge,
        opts.goldPulseMs > 0 && opts.timeMs - opts.goldPulseMs < 1100,
      );
      muzzles.set(item.tw.slotId, m);
    } else {
      const e = item.e;
      drawMonsterSprite(ctx, mapper, e.entityId, e.wx, e.wy, e.dir, e.cellProg, e.hpRatio, {
        boss: e.boss,
        slowed: e.slowed,
        isHit: e.isHit,
      });
    }
  }

  // 전투 빔 & 3D VFX
  if (opts.beat === 2 && lead) {
    for (const tw of activeTowers) {
      const m = muzzles.get(tw.slotId);
      if (!m) continue;
      if (tw.type === 'rail' && shotPhase < 0.35) {
        ctx.save();
        ctx.globalAlpha = 1 - shotPhase / 0.35;
        ctx.strokeStyle = '#45C7B3';
        ctx.lineWidth = 2.8 * mapper.fitScale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(mapper.toX(m.mx), mapper.toY(m.my));
        ctx.lineTo(mapper.toX(lead.wx), mapper.toY(lead.wy - 14));
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.1 * mapper.fitScale;
        ctx.stroke();
        ctx.restore();
        drawVfxFrame(ctx, assets, mapper, 'spark', lead.wx, lead.wy - 14, shotPhase / 0.35, 0.56);
      } else if (tw.type === 'cryo' && shotPhase < 0.45) {
        const p = shotPhase / 0.45;
        const pos = world.slotMap.get(tw.slotId);
        if (pos) {
          ctx.save();
          ctx.globalAlpha = 1 - p;
          ctx.strokeStyle = '#7DB8E8';
          ctx.lineWidth = 2.2 * mapper.fitScale;
          const r = (24 + p * 86) * mapper.fitScale;
          ctx.beginPath();
          ctx.ellipse(mapper.toX(pos.x), mapper.toY(pos.y), r, r * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      } else if (tw.type === 'mortar') {
        const ft = shotPhase;
        const px = m.mx + (lead.wx - m.mx) * ft;
        const py = m.my + (lead.wy - 8 - m.my) * ft - Math.sin(ft * Math.PI) * 44;
        ctx.save();
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(mapper.toX(px), mapper.toY(py), 4 * mapper.fitScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (ft > 0.8) {
          drawVfxFrame(ctx, assets, mapper, 'explosion', lead.wx, lead.wy - 6, (ft - 0.8) / 0.2, 0.62);
        }
      }
    }
  }

  // 배치 먼지 VFX
  for (const tw of activeTowers) {
    if (tw.placedAtMs <= 0) continue;
    const age = opts.timeMs - tw.placedAtMs;
    if (age >= 0 && age < 450) {
      const pos = world.slotMap.get(tw.slotId);
      if (pos) drawVfxFrame(ctx, assets, mapper, 'dust', pos.x, pos.y + 4, age / 450, 0.72);
    }
  }

  // 4단계(회복): 성문 회복 파동
  if (opts.beat === 3) {
    const gx = assets.mapV2Meta.gates[opts.lightTheme ? 'day' : 'dark']['1x'].front.worldX + 26;
    const gy = assets.mapV2Meta.gatePlaneY - 8;
    const waveP = opts.animate ? ((opts.timeMs % 1800) / 1800) : 0.45;
    ctx.save();
    ctx.strokeStyle = '#45C7B3';
    ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.85 - waveP * 0.65;
    const rx = (28 + waveP * 44) * mapper.fitScale;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(gx), mapper.toY(gy), rx, rx * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 전투 중 정답 골드 체험 팝업
  if (opts.goldPulseMs > 0) {
    const age = opts.timeMs - opts.goldPulseMs;
    if (age >= 0 && age < 1200) {
      const p = age / 1200;
      ctx.save();
      ctx.globalAlpha = 1 - p * 0.85;
      ctx.font = `800 ${Math.round(16 * Math.max(0.9, mapper.fitScale))}px "Paperlogy", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FCD34D';
      ctx.strokeStyle = '#1F1912';
      ctx.lineWidth = 3;
      const text = '+19골드';
      ctx.strokeText(text, cssW * 0.5, cssH * 0.24 - p * 26);
      ctx.fillText(text, cssW * 0.5, cssH * 0.24 - p * 26);
      ctx.restore();
    }
  }

  return mapper;
}

// -----------------------------------------------------------------------------
// 2장 렌더러: 문제 풀이 · 연속 정답 보너스 연동 미니 전장
// -----------------------------------------------------------------------------
export function renderGuideQuizMiniStage(
  canvas: HTMLCanvasElement,
  assets: GuideAssets,
  opts: GuideQuizMiniOpts,
): void {
  const setup = setupCanvas(canvas, 300, 170);
  if (!setup) return;
  const { ctx, cssW, cssH } = setup;
  const world = getDioramaStaticWorld();
  const focusPos = world.slotMap.get('garden_u-s12') ?? { x: 480, y: 286 };

  // s12 주변 클로즈업 크롭
  const zoom = Math.max(cssW / 290, cssH / 165);
  const mapper: StageCoordMapper = {
    toX: (wx: number) => (wx - focusPos.x) * zoom + cssW * 0.44,
    toY: (wy: number) => (wy - focusPos.y) * zoom + cssH * 0.62,
    fitScale: zoom,
  };

  drawTerrainBase(ctx, cssW, cssH, world, assets, mapper, opts.grade, opts.lightTheme, opts.timeMs, false);

  const speedMul = opts.boostTier === 2 ? 1.4 : opts.boostTier === 1 ? 1.25 : 1.0;
  const fireCycleMs = Math.round(920 / speedMul);
  const shotPhase = opts.animate ? ((opts.timeMs % fireCycleMs) / fireCycleMs) : 0.28;
  const t01 = opts.animate ? 0.46 + ((opts.timeMs % 4800) / 4800) * 0.18 : 0.54;
  const ep = sampleWorldPath(world, t01);
  const dir = headDirection(ep.x - focusPos.x, ep.y - focusPos.y, assets.projection ?? FALLBACK_PROJECTION);

  const mLineup = BIOME_MONSTER_LINEUP[opts.grade];
  const level = opts.boostTier === 2 ? 12 : opts.boostTier === 1 ? 6 : 1;

  // 발밑 패드
  drawPads(ctx, mapper, opts.grade, opts.lightTheme, QUIZ_OCCUPIED_SET, EMPTY_SLOT_SET, null, null, false, opts.timeMs, opts.animate);

  const items: Array<{ y: number; draw: () => void }> = [
    {
      y: ep.y,
      draw: () =>
        drawMonsterSprite(ctx, mapper, mLineup[0], ep.x, ep.y, monster3dDir(ep.dx, ep.dy, 'w'), ep.cellProg, 0.72, {
          isHit: shotPhase < 0.24,
        }),
    },
    {
      y: focusPos.y,
      draw: () => {
        const m = drawTowerSprite(
          ctx,
          assets,
          mapper,
          'rail',
          level,
          focusPos.x,
          focusPos.y,
          dir,
          -1,
          shotPhase * fireCycleMs,
          opts.boostTier > 0,
        );
        if (shotPhase < 0.32) {
          ctx.save();
          ctx.globalAlpha = 1 - shotPhase / 0.32;
          ctx.strokeStyle = opts.boostTier > 0 ? '#EAB04A' : '#45C7B3';
          ctx.lineWidth = (opts.boostTier === 2 ? 3.8 : 2.6) * Math.min(1.3, zoom);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(mapper.toX(m.mx), mapper.toY(m.my));
          ctx.lineTo(mapper.toX(ep.x), mapper.toY(ep.y - 14));
          ctx.stroke();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
          drawVfxFrame(ctx, assets, mapper, 'spark', ep.x, ep.y - 14, shotPhase / 0.32, 0.52);
        }
      },
    },
  ];
  items.sort((a, b) => a.y - b.y);
  for (const it of items) it.draw();

  if (opts.rewardFlashMs > 0) {
    const age = opts.timeMs - opts.rewardFlashMs;
    if (age >= 0 && age < 1000) {
      const p = age / 1000;
      ctx.save();
      ctx.globalAlpha = 1 - p * 0.85;
      ctx.font = '800 15px "Paperlogy", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#1F1912';
      ctx.lineWidth = 3;
      const msg = opts.boostTier > 0 ? '연속 가속 발동' : '+골드 획득';
      ctx.strokeText(msg, cssW * 0.5, cssH * 0.22 - p * 18);
      ctx.fillStyle = '#FCD34D';
      ctx.fillText(msg, cssW * 0.5, cssH * 0.22 - p * 18);
      ctx.restore();
    }
  }
}

// -----------------------------------------------------------------------------
// 3장 렌더러: 실전 맵 6종 타워 배치 · 20단계 진화 · 무기 I~IV 샌드박스
// -----------------------------------------------------------------------------
export function renderGuideTowerSandbox(
  canvas: HTMLCanvasElement,
  assets: GuideAssets,
  opts: GuideSandboxRenderOpts,
): StageCoordMapper | null {
  const setup = setupCanvas(canvas, 640, 360);
  if (!setup) return null;
  const { ctx, cssW, cssH } = setup;
  const world = getDioramaStaticWorld();
  const mapper = createOverviewMapper(world, cssW, cssH, 'cover');

  drawTerrainBase(ctx, cssW, cssH, world, assets, mapper, opts.grade, opts.lightTheme, opts.timeMs, opts.highContrastMap);

  const selectedPos = world.slotMap.get(opts.slotId) ?? world.slotMap.get(GUIDE_DEFAULT_SANDBOX_SLOT)!;
  const neighborSlotId = opts.towerId === 'bastion'
    ? (opts.slotId === 'garden_u-s12' ? 'garden_u-s08' : 'garden_u-s12')
    : null;
  const occupied = SCRATCH_OCCUPIED_SET;
  occupied.clear();
  occupied.add(opts.slotId);
  if (neighborSlotId) occupied.add(neighborSlotId);

  drawPads(
    ctx,
    mapper,
    opts.grade,
    opts.lightTheme,
    occupied,
    GUIDE_FEATURED_SLOT_SET,
    opts.slotId,
    opts.hoveredSlotId,
    opts.highContrastMap,
    opts.timeMs,
    opts.animate,
  );

  // 사거리 + 커버 길 칸
  const covered = coveredPathCellsForSlot(opts.slotId, opts.rangeMilli);
  const roleAccent = ROLE_ACCENT;
  drawRangeOverlay(
    ctx,
    mapper,
    selectedPos.x,
    selectedPos.y,
    opts.rangeMilli,
    covered,
    roleAccent[opts.towerId],
    'rgba(69, 199, 179, 0.13)',
    'rgba(234, 176, 74, 0.32)',
  );

  // 방벽 기지: 아군 지원 오라 링 추가 표시
  if (opts.towerId === 'bastion') {
    const auraMilli = opts.level >= 18 ? 2700 : opts.level >= 12 ? 2500 : opts.level >= 6 ? 2350 : 2200;
    const rx = (auraMilli / 1000) * 64 * R6_MAP_SCALE * mapper.fitScale;
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#EAB04A';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(selectedPos.x), mapper.toY(selectedPos.y), rx, rx * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 가상 표적 적들 (사거리 근처 경로를 통과)
  const targetEntity: EntityId = opts.towerId === 'hangar' ? 'elf-special-t1' : BIOME_MONSTER_LINEUP[opts.grade][0];
  const isFlying = opts.towerId === 'hangar';
  const cycle = opts.animate ? ((opts.timeMs % 5200) / 5200) : 0.42;
  const targets = [0, 0.08, 0.16].map((offset, idx) => {
    const t01 = (0.28 + cycle * 0.45 + offset) % 0.88;
    const pt = sampleWorldPath(world, t01);
    return {
      idx,
      wx: pt.x,
      wy: pt.y,
      dir: monster3dDir(pt.dx, pt.dy, 'e'),
      cellProg: pt.cellProg,
      hpRatio: Math.max(0.3, 0.92 - idx * 0.18),
    };
  });

  // 가장 가까운 표적 선택
  let mainTarget = targets[0]!;
  let bestD = Infinity;
  for (const t of targets) {
    const d = Math.hypot(t.wx - selectedPos.x, (t.wy - selectedPos.y) / R6_MAP_SQUASH);
    if (d < bestD) {
      bestD = d;
      mainTarget = t;
    }
  }

  const weaponTier = evolutionAt(opts.level).weapon; // 0..3
  const shotPhase = opts.animate ? ((opts.timeMs % 1050) / 1050) : 0.25;
  const dir = headDirection(mainTarget.wx - selectedPos.x, mainTarget.wy - selectedPos.y, assets.projection ?? FALLBACK_PROJECTION);

  type Q =
    | { y: number; kind: 'gateBack' }
    | { y: number; kind: 'gateFront' }
    | { y: number; kind: 'mainTower' }
    | { y: number; kind: 'neighborTower'; wx: number; wy: number }
    | { y: number; kind: 'target'; t: (typeof targets)[number] };

  const queue: Q[] = [
    { y: assets.mapV2Meta.gatePlaneY - 0.5, kind: 'gateBack' },
    { y: assets.mapV2Meta.gatePlaneY + 18, kind: 'gateFront' },
    { y: selectedPos.y, kind: 'mainTower' },
  ];
  if (neighborSlotId) {
    const np = world.slotMap.get(neighborSlotId);
    if (np) queue.push({ y: np.y, kind: 'neighborTower', wx: np.x, wy: np.y });
  }
  for (const t of targets) queue.push({ y: t.wy, kind: 'target', t });
  queue.sort((a, b) => a.y - b.y);

  let muzzle = { mx: selectedPos.x, my: selectedPos.y - 16 };
  const deployAge = opts.placedAtMs > 0 ? Math.max(0, opts.timeMs - opts.placedAtMs) : -1;

  for (const item of queue) {
    if (item.kind === 'gateBack') {
      drawGate(ctx, assets, mapper, opts.lightTheme, 'back');
    } else if (item.kind === 'gateFront') {
      drawGate(ctx, assets, mapper, opts.lightTheme, 'front');
    } else if (item.kind === 'neighborTower') {
      drawTowerSprite(ctx, assets, mapper, 'rail', 6, item.wx, item.wy, 5, -1, 9999, true);
    } else if (item.kind === 'mainTower') {
      muzzle = drawTowerSprite(
        ctx,
        assets,
        mapper,
        opts.towerId,
        opts.level,
        selectedPos.x,
        selectedPos.y,
        dir,
        deployAge,
        shotPhase * 1050,
        false,
      );
    } else {
      drawMonsterSprite(ctx, mapper, targetEntity, item.t.wx, item.t.wy, item.t.dir, item.t.cellProg, item.t.hpRatio, {
        flying: isFlying,
        slowed: opts.towerId === 'cryo',
        isHit: item.t === mainTarget && shotPhase < 0.25,
      });
    }
  }

  // 무기 단계(I~IV) 고유 공격 시각 효과
  if (opts.towerId === 'rail' && shotPhase < 0.36) {
    const alpha = 1 - shotPhase / 0.36;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = weaponTier === 3 ? '#FBBF24' : '#45C7B3';
    ctx.lineWidth = (2.4 + weaponTier * 0.7) * mapper.fitScale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mapper.toX(muzzle.mx), mapper.toY(muzzle.my));
    ctx.lineTo(mapper.toX(mainTarget.wx), mapper.toY(mainTarget.wy - 14));
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.2 * mapper.fitScale;
    ctx.stroke();
    ctx.restore();
    drawVfxFrame(ctx, assets, mapper, 'spark', mainTarget.wx, mainTarget.wy - 14, shotPhase / 0.36, 0.55 + weaponTier * 0.08);
  } else if (opts.towerId === 'mortar') {
    const ft = shotPhase;
    const px = muzzle.mx + (mainTarget.wx - muzzle.mx) * ft;
    const py = muzzle.my + (mainTarget.wy - 8 - muzzle.my) * ft - Math.sin(ft * Math.PI) * 52;
    ctx.save();
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(mapper.toX(px), mapper.toY(py), (4 + weaponTier * 0.5) * mapper.fitScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (ft > 0.72) {
      drawVfxFrame(ctx, assets, mapper, 'explosion', mainTarget.wx, mainTarget.wy - 6, (ft - 0.72) / 0.28, 0.58 + weaponTier * 0.12);
    }
  } else if (opts.towerId === 'cryo' && shotPhase < 0.55) {
    const p = shotPhase / 0.55;
    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.strokeStyle = '#7DB8E8';
    ctx.lineWidth = (2 + weaponTier * 0.5) * mapper.fitScale;
    const r = (24 + p * 96) * mapper.fitScale;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(selectedPos.x), mapper.toY(selectedPos.y), r, r * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else if (opts.towerId === 'prism' && shotPhase < 0.42) {
    const chainCount = Math.min(targets.length, weaponTier + 2);
    ctx.save();
    ctx.globalAlpha = 1 - shotPhase / 0.42;
    ctx.strokeStyle = weaponTier === 3 ? '#F59E0B' : '#C084FC';
    ctx.lineWidth = 2.6 * mapper.fitScale;
    ctx.beginPath();
    ctx.moveTo(mapper.toX(muzzle.mx), mapper.toY(muzzle.my));
    for (let i = 0; i < chainCount; i++) {
      const t = targets[i]!;
      ctx.lineTo(mapper.toX(t.wx), mapper.toY(t.wy - 14));
    }
    ctx.stroke();
    ctx.restore();
    drawVfxFrame(ctx, assets, mapper, 'prism', mainTarget.wx, mainTarget.wy - 14, shotPhase / 0.42, 0.62);
  } else if (opts.towerId === 'hangar') {
    const droneCount = weaponTier + 1;
    for (let i = 0; i < droneCount; i++) {
      const ang = (opts.animate ? opts.timeMs * 0.003 : 0.8) + (i * Math.PI * 2) / droneCount;
      const dx = mainTarget.wx + Math.cos(ang) * 28;
      const dy = mainTarget.wy - 22 + Math.sin(ang) * 14;
      ctx.save();
      ctx.fillStyle = '#7CC46E';
      ctx.strokeStyle = '#181410';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(mapper.toX(dx), mapper.toY(dy), 4.2 * mapper.fitScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (shotPhase < 0.3) {
        ctx.strokeStyle = '#A7F3D0';
        ctx.lineWidth = 1.4 * mapper.fitScale;
        ctx.beginPath();
        ctx.moveTo(mapper.toX(dx), mapper.toY(dy));
        ctx.lineTo(mapper.toX(mainTarget.wx), mapper.toY(mainTarget.wy - 16));
        ctx.stroke();
      }
      ctx.restore();
    }
  } else if (opts.towerId === 'bastion' && shotPhase < 0.5) {
    const p = shotPhase / 0.5;
    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.strokeStyle = '#EAB04A';
    ctx.lineWidth = 2.6 * mapper.fitScale;
    const r = (22 + p * 72) * mapper.fitScale;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(selectedPos.x), mapper.toY(selectedPos.y), r, r * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 배치/강화 착지 먼지 & 판매 환급 연출
  if (deployAge >= 0 && deployAge < 420) {
    drawVfxFrame(ctx, assets, mapper, 'dust', selectedPos.x, selectedPos.y + 4, deployAge / 420, 0.7);
  }
  if (opts.sellFlashMs > 0) {
    const age = opts.timeMs - opts.sellFlashMs;
    if (age >= 0 && age < 1100) {
      const p = age / 1100;
      ctx.save();
      ctx.globalAlpha = 1 - p * 0.85;
      ctx.font = '800 15px "Paperlogy", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#1F1912';
      ctx.lineWidth = 3;
      ctx.strokeText('60% 골드 환급', mapper.toX(selectedPos.x), mapper.toY(selectedPos.y - 36) - p * 22);
      ctx.fillStyle = '#FCD34D';
      ctx.fillText('60% 골드 환급', mapper.toX(selectedPos.x), mapper.toY(selectedPos.y - 36) - p * 22);
      ctx.restore();
    }
  }

  return mapper;
}

// -----------------------------------------------------------------------------
// 5장 렌더러: 적 종류 5종 × 3D 실물 보행 쇼케이스 (보병 · 특수 · 보스)
// -----------------------------------------------------------------------------
export function renderGuideSpeciesShowcase(
  canvas: HTMLCanvasElement,
  assets: GuideAssets,
  opts: GuideSpeciesShowcaseOpts,
): void {
  const setup = setupCanvas(canvas, 560, 176);
  if (!setup) return;
  const { ctx, cssW, cssH } = setup;
  const world = getDioramaStaticWorld();
  const centerPt = sampleWorldPath(world, 0.16);
  const zoom = Math.max(cssW / 320, cssH / 120);
  const mapper: StageCoordMapper = {
    toX: (wx: number) => (wx - centerPt.x) * zoom + cssW * 0.5,
    toY: (wy: number) => (wy - centerPt.y) * zoom + cssH * 0.62,
    fitScale: zoom,
  };

  drawTerrainBase(ctx, cssW, cssH, world, assets, mapper, opts.grade, opts.lightTheme, opts.timeMs, false);

  const lineup = SPECIES_SHOWCASE_LINEUP[opts.species];
  const walkProg = opts.animate ? (opts.timeMs / 1000) * 1.4 : 0.35;
  const slots: ReadonlyArray<{ idx: number; dx: number; dy: number; boss: boolean; flying: boolean; scaleMul: number }> = [
    { idx: 0, dx: -76, dy: 4, boss: false, flying: false, scaleMul: 1.12 },
    { idx: 1, dx: 0, dy: 0, boss: false, flying: opts.species === 'elf', scaleMul: 1.18 },
    { idx: 2, dx: 82, dy: 8, boss: true, flying: false, scaleMul: 1.05 },
  ];

  for (const s of slots) {
    const id = lineup[s.idx]!;
    const wx = centerPt.x + s.dx;
    const wy = centerPt.y + s.dy;
    const isFocused = opts.focusedIndex === s.idx;
    drawMonsterSprite(ctx, mapper, id, wx, wy, 'e', walkProg + s.idx * 0.3, 0, {
      boss: s.boss,
      flying: s.flying,
      spotlight: isFocused,
      scaleMul: s.scaleMul,
    });

    // 바위 거인 특수(재생 수정) 초록 재생 펄스
    if (opts.species === 'stone' && s.idx === 1) {
      const p = opts.animate ? ((opts.timeMs % 1600) / 1600) : 0.5;
      ctx.save();
      ctx.strokeStyle = '#45C7B3';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.85 - p * 0.7;
      const rr = (14 + p * 18) * zoom;
      ctx.beginPath();
      ctx.ellipse(mapper.toX(wx), mapper.toY(wy - 8), rr, rr * 0.56, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

export const ALL_R6_TOWER_IDS = R6_TOWERS;
export const GUIDE_TICK_MS = TICK_MS;
