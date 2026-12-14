import { MAPS } from '../../../content/maps';
import type { EntityId, R6TowerId } from '../../../contracts/balanceV2';
import { headDirection, type R6Manifest, type R6TowerPack, type TowerFormArt } from '../../../game/r6/manifest';
import { biomeForGrade, type MapBiome } from '../../../game/r6/mapPhase';
import { projectField, r6Overview, R6_MAP_SQUASH } from '../../../game/r6/mapProjection';
import {
  monster3dDir,
  monster3dDisplayScale,
  monster3dFrameName,
  monster3dMeta,
  type Monster3dDir,
  type Monster3dMeta,
} from '../../../game/r6/monsters3d';
import { towerAttackMotion, towerDeployMotion, type TowerAttackMotionResult, type TowerDeployMotionResult } from '../../../game/r6/towerKinematics';
import { R6_TOWER_SCALES } from '../../../game/r6/towerScale';

export type DioramaGrade = 3 | 4 | 5 | 6;

export interface DioramaTowerSpec {
  readonly slotId: string;
  readonly type: Extract<R6TowerId, 'rail' | 'cryo' | 'mortar' | 'prism'>;
  readonly stage: number;
  readonly label: string;
  readonly range: number;
  readonly cooldown: number;
  readonly dmg: number;
  readonly buildTick: number;
}

export interface PathSegment {
  readonly a: { readonly x: number; readonly y: number };
  readonly b: { readonly x: number; readonly y: number };
  readonly len: number;
  readonly start: number;
  readonly end: number;
}

export interface DioramaStaticWorld {
  readonly pathLength: number;
  readonly pathSegs: readonly PathSegment[];
  readonly totalPathDist: number;
  readonly slotMap: ReadonlyMap<string, { readonly x: number; readonly y: number }>;
  readonly overview: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly squashY: number;
}

export interface MonsterAtlasFrame {
  readonly frame: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly spriteSourceSize: { readonly x: number; readonly y: number };
  readonly sourceSize: { readonly w: number; readonly h: number };
}

export interface MonsterAtlasJson {
  readonly frames: Record<string, MonsterAtlasFrame>;
}

export interface Vfx3dEffectMeta {
  readonly frames: number;
  readonly origin: readonly [number, number];
}

export interface Vfx3dAtlasJson {
  readonly frames: Record<string, MonsterAtlasFrame>;
  readonly meta: {
    readonly texelPerWorld: number;
    readonly effects: Record<string, Vfx3dEffectMeta>;
  };
}

export interface MapV2MetaGateSlice {
  readonly worldX: number;
  readonly worldY: number;
  readonly displayW: number;
  readonly displayH: number;
}

export interface MapV2MetaBiomeInfo {
  readonly lanternSpots?: readonly (readonly [number, number])[];
  readonly waterSpots?: readonly { readonly x: number; readonly y: number }[];
}

export interface MapV2MetaJson {
  readonly gatePlaneY: number;
  readonly gates: Record<'day' | 'dark', { readonly '1x': { readonly back: MapV2MetaGateSlice; readonly front: MapV2MetaGateSlice } }>;
  readonly fxAtlas?: {
    readonly frames: Record<string, readonly [number, number, number, number]>;
  };
  readonly biomes: Record<string, MapV2MetaBiomeInfo>;
}

export interface DioramaAssets {
  readonly projection: R6Manifest['projection'];
  readonly sheets: R6Manifest['sheets'];
  readonly towers: Record<string, readonly TowerFormArt[]>;
  readonly mapV2Meta: MapV2MetaJson;
  readonly vfx3dAtlas: Vfx3dAtlasJson;
}

export interface SimEnemyState {
  readonly id: number;
  readonly entityId: EntityId;
  readonly spawnTick: number;
  readonly maxHp: number;
  readonly speed: number;
  readonly boss: boolean;
  hp: number;
  t01: number;
  alive: boolean;
  falling: boolean;
  fallStartTick: number;
  hitTick: number;
  slowUntilTick: number;
  dir: Monster3dDir;
  x: number;
  y: number;
  cellProg: number;
}

export interface SimTowerState extends DioramaTowerSpec {
  readonly idx: number;
  readonly x: number;
  readonly y: number;
  nextFireTick: number;
  lastFireTick: number;
  dir: number;
}

export interface SimVfxEvent {
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly startTick: number;
  readonly durationTicks: number;
  readonly scale: number;
  readonly rot?: number;
}

export interface SimBeam {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly startTick: number;
  readonly durationTicks: number;
  readonly color: string;
  readonly width: number;
}

export interface SimShell {
  readonly x0: number;
  readonly y0: number;
  readonly tx: number;
  readonly ty: number;
  readonly startTick: number;
  readonly flightTicks: number;
  readonly dmg: number;
}

export interface SimPopup {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly startTick: number;
}

export interface DioramaSimState {
  readonly targetTick: number;
  readonly enemies: readonly SimEnemyState[];
  readonly towers: readonly SimTowerState[];
  readonly vfxEvents: readonly SimVfxEvent[];
  readonly beams: readonly SimBeam[];
  readonly shells: readonly SimShell[];
  readonly popups: readonly SimPopup[];
  readonly gold: number;
  readonly toastVisible: boolean;
}

