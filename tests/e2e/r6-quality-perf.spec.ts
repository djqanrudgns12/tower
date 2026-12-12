import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import type Phaser from 'phaser';
import type * as Controllers from '../../src/application/RunController';
import type * as Sessions from '../../src/application/balanceSession';
import type * as QaGold from '../../src/application/qaGold';
import type * as Content from '../../src/content';
import { ENTITY_IDS, SPECIES } from '../../src/contracts/balanceV2';
import type * as Run from '../../src/domain/run';
import type { RunState } from '../../src/domain/types';
import type * as Battlefield from '../../src/game/battlefieldGame';
import type * as Bridges from '../../src/game/bridge';
import type * as EnemyDisplay from '../../src/game/r6/enemyDisplay';
import type * as Monsters3d from '../../src/game/r6/monsters3d';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './tower-browser';

test.use({
  trace: { mode: 'off' },
  ...(process.platform === 'darwin' ? { channel: 'chromium', launchOptions: { args: ['--use-angle=metal'] } } : {}),
});

/** 계측 구성: 저사양·고사양·DPR3 휴대폰 가로와 노트북. 예산은 docs/renewal/r6/tech/quality-performance-phases.md §3. */
interface PerfProfile {
  readonly name: 'low' | 'high' | 'phone' | 'laptop';
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly cpuRate: number;
  readonly minFps: number;
  readonly maxVramMiB: number;
}
const PROFILES: readonly PerfProfile[] = [
  { name: 'low', width: 1366, height: 768, dpr: 1, cpuRate: 6, minFps: 45, maxVramMiB: 320 },
  { name: 'high', width: 1440, height: 900, dpr: 2, cpuRate: 1, minFps: 58, maxVramMiB: 290 },
  { name: 'phone', width: 844, height: 390, dpr: 3, cpuRate: 1, minFps: 58, maxVramMiB: 290 },
  { name: 'laptop', width: 1280, height: 800, dpr: 3, cpuRate: 1, minFps: 58, maxVramMiB: 290 },
];

const TOWER_IDS = ['rail', 'mortar', 'cryo', 'prism', 'hangar', 'bastion'] as const;
const OUT_DIR = 'test-results/r6-quality-perf';

interface AtlasCheck {
  key: string;
  species: string;
  width: number;
  height: number;
  isPot: boolean;
  minFilter: number;
  magFilter: number;
  mipmapped: boolean;
}

type TextureGroup = 'terrain' | 'tower' | 'monster' | 'vfx' | 'ui' | 'other';

interface QualityPerfReport {
  canvas: { width: number; height: number };
  textures: Array<{ key: string; group: TextureGroup; width: number; height: number; bytes: number }>;
  groupMiB: Record<TextureGroup, number>;
  displayedKeys: string[];
  timestamp: string;
  viewport: { width: number; height: number; dpr: number };
  cpuRate: number;
  renderer: string;
  enemies: number;
  bosses: number;
  towers: number;
  frames: number;
  elapsedMs: number;
  fps: number;
  p95Ms: number;
  maxMs: number;
  over50Ms: number;
  over100Ms: number;
  avgRenderMeshPerFrame: number;
  maxRenderMeshPerFrame: number;
  qualityLevels: number[];
  atlases: AtlasCheck[];
  allAtlasesPot: boolean;
  allAtlasesMipmapped: boolean;
  /** 3D 프리렌더 몬스터 시트(밀도 포함 키). */
  m3dTextures: Array<{ key: string; width: number; height: number }>;
  avgTexelPerCssPx: number;
  bossTexelDensityDpr2: number;
  /** 적재된 전체 텍스처 VRAM(RGBA, 밉맵 POT는 4/3배) MiB. */
  vramMiB: number;
  /** 그중 3D 몬스터 시트 MiB. */
  m3dVramMiB: number;
  /** 전장 시작 호출 → 첫 장면 준비(ms), → 40기 표시 완료(ms). */
  bootMs: number;
  readyMs: number;
  errors: string[];
}

