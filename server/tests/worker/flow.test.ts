/**
 * 실제 요청 흐름: 기기 발급 → 홈 방문 → 판 시작 → 제출(재채점) → 랭킹. 응답 모양은 지금 RPC 결과와 같아야 한다.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lobbyVisitResponseSchema, rankingSliceResponseSchema } from '../../../src/contracts/lobby';
import { deriveKeys, playerHash } from '../../src/crypto';
import { DAY, exec, MINUTE, rows, startServer, submitBody, TEST_SALT, type Device, type TestServer } from '../support/harness';

let t: TestServer;
let alice: Device;
let bob: Device;

beforeAll(async () => {
  t = await startServer();
  alice = await t.newDevice();
  bob = await t.newDevice();
});
afterAll(() => t.close());

async function playRun(device: Device, overrides: Record<string, unknown> = {}) {
  const runId = crypto.randomUUID();
  const started = await t.call('/v1/runs/start', { token: device.token, body: { p_run_id: runId } });
  expect(started.body).toEqual({ counted: true });
  await exec(t.db, 'UPDATE run_start_dedup SET started_at = ?1 WHERE run_id = ?2', Date.now() - 2 * MINUTE, runId);
  await exec(t.db, "DELETE FROM rate_limits WHERE action IN ('start', 'submit')");
  const submitted = await t.call('/v1/runs/submit', { token: device.token, body: submitBody(runId, { p_ended_at: new Date().toISOString(), ...overrides }) });
  expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
  return runId;
}

const ranking = (device: Device, query: string) => t.call(`/v1/leaderboard?${query}`, { token: device.token });

describe('기기 발급', () => {
  it('기기 ID(UUID)와 서명 토큰을 준다', async () => {
    const r = await t.call('/v1/device', { body: {} });
    expect(r.status).toBe(200);
    expect(r.body.deviceId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(r.body.token).toBe(`v1.${String(r.body.deviceId)}.${String(r.body.token).split('.')[2]}`);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('홈 방문(record_lobby_visit)', () => {
  it('오늘 처음 온 기기만 방문 수에 더하고, 최근 5분 방문 기기 수를 함께 준다', async () => {
    const first = await t.call('/v1/lobby-visit', { token: alice.token, body: {} });
    expect(first.status).toBe(200);
    expect(lobbyVisitResponseSchema.safeParse(first.body).success).toBe(true);
    expect(first.body).toMatchObject({ todayPlays: 0, todayVisitors: 1, totalVisitors: 1, totalPlays: 0, recentVisitors: 1 });
    expect(first.body.updatedAtIso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);

    expect((await t.call('/v1/lobby-visit', { token: alice.token, body: {} })).body).toMatchObject({ totalVisitors: 1, recentVisitors: 1 });
    expect((await t.call('/v1/lobby-visit', { token: bob.token, body: {} })).body).toMatchObject({ todayVisitors: 2, totalVisitors: 2, recentVisitors: 2 });

    const aliceHash = await playerHash(await deriveKeys(TEST_SALT), alice.deviceId);
    await exec(t.db, 'UPDATE lobby_presence SET seen_at = ?1 WHERE visitor_hash = ?2', Date.now() - 5 * MINUTE - 1000, aliceHash);
    expect((await t.call('/v1/lobby-visit', { token: bob.token, body: {} })).body).toMatchObject({ totalVisitors: 2, recentVisitors: 1 });
    const [daily] = await rows(t.db, 'SELECT unique_visitors FROM daily_metrics');
    expect(daily!.unique_visitors).toBe(2);
  });
});

describe('판 시작(record_run_start)', () => {
  it('처음 시작만 판 수에 더하고, 같은 판 다시 시작은 counted:false, 남의 판 ID는 403', async () => {
    const runId = crypto.randomUUID();
    expect((await t.call('/v1/runs/start', { token: alice.token, body: { p_run_id: runId } })).body).toEqual({ counted: true });
    expect((await t.call('/v1/runs/start', { token: alice.token, body: { p_run_id: runId } })).body).toEqual({ counted: false });
    const stolen = await t.call('/v1/runs/start', { token: bob.token, body: { p_run_id: runId } });
    expect([stolen.status, stolen.body.error]).toEqual([403, 'OWNER_REJECTED']);
    expect((await t.call('/v1/lobby-visit', { token: alice.token, body: {} })).body).toMatchObject({ todayPlays: 1, totalPlays: 1 });
    await exec(t.db, 'DELETE FROM rate_limits');
  });
});

describe('플레이 중인 기기도 방문·접속에 든다', () => {
  const metrics = async () => (await rows(t.db, 'SELECT total_visitors, total_plays FROM global_metrics WHERE row_id = 1'))[0]!;

  it('홈을 거치지 않고 판을 시작해도 오늘·누적 방문자와 지금 접속에 센다(같은 날 두 번은 한 번)', async () => {
    const carol = await t.newDevice();
    const carolHash = await playerHash(await deriveKeys(TEST_SALT), carol.deviceId);
    const before = await metrics();
    expect((await t.call('/v1/runs/start', { token: carol.token, body: { p_run_id: crypto.randomUUID() } })).body).toEqual({ counted: true });
    expect((await t.call('/v1/runs/start', { token: carol.token, body: { p_run_id: crypto.randomUUID() } })).body).toEqual({ counted: true });
    const after = await metrics();
    expect(Number(after.total_visitors) - Number(before.total_visitors)).toBe(1);
    expect(Number(after.total_plays) - Number(before.total_plays)).toBe(2);
    expect(await rows(t.db, 'SELECT 1 FROM daily_visitor_hashes WHERE visitor_hash = ?1', carolHash)).toHaveLength(1);
    expect(await rows(t.db, 'SELECT 1 FROM lobby_presence WHERE visitor_hash = ?1', carolHash)).toHaveLength(1);
    await exec(t.db, 'DELETE FROM rate_limits');
  });

  it('게임 중 접속 신호(p_kind=heartbeat)는 지금 접속을 이어 주고, 홈 방문 칸이 아니라 presence 칸으로 센다', async () => {
    const dave = await t.newDevice();
    const daveHash = await playerHash(await deriveKeys(TEST_SALT), dave.deviceId);
    await t.call('/v1/lobby-visit', { token: dave.token, body: {} });
    // 6분 전에 마지막으로 보였던 기기: 지금 접속에서 빠져 있다가 신호 한 번으로 다시 든다.
    await exec(t.db, 'UPDATE lobby_presence SET seen_at = ?1 WHERE visitor_hash = ?2', Date.now() - 6 * MINUTE, daveHash);
    const beforeRecent = Number((await rows(t.db, 'SELECT count(*) AS n FROM lobby_presence WHERE seen_at > ?1', Date.now() - 5 * MINUTE))[0]!.n);
    const beat = await t.call('/v1/lobby-visit', { token: dave.token, body: { p_kind: 'heartbeat' } });
    expect(beat.status).toBe(200);
    expect(lobbyVisitResponseSchema.safeParse(beat.body).success).toBe(true);
    expect(beat.body.recentVisitors).toBe(beforeRecent + 1);
    const counted = await rows(t.db, 'SELECT action, day_calls FROM rate_limits WHERE subject = ?1 ORDER BY action', daveHash);
    expect(counted).toEqual([{ action: 'presence', day_calls: 1 }, { action: 'visit', day_calls: 1 }]);
    await exec(t.db, 'DELETE FROM rate_limits');
  });
});

describe('제출 → 랭킹', () => {
  it('최고 점수·최고 웨이브가 학년/난이도 세부와 전체 통합 모두에서 정확한 순위를 보여 준다', async () => {
    const runId = await playRun(alice);
    const single = await ranking(alice, 'p_tab=single_score&p_grade=3&p_difficulty=Normal&p_period=all_time&p_limit=8&p_offset=0');
    expect(rankingSliceResponseSchema.safeParse(single.body).success).toBe(true);
    const aliceTag = (await playerHash(await deriveKeys(TEST_SALT), alice.deviceId)).slice(0, 16);
    const expectedEntry = {
      rank: 1, playerIdHash: aliceTag, isMe: true, runIds: [runId], nickname: '솔방울', grade: 3, difficulty: 'Normal',
      primaryValue: 67, secondaryLabel: '1웨이브',
    };
    expect(single.body).toMatchObject({ totalCount: 1, entries: [expectedEntry], myEntry: expectedEntry });
    expect((single.body.myEntry as { achievedAtIso: string }).achievedAtIso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    const wave = await ranking(alice, 'p_tab=best_wave&p_grade=0&p_difficulty=all');
    expect(wave.body.myEntry).toMatchObject({ primaryValue: 1, secondaryLabel: '67점', grade: 3, difficulty: 'Normal', runIds: [runId] });

    const allDiff = await ranking(alice, 'p_tab=single_score&p_grade=3&p_difficulty=all');
    expect(allDiff.body.myEntry).toMatchObject({ primaryValue: 67, difficulty: 'Normal', runIds: [runId] });

    // 다른 난이도·학년 리그에는 나오지 않는다.
    expect((await ranking(alice, 'p_tab=single_score&p_grade=3&p_difficulty=Hard&p_period=all_time')).body).toEqual({ entries: [], totalCount: 0, myEntry: null });
    expect((await ranking(alice, 'p_tab=single_score&p_grade=4&p_difficulty=all')).body.totalCount).toBe(0);
  });

  it('기기당 최고 판만 남기고, 통합 랭킹에서도 여러 난이도 중 최고 기록 1개만 반영한다', async () => {
    const weaker = await playRun(alice, { p_pt: 50, p_nickname: '도토리' });
    const single = await ranking(alice, 'p_tab=single_score&p_grade=3&p_difficulty=Normal&p_period=all_time');
    expect(single.body.myEntry).toMatchObject({ primaryValue: 67, nickname: '솔방울' });
    expect((single.body.myEntry as { runIds: string[] }).runIds).not.toContain(weaker);

    const harder = await playRun(alice, { p_difficulty: 'Hard', p_pt: 75, p_nickname: '어려움고수' });
    const unified = await ranking(alice, 'p_tab=single_score&p_grade=0&p_difficulty=all');
    expect(unified.body.totalCount).toBe(1);
    expect(unified.body.myEntry).toMatchObject({ primaryValue: 75, difficulty: 'Hard', nickname: '어려움고수', runIds: [harder] });

    // 내 기록(/v1/my-runs)도 난이도별·전체 필터를 지원한다.
    const myHard = await t.call('/v1/my-runs?p_grade=0&p_difficulty=Hard', { token: alice.token });
    expect(myHard.status).toBe(200);
    expect((myHard.body.runs as Array<{ runId: string }>).map(r => r.runId)).toEqual([harder]);
    const myAll = await t.call('/v1/my-runs?p_grade=0&p_difficulty=all', { token: alice.token });
    expect((myAll.body.runs as Array<{ runId: string }>)).toHaveLength(3);
  });

  it('남의 항목에는 runIds를 주지 않고, 순위·쪽 나누기·전체 수가 맞다', async () => {
    await playRun(bob, { p_pt: 60 });
    const page1 = await ranking(bob, 'p_tab=single_score&p_grade=3&p_difficulty=Normal&p_period=all_time&p_limit=1&p_offset=0');
    expect(page1.body.totalCount).toBe(2);
    expect(page1.body.entries).toMatchObject([{ rank: 1, isMe: false, runIds: [], primaryValue: 67 }]);
    expect(page1.body.myEntry).toMatchObject({ rank: 2, isMe: true, primaryValue: 60 });
    const beyond = await ranking(bob, 'p_tab=single_score&p_grade=3&p_difficulty=Normal&p_period=all_time&p_limit=8&p_offset=5');
    expect(beyond.body.entries).toEqual([]);
    expect(beyond.body.totalCount).toBe(2);
    expect(beyond.body.myEntry).toMatchObject({ rank: 2 });
  });

  it('지난주에 끝난 판도 기간 구분 없이 통합 랭킹에 그대로 포함된다', async () => {
    const carol = await t.newDevice();
    await playRun(carol, { p_ended_at: new Date(Date.now() - 8 * DAY).toISOString(), p_pt: 40 });
    const allTime = await ranking(carol, 'p_tab=single_score&p_grade=3&p_difficulty=Normal&p_period=all_time');
    expect(allTime.body.myEntry).toMatchObject({ primaryValue: 40 });
    const unified = await ranking(carol, 'p_tab=single_score&p_grade=0&p_difficulty=all');
    expect(unified.body.myEntry).toMatchObject({ primaryValue: 40, grade: 3, difficulty: 'Normal' });
  });

  it('승인 조건을 끄면 그 조건의 기록이 랭킹에서 빠지고, 다시 켜면 돌아온다', async () => {
    const q = 'p_tab=single_score&p_grade=3&p_difficulty=Normal&p_period=all_time';
    await exec(t.db, "UPDATE approved_run_conditions SET active = 0 WHERE bank_version = 'test-bank'");
    expect((await ranking(alice, q)).body).toEqual({ entries: [], totalCount: 0, myEntry: null });
    await exec(t.db, "UPDATE approved_run_conditions SET active = 1 WHERE bank_version = 'test-bank'");
    expect((await ranking(alice, q)).body.totalCount).toBe(3);
  });

  it('0웨이브 또는 ABANDON 중단 판은 제출이 거절되고 랭킹과 내 기록(/v1/my-runs)에 노출되지 않는다', async () => {
    const dave = await t.newDevice();
    const zeroWaveId = crypto.randomUUID();
    expect((await t.call('/v1/runs/start', { token: dave.token, body: { p_run_id: zeroWaveId } })).status).toBe(200);
    const zeroWaveRes = await t.call('/v1/runs/submit', {
      token: dave.token,
      body: {
        p_run_id: zeroWaveId,
        p_nickname: '중단수호자',
        p_grade: 3,
        p_difficulty: 'Normal',
        p_pt: 67,
        p_completed_wave: 0,
        p_correct: 5,
        p_wrong: 1,
        p_skipped: 0,
        p_content_mode: 'published',
        p_balance_version: '2.0.0',
        p_bank_version: 'test-bank',
        p_map_id: 'garden_u',
        p_ended_at: new Date().toISOString(),
        p_ended_at_wave: 1,
        p_end_reason: 'QUIT',
        p_answers: [{ encounterId: 1, questionId: 'q-a', revision: 1, choice: 'a', phase: 'prep', wave: 1 }],
        p_active_ticks: 30,
      },
    });
    expect([zeroWaveRes.status, zeroWaveRes.body.error]).toEqual([422, 'PLAUSIBILITY_REJECTED']);

    const abandonId = crypto.randomUUID();
    expect((await t.call('/v1/runs/start', { token: dave.token, body: { p_run_id: abandonId } })).status).toBe(200);
    const abandonRes = await t.call('/v1/runs/submit', {
      token: dave.token,
      body: {
        p_run_id: abandonId,
        p_nickname: '중단수호자',
        p_grade: 3,
        p_difficulty: 'Normal',
        p_pt: 67,
        p_completed_wave: 1,
        p_correct: 5,
        p_wrong: 1,
        p_skipped: 0,
        p_content_mode: 'published',
        p_balance_version: '2.0.0',
        p_bank_version: 'test-bank',
        p_map_id: 'garden_u',
        p_ended_at: new Date().toISOString(),
        p_ended_at_wave: 1,
        p_end_reason: 'ABANDON',
        p_answers: Array.from({ length: 5 }, (_, i) => ({ encounterId: i + 1, questionId: 'q-a', revision: 1, choice: 'a', phase: 'prep', wave: 1 })),
        p_active_ticks: 1800,
      },
    });
    expect([abandonRes.status, abandonRes.body.error]).toEqual([422, 'PLAUSIBILITY_REJECTED']);

    const single = await ranking(dave, 'p_tab=single_score&p_grade=3&p_difficulty=Normal&p_period=all_time');
    expect(single.body.myEntry).toBeNull();

    const unified = await ranking(dave, 'p_tab=best_wave&p_grade=0&p_difficulty=all');
    expect(unified.body.myEntry).toBeNull();

    const myRuns = await t.call('/v1/my-runs?p_grade=3&p_period=all_time', { token: dave.token });
    expect(myRuns.status).toBe(200);
    expect(myRuns.body.runs).toEqual([]);
  });
});

describe('중간에 나간 판(창 닫기·새로고침, 2026-12-16)', () => {
  it('끝내기와 같은 QUIT 기록을 창을 닫을 때와 다음 접속 때 두 번 보내도 한 번만 저장되고 랭킹에 든다', async () => {
    const erin = await t.newDevice();
    const runId = crypto.randomUUID();
    expect((await t.call('/v1/runs/start', { token: erin.token, body: { p_run_id: runId } })).body).toEqual({ counted: true });
    await exec(t.db, 'UPDATE run_start_dedup SET started_at = ?1 WHERE run_id = ?2', Date.now() - 3 * MINUTE, runId);
    // 1웨이브를 지키고 2웨이브 준비 중에 창을 닫은 판: 앱이 사본에 '끝내기'를 적용해 만든 기록.
    const body = submitBody(runId, { p_nickname: '나간수호자', p_ended_at: new Date().toISOString(), p_ended_at_wave: 2, p_end_reason: 'QUIT' });
    const keepalive = await t.call('/v1/runs/submit', { token: erin.token, body });
    expect(keepalive.status, JSON.stringify(keepalive.body)).toBe(200);
    expect(keepalive.body.status).toBe('recorded');
    await exec(t.db, "DELETE FROM rate_limits WHERE action = 'submit'");

    // 다음 접속 때 백업이 같은 내용을 다시 보낸다(이미 받은 판).
    const later = await t.call('/v1/runs/submit', { token: erin.token, body });
    expect(later.body).toMatchObject({ ok: true, status: 'already_recorded' });
    expect(await rows(t.db, 'SELECT end_reason, completed_wave FROM completed_runs WHERE run_id = ?1', runId)).toEqual([{ end_reason: 'QUIT', completed_wave: 1 }]);

    const single = await ranking(erin, 'p_tab=single_score&p_grade=3&p_difficulty=Normal&p_period=all_time&p_limit=100');
    expect(single.body.myEntry).toMatchObject({ nickname: '나간수호자', primaryValue: 67, isMe: true });
    const unified = await ranking(erin, 'p_tab=single_score&p_grade=0&p_difficulty=all&p_limit=100');
    expect(unified.body.myEntry).toMatchObject({ nickname: '나간수호자', primaryValue: 67 });
    const mine = await t.call('/v1/my-runs?p_grade=3&p_period=all_time', { token: erin.token });
    expect(mine.body.runs).toEqual([expect.objectContaining({ runId, endReason: 'QUIT', completedWave: 1 })]);
  });
});
