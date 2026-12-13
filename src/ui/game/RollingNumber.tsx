import { memo, useCallback, useLayoutEffect, useRef, type MutableRefObject, type Ref } from 'react';
import { fmtNumber } from '../copy';

interface Props {
  value: number;
  className?: string | undefined;
  /** 굴림 시간(ms). 보상 연출 상한 600ms 안. */
  duration?: number;
  reducedMotion: boolean;
  ref?: Ref<HTMLElement> | undefined;
}

/**
 * 숫자 굴림(ui-rules-v2 §5): 값이 바뀌면 이전 값에서 새 값까지 ease-out으로 굴러간다.
 * 화면 읽기에는 늘 최종 값만 보이도록 바깥(부모)의 aria-label을 쓴다. 모션을 끄면 바로 바뀐다.
 * rAF 프레임마다 React state를 바꾸지 않고 DOM textContent를 직접 갱신해 전투 중 React 커밋 폭증을 막는다.
 */
export const RollingNumber = memo(function RollingNumber({ value, className, duration = 520, reducedMotion, ref }: Props) {
  const initialTextRef = useRef<string | null>(null);
  if (initialTextRef.current === null) initialTextRef.current = fmtNumber(value);
  const nodeRef = useRef<HTMLElement | null>(null);
  const fromRef = useRef(value);
  const shownRef = useRef(value);

  const mergedRef = useCallback((el: HTMLElement | null) => {
    nodeRef.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref && 'current' in ref) (ref as MutableRefObject<HTMLElement | null>).current = el;
  }, [ref]);

  useLayoutEffect(() => {
    const node = nodeRef.current;
    if (reducedMotion || value === shownRef.current) {
      fromRef.current = value;
      shownRef.current = value;
      if (node) node.textContent = fmtNumber(value);
      return undefined;
    }
    fromRef.current = shownRef.current;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      const next = Math.round(fromRef.current + (value - fromRef.current) * eased);
      if (next !== shownRef.current) {
        shownRef.current = next;
        if (nodeRef.current) nodeRef.current.textContent = fmtNumber(next);
      }
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reducedMotion]);

  return <strong ref={mergedRef} className={className} aria-hidden="true">{initialTextRef.current}</strong>;
});
