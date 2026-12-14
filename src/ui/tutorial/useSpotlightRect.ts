import { useLayoutEffect, useState, type RefObject } from 'react';
import type { MapConfig } from '../../contracts/maps';
import type { FieldView } from '../../game/bridge';
import { cellRect } from '../game/fieldGeometry';

export interface ViewportRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly right: number;
  readonly bottom: number;
}

export interface ViewportPoint {
  readonly x: number;
  readonly y: number;
}

export type SpotlightTargetSpec =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'dom';
      readonly selector: string;
      readonly fallbackSelector?: string;
      readonly unionSelector?: string;
      readonly pad?: number;
      readonly scrollIntoView?: boolean;
    }
  | {
      readonly kind: 'slot';
      readonly slotId: string;
      readonly unionSelector?: string;
      readonly pad?: number;
    };

export interface SpotlightMeasurements {
  readonly spotlight: ViewportRect | null;
  readonly pointer: ViewportPoint | null;
  readonly dragFrom: ViewportPoint | null;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly stepKey: string;
}

function clampRect(r: ViewportRect, vw: number, vh: number): ViewportRect {
  const left = Math.max(0, Math.min(vw, r.left));
  const top = Math.max(0, Math.min(vh, r.top));
  const right = Math.max(left, Math.min(vw, r.right));
  const bottom = Math.max(top, Math.min(vh, r.bottom));
  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

function expandRect(r: DOMRect | ViewportRect, pad: number, vw: number, vh: number): ViewportRect {
  return clampRect(
    {
      left: r.left - pad,
      top: r.top - pad,
      right: r.right + pad,
      bottom: r.bottom + pad,
      width: r.width + pad * 2,
      height: r.height + pad * 2,
    },
    vw,
    vh,
  );
}

function unionRects(a: ViewportRect, b: ViewportRect, vw: number, vh: number): ViewportRect {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  const right = Math.max(a.right, b.right);
  const bottom = Math.max(a.bottom, b.bottom);
  return clampRect({ left, top, right, bottom, width: right - left, height: bottom - top }, vw, vh);
}

function findVisibleElement(selector?: string): HTMLElement | null {
  if (!selector || typeof document === 'undefined') return null;
  const nodes = document.querySelectorAll<HTMLElement>(selector);
  for (const el of nodes) {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 1 && rect.height > 1) return el;
  }
  return null;
}

function measureSlotRect(
  slotId: string,
  map: MapConfig,
  fieldEl: HTMLElement | null,
  camera: FieldView,
): ViewportRect | null {
  if (!fieldEl) return null;
  const slot = map.slots.find(s => s.id === slotId);
  if (!slot) return null;
  const box = fieldEl.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return null;
  const c = cellRect(camera, box.width, box.height, slot.x, slot.y);
  const left = box.left + c.left;
  const top = box.top + c.top;
  return {
    left,
    top,
    width: c.size,
    height: c.height,
    right: left + c.size,
    bottom: top + c.height,
  };
}

