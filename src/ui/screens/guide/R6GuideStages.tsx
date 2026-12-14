import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { Balance } from '../../../contracts/balance';
import { R6_TOWERS, type R6TowerId } from '../../../contracts/balanceV2';
import { correctGoldAt, streakBonusGold } from '../../../domain/run';
import type { R6Runtime } from '../../../domain/r6Balance';
import { evolutionAt } from '../../../domain/r6Towers';
import { levelDamageBP, upgradeCost } from '../../../domain/towers';
import { biomeForGrade, mapThemeLabel } from '../../../game/r6/mapPhase';
import { battleTheme, battleTowerName, battleTowerRole, WEAPON_RANKS } from '../../game/r6Display';
import { LineIcon } from '../../icons/LineIcon';
import { Button, Card, Segmented } from '../../kit';
import { BIOME_MONSTER_LINEUP } from '../home/HomeDioramaEngine';
import css from '../GuideScreen.module.css';
import { GUIDE_UI as U } from './guideCopy';
import {
  coveredPathCellsForSlot,
  ensureGuideBiomeResources,
  ensureGuideMonsters,
  ensureGuideTowerForms,
  GUIDE_DEFAULT_SANDBOX_SLOT,
  hitTestGuideSlot,
  renderGuideFlowStage,
  renderGuideQuizMiniStage,
  renderGuideTowerSandbox,
  type GuideAssets,
  type GuidePlacedTower,
  type StageCoordMapper,
} from './GuideDioramaEngine';
import {
  buildQuizOutcomeSpecs,
  GUIDE_PRACTICE_QUIZZES,
  GUIDE_WAVE_BEATS,
  type GuideWaveBeatId,
  type QuizOutcomeId,
} from './guideModel';
import {
  bindGuideCanvasLoop,
  isOsReducedMotion,
  MATERIAL_LABELS,
  TOWER_ICONS,
  TOWER_LEVEL_STOPS,
  TowerPortraitChip,
  useHoldWhileInside,
  type R6StageCommonProps,
} from './guideStageShared';
import { R6CommandStage, R6SpeciesStage } from './R6GuideEndStages';

export { R6CommandStage, R6SpeciesStage, type R6StageCommonProps };

// =============================================================================
// 1장: 실전 4대 바이옴 4박 인터랙티브 전장 시뮬레이터
// =============================================================================
const INITIAL_FLOW_TOWERS: readonly GuidePlacedTower[] = [
  { slotId: 'garden_u-s08', type: 'rail', level: 6, placedAtMs: 0 },
  { slotId: 'garden_u-s12', type: 'cryo', level: 1, placedAtMs: 0 },
];
const FLOW_BUILD_CYCLE: readonly R6TowerId[] = ['rail', 'mortar', 'cryo'];

