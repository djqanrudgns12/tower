import { readFileSync, writeFileSync } from 'node:fs';
import type Phaser from 'phaser';
import type { RunController } from '../../src/application/RunController';
import type * as Content from '../../src/content';
import type * as Run from '../../src/domain/run';
import type * as Sessions from '../../src/application/balanceSession';
import type * as Mixer from '../../src/domain/r6Mixer';
import type * as Battlefield from '../../src/game/battlefieldGame';
import type * as Controller from '../../src/application/RunController';
import type * as Bridge from '../../src/game/bridge';
import type * as QaGold from '../../src/application/qaGold';
import type { RunState } from '../../src/domain/types';
import { topFit } from '../../src/game/layers/cues';
import { projectField, R6_MAP_SCALE, r6Overview } from '../../src/game/r6/mapProjection';
import type { R6Manifest } from '../../src/game/r6/manifest';
import { r6TowerScale } from '../../src/game/r6/towerScale';
import { CELL_PX } from '../../src/game/assets';
import type { BattleScene } from '../../src/game/BattleScene';
import { expect, test, type Page } from './tower-browser';

declare global {
  interface Window {
    r6MeasureScene?: BattleScene;
    r6Field: {
      game: Phaser.Game;
      controller: RunController;
      activeSpecies: string[];
      selectSlot: (id: string | null) => void;
      readyNextWave: () => void;
      showWavePreview: () => Record<string, number>;
    };
  }
}

async function canvasPoint(page: Page, world: { x: number; y: number }) {
  return page.evaluate(({ x, y }) => {
    const { game } = window.r6Field;
    const { worldView } = game.scene.getScene('battle').cameras.main;
    const { width, height } = game.canvas.getBoundingClientRect();
    return { x: (x - worldView.x) * width / worldView.width, y: (y - worldView.y) * height / worldView.height };
  }, world);
}

