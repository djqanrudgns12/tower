import { BALANCE } from '../../../content';
import { TOWER_IDS, type Balance, type FoeTag, type TowerId } from '../../../contracts/balance';
import { R6_TOWERS } from '../../../contracts/balanceV2';
import { correctGoldAt, streakBonusGold } from '../../../domain/run';
import { matchupOf } from '../../../domain/towers';
import { BRANCH_MARK, fmtCells } from '../../copy';
import { FOE_LABEL, FOE_TRAIT_ICON } from '../../game/counters';
import type { ArtIconName } from '../../kit';
import { difficultyReadout } from './difficultyReadout';

// 사용 설명서 모델(R5 G1~G9). 화면 글과 수치는 모두 여기서 계약(balance·출제 문턱)을 읽어 만든다. 손으로 적은 수치를 두지 않는다.

export const GUIDE_CHAPTER_IDS = [1, 2, 3, 4, 5] as const;
export type GuideChapterId = (typeof GUIDE_CHAPTER_IDS)[number];

export type GuideRowIconId = 'gold' | 'play' | 'gate' | 'score' | 'seal' | 'flame' | 'range' | 'branch' | 'key' | 'pause' | 'chest' | 'undo' | 'note';

export interface GuideSummaryRow {
  /** 단계 배지('1단계' 등). */
  badge: string;
  title: string;
  /** 읽는 글 한 문단(95자 이하, G8). */
  body: string;
  icon: GuideRowIconId;
  /** 핵심 수치·행동 요약 칩(R6 고도화 카드용). */
  chips?: readonly string[] | undefined;
  /** 우측 카드와 좌측 시연을 양방향 연동하는 색인. */
  focusIndex?: number | undefined;
}

export interface GuideChapterSpec {
  id: GuideChapterId;
  title: string;
  /** 목차 카드에 늘 보이는 한 문장(30자 이하). */
  sentence: string;
  /** 장 머리띠 옆 한 줄 요지. */
  headline: string;
  /** 장 하단 핵심 실전 팁 한 줄(R6 고도화용). */
  tip?: string | undefined;
  /** 그림 경로(public 기준). */
  illustrationUrl: string;
  illustrationAlt: string;
  rows: readonly [GuideSummaryRow, GuideSummaryRow, GuideSummaryRow];
}

export interface GuidePracticeQuiz {
  readonly id: string;
  readonly word: string;
  readonly prompt: string;
  readonly choices: readonly [string, string, string];
  readonly answerIndex: 0 | 1 | 2;
  readonly meaning: string;
}

/** 2장 라이브 퀴즈 체험용 교과 어휘 3문항(실제 게임 문제 형식 그대로). */
export const GUIDE_PRACTICE_QUIZZES: readonly GuidePracticeQuiz[] = [
  {
    id: 'support',
    word: '뒷받침하다',
    prompt: '‘뒷받침하다’의 뜻으로 알맞은 것은?',
    choices: ['근거를 들어 주장을 받쳐 주다', '물건을 뒤로 숨겨 두다', '일을 다음 날로 미루다'],
    answerIndex: 0,
    meaning: '주장이나 생각을 사실·근거로 든든하게 받쳐 주는 말이에요.',
  },
  {
    id: 'clue',
    word: '단서',
    prompt: '‘단서’의 뜻으로 알맞은 것은?',
    choices: ['어떤 일을 푸는 실마리', '짧게 끝나는 인사말', '길가에 세운 돌기둥'],
    answerIndex: 0,
    meaning: '문제나 사건을 해결하는 데 실마리가 되는 첫 단추예요.',
  },
  {
    id: 'reason',
    word: '까닭',
    prompt: '‘까닭’과 뜻이 가장 비슷한 말은?',
    choices: ['이유', '결과', '차례'],
    answerIndex: 0,
    meaning: '어떤 일이 일어난 이유나 원인을 가리키는 순우리말이에요.',
  },
];

export function nextGuideChapter(current: GuideChapterId, delta: -1 | 1): GuideChapterId {
  const idx = GUIDE_CHAPTER_IDS.indexOf(current);
  const nextIdx = Math.max(0, Math.min(GUIDE_CHAPTER_IDS.length - 1, idx + delta));
  return GUIDE_CHAPTER_IDS[nextIdx] ?? current;
}

