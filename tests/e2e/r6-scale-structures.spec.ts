import { mkdirSync, writeFileSync } from 'node:fs';
import type Phaser from 'phaser';
import type * as Controllers from '../../src/application/RunController';
import type * as Sessions from '../../src/application/balanceSession';
import type * as QaGold from '../../src/application/qaGold';
import type * as Content from '../../src/content';
import type * as Run from '../../src/domain/run';
import type { DomainEvent } from '../../src/domain/events';
import type { RunState } from '../../src/domain/types';
import type { BattleScene } from '../../src/game/BattleScene';
import type * as Battlefield from '../../src/game/battlefieldGame';
import type * as Bridges from '../../src/game/bridge';
import type * as Projection from '../../src/game/r6/mapProjection';
import { expect, test, type Page } from './tower-browser';

test.use({
  trace: { mode: 'off' },
  ...(process.platform === 'darwin' ? { channel: 'chromium', launchOptions: { args: ['--use-angle=metal'] } } : {}),
});

const TOWER_IDS = ['rail', 'mortar', 'cryo', 'prism', 'hangar', 'bastion'] as const;
const LEVELS = [1, 10, 20] as const;
const CELL_WORLD_PX = 52;
const PHASE = process.env.R6_SCALE_BEFORE === '1' ? 'before' : 'after';
const OUT_DIR = `test-results/scale-structures/${PHASE}`;

interface TowerMetric {
  id: number;
  type: (typeof TOWER_IDS)[number];
  level: number;
  slotId: string;
  heightCells: number;
  widthCells: number;
  massCells: number;
  footWidthCells: number;
  bodyDisplayW: number;
  bodyDisplayH: number;
  shadowWidthCells: number;
  shotLift: number;
  muzzleX: number;
  muzzleY: number;
  muzzleInHeadBounds: boolean;
}

interface GateMetric {
  backBox: { x0: number; y0: number; x1: number; y1: number; widthCells: number; heightCells: number };
  frontBox: { x0: number; y0: number; x1: number; y1: number; widthCells: number; heightCells: number };
  unionBox: { x0: number; y0: number; x1: number; y1: number; widthCells: number; heightCells: number };
  gateBackDepth: number;
  enteringBossDepth: number;
  gateFrontDepth: number;
  bossHeightCells: number;
  bossWidthCells: number;
  slotCenterOccluded: string[];
  portalVeilCount: number;
  leakPulseTriggered: boolean;
  leakLabelText: string | null;
}

interface StructureMeasurements {
  phase: string;
  cellWorldPx: number;
  towers: TowerMetric[];
  byLevel: Record<number, {
    minHeight: number;
    maxHeight: number;
    minWidth: number;
    maxWidth: number;
    minMass: number;
    maxMass: number;
    meanMass: number;
    massSpreadPct: number;
  }>;
  gate: GateMetric;
}

declare global {
  interface Window {
    qaScaleStruct?: {
      game: Phaser.Game;
      controller: Controllers.RunController;
      bridge: Bridges.FieldBridgeHandle;
      state: RunState;
      projection: typeof Projection;
    };
  }
}

