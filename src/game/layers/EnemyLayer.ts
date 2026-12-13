import Phaser from 'phaser';
import type { SpineGameObject } from '@esotericsoftware/spine-phaser-v4';
import type { R6BattleAssets } from '../r6/BattleAssets';
import { isColorblind } from '../bridge';
import { R6_COLORS, r6BattlePalette, type R6BattlePalette } from '../r6/manifest';
import { collectStatusBadges, hpBarDrawPriority, hpBarMetrics, hpFillColor, type EnemyStatusBadges, type HpBarMetrics, type StatusBadgeKind } from './readability';
import {
  attachImageThreatGlow,
  attachR6SilhouetteOutline,
  type ImageGlowState,
  isR6VisualFlyer,
  r6CornerBankRad,
  r6EnemyBodyTint,
  r6EnemyScale,
  r6EnemyStridePx,
  r6FlyerShadowSpec,
  r6HitFlashSpec,
  r6MaxFallingSkeletons,
  r6TurnStep,
  type TurnStepResult,
  r6VisualFlyerLiftCells,
  r6WalkTimeScale,
} from '../r6/enemyDisplay';
import { biomeForGrade, resolveRunGrade, type MapBiome } from '../r6/mapPhase';
import {
  monster3dDir,
  monster3dFrameName,
  monster3dHitSquash,
  monster3dOnceFrame,
  monster3dWalkFrame,
  type Monster3dDir,
  type Monster3dMeta,
} from '../r6/monsters3d';
import type { EnemyFootprint } from '../r6/padOutline';
import { R6_HIT_MS } from '../r6/vfxTiming';
import { threatGlow, type ThreatGlow } from '../r6/glowCues';
import { SPECIES, type Species } from '../../contracts/balanceV2';
import { positionAt } from '../../domain/geometry';
import { enemyArtId } from '../../domain/factions';
import { burrowed } from '../../domain/traits';
import type { Enemy, RunState } from '../../domain/types';
import { acceptsHit, enemyPose, HIT_MS } from '../animation/pose';
import { PALETTE } from '../art';
import { ASSETS, CELL_PX, enemyArt, type EnemyArt } from '../assets';
import { bossStatus, flyerLift, introFrame, wardDotOffsets, type BossStatus, type SpawnIntro } from './cues';
import { DEPTH, fieldPositionInto, r6UnitDepth, toWorld, type LayerContext } from './shared';

const SPECIES_SET: ReadonlySet<string> = new Set<string>(SPECIES);
const NO_SQUASH = { sx: 1, sy: 1 };

interface HpQueueItem {
  enemy: Enemy | null;
  x: number;
  y: number;
  foot: number;
  bx: number;
  by: number;
  metrics: HpBarMetrics;
  trailRatio: number;
  portalFade: number;
  barAlpha: number;
  showBar: boolean;
  r6Boss: boolean;
  badges: EnemyStatusBadges;
  priority: number;
}

function createHpQueueItem(): HpQueueItem {
  return {
    enemy: null,
    x: 0,
    y: 0,
    foot: 0,
    bx: 0,
    by: 0,
    metrics: { width: 0, height: 0, border: 1, ticks: [] },
    trailRatio: 0,
    portalFade: 1,
    barAlpha: 1,
    showBar: false,
    r6Boss: false,
    badges: { rightSlots: [], stunned: false, grounded: false },
    priority: 0,
  };
}

function hasEnemyId(enemies: readonly Enemy[], id: number): boolean {
  for (let i = 0; i < enemies.length; i++) if (enemies[i]!.id === id) return true;
  return false;
}

interface EnemyView {
  sprite: Phaser.GameObjects.Image | null; spine: EnemySpine | null; spineRevision: number; badge: Phaser.GameObjects.Image | null;
  /** 3D 프리렌더 몬스터(있으면 Spine보다 먼저 쓴다). */
  m3d: EnemyModel3d | null;
  /** 종족 특성 배지(prd-r4 §7.2 E): 원화 특성 아이콘. 특성이 없거나 그림을 못 실었으면 null. */
  trait: Phaser.GameObjects.Image | null;
  shadow: Phaser.GameObjects.Image | null;
  /** 발밑 붉은 위협 고리(진격 빛). 품질 2 이상·고리가 필요 없으면 null. */
  ring: Phaser.GameObjects.Image | null;
  /** 이 적을 처음 그린 시각(ms): 등장 직후 빛이 한 번 크게 퍼진다. */
  bornAt: number;
  kind: Enemy['kind']; entityId: string | undefined; art: EnemyArt;
  prev: number; cur: number; phase: number; flashUntil: number; flashAt: number; hitAt: number | null;
  hitTint: number; knockPx: number;
  facing: 1 | -1; displayFacing: 1 | -1; turnStartMs: number;
  prevX: number; prevY: number; prevMoveDx: number; prevMoveDy: number; bankRad: number; wasUnder: boolean;
  emaSpeedPx: number; hasScreenPos: boolean;
  knockUntil: number; knockDirX: number; knockDirY: number;
  prevHp: number; trailHp: number; trailUntilMs: number;
  /** 지금 그린 길 위 위치(월드 px, 등장 연출 포함)와 비행 몸 높이(px). 효과 층이 맞힌 자리·기믹 위치를 맞출 때 쓴다. */
  x: number; y: number; lift: number;
  /** 현재 프레임 화면 바운딩 박스(월드 px). 빈 설치 칸 가림 판정에 쓴다. */
  bounds: EnemyFootprint | null;
  /** bounds 재사용 객체(매 프레임 할당 방지). */
  boundsBox: { footY: number; left: number; top: number; right: number; bottom: number };
  /** 분열·호위 등장 연출(시작 시각 ms). */
  intro: (SpawnIntro & { start: number }) | null;
}

interface EnemyModel3d {
  sprite: Phaser.GameObjects.Image;
  species: Species;
  meta: Monster3dMeta;
  /** 구운 시트 대비 표시 배율(실측 체급 정규화, 파생체 0.8 포함). */
  scale: number;
  texelPerWorld: number;
  dir: Monster3dDir | null;
  frame: string;
  /** 피격 동작을 시작한 시각(ms). 연타가 와도 동작이 170ms는 이어지게 한다. */
  hitStart: number;
  /** 이번 프레임 머리끝 Y(월드 px): 체력 막대·배지를 몸 위에 올린다. */
  headTop: number;
  /** 찌그러짐을 뺀 기본 배율(쓰러짐 시작에 쓴다). */
  baseScale: number;
  /** 진격 테두리 빛(그리기 단계가 읽는다). */
  glow: ImageGlowState;
}

interface FallingModel {
  sprite: Phaser.GameObjects.Image;
  species: Species;
  meta: Monster3dMeta;
  dir: Monster3dDir;
  elapsedMs: number;
  baseAlpha: number;
  /** 땅 위치(월드 px)와 죽을 때 떠 있던 높이: 비행 개체는 쓰러지며 땅까지 떨어진다. */
  groundY: number;
  lift: number;
  lastFrame: number;
  glow: ImageGlowState;
}

interface PooledM3d {
  sprite: Phaser.GameObjects.Image;
  species: Species;
  glow: ImageGlowState;
}

/** 쓰러진 3D 몬스터를 다 눕힌 뒤 머무는 시간과 사라지는 시간(ms). */
const FALL_HOLD_MS = 520;
const FALL_FADE_MS = 360;
const MAX_FALLING_MODELS = 28;
const M3D_POOL_CAP = 48;
/** 3D 몬스터 피격 첫 순간의 강한 흰 점멸(ADD) 길이·색. 그 뒤는 타워별 점멸색으로 이어진다. */
const M3D_POP_MS = 70;
const M3D_POP_TINT = 0x8a8a8a;
/** 3D 몬스터는 몸이 커서 밀림도 키운다. */
const M3D_KNOCK_K = 1.7;

interface SpineHookState {
  entityId: string | undefined;
  flashUntil: number;
  hitTint: number;
  bodyTint: number | null;
  falling: boolean;
  lightGround: boolean;
  /** 진격 테두리 빛(그리기 단계가 읽는다). */
  glow: ThreatGlow;
}

interface EnemySpine {
  object: SpineGameObject;
  rigKey: string;
  species: Species;
  hook: SpineHookState;
  scale: number;
  stridePx: number;
  headOffset: number;
  bounds: { width: number; height: number; left: number; top: number };
  hit: string | undefined;
  fall: string | undefined;
  poseMs: number;
}

interface FallingEntry {
  object: SpineGameObject;
  rigKey: string;
  species: Species;
  hook: SpineHookState;
  elapsedMs: number;
  durationMs: number;
  maxDurationMs: number;
  poseMs: number;
  baseAlpha: number;
}

interface PooledSpine {
  object: SpineGameObject;
  species: Species;
}

const POOL_PER_RIG_CAP = 8;
const POOL_TOTAL_CAP = 64;

/** 리소스 재사용용 Spine 오브젝트 풀(종족·리그별 최대 8기, 총 64기 상한). */
class SpineRigPool {
  private readonly buckets = new Map<string, PooledSpine[]>();
  private total = 0;

  get size(): number {
    return this.total;
  }

  acquire(rigKey: string): SpineGameObject | null {
    const list = this.buckets.get(rigKey);
    while (list && list.length > 0) {
      const entry = list.pop()!;
      this.total--;
      if (list.length === 0) this.buckets.delete(rigKey);
      if (entry.object.scene && entry.object.skeleton) return entry.object;
    }
    return null;
  }

