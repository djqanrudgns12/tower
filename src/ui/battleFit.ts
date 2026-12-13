import { useSyncExternalStore } from 'react';
import { DEFAULTS } from '../content';
import { r6Overview } from '../game/r6/mapProjection';
import { type FontScaleKey } from './useLayout';

export type BattleArrangement = '1A' | '2' | '3' | 'M-L' | 'M-P' | 'M-P-compact' | 'T-P';

export interface SafeAreaInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export const ZERO_INSETS: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export interface BattleFit {
  readonly arrangement: BattleArrangement;
  readonly fitW: number;
  readonly fitH: number;
  readonly framePx: number;
  readonly railW: number;
  readonly colW: number;
  readonly hudH: number;
  readonly qH: number;
  readonly armoryH: number;
  readonly waveStripH: number;
  readonly pad: number;
  readonly padTop: number;
  readonly padRight: number;
  readonly padBottom: number;
  readonly padLeft: number;
  readonly gap: number;
  readonly short: boolean;
  readonly compactRail: boolean;
  readonly desktopSplit: boolean;
  readonly mobileLandscape: boolean;
  readonly tabletPortrait: boolean;
  readonly mobilePortrait: boolean;
  readonly mode: 'R' | 'S';
  readonly quizCols: 1 | 2;
  readonly towerGridCols: 2 | 3 | 6 | 0;
  readonly cell: number;
  readonly outerW: number;
  readonly outerH: number;
}

const L = DEFAULTS.layout;

/** V9.3 R6 전투 화면 전용 최대 프레임 폭 (product.defaults v0.5는 변경하지 않음). */
export const BATTLE_FRAME_MAX_PX = 2560;
export const BATTLE_HUD_HEIGHT_PX = 0;
export const BATTLE_QUESTION_HEIGHT_PX: Readonly<Record<FontScaleKey, number>> = {
  base: 176,
  large: 188,
  xlarge: 200,
};
export const BATTLE_FONT_EXTRA_PX: Readonly<Record<FontScaleKey, number>> = {
  base: 0,
  large: 12,
  xlarge: 24,
};
export const BATTLE_QUESTION_SHORT_HEIGHT_PX = 160;
export const BATTLE_BOARD_ASPECT = r6Overview.width / r6Overview.height;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function fitByAspect(maxW: number, maxH: number, aspect: number): { w: number; h: number } {
  const safeW = Math.max(120, Math.floor(maxW));
  const safeH = Math.max(80, Math.floor(maxH));
  if (safeW / aspect <= safeH) {
    const w = safeW;
    const h = Math.max(1, Math.min(safeH, Math.round(w / aspect)));
    return { w, h };
  }
  const h = safeH;
  const w = Math.max(1, Math.min(safeW, Math.round(h * aspect)));
  return { w, h };
}

function ensureSafeAreaProbe(): HTMLDivElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  let probe = document.querySelector<HTMLDivElement>('[data-safe-area-probe]');
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('data-safe-area-probe', 'true');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = [
      'position:fixed',
      'inset:0',
      'pointer-events:none',
      'visibility:hidden',
      'z-index:-1',
      'padding:env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px)',
    ].join(';');
    document.body.appendChild(probe);
  }
  return probe;
}

const clampInset = (v: number) => (Number.isFinite(v) ? clamp(Math.round(v), 0, 140) : 0);

/** 브라우저가 보고한 env(safe-area-inset-*) 실측 (Dynamic Island/노치/홈바 차감). */
export function readSafeAreaInsets(): SafeAreaInsets {
  if (typeof document === 'undefined') return ZERO_INSETS;
  const override = document.documentElement.dataset.testSafeArea;
  if (override) {
    const parts = override.split(',').map(s => clampInset(Number.parseFloat(s.trim())));
    if (parts.length === 4) {
      return { top: parts[0]!, right: parts[1]!, bottom: parts[2]!, left: parts[3]! };
    }
  }
  const probe = ensureSafeAreaProbe();
  if (!probe) return ZERO_INSETS;
  const st = getComputedStyle(probe);
  return {
    top: clampInset(Number.parseFloat(st.paddingTop)),
    right: clampInset(Number.parseFloat(st.paddingRight)),
    bottom: clampInset(Number.parseFloat(st.paddingBottom)),
    left: clampInset(Number.parseFloat(st.paddingLeft)),
  };
}

/**
 * R6 V9.3 5모드 유니버설 레이아웃 순수 치수 계산기 (iOS/Android Safe-Area 완벽 반영).
 * DOM ResizeObserver 측정을 배제해(양의 되먹임 고리 0) 뷰포트 크기·Safe-Area·글자 크기·이전 배치(히스테리시스)만으로
 * ①-A(데스크톱 필러), ②(좁은 데스크톱/태블릿 가로), ③(크롬북 2열 스플릿), M-L(모바일 가로), M-P/M-P-compact(모바일 세로), T-P(태블릿 세로)를 결정한다.
 */
