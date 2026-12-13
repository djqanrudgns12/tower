import { z } from 'zod';
import type { EntityId } from '../../contracts/balanceV2';
import displayScale from './monsterScale.json';
import raw from './monsters3d.json';

/**
 * 3D 프리렌더 몬스터(tools/r6/monsters3d): 맵·타워와 같은 카메라·툰 셰이더로 그린 보행·피격·쓰러짐 시트.
 * 개체마다 고밀도(4 texel/world)·중밀도(3)·저밀도(2) 아틀라스가 있고, 화면 밀도(물리 px/world)에 가장 가까운 것을 고른다.
 * (Phaser는 WebGL1이라 2의 거듭제곱이 아닌 이 아틀라스엔 밉맵이 없다: 크게 줄여 그리면 계단이 생기므로 1:1에 가까운 단계를 둔다.)
 * 걷기 프레임은 시간 대신 길 위 이동 거리로 고른다(보폭 동기) — 발이 땅에서 미끄러지지 않는다.
 */

const density = z.object({
  texelPerWorld: z.number().positive(),
  image: z.string().regex(/^monsters3d\/[a-z]+\/[a-z0-9-]+@\d+\.webp$/),
  atlas: z.string().regex(/^monsters3d\/[a-z]+\/[a-z0-9-]+@\d+\.json$/),
  bytes: z.number().int().positive(),
  pixels: z.tuple([z.number().int().positive(), z.number().int().positive()]),
  hash: z.string().regex(/^[0-9a-f]{16}$/),
});

const DIRS = ['e', 's', 'w', 'n'] as const;
export type Monster3dDir = (typeof DIRS)[number];

const entity = z.object({
  archetype: z.string(),
  strideCells: z.number().positive(),
  /** 렌더에 구워 넣은 크기 배율(보스처럼 큰 개체). 보폭·몸 크기·텍셀은 이 크기 기준이다. */
  bakedScale: z.number().positive().default(1),
  fps: z.number().positive(),
  frames: z.object({ walk: z.number().int().positive(), hit: z.number().int().positive(), fall: z.number().int().positive() }),
  dirs: z.array(z.enum(DIRS)).length(4),
  origin: z.object({ move: z.tuple([z.number(), z.number()]), fall: z.tuple([z.number(), z.number()]) }),
  /** 발밑에서 머리끝까지(world px, 크기 배율 1 기준). */
  bodyHeight: z.number().positive(),
  bodyHalfWidth: z.number().positive(),
  hi: density,
  /** 중밀도(3 texel/world). DPR2 화면에서 거의 1:1. 옛 색인에는 없을 수 있다(그때는 고밀도로 대신한다). */
  md: density.optional(),
  lo: density,
  /** 남쪽 3/4 걷기 첫 프레임 256px 초상화(웨이브 예고·도감). 옛 색인에는 없다. */
  portrait: z.object({ image: z.string(), bytes: z.number().int().positive(), hash: z.string() }).optional(),
});

export type Monster3dMeta = z.infer<typeof entity>;
export type Monster3dDensity = 'hi' | 'md' | 'lo';

const index = z.object({ version: z.literal(1), entities: z.record(z.string(), entity) });
const MONSTERS3D = index.parse(raw).entities;

export function monster3dMeta(entityId: string | undefined): Monster3dMeta | null {
  return (entityId && MONSTERS3D[entityId]) || null;
}

export function monster3dKey(entityId: string, d: Monster3dDensity): string {
  return `r6.m3d.${entityId}.${d}`;
}

/** 이 개체에 실제로 있는 밀도(중밀도가 없는 옛 항목은 고밀도로 대신한다). */
export function monster3dSheetDensity(meta: Pick<Monster3dMeta, 'md'>, d: Monster3dDensity): Monster3dDensity {
  return d === 'md' && !meta.md ? 'hi' : d;
}

/** 원하는 밀도가 아직 없을 때 대신 쓸 순서(가까운 밀도부터). */
export const MONSTER3D_FALLBACK: Readonly<Record<Monster3dDensity, readonly Monster3dDensity[]>> = {
  hi: ['hi', 'md', 'lo'], md: ['md', 'hi', 'lo'], lo: ['lo', 'md', 'hi'],
};

/**
 * 화면 밀도(물리 px/world)와 화질 단계(0~3)로 아틀라스를 고른다: 확대 흐림이 없는(3% 여유) 가장 작은 단계.
 * DPR1 노트북(약 1.6) → 저밀도, DPR2(약 2.7~3.2) → 중밀도, 큰 DPR2·DPR3 → 고밀도. 모르면(0) 고해상도 화면 여부로 정한다.
 * 화질 2단계 이상(저화질·가벼운 화면)은 저밀도(@2)로 고정하고, 화질 1단계는 최대 중밀도(@3)로 제한한다.
 */
