import type { GameView, TowerView } from '../../application/view';
import type { Balance, TowerId } from '../../contracts/balance';
import { R6_TOWERS, type R6TowerId } from '../../contracts/balanceV2';
import type { TutorialHudMetricId, TutorialStepId } from '../../contracts/tutorial';
import { buildCost } from '../../domain/towers';
import { battleTowerName, battleTowerRole } from '../game/r6Display';

/** 초원 고원(`garden_u`)에서 위·아래 길목을 모두 사격하는 중앙 명당 받침(x=8, y=2). */
export const RECOMMENDED_TUTORIAL_SLOT_ID = 'garden_u-s09';
export const TUTORIAL_TOTAL_CHAPTERS = 8;

export type TutorialPointerMode = 'none' | 'click' | 'drag' | 'inspect';
export type TutorialPreferSide = 'top' | 'bottom' | 'left' | 'right' | 'auto';

export interface TutorialStepSpec {
  readonly id: TutorialStepId;
  readonly chapter: number;
  readonly chapterTitle: string;
  readonly kicker: string;
  readonly title: string;
  readonly body: string;
  readonly actionHint?: string;
  readonly interaction: 'ack' | 'action' | 'live';
  readonly ctaLabel?: string;
  readonly blurScrim: boolean;
  readonly pointerMode: TutorialPointerMode;
  readonly preferSide: TutorialPreferSide;
}

