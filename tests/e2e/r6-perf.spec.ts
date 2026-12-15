import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Response, TestInfo } from '@playwright/test';
import type Phaser from 'phaser';
import type { RunController } from '../../src/application/RunController';
import type { QualityLevel } from '../../src/application/renderQuality';
import type { BattleScene } from '../../src/game/BattleScene';
import type { BattlePerfController, BattlePerfReport } from '../../src/game/perfProbe';
import type * as Sim from '../../tools/sim/balanceSim';
import type * as Relics from '../../src/domain/relics';
import type * as RunDomain from '../../src/domain/run';
import { expect, test, type Page } from './tower-browser';

test.use({
  trace: { mode: 'off' },
  ...(process.platform === 'darwin' ? { channel: 'chromium', launchOptions: { args: ['--use-angle=metal'] } } : {}),
});

interface WavePerf {
  frames: number;
  elapsedMs: number;
  minWindowFps: number | null;
  maxEnemies: number;
  bosses: string[];
}

interface MinWindow {
  ms: number;
  wave: number;
  fps: number;
  enemies: number;
}

interface Reading {
  frames: number;
  elapsedMs: number;
  tick: number;
  completedWave: number;
  quality: Array<{ ms: number; wave: number; level: QualityLevel }>;
  pauses: Array<{ ms: number; wave: number }>;
  minWindow: MinWindow | null;
  waves: Record<number, WavePerf>;
  renderer: string;
  ended: boolean;
  failure: string | null;
}

declare global {
  interface Window {
    qaPerf: { controller: RunController; scene: BattleScene };
    qaPerfReading: Reading;
    __battlePerf?: BattlePerfController;
  }
}

async function openRun(page: Page, tower = false) {
  // 공유 저장소의 파일 편집이 측정 중인 탭을 새로고침하지 않게 한다.
  await page.routeWebSocket(url => url.hostname === 'localhost' || url.hostname === '127.0.0.1', () => undefined);
  await page.route(/\/\?qaRun=1$/, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('<script type="module" src="/src/main.tsx"></script>', `<script type="module">
      import { loadGradeContent } from '/src/content/index.ts';
      import { localBalanceSession } from '/src/application/balanceSession.ts';
      import { RunController } from '/src/application/RunController.ts';
      import { applyCommand } from '/src/domain/run.ts';
      import { BattleScene } from '/src/game/BattleScene.ts';
      await loadGradeContent(3);
      const { state, ctx } = localBalanceSession('2.0.0', 3, 'Normal', {
        runId: 'r6-perf-normal-1', playerId: 'qa', nickname: '전장 점검', seed: 1,
        rankingEligibility: 'personal', createdAt: new Date().toISOString(),
      });
      if (${tower}) {
        state.phase = 'BUILD';
        state.gold = 500;
        if (!applyCommand(ctx, state, { type: 'build', tower: 'rail', slotId: ctx.map.slots[0].id }).ok)
          throw Error('타워 설치 실패');
      }
      sessionStorage.setItem('vocabulary-td.qaRun', JSON.stringify(state));
      window.qaPerf = {};
      const start = RunController.prototype.start;
      RunController.prototype.start = function () { window.qaPerf.controller = this; start.call(this); };
      const create = BattleScene.prototype.create;
      BattleScene.prototype.create = function () { create.call(this); window.qaPerf.scene = this; };
      await import('/src/main.tsx');
    </script>`);
    await route.fulfill({ response, body });
  });
  await page.goto('/?qaRun=1');
  await expect.poll(() => page.evaluate(() => Boolean(window.qaPerf?.scene && window.qaPerf?.controller)), { timeout: 25_000 }).toBe(true);
}

