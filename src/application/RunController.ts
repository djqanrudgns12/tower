import type { GameContext } from '../domain/context';
import type { DomainEvent } from '../domain/events';
import { isRankableRun } from '../contracts/lobby';
import { NumericLimitError } from '../domain/num';
import { advanceTick, applyCommand, type Command, type CommandResult } from '../domain/run';
import type { PauseReason, RunState } from '../domain/types';
import { addRecord, getPendingRunSync, type RunRecord } from '../persistence/db';
import {
  cancelRunStartRetry,
  flushPendingRunSyncs,
  getRejectionMessage,
  queueAndFlushCompletedRun,
  sendAbandonedRunKeepalive,
  stashAbandonedRunSync,
} from '../persistence/lobbyClient';
import { recordFinishedRun, type ReviewDelta } from '../persistence/reviewNote';
import { buildRunRecord } from './runRecord';
import { RenderQuality } from './renderQuality';
import { selectView, viewKey, type ControllerView, type Notice } from './view';

export const TICK_MS = 1000 / 30;
const MAX_TICKS_PER_FRAME = 5;
const PERFORMANCE_PAUSE_MS = 250;
/** 학생이 ‘계속’으로 풀 수 있는 정지 이유. 숫자 한계는 이 판에서 풀 수 없다(PRD §12.7). */
export const USER_CLEARABLE: PauseReason[] = ['USER', 'HIDDEN', 'PERFORMANCE', 'CONTEXT_LOST'];

export interface RunControllerOptions {
  /** 끝난 판·유효 중단 판을 개인 기록·오답 노트·서버 랭킹 큐에 남길지. 연습·맵 미리보기 판은 false. */
  recordOnFinish: boolean;
}

export type RunSaveStatus = 'untracked' | 'saving' | 'synced' | 'saved' | 'pending' | 'rejected' | 'failed';

/**
 * 도메인 상태의 유일한 작성자(PRD §14). 고정 30Hz 틱, 명령 순번, 종료 기록, 화면·렌더러 알림을 맡는다.
 * 판은 메모리에만 있다(이어하기 없음). 창을 닫으면 사라지고, 끝난 판(끝내기·패배)만 기록에 남는다.
 * 화면(React)과 렌더러(Phaser)는 이 객체를 읽기만 하고 명령은 dispatch로만 보낸다.
 */
export class RunController {
  readonly ctx: GameContext;
  private s: RunState;
  private acc = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  private key = '';
  private view: ControllerView;
  private listeners = new Set<() => void>();
  private eventListeners = new Set<(events: DomainEvent[]) => void>();
  /** 끝난 판이 오답 노트에 담고 졸업시킨 낱말 수. 결과 화면이 읽는다. 끝나기 전·연습 판은 null. */
  private reviewDelta: ReviewDelta | null = null;
  private completedRecord: { record: RunRecord; localSaved: boolean } | null = null;
  private saveStatus: RunSaveStatus = 'untracked';
  private saveRejectMessage: string | null = null;
  private abandonedRecorded = false;
  private noticeSeq = 1;
  private hitches: number[] = [];
  readonly renderQuality = new RenderQuality();
  private readonly adaptiveRender: boolean;
  /** 다음 논리 틱 시작에 반영할 답안·거래(PRD §3.4(2)). */
  private queue: Command[] = [];
  /** 대기 명령을 미리 적용해 본 사본. 화면이 거부 이유를 바로 받도록 하되 실제 상태는 틱 경계에서만 바꾼다. */
  private trial: RunState | null = null;
  private renderLost = false;
  private readonly recordOnFinish: boolean;
  notices: Notice[] = [];

  constructor(ctx: GameContext, state: RunState, opts: RunControllerOptions) {
    this.ctx = ctx;
    this.s = state;
    this.adaptiveRender = ctx.balance.balanceVersion === '2.0.0';
    this.recordOnFinish = opts.recordOnFinish;
    this.view = { ...selectView(ctx, state), notices: [], renderLost: false, reviewDelta: null };
    this.key = viewKey(state);
  }

