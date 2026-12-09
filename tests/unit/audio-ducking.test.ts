import { describe, expect, it, vi } from 'vitest';
import {
  DuckingEnvelopeController,
  READING_FOCUS_PROFILES,
  rampParam,
  SidechainMerger,
} from '../../src/ui/audio/ducking';

describe('Reading-First 덕킹 & Anti-Pumping Hold', () => {
  it('prep와 battle_quiz는 2.6kHz 대역을 합산 9dB 이상 감쇠한다', () => {
    for (const key of ['prep', 'battle_quiz'] as const) {
      const p = READING_FOCUS_PROFILES[key];
      const gainDb = 20 * Math.log10(p.bgmGain);
      const total2600Db = gainDb + p.presenceDipDb;
      expect(total2600Db).toBeLessThanOrEqual(-9);
    }
  });

  it('더 강한 집중 상태로 전이 시 즉시 적용하고, 완화 전이는 650ms 홀드 뒤 실행한다', () => {
    const ctrl = new DuckingEnvelopeController(650);
    const toQuiz = ctrl.request('battle_quiz', 1000);
    expect(toQuiz.changed).toBe(true);
    expect(toQuiz.direction).toBe('in');
    expect(ctrl.state.applied).toBe('battle_quiz');

    // 200ms 뒤 none으로 완화 요청 → 650ms 홀드 때문에 즉시 풀리지 않는다
    const relax = ctrl.request('none', 1200);
    expect(relax.changed).toBe(false);
    expect(ctrl.state.applied).toBe('battle_quiz');

    // 홀드 중(300ms 후) 다시 battle_quiz 재진입 시 복귀가 취소돼 gain 반등이 0회다
    const reenter = ctrl.request('battle_quiz', 1500);
    expect(reenter.changed).toBe(false);
    expect(ctrl.state.applied).toBe('battle_quiz');
    expect(ctrl.tick(2500).changed).toBe(false);
    expect(ctrl.state.applied).toBe('battle_quiz');

    // 새로 none을 요청하고 650ms가 지나면 비로소 완만 복귀한다
    ctrl.request('none', 3000);
    expect(ctrl.tick(3649).changed).toBe(false);
    const done = ctrl.tick(3650);
    expect(done.changed).toBe(true);
    expect(done.direction).toBe('out');
    expect(ctrl.state.applied).toBe('none');
  });

  it('강한 상태로의 단계 상승(study -> battle_quiz -> prep)은 홀드 없이 즉시 적용된다', () => {
    const ctrl = new DuckingEnvelopeController(650);
    expect(ctrl.request('study', 0).changed).toBe(true);
    expect(ctrl.request('battle_quiz', 50).changed).toBe(true);
    expect(ctrl.request('prep', 100).changed).toBe(true);
    expect(ctrl.state.applied).toBe('prep');
  });

  it('SidechainMerger는 동시/연속 트리거 시 가장 깊은 감쇠와 가장 긴 홀드로 병합한다', () => {
    const merger = new SidechainMerger();
    const first = merger.trigger('correct', 1000); // bgmDuck 0.60, hold until 1000+18+140 = 1158
    expect(first.bgmDuckGain).toBe(0.6);

    const second = merger.trigger('kill.boss', 1050); // bgmDuck 0.40, hold until 1050+12+380 = 1442
    expect(second.bgmDuckGain).toBe(0.4);
    expect(second.holdUntilMs).toBe(1442);
    expect(merger.pollRelease(1400).shouldRelease).toBe(false);
    const rel = merger.pollRelease(1442);
    expect(rel.shouldRelease).toBe(true);
    expect(rel.releaseTauSec).toBe(0.42);
  });

  it('rampParam은 cancelAndHoldAtTime 미지원 환경에서도 cancelScheduledValues+setTargetAtTime으로 안전 폴백한다', () => {
    const cancelAndHoldAtTime = vi.fn();
    const setTargetAtTime = vi.fn();
    rampParam({ value: 1, cancelAndHoldAtTime, setTargetAtTime }, 0.56, 2.0, 0.14);
    expect(cancelAndHoldAtTime).toHaveBeenCalledWith(2.0);
    expect(setTargetAtTime).toHaveBeenCalledWith(0.56, 2.0, 0.14);

    const cancelScheduledValues = vi.fn();
    const setValueAtTime = vi.fn();
    rampParam({ value: 0.8, cancelScheduledValues, setValueAtTime }, 1.0, 3.0, 0.42);
    expect(cancelScheduledValues).toHaveBeenCalledWith(3.0);
    expect(setValueAtTime).toHaveBeenCalledWith(0.8, 3.0);
  });
});
