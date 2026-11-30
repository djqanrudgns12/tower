import { z } from 'zod';
import {
  getAccessToken,
  readApiEnv,
  readStoredAccessTokenSync,
  rejectAccessToken,
  setPublicRecordNotice,
  type ApiEnv,
} from './auth';
import type { DifficultyId } from '../contracts/balance';
import {
  cleanPublicNickname,
  cleanPublicSchoolCode,
  cleanPublicSchoolName,
  computeHonorPoints,
  isRankableRun,
  kstDateKey,
  kstIsoWeekKey,
  lobbyVisitResponseSchema,
  myRunsResponseSchema,
  rankingSliceResponseSchema,
  type MyRunItem,
  type RankingEntry,
  type RankingQuery,
  type RankingResponse,
  type TelemetrySnapshot,
} from '../contracts/lobby';
import {
  addRecord,
  countPendingRunSyncs,
  deferPendingRunSync,
  enqueueRunSync,
  getPendingRunSync,
  incrementPendingRunAttempts,
  listPendingRunSyncs,
  listRecords,
  removePendingRunSync,
  type RunRecord,
} from './db';

const VISIT_DAY_KEY = 'vocabulary-td.visitDay';
const ABANDON_STASH_KEY = 'vocabulary-td.pendingAbandonRuns';
const MAX_ABANDON_STASH = 20;
const KEEPALIVE_MAX_BYTES = 60_000;
/** 학교 와이파이 순간 지터·공유기 NAT 재협상을 견디도록 8초로 둔다. */
const RPC_TIMEOUT_MS = 8000;

/** 홈 방문 응답: 지금 RPC 결과 4개 + 서버가 세는 최근 5분 방문 기기 수(실시간 접속 웹소켓 대체). */
const lobbyVisitWithRecentSchema = lobbyVisitResponseSchema.extend({ recentVisitors: z.number().int().min(0) });

const rankingSyncListeners = new Set<() => void>();
export function subscribeRankingSync(listener: () => void): () => void {
  rankingSyncListeners.add(listener);
  return () => { rankingSyncListeners.delete(listener); };
}
function notifyRankingSynced(): void {
  for (const listener of rankingSyncListeners) listener();
}

class PermanentRpcError extends Error {
  constructor(readonly reason?: string) { super('RPC_REJECTED'); }
}
class RetryableRpcError extends Error {
  constructor(readonly retryAfterMs = 30_000) { super('RETRY_LATER'); }
}

function retryAfterMs(response: Response): number {
  const header = response.headers?.get?.('Retry-After')?.trim();
  if (!header) return 30_000;
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(delay) ? Math.max(30_000, Math.min(delay, Number.MAX_SAFE_INTEGER - Date.now())) : 30_000;
}

/**
 * 기록·랭킹 서버 호출. 401은 토큰을 버리고 다음에 새로 받으며, 408·429·5xx·캡티브 포털 HTML·연결 실패는 나중에 다시 보낸다.
 * 그 밖의 4xx는 서버가 판정해 거부한 것이므로 다시 보내지 않는다.
 */
