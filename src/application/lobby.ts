export { getPublicRecordNotice, subscribePublicRecordNotice } from '../persistence/auth';
import { isRecordSharingEnabled, SETTINGS_CHANGED_EVENT } from '../persistence/settings';
export { isRecordSharingEnabled } from '../persistence/settings';
export function subscribeRecordSharing(listener: () => void): () => void {
  window.addEventListener(SETTINGS_CHANGED_EVENT, listener);
  window.addEventListener('storage', listener);
  return () => { window.removeEventListener(SETTINGS_CHANGED_EVENT, listener); window.removeEventListener('storage', listener); };
}
import { gradeContent, loadGradeContent, PUBLISHED_GRADES, RETRACTIONS, toRuntime } from '../content/banks';
import type { BankFile, RetractionList } from '../contracts/questions';
import {
  computeHonorPoints,
  kstDateKey,
  kstIsoWeekKey,
  type RankingQuery,
  type RankingResponse,
  type SteleCardItem,
  type TelemetrySnapshot,
} from '../contracts/lobby';
import {
  fetchInitialTelemetry,
  fetchRanking,
  flushPendingRunSyncs,
  getPendingSyncCount,
  sendPresenceHeartbeat,
  subscribeRankingSync,
} from '../persistence/lobbyClient';

export { computeHonorPoints, fetchRanking, flushPendingRunSyncs, getPendingSyncCount, kstDateKey, kstIsoWeekKey, subscribeRankingSync };
export type { RankingQuery, RankingResponse, SteleCardItem, TelemetrySnapshot };

/** FNV-1a 32비트 결정론 해시(부동소수점·Math.random 미사용). */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function firstGrapheme(word: string): string {
  const seg = [...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(word)][0];
  return seg?.segment ?? '가';
}

