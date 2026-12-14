import type Phaser from 'phaser';
import type { DomainEvent } from '../../domain/events';
import type { RunState } from '../../domain/types';
import { auraReaches, towerStats } from '../../domain/towers';
import { CELL_PX } from '../assets';
import { isColorblind } from '../bridge';
import { DEPTH, fieldPosition, fieldPositionInto, toWorld, type LayerContext } from '../layers/shared';
import { R6_VFX_ATLAS_KEY } from './BattleAssets';
import { ensureVfxAtlas, IndexPool, VFX_FRAMES, VFX_POOL_SIZE, type VfxFrame } from './combatVfxAtlas';
import { drawCueSlot, drawEllipseCoords, PTS_PER_CUE, type CueKind, type CueSlot } from './combatVfxDraw';
import {
  BLEND_NORMAL,
  DEPTH_AIR_NORMAL,
  DEPTH_GROUND_ADD,
  DEPTH_GROUND_NORMAL,
  VfxParticlePool,
  type FlipOpts,
} from './combatVfxParticles';
import { r6BattlePalette, type R6BattlePalette } from './manifest';
import { R6_MAP_SCALE, R6_MAP_SQUASH } from './mapProjection';
import {
  explosionSize,
  fragmentCount,
  HEAVY_HIT_FLASH_MS,
  IMPACT_SHAKE_MS,
  impactShakePx,
  killDustSize,
  MORTAR_SCORCH_MS,
  MORTAR_SHAKE_GAP_MS,
  prismDelay,
  railLanes,
  shakeDecay,
  shakeIntensity,
  speciesKillTint,
  vfxGraphicsBudget,
  weaponStageScale,
  type Vfx3dEffect,
} from './vfxTiming';

export { ensureVfxAtlas, IndexPool, VFX_FRAMES, VFX_POOL_SIZE, type VfxFrame };

type Graphics = Phaser.GameObjects.Graphics;
type Point = { x: number; y: number };
type Strike = Extract<DomainEvent, { type: 'strike' }>;
type Impact = Extract<DomainEvent, { type: 'areaImpact' }>;
type MuzzleLookup = (towerId: number, out: { x: number; y: number }, barrelIndex?: number) => boolean;

/** 곡사 발사 포구 섬광 대기: 타워 층이 포신 방향을 바꾼 다음 프레임(sync)에 포구 자리를 읽어 띄운다. */
interface PendingMuzzle { towerId: number; fromX: number; fromY: number; toX: number; toY: number; level: number }

const MAX_CUES = 96;
const MAX_POOLED_SHELLS = 16;
const TAU = Math.PI * 2;
const HIT_THROTTLE_MS = 120;
/** 발밑 기준점(평면 전장): 길 위치보다 0.14칸 아래(EnemyLayer·EffectLayer와 같다). */
const FOOT = CELL_PX * 0.14;
/** 쓰러진 3D 몸이 땅에 닿는 때(쓰러짐 11프레임 중 약 7번째, 30fps). 착지 먼지를 이때 피운다. */
const LANDING_MS = 230;

/** O(1) 풀링 + 클로저 제로 CueSlot + Stretched-Quad 다층 VFX 엔진. */
export class R6CombatVfx {
  private readonly ground: Graphics;
  private readonly air: Graphics;
  private readonly flight: Graphics;
  private groundHasInk = false;
  private airHasInk = false;
  private flightHasInk = false;
  private readonly cues: CueSlot[];
  private readonly cueIndexPool = new IndexPool(MAX_CUES);
  private readonly ptsX = new Float32Array(MAX_CUES * PTS_PER_CUE);
  private readonly ptsY = new Float32Array(MAX_CUES * PTS_PER_CUE);
  private readonly railVolleys = new Map<number, number>();
  private readonly hangarLaunchAt = new Map<number, number>();
  private readonly shellRadii = new Map<number, number>();
  private readonly shellSprites = new Map<number, Phaser.GameObjects.Image>();
  private readonly freeShellSprites: Phaser.GameObjects.Image[] = [];
  private readonly shellSmokeAt = new Map<number, number>();
  private readonly hitThrottle = new Map<number, number>();
  private readonly seenTowerIds = new Set<number>();
  private readonly seenShellIds = new Set<number>();
  private readonly tmpMuzzle = { x: 0, y: 0 };
  private readonly tmpFrom = { x: 0, y: 0 };
  private readonly tmpTo = { x: 0, y: 0 };
  private lastTowerCount = -1;
  private lastTowerSig = 0;
  private readonly polyPts: Point[] = Array.from({ length: 9 }, () => ({ x: 0, y: 0 }));

  private readonly particles: VfxParticlePool;
  private readonly pendingMuzzles: PendingMuzzle[] = [];
  private muzzleOf?: MuzzleLookup;
  private lastShakeAt = -Infinity;
  /** 단일 대상 강타(레일 첫 대상): 이어지는 hit 사건에서 흰 섬광을 더한다. */
  private heavyHitId = -1;
  private heavyHitAt = -Infinity;

  constructor(private readonly c: LayerContext) {
    const { scene, bridge } = c;
    this.ground = scene.add.graphics().setName('r6:vfx:ground').setDepth(DEPTH.overlay + 2);
    this.flight = scene.add.graphics().setName('r6:vfx:shell').setDepth(DEPTH.projectiles);
    this.air = scene.add.graphics().setName('r6:vfx:air').setDepth(DEPTH.fx);
    this.cues = Array.from({ length: MAX_CUES }, () => ({
      kind: 'rail', start: 0, duration: 0, pointCount: 0, a: 0, b: 0, c: 0, x: 0, y: 0,
    }));
    this.particles = new VfxParticlePool(c);
    const off = bridge.controller.onEvents(events => {
      if (!scene.sys.isActive()) return;
      for (let i = 0; i < events.length; i++) {
        const e = events[i]!;
        if (e.type === 'areaImpact') this.impact(e);
        else if (e.type === 'fire' && String(e.towerType) === 'mortar') this.queueMuzzle(e.projectileId);
        else if (e.type === 'towerStage') {
          const tower = bridge.controller.state.towers.find(t => t.id === e.towerId);
          if (tower) this.onTowerStage(tower.x, tower.y, e.weapon);
        }
      }
    });
    scene.events.once('shutdown', () => { off(); this.destroyPool(); });
    scene.events.once('destroy', () => { off(); this.destroyPool(); });
  }

  get activeParticleCount(): number { return this.particles.activeCount; }