export function R6FlowStage({
  balance,
  grade = 3,
  lightTheme = true,
  animate = true,
  highContrastMap = false,
  rowActionRef,
  onActiveRowChange,
}: R6StageCommonProps & { balance: Balance }) {
  const [beat, setBeat] = useState<GuideWaveBeatId>(2);
  const [pinned, setPinned] = useState(false);
  const [placedTowers, setPlacedTowers] = useState<readonly GuidePlacedTower[]>(INITIAL_FLOW_TOWERS);
  const [hoveredSlotId, setHoveredSlotId] = useState<string | null>(null);
  const [bonusGoldCount, setBonusGoldCount] = useState(0);
  const [ready, setReady] = useState(false);
  const [hold, holdHandlers] = useHoldWhileInside();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapperRef = useRef<StageCoordMapper | null>(null);
  const assetsRef = useRef<GuideAssets | null>(null);
  const goldPulseRef = useRef(0);
  const hoveredRef = useRef<string | null>(null);
  const placedRef = useRef(placedTowers);
  const beatRef = useRef(beat);

  useEffect(() => {
    placedRef.current = placedTowers;
    beatRef.current = beat;
  }, [placedTowers, beat]);

  // 우측 카드 클릭 → 좌측 단계 연동 (이벤트 핸들러에서 직접 호출)
  useEffect(() => {
    if (!rowActionRef) return undefined;
    rowActionRef.current = (rowIndex: number) => {
      const mapped: GuideWaveBeatId = rowIndex === 0 ? 0 : rowIndex === 1 ? 1 : 3;
      setBeat(mapped);
      setPinned(true);
    };
    return () => { rowActionRef.current = null; };
  }, [rowActionRef]);

  // 좌측 단계 변경 → 우측 카드 하이라이트
  useEffect(() => {
    const rowIdx = beat === 0 ? 0 : beat === 3 ? 2 : 1;
    onActiveRowChange?.(rowIdx);
  }, [beat, onActiveRowChange]);

  // 자동 순환 (고정되지 않았고 포커스/호버 밖이며 animate=true일 때)
  useEffect(() => {
    if (!animate || pinned || hold || isOsReducedMotion()) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || isOsReducedMotion()) return;
      setBeat(prev => ((prev + 1) % 4) as GuideWaveBeatId);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [animate, pinned, hold]);

  // 실전 전장 자원 적재 및 30fps 렌더링
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return undefined;
    let cancelled = false;
    let cleanupLoop: (() => void) | null = null;

    void ensureGuideBiomeResources(grade, lightTheme).then(async assets => {
      if (cancelled || !assets) return;
      assetsRef.current = assets;
      await Promise.all([
        ensureGuideTowerForms(assets, [
          { type: 'rail', level: 1 },
          { type: 'rail', level: 6 },
          { type: 'mortar', level: 1 },
          { type: 'cryo', level: 1 },
        ]),
        ensureGuideMonsters(BIOME_MONSTER_LINEUP[grade]),
      ]);
      if (cancelled) return;

      const draw = (now: number, activeAnim: boolean) => {
        const mapper = renderGuideFlowStage(canvas, assets, {
          grade,
          lightTheme,
          beat: beatRef.current,
          timeMs: now,
          animate: activeAnim,
          highContrastMap,
          placedTowers: placedRef.current,
          hoveredSlotId: hoveredRef.current,
          goldPulseMs: goldPulseRef.current,
        });
        if (mapper) mapperRef.current = mapper;
      };

      cleanupLoop = bindGuideCanvasLoop(canvas, animate, draw, true);
      setReady(true);
    });

    return () => {
      cancelled = true;
      cleanupLoop?.();
    };
  }, [grade, lightTheme, animate, highContrastMap]);

  // 상태 변경 시 정지 모드에서도 즉시 다시 그리기
  useEffect(() => {
    const canvas = canvasRef.current;
    const assets = assetsRef.current;
    if (!canvas || !assets) return;
    const mapper = renderGuideFlowStage(canvas, assets, {
      grade,
      lightTheme,
      beat,
      timeMs: performance.now(),
      animate,
      highContrastMap,
      placedTowers,
      hoveredSlotId,
      goldPulseMs: goldPulseRef.current,
    });
    if (mapper) mapperRef.current = mapper;
  }, [beat, placedTowers, hoveredSlotId, bonusGoldCount, grade, lightTheme, animate, highContrastMap]);

  const handleCanvasMove = (e: MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitTestGuideSlot(mapperRef.current, e.clientX - rect.left, e.clientY - rect.top);
    if (hoveredRef.current !== hit) {
      hoveredRef.current = hit;
      setHoveredSlotId(hit);
    }
  };

  const handleCanvasClick = (e: MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitTestGuideSlot(mapperRef.current, e.clientX - rect.left, e.clientY - rect.top);
    if (!hit) return;
    setPinned(true);
    if (beat === 0) setBeat(1);
    setPlacedTowers(prev => {
      const exists = prev.some(t => t.slotId === hit);
      if (exists) {
        if (prev.length <= 1) return prev;
        return prev.filter(t => t.slotId !== hit);
      }
      if (prev.length >= 6) return prev;
      const nextType = FLOW_BUILD_CYCLE[prev.length % FLOW_BUILD_CYCLE.length]!;
      return [...prev, { slotId: hit, type: nextType, level: 1, placedAtMs: performance.now() }];
    });
  };

  const normal = balance.difficulties.Normal;
  const firstGold = correctGoldAt(normal, 1);
  const railCost = balance.r6?.base.rail.cost ?? 60;
  const biomeInfo = mapThemeLabel(1, grade);
  const liveGold = balance.run.startGold + bonusGoldCount * firstGold;

  const beatList: readonly (readonly [string, string])[] = [
    [`준비 문제 · 첫 웨이브 ${balance.run.prepAttempts.firstWave}문제`, `정답 +${firstGold}골드`],
    [`빈 받침에 타워를 놓아요 · 클릭해 배치 (${placedTowers.length}기)`, `${battleTowerName(balance, 'rail')} ${railCost}골드`],
    ['타워가 적을 막고 전투 중에도 문제를 풀어요', `처치 +${normal.killGold.regular}~${normal.killGold.boss}골드`],
    [`성문 ${normal.gateHp}/${normal.gateHp} 회복`, `보스 웨이브 +${normal.milestoneSurvivalGold}골드`],
  ];
  const beatReadouts = beatList[beat]!;

  return (
    <div className={css.r6Pane} {...holdHandlers}>
      <div className={css.battleFrame} data-biome={biomeForGrade(grade)} data-tone={lightTheme ? 'light' : 'dark'}>
        <canvas
          ref={canvasRef}
          className={css.battleCanvas}
          data-ready={ready || undefined}
          data-animate={animate}
          data-contrast={highContrastMap}
          data-interactive={hoveredSlotId ? 'pointer' : undefined}
          role="img"
          aria-label={`${biomeInfo.biomeName} 실전 15×9 전장 시연`}
          onMouseMove={handleCanvasMove}
          onMouseLeave={() => {
            hoveredRef.current = null;
            setHoveredSlotId(null);
          }}
          onClick={handleCanvasClick}
        />
        <div className={css.overlayTopBar}>
          <span className={css.overlayChip}>
            <LineIcon name={beat === 0 ? 'hud/gold' : beat === 1 ? 'hud/stat-range' : beat === 2 ? 'hud/enemies' : 'hud/gate'} size={15} />
            <span>{GUIDE_WAVE_BEATS[beat]!.label}</span>
          </span>
          <span className={css.overlayChip}>
            <LineIcon name="hud/gate" size={14} />
            <span>성문 {normal.gateHp}</span>
            <span aria-hidden="true">·</span>
            <LineIcon name="hud/gold" size={14} />
            <span>{liveGold}골드</span>
          </span>
        </div>
        {beat === 1 && (
          <span className={css.overlayHintBottom}>빈 돌 받침을 눌러 타워를 직접 놓아 보세요</span>
        )}
        {beat === 2 && (
          <button
            type="button"
            className={css.overlayActionBtn}
            onClick={() => {
              setPinned(true);
              goldPulseRef.current = performance.now();
              setBonusGoldCount(c => c + 1);
            }}
          >
            <LineIcon name="hud/gold" size={15} />
            <span>정답 +{firstGold}골드 체험</span>
          </button>
        )}
      </div>

      <div className={css.stageFooterBar}>
        <p className={css.stageReadout} aria-live="polite">
          <strong>{beatReadouts[0]}</strong>
          <span>{beatReadouts[1]}</span>
        </p>
        <div className={css.stageMiniControls}>
          <Button
            variant="secondary"
            className={css.miniToolBtn}
            aria-pressed={!pinned}
            onClick={() => setPinned(p => !p)}
          >
            {pinned ? '자동 순환 켜기' : '자동 순환 중'}
          </Button>
          {placedTowers.length !== INITIAL_FLOW_TOWERS.length && (
            <Button
              variant="secondary"
              className={css.miniToolBtn}
              onClick={() => setPlacedTowers(INITIAL_FLOW_TOWERS)}
            >
              배치 초기화
            </Button>
          )}
        </div>
      </div>

      <Segmented<`${GuideWaveBeatId}`>
        label={U.beatGroup}
        className={`${css.wrapTiny} ${css.autoSeg}`}
        options={GUIDE_WAVE_BEATS.map(b => ({ value: `${b.id}`, label: b.label }))}
        value={`${beat}`}
        onChange={v => {
          const next = Number(v) as GuideWaveBeatId;
          setBeat(next);
          setPinned(true);
        }}
      />
    </div>
  );
}