function cleanStudyMeaning(
  q: { type: string; variantTag?: string | undefined; explanation: string },
  answerText: string,
): string {
  if (q.type === 'definition' && q.variantTag !== 'dialect') {
    return answerText.trim();
  }
  return q.explanation
    .trim()
    .replace(/^(?:여기서\s*)?[‘'][^’']+[’'][은는]\s*/, '');
}

function extractStudyExample(
  q: { type: string; stem: string; explanation: string; target: { lemma: string } },
  answerText: string,
): { sentence: string; highlightHint?: string } {
  const cleanEnd = (s: string) => s.trim().replace(/[.!?]+$/, '');

  if (q.type === 'usage') {
    return { sentence: cleanEnd(answerText) };
  }
  // 반의어·유의어 문항도 지문 끝에 빈칸 `( )`을 두는 경우가 있다. 빈칸이 있으면 정답을 채워 예문으로 쓴다.
  if (q.type === 'cloze' || /\(\s*\)/.test(q.stem)) {
    const filled = answerText.trim();
    const withoutLeadPrompt = q.stem
      .trim()
      .replace(
        /^(?:[^()]*\?|[^().!?]*(?:빈칸|괄호|알맞은\s*말|고르세요|고르시오|골라\s*보세요)[^().!?]*[.!])\s+/,
        '',
      );
    const withoutPrompts = withoutLeadPrompt
      .replace(
        /([.!?][”"」』’']?)\s+(?:[^().!?]*\?|[^().!?]*(?:빈칸|괄호|알맞은\s*말|고르세요|고르시오|골라\s*보세요)[^().!?]*[.!])$/,
        '$1',
      )
      .replace(/\s*(?:빈칸|괄호)[^().!?]*[.!?]$/, '');
    const merged = withoutPrompts.replace(/\(\s*\)/g, filled);
    return {
      sentence: cleanEnd(merged.replace(/[「」『』“”"‘’']/g, '')),
      highlightHint: filled,
    };
  }
  const cornerQuoted = /[「『]([^」』]{4,})[」』]/.exec(q.stem);
  if (cornerQuoted?.[1] && /\s/.test(cornerQuoted[1].trim())) {
    return { sentence: cleanEnd(cornerQuoted[1].replace(/[‘’']/g, '')) };
  }

  const dblQuoted = /[“"]([^”"]{4,})[”"]/.exec(q.stem);
  if (dblQuoted?.[1] && /\s/.test(dblQuoted[1].trim())) {
    return { sentence: cleanEnd(dblQuoted[1].replace(/[‘’']/g, '')) };
  }

  const leadQuoted = /^[‘']([^’']{4,})[’']/.exec(q.stem.trim());
  if (leadQuoted?.[1] && leadQuoted[1].trim() !== q.target.lemma && /\s/.test(leadQuoted[1].trim())) {
    return { sentence: cleanEnd(leadQuoted[1]) };
  }

  const twoSent = /^([^?]+?[.!])\s+(?:[^.!?]+\?|[^.!?]*(?:고르세요|고르시오|골라\s*보세요|알맞은\s*것은)[^.!?]*[.!])$/.exec(
    q.stem.trim(),
  );
  if (twoSent?.[1]) {
    return { sentence: cleanEnd(twoSent[1].replace(/[‘’'「」『』“”"]/g, '')) };
  }

  const leadPromptTwoSent = /^(?:[^.!?]+\?|[^.!?]*(?:고르세요|고르시오|골라\s*보세요|알맞은\s*것은)[^.!?]*[.!])\s+([^?]+[.!])$/.exec(
    q.stem.trim(),
  );
  if (leadPromptTwoSent?.[1]) {
    return { sentence: cleanEnd(leadPromptTwoSent[1].replace(/[‘’'「」『』“”"]/g, '')) };
  }

  const stripped = q.stem
    .trim()
    .replace(/^[‘'][^’']+[’'](?:라는|이라는)?(?:\s*말)?의\s*(?:뜻|쓰임).*$/, '')
    .replace(/[‘']([^’']+)[’'](?:라는|이라는)?\s*말의\s*뜻.*$/, '$1')
    .replace(/에서\s*[‘'][^’']+[’'].*$/, '')
    .replace(/[‘’'「」『』“”"]/g, '');
  const candidate = cleanEnd(stripped);
  const looksLikePrompt =
    candidate.length < 4 ||
    !/\s/.test(candidate) ||
    /(?:무엇일까요|알맞은\s*것은|알맞은\s*말을|바른\s*것은|고르시오|고르세요|골라\s*보세요|\?)/.test(candidate);
  return { sentence: looksLikePrompt ? cleanEnd(q.explanation) : candidate };
}

function splitHighlight(
  sentence: string,
  lemma: string,
  highlightHint?: string,
): {
  examplePrefix: string;
  exampleHighlight: string;
  exampleSuffix: string;
} {
  const exactIdx = sentence.indexOf(lemma);
  if (exactIdx >= 0) {
    return {
      examplePrefix: sentence.slice(0, exactIdx),
      exampleHighlight: sentence.slice(exactIdx, exactIdx + lemma.length),
      exampleSuffix: sentence.slice(exactIdx + lemma.length),
    };
  }

  if (highlightHint && highlightHint.length >= 1) {
    const hintIdx = sentence.indexOf(highlightHint);
    if (hintIdx >= 0) {
      return {
        examplePrefix: sentence.slice(0, hintIdx),
        exampleHighlight: sentence.slice(hintIdx, hintIdx + highlightHint.length),
        exampleSuffix: sentence.slice(hintIdx + highlightHint.length),
      };
    }
  }

  const root = lemma.endsWith('다') && lemma.length >= 2 ? lemma.slice(0, -1) : lemma;
  const candidates = [root];
  if (lemma.endsWith('다') && root.length >= 3) {
    candidates.push(root.slice(0, -1));
  }

  for (const stem of candidates) {
    if (stem.length < 1) continue;
    const rootIdx = sentence.indexOf(stem);
    if (rootIdx >= 0) {
      let end = rootIdx + stem.length;
      while (end < sentence.length && !/[\s,.!?’'”")]/.test(sentence[end]!)) end++;
      return {
        examplePrefix: sentence.slice(0, rootIdx),
        exampleHighlight: sentence.slice(rootIdx, end),
        exampleSuffix: sentence.slice(end),
      };
    }
  }
  return { examplePrefix: sentence, exampleHighlight: '', exampleSuffix: '' };
}

function resolveLevelLabel(q: {
  type: string;
  difficultyTier?: string | undefined;
  variantTag?: string | undefined;
  dialectRegion?: string | undefined;
}): string {
  if (q.variantTag === 'dialect') {
    return `${q.dialectRegion && q.dialectRegion !== '공통' ? `${q.dialectRegion} ` : ''}방언 · 도전`;
  }
  if (q.variantTag === 'idiom_proverb') return '관용·속담';
  if (q.difficultyTier === 'challenge') return '도전 어휘';
  if (q.difficultyTier === 'advanced') return '심화 어휘';
  if (q.difficultyTier === 'basic') return '기초 어휘';
  if (q.difficultyTier === 'core') return '핵심 어휘';
  switch (q.type) {
    case 'synonym_context': return '유의어 확장';
    case 'antonym_context': return '반의어 확장';
    case 'usage': return '문장 활용';
    case 'cloze': return '문맥 어휘';
    default: return '기본 뜻풀이';
  }
}

const QUESTION_TYPE_PRIORITY: Record<string, number> = {
  definition: 0,
  cloze: 1,
  usage: 2,
  synonym_context: 3,
  antonym_context: 4,
};

interface StudyQuestionLike {
  readonly id: string;
  readonly revision: number;
  readonly grade: number;
  readonly type: string;
  readonly difficultyTier?: string | undefined;
  readonly variantTag?: string | undefined;
  readonly dialectRegion?: string | undefined;
  readonly target: {
    readonly lemma: string;
    readonly partOfSpeech: string;
    readonly senseKey: string;
  };
  readonly stem: string;
  readonly options: ReadonlyArray<{ readonly id: string; readonly text: string }>;
  readonly correctOptionId: string;
  readonly explanation: string;
  readonly fromBank?: boolean | undefined;
}

function toSteleCardItem(q: StudyQuestionLike, gradeLabel: string): SteleCardItem | null {
  const answerOpt = q.options.find(o => o.id === q.correctOptionId);
  if (!answerOpt || answerOpt.text.trim().length === 0) return null;
  const levelLabel = resolveLevelLabel(q);
  const meaning = cleanStudyMeaning(q, answerOpt.text);
  if (meaning.length === 0) return null;
  const { sentence, highlightHint } = extractStudyExample(q, answerOpt.text);
  const parts = splitHighlight(sentence, q.target.lemma, highlightHint);
  return {
    questionId: q.id,
    lemma: q.target.lemma,
    glyph: firstGrapheme(q.target.lemma),
    partOfSpeech: q.target.partOfSpeech,
    gradeLabel,
    levelLabel,
    meaning,
    explanation: q.explanation,
    ...parts,
  };
}

let rawStudyPoolPromise: Promise<readonly StudyQuestionLike[]> | null = null;
let cachedDefaultAllStudyCards: readonly SteleCardItem[] | null = null;

function loadRawStudyPool(): Promise<readonly StudyQuestionLike[]> {
  if (rawStudyPoolPromise) return rawStudyPoolPromise;
  rawStudyPoolPromise = Promise.all(PUBLISHED_GRADES.map(loadGradeContent)).then(() => {
    const byId = new Map<string, StudyQuestionLike>();
    const orderedBanks = [3,4,5,6].flatMap(g => { const bank = gradeContent(g).bank; return bank?.status === 'published' ? [bank] : []; }).sort((a, b) => {
      if (a.status !== b.status) return a.status === 'published' ? 1 : -1;
      return a.grade - b.grade;
    });
    for (const bank of orderedBanks) {
      for (const q of bank.questions) {
        // 전체 목록은 원학년으로 표시하므로 그 학년의 수준을 쓴다. 공유본의 수준은 오늘의 낱말에서 쓴다.
        if (q.grade !== bank.grade) continue;
        const prev = byId.get(q.id);
        if (!prev || q.revision >= prev.revision) {
          byId.set(q.id, { ...q, fromBank: true });
        }
      }
    }
    return [...byId.values()];
  }).catch((error: unknown) => { rawStudyPoolPromise = null; throw error; });
  return rawStudyPoolPromise;
}

/**
 * 공개 은행(3~6학년)에 수록된 낱말만 로드하여
 * 철회 문항을 배제한 뒤 학년·낱말 뜻 단위로 정제된 학습 카드 풀을 반환한다(미검수 초안 배제).
 */
export async function loadAllStudyCards(
  retractions: RetractionList = RETRACTIONS,
): Promise<readonly SteleCardItem[]> {
  if (retractions === RETRACTIONS && cachedDefaultAllStudyCards) {
    return cachedDefaultAllStudyCards;
  }

  const rawPool = await loadRawStudyPool();
  const retractedKeys = new Set(retractions.entries.map(e => `${e.questionId}@${e.revision}`));
  const active = rawPool.filter(q => !retractedKeys.has(`${q.id}@${q.revision}`));

  active.sort((a, b) => {
    const pa = QUESTION_TYPE_PRIORITY[a.type] ?? 9;
    const pb = QUESTION_TYPE_PRIORITY[b.type] ?? 9;
    if (pa !== pb) return pa - pb;
    if (a.grade !== b.grade) return a.grade - b.grade;
    return a.id.localeCompare(b.id);
  });

  const seenSenses = new Set<string>();
  const cards: SteleCardItem[] = [];
  for (const q of active) {
    const senseId = `${q.grade}:${q.target.lemma}:${q.target.senseKey}`;
    if (seenSenses.has(senseId)) continue;
    const card = toSteleCardItem(q, `${q.grade}학년`);
    if (!card) continue;
    seenSenses.add(senseId);
    cards.push(card);
  }

  if (retractions === RETRACTIONS) {
    cachedDefaultAllStudyCards = cards;
  }
  return cards;
}

/** 초기 진입 시 전체 낱말 풀에서 무작위 시작 인덱스를 고른다(Math.random 미사용). */
export function pickRandomInitialStudyIndex(count: number): number {
  if (count <= 1) return 0;
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0]! >>> 0) % count;
}

/**
 * 오늘의 낱말 공부: 선호 학년의 공개 어휘를 철회 문항 배제 후 추출하고,
 * KST 일자 시드를 기준으로 수준이 섞이도록 배치한다.
 */
export function selectDailySteleCards(
  preferredGrade: number = 3,
  now: Date = new Date(),
  retractions: RetractionList = RETRACTIONS,
): SteleCardItem[] {
  const orderedGrades = [preferredGrade >= 3 && preferredGrade <= 6 ? preferredGrade : 3];
  const dateKey = kstDateKey(now);
  const seenSenses = new Set<string>();
  const buckets = new Map<string, Array<{ card: SteleCardItem; score: number }>>();

  for (const g of orderedGrades) {
    const bank = gradeContent(g).bank;
    if (!bank || bank.status !== 'published') continue;
    const runtime = toRuntime(bank, retractions);
    if (runtime.length === 0) continue;

    const baseSeed = fnv1a32(`${dateKey}:${bank.bankId}:${bank.bankVersion}`);
    const sorted = [...runtime].sort((a, b) => {
      const pa = QUESTION_TYPE_PRIORITY[a.type] ?? 9;
      const pb = QUESTION_TYPE_PRIORITY[b.type] ?? 9;
      if (pa !== pb) return pa - pb;
      return a.id.localeCompare(b.id);
    });

    const gradeLabel = `${g}학년`;
    for (const q of sorted) {
      const senseId = `${g}:${q.target.senseKey}`;
      if (seenSenses.has(senseId)) continue;
      const card = toSteleCardItem(q, gradeLabel);
      if (!card) continue;
      seenSenses.add(senseId);

      const bucketKey = `${gradeLabel}:${card.levelLabel}`;
      const list = buckets.get(bucketKey) ?? [];
      list.push({ card, score: fnv1a32(`${baseSeed}:${q.id}:${q.revision}`) });
      buckets.set(bucketKey, list);
    }
  }

  if (buckets.size === 0) return [];

  const bucketKeys = [...buckets.keys()].sort((a, b) => {
    const sa = fnv1a32(`${dateKey}:bucket:${a}`);
    const sb = fnv1a32(`${dateKey}:bucket:${b}`);
    return sa - sb || a.localeCompare(b);
  });

  for (const key of bucketKeys) {
    buckets.get(key)!.sort((a, b) => a.score - b.score || a.card.questionId.localeCompare(b.card.questionId));
  }

  // 수준·학년 버킷을 라운드로빈으로 교차 배치하여 연속 탐색 시에도 다양한 수준이 고르게 노출된다.
  const interleaved: SteleCardItem[] = [];
  let cursor = 0;
  let added = true;
  while (added) {
    added = false;
    for (const key of bucketKeys) {
      const item = buckets.get(key)![cursor];
      if (item) {
        interleaved.push(item.card);
        added = true;
      }
    }
    cursor++;
  }

  return interleaved;
}

/**
 * 랜덤 낱말 선택기: 직전 낱말과 겹치지 않으며, 아직 보지 않은 전체 낱말 중
 * 무작위로 뽑아 서버 내 모든 학년·수준 어휘가 고르게 랜덤 노출되도록 한다.
 */
export function pickRandomStudyIndex(
  cards: readonly SteleCardItem[],
  currentIndex: number,
  visited: ReadonlySet<number> = new Set(),
): number {
  if (cards.length <= 1) return 0;
  const safeCurrent = ((currentIndex % cards.length) + cards.length) % cards.length;
  const currentCard = cards[safeCurrent]!;
  const currentKey = `${currentCard.gradeLabel}:${currentCard.levelLabel}`;

  const allOthers: number[] = [];
  const unvisited: number[] = [];
  const unvisitedDifferentLevel: number[] = [];
  const differentLevel: number[] = [];

  for (let i = 0; i < cards.length; i++) {
    if (i === safeCurrent) continue;
    allOthers.push(i);
    if (cards[i]!.lemma === currentCard.lemma) continue;
    const key = `${cards[i]!.gradeLabel}:${cards[i]!.levelLabel}`;
    const isDiff = key !== currentKey;
    if (isDiff) differentLevel.push(i);
    if (!visited.has(i)) {
      unvisited.push(i);
      if (isDiff) unvisitedDifferentLevel.push(i);
    }
  }

  const pool =
    unvisitedDifferentLevel.length > 0
      ? unvisitedDifferentLevel
      : unvisited.length > 0
        ? unvisited
        : differentLevel.length > 0
          ? differentLevel
          : allOthers;

  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return pool[(buf[0]! >>> 0) % pool.length]!;
}

const ownGradeStudyCache = new WeakMap<BankFile, WeakMap<RetractionList, readonly SteleCardItem[]>>();

/**
 * 이미 적재된 특정 학년 공개 은행에서 원학년 문항만 추출해 오늘의 낱말 카드 목록을 만든다.
 * 은행·철회 목록 조합별로 WeakMap에 캐시하여 랜덤 전환 시 재계산 비용을 없앤다.
 */
export function getOwnGradeStudyCards(
  grade: number,
  retractions: RetractionList = RETRACTIONS,
): readonly SteleCardItem[] {
  if (!Number.isInteger(grade) || grade < 3 || grade > 6) return [];
  const bank = gradeContent(grade).bank;
  if (!bank || bank.status !== 'published') return [];

  let byRetraction = ownGradeStudyCache.get(bank);
  if (!byRetraction) {
    byRetraction = new WeakMap();
    ownGradeStudyCache.set(bank, byRetraction);
  }
  const hit = byRetraction.get(retractions);
  if (hit) return hit;

  const active = toRuntime(bank, retractions).filter(q => q.grade === bank.grade);
  active.sort((a, b) => {
    const pa = QUESTION_TYPE_PRIORITY[a.type] ?? 9;
    const pb = QUESTION_TYPE_PRIORITY[b.type] ?? 9;
    if (pa !== pb) return pa - pb;
    return a.id.localeCompare(b.id);
  });

  const gradeLabel = `${bank.grade}학년`;
  const seenSenses = new Set<string>();
  const cards: SteleCardItem[] = [];
  for (const q of active) {
    const senseId = `${q.grade}:${q.target.lemma}:${q.target.senseKey}`;
    if (seenSenses.has(senseId)) continue;
    const card = toSteleCardItem(q, gradeLabel);
    if (!card) continue;
    seenSenses.add(senseId);
    cards.push(card);
  }

  byRetraction.set(retractions, cards);
  return cards;
}

/** 현재까지 브라우저에 적재 완료된 공개 학년들의 오늘의 낱말 카드를 모두 모은다(오프라인 폴백용). */
export function getLoadedStudyCards(
  retractions: RetractionList = RETRACTIONS,
): readonly SteleCardItem[] {
  return PUBLISHED_GRADES.flatMap(g => getOwnGradeStudyCards(g, retractions));
}

/**
 * 블록 순환 방식 학년 선택기:
 * 남은 후보 학년에서 무작위로 하나를 고르고, 후보가 비면 직전 학년을 제외해 리필한다.
 * 4개 학년이 공개되어 있을 때 연속 4회마다 전학년을 고르게 한 번씩 노출하며 직전 학년 연속 중복을 피한다.
 */
export function pickRandomStudyGrade(
  grades: readonly number[],
  currentGrade: number | null,
  remaining: readonly number[],
  randomUint32?: () => number,
): { grade: number; remaining: number[] } | null {
  if (grades.length === 0) return null;
  const gradeSet = new Set(grades);
  let pool = remaining.filter(g => gradeSet.has(g));
  if (pool.length === 0) {
    const refilled = grades.length > 1 && currentGrade !== null
      ? grades.filter(g => g !== currentGrade)
      : [...grades];
    pool = refilled.length > 0 ? refilled : [...grades];
  }
  const rand = randomUint32
    ? randomUint32() >>> 0
    : (() => {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        return buf[0]! >>> 0;
      })();
  const picked = pool[rand % pool.length]!;
  return {
    grade: picked,
    remaining: pool.filter(g => g !== picked),
  };
}

/**
 * 카드 풀에서 직전 낱말(ID·표제어)과 겹치지 않으며 미방문·다른 수준을 우선하여 무작위 카드를 고른다.
 */
export function pickRandomStudyCard(
  cards: readonly SteleCardItem[],
  currentCard: SteleCardItem | null,
  visitedIds: ReadonlySet<string> = new Set(),
): SteleCardItem | null {
  if (cards.length === 0) return null;
  if (cards.length === 1) return cards[0]!;

  const currentKey = currentCard ? `${currentCard.gradeLabel}:${currentCard.levelLabel}` : null;
  const allOthers: SteleCardItem[] = [];
  const unvisited: SteleCardItem[] = [];
  const unvisitedDifferentLevel: SteleCardItem[] = [];
  const differentLevel: SteleCardItem[] = [];

  for (const card of cards) {
    if (currentCard && (card.questionId === currentCard.questionId || card.lemma === currentCard.lemma)) {
      continue;
    }
    allOthers.push(card);
    const isDiff = currentKey !== null && `${card.gradeLabel}:${card.levelLabel}` !== currentKey;
    if (isDiff) differentLevel.push(card);
    if (!visitedIds.has(card.questionId)) {
      unvisited.push(card);
      if (isDiff) unvisitedDifferentLevel.push(card);
    }
  }

  const pool =
    unvisitedDifferentLevel.length > 0
      ? unvisitedDifferentLevel
      : unvisited.length > 0
        ? unvisited
        : differentLevel.length > 0
          ? differentLevel
          : allOthers.length > 0
            ? allOthers
            : cards;

  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return pool[(buf[0]! >>> 0) % pool.length]!;
}

const QUIRKY_STATES = [
  '잠덜깬', '배고픈', '길잃은', '하품하는', '간식찾는', '딴청피우는',
  '안경찾는', '앞니빠진', '방금일어난', '도시락숨긴', '딸꾹질하는', '헛기침하는',
  '살금살금', '뒤뚱뒤뚱', '깜빡졸던', '신발짝짝이', '까치집머리', '연필굴리는',
  '초코우유찾는', '밤새책읽은', '일기밀린', '준비물잊은', '몸풀기중인', '눈비비는',
] as const;

const QUIRKY_ROLES = [
  '수문장', '사령관', '마법사', '궁수장', '방패병', '정찰병', '학술관', '성문지기',
  '부엉이', '호랑이', '너구리', '다람쥐', '수달', '오소리', '고슴도치', '두더지',
  '북극곰', '펭귄', '까마귀', '참새',
] as const;

const SNACK_PROPS = [
  '떡볶이', '붕어빵', '호떡', '군고구마', '감자튀김', '단팥빵', '찰옥수수', '귤까기',
  '솜사탕', '식혜', '누룽지', '주먹밥', '팥빙수', '약과', '강냉이', '메추리알',
  '김밥꼬투리', '지우개가루', '색종이', '종이학', '딱지', '구슬', '분필', '도토리', '꽈배기',
] as const;

const GRAND_TITLES = [
  '연금술사', '대장군', '수호신', '감별사', '명사수', '평론가', '연구회장', '특공대장',
  '수집가', '박사님', '기사단장', '원정대장', '보안관', '전략가', '심판관', '장인',
] as const;

const WORDPLAY_TOPICS = [
  '맞춤법', '띄어쓰기', '받아쓰기', '국어사전', '속담백과', '사자성어', '비유법', '끝말잇기',
  '낱말퍼즐', '어휘력', '겹받침', '된소리', '의성어', '의태어', '유의어', '반의어',
  '방언사전', '수수께끼', '책갈피', '순우리말',
] as const;

const WORDPLAY_TITLES = [
  '보안관', '해결사', '끝판왕', '만점왕', '일타강사', '탐정단', '마술사',
  '수호대', '능력자', '수집왕', '요정', '장인', '박사', '고수',
] as const;

const FIELD_SPOTS = [
  '성문앞', '망루위', '방패뒤', '참나무아래', '비석옆', '성벽모퉁이',
  '작전실', '훈련장', '포탑옆', '최전방', '성곽길', '수비진',
] as const;

const FIELD_GUESTS = [
  '낮잠고양이', '고구마장수', '다람쥐대장', '숨은고수', '간식당번', '응원단장', '비둘기',
  '복슬강아지', '청개구리', '주먹밥요정', '독서왕', '깍두기', '붕어빵장수', '고슴도치',
] as const;

const MIMETIC_WORDS = [
  '우당탕탕', '두근두근', '폴짝폴짝', '데굴데굴', '엉금엉금', '번쩍번쩍',
  '콩콩뛰는', '배시시웃는', '눈만끔뻑', '볼빵빵한', '귀쫑긋한', '꼬리살랑',
  '복슬복슬', '말랑말랑', '반질반질', '기웃기웃', '두리번대는', '신나서뛰는',
] as const;

const CRITTER_HEROES = [
  '다람쥐', '청설모', '산토끼', '아기곰', '햄스터', '사막여우', '호랑이', '거북이',
  '진돗개', '치즈냥', '까치', '수달', '너구리', '오소리', '물개', '판다', '미어캣', '쿼카',
] as const;

const SIGNATURE_WITTY_NICKS = [
  // 속담·사자성어 유쾌한 비틀기
  '소잃고타워고침', '돌다리두드리다지각', '천리길도간식부터', '금강산도급식후경',
  '호랑이도간식찾음', '등잔밑에간식숨김', '가는말이길잃음', '식은죽도불어먹음',
  '떡본김에다먹음', '누워서떡만먹음', '꿩대신닭다리', '세살버릇백웨이브',
  '박수칠때타워짓기', '사공많아배가산행', '새우등안터짐', '우물안개구리대장',
  '벼락치기장학생', '백지장도혼자듦', '개천에서용출동', '원숭이도나무타기왕',
  '티끌모아포탑건설', '시작이반나머진간식', '고생끝에골드온다', '낮말은새가받아적음',
  '박학다식다람쥐', '우유부단마법사', '동문서답앵무새', '유비무환방패병',
  '일석삼조대포병', '천하태평나무늘보',
  // 타워 디펜스·왕국 전장 개그
  '성문열고환영할뻔', '보스랑눈마주침', '포탑세우다깜빡잠', '일웨이브부터진심',
  '마법봉으로등긁기', '투구쓰고앞안보임', '방패로썰매타기', '화살대신분필',
  '창병인데효자손', '얼음타워팥빙수', '화염타워군고구마', '번개타워충전중',
  '대포로박터뜨리기', '깃발타워응원단장', '궁수탑옆자리예약', '성벽위도시락까기',
  '화살통속다람쥐', '보물상자속청개구리', '얼떨결에수문장', '얼떨결에사령관',
  '엉겁결에영웅됨', '골드모으는다람쥐', '성문앞붕어빵가게', '퇴근하고싶은보스',
  '길잘못든몬스터', '수호비석광택장인', '낮잠수문장', '방패썰매왕',
  // 어휘·퀴즈·학교생활 공감 유머
  '모르겠어요안누름', '해설까지다읽는편', '보기가다정답같음', '고민끝에정답맞힘',
  '사전두께만큼강함', '사전베고낮잠자기', '적군도반한어휘력', '말로이기는수문장',
  '어제배운낱말출동', '아는낱말총동원', '받침하나안틀림', '쉬는시간일등주자',
  '급식실일등공신', '우유당번에이스', '칠판지우기장인', '분필깎기장인',
  '발바닥젤리대장', '국어시간눈반짝', '수수께끼출제위원', '한글날태어난기분',
  '방언까지섭렵함', '급식특공대', '간식사령부', '도토리부자',
  '붕어빵장군', '사전탐험대', '받아쓰기신',
] as const;

const PATTERN_CUMULATIVE_WEIGHTS = [18, 36, 51, 63, 75, 100] as const;
const RECENT_NICK_LIMIT = 24;
const recentNicknames: string[] = [];
let lastNicknamePattern = -1;

function pickFrom<T>(arr: readonly T[], rand: number): T {
  return arr[(rand >>> 0) % arr.length]!;
}

function buildNicknameByPattern(pattern: number, r1: number, r2: number): string {
  switch (pattern) {
    case 0:
      return `${pickFrom(QUIRKY_STATES, r1)}${pickFrom(QUIRKY_ROLES, r2)}`;
    case 1:
      return `${pickFrom(SNACK_PROPS, r1)}${pickFrom(GRAND_TITLES, r2)}`;
    case 2:
      return `${pickFrom(WORDPLAY_TOPICS, r1)}${pickFrom(WORDPLAY_TITLES, r2)}`;
    case 3:
      return `${pickFrom(FIELD_SPOTS, r1)}${pickFrom(FIELD_GUESTS, r2)}`;
    case 4:
      return `${pickFrom(MIMETIC_WORDS, r1)}${pickFrom(CRITTER_HEROES, r2)}`;
    default:
      return pickFrom(SIGNATURE_WITTY_NICKS, (r1 ^ r2) >>> 0);
  }
}

/** 추천기가 낼 수 있는 모든 별명. 시험에서 욕설 차단(nicknameFilter)에 걸리는 추천이 없는지 전수 확인할 때 쓴다. */
export function listRecommendableNicknames(): string[] {
  const pairs: [readonly string[], readonly string[]][] = [
    [QUIRKY_STATES, QUIRKY_ROLES],
    [SNACK_PROPS, GRAND_TITLES],
    [WORDPLAY_TOPICS, WORDPLAY_TITLES],
    [FIELD_SPOTS, FIELD_GUESTS],
    [MIMETIC_WORDS, CRITTER_HEROES],
  ];
  const all = pairs.flatMap(([a, b]) => a.flatMap(x => b.map(y => `${x}${y}`)));
  return [...all, ...SIGNATURE_WITTY_NICKS];
}

/**
 * 재치 있는 다중 문형 출정 별명 랜덤 추천기(4~10자, cleanNickname 100% 통과).
 * 6가지 서로 다른 유머 구조(엉뚱 상태·간식 직함·국어 개그·전장 반전·의태어 동물·속담 패러디 단독형)를
 * 연속 중복 없이 순환하며, 최근 추천 이력까지 피해 매번 색다른 별명을 뽑는다.
 * ESLint 규칙에 따라 Math.random()을 쓰지 않고 crypto.getRandomValues만 사용한다.
 */
export function recommendNickname(previous = ''): string {
  const trimmedPrev = previous.trim();
  const buf = new Uint32Array(24);
  crypto.getRandomValues(buf);

  for (let attempt = 0; attempt < 8; attempt++) {
    const base = attempt * 3;
    const roll = buf[base]! % 100;
    let pattern = PATTERN_CUMULATIVE_WEIGHTS.findIndex(w => roll < w);
    if (pattern < 0) pattern = 5;
    if (pattern === lastNicknamePattern) {
      pattern = (pattern + 1 + (buf[base + 1]! % 5)) % 6;
    }

    const candidate = buildNicknameByPattern(pattern, buf[base + 1]!, buf[base + 2]!);
    if (candidate !== trimmedPrev && !recentNicknames.includes(candidate)) {
      lastNicknamePattern = pattern;
      recentNicknames.push(candidate);
      if (recentNicknames.length > RECENT_NICK_LIMIT) recentNicknames.shift();
      return candidate;
    }
  }

  for (let i = 0; i < SIGNATURE_WITTY_NICKS.length; i++) {
    const fallback = SIGNATURE_WITTY_NICKS[(buf[0]! + i) % SIGNATURE_WITTY_NICKS.length]!;
    if (fallback !== trimmedPrev) {
      lastNicknamePattern = 5;
      recentNicknames.push(fallback);
      if (recentNicknames.length > RECENT_NICK_LIMIT) recentNicknames.shift();
      return fallback;
    }
  }
  return SIGNATURE_WITTY_NICKS[0];
}

/**
 * 접속 신호 간격. 서버의 "지금 접속"은 최근 5분 안에 신호를 보낸 기기라, 그보다 짧게(3분) 보낸다.
 * 서버는 같은 기기의 접속 기록을 60초에 한 번만 고치므로 이 간격이면 신호 한 번에 쓰기 행이 1~3개다.
 */
export const PRESENCE_HEARTBEAT_MS = 3 * 60_000;

/**
 * 게임 화면이 열려 있는 동안 접속 신호를 보낸다. 판 시작 때 서버가 이미 접속으로 세므로 첫 신호는 3분 뒤다.
 * 탭이 가려져 있으면 보내지 않고, 다시 보일 때 마지막 신호에서 3분이 지났으면 바로 보낸다. 돌려준 함수로 멈춘다.
 */
export function startPlayPresenceHeartbeat(intervalMs: number = PRESENCE_HEARTBEAT_MS): () => void {
  let lastSentAt = Date.now();
  const beat = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (Date.now() - lastSentAt < intervalMs - 1000) return;
    lastSentAt = Date.now();
    void sendPresenceHeartbeat();
  };
  const timer = setInterval(beat, intervalMs);
  const onVisibility = () => beat();
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  return () => {
    clearInterval(timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
  };
}

/**
 * 상단 4대 지표 전용 격리 스토어.
 * 접속자 수는 실시간 연결 대신 서버의 "최근 5분 안에 홈을 열었거나 게임 중 신호를 보낸 기기 수"다(호스팅 계획서 §5.2).
 * 홈이 보이는 동안 3분마다 접속 신호로 오늘·누적 지표를 새로 받는다(켜 둔 교실 화면도 숫자가 멈추지 않게).
 * 지표가 바뀌어도 TelemetryStrip만 다시 그려지고 별명 입력창은 리렌더링되지 않는다.
 */
export interface LobbyTelemetryStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): TelemetrySnapshot;
  start(playerId: string): () => void;
  refreshCounts(playerId: string, kind?: 'visit' | 'heartbeat'): Promise<void>;
}

export function createLobbyTelemetryStore(): LobbyTelemetryStore {
  let snapshot: TelemetrySnapshot = {
    status: 'loading',
    onlineNow: null,
    todayPlays: 0,
    todayVisitors: null,
    totalVisitors: null,
    totalPlays: 0,
    updatedAtIso: null,
  };
  const listeners = new Set<() => void>();
  let refreshSequence = 0;

  const emit = () => {
    for (const l of listeners) l();
  };

  const setPatch = (patch: Partial<TelemetrySnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    emit();
  };

  const refreshCounts = async (playerId: string, kind: 'visit' | 'heartbeat' = 'visit') => {
    const sequence = ++refreshSequence;
    const sharing = isRecordSharingEnabled();
    const initial = await fetchInitialTelemetry(playerId, kind);
    // 이전 연결·이전 동의 상태의 늦은 응답은 최신 RPC 결과를 덮지 않는다.
    if (sequence !== refreshSequence || sharing !== isRecordSharingEnabled()) return;
    // 주기 갱신·새로고침 단추가 한 번 실패했다고 보이던 서버 집계를 지우지 않는다(다음 갱신이 다시 받는다).
    if (kind === 'heartbeat' && initial.status !== 'live' && snapshot.status === 'live') return;
    setPatch({
      status: sharing ? initial.status : 'disabled',
      onlineNow: sharing ? initial.onlineNow : null,
      todayPlays: initial.todayPlays,
      todayVisitors: initial.todayVisitors,
      totalVisitors: initial.totalVisitors,
      totalPlays: initial.totalPlays,
      updatedAtIso: initial.updatedAtIso,
    });
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    refreshCounts,
    start(playerId: string) {
      let active = true;
      let lastRefreshAt = Date.now();
      void flushPendingRunSyncs({ force: true });
      void refreshCounts(playerId);

      const offSync = subscribeRankingSync(() => {
        if (!active) return;
        lastRefreshAt = Date.now();
        void refreshCounts(playerId);
      });
      const onOnline = () => {
        if (!active) return;
        lastRefreshAt = Date.now();
        void flushPendingRunSyncs({ force: true });
        void refreshCounts(playerId);
      };
      const onVisibility = () => {
        if (!active || typeof document === 'undefined' || document.visibilityState !== 'visible') return;
        void flushPendingRunSyncs();
        const now = Date.now();
        if (now - lastRefreshAt >= 15_000) {
          lastRefreshAt = now;
          void refreshCounts(playerId);
        }
      };
      window.addEventListener('online', onOnline);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
      // 홈에 머무는 동안 지표를 새로 받으면서 접속 신호도 보낸다. 가려진 탭은 건너뛰고, 다시 보일 때 위 onVisibility가 받는다.
      const heartbeat = setInterval(() => {
        if (!active || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
        if (Date.now() - lastRefreshAt < PRESENCE_HEARTBEAT_MS - 1000) return;
        lastRefreshAt = Date.now();
        void refreshCounts(playerId, 'heartbeat');
      }, PRESENCE_HEARTBEAT_MS);

      return () => {
        active = false;
        refreshSequence++;
        clearInterval(heartbeat);
        offSync();
        window.removeEventListener('online', onOnline);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
      };
    },
  };
}

export const lobbyTelemetryStore = createLobbyTelemetryStore();
