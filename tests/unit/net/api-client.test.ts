import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPublicRecordNotice, setPublicRecordNotice } from '../../../src/persistence/auth';
import { addRecord, clearLocalHistory, resetDbConnection, type RunRecord } from '../../../src/persistence/db';
import { fetchInitialTelemetry, fetchRanking, reportRunStarted } from '../../../src/persistence/lobbyClient';

/** 단계 5: 앱이 새 서버(server/, Workers + D1)의 경로·헤더·응답 모양을 쓰는지. */
const API = 'https://api.example';
const DEVICE = '459d7cbc-0b34-4e94-82a5-26fe45038796';
const TOKEN = `v1.${DEVICE}.${'A'.repeat(43)}`;

function memoryStorage() {
  const store = new Map<string, string>();
  return { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); }, key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } };
}

describe('새 서버 연결(VITE_API_BASE)', () => {
  beforeEach(async () => {
    setPublicRecordNotice(null);
    vi.stubGlobal('localStorage', memoryStorage());
    localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecords: true }));
    localStorage.setItem(`vocabulary-td.device:${API}`, JSON.stringify({ deviceId: DEVICE, token: TOKEN }));
    vi.stubEnv('VITE_API_BASE', `${API}/`);
    await resetDbConnection();
    await clearLocalHistory();
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('홈 방문은 POST /v1/lobby-visit, 최근 5분 방문 기기 수를 접속 수(onlineNow)로 준다', async () => {
    const fetchSpy = vi.fn(async (url: string, init: RequestInit) => {
      void url; void init;
      return new Response(JSON.stringify({ todayPlays: 3, totalVisitors: 40, totalPlays: 90, updatedAtIso: '2026-11-05T00:15:08Z', recentVisitors: 5 }));
    });
    vi.stubGlobal('fetch', fetchSpy);
    expect(await fetchInitialTelemetry('local')).toEqual({ status: 'live', onlineNow: 5, todayPlays: 3, todayVisitors: null, totalVisitors: 40, totalPlays: 90, updatedAtIso: '2026-11-05T00:15:08Z' });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe(`${API}/v1/lobby-visit`);
    expect(init).toMatchObject({ method: 'POST', body: '{}', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    expect(init.headers).not.toHaveProperty('apikey');
  });

  it('서버가 오늘 방문 기기 수를 주면 todayVisitors로 옮긴다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ todayPlays: 3, todayVisitors: 12, totalVisitors: 40, totalPlays: 90, updatedAtIso: '2026-11-05T00:15:08Z', recentVisitors: 5 }))));
    expect(await fetchInitialTelemetry('local')).toMatchObject({ status: 'live', todayVisitors: 12, totalVisitors: 40 });
  });

  it('서버가 꺼졌거나 5xx·옛 응답 모양이면 이 기기 기록 수치로 돌아가고 접속 수는 비운다', async () => {
    for (const reply of [
      () => Promise.reject(new TypeError('offline')),
      () => Promise.resolve(new Response('{}', { status: 503 })),
      () => Promise.resolve(new Response(JSON.stringify({ todayPlays: 1, totalVisitors: 1, totalPlays: 1, updatedAtIso: 'x' }))),
    ]) {
      vi.stubGlobal('fetch', vi.fn(reply));
      expect(await fetchInitialTelemetry('local')).toMatchObject({ status: 'offline', onlineNow: null, todayVisitors: null, totalVisitors: null });
    }
  });

  it('판 시작은 POST /v1/runs/start { p_run_id }', async () => {
    const fetchSpy = vi.fn(async (url: string, init: RequestInit) => { void url; void init; return new Response('{"counted":true}'); });
    vi.stubGlobal('fetch', fetchSpy);
    await reportRunStarted('55555555-5555-4555-8555-555555555555', 'local');
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(`${API}/v1/runs/start`);
    expect(JSON.parse(fetchSpy.mock.calls[0]?.[1].body as string)).toEqual({ p_run_id: '55555555-5555-4555-8555-555555555555' });
  });

  it('랭킹은 GET /v1/leaderboard 쿼리(p_*)로 묻고, 전체 학년은 p_grade=0 · 전체 난이도는 p_difficulty=all', async () => {
    const fetchSpy = vi.fn(async (url: string, init: RequestInit) => { void url; void init; return new Response(JSON.stringify({ entries: [], totalCount: 0, myEntry: null })); });
    vi.stubGlobal('fetch', fetchSpy);
    const result = await fetchRanking({ tab: 'single_score', grade: 'all', difficulty: 'all', limit: 50, offset: 0 }, 'local', '솔방울');
    expect(result.source).toBe('remote');
    const [url, init] = fetchSpy.mock.calls[0]!;
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(`${API}/v1/leaderboard`);
    expect(Object.fromEntries(parsed.searchParams)).toEqual({ p_tab: 'single_score', p_grade: '0', p_difficulty: 'all', p_period: 'all_time', p_limit: '50', p_offset: '0' });
    expect(init).toMatchObject({ method: 'GET', headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(init.body).toBeUndefined();
  });

  it('구버전 서버가 p_difficulty=all에 422 INVALID_QUERY를 주면 4개 난이도를 병합해 통합 랭킹을 반환한다', async () => {
    const fetchSpy = vi.fn(async (url: string) => {
      const sp = new URL(url).searchParams;
      const diff = sp.get('p_difficulty');
      if (diff === 'all') {
        return new Response('{"error":"INVALID_QUERY"}', { status: 422 });
      }
      if (diff === 'Normal') {
        const me = { rank: 1, playerIdHash: 'p-me', isMe: true, nickname: '솔방울', grade: 5, difficulty: 'Normal', primaryValue: 1200, secondaryLabel: '10웨이브', achievedAtIso: '2026-12-01T00:00:00.000Z' };
        return new Response(JSON.stringify({ entries: [me], totalCount: 1, myEntry: me }));
      }
      if (diff === 'Hard') {
        const top = { rank: 1, playerIdHash: 'p-top', isMe: false, nickname: '고수', grade: 6, difficulty: 'Hard', primaryValue: 1800, secondaryLabel: '14웨이브', achievedAtIso: '2026-12-01T00:00:00.000Z' };
        const meWeak = { rank: 2, playerIdHash: 'p-me', isMe: true, nickname: '솔방울', grade: 5, difficulty: 'Hard', primaryValue: 900, secondaryLabel: '7웨이브', achievedAtIso: '2026-12-01T01:00:00.000Z' };
        return new Response(JSON.stringify({ entries: [top, meWeak], totalCount: 2, myEntry: meWeak }));
      }
      return new Response(JSON.stringify({ entries: [], totalCount: 0, myEntry: null }));
    });
    vi.stubGlobal('fetch', fetchSpy);
    const result = await fetchRanking({ tab: 'single_score', grade: 'all', difficulty: 'all', limit: 100, offset: 0 }, 'local', '솔방울');
    expect(result.source).toBe('remote');
    expect(result.totalCount).toBe(2);
    expect(result.entries.map(e => [e.rank, e.nickname, e.difficulty, e.primaryValue])).toEqual([
      [1, '고수', 'Hard', 1800],
      [2, '솔방울', 'Normal', 1200],
    ]);
    expect(result.myEntry).toMatchObject({ rank: 2, nickname: '솔방울', difficulty: 'Normal', primaryValue: 1200 });
  });

  it('서버 랭킹 요청이 429면 가짜 로컬 순위 대신 remote_error를 반환하고, 내 기록 탭은 로컬 통합 기록으로 폴백한다', async () => {
    const oldRecord: RunRecord = {
      runId: 'run-normal', nickname: '솔방울', grade: 3, difficulty: 'Normal', mapId: 'garden_u',
      pt: 1000, completedWave: 8, endedAtWave: 9, correct: 20, wrong: 2, skipped: 1,
      endedAt: '2026-10-30T01:00:00Z', endReason: 'DEFEAT', contentMode: 'published',
      balanceVersion: '1.0.0', bankVersion: 'pub-test',
    };
    await addRecord(oldRecord);
    await addRecord({ ...oldRecord, runId: 'run-hard', difficulty: 'Hard', pt: 500, balanceVersion: '2.0.0' });
    const fetchSpy = vi.fn(async (url: string) => {
      void url;
      return new Response('{"error":"RATE_LIMITED"}', { status: 429, headers: { 'Retry-After': '30' } });
    });
    vi.stubGlobal('fetch', fetchSpy);
    const serverResult = await fetchRanking({ tab: 'single_score', grade: 3, difficulty: 'Normal', limit: 8, offset: 0 }, 'local', '솔방울');
    expect(serverResult.source).toBe('remote_error');
    expect(serverResult.entries).toEqual([]);
    expect(serverResult.error).toBeTruthy();

    const myRunsAll = await fetchRanking({ tab: 'local_device', grade: 3, difficulty: 'all', limit: 8, offset: 0 }, 'local', '솔방울');
    expect(myRunsAll.source).toBe('local_fallback');
    expect(myRunsAll.entries.map(entry => entry.primaryValue)).toEqual([1000, 500]);

    const myRunsHard = await fetchRanking({ tab: 'local_device', grade: 3, difficulty: 'Hard', limit: 8, offset: 0 }, 'local', '솔방울');
    expect(myRunsHard.entries.map(entry => entry.primaryValue)).toEqual([500]);
  });

  it('토큰을 거부(401)당하면 저장한 토큰을 버리고 다음 요청에서 기기를 새로 받는다', async () => {
    const other = '11111111-1111-4111-8111-111111111111';
    const fetchSpy = vi.fn(async (url: string, init: RequestInit) => {
      void init;
      if (url.endsWith('/v1/device')) return new Response(JSON.stringify({ deviceId: other, token: `v1.${other}.${'B'.repeat(43)}` }));
      return new Response('{"error":"AUTH_REQUIRED"}', { status: 401 });
    });
    vi.stubGlobal('fetch', fetchSpy);
    expect((await fetchInitialTelemetry('local')).status).toBe('offline');
    expect(getPublicRecordNotice()?.kind).toBe('auth_expired');
    expect(localStorage.getItem(`vocabulary-td.device:${API}`)).toBeNull();
    await fetchInitialTelemetry('local');
    const calls = fetchSpy.mock.calls.map(([url, init]) => [url, (init.headers as Record<string, string>).Authorization ?? null]);
    expect(calls).toEqual([
      [`${API}/v1/lobby-visit`, `Bearer ${TOKEN}`],
      [`${API}/v1/device`, null],
      [`${API}/v1/lobby-visit`, `Bearer v1.${other}.${'B'.repeat(43)}`],
    ]);
  });

  it('fetchRanking은 401 응답 시 새 기기 토큰을 재발급받아 자동으로 1회 재조회한다', async () => {
    const retryApi = 'https://retry-auth.example';
    localStorage.setItem(`vocabulary-td.device:${retryApi}`, JSON.stringify({ deviceId: DEVICE, token: TOKEN }));
    vi.stubEnv('VITE_API_BASE', retryApi);
    const other = '22222222-2222-4222-8222-222222222222';
    const freshToken = `v1.${other}.${'C'.repeat(43)}`;
    const entry = { rank: 1, playerIdHash: 'p-1', isMe: true, nickname: '솔방울', grade: 3, difficulty: 'Normal', primaryValue: 100, secondaryLabel: '1웨이브', achievedAtIso: '2026-12-10T00:00:00.000Z' };
    let rankCalls = 0;
    const fetchSpy = vi.fn(async (url: string) => {
      if (url.endsWith('/v1/device')) {
        return new Response(JSON.stringify({ deviceId: other, token: freshToken }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      rankCalls += 1;
      if (rankCalls === 1) return new Response('{"error":"AUTH_REQUIRED"}', { status: 401 });
      return new Response(JSON.stringify({ entries: [entry], totalCount: 1, myEntry: entry }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchSpy);
    const result = await fetchRanking({ tab: 'single_score', grade: 3, difficulty: 'Normal', limit: 8, offset: 0 }, 'local', '솔방울');
    expect(result.source).toBe('remote');
    expect(result.entries).toHaveLength(1);
    expect(rankCalls).toBe(2);
  });

  it('fetchRanking은 일시적 503 장애 시 자동으로 1회 재시도해 랭킹을 불러온다', async () => {
    const entry = { rank: 1, playerIdHash: 'p-1', isMe: false, nickname: '바다별', grade: 4, difficulty: 'Hard', primaryValue: 450, secondaryLabel: '5웨이브', achievedAtIso: '2026-12-10T00:00:00.000Z' };
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      if (calls === 1) return new Response('{"error":"TEMP_DOWN"}', { status: 503 });
      return new Response(JSON.stringify({ entries: [entry], totalCount: 1, myEntry: null }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    const result = await fetchRanking({ tab: 'single_score', grade: 'all', difficulty: 'all', limit: 8, offset: 0 }, 'local', '솔방울');
    expect(result.source).toBe('remote');
    expect(result.totalCount).toBe(1);
    expect(calls).toBe(2);
  });
});