async function openLineupScene(
  page: Page,
  opts: { width: number; height: number; grade?: number; lightTheme?: boolean; bossDistance?: number },
) {
  const { width, height, grade = 3, lightTheme = true, bossDistance = 850 } = opts;
  await page.route('**/r6-scale-structures-fixture', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html lang="ko" style="margin:0;overflow:hidden"><style>body{margin:0}</style><title>S2 타워·성문 크기 계측</title><div id="field" style="width:${width}px;height:${height}px"></div></html>`,
  }));
  await page.goto('/r6-scale-structures-fixture');

  await page.evaluate(async ({ urls, towerIds, levels, grade, lightTheme, bossDistance }) => {
    const [content, sessions, run, qaGold, controllers, bridges, field, projection] = await Promise.all([
      import(urls.content) as Promise<typeof Content>,
      import(urls.sessions) as Promise<typeof Sessions>,
      import(urls.run) as Promise<typeof Run>,
      import(urls.qaGold) as Promise<typeof QaGold>,
      import(urls.controller) as Promise<typeof Controllers>,
      import(urls.bridge) as Promise<typeof Bridges>,
      import(urls.field) as Promise<typeof Battlefield>,
      import(urls.projection) as Promise<typeof Projection>,
    ]);
    await content.loadGradeContent(grade as 3 | 4 | 5 | 6);
    const session = sessions.localBalanceSession('2.0.0', grade as 3 | 4 | 5 | 6, 'Normal', {
      runId: 'qa-r6-scale-structures',
      playerId: 'qa',
      nickname: '구조물 크기 계측',
      seed: 1,
      rankingEligibility: 'personal',
      createdAt: '2026-12-12T00:00:00.000Z',
    });
    if (session.version !== '2.0.0') throw Error('R6 전장을 열지 못했습니다.');
    const { ctx, state } = session;
    state.wave = 15;
    state.completedWave = 14;
    state.phase = 'BUILD';
    state.owned = [...towerIds];
    qaGold.grantR6QaGold(state, 500_000);

    // 18개 설치대에 6종 × 3단계(Lv1, Lv10, Lv20)를 모두 배치한다. s20(마지막 슬롯)과 s14(성문 위 슬롯)도 포함해 성문과의 관계를 확인한다.
    // 최상단 s01에는 키가 낮은 Lv1 bastion을 두고, 나머지 타워는 상단 클램프 영향 없이 순수 체급을 측정한다.
    const slotOrder = [1, 2, 3, 4, 5, 0, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 19];
    let idx = 0;
    for (const lvl of levels) {
      for (const tid of towerIds) {
        const slot = ctx.map.slots[slotOrder[idx++]!]!;
        const res = run.applyCommand(ctx, state, { type: 'build', tower: tid, slotId: slot.id });
        if (!res.ok) throw Error(`타워 설치 실패: ${tid} @ ${slot.id}`);
        state.towers.at(-1)!.level = lvl;
      }
    }

    if (!run.applyCommand(ctx, state, { type: 'startBattle' }).ok) throw Error('전투 시작 실패');
    for (const t of state.towers) t.nextAttackTick = null;
    const battle = state.battle!;
    battle.intervalTicks = 1;
    while (battle.spawnIndex < battle.spawnList.length) run.advanceTick(ctx, state);

    // 성문 앞 대장 t4 + 비교용 일반 보병 t1/장갑 t4 배치
    const bossTmpl = state.enemies.find(e => e.kind === 'boss') ?? state.enemies[0]!;
    const normTmpl = state.enemies.find(e => e.kind !== 'boss') ?? state.enemies[0]!;
    const boss = structuredClone(bossTmpl);
    boss.id = 9001;
    boss.faction = 'stone';
    boss.entityId = 'stone-boss-t4';
    boss.kind = 'boss';
    boss.bossTier = 4;
    boss.flying = false;
    boss.progress = Math.max(200, ctx.path.length - bossDistance);
    boss.speedBP = 0;
    boss.maxHp = boss.hp = 50_000_000;
    boss.alive = true;

    const armored = structuredClone(normTmpl);
    armored.id = 9002;
    armored.faction = 'human';
    armored.entityId = 'human-armored-t4';
    armored.kind = 'brute';
    armored.bossTier = null;
    armored.flying = false;
    armored.progress = Math.max(200, ctx.path.length - 3600);
    armored.speedBP = 0;
    armored.maxHp = armored.hp = 50_000_000;
    armored.alive = true;

    const infantry = structuredClone(normTmpl);
    infantry.id = 9003;
    infantry.faction = 'human';
    infantry.entityId = 'human-infantry-t1';
    infantry.kind = 'walker';
    infantry.bossTier = null;
    infantry.flying = false;
    infantry.progress = Math.max(200, ctx.path.length - 5200);
    infantry.speedBP = 0;
    infantry.maxHp = infantry.hp = 50_000_000;
    infantry.alive = true;

    state.enemies = [boss, armored, infantry];

    const controller = new controllers.RunController(ctx, state as RunState, { recordOnFinish: false });
    const bridge = new bridges.FieldBridgeHandle(controller);
    bridge.update({ reducedMotion: true, lightTheme });

    await new Promise<void>(resolve => field.startBattlefield(document.getElementById('field')!, bridge, new AbortController().signal, game => {
      window.qaScaleStruct = { game, controller, bridge, state: state as RunState, projection };
      resolve();
    }));
  }, {
    towerIds: [...TOWER_IDS],
    levels: [...LEVELS],
    grade,
    lightTheme,
    bossDistance,
    urls: {
      content: '/src/content/index.ts',
      sessions: '/src/application/balanceSession.ts',
      run: '/src/domain/run.ts',
      qaGold: '/src/application/qaGold.ts',
      controller: '/src/application/RunController.ts',
      bridge: '/src/game/bridge.ts',
      field: '/src/game/battlefieldGame.ts',
      projection: '/src/game/r6/mapProjection.ts',
    },
  });

  // 모든 18기 타워(body+head), 3기 적, 성문 앞/뒤 + 지형 교체가 끝날 때까지 대기
  await expect.poll(() => page.evaluate(({ grade, lightTheme }) => {
    const qa = window.qaScaleStruct;
    if (!qa) return { ready: false };
    const scene = qa.game.scene.getScene('battle') as BattleScene | undefined;
    if (!scene) return { ready: false };
    const towersReady = qa.state.towers.filter(t => {
      const b = scene.children.getByName(`r6:tower:${t.id}:body`) as Phaser.GameObjects.Image | undefined;
      const h = scene.children.getByName(`r6:tower:${t.id}:head`) as Phaser.GameObjects.Image | undefined;
      return Boolean(b?.visible && h?.visible);
    }).length;
    const enemiesReady = qa.state.enemies.filter(e => {
      const o = scene.children.getByName(`r6:enemy:${e.id}`) as Phaser.GameObjects.Image | undefined;
      return Boolean(o?.visible);
    }).length;
    const gateBack = scene.children.getByName('r6:gate:back') as Phaser.GameObjects.Image | undefined;
    const gateFront = scene.children.getByName('r6:gate:front') as Phaser.GameObjects.Image | undefined;
    const assets = scene['r6Assets'];
    const wantBiome = grade === 4 ? 'river' : grade === 5 ? 'ochre' : grade === 6 ? 'snow' : 'meadow';
    const wantTheme = lightTheme ? 'day' : 'dark';
    const a = assets as unknown as {
      currentTerrainSpec?: string;
      currentGateSpec?: string;
      pendingSwapSig?: string;
      terrainDensityChanged?: () => boolean;
    };
    const spec = a?.currentTerrainSpec ?? '';
    const gateSpec = a?.currentGateSpec ?? '';
    const themeOk = spec.startsWith(`${wantBiome}:${wantTheme}:`)
      && gateSpec.startsWith(`${wantTheme}:`)
      && !a?.pendingSwapSig
      && !a?.terrainDensityChanged?.();
    return {
      ready: towersReady === 18 && enemiesReady === 3 && Boolean(gateBack?.visible && gateFront?.visible) && themeOk,
      towersReady,
      enemiesReady,
      spec,
      gateSpec,
    };
  }, { grade, lightTheme }), { timeout: 30_000 }).toMatchObject({ ready: true });

  // 두 프레임 더 렌더해 최신 텍스처(2x/3x 포함)가 안착하도록 대기
  await page.evaluate(() => new Promise<void>(resolve => {
    const { game } = window.qaScaleStruct!;
    game.events.once('postrender', () => game.events.once('postrender', () => resolve()));
  }));
}

test('타워 6종 × Lv1·Lv10·Lv20 실루엣 계측 및 성문 크기·깊이·피해 연출 검증', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLineupScene(page, { width: 1440, height: 900, grade: 3, lightTheme: true, bossDistance: 850 });

  const result = await page.evaluate(({ cellWorldPx, phase }) => {
    const { game, controller, bridge, state, projection } = window.qaScaleStruct!;
    const scene = game.scene.getScene('battle') as BattleScene;
    const towerLayer = scene['towerLayer'];
    const ground = scene['ground'];

    function drawImagePart(
      ctx: CanvasRenderingContext2D,
      img: Phaser.GameObjects.Image,
      originWorldX: number,
      originWorldY: number,
      scalePx: number,
    ) {
      const f = img.frame;
      const src = f.source.image as HTMLImageElement | HTMLCanvasElement;
      // Phaser trimmed frame: f.x / f.y are trim offsets inside realWidth x realHeight
      const fullW = f.realWidth || f.width;
      const fullH = f.realHeight || f.height;
      const dw = img.displayWidth;
      const dh = img.displayHeight;
      const topLeftX = img.x - img.originX * dw;
      const topLeftY = img.y - img.originY * dh;
      const sx = f.cutX;
      const sy = f.cutY;
      const sw = f.cutWidth;
      const sh = f.cutHeight;
      const dx = (topLeftX + (f.x / fullW) * dw - originWorldX) * scalePx;
      const dy = (topLeftY + (f.y / fullH) * dh - originWorldY) * scalePx;
      const rw = (f.cutWidth / fullW) * dw * scalePx;
      const rh = (f.cutHeight / fullH) * dh * scalePx;
      ctx.drawImage(src, sx, sy, sw, sh, dx, dy, rw, rh);
    }

    function measureCanvas(
      canvas: HTMLCanvasElement,
      originWorldX: number,
      originWorldY: number,
      scalePx: number,
      footWorldY?: number,
    ) {
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const { width: w, height: h, data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let left = w, right = -1, top = h, bottom = -1, area = 0;
      let footLeft = w, footRight = -1;
      const footRow = footWorldY !== undefined ? Math.floor((footWorldY - originWorldY - 4) * scalePx) : h;
      for (let y = 0; y < h; y++) {
        const row = y * w * 4;
        for (let x = 0; x < w; x++) {
          if (data[row + x * 4 + 3]! <= 16) continue;
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          if (y > bottom) bottom = y;
          area++;
          if (y >= footRow) {
            if (x < footLeft) footLeft = x;
            if (x > footRight) footRight = x;
          }
        }
      }
      if (area === 0) throw Error('빈 실루엣');
      const x0 = originWorldX + left / scalePx;
      const y0 = originWorldY + top / scalePx;
      const x1 = originWorldX + (right + 1) / scalePx;
      const y1 = originWorldY + (bottom + 1) / scalePx;
      const fw = footRight >= footLeft ? (footRight - footLeft + 1) / scalePx : (x1 - x0);
      return {
        x0, y0, x1, y1,
        widthCells: Number(((x1 - x0) / cellWorldPx).toFixed(3)),
        heightCells: Number(((y1 - y0) / cellWorldPx).toFixed(3)),
        massCells: Number((Math.sqrt(area) / (scalePx * cellWorldPx)).toFixed(3)),
        footWidthCells: Number((fw / cellWorldPx).toFixed(3)),
      };
    }

    const scalePx = 2;
    const tCanvas = document.createElement('canvas');
    tCanvas.width = 400;
    tCanvas.height = 400;
    const tCtx = tCanvas.getContext('2d', { willReadFrequently: true })!;

    const towers: TowerMetric[] = [];
    const muzzleOut = { x: 0, y: 0 };
    for (const t of state.towers) {
      const body = scene.children.getByName(`r6:tower:${t.id}:body`) as Phaser.GameObjects.Image;
      const head = scene.children.getByName(`r6:tower:${t.id}:head`) as Phaser.GameObjects.Image;
      const shadow = scene.children.getByName(`r6:tower:${t.id}:shadow`) as Phaser.GameObjects.Image | undefined;
      const ox = body.x - 100;
      const oy = body.y - 140;
      tCtx.clearRect(0, 0, tCanvas.width, tCanvas.height);
      drawImagePart(tCtx, body, ox, oy, scalePx);
      drawImagePart(tCtx, head, ox, oy, scalePx);
      const m = measureCanvas(tCanvas, ox, oy, scalePx, body.y);

      const hasMuzzle = towerLayer.muzzleWorldPos(t.id, muzzleOut, 0);
      const hLeft = head.x - head.originX * head.displayWidth - 10;
      const hRight = hLeft + head.displayWidth + 20;
      const hTop = head.y - head.originY * head.displayHeight - 10;
      const hBottom = hTop + head.displayHeight + 20;
      const muzzleInHeadBounds = hasMuzzle
        && muzzleOut.x >= hLeft && muzzleOut.x <= hRight
        && muzzleOut.y >= hTop && muzzleOut.y <= hBottom;

      towers.push({
        id: t.id,
        type: String(t.type) as (typeof TOWER_IDS)[number],
        level: t.level,
        slotId: t.slotId,
        heightCells: m.heightCells,
        widthCells: m.widthCells,
        massCells: m.massCells,
        footWidthCells: m.footWidthCells,
        bodyDisplayW: Number(body.displayWidth.toFixed(2)),
        bodyDisplayH: Number(body.displayHeight.toFixed(2)),
        shadowWidthCells: Number(((shadow?.displayWidth ?? 0) / cellWorldPx).toFixed(3)),
        shotLift: Number(towerLayer.weaponLift(t.id).toFixed(2)),
        muzzleX: Number(muzzleOut.x.toFixed(2)),
        muzzleY: Number(muzzleOut.y.toFixed(2)),
        muzzleInHeadBounds,
      });
    }

    const byLevel: StructureMeasurements['byLevel'] = {};
    for (const lvl of [1, 10, 20]) {
      const sub = towers.filter(t => t.level === lvl);
      const masses = sub.map(t => t.massCells);
      const meanMass = masses.reduce((a, b) => a + b, 0) / masses.length;
      const maxDev = Math.max(...masses.map(v => Math.abs(v - meanMass) / meanMass)) * 100;
      byLevel[lvl] = {
        minHeight: Math.min(...sub.map(t => t.heightCells)),
        maxHeight: Math.max(...sub.map(t => t.heightCells)),
        minWidth: Math.min(...sub.map(t => t.widthCells)),
        maxWidth: Math.max(...sub.map(t => t.widthCells)),
        minMass: Math.min(...masses),
        maxMass: Math.max(...masses),
        meanMass: Number(meanMass.toFixed(3)),
        massSpreadPct: Number(maxDev.toFixed(2)),
      };
    }

    // 성문 앞/뒤 및 합집합 실측
    const gateBack = scene.children.getByName('r6:gate:back') as Phaser.GameObjects.Image;
    const gateFront = scene.children.getByName('r6:gate:front') as Phaser.GameObjects.Image;
    const gCanvas = document.createElement('canvas');
    gCanvas.width = 640;
    gCanvas.height = 560;
    const gCtx = gCanvas.getContext('2d', { willReadFrequently: true })!;
    const gox = 580;
    const goy = 280;

    gCtx.clearRect(0, 0, gCanvas.width, gCanvas.height);
    drawImagePart(gCtx, gateBack, gox, goy, scalePx);
    const backM = measureCanvas(gCanvas, gox, goy, scalePx);

    gCtx.clearRect(0, 0, gCanvas.width, gCanvas.height);
    drawImagePart(gCtx, gateFront, gox, goy, scalePx);
    const frontM = measureCanvas(gCanvas, gox, goy, scalePx);

    gCtx.clearRect(0, 0, gCanvas.width, gCanvas.height);
    drawImagePart(gCtx, gateBack, gox, goy, scalePx);
    drawImagePart(gCtx, gateFront, gox, goy, scalePx);
    const unionM = measureCanvas(gCanvas, gox, goy, scalePx);

    // 성문 불투명 픽셀이 설치대 중심(s14, s20, s10 등)을 가리는지 검사
    const gPixels = gCtx.getImageData(0, 0, gCanvas.width, gCanvas.height).data;
    const slotCenterOccluded: string[] = [];
    for (const slot of controller.ctx.map.slots) {
      const p = projection.projectField((slot.x + 0.5) * 64, (slot.y + 0.5) * 64);
      const px = Math.round((p.x - gox) * scalePx);
      const py = Math.round((p.y - goy) * scalePx);
      if (px >= 0 && px < gCanvas.width && py >= 0 && py < gCanvas.height) {
        const a = gPixels[(py * gCanvas.width + px) * 4 + 3]!;
        if (a > 32) slotCenterOccluded.push(slot.id);
      }
    }

    // 대장 t4(9001) 실측 및 깊이 정렬 검증
    const bossImg = scene.children.getByName('r6:enemy:9001') as Phaser.GameObjects.Image;
    tCtx.clearRect(0, 0, tCanvas.width, tCanvas.height);
    drawImagePart(tCtx, bossImg, bossImg.x - 100, bossImg.y - 160, scalePx);
    const bossM = measureCanvas(tCanvas, bossImg.x - 100, bossImg.y - 160, scalePx);

    // 성문 피해(leak) 연출 동작 확인
    const portalVeils = (ground as unknown as { portalVeils?: Array<{ sprite: Phaser.GameObjects.Image }> }).portalVeils ?? [];
    bridge.update({ reducedMotion: false });
    state.stats.leaks += 1;
    const nowMs = scene.time.now + 50;
    ground.syncAtmosphere(nowMs, 16, 'BATTLE');
    const leakPulseTriggered = portalVeils.some(v => v.sprite.visible && v.sprite.tintTopLeft === 0xff8a65);

    const leakEvent: DomainEvent = {
      type: 'leak',
      enemyId: 9001,
      kind: 'boss',
      damage: 3,
      gateHp: Math.max(0, state.gateHp - 3),
    };
    scene['onEvents']([leakEvent]);
    const callouts = scene['effects'].callouts.list as Phaser.GameObjects.GameObject[];
    const lastObj = callouts.at(-1);
    const leakTextObj = lastObj?.type === 'Text'
      ? (lastObj as Phaser.GameObjects.Text)
      : ((lastObj as Phaser.GameObjects.Container | undefined)?.list ?? []).find(o => o.type === 'Text') as Phaser.GameObjects.Text | undefined;

    return {
      phase,
      cellWorldPx,
      towers,
      byLevel,
      gate: {
        backBox: { x0: Number(backM.x0.toFixed(1)), y0: Number(backM.y0.toFixed(1)), x1: Number(backM.x1.toFixed(1)), y1: Number(backM.y1.toFixed(1)), widthCells: backM.widthCells, heightCells: backM.heightCells },
        frontBox: { x0: Number(frontM.x0.toFixed(1)), y0: Number(frontM.y0.toFixed(1)), x1: Number(frontM.x1.toFixed(1)), y1: Number(frontM.y1.toFixed(1)), widthCells: frontM.widthCells, heightCells: frontM.heightCells },
        unionBox: { x0: Number(unionM.x0.toFixed(1)), y0: Number(unionM.y0.toFixed(1)), x1: Number(unionM.x1.toFixed(1)), y1: Number(unionM.y1.toFixed(1)), widthCells: unionM.widthCells, heightCells: unionM.heightCells },
        gateBackDepth: Number(gateBack.depth.toFixed(2)),
        enteringBossDepth: Number(bossImg.depth.toFixed(2)),
        gateFrontDepth: Number(gateFront.depth.toFixed(2)),
        bossHeightCells: bossM.heightCells,
        bossWidthCells: bossM.widthCells,
        slotCenterOccluded,
        portalVeilCount: portalVeils.length,
        leakPulseTriggered,
        leakLabelText: leakTextObj?.text ?? null,
      },
    } satisfies StructureMeasurements;
  }, { cellWorldPx: CELL_WORLD_PX, phase: PHASE });

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(`${OUT_DIR}/measurements.json`, JSON.stringify(result, null, 2) + '\n');
  console.log(`[scale-structures:${PHASE}] byLevel=`, JSON.stringify(result.byLevel));
  console.log(`[scale-structures:${PHASE}] gate=`, JSON.stringify(result.gate));

  expect(result.towers).toHaveLength(18);
  expect(result.gate.portalVeilCount).toBeGreaterThanOrEqual(2);
  expect(result.gate.leakPulseTriggered).toBe(true);
  expect(result.gate.leakLabelText).toBe('-3 성문');
  expect(result.gate.gateBackDepth).toBeLessThan(result.gate.enteringBossDepth);
  expect(result.gate.enteringBossDepth).toBeLessThan(result.gate.gateFrontDepth);

  if (PHASE === 'after') {
    // A. 타워 6종 정규화 계약(docs/renewal/r6/tech/scale-hierarchy.md §3, §5)
    for (const lvl of LEVELS) {
      const s = result.byLevel[lvl]!;
      expect(s.massSpreadPct, `Lv${lvl} 6종 체급 편차 ±10% 이내`).toBeLessThanOrEqual(10);
    }
    expect(result.byLevel[1]!.meanMass).toBeLessThan(result.byLevel[10]!.meanMass);
    expect(result.byLevel[10]!.meanMass).toBeLessThan(result.byLevel[20]!.meanMass);
    expect(result.byLevel[1]!.maxHeight, 'Lv1 키 상한').toBeLessThanOrEqual(1.22);
    expect(result.byLevel[20]!.maxHeight, 'Lv20 키 상한 1.5칸 이내').toBeLessThanOrEqual(1.55);

    for (const tid of TOWER_IDS) {
      const t1 = result.towers.find(t => t.type === tid && t.level === 1)!;
      const t10 = result.towers.find(t => t.type === tid && t.level === 10)!;
      const t20 = result.towers.find(t => t.type === tid && t.level === 20)!;
      expect(t1.massCells, `${tid} Lv1<Lv10 단조 증가`).toBeLessThan(t10.massCells);
      expect(t10.massCells, `${tid} Lv10<Lv20 단조 증가`).toBeLessThan(t20.massCells);
      expect(t20.heightCells, `${tid} Lv20 키가 대장 t4보다 낮음`).toBeLessThan(result.gate.bossHeightCells);
    }
    for (const t of result.towers) {
      expect(t.muzzleInHeadBounds, `${t.type} Lv${t.level} 포구 좌표가 포두 안`).toBe(true);
      expect(t.shadowWidthCells, `${t.type} Lv${t.level} 그림자 존재`).toBeGreaterThan(0.35);
    }

    // B. 성문 재설계 계약(폭 2.6~3칸, 높이 2.2~2.6칸, 대장 t4보다 높고 설치대 비가림)
    expect(result.gate.unionBox.widthCells, '성문 폭 2.6~3.0칸').toBeGreaterThanOrEqual(2.55);
    expect(result.gate.unionBox.widthCells, '성문 폭 2.6~3.0칸').toBeLessThanOrEqual(3.05);
    expect(result.gate.unionBox.heightCells, '성문 높이 2.2~2.6칸').toBeGreaterThanOrEqual(2.15);
    expect(result.gate.unionBox.heightCells, '성문 높이 2.2~2.6칸').toBeLessThanOrEqual(2.65);
    expect(result.gate.unionBox.heightCells, '성문이 대장 t4보다 높음').toBeGreaterThan(result.gate.bossHeightCells);
    expect(result.gate.slotCenterOccluded, '성문이 어떤 설치대 중심도 가리지 않음').toEqual([]);
  }
});

const VIEWPORTS = [
  { name: '1366x768-dpr1', width: 1366, height: 768, dpr: 1 },
  { name: '1440x900-dpr2', width: 1440, height: 900, dpr: 2 },
  { name: '844x390-dpr3', width: 844, height: 390, dpr: 3 },
] as const;

for (const vp of VIEWPORTS) {
  test.describe(`캡처 ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr });
    test(`전후 캡처(${vp.name}) — 6종 타워 + 성문 앞 대장 t4`, async ({ page }) => {
      await openLineupScene(page, { width: vp.width, height: vp.height, grade: 3, lightTheme: true, bossDistance: 920 });
      mkdirSync(OUT_DIR, { recursive: true });
      await page.screenshot({ path: `${OUT_DIR}/${vp.name}.png`, scale: 'device' });
    });
  });
}

test.describe('4바이옴·야간 정합 캡처', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  test('4개 바이옴 + 야간에서 성문과 타워 조화를 캡처한다', async ({ page }) => {
    test.skip(PHASE === 'before', '기준선 단계에서는 대표 초원 주간 3해상도만 찍는다');
    mkdirSync(OUT_DIR, { recursive: true });
    for (const [name, grade, lightTheme] of [
      ['biome-meadow-dark', 3, false],
      ['biome-river-day', 4, true],
      ['biome-ochre-day', 5, true],
      ['biome-snow-day', 6, true],
      ['biome-snow-dark', 6, false],
    ] as const) {
      await openLineupScene(page, { width: 1440, height: 900, grade, lightTheme, bossDistance: 920 });
      await page.screenshot({ path: `${OUT_DIR}/${name}.png`, scale: 'device' });
    }
  });
});
