import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TelemetrySnapshot } from '../../../src/contracts/lobby';

vi.mock('../../../src/persistence/lobbyClient', () => ({
  fetchInitialTelemetry: vi.fn(),
  fetchRanking: vi.fn(),
  flushPendingRunSyncs: vi.fn(async () => undefined),
  getPendingSyncCount: vi.fn(async () => 0),
  subscribeRankingSync: vi.fn(() => () => undefined),
}));

import { createLobbyTelemetryStore } from '../../../src/application/lobby';
import { fetchInitialTelemetry } from '../../../src/persistence/lobbyClient';

type Counts = TelemetrySnapshot;
const live: Counts = { status: 'live', onlineNow: 7, todayPlays: 100, todayVisitors: 50, totalVisitors: 200, totalPlays: 300, updatedAtIso: '2026-10-30T13:00:00Z' };
const local: Counts = { status: 'offline', onlineNow: null, todayPlays: 2, todayVisitors: null, totalVisitors: null, totalPlays: 3, updatedAtIso: '2026-10-30T13:01:00Z' };

function deferredCounts() {
  let resolve!: (counts: Counts) => void;
  const promise = new Promise<Counts>(done => { resolve = done; });
  return { promise, resolve };
}

describe('로비 통계 응답 순서', () => {
  let sharing = true;
  beforeEach(() => {
    sharing = true;
    vi.clearAllMocks();
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ shareRecords: sharing }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('이전 성공 응답이 늦게 와도 최신 RPC 실패를 live로 바꾸지 않는다', async () => {
    const earlier = deferredCounts();
    vi.mocked(fetchInitialTelemetry).mockReturnValueOnce(earlier.promise).mockResolvedValueOnce(local);
    const store = createLobbyTelemetryStore();
    const pending = store.refreshCounts('local');
    await store.refreshCounts('local');
    earlier.resolve(live);
    await pending;
    expect(store.getSnapshot()).toMatchObject(local);
  });

  it('이전 성공 응답이 늦게 와도 offline 응답 뒤로 상태를 되돌리지 않는다', async () => {
    const earlier = deferredCounts();
    vi.mocked(fetchInitialTelemetry).mockReturnValueOnce(earlier.promise).mockResolvedValueOnce(local);
    const store = createLobbyTelemetryStore();
    const stop = store.start('local');
    stop();
    sharing = false;
    await store.refreshCounts('local');
    earlier.resolve(live);
    await earlier.promise;
    expect(store.getSnapshot()).toMatchObject(local);
  });

  it('홈 방문 응답의 최근 5분 방문 기기 수를 접속 수로 쓰고, 실패하면 비운다', async () => {
    vi.mocked(fetchInitialTelemetry).mockResolvedValueOnce(live).mockResolvedValueOnce(local);
    const store = createLobbyTelemetryStore();
    await store.refreshCounts('local');
    expect(store.getSnapshot().onlineNow).toBe(7);
    await store.refreshCounts('local');
    expect(store.getSnapshot().onlineNow).toBeNull();
  });

  it('레거시 shareRecords:false 설정이 있어도 Always-On으로 원격 통계를 반영한다', async () => {
    sharing = false;
    vi.mocked(fetchInitialTelemetry).mockResolvedValueOnce(live);
    const store = createLobbyTelemetryStore();
    await store.refreshCounts('local');
    expect(store.getSnapshot()).toMatchObject({ status: 'live', onlineNow: 7 });
  });

  it('로비 연결을 종료한 뒤 도착한 통계로 구독자에게 알리지 않는다', async () => {
    const earlier = deferredCounts();
    vi.mocked(fetchInitialTelemetry).mockReturnValueOnce(earlier.promise);
    const store = createLobbyTelemetryStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const stop = store.start('local');
    stop();
    listener.mockClear();
    earlier.resolve(live);
    await earlier.promise;
    expect(listener).toHaveBeenCalledTimes(0);
  });
});