export function computeBattleFit(
  W: number,
  H: number,
  font: FontScaleKey = 'base',
  aspectOrPrev: number | BattleArrangement = BATTLE_BOARD_ASPECT,
  prevArg?: BattleArrangement,
  insets: SafeAreaInsets = ZERO_INSETS,
): BattleFit {
  const aspect = typeof aspectOrPrev === 'number' ? aspectOrPrev : BATTLE_BOARD_ASPECT;
  const prevArrangement = typeof aspectOrPrev === 'string' ? aspectOrPrev : prevArg;
  const fontExtra = BATTLE_FONT_EXTRA_PX[font];

  const mPadTop = Math.max(6, Math.round(insets.top));
  const mPadBottom = Math.max(6, Math.round(insets.bottom));

  // 1. 모바일 가로 & 초저높이 소형 태블릿 가로 (M-L)
  if (W > H && (H < 520 || (H - mPadTop - mPadBottom < 510 && W < 1000))) {
    const pad = 6;
    const padTop = mPadTop;
    const padRight = Math.max(pad, Math.round(insets.right));
    const padBottom = mPadBottom;
    const padLeft = Math.max(pad, Math.round(insets.left));
    const gap = 8;
    const framePx = 3;
    const innerW = Math.max(240, W - padLeft - padRight);
    const innerH = Math.max(200, H - padTop - padBottom);
    const armoryH = innerH < 330 ? 44 : 50;
    const baseColW = clamp(Math.round(innerW * 0.45), Math.min(276, Math.round(innerW * 0.48)), 376);
    const canvas = fitByAspect(innerW - gap - baseColW - 2 * framePx, innerH - gap - armoryH - 2 * framePx, aspect);
    const colW = clamp(innerW - (canvas.w + 2 * framePx) - gap, baseColW, 404);
    const hudColH = 56;
    const qH = Math.max(150, innerH - hudColH - 6);
    return {
      arrangement: 'M-L',
      fitW: canvas.w,
      fitH: canvas.h,
      framePx,
      railW: colW,
      colW,
      hudH: 0,
      qH,
      armoryH,
      waveStripH: 0,
      pad,
      padTop,
      padRight,
      padBottom,
      padLeft,
      gap,
      short: true,
      compactRail: true,
      desktopSplit: false,
      mobileLandscape: true,
      tabletPortrait: false,
      mobilePortrait: false,
      mode: 'R',
      quizCols: 2,
      towerGridCols: 0,
      cell: canvas.w / 15,
      outerW: canvas.w + 2 * framePx + gap + colW,
      outerH: innerH,
    };
  }

  // 2. 태블릿 세로 (T-P): W >= 680 && H >= W
  if (W >= 680 && H >= W) {
    const pad = 12;
    const padTop = Math.max(pad, Math.round(insets.top));
    const padRight = Math.max(pad, Math.round(insets.right));
    const padBottom = Math.max(pad, Math.round(insets.bottom));
    const padLeft = Math.max(pad, Math.round(insets.left));
    const gap = 10;
    const framePx = 4;
    const effW = Math.min(W, 1080);
    const innerW = Math.max(300, effW - padLeft - padRight);
    const innerH = Math.max(460, H - padTop - padBottom);
    const hudH = 60;
    const waveStripH = 54;
    const armoryH = 156;
    let qH = Math.min(286 + fontExtra, Math.max(220, Math.round(innerH * 0.23) + fontExtra));
    const fixedH = hudH + waveStripH + armoryH + 4 * gap + 2 * framePx;
    const canvas = fitByAspect(innerW - 2 * framePx, Math.max(180, innerH - fixedH - qH), aspect);
    const spareH = innerH - fixedH - canvas.h - qH;
    if (spareH > 0) {
      qH = Math.min(312 + fontExtra, qH + Math.min(30, spareH));
    }
    return {
      arrangement: 'T-P',
      fitW: canvas.w,
      fitH: canvas.h,
      framePx,
      railW: innerW,
      colW: innerW,
      hudH,
      qH,
      armoryH,
      waveStripH,
      pad,
      padTop,
      padRight,
      padBottom,
      padLeft,
      gap,
      short: false,
      compactRail: false,
      desktopSplit: false,
      mobileLandscape: false,
      tabletPortrait: true,
      mobilePortrait: false,
      mode: 'S',
      quizCols: 2,
      towerGridCols: 6,
      cell: canvas.w / 15,
      outerW: innerW,
      outerH: innerH,
    };
  }

  // 3. 모바일 세로 (M-P / M-P-compact): W < 680 && H >= W
  if (H >= W) {
    const pad = 8;
    const padTop = Math.max(pad, Math.round(insets.top));
    const padRight = Math.max(pad, Math.round(insets.right));
    const padBottom = Math.max(pad, Math.round(insets.bottom));
    const padLeft = Math.max(pad, Math.round(insets.left));
    const gap = 6;
    const framePx = 3;
    const innerW = Math.max(240, W - padLeft - padRight);
    const innerH = Math.max(400, H - padTop - padBottom);
    const fullW = innerW - 2 * framePx;
    const fullH = Math.round(fullW / aspect);

    const mpHudH = 104;
    const mpWaveH = 42;
    const mpArmoryH = 152;
    const mpMinQ = 224 + fontExtra;
    const mpNeed = mpHudH + (fullH + 2 * framePx) + mpWaveH + mpArmoryH + mpMinQ + 4 * gap;

    if (mpNeed <= innerH) {
      const qH = Math.min(286 + fontExtra, innerH - (mpHudH + (fullH + 2 * framePx) + mpWaveH + mpArmoryH + 4 * gap));
      return {
        arrangement: 'M-P',
        fitW: fullW,
        fitH: fullH,
        framePx,
        railW: innerW,
        colW: innerW,
        hudH: mpHudH,
        qH,
        armoryH: mpArmoryH,
        waveStripH: mpWaveH,
        pad,
        padTop,
        padRight,
        padBottom,
        padLeft,
        gap,
        short: false,
        compactRail: false,
        desktopSplit: false,
        mobileLandscape: false,
        tabletPortrait: false,
        mobilePortrait: true,
        mode: 'S',
        quizCols: 2,
        towerGridCols: 3,
        cell: fullW / 15,
        outerW: innerW,
        outerH: innerH,
      };
    }

    // M-P-compact: iPhone SE (375×667), 소형 Android (360×740 / 360×640), Dynamic Island 브라우저바 등 세로 넘침 0px 보장
    const cHudH = 104;
    const cWaveH = 34;
    const cArmoryH = 60;
    const cMinQ = 216 + fontExtra;
    const maxMapH = innerH - cHudH - cWaveH - cArmoryH - cMinQ - 4 * gap - 2 * framePx;
    const canvas = fitByAspect(fullW, Math.max(120, maxMapH), aspect);
    const qH = Math.min(290 + fontExtra, Math.max(204, innerH - cHudH - (canvas.h + 2 * framePx) - cWaveH - cArmoryH - 4 * gap));
    return {
      arrangement: 'M-P-compact',
      fitW: canvas.w,
      fitH: canvas.h,
      framePx,
      railW: innerW,
      colW: innerW,
      hudH: cHudH,
      qH,
      armoryH: cArmoryH,
      waveStripH: cWaveH,
      pad,
      padTop,
      padRight,
      padBottom,
      padLeft,
      gap,
      short: false,
      compactRail: true,
      desktopSplit: false,
      mobileLandscape: false,
      tabletPortrait: false,
      mobilePortrait: true,
      mode: 'S',
      quizCols: 2,
      towerGridCols: 0,
      cell: canvas.w / 15,
      outerW: innerW,
      outerH: innerH,
    };
  }

  // 4. 데스크톱 · 크롬북 · 태블릿 가로 (W > H && H >= 520)
  const effW = Math.min(W, BATTLE_FRAME_MAX_PX);
  const pad = W >= 1100 ? 12 : 8;
  const padTop = Math.max(pad, Math.round(insets.top));
  const padRight = Math.max(pad, Math.round(insets.right));
  const padBottom = Math.max(pad, Math.round(insets.bottom));
  const padLeft = Math.max(pad, Math.round(insets.left));
  const gap = L.modes.R.railGapPx;
  const vGap = L.modes.R.verticalGapPx;
  const framePx = 4;
  const innerW = Math.max(200, effW - padLeft - padRight);
  const innerH = Math.max(200, H - padTop - padBottom);

  // 후보 A: ①-A (표준 우측 필러 + 하단 전폭 단어책) / ② (좁은 데스크톱·태블릿 가로)
  const qHStd = clamp(Math.round(innerH * 0.168), 162, 172) + fontExtra;
  const minPillarW = innerW >= 1160 ? 312 : innerW >= 960 ? 262 : 216;
  const maxPillarW = innerW >= 1460 ? Math.min(460, Math.round(innerW * 0.25)) : innerW >= 1240 ? 376 : 336;
  const stdCanvas = fitByAspect(innerW - gap - minPillarW - 2 * framePx, innerH - vGap - qHStd - 2 * framePx, aspect);
  const colWStd = clamp(innerW - (stdCanvas.w + 2 * framePx) - gap, minPillarW, maxPillarW);
  const stdArea = stdCanvas.w * stdCanvas.h;

  // 후보 B: ③ (크롬북 · 낮은 와이드 2열 스플릿)
  if (W >= 960) {
    const colWSplit = clamp(Math.round(innerW * 0.285), 348, 404);
    const splitCanvas = fitByAspect(innerW - gap - colWSplit - 2 * framePx, innerH - 2 * framePx, aspect);
    const splitArea = splitCanvas.w * splitCanvas.h;
    const threshold = prevArrangement === '3' ? 1.15 : 1.25;
    if (splitArea >= stdArea * threshold) {
      const finalColW = clamp(innerW - (splitCanvas.w + 2 * framePx) - gap, colWSplit, 430);
      const armoryH = 58;
      const hudColH = 102;
      const qHSplit = Math.max(240, innerH - hudColH - armoryH - 16);
      return {
        arrangement: '3',
        fitW: splitCanvas.w,
        fitH: splitCanvas.h,
        framePx,
        railW: finalColW,
        colW: finalColW,
        hudH: 0,
        qH: qHSplit,
        armoryH,
        waveStripH: 0,
        pad,
        padTop,
        padRight,
        padBottom,
        padLeft,
        gap,
        short: false,
        compactRail: true,
        desktopSplit: true,
        mobileLandscape: false,
        tabletPortrait: false,
        mobilePortrait: false,
        mode: 'R',
        quizCols: 1,
        towerGridCols: 0,
        cell: splitCanvas.w / 15,
        outerW: splitCanvas.w + 2 * framePx + gap + finalColW,
        outerH: innerH,
      };
    }
  }

  const arr: BattleArrangement = colWStd >= 266 ? '1A' : '2';
  return {
    arrangement: arr,
    fitW: stdCanvas.w,
    fitH: stdCanvas.h,
    framePx,
    railW: colWStd,
    colW: colWStd,
    hudH: 0,
    qH: qHStd,
    armoryH: 0,
    waveStripH: 0,
    pad,
    padTop,
    padRight,
    padBottom,
    padLeft,
    gap,
    short: false,
    compactRail: arr === '2' || stdCanvas.h <= L.modes.R.rail.compactMapHeightMaxPx,
    desktopSplit: false,
    mobileLandscape: false,
    tabletPortrait: false,
    mobilePortrait: false,
    mode: 'R',
    quizCols: 2,
    towerGridCols: 2,
    cell: stdCanvas.w / 15,
    outerW: stdCanvas.w + 2 * framePx + gap + colWStd,
    outerH: stdCanvas.h + 2 * framePx + vGap + qHStd,
  };
}