export function pickMonster3dDensity(demand: number, high: boolean, quality = 0): Monster3dDensity {
  if (quality >= 2) return 'lo';
  let picked: Monster3dDensity;
  if (!(demand > 0)) picked = high ? 'md' : 'lo';
  else {
    const need = demand / 1.03;
    picked = need <= 2 ? 'lo' : need <= 3 ? 'md' : 'hi';
  }
  if (quality === 1 && picked === 'hi') return 'md';
  return picked;
}

/**
 * 격자 진행 방향 → 그림 방향. 대각에서 깜박이지 않게 지금 방향을 15% 더 붙든다.
 * 격자 +x는 동(e), +y는 남(s, 화면 아래).
 */
export function monster3dDir(dx: number, dy: number, current: Monster3dDir | null): Monster3dDir {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax < 1e-6 && ay < 1e-6) return current ?? 's';
  const horizontal: Monster3dDir = dx >= 0 ? 'e' : 'w';
  const vertical: Monster3dDir = dy >= 0 ? 's' : 'n';
  if (current === horizontal && ax * 1.15 >= ay) return horizontal;
  if (current === vertical && ay * 1.15 >= ax) return vertical;
  return ax >= ay ? horizontal : vertical;
}

/** 보폭 동기 걷기 프레임: 길 위 이동 칸 ÷ (보폭 × 크기 배율). phase(0~1)로 개체마다 발 위상을 다르게 한다. */
export function monster3dWalkFrame(progressMilli: number, meta: Pick<Monster3dMeta, 'strideCells' | 'frames'>, scale: number, phase: number): number {
  const cycles = progressMilli / 1000 / (meta.strideCells * Math.max(0.1, scale)) + phase;
  const t = cycles - Math.floor(cycles);
  return Math.min(meta.frames.walk - 1, Math.floor(t * meta.frames.walk));
}

/** 경과 시간(ms) → 한 번 재생 동작의 프레임. 끝나면 null. */
export function monster3dOnceFrame(elapsedMs: number, frames: number, fps: number, hold = false): number | null {
  if (elapsedMs < 0) return 0;
  const f = Math.floor((elapsedMs / 1000) * fps);
  if (f < frames) return f;
  return hold ? frames - 1 : null;
}

const NO_SQUASH: Readonly<{ sx: number; sy: number }> = Object.freeze({ sx: 1, sy: 1 });

/** 피격 찌그러짐: 맞는 순간 납작(가로 +7%, 세로 -9%)했다가 160ms 안에 살짝 넘쳐 돌아온다. */
export function monster3dHitSquash(elapsedMs: number, out?: { sx: number; sy: number }): { sx: number; sy: number } {
  if (elapsedMs < 0 || elapsedMs >= 160) {
    if (out) {
      out.sx = 1;
      out.sy = 1;
      return out;
    }
    return NO_SQUASH as { sx: number; sy: number };
  }
  const t = elapsedMs / 160;
  const k = Math.cos(t * Math.PI * 1.5) * (1 - t);
  const sx = 1 + 0.07 * k;
  const sy = 1 - 0.09 * k;
  if (out) {
    out.sx = sx;
    out.sy = sy;
    return out;
  }
  return { sx, sy };
}

const FRAME_CACHE_MAX = 32;
const FRAME_NAME_TABLE: Record<'walk' | 'hit' | 'fall', Record<Monster3dDir, readonly string[]>> = {
  walk: {
    e: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `walk.e.${i}`),
    s: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `walk.s.${i}`),
    w: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `walk.w.${i}`),
    n: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `walk.n.${i}`),
  },
  hit: {
    e: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `hit.e.${i}`),
    s: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `hit.s.${i}`),
    w: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `hit.w.${i}`),
    n: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `hit.n.${i}`),
  },
  fall: {
    e: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `fall.e.${i}`),
    s: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `fall.s.${i}`),
    w: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `fall.w.${i}`),
    n: Array.from({ length: FRAME_CACHE_MAX }, (_, i) => `fall.n.${i}`),
  },
};

export function monster3dFrameName(anim: 'walk' | 'hit' | 'fall', dir: Monster3dDir, frame: number): string {
  if (frame >= 0 && frame < FRAME_CACHE_MAX) {
    const cached = FRAME_NAME_TABLE[anim][dir][frame];
    if (cached !== undefined) return cached;
  }
  return `${anim}.${dir}.${frame}`;
}

export function monster3dEntities(): readonly string[] {
  return Object.keys(MONSTERS3D);
}

/** 개체의 3D 초상화 경로(public/assets 기준). 없으면 null. */
export function monster3dPortrait(entityId: string): string | null {
  return monster3dMeta(entityId)?.portrait?.image ?? null;
}

