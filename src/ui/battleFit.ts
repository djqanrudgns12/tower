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
  /**
   * 문제판 형태. seam: 데스크톱 하단(보기 2×2 + 오른쪽 보상 열), wide: 태블릿 세로 전폭,
   * narrow: 머리줄을 위에 올린 좁은 문제판(휴대폰·크롬북 스플릿·좁은 데스크톱 하단).
   */
  readonly quizVariant: QuizVariant;
  readonly cell: number;
  readonly outerW: number;
  readonly outerH: number;
}

export type QuizVariant = 'seam' | 'wide' | 'narrow';

const L = DEFAULTS.layout;

/**
 * 데스크톱 하단 문제판이 이 폭보다 좁으면 보상 열을 옆에 두지 않고 머리줄을 위로 올린다.
 * 옆 열(최소 192px)이 보기 칸을 1열로 무너뜨려 3·4번 보기가 잘리던 정사각 창·폴드 펼침 화면의 원인이었다(2026-12-16).
 */
export const DESK_QUIZ_NARROW_BELOW_PX = 600;
/** 좁은 하단 문제판(머리줄 44 + 지문 3줄 + 보기 2×2)의 최소 높이. */
export const DESK_QUIZ_NARROW_MIN_PX = 236;
/** 문제판 폭이 600~840px이면 지문 2줄 + 보기 2×2가 스크롤 없이 들어가도록 확보하는 최소 높이. */
const DESK_QUIZ_MID_MIN_PX = 180;
const DESK_QUIZ_WIDE_FROM_PX = 840;
/** 전장이 폭에 막혀 세로가 남을 때 문제판이 넓어질 수 있는 상한(넘는 몫은 위아래 가운데 정렬 여백). */
const DESK_QUIZ_CAP_PX = 236;
const DESK_QUIZ_NARROW_CAP_PX = 320;
/**
 * ③ 스플릿은 표준 배치(①-A·②)의 전장이 이 높이보다 낮을 때만 쓴다(이전이 ③이면 +20px까지 유지).
 * 1920×910처럼 브라우저 막대로 세로만 조금 준 넓은 창이 ③으로 넘어가 문제판이 열 전체를 차지하고
 * 타워 칸이 아이콘만 남던 문제(2026-12-16)를 막는다. 전체 화면과 같은 배치를 지킨다.
 */
const SPLIT_STD_MAP_MAX_PX = 540;
/** ③ 우측 열 타워 2열 타일 예산: 머리줄 + 타일 3줄(타워 5~6종, 44px × 3) ≈ 188. 3~4종(2줄)이면 남는 50px에 한 줄 예고가 들어간다. */
const SPLIT_TOWERS_H_PX = 190;
/** ③ 문제판 상한: 1열 보기 4줄이 한 줄 60px 안팎까지만 커진다(그 이상은 보기만 부풀려 타워를 밀어낸다). 모자라면 2×2 최소. */
const SPLIT_QUIZ_MAX_PX = 380;
const SPLIT_QUIZ_MIN_PX = 236;
/**
 * ③ 스플릿 우측 열 최소 높이. 이보다 낮은 창은 표준 배치가 전장을 절반(약 450×280)으로 줄이므로 ③을 지킨다.
 * 타워가 5~6종(타일 3줄)이면 문제판(--q-h)이 CSS에서 180px까지 줄어 열에 맞춘다(GameScreen.module.css .v9SplitQuiz).
 */
const SPLIT_MIN_COLUMN_H_PX = 500;
/** 남는 세로가 이보다 작으면 문제판을 늘리지 않는다(글자 확대 단계별 예산 차이를 지킨다). */
const DESK_SPARE_MIN_PX = 32;
/** 정사각에 가까운 창(가로/세로 비율 0.8~1.25): 세로 쌓기·데스크톱 두 배치를 모두 재고 전장이 큰 쪽을 고른다. */
const NEAR_SQUARE_MIN_RATIO = 0.8;
const NEAR_SQUARE_MAX_RATIO = 1.25;
const NEAR_SQUARE_MIN_W = 560;
/** 기본 방향의 배치보다 전장 넓이가 이만큼 커야 다른 배치로 바꾼다(경계에서 깜빡임 방지). */
const NEAR_SQUARE_SWITCH_GAIN = 1.1;
/** 태블릿 세로: 6열 카드 대신 타워 독을 쓸 때 전장 넓이가 이만큼 커야 압축 배치로 간다. */
const TABLET_COMPACT_GAIN = 1.25;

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