let cached: BattleFit | null = null;
let cachedKey = '';

function snapshot(): BattleFit {
  const vv = window.visualViewport;
  const useVv = Boolean(vv && Math.abs((vv.scale ?? 1) - 1) < 0.05);
  const W = Math.round((useVv ? vv?.width : undefined) ?? window.innerWidth);
  const H = Math.round((useVv ? vv?.height : undefined) ?? window.innerHeight);
  const raw = document.documentElement.dataset.font;
  const font: FontScaleKey = raw === 'large' || raw === 'xlarge' ? raw : 'base';
  const insets = readSafeAreaInsets();
  const key = `${W}x${H}:${font}:${insets.top},${insets.right},${insets.bottom},${insets.left}`;
  if (key !== cachedKey || !cached) {
    cachedKey = key;
    cached = computeBattleFit(W, H, font, cached?.arrangement, undefined, insets);
  }
  return cached;
}

function subscribe(cb: () => void) {
  let t1: number | undefined;
  let t2: number | undefined;
  const onRotate = () => {
    cb();
    window.clearTimeout(t1);
    window.clearTimeout(t2);
    t1 = window.setTimeout(cb, 120);
    t2 = window.setTimeout(cb, 320);
  };
  window.addEventListener('resize', cb);
  window.visualViewport?.addEventListener('resize', cb);
  window.addEventListener('orientationchange', onRotate);
  document.addEventListener('fullscreenchange', cb);
  document.addEventListener('webkitfullscreenchange', cb);
  const fontWatch = new MutationObserver(cb);
  fontWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-font', 'data-test-safe-area'] });
  return () => {
    window.clearTimeout(t1);
    window.clearTimeout(t2);
    window.removeEventListener('resize', cb);
    window.visualViewport?.removeEventListener('resize', cb);
    window.removeEventListener('orientationchange', onRotate);
    document.removeEventListener('fullscreenchange', cb);
    document.removeEventListener('webkitfullscreenchange', cb);
    fontWatch.disconnect();
  };
}

export const useBattleFit = () => useSyncExternalStore(subscribe, snapshot, () => computeBattleFit(1440, 900, 'base'));
