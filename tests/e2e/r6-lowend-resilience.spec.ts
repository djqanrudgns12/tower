import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type Phaser from 'phaser';
import type * as Content from '../../src/content';
import type * as Sessions from '../../src/application/balanceSession';
import type * as Controllers from '../../src/application/RunController';
import type * as Bridges from '../../src/game/bridge';
import type * as Field from '../../src/game/battlefieldGame';
import type * as Run from '../../src/domain/run';
import type * as Models from '../../src/game/r6/monsters3d';
import type * as Mixer from '../../src/domain/r6Mixer';
import type { EntityId } from '../../src/contracts/balanceV2';
import type { DomainEvent } from '../../src/domain/events';
import type { RunState } from '../../src/domain/types';
import { expect, test } from './tower-browser';

test.use({
  viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, trace: 'off',
  ...(process.platform === 'darwin' ? { channel: 'chromium', launchOptions: { args: ['--use-angle=metal'] } } : {}),
});

interface Probe {
  game: Phaser.Game;
  controller: Controllers.RunController;
  setWave: (wave: number) => void;
  frames: Array<{ ms: number; uploads: number }>;
  oversized: number[][];
  released: WebGLTexture[];
  models: typeof Models;
}

declare global {
  interface Window { resilience: Probe }
}

async function boot(page: Page, ids: EntityId[] = [], limit = 4096) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/resilience-fixture', r => r.fulfill({
    contentType: 'text/html', body: '<!doctype html><body style="margin:0"><div id="field" style="width:100vw;height:100vh"></div>',
  }));
  await page.goto('/resilience-fixture');
  await page.evaluate(async ({ ids, limit, urls }) => {
    const [content, sessions, controllers, bridges, field, run, mixer, models] = await Promise.all([
      import(urls.content) as Promise<typeof Content>, import(urls.sessions) as Promise<typeof Sessions>,
      import(urls.controllers) as Promise<typeof Controllers>, import(urls.bridges) as Promise<typeof Bridges>,
      import(urls.field) as Promise<typeof Field>, import(urls.run) as Promise<typeof Run>, import(urls.mixer) as Promise<typeof Mixer>,
      import(urls.models) as Promise<typeof Models>,
    ]);
    await content.loadGradeContent(3);
    const session = sessions.localBalanceSession('2.0.0', 3, 'Normal', {
      runId: 'resilience', playerId: 'qa', nickname: '복구', seed: 1,
      rankingEligibility: 'personal', createdAt: '2026-12-12T00:00:00Z',
    });
    if (session.version !== '2.0.0') throw Error('R6 초기화 실패');
    const { ctx } = session;
    const state = session.state as RunState;
    state.phase = 'BUILD';
    state.wave = 1;
    if (!run.applyCommand(ctx, state, { type: 'startBattle' }).ok) throw Error('전투 시작 실패');
    while (!state.enemies.length) run.advanceTick(ctx, state);
    const template = state.enemies[0]!;
    const controller = new controllers.RunController(ctx, state, { recordOnFinish: false });
    const bridge = new bridges.FieldBridgeHandle(controller);
    // 실제 웨이브 편성을 한꺼번에 표시하고 장면의 준비·전투 이벤트 경로를 통과한다.
    function setWave(wave: number) {
      const scene = window.resilience?.game.scene.getScene('battle') as unknown as {
        onEvents(events: DomainEvent[]): void;
      } | undefined;
      state.wave = wave;
      state.completedWave = wave - 1;
      state.enemies = [];
      const battle = state.battle!;
      state.battle = null;
      state.phase = 'PREP_QUIZ';
      scene?.onEvents([{ type: 'phase', phase: state.phase, wave }]);
      const list = ids.length ? ids : mixer.previewR6Wave(ctx.balance.r6!.rules, ctx.map.id, state.config.seed, wave).map(e => e.id);
      state.phase = 'BATTLE';
      state.battle = battle;
      battle.spawnList = [];
      battle.spawnIndex = 0;
      state.enemies = list.map((entityId, i) => ({
        ...template, entityId, faction: entityId.split('-')[0]!, id: wave * 1000 + i,
        kind: entityId.includes('-boss-') ? 'boss' : 'walker', alive: true,
        progress: 1300 + Math.floor(i * ctx.path.length * 0.6 / list.length),
      }));
      scene?.onEvents([{ type: 'phase', phase: state.phase, wave }]);
    }
    setWave(1);
    const oversized: number[][] = [];
    const proto = WebGLRenderingContext.prototype;
    const get = proto.getParameter;
    proto.getParameter = function (p) { return p === this.MAX_TEXTURE_SIZE ? limit : get.call(this, p); };
    const upload = proto.texImage2D;
    proto.texImage2D = function (this: WebGLRenderingContext, ...args: unknown[]) {
      const image = args[5] as { width?: number; height?: number } | null;
      if (args.length === 6 && image?.width && image.height && Math.max(image.width, image.height) > limit)
        oversized.push([image.width, image.height]);
      return Reflect.apply(upload, this, args);
    };
    const frames: Probe['frames'] = [];
    let last = performance.now(), uploads = 0;
    function measure() {
      const now = performance.now();
      frames.push({ ms: Math.round(now - last), uploads });
      last = now;
      uploads = 0;
      requestAnimationFrame(measure);
    }
    requestAnimationFrame(measure);
    await new Promise<void>(resolve => field.startBattlefield(document.querySelector('#field')!, bridge, new AbortController().signal, game => {
      const released: WebGLTexture[] = [];
      window.resilience = { game, controller, setWave, frames, oversized, released, models };
      const live = new Map<string, WebGLTexture>();
      game.textures.on('addtexture', (key: string, texture: Phaser.Textures.Texture) => {
        if (!key.startsWith('r6.m3d.')) return;
        uploads++;
        const native = texture.source[0]?.glTexture?.webGLTexture;
        if (native) live.set(key, native);
      });
      game.textures.on('removetexture', (key: string) => {
        const native = live.get(key);
        if (native) released.push(native);
        live.delete(key);
      });
      resolve();
    }));
  }, { ids, limit, urls: {
    content: '/src/content/index.ts', sessions: '/src/application/balanceSession.ts', controllers: '/src/application/RunController.ts',
    bridges: '/src/game/bridge.ts', field: '/src/game/battlefieldGame.ts', run: '/src/domain/run.ts', mixer: '/src/domain/r6Mixer.ts', models: '/src/game/r6/monsters3d.ts',
  } });
  return errors;
}

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const { game, controller, models } = window.resilience;
    const scene = game.scene.getScene('battle');
    return scene?.sys.isActive() && controller.state.enemies.every(e => {
      const sprite = scene.children.getByName('r6:enemy:' + e.id) as Phaser.GameObjects.Image | undefined;
      if (!sprite) return false;
      if (models.monster3dMeta(e.entityId) && !sprite.texture?.key.startsWith('r6.m3d.' + e.entityId + '.')) return false;
      const escort = e.faction + '-infantry-t1';
      return e.kind !== 'boss' || !models.monster3dMeta(escort)
        || game.textures.getTextureKeys().some(k => k.startsWith('r6.m3d.' + escort + '.'));
    });
  }, undefined, { timeout: 12000 });
}

