import balanceV2Json from '../../docs/contracts/balance.v2.json';
import defaultsJson from '../../docs/contracts/product.defaults.v0.5.json';
import type { DifficultyId } from '../contracts/balance';
import { balanceV2Schema } from '../contracts/balanceV2';
import {
  bankFileSchema,
  difficultyGateSchema,
  type BankFile,
  type DifficultyTier,
  type RetractionList,
} from '../contracts/questions';
import { createContext, isQuestionEligibleForDifficulty, type DifficultyGate, type GameContext } from '../domain/context';
import { compileR6Balance } from '../domain/r6Balance';
import { getBalance } from './balance';
import {
  ContentNotLoadedError,
  ContentUnavailableError,
  getRetractions,
  gradeContent,
  isGradeAvailable,
  toRuntime,
} from './banks';
import { getMaps } from './maps';
import practiceJson from './questions/practice.json';

let cachedDifficultyGate: DifficultyGate | undefined;
export function getDifficultyGate(): DifficultyGate {
  return (cachedDifficultyGate ??= import.meta.env.PROD
    ? (defaultsJson.questionSelection.difficultyGate as DifficultyGate)
    : difficultyGateSchema.parse(defaultsJson.questionSelection.difficultyGate));
}
export const DIFFICULTY_GATE: DifficultyGate = /* @__PURE__ */ getDifficultyGate();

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