test.describe('가벼운 화면', () => {
  // 05d1dee3(V8 타이트 크롭 rail-bodies 1x=89)·ef2c7d59(화질 단계 대신 화면 밀도로 시트 선택)·5e0e78ad/e8032bc4(3x 패킹):
  // 1440×900 DPR2에서 가벼운 화면(Q3, 캔버스 1.5x)은 2x(178px), 일반(Q0, 캔버스 2.0x)은 3x(267px)를 쓰고
  // 다시 가벼운 화면으로 내리면 쓰지 않는 .3x 텍스처를 회수한다.
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  test('설정을 저장하고 타워와 캔버스의 해상도를 낮춘다', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '설정', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '환경설정' });
    await dialog.getByRole('tab', { name: '화면·조작' }).click();
    const setting = dialog.getByRole('switch', { name: '가벼운 화면' });
    await expect(setting).not.toBeChecked();
    await setting.click();
    await expect(setting).toBeChecked();
    await openRun(page, true);
    const readField = () => page.evaluate(() => {
      const { controller, scene } = window.qaPerf;
      const canvas = scene.game.canvas;
      const body = scene.children.getByName(`r6:tower:${controller.state.towers[0]!.id}:body`) as Phaser.GameObjects.Image | undefined;
      return {
        level: controller.renderQuality.current,
        // 5352282d: 3x 타워 시트는 투명 여백을 잘라낸 아틀라스이므로 원본 프레임 폭은 realWidth로 확인한다.
        frame: body?.frame.realWidth, sheet: body?.texture.key, size: body?.displayWidth,
        width: canvas.width, cssWidth: canvas.getBoundingClientRect().width,
      };
    });
    await expect.poll(async () => (await readField()).frame).toBe(178);
    const light = await readField();
    expect(light.level).toBe(3);
    expect(light.sheet).toBe('r6.sheet.rail-bodies.2x');
    expect(light.width / light.cssWidth).toBeCloseTo(1.5, 2);
    await page.evaluate(() => window.qaPerf.controller.renderQuality.setLight(false));
    await expect.poll(async () => (await readField()).frame).toBe(267);
    const full = await readField();
    expect(full.sheet).toBe('r6.sheet.rail-bodies.3x');
    expect(full.size).toBeCloseTo(light.size!, 3);
    expect(full.cssWidth).toBeCloseTo(light.cssWidth, 0);
    expect(full.width / full.cssWidth).toBeCloseTo(2, 2);
    // 고해상도에서 낮은 해상도로 전환하면 즉시 2x로 내려가고, 05d1dee3 30초 LRU 유예 만료 시 쓰지 않는 3배 텍스처를 회수한다.
    await page.evaluate(() => window.qaPerf.controller.renderQuality.setLight(true));
    await expect.poll(async () => (await readField()).frame).toBe(178);
    expect((await readField()).sheet).toBe('r6.sheet.rail-bodies.2x');
    await page.evaluate(() => {
      const scene = window.qaPerf.scene as unknown as {
        r6Assets?: { keepTowerSheets(keys: ReadonlySet<string>, nowMs?: number): void };
      };
      scene.r6Assets?.keepTowerSheets(new Set(['r6.sheet.rail-bodies.2x']), performance.now() + 31_000);
    });
    await expect.poll(() => page.evaluate(() => window.qaPerf.scene.textures.getTextureKeys().some(key =>
      key.startsWith('r6.sheet.') && key.endsWith('.3x')))).toBe(false);
  });
});

