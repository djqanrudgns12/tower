import type { Enemy } from '../../domain/types';
import type { R6BattlePalette } from '../r6/manifest';

/** 체력바 우측 상태 도형 슬롯 우선순위(최대 2개 표시). */
export type StatusBadgeKind = 'frost' | 'burn' | 'vuln';

export interface HpBarMetrics {
  width: number;
  height: number;
  border: number;
  ticks: readonly number[];
}

export interface EnemyStatusBadges {
  rightSlots: StatusBadgeKind[];
  stunned: boolean;
  grounded: boolean;
}

/**
 * 현재 화면 배율(`cssPerWorld`)에서 소형 화면(360px)에서도 체력바를 식별할 수 있는 월드 크기와 보스 눈금을 계산한다.
 */
export function hpBarMetrics(cssPerWorld: number, boss: boolean, elite: boolean): HpBarMetrics {
  const zoom = Math.max(0.01, cssPerWorld);
  const width = boss ? 52 : elite ? 32 : 28;
  const height = boss ? Math.max(6, Math.ceil(5 / zoom)) : Math.max(4, Math.ceil(3 / zoom));
  return {
    width,
    height,
    border: 1.5,
    ticks: boss ? [0.25, 0.5, 0.75] : [],
  };
}

/**
 * 남은 체력 비율과 색약 팔레트에 따라 체력바 채움 색을 고른다.
 */
export function hpFillColor(ratio: number, boss: boolean, palette: Pick<R6BattlePalette, 'amber' | 'hpHigh' | 'hpMid' | 'hpLow'>): number {
  if (boss) return palette.amber;
  if (ratio > 0.6) return palette.hpHigh;
  if (ratio >= 0.3) return palette.hpMid;
  return palette.hpLow;
}

/**
 * 적의 활성 상태효과를 모양·색·고정 슬롯용 목록으로 뽑는다(우측 슬롯 최대 2개: 냉기 > 화상 > 취약·저항차감).
 */
export function collectStatusBadges(
  e: Pick<Enemy, 'slows' | 'burns' | 'stunUntilTick' | 'vulns' | 'shreds' | 'flying' | 'groundedUntilTick'>,
  tick: number,
): EnemyStatusBadges {
  const rightSlots: StatusBadgeKind[] = [];
  if (e.slows.some(slow => slow.untilTick > tick)) rightSlots.push('frost');
  if (e.burns.some(burn => burn.expiresTick > tick)) rightSlots.push('burn');
  if (
    rightSlots.length < 2
    && (e.vulns.some(v => v.untilTick > tick) || e.shreds.some(shred => shred.untilTick > tick))
  ) {
    rightSlots.push('vuln');
  }
  return {
    rightSlots,
    stunned: e.stunUntilTick > tick,
    grounded: e.flying && e.groundedUntilTick > tick,
  };
}

/**
 * 혼전 중 체력바 그리기 순서 점수. 오름차순 정렬 후 마지막에 그릴수록 위에 보인다(보스 > 피격 적 > 만피 적, 선두 우선).
 */
export function hpBarDrawPriority(e: Pick<Enemy, 'kind' | 'hp' | 'maxHp' | 'progress'>): number {
  const p = Math.max(0, e.progress) * 0.001;
  if (e.kind === 'boss') return 1_000_000_000 + p;
  if (e.hp < e.maxHp) {
    const missingRatio = Math.max(0, Math.min(1, 1 - e.hp / Math.max(1, e.maxHp)));
    return 1_000_000 + missingRatio * 100_000 + p;
  }
  return p;
}
