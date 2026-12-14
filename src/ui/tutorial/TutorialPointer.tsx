import type { CSSProperties } from 'react';
import type { TutorialPointerMode } from './tutorialModel';
import type { ViewportPoint } from './useSpotlightRect';
import css from './TutorialSpotlight.module.css';

interface Props {
  readonly stepKey: string;
  readonly mode: TutorialPointerMode;
  readonly target: ViewportPoint | null;
  readonly dragFrom?: ViewportPoint | null | undefined;
  readonly reducedMotion: boolean;
}

function CursorSvg() {
  return (
    <svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">
      <path
        d="M5.5 3.5L25.5 14.8L16.4 17.5L12.7 26.8L5.5 3.5Z"
        fill="#FFF8E8"
        stroke="#171310"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 7.4L20.4 14.1L14.8 15.8L12.5 21.4L8.5 7.4Z"
        fill="#E6C174"
      />
    </svg>
  );
}

/**
 * 직관적 애니메이션 마우스 포인터.
 * - click: 대상 위에서 눌림(tap) + 이중 물결 리플 반복
 * - drag: 무기고 카드에서 전장 빈 돌 받침까지 곡선 점선 궤적 + 슬라이딩 커서
 * - inspect: 선택한 계기판·타워 항목 옆에서 부드럽게 가리킴
 */
export function TutorialPointer({ stepKey, mode, target, dragFrom, reducedMotion }: Props) {
  if (mode === 'none' || !target) return null;

  const canShowDrag = mode === 'drag' && dragFrom && !reducedMotion && Math.hypot(target.x - dragFrom.x, target.y - dragFrom.y) > 90;

  if (canShowDrag && dragFrom) {
    const midX = (dragFrom.x + target.x) / 2;
    const midY = Math.min(dragFrom.y, target.y) - 44;
    const pathD = `M ${dragFrom.x.toFixed(1)} ${dragFrom.y.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${target.x.toFixed(1)} ${target.y.toFixed(1)}`;
    const motionStyle = {
      '--drag-x0': `${dragFrom.x}px`,
      '--drag-y0': `${dragFrom.y}px`,
      '--drag-x1': `${target.x}px`,
      '--drag-y1': `${target.y}px`,
    } as CSSProperties;

    return (
      <div className={css.pointerLayer} data-tutorial-pointer="drag" aria-hidden="true">
        <svg className={css.dragSvg}>
          <path d={pathD} className={css.dragTrailPath} />
          <circle cx={target.x} cy={target.y} r="10" fill="none" stroke="#35B8A3" strokeWidth="2.5" />
        </svg>
        <div className={css.dragCursorMotion} style={motionStyle}>
          <CursorSvg />
        </div>
        <div className={css.pointerWrap} style={{ transform: `translate(${target.x}px, ${target.y}px)` }}>
          <span className={css.rippleRing} />
          <span className={css.rippleRingDelay} />
        </div>
      </div>
    );
  }

  const effectiveMode = mode === 'drag' ? 'click' : mode;

  return (
    <div className={css.pointerLayer} data-tutorial-pointer={effectiveMode} aria-hidden="true">
      <div
        key={stepKey}
        className={css.pointerWrap}
        style={{ transform: `translate(${target.x}px, ${target.y}px)` }}
      >
        {!reducedMotion && effectiveMode === 'click' && (
          <>
            <span className={css.rippleRing} />
            <span className={css.rippleRingDelay} />
          </>
        )}
        <div className={css.cursorGlyph} data-mode={reducedMotion ? 'static' : effectiveMode}>
          <CursorSvg />
        </div>
      </div>
    </div>
  );
}