async function runPerfPass(
  cpuRate: number,
  targetWave: 10 | 20,
  page: Page,
  context: BrowserContext,
  testInfo: TestInfo,
) {
  test.skip(process.env.TOWER_R6_PERF_RUN !== '1', '실시간 통주는 npm run test:r6-perf로 실행합니다.');
  test.setTimeout(targetWave === 20 ? 45 * 60_000 : 25 * 60_000);
  await page.setViewportSize({ width: 844, height: 390 });
  const errors: string[] = [];
  const httpErrors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) {
      httpErrors.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
    if (message.text().startsWith('통주 · ')) console.log(message.text());
  });
  await openRun(page);
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  await page.evaluate(async ({ simUrl, relicsUrl, stopAt }) => {
    const [sim, { relicContext }] = await Promise.all([
      import(simUrl) as Promise<typeof Sim>,
      import(relicsUrl) as Promise<typeof Relics>,
    ]);
    const { controller, scene } = window.qaPerf;
    const { gl } = scene.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    const reading: Reading = {
      frames: 0, elapsedMs: 0, tick: 0, completedWave: 0, quality: [], pauses: [],
      minWindow: null, waves: {},
      renderer: String(gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)), ended: false, failure: null,
    };
    window.qaPerfReading = reading;
    const player = sim.createPlayer({
      mapId: controller.ctx.map.id, difficulty: 'Normal', balance: controller.ctx.balance,
      accuracy: 0.8, readSec: 2, strategy: 'balanced', seed: 1,
      towers: [...controller.state.config.availableTowers],
      policy: { ...sim.STRATEGIES.balanced, pattern: ['rail', 'rail', 'mortar', 'cryo', 'rail', 'mortar', 'rail', 'mortar'] as Sim.Strategy['pattern'] },
    });
    let started = 0;
    let lastTickAt = 0;
    let nextTrade = 0;
    let encounterId = -1;
    let queuedAnswer = -1;
    let answerTick = 0;
    let inPerformancePause = false;
    let winStart = 0;
    let winFrames = 0;
    let winWave = 0;
    let winMaxEnemies = 0;
    let lastFrameAt = 0;
    let lastFrameWave = 0;

    const ensureWave = (waveNo: number): WavePerf => (reading.waves[waveNo] ??= {
      frames: 0, elapsedMs: 0, minWindowFps: null, maxEnemies: 0, bosses: [],
    });

    const offEvents = controller.onEvents(events => {
      const waveNo = controller.state.wave;
      for (const event of events) {
        if (event.type === 'spawn' && event.kind === 'boss') {
          ensureWave(waveNo).bosses.push(event.entityId ?? event.art);
        }
      }
    });

    const countFrame = () => {
      if (!started || reading.ended || reading.failure) return;
      reading.frames++;
      const s = controller.state;
      if (s.pause.length > 0 || s.phase === 'GAME_OVER') {
        winStart = 0;
        winFrames = 0;
        winWave = 0;
        winMaxEnemies = 0;
        lastFrameAt = 0;
        return;
      }
      const now = performance.now();
      const waveNo = s.wave;
      const waveStat = ensureWave(waveNo);
      waveStat.frames++;
      if (lastFrameAt > 0 && lastFrameWave === waveNo) {
        waveStat.elapsedMs += now - lastFrameAt;
      }
      lastFrameAt = now;
      lastFrameWave = waveNo;
      let aliveEnemies = 0;
      for (const e of s.enemies) if (e.alive) aliveEnemies++;
      if (aliveEnemies > waveStat.maxEnemies) waveStat.maxEnemies = aliveEnemies;
      if (winStart === 0 || winWave !== waveNo) {
        winStart = now;
        winFrames = 1;
        winWave = waveNo;
        winMaxEnemies = aliveEnemies;
      } else {
        winFrames++;
        if (aliveEnemies > winMaxEnemies) winMaxEnemies = aliveEnemies;
        const winMs = now - winStart;
        if (winMs >= 1000) {
          const winFps = Number((1000 * winFrames / winMs).toFixed(2));
          if (!reading.minWindow || winFps < reading.minWindow.fps) {
            reading.minWindow = {
              ms: Number((now - started).toFixed(1)),
              wave: waveNo,
              fps: winFps,
              enemies: winMaxEnemies,
            };
          }
          if (waveStat.minWindowFps === null || winFps < waveStat.minWindowFps) {
            waveStat.minWindowFps = winFps;
          }
          winStart = now;
          winFrames = 0;
          winMaxEnemies = 0;
        }
      }
    };
    scene.game.events.on('postrender', countFrame);

    function step(now: number) {
      const s = controller.state;
      if (!started && s.pause.includes('USER')) { requestAnimationFrame(step); return; }
      if (!started) started = lastTickAt = now;
      reading.elapsedMs = now - started;
      const level = controller.renderQuality.current;
      if (reading.quality.at(-1)?.level !== level) {
        reading.quality.push({ ms: reading.elapsedMs, wave: s.wave, level });
        console.log(`통주 · W${s.wave} · 품질 ${level}단계`);
      }
      if (s.completedWave > reading.completedWave) {
        reading.completedWave = s.completedWave;
        console.log(`통주 · W${s.completedWave} 완료 · 성문 ${s.gateHp}`);
      }
      if (s.phase === 'GAME_OVER') {
        reading.ended = true;
      } else if (s.pause.length === 1 && s.pause[0] === 'PERFORMANCE') {
        if (!inPerformancePause) {
          reading.pauses.push({ ms: reading.elapsedMs, wave: s.wave });
          inPerformancePause = true;
          console.log(`통주 · W${s.wave} · 기기 느려짐 정지`);
        }
        // 실패는 그대로 기록하되 최대 세 번까지 재개해 나머지 웨이브도 측정한다.
        const resume = document.querySelector<HTMLButtonElement>('[aria-labelledby="pause-title"] button');
        if (reading.pauses.length > 3) reading.failure = '자동 정지 4회';
        else if (resume) { resume.click(); lastTickAt = now; }
        else if (now - lastTickAt > 40_000) reading.failure = '자동 정지에서 재개할 수 없음';
      } else if (s.pause.length) {
        reading.failure = `W${s.wave} · ${s.pause.join(', ')}`;
      } else if (now - lastTickAt > 40_000) {
        reading.failure = `W${s.wave} · 40초 동안 논리 틱 정지`;
      } else if (s.tick !== reading.tick) {
        inPerformancePause = false;
        lastTickAt = now;
        reading.tick = s.tick;
        const send = (command: Parameters<RunController['dispatch']>[0]) => {
          const result = controller.dispatch(command);
          if (!result.ok) reading.failure = `W${s.wave} · ${command.type} · ${result.error}`;
        };
        const unlock = document.querySelector<HTMLButtonElement>('[aria-labelledby="tower-unlock-title"] button');
        const relic = document.querySelector<HTMLButtonElement>('[aria-labelledby="r6-relic-title"] button:not([role="radio"])');
        const encounter = s.quiz.current;
        const feedback = s.quiz.feedback;
        if (s.completedWave >= stopAt) send({ type: 'quit' });
        else if (unlock) unlock.click();
        else if (relic) relic.click();
        else if (encounter && !encounter.answer && encounter.id !== queuedAnswer) {
          if (encounterId !== encounter.id) { encounterId = encounter.id; answerTick = s.tick + 60; }
          if (s.tick >= answerTick) {
            const question = controller.ctx.questions.get(encounter.questionId)!;
            const correct = (s.stats.correct + s.stats.wrong + 1) % 5 !== 0;
            const choice = correct ? question.correctOptionId : question.options.find(option => option.id !== question.correctOptionId)!.id;
            send({ type: 'answer', encounterId: encounter.id, choice });
            queuedAnswer = encounter.id;
          }
        } else if (feedback && feedback.autoAdvanceTick === null && feedback.nextEnabledTick !== null &&
          s.tick >= feedback.nextEnabledTick) send({ type: 'next', encounterId: feedback.encounterId });
        else if ((s.phase === 'BUILD' || s.phase === 'BATTLE') && s.tick >= nextTrade) {
          const choice = sim.bestOption(sim.greedyOptions({ ...player, ctx: relicContext(controller.ctx, s), s }));
          if (choice && choice.cost <= s.gold) { send(choice.cmd); nextTrade = s.tick + 6; }
          else if (s.phase === 'BUILD') send({ type: 'startBattle' });
          else nextTrade = s.tick + 240;
        }
      }
      if (reading.ended || reading.failure) {
        offEvents();
        scene.game.events.off('postrender', countFrame);
      } else requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }, { simUrl: '/tools/sim/balanceSim.ts', relicsUrl: '/src/domain/relics.ts', stopAt: targetWave });
  await page.getByRole('button', { name: '계속하기' }).click();
  const finished = await page.waitForFunction(() => window.qaPerfReading?.ended || window.qaPerfReading?.failure,
    null, { polling: 1000, timeout: (targetWave === 20 ? 42 : 23) * 60_000 }).then(() => true, () => false);
  const reading = await page.evaluate(() => window.qaPerfReading);
  const fps = Number((1000 * reading.frames / reading.elapsedMs).toFixed(2));
  const minWindowFps = reading.minWindow?.fps ?? null;
  const path = testInfo.outputPath('run.json');
  writeFileSync(path, JSON.stringify({
    cpuRate, targetWave, fps, minWindowFps, ...reading, errors, httpErrors,
  }, null, 2));
  await testInfo.attach('통주 측정', { path, contentType: 'application/json' });
  console.log(`통주 · CPU ${cpuRate}배 · W${reading.completedWave}/${targetWave} · 평균 ${fps}fps · 최저(1초) ${minWindowFps ?? '-'}fps · 자동 정지 ${reading.pauses.length}회`);
  expect(finished, '제한 시간 안에 통주 완료').toBe(true);
  expect(reading.failure).toBeNull();
  expect(reading.completedWave).toBe(targetWave);
  expect(reading.pauses, '자동 정지 횟수').toEqual([]);
  expect(errors, httpErrors.length ? `HTTP 오류: ${httpErrors.join(', ')}` : undefined).toEqual([]);
  if (targetWave === 20) {
    expect(fps, '평균 50fps 이상').toBeGreaterThanOrEqual(50);
    expect(reading.waves[15]?.bosses.length ?? 0, 'W15 보스 등장').toBeGreaterThanOrEqual(1);
    expect(reading.waves[20]?.bosses.length ?? 0, 'W20 보스 등장').toBeGreaterThanOrEqual(1);
  }
}