  release(rigKey: string, species: Species, object: SpineGameObject): boolean {
    const list = this.buckets.get(rigKey);
    if ((list && list.length >= POOL_PER_RIG_CAP) || this.total >= POOL_TOTAL_CAP) {
      object.destroy();
      return false;
    }
    object.setVisible(false).setActive(false).setAlpha(1).setRotation(0).setScale(1).setName(`r6:pool:${rigKey}`);
    object.animationState.clearTracks();
    object.animationState.timeScale = 0;
    if (list) list.push({ object, species });
    else this.buckets.set(rigKey, [{ object, species }]);
    this.total++;
    return true;
  }

  evictSpecies(species: Species): number {
    let evicted = 0;
    for (const [rigKey, list] of this.buckets) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i]!.species !== species) continue;
        list[i]!.object.destroy();
        list.splice(i, 1);
        this.total--;
        evicted++;
      }
      if (list.length === 0) this.buckets.delete(rigKey);
    }
    return evicted;
  }

  clear(): void {
    for (const list of this.buckets.values()) {
      for (const item of list) item.object.destroy();
    }
    this.buckets.clear();
    this.total = 0;
  }
}

/** 피격 점멸: 원화에 더하는 밝기(ADD, 약 25%)와 같은 적의 점멸 최소 간격(R4 PRD §9.2: 300ms에 한 번). */
const FLASH_TINT = 0x404040;
const FLASH_GAP_MS = 300;

/** 특성 배지 크기(px). 체력 막대 왼쪽 끝 옆(막대와 같은 높이)에 붙여 정예 배지·체력 막대와 겹치지 않게 한다. */
const TRAIT_BADGE_PX = 18;
/** 땅굴 속(표적이 안 되는 구간)에서 적 그림·배지·체력 막대의 투명도(prd-r4 §7.2 E). */
const BURROW_ALPHA = 0.25;

/** 발밑 기준점: 길 위치보다 0.14칸 아래(적 그림의 발). */
const FOOT = CELL_PX * 0.14;
/** 비행 몸이 오르내릴 때 따라가는 시간(ms). */
const LIFT_EASE_MS = 140;
const SOFT_SHADOW_KEY = 'r6.shadow.soft';

function ensureSoftShadowTexture(scene: Phaser.Scene): boolean {
  const textures = scene.textures as unknown as {
    exists?: (key: string) => boolean;
    createCanvas?: (key: string, w: number, h: number) => {
      getContext: () => CanvasRenderingContext2D | null;
      refresh: () => void;
    } | null;
  } | undefined;
  if (!textures?.exists || typeof textures.createCanvas !== 'function') return false;
  if (textures.exists(SOFT_SHADOW_KEY)) return true;
  const canvasTex = textures.createCanvas(SOFT_SHADOW_KEY, 128, 64);
  const ctx = canvasTex?.getContext?.();
  if (!ctx) return false;
  ctx.save();
  ctx.translate(64, 32);
  ctx.scale(1, 0.5);
  const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 62);
  grad.addColorStop(0, 'rgba(18, 22, 27, 0.46)');
  grad.addColorStop(0.55, 'rgba(18, 22, 27, 0.22)');
  grad.addColorStop(1, 'rgba(18, 22, 27, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  canvasTex!.refresh();
  return true;
}

const THREAT_RING_KEY = 'r6.threat.ring';
/** 발밑 위협 고리 밝기 배율(테두리 빛보다 한 단계 약하게). */
const THREAT_RING_K = 0.5;