/** 장 머리띠 글: "제N장 · 제목". */
export const chapterLabel = (ch: Pick<GuideChapterSpec, 'id' | 'title'>) => `제${ch.id}장 · ${ch.title}`;

/** 오답 노트 졸업 횟수. 화면은 persistence를 읽지 못해(PRD §13.2 모듈 경계) 값을 옮겨 적고, 단위 시험이 REVIEW_GRADUATE_CLEARS와 같은지 본다. */
export const GUIDE_NOTE_CLEARS = 2;

const secText = (ms: number) => `${Math.round(ms / 1000)}초`;
const pctText = (bp: number) => `+${Math.round(bp / 100)}%`;

/** 5장 설명서. 런타임 밸런스 계약을 직접 읽는다(하드코딩 금지). */
export function buildGuideChapters(balance: Balance = BALANCE): readonly GuideChapterSpec[] {
  const { run, burning, levels, draft, relics } = balance;
  const startNames = draft.startTowers.map(id => balance.towers[id].label).join('·');
  const sellPct = Math.round(run.sellRatioBP / 100);
  const [evolveA, evolveB] = levels.evolveAt;
  const tier2 = burning.tier2 ? ` ${burning.tier2.streak}연속이면 ${pctText(burning.tier2.attackSpeedBP)}예요.` : '';
  const advancedFrom = (['Easy', 'Normal', 'Hard', 'Crazy'] as const).map(id => difficultyReadout(id, balance)).find(r => r.advanced);
  const draftWaves = draft.afterWaves.join('·');
  const r6 = balance.r6?.rules;
  const unlockWaves = r6 ? Object.keys(r6.unlocks.afterCompletedWave).join('·') : draftWaves;

  const normal = balance.difficulties.Normal;
  const firstGold = correctGoldAt(normal, 1);
  const streakBonus = streakBonusGold(balance, burning.streak);

  return [
    {
      id: 1,
      title: '한 판 흐름',
      sentence: '문제를 풀고 타워로 성문을 지켜요',
      headline: r6 ? '문제로 골드를 모아 길목에 타워를 세우고 성문을 지켜요' : '문제로 골드를 모아 타워를 세우고, 성문을 끝까지 지켜요',
      tip: r6 ? '전투가 시작된 뒤에도 문제를 계속 풀어야 타워를 제때 강화할 수 있어요.' : undefined,
      illustrationUrl: 'assets/guide/guide.ch1.wave_cycle.webp',
      illustrationAlt: '금화 준비부터 궁수·서리 타워의 공격과 성문 회복으로 이어지는 수비 흐름 그림',
      rows: [
        {
          badge: '1단계',
          title: '준비 문제',
          body: r6
            ? `${run.startGold}골드로 시작해요. 첫 웨이브 ${run.prepAttempts.firstWave}문제, 이후 ${run.prepAttempts.laterWaves}문제로 설치 골드를 모아요.`
            : `${run.startGold}골드로 시작해요. 첫 웨이브는 ${run.prepAttempts.firstWave}문제, 다음부터는 ${run.prepAttempts.laterWaves}문제를 먼저 풀어 골드를 모아요.`,
          icon: 'gold',
          chips: [`시작 ${run.startGold}골드`, `첫 판 ${run.prepAttempts.firstWave}문제`, `이후 ${run.prepAttempts.laterWaves}문제`],
          focusIndex: 0,
        },
        {
          badge: '2·3단계',
          title: r6 ? '배치와 전투' : '설치와 전투',
          body: r6
            ? '빈 돌 받침에 타워를 놓고 전투를 시작해요. 싸우는 동안에도 문제를 풀어 골드를 모아요.'
            : '빈 돌 받침에 타워를 놓고 ‘전투 시작’을 눌러요. 싸우는 동안에도 문제를 풀어 골드를 벌어요.',
          icon: 'play',
          chips: ['받침 20칸', '전투 중 문제 풀이'],
          focusIndex: 2,
        },
        {
          badge: '4단계',
          title: r6 ? '회복과 보스' : '성문 회복과 보스',
          body: r6
            ? `웨이브를 막으면 성문이 가득 회복돼요. 0이 되면 끝나고 ${balance.waves.bossEveryWaves}웨이브마다 보스가 와요.`
            : `웨이브를 막으면 성문이 다시 가득 차고, 0이 되면 판이 끝나요. ${balance.waves.bossEveryWaves}의 배수 웨이브에는 보스가 와요.`,
          icon: 'gate',
          chips: ['웨이브 종료 시 회복', `${balance.waves.bossEveryWaves}웨이브마다 보스`],
          focusIndex: 3,
        },
      ],
    },
    {
      id: 2,
      title: '문제와 골드',
      sentence: '맞히면 골드, 모르면 뜻을 배워요',
      headline: r6 ? `모르면 감점 없이 뜻을 배우고, ${burning.streak}연속 정답으로 모든 타워를 가속해요` : `모르면 감점 없이 뜻을 배우고, ${burning.streak}연속 정답이면 보너스가 켜져요`,
      tip: r6 ? '확신이 없을 때는 찍지 말고 ‘모르겠어요’를 누르면 감점 없이 뜻을 익혀요.' : undefined,
      illustrationUrl: 'assets/guide/guide.ch2.quiz_burning.webp',
      illustrationAlt: '골드 주화와 문장 방패, 세 개의 붉은 보석과 빨라진 화살 그림',
      rows: [
        {
          badge: '보상',
          title: '골드와 점수',
          body: r6
            ? `정답이면 +${firstGold}골드와 점수를 함께 얻어요. 골드는 타워에 쓰고 점수는 랭킹에 올라요.`
            : '골드는 타워를 놓고 키우는 데 쓰고, 점수는 랭킹에 올라가는 실력 기록이에요.',
          icon: 'score',
          chips: [`정답 +${firstGold}골드부터`, `연속 보너스 +${streakBonus}골드`],
          focusIndex: 0,
        },
        {
          badge: '안전장치',
          title: '오답과 ‘모르겠어요’',
          body: r6
            ? '틀려도 골드와 성문은 줄지 않아요. ‘모르겠어요’는 감점 없이 정답과 뜻을 알려 줘요.'
            : '틀려도 골드와 성문은 그대로지만 전투 중 적은 계속 와요. ‘모르겠어요’는 감점 없이 정답과 뜻을 알려 줘요.',
          icon: 'seal',
          chips: ['골드·성문 유지', '모르겠어요 0점'],
          focusIndex: 2,
        },
        {
          badge: '연속 보너스',
          title: '연속 정답 보너스',
          body: `전투 중 ${burning.streak}문제를 연달아 맞히면 ${secText(burning.durationMs)} 동안 모든 타워가 ${pctText(burning.attackSpeedBP)} 빨라져요.${tier2}`,
          icon: 'flame',
          chips: [
            `${burning.streak}연속 ${pctText(burning.attackSpeedBP)}`,
            ...(burning.tier2 ? [`${burning.tier2.streak}연속 ${pctText(burning.tier2.attackSpeedBP)}`] : []),
            `${secText(burning.durationMs)} 유지`,
          ],
          focusIndex: 3,
        },
      ],
    },
    {
      id: 3,
      title: '타워 놓기와 진화',
      sentence: '타워를 놓고 키워서 진화시켜요',
      headline: r6 ? '굽은 길목에 놓고 20단계까지 강화하면 4단 무기로 진화해요' : `밝은 흙길이 많이 닿는 길목에 놓고, 레벨 ${evolveA}에서 진화 길을 골라요`,
      tip: r6 ? '안쪽 굽은 길목 받침은 같은 사거리로도 길을 두세 번 덮어 효율이 높아요.' : undefined,
      illustrationUrl: 'assets/guide/guide.ch3.tower_evolution.webp',
      illustrationAlt: '굽은 흙길 위 밝은 사거리 원과 두 갈래 진화 문장, 판매 환급 상자 그림',
      rows: [
        {
          badge: '배치',
          title: r6 ? '굽은 길목과 사거리' : '사거리 원과 밝은 흙길',
          body: r6
            ? '받침을 고르면 공격 범위가 원으로 보여요. 원 안에 길이 많이 겹치는 안쪽 길목이 유리해요.'
            : '받침이나 타워를 고르면 원 안의 밝은 흙길이 공격 범위로 보여요. 굽은 길목일수록 오래 맞혀요.',
          icon: 'range',
          chips: ['사거리 원 미리보기', '안쪽 길목 유리'],
          focusIndex: 0,
        },
        {
          badge: '진화',
          title: r6 ? `최대 ${r6.levels.max}단계 · 4단 무기` : `레벨 ${evolveA}·${evolveB} 진화`,
          body: r6
            ? `타워 ${R6_TOWERS.length}종은 짝수 단계마다 외형이 바뀌고 ${r6.levels.weaponAt.slice(1).join('·')}단계에서 무기가 크게 진화해요.`
            : `${startNames}으로 시작해요. 레벨 ${evolveA}에서 두 갈래 중 하나를 고르고, 고른 길은 바꿀 수 없어요.`,
          icon: 'branch',
          chips: r6 ? [`타워 ${R6_TOWERS.length}종`, `${r6.levels.weaponAt.slice(1).join('·')}단계 무기 진화`] : undefined,
          focusIndex: 1,
        },
        {
          badge: '환급',
          title: `${sellPct}% 돌려받기`,
          body: r6
            ? `타워를 팔면 쓴 골드의 ${sellPct}%를 돌려받아요. 놓은 직후 ${secText(run.undoBuildMs)} 안에는 전액 되돌려요.`
            : `자리나 조합을 바꾸고 싶으면 타워를 눌러 팔아요. 쓴 골드의 ${sellPct}%를 돌려받아요.`,
          icon: 'gold',
          chips: [`판매 ${sellPct}%`, `${secText(run.undoBuildMs)} 전액 되돌리기`],
          focusIndex: 2,
        },
      ],
    },
    {
      id: 4,
      title: '시작과 끝내기',
      sentence: '학년·난이도를 고르고, 끝나면 기록돼요',
      headline: r6 ? '학년은 낱말·지형을, 난이도는 성문 체력·문제 범위를 정해요' : '학년은 낱말과 지도를, 난이도는 성문 체력과 문제 범위를 정해요',
      tip: r6 ? '키보드 1~4로 보기를 고르고 방향키·엔터로 타워를 놓으면 훨씬 빨라요.' : undefined,
      illustrationUrl: 'assets/guide/guide.ch4.expedition_command.webp',
      illustrationAlt: '돌 표지석과 4단계 난이도 방패, 나무 방향·숫자 키와 정지 등불 그림',
      rows: [
        {
          badge: '시작',
          title: '학년과 난이도',
          body: `학년(3~6학년)은 교과 낱말과 지도를 정해요.${advancedFrom ? ` ${advancedFrom.label}부터는 속담·관용구·방언도 나와요.` : ''}`,
          icon: 'gate',
          chips: ['3~6학년 4대 지형', '4단계 난이도'],
          focusIndex: 0,
        },
        {
          badge: '조작',
          title: '연습 판과 단축키',
          // 첫 연습 판(PRD §12.2): 기록·점수에 남지 않고 건너뛸 수 있다.
          body: r6
            ? '홈의 연습 판으로 먼저 익혀요. 보기는 1~4, 타워는 1~6·방향키·엔터, 되돌리기는 지우기 키예요.'
            : '처음이라면 홈의 연습 판으로 익혀요. 보기는 1~4, 타워는 1~6과 방향키·엔터, 되돌리기는 지우기 키를 써요.',
          icon: 'key',
          chips: ['보기 1~4', '타워 1~6·방향키', '소리 켜기·끄기'],
          focusIndex: 1,
        },
        {
          badge: '끝내기',
          title: '정지와 이번 판 끝내기',
          // 이어하기 없음(PRD §14.1). 2026-12-16부터 새로고침·창 닫기로 나간 판도 그때 끝내기를 누른 것처럼 기록된다(1웨이브 이상).
          body: '정지하면 전투가 멈추고 문제가 가려져요. ‘이번 판 끝내기’를 누르거나 새로고침하거나 창을 닫아도 그때까지 지킨 만큼 기록돼요. 나간 판을 다시 이어 갈 수는 없어요.',
          icon: 'pause',
          chips: ['1웨이브 이상 랭킹', '나가도 기록'],
          focusIndex: 2,
        },
      ],
    },
    {
      id: 5,
      title: r6 ? '적 종류와 보상' : '새 타워와 적 특성',
      sentence: '새 타워·보물을 고르고 적 특성을 살펴요',
      headline: r6 ? '적 5계열의 약점에 맞춰 타워를 조합하고 보물로 강화해요' : relics ? `${draftWaves}웨이브를 지키면 새 타워를, ${relics.fromWave}웨이브부터는 보물을 골라요` : `${draftWaves}웨이브를 지키면 새 타워를 골라요`,
      tip: r6 ? '웨이브 예고 카드를 보고 비행·분열·재생 적이 오기 전에 대응 타워를 준비하세요.' : undefined,
      // ART-OAK2(11bf25e): 다른 장보다 납작한 띠 그림(680×124, 2배 밀도). 장 화면은 그림 비율대로 칸을 잡는다.
      illustrationUrl: 'assets/guide/guide.ch5.new_features.webp',
      illustrationAlt: '새 타워 카드 세 장, 보물 상자, 최고 기록 트로피, 펼친 오답 노트, 손으로 끌어 놓는 타워와 되돌리기 화살표 그림',
      rows: [
        {
          badge: `${unlockWaves}웨이브`,
          title: '새 타워와 보물',
          body: `${r6 ? `${unlockWaves}웨이브를 막으면 새 타워가 열려요.` : `없는 타워 ${draft.offerCount}종 중 1종을 골라요(최대 ${draft.maxOwned}칸).`}${relics ? ` ${relics.fromWave}웨이브부터 보스를 막으면 보물 ${relics.offerCount}개 중 1개를 골라요.` : ''}`,
          icon: 'chest',
          chips: r6 ? [`${unlockWaves}웨이브 해금`, `${relics?.fromWave ?? 10}웨이브~ 보물`] : undefined,
          focusIndex: 0,
        },
        {
          badge: '설치',
          title: '끌어 놓기와 되돌리기',
          body: `아래 타워 칸에서 빈 받침으로 끌어 놓아도 돼요. 놓고 ${secText(run.undoBuildMs)} 안에는 되돌려 골드를 모두 돌려받아요.`,
          icon: 'undo',
          chips: ['끌어 놓기 지원', `${secText(run.undoBuildMs)} 무료 되돌리기`],
          focusIndex: 1,
        },
        {
          badge: '기록',
          title: '최고 기록과 오답 노트',
          body: `웨이브 옆에 최고 기록이 보여요. 틀리거나 모른 낱말은 오답 노트에 모이고, 다른 판에서 ${GUIDE_NOTE_CLEARS}번 맞히면 빠져요.`,
          icon: 'note',
          chips: ['오답 자동 정리', `${GUIDE_NOTE_CLEARS}번 맞히면 졸업`],
          focusIndex: 2,
        },
      ],
    },
  ];
}