interface FitInput {
  readonly W: number;
  readonly H: number;
  readonly fontExtra: number;
  readonly aspect: number;
  readonly insets: SafeAreaInsets;
}

/** M-L 타워 독이 남는 세로를 받아 커질 수 있는 상한(2줄 독: 44px 두 줄 + 간격 + 여유). */
const ML_DOCK_MAX_PX = 104;
/** M-L 독이 이 높이 이상이면 3열 2줄로 나눈다. */
export const ML_DOCK_TWO_ROWS_PX = 96;

/** 모바일 가로 & 초저높이 소형 태블릿 가로 (M-L): 왼쪽 전장+타워 독, 오른쪽 명판+문제판. */
function mobileLandscapeFit({ W, H, aspect, insets }: FitInput): BattleFit {
  const pad = 6;
  const padTop = Math.max(6, Math.round(insets.top));
  const padRight = Math.max(pad, Math.round(insets.right));
  const padBottom = Math.max(6, Math.round(insets.bottom));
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
  // 전장이 폭에 막혀 남는 세로(667×375에서 83px)는 비워 두지 않고 타워 독에 준다. 독이 높으면 아이콘이 커지고,
  // 96px 이상이면 3열 2줄로 나눠 타워 6종이 웨이브 예고 칸에 가려지지 않는다(GameScreen.module.css .v9MlDock).
  const dockH = clamp(innerH - (canvas.h + 2 * framePx) - gap, armoryH, ML_DOCK_MAX_PX);
  return {
    arrangement: 'M-L',
    fitW: canvas.w,
    fitH: canvas.h,
    framePx,
    railW: colW,
    colW,
    hudH: 0,
    qH,
    armoryH: dockH,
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
    quizVariant: 'narrow',
    cell: canvas.w / 15,
    outerW: canvas.w + 2 * framePx + gap + colW,
    outerH: innerH,
  };
}

/**
 * 태블릿 세로 (T-P): 명판 / 전장 / 예보 띠 / 타워 칸 / 문제판 세로 쌓기.
 * 6열 타워 카드(156px)와 예보 띠(54px)가 전장 높이를 깎는 정사각에 가까운 화면(폴드 펼침·낮은 창)에서는
 * 타워 독(64px)·얇은 예보 띠(34px) 압축형으로 바꿔 전장을 키우고 세로 넘침을 0으로 만든다.
 */
function tabletPortraitFit({ W, H, fontExtra, aspect, insets }: FitInput): BattleFit {
  const pad = 12;
  const padTop = Math.max(pad, Math.round(insets.top));
  const padRight = Math.max(pad, Math.round(insets.right));
  const padBottom = Math.max(pad, Math.round(insets.bottom));
  const padLeft = Math.max(pad, Math.round(insets.left));
  const gap = 10;
  const framePx = 4;
  const effW = Math.min(W, 1080);
  const innerW = Math.max(300, effW - padLeft - padRight);
  const innerH = Math.max(300, H - padTop - padBottom);
  const fullW = innerW - 2 * framePx;
  const hudH = 60;

  const stdWaveH = 54;
  const stdArmoryH = 156;
  const stdFixed = hudH + stdWaveH + stdArmoryH + 4 * gap + 2 * framePx;
  let stdQ = Math.min(286 + fontExtra, Math.max(220, Math.round(innerH * 0.23) + fontExtra));
  const stdCanvas = fitByAspect(fullW, Math.max(180, innerH - stdFixed - stdQ), aspect);
  const stdSpare = innerH - stdFixed - stdCanvas.h - stdQ;

  const cWaveH = 34;
  const cArmoryH = 64;
  const cFixed = hudH + cWaveH + cArmoryH + 4 * gap + 2 * framePx;
  const cMinQ = 220 + fontExtra;
  const cCanvas = fitByAspect(fullW, Math.max(120, innerH - cFixed - cMinQ), aspect);
  const compact = stdSpare < 0 || cCanvas.w * cCanvas.h > stdCanvas.w * stdCanvas.h * TABLET_COMPACT_GAIN;

  let canvas = stdCanvas;
  let qH = stdQ;
  if (compact) {
    canvas = cCanvas;
    const spare = innerH - cFixed - cCanvas.h - cMinQ;
    qH = cMinQ + clamp(spare, 0, 80);
  } else if (stdSpare > 0) {
    stdQ = Math.min(312 + fontExtra, stdQ + Math.min(30, stdSpare));
    qH = stdQ;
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
    armoryH: compact ? cArmoryH : stdArmoryH,
    waveStripH: compact ? cWaveH : stdWaveH,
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
    towerGridCols: compact ? 0 : 6,
    quizVariant: 'wide',
    cell: canvas.w / 15,
    outerW: innerW,
    outerH: innerH,
  };
}

