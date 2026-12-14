import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import type { GameView, TowerView } from '../../application/view';
import type { Balance, TowerId } from '../../contracts/balance';
import type { R6TowerId } from '../../contracts/balanceV2';
import type { MapConfig } from '../../contracts/maps';
import type {
  TutorialFinishAction,
  TutorialHudMetricId,
  TutorialMode,
  TutorialStepId,
} from '../../contracts/tutorial';
import type { FieldSelection, FieldView } from '../../game/bridge';
import { upgradeCost } from '../game/evolution';
import { FreePracticeBar } from './FreePracticeBar';
import { TutorialCoachCard, TutorialProgressBar } from './TutorialCoachCard';
import { TutorialCompleteModal } from './TutorialCompleteModal';
import {
  getTutorialStep,
  nextAckStep,
  prevTutorialStep,
  RECOMMENDED_TUTORIAL_SLOT_ID,
  resolveTutorialTransition,
} from './tutorialModel';
import { TutorialPointer } from './TutorialPointer';
import { TutorialSpotlight } from './TutorialSpotlight';
import { useSpotlightRect, type SpotlightTargetSpec } from './useSpotlightRect';
import css from './TutorialSpotlight.module.css';

interface Props {
  readonly mode: TutorialMode;
  readonly runGrade: number;
  readonly view: GameView;
  readonly balance: Balance;
  readonly map: MapConfig;
  readonly icons: Record<string, string>;
  readonly remaining: number;
  readonly selection: FieldSelection;
  readonly armed: TowerId | null;
  readonly selectedTower: TowerView | null;
  readonly dragging: boolean;
  readonly paused: boolean;
  readonly reducedMotion: boolean;
  readonly lightGraphics: boolean;
  readonly fieldRef: RefObject<HTMLDivElement | null>;
  readonly camera: FieldView;
  readonly onStepChange: (step: TutorialStepId | null, completed: boolean) => void;
  readonly onFinish: (action: TutorialFinishAction) => void;
}

/**
 * 튜토리얼 전용 세션 최상위 오케스트레이터.
 * - guided 모드: 8장(10세부 단계) 스포트라이트 블러 + 애니메이션 포인터 + 코치 카드 + 완료 분기 모달
 * - free-practice 모드: 블러 없이 자유롭게 연습하며 상단에 '튜토리얼 다시 보기' / '실제 플레이 하러 가기' 바 유지
 */
