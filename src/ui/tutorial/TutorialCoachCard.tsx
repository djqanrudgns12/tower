import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameView } from '../../application/view';
import type { Balance } from '../../contracts/balance';
import type { R6TowerId } from '../../contracts/balanceV2';
import type { TutorialHudMetricId, TutorialStepId } from '../../contracts/tutorial';
import { BattleTowerPortrait } from '../game/BattleTowerPortrait';
import {
  buildTutorialHudMetrics,
  buildTutorialTowers,
  TUTORIAL_CORE_LOOP,
  TUTORIAL_TOTAL_CHAPTERS,
  type TutorialPreferSide,
  type TutorialStepSpec,
} from './tutorialModel';
import type { ViewportRect } from './useSpotlightRect';
import css from './TutorialSpotlight.module.css';

interface ProgressBarProps {
  readonly step: TutorialStepSpec;
  readonly onSkip: () => void;
}

export function TutorialProgressBar({ step, onSkip }: ProgressBarProps) {
  return (
    <div className={css.progressBar} role="status" aria-live="polite" data-tutorial-progress>
      <span className={css.progressBadge}>
        <span className={css.progressDotLive} aria-hidden="true" />
        <span>튜토리얼</span>
      </span>
      <span className={css.progressPips} aria-hidden="true">
        {Array.from({ length: TUTORIAL_TOTAL_CHAPTERS }, (_, i) => {
          const ch = i + 1;
          const state = ch < step.chapter ? 'done' : ch === step.chapter ? 'active' : 'todo';
          return <span key={ch} className={css.progressPip} data-state={state} />;
        })}
      </span>
      <span className={css.progressText}>
        {step.chapter}/{TUTORIAL_TOTAL_CHAPTERS} · {step.chapterTitle}
      </span>
      <button type="button" className={css.progressSkipBtn} onClick={onSkip}>
        연습 건너뛰기
      </button>
    </div>
  );
}

interface CoachCardProps {
  readonly step: TutorialStepSpec;
  readonly view: GameView;
  readonly balance: Balance;
  readonly icons: Record<string, string>;
  readonly remaining: number;
  readonly spotlightRect: ViewportRect | null;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly activeMetric: TutorialHudMetricId;
  readonly onSelectMetric: (id: TutorialHudMetricId) => void;
  readonly activeTower: R6TowerId;
  readonly onSelectTower: (id: R6TowerId) => void;
  readonly canGoPrev: boolean;
  readonly onPrev: () => void;
  readonly onNextAck: () => void;
  readonly fallbackNextLabel?: string | null | undefined;
  readonly onFinishEarly?: (() => void) | undefined;
  readonly recoveryNotice?: string | null | undefined;
  readonly nudgePhase: 'a' | 'b' | undefined;
}

interface CardPos {
  readonly left: number;
  readonly top: number;
}

function overlapArea(a: { left: number; top: number; right: number; bottom: number }, b: ViewportRect): number {
  const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return x * y;
}

function computeCardPosition(
  spotlight: ViewportRect | null,
  viewport: { readonly width: number; readonly height: number },
  preferSide: TutorialPreferSide,
  cardW: number,
  cardH: number,
): CardPos {
  const margin = 12;
  const topSafe = 58;
  const gap = 14;
  const vw = viewport.width;
  const vh = viewport.height;
  const clampX = (x: number) => Math.max(margin, Math.min(vw - cardW - margin, x));
  const clampY = (y: number) => Math.max(topSafe, Math.min(vh - cardH - margin, y));

  if (!spotlight) {
    return { left: clampX((vw - cardW) / 2), top: clampY((vh - cardH) / 2) };
  }

  const sides: Record<'top' | 'bottom' | 'left' | 'right', { left: number; top: number; fits: boolean }> = {
    top: {
      left: clampX(spotlight.left + spotlight.width / 2 - cardW / 2),
      top: spotlight.top - cardH - gap,
      fits: spotlight.top - cardH - gap >= topSafe,
    },
    bottom: {
      left: clampX(spotlight.left + spotlight.width / 2 - cardW / 2),
      top: spotlight.bottom + gap,
      fits: spotlight.bottom + gap + cardH <= vh - margin,
    },
    left: {
      left: spotlight.left - cardW - gap,
      top: clampY(spotlight.top + Math.min(24, spotlight.height * 0.15)),
      fits: spotlight.left - cardW - gap >= margin,
    },
    right: {
      left: spotlight.right + gap,
      top: clampY(spotlight.top + Math.min(24, spotlight.height * 0.15)),
      fits: spotlight.right + gap + cardW <= vw - margin,
    },
  };

  const orderMap: Record<TutorialPreferSide, readonly ('top' | 'bottom' | 'left' | 'right')[]> = {
    top: ['top', 'bottom', 'left', 'right'],
    bottom: ['bottom', 'right', 'top', 'left'],
    left: ['left', 'bottom', 'top', 'right'],
    right: ['right', 'left', 'bottom', 'top'],
    auto: ['bottom', 'top', 'left', 'right'],
  };
  const order = orderMap[preferSide];

  // 1순위: 뷰포트 안전 영역 안에 완전히 들어오면서 스포트라이트와 전혀 겹치지 않는 방향
  for (const dir of order) {
    const c = sides[dir];
    if (!c.fits) continue;
    const box = { left: c.left, top: c.top, right: c.left + cardW, bottom: c.top + cardH };
    if (overlapArea(box, spotlight) <= 1) {
      return { left: c.left, top: c.top };
    }
  }

  // 2순위: 뷰포트에 보정 배치했을 때 스포트라이트 겹침 면적이 가장 작은 방향
  let best = { left: clampX((vw - cardW) / 2), top: clampY(vh - cardH - margin), area: Number.POSITIVE_INFINITY };
  for (const dir of order) {
    const raw = sides[dir];
    const left = clampX(raw.left);
    const top = clampY(raw.top);
    const area = overlapArea({ left, top, right: left + cardW, bottom: top + cardH }, spotlight);
    if (area < best.area) {
      best = { left, top, area };
    }
  }
  return { left: best.left, top: best.top };
}

