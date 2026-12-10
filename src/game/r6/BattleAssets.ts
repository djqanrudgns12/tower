import type Phaser from 'phaser';
import type { Enemy, RunState } from '../../domain/types';
import { R6_TOWERS, SPECIES, type EntityId, type R6TowerId, type Species } from '../../contracts/balanceV2';
import type { GameContext } from '../../domain/context';
import { previewR6Wave } from '../../domain/r6Mixer';
import elf from './monsters/elf.json';
import human from './monsters/human.json';
import insect from './monsters/insect.json';
import machine from './monsters/machine.json';
import stone from './monsters/stone.json';
import { biomeForGrade, type MapBiome } from './mapPhase';
import { r6Pad } from './mapProjection';
import { monsterPackSchema, r6ManifestSchema, r6TowerPackSchema, towerPackPath, type R6Manifest, type R6Sheet } from './manifest';

const BASE = 'assets/r6/';
const MANIFEST_KEY = 'r6.manifest';
export const R6_GROUND_KEY = 'r6.ground';
const R6_GROUND_ALT_KEY = 'r6.ground.alt';
export const R6_PAD_KEY = 'r6.map.pad';
const R6_PAD_ALT_KEY = 'r6.map.pad.alt';
export const R6_GATE_BACK_KEY = 'r6.gate.back';
export const R6_GATE_FRONT_KEY = 'r6.gate.front';
export const R6_AURA_KEY = 'r6.map.aura';
export const R6_MAP_FX_KEY = 'r6.map.fx';
export const R6_MAP_META_KEY = 'r6.map.v2meta';
export const R6_VFX_ATLAS_KEY = 'r6.vfx.atlas';
const TOWER_LRU_GRACE_MS = 30_000;
const TOWER_VRAM_SOFT_CAP_BYTES = 36 * 1024 * 1024;

export interface MapV2LayerMeta {
  readonly file: string;
  readonly worldX: number;
  readonly worldY: number;
  readonly displayW: number;
  readonly displayH: number;
}

export interface MapFxAtlasMeta {
  readonly file: string;
  readonly size: readonly [number, number];
  readonly frames: Readonly<Record<string, readonly [number, number, number, number]>>;
}

export interface MapWaterSpotMeta {
  readonly x: number;
  readonly y: number;
  readonly kind: 'stream' | 'waterfall';
}

export interface MapForegroundTreeMeta {
  readonly x: number;
  readonly y: number;
  readonly frame: string;
  readonly w: number;
  readonly h: number;
}

export interface MapV2Meta {
  readonly version: number;
  readonly overview: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly gatePlaneY: number;
  readonly portalInteriorCells: readonly [number, number];
  readonly gateBack: MapV2LayerMeta;
  readonly gateFront: MapV2LayerMeta;
  readonly aura: { readonly file: string; readonly size: readonly [number, number] };
  readonly fxAtlas?: MapFxAtlasMeta;
  readonly biomePads?: Readonly<Record<string, boolean>>;
  readonly lanternSpots?: ReadonlyArray<readonly [number, number]>;
  readonly waterSpots?: ReadonlyArray<MapWaterSpotMeta>;
  readonly foregroundTrees?: ReadonlyArray<MapForegroundTreeMeta>;
}

function terrainFile(biome: MapBiome, lightTheme: boolean, high: boolean): string {
  return `map/${biome}-${lightTheme ? 'day' : 'dark'}-${high ? '2x' : '1x'}.webp`;
}

function terrainSpec(biome: MapBiome, lightTheme: boolean, high: boolean): string {
  return `${biome}:${lightTheme ? 'day' : 'dark'}:${high ? '2x' : '1x'}`;
}

function padFile(biome: MapBiome, lightTheme: boolean, high: boolean, biomePads?: Readonly<Record<string, boolean>>): string {
  const prefix = biome !== 'meadow' && biomePads?.[biome] ? biome : 'meadow';
  if (lightTheme) return high ? `map/${prefix}-pads-2x.webp` : `map/${prefix}-pads.webp`;
  return high ? `map/${prefix}-pads-dark-2x.webp` : `map/${prefix}-pads-dark.webp`;
}