export const TUTORIAL_STEPS: readonly TutorialStepSpec[] = [
  {
    id: 'welcome-field',
    chapter: 1,
    chapterTitle: '전장과 게임 흐름',
    kicker: '1 / 8 · 게임 진행 방법',
    title: '낱말을 풀고 타워로 성문을 지켜요',
    body: '왼쪽 위 출입문에서 출발한 적이 돌길을 따라 오른쪽 아래 우리 성문으로 다가와요. 빈 육각 받침에 타워를 세워 적을 막아 내는 게임이에요.',
    actionHint: '문제 풀이 → 타워 설치·강화 → 적 방어 순서로 진행해요.',
    interaction: 'ack',
    ctaLabel: '튜토리얼 시작',
    blurScrim: true,
    pointerMode: 'none',
    preferSide: 'bottom',
  },
  {
    id: 'quiz-try',
    chapter: 2,
    chapterTitle: '어휘 문제 풀기',
    kicker: '2 / 8 · 문제 풀이와 보상',
    title: '문제를 풀면 골드와 점수를 얻어요',
    body: '알맞은 보기를 누르거나 숫자키 1~4로 답해 보세요. 맞히면 골드와 점수를 받고, 틀려도 해설을 읽으며 배울 수 있어요.',
    actionHint: '직접 보기 하나를 눌러 보세요. ‘모르겠어요’는 감점 없이 넘어가요.',
    interaction: 'action',
    blurScrim: true,
    pointerMode: 'click',
    preferSide: 'top',
  },
  {
    id: 'hud-metrics',
    chapter: 3,
    chapterTitle: '성문 · 웨이브 · 골드 · 점수',
    kicker: '3 / 8 · 지휘 명판과 점수',
    title: '네 가지 숫자로 전황을 한눈에 봐요',
    body: '방금 문제를 풀어 골드와 점수가 올라갔어요. 아래 항목을 눌러 성문·웨이브·골드·점수가 어떻게 쌓이는지 확인해 보세요.',
    actionHint: '점수는 ‘문제 점수 + 적 처치 점수’가 합쳐져 랭킹에 올라가요.',
    interaction: 'ack',
    ctaLabel: '다음으로',
    blurScrim: true,
    pointerMode: 'inspect',
    preferSide: 'left',
  },
  {
    id: 'armory-showcase',
    chapter: 4,
    chapterTitle: '타워 6종과 해금',
    kicker: '4 / 8 · 타워 종류와 해금',
    title: '기본 3종으로 시작해 총 6종을 모아요',
    body: '처음엔 레일·곡사·냉각 3종을 쓰고, 3·6·9웨이브를 막으면 프리즘·드론·방벽 타워가 차례로 자동 해금돼요. 모든 타워는 Lv20까지 성장해요.',
    actionHint: '아래 타워 카드를 눌러 각 타워의 역할과 해금 시점을 살펴보세요.',
    interaction: 'ack',
    ctaLabel: '타워 세워 보기',
    blurScrim: true,
    pointerMode: 'inspect',
    preferSide: 'left',
  },
  {
    id: 'build-select',
    chapter: 5,
    chapterTitle: '타워 설치',
    kicker: '5 / 8 · 타워 설치 ①',
    title: '먼저 레일 포탑을 골라 보세요',
    body: '오른쪽 무기고에서 ‘레일 포탑(60G)’을 누르거나 숫자키 1을 눌러 보세요. 전장의 빈 돌 받침으로 바로 끌어다 놓을 수도 있어요.',
    actionHint: '강조된 레일 포탑 카드를 클릭하거나 드래그해 보세요.',
    interaction: 'action',
    blurScrim: true,
    pointerMode: 'click',
    preferSide: 'left',
  },
  {
    id: 'build-place',
    chapter: 5,
    chapterTitle: '타워 설치',
    kicker: '5 / 8 · 타워 설치 ②',
    title: '빛나는 빈 돌 받침에 놓아 보세요',
    body: '중앙의 돌 받침은 위아래 길목을 모두 겨눌 수 있는 명당이에요. 반짝이는 받침을 눌러 레일 포탑을 설치해 보세요.',
    actionHint: '빈 돌 받침을 클릭하거나 전장에서 엔터를 누르면 바로 설치돼요.',
    interaction: 'action',
    blurScrim: true,
    pointerMode: 'drag',
    preferSide: 'bottom',
  },
  {
    id: 'upgrade-select',
    chapter: 6,
    chapterTitle: '타워 강화 · 되돌리기',
    kicker: '6 / 8 · 타워 강화 ①',
    title: '방금 세운 타워를 눌러 보세요',
    body: '세운 타워를 클릭하면 능력치 막대와 강화·판매 메뉴가 열려요. 방금 설치한 레일 포탑을 직접 눌러 보세요.',
    actionHint: '전장의 내 타워를 클릭해 관리 메뉴를 열어 보세요.',
    interaction: 'action',
    blurScrim: true,
    pointerMode: 'click',
    preferSide: 'bottom',
  },
  {
    id: 'upgrade-action',
    chapter: 6,
    chapterTitle: '타워 강화 · 되돌리기',
    kicker: '6 / 8 · 타워 강화 ②',
    title: '‘강화’를 눌러 Lv2로 올려 보세요',
    body: '강화하면 공격력이 올라가고 짝수 레벨마다 외형이 진화해요. Lv6·12·18에는 새로운 무기 단계(II~IV)가 열려요.',
    actionHint: '설치 직후 3초 안엔 ‘되돌리기’로 전액 환불, 이후엔 ‘판매’로 회수해요.',
    interaction: 'action',
    blurScrim: true,
    pointerMode: 'click',
    preferSide: 'left',
  },
  {
    id: 'battle-start',
    chapter: 7,
    chapterTitle: '웨이브 예고와 전투 시작',
    kicker: '7 / 8 · 웨이브 시작',
    title: '다음 적을 확인하고 전투를 시작해요',
    body: '아래 준비 막대에서 1웨이브에 등장할 적 3마리를 미리 확인할 수 있어요. 준비가 끝나면 ‘전투 시작’을 눌러 Lv2 레일 포탑의 자동 방어를 지켜보세요.',
    actionHint: '오른쪽 ‘전투 시작’ 버튼을 눌러 가볍게 체험해 보세요.',
    interaction: 'action',
    blurScrim: true,
    pointerMode: 'click',
    preferSide: 'top',
  },
  {
    id: 'battle-live',
    chapter: 8,
    chapterTitle: '자동 전투 & 연속 정답 보너스',
    kicker: '8 / 8 · 실전 체험',
    title: '타워는 알아서 쏴요 · 전투 중에도 문제를 풀 수 있어요',
    body: '전투 중에 문제를 맞히면 골드와 점수가 계속 쌓이고, 3번 연속 맞히면 ‘연속 정답 보너스’로 모든 타워 공격 속도가 +25% 빨라져요.',
    actionHint: '적 3마리를 막아내면 튜토리얼이 마무리돼요. 아래 문제를 풀어 보거나 지켜보세요.',
    interaction: 'live',
    blurScrim: false,
    pointerMode: 'inspect',
    preferSide: 'top',
  },
];

export function getTutorialStep(id: TutorialStepId): TutorialStepSpec {
  return TUTORIAL_STEPS.find(s => s.id === id) ?? TUTORIAL_STEPS[0]!;
}

export interface TutorialTowerItem {
  readonly id: R6TowerId;
  readonly name: string;
  readonly cost: number;
  readonly unlockWave: number | null;
  readonly role: string;
  readonly detail: string;
  readonly tags: readonly string[];
  readonly canHitAir: boolean;
}

