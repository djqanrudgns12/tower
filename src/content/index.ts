import balanceJson from '../../docs/contracts/balance.candidate.v0.4.json';
import balanceV2Json from '../../docs/contracts/balance.v2.json';
import mapsJson from '../../docs/contracts/maps.candidate.v0.4.json';
import defaultsJson from '../../docs/contracts/product.defaults.v0.5.json';
import { balanceSchema, type DifficultyId, type TowerId } from '../contracts/balance';
import { balanceV2Schema } from '../contracts/balanceV2';
import { mapsFileSchema, type MapConfig } from '../contracts/maps';
import { bankFileSchema, bankManifestSchema, difficultyGateSchema, readingLoad, retractionListSchema, type BankFile, type DifficultyTier, type RetractionList } from '../contracts/questions';
import { createContext, isQuestionEligibleForDifficulty, type DifficultyGate, type GameContext, type RuntimeQuestion } from '../domain/context';
import { compileR6Balance } from '../domain/r6Balance';
import manifestJson from './questions/manifest.json';
import { createGradeLoader, type BankLoader } from './gradeLoader';
import practiceJson from './questions/practice.json';
import retractionsJson from './retractions.json';

// 계약 JSON을 런타임 스키마로 한 번 검사한 뒤 쓴다. 숨은 상수를 화면·도메인에 따로 두지 않는다(PRD §10.1).
export const BALANCE = balanceSchema.parse(balanceJson);
export const MAPS: readonly MapConfig[] = mapsFileSchema.parse(mapsJson).maps;
export const DEFAULTS = defaultsJson;

export const PILOT_TOWERS = defaultsJson.pilot.towers as TowerId[];
export const RETRACTIONS: RetractionList = retractionListSchema.parse(retractionsJson);

// 사용자에게는 공동검수를 통과한 공개 은행(grade<N>.json, status=published)만 싣는다(PRD §9.3 "승인 문항만 배포",
// §9.4 "미승인 문항을 가져오지 않는다"). 공동검수 전 후보 은행(grade<N>.candidate.json)은 제작 도구만 읽고 번들에 넣지 않는다.
const publishedRaw = import.meta.glob<unknown>('./questions/grade[3-6].json', { import: 'default' });
const manifest = bankManifestSchema.parse(manifestJson);
const loaders: Record<number, BankLoader> = {};
for (const entry of manifest.banks) {
  const load = publishedRaw[`./questions/grade${entry.grade}.json`];
  if (load) loaders[entry.grade] = load;
}
const gradeLoader = createGradeLoader(manifest, loaders, { 3: () => import('./questions/grade3.dev.json').then(module => module.default) });
export const PUBLISHED_GRADES: readonly number[] = gradeLoader.publishedGrades;
export const isGradeAvailable = gradeLoader.available;
export const gradeLoadState = gradeLoader.state;
export const subscribeGradeContent = gradeLoader.subscribe;
export const prefetchGradeContent = gradeLoader.prefetch;

export const DIFFICULTY_GATE: DifficultyGate = difficultyGateSchema.parse(defaultsJson.questionSelection.difficultyGate);

export interface GradeContent {
  grade: number;
  map: MapConfig;
  bank: BankFile | null;
}

export function gradeContent(grade: number): GradeContent {
  const map = MAPS.find(m => m.grade === grade);
  if (!map) throw new Error(`${grade}학년 맵이 없다`);
  return { grade, map, bank: gradeLoader.peek(grade) };
}

/** 문제 본문이 필요한 화면·도구의 진입점. 같은 학년의 동시 호출은 하나로 합친다. */
export async function loadGradeContent(grade: number): Promise<GradeContent> {
  gradeContent(grade); // 지원하지 않는 학년은 파일 요청 전에 거절한다.
  await gradeLoader.load(grade);
  return gradeContent(grade);
}

interface RuntimeBankCacheEntry {
  list: RuntimeQuestion[];
  map: ReadonlyMap<string, RuntimeQuestion>;
}

