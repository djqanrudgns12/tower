import { describe, expect, it } from 'vitest';
import {
  BATTLE_BOARD_ASPECT,
  BATTLE_FRAME_MAX_PX,
  BATTLE_HUD_HEIGHT_PX,
  computeBattleFit,
  ML_DOCK_TWO_ROWS_PX,
  type BattleArrangement,
} from '../../src/ui/battleFit';

describe('R6 V9.2 5모드 유니버설 레이아웃 (computeBattleFit)', () => {
  const matrix: ReadonlyArray<readonly [number, number, BattleArrangement]> = [
    [1920, 1080, '1A'],
    [1600, 900, '1A'],
    [1440, 900, '1A'],
    [1366, 768, '1A'],
    [1280, 800, '1A'],
    [1024, 690, '2'],
    [1024, 768, '2'],
    [1366, 650, '3'],
    [1280, 600, '3'],
    [844, 390, 'M-L'],
    [667, 375, 'M-L'],
    [800, 360, 'M-L'],
    [820, 1180, 'T-P'],
    [768, 1024, 'T-P'],
    [1024, 1366, 'T-P'],
    [430, 932, 'M-P'],
    [390, 844, 'M-P'],
    [375, 812, 'M-P'],
    [375, 667, 'M-P-compact'],
    [360, 740, 'M-P-compact'],
  ];

  it('20개 대표 기기·방향에서 정확한 모드 분류, 넘침 0px, 종횡비(< 0.01)를 보장한다', () => {
    for (const [W, H, expected] of matrix) {
      const f = computeBattleFit(W, H, 'base');
      expect(f.arrangement, `${W}x${H} arrangement`).toBe(expected);
      expect(Math.abs(f.fitW / f.fitH - BATTLE_BOARD_ASPECT), `${W}x${H} 비율`).toBeLessThan(0.01);

      const effMaxW = expected === 'T-P' ? Math.min(W, 1080) : Math.min(W, BATTLE_FRAME_MAX_PX);
      const totalUsedW = f.mode === 'R'
        ? (f.fitW + 2 * f.framePx + f.gap + f.colW + 2 * f.pad)
        : (f.fitW + 2 * f.framePx + 2 * f.pad);
      expect(totalUsedW, `${W}x${H} 가로 넘침 0`).toBeLessThanOrEqual(effMaxW);

      let totalUsedH: number;
      if (expected === '1A' || expected === '2') {
        totalUsedH = (f.fitH + 2 * f.framePx) + 8 + f.qH + 2 * f.pad;
      } else if (expected === '3') {
        totalUsedH = (f.fitH + 2 * f.framePx) + 2 * f.pad;
      } else if (expected === 'M-L') {
        totalUsedH = (f.fitH + 2 * f.framePx) + f.gap + f.armoryH + 2 * f.pad;
      } else {
        totalUsedH = f.hudH + (f.fitH + 2 * f.framePx) + f.waveStripH + f.armoryH + f.qH + 4 * f.gap + 2 * f.pad;
      }
      expect(totalUsedH, `${W}x${H} 세로 넘침 0`).toBeLessThanOrEqual(H);
    }
  });

  it('데스크톱(①-A/②)과 크롬북(③)은 별도 상단 HUD 바가 없고(hudH=0), TV/4K 프레임(1800px)에서 전장이 확장된다', () => {
    expect(BATTLE_HUD_HEIGHT_PX).toBe(0);
    const f1920 = computeBattleFit(1920, 1080, 'base');
    const f1440 = computeBattleFit(1440, 900, 'base');
    expect(f1920.hudH).toBe(0);
    expect(f1440.hudH).toBe(0);
    expect(f1920.fitW).toBeGreaterThan(1300);
    expect(f1920.towerGridCols).toBe(2);

    // 1366×650 크롬북: ③ 스플릿으로 전장 높이를 극대화한다(세로 550px 이상).
    const fChrome = computeBattleFit(1366, 650, 'base');
    expect(fChrome.desktopSplit).toBe(true);
    expect(fChrome.fitH).toBeGreaterThanOrEqual(550);
    expect(fChrome.quizCols).toBe(1);
    expect(fChrome.towerGridCols).toBe(0);
  });

  it('경계 부근에서 ③ 모드 전환 히스테리시스(1.25 진입 / 1.15 유지)가 동작한다', () => {
    // 1366×715 경계에서 이전 모드가 1A면 1A 유지, 이전 모드가 3이면 3을 유지하는 구간 검증
    const from1A = computeBattleFit(1366, 715, 'base', '1A');
    const from3 = computeBattleFit(1366, 715, 'base', '3');
    expect(['1A', '3']).toContain(from1A.arrangement);
    expect(from3.arrangement).toBe('3');
  });

  it('모바일 가로(M-L)는 2열 풀블리드, 모바일 세로(M-P)는 3×2 6타워, 태블릿 세로(T-P)는 6열 풀폭이다', () => {
    const ml = computeBattleFit(844, 390, 'base');
    expect(ml.short).toBe(true);
    expect(ml.mobileLandscape).toBe(true);
    expect(ml.quizCols).toBe(2);

    const mp = computeBattleFit(390, 844, 'base');
    expect(mp.mobilePortrait).toBe(true);
    expect(mp.towerGridCols).toBe(3);

    const tp = computeBattleFit(820, 1180, 'base');
    expect(tp.tabletPortrait).toBe(true);
    expect(tp.fitW).toBeGreaterThan(750);
    expect(tp.towerGridCols).toBe(6);
  });

  it('글자 확대(base → large → xlarge) 시 문제판 예산이 늘어나며 모든 뷰포트에서 세로 넘침은 0이다', () => {
    for (const [W, H] of [[1440, 900], [1366, 650], [390, 844], [820, 1180]] as const) {
      const b = computeBattleFit(W, H, 'base');
      const l = computeBattleFit(W, H, 'large');
      const x = computeBattleFit(W, H, 'xlarge');
      if (W === 1440 || W === 820) {
        expect(b.qH, `${W}x${H} base < large`).toBeLessThan(l.qH);
        expect(l.qH, `${W}x${H} large < xlarge`).toBeLessThan(x.qH);
      } else {
        expect(b.qH, `${W}x${H} large >= base`).toBeLessThanOrEqual(l.qH);
      }
      for (const f of [b, l, x]) {
        expect(f.fitH).toBeGreaterThan(100);
        expect(f.outerH).toBeLessThanOrEqual(H);
      }
    }
  });

  it('iOS Dynamic Island · Android 노치 · 태블릿 Safe-Area를 차감해도 전 기기 넘침 0px이다', () => {
    const cases = [
      { name: 'iPhone 15 Pro 가로(주소창+우측툴바)', W: 740, H: 326, ins: { top: 0, right: 6, bottom: 21, left: 59 }, exp: 'M-L' as BattleArrangement },
      { name: 'iPhone 15 Pro 가로(풀화면)', W: 852, H: 393, ins: { top: 0, right: 59, bottom: 21, left: 59 }, exp: 'M-L' as BattleArrangement },
      { name: 'iPhone 15 Pro 세로', W: 393, H: 852, ins: { top: 59, right: 0, bottom: 34, left: 0 }, exp: 'M-P-compact' as BattleArrangement },
      { name: 'Galaxy S24 가로', W: 780, H: 315, ins: { top: 0, right: 0, bottom: 16, left: 32 }, exp: 'M-L' as BattleArrangement },
      { name: 'iPad Mini 가로(주소창)', W: 1024, H: 640, ins: { top: 0, right: 0, bottom: 20, left: 0 }, exp: '1A' as BattleArrangement },
      { name: '소형 태블릿 가로(820×520)', W: 820, H: 520, ins: { top: 0, right: 0, bottom: 16, left: 0 }, exp: 'M-L' as BattleArrangement },
    ];
    for (const c of cases) {
      const f = computeBattleFit(c.W, c.H, 'base', BATTLE_BOARD_ASPECT, undefined, c.ins);
      expect(f.arrangement, c.name).toBe(c.exp);
      expect(f.padLeft, `${c.name} padLeft`).toBeGreaterThanOrEqual(c.ins.left);
      expect(f.padRight, `${c.name} padRight`).toBeGreaterThanOrEqual(c.ins.right);
      expect(f.padBottom, `${c.name} padBottom`).toBeGreaterThanOrEqual(c.ins.bottom);
      expect(f.padLeft + f.outerW + f.padRight, `${c.name} totalW <= W`).toBeLessThanOrEqual(c.W);
      expect(f.padTop + f.outerH + f.padBottom, `${c.name} totalH <= H`).toBeLessThanOrEqual(c.H);
    }
  });

  it('갤럭시 폴드7 펼침 같은 정사각 창은 문제판을 넉넉히 주고, 좁은 데스크톱 문제판은 2열 보기 높이를 확보한다', () => {
    // 폴드7 펼침 약 984×1092 CSS px(브라우저 막대를 빼면 900~960). 예전에는 '2'로 떨어져 문제판이 162px·보기가 잘렸다.
    for (const [W, H] of [[984, 1092], [984, 960], [984, 930], [984, 900], [884, 980], [875, 860]] as const) {
      const f = computeBattleFit(W, H);
      expect(f.arrangement, `${W}x${H}`).toBe('T-P');
      expect(f.qH, `${W}x${H} qH`).toBeGreaterThanOrEqual(220);
      expect(f.quizVariant).toBe('wide');
      expect(f.padTop + f.outerH + f.padBottom, `${W}x${H} totalH`).toBeLessThanOrEqual(H);
    }
    // 폴드 가로(1092×850)는 데스크톱 이음매 배치 그대로, 문제판은 seam 최대 236px.
    const foldWide = computeBattleFit(1092, 850);
    expect(foldWide.arrangement).toBe('2');
    expect(foldWide.quizVariant).toBe('seam');
    expect(foldWide.qH).toBeGreaterThanOrEqual(236);
    // 문제판 폭이 600px 밑인 작은 창은 narrow(머리줄 위) + 보기 2줄이 들어갈 높이.
    for (const [W, H] of [[600, 600], [740, 700], [760, 620], [800, 600]] as const) {
      const f = computeBattleFit(W, H);
      expect(f.arrangement, `${W}x${H}`).toBe('2');
      expect(f.quizVariant, `${W}x${H}`).toBe('narrow');
      expect(f.qH, `${W}x${H} qH`).toBeGreaterThanOrEqual(236);
      expect(f.padTop + f.outerH + f.padBottom, `${W}x${H} totalH`).toBeLessThanOrEqual(H);
    }
    // 320×568 초소형 폰도 문제판 216px(지문 3줄 + 보기 2×2)을 지킨다.
    const tiny = computeBattleFit(320, 568);
    expect(tiny.arrangement).toBe('M-P-compact');
    expect(tiny.qH).toBeGreaterThanOrEqual(216);
    expect(tiny.padTop + tiny.outerH + tiny.padBottom).toBeLessThanOrEqual(568);
  });

  it('전체 화면이 아닌 넓은 창은 표준 배치를 지키고, ③ 스플릿 문제판은 타워 타일 자리를 남기며, 휴대폰 독은 남는 높이로 커진다', () => {
    // 1920×910(브라우저 막대로 세로만 준 창)이 ③으로 넘어가 문제판이 열 전체(702px)를 차지하고 타워가 아이콘만 남던 문제(2026-12-16).
    for (const [W, H] of [[1920, 910], [1920, 1080], [1680, 920], [1600, 760], [1440, 780], [1280, 720]] as const) {
      expect(computeBattleFit(W, H).arrangement, `${W}x${H}`).toBe('1A');
    }
    // 낮은 크롬북 창은 ③을 쓰되, 문제판은 상한(380px) 안에서 명판·타워 타일(190px)·간격 뒤 남는 높이만 쓴다.
    for (const [W, H] of [[1536, 730], [1366, 715], [1366, 650], [1366, 600], [1280, 600]] as const) {
      const f = computeBattleFit(W, H);
      expect(f.arrangement, `${W}x${H}`).toBe('3');
      expect(f.armoryH, `${W}x${H} armoryH`).toBe(190);
      expect(f.qH, `${W}x${H} qH`).toBeGreaterThanOrEqual(236);
      expect(f.qH, `${W}x${H} qH`).toBeLessThanOrEqual(380);
      expect(f.qH + 102 + f.armoryH + 24, `${W}x${H} 열 합계`).toBeLessThanOrEqual(f.fitH + 2 * f.framePx);
    }
    // 가로 휴대폰: 전장이 폭에 막혀 남는 세로를 독이 받는다. 667×375는 96px 이상(3열 2줄 독).
    const se = computeBattleFit(667, 375);
    expect(se.arrangement).toBe('M-L');
    expect(se.armoryH).toBeGreaterThanOrEqual(ML_DOCK_TWO_ROWS_PX);
    for (const [W, H] of [[667, 375], [740, 360], [844, 390], [932, 430]] as const) {
      const f = computeBattleFit(W, H);
      expect(f.arrangement, `${W}x${H}`).toBe('M-L');
      expect(f.padTop + (f.fitH + 2 * f.framePx) + f.gap + f.armoryH + f.padBottom, `${W}x${H} 왼쪽 열`).toBeLessThanOrEqual(H);
    }
    // 세로 압축형: 문제판이 252px을 넘는 몫(최대 20px)을 독에 준다.
    const mpc = computeBattleFit(360, 740);
    expect(mpc.arrangement).toBe('M-P-compact');
    expect(mpc.armoryH).toBe(80);
    expect(mpc.qH).toBeGreaterThanOrEqual(252);
    expect(computeBattleFit(320, 568).armoryH).toBe(60);
  });
});