/** 모바일 세로 (M-P / M-P-compact): iPhone SE(375×667)·소형 Android(360×640)·폴드 겉화면까지 세로 넘침 0px. */
function mobilePortraitFit({ W, H, fontExtra, aspect, insets }: FitInput): BattleFit {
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
      quizVariant: 'narrow',
      cell: fullW / 15,
      outerW: innerW,
      outerH: innerH,
    };
  }

  const cHudH = 104;
  const cWaveH = 34;
  const cArmoryH = 60;
  const cMinQ = 216 + fontExtra;
  const maxMapH = innerH - cHudH - cWaveH - cArmoryH - cMinQ - 4 * gap - 2 * framePx;
  // 320x568 같은 초소형 폰: 전장을 104px까지 줄여서라도 문제판 최소 높이(지문 3줄 + 보기 2×2)를 지킨다.
  const canvas = fitByAspect(fullW, Math.max(104, maxMapH), aspect);
  // 문제판이 보기 2×2에 넉넉한 높이(252px)를 넘으면 그 몫(최대 20px)을 타워 독에 줘서 아이콘을 키운다(360×740: 독 80px).
  const room = innerH - cHudH - (canvas.h + 2 * framePx) - cWaveH - 4 * gap;
  const armoryH = cArmoryH + clamp(room - cArmoryH - (252 + fontExtra), 0, 20);
  const qH = Math.min(290 + fontExtra, Math.max(204, room - armoryH));
  return {
    arrangement: 'M-P-compact',
    fitW: canvas.w,
    fitH: canvas.h,
    framePx,
    railW: innerW,
    colW: innerW,
    hudH: cHudH,
    qH,
    armoryH,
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
    quizVariant: 'narrow',
    cell: canvas.w / 15,
    outerW: innerW,
    outerH: innerH,
  };
}

/**
 * 데스크톱 · 크롬북 · 태블릿 가로: ①-A/② [전장 | 필러] / [문제판 | 필러], ③ [전장 | 스플릿 우측열].
 * 문제판 높이는 문제판 폭에 따라 최소치를 먼저 잡고(좁을수록 높게), 전장이 폭에 막혀 세로가 남으면 남는 몫을 문제판에 준다.
 */