for (const cpuRate of [6, 1]) {
  test(`CPU ${cpuRate}배 · W1~W10 무정지 통주`, async ({ page, context }, testInfo) => {
    await runPerfPass(cpuRate, 10, page, context, testInfo);
  });
}

for (const cpuRate of [6, 1]) {
  test(`CPU ${cpuRate}배 · W1~W20 무정지 통주`, async ({ page, context }, testInfo) => {
    await runPerfPass(cpuRate, 20, page, context, testInfo);
  });
}

// =============================================================================
// WP-B 성능 벤치마크 (TOWER_R6_PERF_BENCH=1 전용): 밀집 구간 update p50/p95·할당·GC·힙·누수·픽셀 캡처
// =============================================================================

interface HeapProfileNode {
  callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number };
  selfSize: number;
  children?: HeapProfileNode[];
}

function summarizeHeapSampling(head: HeapProfileNode) {
  let totalBytes = 0;
  const byFn = new Map<string, number>();
  const walk = (node: HeapProfileNode) => {
    if (node.selfSize > 0) {
      totalBytes += node.selfSize;
      const fn = node.callFrame.functionName || '(anonymous)';
      const url = node.callFrame.url ? node.callFrame.url.replace(/^https?:\/\/[^/]+/, '') : '';
      const key = `${fn} @ ${url}:${node.callFrame.lineNumber + 1}`;
      byFn.set(key, (byFn.get(key) ?? 0) + node.selfSize);
    }
    if (node.children) for (const c of node.children) walk(c);
  };
  walk(head);
  const topAllocators = [...byFn.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([location, bytes]) => ({ location, bytes, kb: Number((bytes / 1024).toFixed(1)) }));
  return { totalBytes, topAllocators };
}

