import { describe, expect, it } from 'vitest';
import { AudioPrng, DeterministicVariationPicker } from '../../src/ui/audio/prng';
import {
  computeEffectiveMinGapMs,
  computeFireGainScale,
  panFromWorldX,
  SmartVoiceGovernor,
  type FireLikeEvent,
  type GovernorContext,
} from '../../src/ui/audio/voiceGovernor';

function makeCtx(overrides: Partial<GovernorContext> = {}): GovernorContext {
  return {
    nowMs: 1000,
    activeFireCount: 1,
    readingFocus: 'none',
    bossEnemyIds: new Set(),
    isBossWave: false,
    towerWeapons: new Map(),
    towerFreshUntilMs: new Map(),
    towerXCell: new Map(),
    sameFireMinGapMs: 80,
    ...overrides,
  };
}

describe('결정론 PRNG & 동적 보이스 밀도 제어기(WP-AU-01)', () => {
  it('DeterministicVariationPicker는 같은 키에 대해 연속 동일 인덱스를 절대 반환하지 않는다', () => {
    const picker = new DeterministicVariationPicker(new AudioPrng(0x12345678));
    for (const count of [2, 3, 6]) {
      let prev = -1;
      for (let i = 0; i < 60; i++) {
        const next = picker.next(`k_${count}`, count);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThan(count);
        expect(next).not.toBe(prev);
        prev = next;
      }
    }
  });

  it('500ms 슬라이딩 밀도 증가 시 게인은 감소하고 effectiveMinGapMs는 80→180ms로 확장된다', () => {
    expect(computeFireGainScale(1, 2)).toBeCloseTo(1.0, 5);
    expect(computeFireGainScale(4, 2)).toBeCloseTo(0.5, 5);
    expect(computeFireGainScale(4, 24)).toBeLessThan(0.32);

    expect(computeEffectiveMinGapMs('archer', 2, 80)).toBe(80);
    expect(computeEffectiveMinGapMs('rail', 2, 80)).toBe(95);
    expect(computeEffectiveMinGapMs('bastion', 2, 80)).toBe(160);
    expect(computeEffectiveMinGapMs('rail', 25, 80)).toBe(180);
  });

  it('50발/초 × 60초 고밀도 시뮬레이션에서도 발사 캡(틱당 2건 + 16ms 스태거)과 보스/신설 우선순위를 지킨다', () => {
    const gov = new SmartVoiceGovernor();
    const events: FireLikeEvent[] = [
      { type: 'fire', projectileId: 1, towerId: 10, towerType: 'rail' },
      { type: 'strike', towerId: 11, towerType: 'prism', fromX: 7500, fromY: 4000, targets: [{ enemyId: 99, x: 7600, y: 4000 }] },
      { type: 'fire', projectileId: 2, towerId: 12, towerType: 'mortar' },
    ];
    for (let t = 0; t < 20; t++) {
      gov.recordFireRequest(1000 + t * 20);
    }
    const planned = gov.planFires(
      events,
      makeCtx({
        nowMs: 1380,
        activeFireCount: 3,
        bossEnemyIds: new Set([99]),
        towerWeapons: new Map([[10, 0], [11, 3], [12, 2]]),
        towerXCell: new Map([[10, 0], [11, 7], [12, 2]]),
      }),
    );
    expect(planned).toHaveLength(2);
    expect(planned[0]!.event.towerId).toBe(11);
    expect(planned[0]!.delayOffsetSec).toBe(0);
    expect(planned[1]!.delayOffsetSec).toBe(0.016);
    expect(planned[0]!.effectiveMinGapMs).toBe(180);
    expect(planned[0]!.gainScale).toBeLessThan(0.45);
  });

  it('areaImpact는 shell/aftershock/zone을 중복 병합하고 battle_quiz 중에는 zone 음향을 생략한다', () => {
    const gov = new SmartVoiceGovernor();
    const batch = [
      { type: 'areaImpact', tick: 10, projectileId: 1, towerId: 1, x: 3000, y: 2000, part: 'shell' },
      { type: 'areaImpact', tick: 10, projectileId: 2, towerId: 2, x: 9000, y: 2000, part: 'shell' },
      { type: 'areaImpact', tick: 10, projectileId: 1, towerId: 1, x: 6000, y: 2000, part: 'aftershock' },
      { type: 'areaImpact', tick: 10, projectileId: 1, towerId: 1, x: 6000, y: 2000, part: 'zone' },
    ] as const;

    const quiet = gov.mergeAreaImpacts(batch, 1000, 'battle_quiz');
    expect(quiet.map(m => m.part)).toEqual(['shell', 'aftershock']);
    expect(quiet[0]!.count).toBe(2);
    expect(quiet[0]!.gainScale).toBeCloseTo(1.08, 3);
    expect(quiet[0]!.pan).toBeLessThan(0);

    // shell/aftershock 글로벌 쿨다운 내에서는 억제되고, 이전에 생략되었던 zone만 1회 재생된 뒤 쿨다운에 들어간다
    const firstNone = gov.mergeAreaImpacts(batch, 1050, 'none');
    expect(firstNone.map(m => m.part)).toEqual(['zone']);
    expect(gov.mergeAreaImpacts(batch, 1080, 'none')).toEqual([]);
    const later = gov.mergeAreaImpacts([batch[3]], 1320, 'none');
    expect(later.map(m => m.part)).toEqual(['zone']);
  });

  it('panFromWorldX는 0..15000 전장 폭을 [-0.42, +0.42]로 제한한다', () => {
    expect(panFromWorldX(undefined)).toBe(0);
    expect(panFromWorldX(7500)).toBe(0);
    expect(panFromWorldX(0)).toBeCloseTo(-0.42, 4);
    expect(panFromWorldX(15000)).toBeCloseTo(0.42, 4);
    expect(panFromWorldX(-5000)).toBeCloseTo(-0.42, 4);
  });
});
