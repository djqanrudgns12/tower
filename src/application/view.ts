import type { BranchId, FormId, TowerId } from '../contracts/balance';
import type { OptionId } from '../contracts/questions';
import type { GameContext } from '../domain/context';
import { nextCorrectGold } from '../domain/run';
import { formBranch } from '../domain/towers';
import type { PauseReason, Phase, RunState, RunStats, Tower } from '../domain/types';
import type { ReviewDelta } from '../persistence/reviewNote';

// React가 구독하는 요약. 적 위치처럼 매 틱 바뀌는 값은 넣지 않는다(PRD §13.3).
export interface QuestionView {
  encounterId: number;
  label: string;
  badge: string | null;
  /** 오답 노트 복습 단계로 낸 문제인지(보상·채점은 똑같다). 단계·점수는 보이지 않는다(PRD v0.5 §20.5). */
  isReview: boolean;
  stem: string;
  options: Array<{ id: OptionId; text: string }>;
  chosen: OptionId | 'skipped' | null;
  reward: { pt: number; gold: number } | null;
  feedback: null | {
    result: 'correct' | 'wrong' | 'skipped';
    correctOptionId: OptionId;
    correctText: string;
    explanation: string;
    chosenRationale: string | null;
    secondsLeft: number;
    canNext: boolean;
  };
  wrapup: boolean;
}

export interface TowerView {
  id: number; type: TowerId; slotId: string; level: number; form: FormId; branch: BranchId | null; invested: number;
  /** 설치 직후 되돌리기(undoBuild)를 받을 수 있는 동안 true. 강화하거나 시간이 지나면 false. */
  undoable: boolean;
}

export interface QuestionStakesView {
  correctGold: number;
  correctPt: number;
  wrongPt: number;
}

/** 직전 정답 1건의 뜻·해설 요약(선택형 '직전 정답 뜻' 열람용, 저장 스키마 무변경). */
export interface LastCorrectReview {
  encounterId: number;
  lemma: string;
  answerText: string;
  explanation: string;
}

export interface GameView {
  phase: Phase;
  wave: number;
  completedWave: number;
  endedAtWave: number | null;
  endReason: RunState['endReason'];
  gateHp: number;
  gateMaxHp: number;
  gold: number;
  pt: number;
  pause: PauseReason[];
  burningSecondsLeft: number;
  battleStreak: number;
  stakes: QuestionStakesView;
  prep: { done: number; target: number };
  question: QuestionView | null;
  lastCorrectReview: LastCorrectReview | null;
  towers: TowerView[];
  /** 장착함(징집으로 늘어난다, towers.md §0-2). 장착 홈·설치 메뉴는 이 타워만 보인다. */
  owned: TowerId[];
  /** 고르기를 기다리는 징집 후보. 없으면 null. */
  draft: { wave: number; offers: TowerId[] } | null;
  /** 이 판에서 고른 원정 보물(고른 순서, prd-r4 §7.2-F). 화면은 relicBalance(balance, relics)로 값을 읽는다. */
  relics: string[];
  /** 고르기를 기다리는 원정 보물 후보. 없으면 null. */
  relicOffer: { wave: number; offers: string[] } | null;
  stats: RunStats;
  milestoneWave: boolean;
}

export interface Notice { id: number; text: string; tone: 'info' | 'reward' | 'warn' }
export interface ControllerView extends GameView {
  notices: Notice[];
  /** WebGL 문맥을 잃고 아직 돌아오지 않았다. 이 동안은 ‘계속’으로 풀 수 없다. */
  renderLost: boolean;
  /**
   * 끝난 판이 오답 노트에 새로 담은 뜻 수·졸업시킨 뜻 수. 판이 끝나 기록이 남은 뒤에만 값이 있고
   * (진행 중·연습 판은 null), 저장소를 쓸 수 없으면 둘 다 0이다.
   */
  reviewDelta: ReviewDelta | null;
}

const secondsLeft = (until: number | null, tick: number) => (until === null ? 0 : Math.max(0, Math.ceil((until - tick) / 30)));
const undoable = (t: Pick<Tower, 'undoUntilTick'>, tick: number) => t.undoUntilTick !== null && tick < t.undoUntilTick;

export function remainingEnemies(s: Readonly<RunState>): number {
  return s.phase === 'BATTLE' ? s.enemies.length + (s.battle ? Math.max(0, s.battle.spawnList.length - s.battle.spawnIndex) : 0) : 0;
}