/** 한 웨이브에 싣는 3D 몬스터 고밀도 아틀라스의 VRAM 예산(RGBA 바이트). 넘으면 그 웨이브는 저밀도(1/4)로 싣는다. */
export const MONSTER3D_HI_BUDGET = 160 * 1024 * 1024;

/** 아틀라스 한 벌의 VRAM(RGBA, 밉맵 없음). */
export function monster3dVram(meta: Pick<Monster3dMeta, 'hi' | 'md' | 'lo'>, d: Monster3dDensity): number {
  const [w, h] = (meta[monster3dSheetDensity(meta, d)] ?? meta.hi).pixels;
  return w * h * 4;
}

/** 웨이브 밀도 배분에 넣는 개체: 시트 크기, 이번 웨이브 등장 수, 대장 여부. */
export interface WaveMonster3dEntry {
  readonly id: string;
  readonly meta: Pick<Monster3dMeta, 'hi' | 'md' | 'lo'>;
  readonly count: number;
  readonly boss: boolean;
}

/**
 * 웨이브 개체별 밀도: 화면이 원하는 밀도(중·고)를 VRAM 예산 안에서 대장 → 많이 나오는 개체 → 시트가 작은 개체 순으로 주고,
 * 모자라면 고밀도는 중밀도로, 그래도 모자라면 저밀도로 싣는다(예산은 모든 개체의 저밀도 합 + 올린 개체의 차이로 센다).
 * 서로 다른 개체가 많은 웨이브가 통째로 저밀도로 떨어져 DPR2 화면에서 흐려지는 것을 막고, 학교 크롬북·태블릿의 GPU 메모리도 지킨다.
 */
export function planWaveMonster3dDensity(
  base: Monster3dDensity,
  entries: ReadonlyArray<WaveMonster3dEntry>,
  budget = MONSTER3D_HI_BUDGET,
  maxTextureSize = Infinity,
): Map<string, Monster3dDensity> {
  const plan = new Map<string, Monster3dDensity>();
  let total = entries.reduce((sum, e) => sum + monster3dVram(e.meta, 'lo'), 0);
  const order = [...entries].sort((a, b) => Number(b.boss) - Number(a.boss) || b.count - a.count
    || monster3dVram(a.meta, 'hi') - monster3dVram(b.meta, 'hi') || a.id.localeCompare(b.id));
  const lo = (m: WaveMonster3dEntry['meta']) => monster3dVram(m, 'lo');
  for (const e of order) {
    const tries: Monster3dDensity[] = base === 'hi' ? ['hi', 'md'] : base === 'md' ? ['md'] : [];
    const fit = tries.map(d => monster3dSheetDensity(e.meta, d))
      .find(d => e.meta[d]!.pixels.every(side => side <= maxTextureSize)
        && total + monster3dVram(e.meta, d) - lo(e.meta) <= budget);
    if (fit) total += monster3dVram(e.meta, fit) - lo(e.meta);
    plan.set(e.id, fit ?? 'lo');
  }
  return plan;
}

/**
 * r6-scale-lineup이 구운 시트의 정면·측면 실루엣과 전 방향 보행 한계로 계산한 배율.
 * 시트에 이미 적용된 bakedScale과 Spine용 종족 배율을 중복 적용하지 않는다.
 * 보폭·체력바·가림 영역·그림자도 같은 배율을 쓰며, 분열·호위 파생체만 80%로 줄인다.
 */
export function monster3dDisplayScale(id: EntityId, derived = false): number {
  return displayScale[id] * (derived ? 0.8 : 1);
}

/**
 * 한 종족의 웨이브 개체 중 3D로 실을 것과, 옛 Spine 아틀라스·리그를 건너뛸 수 있는지.
 * 대장은 체력 문턱마다 `<종족>-infantry-t1` 호위를 부르므로 그 개체도 함께 싣고, 그것까지 3D여야 Spine을 건너뛴다.
 * 개체 id가 없는 적(옛 판)이 하나라도 있으면 Spine이 필요하다.
 */
export function monster3dWavePlan(
  species: string,
  entityIds: ReadonlyArray<string | undefined>,
): { load3d: string[]; skipSpine: boolean } {
  const wanted = new Set<string>();
  let missing = entityIds.length === 0;
  for (const id of entityIds) {
    if (!id) { missing = true; continue; }
    wanted.add(id);
    if (id.includes('-boss-')) wanted.add(`${species}-infantry-t1`);
  }
  const load3d: string[] = [];
  for (const id of wanted) {
    if (monster3dMeta(id)) load3d.push(id);
    else missing = true;
  }
  return { load3d, skipSpine: !missing };
}
