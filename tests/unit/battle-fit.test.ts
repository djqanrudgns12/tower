import { describe, expect, it } from 'vitest';
import { BATTLE_BOARD_ASPECT, BATTLE_HUD_HEIGHT_PX, computeBattleFit } from '../../src/ui/battleFit';

describe('R6 fitBattle 순수 치수 계산(computeBattleFit)', () => {
  const desktopCases: ReadonlyArray<readonly [number, number]> = [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
    [1366, 650],
    [1280, 800],
    [1200, 900],
    [1024, 690],
  ];

  it('7대 데스크톱·노트북·크롬북 해상도에서 가로·세로 넘침이 0이고 종횡비가 일치한다', () => {
    for (const [W, H] of desktopCases) {
      const f = computeBattleFit(W, H, 'base');
      const innerW = Math.min(W, 1560) - 2 * f.pad;
      expect(f.hudH, `${W}x${H} hudH`).toBe(BATTLE_HUD_HEIGHT_PX);
      expect(f.fitW + f.gap + f.railW, `${W}x${H} 가로 합`).toBeLessThanOrEqual(innerW);
      expect(f.hudH + f.fitH + f.qH + 16 + 2 * f.pad, `${W}x${H} 세로 합`).toBeLessThanOrEqual(H);
      expect(Math.abs(f.fitW / f.fitH - BATTLE_BOARD_ASPECT), `${W}x${H} 비율`).toBeLessThan(0.01);
      expect(f.railW, `${W}x${H} railW 상한`).toBeLessThanOrEqual(346);
    }
  });

  it('1366×650에서는 compactRail이 켜지고, 1440×900·1920×1080에서는 꺼진다', () => {
    expect(computeBattleFit(1366, 650, 'base').compactRail).toBe(true);
    expect(computeBattleFit(1440, 900, 'base').compactRail).toBe(false);
    expect(computeBattleFit(1920, 1080, 'base').compactRail).toBe(false);
  });

  it('shortLandscape(844×390)에서 세로 넘침이 없고 레일 폭이 180~224 범위를 유지한다', () => {
    const f = computeBattleFit(844, 390, 'base');
    expect(f.short).toBe(true);
    expect(f.compactRail).toBe(true);
    expect(f.railW).toBeGreaterThanOrEqual(180);
    expect(f.railW).toBeLessThanOrEqual(224);
    expect(f.fitW + f.gap + f.railW).toBeLessThanOrEqual(844 - 2 * f.pad);
    expect(f.hudH + f.fitH + f.qH + 8 + 2 * f.pad).toBeLessThanOrEqual(390);
  });

  it('글자 확대(base → large → xlarge) 시 문제판 예산이 단계별로 늘고 전체 세로 넘침은 0이다', () => {
    const b = computeBattleFit(1366, 650, 'base');
    const l = computeBattleFit(1366, 650, 'large');
    const x = computeBattleFit(1366, 650, 'xlarge');
    expect(b.qH).toBeLessThan(l.qH);
    expect(l.qH).toBeLessThan(x.qH);
    for (const f of [b, l, x]) {
      expect(f.hudH + f.fitH + f.qH + 16 + 2 * f.pad).toBeLessThanOrEqual(650);
    }
  });
});