// ── 1장 시연(G2): 준비·설치·전투·회복 4박 수비 캔버스 ──

export type GuideWaveBeatId = 0 | 1 | 2 | 3;

export const GUIDE_WAVE_BEATS: readonly { id: GuideWaveBeatId; label: string }[] = [
  { id: 0, label: '1. 준비' },
  { id: 1, label: '2. 설치' },
  { id: 2, label: '3. 전투' },
  { id: 3, label: '4. 회복' },
];

export interface GuideLoopEnemy {
  kind: 'walker' | 'boss';
  x: number;
  y: number;
  hpRatio: number;
  frameIdx: number;
  hit: boolean;
}

export interface GuideLoopProjectile {
  towerId: 'archer' | 'frost';
  x: number;
  y: number;
}

export interface GuideWaveLoopSnapshot {
  beat: GuideWaveBeatId;
  beatProgress01: number;
  towersBuilt: boolean;
  showRangeOverlay: boolean;
  gateSparkle01: number;
  /** 캔버스 왼쪽 위 배지: 지금 단계. */
  statusTag: string;
  /** 캔버스 오른쪽 위 배지: 이 단계의 골드(정답 +N골드 등). */
  goldTag: string;
  enemies: GuideLoopEnemy[];
  projectiles: GuideLoopProjectile[];
  archerAngle: number;
  archerRecoil: number;
}

