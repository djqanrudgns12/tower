import type Phaser from 'phaser';
import { R6_TOWERS, type R6TowerId } from '../../contracts/balanceV2';
import { evolutionAt, isR6Tower } from '../../domain/r6Towers';
import { towerStats } from '../../domain/towers';
import type { RunState } from '../../domain/types';
import { CELL_PX } from '../assets';
import { topFit } from '../layers/cues';
import { DEPTH, fieldPosition, r6UnitDepth, toWorld, type LayerContext } from '../layers/shared';
import { R6_MAP_FX_KEY, R6_VFX_ATLAS_KEY, type R6BattleAssets } from './BattleAssets';
import { projectFieldDelta, R6_MAP_SCALE, R6_MAP_SQUASH, r6Overview } from './mapProjection';
import { headDirection, R6_COLORS, type R6Manifest, type TowerFormArt } from './manifest';
import { r6TowerScale, r6TowerShadowWidth } from './towerScale';

const BLEND_NORMAL = 0 as Phaser.BlendModes;
const BLEND_ADD = 1 as Phaser.BlendModes;
const TAU = Math.PI * 2;
const TOWER_GLOW_KEY = 'r6.tower.glow';
const TOWER_SHADOW_KEY = 'r6.tower.shadow';
const HYSTERESIS_BANDS = 0.5 + 3 / 22.5;
const TOWER_GLOW_COLORS: Readonly<Record<R6TowerId, number>> = {
  rail: R6_COLORS.teal,
  mortar: R6_COLORS.amber,
  cryo: 0x7dd3fc,
  prism: 0xc084fc,
  hangar: 0x34d399,
  bastion: R6_COLORS.amber,
};

/** 무기별 2차 감쇠 스프링 회전 프로파일(최대 각속도 rad/s, 감쇠비 zeta). */
export const TOWER_TURN_PROFILES: Readonly<Record<R6TowerId, { readonly maxSpeed: number; readonly zeta: number }>> = {
  rail: { maxSpeed: 10.5, zeta: 0.86 },
  mortar: { maxSpeed: 5.5, zeta: 0.94 },
  cryo: { maxSpeed: 6.5, zeta: 0.90 },
  prism: { maxSpeed: 8.5, zeta: 0.85 },
  hangar: { maxSpeed: 7.0, zeta: 0.90 },
  bastion: { maxSpeed: 6.0, zeta: 0.92 },
};