async function openField(page: Page, r6: boolean, progression = false) {
  await page.route('**/r6-battlefield-fixture', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html lang="ko"><meta charset="utf-8"><title>전장 검사</title><div id="field" style="width:960px;height:576px"></div>${progression ? '<section aria-label="웨이브 미리보기"><ul id="preview"></ul></section>' : ''}</html>`,
  }));
  if (r6 && !progression) await page.route('**/assets/r6/manifest-v2.json', async route => {
    const manifest = JSON.parse(readFileSync('public/assets/r6/manifest-v2.json', 'utf8')) as R6Manifest;
    const active = await page.evaluate(() => window.r6Field.activeSpecies);
    // 호출돼서는 안 될 비등장 종족의 독립 아틀라스. 제품 파일은 공통 임시 아틀라스를 쓴다.
    manifest.atlases.inactive = 'inactive/unused.atlas';
    for (const [id, pack] of Object.entries(manifest.species)) if (!active.includes(id)) pack.atlas = 'inactive';
    await route.fulfill({ json: manifest });
  });
  await page.goto('/r6-battlefield-fixture');
  await page.evaluate(async ({ r6, progression, urls }) => {
    const [content, domains, sessions, mixer, battle, controllerModule, bridgeModule] = await Promise.all([
      import(urls.content) as Promise<typeof Content>,
      import(urls.run) as Promise<typeof Run>,
      import(urls.sessions) as Promise<typeof Sessions>,
      import(urls.mixer) as Promise<typeof Mixer>,
      import(urls.battle) as Promise<typeof Battlefield>,
      import(urls.controller) as Promise<typeof Controller>,
      import(urls.bridge) as Promise<typeof Bridge>,
    ]);
    await content.loadGradeContent(3);
    const seed = progression ? 1 : content.PRACTICE.seed;
    const selected = sessions.localBalanceSession(r6 ? '2.0.0' : '1.0.0', 3, 'Easy', {
      runId: 'qa-전장', playerId: 'qa', nickname: '전장 검사', seed, rankingEligibility: 'personal',
      createdAt: '2026-11-25T00:00:00.000Z',
    });
    const { ctx } = selected;
    // 현재 RunController의 공개 타입은 v1이다. 도메인 리듀서는 v2 타워를 판별한다.
    const state = selected.state as RunState;
    function advanceToBuild(maxTicks: number) {
      for (let i = 0; i < maxTicks && state.phase !== 'BUILD' && state.phase !== 'GAME_OVER'; i++) {
        const encounter = state.quiz.current;
        if (encounter && !encounter.answer) {
          const result = domains.applyCommand(ctx, state, {
            type: 'answer', encounterId: encounter.id, choice: ctx.questions.get(encounter.questionId)!.correctOptionId,
          });
          if (!result.ok) throw new Error(`시험 답안 거절 · ${result.error}`);
        }
        domains.advanceTick(ctx, state);
      }
      if (state.phase !== 'BUILD') throw new Error(`설치 단계에 도달하지 못했습니다. ${state.wave}웨이브 · ${state.phase}`);
    }
    advanceToBuild(240);
    if (progression) {
      const { grantR6QaGold } = await import(urls.qaGold) as typeof QaGold;
      grantR6QaGold(state, 100_000);
    }
    const controller = new controllerModule.RunController(ctx, state, { recordOnFinish: false });
    const bridge = new bridgeModule.FieldBridgeHandle(controller);
    const tower = (r6 ? 'rail' : 'archer') as RunState['owned'][number];
    bridge.onTap = tap => {
      if (tap.kind === 'slot') {
        const result = controller.dispatch({ type: 'build', slotId: tap.slotId, tower });
        if (!result.ok) throw new Error(result.error);
      }
    };
    const r6Rules = ctx.balance.r6?.rules;
    const activeSpecies = r6Rules ? [...new Set(mixer.previewR6Wave(r6Rules, ctx.map.id, seed, 1).map(e => e.species))] : [];
    await new Promise<void>(resolve => battle.startBattlefield(document.getElementById('field')!, bridge, new AbortController().signal, game => {
      window.r6Field = {
        game, controller, activeSpecies,
        selectSlot: id => bridge.update({ selection: { ...bridge.selection, slotId: id } }),
        // 전투 상태를 덮어쓰지 않고 브라우저에서 엔진의 실제 논리 틱을 돌린다.
        readyNextWave: () => advanceToBuild(5000),
        showWavePreview() {
          if (selected.version !== '2.0.0' || !r6Rules) throw new Error('R6 미리보기에는 새 밸런스 판이 필요합니다');
          const bySpecies = new Map<Mixer.MixedEnemy['species'], number>();
          for (const { species } of mixer.previewR6Wave(r6Rules, ctx.map.id, seed, state.wave)) {
            bySpecies.set(species, (bySpecies.get(species) ?? 0) + 1);
          }
          const list = document.getElementById('preview')!;
          list.replaceChildren();
          for (const [species, count] of bySpecies) {
            const item = document.createElement('li');
            item.textContent = `${selected.theme.species[species].name} ${count}마리`;
            list.append(item);
          }
          return Object.fromEntries(bySpecies);
        },
      };
      resolve();
    }));
  }, { r6, progression, urls: {
    content: '/src/content/index.ts', run: '/src/domain/run.ts', sessions: '/src/application/balanceSession.ts',
    mixer: '/src/domain/r6Mixer.ts', battle: '/src/game/battlefieldGame.ts', controller: '/src/application/RunController.ts', bridge: '/src/game/bridge.ts',
    qaGold: '/src/application/qaGold.ts',
  } });
}

async function railBody(page: Page) {
  return page.evaluate(() => {
    const { controller, game } = window.r6Field;
    const tower = controller.state.towers[0];
    const body = tower && game.scene.getScene('battle').children.getByName(`r6:tower:${tower.id}:body`) as Phaser.GameObjects.Image | undefined;
    return tower && body ? { slot: tower.slotId, level: tower.level, sheet: body.texture.key, frame: Number(body.frame.name) } : null;
  });
}

async function openGameScreen(page: Page) {
  await openField(page, true, true);
  await page.evaluate(() => {
    sessionStorage.setItem('vocabulary-td.qaRun', JSON.stringify(window.r6Field.controller.state));
  });
  await page.route(/\/\?qaRun=1$/, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      '<script type="module" src="/src/main.tsx"></script>',
      `<script type="module">
        import { BattleScene } from '/src/game/BattleScene.ts';
        const layout = BattleScene.prototype.layout;
        BattleScene.prototype.layout = function () {
          layout.call(this);
          window.r6MeasureScene = this;
        };
        await import('/src/main.tsx');
      </script>`,
    );
    await route.fulfill({ response, body });
  });
  await page.goto('/?qaRun=1');
  await page.getByRole('button', { name: '계속하기' }).click();
  await expect.poll(() => page.evaluate(() => window.r6MeasureScene?.cameras.main.worldView.width ?? 0)).toBeGreaterThan(0);
}

async function padPoint(page: Page, id: string) {
  return page.evaluate(slotId => {
    const scene = window.r6MeasureScene!;
    const pad = scene.children.getByName(`r6:pad:${slotId}`) as Phaser.GameObjects.Image;
    const view = scene.cameras.main.worldView;
    const box = scene.game.canvas.getBoundingClientRect();
    return { x: box.left + (pad.x - view.x) * box.width / view.width,
      y: box.top + (pad.y - view.y) * box.height / view.height };
  }, id);
}

test('실제 전투 화면의 4개 해상도에서 문제판과 전장이 한 화면에 들어온다', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGameScreen(page);
  const checkAnchor = async (roleName: string | RegExp, id: string) => {
    const pad = await padPoint(page, id);
    await page.mouse.click(pad.x, pad.y);
    const popup = page.getByRole('group', { name: roleName });
    await expect(popup).toBeVisible();
    const box = (await popup.boundingBox())!;
    const side = pad.x < box.x ? box.x : box.x + box.width;
    expect(Math.abs(pad.x - side)).toBeLessThan(38);
    expect(Math.abs(pad.y - (box.y + box.height / 2))).toBeLessThan(3);
    return popup;
  };
  const menu = await checkAnchor('이 자리에 놓을 타워', 'garden_u-s12');
  await menu.getByRole('button', { name: /^레일 포탑/ }).click();

  const socket = page.getByRole('option', { name: /^곡사 포대/ });
  const from = (await socket.boundingBox())!;
  const drop = await padPoint(page, 'garden_u-s07');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('application')).toHaveAccessibleName(/타워 2개/);
  const tools = await checkAnchor(/^곡사 포대 레벨 1$/, 'garden_u-s07');
  await expect(tools.getByRole('button', { name: /^강화/ })).toBeVisible();
  await tools.getByRole('button', { name: /^강화/ }).press('Escape');

  // 전투를 시작해 문제판, HUD, 타워 도크가 표시되는 제품 화면으로 측정한다.
  await page.getByRole('button', { name: '전투 시작' }).click();
  const quiz = page.getByRole('region', { name: '어휘 문제' });
  await expect(quiz.getByRole('button', { name: '모르겠어요' })).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  try {
    let previousField: number[] | null = null;
    for (const [width, height] of [[1280, 720], [1366, 768], [1366, 650], [844, 390]] as const) {
      const viewport = `${width}x${height}`;
      await page.setViewportSize({ width, height });
      if (width === 844) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await page.evaluate(() => window.scrollTo(0, 0));
      // 옆 도크에서 아래 도크로 넘어가면 React가 캔버스를 새로 마운트한다.
      await page.waitForFunction(previous => {
        const scene = window.r6MeasureScene;
        const camera = scene?.cameras?.main;
        const canvas = scene?.game.canvas;
        if (!camera?.worldView.width || !canvas?.isConnected || camera.width !== canvas.width || camera.height !== canvas.height) return false;
        const box = canvas.getBoundingClientRect();
        return !previous || box.width !== previous[0] || box.height !== previous[1];
      }, previousField);
      const measured = await page.evaluate(() => {
        const scene = window.r6MeasureScene!;
        const canvas = scene.game.canvas.getBoundingClientRect();
        const view = scene.cameras.main.worldView;
        const pads = scene.children.getAll().filter(obj => obj.name.startsWith('r6:pad:')) as Phaser.GameObjects.Image[];
        // WebP 프레임에서 실제로 그리는 픽셀 범위를 읽는다. 최외곽 설치대가 길과 설치대 묶음의 네 변을 이룬다.
        const sample = document.createElement('canvas');
        const frame = pads[0]!.frame;
        sample.width = frame.width;
        sample.height = frame.height;
        const ctx = sample.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(frame.source.image as HTMLImageElement, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight,
          0, 0, sample.width, sample.height);
        const rgba = ctx.getImageData(0, 0, sample.width, sample.height).data;
        const xs: number[] = [], ys: number[] = [];
        for (let y = 0; y < sample.height; y++) {
          for (let x = 0; x < sample.width; x++) {
            if (rgba[(y * sample.width + x) * 4 + 3]! >= 128) { xs.push(x); ys.push(y); }
          }
        }
        const sx = pads[0]!.scaleX;
        const sy = pads[0]!.scaleY;
        const ox = pads[0]!.displayOriginX * sx;
        const oy = pads[0]!.displayOriginY * sy;
        const left = Math.min(...pads.map(p => p.x)) + Math.min(...xs) * sx - ox;
        const right = Math.max(...pads.map(p => p.x)) + (Math.max(...xs) + 1) * sx - ox;
        const top = Math.min(...pads.map(p => p.y)) + Math.min(...ys) * sy - oy;
        const bottom = Math.max(...pads.map(p => p.y)) + (Math.max(...ys) + 1) * sy - oy;
        return {
          horizontal: (right - left) / view.width * 100, vertical: (bottom - top) / view.height * 100,
          inside: left >= view.x && top >= view.y && right <= view.right && bottom <= view.bottom,
          field: [canvas.width, canvas.height], bottom: canvas.bottom,
        };
      });
      previousField = measured.field;
      console.log(`${viewport} · 전장 ${measured.field.join('×')} · 가로 ${measured.horizontal.toFixed(2)}% · 세로 ${measured.vertical.toFixed(2)}%`);
      expect(measured.horizontal, viewport).toBeGreaterThanOrEqual(92);
      expect(measured.vertical, viewport).toBeGreaterThanOrEqual(90);
      expect(measured.inside, viewport).toBe(true);
      expect(measured.bottom, viewport).toBeLessThanOrEqual(height);
      const question = await quiz.evaluate(panel => {
        const stem = panel.querySelector<HTMLElement>('[data-content] > p')!;
        const choices = [...panel.querySelectorAll<HTMLElement>('[data-option-text]')];
        const skip = panel.querySelector<HTMLElement>('button[aria-describedby^="skip-note-"]')!;
        const bounds = [panel, stem, ...choices.map(choice => choice.closest('button')!), skip].map(el => el.getBoundingClientRect());
        return {
          inside: bounds.every(r => r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight),
          scroll: document.documentElement.scrollHeight - innerHeight,
          stem: parseFloat(getComputedStyle(stem).fontSize),
          choices: choices.map(choice => parseFloat(getComputedStyle(choice).fontSize)),
        };
      });
      expect(question.inside, viewport).toBe(true);
      expect(question.scroll, viewport).toBe(0);
      expect(question.stem, viewport).toBeGreaterThanOrEqual(16);
      expect(question.choices, viewport).toHaveLength(4);
      expect(Math.min(...question.choices), viewport).toBeGreaterThanOrEqual(15);
      console.log(`${viewport} · 본문 ${question.stem}px · 보기 ${question.choices.join('/')}px · 문서 스크롤 ${question.scroll}px`);
      const shot = await page.screenshot();
      const webp = await page.evaluate(async png => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        return canvas.toDataURL('image/webp', 0.92).split(',')[1]!;
      }, shot.toString('base64'));
      const path = testInfo.outputPath(`${viewport}.webp`);
      writeFileSync(path, Buffer.from(webp, 'base64'));
      await testInfo.attach(viewport, { path, contentType: 'image/webp' });
    }
  } finally {
    await cdp.detach();
  }
});

test('홈 미리보기는 초원 고원 3/4 전장 렌더를 표시한다', async ({ page }) => {
  await page.goto('/');
  const image = page.getByRole('img', { name: '초원 고원 전장 미리보기' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate(img => {
    const preview = img as HTMLImageElement;
    return preview.complete && preview.naturalWidth > 0 ? new URL(preview.currentSrc).pathname : '';
  })).toMatch(/\/assets\/r6\/(map\/meadow-plateau|home\/hero-meadow-daylight)\.webp$/);
});

test('초원 고원에서 설치·진화·포두 발사·3D 보행을 재생하고 4배 감속을 측정한다', async ({ page, browser }, testInfo) => {
  await page.setViewportSize({ width: 1032, height: 648 });
  const errors: string[] = [];
  const requests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(request.url()));
  await openField(page, true);
  const canvas = page.locator('#field canvas');
  await expect(canvas).toHaveCount(1);
  // 23922abc: 전 종족 3D 프리렌더 전환 뒤 웨이브 개체가 모두 3D이면 옛 Spine 아틀라스(walker.atlas)를 내려받지 않는다.
  await expect.poll(() => page.evaluate(() =>
    window.r6Field.game.textures.getTextureKeys().some(key => key.startsWith('r6.m3d.'))),
  ).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const scene = window.r6Field.game.scene.getScene('battle');
    return scene.children.getAll().some(object => 'texture' in object
      && ((object as Phaser.GameObjects.Image).texture.key === 'r6.ground'
        || (object as Phaser.GameObjects.Image).texture.key === 'r6.ground.alt'));
  })).toBe(true);
  expect(requests.filter(url => url.endsWith('/walker.atlas'))).toHaveLength(0);
  expect(requests.some(url => url.includes('/inactive/'))).toBe(false);
  expect(requests.some(url => url.endsWith('/assets/manifest.json'))).toBe(false);

  const firstPad = projectField(32, 32);
  await canvas.click({ position: await canvasPoint(page, firstPad) });
  // 5e0e78ad: 화면 밀도(demand > 1.15)에 따라 2x/3x 타워 시트를 자동 선택한다.
  await expect.poll(() => railBody(page)).toMatchObject({ slot: 'garden_u-s01', level: 1, frame: 0 });
  expect((await railBody(page))?.sheet).toMatch(/^r6\.sheet\.rail-bodies(?:\.[23]x)?$/);
  expect(await page.evaluate(() => {
    const { controller } = window.r6Field;
    return controller.dispatch({ type: 'upgrade', towerId: controller.state.towers[0]!.id }).ok;
  })).toBe(true);
  await expect.poll(() => railBody(page)).toMatchObject({ level: 2, frame: 1 });

  const placement = await page.evaluate(async () => {
    const { game, controller } = window.r6Field;
    const scene = game.scene.getScene('battle');
    const pad = (id: string) => scene.children.getByName(`r6:pad:${id}`) as Phaser.GameObjects.Image;
    const tower = scene.children.getByName(`r6:tower:${controller.state.towers[0]!.id}:body`) as Phaser.GameObjects.Image;
    const first = pad('garden_u-s01');

    // 양산 연결을 기다리는 곡사 포대 원본을 검수 장면에서 실제 설치대 피벗에 합성한다.
    const key = 'r6.qa.mortar';
    await new Promise<void>((resolve, reject) => {
      scene.load.once(`filecomplete-spritesheet-${key}`, () => resolve());
      scene.load.once('loaderror', () => reject(new Error('곡사 포대 검수 시트를 읽지 못했습니다')));
      scene.load.spritesheet(key, '/docs/renewal/r6/tech/towers/mortar/mortar-forms.webp',
        { frameWidth: 192, frameHeight: 192, endFrame: 10 });
      scene.load.start();
    });
    for (const [id, frame] of [['garden_u-s07', 0], ['garden_u-s12', 3], ['garden_u-s18', 8]] as const) {
      const at = pad(id);
      scene.add.image(at.x, at.y, key, frame).setOrigin(96 / 192, 137 / 192).setScale(0.32).setDepth(10 + at.y);
    }
    return {
      pads: scene.children.getAll().filter(obj => obj.name.startsWith('r6:pad:')).length,
      foot: { x: tower.x, y: tower.y },
      first: { x: first.x, y: first.y, frame: Number(first.frame.name) },
    };
  });
  expect(placement.pads).toBe(20);
  expect(placement.first).toEqual({ ...firstPad, frame: 0 });
  // 2463127a 체급 정규화 뒤 맨 윗줄(s01)은 topFit으로 화면 위쪽 경계(r6Overview.y) 잘림을 막는 drop을 더한다.
  const manifestData = JSON.parse(readFileSync('public/assets/r6/manifest-v2.json', 'utf8')) as R6Manifest;
  const lv2Form = manifestData.towers.rail![1]!;
  const lv2Body = manifestData.sheets[lv2Form.body]!;
  const lv2Head = manifestData.sheets[lv2Form.head]!;
  const lv2Scale = r6TowerScale('rail', 1, lv2Form.scale);
  const lv2Above = Math.max(lv2Body.pivot[1], lv2Body.pivot[1] - lv2Form.mount[1] + lv2Head.pivot[1]) * lv2Scale;
  const lv2Fit = topFit(firstPad.y, lv2Above, CELL_PX * R6_MAP_SCALE, r6Overview.y);
  expect(placement.foot.x).toBeCloseTo(firstPad.x, 4);
  expect(placement.foot.y).toBeCloseTo(firstPad.y + lv2Fit.drop, 4);
  const selectedFrame = () => page.evaluate(() => {
    const pad = window.r6Field.game.scene.getScene('battle').children.getByName('r6:pad:garden_u-s12') as Phaser.GameObjects.Image;
    return Number(pad.frame.name);
  });
  await page.evaluate(() => window.r6Field.selectSlot('garden_u-s12'));
  await expect.poll(selectedFrame).toBe(1);
  await page.evaluate(() => window.r6Field.selectSlot(null));
  await expect.poll(selectedFrame).toBe(0);

  const headFrame = () => page.evaluate(() => {
    const { controller, game } = window.r6Field;
    const towerId = controller.state.towers[0]!.id;
    const head = game.scene.getScene('battle').children.getByName(`r6:tower:${towerId}:head`) as Phaser.GameObjects.Image;
    return Number(head.frame.name);
  });
  const restingDirection = await headFrame();
  expect(restingDirection).toBeGreaterThanOrEqual(0);
  expect(restingDirection).toBeLessThan(16);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  try {
    expect(await page.evaluate(() => {
      const { controller } = window.r6Field;
      const result = controller.dispatch({ type: 'startBattle' });
      controller.start();
      return result.ok;
    })).toBe(true);
    const readWalker = () => page.evaluate(() => {
      const scene = window.r6Field.game.scene.getScene('battle');
      const unit = scene.children.getAll().find(object => object.name.startsWith('r6:enemy:')) as Phaser.GameObjects.Image | undefined;
      return unit && unit.texture?.key?.startsWith('r6.m3d.')
        ? { name: unit.name, x: unit.x, texture: unit.texture.key, frame: String(unit.frame?.name ?? '') }
        : null;
    });
    await expect.poll(async () => {
      const w = await readWalker();
      return Boolean(w && w.texture.startsWith('r6.m3d.') && w.frame.startsWith('walk.'));
    }).toBe(true);
    const first = (await readWalker())!;
    await expect.poll(async () => {
      const next = await readWalker();
      return Boolean(next && next.name === first.name && next.x > first.x + 5 && next.frame.startsWith('walk.'));
    }).toBe(true);
    await expect.poll(() => page.evaluate(() => window.r6Field.controller.state.towers[0]!.attacks)).toBeGreaterThan(0);
    await expect.poll(headFrame).not.toBe(restingDirection);

    const stats = await page.evaluate(() => new Promise<{ fps: number; frames: number; p95Ms: number; end: string; renderer: string }>(resolve => {
      const { game } = window.r6Field;
      const renderer = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
      const gl = renderer.gl;
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      const intervals: number[] = [];
      let start: number | undefined;
      let previous: number | undefined;
      const onFrame = (_renderer: unknown, time: number) => {
        start ??= time;
        if (previous !== undefined) intervals.push(time - previous);
        previous = time;
        if (time - start < 5000) return;
        game.events.off('postrender', onFrame);
        const sorted = intervals.toSorted((a, b) => a - b);
        resolve({
          fps: intervals.length * 1000 / (time - start), frames: intervals.length,
          p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1]!,
          end: game.canvas.toDataURL('image/webp', 0.94),
          renderer: String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
        });
      };
      game.events.on('postrender', onFrame);
    }));
    expect(errors).toEqual([]);
    expect(stats.frames).toBeGreaterThan(0);
    expect(stats.end).toMatch(/^data:image\/webp;base64,/);
    const capture = testInfo.outputPath('meadow-plateau.webp');
    writeFileSync(capture, Buffer.from(stats.end.split(',')[1]!, 'base64'));
    const metrics = { cpuRate: 4, fps: Number(stats.fps.toFixed(2)), p95Ms: Number(stats.p95Ms.toFixed(2)),
      frames: stats.frames, chromium: browser.version(), renderer: stats.renderer };
    await testInfo.attach('크롬북 감속 측정', { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' });
    await testInfo.attach('초원 고원', { path: capture, contentType: 'image/webp' });
    console.log(`초원 고원 · ${metrics.fps} FPS · p95 ${metrics.p95Ms}ms · ${metrics.frames}프레임 · ${metrics.chromium} · ${metrics.renderer}\n캡처 ${capture}`);
  } finally {
    await cdp.detach();
    await page.evaluate(() => { window.r6Field.controller.stop(); window.r6Field.game.destroy(true); });
  }
});

test('3D 몬스터는 진격하는 동안 보행 프레임을 바꿔 가며 걷는다', async ({ page }) => {
  await page.setViewportSize({ width: 1032, height: 648 });
  await openField(page, true);
  expect(await page.evaluate(() => {
    const { controller } = window.r6Field;
    const result = controller.dispatch({ type: 'startBattle' });
    controller.start();
    return result.ok;
  })).toBe(true);
  // 같은 개체를 2.5초 동안 따라가며 위치와 프레임 이름을 모은다. 제자리 자세로 미끄러지면 프레임이 하나뿐이다.
  const track = await page.evaluate(() => new Promise<{ moved: number; frames: string[]; reduced: boolean }>(resolve => {
    const scene = window.r6Field.game.scene.getScene('battle');
    const pick = () => scene.children.getAll().find(object => object.name.startsWith('r6:enemy:')
      && (object as Phaser.GameObjects.Image).texture?.key?.startsWith('r6.m3d.')) as Phaser.GameObjects.Image | undefined;
    const frames = new Set<string>();
    let name = '';
    let startX = 0;
    let lastX = 0;
    const started = performance.now();
    const step = () => {
      const unit = name ? scene.children.getByName(name) as Phaser.GameObjects.Image | null : pick();
      if (unit) {
        if (!name) { name = unit.name; startX = unit.x; }
        lastX = unit.x;
        frames.add(String(unit.frame?.name ?? ''));
      }
      if (performance.now() - started < 2500 || !name) requestAnimationFrame(step);
      else resolve({ moved: Math.abs(lastX - startX), frames: [...frames], reduced: Boolean((window.r6Field as unknown as { bridge?: { reducedMotion?: boolean } }).bridge?.reducedMotion) });
    };
    requestAnimationFrame(step);
  }));
  try {
    expect(track.moved).toBeGreaterThan(5);
    expect(track.frames.every(frame => frame.startsWith('walk.') || frame.startsWith('hit.'))).toBe(true);
    expect(new Set(track.frames.filter(frame => frame.startsWith('walk.'))).size).toBeGreaterThanOrEqual(3);
  } finally {
    await page.evaluate(() => { window.r6Field.controller.stop(); window.r6Field.game.destroy(true); });
  }
});

test('R6 새 판에서 레일 포탑 11형태, 웨이브 해금 순서와 종족 예고를 확인한다', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1032, height: 760 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openField(page, true, true);
  const canvas = page.locator('#field canvas');
  // 로딩 중의 기본 카메라가 아니라 설치대와 확대된 카메라가 그려진 뒤에 픽셀을 비교한다.
  await expect.poll(() => page.evaluate(() => {
    const scene = window.r6Field.game.scene.getScene('battle');
    const view = scene.cameras?.main.worldView;
    return Boolean(scene.children?.getByName('r6:pad:garden_u-s12') && view && view.width > 0 && view.width < scene.scale.width);
  })).toBe(true);
  const readRun = () => page.evaluate(() => {
    const { state } = window.r6Field.controller;
    return { owned: state.owned, version: state.config.balanceVersion, wave: state.wave, completed: state.completedWave };
  });
  const owned = ['rail', 'mortar', 'cryo'];
  expect(await readRun()).toEqual({ owned, version: '2.0.0', wave: 1, completed: 0 });
  const position = projectField(5.5 * 64, 4.5 * 64);
  const padEdge = () => page.evaluate(({ x, y }) => new Promise<Array<{ r: number; g: number; b: number; sum: number }>>(resolve => {
    const { game } = window.r6Field;
    game.events.once('postrender', () => {
      const { gl } = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
      const { worldView } = game.scene.getScene('battle').cameras.main;
      const px = (x - worldView.x) * game.canvas.width / worldView.width;
      const py = (y - 8.5 - worldView.y) * game.canvas.height / worldView.height;
      // 확대 시 선이 픽셀 경계에 걸릴 수 있으므로 중심 주변의 같은 픽셀끼리 비교한다.
      const rgba = new Uint8Array(3 * 3 * 4);
      gl.readPixels(Math.round(px) - 1, game.canvas.height - 2 - Math.round(py), 3, 3, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      resolve(Array.from({ length: 9 }, (_, i) => {
        const r = rgba[i * 4]!, g = rgba[i * 4 + 1]!, b = rgba[i * 4 + 2]!;
        return { r, g, b, sum: r + g + b };
      }));
    });
  }), position);
  // 5b489c76: 빈 설치 칸에 금빛 테두리(0xffcf5a)와 PadBeacons 빛이 기본 표시되므로,
  // 호버(0xffffff 백색 테두리)는 금빛 대비 밝기·파랑 채널 상승 및 백색 픽셀 출현/복귀로 검증한다.
  await expect.poll(async () => Math.max(...(await padEdge()).map(p => p.sum))).toBeGreaterThan(50);
  const idle = await padEdge();
  const hasWhite = (pixels: Array<{ r: number; g: number; b: number }>) =>
    pixels.some(p => p.r >= 220 && p.g >= 220 && p.b >= 220);
  expect(hasWhite(idle)).toBe(false);
  await canvas.hover({ position: await canvasPoint(page, position) });
  await expect.poll(async () => {
    const cur = await padEdge();
    const maxSumDiff = Math.max(...cur.map((p, i) => p.sum - idle[i]!.sum));
    const maxBlueDiff = Math.max(...cur.map((p, i) => p.b - idle[i]!.b));
    return hasWhite(cur) && maxSumDiff >= 60 && maxBlueDiff >= 60;
  }).toBe(true);
  await page.mouse.move(1020, 300);
  await expect.poll(async () => {
    const cur = await padEdge();
    const maxBlue = Math.max(...cur.map(p => p.b));
    const idleMaxBlue = Math.max(...idle.map(p => p.b));
    return !hasWhite(cur) && Math.abs(maxBlue - idleMaxBlue) <= 25;
  }).toBe(true);
  await canvas.click({ position: await canvasPoint(page, position) });
  const pathFrames = [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10];
  for (const [index, frame] of pathFrames.entries()) {
    const level = index + 1;
    if (level > 1) expect(await page.evaluate(() => {
      const { controller } = window.r6Field;
      return controller.dispatch({ type: 'upgrade', towerId: controller.state.towers[0]!.id }).ok;
    })).toBe(true);
    await expect.poll(() => railBody(page), { message: `Lv${level} 몸체` }).toMatchObject({ level, frame });
    expect((await railBody(page))?.sheet, `Lv${level} 시트`).toMatch(/^r6\.sheet\.rail-bodies(?:\.[23]x)?$/);
  }
  expect(await page.evaluate(() => {
    const { controller } = window.r6Field;
    return controller.dispatch({ type: 'upgrade', towerId: controller.state.towers[0]!.id });
  })).toEqual({ ok: false, error: 'MAX_LEVEL' });
  // WebGL 버퍼는 프레임이 끝나면 지워지므로 그린 직후 캡처한다.
  const capture = await page.evaluate(() => new Promise<string>(resolve => {
    const { game } = window.r6Field;
    game.events.once('postrender', () => resolve(game.canvas.toDataURL('image/webp', 0.94)));
  }));
  expect(capture).toMatch(/^data:image\/webp;base64,/);
  const path = testInfo.outputPath('rail-lv20.webp');
  const webp = Buffer.from(capture.split(',')[1]!, 'base64');
  expect(webp.length).toBeGreaterThan(10_000);
  writeFileSync(path, webp);
  await testInfo.attach('레일 포탑 Lv20', { path, contentType: 'image/webp' });

  // 해금은 전투에서 실제로 웨이브를 지켜 연다. 남은 칸에도 초기 설치권으로 보강한다.
  await page.evaluate(() => {
    const { controller } = window.r6Field;
    const main = controller.state.towers[0]!;
    for (const slot of controller.ctx.map.slots) {
      if (slot.id === main.slotId) continue;
      const build = controller.dispatch({ type: 'build', tower: 'mortar', slotId: slot.id });
      if (!build.ok) throw Error(`곡사 포대 설치 · ${build.error}`);
      const id = controller.state.towers.at(-1)!.id;
      for (let level = 1; level < 8; level++) {
        const upgrade = controller.dispatch({ type: 'upgrade', towerId: id });
        if (!upgrade.ok) throw Error(`곡사 포대 강화 · ${upgrade.error}`);
      }
    }
  });
  const preview = page.getByRole('region', { name: '웨이브 미리보기' });
  const expectedNames: Record<number, RegExp> = {
    1: /^(바위 거인|기계 군단) 12마리$/,
    4: /^(바위 거인 6|기계 군단 13|군체 벌레 6)마리$/,
    7: /^(바위 거인 5|기계 군단 5|군체 벌레 11|숲 엘프 5)마리$/,
  };
  const unlockAt: Record<number, string> = { 3: 'prism', 6: 'hangar', 9: 'bastion' };
  for (let wave = 1; wave <= 9; wave++) {
    const forecast = await page.evaluate(() => window.r6Field.showWavePreview());
    const names = expectedNames[wave];
    if (names) await expect(preview.getByRole('listitem').filter({ hasText: names })).toHaveCount(wave === 1 ? 2 : wave === 4 ? 3 : 4);
    const scheduled = await page.evaluate(() => {
      const { controller } = window.r6Field;
      const started = controller.dispatch({ type: 'startBattle' });
      if (!started.ok) throw Error(`전투 시작 · ${started.error}`);
      const counts: Record<string, number> = {};
      for (const enemy of controller.state.battle!.spawnList) {
        const species = enemy.faction!;
        counts[species] = (counts[species] ?? 0) + 1;
      }
      return counts;
    });
    expect(scheduled, `${wave}웨이브 편성`).toEqual(forecast);
    await page.evaluate(() => window.r6Field.readyNextWave());
    const unlocked = unlockAt[wave];
    if (unlocked) owned.push(unlocked);
    expect(await readRun()).toEqual({ owned, version: '2.0.0', wave: wave + 1, completed: wave });
  }
  await page.evaluate(() => window.r6Field.showWavePreview());
  await expect(preview.getByRole('listitem')).toHaveText(['바위 거인 12마리', '군체 벌레 5마리', '기계 군단 5마리', '숲 엘프 5마리']);
  expect(errors).toEqual([]);
  await page.evaluate(() => { window.r6Field.controller.dispose(); window.r6Field.game.destroy(true); });
});

test('이전 계약은 기존 전장과 에셋을 사용한다', async ({ page }) => {
  await page.setViewportSize({ width: 1032, height: 648 });
  const r6Requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/assets/r6/')) r6Requests.push(request.url()); });
  await openField(page, false);
  await expect.poll(() => page.evaluate(() => {
    const { game } = window.r6Field;
    return game.textures.exists('map.ground') && Boolean(game.scene.getScene('battle').children);
  })).toBe(true);
  await page.locator('#field canvas').click({ position: { x: 32, y: 32 } });
  await expect.poll(() => page.evaluate(() => window.r6Field.controller.state.towers[0]?.type)).toBe('archer');
  expect(r6Requests).toEqual([]);
  await page.evaluate(() => window.r6Field.game.destroy(true));
});
