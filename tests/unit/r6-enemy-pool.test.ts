import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({
  default: {
    TintModes: { MULTIPLY: 0, FILL: 1, ADD: 2 },
    Math: { Vector2: class { constructor(public x: number, public y: number) {} } },
  },
}));

import { localBalanceSession } from '../../src/application/balanceSession';
import { loadGradeContent } from '../../src/content';
import type { EntityId, Species } from '../../src/contracts/balanceV2';
import type { Enemy, RunState } from '../../src/domain/types';
import { EnemyLayer } from '../../src/game/layers/EnemyLayer';
import type { LayerContext } from '../../src/game/layers/shared';
import { R6BattleAssets } from '../../src/game/r6/BattleAssets';
import { r6ManifestSchema } from '../../src/game/r6/manifest';
import { threatGlowPasses } from '../../src/game/r6/glowCues';

await loadGradeContent(3);

function makeMockGraphics() {
  const g = {
    setDepth: vi.fn(() => g),
    clear: vi.fn(() => g),
    fillStyle: vi.fn(() => g),
    fillEllipse: vi.fn(() => g),
    lineStyle: vi.fn(() => g),
    strokeEllipse: vi.fn(() => g),
    fillRoundedRect: vi.fn(() => g),
    fillTriangle: vi.fn(() => g),
    fillRect: vi.fn(() => g),
    lineBetween: vi.fn(() => g),
    strokeCircle: vi.fn(() => g),
    fillCircle: vi.fn(() => g),
  };
  return g;
}

function makeFakeSpine(dataKey: string) {
  let currentSkin = 'T1';
  const track0 = { trackTime: 0, timeScale: 1 };
  const mesh = {
    x: 0,
    y: 0,
    tint: 0xffffff,
    tint2: 0x000000,
    tintMode: 0,
    alpha: 1,
    setTint(v: number) { this.tint = v; return this; },
    setTint2(v: number) { this.tint2 = v; return this; },
    setTintMode(v: number) { this.tintMode = v; return this; },
  };
  const backend = {
    type: 'phaser',
    renderMeshCalls: [] as Array<{ tint: number; tintMode: number; x: number; y: number }>,
    renderMesh(_renderer: unknown, m: typeof mesh, _base: unknown, currentCtx: unknown) {
      backend.renderMeshCalls.push({ tint: m.tint, tintMode: m.tintMode, x: m.x, y: m.y });
      return currentCtx;
    },
  };
  const spine: Record<string, unknown> = {
    scene: true,
    name: '',
    visible: true,
    active: true,
    alpha: 1,
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    depth: 0,
    destroyed: false,
    addToUpdateListCalls: 0,
    updatePoseCalls: 0,
    setName(n: string) { spine.name = n; return spine; },
    setVisible(v: boolean) { spine.visible = v; return spine; },
    setActive(v: boolean) { spine.active = v; return spine; },
    setAlpha(a: number) { spine.alpha = a; return spine; },
    setRotation() { return spine; },
    setScale(sx: number, sy?: number) { spine.scaleX = sx; spine.scaleY = sy ?? sx; return spine; },
    setPosition(x: number, y: number) { spine.x = x; spine.y = y; return spine; },
    setDepth(d: number) { spine.depth = d; return spine; },
    removeFromUpdateList() { return spine; },
    addToUpdateList() { spine.addToUpdateListCalls = Number(spine.addToUpdateListCalls) + 1; return spine; },
    updatePose() { spine.updatePoseCalls = Number(spine.updatePoseCalls) + 1; },
    destroy() { spine.destroyed = true; spine.scene = null; },
    rendererBackend: backend,
    renderWebGL(_renderer: unknown, _src: unknown, drawingCtx: unknown) {
      backend.renderMesh(_renderer, mesh, drawingCtx, drawingCtx);
    },
    skeleton: {
      data: {
        key: dataKey,
        findSkin: () => true,
        findAnimation: (name: string) => (name === 'fall' ? { duration: 0.4 } : name === 'walk' || name === 'hit' ? { duration: 0.3 } : null),
      },
      setSkin(s: string) { currentSkin = s; },
      setupPoseSlots() {},
      setupPose() {},
      getBoundsRect: () => ({ x: -12, y: -32, width: 24, height: 32 }),
    },
    animationState: {
      timeScale: 1,
      clearTracks() {},
      setAnimation: () => track0,
      addEmptyAnimation: () => {},
      getTrack: () => track0,
    },
    getSkin: () => currentSkin,
  };
  spine._renderSteps = [spine.renderWebGL];
  return { spine, backend };
}