export const GUIDE_LOOP_MS = 10_000;
const GUIDE_BEAT_MS = GUIDE_LOOP_MS / 4;

export const GUIDE_ROAD_WAYPOINTS: readonly [number, number][] = [
  [-0.04, 0.62],
  [0.24, 0.62],
  [0.38, 0.34],
  [0.64, 0.34],
  [0.76, 0.62],
  [0.9, 0.62],
];

export function samplePolyline(
  waypoints: readonly [number, number][],
  progress01: number,
  w: number,
  h: number,
): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, progress01));
  const segCount = waypoints.length - 1;
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const [x0, y0] = waypoints[i]!;
    const [x1, y1] = waypoints[i + 1]!;
    const len = Math.hypot((x1 - x0) * w, (y1 - y0) * h);
    segLens.push(len);
    total += len;
  }
  if (total <= 0) {
    const [fx, fy] = waypoints[0]!;
    return { x: fx * w, y: fy * h };
  }
  const target = clamped * total;
  let acc = 0;
  for (let i = 0; i < segCount; i++) {
    const len = segLens[i]!;
    if (acc + len >= target || i === segCount - 1) {
      const t = len > 0 ? Math.max(0, Math.min(1, (target - acc) / len)) : 0;
      const [x0, y0] = waypoints[i]!;
      const [x1, y1] = waypoints[i + 1]!;
      return { x: (x0 + (x1 - x0) * t) * w, y: (y0 + (y1 - y0) * t) * h };
    }
    acc += len;
  }
  const [lx, ly] = waypoints[segCount]!;
  return { x: lx * w, y: ly * h };
}