  private destroyPool() {
    this.particles.destroy();
    for (const img of this.shellSprites.values()) img.destroy();
    this.shellSprites.clear();
    for (let i = 0; i < this.freeShellSprites.length; i++) this.freeShellSprites[i]!.destroy();
    this.freeShellSprites.length = 0;
    this.shellSmokeAt.clear();
    this.cueIndexPool.clear();
    this.pendingMuzzles.length = 0;
    this.hangarLaunchAt.clear();
  }

  /** 지금 3D 플립북을 쓸 수 있는지(시험·진단용). */
  get flipbookReady(): boolean {
    return this.particles.flipbookReady;
  }

  private spawnFlip(effect: Vfx3dEffect, x: number, y: number, size: number, o?: FlipOpts): boolean {
    return this.particles.spawnFlip(effect, x, y, size, o);
  }

  /**
   * 타격감 카메라 흔들림: 곡사 착탄 2 CSS px, 보스 처치 3 CSS px, 120ms 동안 감쇠. 움직임 줄이기·화질 1단계 이상이면 끈다.
   * 곡사는 연달아 터져도 420ms에 한 번만, 이미 흔들리는 중이면 건너뛴다. 보스 처치는 진행 중인 흔들림을 덮어쓴다.
   */
  punch(kind: 'mortar' | 'boss') {
    const { scene, bridge } = this.c;
    const px = impactShakePx(kind, bridge.controller.renderQuality.current, bridge.reducedMotion);
    const cam = scene.cameras?.main;
    if (px <= 0 || !cam || typeof cam.shake !== 'function') return;
    const now = scene.time.now;
    if (kind === 'mortar' && (now - this.lastShakeAt < MORTAR_SHAKE_GAP_MS || cam.shakeEffect?.isRunning)) return;
    this.lastShakeAt = now;
    const zoom = scene.scale?.zoom || 1;
    const ix = shakeIntensity(px, cam.width, cam.zoom, zoom);
    const iy = shakeIntensity(px * 0.75, cam.height, cam.zoom, zoom);
    cam.shake(IMPACT_SHAKE_MS, { x: ix, y: iy } as Phaser.Math.Vector2, kind === 'boss', (camera: Phaser.Cameras.Scene2D.Camera, progress: number) => {
      const k = shakeDecay(progress);
      camera.shakeEffect.intensity.set(ix * k, iy * k);
    });
  }

  /** 곡사 발사: 포구 섬광은 다음 sync에서 포구 자리를 읽어 띄운다(타워 층이 포신을 먼저 돌린다). */
  private queueMuzzle(projectileId: number) {
    const { controller, reducedMotion } = this.c.bridge;
    if (reducedMotion || controller.renderQuality.current >= 2 || this.pendingMuzzles.length >= 12) return;
    const p = controller.state.projectiles.find(x => x.id === projectileId);
    if (!p) return;
    const tower = controller.state.towers.find(t => t.id === p.towerId);
    this.pendingMuzzles.push({ towerId: p.towerId, fromX: p.fromX, fromY: p.fromY, toX: p.toX, toY: p.toY, level: tower?.level ?? 1 });
  }

  private flushMuzzles(liftOf: (id: number) => number) {
    if (!this.pendingMuzzles.length) return;
    const quality = this.c.bridge.controller.renderQuality.current;
    for (const m of this.pendingMuzzles) {
      let mx: number, my: number;
      if (this.muzzleOf?.(m.towerId, this.tmpMuzzle, 0)) {
        mx = this.tmpMuzzle.x;
        my = this.tmpMuzzle.y;
      } else {
        const fp = fieldPositionInto(this.c, m.fromX, m.fromY, this.tmpFrom);
        mx = fp.x;
        my = fp.y - CELL_PX * 0.32 - liftOf(m.towerId);
      }
      const to = fieldPositionInto(this.c, m.toX, m.toY, this.tmpTo);
      // 포탄 궤적(sync의 포물선)의 출발 접선: 위로 솟는 방향으로 섬광을 튼다.
      const ang = Math.atan2(to.y - my - 4 * CELL_PX * 0.58, to.x - mx);
      const w = weaponStageScale(m.level);
      this.spawnFlip('muzzle', mx, my, 0.8 * (1 + (w - 1) * 0.6), { rot: ang, depth: DEPTH_AIR_NORMAL + 0.6 });
      if (quality === 0) {
        this.spawnFlip('smoke', mx, my + 4, 0.42 * w, { ms: 520, vy: -14, tint: 0xd8d4cc, alpha: 0.85 });
      }
    }
    this.pendingMuzzles.length = 0;
  }

  private palette(): R6BattlePalette {
    return r6BattlePalette(isColorblind(this.c.bridge));
  }