async function callApi<T>(env: ApiEnv, method: 'GET' | 'POST', path: string, body?: Record<string, unknown>, canSend?: () => Promise<boolean>): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), RPC_TIMEOUT_MS);
  try {
    const token = await getAccessToken(env);
    if (!token || (canSend && !await canSend())) return null;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${env.base}${path}`, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      if (res.status === 401) rejectAccessToken(env);
      if (res.status >= 400 && res.status < 500 && ![401, 408, 429].includes(res.status)) {
        const detail = await res.json().catch(() => null) as { error?: unknown } | null;
        throw new PermanentRpcError(typeof detail?.error === 'string' ? detail.error : undefined);
      }
      throw new RetryableRpcError(retryAfterMs(res));
    }
    if (res.headers?.get?.('Content-Type')?.toLowerCase().includes('text/html')) {
      throw new RetryableRpcError();
    }
    try {
      return (await res.json()) as T;
    } catch {
      throw new RetryableRpcError();
    }
  } catch (error) {
    if (error instanceof PermanentRpcError || error instanceof RetryableRpcError) throw error;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeGradeValue(g: number): 3 | 4 | 5 | 6 {
  return g === 4 || g === 5 || g === 6 ? g : 3;
}

function normalizeDifficultyValue(d: string): DifficultyId {
  return d === 'Easy' || d === 'Normal' || d === 'Hard' || d === 'Crazy' ? d : 'Normal';
}

function matchesSchoolFilter(record: RunRecord, schoolCode: string, schoolName: string): boolean {
  if (schoolCode) return cleanPublicSchoolCode(record.schoolCode) === schoolCode;
  if (schoolName) return cleanPublicSchoolName(record.schoolName) === schoolName;
  return true;
}

function formatLocalSecondaryLabel(r: RunRecord, extraTag?: string): string {
  const totalQ = r.correct + r.wrong + r.skipped;
  const acc = totalQ > 0 ? Math.round((r.correct * 100) / totalQ) : 0;
  const abandonTag = !extraTag && (r.endReason === 'QUIT' || r.endReason === 'ABANDON') ? ' · 중단' : '';
  return `${r.grade}학년 · ${r.completedWave}웨이브 · 정답 ${acc}%${extraTag ? ` · ${extraTag}` : abandonTag}`;
}

/** 로컬 IndexedDB 기록으로부터 4대 분류 순위표를 계산한다(개발/미설정 환경 폴백 및 오프라인 ‘내 기록’ 탭 겸용). */
export async function buildLocalRanking(
  query: RankingQuery,
  currentNickname: string,
  now: Date = new Date(),
): Promise<RankingResponse> {
  // 서버와 같은 기간 규칙: 시즌 1은 1.0.0, 누적·주간은 현재 시즌(2.0.0)이다.
  const balanceVersion = query.period === 'season1' ? '1.0.0' : '2.0.0';
  const week = query.period === 'weekly' ? kstIsoWeekKey(now) : null;
  const records = (await listRecords().catch(() => [])).filter(record =>
    record.balanceVersion === balanceVersion &&
    (week === null || kstIsoWeekKey(new Date(record.endedAt)) === week) &&
    (record.completedWave >= 1 || (record.completedWave === 0 && record.correct + record.wrong + record.skipped >= 1 && record.pt > 0)),
  );
  const cleanNick = currentNickname.trim();
  const filterCode = cleanPublicSchoolCode(query.schoolCode);
  const filterName = filterCode ? '' : cleanPublicSchoolName(query.schoolName);

  if (query.tab === 'local_device') {
    const filtered = records.filter(r =>
      (query.grade === 'all' || r.grade === query.grade) && matchesSchoolFilter(r, filterCode, filterName),
    );
    const sorted = [...filtered].sort((a, b) => b.pt - a.pt || b.completedWave - a.completedWave || a.endedAt.localeCompare(b.endedAt));
    const entries: RankingEntry[] = sorted.slice(query.offset, query.offset + query.limit).map((r, idx) => {
      const school = cleanPublicSchoolName(r.schoolName);
      return {
        rank: query.offset + idx + 1,
        playerIdHash: r.runId.slice(0, 16),
        isMe: cleanNick ? r.nickname === cleanNick : true,
        nickname: r.nickname,
        grade: normalizeGradeValue(r.grade),
        difficulty: normalizeDifficultyValue(r.difficulty),
        primaryValue: r.pt,
        secondaryLabel: formatLocalSecondaryLabel(r),
        achievedAtIso: r.endedAt,
        ...(school ? { schoolName: school } : {}),
      };
    });
    const myTop = sorted.find(r => !cleanNick || r.nickname === cleanNick) ?? null;
    const myIdx = myTop ? sorted.indexOf(myTop) : -1;
    const myEntry: RankingEntry | null = myTop
      ? {
          rank: myIdx + 1,
          playerIdHash: myTop.runId.slice(0, 16),
          isMe: true,
          nickname: myTop.nickname,
          grade: normalizeGradeValue(myTop.grade),
          difficulty: normalizeDifficultyValue(myTop.difficulty),
          primaryValue: myTop.pt,
          secondaryLabel: `${myTop.grade}학년 · ${myTop.completedWave}웨이브`,
          achievedAtIso: myTop.endedAt,
          ...(cleanPublicSchoolName(myTop.schoolName) ? { schoolName: cleanPublicSchoolName(myTop.schoolName) } : {}),
        }
      : null;
    return { source: 'local_fallback', entries, totalCount: sorted.length, myEntry };
  }

  if (query.tab === 'honor_points') {
    const byNick = new Map<string, { nickname: string; grade: 3 | 4 | 5 | 6; sum: number; count: number; lastAt: string; schoolName: string }>();
    for (const r of records) {
      if (query.grade !== 'all' && r.grade !== query.grade) continue;
      if (!matchesSchoolFilter(r, filterCode, filterName)) continue;
      const pts = computeHonorPoints(r);
      if (pts <= 0) continue;
      const key = r.nickname || '익명 대원';
      const school = cleanPublicSchoolName(r.schoolName);
      const prev = byNick.get(key);
      if (!prev) {
        byNick.set(key, { nickname: key, grade: normalizeGradeValue(r.grade), sum: pts, count: 1, lastAt: r.endedAt, schoolName: school });
      } else {
        prev.sum += pts;
        prev.count += 1;
        if (r.endedAt >= prev.lastAt) {
          prev.lastAt = r.endedAt;
          if (school) prev.schoolName = school;
        }
      }
    }
    const ranked = [...byNick.values()].sort((a, b) => b.sum - a.sum || a.count - b.count || a.lastAt.localeCompare(b.lastAt));
    const allEntries: RankingEntry[] = ranked.map((item, i) => ({
      rank: i + 1,
      playerIdHash: `local-${i + 1}`,
      isMe: cleanNick ? item.nickname === cleanNick : i === 0,
      nickname: item.nickname,
      grade: query.grade === 'all' ? item.grade : query.grade,
      difficulty: 'Normal',
      primaryValue: item.sum,
      secondaryLabel: `기록 ${item.count}판 · ${query.grade === 'all' ? '전체 학년' : `${query.grade}학년`}`,
      achievedAtIso: item.lastAt,
      ...(item.schoolName ? { schoolName: item.schoolName } : {}),
    }));
    const myEntry = (cleanNick ? allEntries.find(e => e.nickname === cleanNick) : allEntries[0]) ?? null;
    return {
      source: 'local_fallback',
      entries: allEntries.slice(query.offset, query.offset + query.limit),
      totalCount: allEntries.length,
      myEntry,
    };
  }

  const targetGrade = query.grade === 'all' ? 3 : query.grade;
  const league = records.filter(
    r => r.grade === targetGrade && r.difficulty === query.difficulty && matchesSchoolFilter(r, filterCode, filterName),
  );
  const byNick = new Map<string, RunRecord>();
  for (const r of league) {
    const key = r.nickname || '익명 대원';
    const prev = byNick.get(key);
    if (!prev) {
      byNick.set(key, r);
      continue;
    }
    if (query.tab === 'single_score') {
      if (r.pt > prev.pt || (r.pt === prev.pt && r.completedWave > prev.completedWave)) byNick.set(key, r);
    } else if (r.completedWave > prev.completedWave || (r.completedWave === prev.completedWave && r.pt > prev.pt)) {
      byNick.set(key, r);
    }
  }
  const sorted = [...byNick.values()].sort((a, b) =>
    query.tab === 'single_score'
      ? b.pt - a.pt || b.completedWave - a.completedWave || a.endedAt.localeCompare(b.endedAt)
      : b.completedWave - a.completedWave || b.pt - a.pt || a.endedAt.localeCompare(b.endedAt),
  );
  const allEntries: RankingEntry[] = sorted.map((r, i) => {
    const totalQ = r.correct + r.wrong + r.skipped;
    const acc = totalQ > 0 ? Math.round((r.correct * 100) / totalQ) : 0;
    const school = cleanPublicSchoolName(r.schoolName);
    return {
      rank: i + 1,
      playerIdHash: r.runId.slice(0, 16),
      isMe: cleanNick ? r.nickname === cleanNick : i === 0,
      nickname: r.nickname,
      grade: normalizeGradeValue(r.grade),
      difficulty: normalizeDifficultyValue(r.difficulty),
      primaryValue: query.tab === 'single_score' ? r.pt : r.completedWave,
      secondaryLabel: query.tab === 'single_score' ? `${r.completedWave}웨이브 · 정답 ${acc}%` : `${r.pt.toLocaleString('ko-KR')}점 · 정답 ${acc}%`,
      achievedAtIso: r.endedAt,
      ...(school ? { schoolName: school } : {}),
    };
  });
  const myEntry = (cleanNick ? allEntries.find(e => e.nickname === cleanNick) : allEntries[0]) ?? null;
  return {
    source: 'local_fallback',
    entries: allEntries.slice(query.offset, query.offset + query.limit),
    totalCount: allEntries.length,
    myEntry,
  };
}

function myRunToEntry(item: MyRunItem, rank: number, pending: boolean): RankingEntry {
  const totalQ = item.correct + item.wrong + item.skipped;
  const acc = totalQ > 0 ? Math.round((item.correct * 100) / totalQ) : 0;
  const tag = pending ? ' · 전송 대기' : (item.endReason === 'QUIT' || item.endReason === 'ABANDON') ? ' · 중단' : '';
  return {
    rank,
    playerIdHash: item.runId.slice(0, 16),
    isMe: true,
    runIds: [item.runId],
    nickname: item.nickname,
    grade: item.grade,
    difficulty: item.difficulty,
    primaryValue: item.pt,
    secondaryLabel: `${item.grade}학년 · ${item.completedWave}웨이브 · 정답 ${acc}%${tag}`,
    achievedAtIso: item.achievedAtIso,
    ...(item.schoolName ? { schoolName: item.schoolName } : {}),
  };
}

async function fetchMyRunsRanking(env: ApiEnv, query: RankingQuery, currentNickname: string): Promise<RankingResponse> {
  await drainAbandonedRunStash().catch(() => undefined);
  const params = new URLSearchParams({
    p_grade: String(query.grade === 'all' ? 0 : query.grade),
    p_period: query.period,
    p_limit: String(query.limit),
    p_offset: String(query.offset),
  });
  const cleanCode = cleanPublicSchoolCode(query.schoolCode);
  const cleanName = cleanCode ? '' : cleanPublicSchoolName(query.schoolName);
  if (cleanCode) params.set('p_school_code', cleanCode);
  else if (cleanName) params.set('p_school_name', cleanName);

  const raw = await callApi<unknown>(env, 'GET', `/v1/my-runs?${params}`).catch(() => null);
  const parsed = myRunsResponseSchema.safeParse(raw);
  if (!parsed.success) {
    return buildLocalRanking(query, currentNickname);
  }

  const serverRuns = parsed.data.runs;
  const serverIds = new Set(serverRuns.map(r => r.runId));
  const balanceVersion = query.period === 'season1' ? '1.0.0' : '2.0.0';
  const week = query.period === 'weekly' ? kstIsoWeekKey() : null;
  const pendingItems = query.offset === 0
    ? (await listPendingRunSyncs().catch(() => []))
        .map(p => p.record)
        .filter(r =>
          !serverIds.has(r.runId) &&
          isRankableRun(r) &&
          r.balanceVersion === balanceVersion &&
          (week === null || kstIsoWeekKey(new Date(r.endedAt)) === week) &&
          (query.grade === 'all' || r.grade === query.grade) &&
          matchesSchoolFilter(r, cleanCode, cleanName),
        )
    : [];

  const merged: Array<{ item: MyRunItem; pending: boolean }> = [
    ...pendingItems.map(r => ({
      pending: true,
      item: {
        runId: r.runId,
        nickname: r.nickname,
        grade: normalizeGradeValue(r.grade),
        difficulty: normalizeDifficultyValue(r.difficulty),
        pt: r.pt,
        honorPt: computeHonorPoints(r),
        completedWave: r.completedWave,
        correct: r.correct,
        wrong: r.wrong,
        skipped: r.skipped,
        endReason: r.endReason,
        balanceVersion: r.balanceVersion,
        achievedAtIso: r.endedAt,
        ...(cleanPublicSchoolName(r.schoolName) ? { schoolName: cleanPublicSchoolName(r.schoolName) } : {}),
      },
    })),
    ...serverRuns.map(item => ({ item, pending: false })),
  ];
  merged.sort((a, b) => b.item.achievedAtIso.localeCompare(a.item.achievedAtIso));

  const sliced = merged.slice(0, query.limit);
  const entries = sliced.map((entry, idx) => myRunToEntry(entry.item, query.offset + idx + 1, entry.pending));
  const bestEntry = entries.reduce<RankingEntry | null>((best, entry) => {
    if (!best) return entry;
    if (entry.primaryValue > best.primaryValue) return entry;
    return best;
  }, null);
  return {
    source: 'remote',
    entries,
    totalCount: merged.length,
    myEntry: bestEntry,
  };
}

/**
 * 서버 연결 시 원격 조회를 전적으로 사용하며, 미설정 개발 환경에서만 로컬 폴백을 쓴다.
 * 서버가 설정된 상태에서 조회에 실패하면 가짜 로컬 순위표 대신 remote_error를 반환한다.
 */
export async function fetchRanking(query: RankingQuery, _playerId: string, currentNickname: string): Promise<RankingResponse> {
  if (activeFlushPromise) {
    await activeFlushPromise.catch(() => undefined);
  }
  const env = readApiEnv();
  if (query.tab === 'local_device') {
    if (env) return fetchMyRunsRanking(env, query, currentNickname);
    return buildLocalRanking(query, currentNickname);
  }
  if (env) {
    const params = new URLSearchParams({
      p_tab: query.tab,
      p_grade: String(query.grade === 'all' ? 0 : query.grade),
      p_difficulty: query.difficulty,
      p_period: query.period,
      p_limit: String(query.limit),
      p_offset: String(query.offset),
    });
    if (Date.now() - lastSyncedAt < 15_000) params.set('p_fresh', '1');
    const cleanCode = cleanPublicSchoolCode(query.schoolCode);
    const cleanName = cleanCode ? '' : cleanPublicSchoolName(query.schoolName);
    if (cleanCode) params.set('p_school_code', cleanCode);
    else if (cleanName) params.set('p_school_name', cleanName);

    const raw = await callApi<unknown>(env, 'GET', `/v1/leaderboard?${params}`).catch(() => null);
    const parsed = rankingSliceResponseSchema.safeParse(raw);
    if (parsed.success) {
      return {
        source: 'remote',
        entries: parsed.data.entries,
        totalCount: parsed.data.totalCount,
        myEntry: parsed.data.myEntry,
      };
    }
    return {
      source: 'remote_error',
      entries: [],
      totalCount: 0,
      myEntry: null,
      error: '서버 랭킹을 불러오지 못했어요.',
    };
  }
  return buildLocalRanking(query, currentNickname);
}

/** 로컬 기록 기준 오늘(KST) 플레이 수와 누적 플레이 수를 집계한다. */
export async function computeLocalPlayCounts(now: Date = new Date()): Promise<{ todayPlays: number; totalPlays: number }> {
  try {
    const records = await listRecords();
    const today = kstDateKey(now);
    let todayPlays = 0;
    for (const r of records) {
      if (kstDateKey(new Date(r.endedAt)) === today) todayPlays++;
    }
    return { todayPlays, totalPlays: records.length };
  } catch {
    return { todayPlays: 0, totalPlays: 0 };
  }
}

/** 로비 방문 기록 및 누적·일일 지표, 최근 5분 홈 방문 기기 수(onlineNow)를 가져온다. */
export async function fetchInitialTelemetry(playerId: string): Promise<TelemetrySnapshot> {
  void playerId;
  const local = await computeLocalPlayCounts();
  const offline = (status: TelemetrySnapshot['status']): TelemetrySnapshot => ({
    status,
    onlineNow: null,
    todayPlays: local.todayPlays,
    totalVisitors: null,
    totalPlays: local.totalPlays,
    updatedAtIso: new Date().toISOString(),
  });
  const env = readApiEnv();
  if (!env) return offline('offline');
  const raw = await callApi<unknown>(env, 'POST', '/v1/lobby-visit', {}).catch(() => null);
  const parsed = lobbyVisitWithRecentSchema.safeParse(raw);
  if (!parsed.success) return offline('offline');
  try {
    localStorage.setItem(VISIT_DAY_KEY, kstDateKey());
  } catch { /* 저장소 차단 무시 */ }
  return {
    status: 'live',
    onlineNow: parsed.data.recentVisitors,
    todayPlays: parsed.data.todayPlays,
    totalVisitors: parsed.data.totalVisitors,
    totalPlays: parsed.data.totalPlays,
    updatedAtIso: parsed.data.updatedAtIso,
  };
}

interface PendingStartRetry {
  attempts: number;
  timer: ReturnType<typeof setTimeout> | null;
  onOnline: (() => void) | null;
}

const START_RETRY_DELAYS_MS = [1000, 3000, 7000, 15000] as const;
const activeStartRetries = new Map<string, PendingStartRetry>();
const inFlightStarts = new Map<string, Promise<'ok' | 'permanent' | 'retry'>>();
const confirmedStarts = new Set<string>();
const rejectionMessages = new Map<string, string>();
let lastSyncedAt = 0;

/** 판이 끝나거나 버려질 때 시작 알림 재시도를 정리한다. */
export function cancelRunStartRetry(runId: string): void {
  const entry = activeStartRetries.get(runId);
  if (!entry) return;
  if (entry.timer !== null) clearTimeout(entry.timer);
  if (entry.onOnline && typeof window !== 'undefined') window.removeEventListener('online', entry.onOnline);
  activeStartRetries.delete(runId);
}

async function sendRunStartOnce(env: ApiEnv, runId: string): Promise<'ok' | 'permanent' | 'retry'> {
  if (confirmedStarts.has(runId)) return 'ok';
  const existing = inFlightStarts.get(runId);
  if (existing) return existing;
  const promise = (async (): Promise<'ok' | 'permanent' | 'retry'> => {
    try {
      const res = await callApi<{ counted?: boolean }>(env, 'POST', '/v1/runs/start', { p_run_id: runId });
      if (res) {
        confirmedStarts.add(runId);
        return 'ok';
      }
      return 'retry';
    } catch (error) {
      return error instanceof PermanentRpcError ? 'permanent' : 'retry';
    } finally {
      inFlightStarts.delete(runId);
    }
  })();
  inFlightStarts.set(runId, promise);
  return promise;
}

async function ensureRunStarted(env: ApiEnv, runId: string): Promise<'ok' | 'permanent' | 'retry'> {
  if (confirmedStarts.has(runId)) return 'ok';
  return sendRunStartOnce(env, runId);
}

function scheduleRunStartRetry(runId: string): void {
  cancelRunStartRetry(runId);
  const state: PendingStartRetry = { attempts: 0, timer: null, onOnline: null };
  activeStartRetries.set(runId, state);

  const step = () => {
    state.timer = null;
    if (!activeStartRetries.has(runId)) return;
    const env = readApiEnv();
    if (!env) {
      cancelRunStartRetry(runId);
      return;
    }
    void sendRunStartOnce(env, runId).then(outcome => {
      if (!activeStartRetries.has(runId)) return;
      if (outcome === 'ok' || outcome === 'permanent' || state.attempts >= START_RETRY_DELAYS_MS.length) {
        cancelRunStartRetry(runId);
        return;
      }
      const delay = START_RETRY_DELAYS_MS[state.attempts] ?? 15000;
      state.attempts += 1;
      const t = setTimeout(step, delay);
      (t as unknown as { unref?: () => void }).unref?.();
      state.timer = t;
    });
  };

  const t = setTimeout(step, START_RETRY_DELAYS_MS[0]);
  (t as unknown as { unref?: () => void }).unref?.();
  state.timer = t;
  state.attempts = 1;

  if (typeof window !== 'undefined') {
    state.onOnline = () => {
      if (state.timer !== null) clearTimeout(state.timer);
      step();
    };
    window.addEventListener('online', state.onOnline);
  }
}

/**
 * 정규 판 시작 시 일일·누적 플레이 카운트와 시작 시각을 서버에 알린다(연습 판 제외).
 * 최대 maxWaitMs까지 선행 응답을 기다려 시작 티켓을 확보하고, 미완료 시 백그라운드 재시도를 이어간다.
 */
export async function reportRunStarted(runId: string, playerId: string, opts?: { maxWaitMs?: number }): Promise<void> {
  void playerId;
  const env = readApiEnv();
  if (!env) return;
  const promise = sendRunStartOnce(env, runId);
  void promise.then(outcome => {
    if (outcome === 'retry') scheduleRunStartRetry(runId);
  });
  const maxWaitMs = opts?.maxWaitMs ?? 1200;
  if (maxWaitMs <= 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>(resolve => {
    timer = setTimeout(resolve, maxWaitMs);
    (timer as unknown as { unref?: () => void }).unref?.();
  });
  try {
    await Promise.race([promise.then(() => undefined), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function buildSubmitPayload(r: RunRecord): Record<string, unknown> {
  const cleanSchoolCode = cleanPublicSchoolCode(r.schoolCode);
  const cleanSchoolName = cleanPublicSchoolName(r.schoolName);
  return {
    p_run_id: r.runId,
    p_nickname: cleanPublicNickname(r.nickname).value,
    p_grade: r.grade,
    p_difficulty: r.difficulty,
    p_pt: r.pt,
    p_completed_wave: r.completedWave,
    p_correct: r.correct,
    p_wrong: r.wrong,
    p_skipped: r.skipped,
    p_content_mode: r.contentMode,
    p_balance_version: r.balanceVersion,
    p_bank_version: r.bankVersion,
    p_map_id: r.mapId,
    p_ended_at: r.endedAt,
    p_ended_at_wave: r.endedAtWave,
    p_end_reason: r.endReason,
    p_answers: r.answers ?? [],
    p_active_ticks: r.activeTicks ?? 0,
    ...(cleanSchoolCode ? { p_school_code: cleanSchoolCode } : {}),
    ...(cleanSchoolName ? { p_school_name: cleanSchoolName } : {}),
  };
}

interface StashedAbandonRun {
  record: RunRecord;
  playerId: string;
}

function readAbandonStash(): StashedAbandonRun[] {
  try {
    const raw = localStorage.getItem(ABANDON_STASH_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is StashedAbandonRun =>
      typeof item === 'object' && item !== null &&
      typeof (item as StashedAbandonRun).playerId === 'string' &&
      typeof (item as StashedAbandonRun).record?.runId === 'string',
    );
  } catch {
    return [];
  }
}

function writeAbandonStash(items: readonly StashedAbandonRun[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(ABANDON_STASH_KEY);
    else localStorage.setItem(ABANDON_STASH_KEY, JSON.stringify(items.slice(-MAX_ABANDON_STASH)));
  } catch { /* 저장소 차단 무시 */ }
}

/** 탭 닫기·새로고침 등 비동기 저장이 끊길 수 있는 이탈 시점에 동기 백업을 남긴다. */
export function stashAbandonedRunSync(record: RunRecord, playerId: string): void {
  if (!isRankableRun(record)) return;
  const rest = readAbandonStash().filter(item => item.record.runId !== record.runId);
  rest.push({ record, playerId });
  writeAbandonStash(rest);
}

function removeAbandonedRunStash(runId: string): void {
  const current = readAbandonStash();
  if (!current.some(item => item.record.runId === runId)) return;
  writeAbandonStash(current.filter(item => item.record.runId !== runId));
}

export async function drainAbandonedRunStash(): Promise<void> {
  const items = readAbandonStash();
  if (items.length === 0) return;
  const drained = new Set<string>();
  for (const item of items) {
    if (!isRankableRun(item.record)) {
      drained.add(item.record.runId);
      continue;
    }
    try {
      await addRecord(item.record);
      await enqueueRunSync(item.record, item.playerId, true, confirmedStarts.has(item.record.runId));
      drained.add(item.record.runId);
    } catch {
      // 다음 접속 시 다시 이관한다.
    }
  }
  if (drained.size > 0) {
    writeAbandonStash(readAbandonStash().filter(item => !drained.has(item.record.runId)));
  }
}

/** pagehide 이탈 시 브라우저가 종료되기 직전 keepalive 제출을 1회 발사한다(백업 큐와 멱등 공존). */
export function sendAbandonedRunKeepalive(record: RunRecord): void {
  if (!isRankableRun(record)) return;
  const env = readApiEnv();
  if (!env) return;
  const token = readStoredAccessTokenSync(env);
  if (!token) return;
  const body = JSON.stringify(buildSubmitPayload(record));
  if (new TextEncoder().encode(body).length >= KEEPALIVE_MAX_BYTES) return;
  try {
    void fetch(`${env.base}/v1/runs/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch { /* keepalive 미지원 환경 무시 */ }
}