export function TutorialSessionLayer({
  mode,
  runGrade,
  view,
  balance,
  map,
  icons,
  remaining,
  selection,
  armed,
  selectedTower,
  dragging,
  paused,
  reducedMotion,
  lightGraphics,
  fieldRef,
  camera,
  onStepChange,
  onFinish,
}: Props) {
  const [stepId, setStepId] = useState<TutorialStepId>('welcome-field');
  const [completed, setCompleted] = useState(false);
  const [activeMetric, setActiveMetric] = useState<TutorialHudMetricId>('gold');
  const [activeTower, setActiveTower] = useState<R6TowerId>('rail');
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [nudgeCount, setNudgeCount] = useState(0);

  // 게임 실시간 상태 변화에 맞춰 튜토리얼 단계를 렌더 시점에 결정적으로 동기화한다(effect 연쇄 렌더 방지).
  if (mode === 'guided' && !completed) {
    const transition = resolveTutorialTransition(stepId, {
      phase: view.phase,
      armed,
      dragging,
      towers: view.towers,
      selectedTowerId: selectedTower?.id ?? null,
      completedWave: view.completedWave,
      endReason: view.endReason,
    });
    if (transition.completed) {
      setCompleted(true);
      setRecoveryNotice(null);
    } else if (transition.step !== stepId) {
      setStepId(transition.step);
      setRecoveryNotice(transition.recoveryNotice);
    }
  }

  // GameScreen(전장 가이드·경로 미리보기·핫키 제어)에 현재 단계를 동기화한다.
  useEffect(() => {
    if (mode !== 'guided') {
      onStepChange(null, false);
      return;
    }
    onStepChange(completed ? null : stepId, completed);
  }, [mode, stepId, completed, onStepChange]);

  const stepSpec = useMemo(() => getTutorialStep(stepId), [stepId]);
  const builtTower = selectedTower ?? view.towers[0] ?? null;
  const builtSlotId = builtTower?.slotId;
  const questionFeedbackResult = view.question?.feedback?.result ?? null;

  // 골드 부족으로 강화할 수 없는 예외 상황에서도 절대 막히지 않도록 안전 폴백 버튼을 제공한다.
  const cannotAffordUpgrade = useMemo(() => {
    if (stepId !== 'upgrade-action' || !builtTower) return false;
    const cost = upgradeCost(balance, builtTower.type, builtTower.level);
    return cost === null || view.gold < cost;
  }, [stepId, builtTower, balance, view.gold]);

  // 현재 단계·드래그·팝업 상태에 따른 스포트라이트 컷아웃 대상 계산
  const targetSpec: SpotlightTargetSpec = useMemo(() => {
    if (mode !== 'guided' || completed || paused || !stepSpec.blurScrim) {
      return { kind: 'none' };
    }
    switch (stepId) {
      case 'welcome-field':
        return { kind: 'dom', selector: '[data-tutorial-target="battlefield"]', pad: 6 };
      case 'quiz-try':
        return { kind: 'dom', selector: '[data-tutorial-target="quiz-panel"]', pad: 8 };
      case 'hud-metrics':
        return { kind: 'dom', selector: '[data-tutorial-target="hud-metrics"]', pad: 8, scrollIntoView: true };
      case 'armory-showcase':
        return { kind: 'dom', selector: '[data-tutorial-target="armory"]', pad: 8, scrollIntoView: true };
      case 'build-select':
        if (dragging) {
          return { kind: 'slot', slotId: RECOMMENDED_TUTORIAL_SLOT_ID, pad: 26 };
        }
        return {
          kind: 'dom',
          selector: '[data-tutorial-target="armory-rail"]',
          fallbackSelector: '[data-tutorial-target="armory"]',
          pad: 8,
          scrollIntoView: true,
        };
      case 'build-place':
        return {
          kind: 'slot',
          slotId: selection.slotId ?? RECOMMENDED_TUTORIAL_SLOT_ID,
          unionSelector: '[data-overlay] [role="group"]',
          pad: 26,
        };
      case 'upgrade-select':
        return builtTower
          ? { kind: 'slot', slotId: builtTower.slotId, pad: 24 }
          : { kind: 'dom', selector: '[data-tutorial-target="battlefield"]', pad: 6 };
      case 'upgrade-action':
        return {
          kind: 'dom',
          selector: '[data-tower-tools]',
          fallbackSelector: '[data-tutorial-target="tower-context"]',
          pad: 10,
          scrollIntoView: true,
        };
      case 'battle-start':
        return {
          kind: 'dom',
          selector: '[aria-label="전투 준비"]',
          fallbackSelector: '[data-tutorial-target="battle-start"]',
          pad: 8,
          scrollIntoView: true,
        };
      case 'battle-live':
        return { kind: 'none' };
    }
  }, [mode, completed, paused, stepSpec.blurScrim, stepId, dragging, selection.slotId, builtTower]);

  // 애니메이션 포인터의 정밀 좌표 대상 계산
  const pointerTarget = useMemo(() => {
    if (mode !== 'guided' || completed || paused) return { selector: undefined, slotId: undefined, dragFrom: undefined };
    switch (stepId) {
      case 'quiz-try':
        if (questionFeedbackResult && questionFeedbackResult !== 'correct') {
          return { selector: '[data-tutorial-target="quiz-panel"] [role="region"][aria-label="문제 해설"] button', slotId: undefined, dragFrom: undefined };
        }
        if (questionFeedbackResult === 'correct') {
          return { selector: undefined, slotId: undefined, dragFrom: undefined };
        }
        return { selector: '[data-tutorial-target="quiz-options"]', slotId: undefined, dragFrom: undefined };
      case 'hud-metrics':
        return { selector: `[data-tutorial-metric="${activeMetric}"]`, slotId: undefined, dragFrom: undefined };
      case 'armory-showcase':
        return {
          selector: `[data-tutorial-tower="${activeTower}"]`,
          slotId: undefined,
          dragFrom: undefined,
        };
      case 'build-select':
        if (dragging) {
          return { selector: undefined, slotId: RECOMMENDED_TUTORIAL_SLOT_ID, dragFrom: undefined };
        }
        return { selector: '[data-tutorial-target="armory-rail"]', slotId: undefined, dragFrom: undefined };
      case 'build-place':
        if (selection.slotId) {
          return { selector: '[data-overlay] [role="group"] button', slotId: undefined, dragFrom: undefined };
        }
        return {
          selector: undefined,
          slotId: RECOMMENDED_TUTORIAL_SLOT_ID,
          dragFrom: '[data-tutorial-target="armory-rail"]',
        };
      case 'upgrade-select':
        return { selector: undefined, slotId: builtSlotId, dragFrom: undefined };
      case 'upgrade-action':
        return { selector: '[data-tower-tools] button[aria-label^="강화"]', slotId: undefined, dragFrom: undefined };
      case 'battle-start':
        return { selector: '[data-tutorial-target="battle-start"]', slotId: undefined, dragFrom: undefined };
      case 'battle-live':
        return { selector: '[data-tutorial-target="quiz-hearth"]', slotId: undefined, dragFrom: undefined };
      default:
        return { selector: undefined, slotId: undefined, dragFrom: undefined };
    }
  }, [mode, completed, paused, stepId, questionFeedbackResult, activeMetric, activeTower, dragging, selection.slotId, builtSlotId]);

  const revisionKey = `${mode}:${stepId}:${completed}:${activeMetric}:${activeTower}:${dragging}:${selection.slotId ?? ''}:${builtTower?.id ?? ''}:${builtTower?.level ?? ''}:${questionFeedbackResult ?? ''}`;

  const measured = useSpotlightRect({
    enabled: mode === 'guided' && !completed && !paused,
    target: targetSpec,
    pointerSelector: pointerTarget.selector,
    pointerSlotId: pointerTarget.slotId,
    dragFromSelector: pointerTarget.dragFrom,
    fieldRef,
    camera,
    map,
    stepKey: stepId,
    revisionKey,
  });

  const handleNextAck = useCallback(() => {
    setRecoveryNotice(null);
    setStepId(cur => nextAckStep(cur));
  }, []);

  const handlePrev = useCallback(() => {
    const prev = prevTutorialStep(stepId);
    if (prev) {
      setRecoveryNotice(null);
      setStepId(prev);
    }
  }, [stepId]);

  const handleOutsideClick = useCallback(() => {
    setNudgeCount(n => n + 1);
  }, []);

  if (paused) return null;

  if (mode === 'free-practice') {
    return (
      <FreePracticeBar
        grade={runGrade}
        onRestartTutorial={() => onFinish('restart')}
        onGoRealPlay={() => onFinish('play')}
      />
    );
  }

  if (completed) {
    return (
      <TutorialCompleteModal
        view={view}
        lightGraphics={lightGraphics}
        onChoose={onFinish}
      />
    );
  }

  const nudgePhase: 'a' | 'b' | undefined = nudgeCount === 0 ? undefined : nudgeCount % 2 === 1 ? 'a' : 'b';
  const measuredForCurrentStep = measured.stepKey === stepId;
  const hideCompactInspectPointer = stepId === 'armory-showcase' && measured.viewport.width <= 680;
  const showPointer =
    measuredForCurrentStep &&
    stepSpec.pointerMode !== 'none' &&
    !hideCompactInspectPointer &&
    !(stepId === 'quiz-try' && questionFeedbackResult === 'correct') &&
    !dragging;

  return (
    <div className={css.layer} data-tutorial-layer data-step={stepId}>
      {stepSpec.blurScrim && (
        <TutorialSpotlight
          stepKey={stepId}
          rect={measured.spotlight}
          viewport={measured.viewport}
          actionStep={stepSpec.interaction === 'action'}
          lightGraphics={lightGraphics}
          nudgePhase={nudgePhase}
          onOutsideClick={handleOutsideClick}
        />
      )}

      <TutorialProgressBar
        step={stepSpec}
        onSkip={() => onFinish('home')}
      />

      {showPointer && (
        <TutorialPointer
          stepKey={stepId}
          mode={selection.slotId && stepId === 'build-place' ? 'click' : stepSpec.pointerMode}
          target={measured.pointer}
          dragFrom={measured.dragFrom}
          reducedMotion={reducedMotion}
        />
      )}

      <TutorialCoachCard
        step={stepSpec}
        view={view}
        balance={balance}
        icons={icons}
        remaining={remaining}
        spotlightRect={measured.spotlight}
        viewport={measured.viewport}
        activeMetric={activeMetric}
        onSelectMetric={setActiveMetric}
        activeTower={activeTower}
        onSelectTower={setActiveTower}
        canGoPrev={prevTutorialStep(stepId) !== null}
        onPrev={handlePrev}
        onNextAck={handleNextAck}
        fallbackNextLabel={cannotAffordUpgrade ? '다음으로 넘어가기' : null}
        onFinishEarly={stepId === 'battle-live' ? () => setCompleted(true) : undefined}
        recoveryNotice={recoveryNotice}
        nudgePhase={nudgePhase}
      />
    </div>
  );
}