/**
 * 단계별 설명 · 대화형 서브패널(HUD 4탭 / 타워 6종 도감) · 충돌 회피 배치 코치 카드.
 * 8단계(battle-live)에서는 전장을 가리지 않는 상단 플로팅 배너로 전환한다.
 */
export function TutorialCoachCard({
  step,
  view,
  balance,
  icons,
  remaining,
  spotlightRect,
  viewport,
  activeMetric,
  onSelectMetric,
  activeTower,
  onSelectTower,
  canGoPrev,
  onPrev,
  onNextAck,
  fallbackNextLabel,
  onFinishEarly,
  recoveryNotice,
  nudgePhase,
}: CoachCardProps) {
  const cardRef = useRef<HTMLElement>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<CardPos>({ left: 24, top: 72 });
  const isCompactViewport = viewport.width <= 960 || viewport.height <= 680;
  const isWideStep = step.id === 'armory-showcase' || step.id === 'hud-metrics';

  const metrics = step.id === 'hud-metrics' ? buildTutorialHudMetrics(view, balance) : null;
  const towers = step.id === 'armory-showcase' ? buildTutorialTowers(balance) : null;
  const selectedMetric = metrics?.find(m => m.id === activeMetric) ?? metrics?.[0] ?? null;
  const selectedTower = towers?.find(t => t.id === activeTower) ?? towers?.[0] ?? null;

  useLayoutEffect(() => {
    if (step.interaction === 'live') return;
    const el = cardRef.current;
    const w = el ? el.offsetWidth : (isWideStep ? 450 : 390);
    const h = el ? el.offsetHeight : 220;
    const next = computeCardPosition(spotlightRect, viewport, step.preferSide, w, h);
    setPos(prev => (Math.abs(prev.left - next.left) < 0.75 && Math.abs(prev.top - next.top) < 0.75 ? prev : next));
  }, [step.id, step.interaction, step.preferSide, spotlightRect, viewport, activeMetric, activeTower, isWideStep, view.question?.feedback?.result, recoveryNotice]);

  // 'ack' 단계(시작하기 / 다음으로 / 타워 세워 보기)에서는 CTA 버튼에 자연스럽게 키보드 포커스를 둔다.
  useEffect(() => {
    if (step.interaction !== 'ack') return;
    const id = requestAnimationFrame(() => ctaRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [step.id, step.interaction]);

  // 8단계 실전 체험: 블러 없이 상단 슬림 배너로 전투와 문제 풀이를 동시에 즐기게 둔다.
  if (step.interaction === 'live') {
    const burningActive = view.burningSecondsLeft > 0;
    return (
      <section
        className={css.liveBanner}
        role="region"
        aria-label="튜토리얼 실전 체험 안내"
        data-tutorial-step={step.id}
      >
        <div className={css.liveMain}>
          <div className={css.liveTitleRow}>
            <h2 className={css.liveTitle}>{step.title}</h2>
            <span className={css.liveRemainBadge}>
              {burningActive ? `연속 보너스 ${view.burningSecondsLeft}초` : `남은 적 ${remaining}마리`}
            </span>
          </div>
          <p className={css.liveBody}>{step.body}</p>
        </div>
        {onFinishEarly && (
          <button type="button" className={css.liveFinishBtn} onClick={onFinishEarly}>
            튜토리얼 마치기
          </button>
        )}
      </section>
    );
  }

  // 2단계 문제 풀이 상태에 따라 힌트 문구와 톤을 실시간 갱신한다.
  let dynamicHint = step.actionHint ?? null;
  let hintTone: 'default' | 'success' | 'warn' = 'default';
  if (recoveryNotice) {
    dynamicHint = recoveryNotice;
    hintTone = 'warn';
  } else if (step.id === 'quiz-try' && view.question?.feedback) {
    if (view.question.feedback.result === 'correct') {
      const gainedGold = view.question.reward?.gold ?? view.stakes.correctGold;
      dynamicHint = `정답이에요. 골드 +${gainedGold}와 점수를 받았어요. 잠시 뒤 다음 안내로 이어져요.`;
      hintTone = 'success';
    } else {
      dynamicHint = '해설을 읽고 ‘다음 문제’를 눌러 보세요. 틀려도 기본 골드로 타워를 세울 수 있어요.';
      hintTone = 'warn';
    }
  }

  const showAckButton = step.interaction === 'ack' && Boolean(step.ctaLabel);
  const showFallbackButton = step.interaction === 'action' && Boolean(fallbackNextLabel);

  return (
    <section
      ref={cardRef}
      className={css.coachCard}
      role="region"
      aria-label="튜토리얼 안내"
      data-tutorial-step={step.id}
      data-wide={isWideStep && !isCompactViewport ? 'true' : undefined}
      data-compact={isCompactViewport ? 'true' : undefined}
      data-nudge={nudgePhase}
      style={{ left: pos.left, top: pos.top }}
    >
      <div className={css.coachHead}>
        <span className={css.coachKicker}>{step.kicker}</span>
        {step.interaction === 'action' && (
          <span className={css.coachActionTag}>직접 눌러 체험</span>
        )}
      </div>

      <h2 className={css.coachTitle}>{step.title}</h2>
      <p className={css.coachBody}>{step.body}</p>

      {step.id === 'welcome-field' && (
        <div className={css.loopStrip} aria-label="게임 진행 3단계">
          {TUTORIAL_CORE_LOOP.map(item => (
            <div key={item.num} className={css.loopStep}>
              <span className={css.loopNum}>{item.num}</span>
              <span className={css.loopLabel}>{item.label}</span>
              <span className={css.loopSub}>{item.sub}</span>
            </div>
          ))}
        </div>
      )}

      {step.id === 'hud-metrics' && metrics && selectedMetric && (
        <>
          <div className={css.metricTabs} role="tablist" aria-label="지휘 명판 항목 선택">
            {metrics.map(m => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={m.id === selectedMetric.id}
                className={css.metricTab}
                onClick={() => onSelectMetric(m.id)}
              >
                <span>{m.label.replace('보유 ', '').replace('누적 ', '').replace(' 내구도', '')}</span>
                <span className={css.metricVal}>{m.value}</span>
              </button>
            ))}
          </div>
          <div className={css.metricPanel} role="tabpanel" aria-label={selectedMetric.label}>
            <div className={css.metricPanelHead}>
              <span className={css.metricPanelTitle}>{selectedMetric.label}</span>
              <span className={css.metricPanelValue}>{selectedMetric.value}</span>
            </div>
            <p className={css.metricPanelText}>{selectedMetric.summary}</p>
            <p className={css.metricPanelText}>{selectedMetric.howToGain}</p>
          </div>
        </>
      )}

      {step.id === 'armory-showcase' && towers && selectedTower && (
        <>
          <div className={css.towerGrid} role="tablist" aria-label="타워 6종 미리보기">
            {towers.map(t => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={t.id === selectedTower.id}
                data-locked={t.unlockWave !== null ? 'true' : undefined}
                className={css.towerChip}
                onClick={() => onSelectTower(t.id)}
              >
                <span className={css.towerArtBox} aria-hidden="true">
                  <BattleTowerPortrait type={t.id} icons={icons} size={34} />
                </span>
                <span className={css.towerChipName}>{t.name}</span>
                <span className={css.towerChipMeta}>
                  {t.unlockWave !== null ? `${t.unlockWave}W 해금` : `${t.cost}G`}
                </span>
              </button>
            ))}
          </div>
          <div className={css.towerDetailBox} role="tabpanel" aria-label={`${selectedTower.name} 설명`}>
            <div className={css.towerDetailHead}>
              <span className={css.towerDetailName}>
                {selectedTower.name} · {selectedTower.cost}G
              </span>
              <span className={css.towerTagRow}>
                {selectedTower.tags.map(tag => (
                  <span key={tag} className={css.towerTag}>{tag}</span>
                ))}
              </span>
            </div>
            <p className={css.metricPanelText}>{selectedTower.detail}</p>
            <p className={css.towerEvolveNote}>
              모든 타워는 최대 Lv20까지 강화되며 Lv6·12·18에 무기 단계(II~IV)가 진화해요.
            </p>
          </div>
        </>
      )}

      {dynamicHint && (
        <p className={css.coachHint} data-tone={hintTone} role="status">
          {dynamicHint}
        </p>
      )}

      {(canGoPrev || showAckButton || showFallbackButton) && (
        <div className={css.coachFooter}>
          {canGoPrev && (
            <button type="button" className={css.coachBtnSecondary} onClick={onPrev}>
              이전
            </button>
          )}
          {showAckButton && (
            <button
              ref={ctaRef}
              type="button"
              className={css.coachBtnPrimary}
              onClick={onNextAck}
            >
              {step.ctaLabel}
            </button>
          )}
          {showFallbackButton && (
            <button
              ref={ctaRef}
              type="button"
              className={css.coachBtnPrimary}
              onClick={onNextAck}
            >
              {fallbackNextLabel}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function isTutorialAckStep(step: TutorialStepId): boolean {
  return step === 'welcome-field' || step === 'hud-metrics' || step === 'armory-showcase';
}