/** 1장 수비 순환 캔버스의 결정론 상태 계산 함수(Math.random 미사용, 단위 검증 겸용). 움직임을 끄면 시간과 무관한 대표 장면이다. */
export function sampleGuideWaveLoop(
  w: number,
  h: number,
  timeMs: number,
  animate: boolean,
  pinnedBeat: GuideWaveBeatId | null = null,
  balance: Balance = BALANCE,
): GuideWaveLoopSnapshot {
  const normal = balance.difficulties.Normal;
  const normalizedMs = ((timeMs % GUIDE_LOOP_MS) + GUIDE_LOOP_MS) % GUIDE_LOOP_MS;
  const beat: GuideWaveBeatId =
    pinnedBeat !== null
      ? pinnedBeat
      : animate
        ? (Math.min(3, Math.floor(normalizedMs / GUIDE_BEAT_MS)) as GuideWaveBeatId)
        : 2;
  const beatProgress01 =
    pinnedBeat !== null
      ? animate
        ? ((timeMs % GUIDE_BEAT_MS) + GUIDE_BEAT_MS) % GUIDE_BEAT_MS / GUIDE_BEAT_MS
        : 0.52
      : animate
        ? (normalizedMs - beat * GUIDE_BEAT_MS) / GUIDE_BEAT_MS
        : 0.52;

  const archerX = w * 0.31;
  const archerY = h * 0.67;
  const frostX = w * 0.56;
  const frostY = h * 0.58;

  if (beat === 0) {
    return {
      beat,
      beatProgress01,
      towersBuilt: false,
      showRangeOverlay: false,
      gateSparkle01: 0,
      statusTag: `준비 문제 · 첫 웨이브 ${balance.run.prepAttempts.firstWave}문제`,
      goldTag: `정답 +${correctGoldAt(normal, 1)}골드`,
      enemies: [],
      projectiles: [],
      archerAngle: -0.6,
      archerRecoil: 0,
    };
  }

  if (beat === 1) {
    return {
      beat,
      beatProgress01,
      towersBuilt: true,
      showRangeOverlay: true,
      gateSparkle01: 0,
      statusTag: '돌 받침 고르기 · 밝은 길 확인',
      goldTag: `${balance.towers.archer.label} ${balance.towers.archer.cost}골드`,
      enemies: [],
      projectiles: [],
      archerAngle: -0.45,
      archerRecoil: 0,
    };
  }

  if (beat === 3) {
    return {
      beat,
      beatProgress01,
      towersBuilt: true,
      showRangeOverlay: false,
      gateSparkle01: animate ? 0.5 + 0.5 * Math.sin(beatProgress01 * Math.PI * 2) : 0.85,
      statusTag: `성문 ${normal.gateHp}/${normal.gateHp} 회복`,
      goldTag: `보스 웨이브 +${normal.milestoneSurvivalGold}골드`,
      enemies: [],
      projectiles: [],
      archerAngle: -0.5,
      archerRecoil: 0,
    };
  }

  // 3박: 실시간 전투(작은 적 2기 + 보스 1기 행군, 궁수·서리 공격)
  const slots: readonly { kind: 'walker' | 'boss'; offset: number; span: number }[] = [
    { kind: 'walker', offset: 0.08, span: 0.66 },
    { kind: 'walker', offset: 0.22, span: 0.58 },
    { kind: 'boss', offset: 0.0, span: 0.54 },
  ];
  const shotPhase = animate ? ((beatProgress01 * 3) % 1) : 0.64;
  const enemies: GuideLoopEnemy[] = slots.map((s, idx) => {
    const p = Math.min(0.82, s.offset + beatProgress01 * s.span);
    const pos = samplePolyline(GUIDE_ROAD_WAYPOINTS, p, w, h);
    const frameCount = s.kind === 'boss' ? 2 : 4;
    const frameIdx = animate ? Math.floor((timeMs / 160 + idx) % frameCount) : 0;
    const hpRatio = Math.max(0.18, 1 - beatProgress01 * (s.kind === 'boss' ? 0.45 : 0.78));
    return { kind: s.kind, x: pos.x, y: pos.y, hpRatio, frameIdx, hit: idx === 0 && shotPhase > 0.76 };
  });

  const lead = enemies[0]!;
  const boss = enemies[2]!;
  const archerAngle = Math.atan2(lead.y - (archerY - 14), lead.x - archerX);
  const archerRecoil = animate && shotPhase < 0.2 ? (1 - shotPhase / 0.2) * 2.2 : 0;
  const flightT = Math.min(1, shotPhase / 0.85);

  const projectiles: GuideLoopProjectile[] = [
    { towerId: 'archer', x: archerX + (lead.x - archerX) * flightT, y: archerY - 14 + (lead.y - 8 - (archerY - 14)) * flightT },
    { towerId: 'frost', x: frostX + (boss.x - frostX) * flightT, y: frostY - 16 + (boss.y - 10 - (frostY - 16)) * flightT },
  ];

  return {
    beat,
    beatProgress01,
    towersBuilt: true,
    showRangeOverlay: !animate,
    gateSparkle01: 0,
    statusTag: '전투 중에도 문제를 풀어요',
    goldTag: `처치 +${normal.killGold.regular}~${normal.killGold.boss}골드`,
    enemies,
    projectiles,
    archerAngle,
    archerRecoil,
  };
}

