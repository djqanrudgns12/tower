import type Phaser from 'phaser';
import type { SpineGameObject } from '@esotericsoftware/spine-phaser-v4';
import { SPECIES, type Species } from '../../contracts/balanceV2';
import { positionAt } from '../../domain/geometry';
import type { Enemy } from '../../domain/types';
import { PALETTE } from '../art';
import { CELL_PX, type EnemyArt } from '../assets';
import { r6FlyerShadowSpec, type ImageGlowState } from '../r6/enemyDisplay';
import type { ThreatGlow } from '../r6/glowCues';
import { R6_COLORS, type R6BattlePalette } from '../r6/manifest';
import type { Monster3dDir, Monster3dMeta } from '../r6/monsters3d';
import type { EnemyFootprint } from '../r6/padOutline';
import { wardDotOffsets, type BossStatus, type SpawnIntro } from './cues';
import { hpFillColor, type EnemyStatusBadges, type HpBarMetrics, type StatusBadgeKind } from './readability';
import { fieldPositionInto, toWorld, type LayerContext } from './shared';

/** 발밑 기준점: 길 위치보다 0.14칸 아래(적 그림의 발). */
export const ENEMY_FOOT_PX = CELL_PX * 0.14;
export const SOFT_SHADOW_KEY = 'r6.shadow.soft';
export const THREAT_RING_KEY = 'r6.threat.ring';
export const SPECIES_SET: ReadonlySet<string> = new Set<string>(SPECIES);
export const NO_SQUASH = { sx: 1, sy: 1 };
/** 쓰러진 3D 몬스터를 다 눕힌 뒤 머무는 시간과 사라지는 시간(ms). */
export const FALL_HOLD_MS = 520;
export const FALL_FADE_MS = 360;
export const MAX_FALLING_MODELS = 28;
export const M3D_POOL_CAP = 48;
/** 3D 몬스터 피격 첫 순간의 강한 흰 점멸(ADD) 길이·색. 그 뒤는 타워별 점멸색으로 이어진다. */
export const M3D_POP_MS = 70;
export const M3D_POP_TINT = 0x8a8a8a;
/** 3D 몬스터는 몸이 커서 밀림도 키운다. */
export const M3D_KNOCK_K = 1.7;
/** 피격 점멸: 원화에 더하는 밝기(ADD, 약 25%)와 같은 적의 점멸 최소 간격(R4 PRD §9.2: 300ms에 한 번). */
export const FLASH_TINT = 0x404040;
export const FLASH_GAP_MS = 300;
/** 특성 배지 크기(px). 체력 막대 왼쪽 끝 옆(막대와 같은 높이)에 붙여 정예 배지·체력 막대와 겹치지 않게 한다. */
export const TRAIT_BADGE_PX = 18;
/** 땅굴 속(표적이 안 되는 구간)에서 적 그림·배지·체력 막대의 투명도(prd-r4 §7.2 E). */
export const BURROW_ALPHA = 0.25;
/** 비행 몸이 오르내릴 때 따라가는 시간(ms). */
export const LIFT_EASE_MS = 140;
/** 발밑 위협 고리 밝기 배율(테두리 빛보다 한 단계 약하게). */
export const THREAT_RING_K = 0.5;

export function hasEnemyId(enemies: readonly Enemy[], id: number): boolean {
  for (let i = 0; i < enemies.length; i++) if (enemies[i]!.id === id) return true;
  return false;
}