async function openDenseWaveRun(page: Page, targetWave: number, battleTicksBeforeRender: number) {
  await page.routeWebSocket(url => url.hostname === 'localhost' || url.hostname === '127.0.0.1', () => undefined);
  await page.route(/\/\?qaRun=1&perf=1$/, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('<script type="module" src="/src/main.tsx"></script>', `<script type="module">
      import { loadGradeContent } from '/src/content/index.ts';
      import { localBalanceSession } from '/src/application/balanceSession.ts';
      import { RunController } from '/src/application/RunController.ts';
      import { advanceTick, applyCommand } from '/src/domain/run.ts';
      import { relicContext } from '/src/domain/relics.ts';
      import { BattleScene } from '/src/game/BattleScene.ts';
      import * as sim from '/tools/sim/balanceSim.ts';
      await loadGradeContent(3);
      const { state, ctx } = localBalanceSession('2.0.0', 3, 'Normal', {
        runId: 'r6-perf-bench-w${targetWave}', playerId: 'qa', nickname: '성능 계측', seed: 1,
        rankingEligibility: 'personal', createdAt: '2026-12-14T00:00:00.000Z',
      });
      const player = sim.createPlayer({
        mapId: ctx.map.id, difficulty: 'Normal', balance: ctx.balance,
        accuracy: 0.8, readSec: 2, strategy: 'balanced', seed: 1,
        towers: [...state.config.availableTowers],
        policy: { ...sim.STRATEGIES.balanced, pattern: ['rail', 'mortar', 'cryo', 'prism', 'hangar', 'bastion', 'rail', 'mortar'] },
      });
      let nextTrade = 0;
      let queuedAnswer = -1;
      let encounterId = -1;
      let answerTick = 0;
      const send = (cmd) => {
        const res = applyCommand(ctx, state, cmd);
        if (!res.ok) throw Error('fast-forward 실패: ' + cmd.type + ' ' + res.error);
      };
      for (let step = 0; step < 80_000; step++) {
        if (state.phase === 'GAME_OVER') throw Error('fast-forward 조기 종료');
        if (state.wave === ${targetWave} && state.phase === 'BATTLE') break;
        if (state.relicOffer && state.relicOffer.offers.length > 0) {
          send({ type: 'relicPick', relic: state.relicOffer.offers[0] });
        } else if (state.quiz.current && !state.quiz.current.answer && state.quiz.current.id !== queuedAnswer) {
          const enc = state.quiz.current;
          if (encounterId !== enc.id) { encounterId = enc.id; answerTick = state.tick + 15; }
          if (state.tick >= answerTick) {
            const q = ctx.questions.get(enc.questionId);
            const correct = (state.stats.correct + state.stats.wrong + 1) % 5 !== 0;
            const choice = correct ? q.correctOptionId : q.options.find(o => o.id !== q.correctOptionId).id;
            send({ type: 'answer', encounterId: enc.id, choice });
            queuedAnswer = enc.id;
          }
        } else if (state.quiz.feedback && state.quiz.feedback.autoAdvanceTick === null &&
          state.quiz.feedback.nextEnabledTick !== null && state.tick >= state.quiz.feedback.nextEnabledTick) {
          send({ type: 'next', encounterId: state.quiz.feedback.encounterId });
        } else if ((state.phase === 'BUILD' || state.phase === 'BATTLE') && state.tick >= nextTrade) {
          const choice = sim.bestOption(sim.greedyOptions({ ...player, ctx: relicContext(ctx, state), s: state }));
          if (choice && choice.cost <= state.gold) { send(choice.cmd); nextTrade = state.tick + 6; }
          else if (state.phase === 'BUILD') send({ type: 'startBattle' });
          else nextTrade = state.tick + 180;
        }
        advanceTick(ctx, state);
      }
      for (let i = 0; i < ${battleTicksBeforeRender}; i++) {
        if (state.phase !== 'BATTLE') break;
        advanceTick(ctx, state);
      }
      sessionStorage.setItem('vocabulary-td.qaRun', JSON.stringify(state));
      window.qaPerf = {};
      const start = RunController.prototype.start;
      RunController.prototype.start = function () { window.qaPerf.controller = this; start.call(this); };
      const create = BattleScene.prototype.create;
      BattleScene.prototype.create = function () { create.call(this); window.qaPerf.scene = this; };
      await import('/src/main.tsx');
    </script>`);
    await route.fulfill({ response, body });
  });
  await page.goto('/?qaRun=1&perf=1');
  await expect.poll(() => page.evaluate(() => Boolean(window.qaPerf?.scene && window.qaPerf?.controller)), { timeout: 30_000 }).toBe(true);
}