// ── 2장 시연(G3): 정답·오답·모르겠어요·연속 정답 → 골드·점수·성문 메모 ──

export type QuizOutcomeId = 'correct' | 'wrong' | 'skip' | 'streak';

export interface QuizOutcomeSpec {
  id: QuizOutcomeId;
  /** 고르기 칸 이름. */
  label: string;
  /** 이번 문제로 받는 골드(정답 골드 + 연속 정답 보너스). */
  gold: number;
  goldText: string;
  scoreText: string;
  /** 성문·효과 메모. */
  gateNote: string;
  /** 불꽃 아이콘이 몇 칸 켜지는가(전투 연속 정답 칸). */
  litCount: number;
  summary: string;
}

/** 보통 난이도·1웨이브 기준 결과별 변화. 연속 정답 보너스(run.answerStreakBonus)와 2단(burning.tier2)까지 계약에서 계산한다. */
export function buildQuizOutcomeSpecs(balance: Balance = BALANCE): readonly QuizOutcomeSpec[] {
  const normal = balance.difficulties.Normal;
  const { burning } = balance;
  const base = correctGoldAt(normal, 1);
  const streakGold = base + streakBonusGold(balance, burning.streak);
  const bonus = streakGold - base;
  const speed = burning.tier2
    ? `${pctText(burning.attackSpeedBP)}, ${burning.tier2.streak}연속이면 ${pctText(burning.tier2.attackSpeedBP)}`
    : pctText(burning.attackSpeedBP);
  return [
    {
      id: 'correct',
      label: '정답',
      gold: base,
      goldText: `+${base}골드`,
      scoreText: `+${normal.correctPt}점`,
      gateNote: '성문 그대로',
      litCount: 1,
      summary: '골드와 점수가 함께 오르고 연속 정답 칸이 1칸 차요.',
    },
    {
      id: 'wrong',
      label: '오답',
      gold: 0,
      goldText: '0골드',
      scoreText: `${normal.wrongPt}점`,
      gateNote: '성문 그대로',
      litCount: 0,
      summary: '골드와 성문은 그대로고 해설을 보여 줘요. 낱말은 오답 노트에 담겨요.',
    },
    {
      id: 'skip',
      label: '모르겠어요',
      gold: 0,
      goldText: '0골드',
      scoreText: `${normal.skipPt}점`,
      gateNote: '감점 없음',
      litCount: 0,
      summary: '찍지 않고 누르면 정답과 뜻을 알려 줘요. 낱말은 오답 노트에 담겨요.',
    },
    {
      id: 'streak',
      label: `${burning.streak}연속 정답`,
      gold: streakGold,
      goldText: bonus > 0 ? `+${streakGold}골드(보너스 +${bonus})` : `+${streakGold}골드`,
      scoreText: `+${normal.correctPt}점`,
      gateNote: `${secText(burning.durationMs)} 동안 ${pctText(burning.attackSpeedBP)}`,
      litCount: burning.streak,
      summary: `전투 중 ${burning.streak}연속이면 모든 타워가 ${speed} 빨라져요.`,
    },
  ];
}

