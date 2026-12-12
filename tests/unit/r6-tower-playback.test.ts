import { describe, expect, it } from 'vitest';
import { R6_TOWERS } from '../../src/contracts/balanceV2';
import { topFit } from '../../src/game/layers/cues';
import { stepTowerDirection, towerIdleSpec } from '../../src/game/r6/TowerPlayback';
import { R6_TOWER_BODY_WIDTHS, R6_TOWER_SCALES, r6HangarDroneScale, r6TowerScale, r6TowerShadowWidth } from '../../src/game/r6/towerScale';

describe('R6 타워 회전 보간과 Zero-Texture Idle', () => {
  it('16방향 최단 경로로 최대 2스텝씩 돌고 4스텝 초과 차이는 즉시 스냅한다', () => {
    // 시계 방향 3스텝 차이 → 2스텝 전진 후 1스텝 마무리
    expect(stepTowerDirection(0, 3)).toBe(2);
    expect(stepTowerDirection(2, 3)).toBe(3);

    // 경계 넘김(15 → 2: +3스텝) 최단 회전
    expect(stepTowerDirection(15, 2)).toBe(1);
    expect(stepTowerDirection(1, 2)).toBe(2);

    // 반시계(1 → 14: -3스텝) 최단 회전
    expect(stepTowerDirection(1, 14)).toBe(15);

    // 5스텝 이상 급격한 표적 전환 시 즉시 스냅
    expect(stepTowerDirection(0, 8)).toBe(8);
    expect(stepTowerDirection(2, 9)).toBe(9);
  });

  it('품질·reducedMotion에 따라 Idle 호흡·글로우·스캔을 단계적으로 끈다', () => {
    const q0 = towerIdleSpec(1, 'rail', 1000, 2000, 0, false);
    expect(q0.glowAlpha).toBeGreaterThan(0);
    expect(q0.glowColor).toBe(0x2fb5a3);

    // 품질 1: 글로우 오프, 호흡·스캔 유지
    const q1 = towerIdleSpec(1, 'rail', 1000, 2000, 1, false);
    expect(q1.glowAlpha).toBe(0);

    // 품질 2 & reducedMotion: 모든 Idle 효과 오프
    const q2 = towerIdleSpec(1, 'rail', 1000, 2000, 2, false);
    expect(q2).toEqual({ breathY: 0, glowAlpha: 0, glowColor: 0x2fb5a3, scanOffset: 0 });
    const rm = towerIdleSpec(1, 'rail', 1000, 2000, 0, true);
    expect(rm).toEqual({ breathY: 0, glowAlpha: 0, glowColor: 0x2fb5a3, scanOffset: 0 });
  });

  it('WP-C2-05: 연속 정답 보너스(burning) 활성 시 품질 0에서만 앰버 오버클럭 글로우로 전환한다', () => {
    const idle = towerIdleSpec(1, 'rail', 1000, 2000, 0, false, false);
    const burning = towerIdleSpec(1, 'rail', 1000, 2000, 0, false, true);
    expect(burning.glowColor).toBe(0xe69f24);
    expect(burning.glowAlpha).toBeGreaterThan(idle.glowAlpha);
    // 품질 1+ 또는 움직임 줄이기에서는 글로우 0 유지
    expect(towerIdleSpec(1, 'rail', 1000, 2000, 1, false, true).glowAlpha).toBe(0);
    expect(towerIdleSpec(1, 'rail', 1000, 2000, 0, true, true).glowAlpha).toBe(0);
  });

  it('S2 타워 6종×11단계 정규화 배율·그림자·드론·윗줄 경계 맞춤이 계약을 만족한다', () => {
    for (const tid of R6_TOWERS) {
      expect(R6_TOWER_SCALES[tid]).toHaveLength(11);
      expect(R6_TOWER_BODY_WIDTHS[tid]).toHaveLength(11);
      // 모든 단계가 양수이며 과대 기본값(0.90)보다 레일·곡사 고레벨이 확실히 줄어든다.
      expect(r6TowerScale(tid, 10, 0.9)).toBeLessThan(0.75);
      // Lv1 그림자가 Lv20 그림자보다 작고 배율을 따른다.
      const s1 = r6TowerShadowWidth(tid, 0, r6TowerScale(tid, 0, 0.9), 100);
      const s20 = r6TowerShadowWidth(tid, 10, r6TowerScale(tid, 10, 0.9), 100);
      expect(s1).toBeGreaterThan(20);
      expect(s20).toBeGreaterThan(s1);
    }
    expect(r6TowerScale('rail', 0, 0.9)).toBeLessThan(0.75);
    expect(r6TowerScale('rail', 10, 0.9)).toBeLessThan(0.66);
    expect(r6HangarDroneScale(0, 0.9)).toBeLessThan(r6HangarDroneScale(10, 0.9));

    // topFit은 투영 overview.y(=43) 기준에서도 맨 윗줄(s01) 잘림을 막고, 여유가 충분하면 원배율 1을 유지한다.
    const clipped = topFit(90.3, 66, 52, 43);
    expect(clipped.drop).toBeGreaterThan(0);
    expect(clipped.scale).toBeLessThan(1);
    expect(clipped.scale).toBeGreaterThanOrEqual(0.8);
    const clear = topFit(140, 66, 52, 43);
    expect(clear).toEqual({ drop: 0, scale: 1 });
  });
});
