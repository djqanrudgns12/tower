import { useSyncExternalStore } from 'react';
import { DEFAULTS } from '../content';
import { r6Overview } from '../game/r6/mapProjection';
import { minRailWidth, type FontScaleKey } from './useLayout';

export interface BattleFit {
  readonly fitW: number;
  readonly fitH: number;
  readonly railW: number;
  readonly hudH: number;
  readonly qH: number;
  readonly pad: number;
  readonly gap: number;
  readonly short: boolean;
  readonly compactRail: boolean;
}

const L = DEFAULTS.layout;
const RAIL = L.modes.R.rail;

export const BATTLE_HUD_HEIGHT_PX = 54;
export const BATTLE_QUESTION_HEIGHT_PX: Readonly<Record<FontScaleKey, number>> = {
  base: 188,
  large: 202,
  xlarge: 216,
};
export const BATTLE_QUESTION_SHORT_HEIGHT_PX = 164;
export const BATTLE_BOARD_ASPECT = r6Overview.width / r6Overview.height;

/**
 * R6 fitBattle 전용 순수 치수 계산기.
 * DOM ResizeObserver 측정을 배제해(양의 되먹임 고리 0) 뷰포트 크기와 글자 단계만으로
 * HUD·전장·문제판·우측 레일의 0px 칼정렬 치수를 결정한다.
 */
export function computeBattleFit(
  W: number,
  H: number,
  font: FontScaleKey = 'base',
  aspect: number = BATTLE_BOARD_ASPECT,
): BattleFit {
  const short = H < L.portraitHintBelowHeightPx && W > H;
  const phone = W < L.outerPaddingPx.phoneBelowWidthPx;
  const pad = short ? L.outerPaddingPx.phone : phone ? L.outerPaddingPx.phone : L.outerPaddingPx.default;
  const innerW = Math.max(200, Math.min(W, L.frameMaxPx) - 2 * pad);
  const minRail = short ? 180 : minRailWidth(W);
  const maxRail = short ? 224 : RAIL.maxPx;
  const gap = short ? L.modes.R.verticalGapPx : L.modes.R.railGapPx;
  const vGaps = short ? 8 : 2 * L.modes.R.verticalGapPx;
  const qH = short ? BATTLE_QUESTION_SHORT_HEIGHT_PX : BATTLE_QUESTION_HEIGHT_PX[font];
  const hudH = short ? 46 : BATTLE_HUD_HEIGHT_PX;
  const maxMapW = Math.max(1, innerW - minRail - gap);
  const availH = Math.max(1, H - 2 * pad - hudH - qH - vGaps);
  const fitH = Math.max(1, Math.min(availH, Math.floor(maxMapW / aspect)));
  const fitW = Math.min(maxMapW, Math.ceil(fitH * aspect));
  const railW = Math.max(minRail, Math.min(maxRail, innerW - fitW - gap));
  const compactRail = short || fitH <= RAIL.compactMapHeightMaxPx;
  return { fitW, fitH, railW, hudH, qH, pad, gap, short, compactRail };
}

let cached: BattleFit | null = null;
let cachedKey = '';

function snapshot(): BattleFit {
  const vv = window.visualViewport;
  const W = Math.round(vv?.width ?? window.innerWidth);
  const H = Math.round(vv?.height ?? window.innerHeight);
  const raw = document.documentElement.dataset.font;
  const font: FontScaleKey = raw === 'large' || raw === 'xlarge' ? raw : 'base';
  const key = `${W}x${H}:${font}`;
  if (key !== cachedKey || !cached) {
    cachedKey = key;
    cached = computeBattleFit(W, H, font);
  }
  return cached;
}

function subscribe(cb: () => void) {
  window.addEventListener('resize', cb);
  window.visualViewport?.addEventListener('resize', cb);
  const fontWatch = new MutationObserver(cb);
  fontWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-font'] });
  return () => {
    window.removeEventListener('resize', cb);
    window.visualViewport?.removeEventListener('resize', cb);
    fontWatch.disconnect();
  };
}

export const useBattleFit = () => useSyncExternalStore(subscribe, snapshot);