export interface HpQueueItem {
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

export function createHpQueueItem(): HpQueueItem {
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

export interface EnemyView {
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

export interface EnemyModel3d {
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

export interface FallingModel {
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

export interface PooledM3d {
  sprite: Phaser.GameObjects.Image;
  species: Species;
  glow: ImageGlowState;
}

export interface SpineHookState {
  entityId: string | undefined;
  flashUntil: number;
  hitTint: number;
  bodyTint: number | null;
  falling: boolean;
  lightGround: boolean;
  /** 진격 테두리 빛(그리기 단계가 읽는다). */
  glow: ThreatGlow;
}

export interface EnemySpine {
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

export interface FallingEntry {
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
export class SpineRigPool {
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

export function ensureSoftShadowTexture(scene: Phaser.Scene): boolean {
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

/** 흰 타원 고리(가운데 비고 가장자리에서 부드럽게 사라짐). 색은 개체마다 setTint로 입힌다. */
export function ensureThreatRingTexture(scene: Phaser.Scene): boolean {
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

/** 색약·무음 교실 환경을 위한 도형 + 색상 이중 상태 표식(냉기 결정, 화염 삼각, 취약 마름모). */
export function drawStatusShape(
  g: Phaser.GameObjects.Graphics,
  kind: StatusBadgeKind,
  cx: number,
  cy: number,
  alpha: number,
  palette: R6BattlePalette,
): void {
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

/** 혼전 우선순위에 맞춰 체력바(최소 CSS 3px/5px, 빈 트랙, 피격 잔상, 눈금)와 상태 도형을 그린다. */
export function drawHpAndBadgesView(g: Phaser.GameObjects.Graphics, item: HpQueueItem, palette: R6BattlePalette): void {
  const e = item.enemy!;
  const { x, y, foot, bx, by, metrics, trailRatio, portalFade, barAlpha, showBar, r6Boss, badges } = item;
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
    drawStatusShape(g, rightSlots[idx]!, rightStartX + idx * 10, rightY, barAlpha, palette);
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

/** 작은 방패 점(위 네모 + 아래 뾰족), R6 다크 카본 외곽선. */
export function drawShieldDot(g: Phaser.GameObjects.Graphics, x: number, y: number, palette: R6BattlePalette): void {
  g.fillStyle(palette.carbon, 1).fillRoundedRect(x - 5.5, y - 6, 11, 8, 2.5).fillTriangle(x - 5.5, y + 1, x + 5.5, y + 1, x, y + 7);
  g.fillStyle(palette.teal, 1).fillRoundedRect(x - 3.5, y - 4, 7, 5, 1.5).fillTriangle(x - 3.5, y + 0.5, x + 3.5, y + 0.5, x, y + 4.5);
}

/** 비행 적의 땅 그림자: 몸이 높을수록 조금 작고 옅다. R6에서는 1px 이중 테두리를 절제해 본체에 붙여 보인다. */
export function drawFlyerShadowView(
  g: Phaser.GameObjects.Graphics,
  r6Projected: boolean,
  x: number,
  footY: number,
  cells: number,
  lift: number,
  palette: R6BattlePalette,
): void {
  if (r6Projected) {
    const spec = r6FlyerShadowSpec(cells, lift, CELL_PX);
    const sy = footY + spec.offsetY;
    g.fillStyle(palette.carbon, spec.fillAlpha).fillEllipse(x, sy, spec.width, spec.height);
    g.lineStyle(1, palette.carbon, spec.outerAlpha).strokeEllipse(x, sy, spec.width, spec.height);
    if (spec.width > 8 && spec.height > 4) {
      g.lineStyle(1, palette.teal, spec.tealAlpha).strokeEllipse(x, sy, spec.width - 4, spec.height - 2.5);
    }
    return;
  }
  const k = 1 - 0.25 * Math.min(1, lift / (CELL_PX * 0.28));
  const w = CELL_PX * cells * 0.62 * k;
  const h = CELL_PX * 0.17 * k;
  g.fillStyle(PALETTE.outline, 0.3 * k + 0.05).fillEllipse(x, footY, w, h);
}

/** 지상 R6 적의 발밑 접지 그림자: 발 크기에 맞춰 작고 옅게 깔아 번잡함을 덜어 낸다. */
export function drawGroundShadowView(g: Phaser.GameObjects.Graphics, x: number, footY: number, cells: number, boss: boolean): void {
  const w = CELL_PX * Math.min(boss ? 0.74 : 0.44, cells * 0.36);
  const h = CELL_PX * (boss ? 0.14 : 0.09);
  g.fillStyle(R6_COLORS.carbon, 0.24).fillEllipse(x, footY, w, h);
}

/**
 * 대장이 지금 하는 일(상태로 읽는다): 북소리 원, 방패 고리, 돌진 먼지 줄(땅), 겹방패 점(머리 위).
 * 반환 비트마스크: 1 = ground에 그림, 2 = hpBars에 그림.
 */
export function drawBossMarksView(
  c: LayerContext,
  ground: Phaser.GameObjects.Graphics,
  hpBars: Phaser.GameObjects.Graphics,
  tmpAux: { x: number; y: number },
  st: BossStatus,
  x: number,
  y: number,
  progress: number,
  time: number,
  moving: boolean,
  palette: R6BattlePalette,
): number {
  const path = c.bridge.controller.ctx.path;
  let mask = 0;
  if (st.rallyMilli > 0) {
    const r = toWorld(st.rallyMilli);
    ground.fillStyle(palette.amber, 0.14).fillCircle(x, y, r).lineStyle(2.5, palette.amber, 0.78).strokeCircle(x, y, r);
    mask |= 1;
  }
  if (st.dash && moving) {
    mask |= 1;
    // 지나온 길 위, 대장 그림 뒤끝부터 먼지 세 덩이. 앞쪽이 진하고 뒤로 갈수록 옅다. 움직임 줄이기면 제자리에 둔다.
    const drift = c.bridge.reducedMotion ? 0 : (time % 240) / 240;
    for (let i = 0; i < 3; i++) {
      const back = positionAt(path, Math.max(0, progress - 520 - (i + drift) * 230));
      const r = CELL_PX * (0.17 - i * 0.025), a = (1 - i * 0.25) * (1 - 0.4 * drift);
      const backPoint = fieldPositionInto(c, back.x, back.y, tmpAux);
      const bx = backPoint.x, by = backPoint.y + (c.projected ? 0 : ENEMY_FOOT_PX) - r * 0.4;
      ground.fillStyle(palette.carbon, 0.8 * a).fillEllipse(bx, by, r * 2 + 5, r * 1.3 + 5);
      ground.fillStyle(palette.silver, a).fillEllipse(bx, by, r * 2, r * 1.3);
    }
  }
  if (st.stance) {
    mask |= 1;
    ground.lineStyle(7, palette.carbon, 0.85).strokeEllipse(x, y + ENEMY_FOOT_PX, CELL_PX * 1.25, CELL_PX * 0.44);
    ground.lineStyle(3.5, palette.slate, 1).strokeEllipse(x, y + ENEMY_FOOT_PX, CELL_PX * 1.25, CELL_PX * 0.44);
  }
  if (st.wardDots > 0) {
    mask |= 2;
    const cy = y - CELL_PX * 0.92;
    for (const dx of wardDotOffsets(st.wardDots)) drawShieldDot(hpBars, x + dx, cy, palette);
  }
  return mask;
}
