import { describe, expect, it, vi } from 'vitest';
import { loadSettings } from '../../src/persistence/settings';
import { sampleStageDemo } from '../../src/ui/screens/home/MiniStageCanvas';

describe('왕국 초원 · 성문 수비전 애니메이션 및 모션 기본값 보존 검증', () => {
  it('기기(OS) 움직임 줄이기와 상관없이 기본은 전체 움직임이고, 직접 고른 정지만 보존한다', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    });
    vi.stubGlobal('matchMedia', () => ({ matches: true }));

    try {
      // 2026-12-14 사용자 결정: Windows '애니메이션 효과 끄기' 같은 기기 설정이 켜져 있어도 새 기기는 전체 움직임으로 시작한다.
      const fresh = loadSettings();
      expect(fresh.motionMode).toBe('full');
      expect(fresh.reducedMotion).toBe(false);

      // 예전 기본값이 기기 설정을 따라 자동 저장한 '정지'(직접 고른 표시 없음)는 전체 움직임으로 되돌린다. 다른 값은 보존한다.
      store.set('vocabulary-td.settings', JSON.stringify({
        lastNickname: '따뜻한학자',
        lastGrade: 5,
        reducedMotion: true,
        motionMode: 'minimal',
      }));
      const healed = loadSettings();
      expect(healed.motionMode).toBe('full');
      expect(healed.reducedMotion).toBe(false);
      expect(healed.lastNickname).toBe('따뜻한학자');
      expect(healed.lastGrade).toBe(5);

      // 3) 사용자가 환경설정에서 직접 '정지'(motionCustomized: true)를 고른 경우에는 그대로 보존된다.
      store.set('vocabulary-td.settings', JSON.stringify({
        ...healed,
        motionMode: 'minimal',
        reducedMotion: true,
        motionCustomized: true,
      }));
      const explicit = loadSettings();
      expect(explicit.motionMode).toBe('minimal');
      expect(explicit.reducedMotion).toBe(true);
      expect(explicit.motionCustomized).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('성문 수비전 미니 시연(sampleStageDemo)은 전 주기에서 적 대열과 투사체가 끊김 없이 전진한다', () => {
    const snapA = sampleStageDemo(480, 180, 1000, true);
    const snapB = sampleStageDemo(480, 180, 1400, true);
    expect(snapA.enemies.length).toBeGreaterThanOrEqual(4);
    expect(snapB.enemies.length).toBeGreaterThanOrEqual(4);
    expect(snapA.projectiles.length).toBeGreaterThan(0);

    // 같은 슬롯 적이 실제로 이동하고 투사체 좌표가 갱신되는지 확인
    const slot0A = snapA.enemies.find(e => e.slot === 0)!;
    const slot0B = snapB.enemies.find(e => e.slot === 0)!;
    expect(Math.hypot(slot0B.x - slot0A.x, slot0B.y - slot0A.y)).toBeGreaterThan(5);
    expect(snapB.projectiles[0]!.x).not.toBe(snapA.projectiles[0]!.x);

    // 11초 루프 전 구간(500ms 간격) 어디에서도 전장이 텅 비지 않는다.
    for (let t = 0; t <= 11000; t += 500) {
      const snap = sampleStageDemo(480, 180, t, true);
      expect(snap.enemies.length).toBeGreaterThanOrEqual(3);
    }
  });
});
