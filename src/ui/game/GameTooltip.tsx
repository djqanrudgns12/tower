import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { BattleIcon, type BattleIconName } from './BattleIcon';
import css from './GameTooltip.module.css';

export interface TooltipStat {
  readonly label: string;
  readonly value: string;
  readonly tone?: 'brass' | 'jade' | 'danger' | 'muted' | undefined;
}

export interface TooltipSegment {
  readonly label: string;
  readonly state: 'done' | 'active' | 'todo';
}

export interface TooltipSplitBar {
  readonly leftLabel: string;
  readonly leftValue: number;
  readonly rightLabel: string;
  readonly rightValue: number;
}

export interface TooltipData {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly badge?: string | undefined;
  readonly accent?: 'brass' | 'jade' | 'danger' | 'sky' | undefined;
  readonly thumbSrc?: string | undefined;
  readonly icon?: BattleIconName | undefined;
  readonly body?: string | undefined;
  readonly stats?: readonly TooltipStat[] | undefined;
  readonly progress?: { readonly segments: readonly TooltipSegment[] } | undefined;
  readonly splitBar?: TooltipSplitBar | undefined;
  readonly footer?: string | undefined;
}

interface ActiveTooltip {
  readonly data: TooltipData;
  readonly mode: 'hover' | 'tap';
  readonly rect: { left: number; top: number; right: number; bottom: number; width: number; height: number } | null;
}

interface TooltipContextValue {
  showHover(anchor: HTMLElement, data: TooltipData): void;
  hideHover(id?: string): void;
  toggleTap(anchor: HTMLElement, data: TooltipData): void;
  close(): void;
  activeId: string | null;
}

const GameTooltipContext = createContext<TooltipContextValue | null>(null);

const HOVER_DELAY_MS = 110;
const TAP_AUTO_HIDE_MS = 3500;
const CARD_MAX_W = 304;

function computePopoverStyle(rect: ActiveTooltip['rect']): CSSProperties {
  if (!rect || typeof window === 'undefined') return {};
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 8;
  const gap = 10;
  const estW = Math.min(CARD_MAX_W, vw - pad * 2);
  const onRightHalf = rect.left + rect.width / 2 > vw * 0.48;

  let left: number;
  let top: number;
  if (onRightHalf && rect.left - gap - estW >= pad) {
    left = rect.left - gap - estW;
    top = rect.top + rect.height / 2 - 48;
  } else if (!onRightHalf && rect.right + gap + estW <= vw - pad) {
    left = rect.right + gap;
    top = rect.top + rect.height / 2 - 48;
  } else {
    left = rect.left + rect.width / 2 - estW / 2;
    top = rect.top > vh * 0.45 ? rect.top - 148 : rect.bottom + gap;
  }

  left = Math.max(pad, Math.min(vw - estW - pad, Math.round(left)));
  top = Math.max(pad, Math.min(vh - 208 - pad, Math.round(top)));
  return { left: `${left}px`, top: `${top}px`, maxWidth: `${estW}px` };
}