declare global {
  interface Window {
    qaQualityPerf?: {
      game: Phaser.Game;
      controller: Controllers.RunController;
      state: RunState;
      enemyDisplay: typeof EnemyDisplay;
      bootStart: number;
      bootMs: number;
    };
  }
}

for (const profile of PROFILES) {
  const label = { low: '저사양', high: '고사양', phone: '휴대폰 가로', laptop: '노트북' }[profile.name];
  test.describe(`${label} ${profile.width}x${profile.height} DPR${profile.dpr}`, () => {
    test.use({ viewport: { width: profile.width, height: profile.height }, deviceScaleFactor: profile.dpr });
    test(`R6 전장 성능·VRAM·드로우콜 계측(CPU ${profile.cpuRate}배 · 40기+보스 2기)`, async ({ page, context }) => {
      await measure(page, context, profile);
    });
  });
}

async function measure(page: Page, context: BrowserContext, profile: PerfProfile): Promise<void> {
  test.setTimeout(180_000);
  const errors: string[] = [];
  const towerRequests: string[] = [];
  page.on('request', req => {
    if (req.url().includes('/assets/r6/towers/')) towerRequests.push(req.url());
  });
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.route('**/r6-quality-perf-fixture', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html lang="ko" style="margin:0;overflow:hidden"><style>body{margin:0}</style><title>R6 품질·성능 계측</title><div id="field" style="width:${profile.width}px;height:${profile.height}px"></div></html>`,
  }));
  await page.goto('/r6-quality-perf-fixture');

  const regularIds = SPECIES.flatMap(sp => [
    `${sp}-infantry-t2`,
    `${sp}-runner-t2`,
    `${sp}-armored-t2`,
    `${sp}-special-t2`,
  ]) as Array<(typeof ENTITY_IDS)[number]>;
  const bossIds = ['stone-boss-t2', 'machine-boss-t4'] as Array<(typeof ENTITY_IDS)[number]>;

  await page.evaluate(async ({ urls, towerIds, regularIds, bossIds }) => {
    const [content, sessions, run, qaGold, controllers, bridges, field, enemyDisplay] = await Promise.all([
      import(urls.content) as Promise<typeof Content>,
      import(urls.sessions) as Promise<typeof Sessions>,
      import(urls.run) as Promise<typeof Run>,
      import(urls.qaGold) as Promise<typeof QaGold>,
      import(urls.controller) as Promise<typeof Controllers>,
      import(urls.bridge) as Promise<typeof Bridges>,
      import(urls.field) as Promise<typeof Battlefield>,
      import(urls.enemyDisplay) as Promise<typeof EnemyDisplay>,
    ]);
    await content.loadGradeContent(3);
    const session = sessions.localBalanceSession('2.0.0', 3, 'Normal', {
      runId: 'qa-r6-quality-perf',
      playerId: 'qa',
      nickname: '성능 계측',
      seed: 1,
      rankingEligibility: 'personal',
      createdAt: '2026-11-27T00:00:00.000Z',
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
      state.towers.at(-1)!.level = 18;
    }
    if (!run.applyCommand(ctx, state, { type: 'startBattle' }).ok) throw Error('전투 시작 실패');
    const battle = state.battle!;
    battle.intervalTicks = 1;
    while (battle.spawnIndex < battle.spawnList.length) run.advanceTick(ctx, state);

    const templateNormal = state.enemies.find(e => e.kind !== 'boss') ?? state.enemies[0]!;
    const templateBoss = state.enemies.find(e => e.kind === 'boss') ?? state.enemies[0]!;
    const populated: typeof state.enemies = [];
    let nextId = 1000;
    const totalRegular = 38;
    for (let i = 0; i < totalRegular; i++) {
      const entityId = regularIds[i % regularIds.length]!;
      const faction = entityId.split('-')[0] as typeof templateNormal.faction;
      const clone = structuredClone(templateNormal);
      clone.id = nextId++;
      clone.faction = faction;
      clone.entityId = entityId;
      clone.kind = entityId.includes('-armored-') ? 'brute' : entityId.includes('-runner-') ? 'runner' : entityId.includes('-special-') ? 'flyer' : 'walker';
      clone.flying = entityId.startsWith('elf-special-') || entityId.startsWith('machine-special-') || entityId.startsWith('insect-runner-');
      clone.progress = 300 + Math.floor((i * (ctx.path.length * 0.45)) / totalRegular);
      clone.maxHp = clone.hp = 50_000_000;
      clone.alive = true;
      populated.push(clone);
    }
    for (let b = 0; b < bossIds.length; b++) {
      const entityId = bossIds[b]!;
      const faction = entityId.split('-')[0] as typeof templateBoss.faction;
      const clone = structuredClone(templateBoss);
      clone.id = nextId++;
      clone.faction = faction;
      clone.entityId = entityId;
      clone.kind = 'boss';
      clone.flying = false;
      clone.progress = 900 + b * 2200;
      clone.maxHp = clone.hp = 80_000_000;
      clone.alive = true;
      populated.push(clone);
    }
    state.enemies = populated;

    const controller = new controllers.RunController(ctx, state as RunState, { recordOnFinish: false });
    const bridge = new bridges.FieldBridgeHandle(controller);
    const bootStart = performance.now();
    await new Promise<void>(resolve => field.startBattlefield(document.getElementById('field')!, bridge, new AbortController().signal, game => {
      window.qaQualityPerf = { game, controller, state: state as RunState, enemyDisplay, bootStart, bootMs: performance.now() - bootStart };
      resolve();
    }));
  }, {
    towerIds: [...TOWER_IDS],
    regularIds,
    bossIds,
    urls: {
      content: '/src/content/index.ts',
      sessions: '/src/application/balanceSession.ts',
      run: '/src/domain/run.ts',
      qaGold: '/src/application/qaGold.ts',
      controller: '/src/application/RunController.ts',
      bridge: '/src/game/bridge.ts',
      field: '/src/game/battlefieldGame.ts',
      enemyDisplay: '/src/game/r6/enemyDisplay.ts',
    },
  });

  // 웨이브 개체(+대장 호위)가 모두 3D인 종족은 옛 Spine 아틀라스를 싣지 않는다(색인 JSON은 Vite가 읽으므로 페이지에서 계산).
  const { spineSpecies, m3dCount } = await page.evaluate(async ({ url, ids, species }) => {
    const m3d = await import(url) as typeof Monsters3d;
    const plans = species.map(sp => ({ sp, plan: m3d.monster3dWavePlan(sp, ids.filter(id => id.startsWith(`${sp}-`))) }));
    return { spineSpecies: plans.filter(p => !p.plan.skipSpine).map(p => p.sp), m3dCount: new Set(plans.flatMap(p => p.plan.load3d)).size };
  }, { url: '/src/game/r6/monsters3d.ts', ids: [...regularIds, ...bossIds] as string[], species: [...SPECIES] as string[] });

  // Spine이 필요한 종족 아틀라스와 40기 적 객체(3D 시트 또는 Spine)가 모두 준비될 때까지 대기
  await expect.poll(() => page.evaluate(() => {
    const qp = window.qaQualityPerf;
    if (!qp) return { spines: 0, atlases: 0 };
    const scene = qp.game.scene.getScene('battle');
    const spines = qp.state.enemies.filter(e => scene?.children.getByName(`r6:enemy:${e.id}`)).length;
    const atlases = qp.game.textures.getTextureKeys().filter(k => k.startsWith('r6.atlas.') && k.endsWith('.webp') && !k.includes('g2-walker')).length;
    return { spines, atlases };
  }), { timeout: 30_000 }).toEqual({ spines: 40, atlases: spineSpecies.length });
  const readyMs = await page.evaluate(() => performance.now() - window.qaQualityPerf!.bootStart);

  // 전투 시계를 돌리기 전 같은 배치에서 기기 픽셀로 보관한다. 캡처 비용은 진입·프레임 시간에서 제외한다.
  mkdirSync(OUT_DIR, { recursive: true });
  const capture = `${OUT_DIR}/latest-${profile.name}.png`;
  await page.screenshot({ path: capture, scale: 'device' });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuRate });

  const raw = await page.evaluate(({ speciesList }) => new Promise<Omit<QualityPerfReport, 'timestamp' | 'viewport' | 'cpuRate' | 'errors' | 'bootMs' | 'readyMs'>>(resolve => {
    const { game, controller, state, enemyDisplay } = window.qaQualityPerf!;
    const scene = game.scene.getScene('battle');
    const renderer = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    const { gl } = renderer;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const isPot = (n: number) => n > 0 && (n & (n - 1)) === 0;

    // 아틀라스 WebGL 필터·POT 여부 검사
    const atlases: AtlasCheck[] = [];
    for (const sp of speciesList) {
      const key = `r6.atlas.${sp}!${sp}.webp`;
      const tex = game.textures.exists(key) ? game.textures.get(key) : null;
      const src = tex?.source?.[0];
      const glTex = src?.glTexture as { webGLTexture?: WebGLTexture; minFilter?: number; magFilter?: number } | undefined;
      const width = src?.width ?? 0;
      const height = src?.height ?? 0;
      let minFilter = 0;
      let magFilter = 0;
      if (glTex?.webGLTexture) {
        gl.bindTexture(gl.TEXTURE_2D, glTex.webGLTexture);
        minFilter = Number(gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER));
        magFilter = Number(gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER));
      }
      atlases.push({
        key,
        species: sp,
        width,
        height,
        isPot: isPot(width) && isPot(height),
        minFilter,
        magFilter,
        // WebGL: NEAREST_MIPMAP_NEAREST(9984) ~ LINEAR_MIPMAP_LINEAR(9987)
        mipmapped: minFilter >= 9984 && minFilter <= 9987,
      });
    }

    // 대표 적·보스 텍셀 밀도 계측(슬롯 ppu / (표시 배율 × 카메라 줌))
    type SpineAtt = { scaleY?: number };
    type SpineObjLike = {
      scaleY?: number;
      skeleton?: {
        slots?: Array<{
          data?: { name?: string };
          pose?: { attachment?: SpineAtt | null };
          getAttachment?: () => SpineAtt | null;
        }>;
      };
    };
    const readPpu = (obj: SpineObjLike, preferredSlots: readonly string[]): number => {
      const slots = obj.skeleton?.slots ?? [];
      for (const name of preferredSlots) {
        const slot = slots.find(s => s.data?.name === name);
        const att = slot?.getAttachment?.() ?? slot?.pose?.attachment;
        if (att && typeof att.scaleY === 'number' && att.scaleY > 0) return 1 / att.scaleY;
      }
      for (const slot of slots) {
        const att = slot.getAttachment?.() ?? slot.pose?.attachment;
        if (att && typeof att.scaleY === 'number' && att.scaleY > 0) return 1 / att.scaleY;
      }
      return 3;
    };
    const densities: number[] = [];
    const bossDensitiesDpr2: number[] = [];
    const zoom = scene.cameras.main.zoom * scene.scale.zoom;
    // 3D 프리렌더 시트는 스켈레톤이 없다: 그림 1px이 곧 1 texel이므로 화면 배율의 역수가 텍셀 밀도다.
    const ppuOf = (obj: SpineObjLike, slots: readonly string[]) => (obj.skeleton ? readPpu(obj, slots) : 1);
    const zDpr2 = Math.min((1031 * 2) / 730, (646 * 2) / 454);
    // 적재된 텍스처 VRAM: RGBA 4바이트, 밉맵이 있는 POT 텍스처는 4/3배.
    const textures: QualityPerfReport['textures'] = [];
    const groupMiB = { terrain: 0, tower: 0, monster: 0, vfx: 0, ui: 0, other: 0 };
    const groupOf = (key: string): TextureGroup => {
      if (/^r6\.(ground|map|gate)\b/.test(key)) return 'terrain';
      if (key.startsWith('r6.sheet.')) return 'tower';
      if (/^r6\.(m3d|atlas)\./.test(key)) return 'monster';
      if (/^r6\.vfx/.test(key)) return 'vfx';
      if (/^(badge|ui|r6\.ui)\./.test(key)) return 'ui';
      return 'other';
    };
    const displayedKeys = [...new Set(scene.children.list
      .filter(obj => /^r6:(tower|enemy):/.test(obj.name))
      .map(obj => (obj as Phaser.GameObjects.Image).texture?.key).filter(Boolean))];
    let vram = 0;
    let m3dVram = 0;
    for (const key of game.textures.getTextureKeys()) {
      for (const src of game.textures.get(key).source) {
        const w = src.width;
        const h = src.height;
        const bytes = w * h * 4 * (isPot(w) && isPot(h) && src.isRenderTexture !== true ? 4 / 3 : 1);
        const group = groupOf(key);
        textures.push({ key, group, width: w, height: h, bytes });
        groupMiB[group] += bytes / 2 ** 20;
        vram += bytes;
        if (key.startsWith('r6.m3d.')) m3dVram += bytes;
      }
    }
    for (const e of state.enemies) {
      const obj = scene.children.getByName(`r6:enemy:${e.id}`) as SpineObjLike | undefined;
      if (!obj || !obj.scaleY || obj.scaleY <= 0) continue;
      if (densities.length < 10) {
        const ppu = ppuOf(obj, ['body', 'head']);
        densities.push(ppu / (Math.abs(obj.scaleY) * zoom));
      }
      if (e.kind === 'boss') {
        const bossPpu = ppuOf(obj, ['head', 'body']);
        bossDensitiesDpr2.push(bossPpu / (Math.abs(obj.scaleY) * zDpr2));
      }
    }
    const avgTexelPerCssPx = densities.length
      ? Number((densities.reduce((a, b) => a + b, 0) / densities.length).toFixed(2))
      : 0;
    const bossTexelDensityDpr2 = bossDensitiesDpr2.length
      ? Number((bossDensitiesDpr2.reduce((a, b) => a + b, 0) / bossDensitiesDpr2.length).toFixed(3))
      : 0;

    const intervals: number[] = [];
    const meshCounts: number[] = [];
    const qualityLevels = new Set<number>();
    let start = 0;
    let last = 0;
    enemyDisplay.resetR6PerfCounters();

    const onPreRender = () => {
      enemyDisplay.resetR6PerfCounters();
    };
    const onPostRender = () => {
      const now = performance.now();
      const calls = enemyDisplay.r6PerfCounters.renderMeshCalls;
      if (!start) {
        start = last = now;
        return;
      }
      intervals.push(now - last);
      meshCounts.push(calls);
      last = now;
      qualityLevels.add(controller.renderQuality.current);
      if (now - start < 6000) return;

      game.events.off('prerender', onPreRender);
      game.events.off('postrender', onPostRender);
      controller.stop();

      const sorted = intervals.toSorted((a, b) => a - b);
      const totalMesh = meshCounts.reduce((a, b) => a + b, 0);
      resolve({
        canvas: { width: game.canvas.width, height: game.canvas.height },
        textures, groupMiB, displayedKeys,
        renderer: String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)),
        enemies: state.enemies.length,
        bosses: state.enemies.filter(e => e.kind === 'boss').length,
        towers: state.towers.length,
        frames: intervals.length,
        elapsedMs: Number((now - start).toFixed(1)),
        fps: Number(((intervals.length * 1000) / (now - start)).toFixed(2)),
        p95Ms: Number(sorted[Math.ceil(sorted.length * 0.95) - 1]!.toFixed(2)),
        maxMs: Number(sorted.at(-1)!.toFixed(2)),
        over50Ms: intervals.filter(ms => ms > 50).length,
        over100Ms: intervals.filter(ms => ms > 100).length,
        avgRenderMeshPerFrame: Number((totalMesh / Math.max(1, meshCounts.length)).toFixed(1)),
        maxRenderMeshPerFrame: Math.max(0, ...meshCounts),
        qualityLevels: [...qualityLevels],
        atlases,
        allAtlasesPot: atlases.every(a => a.isPot),
        allAtlasesMipmapped: atlases.every(a => a.mipmapped),
        m3dTextures: game.textures.getTextureKeys().filter(k => k.startsWith('r6.m3d.')).map(key => {
          const src = game.textures.get(key).source[0];
          return { key, width: src?.width ?? 0, height: src?.height ?? 0 };
        }),
        avgTexelPerCssPx,
        bossTexelDensityDpr2,
        vramMiB: Number((vram / 2 ** 20).toFixed(1)),
        m3dVramMiB: Number((m3dVram / 2 ** 20).toFixed(1)),
      });
    };

    game.events.on('prerender', onPreRender);
    game.events.on('postrender', onPostRender);
    controller.start();
  }), { speciesList: spineSpecies });

  const report: QualityPerfReport = {
    timestamp: new Date().toISOString(),
    viewport: { width: profile.width, height: profile.height, dpr: profile.dpr },
    cpuRate: profile.cpuRate,
    errors,
    bootMs: Number((await page.evaluate(() => window.qaQualityPerf!.bootMs)).toFixed(0)),
    readyMs: Number(readyMs.toFixed(0)),
    ...raw,
  };

  writeFileSync(`${OUT_DIR}/latest-${profile.name}.json`, JSON.stringify(report, null, 2));
  if (process.env.R6_PERF_SAVE_BASELINE === '1') {
    copyFileSync(capture, `${OUT_DIR}/baseline-${profile.name}.png`);
    copyFileSync(`${OUT_DIR}/latest-${profile.name}.json`, `${OUT_DIR}/baseline-${profile.name}.json`);
  }

  console.log(
    `[Q-Perf ${profile.name}] ${report.fps}fps · p95=${report.p95Ms}ms · >50ms=${report.over50Ms} · >100ms=${report.over100Ms} · renderMesh=${report.avgRenderMeshPerFrame}/frame · texel=${report.avgTexelPerCssPx} · bossDpr2=${report.bossTexelDensityDpr2} · POT=${report.allAtlasesPot} · Mipmap=${report.allAtlasesMipmapped} · Spine종족=${report.atlases.length} · 3D시트=${report.m3dTextures.length} · VRAM=${report.vramMiB}MiB(3D ${report.m3dVramMiB}) · 진입=${report.bootMs}/${report.readyMs}ms · Q=${JSON.stringify(report.qualityLevels)}`,
  );

  expect(ENTITY_IDS.length).toBe(100);
  expect(report.errors).toEqual([]);
  expect(report.enemies).toBe(40);
  expect(report.bosses).toBe(2);
  expect(report.frames).toBeGreaterThan(30);
  expect(report.canvas).toEqual({ width: profile.width * profile.dpr, height: profile.height * profile.dpr });
  expect(towerRequests.filter(url => url.includes('-lv20-'))).toEqual([]);
  for (const id of TOWER_IDS) {
    const suffix = profile.dpr === 1 ? '2x' : '3x';
    expect(report.displayedKeys).toContain(`r6.sheet.${id}-bodies.${suffix}`);
    expect(report.displayedKeys).toContain(`r6.sheet.${id}-lv18-heads.${suffix}`);
  }
  if (profile.dpr >= 2) {
    expect(report.displayedKeys.some(key => key.startsWith('r6.m3d.') && key.endsWith(profile.name === 'phone' ? '.md' : '.hi'))).toBe(true);
  }
  if (profile.name === 'high') await checkTowerPixels(page, towerRequests);
  expect(report.atlases).toHaveLength(spineSpecies.length);
  // 3D 종족만 옛 Spine을 건너뛰었는지: 3D 시트는 웨이브의 3D 개체 수만큼 실려 있어야 한다.
  expect(report.m3dTextures.length).toBeGreaterThanOrEqual(m3dCount);

  // VRAM 예산은 기기와 무관한 적재량이라 항상 강제한다.
  const totalBytes = report.textures.reduce((sum, t) => sum + t.bytes, 0);
  expect(totalBytes / 2 ** 20, `전장 VRAM ${profile.maxVramMiB}MiB 이하`).toBeLessThanOrEqual(profile.maxVramMiB);
  expect(report.m3dVramMiB, '3D 몬스터 웨이브 VRAM 160MiB 이하').toBeLessThanOrEqual(160);

  if (process.env.R6_PERF_STRICT === '1') {
    expect(report.allAtlasesPot, '모든 종족 아틀라스 POT 규격').toBe(true);
    expect(report.allAtlasesMipmapped, '모든 종족 아틀라스 MipMapLinear 활성화').toBe(true);
    expect(report.over100Ms, '100ms 이상 프레임 스파이크 0회').toBe(0);
    expect(report.avgRenderMeshPerFrame, '4방위 아웃라인 적용 평균 renderMesh').toBeLessThanOrEqual(1600);
    expect(report.fps, `CPU ${profile.cpuRate}배 ${profile.minFps}fps 이상`).toBeGreaterThanOrEqual(profile.minFps);
  }
}


/** 계측 뒤 원본 WebP와 Phaser 프레임을 원래 칸에 복원한 RGBA를 비교한다. 비어 있는 마지막 칸은 제외한다. */
async function checkTowerPixels(page: Page, urls: string[]) {
  const result = await page.evaluate(async requests => {
    const { textures } = window.qaQualityPerf!.game;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let frames = 0;
    const mismatches: string[] = [];
    for (const key of textures.getTextureKeys()) {
      if (!key.startsWith('r6.sheet.') || !/\.[23]x$/.test(key)) continue;
      const texture = textures.get(key);
      const file = key.slice('r6.sheet.'.length).replace('.', '-') + '.webp';
      const image = new Image();
      image.src = requests.find(url => url.endsWith('/' + file))!;
      await image.decode();
      canvas.width = image.width;
      canvas.height = image.height;
      ctx.drawImage(image, 0, 0);
      const original = ctx.getImageData(0, 0, image.width, image.height).data;
      ctx.clearRect(0, 0, image.width, image.height);
      const names = texture.getFrameNames();
      for (const name of names) {
        const f = texture.get(name);
        const left = (Number(name) * f.realWidth) % image.width;
        const top = Math.floor(Number(name) * f.realWidth / image.width) * f.realHeight;
        ctx.drawImage(f.source.image as HTMLCanvasElement, f.cutX, f.cutY, f.cutWidth, f.cutHeight,
          left + f.x, top + f.y, f.cutWidth, f.cutHeight);
        frames++;
      }
      const restored = ctx.getImageData(0, 0, image.width, image.height).data;
      const first = texture.get(0);
      const bytes = first.realWidth * first.realHeight * names.length * 4;
      for (let i = 0; i < bytes; i++) {
        if (original[i] !== restored[i]) {
          mismatches.push(key);
          break;
        }
      }
    }
    return { frames, mismatches };
  }, urls);
  console.log(`[Q-Perf] 타워 ${result.frames}프레임 원본 대조 · 불일치 ${result.mismatches.length}장`);
  expect(result.frames).toBeGreaterThan(600);
  expect(result.mismatches).toEqual([]);
}