const TOWER_DETAILS: Record<R6TowerId, { readonly detail: string; readonly tags: readonly string[] }> = {
  rail: {
    detail: '빠른 직선 사격으로 지상·공중 적을 모두 안정적으로 저격해요. Lv18에는 관통 가속탄을 쏴요.',
    tags: ['기본 보유', '지상+공중', '고속 연사'],
  },
  mortar: {
    detail: '포탄이 터지며 뭉쳐 오는 지상 적 최대 4~6마리를 한 번에 타격해요. 물량 웨이브에 강력해요.',
    tags: ['기본 보유', '광역 폭발', '물량 대응'],
  },
  cryo: {
    detail: '냉기 파동으로 주변 적의 이동 속도를 늦춰 다른 타워가 더 오래 공격할 시간을 벌어요.',
    tags: ['기본 보유', '이동 감속', '지상+공중'],
  },
  prism: {
    detail: '3웨이브를 막으면 해금돼요. 광선이 인접한 적에게 연쇄로 튀며 마법 저항도 깎아내려요.',
    tags: ['3W 해금', '연쇄 광선', '장갑 돌파'],
  },
  hangar: {
    detail: '6웨이브를 막으면 해금돼요. 넓은 사거리에서 추적 드론을 날려 비행 적을 우선 격추해요.',
    tags: ['6W 해금', '대공 특화', '자동 추적'],
  },
  bastion: {
    detail: '9웨이브를 막으면 해금돼요. 다가온 적을 뒤로 밀어내고 주변 타워의 공격력·공속을 올려 줘요.',
    tags: ['9W 해금', '밀침 제어', '주변 버프'],
  },
};

export function buildTutorialTowers(balance: Balance): readonly TutorialTowerItem[] {
  const unlockMap: Partial<Record<R6TowerId, number>> = {};
  if (balance.r6) {
    for (const [waveStr, tid] of Object.entries(balance.r6.rules.unlocks.afterCompletedWave)) {
      unlockMap[tid] = Number(waveStr);
    }
  }
  return R6_TOWERS.map(id => {
    const towerId = id as unknown as TowerId;
    const def = balance.r6?.rules.towers[id];
    const meta = TOWER_DETAILS[id];
    return {
      id,
      name: battleTowerName(balance, id),
      cost: buildCost(balance, towerId),
      unlockWave: unlockMap[id] ?? null,
      role: battleTowerRole(balance, id),
      detail: meta.detail,
      tags: meta.tags,
      canHitAir: def?.canHitFlyer ?? true,
    };
  });
}

export interface TutorialHudMetricItem {
  readonly id: TutorialHudMetricId;
  readonly label: string;
  readonly value: string;
  readonly summary: string;
  readonly howToGain: string;
}

export function buildTutorialHudMetrics(
  view: Pick<GameView, 'gateHp' | 'gateMaxHp' | 'wave' | 'gold' | 'pt' | 'stats'>,
  balance: Balance,
): readonly TutorialHudMetricItem[] {
  const waveNo = Math.max(1, view.wave);
  const bossEvery = balance.waves.bossEveryWaves;
  return [
    {
      id: 'gold',
      label: '보유 골드',
      value: `${view.gold} G`,
      summary: '타워를 세우고 강화하는 데 쓰는 자원이에요.',
      howToGain: '어휘 정답(연속 보너스 포함) + 적 처치 + 5W 생존 보상으로 모여요.',
    },
    {
      id: 'score',
      label: '누적 점수',
      value: `${view.pt}점`,
      summary: `현재 문제 ${view.stats.ptFromQuestions}점 + 처치 ${view.stats.ptFromKills}점이 합산돼요.`,
      howToGain: '문제를 정확히 풀고 적을 막을수록 오르며, 높은 난이도일수록 더 커져요.',
    },
    {
      id: 'gate',
      label: '성문 내구도',
      value: `${view.gateHp} / ${view.gateMaxHp}`,
      summary: '적이 성문에 닿으면 줄어들고, 0이 되면 이번 판이 끝나요.',
      howToGain: '웨이브를 끝까지 지켜내면 다음 웨이브 전에 성문이 다시 회복돼요.',
    },
    {
      id: 'wave',
      label: '웨이브',
      value: `${waveNo} / 20`,
      summary: `적이 몰려오는 단계예요. ${bossEvery}웨이브마다 강력한 보스가 나타나요.`,
      howToGain: '3·6·9웨이브를 막아낼 때마다 새로운 타워가 자동으로 열려요.',
    },
  ];
}

export interface TutorialSignals {
  readonly phase: GameView['phase'];
  readonly armed: TowerId | null;
  readonly dragging: boolean;
  readonly towers: readonly Pick<TowerView, 'id' | 'slotId' | 'level' | 'type'>[];
  readonly selectedTowerId: number | null;
  readonly completedWave: number;
  readonly endReason: GameView['endReason'];
}

export interface TutorialTransitionResult {
  readonly step: TutorialStepId;
  readonly completed: boolean;
  readonly recoveryNotice: string | null;
}

/**
 * 현재 튜토리얼 단계와 실시간 게임 상태를 바탕으로 다음 단계·완료·안전 복귀를 결정하는 순수 함수.
 */
