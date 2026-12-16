import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type LastCorrectReview, type QuestionView } from '../../application/view';
import { DEFAULTS } from '../../content';
import type { OptionId } from '../../contracts/questions';
import { useBattleFit } from '../battleFit';
import { Button, Card } from '../kit';
import { useLayout } from '../useLayout';
import { BattleIcon } from './BattleIcon';
import { useGameTooltipHandlers, type TooltipData } from './GameTooltip';
import { answerLine, EARNED_LABEL, readLock, REVIEW_BADGE, REVIEW_BADGE_LABEL, STAKES_LABEL, stakesGold } from './gameCopy';
import css from './QuestionPanel.module.css';

const GRID = DEFAULTS.layout.optionGrid;

/** 국면 태그 하나(준비=비취, 전투=호박, 보스=붉음). 마무리 문제는 준비와 같은 비취이다. */
export interface PhaseTag { text: string; tone: 'prep' | 'battle' | 'boss' }

interface Props {
  question: QuestionView;
  phase: PhaseTag;
  /** 준비 문제 진행 점(준비 단계에서만). */
  prep: { done: number; target: number } | null;
  /** 이 문제를 맞히면 받을 골드. */
  correctGold: number;
  /** seam: 데스크톱 하단 2열/사이드, wide: 태블릿 2열, narrow: 모바일·크롬북 1열/스택. */
  variant: 'seam' | 'wide' | 'narrow';
  stackedHeader?: boolean;
  keepTwoColumns?: boolean;
  /** V9.2: 강제 열 수(예: ③ 크롬북 스플릿 및 M-L 모바일 가로 = 1). */
  forceCols?: 1 | 2 | undefined;
  /** 좁고 높은 열(③ 스플릿): 보기를 한 줄씩(1열) 먼저 보이고, 문제판 높이를 넘을 때만 2×2로 바꾼다. */
  preferOneColumn?: boolean;
  r6?: boolean | undefined;
  /** V9.2: 상단 명판에서 단어책으로 이관한 연속 정답 불씨. */
  streak?: number | undefined;
  streakMax?: number | undefined;
  burningSeconds?: number | undefined;
  showKeyHints?: boolean;
  /** 문항 숫자 단축키(1~4)가 현재 활성 상태인지. */
  hotkeyActive?: boolean;
  /** 튜토리얼 설명 단계처럼 문항 숫자/엔터 단축키 입력을 일시 막아야 할 때 true. */
  disableHotkeys?: boolean;
  /** 직전 정답 1건의 뜻·해설. */
  lastCorrectReview?: LastCorrectReview | null;
  twoByTwoMinPx?: number;
  onAnswer(choice: OptionId): void;
  onSkip(): void;
  onNext(): void;
}

/**
 * V9.2 알라바스터 고서 단어책 (Alabaster Wordbook):
 * - MaruBuri 지문 · NanumSquareNeo 4지선다 보기 · GmarketSans 보상/불씨.
 * - 답하기 전후 높이·위치 0.0px 고정, 오답 해설은 사이드카(넓은 화면) 또는 단어책 내부 오버레이(좁은 화면)에 표시.
 * - wp-b-ux.test.ts 및 layout.spec.ts의 접근성/문구/수직선 계약 100% 보존.
 */
