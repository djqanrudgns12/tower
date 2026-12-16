import { useEffect, useRef, useState, type RefObject } from 'react';
import { DIFFICULTY_IDS, type DifficultyId } from '../../../contracts/balanceIds';
import { createTutorialLaunchOptions, type TutorialLaunchOptions } from '../../../contracts/tutorial';
import { isGradeAvailable } from '../../../content/banks';
import type { LocalBalanceVersion } from '../../../application/balanceSession';
import { recommendNickname } from '../../../application/lobby';
import type { MotionMode } from '../../../application/session';
import { biomeForGrade } from '../../../game/r6/mapPhase';
import { useGradeContent } from '../../useGradeContent';
import { DIFFICULTY_COPY, NICKNAME_PUBLIC_HINT, cleanNickname } from '../../copy';
import { difficultyReadout, type DifficultyBalanceLike } from '../guide/difficultyReadout';
import { R6_HOME_ICONS, r6BiomePreview, showMapDiagram } from '../r6Map';
import { HomeDioramaCanvas } from './HomeDioramaCanvas';
import { BIOME_QUIZ_PREVIEW } from './HomeDioramaEngine';
import { HomeSelect, type HomeSelectOption, type HomeSelectTone } from './HomeSelect';
import css from './home.module.css';

const GRADES = [3, 4, 5, 6] as const;
type Grade = (typeof GRADES)[number];

const DIFFICULTY_DOT_TONES: Record<DifficultyId, HomeSelectTone> = {
  Easy: 'emerald',
  Normal: 'teal',
  Hard: 'amber',
  Crazy: 'coral',
};

interface Props {
  balanceVersion: LocalBalanceVersion;
  savedNickname: string;
  grade: Grade;
  difficulty: DifficultyId;
  lightTheme?: boolean | undefined;
  motionMode?: MotionMode | undefined;
  paused?: boolean | undefined;
  starting: boolean;
  message: string | null;
  /** 처음 방문한 학습자에게 튜토리얼 버튼 옆 ‘추천’ 배지를 표시한다. */
  tutorialRecommended?: boolean | undefined;
  /** 튜토리얼 완료 직후 ‘실제 플레이 하러 가기’로 돌아왔을 때 학년·난이도 선택 영역을 강조한다. */
  tutorialHandoff?: boolean | undefined;
  practiceLabel?: string | undefined;
  inputRef: RefObject<HTMLInputElement | null>;
  onGradeChange(next: Grade): void;
  onDifficultyChange(next: DifficultyId): void;
  onCommitNickname(nickname: string): void;
  onStartPlay(confirmedNickname: string): void;
  onPractice?: ((options?: TutorialLaunchOptions) => void) | undefined;
}

