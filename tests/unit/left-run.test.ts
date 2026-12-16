import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunController } from '../../src/application/RunController';
import { buildRunRecord } from '../../src/application/runRecord';
import { clearLocalHistory, listPendingRunSyncs, listRecords, resetDbConnection } from '../../src/persistence/db';
import {
  flushPendingRunSyncs,
  markRunEnded,
  markRunLive,
  readLeftRunStashForTest,
  reportRunStarted,
  runLockName,
  sendLeftRunKeepalive,
  stashLeftRunSync,
} from '../../src/persistence/lobbyClient';
import { correctChoice, newRun } from './helpers';

/** 중간에 나간 판(창 닫기·새로고침·앱 안 이탈)도 그때 '끝내기'를 누른 것과 같은 기록으로 랭킹에 올린다(2026-12-16). */
const API = 'https://api.example';
const DEVICE = '459d7cbc-0b34-4e94-82a5-26fe45038796';
const TOKEN = `v1.${DEVICE}.${'A'.repeat(43)}`;

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
}

function liveRun(opts: { completedWave?: number; runId?: string } = {}) {
  const { ctx, s } = newRun();
  s.config.contentMode = 'published';
  if (opts.runId) s.config.runId = opts.runId;
  s.completedWave = opts.completedWave ?? 1;
  const controller = new RunController(ctx, s, { recordOnFinish: true });
  expect(controller.dispatch({ type: 'answer', encounterId: s.quiz.current!.id, choice: correctChoice(ctx, s) }).ok).toBe(true);
  s.stats.activeTicks = 900;
  return controller;
}

function stubLocks(held: string[]) {
  vi.stubGlobal('navigator', { locks: { query: async () => ({ held: held.map(name => ({ name })), pending: [] }) } });
}