export const QuestionPanel = memo(function QuestionPanel({
  question,
  phase,
  prep,
  correctGold,
  variant,
  stackedHeader = false,
  keepTwoColumns = false,
  forceCols,
  preferOneColumn = false,
  r6 = false,
  streak = 0,
  streakMax = 3,
  burningSeconds = 0,
  showKeyHints = true,
  hotkeyActive = true,
  disableHotkeys = false,
  lastCorrectReview = null,
  twoByTwoMinPx = GRID.twoByTwoMinCellWidthPx,
  onAnswer,
  onSkip,
  onNext,
}: Props) {
  const layout = useLayout();
  const battleFit = useBattleFit();
  const optionsRef = useRef<HTMLDivElement>(null);
  const explainRef = useRef<HTMLDivElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const firstOptionRef = useRef<HTMLButtonElement>(null);
  const reviewBtnRef = useRef<HTMLButtonElement>(null);
  const hadQuestionFocusRef = useRef(false);
  const prevEncounterIdRef = useRef<number | null>(null);
  const prevMissedRef = useRef(false);
  const prevCanNextRef = useRef(false);
  /** checked=false: 1열로 바꾼 직후, 문제판 높이에 네 줄이 다 들어가는지 한 번 더 잰다. */
  const [columns, setColumns] = useState<{ key: string; cols: 1 | 2; checked: boolean; denseOk: boolean }>({ key: '', cols: 2, checked: true, denseOk: false });
  /** 높이가 계산값으로 고정된 R6 문제판의 실제 높이. 창 크기를 바꾼 뒤 새 높이로 보기 열 수를 다시 재는 기준이다. */
  const [panelH, setPanelH] = useState(0);
  const trackPanelH = r6 && (preferOneColumn || variant === 'narrow');
  const [reviewOpenFor, setReviewOpenFor] = useState<number | null>(null);
  const armed = useRef<string | null>(null);
  const heldKeysRef = useRef<Set<string>>(new Set());
  const blockedKeysRef = useRef<Set<string>>(new Set());
  const answered = question.chosen !== null;
  const fb = question.feedback;
  const prevCorrectReview = lastCorrectReview && lastCorrectReview.encounterId !== question.encounterId
    ? lastCorrectReview
    : null;
  const reviewOpen = prevCorrectReview !== null && reviewOpenFor === question.encounterId;

  const isInsidePanel = useCallback((node: EventTarget | null) => {
    const panelEl = optionsRef.current?.closest('section');
    return Boolean(panelEl && node instanceof Node && panelEl.contains(node));
  }, []);
  const handleAnswer = useCallback((choice: OptionId) => {
    hadQuestionFocusRef.current = true;
    onAnswer(choice);
  }, [onAnswer]);
  const handleSkip = useCallback(() => {
    hadQuestionFocusRef.current = true;
    onSkip();
  }, [onSkip]);
  const handleNext = useCallback(() => {
    hadQuestionFocusRef.current = true;
    onNext();
  }, [onNext]);

  const measureKey = [
    question.encounterId,
    variant,
    forceCols ?? 0,
    showKeyHints ? 1 : 0,
    layout.mode,
    layout.mapW,
    layout.railW,
    battleFit.arrangement,
    battleFit.fitW,
    battleFit.colW,
    layout.font,
    trackPanelH ? panelH : 0,
  ].join(':');
  const cols: 1 | 2 = forceCols ?? (!keepTwoColumns && columns.key === measureKey ? columns.cols : 2);

  // 창 크기를 바꾸면 문제판 높이(--q-h)가 측정보다 늦게 반영될 수 있다. 실제 높이가 바뀌면 열 수를 다시 잰다.
  useEffect(() => {
    if (!trackPanelH || typeof ResizeObserver === 'undefined') return;
    const panelEl = optionsRef.current?.closest('section');
    if (!panelEl) return;
    const ro = new ResizeObserver(entries => {
      const h = Math.round(entries[0]?.contentRect.height ?? 0);
      setPanelH(prev => (prev === h ? prev : h));
    });
    ro.observe(panelEl);
    return () => ro.disconnect();
  }, [trackPanelH]);

  useLayoutEffect(() => {
    if (forceCols || keepTwoColumns) return;
    const box = optionsRef.current;
    if (!box) return;
    if (columns.key === measureKey) {
      // 1열 네 줄이 문제판 높이를 넘으면(보기 3·4번이 잘림) 한 줄 더 허용한 2×2로 되돌린다. 줄 하나 더가 잘림보다 낫다.
      if (columns.checked) return;
      const panelEl = box.closest('section');
      const overflowing = Boolean(panelEl && panelEl.scrollHeight > panelEl.clientHeight + 1);
      setColumns({ ...columns, cols: overflowing && columns.denseOk ? 2 : 1, checked: true });
      return;
    }
    const texts = [...box.querySelectorAll<HTMLElement>('[data-option-text]')];
    const lineHeight = Number.parseFloat(getComputedStyle(texts[0] ?? box).lineHeight) || 22;
    const gap = Number.parseFloat(getComputedStyle(box).columnGap) || 0;
    const cellWidth = (box.clientWidth - gap) / 2;
    // 모바일에서도 3줄 이상 과도한 줄바꿈을 막기 위해 2줄(narrow 긴 보기면 1열 전환) 기준을 적용한다.
    const maxLines = r6 ? GRID.twoByTwoMaxLines : (variant === 'narrow' ? GRID.twoByTwoMaxLinesNarrow : GRID.twoByTwoMaxLines);
    const linesWithin = (lines: number) => texts.every(t => t.scrollHeight <= lineHeight * lines + 2);
    const fits = !preferOneColumn && cellWidth >= twoByTwoMinPx && linesWithin(maxLines);
    const denseOk = !fits && cellWidth >= Math.min(twoByTwoMinPx, 124) && linesWithin(maxLines + 1);
    setColumns({ key: measureKey, cols: fits ? 2 : 1, checked: fits, denseOk });
  }, [measureKey, columns, forceCols, keepTwoColumns, preferOneColumn, twoByTwoMinPx, variant, r6]);

  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      if (isInsidePanel(e.target)) {
        hadQuestionFocusRef.current = true;
      } else if (e.target instanceof Node && e.target !== document.body && e.target !== document.documentElement) {
        hadQuestionFocusRef.current = false;
      }
    };
    window.addEventListener('focusin', onFocusIn);
    return () => window.removeEventListener('focusin', onFocusIn);
  }, [isInsidePanel]);

  useEffect(() => {
    blockedKeysRef.current = new Set(heldKeysRef.current);
    armed.current = null;
    const prevId = prevEncounterIdRef.current;
    prevEncounterIdRef.current = question.encounterId;
    if (prevId !== null && prevId !== question.encounterId && !answered) {
      const active = document.activeElement;
      const onField = Boolean((active as HTMLElement | null)?.closest('[data-keyscope="field"]'));
      const onDialog = Boolean(document.querySelector('[role="dialog"]'));
      if (!onField && !onDialog && (hadQuestionFocusRef.current || active === document.body || active === document.documentElement || isInsidePanel(active))) {
        requestAnimationFrame(() => firstOptionRef.current?.focus({ preventScroll: true }));
      }
    }
  }, [question.encounterId, answered, isInsidePanel]);

  useEffect(() => {
    const keyId = (e: KeyboardEvent) => e.code || e.key;
    const down = (e: KeyboardEvent) => {
      const id = keyId(e);
      if (!e.repeat) heldKeysRef.current.add(id);
      if (e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape' && reviewOpen) {
        e.preventDefault();
        setReviewOpenFor(null);
        requestAnimationFrame(() => reviewBtnRef.current?.focus({ preventScroll: true }));
        return;
      }
      if ((e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable], [data-keyscope="field"], [role="dialog"]')) return;
      if (disableHotkeys) return;
      if (blockedKeysRef.current.has(id)) return;
      const index = ['1', '2', '3', '4'].indexOf(e.key);
      if (index >= 0 && !answered) {
        e.preventDefault();
        handleAnswer(question.options[index]!.id);
      } else if ((e.key === 'Enter' || e.key === ' ') && fb?.canNext && (document.activeElement === document.body || document.activeElement === explainRef.current)) {
        e.preventDefault();
        handleNext();
      }
    };
    const up = (e: KeyboardEvent) => {
      const id = keyId(e);
      heldKeysRef.current.delete(id);
      blockedKeysRef.current.delete(id);
    };
    const blur = () => {
      heldKeysRef.current.clear();
      blockedKeysRef.current.clear();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [question, answered, fb?.canNext, reviewOpen, disableHotkeys, handleAnswer, handleNext]);

  const stateOf = (id: OptionId) => {
    if (!answered) return undefined;
    if (!fb) return id === question.chosen ? 'chosen' : undefined;
    if (id === fb.correctOptionId) return 'correct';
    if (id === question.chosen) return 'wrong';
    return 'dim';
  };

  const skipNoteId = `skip-note-${question.encounterId}`;
  const narrow = variant === 'narrow';
  const [stakeAt, setStakeAt] = useState({ id: question.encounterId, gold: correctGold });
  if (!answered && (stakeAt.id !== question.encounterId || stakeAt.gold !== correctGold)) setStakeAt({ id: question.encounterId, gold: correctGold });
  const stakeGold = stakeAt.id === question.encounterId ? stakeAt.gold : correctGold;
  const earned = fb ? (question.reward?.gold ?? 0) : null;
  const missed = fb !== null && fb.result !== 'correct';
  const canNext = Boolean(fb?.canNext);

  useEffect(() => {
    const active = document.activeElement;
    const lostOrInside = !active || active === document.body || active === document.documentElement || isInsidePanel(active);
    if (missed && !prevMissedRef.current && !canNext && lostOrInside) {
      requestAnimationFrame(() => {
        explainRef.current?.focus({ preventScroll: true });
        explainRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      });
    } else if (missed && canNext && !prevCanNextRef.current && (active === explainRef.current || lostOrInside)) {
      requestAnimationFrame(() => {
        nextBtnRef.current?.focus({ preventScroll: true });
        nextBtnRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      });
    }
    prevMissedRef.current = missed;
    prevCanNextRef.current = missed && canNext;
  }, [missed, canNext, isInsidePanel]);

  const explain = missed ? (
    <div ref={explainRef} tabIndex={-1} role="region" aria-label="문제 해설" className={css.explainBox}>
      <p className="sr-only" role="status">오답 해설이 열렸어요.</p>
      <div className={css.explainText} tabIndex={0} data-content>
        <p className="sr-only">{answerLine(fb.correctText)}</p>
        {fb.chosenRationale && (
          <p className={css.why} data-why>
            <BattleIcon name="cross" size={15} />
            <span>{fb.chosenRationale}</span>
          </p>
        )}
        <p className={css.explain} data-explain>{fb.explanation}</p>
        {phase.tone !== 'prep' && (
          <p className={css.battleMoveNote}>전투 중 해설을 읽는 동안에도 적은 계속 다가와요.</p>
        )}
      </div>
      <Button ref={nextBtnRef} variant="primary" block disabled={!fb.canNext} onClick={handleNext}>
        {fb.canNext ? '다음 문제' : readLock(fb.secondsLeft)}
      </Button>
    </div>
  ) : null;

  const isBurning = burningSeconds > 0;
  const litDots = isBurning ? streakMax : streak % streakMax;
  const hearthTip: TooltipData | null = r6
    ? {
        id: 'quiz-hearth',
        title: isBurning ? '연속 정답 보너스 발동 중!' : `연속 정답 보너스 ${litDots}/${streakMax}`,
        badge: isBurning ? `${burningSeconds}초` : undefined,
        icon: 'hearth',
        accent: 'brass',
        body: isBurning
          ? '모든 타워의 공격 속도가 올라갔어요! 계속 맞히면 유지돼요.'
          : `${streakMax}번 연속 맞히면 타워 공격 속도가 빨라지는 보너스가 켜져요.`,
      }
    : null;
  const { props: hearthTipProps } = useGameTooltipHandlers(hearthTip, { allowTap: true });

  const hearthBadge = r6 ? (
    <div
      className={css.hearthRow}
      data-tutorial-target="quiz-hearth"
      data-burning={isBurning || undefined}
      role="img"
      aria-label={isBurning ? `연속 정답 보너스 ${burningSeconds}초` : `연속 정답 ${litDots}/${streakMax}`}
      {...hearthTipProps}
    >
      <BattleIcon name="hearth" size={narrow ? 14 : 16} />
      <span className={css.hearthDots} aria-hidden="true">
        {Array.from({ length: streakMax }, (_, i) => (
          <span key={i} className={css.hearthDot} data-lit={i < litDots || undefined} />
        ))}
      </span>
      <span className={`${css.hearthVal} num`}>{isBurning ? `${burningSeconds}초` : `${litDots}/${streakMax}`}</span>
    </div>
  ) : null;

  const stake = !fb && !narrow ? (
    <div className={css.stakeGroup}>
      <p className={css.stake}>
        <span className={css.stakeLabel}>{STAKES_LABEL}</span>
        <span className={css.stakeValue}>
          <BattleIcon name="coin" size={20} />
          {stakesGold(stakeGold)}
        </span>
      </p>
      {hearthBadge}
    </div>
  ) : null;

  const panelClass = variant === 'seam' ? css.seam : variant === 'wide' ? css.wide : css.narrow;
  const metaBadges = (
    <>
      <span className={css.tag} data-tone={phase.tone}>{phase.text}</span>
      {(question.wrapup || phase.text === '마무리') && (
        <span className={css.wrapupHint}>방어 성공 · 풀면 다음 웨이브</span>
      )}
      {prep && (
        <span className={css.dots} role="img" aria-label={question.label}>
          {Array.from({ length: prep.target }, (_, i) => (
            <span key={i} className={css.dot} data-on={i < prep.done || undefined} data-now={i === prep.done || undefined} />
          ))}
        </span>
      )}
      {question.isReview && (
        <span className={css.review} title={REVIEW_BADGE_LABEL}>
          <BattleIcon name="note" size={14} />
          {REVIEW_BADGE}
        </span>
      )}
      {question.badge && <span className={css.badge}>{question.badge}</span>}
      {narrow && (
        <span className={css.stakeTag} data-stake data-missed={earned === 0 || undefined}>
          <span className="sr-only">{earned === null ? `${STAKES_LABEL} ${stakesGold(stakeGold)}` : `${EARNED_LABEL} ${stakesGold(earned)}`}</span>
          <BattleIcon name="coin" size={14} />
          <span className={css.stakeNums} aria-hidden="true">
            <span data-shown={earned === null || undefined}>+{stakeGold}</span>
            <span data-shown={earned !== null || undefined}>+{earned ?? 0}</span>
          </span>
        </span>
      )}
      {narrow && hearthBadge}
    </>
  );

  const recentReviewButton = prevCorrectReview ? (
    <button
      ref={reviewBtnRef}
      type="button"
      className={css.recentCorrectBtn}
      aria-expanded={reviewOpen}
      onClick={() => setReviewOpenFor(cur => (cur === question.encounterId ? null : question.encounterId))}
    >
      직전 정답 뜻
    </button>
  ) : null;

  return (
    <Card
      as="section"
      float
      className={`${css.panel} ${panelClass}`}
      data-tutorial-target="quiz-panel"
      data-r6={r6 || undefined}
      data-stacked-header={stackedHeader || undefined}
      data-hotkey-muted={(showKeyHints && !hotkeyActive) || undefined}
      aria-label="어휘 문제"
    >
      {fb?.result === 'correct' && <span key={question.encounterId} className={css.correctPulse} aria-hidden="true" />}
      <div className={css.main} data-content>
        {showKeyHints && !hotkeyActive && (
          <span className="sr-only">전장에 초점이 있어 숫자키는 타워 고르기에 쓰여요.</span>
        )}
        {stackedHeader && (
          <div className={css.stemMeta}>
            {metaBadges}
            {recentReviewButton}
          </div>
        )}
        <p className={css.stem}>
          {!stackedHeader && metaBadges}
          <Stem text={question.stem} />
          {!stackedHeader && recentReviewButton}
        </p>
        <div ref={optionsRef} className={css.options} data-tutorial-target="quiz-options" data-cols={cols} role="group" aria-label="보기">
          {question.options.map((o, i) => {
            const state = stateOf(o.id);
            return (
              <Button
                key={`${question.encounterId}-${o.id}`}
                {...(i === 0 ? { ref: firstOptionRef } : {})}
                size="lg"
                art={false}
                className={css.option}
                data-state={state}
                data-option-id={o.id}
                disabled={answered}
                aria-pressed={question.chosen === o.id}
                onPointerDown={() => {
                  armed.current = `${question.encounterId}-${o.id}`;
                }}
                onClick={e => {
                  if (e.detail > 0 && armed.current !== `${question.encounterId}-${o.id}`) return;
                  handleAnswer(o.id);
                }}
              >
                {showKeyHints && (
                  <span className={css.num} data-active={hotkeyActive || undefined} aria-hidden="true">
                    {i + 1}
                  </span>
                )}
                <span data-option-text className={css.optionText}>{o.text}</span>
                <span className={css.seal}>
                  {state === 'correct' && <BattleIcon name="check" size={18} />}
                  {state === 'wrong' && <BattleIcon name="cross" size={18} />}
                  {state === 'correct' && <span className="sr-only">정답</span>}
                  {state === 'wrong' && <span className="sr-only">고른 답</span>}
                </span>
              </Button>
            );
          })}
        </div>
      </div>
      <div className={css.side} data-feedback data-tone={!fb ? 'idle' : fb.result === 'correct' ? 'correct' : 'wrong'}>
        {stake}
        <div className={css.result} aria-live="polite">
          {fb?.result === 'correct' && (
            <>
              <p className={css.good}>
                <BattleIcon name="check" size={narrow ? 18 : 22} />
                <span>정답!</span>
              </p>
              {!narrow && question.reward && question.reward.gold > 0 && (
                <p className={css.stakeValue} data-earned>
                  <span className="sr-only">{EARNED_LABEL}</span>
                  <BattleIcon name="coin" size={20} />
                  {stakesGold(question.reward.gold)}
                </p>
              )}
            </>
          )}
          {explain}
        </div>
        {!answered && (
          <>
            <Button variant="secondary" size="md" art={false} className={css.skip} aria-describedby={skipNoteId} onClick={handleSkip}>모르겠어요</Button>
            <span id={skipNoteId} className="sr-only">누르면 점수가 줄지 않아요. 골드는 받지 않아요.</span>
          </>
        )}
      </div>
      {reviewOpen && prevCorrectReview && (
        <div className={css.recentCorrectCard} role="region" aria-label="방금 맞힌 낱말 해설" data-content>
          <div className={css.recentCorrectHead}>
            <strong>{prevCorrectReview.lemma} · {prevCorrectReview.answerText}</strong>
            <button
              type="button"
              className={css.recentCorrectClose}
              onClick={() => {
                setReviewOpenFor(null);
                requestAnimationFrame(() => reviewBtnRef.current?.focus({ preventScroll: true }));
              }}
            >
              닫기
            </button>
          </div>
          <p className={css.recentCorrectBody}>{prevCorrectReview.explanation}</p>
        </div>
      )}
    </Card>
  );
});

/** 빈칸 ‘(    )’을 읽기 쉬운 밑줄 칸으로 바꾼다. 스크린리더에는 ‘빈칸’으로 읽힌다. */
function Stem({ text }: { text: string }) {
  const parts = text.split(/\(\s+\)/);
  if (parts.length === 1) return <span>{text}</span>;
  return (
    <span>
      {parts.map((part, i) => (
        <span key={i}>
          {part}
          {i < parts.length - 1 && <span className={css.blank} role="img" aria-label="빈칸" />}
        </span>
      ))}
    </span>
  );
}