export interface StageCoordMapper {
  readonly toX: (wx: number) => number;
  readonly toY: (wy: number) => number;
  readonly fitScale: number;
}

export const INITIAL_DIORAMA_PHASE_MS = 9200;
export const STATIC_DIORAMA_TIME_MS = 9600;

const TICK_MS = 1000 / 30;
const LOOP_MS = 24000;

export const BIOME_MONSTER_LINEUP: Readonly<Record<DioramaGrade, readonly [EntityId, EntityId, EntityId]>> = {
  3: ['elf-infantry-t1', 'elf-runner-t1', 'stone-boss-t1'],
  4: ['human-infantry-t1', 'elf-armored-t1', 'human-boss-t1'],
  5: ['insect-runner-t1', 'stone-armored-t1', 'stone-boss-t2'],
  6: ['machine-infantry-t1', 'machine-armored-t1', 'machine-boss-t1'],
};

export const BIOME_QUIZ_PREVIEW: Readonly<Record<DioramaGrade, { readonly lemma: string; readonly rewardGold: number }>> = {
  3: { lemma: '까닭', rewardGold: 24 },
  4: { lemma: '단서', rewardGold: 24 },
  5: { lemma: '뒷받침하다', rewardGold: 24 },
  6: { lemma: '통찰력', rewardGold: 24 },
};

export const DIORAMA_TOWER_LINEUP: readonly DioramaTowerSpec[] = [
  { slotId: 'garden_u-s02', type: 'rail', stage: 5, label: '레일건 Lv.10', range: 170, cooldown: 22, dmg: 18, buildTick: 0 },
  { slotId: 'garden_u-s08', type: 'cryo', stage: 0, label: '냉기탑 Lv.1', range: 138, cooldown: 34, dmg: 8, buildTick: 0 },
  { slotId: 'garden_u-s09', type: 'mortar', stage: 0, label: '박격포 Lv.1', range: 235, cooldown: 46, dmg: 26, buildTick: 0 },
  { slotId: 'garden_u-s12', type: 'prism', stage: 0, label: '프리즘 Lv.1', range: 175, cooldown: 30, dmg: 16, buildTick: 135 },
  { slotId: 'garden_u-s13', type: 'rail', stage: 0, label: '레일건 Lv.1', range: 165, cooldown: 25, dmg: 14, buildTick: 0 },
  { slotId: 'garden_u-s16', type: 'cryo', stage: 0, label: '냉기탑 Lv.1', range: 138, cooldown: 36, dmg: 8, buildTick: 0 },
];

const FALLBACK_PROJECTION: R6Manifest['projection'] = { zeroBearingDeg: -135, squashY: R6_MAP_SQUASH };
const PROJECTED_CELL_CACHE = new Map<string, { readonly x: number; readonly y: number }>();

function projectCell(cx: number, cy: number): { readonly x: number; readonly y: number } {
  const key = `${cx},${cy}`;
  let pt = PROJECTED_CELL_CACHE.get(key);
  if (!pt) {
    pt = projectField((cx + 0.5) * 64, (cy + 0.5) * 64);
    PROJECTED_CELL_CACHE.set(key, pt);
  }
  return pt;
}

let cachedWorld: DioramaStaticWorld | null = null;

