import type Phaser from 'phaser';
import { R6_TOWERS, type R6TowerId } from '../../contracts/balanceV2';
import { evolutionAt, isR6Tower } from '../../domain/r6Towers';
import { towerStats } from '../../domain/towers';
import type { RunState } from '../../domain/types';
import { CELL_PX } from '../assets';
import { topFit } from '../layers/cues';
import { DEPTH, fieldPositionInto, r6UnitDepth, toWorld, type LayerContext } from '../layers/shared';
import { R6_MAP_FX_KEY, R6_VFX_ATLAS_KEY, type R6BattleAssets } from './BattleAssets';
import { projectFieldDelta, R6_MAP_SCALE, R6_MAP_SQUASH, r6Overview } from './mapProjection';
import { headDirection, R6_COLORS, type R6Manifest, type TowerFormArt } from './manifest';
import { r6TowerScale, r6TowerShadowWidth } from './towerScale';
import {
  bearingAngleOf,
  directionAngle,
  directionFromAngle,
  stepTowerAngle,
  stepTowerDirection,
  TOWER_TURN_PROFILES,
  towerAttackMotion,
  towerDeployMotion,
  type TowerAttackMotionResult,
  type TowerDeployMotionResult,
  wrapAngle,
} from './towerKinematics';

export {
  bearingAngleOf,
  directionAngle,
  directionFromAngle,
  stepTowerAngle,
  stepTowerDirection,
  TOWER_TURN_PROFILES,
  towerAttackMotion,
  towerDeployMotion,
  wrapAngle,
};

const TAU = Math.PI * 2;
const BLEND_NORMAL = 0 as Phaser.BlendModes;
const BLEND_ADD = 1 as Phaser.BlendModes;
const TOWER_GLOW_KEY = 'r6.tower.glow';
const TOWER_SHADOW_KEY = 'r6.tower.shadow';
const TOWER_GLOW_COLORS: Readonly<Record<R6TowerId, number>> = {
  rail: R6_COLORS.teal,
  mortar: R6_COLORS.amber,
  cryo: 0x7dd3fc,
  prism: 0xc084fc,
  hangar: 0x34d399,
  bastion: R6_COLORS.amber,
};

const DUST_OFFSETS: readonly number[] = [-1, -0.55, 0.55, 1];
const SHADOW_VFX = { key: R6_VFX_ATLAS_KEY, frame: 'tower_shadow' } as const;
const SHADOW_MAP_FX = { key: R6_MAP_FX_KEY, frame: 'contact_shadow' } as const;
const SHADOW_FALLBACK = { key: TOWER_SHADOW_KEY } as const;