// ── 3장 시연(G4): 시작 타워 사거리·비용·두 갈래 진화 ──

export interface TowerGuideStageItem {
  id: TowerId;
  label: string;
  costGold: number;
  rangeCellsText: string;
  rangeMilli: number;
  branchATitle: string;
  branchASummary: string;
  branchBTitle: string;
  branchBSummary: string;
}

/** 새 판을 시작할 때 가진 타워(계약 draft.startTowers)의 사거리·비용·1차 진화 두 갈래. */
export function buildTowerGuideItems(balance: Balance = BALANCE): readonly TowerGuideStageItem[] {
  return balance.draft.startTowers.map(id => {
    const tower = balance.towers[id];
    const branch = balance.forms[id];
    return {
      id,
      label: tower.label,
      costGold: tower.cost,
      rangeCellsText: fmtCells(tower.rangeMilli),
      rangeMilli: tower.rangeMilli,
      branchATitle: `${BRANCH_MARK.A} · ${branch?.A.label ?? '기본 강화'}`,
      branchASummary: branch?.A.summary ?? '공격이 강해져요',
      branchBTitle: `${BRANCH_MARK.B} · ${branch?.B.label ?? '특수 강화'}`,
      branchBSummary: branch?.B.summary ?? '범위와 효과가 넓어져요',
    };
  });
}