  strike(
    e: Strike,
    lift: number,
    enemyLift: (id: number) => number,
    mountX: number,
    muzzleOf?: (towerId: number, out: { x: number; y: number }, barrelIndex?: number) => boolean,
  ) {
    const { controller } = this.c.bridge;
    const first = e.targets[0];
    if (!first) return;
    if (muzzleOf) this.muzzleOf = muzzleOf;
    const pal = this.palette();
    const tower = controller.state.towers.find(t => t.id === e.towerId);
    const from = fieldPosition(this.c, e.fromX, e.fromY);
    let mx = from.x + mountX;
    let my = from.y - CELL_PX * 0.32 - lift;
    if (muzzleOf?.(e.towerId, this.tmpMuzzle, (tower?.attacks ?? 0) % 4)) {
      mx = this.tmpMuzzle.x;
      my = this.tmpMuzzle.y;
    }

    const level = tower?.level ?? 1;
    const wScale = weaponStageScale(level);
    const quality = controller.renderQuality.current;
    const reduced = this.c.bridge.reducedMotion;
    const type: string = e.towerType;

    switch (type) {
      case 'rail': {
        const firstPos = fieldPosition(this.c, first.x, first.y);
        const fx = firstPos.x;
        const fy = firstPos.y - 12 - enemyLift(first.enemyId);
        const last = e.targets[e.targets.length - 1]!;
        const lastPos = fieldPosition(this.c, last.x, last.y);
        const ex = lastPos.x;
        const ey = lastPos.y - 12 - enemyLift(last.enemyId);
        const emitted = tower && this.railVolleys.get(tower.id) === tower.attacks;
        if (tower) this.railVolleys.set(tower.id, tower.attacks);
        if (!emitted) {
          this.pushRailCue(mx, my, ex, ey, railLanes(level), pal.silver, pal.teal);
          this.spawnBeamQuad(mx, my, ex, ey, 0.22 * wScale, pal.teal, 125, 0.85, 0);
          if (quality === 0) {
            this.spawnBeamQuad(mx, my, ex, ey, 0.11 * wScale, pal.silver, 105, 0.95, 0);
          }
          const ang = Math.atan2(ey - my, ex - mx);
          // 단일 대상 강타: 첫 대상의 hit 사건에서 흰 섬광을 더한다.
          this.heavyHitId = first.enemyId;
          this.heavyHitAt = this.c.scene.time.now;
          if (quality >= 2 || reduced || !this.spawnFlip('muzzle', mx, my, 0.62 * (1 + (wScale - 1) * 0.6), { rot: ang, depth: DEPTH_AIR_NORMAL + 0.6 })) {
            this.spawnParticle('muzzle_cone', mx + Math.cos(ang) * 7, my + Math.sin(ang) * 7, pal.teal,
              0.30 * wScale, 0.12 * wScale, 95, 0, 0, 0, ang, 0, true, 0.35, 0.5);
          }
          this.spawnParticle('muzzle_star', mx, my, pal.silver,
            0.26 * wScale, 0.10 * wScale, 90, 0, 0, 0, ang, 0, true);
          if (quality <= 1 && !reduced) {
            this.spawnParticle('smoke_soft', mx, my, pal.silver,
              0.18 * wScale, 0.42 * wScale, 220, Math.cos(ang) * 14, -22, 0, ang, 0.8, false);
          }
          this.spawnParticle('ring_shock', fx, fy, pal.teal,
            0.14 * wScale, 0.46 * wScale, 180, 0, 0, 0, 0, 0, true);
          const sparkCount = quality === 0 && !reduced ? 3 : 1;
          for (let i = 0; i < sparkCount; i++) {
            const back = ang + Math.PI + (i - (sparkCount - 1) / 2) * 0.48;
            this.spawnParticle('spark_streak', fx, fy, i % 2 ? pal.amber : pal.silver,
              0.22 * wScale, 0.08 * wScale, 145, Math.cos(back) * 84, Math.sin(back) * 68, 0, back, 0, true);
          }
        }
        break;
      }
      case 'cryo': {
        const range = tower ? towerStats(controller.ctx.balance, tower.type, tower.level, tower.form).range : 2000;
        const worldR = toWorld(range);
        this.pushCryoCue(from.x, from.y, worldR, pal.teal);
        const effR = worldR * (this.c.projected ? R6_MAP_SCALE : 1);
        const hexScale = Math.max(0.45, (effR * 2) / 92);
        this.spawnParticleSquashed('hex_pulse', from.x, from.y, pal.teal,
          hexScale * 0.25, hexScale, hexScale * 0.25 * R6_MAP_SQUASH, hexScale * R6_MAP_SQUASH,
          340, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.88);
        if (quality <= 1 && !reduced) {
          const mistN = quality === 0 ? 3 : 1;
          for (let i = 0; i < mistN; i++) {
            const a = (i / mistN) * TAU + (tower?.attacks ?? 0) * 0.7;
            this.spawnParticle('smoke_soft', from.x + Math.cos(a) * 12, from.y + Math.sin(a) * 7, pal.silver,
              0.26 * wScale, 0.56 * wScale, 360, Math.cos(a) * 48, Math.sin(a) * 28, 0, a, 0.5, false);
          }
        }
        const limit = Math.min([4, 3, 1, 1][quality] ?? 1, e.targets.length);
        for (let i = 0; i < limit; i++) {
          const t = e.targets[i]!;
          const p = fieldPosition(this.c, t.x, t.y);
          const lift = enemyLift(t.enemyId);
          // 링이 퍼져 닿는 때에 맞춰 조금씩 늦게 깨진다.
          const shattered = this.spawnFlip('shatter', p.x, p.y + (this.c.projected ? 0 : FOOT) - lift, 0.78 * (1 + (wScale - 1) * 0.5),
            { delay: reduced ? 0 : 40 + i * 30 });
          if (!shattered) {
            this.spawnParticle('frost_shard', p.x, p.y - 14 - lift, pal.teal,
              0.26 * wScale, 0.40 * wScale, 320, 0, 12, 0, t.enemyId * 0.7, 2.4, true);
          }
        }
        break;
      }
      case 'prism': {
        const count = Math.min(5, e.targets.length);
        const slot = this.allocCueSlot('prism', 0, count + 1);
        if (slot >= 0) {
          const base = slot * PTS_PER_CUE;
          this.ptsX[base] = mx;
          this.ptsY[base] = my;
          for (let i = 0; i < count; i++) {
            const t = e.targets[i]!;
            const p = fieldPosition(this.c, t.x, t.y);
            this.ptsX[base + 1 + i] = p.x;
            this.ptsY[base + 1 + i] = p.y - 12 - enemyLift(t.enemyId);
          }
          const cue = this.cues[slot]!;
          cue.duration = prismDelay(count - 1, reduced) + 210;
          cue.a = count + 1;
          cue.b = pal.amber;
          cue.c = pal.gold;
          for (let i = 1; i <= count; i++) {
            const delay = prismDelay(i - 1, reduced);
            const sx0 = this.ptsX[base + i - 1]!;
            const sy0 = this.ptsY[base + i - 1]!;
            const sx1 = this.ptsX[base + i]!;
            const sy1 = this.ptsY[base + i]!;
            this.spawnBeamQuad(sx0, sy0, sx1, sy1, 0.16 * wScale, pal.amber, 165, 0.88, delay);
            const burst = (quality <= 1 || i === 1) && this.spawnFlip('prism', sx1, sy1, (i === 1 ? 0.78 : 0.6) * (1 + (wScale - 1) * 0.5),
              { delay, rot: i * 0.9, depth: DEPTH_AIR_NORMAL + 0.7 });
            if (!burst) {
              this.spawnParticle('prism_node', sx1, sy1, pal.gold,
                0.24 * wScale, 0.10 * wScale, 175, 0, 0, 0, i * 0.5, 2.2, true, 0.5, 0.5, delay);
            }
          }
        }
        this.spawnParticle('prism_node', mx, my, pal.amber,
          0.32 * wScale, 0.14 * wScale, 160, 0, 0, 0, 0, 1.5, true);
        break;
      }
      case 'bastion': {
        const target = fieldPosition(this.c, first.x, first.y);
        const slot = this.allocCueSlot('bastion', 320, 0);
        let allyCount = 0;
        if (slot >= 0) {
          const base = slot * PTS_PER_CUE;
          for (let i = 0; i < controller.state.towers.length && allyCount < PTS_PER_CUE; i++) {
            const ally = controller.state.towers[i]!;
            if (!tower || ally === tower || String(ally.type) === 'bastion') continue;
            if (!auraReaches(controller.ctx.balance, tower, ally)) continue;
            const ap = fieldPosition(this.c, ally.x, ally.y);
            this.ptsX[base + allyCount] = ap.x;
            this.ptsY[base + allyCount] = ap.y;
            allyCount++;
            if (!reduced && quality <= 1) {
              const travelMs = 240;
              this.spawnParticle('buff_orb', from.x, from.y - 8, pal.gold,
                0.22 * wScale, 0.14 * wScale, travelMs,
                ((ap.x - from.x) * 1000) / travelMs, ((ap.y - from.y) * 1000) / travelMs,
                0, 0, 0, true);
              if (quality === 0) {
                const flashed = this.spawnFlip('shieldflash', ap.x, ap.y - 10, 0.50,
                  { delay: travelMs - 40, depth: DEPTH_AIR_NORMAL + 0.5 });
                if (!flashed) {
                  this.spawnParticleSquashed('ring_shock', ap.x, ap.y, pal.teal,
                    0.16, 0.46, 0.16 * R6_MAP_SQUASH, 0.46 * R6_MAP_SQUASH,
                    220, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.72, travelMs - 40);
                }
              }
            }
          }
          const cue = this.cues[slot]!;
          cue.x = from.x;
          cue.y = from.y;
          cue.pointCount = allyCount;
          const squash = this.c.projected ? R6_MAP_SQUASH : 1;
          const dx = target.x - from.x;
          const dy = (target.y - from.y) / squash;
          cue.a = Math.atan2(dy, dx);
          cue.b = Math.max(20, Math.hypot(dx, dy) + 9);
          cue.c = pal.teal;
        }
        this.spawnParticleSquashed('ring_shock', from.x, from.y, pal.teal,
          0.22 * wScale, 0.65 * wScale, 0.22 * wScale * R6_MAP_SQUASH, 0.65 * wScale * R6_MAP_SQUASH,
          260, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.85);
        const waveAng = Math.atan2(target.y - 12 - my, target.x - mx);
        this.spawnFlip('shieldwave', mx, my, 0.86 * (1 + (wScale - 1) * 0.45),
          { rot: waveAng, depth: DEPTH_AIR_NORMAL + 0.65 });
        break;
      }
      case 'hangar': {
        const now = this.c.scene.time.now;
        const lastLaunch = this.hangarLaunchAt.get(e.towerId) ?? -Infinity;
        if (now - lastLaunch >= 520) {
          this.hangarLaunchAt.set(e.towerId, now);
          const launched = quality <= 2 && this.spawnFlip('launch', mx, my + 4, 0.82 * (1 + (wScale - 1) * 0.4),
            { depth: DEPTH_AIR_NORMAL + 0.55 });
          if (!launched && !reduced) {
            this.spawnParticleSquashed('ring_shock', from.x, from.y, 0x34d399,
              0.14 * wScale, 0.44 * wScale, 0.14 * wScale * R6_MAP_SQUASH, 0.44 * wScale * R6_MAP_SQUASH,
              210, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.75);
          }
        }
        break;
      }
    }
  }