export interface TowerIdleSpec {
  breathY: number;
  glowAlpha: number;
  glowColor: number;
  scanOffset: -1 | 0 | 1;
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
  out?: TowerIdleSpec,
): TowerIdleSpec {
  const glowColor = burning && quality === 0 && !reducedMotion
    ? R6_COLORS.amber
    : (type ? TOWER_GLOW_COLORS[type] : R6_COLORS.teal);
  const res = out ?? { breathY: 0, glowAlpha: 0, glowColor, scanOffset: 0 as -1 | 0 | 1 };
  if (reducedMotion || quality >= 2) {
    res.breathY = 0;
    res.glowAlpha = 0;
    res.glowColor = glowColor;
    res.scanOffset = 0;
    return res;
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
  res.breathY = breathY;
  res.glowAlpha = glowAlpha;
  res.glowColor = glowColor;
  res.scanOffset = scanOffset;
  return res;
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

function resolveShadowTexture(scene: Phaser.Scene): { readonly key: string; readonly frame?: string } | null {
  if (scene.textures.exists(R6_VFX_ATLAS_KEY) && scene.textures.get(R6_VFX_ATLAS_KEY).has('tower_shadow')) {
    return SHADOW_VFX;
  }
  if (scene.textures.exists(R6_MAP_FX_KEY) && scene.textures.get(R6_MAP_FX_KEY).has('contact_shadow')) {
    return SHADOW_MAP_FX;
  }
  return ensureFallbackShadowTexture(scene) ? SHADOW_FALLBACK : null;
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
  bodyKey: string;
  bodyFrame: number;
  headKey: string;
  headFrame: number;
  shadowKey: string;
  shadowFrame: string | undefined;
  lastTint: number;
  geomForm: TowerFormArt | null;
  geomX: number;
  geomY: number;
  geomScale: number;
  geomFootY: number;
  geomHeadY: number;
  geomDepth: number;
  geomShadowBaseW: number;
  headOriginArt: R6Manifest['sheets'][string] | null;
  statsLevel: number;
  statsForm: string;
  statsRangeSq: number;
  statsPreferFlyer: boolean;
  statsCanHitFlyer: boolean;
}

export class R6TowerPlayback {
  private readonly views = new Map<number, TowerView>();
  private readonly placeholders = new Map<number, Phaser.GameObjects.Rectangle>();
  private readonly presentIds = new Set<number>();
  private readonly activeSheets = new Set<string>();
  private readonly tmpPos = { x: 0, y: 0 };
  private readonly tmpIdle: TowerIdleSpec = { breathY: 0, glowAlpha: 0, glowColor: 0, scanOffset: 0 };
  private readonly tmpStep = { angle: 0, velocity: 0 };
  private readonly tmpAttack: TowerAttackMotionResult = {
    recoilOffsetPx: 0, bodyScaleX: 1, bodyScaleY: 1, headScaleX: 1, headScaleY: 1, muzzleReflectAlpha: 0,
  };
  private readonly tmpDeploy: TowerDeployMotionResult = { bodyScaleX: 1, bodyScaleY: 1, headDropPx: 0 };
  private cachedShadowSpec: { readonly key: string; readonly frame?: string } | null = null;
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
    const shadowSpec = this.cachedShadowSpec === SHADOW_VFX ? SHADOW_VFX : (this.cachedShadowSpec = resolveShadowTexture(scene));

    for (const tower of state.towers) {
      present.add(tower.id);
      const id: string = tower.type;
      const type = isR6Tower(id) ? id : undefined;
      const { stage, weapon } = evolutionAt(tower.level);
      const forms = manifest && type ? manifest.towers[type] : undefined;
      const form = forms?.[stage];
      const pos = fieldPositionInto(this.c, tower.x, tower.y, this.tmpPos);
      const x = pos.x, y = pos.y;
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
          const prevBody = this.assets.towerTexture(previous.body, sheets)!;
          const prevHead = this.assets.towerTexture(previous.head, sheets)!;
          this.draw(tower.id, view, tower, state, manifest, previous, prevBody, prevHead, shadowSpec, x, y, time, dtSec, sheets, enemyPosOf, ambientTint);
        } else this.placeholder(tower.id, x, y, type);
        continue;
      }
      this.placeholders.get(tower.id)?.destroy();
      this.placeholders.delete(tower.id);
      if (!view) {
        const initDir = headDirection(0, -1, manifest.projection);
        const initAngle = directionAngle(initDir, manifest.projection);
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
          bodyKey: bodyTexture, bodyFrame: form.bodyFrame,
          headKey: headTexture, headFrame: initDir,
          shadowKey: shadowSpec?.key ?? '', shadowFrame: shadowSpec?.frame,
          lastTint: -1,
          geomForm: null, geomX: NaN, geomY: NaN,
          geomScale: 1, geomFootY: y, geomHeadY: y, geomDepth: DEPTH.units + y, geomShadowBaseW: 32,
          headOriginArt: null,
          statsLevel: -1, statsForm: '', statsRangeSq: 0, statsPreferFlyer: false, statsCanHitFlyer: false,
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
      this.draw(tower.id, view, tower, state, manifest, form, bodyTexture, headTexture, shadowSpec, x, y, time, dtSec, sheets, enemyPosOf, ambientTint);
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
    const squash = this.c.projected ? this.assets.manifest?.projection.squashY ?? R6_MAP_SQUASH : 1;
    if (v.statsLevel !== tower.level || v.statsForm !== tower.form) {
      const { balance } = this.c.bridge.controller.ctx;
      const stats = towerStats(balance, tower.type, tower.level, tower.form);
      const scale = this.c.projected ? R6_MAP_SCALE : 1;
      const rangePx = toWorld(stats.range) * scale + 12;
      v.statsRangeSq = rangePx * rangePx;
      v.statsPreferFlyer = Boolean(stats.preferFlyer);
      v.statsCanHitFlyer = stats.canHitFlyer;
      v.statsLevel = tower.level;
      v.statsForm = tower.form;
    }
    const rangeSq = v.statsRangeSq;
    const preferFlyer = v.statsPreferFlyer;
    const canHitFlyer = v.statsCanHitFlyer;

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
    bodyTexture: string,
    defaultHeadTexture: string,
    shadowTex: { readonly key: string; readonly frame?: string } | null,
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
    const geomDirty = v.geomForm !== form || v.geomX !== x || v.geomY !== y;
    if (geomDirty) {
      const baseScale = r6TowerScale(v.type, v.stage, form.scale);
      const foot = this.c.projected ? y : y + CELL_PX * 0.32;
      const above = Math.max(by, by - my + head.pivot[1]) * baseScale;
      const fit = this.c.projected
        ? topFit(foot, above, CELL_PX * R6_MAP_SCALE, r6Overview.y)
        : topFit(foot, above, CELL_PX);
      const s = fit.scale * baseScale;
      const fy = foot + fit.drop;
      const hy = fy + (my - by) * s;
      const d = this.c.projected ? r6UnitDepth(y, 'tower') : DEPTH.units + y;
      v.geomForm = form;
      v.geomX = x;
      v.geomY = y;
      v.geomScale = s;
      v.geomFootY = fy;
      v.geomHeadY = hy;
      v.geomDepth = d;
      v.geomShadowBaseW = r6TowerShadowWidth(v.type, v.stage, s, body.width);
      v.shotLift = y - CELL_PX * 0.32 - hy;
      v.lastScale = s;
      v.body.setOrigin(bx / body.width, by / body.height).setPosition(x, fy).setDepth(d);
      v.head.setDepth(this.c.projected ? d : d + 1);
    }
    const scale = v.geomScale;
    const footY = v.geomFootY;
    const headY = v.geomHeadY;
    const depth = v.geomDepth;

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
    const idle = towerIdleSpec(towerId, v.type, time, idleMs, quality, reduced, burning, this.tmpIdle);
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
      const stepped = stepTowerAngle(v.angleRad, v.targetAngleRad, v.angVel, dtSec, profile.maxSpeed, profile.zeta, this.tmpStep);
      v.angleRad = stepped.angle;
      v.angVel = stepped.velocity;
      v.direction = directionFromAngle(v.angleRad, v.direction, manifest.projection);
    }

    // 2. 발사 예열(Wind-up, nextAttackTick 읽기 전용) + 공격 반동 + 설치 스쿼시
    const ticksLeft = tower.nextAttackTick !== null ? tower.nextAttackTick - state.tick : -1;
    const windup = !reduced && quality <= 1 && ticksLeft > 0 && ticksLeft <= 3 ? (4 - ticksLeft) / 3 : 0;
    const attackAge = time - v.attackAt;
    const motion = towerAttackMotion(v.type, attackAge, v.recoilAmt, form.attack, reduced, quality, this.tmpAttack);
    if (!Number.isFinite(v.attackAt) || attackAge > 260) {
      v.recoilAmt = Math.max(1, v.recoilAmt - dtSec * 3.5);
    }
    const deploy = towerDeployMotion(time - v.spawnAt, reduced, this.tmpDeploy);

    // 3. Z-Band 접지 그림자 (GROUND+0.45, NORMAL — 유닛 대역과 분리)
    if (v.shadow) {
      if (shadowTex && (v.shadowKey !== shadowTex.key || v.shadowFrame !== shadowTex.frame)) {
        v.shadow.setTexture(shadowTex.key, shadowTex.frame);
        v.shadowKey = shadowTex.key;
        v.shadowFrame = shadowTex.frame;
      }
      const shadowW = v.geomShadowBaseW * deploy.bodyScaleX;
      const shadowH = shadowW * 0.56;
      v.shadow.setPosition(x, footY + 2)
        .setDisplaySize(shadowW, shadowH)
        .setAlpha(lightTheme ? 0.34 : 0.44)
        .setVisible(quality <= 2);
    }

    // 4. 본체(body) — 발판 고정 + 설치/반동 스쿼시 + 바이옴 색조
    if (v.bodyKey !== bodyTexture || v.bodyFrame !== form.bodyFrame) {
      v.body.setTexture(bodyTexture, form.bodyFrame);
      v.bodyKey = bodyTexture;
      v.bodyFrame = form.bodyFrame;
    }
    const bodyW = body.width * scale * deploy.bodyScaleX * motion.bodyScaleX;
    const bodyH = body.height * scale * deploy.bodyScaleY * motion.bodyScaleY;
    v.body.setDisplaySize(bodyW, bodyH);
    const effectiveTint = quality <= 1 && ambientTint !== undefined && ambientTint !== 0xffffff ? ambientTint : 0xffffff;
    const tintChanged = v.lastTint !== effectiveTint;
    if (tintChanged) {
      if (effectiveTint !== 0xffffff) v.body.setTint(effectiveTint);
      else v.body.clearTint();
    }

    // 5. 포두(head) — Type A 연속 60fps 반동 vs Type B 16방향 시트
    const { attack } = form;
    const procedural = 'mode' in attack;
    const directional = 'sheets' in attack;
    const attackFrame = reduced || procedural ? -1 : Math.floor((time - v.attackAt) * attack.fps / 1000);
    let clipSheet: string | undefined;
    let clipFirst = 0;
    let clipCount = 0;
    if (directional) {
      clipSheet = attack.sheets[v.direction < 8 ? 0 : 1];
      clipFirst = (v.direction % 8) * attack.frames;
      clipCount = attack.frames;
    } else if ('clip' in attack && attack.clip?.direction === v.direction) {
      clipSheet = attack.clip.sheet;
      clipFirst = attack.clip.first;
      clipCount = attack.clip.count;
    }
    const clipTexture = clipSheet !== undefined && attackFrame >= 0 && attackFrame < clipCount
      ? this.assets.towerTexture(clipSheet, sheets)
      : undefined;
    const useClip = clipTexture !== undefined;
    const headArt = useClip ? manifest.sheets[clipSheet!]! : head;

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

    const headTexture = clipTexture ?? defaultHeadTexture;
    const headFrame = useClip ? clipFirst + attackFrame : v.direction;
    if (v.headKey !== headTexture || v.headFrame !== headFrame) {
      v.head.setTexture(headTexture, headFrame);
      v.headKey = headTexture;
      v.headFrame = headFrame;
    }
    if (v.headOriginArt !== headArt) {
      v.head.setOrigin(headArt.pivot[0] / headArt.width, headArt.pivot[1] / headArt.height);
      v.headOriginArt = headArt;
    }
    v.head
      .setPosition(headX, headDrawY)
      .setDisplaySize(headArt.width * scale * motion.headScaleX * chargeGrow, headArt.height * scale * motion.headScaleY * chargeGrow);
    if (tintChanged) {
      if (effectiveTint !== 0xffffff) v.head.setTint(effectiveTint);
      else v.head.clearTint();
      v.lastTint = effectiveTint;
    }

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
    for (let i = 0; i < DUST_OFFSETS.length; i++) {
      const offset = DUST_OFFSETS[i]!;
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
