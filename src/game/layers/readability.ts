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

const BOSS_HP_TICKS: readonly number[] = Object.freeze([0.25, 0.5, 0.75]);
const EMPTY_HP_TICKS: readonly number[] = Object.freeze([]);

/**
 * 현재 화면 배율(`cssPerWorld`)에서 소형 화면(360px)에서도 체력바를 식별할 수 있는 월드 크기와 보스 눈금을 계산한다.
 */
export function hpBarMetrics(cssPerWorld: number, boss: boolean, elite: boolean, out?: HpBarMetrics): HpBarMetrics {
  const zoom = Math.max(0.01, cssPerWorld);
  const width = boss ? 52 : elite ? 32 : 28;
  const height = boss ? Math.max(6, Math.ceil(5 / zoom)) : Math.max(4, Math.ceil(3 / zoom));
  const ticks = boss ? BOSS_HP_TICKS : EMPTY_HP_TICKS;
  if (out) {
    out.width = width;
    out.height = height;
    out.border = 1.5;
    out.ticks = ticks;
    return out;
  }
  return {
    width,
    height,
    border: 1.5,
    ticks,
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
  out?: EnemyStatusBadges,
): EnemyStatusBadges {
  const rightSlots: StatusBadgeKind[] = out ? out.rightSlots : [];
  rightSlots.length = 0;
  const slows = e.slows;
  for (let i = 0; i < slows.length; i++) {
    if (slows[i]!.untilTick > tick) { rightSlots.push('frost'); break; }
  }
  const burns = e.burns;
  for (let i = 0; i < burns.length; i++) {
    if (burns[i]!.expiresTick > tick) { rightSlots.push('burn'); break; }
  }
  if (rightSlots.length < 2) {
    let hasVuln = false;
    const vulns = e.vulns;
    for (let i = 0; i < vulns.length; i++) {
      if (vulns[i]!.untilTick > tick) { hasVuln = true; break; }
    }
    if (!hasVuln) {
      const shreds = e.shreds;
      for (let i = 0; i < shreds.length; i++) {
        if (shreds[i]!.untilTick > tick) { hasVuln = true; break; }
      }
    }
    if (hasVuln) rightSlots.push('vuln');
  }
  const stunned = e.stunUntilTick > tick;
  const grounded = e.flying && e.groundedUntilTick > tick;
  if (out) {
    out.stunned = stunned;
    out.grounded = grounded;
    return out;
  }
  return { rightSlots, stunned, grounded };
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
