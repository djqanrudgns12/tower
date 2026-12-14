import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { THEME_COLOR_DARK, THEME_COLOR_LIGHT } from '../appMeta';
import type { LocalBalanceVersion } from '../application/balanceSession';
import { consumeEntryUrlPatch } from '../application/entryUrl';
import type { RunController } from '../application/RunController';
import type * as SessionModule from '../application/session';
import type {
  FontScale,
  ReviewDelta,
  ReviewNoteItem,
  Settings,
  VolumeStepBgm,
  VolumeStepSfx,
} from '../application/session';
import type { DifficultyId } from '../contracts/balanceIds';
import type { TutorialFinishAction, TutorialLaunchOptions, TutorialMode } from '../contracts/tutorial';
import { PILOT_TOWERS, prefetchGradeContent, reviewQuestions } from '../content/banks';
import type { RunState } from '../domain/types';
import { cleanNickname } from './copy';
import { enterFullscreen, isAutomatedBrowser, isFullscreen, supportsFullscreen } from './fullscreen';
import { HomeScreen } from './screens/HomeScreen';
import { ScreenErrorBoundary } from './ScreenErrorBoundary';
import { useGradeContent } from './useGradeContent';

type SessionApi = typeof SessionModule;
let sessionModulePromise: Promise<SessionApi> | null = null;
const loadSession = (): Promise<SessionApi> => (sessionModulePromise ??= import('../application/session'));

const loadGameScreen = () => {
  void import('pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css');
  return import('./game/GameScreen');
};
const loadResultScreen = () => import('./screens/ResultScreen');
const loadNoteScreen = () => import('./screens/NoteScreen');

// 판을 끝낼 때 쓰는 결과·오답 노트 청크도 전투 화면과 함께 받아 둔다. 판 도중에 새 판이 배포되어 옛 청크가 404가 되어도
// 종료·결과·노트가 끝까지 열린다(tests/e2e/deploy-cache.spec.ts).
const GameScreen = lazy(() => Promise.all([loadGameScreen(), loadResultScreen(), loadNoteScreen()]).then(([m]) => ({ default: m.GameScreen })));
const ResultScreen = lazy(() => loadResultScreen().then(m => ({ default: m.ResultScreen })));
const NoteScreenRoute = lazy(() =>
  loadNoteScreen().then(m => ({
    default: function NoteScreenRouteInner({
      items,
      grade,
      loading,
      loadError,
      onRetry,
      onBack,
    }: {
      items: readonly ReviewNoteItem[];
      grade: number;
      loading: boolean;
      loadError: boolean;
      onRetry(): void;
      onBack(): void;
    }) {
      return (
        <m.NoteScreen
          entries={m.buildNoteEntries(items, reviewQuestions(grade))}
          loading={loading}
          loadError={loadError}
          onRetry={onRetry}
          onBack={onBack}
        />
      );
    },
  })),
);

const REVIEW_NOTE_STORAGE_KEY = 'vocabulary-td.reviewNote.v2';
function hasStoredReviewNotes(): boolean {
  try {
    const raw = localStorage.getItem(REVIEW_NOTE_STORAGE_KEY);
    return typeof raw === 'string' && raw.length > 20;
  } catch {
    return false;
  }
}

function scheduleIdle(task: () => void, delayMs: number): () => void {
  let idleId: number | null = null;
  const ric = typeof window !== 'undefined'
    ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void })
    : null;
  const timer = setTimeout(() => {
    if (ric?.requestIdleCallback) {
      idleId = ric.requestIdleCallback(task, { timeout: 2500 });
    } else {
      task();
    }
  }, delayMs);
  return () => {
    clearTimeout(timer);
    if (idleId !== null) ric?.cancelIdleCallback?.(idleId);
  };
}

type Screen =
  | { name: 'home'; initialModal?: 'new' | null; focusNickname?: boolean; fromTutorial?: boolean }
  // bestWave: 판을 열 때 읽은 이 기기의 최고 기록(그 판 전까지, 판 안에서 바뀌지 않는다). 연습·기록 없음은 null.
  | { name: 'game'; controller: RunController; practice?: TutorialMode; tutorialGrade?: 3 | 4 | 5 | 6; bestWave?: number | null }
  | { name: 'result'; state: RunState; controller: RunController; reviewDelta: ReviewDelta | null; previousBest: number | null }
  | { name: 'note'; back: Exclude<Screen, { name: 'note' | 'game' }> };

export interface SettingsStore {
  load(): Settings;
  normalize(base: Settings, patch: Partial<Settings>): Settings;
  save(next: Settings): void;
}

