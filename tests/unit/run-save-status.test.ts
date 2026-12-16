import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunController, type RunSaveStatus } from '../../src/application/RunController';
import { clearLocalHistory, listPendingRunSyncs, listQuestionHistory, listRecords } from '../../src/persistence/db';
import { ResultScreen } from '../../src/ui/screens/ResultScreen';
import { correctChoice, newRun } from './helpers';

function finishRun(opts: { completedWave?: number; answer?: boolean } = {}) {
  const { ctx, s } = newRun();
  s.config.contentMode = 'published';
  s.completedWave = opts.completedWave ?? 1;
  const controller = new RunController(ctx, s, { recordOnFinish: true });
  if (opts.answer !== false) {
    expect(controller.dispatch({ type: 'answer', encounterId: s.quiz.current!.id, choice: correctChoice(ctx, s) }).ok).toBe(true);
  }
  expect(controller.dispatch({ type: 'quit' }).ok).toBe(true);
  expect(controller.state.phase).toBe('GAME_OVER');
  controller.dispose();
  return controller;
}

function abortAfterPut(storeName: 'questionHistory' | 'syncQueue') {
  const put = IDBObjectStore.prototype.put;
  return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
    const request = put.apply(this, args);
    if (this.name === storeName) {
      request.addEventListener('success', () => this.transaction.abort(), { once: true });
    }
    return request;
  });
}

function resultMarkup(controller: RunController) {
  return renderToStaticMarkup(createElement(ResultScreen, {
    state: controller.state, controller, onAgain: vi.fn(), onHome: vi.fn(),
  }));
}

