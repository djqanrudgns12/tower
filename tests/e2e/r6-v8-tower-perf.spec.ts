import { mkdirSync, writeFileSync } from 'node:fs';
import type Phaser from 'phaser';
import type * as Controllers from '../../src/application/RunController';
import type * as Sessions from '../../src/application/balanceSession';
import type * as QaGold from '../../src/application/qaGold';
import type * as Content from '../../src/content';
import type * as Run from '../../src/domain/run';
import type { RunState } from '../../src/domain/types';
import type * as Battlefield from '../../src/game/battlefieldGame';
import type * as Bridges from '../../src/game/bridge';
import { expect, test } from './tower-browser';

test.use({
  viewport: { width: 1366, height: 768 },
  deviceScaleFactor: 1,
  trace: { mode: 'off' },
  ...(process.platform === 'darwin' ? { channel: 'chromium', launchOptions: { args: ['--use-angle=metal'] } } : {}),
});

const TOWER_IDS = ['rail', 'mortar', 'cryo', 'prism', 'hangar', 'bastion'] as const;
const OUT_DIR = 'test-results/r6-v8-perf';

declare global {
  interface Window {
    qaV8Perf?: {
      game: Phaser.Game;
      controller: Controllers.RunController;
      state: RunState;
    };
  }
}