function loadInitialSettings(store: SettingsStore): Settings {
  const base = store.load();
  const patch = consumeEntryUrlPatch();
  if (!patch) return base;
  const next = store.normalize(base, patch);
  store.save(next);
  return next;
}

export function App({ settingsStore }: { settingsStore: SettingsStore }) {
  const [settings, setSettings] = useState<Settings>(() => loadInitialSettings(settingsStore));
  const [balanceVersion] = useState<LocalBalanceVersion>(() =>
    import.meta.env.DEV && new URLSearchParams(window.location.search).get('balance') === 'v1' ? '1.0.0' : '2.0.0',
  );
  // 개발 빌드에서만 `?previewMap=<맵 id>`(R3 P3 맵 미리보기)나 `?qaRun=1`(화면 점검 장면)로 전투 화면을 바로 연다.
  // 운영 빌드에서는 이 분기가 통째로 빠진다.
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [message, setMessage] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [sessionMod, setSessionMod] = useState<SessionApi | null>(null);
  const replayAbortRef = useRef<AbortController | null>(null);
  const practicePendingRef = useRef(false);
  useEffect(() => () => { replayAbortRef.current?.abort(); }, []);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let cancelled = false;
    void Promise.all([
      import('../application/mapPreview'),
      import('../application/qaRun'),
    ])
      .then(([mp, qr]) => mp.mapPreviewFromLocation(settings.playerId) ?? qr.qaRunFromLocation())
      .then(controller => {
        if (!controller) return;
        if (cancelled) controller.dispose();
        else setScreen({ name: 'game', controller });
      })
      .catch(() => { if (!cancelled) setMessage('점검 장면을 불러오지 못했어요.'); });
    return () => { cancelled = true; };
  }, [settings.playerId]);

  // 홈 첫 화면 페인트·상호작용이 안정된 뒤 유휴 시간에 전투·세션·오답 노트·결과 청크와 현재 학년 문제은행을 미리 데워 둔다.
  useEffect(() => {
    if (screen.name !== 'home') return;
    return scheduleIdle(() => {
      void loadSession().then(mod => setSessionMod(prev => prev ?? mod)).catch(() => undefined);
      void loadGameScreen().catch(() => undefined);
      void loadNoteScreen().catch(() => undefined);
      void loadResultScreen().catch(() => undefined);
      prefetchGradeContent(settings.lastGrade);
    }, 1500);
  }, [screen.name, settings.lastGrade]);

  // 기록 지우기 뒤 오답 노트 개수를 다시 읽게 App을 다시 그린다(noteItems는 렌더 때 저장소에서 읽는다).
  const [, setNoteTick] = useState(0);

  useEffect(() => { document.documentElement.dataset.font = settings.fontScale; }, [settings.fontScale]);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = settings.lightTheme ? 'light' : 'dark';
    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (metaTheme) metaTheme.content = settings.lightTheme ? THEME_COLOR_LIGHT : THEME_COLOR_DARK;
  }, [settings.lightTheme]);
  // 움직임 단계(full·simple·minimal). CSS는 'minimal'에서 반복·위치 움직임을 멈춘다(ui-rules-v4 §7.3, global.css·kit).
  useEffect(() => { document.documentElement.dataset.motion = settings.motionMode; }, [settings.motionMode]);
  useEffect(() => {
    document.documentElement.dataset.colorblind = settings.colorblindPalette ? 'true' : 'false';
  }, [settings.colorblindPalette]);

  // 교실 수업 중 전역 M키로 즉시 소리를 켜고 끌 수 있다(입력 칸에서는 무시).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if (e.key.toLowerCase() !== 'm') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
      e.preventDefault();
      setSettings(prev => {
        const next = settingsStore.normalize(prev, { soundOn: !prev.soundOn });
        settingsStore.save(next);
        return next;
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsStore]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings(prev => {
      const next = settingsStore.normalize(prev, patch);
      settingsStore.save(next);
      return next;
    });
  }, [settingsStore]);

  const startNew = async (input: { grade: 3 | 4 | 5 | 6; difficulty: DifficultyId; nickname: string }, signal: AbortSignal) => {
    if (settings.autoFullscreen !== false && supportsFullscreen() && !isAutomatedBrowser() && !isFullscreen()) {
      void enterFullscreen();
    }
    const mod = sessionMod ?? await loadSession();
    if (!sessionMod) setSessionMod(mod);
    if (signal.aborted) return;
    const [result, bestWave] = await Promise.all([
      mod.startNewRun(
        {
          ...input,
          balanceVersion,
          playerId: settings.playerId,
          schoolName: '',
          schoolCode: '',
        },
        signal,
      ),
      mod.bestWaveFor(input.grade, input.difficulty, balanceVersion),
    ]);
    if (signal.aborted) { if (result.ok) result.controller.dispose(); return; }
    update({ lastGrade: input.grade, lastDifficulty: input.difficulty, lastNickname: input.nickname });
    if (!result.ok) {
      setMessage(result.message);
      setScreen({ name: 'home' });
      return;
    }
    setMessage(null);
    // 최고 기록 선(prd-r4 §7.2-F): 같은 학년·난이도의 이 기기 기록 중 최고를 판을 열 때 한 번만 읽는다. 읽지 못하면 기록 없음으로 둔다.
    setScreen({ name: 'game', controller: result.controller, bestWave });
  };

  const startPracticeRun = (options?: TutorialLaunchOptions) => {
    if (practicePendingRef.current) return;
    if (settings.autoFullscreen !== false && supportsFullscreen() && !isAutomatedBrowser() && !isFullscreen()) {
      void enterFullscreen();
    }
    const grade: 3 | 4 | 5 | 6 = options?.grade ?? settings.lastGrade;
    // 튜토리얼 완료 후 ‘이어서 연습하기’를 바로 열 수 있도록 선택 학년 문제은행을 백그라운드에서 미리 데운다.
    prefetchGradeContent(grade);
    setMessage(null);
    const launch = (mod: SessionApi) => setScreen({
      name: 'game',
      controller: mod.startTutorialSession(settings.playerId, options ?? { grade, nickname: settings.lastNickname }),
      practice: 'guided',
      tutorialGrade: grade,
    });
    if (sessionMod) {
      launch(sessionMod);
      return;
    }
    practicePendingRef.current = true;
    void loadSession().then(mod => {
      setSessionMod(mod);
      launch(mod);
    }).catch(() => {
      setMessage('연습을 시작하지 못했어요. 다시 시도해 주세요.');
    }).finally(() => {
      practicePendingRef.current = false;
    });
  };

  /** 튜토리얼·자유 연습은 기록·결과 화면 없이 끝난다. 완료 시 실제 플레이(랜딩 학년·난이도 선택) 또는 자유 연습으로 분기한다. */
  const finishPractice = (controller: RunController, action: TutorialFinishAction, tutorialGrade?: 3 | 4 | 5 | 6) => {
    controller.dispose();
    update({ practiceSeen: true });
    const grade: 3 | 4 | 5 | 6 = tutorialGrade ?? settings.lastGrade;
    if (action === 'restart') {
      startPracticeRun();
      return;
    }
    if (action === 'continue-practice') {
      void loadSession()
        .then(mod => mod.startFreePracticeRun({ playerId: settings.playerId, grade, nickname: settings.lastNickname }))
        .then(freeCtrl => {
          setMessage(null);
          setScreen({ name: 'game', controller: freeCtrl, practice: 'free-practice', tutorialGrade: grade });
        })
        .catch(() => {
          setMessage('연습을 시작하지 못했어요. 다시 시도해 주세요.');
          setScreen({ name: 'home' });
        });
      return;
    }
    if (action === 'play') {
      const needsNick = cleanNickname(settings.lastNickname).error !== null;
      setMessage(null);
      setScreen({ name: 'home', fromTutorial: true, focusNickname: needsNick });
      return;
    }
    setScreen({ name: 'home' });
  };

  const restartFromResult = async (config: RunState['config']) => {
    if (replayAbortRef.current) return;
    const ctrl = new AbortController();
    replayAbortRef.current = ctrl;
    setRestarting(true);
    const grade: 3 | 4 | 5 | 6 = config.grade === 4 || config.grade === 5 || config.grade === 6 ? config.grade : 3;
    try {
      await startNew(
        {
          grade,
          difficulty: config.difficulty,
          nickname: config.nickname,
        },
        ctrl.signal,
      );
    } catch {
      if (!ctrl.signal.aborted) {
        setMessage('새 판을 시작하지 못했어요. 다시 시도해 주세요.');
        setScreen({ name: 'home', initialModal: 'new' });
      }
    } finally {
      if (replayAbortRef.current === ctrl) replayAbortRef.current = null;
      if (!ctrl.signal.aborted) setRestarting(false);
    }
  };

  const exitGame = (controller: RunController, reason: 'over' | 'abandon', previousBest: number | null) => {
    const final = structuredClone(controller.state) as RunState;
    // 오답 노트 집계는 판 종료 시점에 만들고, 기록 저장 상태는 결과 화면에서 이어서 구독한다.
    const reviewDelta = controller.getView().reviewDelta;
    controller.dispose();
    setScreen(reason === 'over' ? { name: 'result', state: final, controller, reviewDelta, previousBest } : { name: 'home' });
  };

  const noteSource = screen.name === 'note' ? screen.back : screen;
  const noteGrade = noteSource.name === 'result' ? noteSource.state.config.grade : settings.lastGrade;
  const noteContent = useGradeContent(noteGrade);
  const needReviewNotes = screen.name === 'note' || (screen.name === 'home' && noteContent.status === 'ready' && hasStoredReviewNotes());
  useEffect(() => {
    if (!needReviewNotes || sessionMod) return;
    let active = true;
    void loadSession().then(mod => {
      if (active) setSessionMod(mod);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [needReviewNotes, sessionMod]);
  const noteItems = sessionMod && (screen.name === 'home' || screen.name === 'note') ? sessionMod.reviewNoteItems(noteGrade) : [];
  const protectSession = screen.name === 'game' || screen.name === 'result';

  useEffect(() => {
    const win = window as Window & { __VOCA_PROTECT_SESSION__?: boolean };
    win.__VOCA_PROTECT_SESSION__ = protectSession;
    return () => {
      win.__VOCA_PROTECT_SESSION__ = false;
    };
  }, [protectSession]);

  const activeController = screen.name === 'game' || screen.name === 'result' ? screen.controller : null;
  const resetKey = screen.name === 'game'
    ? `game:${screen.controller.state.config.runId}`
    : screen.name === 'result'
      ? `result:${screen.state.config.runId}`
      : screen.name;

  const renderScreen = () => {
    switch (screen.name) {
      case 'home':
        return (
          <HomeScreen
            balanceVersion={balanceVersion}
            message={message}
            settings={settings}
            initialModal={screen.initialModal ?? null}
            focusNicknameOnMount={screen.focusNickname ?? false}
            fromTutorial={screen.fromTutorial ?? false}
            onOpenNote={() => setScreen({ name: 'note', back: { name: 'home' } })}
            noteCount={noteItems.length}
            onHistoryCleared={() => setNoteTick(t => t + 1)}
            onClearMessage={() => setMessage(null)}
            onStartNew={startNew}
            onPractice={startPracticeRun}
            onSettings={update}
          />
        );
      case 'game':
        return (
          <Suspense fallback={null}>
            <GameScreen
              key={screen.controller.state.config.runId}
              controller={screen.controller}
              towers={PILOT_TOWERS}
              fontScale={settings.fontScale}
              reducedMotion={settings.reducedMotion}
              lightGraphics={settings.lightGraphics === true}
              lightTheme={settings.lightTheme !== false}
              soundOn={settings.soundOn}
              bgmVolume={settings.bgmVolume}
              sfxVolume={settings.sfxVolume}
              highContrastMap={settings.highContrastMap}
              showKeyHints={settings.showKeyHints}
              bestWave={screen.bestWave ?? null}
              onFont={(f: FontScale) => update({ fontScale: f })}
              onSound={(on: boolean) => update({ soundOn: on })}
              onToggleTheme={() => update({ lightTheme: settings.lightTheme === false })}
              onBgmVolume={(bgmVolume: VolumeStepBgm) => update({ bgmVolume })}
              onSfxVolume={(sfxVolume: VolumeStepSfx) => update({ sfxVolume })}
              onExit={reason => (screen.practice ? finishPractice(screen.controller, 'home', screen.tutorialGrade) : exitGame(screen.controller, reason, screen.bestWave ?? null))}
              {...(screen.practice ? { practice: { mode: screen.practice, onFinish: (action: TutorialFinishAction) => finishPractice(screen.controller, action, screen.tutorialGrade) } } : {})}
            />
          </Suspense>
        );
      case 'result':
        return (
          <Suspense fallback={null}>
            <ResultScreen
              state={screen.state}
              controller={screen.controller}
              reviewDelta={screen.reviewDelta}
              previousBest={screen.previousBest}
              lightTheme={settings.lightTheme !== false}
              restarting={restarting}
              onOpenNote={() => setScreen({ name: 'note', back: screen })}
              onAgain={() => { void restartFromResult(screen.state.config); }}
              onHome={() => setScreen({ name: 'home' })}
            />
          </Suspense>
        );
      case 'note':
        return (
          <Suspense fallback={null}>
            <NoteScreenRoute
              items={noteItems}
              grade={noteGrade}
              loading={noteContent.status === 'loading' || noteContent.status === 'unloaded' || !sessionMod}
              loadError={noteContent.status === 'error'}
              onRetry={noteContent.retry}
              onBack={() => setScreen(screen.back)}
            />
          </Suspense>
        );
    }
  };

  return (
    <ScreenErrorBoundary
      resetKey={resetKey}
      controller={activeController}
      onGoHome={() => {
        if (screen.name === 'game') screen.controller.dispose();
        setScreen({ name: 'home' });
      }}
    >
      {renderScreen()}
    </ScreenErrorBoundary>
  );
}