function centerOf(r: ViewportRect): ViewportPoint {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/**
 * 튜토리얼 스포트라이트 대상(DOM 요소 또는 Phaser 전장 슬롯 좌표)과 애니메이션 포인터 좌표를
 * 리사이즈·레이아웃 전환·카메라 변경에 맞춰 실시간으로 추적한다.
 */
export function useSpotlightRect(args: {
  readonly enabled: boolean;
  readonly target: SpotlightTargetSpec;
  readonly pointerSelector?: string | undefined;
  readonly pointerSlotId?: string | undefined;
  readonly dragFromSelector?: string | undefined;
  readonly fieldRef: RefObject<HTMLDivElement | null>;
  readonly camera: FieldView;
  readonly map: MapConfig;
  readonly stepKey: string;
  readonly revisionKey: string;
}): SpotlightMeasurements {
  const { enabled, target, pointerSelector, pointerSlotId, dragFromSelector, fieldRef, camera, map, stepKey, revisionKey } = args;
  const [measured, setMeasured] = useState<SpotlightMeasurements>(() => ({
    spotlight: null,
    pointer: null,
    dragFrom: null,
    viewport: {
      width: typeof window !== 'undefined' ? window.innerWidth : 1440,
      height: typeof window !== 'undefined' ? window.innerHeight : 900,
    },
    stepKey: '',
  }));

  useLayoutEffect(() => {
    if (!enabled) return undefined;

    let scrolledOnce = false;
    let rafId = 0;

    const compute = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let spotlight: ViewportRect | null = null;

      if (target.kind === 'dom') {
        const el = findVisibleElement(target.selector) ?? findVisibleElement(target.fallbackSelector);
        if (el) {
          if (target.scrollIntoView && !scrolledOnce) {
            scrolledOnce = true;
            const r0 = el.getBoundingClientRect();
            if (r0.top < 56 || r0.bottom > vh - 16) {
              el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
            }
          }
          const pad = target.pad ?? 8;
          spotlight = expandRect(el.getBoundingClientRect(), pad, vw, vh);
          if (target.unionSelector) {
            const extra = findVisibleElement(target.unionSelector);
            if (extra) {
              spotlight = unionRects(spotlight, expandRect(extra.getBoundingClientRect(), 6, vw, vh), vw, vh);
            }
          }
        }
      } else if (target.kind === 'slot') {
        const raw = measureSlotRect(target.slotId, map, fieldRef.current, camera);
        if (raw) {
          const pad = target.pad ?? 20;
          spotlight = expandRect(raw, pad, vw, vh);
          if (target.unionSelector) {
            const extra = findVisibleElement(target.unionSelector);
            if (extra) {
              spotlight = unionRects(spotlight, expandRect(extra.getBoundingClientRect(), 8, vw, vh), vw, vh);
            }
          }
        }
      }

      let pointer: ViewportPoint | null = null;
      if (pointerSlotId) {
        const raw = measureSlotRect(pointerSlotId, map, fieldRef.current, camera);
        if (raw) pointer = centerOf(raw);
      } else if (pointerSelector) {
        const el = findVisibleElement(pointerSelector);
        if (el) {
          const r = el.getBoundingClientRect();
          pointer = { x: r.left + r.width * 0.52, y: r.top + r.height * 0.56 };
        }
      } else if (spotlight) {
        pointer = centerOf(spotlight);
      }

      let dragFrom: ViewportPoint | null = null;
      if (dragFromSelector) {
        const el = findVisibleElement(dragFromSelector);
        if (el) {
          const r = el.getBoundingClientRect();
          dragFrom = { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
        }
      }

      setMeasured(prev => {
        const sameRect = (a: ViewportRect | null, b: ViewportRect | null) =>
          (a === null && b === null) ||
          (a !== null &&
            b !== null &&
            Math.abs(a.left - b.left) < 0.75 &&
            Math.abs(a.top - b.top) < 0.75 &&
            Math.abs(a.width - b.width) < 0.75 &&
            Math.abs(a.height - b.height) < 0.75);
        const samePt = (a: ViewportPoint | null, b: ViewportPoint | null) =>
          (a === null && b === null) ||
          (a !== null && b !== null && Math.abs(a.x - b.x) < 0.75 && Math.abs(a.y - b.y) < 0.75);
        if (
          sameRect(prev.spotlight, spotlight) &&
          samePt(prev.pointer, pointer) &&
          samePt(prev.dragFrom, dragFrom) &&
          prev.viewport.width === vw &&
          prev.viewport.height === vh &&
          prev.stepKey === stepKey
        ) {
          return prev;
        }
        return { spotlight, pointer, dragFrom, viewport: { width: vw, height: vh }, stepKey };
      });
    };

    const schedule = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(compute);
    };

    compute();
    // 전환 직후 DOM 애니메이션/오버레이 마운트가 안정될 때까지 짧게 재측정한다.
    const settle1 = window.setTimeout(compute, 90);
    const settle2 = window.setTimeout(compute, 260);

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro) {
      ro.observe(document.documentElement);
      if (fieldRef.current) ro.observe(fieldRef.current);
    }

    const mo = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(schedule)
      : null;
    const mainEl = document.querySelector('main');
    if (mo && mainEl) {
      mo.observe(mainEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'data-state', 'aria-selected', 'data-arrangement'] });
    }

    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(settle1);
      window.clearTimeout(settle2);
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
    };
  }, [enabled, target, pointerSelector, pointerSlotId, dragFromSelector, fieldRef, camera, map, stepKey, revisionKey]);

  return measured;
}