function makeTestHarness(species: Species, entityId: EntityId) {
  const session = localBalanceSession('2.0.0', 3, 'Normal', {
    runId: 'pool-test',
    playerId: 'qa',
    nickname: '풀테스트',
    seed: 1,
    rankingEligibility: 'personal',
    createdAt: '2026-12-01T00:00:00.000Z',
  });
  if (session.version !== '2.0.0') throw new Error('R6 세션 생성 실패');
  const { ctx, state } = session;
  const createdSpines: Array<ReturnType<typeof makeFakeSpine>> = [];
  const tweensAdd = vi.fn();
  const time = { now: 1000 };
  const worldView = { x: -500, y: -500, right: 2000, bottom: 2000, width: 2500, height: 2500 };

  const scene = {
    sys: { isActive: () => true },
    time,
    scale: { zoom: 1 },
    cameras: { main: { zoom: 1, width: 1366, height: 768, worldView, shake: vi.fn(), shakeEffect: { isRunning: false, reset: vi.fn() } } },
    tweens: { add: tweensAdd },
    textures: { exists: () => false },
    add: {
      graphics: () => makeMockGraphics(),
      image: () => {
        const img: Record<string, unknown> = {
          setOrigin: () => img,
          setDisplaySize: () => img,
          setTexture: () => img,
          setPosition: () => img,
          setFlipX: () => img,
          setDepth: () => img,
          setAlpha: () => img,
          setVisible: () => img,
          destroy: vi.fn(),
        };
        return img;
      },
      spine: (_x: number, _y: number, dataKey: string) => {
        const item = makeFakeSpine(dataKey);
        createdSpines.push(item);
        return item.spine;
      },
    },
    spine: {
      getSkeletonData: (dataKey: string) => ({
        key: dataKey,
        findSkin: () => true,
        findAnimation: (name: string) => (name === 'fall' ? { duration: 0.4 } : name === 'walk' || name === 'hit' ? { duration: 0.3 } : null),
      }),
    },
  };

  let lightTheme = false;
  let quality = 0;
  const controller = {
    ctx,
    state: state as RunState,
    renderQuality: { get current() { return quality; }, set current(q: number) { quality = q; } },
  };
  const bridge = {
    controller,
    reducedMotion: false,
    colorblind: false,
    get lightTheme() { return lightTheme; },
    set lightTheme(v: boolean) { lightTheme = v; },
  } as unknown as LayerContext['bridge'];

  const layerCtx: LayerContext = {
    scene: scene as unknown as Phaser.Scene,
    bridge,
    projected: true,
  };

  const assets = {
    revision: 1,
    mapMeta: null,
    // 이 시험은 Spine 경로를 본다: 3D 프리렌더 시트는 없다고 둔다.
    hasModel3d: () => false,
    enemyModel3d: () => null,
    enemyArt: (enemy: { faction: string; entityId?: string }) => ({
      data: `r6.rig.${enemy.faction}-infantry`,
      atlas: `r6.atlas.${enemy.faction}`,
      skin: enemy.entityId?.endsWith('-t2') ? 'T2' : 'T1',
      rig: { file: `${enemy.faction}/${enemy.faction}-infantry.json`, scale: 1, walk: 'walk', hit: 'hit', fall: 'fall', stridePx: 32 },
      scale: 1,
    }),
  } as unknown as R6BattleAssets;

  const baseEnemy: Enemy = {
    id: 1,
    kind: 'walker',
    faction: species,
    entityId,
    bossTier: null,
    derived: false,
    flying: false,
    groundedUntilTick: 0,
    elite: null,
    hp: 100,
    maxHp: 100,
    progress: 500,
    moveRem: 0,
    speedBP: 10000,
    physicalResistBP: 0,
    magicResistBP: 0,
    slows: [],
    stunUntilTick: 0,
    stunTicksUsed: 0,
    burns: [],
    burnNextTick: null,
    burnRemainder: 0,
    vulns: [],
    shreds: [],
    knockbackUsed: 0,
    boss: null,
    alive: true,
  };

  return { state: state as RunState, scene, worldView, bridge, layerCtx, assets, baseEnemy, createdSpines, tweensAdd, time };
}