test('WebGL 손실 후 수동 재개와 실제 전장 픽셀 복원', async ({ page }, info) => {
  const errors = await boot(page, ['elf-infantry-t1']);
  await ready(page);
  const colors = await page.evaluate(async () => {
    const { game, controller } = window.resilience;
    const { gl } = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    const event = (name: string) => new Promise<void>(resolve => game.canvas.addEventListener(name, () => resolve(), { once: true }));
    const lost = event('webglcontextlost');
    ext.loseContext();
    await lost;
    if (!controller.getView().renderLost || !controller.state.pause.includes('CONTEXT_LOST')) throw Error('손실 정지 누락');
    const restored = event('webglcontextrestored');
    await new Promise(resolve => setTimeout(resolve, 150));
    ext.restoreContext();
    await restored;
    if (controller.getView().renderLost || !controller.state.pause.includes('CONTEXT_LOST')) throw Error('복원 후 수동 정지 누락');
    controller.resume();
    if (controller.state.pause.includes('CONTEXT_LOST')) throw Error('재개 실패');
    return new Promise<number>(resolve => game.events.once('postrender', () => {
      const pixels = new Uint32Array(128 * 128);
      gl.readPixels(600, 300, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer));
      resolve(new Set(pixels).size);
    }));
  });
  await page.screenshot({ path: info.outputPath('restored.png') });
  expect(colors).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});

test.describe('2048 한도', () => {
  test.use({ deviceScaleFactor: 2 });
  test('지형·대장·호위가 한도 안에서 표시된다', async ({ page }, info) => {
    const errors = await boot(page, ['machine-boss-t4', 'elf-armored-t2'], 2048);
    await ready(page);
    await page.screenshot({ path: info.outputPath('limited.png') });
    expect(await page.evaluate(() => window.resilience.oversized)).toEqual([]);
    expect(errors).toEqual([]);
  });
});

