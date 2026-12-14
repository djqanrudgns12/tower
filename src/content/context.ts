import balanceV2Json from '../../docs/contracts/balance.v2.json';
import defaultsJson from '../../docs/contracts/product.defaults.v0.5.json';
import type { DifficultyId } from '../contracts/balance';
import { balanceV2Schema } from '../contracts/balanceV2';
import {
  bankFileSchema,
  type BankFile,
  type DifficultyTier,
  type RetractionList,
} from '../contracts/questions';
import { createContext, isQuestionEligibleForDifficulty, type GameContext } from '../domain/context';
import { compileR6Balance } from '../domain/r6Balance';
import { getBalance } from './balance';
import {
  ContentNotLoadedError,
  ContentUnavailableError,
  getDifficultyGate,
  getRetractions,
  gradeContent,
  isGradeAvailable,
  toRuntime,
} from './banks';
import { getMaps } from './maps';
import practiceJson from './questions/practice.json';

/**
 * 첫 연습 판(PRD §12.2): 문제 1개 → 골드 → 레일 포탑 설치 → 적 3마리 → 생존 회복. 시즌 2(R6) 규칙과 전장·기물을 그대로 쓰되
 * 시도 수·마릿수·등장 간격만 줄인다. 문항은 연습 전용 묶음이며 정규 은행·기록에 쓰지 않는다.
 */
export const PRACTICE = { grade: 3, difficulty: 'Easy' as DifficultyId, seed: 20261028, enemies: 3, spawnIntervalMs: 2200 };
let cachedPracticeBank: BankFile | undefined;
export function getPracticeBank(): BankFile {
  return (cachedPracticeBank ??= import.meta.env.PROD
    ? (practiceJson as BankFile)
    : bankFileSchema.parse(practiceJson));
}

export function practiceContext(): GameContext {
  const rules = structuredClone(balanceV2Schema.parse(balanceV2Json));
  rules.run.prepAttempts.firstWave = 1;
  rules.waves.count = { ...rules.waves.count, base: PRACTICE.enemies, step: 0, max: PRACTICE.enemies };
  rules.waves.spawnIntervalMs = { ...rules.waves.spawnIntervalMs, overrides: { 1: PRACTICE.spawnIntervalMs } };
  const balance = compileR6Balance(getBalance(), rules);
  balance.balanceVersion = `${rules.balanceVersion}+practice`;
  const map = getMaps().find(m => m.id === rules.prototypeMap);
  if (!map) throw new Error('연습 맵이 없다');
  return createContext({ balance, difficulty: PRACTICE.difficulty, map, questions: toRuntime(getPracticeBank()), battleReadingLoadMax: 70 });
}

export const PRACTICE_BANK = { bankId: practiceJson.bankId, bankVersion: practiceJson.bankVersion };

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
  const balance = compileR6Balance(getBalance(), rules);
  balance.balanceVersion = `${rules.balanceVersion}+practice`;
  const map = getMaps().find(m => m.id === rules.prototypeMap);
  if (!map) throw new Error('자유 연습 맵이 없다');
  const { bank } = gradeContent(grade);
  const active = bank ? toRuntime(bank, getRetractions()) : [];
  const eligible = active.filter(q => isQuestionEligibleForDifficulty(q, 'Easy', getDifficultyGate()));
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
  const ctx = createContext({ balance, difficulty: 'Easy', map, questions: toRuntime(getPracticeBank()), battleReadingLoadMax: 70 });
  return { ctx, bankId: PRACTICE_BANK.bankId, bankVersion: PRACTICE_BANK.bankVersion, grade: PRACTICE.grade };
}

export function contextFor(grade: number, difficulty: DifficultyId, retractions: RetractionList = getRetractions()): GameContext {
  const { map, bank } = gradeContent(grade);
  if (!bank) {
    if (isGradeAvailable(grade)) throw new ContentNotLoadedError(grade);
    throw new ContentUnavailableError(`${grade}학년 문제은행이 아직 없다`);
  }
  const active = toRuntime(bank, retractions);
  // 전부 철회되면 판을 시작하지 않는다. 학생 패배가 아니라 복구 안내다(PRD §16.2).
  if (active.length === 0) throw new ContentUnavailableError(`${grade}학년 문항이 모두 철회되었다`);
  const questions = active.filter(q => isQuestionEligibleForDifficulty(q, difficulty, getDifficultyGate()));
  if (questions.length === 0) throw new ContentUnavailableError(`${grade}학년 ${difficulty} 난이도에 쓸 수 있는 문항이 없다`);
  const caps = defaultsJson.questionSelection.battleReadingLoadMaxSyllables as Record<string, number>;
  const schedules = defaultsJson.questionSelection.difficultyTierSchedule as Record<DifficultyId, DifficultyTier[]>;
  return createContext({
    balance: getBalance(),
    difficulty,
    map,
    questions,
    battleReadingLoadMax: caps[String(grade)] ?? 70,
    tierSchedule: schedules[difficulty],
  });
}