function desktopFit({ W, H, fontExtra, aspect, insets }: FitInput, prevArrangement: BattleArrangement | undefined): BattleFit {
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

  // 후보 A: ①-A (표준 우측 필러 + 하단 전폭 단어책) / ② (좁은 데스크톱·태블릿 가로·정사각 창)
  const minPillarW = innerW >= 1160 ? 312 : innerW >= 960 ? 262 : 216;
  const maxPillarW = innerW >= 1460 ? Math.min(460, Math.round(innerW * 0.25)) : innerW >= 1240 ? 376 : 336;
  const canvasFor = (q: number) => fitByAspect(innerW - gap - minPillarW - 2 * framePx, innerH - vGap - q - 2 * framePx, aspect);
  let qHStd = clamp(Math.round(innerH * 0.168), 162, 172) + fontExtra;
  let stdCanvas = canvasFor(qHStd);
  // 문제판 형태는 첫 계산의 폭으로 한 번만 정한다(최소 높이를 올려 전장이 줄면 다시 좁아지는 연쇄를 막는다).
  const firstQuizW = stdCanvas.w + 2 * framePx;
  const quizNarrow = firstQuizW < DESK_QUIZ_NARROW_BELOW_PX;
  const qNeed = quizNarrow ? DESK_QUIZ_NARROW_MIN_PX + fontExtra : firstQuizW < DESK_QUIZ_WIDE_FROM_PX ? DESK_QUIZ_MID_MIN_PX + fontExtra : 0;
  if (qNeed > qHStd) {
    qHStd = qNeed;
    stdCanvas = canvasFor(qHStd);
  }
  const spareH = innerH - (stdCanvas.h + 2 * framePx + vGap + qHStd);
  const qCap = (quizNarrow ? DESK_QUIZ_NARROW_CAP_PX : DESK_QUIZ_CAP_PX) + fontExtra;
  if (spareH >= DESK_SPARE_MIN_PX && qHStd < qCap) qHStd += Math.min(spareH, qCap - qHStd);
  const colWStd = clamp(innerW - (stdCanvas.w + 2 * framePx) - gap, minPillarW, maxPillarW);
  const stdArea = stdCanvas.w * stdCanvas.h;

  // 후보 B: ③ (크롬북 · 낮은 와이드 2열 스플릿)
  if (W >= 960 && W > H && stdCanvas.h < SPLIT_STD_MAP_MAX_PX + (prevArrangement === '3' ? 20 : 0)) {
    const colWSplit = clamp(Math.round(innerW * 0.285), 348, 404);
    const splitCanvas = fitByAspect(innerW - gap - colWSplit - 2 * framePx, innerH - 2 * framePx, aspect);
    const splitArea = splitCanvas.w * splitCanvas.h;
    const threshold = prevArrangement === '3' ? 1.15 : 1.25;
    // 우측 열(명판 + 타워 타일 3줄 + 문제판 2×2 최소)이 다 들어갈 만큼 전장이 높을 때만 스플릿을 쓴다.
    if (splitCanvas.h + 2 * framePx >= SPLIT_MIN_COLUMN_H_PX && splitArea >= stdArea * threshold) {
      const finalColW = clamp(innerW - (splitCanvas.w + 2 * framePx) - gap, colWSplit, 430);
      const armoryH = SPLIT_TOWERS_H_PX;
      const hudColH = 102;
      const colH = splitCanvas.h + 2 * framePx;
      const qHSplit = clamp(colH - hudColH - armoryH - 3 * 8, SPLIT_QUIZ_MIN_PX + fontExtra, SPLIT_QUIZ_MAX_PX + fontExtra);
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
        quizVariant: 'narrow',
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
    quizVariant: quizNarrow ? 'narrow' : 'seam',
    cell: stdCanvas.w / 15,
    outerW: stdCanvas.w + 2 * framePx + gap + colWStd,
    outerH: stdCanvas.h + 2 * framePx + vGap + qHStd,
  };
}

function stackedFit(input: FitInput): BattleFit {
  return input.W >= 680 ? tabletPortraitFit(input) : mobilePortraitFit(input);
}

/**
 * R6 V9.3 5모드 유니버설 레이아웃 순수 치수 계산기 (iOS/Android Safe-Area 완벽 반영).
 * DOM ResizeObserver 측정을 배제해(양의 되먹임 고리 0) 뷰포트 크기·Safe-Area·글자 크기·이전 배치(히스테리시스)만으로
 * ①-A(데스크톱 필러), ②(좁은 데스크톱/태블릿 가로), ③(크롬북 2열 스플릿), M-L(모바일 가로), M-P/M-P-compact(모바일 세로), T-P(태블릿 세로)를 결정한다.
 * 가로/세로 비율이 0.8~1.25인 정사각에 가까운 창(갤럭시 폴드 펼침·정사각 창)은 세로 쌓기와 데스크톱 배치를 모두 재고
 * 전장이 10% 이상 큰 쪽을 고른다. 어느 배치든 문제판·보기 4개가 화면 안에 다 들어간다.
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
  const input: FitInput = { W, H, fontExtra: BATTLE_FONT_EXTRA_PX[font], aspect, insets };

  const mPadTop = Math.max(6, Math.round(insets.top));
  const mPadBottom = Math.max(6, Math.round(insets.bottom));
  if (W > H && (H < 520 || (H - mPadTop - mPadBottom < 510 && W < 1000))) return mobileLandscapeFit(input);

  const ratio = W / H;
  const nearSquare = W >= NEAR_SQUARE_MIN_W && ratio >= NEAR_SQUARE_MIN_RATIO && ratio <= NEAR_SQUARE_MAX_RATIO;
  if (!nearSquare) return H >= W ? stackedFit(input) : desktopFit(input, prevArrangement);

  const stacked = stackedFit(input);
  const desk = desktopFit(input, prevArrangement);
  const [preferred, other] = H >= W ? [stacked, desk] : [desk, stacked];
  const gain = prevArrangement !== undefined && prevArrangement === other.arrangement ? 1 : NEAR_SQUARE_SWITCH_GAIN;
  return other.fitW * other.fitH > preferred.fitW * preferred.fitH * gain ? other : preferred;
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