export function resolveTutorialTransition(
  current: TutorialStepId,
  s: TutorialSignals,
): TutorialTransitionResult {
  // 어떤 단계에서든 1웨이브 방어를 끝내거나 연습 문항 4개를 모두 풀었으면 완료 모달로 연결한다.
  if (s.completedWave >= 1 || (current === 'battle-live' && (s.phase === 'WAVE_WRAPUP' || (s.phase === 'GAME_OVER' && s.endReason === 'CONTENT_COMPLETE')))) {
    return { step: 'battle-live', completed: true, recoveryNotice: null };
  }

  switch (current) {
    case 'welcome-field':
      // 사용자가 명시적으로 시작하기를 눌러야 quiz-try로 진입한다.
      return { step: 'welcome-field', completed: false, recoveryNotice: null };

    case 'quiz-try':
      if (s.phase === 'BUILD') {
        return { step: 'hud-metrics', completed: false, recoveryNotice: null };
      }
      return { step: 'quiz-try', completed: false, recoveryNotice: null };

    case 'hud-metrics':
      return { step: 'hud-metrics', completed: false, recoveryNotice: null };

    case 'armory-showcase':
      return { step: 'armory-showcase', completed: false, recoveryNotice: null };

    case 'build-select':
      if (s.towers.length > 0) {
        return {
          step: s.towers.some(t => t.level >= 2) ? 'battle-start' : 'upgrade-select',
          completed: false,
          recoveryNotice: null,
        };
      }
      if (s.armed !== null) {
        return { step: 'build-place', completed: false, recoveryNotice: null };
      }
      return { step: 'build-select', completed: false, recoveryNotice: null };

    case 'build-place':
      if (s.towers.length > 0) {
        return {
          step: s.towers.some(t => t.level >= 2) ? 'battle-start' : 'upgrade-select',
          completed: false,
          recoveryNotice: null,
        };
      }
      return { step: 'build-place', completed: false, recoveryNotice: null };

    case 'upgrade-select':
      if (s.towers.length === 0) {
        return {
          step: 'build-select',
          completed: false,
          recoveryNotice: '되돌리기로 골드를 돌려받았어요. 다시 레일 포탑을 세워 볼까요?',
        };
      }
      if (s.towers.some(t => t.level >= 2)) {
        return { step: 'battle-start', completed: false, recoveryNotice: null };
      }
      if (s.selectedTowerId !== null) {
        return { step: 'upgrade-action', completed: false, recoveryNotice: null };
      }
      return { step: 'upgrade-select', completed: false, recoveryNotice: null };

    case 'upgrade-action':
      if (s.towers.length === 0) {
        return {
          step: 'build-select',
          completed: false,
          recoveryNotice: '타워를 되돌려 골드를 돌려받았어요. 다시 레일 포탑을 골라 보세요.',
        };
      }
      if (s.towers.some(t => t.level >= 2)) {
        return { step: 'battle-start', completed: false, recoveryNotice: null };
      }
      if (s.selectedTowerId === null) {
        return { step: 'upgrade-select', completed: false, recoveryNotice: null };
      }
      return { step: 'upgrade-action', completed: false, recoveryNotice: null };

    case 'battle-start':
      if (s.phase === 'BATTLE') {
        return { step: 'battle-live', completed: false, recoveryNotice: null };
      }
      return { step: 'battle-start', completed: false, recoveryNotice: null };

    case 'battle-live':
      return { step: 'battle-live', completed: false, recoveryNotice: null };
  }
}

/** 'ack' 단계의 다음 단계 매핑. */
export function nextAckStep(current: TutorialStepId): TutorialStepId {
  switch (current) {
    case 'welcome-field': return 'quiz-try';
    case 'hud-metrics': return 'armory-showcase';
    case 'armory-showcase': return 'build-select';
    case 'upgrade-action': return 'battle-start';
    default: return current;
  }
}

/** 되돌아가기 버튼이 허용되는 단계의 이전 단계 매핑. */
export function prevTutorialStep(current: TutorialStepId): TutorialStepId | null {
  switch (current) {
    case 'armory-showcase': return 'hud-metrics';
    case 'build-select': return 'armory-showcase';
    case 'build-place': return 'build-select';
    default: return null;
  }
}

export const TUTORIAL_MASTERY_BADGES = [
  { id: 'quiz', label: '어휘 풀이 · 골드' },
  { id: 'score', label: '문제 + 처치 점수' },
  { id: 'towers', label: '타워 6종 · 해금' },
  { id: 'build', label: '설치 · Lv2 강화' },
  { id: 'combat', label: '자동 방어 · 연속 보너스' },
] as const;

export const TUTORIAL_CORE_LOOP = [
  { num: '1', label: '문제 풀기', sub: '골드·점수 획득' },
  { num: '2', label: '타워 배치·강화', sub: '길목 방어선 구축' },
  { num: '3', label: '성문 방어', sub: '3·6·9W 새 타워 해금' },
] as const;