test.describe('WP-B 성능 계측 및 픽셀 동일성', () => {
  test('밀집 구간 W15·W19 계측 + W1~W10 누수·텍스처 점검', async ({ page, context }) => {
    test.skip(process.env.TOWER_R6_PERF_BENCH !== '1', 'WP-B 벤치마크 전용');
    test.setTimeout(5 * 60_000);
    await page.setViewportSize({ width: 844, height: 390 });

    const outDir = process.env.PERF_BENCH_OUT || 'test-results/wp-b-bench';
    mkdirSync(outDir, { recursive: true });
    const tag = process.env.PERF_BENCH_TAG || 'run';

    const measureDenseWave = async (waveNo: number, preTicks: number, windowMs: number) => {
      const transfers: Array<{ url: string; bytes: number }> = [];
      const onResponse = async (res: Response) => {
        const url = res.url();
        if (!url.includes('/assets/')) return;
        const lenHeader = res.headers()['content-length'];
        let bytes = lenHeader ? Number(lenHeader) : 0;
        if (!bytes) {
          try { bytes = (await res.body()).byteLength; } catch { bytes = 0; }
        }
        transfers.push({ url: url.replace(/^https?:\/\/[^/]+/, ''), bytes });
      };
      page.on('response', onResponse);

      await openDenseWaveRun(page, waveNo, preTicks);
      // 3D 몬스터/타워 시트 비동기 로딩 완료까지 잠시 대기
      await page.waitForTimeout(1800);
      await page.getByRole('button', { name: '계속하기' }).click();
      await page.waitForTimeout(800);

      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      await cdp.send('HeapProfiler.enable');
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });

      const gcEvents: Array<{ name: string; durUs: number }> = [];
      let traceDone!: () => void;
      const tracePromise = new Promise<void>(resolve => { traceDone = resolve; });
      cdp.on('Tracing.dataCollected', evt => {
        for (const raw of evt.value as Array<{ name?: string; dur?: number }>) {
          const name = raw.name ?? '';
          if (name === 'MinorGC' || name === 'MajorGC' || name.includes('GC')) {
            gcEvents.push({ name, durUs: typeof raw.dur === 'number' ? raw.dur : 0 });
          }
        }
      });
      cdp.on('Tracing.tracingComplete', () => traceDone());

      await cdp.send('Tracing.start', { categories: 'v8.gc,devtools.timeline' });
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096 });
      const metricsBefore = (await cdp.send('Performance.getMetrics')).metrics;
      const heapBefore = metricsBefore.find(m => m.name === 'JSHeapUsedSize')?.value ?? 0;

      await page.evaluate(({ simUrl, relicsUrl }) => {
        window.__battlePerf?.start();
        const { controller } = window.qaPerf;
        // 계측 구간 동안 자동 정답 + 타워 강화를 수행해 전투 UI 커밋도 함께 재현
        let queued = -1;
        let stopBot = false;
        (window as unknown as { __stopBenchBot?: () => void }).__stopBenchBot = () => { stopBot = true; };
        void Promise.all([
          import(simUrl) as Promise<typeof Sim>,
          import(relicsUrl) as Promise<typeof Relics>,
        ]).then(([sim, { relicContext }]) => {
          const player = sim.createPlayer({
            mapId: controller.ctx.map.id, difficulty: 'Normal', balance: controller.ctx.balance,
            accuracy: 0.8, readSec: 2, strategy: 'balanced', seed: 1,
            towers: [...controller.state.config.availableTowers],
            policy: { ...sim.STRATEGIES.balanced, pattern: ['rail', 'mortar', 'cryo', 'prism', 'hangar', 'bastion', 'rail', 'mortar'] as Sim.Strategy['pattern'] },
          });
          let lastAnsTick = controller.state.tick;
          let nextTrade = controller.state.tick + 30;
          const step = () => {
            if (stopBot) return;
            const s = controller.state;
            if (s.phase === 'BATTLE' && s.pause.length === 0) {
              const enc = s.quiz.current;
              const fb = s.quiz.feedback;
              if (enc && !enc.answer && enc.id !== queued && s.tick >= lastAnsTick + 45) {
                const q = controller.ctx.questions.get(enc.questionId)!;
                controller.dispatch({ type: 'answer', encounterId: enc.id, choice: q.correctOptionId });
                queued = enc.id;
                lastAnsTick = s.tick;
              } else if (fb && fb.autoAdvanceTick === null && fb.nextEnabledTick !== null && s.tick >= fb.nextEnabledTick) {
                controller.dispatch({ type: 'next', encounterId: fb.encounterId });
              } else if (s.tick >= nextTrade) {
                const choice = sim.bestOption(sim.greedyOptions({ ...player, ctx: relicContext(controller.ctx, s), s }));
                if (choice && choice.cost <= s.gold) controller.dispatch(choice.cmd);
                nextTrade = s.tick + 60;
              }
            }
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });
      }, { simUrl: '/tools/sim/balanceSim.ts', relicsUrl: '/src/domain/relics.ts' });

      let maxAliveEnemies = 0;
      let maxTowers = 0;
      const sampleEnd = Date.now() + windowMs;
      while (Date.now() < sampleEnd) {
        await page.waitForTimeout(500);
        const snap = await page.evaluate(() => {
          const s = window.qaPerf.controller.state;
          let alive = 0;
          for (const e of s.enemies) if (e.alive) alive++;
          return { alive, towers: s.towers.length, quality: window.qaPerf.controller.renderQuality.current, phase: s.phase };
        });
        if (snap.alive > maxAliveEnemies) maxAliveEnemies = snap.alive;
        if (snap.towers > maxTowers) maxTowers = snap.towers;
        if (snap.phase !== 'BATTLE') break;
      }

      await page.evaluate(() => {
        (window as unknown as { __stopBenchBot?: () => void }).__stopBenchBot?.();
        window.__battlePerf?.stop();
      });

      const metricsAfter = (await cdp.send('Performance.getMetrics')).metrics;
      const heapAfter = metricsAfter.find(m => m.name === 'JSHeapUsedSize')?.value ?? 0;
      const heapSampling = await cdp.send('HeapProfiler.stopSampling');
      await cdp.send('Tracing.end');
      await tracePromise;
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await cdp.detach();
      page.off('response', onResponse);

      const report = await page.evaluate(() => {
        const perf = window.__battlePerf!.report() as BattlePerfReport;
        const { scene, controller } = window.qaPerf;
        const texKeys = scene.textures.getTextureKeys();
        return {
          perf,
          quality: controller.renderQuality.current,
          wave: controller.state.wave,
          tick: controller.state.tick,
          sceneChildren: scene.children.length,
          tweens: scene.tweens.tweens.length,
          texturesTotal: texKeys.length,
          texturesM3d: texKeys.filter(k => k.startsWith('r6.m3d.')).length,
          texturesSheet: texKeys.filter(k => k.startsWith('r6.sheet.')).length,
        };
      });

      const alloc = summarizeHeapSampling(heapSampling.profile.head as HeapProfileNode);
      const minorGc = gcEvents.filter(e => e.name === 'MinorGC');
      const majorGc = gcEvents.filter(e => e.name === 'MajorGC');
      const totalGcMs = Number((gcEvents.reduce((s, e) => s + e.durUs, 0) / 1000).toFixed(2));
      const m3dTransfers = transfers.filter(t => t.url.includes('/monsters3d/'));
      const m3dDensities = {
        at2: m3dTransfers.filter(t => t.url.includes('@2.')).length,
        at3: m3dTransfers.filter(t => t.url.includes('@3.')).length,
        at4: m3dTransfers.filter(t => t.url.includes('@4.')).length,
      };

      return {
        waveNo,
        maxAliveEnemies,
        maxTowers,
        ...report,
        allocTotalBytes: alloc.totalBytes,
        allocBytesPerFrame: report.perf.frames > 0 ? Math.round(alloc.totalBytes / report.perf.frames) : 0,
        topAllocators: alloc.topAllocators,
        gc: {
          minorCount: minorGc.length,
          majorCount: majorGc.length,
          allEventsCount: gcEvents.length,
          totalGcMs,
        },
        heapBeforeMB: Number((heapBefore / (1024 * 1024)).toFixed(2)),
        heapAfterMB: Number((heapAfter / (1024 * 1024)).toFixed(2)),
        heapDeltaMB: Number(((heapAfter - heapBefore) / (1024 * 1024)).toFixed(2)),
        downloads: {
          totalRequests: transfers.length,
          totalBytes: transfers.reduce((s, t) => s + t.bytes, 0),
          m3dRequests: m3dTransfers.length,
          m3dBytes: m3dTransfers.reduce((s, t) => s + t.bytes, 0),
          m3dDensities,
        },
      };
    };

    const w15 = await measureDenseWave(15, 220, 10_000);
    const w19 = await measureDenseWave(19, 260, 10_000);

    // W1 -> W10 웨이브 전환 누수·텍스처 회수 점검
    await openDenseWaveRun(page, 1, 0);
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: '계속하기' }).click();
    const leakCdp = await context.newCDPSession(page);
    await leakCdp.send('Performance.enable');
    await leakCdp.send('HeapProfiler.enable');

    const waveTrend: Array<{
      wave: number;
      children: number;
      tweens: number;
      texTotal: number;
      texM3d: number;
      texSheet: number;
      jsHeapMB: number;
    }> = [];

    for (let targetW = 1; targetW <= 10; targetW++) {
      await page.evaluate(async ({ targetW, simUrl, relicsUrl, runUrl }) => {
        const [sim, { relicContext }, run] = await Promise.all([
          import(simUrl) as Promise<typeof Sim>,
          import(relicsUrl) as Promise<typeof Relics>,
          import(runUrl) as Promise<typeof RunDomain>,
        ]);
        const { controller } = window.qaPerf;
        const s = controller.state;
        const ctx = controller.ctx;
        const player = sim.createPlayer({
          mapId: ctx.map.id, difficulty: 'Normal', balance: ctx.balance,
          accuracy: 0.9, readSec: 2, strategy: 'balanced', seed: 1,
          towers: [...s.config.availableTowers],
          policy: { ...sim.STRATEGIES.balanced, pattern: ['rail', 'mortar', 'cryo', 'prism', 'hangar', 'bastion', 'rail', 'mortar'] as Sim.Strategy['pattern'] },
        });
        let queued = -1;
        let nextTrade = s.tick;
        for (let step = 0; step < 12_000; step++) {
          if (s.completedWave >= targetW && s.phase === 'PREP_QUIZ') break;
          if (s.phase === 'GAME_OVER') break;
          if (s.relicOffer && s.relicOffer.offers.length > 0) {
            controller.dispatch({ type: 'relicPick', relic: s.relicOffer.offers[0]! });
          } else if (s.quiz.current && !s.quiz.current.answer && s.quiz.current.id !== queued) {
            const enc = s.quiz.current;
            const q = ctx.questions.get(enc.questionId)!;
            controller.dispatch({ type: 'answer', encounterId: enc.id, choice: q.correctOptionId });
            queued = enc.id;
          } else if (s.quiz.feedback && s.quiz.feedback.autoAdvanceTick === null &&
            s.quiz.feedback.nextEnabledTick !== null && s.tick >= s.quiz.feedback.nextEnabledTick) {
            controller.dispatch({ type: 'next', encounterId: s.quiz.feedback.encounterId });
          } else if ((s.phase === 'BUILD' || s.phase === 'BATTLE') && s.tick >= nextTrade) {
            const choice = sim.bestOption(sim.greedyOptions({ ...player, ctx: relicContext(ctx, s), s }));
            if (choice && choice.cost <= s.gold) { controller.dispatch(choice.cmd); nextTrade = s.tick + 6; }
            else if (s.phase === 'BUILD') controller.dispatch({ type: 'startBattle' });
            else nextTrade = s.tick + 120;
          }
          const events = run.advanceTick(ctx, s);
          if (events.length > 0) {
            // BattleScene과 EffectLayer의 이벤트 핸들러가 실제처럼 정리·축출하도록 전달
            for (const fn of (controller as unknown as { eventListeners?: Set<(ev: unknown[]) => void> }).eventListeners ?? []) {
              fn(events);
            }
          }
          if (step % 180 === 0) await new Promise(r => requestAnimationFrame(r));
        }
        // 프레임 몇 회 돌려 정리 루프(sync/updateModels) 반영
        for (let f = 0; f < 6; f++) await new Promise(r => requestAnimationFrame(r));
      }, { targetW, simUrl: '/tools/sim/balanceSim.ts', relicsUrl: '/src/domain/relics.ts', runUrl: '/src/domain/run.ts' });

      await page.waitForTimeout(250);
      await leakCdp.send('HeapProfiler.collectGarbage');
      const m = (await leakCdp.send('Performance.getMetrics')).metrics;
      const jsHeapMB = Number(((m.find(x => x.name === 'JSHeapUsedSize')?.value ?? 0) / (1024 * 1024)).toFixed(2));
      const snap = await page.evaluate(() => {
        const { scene, controller } = window.qaPerf;
        const keys = scene.textures.getTextureKeys();
        return {
          wave: controller.state.completedWave,
          children: scene.children.length,
          tweens: scene.tweens.tweens.length,
          texTotal: keys.length,
          texM3d: keys.filter(k => k.startsWith('r6.m3d.')).length,
          texSheet: keys.filter(k => k.startsWith('r6.sheet.')).length,
        };
      });
      waveTrend.push({ ...snap, jsHeapMB });
    }
    await leakCdp.detach();

    const result = { tag, timestamp: new Date().toISOString(), w15, w19, waveTrend };
    const outPath = join(outDir, `${tag}.json`);
    writeFileSync(outPath, JSON.stringify(result, null, 2));
    console.log(`WP-B BENCH SAVED: ${outPath}`);
    console.log(`W15: frames=${w15.perf.frames} p50=${w15.perf.p50Ms}ms p95=${w15.perf.p95Ms}ms mean=${w15.perf.meanMs}ms alloc=${w15.allocBytesPerFrame}B/f GC=${w15.gc.minorCount}/${w15.gc.majorCount} (${w15.gc.totalGcMs}ms) reactCommits=${w15.perf.react.totalCommits}`);
    console.log(`W19: frames=${w19.perf.frames} p50=${w19.perf.p50Ms}ms p95=${w19.perf.p95Ms}ms mean=${w19.perf.meanMs}ms alloc=${w19.allocBytesPerFrame}B/f GC=${w19.gc.minorCount}/${w19.gc.majorCount} (${w19.gc.totalGcMs}ms) reactCommits=${w19.perf.react.totalCommits}`);
  });

  test('화면 동일성 고정 시드 캡처 (전장·홈·설명서)', async ({ page }) => {
    test.skip(process.env.TOWER_R6_PERF_CAPTURE !== '1', '화면 동일성 캡처 전용');
    test.setTimeout(120_000);
    const captureDir = process.env.PERF_CAPTURE_DIR || 'test-results/wp-b-capture';
    mkdirSync(captureDir, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // 고정 시각 주입 (오늘의 낱말 초상화 등 시간 의존 요소 고정)
    await page.addInitScript(() => {
      const fixed = new Date('2026-12-14T10:00:00+09:00').valueOf();
      const RealDate = Date;
      class FixedDate extends RealDate {
        constructor(...args: unknown[]) {
          if (args.length === 0) super(fixed);
          else super(...(args as [string | number | Date]));
        }
        static override now() { return fixed; }
      }
      globalThis.Date = FixedDate as DateConstructor;
      localStorage.setItem('vocabulary-td.settings', JSON.stringify({
        motionMode: 'minimal',
        reducedMotion: true,
        motionCustomized: true,
        lightTheme: true,
        lightGraphics: false,
      }));
    });

    // 1. 홈 화면
    await page.goto('/');
    await expect(page.getByRole('button', { name: '새로 시작' })).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: join(captureDir, 'home.png') });

    // 2. 설명서 화면
    await page.getByRole('button', { name: '설명서' }).click();
    await expect(page.getByRole('heading', { name: /설명서|게임 방법/ })).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: join(captureDir, 'guide.png') });

    // 3. 전장 고정 시드·고정 시점 (W15 전투 중 고정 틱 일시정지 해제 전 2프레임 렌더 상태)
    await openDenseWaveRun(page, 15, 220);
    await page.waitForTimeout(2200);
    // 일시정지 모달을 닫고 정확히 정지된 고정 시점 전장을 찍기 위해 controller를 USER가 아닌 정지 상태로 두고 캔버스+HUD를 캡처
    await page.evaluate(async () => {
      const { controller } = window.qaPerf;
      controller.stop();
      controller.resume();
      for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r));
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(captureDir, 'battle.png') });
  });
});