describe('완주 기록 저장 상태', () => {
  beforeEach(async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    });
    vi.stubEnv('VITE_API_BASE', '');
    await clearLocalHistory();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('개인 기록 저장이 중단돼도 판은 끝나고 기록과 문항 이력이 함께 되돌려진다', async () => {
    abortAfterPut('questionHistory');
    const controller = finishRun();
    await vi.waitFor(() => expect(controller.getSaveStatus()).toBe('failed'));
    expect(await listRecords()).toEqual([]);
    expect(await listQuestionHistory()).toEqual([]);
    expect(await listPendingRunSyncs()).toEqual([]);
    const html = resultMarkup(controller);
    expect(html).toContain('기록을 저장하지 못했어요.');
    expect(html).toContain('다시 시도</button>');
  });

  it('큐 등록이 중단되면 이미 저장한 개인 기록은 남기고 재시도할 상태를 보여 준다', async () => {
    abortAfterPut('syncQueue');
    const controller = finishRun();
    await vi.waitFor(() => expect(controller.getSaveStatus()).toBe('failed'));
    expect((await listRecords()).map(record => record.runId)).toEqual([controller.state.config.runId]);
    expect(await listPendingRunSyncs()).toEqual([]);
  });

  it('개인 기록과 공개 큐가 모두 저장되고 오프라인이면 서버 전송 대기 상태를 보여 준다', async () => {
    const controller = finishRun();
    await vi.waitFor(() => expect(controller.getSaveStatus()).toBe('pending'));
    const [record] = await listRecords();
    expect(record?.runId).toBe(controller.state.config.runId);
    expect((await listPendingRunSyncs()).map(item => item.record)).toEqual([record]);
    const html = resultMarkup(controller);
    expect(html).toContain('서버 전송 대기 중');
    expect(html).toContain('지금 보내기</button>');
  });

  it('개인 기록 저장 재시도는 같은 판을 다시 쓰고 큐까지 등록한다', async () => {
    const aborted = abortAfterPut('questionHistory');
    const controller = finishRun();
    await vi.waitFor(() => expect(controller.getSaveStatus()).toBe('failed'));
    aborted.mockRestore();

    await controller.retrySave();
    expect(controller.getSaveStatus()).toBe('pending');
    expect((await listRecords()).map(record => record.runId)).toEqual([controller.state.config.runId]);
    expect(await listQuestionHistory()).toHaveLength(1);
    expect(await listPendingRunSyncs()).toHaveLength(1);
  });

  it('재시도는 남은 큐 등록을 한 번만 하고 개인 기록을 다시 쓰지 않는다', async () => {
    const aborted = abortAfterPut('syncQueue');
    const controller = finishRun();
    await vi.waitFor(() => expect(controller.getSaveStatus()).toBe('failed'));
    const [record] = await listRecords();
    aborted.mockRestore();

    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const statuses: RunSaveStatus[] = [];
    const unsubscribe = controller.subscribe(() => { statuses.push(controller.getSaveStatus()); });
    await Promise.all([controller.retrySave(), controller.retrySave()]);
    unsubscribe();
    expect(statuses).toEqual(['saving', 'saved', 'pending']);
    expect(controller.getSaveStatus()).toBe('pending');
    expect(put).toHaveBeenCalledTimes(1);
    expect(await listRecords()).toEqual([record]);
    expect((await listPendingRunSyncs()).map(item => item.record)).toEqual([record]);
  });

  it('0문항 0웨이브 빈 판은 폐기하고, 0웨이브 1문항+ 양수 점수 끝내기 판은 개인 기록에만 남기고 서버 큐에는 올리지 않는다', async () => {
    const emptyController = finishRun({ completedWave: 0, answer: false });
    expect(emptyController.getSaveStatus()).toBe('untracked');
    expect(await listRecords()).toEqual([]);
    expect(await listPendingRunSyncs()).toEqual([]);

    const partial = finishRun({ completedWave: 0, answer: true });
    await vi.waitFor(() => expect(partial.getSaveStatus()).toBe('saved'));
    expect((await listRecords()).map(r => r.runId)).toEqual([partial.state.config.runId]);
    expect(await listPendingRunSyncs()).toEqual([]);
    expect(resultMarkup(partial)).toContain('1웨이브 이상 지켜야 공개 랭킹에 올라가요.');
  });

  // 2026-12-16 사용자 결정: 중간에 나간 판도 그때까지 지킨 만큼(끝내기와 같은 기록) 개인 기록·랭킹에 남긴다(이전: 남기지 않음).
  it('판이 GAME_OVER 전에 dispose로 이탈하면 끝내기(QUIT) 기록으로 개인 기록과 전송 큐에 남긴다', async () => {
    const { ctx, s } = newRun();
    s.config.contentMode = 'published';
    s.completedWave = 1;
    const controller = new RunController(ctx, s, { recordOnFinish: true });
    expect(controller.dispatch({ type: 'answer', encounterId: s.quiz.current!.id, choice: correctChoice(ctx, s) }).ok).toBe(true);
    controller.dispose();
    await vi.waitFor(async () => expect((await listPendingRunSyncs()).map(item => item.runId)).toEqual([s.config.runId]));
    expect(await listRecords()).toEqual([expect.objectContaining({ runId: s.config.runId, endReason: 'QUIT', completedWave: 1 })]);
  });

  it('1웨이브도 못 지키고 dispose로 이탈한 판은 남기지 않는다', async () => {
    const { ctx, s } = newRun();
    s.config.contentMode = 'published';
    const controller = new RunController(ctx, s, { recordOnFinish: true });
    expect(controller.dispatch({ type: 'answer', encounterId: s.quiz.current!.id, choice: correctChoice(ctx, s) }).ok).toBe(true);
    controller.dispose();
    await new Promise(r => setTimeout(r, 30));
    expect(await listPendingRunSyncs()).toEqual([]);
    expect(await listRecords()).toEqual([]);
  });

  it('서버 전송이 성공하면 synced, 영구 거절되면 rejected 상태를 보여 준다', async () => {
    const api = 'https://api.example';
    const device = '459d7cbc-0b34-4e94-82a5-26fe45038796';
    localStorage.setItem(`vocabulary-td.device:${api}`, JSON.stringify({ deviceId: device, token: `v1.${device}.${'A'.repeat(43)}` }));
    vi.stubEnv('VITE_API_BASE', api);

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, counted: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })));
    const synced = finishRun();
    await vi.waitFor(() => expect(synced.getSaveStatus()).toBe('synced'));
    expect(resultMarkup(synced)).toContain('서버 랭킹에 반영됐어요');

    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).endsWith('/v1/runs/submit')) {
        return new Response(JSON.stringify({ error: 'NICKNAME_REJECTED' }), { status: 422, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ counted: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    const rejected = finishRun();
    await vi.waitFor(() => expect(rejected.getSaveStatus()).toBe('rejected'));
    const html = resultMarkup(rejected);
    expect(html).toContain('랭킹 반영 불가');
    expect(html).toContain('닉네임 규칙');
  });

  it('기록을 삭제한 뒤 등록 재시도를 눌러도 삭제한 기록과 큐가 다시 생기지 않는다', async () => {
    const aborted = abortAfterPut('syncQueue');
    const controller = finishRun();
    await vi.waitFor(() => expect(controller.getSaveStatus()).toBe('failed'));
    aborted.mockRestore();
    await clearLocalHistory();
    await controller.retrySave();
    expect(controller.getSaveStatus()).toBe('untracked');
    expect(await listRecords()).toEqual([]);
    expect(await listPendingRunSyncs()).toEqual([]);
  });

  it('서버 연동 환경에서는 로컬 IndexedDB 저장이 실패해도 서버 랭킹 등록(synced)은 완료된다', async () => {
    const api = 'https://api.example';
    const device = '459d7cbc-0b34-4e94-82a5-26fe45038796';
    localStorage.setItem(`vocabulary-td.device:${api}`, JSON.stringify({ deviceId: device, token: `v1.${device}.${'A'.repeat(43)}` }));
    vi.stubEnv('VITE_API_BASE', api);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, counted: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })));

    abortAfterPut('questionHistory');
    const controller = finishRun();
    await vi.waitFor(() => expect(controller.getSaveStatus()).toBe('synced'));
    expect(await listRecords()).toEqual([]);
    expect(await listPendingRunSyncs()).toEqual([]);
  });
});
