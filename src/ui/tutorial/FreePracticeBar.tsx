import css from './TutorialSpotlight.module.css';

interface Props {
  readonly grade: number;
  readonly onRestartTutorial: () => void;
  readonly onGoRealPlay: () => void;
}

/**
 * 튜토리얼 완료 후 ‘이어서 연습하기’를 선택했을 때 화면 상단에 떠 있는 비차단 컨트롤 바.
 */
export function FreePracticeBar({ grade, onRestartTutorial, onGoRealPlay }: Props) {
  return (
    <div className={css.freeBar} role="region" aria-label="자유 연습 제어" data-free-practice-bar>
      <span className={css.freeLabel}>
        <span className={css.progressDotLive} aria-hidden="true" />
        <span>자유 연습 중</span>
        <span className={css.freeSub}>· {grade}학년 · 기록 미반영</span>
      </span>
      <button type="button" className={css.freeBtnGhost} onClick={onRestartTutorial}>
        튜토리얼 다시 하기
      </button>
      <button type="button" className={css.freeBtnPrimary} onClick={onGoRealPlay}>
        실제 플레이 하러 가기
      </button>
    </div>
  );
}