function padSpecOf(biome: MapBiome, lightTheme: boolean, high: boolean, biomePads?: Readonly<Record<string, boolean>>): string {
  const prefix = biome !== 'meadow' && biomePads?.[biome] ? biome : 'meadow';
  return `${prefix}:${lightTheme ? 'day' : 'dark'}:${high ? '2x' : '1x'}`;
}

function loadAsyncImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    if (typeof img.decode === 'function') {
      img.decode().then(() => resolve(img), () => {
        if (img.complete && img.naturalWidth > 0) resolve(img);
        else reject(new Error(`image decode failed: ${url}`));
      });
      return;
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image load failed: ${url}`));
  });
}
const sheetKey = (id: string, high = false) => `r6.sheet.${id}${high ? '.2x' : ''}`;
const atlasKey = (id: string) => `r6.atlas.${id}`;
const rigKey = (id: string) => `r6.rig.${id}`;
export const HANGAR_FLIGHT = 'hangar-flight';
type SpeciesPack = NonNullable<R6Manifest['species'][Species]>;
const catalogs = { elf, human, insect, machine, stone };
const monsterPacks = new Map(SPECIES.map(species => [species, monsterPackSchema.parse(catalogs[species])]));

type EnemyRef = { faction?: string };

export class R6BattleAssets {
  manifest: R6Manifest | null = null;
  /** 적을 대역으로 그리는 중이면 새 파일이 준비됐을 때만 Spine으로 교체한다. */
  revision = 0;
  private readonly requested = new Set<string>();
  private readonly baseTowerSheets = new Set<string>();
  private readonly stagedTowerSheets = new Set<string>();
  private readonly failedTowerSheets = new Set<string>();
  private readonly sheetLastUsed = new Map<string, number>();
  private readonly sheetVramBytes = new Map<string, number>();
  private readonly speciesOrder = new Map<Species, number>();
  private readonly speciesKeys = new Map<Species, { atlases: Set<string>; rigs: Set<string> }>();
  private speciesTouchSeq = 0;
  private lastKeepNowMs = 0;
  private currentTerrainKey = R6_GROUND_KEY;
  private currentTerrainSpec = '';
  private pendingTerrainSpec = '';
  private terrainSwapSeq = 0;
  private cancelPendingTerrainSwap: (() => void) | null = null;
  private currentPadKey = R6_PAD_KEY;
  private currentPadSpec = '';

  constructor(private readonly scene: Phaser.Scene, private readonly useHighSheets: () => boolean) {
    scene.load.on('loaderror', (file: Phaser.Loader.File) => {
      if (!file.key.startsWith('r6.sheet.')) return;
      this.stagedTowerSheets.delete(file.key);
      this.sheetVramBytes.delete(file.key);
      this.failedTowerSheets.add(file.key);
    });
  }

  get mapMeta(): MapV2Meta | null {
    const raw = this.scene.cache?.json?.get(R6_MAP_META_KEY) as MapV2Meta | undefined;
    return raw && typeof raw.gatePlaneY === 'number' ? raw : null;
  }

  preload(mapId: string, owned: readonly string[], grade = 3, lightTheme = true) {
    const { load } = this.scene;
    if (mapId === 'garden_u') {
      const biome = biomeForGrade(grade);
      const high = this.useHighSheets();
      this.currentTerrainKey = R6_GROUND_KEY;
      this.currentTerrainSpec = terrainSpec(biome, lightTheme, high);
      this.currentPadKey = R6_PAD_KEY;
      this.currentPadSpec = padSpecOf(biome, lightTheme, high);
      load.once(`filecomplete-json-${R6_MAP_META_KEY}`, (_k: string, _t: string, raw: unknown) => {
        const meta = raw as MapV2Meta | undefined;
        if (!meta?.fxAtlas) return;
        this.queueFxAtlas(meta.fxAtlas);
      });
      load.json(R6_MAP_META_KEY, BASE + 'map/map-v2-meta.json');
      load.image(R6_GROUND_KEY, BASE + terrainFile(biome, lightTheme, high));
      const padScale = high ? 2 : 1;
      load.spritesheet(R6_PAD_KEY, BASE + padFile(biome, lightTheme, high), {
        frameWidth: r6Pad.size[0]! * padScale, frameHeight: r6Pad.size[1]! * padScale,
      });
      load.image(R6_GATE_BACK_KEY, BASE + 'map/gate-back.webp');
      load.image(R6_GATE_FRONT_KEY, BASE + 'map/gate-front.webp');
      load.spritesheet(R6_AURA_KEY, BASE + 'map/wave-aura.webp', { frameWidth: 128, frameHeight: 128 });
    }
    load.image(R6_VFX_ATLAS_KEY, BASE + 'vfx/vfx-atlas.webp');
    load.once(`filecomplete-json-${MANIFEST_KEY}`, (_key: string, _type: string, data: unknown) => {
      const result = r6ManifestSchema.safeParse(data);
      if (!result.success) return;
      this.manifest = result.data;
      const map = this.manifest.maps[mapId];
      if (map && mapId !== 'garden_u') load.image(R6_GROUND_KEY, BASE + map);
      for (const id of R6_TOWERS) if (owned.includes(id)) this.queueTowerIcon(id);
    });
    load.json(MANIFEST_KEY, BASE + 'manifest-v2.json');
  }

  private queueFxAtlas(fxAtlas: MapFxAtlasMeta) {
    const { load, textures } = this.scene;
    if (textures.exists(R6_MAP_FX_KEY) || this.requested.has(R6_MAP_FX_KEY)) return;
    this.requested.add(R6_MAP_FX_KEY);
    load.once(`filecomplete-image-${R6_MAP_FX_KEY}`, () => {
      const tex = textures.get(R6_MAP_FX_KEY);
      if (!tex || typeof tex.add !== 'function') return;
      for (const [name, rect] of Object.entries(fxAtlas.frames)) {
        if (!tex.has?.(name)) tex.add(name, 0, rect[0], rect[1], rect[2], rect[3]);
      }
    });
    load.image(R6_MAP_FX_KEY, BASE + 'map/' + fxAtlas.file);
    if (!load.isLoading()) load.start();
  }

  /** 품질 단계(0 ↔ 1+) 변화로 인해 현재 적재된 지형 밀도와 요구 밀도가 어긋났는지 반환한다. */
  terrainDensityChanged(): boolean {
    if (!this.currentTerrainSpec) return false;
    return this.useHighSheets() !== this.currentTerrainSpec.endsWith(':2x');
  }

  /** 주간/야간 또는 1x/2x 지형·설치대를 비동기 교체하고 이전 텍스처를 먼저 해제해 VRAM 스왑 피크를 ≤ 12 MiB로 제한한다. */
  swapMapTheme(grade: number, lightTheme: boolean, onSwapped: (groundKey: string, padKey: string) => void) {
    const biome = biomeForGrade(grade);
    const high = this.useHighSheets();
    const spec = terrainSpec(biome, lightTheme, high);
    const pSpec = padSpecOf(biome, lightTheme, high, this.mapMeta?.biomePads);
    if (spec === this.pendingTerrainSpec) return;
    if (spec === this.currentTerrainSpec && pSpec === this.currentPadSpec) {
      if (this.cancelPendingTerrainSwap) {
        this.cancelPendingTerrainSwap();
        this.cancelPendingTerrainSwap = null;
        this.pendingTerrainSpec = '';
        this.terrainSwapSeq++;
      }
      return;
    }
    this.cancelPendingTerrainSwap?.();
    this.cancelPendingTerrainSwap = null;

    const seq = ++this.terrainSwapSeq;
    const { load, textures } = this.scene;
    const nextKey = this.currentTerrainKey === R6_GROUND_KEY ? R6_GROUND_ALT_KEY : R6_GROUND_KEY;
    const needPadSwap = pSpec !== this.currentPadSpec;
    const nextPadKey = needPadSwap
      ? (this.currentPadKey === R6_PAD_KEY ? R6_PAD_ALT_KEY : R6_PAD_KEY)
      : this.currentPadKey;
    this.pendingTerrainSpec = spec;

    const texMgr = textures as unknown as {
      exists: (k: string) => boolean;
      remove: (k: string) => void;
      addImage?: (k: string, src: HTMLImageElement) => unknown;
      addSpriteSheet?: (k: string, src: HTMLImageElement, cfg: { frameWidth: number; frameHeight: number }) => unknown;
    };
    const canOffThread = typeof Image === 'function'
      && typeof texMgr.addImage === 'function'
      && typeof texMgr.addSpriteSheet === 'function';

    if (canOffThread) {
      let aborted = false;
      this.cancelPendingTerrainSwap = () => { aborted = true; };
      const terrainUrl = BASE + terrainFile(biome, lightTheme, high);
      const padUrl = BASE + padFile(biome, lightTheme, high, this.mapMeta?.biomePads);
      const terrainPromise = loadAsyncImage(terrainUrl);
      const padPromise = needPadSwap ? loadAsyncImage(padUrl) : Promise.resolve<HTMLImageElement | null>(null);
      void Promise.all([terrainPromise, padPromise]).then(
        ([terrainImg, padImg]) => {
          if (aborted || seq !== this.terrainSwapSeq || this.pendingTerrainSpec !== spec || this.scene.sys?.isActive?.() === false) {
            if (seq === this.terrainSwapSeq) {
              this.pendingTerrainSpec = '';
              this.cancelPendingTerrainSwap = null;
            }
            return;
          }
          this.cancelPendingTerrainSwap = null;
          const prevKey = this.currentTerrainKey;
          const prevPadKey = this.currentPadKey;
          if (prevKey !== nextKey && texMgr.exists(prevKey)) texMgr.remove(prevKey);
          if (needPadSwap && prevPadKey !== nextPadKey && texMgr.exists(prevPadKey)) texMgr.remove(prevPadKey);
          if (texMgr.exists(nextKey)) texMgr.remove(nextKey);
          texMgr.addImage!(nextKey, terrainImg);
          if (needPadSwap && padImg) {
            if (texMgr.exists(nextPadKey)) texMgr.remove(nextPadKey);
            const padScale = high ? 2 : 1;
            texMgr.addSpriteSheet!(nextPadKey, padImg, {
              frameWidth: r6Pad.size[0]! * padScale,
              frameHeight: r6Pad.size[1]! * padScale,
            });
          }
          this.currentTerrainKey = nextKey;
          this.currentTerrainSpec = spec;
          this.currentPadKey = nextPadKey;
          this.currentPadSpec = pSpec;
          this.pendingTerrainSpec = '';
          onSwapped(nextKey, nextPadKey);
        },
        () => {
          if (seq === this.terrainSwapSeq) {
            this.pendingTerrainSpec = '';
            this.cancelPendingTerrainSwap = null;
          }
        },
      );
      return;
    }

    if (textures.exists(nextKey)) textures.remove(nextKey);
    if (needPadSwap && textures.exists(nextPadKey)) textures.remove(nextPadKey);

    let pendingCount = needPadSwap ? 2 : 1;
    const terrainEvent = `filecomplete-image-${nextKey}`;
    const padEvent = `filecomplete-spritesheet-${nextPadKey}`;
    const cleanupPending = () => {
      load.off?.('loaderror', onFileError);
      load.off?.(terrainEvent, commitIfReady);
      if (needPadSwap) load.off?.(padEvent, commitIfReady);
      if (seq === this.terrainSwapSeq) {
        if (nextKey !== this.currentTerrainKey && textures.exists(nextKey)) textures.remove(nextKey);
        if (needPadSwap && nextPadKey !== this.currentPadKey && textures.exists(nextPadKey)) textures.remove(nextPadKey);
      }
    };
    const onFileError = (file: Phaser.Loader.File) => {
      if (file.key !== nextKey && (!needPadSwap || file.key !== nextPadKey)) return;
      if (seq === this.terrainSwapSeq) {
        this.pendingTerrainSpec = '';
        this.cancelPendingTerrainSwap = null;
      }
      cleanupPending();
    };
    const commitIfReady = () => {
      pendingCount--;
      if (pendingCount > 0) return;
      load.off?.('loaderror', onFileError);
      if (seq !== this.terrainSwapSeq || this.pendingTerrainSpec !== spec || this.scene.sys?.isActive?.() === false) {
        if (seq === this.terrainSwapSeq) {
          this.pendingTerrainSpec = '';
          this.cancelPendingTerrainSwap = null;
        }
        cleanupPending();
        return;
      }
      this.cancelPendingTerrainSwap = null;
      const prevKey = this.currentTerrainKey;
      const prevPadKey = this.currentPadKey;
      this.currentTerrainKey = nextKey;
      this.currentTerrainSpec = spec;
      this.currentPadKey = nextPadKey;
      this.currentPadSpec = pSpec;
      this.pendingTerrainSpec = '';
      onSwapped(nextKey, nextPadKey);
      if (prevKey !== nextKey && textures.exists(prevKey)) textures.remove(prevKey);
      if (needPadSwap && prevPadKey !== nextPadKey && textures.exists(prevPadKey)) textures.remove(prevPadKey);
    };

    this.cancelPendingTerrainSwap = () => { cleanupPending(); };
    load.on('loaderror', onFileError);
    load.once(terrainEvent, commitIfReady);
    load.image(nextKey, BASE + terrainFile(biome, lightTheme, high));
    if (needPadSwap) {
      const padScale = high ? 2 : 1;
      load.once(padEvent, commitIfReady);
      load.spritesheet(nextPadKey, BASE + padFile(biome, lightTheme, high, this.mapMeta?.biomePads), {
        frameWidth: r6Pad.size[0]! * padScale, frameHeight: r6Pad.size[1]! * padScale,
      });
    }
    if (!load.isLoading()) load.start();
  }

  towerUnlocked(id: R6TowerId, onReady: () => void) {
    if (!this.queueTowerIcon(id)) return;
    const { load } = this.scene;
    load.once('complete', onReady);
    if (!load.isLoading()) load.start();
  }

  private queueTowerIcon(id: R6TowerId) {
    const { manifest, scene: { load } } = this;
    if (!manifest) return false;
    const first = manifest.towers[id]?.[0];
    if (!first) {
      const key = `r6.tower-pack.${id}`;
      if (!manifest.lazyTowers?.includes(id) || this.requested.has(key)) return false;
      this.queue(key, () => load.json(key, BASE + towerPackPath(id)));
      load.once(`filecomplete-json-${key}`, (_key: string, _type: string, data: unknown) => {
        const pack = r6TowerPackSchema.safeParse(data);
        if (!pack.success) return;
        Object.assign(manifest.sheets, pack.data.sheets);
        manifest.towers[id] = pack.data.forms;
        this.queueTowerIcon(id);
      });
      return true;
    }
    if (this.baseTowerSheets.has(sheetKey(first.body))) return false;
    for (const sheet of [first.body, first.head]) {
      const key = sheetKey(sheet);
      this.baseTowerSheets.add(key);
      if (!this.stagedTowerSheets.delete(key)) this.loadTowerSheet(key, manifest.sheets[sheet]!, false);
    }
    return true;
  }

  /** 새 해상도가 로드될 때까지 기존 시트를 계속 쓴다. 실제 프레임 크기는 이 키에만 영향을 준다. */
  towerTexture(id: string, keep?: Set<string>): string | undefined {
    const spec = this.manifest?.sheets[id];
    if (!spec) return undefined;
    const large = sheetKey(id, true);
    const high = Boolean(spec.file2x && this.useHighSheets() && !this.failedTowerSheets.has(large));
    const wanted = sheetKey(id, high);
    keep?.add(wanted);
    const { textures } = this.scene;
    const alternative = sheetKey(id, !high);
    const ready = textures.exists(wanted) ? wanted : textures.exists(alternative) ? alternative : undefined;
    if (ready) keep?.add(ready);
    return ready;
  }

  /** 다음 진화·공격 단계 시트를 미리 적재 큐에 올려 웨이브 중 첫 프레임 스터터링을 방지한다. */
  prepareTowerStage(towerId: R6TowerId, stageIndex: number, reduced: boolean) {
    const { manifest } = this;
    if (!manifest) return;
    const forms = manifest.towers[towerId];
    const form = forms?.[stageIndex];
    if (!form) return;
    const { load } = this.scene;
    let added = false;
    const now = this.lastKeepNowMs || Date.now();
    const warm = (id: string) => {
      const spec = manifest.sheets[id];
      if (!spec) return;
      const large = sheetKey(id, true);
      const high = Boolean(spec.file2x && this.useHighSheets() && !this.failedTowerSheets.has(large));
      const key = sheetKey(id, high);
      this.sheetLastUsed.set(key, now);
      if (this.baseTowerSheets.has(key) || this.stagedTowerSheets.has(key) || this.failedTowerSheets.has(key)) return;
      this.stagedTowerSheets.add(key);
      this.loadTowerSheet(key, spec, high);
      added = true;
    };
    warm(form.body);
    warm(form.head);
    if (!reduced && 'sheets' in form.attack) {
      warm(form.attack.sheets[0]);
      warm(form.attack.sheets[1]);
    }
    if (added && !load.isLoading()) load.start();
  }

  /** 추정 타워 GPU VRAM 사용량(RGBA8888 바이트 합계). */
  estimatedTowerVramBytes(): number {
    let total = 0;
    for (const key of this.baseTowerSheets) total += this.sheetVramBytes.get(key) ?? 0;
    for (const key of this.stagedTowerSheets) total += this.sheetVramBytes.get(key) ?? 0;
    return total;
  }

  /** 전장에 쓰는 해상도만 적재하고 30초 LRU 히스테리시스·36 MiB 소프트 캡으로 GPU 텍스처를 관리한다. */
  keepTowerSheets(keys: ReadonlySet<string>, nowMs = 0) {
    const { manifest } = this;
    if (!manifest) return;
    const { load, textures } = this.scene;
    if (nowMs > 0) this.lastKeepNowMs = nowMs;
    const stamp = nowMs > 0 ? nowMs : this.lastKeepNowMs;
    let added = false;
    for (const key of keys) {
      if (stamp > 0) this.sheetLastUsed.set(key, stamp);
      if (this.baseTowerSheets.has(key) || this.stagedTowerSheets.has(key) || this.failedTowerSheets.has(key)) continue;
      const [, , id, density] = key.split('.');
      const spec = id && manifest.sheets[id];
      if (!spec) continue;
      this.stagedTowerSheets.add(key);
      this.loadTowerSheet(key, spec, density === '2x');
      added = true;
    }

    // 1차: 만료된 미사용 시트(또는 nowMs === 0 즉시 회수 모드) 정리
    let vram = this.estimatedTowerVramBytes();
    for (const key of this.stagedTowerSheets) {
      if (keys.has(key) || !textures.exists(key)) continue;
      const last = this.sheetLastUsed.get(key) ?? 0;
      const expired = nowMs <= 0 || stamp - last >= TOWER_LRU_GRACE_MS;
      if (!expired && vram <= TOWER_VRAM_SOFT_CAP_BYTES) continue;
      textures.remove(key);
      this.stagedTowerSheets.delete(key);
      this.sheetLastUsed.delete(key);
      vram -= this.sheetVramBytes.get(key) ?? 0;
      this.sheetVramBytes.delete(key);
    }

    // 2차: 소프트 캡(36 MiB) 초과 시 가장 오래전에 쓰인 미사용 시트 추가 회수
    while (vram > TOWER_VRAM_SOFT_CAP_BYTES) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const key of this.stagedTowerSheets) {
        if (keys.has(key) || !textures.exists(key)) continue;
        const last = this.sheetLastUsed.get(key) ?? 0;
        if (last < oldestTime) {
          oldestTime = last;
          oldestKey = key;
        }
      }
      if (!oldestKey) break;
      textures.remove(oldestKey);
      this.stagedTowerSheets.delete(oldestKey);
      this.sheetLastUsed.delete(oldestKey);
      vram -= this.sheetVramBytes.get(oldestKey) ?? 0;
      this.sheetVramBytes.delete(oldestKey);
    }
    if (added && !load.isLoading()) load.start();
  }

  addTowerIcons(icons: Record<string, string>) {
    if (!this.manifest) return;
    const { textures } = this.scene;
    for (const id of R6_TOWERS) {
      const form = this.manifest.towers[id]?.[0];
      if (!form) continue;
      const body = sheetKey(form.body), head = sheetKey(form.head);
      if (textures.exists(body)) icons[`tower.${id}`] = textures.getBase64(body, form.bodyFrame);
      if (textures.exists(head)) icons[`tower.${id}.weapon`] = textures.getBase64(head, 0);
    }
  }

  prepareWave(ctx: GameContext, state: RunState) {
    const { load, spine } = this.scene;
    const { manifest } = this;
    if (!manifest || !spine || !ctx.balance.r6 || state.phase === 'GAME_OVER' || state.wave < 1) return;
    const refs: EnemyRef[] = state.battle
      ? [...state.enemies, ...state.battle.spawnList]
      : previewR6Wave(ctx.balance.r6.rules, ctx.map.id, state.config.seed, state.wave).map(m => ({ faction: m.species }));
    const before = this.requested.size;
    const active = new Set(refs.map(ref => ref.faction));
    for (const species of SPECIES) {
      if (!active.has(species)) continue;
      const pack = manifest.species[species];
      if (!pack) continue;
      this.speciesOrder.set(species, ++this.speciesTouchSeq);
      let entryKeys = this.speciesKeys.get(species);
      if (!entryKeys) {
        entryKeys = { atlases: new Set(), rigs: new Set() };
        this.speciesKeys.set(species, entryKeys);
      }
      const primaryAtlas = atlasKey(pack.atlas);
      entryKeys.atlases.add(primaryAtlas);
      this.queue(primaryAtlas, () => load.spineAtlas(primaryAtlas, BASE + manifest.atlases[pack.atlas]!));
      const monsters = monsterPacks.get(species);
      if (monsters && pack.atlas !== species && Object.keys(monsters.rigs).length) {
        const spAtlas = atlasKey(species);
        entryKeys.atlases.add(spAtlas);
        this.queue(spAtlas, () => load.spineAtlas(spAtlas, BASE + monsters.atlas));
        for (const [id, rig] of Object.entries(monsters.rigs)) {
          const rk = rigKey(id);
          entryKeys.rigs.add(rk);
          this.queue(rk, () => load.spineSkeleton(rk, BASE + rig.file));
        }
      }
      // 분열·호위 파생체도 같은 종족 묶음에서 준비한다.
      for (const child of [pack.fallback, ...Object.values(pack.entities)]) {
        const rk = rigKey(child.rig);
        entryKeys.rigs.add(rk);
        this.queue(rk, () => load.spineSkeleton(rk, BASE + manifest.rigs[child.rig]!.file));
      }
    }
    if (this.requested.size === before) return;
    load.once('complete', () => this.revision++);
    if (!load.isLoading()) load.start();
  }

  /** 최근 사용하지 않은 미활성 종족 아틀라스·리그 캐시를 LRU 순으로 회수한다(활성·로딩 중 종족 보호). */
  evictUnusedSpecies(
    activeSpecies: ReadonlySet<Species>,
    maxCached = 3,
    onBeforeEvict?: (species: Species) => void,
  ): Species[] {
    if (this.speciesOrder.size <= maxCached) return [];
    const candidates = [...this.speciesOrder.keys()]
      .filter(sp => !activeSpecies.has(sp))
      .sort((a, b) => (this.speciesOrder.get(a) ?? 0) - (this.speciesOrder.get(b) ?? 0));
    const spinePlugin = this.scene.spine as unknown as {
      atlasCache?: { remove?: (k: string) => void };
      skeletonDataCache?: { remove?: (k: string) => void };
    } | undefined;
    const evicted: Species[] = [];
    for (const sp of candidates) {
      if (this.speciesOrder.size <= maxCached) break;
      onBeforeEvict?.(sp);
      const keys = this.speciesKeys.get(sp);
      if (keys) {
        const usedElsewhere = (kind: 'atlases' | 'rigs', keyStr: string) => {
          for (const [otherSp, otherKeys] of this.speciesKeys) {
            if (otherSp !== sp && otherKeys[kind].has(keyStr)) return true;
          }
          return false;
        };
        for (const aKey of keys.atlases) {
          if (usedElsewhere('atlases', aKey)) continue;
          this.requested.delete(aKey);
          spinePlugin?.atlasCache?.remove?.(aKey);
          this.scene.cache?.text?.remove?.(aKey);
          if (this.scene.textures?.getTextureKeys && this.scene.textures?.remove) {
            for (const texKey of this.scene.textures.getTextureKeys()) {
              if (texKey.startsWith(`${aKey}!`)) this.scene.textures.remove(texKey);
            }
          }
        }
        for (const rKey of keys.rigs) {
          if (usedElsewhere('rigs', rKey)) continue;
          this.requested.delete(rKey);
          this.scene.cache?.json?.remove?.(rKey);
          for (const aKey of keys.atlases) {
            spinePlugin?.skeletonDataCache?.remove?.(`${rKey}\0${aKey}`);
          }
        }
      }
      this.speciesKeys.delete(sp);
      this.speciesOrder.delete(sp);
      evicted.push(sp);
    }
    return evicted;
  }

  enemyArt(enemy: Enemy) {
    const { manifest, scene } = this;
    const species = SPECIES.find(id => id === enemy.faction);
    const pack = manifest && species && manifest.species[species];
    if (!manifest || !pack || !species) return null;
    const monsters = monsterPacks.get(species);
    const mapped = enemy.entityId && monsters?.entities[enemy.entityId];
    if (mapped && monsters && enemy.entityId && !pack.entities[enemy.entityId]) {
      const data = rigKey(mapped.rig);
      const atlas = atlasKey(species);
      if (scene.cache.json.exists(data) && scene.cache.text.exists(atlas) && scene.textures.exists(atlas + '!' + species + '.webp')) {
        return { data, atlas, skin: mapped.skin, rig: monsters.rigs[mapped.rig]!, scale: mapped.scale };
      }
      if (scene.load.isLoading()) return null;
    }
    const actor = this.actor(pack, enemy.entityId);
    const data = rigKey(actor.rig);
    const atlas = atlasKey(pack.atlas);
    if (!scene.cache.json.exists(data) || !scene.cache.text.exists(atlas)) return null;
    const rig = manifest.rigs[actor.rig]!;
    return { data, atlas, skin: actor.skin, rig, scale: rig.scale * (enemy.kind === 'boss' ? 1.5 : 1) };
  }

  private actor(pack: SpeciesPack, entityId: EntityId | undefined) {
    const actor = entityId && pack.entities[entityId];
    if (actor) return actor;
    const { rig, skin, tierSkins } = pack.fallback;
    const tier = Number(entityId?.at(-1)) - 1;
    return { rig, skin: tierSkins?.[tier] ?? skin };
  }

  private loadTowerSheet(key: string, spec: R6Sheet, high: boolean) {
    const density = high ? 2 : 1;
    const w = spec.width * density;
    const h = spec.height * density;
    this.sheetVramBytes.set(key, w * h * spec.count * 4);
    this.scene.load.spritesheet(key, BASE + (high ? spec.file2x! : spec.file), {
      frameWidth: w, frameHeight: h, endFrame: spec.count - 1,
    });
  }

  private queue(key: string, add: () => void) {
    if (this.requested.has(key)) return;
    this.requested.add(key);
    add();
  }
}