test('첫 지형과 3D 시트를 차단하고 지연시킨 뒤 대역을 교체한다', async ({ page }, info) => {
  let blocked = true, maps = 0, sheets = 0;
  await page.route('**/map/meadow-day-1x.webp', route => {
    maps++;
    return blocked ? route.abort() : route.continue();
  });
  await page.route('**/monsters3d/elf/elf-infantry-t1@2.webp', async route => {
    sheets++;
    if (blocked) return route.abort();
    await new Promise(resolve => setTimeout(resolve, 320));
    await route.continue();
  });
  const errors = await boot(page, ['elf-infantry-t1']);
  await expect.poll(() => maps > 0 && sheets > 0).toBe(true);
  blocked = false;
  await page.screenshot({ path: info.outputPath('blocked.png') });
  await ready(page);
  await page.waitForFunction(() => window.resilience.game.textures.getTextureKeys().some(k =>
    k.startsWith('r6.ground') && window.resilience.game.textures.get(k).source[0]!.width === 1440), undefined, { timeout: 8000 });
  await page.screenshot({ path: info.outputPath('recovered.png') });
  expect(Math.min(maps, sheets)).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});

test('20웨이브에서 전환마다 메모리·객체·구독과 100ms 초과 프레임을 기록한다', async ({ page }, info) => {
  const errors = await boot(page);
  const cdp = await page.context().newCDPSession(page);
  const rows = [];
  for (let wave = 1; wave <= 20; wave++) {
    if (wave > 1) await page.evaluate(n => window.resilience.setWave(n), wave);
    await ready(page);
    const row = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { game, controller, frames } = window.resilience;
      const scene = game.scene.getScene('battle');
      const keys = game.textures.getTextureKeys();
      const wanted = new Set<string>();
      for (const e of controller.state.enemies) {
        wanted.add(e.entityId!);
        if (e.kind === 'boss') wanted.add(e.faction + '-infantry-t1');
      }
      let total = 0, models = 0;
      const stale = [];
      for (const k of keys) {
        const model = k.startsWith('r6.m3d.');
        if (model && !wanted.has(k.split('.')[2]!)) stale.push(k);
        for (const s of game.textures.get(k).source) {
          const pot = !(s.width & (s.width - 1)) && !(s.height & (s.height - 1));
          const mib = s.width * s.height * 4 * (pot && !s.isRenderTexture ? 4 / 3 : 1) / 1048576;
          total += mib;
          if (model) models += mib;
        }
      }
      const removed = window.resilience.released.splice(0);
      const gl = (game.renderer as Phaser.Renderer.WebGL.WebGLRenderer).gl;
      const samples = frames.splice(0);
      const listeners = [scene.events, scene.load, game.renderer].reduce((sum, bus) =>
        sum + bus.eventNames().reduce((n, name) => n + bus.listenerCount(name), 0), 0);
      return {
        textures: keys.length, wrappers: (game.renderer as Phaser.Renderer.WebGL.WebGLRenderer).glTextureWrappers.length,
        removed: removed.length, leaked: removed.filter(t => gl.isTexture(t)).length,
        total, models, stale, objects: scene.children.length, enemies: controller.state.enemies.length,
        pooled: scene.children.list.filter(o => o.name.startsWith('r6:pool:')).length,
        tweens: scene.tweens.getTweens().length, listeners, maxUploads: Math.max(...samples.map(f => f.uploads)),
        maxMs: Math.max(...samples.map(f => f.ms)), over100: samples.filter(f => f.ms > 100),
      };
    });
    const heap = await cdp.send('Runtime.getHeapUsage');
    rows.push({ wave, heapMiB: heap.usedSize / 1048576, ...row });
  }
  writeFileSync(info.outputPath('waves.json'), JSON.stringify(rows, null, 2));
  await page.screenshot({ path: info.outputPath('wave20.png') });
  expect(errors).toEqual([]);
  expect.soft(rows.some(r => r.removed > 0)).toBe(true);
  expect.soft(rows.every(r => r.leaked === 0)).toBe(true);
  expect.soft(rows.flatMap(r => r.stale)).toEqual([]);
  expect.soft(Math.max(...rows.map(r => r.models))).toBeLessThanOrEqual(160);
  expect.soft(Math.max(...rows.map(r => r.total))).toBeLessThanOrEqual(320);
  expect.soft(Math.max(...rows.map(r => r.maxUploads))).toBeLessThanOrEqual(1);
  expect.soft(rows.flatMap(r => r.over100)).toEqual([]);
  const initialListeners = rows[0]!.listeners;
  expect(rows.every(r => r.pooled <= 64 && r.objects < 500 && r.listeners <= initialListeners + 5)).toBe(true);
});
