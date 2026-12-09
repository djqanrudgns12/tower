import type { DomainEvent, EngineTowerId } from '../../domain/engineTypes';
import type { R6TowerId } from '../../contracts/balanceV2';
import type { ReadingFocusState } from './ducking';
import {
  AFTERSHOCK_MERGE_WINDOW_MS,
  FRESH_TOWER_BONUS_MS,
  HEAVY_TOWER_SET,
  MAX_PAN,
  SHELL_GLOBAL_MIN_GAP_MS,
  SLIDING_WINDOW_MS,
  TOWER_BASE_COOLDOWN_MS,
  ZONE_GLOBAL_COOLDOWN_MS,
  ZONE_TOWER_COOLDOWN_MS,
} from './smartAudioConfig';

const WINDOW_CAP = 64;
const HIGH_DENSITY_THRESHOLD = 12;
const HIGH_DENSITY_PER_TICK_CAP = 2;

export interface GovernorContext {
  readonly nowMs: number;
  readonly activeFireCount: number;
  readonly readingFocus: ReadingFocusState;
  readonly bossEnemyIds: ReadonlySet<number>;
  readonly isBossWave: boolean;
  readonly towerWeapons: ReadonlyMap<number, number>;
  readonly towerFreshUntilMs: ReadonlyMap<number, number>;
  readonly towerXCell: ReadonlyMap<number, number>;
  readonly sameFireMinGapMs: number;
}

export type FireLikeEvent = Extract<DomainEvent, { type: 'fire' | 'strike' }>;
export type AreaImpactEvent = Extract<DomainEvent, { type: 'areaImpact' }>;

export interface PrioritizedFire {
  readonly event: FireLikeEvent;
  readonly orderIndex: number;
  readonly importance: number;
  readonly pan: number;
  readonly gainScale: number;
  readonly effectiveMinGapMs: number;
  readonly delayOffsetSec: number;
}

export interface MergedImpact {
  readonly part: 'shell' | 'aftershock' | 'zone';
  readonly x: number;
  readonly pan: number;
  readonly gainScale: number;
  readonly count: number;
}

/** 월드 milli X좌표(0..15000)를 ±0.42 스테레오 패닝으로 변환한다. */
export function panFromWorldX(xMilli: number | undefined): number {
  if (xMilli === undefined || !Number.isFinite(xMilli)) return 0;
  const norm = Math.max(-1, Math.min(1, (xMilli - 7500) / 7500));
  return norm * MAX_PAN;
}

/** 500ms 슬라이딩 윈도우 밀도 d와 동시 발사 수 n으로부터 RMS 에너지 정규화 배율을 계산한다. */
export function computeFireGainScale(activeFireCount: number, windowCount: number): number {
  const poly = 1 / Math.sqrt(Math.max(1, activeFireCount));
  const density =
    windowCount <= 4
      ? 1.0
      : Math.max(0.55, 1 / Math.sqrt(1 + 0.12 * (windowCount - 4)));
  return poly * density;
}

/** 밀도 d에 비례해 동일 타워 종류의 최소 간격을 확장한다(80ms → 180ms). */
export function computeEffectiveMinGapMs(
  towerType: EngineTowerId,
  windowCount: number,
  baseMinGapMs: number,
): number {
  const dynamic = Math.max(
    baseMinGapMs,
    Math.min(180, baseMinGapMs + Math.max(0, windowCount - 4) * 6.25),
  );
  const towerBase = (TOWER_BASE_COOLDOWN_MS as Readonly<Record<string, number>>)[towerType];
  return towerBase !== undefined ? Math.max(towerBase, dynamic) : dynamic;
}

/** 발사 중요도 점수 계산(보스 > 신설/진화 > 무기단계 > 중앙 > 중화기). */
export function computeFireImportance(event: FireLikeEvent, ctx: GovernorContext): number {
  let score = 0;
  if (event.type === 'strike') {
    if (event.targets.some(t => ctx.bossEnemyIds.has(t.enemyId))) {
      score += 35;
    } else if (ctx.isBossWave) {
      score += 10;
    }
  } else if (ctx.isBossWave) {
    score += 10;
  }

  const weaponIdx = Math.max(0, Math.min(3, ctx.towerWeapons.get(event.towerId) ?? 0));
  score += 6 * weaponIdx;

  const xCell = ctx.towerXCell.get(event.towerId);
  if (xCell !== undefined) {
    const normX = Math.max(-1, Math.min(1, (xCell - 7) / 7));
    score += Math.round((1 - Math.abs(normX)) * 10);
  }

  const freshUntil = ctx.towerFreshUntilMs.get(event.towerId);
  if (freshUntil !== undefined && ctx.nowMs <= freshUntil) {
    score += 20;
  }

  if (HEAVY_TOWER_SET.has(event.towerType)) {
    score += 5;
  }
  return score;
}

/**
 * 500ms 슬라이딩 윈도우 기반 동적 발사 밀도·중요도·중복 폭발 병합 제어기.
 * GC 0-할당 원형 버퍼를 사용한다.
 */
export class SmartVoiceGovernor {
  private readonly timestamps = new Float64Array(WINDOW_CAP);
  private head = 0;
  private count = 0;

  private lastShellMs = -Infinity;
  private lastAftershockMs = -Infinity;
  private lastZoneGlobalMs = -Infinity;
  private readonly lastZoneByTower = new Map<number, number>();
  private readonly lastTowerFresh = new Map<number, number>();

