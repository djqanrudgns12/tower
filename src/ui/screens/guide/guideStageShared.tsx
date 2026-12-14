import { useState, type FocusEvent, type RefObject } from 'react';
import type { R6TowerId } from '../../../contracts/balanceV2';
import { evolutionAt } from '../../../domain/r6Towers';
import type { LineIconName } from '../../icons/LineIcon';
import css from '../GuideScreen.module.css';
import type { DioramaGrade } from './GuideDioramaEngine';

export const TOWER_ICONS: Record<R6TowerId, LineIconName> = {
  rail: 'hud/stat-power',
  mortar: 'relics/big_blast',
  cryo: 'status/slow',
  prism: 'relics/evolve_stone',
  hangar: 'traits/flying',
  bastion: 'status/ward',
};

export const TOWER_LEVEL_STOPS = [1, 6, 12, 18, 20] as const;
export const MATERIAL_LABELS = ['강철', '합금', '세라믹', '금테 완성'] as const;
const FRAME_MS = 1000 / 30;

export function isOsReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 화면 밖(IntersectionObserver)·탭 숨김(visibilitychange)·OS reduced-motion에서 rAF를 완전히 멈추는 공용 루프 바인더. */
export function bindGuideCanvasLoop(
  canvas: HTMLCanvasElement,
  animate: boolean,
  draw: (now: number, activeAnim: boolean) => void,
  withResizeObserver = false,
): () => void {
  let cancelled = false;
  let rafId = 0;
  let lastDraw = -Infinity;
  let inViewport = true;
  let tabVisible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let osReduced = Boolean(mq?.matches);

  const activeAnim = () => animate && !osReduced;
  const canTick = () => !cancelled && activeAnim() && inViewport && tabVisible;

  const stop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const loop = (now: number) => {
    rafId = 0;
    if (!canTick()) return;
    if (now - lastDraw >= FRAME_MS) {
      lastDraw = now;
      draw(now, true);
    }
    if (canTick()) rafId = requestAnimationFrame(loop);
  };

  const start = () => {
    if (!rafId && canTick()) {
      lastDraw = -Infinity;
      rafId = requestAnimationFrame(loop);
    }
  };

  draw(performance.now(), activeAnim());

  const ro = withResizeObserver && typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => {
        if (!cancelled) draw(performance.now(), activeAnim());
      })
    : null;
  ro?.observe(canvas);

  const io = typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver(entries => {
        inViewport = entries.some(e => e.isIntersecting);
        if (inViewport) start();
        else stop();
      }, { threshold: 0 })
    : null;
  io?.observe(canvas);

  const onVisibility = () => {
    tabVisible = document.visibilityState !== 'hidden';
    if (tabVisible) start();
    else stop();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const onMotionChange = () => {
    osReduced = Boolean(mq?.matches);
    if (osReduced) {
      stop();
      if (!cancelled) draw(performance.now(), false);
    } else {
      start();
    }
  };
  mq?.addEventListener?.('change', onMotionChange);

  start();

  return () => {
    cancelled = true;
    stop();
    ro?.disconnect();
    io?.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    mq?.removeEventListener?.('change', onMotionChange);
  };
}

export interface R6StageCommonProps {
  grade?: DioramaGrade | undefined;
  lightTheme?: boolean | undefined;
  animate?: boolean | undefined;
  highContrastMap?: boolean | undefined;
  rowActionRef?: RefObject<((rowIndex: number) => void) | null> | undefined;
  onActiveRowChange?: ((rowIndex: number) => void) | undefined;
}

/** 타워 128×128 초상화 아틀라스(11형태 중 단계별 프레임) 클립 표시. */
export function TowerPortraitChip({ type, level = 1, size = 24 }: { type: R6TowerId; level?: number; size?: number }) {
  const stage = evolutionAt(Math.max(1, Math.min(20, level))).stage;
  const col = stage % 4;
  const row = Math.floor(stage / 4);
  const url = `${import.meta.env.BASE_URL}assets/r6/towers/${type}/${type}-portraits.webp`;
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" overflow="hidden" aria-hidden="true" className={css.towerMiniPortrait}>
      <image href={url} x={-col * 128} y={-row * 128} width={512} height={384} />
    </svg>
  );
}

export function useHoldWhileInside() {
  const [focus, setFocus] = useState(false);
  const [hover, setHover] = useState(false);
  const handlers = {
    onFocus: () => setFocus(true),
    onBlur: (e: FocusEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
    },
    onPointerEnter: () => setHover(true),
    onPointerLeave: () => setHover(false),
  };
  return [focus || hover, handlers] as const;
}
