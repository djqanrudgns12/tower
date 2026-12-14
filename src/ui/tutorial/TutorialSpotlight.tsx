import type { ViewportRect } from './useSpotlightRect';
import css from './TutorialSpotlight.module.css';

interface Props {
  readonly stepKey: string;
  readonly rect: ViewportRect | null;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly actionStep: boolean;
  readonly lightGraphics: boolean;
  readonly nudgePhase: 'a' | 'b' | undefined;
  readonly onOutsideClick: () => void;
}

/**
 * 4분할 프로스트 블러 스크림 + 스포트라이트 컷아웃 프레임.
 * 포커스된 사각형 구멍 바깥 4면만 블러·딤으로 덮고, 구멍 자체는 DOM이 비어 있어
 * 클릭·드래그·호버·Phaser 전장 탭이 100% 네이티브로 통과한다.
 */
export function TutorialSpotlight({
  stepKey,
  rect,
  viewport,
  actionStep,
  lightGraphics,
  nudgePhase,
  onOutsideClick,
}: Props) {
  const lgAttr = lightGraphics ? 'true' : undefined;

  if (!rect || rect.width < 2 || rect.height < 2) {
    return (
      <div
        className={css.scrimFull}
        data-tutorial-scrim="full"
        data-light-gfx={lgAttr}
        onClick={onOutsideClick}
        aria-hidden="true"
      />
    );
  }

  const vw = viewport.width;
  const vh = viewport.height;
  const topH = Math.max(0, rect.top);
  const bottomTop = Math.min(vh, rect.bottom);
  const bottomH = Math.max(0, vh - bottomTop);
  const leftW = Math.max(0, rect.left);
  const rightLeft = Math.min(vw, rect.right);
  const rightW = Math.max(0, vw - rightLeft);

  return (
    <>
      <div
        className={css.scrimPane}
        data-tutorial-scrim="top"
        data-light-gfx={lgAttr}
        style={{ top: 0, left: 0, width: vw, height: topH }}
        onClick={onOutsideClick}
        aria-hidden="true"
      />
      <div
        className={css.scrimPane}
        data-tutorial-scrim="bottom"
        data-light-gfx={lgAttr}
        style={{ top: bottomTop, left: 0, width: vw, height: bottomH }}
        onClick={onOutsideClick}
        aria-hidden="true"
      />
      <div
        className={css.scrimPane}
        data-tutorial-scrim="left"
        data-light-gfx={lgAttr}
        style={{ top: topH, left: 0, width: leftW, height: rect.height }}
        onClick={onOutsideClick}
        aria-hidden="true"
      />
      <div
        className={css.scrimPane}
        data-tutorial-scrim="right"
        data-light-gfx={lgAttr}
        style={{ top: topH, left: rightLeft, width: rightW, height: rect.height }}
        onClick={onOutsideClick}
        aria-hidden="true"
      />
      <div
        key={stepKey}
        className={css.spotlightFrame}
        data-tutorial-spotlight="frame"
        data-action={actionStep ? 'true' : undefined}
        data-nudge={nudgePhase}
        style={{
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        }}
        aria-hidden="true"
      >
        <span className={css.cornerTL} />
        <span className={css.cornerTR} />
        <span className={css.cornerBL} />
        <span className={css.cornerBR} />
      </div>
    </>
  );
}