/** 각도를 (-π, π] 범위로 정규화한다. */
export function wrapAngle(angle: number): number {
  let a = (angle + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** 화면 투영 델타 (dx, dy)에서 투영 비틀림을 보정한 수평 방위각(라디안)을 구한다. */
export function bearingAngleOf(dx: number, dy: number, projection: R6Manifest['projection']): number {
  return wrapAngle(Math.atan2(dx, -dy / projection.squashY));
}

/** 16방향 인덱스(0..15)의 중심 방위각(라디안)을 반환한다. */
export function directionAngle(direction: number, projection: R6Manifest['projection']): number {
  const zero = (projection.zeroBearingDeg * Math.PI) / 180;
  return wrapAngle(zero - (direction * Math.PI) / 8);
}

/**
 * delta 독립 2차 감쇠 스프링 각도 보간.
 * 1/120s 이하 서브스텝 적분으로 60Hz 1스텝과 120Hz 2스텝 수렴 궤적을 일치시킨다.
 */
export function stepTowerAngle(
  currentRad: number,
  targetRad: number,
  velRad: number,
  dtSec: number,
  maxSpeed: number,
  zeta = 0.88,
): { angle: number; velocity: number } {
  const clamped = Math.min(0.05, Math.max(0, dtSec));
  if (clamped <= 0) return { angle: wrapAngle(currentRad), velocity: velRad };
  const steps = Math.max(1, Math.ceil(clamped / (1 / 120)));
  const h = clamped / steps;
  const omega = Math.max(2.0, maxSpeed * 1.65);
  let angle = wrapAngle(currentRad);
  let velocity = velRad;

  for (let i = 0; i < steps; i++) {
    const diff = wrapAngle(targetRad - angle);
    const acc = omega * omega * diff - 2 * zeta * omega * velocity;
    velocity += acc * h;
    if (Math.abs(velocity) > maxSpeed) velocity = Math.sign(velocity) * maxSpeed;
    angle = wrapAngle(angle + velocity * h);
  }

  const remaining = wrapAngle(targetRad - angle);
  if (Math.abs(remaining) < 0.008 && Math.abs(velocity) < 0.25) {
    return { angle: wrapAngle(targetRad), velocity: 0 };
  }
  return { angle, velocity };
}

/** 연속 방위각을 16방향 인덱스(±3° 히스테리시스 데드존 포함)로 변환한다. */
export function directionFromAngle(
  bearingRad: number,
  prevDir: number,
  projection: R6Manifest['projection'],
): number {
  const zero = (projection.zeroBearingDeg * Math.PI) / 180;
  const raw = ((((zero - bearingRad) * 8) / Math.PI) % 16 + 16) % 16;
  if (prevDir >= 0 && prevDir < 16) {
    let diff = raw - prevDir;
    if (diff > 8) diff -= 16;
    if (diff < -8) diff += 16;
    if (Math.abs(diff) <= HYSTERESIS_BANDS) return prevDir;
  }
  return Math.round(raw) % 16;
}

/** Type A(절차적 60fps 후퇴·스쿼시) 및 Type B(부위 시트·받침 완충) 공격 모션 계산 순수 함수. */
export function towerAttackMotion(
  type: R6TowerId | undefined,
  ageMs: number,
  recoilAmt: number,
  attack: TowerFormArt['attack'],
  reduced: boolean,
  quality: number,
): {
  recoilOffsetPx: number;
  headScaleX: number;
  headScaleY: number;
  bodyScaleX: number;
  bodyScaleY: number;
  muzzleReflectAlpha: number;
} {
  if (reduced || ageMs < 0 || ageMs > 600) {
    return { recoilOffsetPx: 0, headScaleX: 1, headScaleY: 1, bodyScaleX: 1, bodyScaleY: 1, muzzleReflectAlpha: 0 };
  }
  if ('mode' in attack) {
    if (ageMs >= attack.recoverMs) {
      return { recoilOffsetPx: 0, headScaleX: 1, headScaleY: 1, bodyScaleX: 1, bodyScaleY: 1, muzzleReflectAlpha: 0 };
    }
    const u = ageMs / attack.recoverMs;
    const decay = (1 - u) ** 2.2;
    const amp = Math.min(1.25, Math.max(0, recoilAmt));
    const kick = (attack.pitchKick ?? 0.04) * decay * Math.min(1.15, amp);
    const bodyComp = quality <= 1 ? (type === 'mortar' ? 0.09 : 0.035) * decay * Math.min(1.15, amp) : 0;
    return {
      recoilOffsetPx: attack.recoilPx * amp * decay,
      headScaleX: 1 + kick * 0.45,
      headScaleY: 1 - kick,
      bodyScaleX: 1 + bodyComp * 0.55,
      bodyScaleY: 1 - bodyComp,
      muzzleReflectAlpha: quality <= 1 && ageMs <= 45 ? 0.52 * (1 - ageMs / 45) : 0,
    };
  }
  const recoverMs = 220;
  const decay = ageMs < recoverMs ? (1 - ageMs / recoverMs) ** 2 : 0;
  const bodyComp = quality === 0 ? 0.025 * decay : 0;
  return {
    recoilOffsetPx: 0,
    headScaleX: 1,
    headScaleY: 1,
    bodyScaleX: 1 + bodyComp * 0.5,
    bodyScaleY: 1 - bodyComp,
    muzzleReflectAlpha: quality === 0 && ageMs <= 45 ? 0.35 * (1 - ageMs / 45) : 0,
  };
}

/** 타워 설치(Deploy) 하단 피벗 고정 스쿼시 + 포두 하강 안착 모션 계산 순수 함수(180ms). */
export function towerDeployMotion(
  ageMs: number,
  reduced: boolean,
): { bodyScaleX: number; bodyScaleY: number; headDropPx: number } {
  if (reduced || ageMs < 0 || ageMs >= 180) {
    return { bodyScaleX: 1, bodyScaleY: 1, headDropPx: 0 };
  }
  const t = ageMs / 180;
  if (t < 0.45) {
    const p = t / 0.45;
    const bell = Math.sin(p * Math.PI);
    return {
      bodyScaleX: 1 + 0.12 * bell,
      bodyScaleY: 1 - 0.14 * bell,
      headDropPx: 18 * (1 - p) * (1 - p),
    };
  }
  const p = (t - 0.45) / 0.55;
  const rebound = Math.sin(p * Math.PI);
  return {
    bodyScaleX: 1 - 0.03 * rebound,
    bodyScaleY: 1 + 0.05 * rebound,
    headDropPx: 0,
  };
}

/** 16방향 최단 거리 step(최대 2스텝/프레임, >4스텝 차이나면 즉시 스냅) 계산 순수 함수. */
export function stepTowerDirection(
  current: number,
  target: number,
  maxStep = 2,
  snapThreshold = 4,
): number {
  const c = ((current % 16) + 16) % 16;
  const t = ((target % 16) + 16) % 16;
  let diff = t - c;
  if (diff > 8) diff -= 16;
  if (diff < -8) diff += 16;
  if (Math.abs(diff) <= maxStep || Math.abs(diff) > snapThreshold) return t;
  return (((c + Math.sign(diff) * maxStep) % 16) + 16) % 16;
}

/** 타워 대기(Idle) 미세 호흡·글로우·경계 스캔 계산. 품질 1에서 글로우 오프, 품질 2+/reducedMotion에서 전체 오프. */
export function towerIdleSpec(
  towerId: number,
  type: R6TowerId | undefined,
  timeMs: number,
  idleMs: number,
  quality: number,
  reducedMotion: boolean,
  burning = false,
): { breathY: number; glowAlpha: number; glowColor: number; scanOffset: -1 | 0 | 1 } {
  const glowColor = burning && quality === 0 && !reducedMotion
    ? R6_COLORS.amber
    : (type ? TOWER_GLOW_COLORS[type] : R6_COLORS.teal);
  if (reducedMotion || quality >= 2) {
    return { breathY: 0, glowAlpha: 0, glowColor, scanOffset: 0 };
  }
  const phase = towerId * 1.37 + timeMs * 0.0024;
  const breathY = Math.sin(phase) * 0.9;
  const glowAlpha = quality === 0
    ? (burning ? 0.36 + 0.14 * (0.5 + 0.5 * Math.sin(phase * 2.2)) : 0.22 + 0.12 * (0.5 + 0.5 * Math.sin(phase * 1.15)))
    : 0;
  let scanOffset: -1 | 0 | 1 = 0;
  if (idleMs >= 1400) {
    const cycle = Math.floor(((idleMs - 1400) / 520 + towerId) % 4);
    scanOffset = cycle === 1 ? 1 : cycle === 3 ? -1 : 0;
  }
  return { breathY, glowAlpha, glowColor, scanOffset };
}

function ensureTowerGlowTexture(scene: Phaser.Scene): boolean {
  if (scene.textures.exists(TOWER_GLOW_KEY)) return true;
  if (typeof document === 'undefined') return false;
  const tex = scene.textures.createCanvas(TOWER_GLOW_KEY, 32, 32);
  if (!tex) return false;
  const ctx = tex.getContext();
  const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.42)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  tex.refresh();
  return true;
}

function ensureFallbackShadowTexture(scene: Phaser.Scene): boolean {
  if (scene.textures.exists(TOWER_SHADOW_KEY)) return true;
  if (typeof document === 'undefined') return false;
  const tex = scene.textures.createCanvas(TOWER_SHADOW_KEY, 48, 32);
  if (!tex) return false;
  const ctx = tex.getContext();
  ctx.save();
  ctx.translate(24, 16);
  ctx.scale(1, 0.62);
  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
  grad.addColorStop(0, 'rgba(18,22,27,0.92)');
  grad.addColorStop(0.55, 'rgba(18,22,27,0.45)');
  grad.addColorStop(1, 'rgba(18,22,27,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 20, 0, TAU);
  ctx.fill();
  ctx.restore();
  tex.refresh();
  return true;
}

function resolveShadowTexture(scene: Phaser.Scene): { key: string; frame?: string } | null {
  if (scene.textures.exists(R6_VFX_ATLAS_KEY) && scene.textures.get(R6_VFX_ATLAS_KEY).has('tower_shadow')) {
    return { key: R6_VFX_ATLAS_KEY, frame: 'tower_shadow' };
  }
  if (scene.textures.exists(R6_MAP_FX_KEY) && scene.textures.get(R6_MAP_FX_KEY).has('contact_shadow')) {
    return { key: R6_MAP_FX_KEY, frame: 'contact_shadow' };
  }
  return ensureFallbackShadowTexture(scene) ? { key: TOWER_SHADOW_KEY } : null;
}

export type EnemyPosLookup = (enemyId: number) => Readonly<{ x: number; y: number; lift: number }> | null;

interface TowerView {
  shadow?: Phaser.GameObjects.Image | undefined;
  body: Phaser.GameObjects.Image;
  head: Phaser.GameObjects.Image;
  glow?: Phaser.GameObjects.Image | undefined;
  dust?: Phaser.GameObjects.Graphics | undefined;
  type: R6TowerId | undefined;
  stage: number;
  weaponStage: number;
  aimDirection: number;
  direction: number;
  angleRad: number;
  targetAngleRad: number;
  angVel: number;
  trackedEnemyId: number | null;
  lastSearchTick: number;
  attackAt: number;
  recoilAmt: number;
  spawnAt: number;
  attachAt: number;
  attachMs: number;
  headX: number;
  headDrawY: number;
  lastScale: number;
  shotLift: number;
}

export class R6TowerPlayback {
  private readonly views = new Map<number, TowerView>();
  private readonly placeholders = new Map<number, Phaser.GameObjects.Rectangle>();
  private readonly presentIds = new Set<number>();
  private readonly activeSheets = new Set<string>();
  private readonly onDeploy?: ((x: number, y: number, type: R6TowerId | undefined) => void) | undefined;

  constructor(
    private readonly c: LayerContext,
    private readonly assets: R6BattleAssets,
    callbacks?: {
      onDeploy?: (x: number, y: number, type: R6TowerId | undefined) => void;
    },
  ) {
    this.onDeploy = callbacks?.onDeploy;
  }

  weaponLift(towerId: number) { return this.views.get(towerId)?.shotLift ?? 0; }

  weaponOffset(towerId: number) {
    const view = this.views.get(towerId);
    return view ? view.head.x - view.body.x : 0;
  }

  /** 방향별 16방향 포구 좌표(없으면 연속 조준 각도 기반 좌표)를 out에 기록한다. */
  muzzleWorldPos(towerId: number, out: { x: number; y: number }, barrelIndex = 0): boolean {
    const view = this.views.get(towerId);
    if (!view || !view.type) return false;
    const form = this.assets.manifest?.towers[view.type]?.[view.stage];
    const muzzles = form?.muzzles?.[view.direction];
    if (muzzles && muzzles.length > 0) {
      const pt = muzzles[barrelIndex % muzzles.length]!;
      out.x = view.headX + pt[0] * view.lastScale;
      out.y = view.headDrawY + pt[1] * view.lastScale;
      return true;
    }
    const projection = this.assets.manifest?.projection;
    const squash = projection?.squashY ?? R6_MAP_SQUASH;
    const reach = 14 * view.lastScale;
    out.x = view.headX + Math.sin(view.angleRad) * reach;
    out.y = view.headDrawY - Math.cos(view.angleRad) * squash * reach;
    return true;
  }

  attack(towerId: number, dx: number, dy: number) {
    const view = this.views.get(towerId);
    const projection = this.assets.manifest?.projection;
    if (!view || !projection) return;
    if (dx || dy) {
      const p = this.c.projected ? projectFieldDelta(dx, dy) : { x: dx, y: dy };
      const targetAngle = bearingAngleOf(p.x, p.y, projection);
      view.aimDirection = headDirection(p.x, p.y, projection);
      view.targetAngleRad = targetAngle;
      // 표적이 60° 이상 급변했거나 reducedMotion이면 포신 이탈 방지를 위해 즉시 스냅한다.
      if (this.c.bridge.reducedMotion || Math.abs(wrapAngle(targetAngle - view.angleRad)) > Math.PI / 3) {
        view.angleRad = targetAngle;
        view.angVel = 0;
        view.direction = view.aimDirection;
      } else {
        view.direction = directionFromAngle(view.angleRad, view.direction, projection);
      }
    }
    view.attackAt = this.c.scene.time.now;
    view.recoilAmt = Math.min(1.25, view.recoilAmt * 0.35 + 1.0);
  }

  sync(state: RunState, time: number, delta = 16.67, enemyPosOf?: EnemyPosLookup, ambientTint?: number) {
    const { scene, bridge } = this.c;
    const { manifest } = this.assets;
    const present = this.presentIds;
    const sheets = this.activeSheets;
    present.clear();
    sheets.clear();
    const dtSec = Math.min(0.05, Math.max(0, delta / 1000));

    for (const tower of state.towers) {
      present.add(tower.id);
      const id: string = tower.type;
      const type = isR6Tower(id) ? id : undefined;
      const { stage, weapon } = evolutionAt(tower.level);
      const forms = manifest && type ? manifest.towers[type] : undefined;
      const form = forms?.[stage];
      const { x, y } = fieldPosition(this.c, tower.x, tower.y);
      if (!manifest || !forms || !form) {
        this.removeView(tower.id);
        this.placeholder(tower.id, x, y, type);
        continue;
      }
      this.wantForm(sheets, form, bridge.reducedMotion);
      const bodyTexture = this.assets.towerTexture(form.body, sheets);
      const headTexture = this.assets.towerTexture(form.head, sheets);
      let view = this.views.get(tower.id);
      if (!bodyTexture || !headTexture) {
        if (view) {
          const previous = forms[view.stage]!;
          this.wantForm(sheets, previous, bridge.reducedMotion);
          this.draw(tower.id, view, tower, state, manifest, previous, x, y, time, dtSec, sheets, enemyPosOf, ambientTint);
        } else this.placeholder(tower.id, x, y, type);
        continue;
      }
      this.placeholders.get(tower.id)?.destroy();
      this.placeholders.delete(tower.id);
      if (!view) {
        const initDir = headDirection(0, -1, manifest.projection);
        const initAngle = directionAngle(initDir, manifest.projection);
        const shadowSpec = resolveShadowTexture(scene);
        const shadow = shadowSpec
          ? scene.add.image(x, y, shadowSpec.key, shadowSpec.frame)
            .setBlendMode(BLEND_NORMAL)
            .setDepth(DEPTH.ground + 0.45)
            .setName(`r6:tower:${tower.id}:shadow`)
          : undefined;
        const glow = ensureTowerGlowTexture(scene)
          ? scene.add.image(x, y, TOWER_GLOW_KEY)
            .setBlendMode(BLEND_ADD)
            .setDepth(DEPTH.fx - 50)
            .setVisible(false)
          : undefined;
        view = {
          shadow,
          body: scene.add.image(x, y, bodyTexture, form.bodyFrame).setName(`r6:tower:${tower.id}:body`),
          head: scene.add.image(x, y, headTexture, initDir).setName(`r6:tower:${tower.id}:head`),
          glow,
          type,
          stage, weaponStage: weapon,
          aimDirection: initDir, direction: initDir,
          angleRad: initAngle, targetAngleRad: initAngle, angVel: 0,
          trackedEnemyId: null, lastSearchTick: -1,
          attackAt: -Infinity, recoilAmt: 1,
          spawnAt: time,
          attachAt: -Infinity, attachMs: 600,
          headX: x, headDrawY: y, lastScale: r6TowerScale(type, stage, form.scale), shotLift: 0,
        };
        this.views.set(tower.id, view);
        if (time > 250 && !bridge.reducedMotion) {
          this.onDeploy?.(x, this.c.projected ? y : y + CELL_PX * 0.32, type);
        }
      } else if (view.stage !== stage) {
        view.attachMs = view.weaponStage === weapon ? 600 : 1200;
        view.weaponStage = weapon;
        view.attachAt = time;
        view.attackAt = -Infinity;
        view.recoilAmt = 1;
        view.stage = stage;
      }
      view.type = type;
      this.draw(tower.id, view, tower, state, manifest, form, x, y, time, dtSec, sheets, enemyPosOf, ambientTint);
    }
    for (const id of this.views.keys()) if (!present.has(id)) this.removeView(id);
    for (const [id, shape] of this.placeholders) if (!present.has(id)) { shape.destroy(); this.placeholders.delete(id); }
    return sheets;
  }

  private wantForm(sheets: Set<string>, form: TowerFormArt, reduced: boolean) {
    if (reduced) return;
    if ('sheets' in form.attack) for (const id of form.attack.sheets) this.assets.towerTexture(id, sheets);
    else if ('clip' in form.attack && form.attack.clip) this.assets.towerTexture(form.attack.clip.sheet, sheets);
  }

  private pickTrackedEnemy(
    v: TowerView,
    tower: RunState['towers'][number],
    state: RunState,
    x: number,
    y: number,
    enemyPosOf: EnemyPosLookup,
  ) {
    const { balance } = this.c.bridge.controller.ctx;
    const stats = towerStats(balance, tower.type, tower.level, tower.form);
    const scale = this.c.projected ? R6_MAP_SCALE : 1;
    const squash = this.c.projected ? this.assets.manifest?.projection.squashY ?? R6_MAP_SQUASH : 1;
    const rangePx = toWorld(stats.range) * scale + 12;
    const rangeSq = rangePx * rangePx;
    const preferFlyer = Boolean(stats.preferFlyer);
    const canHitFlyer = stats.canHitFlyer;

    let bestId: number | null = null;
    let bestScore = -1;
    const enemies = state.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (!e.alive || (!canHitFlyer && e.flying && e.groundedUntilTick <= state.tick)) continue;
      const pos = enemyPosOf(e.id);
      if (!pos) continue;
      const dx = pos.x - x;
      const dy = (pos.y - y) / squash;
      if (dx * dx + dy * dy > rangeSq) continue;
      const score = e.progress + (preferFlyer && e.flying ? 1_000_000 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestId = e.id;
      }
    }
    v.trackedEnemyId = bestId;
    v.lastSearchTick = state.tick;
  }

  private draw(
    towerId: number,
    v: TowerView,
    tower: RunState['towers'][number],
    state: RunState,
    manifest: R6Manifest,
    form: TowerFormArt,
    x: number,
    y: number,
    time: number,
    dtSec: number,
    sheets: Set<string>,
    enemyPosOf?: EnemyPosLookup,
    ambientTint?: number,
  ) {
    const { reducedMotion: reduced, controller, lightTheme } = this.c.bridge;
    const quality = controller.renderQuality.current;
    const body = manifest.sheets[form.body]!;
    const head = manifest.sheets[form.head]!;
    const [bx, by] = body.pivot;
    const [mx, my] = form.mount;
    const baseScale = r6TowerScale(v.type, v.stage, form.scale);
    const foot = this.c.projected ? y : y + CELL_PX * 0.32;
    const above = Math.max(by, by - my + head.pivot[1]) * baseScale;
    const fit = this.c.projected
      ? topFit(foot, above, CELL_PX * R6_MAP_SCALE, r6Overview.y)
      : topFit(foot, above, CELL_PX);
    const scale = fit.scale * baseScale;
    const footY = foot + fit.drop;
    const headY = footY + (my - by) * scale;
    const depth = this.c.projected ? r6UnitDepth(y, 'tower') : DEPTH.units + y;
    v.shotLift = y - CELL_PX * 0.32 - headY;
    v.lastScale = scale;

    // 1. O(T) 10Hz 스태거 선행 추적 (매 프레임 trackedEnemyId 보간 좌표만 조회)
    if (enemyPosOf) {
      const curPos = v.trackedEnemyId !== null ? enemyPosOf(v.trackedEnemyId) : null;
      const needsSearch = ((towerId + state.tick) % 3 === 0 && v.lastSearchTick !== state.tick)
        || (curPos === null && v.lastSearchTick !== state.tick);
      if (needsSearch) this.pickTrackedEnemy(v, tower, state, x, y, enemyPosOf);
      const tracked = v.trackedEnemyId !== null ? enemyPosOf(v.trackedEnemyId) : null;
      if (tracked) {
        const tdx = tracked.x - x;
        const tdy = tracked.y - y;
        if (tdx || tdy) {
          v.targetAngleRad = bearingAngleOf(tdx, tdy, manifest.projection);
          v.aimDirection = headDirection(tdx, tdy, manifest.projection);
        }
      } else {
        v.trackedEnemyId = null;
      }
    }

    const burning = controller.state.burningUntilTick > controller.state.tick;
    const idleMs = Number.isFinite(v.attackAt) ? Math.max(0, time - v.attackAt) : 1400 + time;
    const idle = towerIdleSpec(towerId, v.type, time, idleMs, quality, reduced, burning);
    if (v.trackedEnemyId === null && idle.scanOffset !== 0 && idleMs >= 1400) {
      const scanDir = (((v.aimDirection + idle.scanOffset) % 16) + 16) % 16;
      v.targetAngleRad = directionAngle(scanDir, manifest.projection);
    } else if (v.trackedEnemyId === null) {
      v.targetAngleRad = directionAngle(v.aimDirection, manifest.projection);
    }

    const profile = v.type ? TOWER_TURN_PROFILES[v.type] : TOWER_TURN_PROFILES.rail;
    if (reduced) {
      v.angleRad = v.targetAngleRad;
      v.angVel = 0;
      v.direction = directionFromAngle(v.targetAngleRad, -1, manifest.projection);
    } else {
      const stepped = stepTowerAngle(v.angleRad, v.targetAngleRad, v.angVel, dtSec, profile.maxSpeed, profile.zeta);
      v.angleRad = stepped.angle;
      v.angVel = stepped.velocity;
      v.direction = directionFromAngle(v.angleRad, v.direction, manifest.projection);
    }

    // 2. 발사 예열(Wind-up, nextAttackTick 읽기 전용) + 공격 반동 + 설치 스쿼시
    const ticksLeft = tower.nextAttackTick !== null ? tower.nextAttackTick - state.tick : -1;
    const windup = !reduced && quality <= 1 && ticksLeft > 0 && ticksLeft <= 3 ? (4 - ticksLeft) / 3 : 0;
    const attackAge = time - v.attackAt;
    const motion = towerAttackMotion(v.type, attackAge, v.recoilAmt, form.attack, reduced, quality);
    if (!Number.isFinite(v.attackAt) || attackAge > 260) {
      v.recoilAmt = Math.max(1, v.recoilAmt - dtSec * 3.5);
    }
    const deploy = towerDeployMotion(time - v.spawnAt, reduced);

    // 3. Z-Band 접지 그림자 (GROUND+0.45, NORMAL — 유닛 대역과 분리)
    if (v.shadow) {
      const shadowTex = resolveShadowTexture(this.c.scene);
      if (shadowTex && (v.shadow.texture.key !== shadowTex.key || (shadowTex.frame && v.shadow.frame.name !== shadowTex.frame))) {
        v.shadow.setTexture(shadowTex.key, shadowTex.frame);
      }
      const shadowW = r6TowerShadowWidth(v.type, v.stage, scale, body.width) * deploy.bodyScaleX;
      const shadowH = shadowW * 0.56;
      v.shadow.setPosition(x, footY + 2)
        .setDisplaySize(shadowW, shadowH)
        .setAlpha(lightTheme ? 0.34 : 0.44)
        .setVisible(quality <= 2);
    }

    // 4. 본체(body) — 발판 고정 + 설치/반동 스쿼시 + 바이옴 색조
    const bodyTexture = this.assets.towerTexture(form.body, sheets)!;
    if (v.body.texture.key !== bodyTexture || Number(v.body.frame.name) !== form.bodyFrame) v.body.setTexture(bodyTexture, form.bodyFrame);
    const bodyW = body.width * scale * deploy.bodyScaleX * motion.bodyScaleX;
    const bodyH = body.height * scale * deploy.bodyScaleY * motion.bodyScaleY;
    v.body.setOrigin(bx / body.width, by / body.height).setPosition(x, footY)
      .setDisplaySize(bodyW, bodyH).setDepth(depth);
    if (quality <= 1 && ambientTint !== undefined && ambientTint !== 0xffffff) v.body.setTint(ambientTint);
    else v.body.clearTint();

    // 5. 포두(head) — Type A 연속 60fps 반동 vs Type B 16방향 시트
    const { attack } = form;
    const procedural = 'mode' in attack;
    const directional = 'sheets' in attack;
    const attackFrame = reduced || procedural ? -1 : Math.floor((time - v.attackAt) * attack.fps / 1000);
    const clip = directional ? {
      sheet: attack.sheets[v.direction < 8 ? 0 : 1], first: (v.direction % 8) * attack.frames, count: attack.frames,
    } : 'clip' in attack && attack.clip?.direction === v.direction ? attack.clip : undefined;
    const clipTexture = clip && attackFrame >= 0 && attackFrame < clip.count ? this.assets.towerTexture(clip.sheet, sheets) : undefined;
    const useClip = Boolean(clip && clipTexture);
    const headArt = useClip ? manifest.sheets[clip!.sheet]! : head;

    const legacyRecoil = !procedural && !directional && !useClip && 'recoilPixels' in attack
      ? (attack.recoilPixels[attackFrame] ?? 0) * scale
      : 0;
    const recoilPx = (procedural ? motion.recoilOffsetPx * scale : legacyRecoil);
    const chargeGrow = windup > 0 && (v.type === 'prism' || v.type === 'cryo') ? 1 + 0.045 * windup : 1;
    const preCoilPx = windup > 0 && recoilPx === 0 && (v.type === 'rail' || v.type === 'mortar') ? 1.4 * windup * scale : 0;
    const effectiveRecoil = recoilPx + preCoilPx;

    const attach = reduced ? 1 : Math.max(0, Math.min(1, (time - v.attachAt) / v.attachMs));
    const settle = (1 - attach) ** 2 * scale * 18 + deploy.headDropPx * scale;
    const sinA = Math.sin(v.angleRad);
    const cosA = Math.cos(v.angleRad);
    const headX = x + (mx - bx) * scale * deploy.bodyScaleX - sinA * effectiveRecoil;
    const headDrawY = headY - settle + idle.breathY + cosA * effectiveRecoil * manifest.projection.squashY;
    v.headX = headX;
    v.headDrawY = headDrawY;

    const headTexture = clipTexture ?? this.assets.towerTexture(form.head, sheets)!;
    const headFrame = useClip ? clip!.first + attackFrame : v.direction;
    if (v.head.texture.key !== headTexture || Number(v.head.frame.name) !== headFrame) v.head.setTexture(headTexture, headFrame);
    v.head.setOrigin(headArt.pivot[0] / headArt.width, headArt.pivot[1] / headArt.height)
      .setPosition(headX, headDrawY)
      .setDisplaySize(headArt.width * scale * motion.headScaleX * chargeGrow, headArt.height * scale * motion.headScaleY * chargeGrow)
      .setDepth(this.c.projected ? depth : depth + 1);
    if (quality <= 1 && ambientTint !== undefined && ambientTint !== 0xffffff) v.head.setTint(ambientTint);
    else v.head.clearTint();

    // 6. Z-Band 글로우 (DEPTH.fx - 50, ADD — 유닛 배칭 방해 0건)
    if (v.glow) {
      const totalGlowAlpha = Math.min(0.85, idle.glowAlpha + motion.muzzleReflectAlpha + (windup > 0 && quality === 0 ? 0.14 * windup : 0));
      if (totalGlowAlpha > 0) {
        const glowFactor = Math.min(1.1, Math.max(0.75, scale / 0.75));
        const glowSize = Math.max(20, CELL_PX * 0.52 * (1 + v.weaponStage * 0.12) * glowFactor) * (motion.muzzleReflectAlpha > 0 ? 1.18 : 1);
        v.glow.setPosition(headX, headDrawY - headArt.pivot[1] * scale * 0.15)
          .setDisplaySize(glowSize, glowSize * 0.72)
          .setTint(motion.muzzleReflectAlpha > 0.15 && v.type === 'mortar' ? R6_COLORS.amber : idle.glowColor)
          .setAlpha(totalGlowAlpha)
          .setDepth(DEPTH.fx - 50)
          .setVisible(true);
      } else {
        v.glow.setVisible(false);
      }
    }
    this.drawDust(v, quality > 0 ? 1 : attach, x, footY, depth);
  }

  private drawDust(v: TowerView, progress: number, x: number, y: number, depth: number) {
    if (progress < .48 || progress >= 1) {
      v.dust?.destroy();
      v.dust = undefined;
      return;
    }
    const spread = (progress - .48) / .52;
    const dust = v.dust ??= this.c.scene.add.graphics().setDepth(this.c.projected ? depth : depth + 2).setName(v.body.name + ':dust');
    dust.clear().fillStyle(R6_COLORS.silver, .43 * (1 - spread));
    for (const offset of [-1, -.55, .55, 1]) {
      dust.fillCircle(x + offset * (9 + 12 * spread), y - 1 - 4 * spread / Math.abs(offset), 1.5 - spread);
    }
  }

  private placeholder(id: number, x: number, y: number, type: R6TowerId | undefined) {
    if (this.placeholders.has(id)) return;
    const index = type ? R6_TOWERS.indexOf(type) : 0;
    const shape = this.c.scene.add.rectangle(x, y, 33 + index * 3, 34 - index * 2, R6_COLORS.line)
      .setOrigin(0.5, this.c.projected ? 1 : 0.5)
      .setStrokeStyle(2, R6_COLORS.teal).setDepth(this.c.projected ? r6UnitDepth(y, 'tower') : DEPTH.units + y).setName(`r6:tower:${id}:placeholder`);
    this.placeholders.set(id, shape);
  }

  private removeView(id: number) {
    const view = this.views.get(id);
    view?.shadow?.destroy();
    view?.body.destroy();
    view?.head.destroy();
    view?.glow?.destroy();
    view?.dust?.destroy();
    this.views.delete(id);
  }
}