  /** 500ms 슬라이딩 윈도우에 요청 시각을 기록한다. */
  recordFireRequest(nowMs: number): number {
    this.timestamps[this.head] = nowMs;
    this.head = (this.head + 1) % WINDOW_CAP;
    if (this.count < WINDOW_CAP) this.count++;
    return this.windowDensity(nowMs);
  }

  /** 현재 500ms 창 내 발사 요청 건수 d를 반환한다. */
  windowDensity(nowMs: number): number {
    const cutoff = nowMs - SLIDING_WINDOW_MS;
    let d = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.timestamps[i]! >= cutoff) d++;
    }
    return d;
  }

  markTowerFresh(towerId: number, nowMs: number): void {
    this.lastTowerFresh.set(towerId, nowMs + FRESH_TOWER_BONUS_MS);
  }

  get freshMap(): ReadonlyMap<number, number> {
    return this.lastTowerFresh;
  }

  /**
   * 동일 틱 발사 이벤트 배치를 중요도 Stable sort하고 고밀도 시 스태거/캡을 적용한다.
   * 저밀도(d < 12)에서는 기존 테스트 계약을 깨지 않도록 원래 순서/즉발 4채널을 보존한다.
   */
  planFires(events: readonly FireLikeEvent[], ctx: GovernorContext): PrioritizedFire[] {
    if (events.length === 0) return [];
    const density = this.windowDensity(ctx.nowMs);
    const gainScale = computeFireGainScale(ctx.activeFireCount, density + events.length);

    const items = events.map((event, orderIndex): PrioritizedFire => {
      const importance = computeFireImportance(event, ctx);
      const xMilli =
        event.type === 'strike'
          ? event.fromX
          : ctx.towerXCell.has(event.towerId)
            ? (ctx.towerXCell.get(event.towerId)! + 0.5) * 1000
            : undefined;
      return {
        event,
        orderIndex,
        importance,
        pan: panFromWorldX(xMilli),
        gainScale,
        effectiveMinGapMs: computeEffectiveMinGapMs(
          event.towerType as R6TowerId,
          density + events.length,
          ctx.sameFireMinGapMs,
        ),
        delayOffsetSec: 0,
      };
    });

    // 고밀도(d >= 12)일 때만 중요도 가중 재정렬 및 틱당 상한/스태거 활성화
    if (density + events.length >= HIGH_DENSITY_THRESHOLD) {
      items.sort((a, b) => b.importance - a.importance || a.orderIndex - b.orderIndex);
      const capped = items.slice(0, HIGH_DENSITY_PER_TICK_CAP);
      return capped.map((item, idx) =>
        idx === 1 ? { ...item, delayOffsetSec: 0.016 } : item,
      );
    }

    return items;
  }

  /**
   * 동일 틱 또는 근접 창의 다중 areaImpact(shell/aftershock/zone)를 에너지 합산·병합한다.
   */
  mergeAreaImpacts(
    impacts: readonly AreaImpactEvent[],
    nowMs: number,
    readingFocus: ReadingFocusState,
  ): MergedImpact[] {
    if (impacts.length === 0) return [];
    const out: MergedImpact[] = [];

    const shells = impacts.filter(i => i.part === 'shell');
    if (shells.length > 0 && nowMs - this.lastShellMs >= SHELL_GLOBAL_MIN_GAP_MS) {
      this.lastShellMs = nowMs;
      const avgX = shells.reduce((s, i) => s + i.x, 0) / shells.length;
      out.push({
        part: 'shell',
        x: avgX,
        pan: panFromWorldX(avgX),
        gainScale: Math.min(1.22, 1 + 0.08 * (shells.length - 1)),
        count: shells.length,
      });
    }

    const aftershocks = impacts.filter(i => i.part === 'aftershock');
    if (aftershocks.length > 0 && nowMs - this.lastAftershockMs >= AFTERSHOCK_MERGE_WINDOW_MS) {
      this.lastAftershockMs = nowMs;
      const avgX = aftershocks.reduce((s, i) => s + i.x, 0) / aftershocks.length;
      out.push({
        part: 'aftershock',
        x: avgX,
        pan: panFromWorldX(avgX),
        gainScale: 0.65,
        count: aftershocks.length,
      });
    }

    if (readingFocus !== 'battle_quiz') {
      const zones = impacts.filter(i => i.part === 'zone');
      if (zones.length > 0 && nowMs - this.lastZoneGlobalMs >= ZONE_GLOBAL_COOLDOWN_MS) {
        const eligible = zones.filter(
          z => nowMs - (this.lastZoneByTower.get(z.towerId) ?? -Infinity) >= ZONE_TOWER_COOLDOWN_MS,
        );
        if (eligible.length > 0) {
          this.lastZoneGlobalMs = nowMs;
          for (const z of eligible) this.lastZoneByTower.set(z.towerId, nowMs);
          const avgX = eligible.reduce((s, i) => s + i.x, 0) / eligible.length;
          out.push({
            part: 'zone',
            x: avgX,
            pan: panFromWorldX(avgX),
            gainScale: 0.8,
            count: eligible.length,
          });
        }
      }
    }

    return out;
  }

  reset(): void {
    this.timestamps.fill(0);
    this.head = 0;
    this.count = 0;
    this.lastShellMs = -Infinity;
    this.lastAftershockMs = -Infinity;
    this.lastZoneGlobalMs = -Infinity;
    this.lastZoneByTower.clear();
    this.lastTowerFresh.clear();
  }
}