beforeEach(async () => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubEnv('VITE_API_BASE', '');
  await resetDbConnection();
  await clearLocalHistory();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('이탈 기록 만들기', () => {
  it('진행 중인 판의 이탈 기록은 같은 시점에 끝내기를 누른 기록과 같고, 실제 판은 그대로 진행 중이다', () => {
    const controller = liveRun();
    const left = controller.leftRunRecord();
    expect(controller.state.phase).not.toBe('GAME_OVER');
    expect(left).not.toBeNull();

    expect(controller.dispatch({ type: 'quit' }).ok).toBe(true);
    const quit = buildRunRecord(controller.state);
    const strip = (r: ReturnType<typeof buildRunRecord>) => ({ ...r, endedAt: '' });
    expect(strip(left!)).toEqual(strip(quit));
    expect(left!.endReason).toBe('QUIT');
    controller.dispose();
  });

  it('일시정지 중(탭 가림·메뉴)이어도 이탈 기록을 만든다', () => {
    const controller = liveRun();
    controller.pause('HIDDEN');
    expect(controller.leftRunRecord()).toMatchObject({ endReason: 'QUIT', completedWave: 1 });
    expect(controller.state.pause).toContain('HIDDEN');
  });

  it('1웨이브도 못 지킨 판·연습 판은 랭킹 대상이 아니라 만들지 않는다', () => {
    expect(liveRun({ completedWave: 0 }).leftRunRecord()).toBeNull();
    const { ctx, s } = newRun();
    s.config.contentMode = 'published';
    s.completedWave = 2;
    expect(new RunController(ctx, s, { recordOnFinish: false }).leftRunRecord()).toBeNull();
  });
});

describe('앱 안에서 진행 중인 판을 떠날 때', () => {
  it('개인 기록과 서버 제출 대기열에 끝내기(QUIT)로 남는다', async () => {
    const controller = liveRun();
    const runId = controller.state.config.runId;
    controller.dispose();
    await vi.waitFor(async () => expect((await listPendingRunSyncs()).map(item => item.runId)).toEqual([runId]));
    expect(await listRecords()).toEqual([expect.objectContaining({ runId, endReason: 'QUIT', completedWave: 1 })]);
  });

  it('1웨이브도 못 지킨 판은 남기지 않는다', async () => {
    const controller = liveRun({ completedWave: 0 });
    controller.dispose();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(await listRecords()).toEqual([]);
    expect(await listPendingRunSyncs()).toEqual([]);
  });
});

describe('창이 닫혀 남은 백업', () => {
  beforeEach(() => {
    localStorage.setItem(`vocabulary-td.device:${API}`, JSON.stringify({ deviceId: DEVICE, token: TOKEN }));
    vi.stubEnv('VITE_API_BASE', `${API}/`);
  });

  function serverStub() {
    const calls: { path: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      const body = init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
      calls.push({ path, body });
      if (path === '/v1/runs/start') return new Response('{"counted":false}');
      if (path === '/v1/runs/submit') return new Response('{"ok":true,"status":"recorded","verificationLevel":"question_regraded_combat_bounded"}');
      return new Response('{}');
    }));
    return calls;
  }

  it('다음 동기화 때 시작 확인 뒤 끝내기 기록으로 제출하고, 서버가 받으면 백업을 지운다', async () => {
    stubLocks([]);
    const calls = serverStub();
    const record = liveRun({ runId: 'b7d4f3c2-1a2b-4c3d-8e9f-0a1b2c3d4e5f' }).leftRunRecord()!;
    stashLeftRunSync(record, 'p1');

    await flushPendingRunSyncs({ force: true });

    expect(calls.map(c => c.path)).toEqual(['/v1/runs/start', '/v1/runs/submit']);
    expect(calls[1]!.body).toMatchObject({ p_run_id: record.runId, p_end_reason: 'QUIT', p_completed_wave: 1, p_content_mode: 'published' });
    expect(readLeftRunStashForTest()).toEqual([]);
    expect(await listPendingRunSyncs()).toEqual([]);
    expect((await listRecords()).map(r => r.runId)).toEqual([record.runId]);
  });

  it('다른 탭(잠금)이나 이 탭에서 아직 진행 중인 판의 백업은 보내지 않고 남겨 둔다', async () => {
    const calls = serverStub();
    const otherTab = liveRun({ runId: 'c8e5a4d3-2b3c-4d4e-9f0a-1b2c3d4e5f60' }).leftRunRecord()!;
    const thisTab = liveRun({ runId: 'd9f6b5e4-3c4d-4e5f-8a1b-2c3d4e5f6071' }).leftRunRecord()!;
    stashLeftRunSync(otherTab, 'p1');
    stashLeftRunSync(thisTab, 'p1');
    stubLocks([runLockName(otherTab.runId)]);
    markRunLive(thisTab.runId);

    await flushPendingRunSyncs({ force: true });

    expect(calls.filter(c => c.path === '/v1/runs/submit')).toEqual([]);
    expect(readLeftRunStashForTest().map(item => item.record.runId)).toEqual([otherTab.runId, thisTab.runId]);
    markRunEnded(thisTab.runId);
  });

  it('잠금을 알 수 없는 브라우저는 마지막 백업 뒤 15분이 지나야 보낸다', async () => {
    vi.stubGlobal('navigator', {});
    const calls = serverStub();
    const record = liveRun({ runId: 'e0a7c6f5-4d5e-4f60-9b2c-3d4e5f607182' }).leftRunRecord()!;
    stashLeftRunSync(record, 'p1');
    await flushPendingRunSyncs({ force: true });
    expect(calls.filter(c => c.path === '/v1/runs/submit')).toEqual([]);

    stashLeftRunSync(record, 'p1', Date.now() - 16 * 60_000);
    await flushPendingRunSyncs({ force: true });
    expect(calls.filter(c => c.path === '/v1/runs/submit').map(c => c.body.p_run_id)).toEqual([record.runId]);
  });

  it('창 닫힘 뒤 곧바로 탭 가림이 와도 보낸 기록과 백업이 끝난 시각까지 같다(서버 409 방지)', async () => {
    serverStub();
    const docListeners = new Map<string, () => void>();
    const winListeners = new Map<string, (event: { persisted: boolean }) => void>();
    let visibility = 'visible';
    vi.stubGlobal('document', {
      addEventListener: (type: string, fn: () => void) => { docListeners.set(type, fn); },
      removeEventListener: vi.fn(),
      get visibilityState() { return visibility; },
    });
    vi.stubGlobal('window', {
      addEventListener: (type: string, fn: (event: { persisted: boolean }) => void) => { winListeners.set(type, fn); },
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const controller = liveRun({ runId: 'a2c9e8b7-6f70-4b82-9d4e-5f6071829304' });
      controller.start();
      await reportRunStarted(controller.state.config.runId, 'p1');
      const fetchSpy = vi.mocked(fetch);
      fetchSpy.mockClear();

      winListeners.get('pagehide')!({ persisted: false });
      vi.setSystemTime(Date.now() + 1500);
      visibility = 'hidden';
      docListeners.get('visibilitychange')!();

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const sent = JSON.parse(String(fetchSpy.mock.calls[0]![1]!.body)) as { p_ended_at: string };
      const stash = readLeftRunStashForTest();
      expect(stash).toHaveLength(1);
      expect(stash[0]!.record.endedAt).toBe(sent.p_ended_at);
    } finally {
      vi.useRealTimers();
    }
  });

  it('창이 닫히는 순간의 keepalive 제출은 시작이 확인된 판만 같은 기록 모양으로 보낸다', async () => {
    const calls = serverStub();
    const record = liveRun({ runId: 'f1b8d7a6-5e6f-4a71-8c3d-4e5f60718293' }).leftRunRecord()!;
    sendLeftRunKeepalive(record);
    expect(calls).toEqual([]);

    await reportRunStarted(record.runId, 'p1');
    const fetchSpy = vi.mocked(fetch);
    fetchSpy.mockClear();
    sendLeftRunKeepalive(record);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe(`${API}/v1/runs/submit`);
    expect(init).toMatchObject({ method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(JSON.parse(String(init!.body))).toMatchObject({ p_run_id: record.runId, p_end_reason: 'QUIT' });
  });
});
