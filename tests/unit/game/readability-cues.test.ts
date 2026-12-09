import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunController } from '../../../src/application/RunController';
import { isColorblind } from '../../../src/game/bridge';
import {
  collectStatusBadges,
  hpBarDrawPriority,
  hpBarMetrics,
  hpFillColor,
} from '../../../src/game/layers/readability';
import { r6BattlePalette } from '../../../src/game/r6/manifest';
import { finishPrep, newRun, ok } from '../helpers';

describe('WP-B5 전투 가독성 · 상태 다중 인코딩 · 색약 캔버스', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('hpBarMetrics는 360px 축소 배율에서도 일반 3px·보스 5px 이상의 화면 높이와 보스 눈금을 보장한다', () => {
    const mobileZoom = 0.45;
    const regular = hpBarMetrics(mobileZoom, false, false);
    const elite = hpBarMetrics(mobileZoom, false, true);
    const boss = hpBarMetrics(mobileZoom, true, false);

    expect(regular.width).toBe(28);
    expect(elite.width).toBe(32);
    expect(boss.width).toBe(52);
    expect(regular.height * mobileZoom).toBeGreaterThanOrEqual(3);
    expect(boss.height * mobileZoom).toBeGreaterThanOrEqual(5);
    expect(boss.ticks).toEqual([0.25, 0.5, 0.75]);
    expect(regular.ticks).toEqual([]);
  });

  it('hpFillColor와 r6BattlePalette는 기본·색약 팔레트에서 체력 구간과 Kill/Leak 색을 뚜렷이 분리한다', () => {
    const normal = r6BattlePalette(false);
    const cb = r6BattlePalette(true);

    expect(hpFillColor(0.8, false, normal)).toBe(normal.hpHigh);
    expect(hpFillColor(0.45, false, normal)).toBe(normal.hpMid);
    expect(hpFillColor(0.2, false, normal)).toBe(normal.hpLow);
    expect(hpFillColor(0.1, true, normal)).toBe(normal.amber);

    expect(cb.hpHigh).toBe(0x56b4e9);
    expect(cb.hpLow).toBe(0xd55e00);
    expect(cb.danger).toBe(0xd55e00);
    expect(cb.killText).toBe('#f0e442');
    expect(cb.leakText).not.toBe(cb.killText);
  });

  it('isColorblind는 브리지 명시값을 우선 쓰고 미지정 시 DOM data-colorblind 속성을 읽는다', () => {
    vi.stubGlobal('document', { documentElement: { dataset: { colorblind: 'true' } } });
    expect(isColorblind({})).toBe(true);
    expect(isColorblind({ colorblindPalette: false })).toBe(false);
    expect(isColorblind({ colorblindPalette: true })).toBe(true);

    vi.stubGlobal('document', { documentElement: { dataset: { colorblind: 'false' } } });
    expect(isColorblind({})).toBe(false);
  });

  it('collectStatusBadges는 우선순위(frost > burn > vuln)로 우측 슬롯 최대 2개와 기절·접지 상태를 분리한다', () => {
    const badges = collectStatusBadges({
      slows: [{ source: 1, bp: 2000, untilTick: 50 }],
      burns: [{ source: 2, total: 1000, expiresTick: 50 }],
      vulns: [{ source: 3, bp: 1500, untilTick: 50 }],
      shreds: [{ source: 4, physicalBP: 1000, magicBP: 0, untilTick: 50 }],
      stunUntilTick: 40,
      flying: true,
      groundedUntilTick: 45,
    }, 30);

    expect(badges.rightSlots).toEqual(['frost', 'burn']);
    expect(badges.stunned).toBe(true);
    expect(badges.grounded).toBe(true);

    const vulnOnly = collectStatusBadges({
      slows: [{ source: 1, bp: 2000, untilTick: 20 }],
      burns: [],
      vulns: [],
      shreds: [{ source: 4, physicalBP: 1000, magicBP: 0, untilTick: 50 }],
      stunUntilTick: 10,
      flying: false,
      groundedUntilTick: 50,
    }, 30);

    expect(vulnOnly.rightSlots).toEqual(['vuln']);
    expect(vulnOnly.stunned).toBe(false);
    expect(vulnOnly.grounded).toBe(false);
  });

  it('hpBarDrawPriority는 만피 일반 적 → 피격 선두 적 → 보스 순으로 그려 혼전에서도 위협 대상을 위에 둔다', () => {
    const order = [
      { id: 'boss', kind: 'boss' as const, hp: 10000, maxHp: 10000, progress: 500 },
      { id: 'full-front', kind: 'walker' as const, hp: 1000, maxHp: 1000, progress: 5000 },
      { id: 'hurt-low', kind: 'walker' as const, hp: 200, maxHp: 1000, progress: 1200 },
      { id: 'hurt-mid', kind: 'walker' as const, hp: 700, maxHp: 1000, progress: 3200 },
      { id: 'full-back', kind: 'walker' as const, hp: 1000, maxHp: 1000, progress: 1000 },
    ]
      .sort((a, b) => hpBarDrawPriority(a) - hpBarDrawPriority(b))
      .map(item => item.id);

    expect(order).toEqual(['full-back', 'full-front', 'hurt-mid', 'hurt-low', 'boss']);
  });

  it('RunController는 적이 성문을 통과하면 스크린리더용 성문 피해 알림을 발행한다', () => {
    const { ctx, s } = newRun('Easy', 777);
    finishPrep(ctx, s);
    ok(ctx, s, { type: 'startBattle' });
    const controller = new RunController(ctx, s, { recordOnFinish: false });
    const leakedEvents: number[] = [];
    controller.onEvents(events => {
      for (const e of events) if (e.type === 'leak') leakedEvents.push(e.gateHp);
    });

    for (let i = 0; i < 2000 && leakedEvents.length === 0; i++) {
      (controller as unknown as { step(): boolean }).step();
    }

    expect(leakedEvents.length).toBeGreaterThan(0);
    const notices = controller.getView().notices.map(n => n.text);
    expect(notices.some(text => /성문을 통과해 성문 체력이 \d+ 남았어요/.test(text))).toBe(true);
    controller.dispose();
  });
});