/** SSOT JSON 계약(`MAPS`, `mapProjection`)만으로 전장 경로와 슬롯 좌표를 정적 빌드한다. */
export function getDioramaStaticWorld(): DioramaStaticWorld {
  if (cachedWorld) return cachedWorld;
  const garden = MAPS.find(m => m.id === 'garden_u') ?? MAPS[0]!;
  const waypointsWorld = garden.waypoints.map(([cx, cy]) => projectCell(cx, cy));
  const pathSegs: PathSegment[] = [];
  let totalPathDist = 0;
  for (let i = 0; i < waypointsWorld.length - 1; i++) {
    const a = waypointsWorld[i]!;
    const b = waypointsWorld[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    pathSegs.push({ a, b, len, start: totalPathDist, end: totalPathDist + len });
    totalPathDist += len;
  }
  const slotMap = new Map<string, { x: number; y: number }>(garden.slots.map(s => [s.id, projectCell(s.x, s.y)]));
  cachedWorld = {
    pathLength: garden.pathLength,
    pathSegs,
    totalPathDist,
    slotMap,
    overview: r6Overview,
    squashY: R6_MAP_SQUASH,
  };
  return cachedWorld;
}

const TMP_PATH_SAMPLE = { x: 0, y: 0, dx: 1, dy: 0, cellProg: 0 };

function samplePathInto(
  world: DioramaStaticWorld,
  t01: number,
  out: { x: number; y: number; dx: number; dy: number; cellProg: number },
): void {
  const clamped = Math.max(0, Math.min(1, t01));
  const d = clamped * world.totalPathDist;
  const segs = world.pathSegs;
  const lastIdx = segs.length - 1;
  for (let i = 0; i <= lastIdx; i++) {
    const s = segs[i]!;
    if (d <= s.end || i === lastIdx) {
      const u = s.len > 0 ? (d - s.start) / s.len : 0;
      out.x = s.a.x + (s.b.x - s.a.x) * u;
      out.y = s.a.y + (s.b.y - s.a.y) * u;
      out.dx = s.b.x - s.a.x;
      out.dy = s.b.y - s.a.y;
      out.cellProg = clamped * world.pathLength;
      return;
    }
  }
  out.x = 0;
  out.y = 0;
  out.dx = 1;
  out.dy = 0;
  out.cellProg = 0;
}

interface MutableSimState {
  targetTick: number;
  enemies: SimEnemyState[];
  towers: SimTowerState[];
  vfxEvents: SimVfxEvent[];
  beams: SimBeam[];
  shells: SimShell[];
  popups: SimPopup[];
  gold: number;
  toastVisible: boolean;
}

function createInitialSim(world: DioramaStaticWorld, grade: DioramaGrade): MutableSimState {
  const mIds = BIOME_MONSTER_LINEUP[grade];
  const spawns: readonly { id: number; entityId: EntityId; spawnTick: number; maxHp: number; speed: number; boss: boolean }[] = [
    { id: 1, entityId: mIds[0], spawnTick: 0, maxHp: 145, speed: 0.00235, boss: false },
    { id: 2, entityId: mIds[1], spawnTick: 32, maxHp: 130, speed: 0.00255, boss: false },
    { id: 3, entityId: mIds[0], spawnTick: 66, maxHp: 150, speed: 0.0023, boss: false },
    { id: 4, entityId: mIds[1], spawnTick: 102, maxHp: 165, speed: 0.0024, boss: false },
    { id: 5, entityId: mIds[2], spawnTick: 138, maxHp: 390, speed: 0.00175, boss: true },
    { id: 6, entityId: mIds[0], spawnTick: 185, maxHp: 155, speed: 0.00235, boss: false },
    { id: 7, entityId: mIds[1], spawnTick: 228, maxHp: 160, speed: 0.00245, boss: false },
    { id: 8, entityId: mIds[0], spawnTick: 268, maxHp: 150, speed: 0.0023, boss: false },
  ];

  const enemies: SimEnemyState[] = spawns.map(s => ({
    ...s,
    hp: s.maxHp,
    t01: 0,
    alive: false,
    falling: false,
    fallStartTick: -1,
    hitTick: -999,
    slowUntilTick: -1,
    dir: 'e',
    x: 0,
    y: 0,
    cellProg: 0,
  }));

  const towers: SimTowerState[] = DIORAMA_TOWER_LINEUP.map((td, idx) => {
    const pos = world.slotMap.get(td.slotId) ?? { x: 0, y: 0 };
    return {
      ...td,
      idx,
      x: pos.x,
      y: pos.y,
      nextFireTick: 12 + idx * 6,
      lastFireTick: -999,
      dir: 5,
    };
  });

  return {
    targetTick: -1,
    enemies,
    towers,
    vfxEvents: [],
    beams: [],
    shells: [],
    popups: [],
    gold: grade === 3 ? 180 : grade === 4 ? 215 : grade === 5 ? 240 : 275,
    toastVisible: false,
  };
}

function stepDioramaSim(
  sim: MutableSimState,
  world: DioramaStaticWorld,
  targetTick: number,
  assets?: Pick<DioramaAssets, 'projection' | 'sheets' | 'towers'> | null,
): void {
  const projection = assets?.projection ?? FALLBACK_PROJECTION;
  const { enemies, towers, vfxEvents, beams, shells, popups } = sim;
  const pos = TMP_PATH_SAMPLE;

  for (let tick = sim.targetTick + 1; tick <= targetTick; tick++) {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (tick === e.spawnTick) {
        e.alive = true;
        e.t01 = 0.02;
      }
      if (!e.alive || e.falling) continue;

      const spd = tick < e.slowUntilTick ? e.speed * 0.52 : e.speed;
      e.t01 = Math.min(0.95, e.t01 + spd);
      samplePathInto(world, e.t01, pos);
      e.x = pos.x;
      e.y = pos.y;
      e.cellProg = pos.cellProg;
      e.dir = monster3dDir(pos.dx, pos.dy, e.dir);
      if (e.t01 >= 0.94) e.alive = false;
    }

    for (let i = 0; i < towers.length; i++) {
      const tw = towers[i]!;
      if (tw.buildTick > 0 && tick === tw.buildTick) {
        vfxEvents.push({ kind: 'dust', x: tw.x, y: tw.y + 4, startTick: tick, durationTicks: 10, scale: 0.72 });
        vfxEvents.push({ kind: 'shieldflash', x: tw.x, y: tw.y - 26, startTick: tick, durationTicks: 8, scale: 0.75 });
      }
    }

    for (let si = 0; si < shells.length; si++) {
      const sh = shells[si]!;
      if (tick === sh.startTick + sh.flightTicks) {
        vfxEvents.push({ kind: 'explosion', x: sh.tx, y: sh.ty, startTick: tick, durationTicks: 16, scale: 0.62 });
        vfxEvents.push({ kind: 'smoke', x: sh.tx, y: sh.ty - 6, startTick: tick + 2, durationTicks: 18, scale: 0.6 });
        for (let ei = 0; ei < enemies.length; ei++) {
          const e = enemies[ei]!;
          if (!e.alive || e.falling) continue;
          if (Math.hypot(e.x - sh.tx, (e.y - sh.ty) / world.squashY) <= 78) {
            e.hp -= sh.dmg;
            e.hitTick = tick;
            if (e.hp <= 0) {
              e.falling = true;
              e.fallStartTick = tick;
              const reward = e.boss ? 45 : 12;
              sim.gold += reward;
              popups.push({ x: e.x, y: e.y - 24, text: `+${reward}G`, startTick: tick });
              vfxEvents.push({ kind: 'dust', x: e.x, y: e.y + 2, startTick: tick + 7, durationTicks: 9, scale: 0.55 });
            }
          }
        }
      }
    }

    for (let ti = 0; ti < towers.length; ti++) {
      const tw = towers[ti]!;
      if (tick < tw.buildTick) continue;
      let target: SimEnemyState | null = null;
      let bestProg = -1;
      for (let ei = 0; ei < enemies.length; ei++) {
        const e = enemies[ei]!;
        if (!e.alive || e.falling) continue;
        const d = Math.hypot(e.x - tw.x, (e.y - tw.y) / world.squashY);
        if (d <= tw.range && e.cellProg > bestProg) {
          bestProg = e.cellProg;
          target = e;
        }
      }
      if (!target) continue;

      tw.dir = headDirection(target.x - tw.x, target.y - tw.y, projection);
      if (tick >= tw.nextFireTick) {
        tw.lastFireTick = tick;
        tw.nextFireTick = tick + tw.cooldown;

        let mx = tw.x;
        let my = tw.y - 16;
        const form = assets?.towers[tw.type]?.[tw.stage];
        const bodySheet = form ? assets?.sheets[form.body] : undefined;
        if (form && bodySheet) {
          const baseScale = R6_TOWER_SCALES[tw.type][tw.stage] ?? form.scale;
          const headX = tw.x + (form.mount[0] - bodySheet.pivot[0]) * baseScale;
          const headY = tw.y + (form.mount[1] - bodySheet.pivot[1]) * baseScale;
          const mPt = form.muzzles?.[tw.dir]?.[0] ?? [0, -6];
          mx = headX + mPt[0] * baseScale;
          my = headY + mPt[1] * baseScale;
        }

        if (tw.type === 'rail') {
          const ang = Math.atan2(target.y - 14 - my, target.x - mx);
          vfxEvents.push({ kind: 'muzzle', x: mx, y: my, startTick: tick, durationTicks: 5, scale: 0.55, rot: ang });
          vfxEvents.push({ kind: 'spark', x: target.x, y: target.y - 14, startTick: tick, durationTicks: 7, scale: 0.55 });
          beams.push({ x1: mx, y1: my, x2: target.x, y2: target.y - 14, startTick: tick, durationTicks: 6, color: '#45C7B3', width: tw.stage >= 5 ? 3.2 : 2.3 });
          target.hp -= tw.dmg;
          target.hitTick = tick;
        } else if (tw.type === 'prism') {
          vfxEvents.push({ kind: 'prism', x: target.x, y: target.y - 14, startTick: tick, durationTicks: 8, scale: 0.62 });
          beams.push({ x1: mx, y1: my, x2: target.x, y2: target.y - 14, startTick: tick, durationTicks: 8, color: '#FBBF24', width: 2.8 });
          target.hp -= tw.dmg;
          target.hitTick = tick;
        } else if (tw.type === 'cryo') {
          vfxEvents.push({ kind: 'shatter', x: target.x, y: target.y - 6, startTick: tick, durationTicks: 11, scale: 0.62 });
          for (let ei = 0; ei < enemies.length; ei++) {
            const e = enemies[ei]!;
            if (!e.alive || e.falling) continue;
            if (Math.hypot(e.x - tw.x, (e.y - tw.y) / world.squashY) <= tw.range) {
              e.slowUntilTick = tick + 45;
              e.hp -= tw.dmg;
              e.hitTick = tick;
              if (e.hp <= 0) {
                e.falling = true;
                e.fallStartTick = tick;
                const reward = e.boss ? 45 : 12;
                sim.gold += reward;
                popups.push({ x: e.x, y: e.y - 24, text: `+${reward}G`, startTick: tick });
              }
            }
          }
        } else if (tw.type === 'mortar') {
          vfxEvents.push({ kind: 'launch', x: mx, y: my, startTick: tick, durationTicks: 7, scale: 0.55 });
          shells.push({ x0: mx, y0: my, tx: target.x, ty: target.y - 6, startTick: tick, flightTicks: 17, dmg: tw.dmg });
        }

        if (target.hp <= 0 && !target.falling) {
          target.falling = true;
          target.fallStartTick = tick;
          const reward = target.boss ? 45 : 12;
          sim.gold += reward;
          popups.push({ x: target.x, y: target.y - 24, text: `+${reward}G`, startTick: tick });
          vfxEvents.push({ kind: 'dust', x: target.x, y: target.y + 2, startTick: tick + 7, durationTicks: 9, scale: 0.55 });
        }
      }
    }
  }

  sim.targetTick = targetTick;
  sim.toastVisible = targetTick >= 115 && targetTick <= 480;
}