const runtimeBankCache = new WeakMap<BankFile, WeakMap<RetractionList, RuntimeBankCacheEntry>>();
const EMPTY_REVIEW_MAP: ReadonlyMap<string, RuntimeQuestion> = new Map();

function getRuntimeEntry(bank: BankFile, retractions: RetractionList): RuntimeBankCacheEntry {
  let byRetraction = runtimeBankCache.get(bank);
  if (!byRetraction) {
    byRetraction = new WeakMap();
    runtimeBankCache.set(bank, byRetraction);
  }
  const hit = byRetraction.get(retractions);
  if (hit) return hit;

  const retracted = retractions.entries.length > 0
    ? new Set(retractions.entries.map(e => `${e.questionId}@${e.revision}`))
    : null;
  const list: RuntimeQuestion[] = [];
  const map = new Map<string, RuntimeQuestion>();
  for (let i = 0; i < bank.questions.length; i++) {
    const q = bank.questions[i]!;
    if (retracted && retracted.has(`${q.id}@${q.revision}`)) continue;
    const rq: RuntimeQuestion = { ...q, readingLoad: readingLoad(q) };
    list.push(rq);
    map.set(rq.id, rq);
  }
  const built: RuntimeBankCacheEntry = { list, map };
  byRetraction.set(retractions, built);
  return built;
}

/** 철회 목록을 겹친 뒤 남은 문항. 같은 ID라도 철회된 revision만 뺀다(PRD §9.5, A26). */
export function toRuntime(bank: BankFile, retractions: RetractionList = RETRACTIONS): RuntimeQuestion[] {
  return getRuntimeEntry(bank, retractions).list.slice();
}

/** 복습 화면용 조회. 철회된 문항은 해설을 다시 보여 주지 않는다. 문항이 하나도 없어도 던지지 않는다. */
export function reviewQuestions(grade: number): ReadonlyMap<string, RuntimeQuestion> {
  const { bank } = gradeContent(grade);
  return bank ? getRuntimeEntry(bank, RETRACTIONS).map : EMPTY_REVIEW_MAP;
}

/**
 * 첫 연습 판(PRD §12.2): 문제 1개 → 골드 → 레일 포탑 설치 → 적 3마리 → 생존 회복. 시즌 2(R6) 규칙과 전장·기물을 그대로 쓰되
 * 시도 수·마릿수·등장 간격만 줄인다. 문항은 연습 전용 묶음이며 정규 은행·기록에 쓰지 않는다.
 */
export const PRACTICE = { grade: 3, difficulty: 'Easy' as DifficultyId, seed: 20261028, enemies: 3, spawnIntervalMs: 2200 };
const practiceBank = bankFileSchema.parse(practiceJson);

export function practiceContext(): GameContext {
  const rules = structuredClone(balanceV2Schema.parse(balanceV2Json));
  rules.run.prepAttempts.firstWave = 1;
  rules.waves.count = { ...rules.waves.count, base: PRACTICE.enemies, step: 0, max: PRACTICE.enemies };
  rules.waves.spawnIntervalMs = { ...rules.waves.spawnIntervalMs, overrides: { 1: PRACTICE.spawnIntervalMs } };
  const balance = compileR6Balance(BALANCE, rules);
  balance.balanceVersion = `${rules.balanceVersion}+practice`;
  const map = MAPS.find(m => m.id === rules.prototypeMap);
  if (!map) throw new Error('연습 맵이 없다');
  return createContext({ balance, difficulty: PRACTICE.difficulty, map, questions: toRuntime(practiceBank), battleReadingLoadMax: 70 });
}

export const PRACTICE_BANK = { bankId: practiceBank.bankId, bankVersion: practiceBank.bankVersion };

/**
 * 튜토리얼 완료 후 ‘이어서 자유 연습하기’ 전용 문맥.
 * 정규 밸런스 싱글톤을 건드리지 않고, 선택 학년의 공개 문제은행(미로딩 시 연습 은행)과 넉넉한 시작 골드(240G)를 제공한다.
 */