// ── 5장 시연·목차 상성 카드(G7): 적 특성 → 잘 잡는 타워(계약 strongVs, 20종) ──

/** 상성 표에 싣는 적 특성 순서. 원화 특성 아이콘이 있는 표지만 싣는다(FOE_TRAIT_ICON). */
const COUNTER_TAGS: readonly FoeTag[] = ['flyer', 'shell', 'swarm', 'runner', 'wisp', 'splitter', 'clay', 'burrow'];

export interface GuideCounterRow {
  tag: FoeTag;
  icon: ArtIconName;
  /** 적 특성 이름(전투 화면과 같은 이름, FOE_LABEL). */
  enemy: string;
  /** 기본형 strongVs에 이 표지를 적은 타워(계약 TOWER_IDS 순서). */
  towers: readonly { id: TowerId; label: string }[];
}

export function buildCounterRows(balance: Balance = BALANCE): readonly GuideCounterRow[] {
  return COUNTER_TAGS.flatMap(tag => {
    const icon = FOE_TRAIT_ICON[tag];
    if (!icon) return [];
    const towers = TOWER_IDS.filter(id => matchupOf(balance, id, 'base').strongVs.includes(tag)).map(id => ({ id, label: balance.towers[id].label }));
    return towers.length ? [{ tag, icon, enemy: FOE_LABEL[tag], towers }] : [];
  });
}

/** 목차의 타워 상성 카드 글. 누르면 상성 시연이 있는 5장이 열린다. */
export const GUIDE_COUNTER_CARD = { title: '타워 상성', sentence: '적 특성마다 잘 잡는 타워가 있어요', chapter: 5 as GuideChapterId } as const;