// =============================================================================
// 2장: 라이브 어휘 퀴즈 & 연속 정답 가속 체험실
// =============================================================================
export function R6QuizStage({
  balance,
  grade = 3,
  lightTheme = true,
  animate = true,
  rowActionRef,
  onActiveRowChange,
}: R6StageCommonProps & { balance: Balance }) {
  const outcomes = useMemo(() => buildQuizOutcomeSpecs(balance), [balance]);
  const streakGoal = balance.burning.streak;
  const tier2Goal = balance.burning.tier2?.streak ?? streakGoal * 2;
  const normal = balance.difficulties.Normal;
  const baseGold = correctGoldAt(normal, 1);

  const [selectedOutcome, setSelectedOutcome] = useState<QuizOutcomeId>('correct');
  const [quizIdx, setQuizIdx] = useState(0);
  const [streak, setStreak] = useState(1);
  const [totalGold, setTotalGold] = useState(baseGold);
  const [totalScore, setTotalScore] = useState(normal.correctPt);
  const [feedback, setFeedback] = useState<{ kind: QuizOutcomeId; note: string; inReviewNote: boolean } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const assetsRef = useRef<GuideAssets | null>(null);
  const rewardFlashRef = useRef(0);
  const boostTier: 0 | 1 | 2 = streak >= tier2Goal ? 2 : streak >= streakGoal ? 1 : 0;
  const boostTierRef = useRef<0 | 1 | 2>(boostTier);
  const streakRef = useRef(streak);

  useEffect(() => {
    boostTierRef.current = boostTier;
    streakRef.current = streak;
  }, [boostTier, streak]);

  // 우측 카드 클릭 → 대응 결과로 연동
  useEffect(() => {
    if (!rowActionRef) return undefined;
    rowActionRef.current = (rowIndex: number) => {
      const mapId: QuizOutcomeId = rowIndex === 0 ? 'correct' : rowIndex === 1 ? 'skip' : 'streak';
      setSelectedOutcome(mapId);
      setFeedback(null);
      if (mapId === 'streak') setStreak(streakGoal);
      else if (mapId === 'correct') setStreak(1);
      else setStreak(0);
    };
    return () => { rowActionRef.current = null; };
  }, [rowActionRef, streakGoal]);

  // 미니 3D 타워 전장 렌더링
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return undefined;
    let cancelled = false;
    let cleanupLoop: (() => void) | null = null;

    void ensureGuideBiomeResources(grade, lightTheme).then(async assets => {
      if (cancelled || !assets) return;
      assetsRef.current = assets;
      await Promise.all([
        ensureGuideTowerForms(assets, [
          { type: 'rail', level: 1 },
          { type: 'rail', level: 6 },
          { type: 'rail', level: 12 },
        ]),
        ensureGuideMonsters([BIOME_MONSTER_LINEUP[grade][0]]),
      ]);
      if (cancelled) return;

      cleanupLoop = bindGuideCanvasLoop(canvas, animate, (now, activeAnim) => {
        renderGuideQuizMiniStage(canvas, assets, {
          grade,
          lightTheme,
          streakCount: streakRef.current,
          boostTier: boostTierRef.current,
          timeMs: now,
          animate: activeAnim,
          rewardFlashMs: rewardFlashRef.current,
        });
      });
    });

    return () => {
      cancelled = true;
      cleanupLoop?.();
    };
  }, [grade, lightTheme, animate]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const assets = assetsRef.current;
    if (!canvas || !assets) return;
    renderGuideQuizMiniStage(canvas, assets, {
      grade,
      lightTheme,
      streakCount: streak,
      boostTier,
      timeMs: performance.now(),
      animate,
      rewardFlashMs: rewardFlashRef.current,
    });
  }, [streak, boostTier, grade, lightTheme, animate]);

  const quiz = GUIDE_PRACTICE_QUIZZES[quizIdx % GUIDE_PRACTICE_QUIZZES.length]!;
  const activeSpec = outcomes.find(o => o.id === selectedOutcome) ?? outcomes[0]!;

  const handleOutcomeSelect = (id: QuizOutcomeId) => {
    setSelectedOutcome(id);
    setFeedback(null);
    if (id === 'correct') {
      setStreak(1);
      onActiveRowChange?.(0);
    } else if (id === 'wrong' || id === 'skip') {
      setStreak(0);
      onActiveRowChange?.(1);
    } else {
      setStreak(streakGoal);
      rewardFlashRef.current = performance.now();
      onActiveRowChange?.(2);
    }
  };

  const onAnswerChoice = (choiceIndex: number, stampMs: number) => {
    if (choiceIndex === quiz.answerIndex) {
      const nextStreak = Math.min(tier2Goal, streak + 1);
      const bonus = streakBonusGold(balance, nextStreak);
      const gained = baseGold + bonus;
      setStreak(nextStreak);
      setTotalGold(g => g + gained);
      setTotalScore(s => s + normal.correctPt);
      rewardFlashRef.current = stampMs;
      const outcomeId: QuizOutcomeId = nextStreak >= streakGoal ? 'streak' : 'correct';
      setSelectedOutcome(outcomeId);
      setFeedback({
        kind: outcomeId,
        note: bonus > 0 ? `정답 · +${gained}골드(연속 보너스 +${bonus}) · ${quiz.meaning}` : `정답 · +${gained}골드 · ${quiz.meaning}`,
        inReviewNote: false,
      });
      onActiveRowChange?.(nextStreak >= streakGoal ? 2 : 0);
      setQuizIdx(i => (i + 1) % GUIDE_PRACTICE_QUIZZES.length);
    } else {
      setStreak(0);
      setTotalScore(s => Math.max(0, s + normal.wrongPt));
      setSelectedOutcome('wrong');
      setFeedback({
        kind: 'wrong',
        note: `골드·성문은 그대로예요. 정답은 ‘${quiz.choices[quiz.answerIndex]}’ — ${quiz.meaning}`,
        inReviewNote: true,
      });
      onActiveRowChange?.(1);
    }
  };

  const handleSkip = () => {
    setStreak(0);
    setSelectedOutcome('skip');
    setFeedback({
      kind: 'skip',
      note: `감점 없이 뜻을 확인했어요. 정답은 ‘${quiz.choices[quiz.answerIndex]}’ — ${quiz.meaning}`,
      inReviewNote: true,
    });
    onActiveRowChange?.(1);
  };

  return (
    <div className={css.r6Pane}>
      <Segmented<QuizOutcomeId>
        label={U.outcomeGroup}
        className={css.wrap4}
        options={outcomes.map(o => ({ value: o.id, label: o.label }))}
        value={activeSpec.id}
        onChange={handleOutcomeSelect}
      />

      <div className={css.quizSplitGrid}>
        <div className={css.quizPaper} aria-label="직접 풀어 보는 어휘 체험">
          <div className={css.quizPaperHead}>
            <span className={css.quizBadge}>직접 풀어 보기</span>
            <strong className={css.quizWord}>{quiz.word}</strong>
          </div>
          <p className={css.quizPrompt}>{quiz.prompt}</p>
          <div className={css.quizChoices} role="group" aria-label={U.quizGroup}>
            {quiz.choices.map((text, idx) => (
              <button
                key={text}
                type="button"
                className={css.quizChoiceBtn}
                onClick={e => onAnswerChoice(idx, e.timeStamp)}
              >
                <span className={css.quizKeyNum}>{idx + 1}</span>
                <span>{text}</span>
              </button>
            ))}
          </div>
          <div className={css.quizFootRow}>
            <button type="button" className={css.quizSkipBtn} onClick={handleSkip}>
              모르겠어요 (감점 0점)
            </button>
            <span className={css.quizCounters}>
              <span>누적 {totalGold}골드</span>
              <span aria-hidden="true">·</span>
              <span>{totalScore}점</span>
            </span>
          </div>
        </div>

        <div className={css.quizVisualCol}>
          <div className={css.miniFieldBox} data-boost={boostTier}>
            <canvas ref={canvasRef} className={css.miniFieldCanvas} aria-hidden="true" data-animate={animate} />
            <span className={css.miniFieldBadge}>
              {boostTier === 2
                ? `2단 가속 +${Math.round((balance.burning.tier2?.attackSpeedBP ?? 4000) / 100)}%`
                : boostTier === 1
                  ? `1단 가속 +${Math.round(balance.burning.attackSpeedBP / 100)}%`
                  : '기본 공격 속도'}
            </span>
          </div>

          <div className={css.streakMeter} aria-label={`연속 정답 ${streak}칸 중 ${tier2Goal}칸`}>
            <div className={css.streakHead}>
              <span>연속 정답 가속</span>
              <strong>{streak} / {tier2Goal}연속</strong>
            </div>
            <div className={css.streakSlots}>
              {Array.from({ length: tier2Goal }, (_, i) => (
                <span
                  key={i}
                  className={css.streakPip}
                  data-lit={i < streak || undefined}
                  data-milestone={i + 1 === streakGoal || i + 1 === tier2Goal ? 'true' : undefined}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      <Card material="plaque" pad="sm" className={css.hudSim} data-outcome={activeSpec.id}>
        <span className={css.hudRow}>
          <span className={css.hudGold}><LineIcon name="hud/gold" />{activeSpec.goldText}</span>
          <span className={css.hudItem}><LineIcon name="hud/score" />{activeSpec.scoreText}</span>
          <span className={css.hudItem} role="img" aria-label={`연속 정답 ${activeSpec.litCount}/${streakGoal}칸, ${activeSpec.gateNote}`}>
            {Array.from({ length: streakGoal }, (_, i) => (
              <LineIcon key={i} name="status/burn" className={i < activeSpec.litCount ? css.lit : css.unlit} />
            ))}
            <span aria-hidden="true">{activeSpec.gateNote}</span>
          </span>
          {feedback?.inReviewNote && <span className={css.reviewTag}>오답 노트 자동 기록</span>}
        </span>
        <span className={css.hudNote} aria-live="polite">{feedback ? feedback.note : activeSpec.summary}</span>
      </Card>
    </div>
  );
}

// =============================================================================
// 3장: 실전 맵 6종 타워 배치 · 20단계 진화 · 판매 샌드박스
// =============================================================================
export function R6TowerStage({
  runtime,
  balance,
  highContrastMap,
  grade = 3,
  lightTheme = true,
  animate = true,
  rowActionRef,
  onActiveRowChange,
}: R6StageCommonProps & { runtime: R6Runtime; balance: Balance; highContrastMap: boolean }) {
  const [id, setId] = useState<R6TowerId>('rail');
  const [level, setLevel] = useState<number>(1);
  const [slotId, setSlotId] = useState<string>(GUIDE_DEFAULT_SANDBOX_SLOT);
  const [hoveredSlotId, setHoveredSlotId] = useState<string | null>(null);
  const [sellNotice, setSellNotice] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapperRef = useRef<StageCoordMapper | null>(null);
  const assetsRef = useRef<GuideAssets | null>(null);
  const placedAtRef = useRef(0);
  const sellFlashRef = useRef(0);
  const stateRef = useRef({ id, level, slotId, hoveredSlotId, rangeMilli: runtime.rules.towers.rail.rangeMilli });

  const { rules } = runtime;
  const theme = battleTheme(rules);
  const tower = rules.towers[id];
  const rangeCells = tower.rangeMilli / 1000;
  const unlock = Object.entries(rules.unlocks.afterCompletedWave).find(([, towerId]) => towerId === id)?.[0];
  const evo = evolutionAt(level);
  const coveredCount = useMemo(() => coveredPathCellsForSlot(slotId, tower.rangeMilli).length, [slotId, tower.rangeMilli]);

  // 누적 투자 골드 및 판매 환급액(계약 upgradeCost · sellRatioBP 그대로 계산)
  const { investedGold, refundGold, dmgRatioText } = useMemo(() => {
    let invested = tower.cost;
    for (let lv = 1; lv < level; lv++) {
      invested += upgradeCost(balance, id, lv) ?? 0;
    }
    const refund = Math.floor((invested * balance.run.sellRatioBP) / 10000);
    const dmgPct = Math.round(levelDamageBP(balance, level) / 100);
    return { investedGold: invested, refundGold: refund, dmgRatioText: `${dmgPct}%` };
  }, [balance, id, level, tower.cost]);

  useEffect(() => {
    stateRef.current = { id, level, slotId, hoveredSlotId, rangeMilli: tower.rangeMilli };
  }, [id, level, slotId, hoveredSlotId, tower.rangeMilli]);

  // 우측 카드 클릭 → 좌측 샌드박스 연동
  useEffect(() => {
    if (!rowActionRef) return undefined;
    rowActionRef.current = (rowIndex: number) => {
      if (rowIndex === 0) {
        setSlotId(prev => (prev === 'garden_u-s12' ? 'garden_u-s08' : 'garden_u-s12'));
        placedAtRef.current = performance.now();
      } else if (rowIndex === 1) {
        setLevel(prev => (prev < 6 ? 6 : prev < 12 ? 12 : prev < 18 ? 18 : 1));
        placedAtRef.current = performance.now();
      } else {
        sellFlashRef.current = performance.now();
        setSellNotice(`${theme.towers[id].name} ${level}단계 판매 시 ${refundGold}골드를 돌려받아요.`);
      }
    };
    return () => { rowActionRef.current = null; };
  }, [rowActionRef, id, level, refundGold, theme]);

  // 실전 전장 및 선택 타워 3D 시트 적재 + 렌더링
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return undefined;
    let cancelled = false;
    let cleanupLoop: (() => void) | null = null;

    void ensureGuideBiomeResources(grade, lightTheme).then(async assets => {
      if (cancelled || !assets) return;
      assetsRef.current = assets;
      const monsterTargets = id === 'hangar'
        ? (['elf-special-t1'] as const)
        : ([BIOME_MONSTER_LINEUP[grade][0]] as const);
      await Promise.all([
        ensureGuideTowerForms(assets, [
          { type: id, level },
          ...(id === 'bastion' ? [{ type: 'rail' as const, level: 6 }] : []),
        ]),
        ensureGuideMonsters(monsterTargets),
      ]);
      if (cancelled) return;

      const draw = (now: number, activeAnim: boolean) => {
        const cur = stateRef.current;
        const mapper = renderGuideTowerSandbox(canvas, assets, {
          grade,
          lightTheme,
          towerId: cur.id,
          level: cur.level,
          rangeMilli: cur.rangeMilli,
          slotId: cur.slotId,
          hoveredSlotId: cur.hoveredSlotId,
          timeMs: now,
          animate: activeAnim,
          highContrastMap,
          placedAtMs: placedAtRef.current,
          sellFlashMs: sellFlashRef.current,
        });
        if (mapper) mapperRef.current = mapper;
      };

      cleanupLoop = bindGuideCanvasLoop(canvas, animate, draw, true);
      setReady(true);
    });

    return () => {
      cancelled = true;
      cleanupLoop?.();
    };
  }, [grade, lightTheme, id, level, animate, highContrastMap]);

  // 슬롯/호버 변경 시 정지 모드에서도 즉시 갱신
  useEffect(() => {
    const canvas = canvasRef.current;
    const assets = assetsRef.current;
    if (!canvas || !assets) return;
    const mapper = renderGuideTowerSandbox(canvas, assets, {
      grade,
      lightTheme,
      towerId: id,
      level,
      rangeMilli: tower.rangeMilli,
      slotId,
      hoveredSlotId,
      timeMs: performance.now(),
      animate,
      highContrastMap,
      placedAtMs: placedAtRef.current,
      sellFlashMs: sellFlashRef.current,
    });
    if (mapper) mapperRef.current = mapper;
  }, [slotId, hoveredSlotId, sellNotice, grade, lightTheme, id, level, tower.rangeMilli, animate, highContrastMap]);

  const handleCanvasMove = (e: MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitTestGuideSlot(mapperRef.current, e.clientX - rect.left, e.clientY - rect.top);
    if (hoveredSlotId !== hit) setHoveredSlotId(hit);
  };

  const handleCanvasClick = (e: MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitTestGuideSlot(mapperRef.current, e.clientX - rect.left, e.clientY - rect.top);
    if (!hit) return;
    setSlotId(hit);
    setSellNotice(null);
    placedAtRef.current = performance.now();
    onActiveRowChange?.(0);
  };

  const selectLevel = (nextLevel: number, stampMs: number) => {
    setLevel(nextLevel);
    setSellNotice(null);
    placedAtRef.current = stampMs;
    onActiveRowChange?.(1);
  };

  const biomeInfo = mapThemeLabel(1, grade);

  return (
    <div className={css.r6Pane}>
      <Segmented<R6TowerId>
        label={U.r6TowerGroup}
        className={css.towerOptions}
        options={R6_TOWERS.map(value => ({
          value,
          label: (
            <>
              <TowerPortraitChip type={value} level={value === id ? level : 1} size={22} />
              <span>{theme.towers[value].name}</span>
            </>
          ),
        }))}
        value={id}
        onChange={next => {
          setId(next);
          setSellNotice(null);
          placedAtRef.current = performance.now();
        }}
      />

      <div className={css.sandboxFrame} data-biome={biomeForGrade(grade)} data-tone={lightTheme ? 'light' : 'dark'}>
        <canvas
          ref={canvasRef}
          className={css.battleCanvas}
          data-ready={ready || undefined}
          data-animate={animate}
          data-contrast={highContrastMap}
          data-interactive={hoveredSlotId ? 'pointer' : undefined}
          role="img"
          aria-label={`${biomeInfo.biomeName}에서 ${theme.towers[id].name} 사거리와 진화 시연`}
          onMouseMove={handleCanvasMove}
          onMouseLeave={() => setHoveredSlotId(null)}
          onClick={handleCanvasClick}
        />
        <div className={css.overlayTopBar}>
          <span className={css.overlayChip}>
            <LineIcon name={TOWER_ICONS[id]} size={15} />
            <span>{theme.towers[id].name} {level}단계 · {MATERIAL_LABELS[evo.weapon]}</span>
          </span>
          <span className={css.overlayChip}>
            <span>사거리 {rangeCells}칸 · 길 {coveredCount}칸</span>
          </span>
        </div>
        <span className={css.overlayHintBottom}>다른 받침을 눌러 사거리 효율을 비교해 보세요</span>
      </div>

      <div className={css.sandboxControlRow}>
        <div role="radiogroup" aria-label={U.levelGroup} className={css.levelBar}>
          {TOWER_LEVEL_STOPS.map(lv => (
            <button
              key={lv}
              type="button"
              role="radio"
              aria-checked={level === lv}
              className={css.levelBtn}
              onClick={e => selectLevel(lv, e.timeStamp)}
            >
              {lv}단계
            </button>
          ))}
        </div>
        <Button
          variant="secondary"
          className={css.sellDemoBtn}
          onClick={() => {
            sellFlashRef.current = performance.now();
            setSellNotice(`누적 ${investedGold}골드 투자 → 판매 시 ${refundGold}골드 환급`);
            onActiveRowChange?.(2);
          }}
        >
          <LineIcon name="hud/gold" size={15} />
          <span>판매 +{refundGold}</span>
        </Button>
      </div>

      <p className={css.stageReadout} aria-live="polite">
        <strong>
          {theme.towers[id].name} · {tower.cost}골드 · 공격력 {dmgRatioText} · {unlock ? `${unlock}웨이브 후 열림` : '기본 타워'}
        </strong>
        <span>{sellNotice ?? battleTowerRole(balance, id)}</span>
      </p>

      <ol className={css.weaponStages} aria-label="무기 단계">
        {WEAPON_RANKS.map((rank, index) => {
          const weapon = theme.weapon(id, rank);
          const atLevel = rules.levels.weaponAt[index]!;
          const isActive = evo.weapon === index;
          return (
            <li key={rank} className={css.weaponStageItem} data-active={isActive || undefined}>
              <button
                type="button"
                className={css.weaponStageBtn}
                aria-pressed={isActive}
                onClick={e => selectLevel(atLevel, e.timeStamp)}
              >
                <span className={css.weaponStageMeta}>{atLevel}단계 · 무기 {index + 1}</span>
                <strong className={css.weaponStageName}>{weapon.name}</strong>
                <span className={css.weaponStageDesc}>{weapon.summary}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}