export function GameTooltipProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<ActiveTooltip | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (tapTimerRef.current !== null) {
      window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
    }
  }, []);

  const close = useCallback(() => {
    clearTimers();
    setActive(null);
  }, [clearTimers]);

  const showHover = useCallback((anchor: HTMLElement, data: TooltipData) => {
    clearTimers();
    const r = anchor.getBoundingClientRect();
    const snap = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      setActive({ data, mode: 'hover', rect: snap });
    }, HOVER_DELAY_MS);
  }, [clearTimers]);

  const hideHover = useCallback((id?: string) => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setActive(prev => {
      if (!prev || prev.mode !== 'hover') return prev;
      if (id && prev.data.id !== id) return prev;
      return null;
    });
  }, []);

  const toggleTap = useCallback((anchor: HTMLElement, data: TooltipData) => {
    clearTimers();
    setActive(prev => {
      if (prev && prev.mode === 'tap' && prev.data.id === data.id) return null;
      const r = anchor.getBoundingClientRect();
      return {
        data,
        mode: 'tap',
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
      };
    });
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      setActive(prev => (prev?.mode === 'tap' ? null : prev));
    }, TAP_AUTO_HIDE_MS);
  }, [clearTimers]);

  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onDown = (e: globalThis.PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (active.mode === 'hover') {
        close();
        return;
      }
      if (target?.closest('[data-game-tooltip]')) return;
      if (target?.closest(`[data-tooltip-id="${active.data.id}"]`)) return;
      close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [active, close]);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const value = useMemo<TooltipContextValue>(() => ({
    showHover,
    hideHover,
    toggleTap,
    close,
    activeId: active?.data.id ?? null,
  }), [showHover, hideHover, toggleTap, close, active?.data.id]);

  const popoverStyle = active?.mode === 'hover' ? computePopoverStyle(active.rect) : undefined;

  return (
    <GameTooltipContext.Provider value={value}>
      {children}
      {active && typeof document !== 'undefined' && createPortal(
        <div
          data-game-tooltip
          data-mode={active.mode}
          data-accent={active.data.accent ?? 'brass'}
          role={active.mode === 'hover' ? 'tooltip' : 'status'}
          aria-live={active.mode === 'tap' ? 'polite' : undefined}
          className={css.card}
          style={popoverStyle}
          onClick={active.mode === 'tap' ? close : undefined}
        >
          <div className={css.head}>
            {active.data.thumbSrc ? (
              <span className={css.thumbWrap}>
                <img src={active.data.thumbSrc} alt="" className={css.thumb} draggable={false} />
              </span>
            ) : active.data.icon ? (
              <span className={css.iconWrap} aria-hidden="true">
                <BattleIcon name={active.data.icon} size={22} />
              </span>
            ) : null}
            <div className={css.headTitles}>
              <div className={css.titleRow}>
                <strong className={css.title}>{active.data.title}</strong>
                {active.data.badge && <span className={css.badge}>{active.data.badge}</span>}
              </div>
              {active.data.subtitle && <span className={css.subtitle}>{active.data.subtitle}</span>}
            </div>
          </div>

          {active.data.body && <p className={css.body}>{active.data.body}</p>}

          {active.data.stats && active.data.stats.length > 0 && (
            <dl className={css.stats}>
              {active.data.stats.map(s => (
                <div key={s.label} className={css.statRow}>
                  <dt className={css.statLabel}>{s.label}</dt>
                  <dd className={css.statValue} data-tone={s.tone ?? 'brass'}>{s.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {active.data.splitBar && (() => {
            const { leftLabel, leftValue, rightLabel, rightValue } = active.data.splitBar;
            const total = Math.max(1, leftValue + rightValue);
            const leftPct = Math.round((leftValue / total) * 100);
            return (
              <div className={css.splitWrap}>
                <div className={css.splitLabels}>
                  <span>{leftLabel} {leftValue.toLocaleString()}</span>
                  <span>{rightLabel} {rightValue.toLocaleString()}</span>
                </div>
                <div className={css.splitTrack} aria-hidden="true">
                  <span className={css.splitLeft} style={{ width: `${leftPct}%` }} />
                </div>
              </div>
            );
          })()}

          {active.data.progress && active.data.progress.segments.length > 0 && (
            <div className={css.progressGrid}>
              {active.data.progress.segments.map(seg => (
                <div key={seg.label} className={css.progressSeg} data-state={seg.state}>
                  <span className={css.progressBar} aria-hidden="true" />
                  <span className={css.progressLabel}>{seg.label}</span>
                </div>
              ))}
            </div>
          )}

          {active.data.footer && <p className={css.footer}>{active.data.footer}</p>}
        </div>,
        document.body,
      )}
    </GameTooltipContext.Provider>
  );
}

export function useGameTooltipHandlers(
  data: TooltipData | null,
  options: { readonly allowTap?: boolean | undefined } = {},
) {
  const ctx = useContext(GameTooltipContext);
  const { allowTap = false } = options;
  const lastPointerTypeRef = useRef<string>('mouse');

  if (!ctx || !data) {
    return {
      tooltipActive: false,
      props: {} as Record<string, never>,
    };
  }

  return {
    tooltipActive: ctx.activeId === data.id,
    props: {
      'data-tooltip-id': data.id,
      onPointerEnter: (e: PointerEvent<HTMLElement>) => {
        lastPointerTypeRef.current = e.pointerType;
        if (e.pointerType === 'touch' || window.matchMedia?.('(hover: none)').matches) return;
        ctx.showHover(e.currentTarget, data);
      },
      onPointerLeave: () => {
        ctx.hideHover(data.id);
      },
      onFocus: (e: FocusEvent<HTMLElement>) => {
        if (lastPointerTypeRef.current === 'touch' || window.matchMedia?.('(hover: none)').matches) return;
        ctx.showHover(e.currentTarget, data);
      },
      onBlur: () => {
        ctx.hideHover(data.id);
      },
      ...(allowTap
        ? {
            onClick: (e: MouseEvent<HTMLElement>) => {
              const isTouchLike = lastPointerTypeRef.current === 'touch'
                || (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches);
              if (!isTouchLike && ctx.activeId === data.id) {
                ctx.hideHover(data.id);
                return;
              }
              ctx.toggleTap(e.currentTarget, data);
            },
          }
        : {}),
    },
  };
}