/** 30Hz 고정 틱 기반 결정론적 전장 시뮬레이션(DOM 비의존, 단위 테스트 공용). */
export function simulateDioramaAt(
  world: DioramaStaticWorld,
  grade: DioramaGrade,
  timeMs: number,
  assets?: Pick<DioramaAssets, 'projection' | 'sheets' | 'towers'> | null,
): DioramaSimState {
  const targetTick = Math.floor((((timeMs % LOOP_MS) + LOOP_MS) % LOOP_MS) / TICK_MS);
  const sim = createInitialSim(world, grade);
  stepDioramaSim(sim, world, targetTick, assets);
  return sim;
}

/** 렌더러 전용 증분 시뮬레이션 캐시: 같은 루프 안에서 이전 틱 이후만 전진해 0→720 재계산을 없앤다. */
let cachedSimGrade: DioramaGrade | null = null;
let cachedSimWorld: DioramaStaticWorld | null = null;
let cachedSimAssets: Pick<DioramaAssets, 'projection' | 'sheets' | 'towers'> | null | undefined = undefined;
let cachedSimState: MutableSimState | null = null;

function getIncrementalDioramaSim(
  world: DioramaStaticWorld,
  grade: DioramaGrade,
  timeMs: number,
  assets?: Pick<DioramaAssets, 'projection' | 'sheets' | 'towers'> | null,
): DioramaSimState {
  const targetTick = Math.floor((((timeMs % LOOP_MS) + LOOP_MS) % LOOP_MS) / TICK_MS);
  if (
    !cachedSimState
    || cachedSimGrade !== grade
    || cachedSimWorld !== world
    || cachedSimAssets !== assets
    || targetTick < cachedSimState.targetTick
  ) {
    cachedSimGrade = grade;
    cachedSimWorld = world;
    cachedSimAssets = assets;
    cachedSimState = createInitialSim(world, grade);
  }
  if (targetTick > cachedSimState.targetTick) {
    stepDioramaSim(cachedSimState, world, targetTick, assets);
  }
  return cachedSimState;
}