export function selectView(ctx: GameContext, s: RunState): GameView {
  const enc = s.quiz.current;
  let question: QuestionView | null = null;
  if (enc) {
    const q = ctx.questions.get(enc.questionId)!;
    const text = (id: OptionId) => q.options.find(o => o.id === id)!.text;
    const fb = s.quiz.feedback && s.quiz.feedback.encounterId === enc.id ? s.quiz.feedback : null;
    const label = enc.wrapup ? '마무리 문제' : enc.phase === 'prep' ? `준비 ${Math.min(s.quiz.prepDone + (enc.answer ? 0 : 1), s.quiz.prepTarget)}/${s.quiz.prepTarget}` : '전투 문제';
    const qMeta = q as { variantTag?: string; dialectRegion?: string };
    const badge = qMeta.variantTag === 'dialect'
      ? `${qMeta.dialectRegion && qMeta.dialectRegion !== '공통' ? `${qMeta.dialectRegion} ` : ''}방언`
      : qMeta.variantTag === 'idiom_proverb'
        ? '관용·속담'
        : null;
    const chosen = enc.answer?.choice ?? null;
    question = {
      encounterId: enc.id, label, badge, isReview: enc.review === true, stem: q.stem, wrapup: enc.wrapup,
      options: enc.optionOrder.map(id => ({ id, text: text(id) })),
      chosen,
      reward: enc.answer ? { pt: enc.answer.pt, gold: enc.answer.gold } : null,
      feedback: fb && {
        result: fb.result,
        correctOptionId: q.correctOptionId,
        correctText: text(q.correctOptionId),
        explanation: q.explanation,
        chosenRationale: chosen && chosen !== 'skipped' && chosen !== q.correctOptionId ? (q.distractorRationales[chosen] ?? null) : null,
        secondsLeft: secondsLeft(fb.nextEnabledTick, s.tick),
        canNext: fb.nextEnabledTick !== null && s.tick >= fb.nextEnabledTick,
      },
    };
  }
  return {
    phase: s.phase, wave: s.wave, completedWave: s.completedWave, endedAtWave: s.endedAtWave, endReason: s.endReason,
    gateHp: Math.max(0, s.gateHp), gateMaxHp: s.gateMaxHp, gold: s.gold, pt: s.pt, pause: [...s.pause],
    burningSecondsLeft: secondsLeft(s.burningUntilTick, s.tick),
    battleStreak: s.quiz.battleStreak,
    stakes: {
      // 정답 골드는 웨이브마다 오른다(R4 B1). 화면에 보이는 값도 이번 웨이브 값이고, 원정 보물·연속 정답 보너스(R4 B3)까지 엔진 채점과 같은 식이다.
      correctGold: nextCorrectGold(ctx, s),
      correctPt: ctx.difficulty.correctPt,
      wrongPt: ctx.difficulty.wrongPt,
    },
    prep: { done: s.quiz.prepDone, target: s.quiz.prepTarget },
    question,
    lastCorrectReview: findLastCorrectReview(ctx, s),
    towers: s.towers.map(t => ({ id: t.id, type: t.type, slotId: t.slotId, level: t.level, form: t.form, branch: formBranch(t.form), invested: t.invested, undoable: undoable(t, s.tick) })),
    owned: [...s.owned],
    draft: s.draft ? { wave: s.draft.wave, offers: [...s.draft.offers] } : null,
    relics: [...(s.relics ?? [])],
    relicOffer: s.relicOffer ? { wave: s.relicOffer.wave, offers: [...s.relicOffer.offers] } : null,
    stats: { ...s.stats },
    milestoneWave: s.wave % ctx.balance.waves.bossEveryWaves === 0,
  };
}

/** 화면이 바뀌어야 하는 값만 묶은 열쇠. 같으면 React를 다시 그리지 않는다. */
export function viewKey(s: RunState): string {
  const fb = s.quiz.feedback;
  let lastCorrectId = 0;
  for (let i = s.quiz.history.length - 1; i >= 0; i--) {
    const entry = s.quiz.history[i];
    if (entry?.answer?.correct) { lastCorrectId = entry.id; break; }
  }
  return [
    s.phase, s.wave, s.completedWave, remainingEnemies(s), s.gateHp, s.gold, s.pt,
    s.pause.join(','), s.quiz.current?.id ?? 0, s.quiz.current?.answer ? 1 : 0, s.quiz.current?.wrapup ? 1 : 0,
    lastCorrectId,
    fb ? `${fb.result}:${secondsLeft(fb.nextEnabledTick, s.tick)}` : '-', secondsLeft(s.burningUntilTick, s.tick),
    s.towers.map(t => `${t.id}.${t.level}.${t.form}.${undoable(t, s.tick) ? 1 : 0}`).join('|'), s.quiz.prepDone, s.quiz.battleStreak, s.stats.ptFromKills,
    s.owned.join(','), s.draft ? `${s.draft.wave}:${s.draft.offers.join(',')}` : '-',
    (s.relics ?? []).join(','), s.relicOffer ? `${s.relicOffer.wave}:${s.relicOffer.offers.join(',')}` : '-', s.quiz.answerStreak ?? 0,
  ].join('/');
}

function findLastCorrectReview(ctx: GameContext, s: RunState): LastCorrectReview | null {
  for (let i = s.quiz.history.length - 1; i >= 0; i--) {
    const entry = s.quiz.history[i];
    if (!entry?.answer?.correct) continue;
    const q = ctx.questions.get(entry.questionId);
    if (!q) continue;
    const answerText = q.options.find(o => o.id === q.correctOptionId)?.text ?? '';
    return {
      encounterId: entry.id,
      lemma: q.target.lemma,
      answerText,
      explanation: q.explanation,
    };
  }
  return null;
}
