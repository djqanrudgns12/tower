import { useEffect, useRef } from 'react';
import type { GameView } from '../../application/view';
import type { TutorialFinishAction } from '../../contracts/tutorial';
import { BattleIcon } from '../game/BattleIcon';
import { TUTORIAL_MASTERY_BADGES } from './tutorialModel';
import css from './TutorialSpotlight.module.css';

interface Props {
  readonly view: GameView;
  readonly lightGraphics: boolean;
  readonly onChoose: (action: TutorialFinishAction) => void;
}

/**
 * 튜토리얼 전체 완주 시 나타나는 완료 분기 모달.
 * 1) 실제 플레이 하러 가기 → 랜딩 페이지에서 학년·난이도 선택 강조
 * 2) 이어서 자유 연습하기 → 기록 미반영 샌드박스 연습 세션 즉시 시작
 */
export function TutorialCompleteModal({ view, lightGraphics, onChoose }: Props) {
  const primaryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => primaryRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div
      className={css.completeBackdrop}
      data-light-gfx={lightGraphics ? 'true' : undefined}
      data-tutorial-complete
    >
      <div
        className={css.completeDialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tutorialCompleteTitle"
      >
        <div className={css.completeHead}>
          <span className={css.completeCrest} aria-hidden="true">
            <BattleIcon name="check" size={28} />
          </span>
          <h2 id="tutorialCompleteTitle" className={css.completeTitle}>
            튜토리얼을 모두 마쳤어요
          </h2>
          <p className={css.completeSub}>
            어휘 풀이부터 타워 설치·강화·자동 방어까지 핵심 기능을 모두 익혔어요.
          </p>
        </div>

        <ul className={css.masteryList} aria-label="익힌 기능 목록">
          {TUTORIAL_MASTERY_BADGES.map(item => (
            <li key={item.id} className={css.masteryChip}>
              <BattleIcon name="check" size={13} />
              <span>{item.label}</span>
            </li>
          ))}
        </ul>

        <div className={css.sessionStats} aria-label="튜토리얼 체험 요약">
          <div className={css.statItem}>
            <span className={css.statLabel}>맞힌 문제</span>
            <strong className={css.statVal}>{view.stats.correct}문제</strong>
          </div>
          <div className={css.statItem}>
            <span className={css.statLabel}>세운 타워</span>
            <strong className={css.statVal}>{view.towers.length}개</strong>
          </div>
          <div className={css.statItem}>
            <span className={css.statLabel}>체험 점수</span>
            <strong className={css.statVal}>{view.pt}점</strong>
          </div>
          <p className={css.statFootnote}>
            튜토리얼 체험 내용은 개인 기록과 공개 랭킹에 남지 않아요.
          </p>
        </div>

        <p className={css.choicePrompt}>다음은 어떻게 진행할까요?</p>

        <div className={css.choiceGrid}>
          <button
            ref={primaryRef}
            type="button"
            className={css.choicePrimary}
            onClick={() => onChoose('play')}
          >
            <span className={css.choiceTag}>추천</span>
            <span className={css.choiceTitle}>실제 플레이 하러 가기</span>
            <span className={css.choiceDesc}>
              랜딩 페이지에서 학년과 난이도를 고르고 본 게임을 시작해요.
            </span>
          </button>

          <button
            type="button"
            className={css.choiceSecondary}
            onClick={() => onChoose('continue-practice')}
          >
            <span className={css.choiceTag}>자유 연습</span>
            <span className={css.choiceTitle}>이어서 연습하기</span>
            <span className={css.choiceDesc}>
              기록 부담 없이 넉넉한 골드로 여러 타워와 문제를 자유롭게 연습해요.
            </span>
          </button>
        </div>

        <div className={css.completeFooter}>
          <button type="button" className={css.textLinkBtn} onClick={() => onChoose('restart')}>
            튜토리얼 처음부터 다시 하기
          </button>
          <button type="button" className={css.textLinkBtn} onClick={() => onChoose('home')}>
            홈으로
          </button>
        </div>
      </div>
    </div>
  );
}