const TMP_DEPLOY_MOTION: TowerDeployMotionResult = { bodyScaleX: 1, bodyScaleY: 1, headDropPx: 0 };
const TMP_ATTACK_MOTION: TowerAttackMotionResult = {
  recoilOffsetPx: 0, bodyScaleX: 1, bodyScaleY: 1, headScaleX: 1, headScaleY: 1, muzzleReflectAlpha: 0,
};

// -----------------------------------------------------------------------------
// 공용 브라우저 자산 로더 및 동기 캐시
// -----------------------------------------------------------------------------
const loadedImgs = new Map<string, HTMLImageElement>();
const pendingImgs = new Map<string, Promise<HTMLImageElement | null>>();
const pendingJson = new Map<string, Promise<unknown>>();
const loadedJson = new Map<string, unknown>();
let ssotAssetsPromise: Promise<DioramaAssets | null> | null = null;
let loadedSsotAssets: DioramaAssets | null = null;

function assetBase(): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.endsWith('/') ? base : `${base}/`}assets/r6/`;
}

export function getLoadedDioramaImage(url: string): HTMLImageElement | undefined {
  return loadedImgs.get(url);
}

export function loadDioramaImage(url: string): Promise<HTMLImageElement | null> {
  const existing = loadedImgs.get(url);
  if (existing) return Promise.resolve(existing);
  const inflight = pendingImgs.get(url);
  if (inflight) return inflight;

  const promise = new Promise<HTMLImageElement | null>(resolve => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      loadedImgs.set(url, img);
      pendingImgs.delete(url);
      resolve(img);
    };
    img.onerror = () => {
      pendingImgs.delete(url);
      resolve(null);
    };
    img.src = url;
  });
  pendingImgs.set(url, promise);
  return promise;
}

function loadJson<T>(url: string): Promise<T | null> {
  if (loadedJson.has(url)) return Promise.resolve(loadedJson.get(url) as T);
  const inflight = pendingJson.get(url);
  if (inflight) return inflight as Promise<T | null>;

  const p = fetch(url)
    .then(async r => {
      if (!r.ok) return null;
      const data = (await r.json()) as T;
      loadedJson.set(url, data);
      return data;
    })
    .catch(() => null);
  pendingJson.set(url, p);
  return p;
}

export async function ensureDioramaSharedAssets(): Promise<DioramaAssets | null> {
  if (loadedSsotAssets) return loadedSsotAssets;
  if (ssotAssetsPromise) return ssotAssetsPromise;

  const base = assetBase();
  ssotAssetsPromise = Promise.all([
    loadJson<R6Manifest>(`${base}manifest-v2.json`),
    loadJson<R6TowerPack>(`${base}towers/prism/pack.json`),
    loadJson<MapV2MetaJson>(`${base}map/map-v2-meta.json`),
    loadJson<Vfx3dAtlasJson>(`${base}vfx/vfx3d-lo.json`),
  ]).then(([manifestV2, prismPack, mapV2Meta, vfx3dAtlas]) => {
    if (!manifestV2 || !prismPack || !mapV2Meta || !vfx3dAtlas) {
      ssotAssetsPromise = null;
      return null;
    }
    const sheets: R6Manifest['sheets'] = { ...manifestV2.sheets, ...prismPack.sheets };
    const towers: Record<string, readonly TowerFormArt[]> = {
      ...manifestV2.towers,
      prism: prismPack.forms,
    };
    loadedSsotAssets = {
      projection: manifestV2.projection,
      sheets,
      towers,
      mapV2Meta,
      vfx3dAtlas,
    };
    return loadedSsotAssets;
  });

  return ssotAssetsPromise;
}

/**
 * 선택된 학년(grade)과 테마(lightTheme)의 자원만 선별 로드한다.
 * 다른 학년 맵 텍스처(특히 4~6학년에서의 meadow-day-1x.webp)는 절대 요청하지 않는다.
 */
export async function ensureGradeDioramaResources(grade: DioramaGrade, lightTheme: boolean): Promise<DioramaAssets | null> {
  const assets = await ensureDioramaSharedAssets();
  if (!assets) return null;

  const base = assetBase();
  const biome: MapBiome = biomeForGrade(grade);
  const tone = lightTheme ? 'day' : 'dark';
  const suffix = lightTheme ? '-1x.webp' : '-dark-1x.webp';

  const imgUrls = new Set<string>([
    `${base}map/${biome}-${tone}-1x.webp`,
    `${base}map/gate-back${suffix}`,
    `${base}map/gate-front${suffix}`,
    `${base}map/map-fx-atlas.webp`,
    `${base}vfx/vfx3d-lo.webp`,
  ]);

  for (const td of DIORAMA_TOWER_LINEUP) {
    const form = assets.towers[td.type]?.[td.stage];
    if (!form) continue;
    const bodySheet = assets.sheets[form.body];
    const headSheet = assets.sheets[form.head];
    if (bodySheet) imgUrls.add(`${base}${bodySheet.file}`);
    if (headSheet) imgUrls.add(`${base}${headSheet.file}`);
  }

  const monsterTasks = BIOME_MONSTER_LINEUP[grade].map(async id => {
    const meta = monster3dMeta(id);
    if (!meta) return;
    await Promise.all([
      loadDioramaImage(`${base}${meta.lo.image}`),
      loadJson<MonsterAtlasJson>(`${base}${meta.lo.atlas}`),
    ]);
  });

  await Promise.all([...[...imgUrls].map(loadDioramaImage), ...monsterTasks]);
  return assets;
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

/** 100% 동기 캔버스 렌더러: 호출 전 `ensureGradeDioramaResources`로 필요한 시트·아틀라스 적재가 끝난 뒤 실행한다. */
export function renderDioramaStage(
  canvas: HTMLCanvasElement,
  world: DioramaStaticWorld,
  assets: DioramaAssets,
  grade: DioramaGrade,
  lightTheme: boolean,
  nowMs: number,
  hoveredSlotId: string | null,
): { coordMap: StageCoordMapper; sim: DioramaSimState } | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(280, Math.round(rect.width || canvas.clientWidth || 680));
  const cssH = Math.max(150, Math.round(rect.height || canvas.clientHeight || 244));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const base = assetBase();
  const biome = biomeForGrade(grade);
  const tone = lightTheme ? 'day' : 'dark';
  const suffix = lightTheme ? '-1x.webp' : '-dark-1x.webp';

  const mapImg = loadedImgs.get(`${base}map/${biome}-${tone}-1x.webp`);
  const gateBack = loadedImgs.get(`${base}map/gate-back${suffix}`);
  const gateFront = loadedImgs.get(`${base}map/gate-front${suffix}`);
  const fxAtlasImg = loadedImgs.get(`${base}map/map-fx-atlas.webp`);
  const vfx3dImg = loadedImgs.get(`${base}vfx/vfx3d-lo.webp`);

  const ov = world.overview;
  const fitScale = Math.max(cssW / ov.width, cssH / ov.height);
  const drawW = ov.width * fitScale;
  const drawH = ov.height * fitScale;
  const offX = (cssW - drawW) * 0.5 - ov.x * fitScale;
  const offY = (cssH - drawH) * 0.58 - ov.y * fitScale;
  const toX = (wx: number) => wx * fitScale + offX;
  const toY = (wy: number) => wy * fitScale + offY;

  ctx.clearRect(0, 0, cssW, cssH);
  if (mapImg) {
    ctx.drawImage(mapImg, toX(ov.x), toY(ov.y), drawW, drawH);
  }

  const sim = getIncrementalDioramaSim(world, grade, nowMs, assets);

  // 가로등 광원 & 수면 반짝임
  if (fxAtlasImg && assets.mapV2Meta.fxAtlas) {
    const frames = assets.mapV2Meta.fxAtlas.frames;
    const lg = frames.lantern_glow;
    const bioMeta = assets.mapV2Meta.biomes[biome];
    if (lg && bioMeta?.lanternSpots) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = lightTheme ? 0.24 : 0.55;
      for (const [cx, cy] of bioMeta.lanternSpots) {
        const p = projectCell(cx, cy);
        const sz = 44 * fitScale;
        ctx.drawImage(fxAtlasImg, lg[0], lg[1], lg[2], lg[3], toX(p.x) - sz / 2, toY(p.y) - sz * 0.72, sz, sz);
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
        ctx.globalAlpha = 0.28 + 0.18 * Math.sin(nowMs * 0.003 + i * 1.4);
        const sw = 48 * fitScale;
        const sh = 24 * fitScale;
        ctx.drawImage(fxAtlasImg, ws[0], ws[1], ws[2], ws[3], toX(p.x) - sw / 2, toY(p.y) - sh / 2, sw, sh);
      }
      ctx.restore();
    }
  }

  // 호버된 타워 아이소메트릭 사거리 링
  if (hoveredSlotId) {
    const ht = sim.towers.find(t => t.slotId === hoveredSlotId && sim.targetTick >= t.buildTick);
    if (ht) {
      ctx.save();
      ctx.strokeStyle = '#45C7B3';
      ctx.fillStyle = 'rgba(69, 199, 179, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(toX(ht.x), toY(ht.y), ht.range * fitScale, ht.range * world.squashY * fitScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Y-Sort 통합 깊이 정렬 (성문 뒷면 + 타워 + 3D 몬스터 + 성문 앞면)
  const gMeta = assets.mapV2Meta.gates[tone]['1x'];
  type RenderQueueItem =
    | { y: number; kind: 'gateBack' }
    | { y: number; kind: 'gateFront' }
    | { y: number; kind: 'tower'; tw: SimTowerState }
    | { y: number; kind: 'enemy'; e: SimEnemyState };

  const queue: RenderQueueItem[] = [];
  if (gateBack) queue.push({ y: assets.mapV2Meta.gatePlaneY - 0.5, kind: 'gateBack' });
  if (gateFront) queue.push({ y: assets.mapV2Meta.gatePlaneY + 18, kind: 'gateFront' });
  for (const tw of sim.towers) {
    if (sim.targetTick >= tw.buildTick) queue.push({ y: tw.y, kind: 'tower', tw });
  }
  for (const e of sim.enemies) {
    if (e.alive) queue.push({ y: e.y, kind: 'enemy', e });
  }
  queue.sort((a, b) => a.y - b.y);

  for (const item of queue) {
    if (item.kind === 'gateBack' && gateBack) {
      ctx.drawImage(
        gateBack,
        toX(gMeta.back.worldX),
        toY(gMeta.back.worldY),
        gMeta.back.displayW * fitScale,
        gMeta.back.displayH * fitScale,
      );
    } else if (item.kind === 'gateFront' && gateFront) {
      ctx.drawImage(
        gateFront,
        toX(gMeta.front.worldX),
        toY(gMeta.front.worldY),
        gMeta.front.displayW * fitScale,
        gMeta.front.displayH * fitScale,
      );
    } else if (item.kind === 'tower') {
      const tw = item.tw;
      const form = assets.towers[tw.type]?.[tw.stage];
      if (!form) continue;
      const bodySheet = assets.sheets[form.body];
      const headSheet = assets.sheets[form.head];
      if (!bodySheet || !headSheet) continue;
      const bodyImg = loadedImgs.get(`${base}${bodySheet.file}`);
      const headImg = loadedImgs.get(`${base}${headSheet.file}`);
      const baseScale = R6_TOWER_SCALES[tw.type][tw.stage] ?? form.scale;
      const sc = baseScale * fitScale;
      const cx = toX(tw.x);
      const cy = toY(tw.y);

      const deployAgeMs = tw.buildTick > 0 ? (sim.targetTick - tw.buildTick) * TICK_MS : -1;
      const deploy = towerDeployMotion(deployAgeMs, false, TMP_DEPLOY_MOTION);
      const attackAgeMs = (sim.targetTick - tw.lastFireTick) * TICK_MS;
      const atk = towerAttackMotion(tw.type, attackAgeMs, 1, form.attack, false, 0, TMP_ATTACK_MOTION);

      ctx.save();
      ctx.fillStyle = 'rgba(18, 22, 27, 0.34)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 2 * fitScale, 20 * sc, 11 * sc, 0, 0, Math.PI * 2);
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
        tw.dir,
        hx - headSheet.pivot[0] * sc * atk.headScaleX - atk.recoilOffsetPx * 0.2,
        hy - headSheet.pivot[1] * sc * atk.headScaleY,
        headSheet.width * sc * atk.headScaleX,
        headSheet.height * sc * atk.headScaleY,
      );

      if (hoveredSlotId === tw.slotId) {
        ctx.save();
        ctx.font = '700 12px "SUIT Variable", sans-serif';
        const twW = ctx.measureText(tw.label).width + 14;
        ctx.fillStyle = 'rgba(22, 18, 14, 0.9)';
        ctx.beginPath();
        ctx.roundRect(cx - twW / 2, hy - 34, twW, 21, 999);
        ctx.fill();
        ctx.fillStyle = '#FAF6EE';
        ctx.textAlign = 'center';
        ctx.fillText(tw.label, cx, hy - 20);
        ctx.restore();
      }
    } else if (item.kind === 'enemy') {
      const e = item.e;
      const meta: Monster3dMeta | null = monster3dMeta(e.entityId);
      if (!meta) continue;
      const dispScale = monster3dDisplayScale(e.entityId) || 0.85;
      const img = loadedImgs.get(`${base}${meta.lo.image}`);
      const aData = loadedJson.get(`${base}${meta.lo.atlas}`) as MonsterAtlasJson | undefined;
      const cx = toX(e.x);
      const cy = toY(e.y);
      const slowed = sim.targetTick < e.slowUntilTick;
      const hitAge = sim.targetTick - e.hitTick;
      const isHit = hitAge >= 0 && hitAge < 5;

      ctx.save();
      ctx.fillStyle = slowed ? 'rgba(56, 189, 248, 0.36)' : 'rgba(18, 22, 27, 0.32)';
      const r = (e.boss ? 20 : 12) * fitScale;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * 0.56, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (img && aData) {
        const anim: 'walk' | 'hit' | 'fall' = e.falling ? 'fall' : isHit ? 'hit' : 'walk';
        const fIdx = e.falling
          ? Math.min(meta.frames.fall - 1, Math.floor(((sim.targetTick - e.fallStartTick) / 24) * meta.frames.fall))
          : anim === 'hit'
            ? Math.min(meta.frames.hit - 1, hitAge)
            : Math.floor((((e.cellProg / meta.strideCells) % 1) * meta.frames.walk + meta.frames.walk) % meta.frames.walk);
        const fd =
          aData.frames[monster3dFrameName(anim, e.dir, fIdx)] ??
          aData.frames[monster3dFrameName('walk', e.dir, 0)];
        if (fd) {
          const drawSc = ((dispScale * 0.9) / meta.lo.texelPerWorld) * fitScale;
          const orig = e.falling ? meta.origin.fall : meta.origin.move;
          const ox = fd.sourceSize.w * orig[0];
          const oy = fd.sourceSize.h * orig[1];
          const dx = cx + (fd.spriteSourceSize.x - ox) * drawSc;
          const dy = cy + (fd.spriteSourceSize.y - oy) * drawSc;
          ctx.save();
          if (e.falling && sim.targetTick - e.fallStartTick > 15) {
            ctx.globalAlpha = Math.max(0, 1 - (sim.targetTick - e.fallStartTick - 15) / 10);
          }
          ctx.drawImage(img, fd.frame.x, fd.frame.y, fd.frame.w, fd.frame.h, dx, dy, fd.frame.w * drawSc, fd.frame.h * drawSc);
          if (isHit && !e.falling) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.25;
            ctx.drawImage(img, fd.frame.x, fd.frame.y, fd.frame.w, fd.frame.h, dx, dy, fd.frame.w * drawSc, fd.frame.h * drawSc);
          }
          ctx.restore();
        }
      }

      if (!e.falling) {
        const barW = (e.boss ? 34 : 22) * fitScale;
        const bx = cx - barW / 2;
        const by = cy - (e.boss ? 56 : 40) * fitScale;
        ctx.fillStyle = '#181410';
        ctx.fillRect(bx - 1, by - 1, barW + 2, 5);
        ctx.fillStyle = e.boss ? '#F59E0B' : '#2FB5A3';
        ctx.fillRect(bx, by, Math.max(2, barW * (e.hp / e.maxHp)), 3);
      }
    }
  }

  // 레이저 빔 & 포물선 포탄
  for (const b of sim.beams) {
    const age = sim.targetTick - b.startTick;
    if (age < 0 || age >= b.durationTicks) continue;
    ctx.save();
    ctx.globalAlpha = 1 - age / b.durationTicks;
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.width * fitScale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(toX(b.x1), toY(b.y1));
    ctx.lineTo(toX(b.x2), toY(b.y2));
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.2 * fitScale;
    ctx.beginPath();
    ctx.moveTo(toX(b.x1), toY(b.y1));
    ctx.lineTo(toX(b.x2), toY(b.y2));
    ctx.stroke();
    ctx.restore();
  }

  for (const sh of sim.shells) {
    const age = sim.targetTick - sh.startTick;
    if (age < 0 || age >= sh.flightTicks) continue;
    const ft = age / sh.flightTicks;
    const px = toX(sh.x0 + (sh.tx - sh.x0) * ft);
    const py = toY(sh.y0 + (sh.ty - sh.y0) * ft - Math.sin(ft * Math.PI) * 44);
    ctx.save();
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(px, py, 4.5 * fitScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFF7D6';
    ctx.beginPath();
    ctx.arc(px - 1, py - 1, 2 * fitScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 3D VFX 플립북 (vfx3d-lo)
  if (vfx3dImg && assets.vfx3dAtlas) {
    const texel = assets.vfx3dAtlas.meta.texelPerWorld;
    for (const ev of sim.vfxEvents) {
      const age = sim.targetTick - ev.startTick;
      if (age < 0 || age >= ev.durationTicks) continue;
      const eff = assets.vfx3dAtlas.meta.effects[ev.kind];
      if (!eff) continue;
      const fIdx = Math.min(eff.frames - 1, Math.floor((age / ev.durationTicks) * eff.frames));
      const fd = assets.vfx3dAtlas.frames[`${ev.kind}.${fIdx}`];
      if (!fd) continue;
      const sc = (ev.scale / texel) * fitScale;
      const ox = fd.sourceSize.w * eff.origin[0];
      const oy = fd.sourceSize.h * eff.origin[1];
      ctx.save();
      ctx.translate(toX(ev.x), toY(ev.y));
      if (ev.rot) ctx.rotate(ev.rot);
      ctx.drawImage(
        vfx3dImg,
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
  }

  // +Gold 팝업
  for (const gp of sim.popups) {
    const age = sim.targetTick - gp.startTick;
    if (age < 0 || age >= 22) continue;
    const p = age / 22;
    ctx.save();
    ctx.globalAlpha = 1 - p * 0.85;
    ctx.font = `800 ${Math.round(12 * fitScale)}px "Paperlogy", sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1F1912';
    ctx.strokeText(gp.text, toX(gp.x), toY(gp.y - p * 22));
    ctx.fillStyle = '#FCD34D';
    ctx.fillText(gp.text, toX(gp.x), toY(gp.y - p * 22));
    ctx.restore();
  }

  return { coordMap: { toX, toY, fitScale }, sim };
}