  /** 격납고 드론 선회 레이저 일제 사격(Stretched-Quad + 소형 포구 섬광 + 소형 폭발 플립북). */
  onDroneLaser(x: number, y: number, tx: number, ty: number) {
    const pal = this.palette();
    const quality = this.c.bridge.controller.renderQuality.current;
    const reduced = this.c.bridge.reducedMotion;
    const ang = Math.atan2(ty - y, tx - x);
    this.spawnBeamQuad(x, y, tx, ty, 0.14, pal.amber, 95, 0.92, 0);
    const muzzled = quality <= 1 && !reduced
      && this.spawnFlip('muzzle', x, y, 0.34, { rot: ang, ms: 72, depth: DEPTH_AIR_NORMAL + 0.7 });
    if (!muzzled) {
      this.spawnParticle('glow_core', x, y, pal.teal, 0.18, 0.08, 90, 0, 0, 0, 0, 0, true);
    }
    const blasted = quality <= 2
      && this.spawnFlip('microblast', tx, ty, 0.72, { rot: (tx * 0.13 + ty * 0.07) % TAU, depth: DEPTH_AIR_NORMAL + 0.85 });
    if (!blasted || (quality === 0 && !reduced)) {
      const a = ang + Math.PI + (blasted ? 0 : -0.45);
      this.spawnParticle('spark_streak', tx, ty, pal.amber,
        0.18, 0.06, 130, Math.cos(a) * 65, Math.sin(a) * 52, 0, a, 0, true);
    }
  }

  /** 격납고 드론 비행 추진 궤적(Q0 전용 미세 분사 연기). */
  onDroneTrail(x: number, y: number) {
    if (this.c.bridge.reducedMotion || this.c.bridge.controller.renderQuality.current >= 1) return;
    const pal = this.palette();
    this.spawnParticle('smoke_soft', x, y, pal.silver, 0.10, 0.22, 160, 0, 6, 0, 0, 0.6, false);
  }

  /** 타워 설치 시 접지 충격파 + 먼지 구름. */
  onDeploy(worldX: number, worldY: number, type?: string) {
    const { controller, reducedMotion } = this.c.bridge;
    if (reducedMotion || controller.renderQuality.current >= 2) return;
    const pal = this.palette();
    const tint = type === 'mortar' || type === 'prism' || type === 'bastion' ? pal.amber : pal.teal;
    this.spawnParticleSquashed('ring_shock', worldX, worldY, tint,
      0.16, 0.56, 0.16 * R6_MAP_SQUASH, 0.56 * R6_MAP_SQUASH,
      230, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.8);
    const dustCount = controller.renderQuality.current === 0 ? 4 : 2;
    for (let i = 0; i < dustCount; i++) {
      const a = (i / dustCount) * TAU + 0.4;
      this.spawnParticle('smoke_soft', worldX + Math.cos(a) * 6, worldY + Math.sin(a) * 3, pal.silver,
        0.14, 0.30, 260, Math.cos(a) * 34, Math.sin(a) * 18 - 8, 0, a, 0.5, false);
    }
  }