export function LaunchDeck({
  balanceVersion,
  savedNickname,
  grade,
  difficulty,
  lightTheme = true,
  motionMode = 'full',
  paused = false,
  starting,
  message,
  tutorialRecommended = false,
  tutorialHandoff = false,
  practiceLabel,
  inputRef,
  onGradeChange,
  onDifficultyChange,
  onCommitNickname,
  onStartPlay,
  onPractice,
}: Props) {
  const [draft, setDraft] = useState(savedNickname);
  const [touched, setTouched] = useState(false);
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const showHandoff = tutorialHandoff && !handoffDismissed;
  const [hudState, setHudState] = useState<{ gold: number; toastVisible: boolean }>(() => ({
    gold: grade === 3 ? 180 : grade === 4 ? 215 : grade === 5 ? 240 : 275,
    toastVisible: true,
  }));
  const composingRef = useRef(false);
  const prevSavedRef = useRef(savedNickname);
  const commitRef = useRef(onCommitNickname);

  const [v1Balance, setV1Balance] = useState<DifficultyBalanceLike | null>(null);
  const { status, retry } = useGradeContent(grade);

  useEffect(() => {
    if (balanceVersion !== '1.0.0') return undefined;
    let active = true;
    void import('../../../content/balance')
      .then(mod => {
        if (active) setV1Balance(mod.getBalance());
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [balanceVersion]);

  const activeBalance = balanceVersion === '1.0.0' ? (v1Balance ?? undefined) : undefined;
  const readout = difficultyReadout(difficulty, activeBalance);
  const preview = r6BiomePreview(grade, lightTheme, 'home');
  const quizPreview = BIOME_QUIZ_PREVIEW[grade];

  const gradeOptions: HomeSelectOption<`${Grade}`>[] = GRADES.map(g => ({
    value: `${g}`,
    label: isGradeAvailable(g) ? `${g}학년` : `${g}학년 (준비 중)`,
    disabled: !isGradeAvailable(g),
  }));

  const difficultyOptions: HomeSelectOption<DifficultyId>[] = DIFFICULTY_IDS.map(d => {
    const info = difficultyReadout(d, activeBalance);
    return {
      value: d,
      label: DIFFICULTY_COPY[d].label,
      sublabel: `${info.parts[0]} · ${info.parts[1]}`,
      dotTone: DIFFICULTY_DOT_TONES[d],
    };
  });

  useEffect(() => {
    commitRef.current = onCommitNickname;
  }, [onCommitNickname]);

  useEffect(() => {
    if (prevSavedRef.current !== savedNickname) {
      prevSavedRef.current = savedNickname;
      if (!composingRef.current && savedNickname && draft === '') {
        setDraft(savedNickname);
      }
    }
  }, [savedNickname, draft]);

  useEffect(() => {
    const cleaned = cleanNickname(draft);
    if (cleaned.error !== null || cleaned.value === savedNickname) return undefined;
    const timer = setTimeout(() => {
      commitRef.current(cleaned.value);
    }, 150);
    return () => clearTimeout(timer);
  }, [draft, savedNickname]);

  const check = cleanNickname(draft);
  const isEmpty = draft.trim().length === 0;
  const showError = touched && check.error !== null;
  const nickErrorText = showError
    ? isEmpty
      ? '시작 전에 닉네임(2~12자)을 먼저 적어 주세요.'
      : check.error!
    : null;

  const contentStatusText =
    status === 'error'
      ? '문제를 불러오지 못했어요.'
      : status !== 'ready' && status !== 'unavailable'
        ? '문제를 불러오는 중이에요.'
        : null;

  const applyCurrent = () => {
    setTouched(true);
    const cleaned = cleanNickname(draft);
    if (cleaned.error !== null) {
      inputRef.current?.focus();
      return;
    }
    setDraft(cleaned.value);
    if (cleaned.value !== savedNickname) onCommitNickname(cleaned.value);
  };

  const handleRecommend = () => {
    const next = recommendNickname(draft);
    setDraft(next);
    setTouched(false);
    onCommitNickname(next);
  };

  const handleNewGameClick = () => {
    if (starting) return;
    setTouched(true);
    const cleaned = cleanNickname(draft);
    if (cleaned.error !== null) {
      inputRef.current?.focus();
      return;
    }
    if (status !== 'ready') return;
    setDraft(cleaned.value);
    if (cleaned.value !== savedNickname) onCommitNickname(cleaned.value);
    onStartPlay(cleaned.value);
  };

  const handleTutorialClick = () => {
    if (!onPractice) return;
    const cleaned = cleanNickname(draft);
    const options = createTutorialLaunchOptions({
      grade,
      nickname: cleaned.error === null ? cleaned.value : savedNickname,
    });
    onPractice(options);
  };

  const startDisabled = starting || status !== 'ready';
  const showRecommendTag = tutorialRecommended || Boolean(practiceLabel?.includes('추천'));

  return (
    <section className={`${css.ceramicCard} ${css.launchCard}`} aria-label="새로 시작 준비">
      <div className={css.stageBezel}>
        <div className={css.stageViewport} data-biome={preview.biome} data-tone={lightTheme ? 'day' : 'dark'}>
          <img
            src={preview.src}
            onError={showMapDiagram}
            width={960}
            height={540}
            alt={`${preview.name} 전장 미리보기`}
            className={css.stageImage}
            draggable={false}
          />
          <HomeDioramaCanvas
            grade={grade}
            lightTheme={lightTheme}
            motionMode={motionMode}
            paused={paused}
            onHudChange={setHudState}
            className={css.stageCanvas}
          />

          <div className={css.stageLiveChip}>
            <span className={css.livePulseDot} aria-hidden="true" />
            <span className={css.hideOnMobile}>실시간 전장</span>
            <span className={css.stageLiveWave}>W04</span>
            <span className={css.stageChipSep} aria-hidden="true">·</span>
            <span>{`${grade}학년 · ${preview.name}`}</span>
          </div>

          <div className={css.stageHudChip} aria-hidden="true">
            <span className={css.hudMetric}>
              <span className={css.hudDotTeal} />
              <span>성문 15</span>
            </span>
            <span className={css.hudMetric}>
              <span className={css.hudDotAmber} />
              <span>{`${hudState.gold}G`}</span>
            </span>
          </div>

          <div className={css.stageQuizToast} data-visible={hudState.toastVisible ? 'true' : 'false'} aria-hidden="true">
            <span className={css.quizBadge}>정답</span>
            <span className={css.quizWord}>{`‘${quizPreview.lemma}’`}</span>
            <span className={css.quizReward}>{`+${quizPreview.rewardGold}G · 프리즘 배치`}</span>
          </div>
        </div>

        <div className={css.stageDockBar}>
          <div className={css.stageDockInfo}>
            <span className={css.stageSimTag}>15×9 실전 시뮬레이션</span>
            <span className={css.stageDockCaption}>어휘 정답 › 골드 획득 › 타워 배치·진화</span>
          </div>
          <div className={css.dockBiomeGroup} role="group" aria-label="전장 학년 미리보기 선택">
            {GRADES.map(g => (
              <button
                key={g}
                type="button"
                className={css.dockBiomeBtn}
                data-biome={biomeForGrade(g)}
                aria-pressed={grade === g}
                disabled={starting || !isGradeAvailable(g)}
                onClick={() => onGradeChange(g)}
              >
                <span className={css.dockBiomeDot} aria-hidden="true" />
                <span>{`${g}학년`}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={css.launchBody}>
        <div className={css.launchHead}>
          <h2 className={css.heroTitle}>낱말을 풀고, 타워로 성문을 지켜요</h2>
          <p className={css.readoutCaption} aria-label="선택한 난이도 조건">
            <span className={css.readoutDot} data-tone={DIFFICULTY_DOT_TONES[difficulty]} aria-hidden="true" />
            <span>{readout.parts[0]} · {readout.parts[1]} · {readout.parts[2]}</span>
          </p>
        </div>

        {showHandoff && (
          <div className={css.handoffBanner} role="status" data-tutorial-handoff-banner>
            <span className={css.handoffTag}>튜토리얼 완료</span>
            <p className={css.handoffText}>
              {isEmpty
                ? '닉네임을 적고 학년과 난이도를 고른 뒤 ‘새로 시작’을 눌러 학습을 시작하세요.'
                : '학년과 난이도를 고른 뒤 ‘새로 시작’을 눌러 학습을 시작하세요.'}
            </p>
            <button
              type="button"
              className={css.handoffCloseBtn}
              aria-label="튜토리얼 완료 안내 닫기"
              onClick={() => setHandoffDismissed(true)}
            >
              닫기
            </button>
          </div>
        )}

        <div className={css.controlRow}>
          <div
            className={css.nickCompound}
            data-invalid={showError || undefined}
            data-valid={!isEmpty && check.error === null ? 'true' : undefined}
            data-tutorial-handoff={showHandoff && isEmpty ? 'true' : undefined}
          >
            <input
              ref={inputRef}
              id="landingNickInput"
              aria-label="닉네임"
              aria-describedby={nickErrorText ? 'landingNickStatus' : 'landingNickHint'}
              aria-invalid={showError || undefined}
              className={css.nickInputField}
              value={draft}
              maxLength={24}
              autoComplete="off"
              placeholder="실명 말고 닉네임 (2~12자)"
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={e => {
                composingRef.current = false;
                setDraft(e.currentTarget.value);
              }}
              onChange={e => setDraft(e.target.value)}
              onBlur={() => {
                if (composingRef.current) return;
                if (draft.trim().length > 0) {
                  setTouched(true);
                  const c = cleanNickname(draft);
                  if (c.error === null) {
                    setDraft(c.value);
                    if (c.value !== savedNickname) onCommitNickname(c.value);
                  }
                }
              }}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  applyCurrent();
                }
              }}
            />
            <span className={css.compoundDivider} aria-hidden="true" />
            <button
              type="button"
              className={css.diceBtn}
              onClick={handleRecommend}
            >
              <img src={R6_HOME_ICONS.dice} width={20} height={20} alt="" aria-hidden="true" className={css.diceIcon} />
              <span>랜덤 추천</span>
            </button>
          </div>

          <div className={css.selectGroup} data-tutorial-handoff={showHandoff ? 'true' : undefined}>
            <HomeSelect<`${Grade}`>
              id="landingGradeSelect"
              ariaLabel="학년"
              value={`${grade}`}
              options={gradeOptions}
              disabled={starting}
              onChange={next => onGradeChange(Number(next) as Grade)}
            />

            <HomeSelect<DifficultyId>
              id="landingDiffSelect"
              ariaLabel="난이도"
              value={difficulty}
              options={difficultyOptions}
              disabled={starting}
              align="end"
              onChange={next => onDifficultyChange(next)}
            />
          </div>
        </div>

        <div className={css.statusRow}>
            {/* 닉네임은 순위표에 공개되므로 실명 금지를 늘 보여 준다(2026-12-16 사용자 요청). 오류가 나면 같은 자리를 오류가 대신한다. */}
            {nickErrorText ? (
              <p id="landingNickStatus" role="status" aria-live="polite" className={css.inlineError}>
                {nickErrorText}
              </p>
            ) : (
              <p id="landingNickHint" className={css.inlineMuted}>
                {NICKNAME_PUBLIC_HINT}
              </p>
            )}
            {contentStatusText && (
              <p role="status" aria-live="polite" className={status === 'error' ? css.inlineError : css.inlineMuted}>
                {contentStatusText}
                {status === 'error' && (
                  <button type="button" className={css.inlineRetryBtn} onClick={retry}>
                    다시 불러오기
                  </button>
                )}
              </p>
            )}
            {message && (
              <p className={css.bannerNotice} role="status">
                {message}
              </p>
            )}
        </div>

        <div className={css.ctaStack}>
          <button
            id="newGameBtn"
            type="button"
            className={css.ctaPrimary}
            aria-disabled={startDisabled || undefined}
            aria-busy={starting || undefined}
            onClick={handleNewGameClick}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4.2 2.9a.7.7 0 0 1 1.06-.6l8.2 4.9a.7.7 0 0 1 0 1.2l-8.2 4.9a.7.7 0 0 1-1.06-.6V2.9Z" fill="currentColor" />
            </svg>
            <span>{starting ? '준비 중…' : '새로 시작'}</span>
          </button>
          {onPractice && (
            <button
              id="practiceBtn"
              type="button"
              className={css.ctaSecondary}
              onClick={handleTutorialClick}
            >
              <img src={R6_HOME_ICONS.tutorial} width={22} height={22} alt="" aria-hidden="true" className={css.tutorialIcon} />
              <span>튜토리얼</span>
              {showRecommendTag && <span className={css.tutorialRecTag}>추천</span>}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