test('R6 V8 타워·다층 VFX 밀집 전투 성능 및 VRAM 게이트(1366x768 · CPU 6배 · 타워 20기)', async ({ page, context }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.route('**/r6-v8-perf-fixture', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html lang="ko"><title>R6 V8 타워 성능 계측</title><div id="field" style="width:1366px;height:768px"></div></html>',
  }));
  await page.goto('/r6-v8-perf-fixture');

  await page.evaluate(async ({ urls, towerIds }) => {
    const [content, sessions, run, qaGold, controllers, bridges, field] = await Promise.all([
      import(urls.content) as Promise<typeof Content>,
      import(urls.sessions) as Promise<typeof Sessions>,
      import(urls.run) as Promise<typeof Run>,
      import(urls.qaGold) as Promise<typeof QaGold>,
      import(urls.controller) as Promise<typeof Controllers>,
      import(urls.bridge) as Promise<typeof Bridges>,
      import(urls.field) as Promise<typeof Battlefield>,
    ]);
    await content.loadGradeContent(3);
    const session = sessions.localBalanceSession('2.0.0', 3, 'Normal', {
      runId: 'qa-r6-v8-perf',
      playerId: 'qa',
      nickname: 'V8 성능 계측',
      seed: 1,
      rankingEligibility: 'personal',
      createdAt: '2026-12-10T00:00:00.000Z',
    });
    if (session.version !== '2.0.0') throw Error('R6 전장을 열지 못했습니다.');
    const { ctx, state } = session;
    state.wave = 15;
    state.completedWave = 14;
    state.phase = 'BUILD';
    state.owned = [...towerIds];
    qaGold.grantR6QaGold(state, 500_000);

    for (let i = 0; i < ctx.map.slots.length; i++) {
      const tower = towerIds[i % towerIds.length]!;
      const res = run.applyCommand(ctx, state, { type: 'build', tower, slotId: ctx.map.slots[i]!.id });
      if (!res.ok) throw Error(`타워 설치 실패: ${i}`);
      // Lv18과 Lv20을 번갈아 배치해 최고 진화 부위와 공격 연출을 동시에 검증한다.
      state.towers.at(-1)!.level = i % 2 === 0 ? 20 : 18;
    }
    if (!run.applyCommand(ctx, state, { type: 'startBattle' }).ok) throw Error('전투 시작 실패');
    const battle = state.battle!;
    battle.intervalTicks = 1;
    while (battle.spawnIndex < battle.spawnList.length) run.advanceTick(ctx, state);

    for (const [i, enemy] of state.enemies.entries()) {
      enemy.progress = 800 + Math.floor((i * (ctx.path.length * 0.55)) / Math.max(1, state.enemies.length));
      enemy.maxHp = enemy.hp = 20_000_000;
      enemy.alive = true;
    }

    const controller = new controllers.RunController(ctx, state as RunState, { recordOnFinish: false });
    const bridge = new bridges.FieldBridgeHandle(controller);
    await new Promise<void>(resolve => field.startBattlefield(document.getElementById('field')!, bridge, new AbortController().signal, game => {
      window.qaV8Perf = { game, controller, state: state as RunState };
      resolve();
    }));
  }, {
    towerIds: [...TOWER_IDS],
    urls: {
      content: '/src/content/index.ts',
      sessions: '/src/application/balanceSession.ts',
      run: '/src/domain/run.ts',
      qaGold: '/src/application/qaGold.ts',
      controller: '/src/application/RunController.ts',
      bridge: '/src/game/bridge.ts',
      field: '/src/game/battlefieldGame.ts',
    },
  });

  await expect.poll(() => page.evaluate(() => {
    const qp = window.qaV8Perf;
    if (!qp) return 0;
    const scene = qp.game.scene.getScene('battle');
    return qp.state.towers.filter(t => scene?.children.getByName(`r6:tower:${t.id}:head`)).length;
  }), { timeout: 30_000 }).toBe(20);

  await expect.poll(() => page.evaluate(() => {
    const qp = window.qaV8Perf;
    return qp ? qp.game.textures.exists('r6.vfx.atlas') && qp.game.textures.getTextureKeys().some(k => k.startsWith('r6.sheet.hangar-flight')) : false;
  }), { timeout: 20_000 }).toBe(true);

  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });

  const report = await page.evaluate(() => new Promise<{
    fps: number;
    p95Ms: number;
    maxMs: number;
    over50Ms: number;
    over100Ms: number;
    frames: number;
    elapsedMs: number;
    towers: number;
    enemies: number;
    attacks: number;
    qualityLevels: number[];
    vfxAtlas: { width: number; height: number; frames: number };
    towerVramBytes: number;
    renderer: string;
    screenshot: string;
  }>(resolve => {
    const { game, controller, state } = window.qaV8Perf!;
    const gl = (game.renderer as Phaser.Renderer.WebGL.WebGLRenderer).gl;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const intervals: number[] = [];
    const qualities = new Set<number>();
    let start = 0;
    let last = 0;
    let over50Ms = 0;
    let over100Ms = 0;
    let maxMs = 0;

    const onFrame = (_renderer: unknown, time: number) => {
      if (!start) { start = last = time; return; }
      const dt = time - last;
      last = time;
      intervals.push(dt);
      qualities.add(controller.renderQuality.current);
      if (dt > 50) over50Ms++;
      if (dt > 100) over100Ms++;
      if (dt > maxMs) maxMs = dt;
      if (time - start < 5000) return;

      const shot = game.canvas.toDataURL('image/webp', 0.92);
      game.events.off('postrender', onFrame);
      controller.stop();

      const sorted = intervals.toSorted((a, b) => a - b);
      const p95Ms = sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;

      const vfxTex = game.textures.get('r6.vfx.atlas');
      const vfxSrc = vfxTex?.source?.[0];
      let towerVramBytes = 0;
      for (const k of game.textures.getTextureKeys()) {
        if (!k.startsWith('r6.sheet.')) continue;
        const src = game.textures.get(k)?.source?.[0];
        if (src) towerVramBytes += src.width * src.height * 4;
      }

      resolve({
        fps: Number(((intervals.length * 1000) / (time - start)).toFixed(2)),
        p95Ms: Number(p95Ms.toFixed(2)),
        maxMs: Number(maxMs.toFixed(2)),
        over50Ms,
        over100Ms,
        frames: intervals.length,
        elapsedMs: Math.round(time - start),
        towers: state.towers.length,
        enemies: state.enemies.length,
        attacks: state.towers.reduce((sum, t) => sum + t.attacks, 0),
        qualityLevels: [...qualities],
        vfxAtlas: {
          width: vfxSrc?.width ?? 0,
          height: vfxSrc?.height ?? 0,
          frames: vfxTex ? vfxTex.frameTotal : 0,
        },
        towerVramBytes,
        renderer: String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)),
        screenshot: shot,
      });
    };

    game.events.on('postrender', onFrame);
    controller.start();
  }));

  await cdp.detach();

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(`${OUT_DIR}/dense-w15.webp`, Buffer.from(report.screenshot.split(',')[1]!, 'base64'));
  const summary: Omit<typeof report, 'screenshot'> & { screenshot?: string } = { ...report };
  delete summary.screenshot;
  writeFileSync(`${OUT_DIR}/perf-summary.json`, JSON.stringify({ cpuRate: 6, ...summary, errors }, null, 2));

  console.log(
    `[V8 PERF] towers=${summary.towers} enemies=${summary.enemies} attacks=${summary.attacks} `
    + `fps=${summary.fps} p95=${summary.p95Ms}ms >50ms=${summary.over50Ms} >100ms=${summary.over100Ms} `
    + `vram=${(summary.towerVramBytes / (1024 * 1024)).toFixed(1)}MiB renderer=${summary.renderer}`,
  );

  expect(errors).toEqual([]);
  expect(summary.vfxAtlas.width).toBe(512);
  expect(summary.vfxAtlas.height).toBe(512);
  expect(summary.attacks).toBeGreaterThan(20);
  expect(summary.towerVramBytes).toBeLessThanOrEqual(36 * 1024 * 1024);
  expect(summary.over100Ms).toBe(0);
  expect(summary.fps).toBeGreaterThanOrEqual(45);

  await page.evaluate(() => {
    window.qaV8Perf?.controller.dispose();
    window.qaV8Perf?.game.destroy(true);
  });
});
