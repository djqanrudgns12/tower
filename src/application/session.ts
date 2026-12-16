import type { DifficultyId } from '../contracts/balance';
import { R6_TOWERS } from '../contracts/balanceV2';
import { cleanPublicSchoolCode, cleanPublicSchoolName } from '../contracts/lobby';
import type { TutorialLaunchOptions } from '../contracts/tutorial';
import { ContentUnavailableError, contextFor, freePracticeContext, gradeContent, gradeLoadState, loadGradeContent, PRACTICE, PRACTICE_BANK, practiceContext, reviewQuestions } from '../content';
import type { GameContext } from '../domain/context';
import { createRun } from '../domain/run';
import type { RunState } from '../domain/types';
import { clearLocalHistory, listQuestionHistory, listRecords, type RunRecord } from '../persistence/db';
import { reportPracticeStarted, reportRunStarted } from '../persistence/lobbyClient';
import { generateUuidV4 } from '../persistence/uuid';
import { listReviewNoteItems, loadReviewNote, reviewSensesForRun, type ReviewDelta, type ReviewNoteItem } from '../persistence/reviewNote';
import {
  BGM_STEPS,
  loadSettings,
  normalizeSettings,
  saveSettings,
  SFX_STEPS,
  type FontScale,
  type MotionMode,
  type Settings,
  type VolumeStepBgm,
  type VolumeStepSfx,
} from '../persistence/settings';
import { RunController } from './RunController';
import { localBalanceSession, type LocalBalanceVersion } from './balanceSession';

// 화면은 저장소를 직접 부르지 않고 이 세션 서비스를 쓴다(PRD §13.2).
export type { FontScale, MotionMode, ReviewDelta, ReviewNoteItem, RunRecord, Settings, VolumeStepBgm, VolumeStepSfx };
export { BGM_STEPS, clearLocalHistory, listRecords, loadSettings, normalizeSettings, saveSettings, SFX_STEPS };

export type StartResult = { ok: true; controller: RunController } | { ok: false; message: string };

const NO_QUESTIONS = '지금은 이 학년 문제를 쓸 수 없어요. 기록은 그대로 남아 있어요. 나중에 다시 해 주세요.';

/** 문항이 모두 철회됐으면 판을 열지 않는다(PRD §16.2). 학생 패배로 처리하지 않는다. */
function tryContext(grade: number, difficulty: DifficultyId): GameContext | null {
  try {
    return contextFor(grade, difficulty);
  } catch (error) {
    if (error instanceof ContentUnavailableError) return null;
    throw error;
  }
}

/** 새 정규 판. 판은 메모리에만 있고(이어하기 없음, PRD §14), 끝내기·패배 때만 기록에 남는다. */
export async function startNewRun(
  input: { grade: number; difficulty: DifficultyId; nickname: string; playerId: string; schoolName?: string; schoolCode?: string; balanceVersion?: LocalBalanceVersion },
  signal?: AbortSignal,
): Promise<StartResult> {
  signal?.throwIfAborted();
  const { bank } = gradeContent(input.grade);
  if (!bank && gradeLoadState(input.grade) !== 'unavailable') return { ok: false, message: '문제를 불러온 뒤 다시 시작해 주세요.' };
  if (!bank) return { ok: false, message: '이 학년의 문제가 아직 준비되지 않았어요.' };
  // 학년·은행 판 번호와 무관한 원ID를 한 번만 읽는다. 실패해도 게임은 열 수 있다.
  const previousQuestionIds = await listQuestionHistory().then(rows => rows.map(row => row.questionId)).catch(() => [] as string[]);
  signal?.throwIfAborted();
  // 비동기 읽기 중 갱신된 철회 목록도 새 판에 반영한다.
  const source = tryContext(input.grade, input.difficulty);
  if (!source) return { ok: false, message: NO_QUESTIONS };
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
  const schoolName = cleanPublicSchoolName(input.schoolName);
  const schoolCode = schoolName ? cleanPublicSchoolCode(input.schoolCode) : '';
  const { ctx, state } = localBalanceSession(input.balanceVersion ?? '2.0.0', input.grade, input.difficulty, {
    runId: generateUuidV4(), playerId: input.playerId, nickname: input.nickname, seed,
    rankingEligibility: 'personal', createdAt: new Date().toISOString(),
    ...(schoolName ? { schoolName } : {}),
    ...(schoolCode ? { schoolCode } : {}),
    // 판 밖 자료는 여기서 한 번만 읽어 RunState에 복사한다. 판 안의 출제는 이 복사본만 본다(결정성, A18).
    previousQuestionIds,
    reviewSenses: reviewSensesForRun(loadReviewNote(), bank.bankId, source.questions),
  }, source);
  // 시작 티켓을 먼저 요청해 완주·중단 제출 시 START_REQUIRED 누락을 막는다(최대 1.2초 대기, 이후 백그라운드 재시도).
  await reportRunStarted(state.config.runId, input.playerId, { maxWaitMs: 1200 }).catch(() => undefined);
  signal?.throwIfAborted();
  // 컨트롤러의 공개 상태 타입은 기존 타워 ID를 쓴다. 판정에는 위에서 선택한 밸런스 계약을 전달한다.
  return { ok: true, controller: new RunController(ctx, state as RunState, { recordOnFinish: true }) };
}