/** 흰 타원 고리(가운데 비고 가장자리에서 부드럽게 사라짐). 색은 개체마다 setTint로 입힌다. */
function ensureThreatRingTexture(scene: Phaser.Scene): boolean {
  const textures = scene.textures as unknown as {
    exists?: (key: string) => boolean;
    createCanvas?: (key: string, w: number, h: number) => {
      getContext: () => CanvasRenderingContext2D | null;
      refresh: () => void;
    } | null;
  } | undefined;
  if (!textures?.exists || typeof textures.createCanvas !== 'function') return false;
  if (textures.exists(THREAT_RING_KEY)) return true;
  const canvasTex = textures.createCanvas(THREAT_RING_KEY, 128, 64);
  const ctx = canvasTex?.getContext?.();
  if (!ctx) return false;
  ctx.save();
  ctx.translate(64, 32);
  ctx.scale(1, 0.5);
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  grad.addColorStop(0.66, 'rgba(255, 255, 255, 0)');
  grad.addColorStop(0.8, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.86, 'rgba(255, 255, 255, 0.5)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  canvasTex!.refresh();
  return true;
}

/**
 * 적 층: 종족×역할 그림, 길 위 보간 위치, 걸음 자세, 피격 점멸·둔화 색, 정예 배지, 체력 막대.
 * 대장 기믹(방패 고리·겹방패 점·먼지 줄·북소리 원), 비행 적의 그림자와 띄운 몸, 분열·호위 등장 연출도 그린다(cues.ts가 고른다).
 */
export class EnemyLayer {
  private readonly c: LayerContext;
  private enemies = new Map<number, EnemyView>();
  /** 그림 id·종류별로 고른 그림. 텍스처는 장면을 만든 뒤 바뀌지 않는다. */
  private arts = new Map<string, EnemyArt>();
  private readonly spineBounds = new Map<string, { width: number; height: number; left: number; top: number }>();
  private readonly footprints: EnemyFootprint[] = [];
  /** 아직 그리지 않은 적의 등장 연출(사건이 그림보다 먼저 온다). */
  private pendingIntros = new Map<number, SpawnIntro>();
  /** 동시 낙하 재생 중인 쓰러진 Spine 스켈레톤(통합 루프 스로틀·풀 반환 관리). */
  private readonly fallingEntries: FallingEntry[] = [];
  private readonly fallingModels: FallingModel[] = [];
  private readonly spinePool = new SpineRigPool();
  private readonly m3dPool: PooledM3d[] = [];
  private readonly shadowPool: Phaser.GameObjects.Image[] = [];
  private readonly ringPool: Phaser.GameObjects.Image[] = [];
  /** 매 프레임 재사용하는 빛 계산 결과(할당 없음). */
  private readonly glowScratch: ThreatGlow = { alpha: 0, color: 0 };
  private readonly glowInput = {
    timeMs: 0, seed: 0, progressRatio: 0, boss: false, elite: false,
    reducedMotion: false, colorblind: false, hitFlash: false, hidden: false, sinceSpawnMs: 0,
  };
  private readonly seenIds = new Set<number>();
  private readonly hpQueuePool: HpQueueItem[] = [];
  private readonly tmpPoint = { x: 0, y: 0 };
  private readonly tmpAhead = { x: 0, y: 0 };
  private readonly tmpAux = { x: 0, y: 0 };
  private readonly tmpTurn: TurnStepResult = { facing: 1, displayFacing: 1, turnStartMs: -1, scaleXFactor: 1 };
  private readonly tmpSquash = { sx: 1, sy: 1 };
  private readonly hookStates = new WeakMap<SpineGameObject, SpineHookState>();
  private readonly enteredBossIds = new Set<number>();
  private lastTick = -1;
  private lastTime: number | null = null;
  /** 체력 막대와 겹방패 점. 미니맵 카메라에서는 감춘다. */
  readonly hpBars: Phaser.GameObjects.Graphics;
  /** 땅에 붙은 표시: 비행 그림자, 방패 고리, 먼지 줄, 북소리 원. 적 그림보다 아래다. */
  private readonly ground: Phaser.GameObjects.Graphics;
  private hpBarsHasInk = false;
  private groundHasInk = false;
  private cachedGradeKey: number | undefined = -1;
  private cachedBiome: MapBiome = 'meadow';

  constructor(c: LayerContext, private readonly assets: R6BattleAssets | null = null) {
    this.c = c;
    this.hpBars = c.scene.add.graphics().setDepth(DEPTH.ui);
    this.ground = c.scene.add.graphics().setDepth(DEPTH.overlay + 1);
    const grade = resolveRunGrade(c.bridge.controller);
    this.cachedGradeKey = c.bridge.controller.state?.config?.grade;
    this.cachedBiome = biomeForGrade(grade);
    const cleanup = () => this.clearPools();
    c.scene.events?.once?.('shutdown', cleanup);
    c.scene.events?.once?.('destroy', cleanup);
  }

  private clearPools(): void {
    this.spinePool.clear();
    for (let i = 0; i < this.m3dPool.length; i++) this.m3dPool[i]!.sprite.destroy();
    this.m3dPool.length = 0;
    for (let i = 0; i < this.shadowPool.length; i++) this.shadowPool[i]!.destroy();
    this.shadowPool.length = 0;
    for (let i = 0; i < this.ringPool.length; i++) this.ringPool[i]!.destroy();
    this.ringPool.length = 0;
    for (let i = 0; i < this.fallingEntries.length; i++) this.fallingEntries[i]!.object.destroy();
    this.fallingEntries.length = 0;
    for (let i = 0; i < this.fallingModels.length; i++) this.fallingModels[i]!.sprite.destroy();
    this.fallingModels.length = 0;
  }

  /** 새 틱이 오면 보간 구간을 한 칸 민다. */
  advance(s: RunState) {
    if (s.tick === this.lastTick) return;
    for (const e of s.enemies) {
      const v = this.enemies.get(e.id);
      if (v) { v.prev = v.cur; v.cur = e.progress; }
    }
    this.lastTick = s.tick;
  }

  /** 같은 적의 피격 효과는 120ms 안에 다시 시작하지 않는다(PRD §11.4). */
  onHit(enemyId: number, towerType?: string) {
    const v = this.enemies.get(enemyId);
    const now = this.c.scene.time.now;
    if (this.assets && (v?.kind === 'boss' || (!v && this.c.bridge.controller.state.enemies.some(e => e.id === enemyId && e.kind === 'boss')))) {
      if (!this.c.bridge.reducedMotion && (!v || now - v.flashAt >= FLASH_GAP_MS)) {
        const { scene } = this.c;
        const camera = scene.cameras.main;
        const px = 1.35 / Math.max(.01, camera.zoom * scene.scale.zoom);
        camera.shake(75, new Phaser.Math.Vector2(px / camera.width, px / camera.height));
      }
    }
    if (!v || !acceptsHit(v.hitAt, now)) return;
    v.hitAt = now;
    if (v.m3d && now - v.m3d.hitStart >= 170) v.m3d.hitStart = now;
    const hitSpec = r6HitFlashSpec(towerType);
    v.hitTint = hitSpec.tint;
    v.knockPx = hitSpec.knockPx;
    const quality = this.c.bridge.controller.renderQuality.current;
    const spine = v.spine;
    if (spine?.hit && !this.c.bridge.reducedMotion && (quality < 2 || v.kind === 'boss')) {
      spine.object.animationState.setAnimation(1, spine.hit, false);
      spine.object.animationState.addEmptyAnimation(1, 0.08, 0);
    }
    if (!this.c.bridge.reducedMotion) {
      v.knockUntil = now + 120;
    }
    // 밝게 섞는 점멸은 같은 적에 300ms에 한 번만: 계속 맞는 대장이 하얀 실루엣으로 깨져 보이지 않게 한다.
    if (now - v.flashAt >= FLASH_GAP_MS) {
      v.flashAt = now;
      v.flashUntil = now + (this.assets ? R6_HIT_MS : HIT_MS);
      if (v.spine) {
        v.spine.hook.flashUntil = v.flashUntil;
        v.spine.hook.hitTint = hitSpec.tint;
      }
    }
  }

  /** 아틀라스 LRU 해제 전 해당 종족의 풀·낙하 스파인 오브젝트를 정리한다. */
  evictSpecies(species: Species): void {
    for (let i = this.fallingEntries.length - 1; i >= 0; i--) {
      const entry = this.fallingEntries[i]!;
      if (entry.species !== species) continue;
      entry.object.destroy();
      this.fallingEntries.splice(i, 1);
    }
    this.spinePool.evictSpecies(species);
    for (let i = this.fallingModels.length - 1; i >= 0; i--) {
      if (this.fallingModels[i]!.species !== species) continue;
      this.fallingModels[i]!.sprite.destroy();
      this.fallingModels.splice(i, 1);
    }
    for (let i = this.m3dPool.length - 1; i >= 0; i--) {
      if (this.m3dPool[i]!.species !== species) continue;
      this.m3dPool[i]!.sprite.destroy();
      this.m3dPool.splice(i, 1);
    }
  }

  private releaseM3d(sprite: Phaser.GameObjects.Image, species: Species, glow: ImageGlowState): void {
    glow.alpha = 0;
    if (this.c.scene.sys?.isActive?.() === false || this.m3dPool.length >= M3D_POOL_CAP) {
      sprite.destroy();
      return;
    }
    sprite.setVisible(false).setActive(false).setAlpha(1).setRotation(0).clearTint().setTintMode(Phaser.TintModes.MULTIPLY).setName('r6:pool:m3d');
    this.m3dPool.push({ sprite, species, glow });
  }

  private acquireShadow(): Phaser.GameObjects.Image | null {
    const { scene } = this.c;
    if (!ensureSoftShadowTexture(scene)) return null;
    const reused = this.shadowPool.pop();
    if (reused) return reused.setVisible(true);
    return scene.add.image(0, 0, SOFT_SHADOW_KEY).setDepth(DEPTH.overlay + 1.5);
  }

  private releaseShadow(v: EnemyView): void {
    if (!v.shadow) return;
    v.shadow.setVisible(false);
    this.shadowPool.push(v.shadow);
    v.shadow = null;
  }

  private acquireRing(): Phaser.GameObjects.Image | null {
    const { scene } = this.c;
    if (!ensureThreatRingTexture(scene)) return null;
    const reused = this.ringPool.pop();
    if (reused) return reused.setVisible(true);
    return scene.add.image(0, 0, THREAT_RING_KEY).setDepth(DEPTH.overlay + 1.6).setName('r6:threat-ring');
  }

  private releaseRing(v: EnemyView): void {
    if (!v.ring) return;
    v.ring.setVisible(false);
    this.ringPool.push(v.ring);
    v.ring = null;
  }

  get pooledSpineCount(): number {
    return this.spinePool.size;
  }

  get pooledM3dCount(): number {
    return this.m3dPool.length;
  }

  private releaseSpine(rigKey: string, species: Species, object: SpineGameObject, hook?: SpineHookState): void {
    if (hook) {
      hook.falling = false;
      hook.bodyTint = null;
      hook.flashUntil = 0;
      hook.glow.alpha = 0;
    }
    if (this.c.scene.sys?.isActive?.() === false) {
      object.destroy();
      return;
    }
    this.spinePool.release(rigKey, species, object);
  }

  onBossSkill(enemyId: number) {
    const object = this.enemies.get(enemyId)?.spine?.object;
    if (!object || this.c.bridge.reducedMotion || !object.skeleton.data.findAnimation('boss-skill')) return;
    object.animationState.setAnimation(2, 'boss-skill', false);
    object.animationState.addEmptyAnimation(2, 0.08, 0);
  }

  onKill(enemyId: number) {
    const v = this.enemies.get(enemyId);
    if (v?.m3d && !this.c.bridge.reducedMotion) {
      const { sprite, meta, dir, species, baseScale } = v.m3d;
      // 쓰러지는 몸에는 진격 빛을 남기지 않는다.
      v.m3d.glow.alpha = 0;
      if (this.fallingModels.length >= MAX_FALLING_MODELS) {
        const oldest = this.fallingModels.shift();
        if (oldest) this.releaseM3d(oldest.sprite, oldest.species, oldest.glow);
      }
      const fallDir = dir ?? 's';
      sprite.setName(`r6:fallen:${enemyId}`).setTintMode(Phaser.TintModes.MULTIPLY).clearTint()
        .setFrame(monster3dFrameName('fall', fallDir, 0)).setOrigin(meta.origin.fall[0], meta.origin.fall[1]).setScale(baseScale);
      v.badge?.destroy();
      v.trait?.destroy();
      v.sprite?.destroy();
      this.releaseShadow(v);
      this.releaseRing(v);
      this.enteredBossIds.delete(enemyId);
      this.enemies.delete(enemyId);
      this.fallingModels.push({ sprite, species, meta, dir: fallDir, elapsedMs: 0, baseAlpha: sprite.alpha, groundY: sprite.y + v.lift, lift: v.lift, lastFrame: 0, glow: v.m3d.glow });
      return;
    }
    const spine = v?.spine;
    if (!v || !spine?.fall || this.c.bridge.reducedMotion) return;
    const { object, rigKey, species, hook, fall } = spine;
    const quality = this.c.bridge.controller.renderQuality.current;
    object.setName(`r6:fallen:${enemyId}`);
    hook.falling = true;
    hook.glow.alpha = 0;
    v.badge?.destroy();
    v.trait?.destroy();
    v.sprite?.destroy();
    this.releaseShadow(v);
    this.releaseRing(v);
    this.enteredBossIds.delete(enemyId);
    this.enemies.delete(enemyId);
    if (this.fallingEntries.length >= r6MaxFallingSkeletons(quality)) {
      object.animationState.timeScale = 0;
      this.fallingEntries.push({
        object, rigKey, species, hook,
        elapsedMs: 0, durationMs: 150, maxDurationMs: 150, poseMs: 0, baseAlpha: object.alpha,
      });
      return;
    }
    object.animationState.clearTracks();
    object.skeleton.setupPose();
    object.animationState.timeScale = 1;
    object.animationState.setAnimation(0, fall, false);
    object.updatePose(0);
    const ms = Math.max(150, (object.skeleton.data.findAnimation(fall)?.duration ?? 0.5) * 1000);
    this.fallingEntries.push({
      object, rigKey, species, hook,
      elapsedMs: 0, durationMs: ms, maxDurationMs: ms, poseMs: 0, baseAlpha: object.alpha,
    });
  }

  /** 분열 파생체·호위병의 등장 연출을 예약한다. 그 적을 처음 그릴 때 시작한다. */
  expectIntros(intros: readonly SpawnIntro[]) {
    for (const i of intros) this.pendingIntros.set(i.enemyId, i);
  }

  /** 퇴출 후보도 마지막 보행·쓰러짐 프레임이 끝날 때까지 텍스처를 붙든다. */
  readonly usesModel = (key: string): boolean => {
    for (const v of this.enemies.values()) if (v.m3d?.sprite.texture.key === key) return true;
    return this.fallingModels.some(f => f.sprite.texture.key === key);
  };

  /** 지금 그려진 적 그림의 위치(화상 연기 등). 없으면 null. */
  spriteAt(enemyId: number): { x: number; y: number } | null {
    const v = this.enemies.get(enemyId);
    return v?.m3d?.sprite ?? v?.spine?.object ?? v?.sprite ?? null;
  }

  /** 지금 그린 길 위 위치(월드 px). 아직 그리지 않은 적이면 null. */
  placeOf(enemyId: number): { x: number; y: number } | null {
    const v = this.enemies.get(enemyId);
    return v ? { x: v.x, y: v.y } : null;
  }

  /** 현재 그려진 적의 보간 월드 좌표와 비행 높이(읽기 전용, 제로 할당). */
  enemyPosOf(enemyId: number): Readonly<{ x: number; y: number; lift: number }> | null {
    return this.enemies.get(enemyId) ?? null;
  }

  /** 지금 그려진 모든 적의 발밑 Y와 바운딩 박스. GroundLayer가 빈 칸 윤곽 표시 여부에 쓴다. */
  activeFootprints(): readonly EnemyFootprint[] {
    return this.footprints;
  }

  /** 떠 있는 비행 적의 몸 높이(월드 px). 맞힌 자리·투사체 겨냥을 몸에 맞춘다. */
  liftOf(enemyId: number): number {
    return this.enemies.get(enemyId)?.lift ?? 0;
  }

  /** 보간된 진행 거리. 아직 그리지 않은 적이면 null. */
  progressOf(enemyId: number, alpha: number): number | null {
    const v = this.enemies.get(enemyId);
    return v ? v.prev + (v.cur - v.prev) * alpha : null;
  }

  sync(s: RunState, time: number, alpha: number, delta: number) {
    const { scene, bridge } = this.c;
    const { path, balance } = bridge.controller.ctx;
    const reduced = bridge.reducedMotion;
    if (this.assets && reduced && scene.cameras.main.shakeEffect.isRunning) scene.cameras.main.shakeEffect.reset();
    const quality = bridge.controller.renderQuality.current;
    const dt = this.lastTime === null ? 0 : Math.max(0, time - this.lastTime);
    this.lastTime = time;
    const palette = r6BattlePalette(isColorblind(bridge));
    const colorblind = isColorblind(bridge);
    const rawGrade = s.config?.grade;
    if (rawGrade !== this.cachedGradeKey) {
      this.cachedGradeKey = rawGrade;
      this.cachedBiome = biomeForGrade(resolveRunGrade({ ctx: bridge.controller.ctx, state: s }));
    }
    const biome = this.cachedBiome;
    const cssPerWorld = Math.max(0.01, (scene.cameras?.main?.zoom ?? 1) * (scene.scale?.zoom ?? 1));
    let hpQueueLen = 0;
    const seen = this.seenIds;
    seen.clear();
    this.footprints.length = 0;
    if (this.hpBarsHasInk) { this.hpBars.clear(); this.hpBarsHasInk = false; }
    if (this.groundHasInk) { this.ground.clear(); this.groundHasInk = false; }
    const camWorld = scene.cameras?.main?.worldView;
    const hasView = Boolean(camWorld && camWorld.width > 0 && camWorld.height > 0);
    const cullMargin = 96;
    if (s.pause.length === 0 && this.fallingEntries.length > 0) {
      const fallIntervalMs = quality === 0 ? 33.3 : 66.7;
      for (let i = this.fallingEntries.length - 1; i >= 0; i--) {
        const entry = this.fallingEntries[i]!;
        entry.elapsedMs += delta;
        entry.poseMs += delta;
        if (entry.durationMs > 150 && entry.poseMs >= fallIntervalMs && !reduced) {
          entry.object.updatePose(entry.poseMs);
          entry.poseMs = 0;
        }
        if (entry.elapsedMs >= entry.maxDurationMs) {
          entry.object.setAlpha(1);
          this.releaseSpine(entry.rigKey, entry.species, entry.object, entry.hook);
          this.fallingEntries.splice(i, 1);
          continue;
        }
        const fadeStart = entry.maxDurationMs <= 150 ? 0 : entry.maxDurationMs * 0.7;
        if (entry.elapsedMs >= fadeStart) {
          const t = (entry.elapsedMs - fadeStart) / Math.max(1, entry.maxDurationMs - fadeStart);
          entry.object.setAlpha(Math.max(0, entry.baseAlpha * (1 - t)));
        }
      }
    }
    if (s.pause.length === 0 && this.fallingModels.length > 0) this.advanceFallingModels(delta);
    for (const e of s.enemies) {
      if (!e.alive) continue;
      seen.add(e.id);
      let v = this.enemies.get(e.id);
      if (!v) {
        const art = this.artOf(e);
        const sprite = scene.add.image(0, 0, art.framed ? `${art.base}.0` : art.base).setOrigin(art.originX, art.originY).setDisplaySize(CELL_PX * art.displayCells, CELL_PX * art.displayCells);
        const badge = e.elite ? scene.add.image(0, 0, ASSETS.badge[e.elite]).setDisplaySize(14, 16) : null;
        // 하늘 떼(flyers)는 종족의 비행 비율일 뿐이라 개체에는 배지를 달지 않는다(비행 적은 그림자·띄운 몸으로 이미 보인다).
        const traitKey = e.trait && e.trait !== 'flyers' ? ASSETS.traitBadge[e.trait] : null;
        const trait = traitKey && scene.textures.exists(traitKey) ? scene.add.image(0, 0, traitKey).setDisplaySize(TRAIT_BADGE_PX, TRAIT_BADGE_PX) : null;
        const intro = this.pendingIntros.get(e.id);
        this.pendingIntros.delete(e.id);
        // 개체마다 보행 위상을 다르게 둔다(PRD §11.3).
        const initLift = this.assets && this.c.projected
          ? r6VisualFlyerLiftCells(e.entityId, e.flying, e.groundedUntilTick > s.tick) * CELL_PX
          : flyerLift(e, s.tick) * CELL_PX;
        v = { sprite, spine: null, m3d: null, spineRevision: -1, badge, trait, shadow: null, ring: null, bornAt: time, kind: e.kind, entityId: e.entityId, art,
          prev: e.progress, cur: e.progress, phase: (e.id * 0.618034) % 1, flashUntil: 0, flashAt: -Infinity, hitAt: null,
          hitTint: FLASH_TINT, knockPx: 2,
          facing: 1, displayFacing: 1, turnStartMs: -1, prevX: 0, prevY: 0, prevMoveDx: 0, prevMoveDy: 0, bankRad: 0, wasUnder: false,
          emaSpeedPx: 0, hasScreenPos: false,
          knockUntil: 0, knockDirX: -1, knockDirY: 0,
          prevHp: e.hp, trailHp: e.hp, trailUntilMs: 0,
          x: 0, y: 0, lift: initLift, bounds: null, boundsBox: { footY: 0, left: 0, top: 0, right: 0, bottom: 0 }, intro: intro ? { ...intro, start: time } : null };
        this.enemies.set(e.id, v);
      }
      if (!v.m3d && this.assets && v.spineRevision !== this.assets.revision && (!v.spine || this.assets.hasModel3d(e))) {
        v.spineRevision = this.assets.revision;
        // 3D 시트가 실렸으면 그것을, 아직이면 Spine을 대역으로 쓰고 다음 적재 때 3D로 바꾼다.
        if (!this.addModel3d(v, e) && !v.spine) this.addSpine(v, e);
      }
      const progress = v.prev + (v.cur - v.prev) * alpha;
      const p = positionAt(path, progress);
      const ahead = positionAt(path, Math.min(path.length, progress + 200));
      const point = fieldPositionInto(this.c, p.x, p.y, this.tmpPoint);
      const aheadPt = fieldPositionInto(this.c, ahead.x, ahead.y, this.tmpAhead);
      const turn = r6TurnStep(aheadPt.x - point.x, v.facing, v.displayFacing, v.turnStartMs, time, reduced, this.tmpTurn);
      v.facing = turn.facing;
      v.displayFacing = turn.displayFacing;
      v.turnStartMs = turn.turnStartMs;

      const stunned = e.stunUntilTick > s.tick;
      const moving = v.cur !== v.prev && s.pause.length === 0 && !stunned;
      const dtSec = dt / 1000;
      if (v.hasScreenPos && dtSec > 0.0005 && moving) {
        const dx = point.x - v.prevX;
        const dy = point.y - v.prevY;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.01) {
          v.knockDirX = -dx / dist;
          v.knockDirY = -dy / dist;
          const rawBank = reduced ? 0 : r6CornerBankRad(v.prevMoveDx, v.prevMoveDy, dx, dy);
          v.bankRad += (rawBank - v.bankRad) * 0.25;
          v.prevMoveDx = dx;
          v.prevMoveDy = dy;
        }
        const inst = dist / dtSec;
        v.emaSpeedPx = v.emaSpeedPx > 0 ? v.emaSpeedPx * 0.72 + inst * 0.28 : inst;
      } else if (!moving) {
        v.emaSpeedPx = 0;
        v.bankRad = reduced ? 0 : v.bankRad * 0.85;
      }
      v.prevX = point.x;
      v.prevY = point.y;
      v.hasScreenPos = true;

      let { x, y } = point;
      const knockRemaining = v.knockUntil - scene.time.now;
      if (!reduced && knockRemaining > 0) {
        const knockPx = v.knockPx * (v.m3d ? M3D_KNOCK_K : 1) * (knockRemaining / 120);
        x += v.knockDirX * knockPx;
        y += v.knockDirY * knockPx;
      }
      if (stunned && !reduced && s.pause.length === 0) {
        x += Math.sin(time * 0.055 + e.id) * 1.1;
      }
      const foot = this.c.projected ? 0 : FOOT;
      // 비행 몸 높이: 끌어내려지면 내려앉고 다시 떠오른다. 움직임 줄이기면 바로 바뀐다.
      const liftTarget = (this.assets && this.c.projected
        ? r6VisualFlyerLiftCells(e.entityId, e.flying, e.groundedUntilTick > s.tick)
        : flyerLift(e, s.tick)) * CELL_PX;
      v.lift = reduced || dt <= 0 ? liftTarget : v.lift + (liftTarget - v.lift) * Math.min(1, dt / LIFT_EASE_MS);
      // 등장 연출: 분열은 처치 지점에서 옆으로 튀어 제자리에 내려앉고, 호위병은 제자리에서 커지며 나타난다.
      const intro = v.intro ? introFrame(v.intro, time - v.intro.start, reduced) : null;
      if (v.intro && !intro) v.intro = null;
      let hop = 0, scaleK = 1, alphaK = 1;
      // 땅굴 속이면 흐리게(표적이 안 되는 동안). 엔진 판정과 같은 함수를 쓴다.
      const under = e.trait === 'burrow' && burrowed(balance, path, e);
      if (intro && v.intro) {
        if (v.intro.from) { const fromPt = fieldPositionInto(this.c, v.intro.from.x, v.intro.from.y, this.tmpAux); x = fromPt.x + (x - fromPt.x) * intro.t; y = fromPt.y + (y - fromPt.y) * intro.t; }
        x += intro.sway * CELL_PX;
        hop = intro.lift * CELL_PX;
        scaleK = intro.scale;
        alphaK = intro.alpha;
      }
      if (under) alphaK *= BURROW_ALPHA;
      v.x = x; v.y = y;
      const visibleInView = !hasView || (
        x >= camWorld!.x - cullMargin
        && x <= camWorld!.right + cullMargin
        && y >= camWorld!.y - cullMargin
        && y <= camWorld!.bottom + cullMargin
      );
      if (!visibleInView) {
        v.bounds = null;
        v.m3d?.sprite.setVisible(false);
        v.spine?.object.setVisible(false);
        v.sprite?.setVisible(false);
        v.badge?.setVisible(false);
        v.trait?.setVisible(false);
        v.shadow?.setVisible(false);
        v.ring?.setVisible(false);
        v.prevHp = e.hp;
        v.wasUnder = under;
        continue;
      }
      v.m3d?.sprite.setVisible(true);
      v.spine?.object.setVisible(true);
      v.sprite?.setVisible(true);
      v.badge?.setVisible(true);
      v.trait?.setVisible(true);
      if (e.trait === 'burrow' && under !== v.wasUnder && !reduced && quality < 2) {
        this.ground.lineStyle(1.5, palette.carbon, 0.45).strokeEllipse(x, y + foot, CELL_PX * 0.56, CELL_PX * 0.24);
        this.groundHasInk = true;
      }
      v.wasUnder = under;
      const { art } = v;
      const visualFlyer = this.assets && this.c.projected ? isR6VisualFlyer(e.entityId, e.flying) : e.flying;
      const meta = this.assets?.mapMeta;
      const remaining = path.length - progress;
      const enteringGate = Boolean(this.c.projected && meta && remaining <= 1000);
      const portalFade = enteringGate && remaining < 420 ? Math.max(0.18, remaining / 420) : 1;
      alphaK *= portalFade;
      const showShadow = this.c.projected && Boolean(this.assets) && (quality === 0 || e.kind === 'boss' || visualFlyer || Boolean(v.m3d));
      if (showShadow) {
        if (!v.shadow) v.shadow = this.acquireShadow();
        if (v.shadow) {
          const liftK = visualFlyer ? Math.max(0.45, 1 - v.lift / Math.max(12, CELL_PX * 0.45)) : 1;
          const sw = (v.m3d
            ? v.m3d.meta.bodyHalfWidth * v.m3d.scale * 2.4
            : CELL_PX * Math.min(e.kind === 'boss' ? 1.15 : 0.68, art.displayCells * (e.kind === 'boss' ? 0.56 : 0.48))) * scaleK * liftK;
          const sh = sw * 0.48;
          v.shadow.setPosition(x + 2.5, y + foot + 1.5).setDisplaySize(sw, sh)
            .setAlpha((under ? 0.25 : 1) * portalFade * (visualFlyer ? 0.65 * liftK : 0.85))
            .setVisible(true);
        }
      } else {
        v.shadow?.setVisible(false);
      }
      if (visualFlyer && (quality < 2 || e.kind === 'boss')) {
        if (!v.shadow) this.flyerShadow(x, y + foot, art.displayCells * scaleK, v.lift, palette);
        if (!under && v.lift > 6) {
          this.ground.lineStyle(1, palette.silver, 0.32 * alphaK).lineBetween(x, y + foot, x, y + foot - v.lift + 2);
          this.groundHasInk = true;
        }
      } else if (!v.shadow && this.assets && this.c.projected && (quality === 0 || e.kind === 'boss')) {
        this.groundShadow(x, y + foot, art.displayCells * scaleK, e.kind === 'boss');
      }
      // 진격 빛: 몸을 그리는 같은 프레임의 같은 위치(x, y)에서 한 번 계산해 테두리·발밑 고리가 함께 쓴다.
      let glow: ThreatGlow | null = null;
      if (this.c.projected && this.assets) {
        const gi = this.glowInput;
        gi.timeMs = time;
        gi.seed = v.phase;
        gi.progressRatio = progress / Math.max(1, path.length);
        gi.boss = e.kind === 'boss';
        gi.elite = e.elite !== null;
        gi.reducedMotion = reduced;
        gi.colorblind = colorblind;
        gi.hitFlash = time < v.flashUntil;
        gi.hidden = under;
        gi.sinceSpawnMs = time - v.bornAt;
        glow = threatGlow(gi, this.glowScratch);
      }
      if (glow && glow.alpha > 0.004 && quality < 2) {
        if (!v.ring) v.ring = this.acquireRing();
        if (v.ring) {
          const rw = (v.m3d
            ? v.m3d.meta.bodyHalfWidth * v.m3d.scale * 2.7
            : CELL_PX * Math.min(e.kind === 'boss' ? 1.25 : 0.76, art.displayCells * (e.kind === 'boss' ? 0.62 : 0.54))) * scaleK;
          v.ring.setPosition(x, y + foot + 1).setDisplaySize(rw, rw * 0.46).setTint(glow.color)
            .setAlpha(glow.alpha * THREAT_RING_K * portalFade).setVisible(true);
        }
      } else if (v.ring) {
        this.releaseRing(v);
      }
      const depth = enteringGate && meta
        ? DEPTH.units + meta.gatePlaneY + 4
        : this.c.projected ? r6UnitDepth(y, 'enemy') : DEPTH.units + y + 0.5;
      if (v.m3d) {
        const m = v.m3d;
        m.dir = monster3dDir(ahead.x - p.x, ahead.y - p.y, m.dir);
        const sinceHit = time - m.hitStart;
        const hitFrame = reduced ? null : monster3dOnceFrame(sinceHit, m.meta.frames.hit, m.meta.fps);
        const frame = hitFrame !== null
          ? monster3dFrameName('hit', m.dir, hitFrame)
          : monster3dFrameName('walk', m.dir, reduced ? 0 : monster3dWalkFrame(progress, m.meta, m.scale, v.phase));
        if (frame !== m.frame) {
          m.sprite.setFrame(frame);
          m.frame = frame;
        }
        const originY = y + foot - v.lift - hop;
        const base = (m.scale / m.texelPerWorld) * scaleK;
        const squash = reduced ? NO_SQUASH : monster3dHitSquash(sinceHit, this.tmpSquash);
        const widthFactor = portalFade < 1 ? 0.55 + 0.45 * portalFade : 1;
        m.baseScale = base;
        m.sprite.setPosition(x, originY).setDepth(depth)
          .setScale(base * squash.sx * widthFactor, base * squash.sy * (under ? 0.84 : 1)).setAlpha(alphaK);
        if (time < v.flashUntil) {
          m.sprite.setTintMode(Phaser.TintModes.ADD).setTint(time - v.flashAt < M3D_POP_MS && !reduced ? M3D_POP_TINT : v.hitTint);
        } else {
          const body = r6EnemyBodyTint(e, biome, bridge.lightTheme, colorblind, s.tick);
          m.sprite.setTintMode(Phaser.TintModes.MULTIPLY);
          if (body === null) m.sprite.clearTint();
          else m.sprite.setTint(body);
        }
        m.glow.alpha = glow ? glow.alpha : 0;
        if (glow) m.glow.color = glow.color;
        const h = m.meta.bodyHeight * m.scale * scaleK;
        const hw = m.meta.bodyHalfWidth * m.scale * scaleK;
        m.headTop = originY - h;
        const bb = v.boundsBox;
        bb.footY = y; bb.left = x - hw; bb.top = originY - h; bb.right = x + hw; bb.bottom = originY;
        v.bounds = bb;
        this.footprints.push(bb);
      } else if (v.spine) {
        const { object, scale, stridePx, bounds, hook } = v.spine;
        hook.flashUntil = v.flashUntil;
        hook.hitTint = v.hitTint;
        hook.lightGround = bridge.lightTheme;
        hook.bodyTint = this.c.projected ? r6EnemyBodyTint(e, biome, bridge.lightTheme, colorblind, s.tick) : null;
        hook.glow.alpha = glow ? glow.alpha : 0;
        if (glow) hook.glow.color = glow.color;
        const originY = y + foot - v.lift - hop;
        const sAbs = scale * scaleK;
        const widthFactor = portalFade < 1 ? 0.55 + 0.45 * portalFade : 1;
        const breathe = !moving && !reduced && !stunned ? 1 + Math.sin(time * 0.005 + v.phase * 6.28) * 0.015 : 1;
        const burrowSquash = under ? 0.84 : 1;
        const portalLean = portalFade < 1 && !reduced ? (1 - portalFade) * 0.12 * v.facing : 0;
        object.setPosition(x, originY).setDepth(depth).setRotation(v.bankRad + portalLean)
          .setScale(turn.scaleXFactor * widthFactor * sAbs, sAbs * burrowSquash * breathe).setAlpha(alphaK);
        const topPx = originY - bounds.top * sAbs;
        const leftPx = v.facing > 0 ? x + bounds.left * sAbs : x - (bounds.left + bounds.width) * sAbs;
        const bb = v.boundsBox;
        bb.footY = y; bb.left = leftPx; bb.top = topPx; bb.right = leftPx + bounds.width * sAbs; bb.bottom = topPx + bounds.height * sAbs;
        v.bounds = bb;
        this.footprints.push(bb);
        object.animationState.timeScale = reduced || s.pause.length ? 0 : 1;
        const walk = object.animationState.getTrack(0);
        if (walk) {
          walk.timeScale = !moving ? 0 : v.emaSpeedPx > 0.5
            ? r6WalkTimeScale(v.emaSpeedPx, stridePx, sAbs)
            : e.speedBP / 10000;
        }
        const far = path.length - progress > 6000;
        const interval = quality < 2 || e.kind === 'boss' ? 0 : far ? 100 : 50;
        v.spine.poseMs += delta;
        if (v.spine.poseMs >= interval) {
          // 갱신을 건너뛴 시간만큼 자세를 전진시킨다. 길 위 위치는 매 프레임 위에서 따로 보간한다.
          object.updatePose(v.spine.poseMs);
          v.spine.poseMs = 0;
        }
      } else {
        // 그림 시트의 걸음은 보간된 진행 거리에 맞춘다.
        const pose = enemyPose({ kind: e.kind, phase: v.phase, time: time / 1000, speedBP: e.speedBP, moving, frames: art.frames, reducedMotion: reduced,
          distance: toWorld(progress), ...(v.hitAt === null ? {} : { hitAge: (time - v.hitAt) / 1000 }) });
        const hitKey = `${art.base}.hit`;
        const hitArt = pose.hit && scene.textures.exists(hitKey);
        const size = CELL_PX * art.displayCells * scaleK;
        const sprY = y + foot - pose.bob - v.lift - hop;
        const sprH = size * pose.squashY;
        v.sprite!.setTexture(hitArt ? hitKey : art.framed ? `${art.base}.${pose.frame}` : art.base)
          .setPosition(x, sprY).setFlipX(v.facing < 0).setDepth(depth)
          .setDisplaySize(size, sprH).setAlpha(alphaK);
        const leftPx = x - art.originX * size;
        const topPx = sprY - art.originY * sprH;
        const bb = v.boundsBox;
        bb.footY = y; bb.left = leftPx; bb.top = topPx; bb.right = leftPx + size; bb.bottom = topPx + sprH;
        v.bounds = bb;
        this.footprints.push(bb);
        if (!this.assets) this.tint(v, e, time, hitArt);
      }
      if (e.hp < v.prevHp) {
        if (!reduced && quality < 2) {
          v.trailHp = Math.max(v.trailHp, v.prevHp);
          v.trailUntilMs = time + 120;
        } else {
          v.trailHp = e.hp;
          v.trailUntilMs = 0;
        }
      } else if (e.hp > v.prevHp || time >= v.trailUntilMs) {
        v.trailHp = e.hp;
        if (e.hp > v.prevHp) v.trailUntilMs = 0;
      }
      v.prevHp = e.hp;

      const top = y - v.lift - hop;
      const boss = e.kind === 'boss';
      const r6Boss = Boolean(this.assets && boss);
      let qItem = this.hpQueuePool[hpQueueLen];
      if (!qItem) {
        qItem = createHpQueueItem();
        this.hpQueuePool.push(qItem);
      }
      const metrics = hpBarMetrics(cssPerWorld, boss, e.elite !== null, qItem.metrics);
      const bx = x - metrics.width / 2;
      const bossBarY = v.m3d ? v.m3d.headTop - metrics.height - 9 : top + foot - (v.spine?.headOffset ?? CELL_PX * .78) - 9;
      const by = r6Boss ? Math.max(scene.cameras.main.worldView.y + 4, bossBarY)
        : v.m3d ? v.m3d.headTop - metrics.height - 6
        : top - CELL_PX * (boss ? .78 : .44);
      const barAlpha = (under ? BURROW_ALPHA : 1) * portalFade;
      if (v.badge) v.badge.setPosition(x, v.m3d ? by - 6 : top - CELL_PX * (boss ? 0.86 : 0.5)).setDepth(DEPTH.units + y + 0.6).setAlpha(alphaK);
      // 특성 배지: 체력 막대 왼쪽 끝 옆(막대 세로 중앙). 우측 상태 도형과 겹치지 않게 분리한다.
      if (v.trait) v.trait.setPosition(bx - TRAIT_BADGE_PX / 2 - 2, by + metrics.height / 2).setDepth(DEPTH.ui).setAlpha(alphaK);
      const status = bossStatus(balance, e, s.tick);
      if (status) this.bossMarks(status, x, y, progress, time, moving, palette);
      const badges = collectStatusBadges(e, s.tick, qItem.badges);
      const showBar = e.hp < e.maxHp || r6Boss;
      if (showBar || badges.rightSlots.length > 0 || badges.stunned || badges.grounded) {
        qItem.enemy = e;
        qItem.x = x;
        qItem.y = y;
        qItem.foot = foot;
        qItem.bx = bx;
        qItem.by = by;
        qItem.trailRatio = v.trailHp > e.hp ? Math.min(1, v.trailHp / Math.max(1, e.maxHp)) : 0;
        qItem.portalFade = portalFade;
        qItem.barAlpha = barAlpha;
        qItem.showBar = showBar;
        qItem.r6Boss = r6Boss;
        qItem.priority = hpBarDrawPriority(e);
        hpQueueLen++;
      }
    }
    // 소규모(보통 1~25) 안정 삽입 정렬로 배열·클로저 할당 없이 우선순위 정렬한다.
    for (let i = 1; i < hpQueueLen; i++) {
      const cur = this.hpQueuePool[i]!;
      const curPrio = cur.priority;
      let j = i - 1;
      while (j >= 0 && this.hpQueuePool[j]!.priority > curPrio) {
        this.hpQueuePool[j + 1] = this.hpQueuePool[j]!;
        j--;
      }
      this.hpQueuePool[j + 1] = cur;
    }
    for (let i = 0; i < hpQueueLen; i++) this.drawHpAndBadges(this.hpQueuePool[i]!, palette);
    for (const [id, v] of this.enemies) if (!seen.has(id)) {
      v.sprite?.destroy();
      if (v.m3d) this.releaseM3d(v.m3d.sprite, v.m3d.species, v.m3d.glow);
      if (v.spine) this.releaseSpine(v.spine.rigKey, v.spine.species, v.spine.object, v.spine.hook);
      this.releaseShadow(v);
      this.releaseRing(v);
      this.enteredBossIds.delete(id);
      v.badge?.destroy();
      v.trait?.destroy();
      this.enemies.delete(id);
    }
    // 그려지기 전에 사라진 적(같은 틱 처치 등)의 예약은 버린다.
    if (this.pendingIntros.size > 0) {
      for (const id of this.pendingIntros.keys()) if (!hasEnemyId(s.enemies, id)) this.pendingIntros.delete(id);
    }
  }

  /** 혼전 우선순위에 맞춰 체력바(최소 CSS 3px/5px, 빈 트랙, 피격 잔상, 눈금)와 상태 도형을 그린다. */
  private drawHpAndBadges(item: HpQueueItem, palette: R6BattlePalette) {
    const e = item.enemy!;
    const { x, y, foot, bx, by, metrics, trailRatio, portalFade, barAlpha, showBar, r6Boss, badges } = item;
    this.hpBarsHasInk = true;
    const g = this.hpBars;
    const boss = e.kind === 'boss';
    if (showBar) {
      const ratio = Math.max(0, Math.min(1, e.hp / Math.max(1, e.maxHp)));
      const border = metrics.border;
      g.fillStyle(palette.carbon, 0.94 * barAlpha).fillRect(bx - border, by - border, metrics.width + border * 2, metrics.height + border * 2);
      g.fillStyle(palette.hpTrack, 0.92 * barAlpha).fillRect(bx, by, metrics.width, metrics.height);
      if (trailRatio > ratio) {
        g.fillStyle(0xf8f4ec, 0.85 * barAlpha).fillRect(bx, by, Math.max(1, metrics.width * trailRatio), metrics.height);
      }
      if (e.hp > 0) {
        const fillW = Math.max(1, metrics.width * ratio);
        g.fillStyle(hpFillColor(ratio, boss, palette), barAlpha).fillRect(bx, by, fillW, metrics.height);
      }
      for (const tickFrac of metrics.ticks) {
        const tx = bx + Math.round(metrics.width * tickFrac);
        g.fillStyle(palette.carbon, 0.8 * barAlpha).fillRect(tx, by, 1, metrics.height);
      }
      if (r6Boss) {
        g.fillStyle(palette.carbon, portalFade).fillTriangle(bx - 13, by - 2, bx - 2, by - 2, bx - 7.5, by + metrics.height + 3);
        g.fillStyle(palette.amber, portalFade).fillTriangle(bx - 11, by - 1, bx - 4, by - 1, bx - 7.5, by + metrics.height + 1);
      }
    }
    const rightY = by + metrics.height / 2;
    const rightStartX = bx + metrics.width + 7;
    const rightSlots = badges.rightSlots;
    for (let idx = 0; idx < rightSlots.length; idx++) {
      this.drawStatusShape(g, rightSlots[idx]!, rightStartX + idx * 10, rightY, barAlpha, palette);
    }
    if (badges.stunned) {
      const sx = x, sy = by - 6;
      g.fillStyle(palette.carbon, barAlpha).fillRect(sx - 4, sy - 1.5, 8, 3).fillRect(sx - 1.5, sy - 4, 3, 8);
      g.fillStyle(palette.stun, barAlpha).fillRect(sx - 3, sy - 1, 6, 2).fillRect(sx - 1, sy - 3, 2, 6);
    }
    if (badges.grounded) {
      const gy = y + foot + 3;
      g.lineStyle(2.2, palette.carbon, barAlpha)
        .lineBetween(x - 6, gy - 2, x - 3, gy + 1).lineBetween(x - 3, gy + 1, x, gy - 2)
        .lineBetween(x + 1, gy - 2, x + 4, gy + 1).lineBetween(x + 4, gy + 1, x + 7, gy - 2);
      g.lineStyle(1.2, palette.teal, barAlpha)
        .lineBetween(x - 6, gy - 2, x - 3, gy + 1).lineBetween(x - 3, gy + 1, x, gy - 2)
        .lineBetween(x + 1, gy - 2, x + 4, gy + 1).lineBetween(x + 4, gy + 1, x + 7, gy - 2);
    }
  }

  /** 색약·무음 교실 환경을 위한 도형 + 색상 이중 상태 표식(냉기 결정, 화염 삼각, 취약 마름모). */
  private drawStatusShape(g: Phaser.GameObjects.Graphics, kind: StatusBadgeKind, cx: number, cy: number, alpha: number, palette: R6BattlePalette) {
    if (kind === 'frost') {
      g.fillStyle(palette.carbon, alpha).fillTriangle(cx, cy - 6, cx + 5, cy, cx, cy + 6).fillTriangle(cx, cy - 6, cx - 5, cy, cx, cy + 6);
      g.fillStyle(palette.teal, alpha).fillTriangle(cx, cy - 4.5, cx + 3.5, cy, cx, cy + 4.5).fillTriangle(cx, cy - 4.5, cx - 3.5, cy, cx, cy + 4.5);
      g.lineStyle(1, palette.silver, alpha).lineBetween(cx - 1.5, cy + 1, cx, cy - 2.5);
      return;
    }
    if (kind === 'burn') {
      g.fillStyle(palette.carbon, alpha).fillTriangle(cx, cy - 5.5, cx - 4.5, cy + 4, cx + 4.5, cy + 4);
      g.fillStyle(palette.burn, alpha).fillTriangle(cx, cy - 3.8, cx - 3, cy + 2.8, cx + 3, cy + 2.8);
      return;
    }
    g.fillStyle(palette.carbon, alpha).fillTriangle(cx, cy + 5.5, cx - 4.5, cy - 3.5, cx + 4.5, cy - 3.5);
    g.fillStyle(palette.danger, alpha).fillTriangle(cx, cy + 3.8, cx - 3, cy - 2.2, cx + 3, cy - 2.2);
  }

  /** 3D 프리렌더 몬스터를 붙인다. 아틀라스가 아직 없으면 false(호출 쪽이 Spine을 대역으로 쓴다). */
  private addModel3d(v: EnemyView, enemy: Enemy): boolean {
    if (!this.c.projected) return false;
    const model = this.assets?.enemyModel3d(enemy);
    if (!model) return false;
    const species = (SPECIES_SET.has(enemy.faction) ? enemy.faction : 'human') as Species;
    const { meta, scale } = model;
    const frame = monster3dFrameName('walk', 's', 0);
    const pooled = this.m3dPool.pop();
    let sprite: Phaser.GameObjects.Image;
    let glow: ImageGlowState;
    if (pooled) {
      sprite = pooled.sprite;
      glow = pooled.glow;
      glow.alpha = 0;
      glow.color = 0;
      sprite.setTexture(model.key, frame).setOrigin(meta.origin.move[0], meta.origin.move[1])
        .setVisible(true).setActive(true).setAlpha(1).setRotation(0)
        .setTintMode(Phaser.TintModes.MULTIPLY).clearTint().setName(`r6:enemy:${enemy.id}`);
    } else {
      sprite = this.c.scene.add.image(0, 0, model.key, frame)
        .setOrigin(meta.origin.move[0], meta.origin.move[1]).setName(`r6:enemy:${enemy.id}`);
      glow = { alpha: 0, color: 0 };
      attachImageThreatGlow(sprite, this.c.scene, () => this.c.bridge.controller.renderQuality.current, glow);
    }
    if (v.spine) {
      this.releaseSpine(v.spine.rigKey, v.spine.species, v.spine.object, v.spine.hook);
      v.spine = null;
    }
    v.sprite?.destroy();
    v.sprite = null;
    v.m3d = {
      sprite, species, meta, scale, texelPerWorld: model.texelPerWorld, dir: null, frame,
      hitStart: -Infinity, headTop: 0, baseScale: scale / model.texelPerWorld, glow,
    };
    return true;
  }

  /** 쓰러진 3D 몬스터: 쓰러짐 프레임 → 누운 채 잠시 → 흐려지며 사라짐. */
  private advanceFallingModels(delta: number) {
    for (let i = this.fallingModels.length - 1; i >= 0; i--) {
      const f = this.fallingModels[i]!;
      f.elapsedMs += delta;
      const playMs = (f.meta.frames.fall / f.meta.fps) * 1000;
      const frame = monster3dOnceFrame(f.elapsedMs, f.meta.frames.fall, f.meta.fps, true) ?? f.meta.frames.fall - 1;
      if (frame !== f.lastFrame) {
        f.lastFrame = frame;
        f.sprite.setFrame(monster3dFrameName('fall', f.dir, frame));
      }
      if (f.lift > 0) {
        // 중력처럼 점점 빨라지며 쓰러짐 동작 앞 60% 동안 땅에 닿는다.
        const drop = Math.min(1, (f.elapsedMs / (playMs * 0.6)) ** 2);
        f.sprite.setY(f.groundY - f.lift * (1 - drop));
      }
      const fadeAt = playMs + FALL_HOLD_MS;
      if (f.elapsedMs >= fadeAt + FALL_FADE_MS) {
        this.releaseM3d(f.sprite, f.species, f.glow);
        this.fallingModels.splice(i, 1);
      } else if (f.elapsedMs > fadeAt) {
        f.sprite.setAlpha(f.baseAlpha * (1 - (f.elapsedMs - fadeAt) / FALL_FADE_MS));
      }
    }
  }

  private addSpine(v: EnemyView, enemy: Enemy) {
    const art = this.assets?.enemyArt(enemy);
    if (!art) return;
    const { scene, bridge } = this.c;
    const species = (SPECIES_SET.has(enemy.faction) ? enemy.faction : 'human') as Species;
    let object: SpineGameObject | undefined;
    let fromPool = false;
    try {
      const data = scene.spine.getSkeletonData(art.data, art.atlas);
      if (!data.findSkin(art.skin) || !data.findAnimation(art.rig.walk)) return;
      const pooled = this.spinePool.acquire(art.data);
      if (pooled) {
        object = pooled;
        fromPool = true;
        object.setVisible(true).setActive(true).setAlpha(1).setRotation(0).setScale(1).setName(`r6:enemy:${enemy.id}`);
      } else {
        object = scene.add.spine(0, 0, art.data, art.atlas, { renderer: 'phaser' }).setName(`r6:enemy:${enemy.id}`);
        object.removeFromUpdateList();
      }
      const spineObj = object;
      const hook: SpineHookState = this.hookStates.get(spineObj) ?? {
        entityId: enemy.entityId,
        flashUntil: v.flashUntil,
        hitTint: FLASH_TINT,
        bodyTint: null,
        falling: false,
        lightGround: bridge.lightTheme,
        glow: { alpha: 0, color: 0 },
      };
      hook.entityId = enemy.entityId;
      hook.flashUntil = v.flashUntil;
      hook.hitTint = FLASH_TINT;
      hook.bodyTint = null;
      hook.falling = false;
      hook.lightGround = bridge.lightTheme;
      this.hookStates.set(spineObj, hook);
      if (!fromPool && this.c.projected) {
        attachR6SilhouetteOutline(spineObj, scene, () => bridge.controller.renderQuality.current, {
          getEntityId: () => this.hookStates.get(spineObj)?.entityId,
          getHitFlash: () => {
            const state = this.hookStates.get(spineObj);
            return state && scene.time.now < state.flashUntil ? 1 : 0;
          },
          getHitFlashTint: () => this.hookStates.get(spineObj)?.hitTint ?? FLASH_TINT,
          getBodyTint: () => this.hookStates.get(spineObj)?.bodyTint ?? null,
          isFalling: () => Boolean(this.hookStates.get(spineObj)?.falling),
          isLightGround: () => Boolean(this.hookStates.get(spineObj)?.lightGround),
          getThreatGlow: () => this.hookStates.get(spineObj)?.glow ?? null,
        });
      }
      object.animationState.clearTracks();
      object.skeleton.setSkin(art.skin);
      object.skeleton.setupPoseSlots();
      object.skeleton.setupPose();
      const boundsKey = art.data + ':' + art.skin;
      let bounds = this.spineBounds.get(boundsKey);
      if (!bounds) {
        object.updatePose(0);
        const setup = object.skeleton.getBoundsRect();
        // Phaser용 Spine은 Y축이 아래로 증가한다.
        bounds = { width: setup.width, height: setup.height, left: setup.x, top: -setup.y };
        this.spineBounds.set(boundsKey, bounds);
      }
      const baseScale = art.scale * (enemy.derived ? 0.8 : 1);
      const scale = this.c.projected ? r6EnemyScale(baseScale, bounds.height, enemy.kind === 'boss') : baseScale;
      object.animationState.timeScale = 1;
      object.animationState.setAnimation(0, art.rig.walk, true).trackTime = bridge.reducedMotion ? 0 : v.phase;
      if (enemy.kind === 'boss' && art.rig.bossEnter && !bridge.reducedMotion && !this.enteredBossIds.has(enemy.id) && data.findAnimation(art.rig.bossEnter)) {
        this.enteredBossIds.add(enemy.id);
        object.animationState.setAnimation(2, art.rig.bossEnter, false);
        object.animationState.addEmptyAnimation(2, 0.1, 0);
      }
      object.updatePose(0);
      v.spine = {
        object,
        rigKey: art.data,
        species,
        hook,
        scale,
        stridePx: art.rig.stridePx ?? r6EnemyStridePx(enemy.entityId),
        headOffset: bounds.top * scale,
        bounds,
        hit: art.rig.hit && data.findAnimation(art.rig.hit) ? art.rig.hit : undefined,
        fall: art.rig.fall && data.findAnimation(art.rig.fall) ? art.rig.fall : undefined,
        poseMs: 0,
      };
      v.sprite?.destroy();
      v.sprite = null;
    } catch {
      if (object && !fromPool) object.destroy();
      else if (object && fromPool) this.spinePool.release(art.data, species, object);
    }
  }

  /** 비행 적의 땅 그림자: 몸이 높을수록 조금 작고 옅다. R6에서는 1px 이중 테두리를 절제해 본체에 붙여 보인다. */
  private flyerShadow(x: number, footY: number, cells: number, lift: number, palette: R6BattlePalette = r6BattlePalette(false)) {
    this.groundHasInk = true;
    if (this.assets && this.c.projected) {
      const spec = r6FlyerShadowSpec(cells, lift, CELL_PX);
      const sy = footY + spec.offsetY;
      this.ground.fillStyle(palette.carbon, spec.fillAlpha).fillEllipse(x, sy, spec.width, spec.height);
      this.ground.lineStyle(1, palette.carbon, spec.outerAlpha).strokeEllipse(x, sy, spec.width, spec.height);
      if (spec.width > 8 && spec.height > 4) {
        this.ground.lineStyle(1, palette.teal, spec.tealAlpha).strokeEllipse(x, sy, spec.width - 4, spec.height - 2.5);
      }
      return;
    }
    const k = 1 - 0.25 * Math.min(1, lift / (CELL_PX * 0.28));
    const w = CELL_PX * cells * 0.62 * k;
    const h = CELL_PX * 0.17 * k;
    this.ground.fillStyle(PALETTE.outline, 0.3 * k + 0.05).fillEllipse(x, footY, w, h);
  }

  /** 지상 R6 적의 발밑 접지 그림자: 발 크기에 맞춰 작고 옅게 깔아 번잡함을 덜어 낸다. */
  private groundShadow(x: number, footY: number, cells: number, boss: boolean) {
    this.groundHasInk = true;
    const w = CELL_PX * Math.min(boss ? 0.74 : 0.44, cells * 0.36);
    const h = CELL_PX * (boss ? 0.14 : 0.09);
    this.ground.fillStyle(R6_COLORS.carbon, 0.24).fillEllipse(x, footY, w, h);
  }

  /** 대장이 지금 하는 일(상태로 읽는다): 북소리 원, 방패 고리, 돌진 먼지 줄(땅), 겹방패 점(머리 위). */
  private bossMarks(st: BossStatus, x: number, y: number, progress: number, time: number, moving: boolean, palette: R6BattlePalette) {
    const g = this.ground;
    const path = this.c.bridge.controller.ctx.path;
    if (st.rallyMilli > 0) {
      const r = toWorld(st.rallyMilli);
      g.fillStyle(palette.amber, 0.14).fillCircle(x, y, r).lineStyle(2.5, palette.amber, 0.78).strokeCircle(x, y, r);
      this.groundHasInk = true;
    }
    if (st.dash && moving) {
      this.groundHasInk = true;
      // 지나온 길 위, 대장 그림 뒤끝부터 먼지 세 덩이. 앞쪽이 진하고 뒤로 갈수록 옅다. 움직임 줄이기면 제자리에 둔다.
      const drift = this.c.bridge.reducedMotion ? 0 : (time % 240) / 240;
      for (let i = 0; i < 3; i++) {
        const back = positionAt(path, Math.max(0, progress - 520 - (i + drift) * 230));
        const r = CELL_PX * (0.17 - i * 0.025), a = (1 - i * 0.25) * (1 - 0.4 * drift);
        const backPoint = fieldPositionInto(this.c, back.x, back.y, this.tmpAux);
        const bx = backPoint.x, by = backPoint.y + (this.c.projected ? 0 : FOOT) - r * 0.4;
        g.fillStyle(palette.carbon, 0.8 * a).fillEllipse(bx, by, r * 2 + 5, r * 1.3 + 5);
        g.fillStyle(palette.silver, a).fillEllipse(bx, by, r * 2, r * 1.3);
      }
    }
    if (st.stance) {
      this.groundHasInk = true;
      g.lineStyle(7, palette.carbon, 0.85).strokeEllipse(x, y + FOOT, CELL_PX * 1.25, CELL_PX * 0.44);
      g.lineStyle(3.5, palette.slate, 1).strokeEllipse(x, y + FOOT, CELL_PX * 1.25, CELL_PX * 0.44);
    }
    if (st.wardDots > 0) {
      this.hpBarsHasInk = true;
      const cy = y - CELL_PX * 0.92;
      for (const dx of wardDotOffsets(st.wardDots)) this.shieldDot(x + dx, cy, palette);
    }
  }

  /** 작은 방패 점(위 네모 + 아래 뾰족), R6 다크 카본 외곽선. */
  private shieldDot(x: number, y: number, palette: R6BattlePalette) {
    const g = this.hpBars;
    g.fillStyle(palette.carbon, 1).fillRoundedRect(x - 5.5, y - 6, 11, 8, 2.5).fillTriangle(x - 5.5, y + 1, x + 5.5, y + 1, x, y + 7);
    g.fillStyle(palette.teal, 1).fillRoundedRect(x - 3.5, y - 4, 7, 5, 1.5).fillTriangle(x - 3.5, y + 0.5, x + 3.5, y + 0.5, x, y + 4.5);
  }

  /** 종족 그림 id → 기존 enemy.<kind>.<n>(프레임을 더 납품하면 그만큼) → 임시 대역 순으로 고른다(assets.ts enemyArt). */
  private artOf(e: Enemy): EnemyArt {
    // 종족 표에 없는 적(종족 이전 저장 등)은 그 종류의 기존 그림으로 둔다.
    const b = this.c.bridge.controller.ctx.balance;
    const id = b.factions[e.faction] ? enemyArtId(b, e) : `enemy.${e.kind}`;
    const key = `${id}|${e.kind}`;
    let art = this.arts.get(key);
    if (!art) { art = enemyArt(id, e.kind, k => this.c.scene.textures.exists(k)); this.arts.set(key, art); }
    return art;
  }

  /** 피격 점멸은 흰색 채움 대신 밝기만 더한다. 피격 원화가 있으면 그 그림이 피격을 보여 주므로 덮지 않는다. */
  private tint(v: EnemyView, e: Enemy, time: number, hitArt: boolean) {
    if (time < v.flashUntil && !hitArt) { v.sprite!.setTint(FLASH_TINT).setTintMode(Phaser.TintModes.ADD); return; }
    v.sprite!.setTintMode(Phaser.TintModes.MULTIPLY);
    const tick = this.c.bridge.controller.state.tick;
    let slowed = false;
    for (let i = 0; i < e.slows.length; i++) if (e.slows[i]!.untilTick > tick) { slowed = true; break; }
    if (slowed) v.sprite!.setTint(0xb9e2ff);
    else v.sprite!.clearTint();
  }
}
