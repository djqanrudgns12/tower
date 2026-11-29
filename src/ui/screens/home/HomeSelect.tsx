import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import css from './home.module.css';

export type HomeSelectTone = 'emerald' | 'teal' | 'amber' | 'coral' | 'slate';

export interface HomeSelectOption<T extends string = string> {
  value: T;
  label: string;
  sublabel?: string;
  dotTone?: HomeSelectTone;
  disabled?: boolean;
}

interface Props<T extends string> {
  id?: string | undefined;
  ariaLabel: string;
  value: T;
  options: readonly HomeSelectOption<T>[];
  disabled?: boolean | undefined;
  align?: 'start' | 'end' | undefined;
  compact?: boolean | undefined;
  className?: string | undefined;
  onChange(next: T): void;
}

function findEnabledIndex<T extends string>(
  options: readonly HomeSelectOption<T>[],
  from: number,
  step: 1 | -1,
): number {
  const len = options.length;
  for (let i = 0; i < len; i++) {
    const idx = (from + step * (i + 1) + len) % len;
    if (!options[idx]?.disabled) return idx;
  }
  return -1;
}

function firstEnabledIndex<T extends string>(options: readonly HomeSelectOption<T>[]): number {
  return options.findIndex(o => !o.disabled);
}

function lastEnabledIndex<T extends string>(options: readonly HomeSelectOption<T>[]): number {
  for (let i = options.length - 1; i >= 0; i--) {
    if (!options[i]?.disabled) return i;
  }
  return -1;
}

/**
 * v4 세라믹 커스텀 드롭다운:
 * - 다크/라이트 표면·토큰 100% 일체화
 * - 시맨틱 컬러 닷·보조 설명·선택 체크·키보드(↑↓/Home/End/Enter/Space/Esc) 완비
 */
export function HomeSelect<T extends string>({
  id,
  ariaLabel,
  value,
  options,
  disabled = false,
  align = 'start',
  compact = false,
  className,
  onChange,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const listboxId = useId();

  const selectedIndex = options.findIndex(o => o.value === value);
  const selected = options[selectedIndex] ?? options[0];

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const openMenu = () => {
    if (disabled) return;
    lastPointerRef.current = null;
    const initial = selectedIndex >= 0 && !options[selectedIndex]?.disabled
      ? selectedIndex
      : firstEnabledIndex(options);
    setActiveIdx(initial);
    setOpen(true);
  };

  const commitIndex = (idx: number) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    if (opt.value !== value) onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const base = activeIdx >= 0 ? activeIdx : 0;
      const next = findEnabledIndex(options, base, 1);
      if (next >= 0) setActiveIdx(next);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const base = activeIdx >= 0 ? activeIdx : 0;
      const prev = findEnabledIndex(options, base, -1);
      if (prev >= 0) setActiveIdx(prev);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const first = firstEnabledIndex(options);
      if (first >= 0) setActiveIdx(first);
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = lastEnabledIndex(options);
      if (last >= 0) setActiveIdx(last);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (activeIdx >= 0) commitIndex(activeIdx);
      else setOpen(false);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const activeOptionId = open && activeIdx >= 0 ? `${listboxId}-opt-${activeIdx}` : undefined;

  return (
    <div
      ref={rootRef}
      className={className ? `${css.selectWrap} ${className}` : css.selectWrap}
      data-open={open ? 'true' : undefined}
      data-compact={compact ? 'true' : undefined}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        data-value={value}
        disabled={disabled}
        className={css.selectTrigger}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className={css.selectValueWrap}>
          {selected?.dotTone && (
            <span className={css.selectDot} data-tone={selected.dotTone} aria-hidden="true" />
          )}
          <span className={css.selectLabel}>{selected?.label ?? ''}</span>
        </span>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className={css.selectChevron}>
          <path
            d="M4.25 6.25 8 10l3.75-3.75"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={css.selectMenu}
          data-align={align}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isActive = idx === activeIdx;
            return (
              <li
                key={opt.value}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={opt.disabled || undefined}
                data-value={opt.value}
                data-active={isActive ? 'true' : undefined}
                className={css.selectOption}
                onPointerMove={e => {
                  if (opt.disabled) return;
                  const prev = lastPointerRef.current;
                  lastPointerRef.current = { x: e.clientX, y: e.clientY };
                  if (prev && (prev.x !== e.clientX || prev.y !== e.clientY)) {
                    setActiveIdx(idx);
                  }
                }}
                onMouseDown={e => e.preventDefault()}
                onClick={() => commitIndex(idx)}
              >
                <span className={css.selectOptMain}>
                  {opt.dotTone && (
                    <span className={css.selectDot} data-tone={opt.dotTone} aria-hidden="true" />
                  )}
                  <span className={css.selectOptText}>
                    <span className={css.selectOptLabel}>{opt.label}</span>
                    {opt.sublabel && <span className={css.selectOptSublabel}>{opt.sublabel}</span>}
                  </span>
                </span>
                {isSelected && (
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className={css.selectCheck}>
                    <path
                      d="M3.5 8.5 6.5 11.5 12.5 5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