  get state(): Readonly<RunState> { return this.s; }
  /** 렌더 보간용 0..1. */
  get alpha(): number { return Math.min(1, this.acc / TICK_MS); }

  // React useSyncExternalStore 연결.
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getView = () => this.view;
  getSaveStatus = () => this.saveStatus;
  getSaveRejectMessage = () => this.saveRejectMessage;
  retrySave = async () => {
    if (this.saveStatus === 'failed') {
      await this.persistCompletedRecord();
      return;
    }
    if (this.saveStatus === 'pending') {
      this.setSaveStatus('saving');
      await flushPendingRunSyncs({ force: true, priorityRunId: this.s.config.runId });
      const msg = getRejectionMessage(this.s.config.runId);
      if (msg) {
        this.saveRejectMessage = msg;
        this.setSaveStatus('rejected');
      } else {
        const still = await getPendingRunSync(this.s.config.runId).catch(() => undefined);
        this.setSaveStatus(still ? 'pending' : 'synced');
      }
    }
  };
  onEvents(listener: (events: DomainEvent[]) => void) { this.eventListeners.add(listener); return () => { this.eventListeners.delete(listener); }; }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.acc = 0;
    this.renderQuality.resetSample();
    this.raf = requestAnimationFrame(this.frame);
    document.addEventListener('visibilitychange', this.onVisibility);
    if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onPageHide);
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPageHide);
  }

  /** 화면을 떠날 때. 유효한 중단 플레이(1문항+ 양수 점수 또는 1웨이브+)는 서버·로컬에 반영하고 0점 판은 폐기한다. */
  dispose() {
    this.stop();
    if (this.s.phase !== 'GAME_OVER') {
      if (this.recordOnFinish && !this.abandonedRecorded) {
        const rec = { ...buildRunRecord(this.s), endReason: this.s.endReason ?? 'ABANDON' };
        if (isRankableRun(rec)) {
          this.abandonedRecorded = true;
          const playerId = this.s.config.playerId;
          stashAbandonedRunSync(rec, playerId);
          void addRecord(rec).then(() => queueAndFlushCompletedRun(rec, playerId)).catch(() => undefined);
        } else {
          cancelRunStartRetry(this.s.config.runId);
        }
      } else {
        cancelRunStartRetry(this.s.config.runId);
      }
    }
    this.listeners.clear();
    this.eventListeners.clear();
  }

  /**
   * 같은 논리 틱 사이에 들어온 답안·거래는 모았다가 다음 틱 시작에 순번대로 반영한다. 정지는 바로 채택하고,
   * 그 틱에 모인 명령은 재개 뒤 자동 실행하지 않고 취소한다(PRD §3.4(1), §20.3). 루프가 돌지 않을 때는 바로 반영한다.
   */
  dispatch(cmd: Command): CommandResult {
    if (cmd.type === 'pause') this.cancelQueued();
    if (!this.running || cmd.type === 'pause' || cmd.type === 'resume' || cmd.type === 'quit') return this.apply(cmd);
    this.trial ??= structuredClone(this.s);
    let result: CommandResult;
    try {
      result = applyCommand(this.ctx, this.trial, cmd);
    } catch (error) {
      if (!(error instanceof NumericLimitError)) throw error;
      this.halt('NUMERIC_LIMIT');
      return { ok: false, error: 'NUMERIC_LIMIT' };
    }
    if (result.ok) this.queue.push(cmd);
    return result;
  }

  pause(reason: PauseReason) { this.dispatch({ type: 'pause', reason }); }

  /** ‘계속’ 버튼: 학생이 풀 수 있는 이유만 지운다. 화면이 아직 돌아오지 않았으면 CONTEXT_LOST는 남긴다. */
  resume() {
    for (const reason of USER_CLEARABLE) {
      if (reason === 'CONTEXT_LOST' && this.renderLost) continue;
      if (this.s.pause.includes(reason)) applyCommand(this.ctx, this.s, { type: 'resume', reason });
    }
    this.acc = 0;
    this.last = performance.now();
    this.renderQuality.resetSample();
    this.publish([]);
  }

  /**
   * WebGL 문맥 손실(PRD §12.7 CONTEXT_LOST). 보이지 않는 전장에서 전투가 흐르지 않게 정지한다.
   * 렌더러가 자원을 되살리면 정지는 그대로 두고 학생이 ‘계속’을 누른다(§14 수동 재개).
   */
  rendererLost() {
    this.renderLost = true;
    this.pause('CONTEXT_LOST');
    this.refresh();
  }

  rendererRestored() {
    this.renderLost = false;
    this.refresh();
  }

  private apply(cmd: Command): CommandResult {
    let result: CommandResult;
    try {
      result = applyCommand(this.ctx, this.s, cmd);
    } catch (error) {
      // 명령은 원자적으로 반영되므로 던졌다면 상태는 그대로다. 학생 패배가 아니라 복구 정지로 바꾼다(PRD §8.6).
      if (!(error instanceof NumericLimitError)) throw error;
      this.halt('NUMERIC_LIMIT');
      return { ok: false, error: 'NUMERIC_LIMIT' };
    }
    if (!result.ok) return result;
    if (cmd.type === 'pause' || cmd.type === 'resume') {
      this.acc = 0;
      this.renderQuality.resetSample();
    }
    this.publish(result.events);
    if (result.events.some(e => e.type === 'gameOver')) this.finish();
    return result;
  }

  private cancelQueued() {
    this.queue = [];
    this.trial = null;
  }

  private applyQueued() {
    const queue = this.queue;
    this.cancelQueued();
    for (const cmd of queue) this.apply(cmd);
  }

  /** 원인이 풀려야 하는 정지(수치 한계). 같은 틱의 명령을 취소한다. */
  private halt(reason: PauseReason) {
    this.cancelQueued();
    applyCommand(this.ctx, this.s, { type: 'pause', reason });
    this.publish([]);
  }

  private frame = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = now - this.last;
    this.last = now;
    if (this.s.pause.length > 0 || this.s.phase === 'GAME_OVER') { this.acc = 0; return; }
    const adaptive = this.adaptiveRender;
    if (adaptive && this.renderQuality.sample(dt)) { this.pause('PERFORMANCE'); return; }
    // 긴 끊김의 벽시계 시간은 따라잡지 않는다. R6는 이 구간도 품질 측정에 포함한다.
    if (dt > PERFORMANCE_PAUSE_MS) {
      this.acc = 0;
      if (!adaptive) {
        this.hitches = this.hitches.filter(t => now - t < 5000);
        this.hitches.push(now);
        if (this.hitches.length >= 3) { this.hitches = []; this.pause('PERFORMANCE'); }
      }
      return;
    }
    this.acc += dt;
    let n = 0;
    while (this.acc >= TICK_MS && n < MAX_TICKS_PER_FRAME) {
      this.acc -= TICK_MS;
      n++;
      if (!this.step()) return;
    }
    // R6는 품질 조절로 따라잡을 동안 프레임당 틱 상한을 유지하고 밀린 틱을 보관한다.
    if (!adaptive && this.acc > PERFORMANCE_PAUSE_MS) { this.acc = 0; this.pause('PERFORMANCE'); }
  };

  private step(): boolean {
    this.applyQueued();
    if (this.s.pause.length > 0 || this.s.phase === 'GAME_OVER') return false;
    let events: DomainEvent[];
    try {
      events = advanceTick(this.ctx, this.s);
    } catch (error) {
      if (error instanceof NumericLimitError) {
        this.halt('NUMERIC_LIMIT');
        return false;
      }
      throw error;
    }
    // R6는 질문·남은 적 등 표시값이 바뀐 틱에만 React를 깨운다.
    this.publish(events, !this.adaptiveRender && events.length === 0);
    if (events.some(e => e.type === 'gameOver')) { this.finish(); return false; }
    return true;
  }

  private publish(events: DomainEvent[], forceSnapshot = events.length === 0) {
    for (const e of events) {
      if (e.type === 'waveComplete') this.notify(e.milestoneGold > 0 ? `${e.wave}웨이브 생존 +${e.milestoneGold}골드` : `${e.wave}웨이브를 지켰어요. 성문이 다시 튼튼해졌어요.`, e.milestoneGold > 0 ? 'reward' : 'info');
      if (e.type === 'burning') this.notify(`연속 정답 보너스: 타워가 더 빨리 공격해요 · ${this.ctx.balance.burning.durationMs / 1000}초`, 'reward');
      if (e.type === 'phase' && e.phase === 'BATTLE' && this.s.wave % this.ctx.balance.waves.bossEveryWaves === 0) this.notify(`${this.s.wave}웨이브 보스: 강한 적이 와요`, 'warn');
    }
    if (events.length) for (const l of this.eventListeners) l(events);
    const key = viewKey(this.s);
    if (key !== this.key || forceSnapshot) {
      this.key = key;
      this.refresh();
    }
  }

  private refresh() {
    this.view = { ...selectView(this.ctx, this.s), notices: this.notices, renderLost: this.renderLost, reviewDelta: this.reviewDelta };
    for (const l of this.listeners) l();
  }

  private notify(text: string, tone: Notice['tone']) {
    const notice = { id: this.noticeSeq++, text, tone };
    this.notices = [...this.notices.slice(-1), notice];
    this.view = { ...this.view, notices: this.notices };
    queueMicrotask(() => { for (const l of this.listeners) l(); });
    // 알림은 입력을 막지 않고 짧게 보인다(PRD §4.6: 1.2초).
    setTimeout(() => {
      this.notices = this.notices.filter(n => n.id !== notice.id);
      this.view = { ...this.view, notices: this.notices };
      for (const l of this.listeners) l();
    }, tone === 'info' ? 1800 : 1200);
  }

  /** 끝난 판(끝내기·패배): 0점·개발 판은 폐기하고, 유효 판만 오답 노트 → 개인 기록 → 서버 랭킹 큐 순서로 남긴다. */
  private finish() {
    this.stop();
    if (!this.recordOnFinish) {
      cancelRunStartRetry(this.s.config.runId);
      return;
    }
    const s = this.s;
    this.reviewDelta = recordFinishedRun(s.quiz.history, s.config.bankId, this.ctx.questions);
    const record = buildRunRecord(s);
    if (!isRankableRun(record)) {
      cancelRunStartRetry(s.config.runId);
      this.saveStatus = 'untracked';
      this.publish([]);
      return;
    }
    cancelRunStartRetry(s.config.runId);
    this.completedRecord = { record, localSaved: false };
    this.publish([]);
    void this.persistCompletedRecord();
  }

  private setSaveStatus(status: RunSaveStatus) {
    if (this.saveStatus === status) return;
    this.saveStatus = status;
    for (const listener of this.listeners) listener();
  }

  private async persistCompletedRecord() {
    const completed = this.completedRecord;
    if (!completed) return;
    this.setSaveStatus('saving');
    try {
      if (!completed.localSaved) {
        await addRecord(completed.record);
        completed.localSaved = true;
      }
      this.setSaveStatus('saved');
      const outcome = await queueAndFlushCompletedRun(completed.record, this.s.config.playerId);
      if (outcome === 'synced') this.setSaveStatus('synced');
      else if (outcome === 'pending') this.setSaveStatus('pending');
      else if (outcome === 'rejected') {
        this.saveRejectMessage = getRejectionMessage(completed.record.runId);
        this.setSaveStatus('rejected');
      } else if (outcome === 'deleted') this.setSaveStatus('untracked');
      this.completedRecord = null;
    } catch {
      this.setSaveStatus('failed');
    }
  }

  private onPageHide = () => {
    if (this.s.phase === 'GAME_OVER' || !this.recordOnFinish || this.abandonedRecorded) return;
    const rec = { ...buildRunRecord(this.s), endReason: this.s.endReason ?? 'ABANDON' };
    if (!isRankableRun(rec)) return;
    this.abandonedRecorded = true;
    stashAbandonedRunSync(rec, this.s.config.playerId);
    sendAbandonedRunKeepalive(rec);
  };

  private onVisibility = () => {
    if (document.visibilityState === 'hidden' && this.s.phase !== 'GAME_OVER') {
      this.pause('HIDDEN');
    } else {
      this.last = performance.now();
      this.acc = 0;
    }
  };
}
