import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { APP_NAME_EN, APP_NAME_KO, APP_VERSION } from '../../appMeta';
import { DIFFICULTY_IDS, type DifficultyId } from '../../contracts/balanceIds';
import type { HomeRankingTabId, RankingDifficultyFilter, RankingGradeFilter } from '../../contracts/lobby';
import type { TutorialLaunchOptions } from '../../contracts/tutorial';
import type { Settings } from '../../application/session';
import { isGradeAvailable } from '../../content/banks';
import type { LocalBalanceVersion } from '../../application/balanceSession';
import { biomeForGrade } from '../../game/r6/mapPhase';
import { AtelierBackdropCanvas } from './home/AtelierBackdropCanvas';
import { AtelierFooter } from './home/AtelierFooter';
import { LaunchDeck } from './home/LaunchDeck';
import { RankingBoard } from './home/RankingBoard';
import { SteleStudyPanel } from './home/SteleStudyPanel';
import { StudioGovernanceBand } from './home/StudioGovernanceBand';
import type { PolicyTabId } from './home/StudioPolicyModal';
import css from './home/home.module.css';
import { R6_HOME_CREST, R6_HOME_ICONS } from './r6Map';

const loadGuideScreen = () => import('./GuideScreen');
const loadNewGameScreen = () => import('./NewGameScreen');
const loadSettingsModal = () => import('./SettingsModal');
const loadClassroomQrModal = () => import('./home/ClassroomQrModal');
const loadRankingModal = () => import('./home/RankingModal');
const loadStudioPolicyModal = () => import('./home/StudioPolicyModal');

const GuideScreen = lazy(() => loadGuideScreen().then(m => ({ default: m.GuideScreen })));
const NewGameScreen = lazy(() => loadNewGameScreen().then(m => ({ default: m.NewGameScreen })));
const SettingsModal = lazy(() => loadSettingsModal().then(m => ({ default: m.SettingsModal })));
const ClassroomQrModal = lazy(() => loadClassroomQrModal().then(m => ({ default: m.ClassroomQrModal })));
const RankingModal = lazy(() => loadRankingModal().then(m => ({ default: m.RankingModal })));
const StudioPolicyModal = lazy(() => loadStudioPolicyModal().then(m => ({ default: m.StudioPolicyModal })));

type Grade = 3 | 4 | 5 | 6;

type ModalState =
  | null
  | 'new'
  | 'settings'
  | 'guide'
  | 'qr'
  | {
      kind: 'ranking';
      tab: HomeRankingTabId;
      grade: RankingGradeFilter;
      difficulty: RankingDifficultyFilter;
    }
  | {
      kind: 'policy';
      tab: PolicyTabId;
    };

interface Props {
  balanceVersion: LocalBalanceVersion;
  message: string | null;
  settings: Settings;
  initialModal?: 'new' | null;
  focusNicknameOnMount?: boolean;
  /** 튜토리얼 완료 후 ‘실제 플레이 하러 가기’로 돌아왔을 때 학년·난이도 선택 영역을 강조한다. */
  fromTutorial?: boolean;
  /** 오답 노트 화면을 여는 동작. 주지 않으면 오답 노트 버튼을 숨긴다. */
  onOpenNote?(): void;
  /** 오답 노트 버튼에 붙는 낱말 개수. */
  noteCount?: number;
  /** 설정에서 이 기기 기록을 지웠을 때(오답 노트 개수처럼 홈 밖에서 계산한 값을 다시 읽게 한다). */
  onHistoryCleared?(): void;
  onClearMessage(): void;
  onStartNew(input: { grade: Grade; difficulty: DifficultyId; nickname: string }, signal: AbortSignal): Promise<void>;
  onPractice?(options?: TutorialLaunchOptions): void;
  onSettings(patch: Partial<Settings>): void;
}

/**
 * v5 Studio Edition 랜딩 화면:
 * 1) 1280px 4행 수직 축 0px 정렬(플로팅 헤더 · 2열 허브 · 스튜디오 거버넌스 · 4열 공식 푸터)
 * 2) 좌측 0% 하드코딩 SSOT 실시간 전투 디오라마 + 튜토리얼 + 오늘의 낱말
 * 3) 우측 3탭 포디움 · 4~N등 구분선 랭킹 레저(최고 점수·최고 웨이브·내 기록)
 */