export function getRejectionMessage(runId: string): string | null {
  return rejectionMessages.get(runId) ?? null;
}

export type QueueFlushOutcome = 'synced' | 'pending' | 'rejected' | 'skipped' | 'deleted';

/** 정규 판 종료·유효 중단 시 큐에 적재하고 즉시 전송을 시도한다. 0점·개발 판은 폐기한다. */
export async function queueAndFlushCompletedRun(record: RunRecord, playerId: string): Promise<QueueFlushOutcome> {
  if (!isRankableRun(record)) {
    cancelRunStartRetry(record.runId);
    return 'skipped';
  }
  const env = readApiEnv();
  if (env && (inFlightStarts.has(record.runId) || activeStartRetries.has(record.runId))) {
    await ensureRunStarted(env, record.runId);
  }
  cancelRunStartRetry(record.runId);
  rejectionMessages.delete(record.runId);
  if (!await enqueueRunSync(record, playerId, true, confirmedStarts.has(record.runId))) return 'deleted';
  await flushPendingRunSyncs({ priorityRunId: record.runId });
  if (rejectionMessages.has(record.runId)) return 'rejected';
  const pending = await getPendingRunSync(record.runId).catch(() => undefined);
  return pending ? 'pending' : 'synced';
}

export async function getPendingSyncCount(): Promise<number> {
  await drainAbandonedRunStash().catch(() => undefined);
  return countPendingRunSyncs().catch(() => 0);
}