describe('R6 SpineRigPool·통합 낙하 루프·뷰포트 컬링·아틀라스 LRU', () => {
  it('처치된 스파인 객체를 통합 루프로 페이드 후 풀에 반환하고 새 적에게 WeakMap 훅으로 재사용한다', () => {
    const h = makeTestHarness('machine', 'machine-infantry-t1');
    const layer = new EnemyLayer(h.layerCtx, h.assets);
    h.state.enemies = [{ ...h.baseEnemy, id: 1, entityId: 'machine-infantry-t1' }];
    layer.advance(h.state);
    layer.sync(h.state, 1000, 1, 16);

    expect(h.createdSpines).toHaveLength(1);
    expect(h.createdSpines[0]!.spine.name).toBe('r6:enemy:1');

    // onKill은 addToUpdateList/tweens.add 없이 통합 낙하 배열로 넘긴다
    layer.onKill(1);
    expect(h.createdSpines[0]!.spine.addToUpdateListCalls).toBe(0);
    expect(h.tweensAdd).not.toHaveBeenCalled();
    expect(h.createdSpines[0]!.spine.name).toBe('r6:fallen:1');

    // Q0(33.3ms 스로틀) 경과 및 400ms 낙하 완료 시 풀 반환
    h.state.enemies = [];
    for (let t = 0; t < 5; t++) {
      h.time.now += 100;
      layer.sync(h.state, h.time.now, 1, 100);
    }
    expect(layer.pooledSpineCount).toBe(1);
    expect(h.createdSpines[0]!.spine.name).toBe('r6:pool:r6.rig.machine-infantry');
    expect(h.createdSpines[0]!.spine.visible).toBe(false);
    expect(h.createdSpines[0]!.spine.destroyed).toBe(false);

    // 같은 리그 다른 스킨/엔티티(보스 형태)로 재스폰 시 새 spine을 할당하지 않고 재사용하며 WeakMap 훅이 최신 entityId를 본다
    h.state.enemies = [{ ...h.baseEnemy, id: 2, faction: 'machine', entityId: 'machine-boss-t2' }];
    layer.advance(h.state);
    layer.sync(h.state, 1600, 1, 16);
    expect(h.createdSpines).toHaveLength(1);
    expect(layer.pooledSpineCount).toBe(0);
    expect(h.createdSpines[0]!.spine.name).toBe('r6:enemy:2');

    // 훅은 이중 래핑되지 않고 WeakMap에서 갱신된 entityId(stone-special-t1 -> 아웃라인 오프)를 읽는다
    h.state.enemies = [{ ...h.baseEnemy, id: 2, faction: 'stone', entityId: 'stone-special-t1' }];
    h.createdSpines[0]!.backend.renderMeshCalls.length = 0;
    const sp = h.createdSpines[0]!.spine;
    expect(sp.name).toBe('r6:enemy:2');
    // entityId가 stone-special-t1로 바뀌었는지 별도 스폰에서 확인(machine-infantry-t1은 은회 아웃라인 on=5회, stone-special-t1은 off=1회)
    layer.onKill(2);
    h.state.enemies = [];
    for (let t = 0; t < 5; t++) {
      h.time.now += 100;
      layer.sync(h.state, h.time.now, 1, 100);
    }
    const assetsStone = {
      ...h.assets,
      enemyArt: () => ({
        data: 'r6.rig.machine-infantry',
        atlas: 'r6.atlas.machine',
        skin: 'T1',
        rig: { file: 'machine/machine-infantry.json', scale: 1, walk: 'walk', hit: 'hit', fall: 'fall', stridePx: 32 },
        scale: 1,
      }),
    } as unknown as R6BattleAssets;
    void assetsStone;
    // 풀링된 stone-special-t1 아이디로 재취득 시 아웃라인(4방위 4회)은 off여야 한다.
    // 모든 적에 붙는 진격 테두리 빛(품질 0 겹 수)은 따로 더해진다: 본체 1회 + 빛 겹.
    // 아웃라인이 잘못 켜지면 여기에 4회가 더해져 실패한다.
    h.state.enemies = [{ ...h.baseEnemy, id: 3, faction: 'machine', entityId: 'stone-special-t1' }];
    layer.advance(h.state);
    layer.sync(h.state, 2200, 1, 16);
    h.createdSpines[0]!.backend.renderMeshCalls.length = 0;
    (sp.renderWebGL as (...args: unknown[]) => void).call(sp, { renderNodes: { finishBatch: vi.fn() } }, sp, { camera: { zoom: 1 }, beginDraw: vi.fn() }, undefined, undefined, undefined, 0);
    expect(h.createdSpines[0]!.backend.renderMeshCalls).toHaveLength(1 + threatGlowPasses(0).length);
  });

  it('evictSpecies가 풀·낙하 스파인 중 해당 종족만 파기하고 다른 종족은 보존한다', () => {
    const h = makeTestHarness('elf', 'elf-infantry-t1');
    const layer = new EnemyLayer(h.layerCtx, h.assets);
    h.state.enemies = [
      { ...h.baseEnemy, id: 1, faction: 'elf', entityId: 'elf-infantry-t1' },
      { ...h.baseEnemy, id: 2, faction: 'human', entityId: 'human-infantry-t1' },
    ];
    layer.advance(h.state);
    layer.sync(h.state, 1000, 1, 16);

    // 두 기 모두 사라져 풀로 반환
    h.state.enemies = [];
    layer.sync(h.state, 1016, 1, 16);
    expect(layer.pooledSpineCount).toBe(2);

    layer.evictSpecies('elf');
    expect(layer.pooledSpineCount).toBe(1);
    expect(h.createdSpines[0]!.spine.destroyed).toBe(true);
    expect(h.createdSpines[1]!.spine.destroyed).toBe(false);
  });

  it('카메라 worldView + 96px 바깥 적은 visible=false로 컬링되고 updatePose가 건너뛰어진다', () => {
    const h = makeTestHarness('human', 'human-infantry-t1');
    const layer = new EnemyLayer(h.layerCtx, h.assets);
    h.state.enemies = [{ ...h.baseEnemy, id: 1 }];
    layer.advance(h.state);
    layer.sync(h.state, 1000, 1, 16);
    const beforeCalls = Number(h.createdSpines[0]!.spine.updatePoseCalls);

    // 카메라를 멀리 이동시켜 뷰포트 + 96px 바깥으로 격리
    h.worldView.x = 5000;
    h.worldView.right = 5800;
    h.worldView.y = 5000;
    h.worldView.bottom = 5600;
    layer.sync(h.state, 1016, 1, 16);
    expect(h.createdSpines[0]!.spine.visible).toBe(false);
    expect(Number(h.createdSpines[0]!.spine.updatePoseCalls)).toBe(beforeCalls);
  });

  it('BattleAssets.evictUnusedSpecies가 maxCached=3을 넘은 미사용 종족을 LRU 순으로 회수한다', () => {
    const rawManifest = JSON.parse(readFileSync(resolve(process.cwd(), 'public/assets/r6/manifest-v2.json'), 'utf8'));
    const manifest = r6ManifestSchema.parse(rawManifest);
    const removedTexts: string[] = [];
    const removedJsons: string[] = [];
    const removedTextures: string[] = [];
    const loadedAtlases: string[] = [];
    const existingTextures = new Set<string>();

    const mockScene = {
      load: {
        on: vi.fn(),
        once: vi.fn(),
        isLoading: () => false,
        start: vi.fn(),
        spineAtlas: (key: string) => {
          loadedAtlases.push(key);
          existingTextures.add(`${key}!${key.replace('r6.atlas.', '')}.webp`);
        },
        spineSkeleton: vi.fn(),
      },
      cache: {
        text: { exists: () => true, remove: (k: string) => removedTexts.push(k) },
        json: { exists: () => true, remove: (k: string) => removedJsons.push(k), get: () => undefined },
      },
      textures: {
        exists: (k: string) => existingTextures.has(k),
        getTextureKeys: () => [...existingTextures],
        remove: (k: string) => { existingTextures.delete(k); removedTextures.push(k); },
      },
      spine: {
        atlasCache: { remove: vi.fn() },
        skeletonDataCache: { remove: vi.fn() },
      },
    } as unknown as Phaser.Scene;

    const assets = new R6BattleAssets(mockScene, () => false);
    assets.manifest = manifest;
    const session = localBalanceSession('2.0.0', 3, 'Normal', {
      runId: 'lru-test',
      playerId: 'qa',
      nickname: 'LRU',
      seed: 1,
      rankingEligibility: 'personal',
      createdAt: '2026-12-01T00:00:00.000Z',
    });
    if (session.version !== '2.0.0') throw new Error('세션 실패');
    const { ctx, state } = session;
    const fakeState = state as RunState;
    fakeState.phase = 'BATTLE';

    // 순서대로 elf → human → machine → stone 로드
    for (const sp of ['elf', 'human', 'machine', 'stone'] as const) {
      fakeState.enemies = [{ id: 1, faction: sp, kind: 'walker', alive: true, hp: 10, maxHp: 10 } as unknown as RunState['enemies'][number]];
      fakeState.battle = { spawnList: [] } as unknown as RunState['battle'];
      assets.prepareWave(ctx, fakeState);
    }
    expect(loadedAtlases.filter(k => k.startsWith('r6.atlas.'))).toContain('r6.atlas.elf');

    const beforeEvict: Species[] = [];
    const evicted = assets.evictUnusedSpecies(new Set<Species>(['stone']), 3, sp => beforeEvict.push(sp));
    expect(evicted).toEqual(['elf']);
    expect(beforeEvict).toEqual(['elf']);
    expect(removedTexts).toContain('r6.atlas.elf');
    expect(removedTextures.some(k => k.startsWith('r6.atlas.elf!'))).toBe(true);
    expect(removedJsons.length).toBeGreaterThan(0);

    // 회수된 elf가 다시 등장하면 requested가 비워져 재로드를 큐에 올린다
    loadedAtlases.length = 0;
    fakeState.enemies = [{ id: 2, faction: 'elf', kind: 'walker', alive: true, hp: 10, maxHp: 10 } as unknown as RunState['enemies'][number]];
    assets.prepareWave(ctx, fakeState);
    expect(loadedAtlases).toContain('r6.atlas.elf');

    // 활성 종족은 maxCached=1이어도 절대 회수되지 않는다
    const protectedEvict = assets.evictUnusedSpecies(new Set<Species>(['elf', 'stone']), 1);
    expect(protectedEvict).not.toContain('elf');
    expect(protectedEvict).not.toContain('stone');

    // 같은 종족 안에서 바뀐 시트는 쓰러짐이 끝난 뒤 해제하고, 종족 퇴출 때는 남은 시트도 해제한다.
    const old = 'r6.m3d.elf-infantry-t1.lo', current = 'r6.m3d.elf-runner-t2.lo';
    existingTextures.add(old);
    existingTextures.add(current);
    fakeState.enemies[0]!.entityId = 'elf-infantry-t1';
    assets.prepareWave(ctx, fakeState);
    fakeState.enemies[0]!.entityId = 'elf-runner-t2';
    assets.prepareWave(ctx, fakeState);
    assets.updateModels(key => key === old);
    expect(existingTextures.has(old)).toBe(true);
    assets.updateModels(() => false);
    expect(existingTextures.has(old)).toBe(false);
    expect(existingTextures.has(current)).toBe(true);
    // retired 상태로 남아 있는 3D 시트도 evictUnusedSpecies 호출 시 즉시 textures.remove 된다.
    const retiredLeftover = 'r6.m3d.elf-armored-t1.lo';
    existingTextures.add(retiredLeftover);
    fakeState.enemies[0]!.entityId = 'elf-armored-t1';
    assets.prepareWave(ctx, fakeState);
    fakeState.enemies[0]!.entityId = 'elf-runner-t2';
    assets.prepareWave(ctx, fakeState);
    assets.evictUnusedSpecies(new Set(), 0);
    expect(existingTextures.has(current)).toBe(false);
    expect(existingTextures.has(retiredLeftover)).toBe(false);
  });

  it('3D 몬스터 이미지를 풀로 재사용하고 evictSpecies 때 해당 종족 풀 슬롯만 파기한다', () => {
    const h = makeTestHarness('elf', 'elf-infantry-t1');
    const createdM3d: Array<Record<string, unknown>> = [];
    h.scene.add.image = (_x?: number, _y?: number, key?: string) => {
      const img: Record<string, unknown> = {
        key,
        name: '',
        visible: true,
        active: true,
        alpha: 1,
        destroyed: false,
        texture: { key: key ?? '' },
        setOrigin: () => img,
        setDisplaySize: () => img,
        setScale: () => img,
        setTexture: (k: string) => { img.key = k; img.texture = { key: k }; return img; },
        setFrame: () => img,
        setPosition: () => img,
        setFlipX: () => img,
        setDepth: () => img,
        setAlpha: (a: number) => { img.alpha = a; return img; },
        setRotation: () => img,
        setTint: () => img,
        setTintMode: () => img,
        clearTint: () => img,
        setName: (n: string) => { img.name = n; return img; },
        setVisible: (v: boolean) => { img.visible = v; return img; },
        setActive: (v: boolean) => { img.active = v; return img; },
        destroy: vi.fn(() => { img.destroyed = true; }),
      };
      if (typeof key === 'string' && key.startsWith('r6.m3d.')) createdM3d.push(img);
      return img;
    };
    const m3dMeta = {
      fps: 30,
      frames: { walk: 12, hit: 6, fall: 11 },
      origin: { move: [0.5, 0.85], fall: [0.5, 0.85] },
      bodyHeight: 40,
      bodyHalfWidth: 16,
      stridePx: 32,
      cellPx: 128,
    };
    const m3dAssets = {
      revision: 1,
      mapMeta: null,
      hasModel3d: () => true,
      enemyModel3d: (enemy: { faction: string; entityId?: string }) => ({
        key: `r6.m3d.${enemy.entityId ?? enemy.faction}.lo`,
        meta: m3dMeta,
        scale: 1,
        texelPerWorld: 2,
      }),
      enemyArt: () => null,
    } as unknown as R6BattleAssets;

    const layer = new EnemyLayer(h.layerCtx, m3dAssets);
    h.state.enemies = [{ ...h.baseEnemy, id: 10, faction: 'elf', entityId: 'elf-infantry-t1' }];
    layer.advance(h.state);
    layer.sync(h.state, 1000, 1, 16);
    expect(createdM3d).toHaveLength(1);

    // 적이 사라지면 destroy 대신 m3dPool로 반환
    h.state.enemies = [];
    layer.sync(h.state, 1016, 1, 16);
    expect(layer.pooledM3dCount).toBe(1);
    expect(createdM3d[0]!.destroyed).toBe(false);

    // 새 3D 적 스폰 시 기존 이미지를 재사용
    h.state.enemies = [{ ...h.baseEnemy, id: 11, faction: 'human', entityId: 'human-infantry-t1' }];
    layer.advance(h.state);
    layer.sync(h.state, 1032, 1, 16);
    expect(createdM3d).toHaveLength(1);
    expect(layer.pooledM3dCount).toBe(0);

    // 반환 후 종족 축출 시 해당 종족만 파기
    h.state.enemies = [];
    layer.sync(h.state, 1048, 1, 16);
    expect(layer.pooledM3dCount).toBe(1);
    layer.evictSpecies('elf');
    expect(layer.pooledM3dCount).toBe(1);
    layer.evictSpecies('human');
    expect(layer.pooledM3dCount).toBe(0);
    expect(createdM3d[0]!.destroyed).toBe(true);
  });
});