/**
 * 같은 학년·난이도로 끝낸 판 중 가장 높은 지킨 웨이브(prd-r4 §7.2-F 최고 기록 선). 1웨이브도 못 지킨 기록은 견줄 기록으로 세지 않는다.
 * 기록이 없으면 null. 연습 판은 기록이 없다.
 */
export function bestWaveOf(records: readonly Pick<RunRecord, 'grade' | 'difficulty' | 'completedWave'>[], grade: number, difficulty: string): number | null {
  let best = 0;
  for (const r of records) if (r.grade === grade && r.difficulty === difficulty && r.completedWave > best) best = r.completedWave;
  return best >= 1 ? best : null;
}

/** 판을 열 때 한 번 읽는 이 기기의 최고 기록(그 판 전까지). 저장소를 열 수 없으면 기록이 없는 것으로 본다. */
export async function bestWaveFor(grade: number, difficulty: DifficultyId, version: LocalBalanceVersion): Promise<number | null> {
  try {
    return bestWaveOf((await listRecords()).filter(record => record.balanceVersion === version), grade, difficulty);
  } catch {
    return null;
  }
}

/** 이 학년 은행의 오답 노트 항목(R4 §6.1). 철회·다른 은행 항목은 걸러진다. 화면은 저장소를 직접 부르지 않는다(PRD §13.2). */
export function reviewNoteItems(grade: number): ReviewNoteItem[] {
  const { bank } = gradeContent(grade);
  return bank ? listReviewNoteItems(loadReviewNote(), bank.bankId, reviewQuestions(grade)) : [];
}

/**
 * 첫 연습 판(PRD §12.2). 기록을 남기지 않는다. 고정 seed라 정규 판의 seed·점수·첫 5문항에 영향이 없다.
 */
export function startPractice(playerId: string): RunController {
  return startTutorialSession(playerId);
}

/**
 * 튜토리얼 전용 세션(PRD-tutorial-v2). 검수 완료된 4문항 연습 은행과 R6 전장을 0ms로 즉시 시작하며
 * 개인 기록·오답 노트·서버 랭킹에 일절 반영하지 않는다. 홈의 오늘·누적 플레이 수에는 한 판으로 센다.
 */
export function startTutorialSession(playerId: string, options?: Partial<TutorialLaunchOptions>): RunController {
  reportPracticeStarted(generateUuidV4());
  const ctx = practiceContext();
  const state = createRun(ctx, {
    runId: `practice-${generateUuidV4()}`,
    playerId,
    nickname: options?.nickname?.trim() ? options.nickname.trim() : '연습',
    grade: PRACTICE.grade,
    difficulty: PRACTICE.difficulty,
    mapId: ctx.map.id,
    seed: PRACTICE.seed,
    bankId: PRACTICE_BANK.bankId,
    bankVersion: PRACTICE_BANK.bankVersion,
    contentMode: 'development',
    availableTowers: [...R6_TOWERS],
    rankingEligibility: 'personal',
    createdAt: new Date().toISOString(),
  });
  return new RunController(ctx, state as RunState, { recordOnFinish: false });
}

/**
 * 튜토리얼 완료 후 ‘이어서 자유 연습하기’ 전용 샌드박스 세션.
 * 선택 학년의 실제 공개 문제은행(미로딩 시 연습 은행 폴백)과 넉넉한 골드(240G)를 주며 기록·랭킹에 남기지 않는다.
 */
export async function startFreePracticeRun(input: {
  playerId: string;
  grade: number;
  nickname?: string;
}): Promise<RunController> {
  try {
    await loadGradeContent(input.grade);
  } catch {
    // 오프라인 등으로 학년 은행을 못 불러오면 아래 freePracticeContext가 연습 은행으로 안전하게 폴백한다.
  }
  const { ctx, bankId, bankVersion, grade } = freePracticeContext(input.grade);
  // 기록·랭킹에는 남기지 않지만 홈의 오늘·누적 플레이 수에는 한 판으로 센다.
  reportPracticeStarted(generateUuidV4());
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
  const state = createRun(ctx, {
    runId: `free-practice-${generateUuidV4()}`,
    playerId: input.playerId,
    nickname: input.nickname?.trim() ? input.nickname.trim() : '자유 연습',
    grade,
    difficulty: 'Easy',
    mapId: ctx.map.id,
    seed,
    bankId,
    bankVersion,
    contentMode: 'development',
    availableTowers: [...R6_TOWERS],
    rankingEligibility: 'personal',
    createdAt: new Date().toISOString(),
  });
  return new RunController(ctx, state as RunState, { recordOnFinish: false });
}