function reportSubmissionRejection(runId: string, reason?: string): void {
  const detail = reason === 'NICKNAME_REJECTED' ? '닉네임 규칙을 확인해 주세요.'
    : reason === 'VERSION_REJECTED' ? '이 판의 게임 자료는 서버 랭킹 등록을 지원하지 않아요.'
    : reason === 'START_REQUIRED' ? '시작 기록이 확인되지 않아 랭킹에 올릴 수 없어요.'
    : reason === 'DURATION_REJECTED' ? '플레이 시간 확인을 통과하지 못했어요.'
    : reason === 'OWNER_REJECTED' ? '다른 기기의 판 기록이라 올릴 수 없어요.'
    : '서버 기록 확인을 통과하지 못했어요.';
  rejectionMessages.set(runId, detail);
  setPublicRecordNotice({ kind: 'submission_rejected', runId, message: `${detail} 내 기록에는 저장돼 있어요.` });
}

let activeFlushPromise: Promise<void> | null = null;
let rerunFlushRequested = false;
let rerunForceRequested = false;
let rerunPriorityRunId: string | undefined;

export async function flushPendingRunSyncs(opts?: { force?: boolean; priorityRunId?: string }): Promise<void> {
  if (activeFlushPromise) {
    rerunFlushRequested = true;
    if (opts?.force) rerunForceRequested = true;
    if (opts?.priorityRunId) rerunPriorityRunId = opts.priorityRunId;
    if (opts?.force || opts?.priorityRunId) {
      await activeFlushPromise;
      if (!rerunFlushRequested) return;
    } else {
      return;
    }
  }
  const env = readApiEnv();
  if (!env) {
    rerunFlushRequested = false;
    rerunForceRequested = false;
    rerunPriorityRunId = undefined;
    return;
  }
  const force = Boolean(opts?.force || rerunForceRequested);
  const priorityRunId = opts?.priorityRunId ?? rerunPriorityRunId;
  rerunFlushRequested = false;
  rerunForceRequested = false;
  rerunPriorityRunId = undefined;

  const runFlush = async () => {
    let syncedAny = false;
    try {
      await drainAbandonedRunStash().catch(() => undefined);
      const skippedIds = new Set<string>();
      // 각 전송 뒤 저장소를 다시 읽어 삭제된 항목과 새로 들어온 항목을 반영한다.
      while (true) {
        const now = Date.now();
        const allPending = await listPendingRunSyncs();
        const candidates = allPending.filter(entry =>
          !skippedIds.has(entry.runId) && (force || !entry.retryAt || entry.retryAt <= now || entry.runId === priorityRunId),
        );
        const item = (priorityRunId ? candidates.find(entry => entry.runId === priorityRunId) : undefined) ?? candidates[0];
        if (!item) break;
        const r = item.record;
        if (!isRankableRun(r)) {
          await removePendingRunSync(item.runId);
          removeAbandonedRunStash(item.runId);
          continue;
        }
        const isStillQueued = async () => (await getPendingRunSync(item.runId))?.queuedAt === item.queuedAt;
        const inflightStart = inFlightStarts.get(r.runId);
        if (inflightStart) {
          const startOutcome = await inflightStart;
          if (!await isStillQueued()) continue;
          if (startOutcome === 'permanent') {
            reportSubmissionRejection(item.runId, 'OWNER_REJECTED');
            await removePendingRunSync(item.runId);
            removeAbandonedRunStash(item.runId);
            continue;
          }
          if (startOutcome === 'retry') {
            await deferPendingRunSync(item.runId);
            break;
          }
        }
        try {
          const res = await callApi<{ ok?: boolean; status?: string; error?: string }>(
            env, 'POST', '/v1/runs/submit', buildSubmitPayload(r), isStillQueued,
          );
          if (!await isStillQueued()) continue;
          if (res?.ok === true) {
            await removePendingRunSync(item.runId);
            removeAbandonedRunStash(item.runId);
            syncedAny = true;
            lastSyncedAt = Date.now();
          } else if (res?.error && res.error !== 'RATE_LIMITED') {
            reportSubmissionRejection(item.runId, res.error);
            await removePendingRunSync(item.runId);
            removeAbandonedRunStash(item.runId);
          } else {
            await deferPendingRunSync(item.runId);
            break;
          }
        } catch (error) {
          if (!await isStillQueued()) continue;
          if (error instanceof PermanentRpcError) {
            // 구 Worker 배포 과도기에는 0웨이브 기록을 바로 버리지 않고 잠시 보관해 재전송한다.
            if (r.completedWave === 0 && error.reason === 'PLAUSIBILITY_REJECTED' && (item.attempts ?? 0) < 6) {
              await incrementPendingRunAttempts(item.runId);
              await deferPendingRunSync(item.runId, 60_000);
              skippedIds.add(item.runId);
              continue;
            }
            reportSubmissionRejection(item.runId, error.reason);
            await removePendingRunSync(item.runId);
            removeAbandonedRunStash(item.runId);
          } else {
            await deferPendingRunSync(item.runId, error instanceof RetryableRpcError ? error.retryAfterMs : undefined);
            break;
          }
        }
      }
    } catch {
      // 네트워크 실패 시 다음 로비 진입 때 재시도한다.
    } finally {
      if (syncedAny) notifyRankingSynced();
    }
  };

  activeFlushPromise = runFlush();
  try {
    await activeFlushPromise;
  } finally {
    activeFlushPromise = null;
  }
  if (rerunFlushRequested) {
    const nextPriority = rerunPriorityRunId ?? priorityRunId;
    await flushPendingRunSyncs({ force: rerunForceRequested, ...(nextPriority ? { priorityRunId: nextPriority } : {}) });
  }
}