export const FREE_PRACTICE = { startGold: 240, prepFirstWave: 2, prepLaterWaves: 2, waveBase: 10, waveStep: 2, waveMax: 24 } as const;

export function freePracticeContext(grade: number): { ctx: GameContext; bankId: string; bankVersion: string; grade: number } {
  const rules = structuredClone(balanceV2Schema.parse(balanceV2Json));
  rules.run.startGold = FREE_PRACTICE.startGold;
  rules.run.prepAttempts = { firstWave: FREE_PRACTICE.prepFirstWave, laterWaves: FREE_PRACTICE.prepLaterWaves };
  rules.waves.count = { ...rules.waves.count, base: FREE_PRACTICE.waveBase, step: FREE_PRACTICE.waveStep, max: FREE_PRACTICE.waveMax };
  const balance = compileR6Balance(BALANCE, rules);
  balance.balanceVersion = `${rules.balanceVersion}+practice`;
  const map = MAPS.find(m => m.id === rules.prototypeMap);
  if (!map) throw new Error('자유 연습 맵이 없다');
  const { bank } = gradeContent(grade);
  const active = bank ? toRuntime(bank, RETRACTIONS) : [];
  const eligible = active.filter(q => isQuestionEligibleForDifficulty(q, 'Easy', DIFFICULTY_GATE));
  if (bank && eligible.length >= 10) {
    const caps = defaultsJson.questionSelection.battleReadingLoadMaxSyllables as Record<string, number>;
    const schedules = defaultsJson.questionSelection.difficultyTierSchedule as Record<DifficultyId, DifficultyTier[]>;
    const ctx = createContext({
      balance,
      difficulty: 'Easy',
      map,
      questions: eligible,
      battleReadingLoadMax: caps[String(grade)] ?? 70,
      tierSchedule: schedules.Easy,
    });
    return { ctx: { ...ctx, questionGrade: grade }, bankId: bank.bankId, bankVersion: bank.bankVersion, grade };
  }
  const ctx = createContext({ balance, difficulty: 'Easy', map, questions: toRuntime(practiceBank), battleReadingLoadMax: 70 });
  return { ctx, bankId: PRACTICE_BANK.bankId, bankVersion: PRACTICE_BANK.bankVersion, grade: PRACTICE.grade };
}

export class ContentUnavailableError extends Error {
  constructor(message: string) { super(message); this.name = 'ContentUnavailableError'; }
}
export class ContentNotLoadedError extends Error {
  constructor(grade: number) { super(`${grade}학년 문제를 먼저 불러와야 한다`); this.name = 'ContentNotLoadedError'; }
}

export function contextFor(grade: number, difficulty: DifficultyId, retractions: RetractionList = RETRACTIONS): GameContext {
  const { map, bank } = gradeContent(grade);
  if (!bank) {
    if (isGradeAvailable(grade)) throw new ContentNotLoadedError(grade);
    throw new ContentUnavailableError(`${grade}학년 문제은행이 아직 없다`);
  }
  const active = toRuntime(bank, retractions);
  // 전부 철회되면 판을 시작하지 않는다. 학생 패배가 아니라 복구 안내다(PRD §16.2).
  if (active.length === 0) throw new ContentUnavailableError(`${grade}학년 문항이 모두 철회되었다`);
  const questions = active.filter(q => isQuestionEligibleForDifficulty(q, difficulty, DIFFICULTY_GATE));
  if (questions.length === 0) throw new ContentUnavailableError(`${grade}학년 ${difficulty} 난이도에 쓸 수 있는 문항이 없다`);
  const caps = defaultsJson.questionSelection.battleReadingLoadMaxSyllables as Record<string, number>;
  const schedules = defaultsJson.questionSelection.difficultyTierSchedule as Record<DifficultyId, DifficultyTier[]>;
  return createContext({
    balance: BALANCE,
    difficulty,
    map,
    questions,
    battleReadingLoadMax: caps[String(grade)] ?? 70,
    tierSchedule: schedules[difficulty],
  });
}