export function HomeScreen({
  balanceVersion,
  message,
  settings,
  initialModal = null,
  focusNicknameOnMount = false,
  fromTutorial = false,
  onOpenNote,
  noteCount = 0,
  onHistoryCleared,
  onClearMessage,
  onStartNew,
  onPractice,
  onSettings,
}: Props) {
  const [activeModal, setActiveModal] = useState<ModalState>(initialModal);
  const [rankingTab, setRankingTab] = useState<HomeRankingTabId>('single_score');
  const [refreshTick, setRefreshTick] = useState(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const nickInputRef = useRef<HTMLInputElement>(null);
  const rankingBoardRef = useRef<HTMLElement>(null);
  const startPendingRef = useRef<AbortController | null>(null);

  const selectedGrade: Grade = isGradeAvailable(settings.lastGrade) ? settings.lastGrade : 3;
  const selectedDifficulty: DifficultyId = (DIFFICULTY_IDS as readonly string[]).includes(settings.lastDifficulty)
    ? (settings.lastDifficulty as DifficultyId)
    : 'Normal';
  const selectedBiome = biomeForGrade(selectedGrade);
  const isLight = settings.lightTheme !== false;

  useEffect(() => () => {
    startPendingRef.current?.abort();
  }, []);

  // 첫 화면 안정화 뒤 유휴 시간에 보조 모달 청크를 미리 데워 클릭 시 체감 지연을 없앤다.
  // 오디오(sound.ts)를 포함하는 SettingsModal은 첫 사용자 동작(pointerdown·keydown) 이후에만 불러온다(WP-A6).
  useEffect(() => {
    const ric = typeof window !== 'undefined'
      ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void })
      : null;
    let idleId: number | null = null;
    const warmModals = () => {
      void loadGuideScreen().catch(() => undefined);
      void loadClassroomQrModal().catch(() => undefined);
      void loadRankingModal().catch(() => undefined);
      void loadStudioPolicyModal().catch(() => undefined);
      void loadNewGameScreen().catch(() => undefined);
    };
    const timer = setTimeout(() => {
      if (ric?.requestIdleCallback) idleId = ric.requestIdleCallback(warmModals, { timeout: 3000 });
      else warmModals();
    }, 1800);

    let warmedAudio = false;
    const warmSettingsOnGesture = () => {
      if (warmedAudio) return;
      warmedAudio = true;
      window.removeEventListener('pointerdown', warmSettingsOnGesture);
      window.removeEventListener('keydown', warmSettingsOnGesture);
      void loadSettingsModal().catch(() => undefined);
    };
    window.addEventListener('pointerdown', warmSettingsOnGesture, { passive: true, once: true });
    window.addEventListener('keydown', warmSettingsOnGesture, { once: true });

    return () => {
      clearTimeout(timer);
      if (idleId !== null) ric?.cancelIdleCallback?.(idleId);
      window.removeEventListener('pointerdown', warmSettingsOnGesture);
      window.removeEventListener('keydown', warmSettingsOnGesture);
    };
  }, []);

  useEffect(() => {
    if (focusNicknameOnMount) {
      document.getElementById('launchDeckCard')?.scrollIntoView({
        behavior: settings.reducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });
      nickInputRef.current?.focus();
    } else if (fromTutorial) {
      document.getElementById('launchDeckCard')?.scrollIntoView({
        behavior: settings.reducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });
      requestAnimationFrame(() => {
        document.getElementById('landingGradeSelect')?.focus();
      });
    }
  }, [focusNicknameOnMount, fromTutorial, settings.reducedMotion]);

  const focusNickAfterClose = useRef(false);
  useEffect(() => {
    if (activeModal === null && focusNickAfterClose.current) {
      focusNickAfterClose.current = false;
      nickInputRef.current?.focus();
    }
  }, [activeModal]);

  const executeStart = useCallback(async (confirmedNickname: string) => {
    if (startPendingRef.current) return;
    const ctrl = new AbortController();
    startPendingRef.current = ctrl;
    setStarting(true);
    setStartError(null);
    onClearMessage();
    try {
      await onStartNew(
        {
          grade: selectedGrade,
          difficulty: selectedDifficulty,
          nickname: confirmedNickname,
        },
        ctrl.signal,
      );
    } catch {
      if (!ctrl.signal.aborted) {
        setStartError('시작하지 못했어요. 다시 눌러 주세요.');
      }
    } finally {
      if (!ctrl.signal.aborted) {
        startPendingRef.current = null;
        setStarting(false);
      }
    }
  }, [onClearMessage, onStartNew, selectedDifficulty, selectedGrade]);

  const handleStartPlay = (confirmedNickname: string) => {
    onSettings({ lastNickname: confirmedNickname });
    onClearMessage();
    setStartError(null);
    void executeStart(confirmedNickname);
  };

  const handleTriggerTutorial = (options?: TutorialLaunchOptions) => {
    onClearMessage();
    onPractice?.(options);
  };

  const scrollAndFocus = (elementId: string, focusNick = false) => {
    const target = document.getElementById(elementId);
    target?.scrollIntoView({
      behavior: settings.reducedMotion ? 'auto' : 'smooth',
      block: 'center',
    });
    if (focusNick) {
      nickInputRef.current?.focus({ preventScroll: true });
    }
  };

  return (
    <div className={css.lobbyRoot} data-biome={selectedBiome}>
      <AtelierBackdropCanvas
        grade={selectedGrade}
        lightTheme={isLight}
        motionMode={settings.motionMode}
        className={css.worldBackdrop}
      />

      <div className={css.foreground} inert={activeModal !== null}>
        <header className={css.headerBar}>
          <div className={css.headerInner}>
            <div className={css.brandGroup} title={`${APP_NAME_KO} (${APP_NAME_EN}) v${APP_VERSION}`}>
              <div className={css.crestWrap} aria-hidden="true">
                <img src={R6_HOME_CREST} width={34} height={34} alt="" className={css.crestImg} />
              </div>
              <div className={css.brandText}>
                <h1 className={css.brandTitle}>{APP_NAME_KO}</h1>
                <span className={css.brandSub}>초등 3~6학년 국어 어휘 학습</span>
              </div>
            </div>

            <nav className={css.headerActions} aria-label="상단 도구">
              {onOpenNote && (
                <button
                  id="noteBtn"
                  type="button"
                  className={css.navGhostBtn}
                  aria-label={noteCount > 0 ? `오답 노트 ${noteCount}개` : '오답 노트'}
                  onClick={onOpenNote}
                >
                  <img src={R6_HOME_ICONS.note} width={20} height={20} alt="" aria-hidden="true" className={css.navIconImg} />
                  <span className={css.navLabelWrap}>
                    <span className={css.navLabel}>오답 노트</span>
                    {noteCount > 0 && (
                      <span className={css.navCount} aria-hidden="true">
                        {noteCount > 99 ? '99+' : noteCount}
                      </span>
                    )}
                  </span>
                </button>
              )}
              <button
                id="guideBtn"
                type="button"
                aria-label="사용 설명서"
                className={css.navGhostBtn}
                onPointerEnter={() => { void loadGuideScreen().catch(() => undefined); }}
                onFocus={() => { void loadGuideScreen().catch(() => undefined); }}
                onClick={() => setActiveModal('guide')}
              >
                <img src={R6_HOME_ICONS.lexicon} width={20} height={20} alt="" aria-hidden="true" className={css.navIconImg} />
                <span className={css.navLabel}>사용 설명서</span>
              </button>
              <button
                id="openQrModalBtn"
                type="button"
                aria-label="교실 QR"
                className={css.navGhostBtn}
                onPointerEnter={() => { void loadClassroomQrModal().catch(() => undefined); }}
                onFocus={() => { void loadClassroomQrModal().catch(() => undefined); }}
                onClick={() => setActiveModal('qr')}
              >
                <img src={R6_HOME_ICONS.qr} width={20} height={20} alt="" aria-hidden="true" className={css.navIconImg} />
                <span className={css.navLabel}>교실 QR</span>
              </button>
            </nav>

            <div className={css.headerUtilityZone}>
              <button
                id="settingsBtn"
                type="button"
                aria-label="설정"
                className={css.utilityKeycapBtn}
                onPointerEnter={() => { void loadSettingsModal().catch(() => undefined); }}
                onFocus={() => { void loadSettingsModal().catch(() => undefined); }}
                onClick={() => setActiveModal('settings')}
              >
                <img src={R6_HOME_ICONS.settings} width={20} height={20} alt="" aria-hidden="true" className={css.navIconImg} />
                <span className={css.utilityBtnLabel}>설정</span>
              </button>

              <button
                id="themeToggleBtn"
                type="button"
                className={css.themeToggleBtn}
                aria-label={isLight ? '어두운 화면으로 전환' : '밝은 화면으로 전환'}
                aria-pressed={!isLight}
                title={isLight ? '어두운 화면으로 전환' : '밝은 화면으로 전환'}
                onClick={() => onSettings({ lightTheme: !isLight })}
              >
                <span className={css.themeSegDesk} aria-hidden="true">
                  <span className={css.themeSegChip} data-active={isLight ? 'true' : undefined}>
                    <svg width="16" height="16" viewBox="0 0 24 24">
                      <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="2" />
                      <path
                        d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                  <span className={css.themeSegChip} data-active={!isLight ? 'true' : undefined}>
                    <svg width="15" height="15" viewBox="0 0 24 24">
                      <path
                        d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                </span>

                <span className={css.themeSegCompact} aria-hidden="true">
                  {isLight ? (
                    <svg width="18" height="18" viewBox="0 0 24 24" className={css.themeToggleSvg}>
                      <path
                        d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" className={css.themeToggleSvg}>
                      <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.9" />
                      <path
                        d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                      />
                    </svg>
                  )}
                </span>
              </button>
            </div>
          </div>
        </header>

        <div className={css.pageBody}>
          <main className={css.homeGrid}>
            <div className={css.leftColumn} id="launchDeckCard">
              <LaunchDeck
                balanceVersion={balanceVersion}
                savedNickname={settings.lastNickname}
                grade={selectedGrade}
                difficulty={selectedDifficulty}
                lightTheme={isLight}
                motionMode={settings.motionMode}
                paused={activeModal !== null}
                starting={starting}
                message={startError ?? message}
                tutorialRecommended={!settings.practiceSeen}
                tutorialHandoff={fromTutorial}
                practiceLabel={settings.practiceSeen ? '튜토리얼' : '튜토리얼 추천'}
                inputRef={nickInputRef}
                onGradeChange={next => {
                  setStartError(null);
                  onSettings({ lastGrade: next });
                }}
                onDifficultyChange={next => {
                  setStartError(null);
                  onSettings({ lastDifficulty: next });
                }}
                onCommitNickname={nick => onSettings({ lastNickname: nick })}
                onStartPlay={handleStartPlay}
                onPractice={onPractice ? handleTriggerTutorial : undefined}
              />

              <SteleStudyPanel id="steleStudyPanel" preferredGrade={selectedGrade} />
            </div>

            <RankingBoard
              tab={rankingTab}
              onTabChange={setRankingTab}
              playerId={settings.playerId}
              currentNickname={settings.lastNickname}
              defaultGrade={selectedGrade}
              defaultDifficulty={selectedDifficulty}
              refreshTick={refreshTick}
              reducedMotion={settings.reducedMotion}
              boardRef={rankingBoardRef}
              onOpenDetailModal={initial => setActiveModal({ kind: 'ranking', ...initial })}
            />
          </main>

          <StudioGovernanceBand />
        </div>

        <AtelierFooter
          onFocusPlay={() => scrollAndFocus('launchDeckCard', true)}
          onStartTutorial={onPractice ? () => handleTriggerTutorial() : undefined}
          onOpenRanking={() => setActiveModal({ kind: 'ranking', tab: rankingTab, grade: 'all', difficulty: 'all' })}
          onFocusStudy={() => scrollAndFocus('steleStudyPanel')}
          onOpenNote={onOpenNote}
          onOpenGuide={() => setActiveModal('guide')}
          onOpenQr={() => setActiveModal('qr')}
          onOpenSettings={() => setActiveModal('settings')}
          onOpenPolicy={policyTab => setActiveModal({ kind: 'policy', tab: policyTab })}
        />
      </div>

      {activeModal === 'new' && (
        <Suspense fallback={null}>
          <NewGameScreen
            balanceVersion={balanceVersion}
            settings={settings}
            onBack={() => setActiveModal(null)}
            onEditNickname={() => {
              focusNickAfterClose.current = true;
              setActiveModal(null);
            }}
            onStart={onStartNew}
          />
        </Suspense>
      )}

      {activeModal === 'settings' && (
        <Suspense fallback={null}>
          <SettingsModal
            settings={settings}
            onUpdate={onSettings}
            onHistoryCleared={() => {
              setRefreshTick(t => t + 1);
              onHistoryCleared?.();
            }}
            onClose={() => setActiveModal(null)}
          />
        </Suspense>
      )}

      {activeModal === 'guide' && (
        <Suspense fallback={null}>
          <GuideScreen
            balanceVersion={balanceVersion}
            initialGrade={selectedGrade}
            lightTheme={isLight}
            motionMode={settings.motionMode}
            highContrastMap={settings.highContrastMap}
            onBack={() => {
              setActiveModal(null);
              requestAnimationFrame(() => document.getElementById('guideBtn')?.focus());
            }}
          />
        </Suspense>
      )}

      {activeModal === 'qr' && (
        <Suspense fallback={null}>
          <ClassroomQrModal
            defaultGrade={selectedGrade}
            onClose={() => {
              setActiveModal(null);
              requestAnimationFrame(() => document.getElementById('openQrModalBtn')?.focus());
            }}
          />
        </Suspense>
      )}

      {typeof activeModal === 'object' && activeModal !== null && activeModal.kind === 'ranking' && (
        <Suspense fallback={null}>
          <RankingModal
            initialTab={activeModal.tab}
            initialGrade={activeModal.grade}
            initialDifficulty={activeModal.difficulty}
            playerId={settings.playerId}
            currentNickname={settings.lastNickname}
            onClose={() => setActiveModal(null)}
          />
        </Suspense>
      )}

      {typeof activeModal === 'object' && activeModal !== null && activeModal.kind === 'policy' && (
        <Suspense fallback={null}>
          <StudioPolicyModal
            initialTab={activeModal.tab}
            onClose={() => setActiveModal(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