  /** 타워 진화·무기 단계 승급 버스트. */
  onTowerStage(milliX: number, milliY: number, weapon: number) {
    const { controller, reducedMotion } = this.c.bridge;
    if (reducedMotion || controller.renderQuality.current >= 2) return;
    const pal = this.palette();
    const at = fieldPosition(this.c, milliX, milliY);
    const scale = weapon >= 1 ? 0.85 : 0.65;
    this.spawnParticle('ring_shock', at.x, at.y - 12, pal.teal, 0.25, scale, 340, 0, 0, 0, 0, 0, true);
    const count = weapon >= 1 ? 5 : 3;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU;
      this.spawnParticle('glow_core', at.x, at.y - 16, i % 2 ? pal.teal : pal.amber,
        0.24, 0.08, 320, Math.cos(a) * 36, Math.sin(a) * 24 - 14, 0, 0, 0, true);
    }
  }

  /** 보스 스킬 전조 링. */
  onBossTelegraph(worldX: number, worldY: number) {
    if (this.c.bridge.reducedMotion || this.c.bridge.controller.renderQuality.current >= 2) return;
    const pal = this.palette();
    this.spawnParticleSquashed('ring_shock', worldX, worldY, pal.amber,
      0.72, 0.32, 0.72 * R6_MAP_SQUASH, 0.32 * R6_MAP_SQUASH,
      420, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.9);
  }

  /** 방패 파괴·은신 간파 특수 판정 파편. */
  onSpecialHit(worldX: number, worldY: number, kind: 'wardBreak' | 'reveal') {
    const pal = this.palette();
    const tint = kind === 'wardBreak' ? pal.teal : pal.amber;
    const count = this.c.bridge.controller.renderQuality.current > 0 ? 2 : 4;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + 0.35;
      this.spawnParticle('spark_streak', worldX, worldY, tint,
        0.20, 0.08, 200, Math.cos(a) * 46, Math.sin(a) * 32, 0, a, 0, true);
    }
  }

  /** 전 6종 타워 피격 VFX(적별 120ms 스로틀로 풀 포화 방지). */
  onHit(e: Extract<DomainEvent, { type: 'hit' }>, lift: number) {
    const now = this.c.scene.time.now;
    const last = this.hitThrottle.get(e.enemyId);
    if (last !== undefined && now - last < HIT_THROTTLE_MS) return;
    if (this.hitThrottle.size > 160) {
      for (const [id, t] of this.hitThrottle) if (now - t >= 2000) this.hitThrottle.delete(id);
    }
    this.hitThrottle.set(e.enemyId, now);

    const pal = this.palette();
    const { x, y } = fieldPosition(this.c, e.x, e.y);
    const wy = y - 12 - lift;
    const type = String(e.towerType);
    const reduced = this.c.bridge.reducedMotion;
    const quality = this.c.bridge.controller.renderQuality.current;
    if (type === 'rail') {
      // 맞은 몸에서 튀는 불꽃 플립북(무작위 회전) + 조각. 첫 대상(단일 강타)은 짧은 흰 섬광을 더한다.
      const heavy = e.enemyId === this.heavyHitId && now - this.heavyHitAt < 120;
      if (heavy) this.heavyHitId = -1;
      if (quality <= 2 || heavy) {
        this.spawnFlip('spark', x, wy, heavy ? 1.0 : 0.78, { rot: (e.enemyId * 1.7 + now * 0.01) % (Math.PI * 2), depth: DEPTH_AIR_NORMAL + 0.8 });
      }
      if (heavy && !reduced) {
        this.spawnParticle('glow_core', x, wy, 0xffffff, 0.30, 0.62, HEAVY_HIT_FLASH_MS, 0, 0, 0, 0, 0, true);
      }
      this.fragments({ x, y: wy }, 'rail', e.enemyId, pal);
      return;
    }
    if (quality >= 2 || reduced) {
      if (type === 'cryo') {
        this.spawnParticle('frost_shard', x, wy, pal.teal, 0.20, 0.12, 160, 0, 8, 0, e.enemyId * 0.5, 0, true);
      }
      return;
    }
    switch (type) {
      case 'mortar':
        this.spawnParticle('ember_dot', x, wy, pal.burn, 0.22, 0.08, 170, (e.enemyId % 3 - 1) * 18, -26, 90, 0, 0, true);
        if (quality === 0) this.spawnParticle('debris_poly', x, wy, pal.carbon, 0.14, 0.06, 200, ((e.enemyId * 7) % 40) - 20, -32, 140, e.enemyId, 4, false);
        break;
      case 'cryo':
        this.spawnParticle('frost_shard', x, wy, pal.teal, 0.22, 0.30, 190, 0, 12, 0, e.enemyId * 0.9, 1.8, true);
        break;
      case 'prism':
        this.spawnParticle('prism_node', x, wy, pal.gold, 0.18, 0.06, 150, 0, 0, 0, e.enemyId * 0.5, 2.4, true);
        break;
      case 'hangar': {
        const blasted = this.spawnFlip('microblast', x, wy, 0.58, { rot: (e.enemyId * 0.9) % TAU, depth: DEPTH_AIR_NORMAL + 0.8 });
        if (!blasted) {
          this.spawnParticle('spark_streak', x, wy, pal.amber, 0.18, 0.07, 140, 28, -24, 0, -0.7, 0, true);
        }
        break;
      }
      case 'bastion': {
        const flashed = this.spawnFlip('shieldflash', x, wy, 0.56, { rot: (e.enemyId * 0.5) % TAU, depth: DEPTH_AIR_NORMAL + 0.8 });
        if (!flashed) {
          this.spawnParticle('ring_shock', x, wy, pal.teal, 0.14, 0.32, 170, 0, 0, 0, 0, 0, true);
        }
        break;
      }
    }
  }

  /** 화상 지속 불씨(Q0 전용, 풀 재사용). */
  onBurn(worldX: number, worldY: number) {
    if (this.c.bridge.reducedMotion || this.c.bridge.controller.renderQuality.current > 0) return;
    const pal = this.palette();
    this.spawnParticle('ember_dot', worldX, worldY - CELL_PX * 0.26, pal.burn,
      0.16, 0.05, 260, 0, -26, 0, 0, 0, true);
  }

  /**
   * 처치: 몸에서 튀는 조각 + 발밑 먼지 덩이(3D 플립북). 몸이 땅에 닿는 때(LANDING_MS)에 한 번 더 큰 먼지가 피어 무게를 준다.
   * 화질 2단계 이상은 대장만, 움직임 줄이기는 조각 하나와 멈춘 먼지 한 장만. 대장은 고리·연기 기둥을 더한다(흔들림은 EffectLayer).
   */
  onKill(e: Extract<DomainEvent, { type: 'kill' }>, bodyScale = 1) {
    const pal = this.palette();
    const { x, y } = fieldPosition(this.c, e.x, e.y);
    const at = { x, y: y - 14 };
    const foot = { x, y: y + (this.c.projected ? 0 : FOOT) };
    const tint = speciesKillTint(e.entityId);
    const boss = e.kind === 'boss';
    const { controller, reducedMotion } = this.c.bridge;
    const quality = controller.renderQuality.current;
    this.fragments(at, 'kill', e.enemyId, pal, tint);
    const dust = killDustSize(boss, bodyScale);
    if (reducedMotion) {
      if (boss || quality <= 1) this.spawnFlip('dust', foot.x, foot.y, dust, { alpha: 0.8 });
    } else if (boss || quality <= 1) {
      if (quality === 0) this.spawnFlip('dust', foot.x, foot.y, dust * 0.62, { ms: 300 });
      this.spawnFlip('dust', foot.x + (e.enemyId % 2 ? 3 : -3), foot.y + 1, dust, { delay: LANDING_MS });
    }
    if (boss) {
      if (!reducedMotion && quality <= 2) {
        this.spawnFlip('microblast', at.x, at.y, 1.05, { ms: 240, depth: DEPTH_AIR_NORMAL + 0.9 });
      }
      const groundY = foot.y;
      this.spawnParticleSquashed('ring_shock', foot.x, groundY, pal.amber,
        0.30, 1.35, 0.30 * R6_MAP_SQUASH, 1.35 * R6_MAP_SQUASH, 320, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.88);
      this.spawnParticleSquashed('ring_shock', foot.x, groundY, pal.teal,
        0.22, 1.05, 0.22 * R6_MAP_SQUASH, 1.05 * R6_MAP_SQUASH, 290, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.80, 60);
      if (!reducedMotion && quality === 0) {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + e.enemyId * 0.41;
          this.spawnParticle('debris_poly', at.x, at.y + 2, i % 2 ? pal.carbon : tint,
            0.22, 0.10, 420, Math.cos(a) * 68, Math.sin(a) * 32 - (48 + (i % 3) * 18), 240, a, 6.5, false);
        }
      }
      const rose = !reducedMotion && quality <= 1 && (
        quality === 0
          ? this.spawnFlip('smoke', foot.x - 8, foot.y - 4, 1.25, { delay: 70, vy: -24, grow: 1.12, tint: 0xb0aaa4 })
            && this.spawnFlip('smoke', foot.x + 8, foot.y - 2, 1.08, { delay: 145, vy: -20, grow: 1.14, tint: 0xc8c2bc })
            && this.spawnFlip('smoke', foot.x, foot.y - 8, 0.95, { delay: 210, vy: -28, grow: 1.15, tint: 0x9e9892 })
          : this.spawnFlip('smoke', foot.x - 6, foot.y - 4, 1.20, { delay: 70, vy: -20, grow: 1.12, tint: 0xb4aea8 })
            && this.spawnFlip('smoke', foot.x + 6, foot.y - 2, 1.0, { delay: 150, vy: -16, grow: 1.12, tint: 0xc8c2bc })
      );
      if (!rose) this.spawnParticle('smoke_soft', at.x, at.y - 6, pal.silver, 0.48, 1.15, 420, 0, -18, 0, 0, 0.5, false);
      if (!reducedMotion && quality <= 1) {
        this.spawnParticleSquashed('ring_shock', foot.x, groundY, 0xffe8b8,
          0.26, 1.45, 0.26 * R6_MAP_SQUASH, 1.45 * R6_MAP_SQUASH, 220, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.72, LANDING_MS);
      }
      if (!reducedMotion && quality === 0) {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU + 0.55;
          this.spawnParticle('debris_poly', foot.x, groundY - 4, i % 2 ? pal.carbon : 0x7a6654,
            0.18, 0.08, 340, Math.cos(a) * 52, Math.sin(a) * 24 - (36 + (i % 2) * 18), 260, a, 5.5, false, 0.5, 0.5, LANDING_MS);
        }
      }
    }
  }

  sync(
    s: RunState,
    alpha: number,
    liftOf: (id: number) => number,
    muzzleOf?: (towerId: number, out: { x: number; y: number }, barrelIndex?: number) => boolean,
  ) {
    const { scene, bridge } = this.c;
    const now = scene.time.now;
    const reduced = bridge.reducedMotion;
    const quality = bridge.controller.renderQuality.current;
    const pal = this.palette();
    if (muzzleOf) this.muzzleOf = muzzleOf;
    if (this.groundHasInk) { this.ground.clear(); this.groundHasInk = false; }
    if (this.airHasInk) { this.air.clear(); this.airHasInk = false; }
    if (this.flightHasInk) { this.flight.clear(); this.flightHasInk = false; }
    this.flushMuzzles(liftOf);

    // 1. 클로저 제로 CueSlot 재생 (스왑-팝 O(1) 정리)
    let shapeBudget = vfxGraphicsBudget(quality);
    for (let i = 0; i < this.cueIndexPool.activeCount; ) {
      const slotIdx = this.cueIndexPool.activeList[i]!;
      const cue = this.cues[slotIdx]!;
      const elapsed = now - cue.start;
      if (elapsed >= cue.duration) {
        this.cueIndexPool.releaseAt(i);
        continue;
      }
      i++;
      if (shapeBudget <= 0) continue;
      const before = this.ground.commandBuffer.length + this.air.commandBuffer.length;
      const mask = drawCueSlot(
        this.ground, this.air, this.c.projected, this.ptsX, this.ptsY, this.polyPts,
        cue, slotIdx, Math.max(0, elapsed), reduced, quality, pal,
      );
      if (mask & 1) this.groundHasInk = true;
      if (mask & 2) this.airHasInk = true;
      const after = this.ground.commandBuffer.length + this.air.commandBuffer.length;
      shapeBudget -= Math.max(1, Math.round((after - before) / 4));
    }

    if (this.railVolleys.size > 0 || this.hangarLaunchAt.size > 0) {
      let tSig = 0;
      for (let i = 0; i < s.towers.length; i++) tSig = (tSig * 31 + s.towers[i]!.id) | 0;
      if (s.towers.length !== this.lastTowerCount || tSig !== this.lastTowerSig) {
        this.lastTowerCount = s.towers.length;
        this.lastTowerSig = tSig;
        this.seenTowerIds.clear();
        for (let i = 0; i < s.towers.length; i++) this.seenTowerIds.add(s.towers[i]!.id);
        for (const id of this.railVolleys.keys()) if (!this.seenTowerIds.has(id)) this.railVolleys.delete(id);
        for (const id of this.hangarLaunchAt.keys()) if (!this.seenTowerIds.has(id)) this.hangarLaunchAt.delete(id);
      }
    }

    // 2. 곡사 포탄 궤적 리본 + 회전 shell_orb 스프라이트 + 착탄 예고 링 + 비행 연기
    if (s.projectiles.length > 0 || this.shellRadii.size > 0 || this.shellSprites.size > 0) {
      this.shellRadii.clear();
      this.seenShellIds.clear();
      for (let i = 0; i < s.projectiles.length; i++) {
        const p = s.projectiles[i]!;
        if (p.towerType !== 'mortar') continue;
        this.shellRadii.set(p.id, p.splashRadius);
        if (p.part && p.part !== 'shell') continue;
        this.seenShellIds.add(p.id);

        const f = Math.max(0, Math.min(1, (s.tick + alpha - p.firedTick) / Math.max(1, p.arrivalTick - p.firedTick)));
        let fromX: number;
        let fromY: number;
        if (muzzleOf?.(p.towerId, this.tmpMuzzle, 0)) {
          fromX = this.tmpMuzzle.x;
          fromY = this.tmpMuzzle.y;
        } else {
          const fp = fieldPositionInto(this.c, p.fromX, p.fromY, this.tmpFrom);
          fromX = fp.x;
          fromY = fp.y - CELL_PX * 0.32 - liftOf(p.towerId);
        }
        const to = fieldPositionInto(this.c, p.toX, p.toY, this.tmpTo);
        const height = reduced ? 0 : CELL_PX * 0.58;
        const headX = fromX + (to.x - fromX) * f;
        const headY = fromY + (to.y - fromY) * f - 4 * height * f * (1 - f);
        const prevF = Math.max(0, f - 0.12);
        const tailX = fromX + (to.x - fromX) * prevF;
        const tailY = fromY + (to.y - fromY) * prevF - 4 * height * prevF * (1 - prevF);

        this.flight.lineStyle(2.2, pal.amber, 0.72).lineBetween(tailX, tailY, headX, headY)
          .fillStyle(pal.gold, 0.95).fillCircle(headX, headY, 3.0);
        this.flightHasInk = true;

        // 착탄 예고 링
        if (shapeBudget > 2) {
          const targetR = toWorld(p.splashRadius);
          drawEllipseCoords(this.ground, this.c.projected, to.x, to.y, targetR, pal.amber, 0.34, 1.2);
          this.groundHasInk = true;
        }

        if (this.particles.atlasReady) {
          let img = this.shellSprites.get(p.id);
          if (!img) {
            const reused = this.freeShellSprites.pop();
            if (reused) {
              img = reused.setPosition(headX, headY).setTint(pal.amber).setScale(0.24).setVisible(true).setActive(true);
            } else {
              img = scene.add.image(headX, headY, R6_VFX_ATLAS_KEY, 'shell_orb')
                .setDepth(DEPTH.projectiles + 1)
                .setBlendMode(BLEND_NORMAL)
                .setTint(pal.amber)
                .setScale(0.24);
            }
            this.shellSprites.set(p.id, img);
          }
          img.setPosition(headX, headY).setRotation(Math.atan2(headY - tailY, headX - tailX));
          const lastSmoke = this.shellSmokeAt.get(p.id) ?? -Infinity;
          if (!reduced && quality <= 1 && now - lastSmoke >= 72) {
            this.shellSmokeAt.set(p.id, now);
            this.spawnParticle('smoke_soft', headX, headY, pal.silver, 0.10, 0.24, 190, 0, -10, 0, 0, 0.6, false);
          }
        }
      }
      if (this.shellSprites.size > 0) {
        for (const [id, img] of this.shellSprites) {
          if (!this.seenShellIds.has(id)) {
            if (this.freeShellSprites.length < MAX_POOLED_SHELLS) {
              img.setVisible(false).setActive(false);
              this.freeShellSprites.push(img);
            } else {
              img.destroy();
            }
            this.shellSprites.delete(id);
            this.shellSmokeAt.delete(id);
          }
        }
      }
    }

    this.particles.sync(now, reduced);
  }

  private spawnBeamQuad(
    x0: number, y0: number, x1: number, y1: number,
    thicknessScale: number, tint: number, durationMs: number, alpha0: number, delayMs = 0,
  ) {
    this.particles.spawnBeamQuad(x0, y0, x1, y1, thicknessScale, tint, durationMs, alpha0, delayMs);
  }

  private spawnParticle(
    frame: VfxFrame, x: number, y: number, tint: number, scale0: number, scale1: number, duration: number,
    vx: number, vy: number, gravity: number, rot0: number, rotSpeed: number, additive: boolean,
    originX = 0.5, originY = 0.5, delayMs = 0,
  ) {
    this.particles.spawnParticle(
      frame, x, y, tint, scale0, scale1, duration, vx, vy, gravity, rot0, rotSpeed, additive, originX, originY, delayMs,
    );
  }

  private spawnParticleSquashed(
    frame: VfxFrame, x: number, y: number, tint: number, sx0: number, sx1: number, sy0: number, sy1: number,
    duration: number, vx: number, vy: number, gravity: number, rot0: number, rotSpeed: number,
    depth: number, additive: boolean, alpha0: number, delayMs = 0, originX = 0.5, originY = 0.5,
  ) {
    this.particles.spawnParticleSquashed(
      frame, x, y, tint, sx0, sx1, sy0, sy1, duration, vx, vy, gravity, rot0, rotSpeed, depth, additive, alpha0, delayMs, originX, originY,
    );
  }

  /**
   * 곡사 착탄. 껍데기 착탄(part 'shell')은 3D 불덩이 플립북(섬광 별 → 불덩이 → 가장자리부터 식는 연기 → 기둥) + 지면 그을음
   * + 위로 퍼지는 연기 + 돌 파편 + 옅은 충격 고리, 그리고 아주 약한 카메라 흔들림(2 CSS px). 여진(aftershock 등)은 고리만.
   * 플립북이 아직 없으면 옛 빛 원판으로 대신한다.
   */
  private impact(e: Impact) {
    const { controller, reducedMotion } = this.c.bridge;
    const pal = this.palette();
    const quality = controller.renderQuality.current;
    const tower = controller.state.towers.find(t => t.id === e.towerId);
    const milli = this.shellRadii.get(e.projectileId)
      ?? (tower ? towerStats(controller.ctx.balance, tower.type, tower.level, tower.form).splashRadius : 750);
    const at = fieldPosition(this.c, e.x, e.y);
    const radius = toWorld(milli);
    const wScale = weaponStageScale(tower?.level ?? 1);
    const shell = e.part === 'shell';
    if (shell) {
      const worldR = radius * (this.c.projected ? R6_MAP_SCALE : 1);
      const ringScale = Math.max(0.4, (worldR * 2) / 88) * wScale;
      const groundY = at.y + (this.c.projected ? 0 : FOOT);
      // 지면 그을음(어두운 자국)은 그대로 남아 폭발이 땅에 닿았음을 알린다.
      this.spawnParticleSquashed('crater_decal', at.x, groundY, pal.carbon,
        ringScale * 0.55, ringScale * 0.72, ringScale * 0.55 * R6_MAP_SQUASH, ringScale * 0.72 * R6_MAP_SQUASH,
        460, 0, 0, 0, e.projectileId * 0.9, 0, DEPTH_GROUND_NORMAL, false, 0.82);
      // 충격 고리: 노란 빛 원판 대신 얇고 옅은 크림색 고리 하나(바깥으로 빨리 퍼지고 끝난다).
      this.spawnParticleSquashed('ring_shock', at.x, groundY, 0xfff1d0,
        0.30 * wScale, ringScale * 1.05, 0.30 * wScale * R6_MAP_SQUASH, ringScale * 1.05 * R6_MAP_SQUASH,
        200, 0, 0, 0, 0, 0, DEPTH_GROUND_ADD, true, 0.55);
      // 렌더 크기(0.95칸 착탄 기준)의 0.8배: 불덩이가 피해 반경을 덮되 주변 적까지 오래 가리지 않게 한다.
      const size = explosionSize(milli / 1000, wScale) * 0.8;
      const fireball = this.spawnFlip('explosion', at.x, groundY, size, quality >= 2 ? { ms: 500 } : {});
      if (!fireball) {
        this.spawnParticle('glow_core', at.x, at.y - 4, pal.amber,
          0.52 * wScale, 0.95 * wScale, 175, 0, 0, 0, 0, 0, true);
      }
      if (!reducedMotion && quality <= 1) {
        // 불덩이가 식을 무렵 위로 퍼지는 연기(조금 늦게, 옆으로 벌어지며 오른다).
        const smokeN = quality === 0 ? 2 : 1;
        for (let i = 0; i < smokeN; i++) {
          const side = i === 0 ? -1 : 1;
          const rose = this.spawnFlip('smoke', at.x + side * 9 * size, groundY - 10 * size, (0.95 - i * 0.18) * size,
            { delay: 170 + i * 70, vx: side * 9, vy: -20, tint: 0x9d9893, grow: 1.12 });
          if (!rose) {
            this.spawnParticle('smoke_soft', at.x + side * 6, at.y - 4, pal.silver,
              0.34 * wScale, 0.84 * wScale, 360, side * 12, -28 - i * 8, 0, i * 0.6, 0.7, false);
          }
        }
        const debrisN = quality === 0 ? 5 : 3;
        for (let i = 0; i < debrisN; i++) {
          const a = (i / debrisN) * TAU + e.projectileId * 0.37;
          this.spawnParticle('debris_poly', at.x, groundY - 6, i % 2 ? pal.carbon : 0x6b5644,
            0.20 * wScale, 0.10 * wScale, 420,
            Math.cos(a) * 70, Math.sin(a) * 34 - 70, 260, a, 6.5, false);
        }
      }
      this.punch('mortar');
    }
    const slot = this.allocCueSlot('mortarImpact', shell ? MORTAR_SCORCH_MS : 240, 0);
    if (slot >= 0) {
      const cue = this.cues[slot]!;
      cue.x = at.x;
      cue.y = at.y;
      cue.a = radius;
      cue.b = shell ? 1 : 0;
      cue.c = pal.amber;
    }
  }

  private allocCueSlot(kind: CueKind, duration: number, pointCount: number): number {
    let idx = this.cueIndexPool.allocate();
    if (idx < 0) {
      // 풀 포화 시 가장 오래된 활성 큐 덮어쓰기 (0 할당)
      let oldestPos = 0;
      let oldestStart = Infinity;
      for (let i = 0; i < this.cueIndexPool.activeCount; i++) {
        const s = this.cues[this.cueIndexPool.activeList[i]!]!.start;
        if (s < oldestStart) {
          oldestStart = s;
          oldestPos = i;
        }
      }
      idx = this.cueIndexPool.activeList[oldestPos]!;
    }
    const cue = this.cues[idx]!;
    cue.kind = kind;
    cue.start = this.c.scene.time.now;
    cue.duration = duration;
    cue.pointCount = pointCount;
    return idx;
  }

  private pushRailCue(fx: number, fy: number, ex: number, ey: number, lanes: number, lineColor: number, dotColor: number) {
    const slot = this.allocCueSlot('rail', 130, 2);
    if (slot < 0) return;
    const base = slot * PTS_PER_CUE;
    this.ptsX[base] = fx;
    this.ptsY[base] = fy;
    this.ptsX[base + 1] = ex;
    this.ptsY[base + 1] = ey;
    const cue = this.cues[slot]!;
    cue.a = lanes;
    cue.b = lineColor;
    cue.c = dotColor;
  }

  private pushCryoCue(x: number, y: number, radius: number, tint: number) {
    const slot = this.allocCueSlot('cryo', 350, 0);
    if (slot < 0) return;
    const cue = this.cues[slot]!;
    cue.x = x;
    cue.y = y;
    cue.a = radius;
    cue.b = tint;
  }

  private fragments(at: Point, kind: 'rail' | 'kill', seed: number, pal: R6BattlePalette, tint = pal.silver) {
    const { controller, reducedMotion } = this.c.bridge;
    const count = fragmentCount(kind, controller.renderQuality.current, reducedMotion);
    if (this.particles.atlasReady) {
      const frame: VfxFrame = kind === 'rail' ? 'spark_streak' : 'debris_poly';
      const dur = kind === 'rail' ? 150 : 280;
      for (let i = 0; i < count; i++) {
        const angle = (i / Math.max(1, count) + seed * 0.618) * TAU;
        const speed = kind === 'rail' ? 46 : 56;
        this.spawnParticle(
          frame, at.x, at.y, i % 2 ? pal.silver : kind === 'rail' ? pal.amber : tint,
          0.16, 0.08, dur,
          Math.cos(angle) * speed, Math.sin(angle) * speed * 0.72 - (kind === 'kill' ? 16 : 0),
          kind === 'kill' ? 68 : 0, angle, kind === 'kill' ? 5 : 0, kind === 'rail',
        );
      }
      return;
    }
    const slot = this.allocCueSlot('fragments', kind === 'rail' ? 130 : 260, 0);
    if (slot >= 0) {
      const cue = this.cues[slot]!;
      cue.x = at.x;
      cue.y = at.y;
      cue.a = seed;
      cue.b = kind === 'rail' ? 0 : 1;
      cue.c = tint;
    }
  }
}
