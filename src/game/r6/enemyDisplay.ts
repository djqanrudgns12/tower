import type Phaser from 'phaser';
import type { SpineGameObject } from '@esotericsoftware/spine-phaser-v4';
import type { Enemy } from '../../domain/types';
import { R6_COLORS } from './manifest';
import type { MapBiome } from './mapPhase';
import { threatGlowPasses, type ThreatGlow } from './glowCues';

const TINT_MODE_MULTIPLY = 0 as Phaser.TintModes;
const TINT_MODE_FILL = 1 as Phaser.TintModes;
const TINT_MODE_ADD = 2 as Phaser.TintModes;

const DARK_SPECIES_PREFIXES = ['machine-', 'stone-', 'insect-'] as const;

const HIGH_CONTRAST_ENTITIES = new Set([
  'elf-runner-t1', 'elf-runner-t2', 'elf-special-t2',
  'human-armored-t1', 'human-armored-t2', 'human-armored-t3', 'human-armored-t4',
  'human-boss-t1', 'human-boss-t4', 'human-infantry-t3', 'human-infantry-t4',
  'stone-armored-t4', 'stone-special-t1',
]);

const MID_CONTRAST_ENTITIES = new Set([
  'elf-armored-t1', 'elf-infantry-t1', 'elf-infantry-t2', 'elf-infantry-t4',
  'elf-runner-t3', 'elf-runner-t4', 'human-special-t2',
  'insect-armored-t1', 'insect-boss-t1', 'insect-boss-t2', 'insect-infantry-t4',
  'insect-runner-t2', 'insect-runner-t4', 'insect-special-t1',
  'machine-infantry-t4', 'machine-runner-t1',
  'stone-runner-t4', 'stone-special-t2', 'stone-special-t3',
]);

export interface OutlineStyle {
  enabled: boolean;
  color: number;
  alpha: number;
}

const OUTLINE_OFF_SILVER: OutlineStyle = Object.freeze({ enabled: false, color: R6_COLORS.silver, alpha: 0 });
const OUTLINE_OFF_CARBON: OutlineStyle = Object.freeze({ enabled: false, color: R6_COLORS.carbon, alpha: 0 });
const OUTLINE_LIGHT_BOSS: OutlineStyle = Object.freeze({ enabled: true, color: R6_COLORS.carbon, alpha: 0.36 });
const OUTLINE_LIGHT_DEFAULT: OutlineStyle = Object.freeze({ enabled: true, color: R6_COLORS.carbon, alpha: 0.28 });
const OUTLINE_DARK_HIGH_BOSS: OutlineStyle = Object.freeze({ enabled: true, color: R6_COLORS.carbon, alpha: 0.32 });
const OUTLINE_DARK_MID_BOSS: OutlineStyle = Object.freeze({ enabled: true, color: R6_COLORS.silver, alpha: 0.36 });
const OUTLINE_DARK_DEFAULT: OutlineStyle = Object.freeze({ enabled: true, color: R6_COLORS.silver, alpha: 0.42 });

function hasDarkSpeciesPrefix(entityId: string): boolean {
  for (let i = 0; i < DARK_SPECIES_PREFIXES.length; i++) {
    if (entityId.startsWith(DARK_SPECIES_PREFIXES[i]!)) return true;
  }
  return false;
}

/** silhouettes.json의 groundContrastRaw 및 V2 밝은 석판 도로 대비에 따른 개체·품질별 4방위 테두리 정책. */
export function r6OutlineStyle(entityId: string | undefined, quality: number, lightGround = false): OutlineStyle {
  if (quality >= 2) return OUTLINE_OFF_SILVER;
  if (lightGround) {
    // V3 밝은 지형(#768B56/#6F898E/#B38E5D/#C8D5E0) 위에서는 이미 어두운 종족(기계·바위·곤충)과 고대비 일반 개체의
    // 아웃라인을 꺼서 드로우콜을 절감하고, 보스·밝은 개체(요정·인간 밝은 계열)에만 4방위 카본 테두리를 둔다.
    const isBoss = Boolean(entityId?.includes('-boss-'));
    if (isBoss) return OUTLINE_LIGHT_BOSS;
    if (entityId && (HIGH_CONTRAST_ENTITIES.has(entityId) || hasDarkSpeciesPrefix(entityId))) {
      return OUTLINE_OFF_CARBON;
    }
    return OUTLINE_LIGHT_DEFAULT;
  }
  if (entityId && HIGH_CONTRAST_ENTITIES.has(entityId)) {
    return entityId.includes('-boss-') ? OUTLINE_DARK_HIGH_BOSS : OUTLINE_OFF_CARBON;
  }
  if (entityId && MID_CONTRAST_ENTITIES.has(entityId)) {
    return entityId.includes('-boss-') ? OUTLINE_DARK_MID_BOSS : OUTLINE_OFF_SILVER;
  }
  return OUTLINE_DARK_DEFAULT;
}

/** 리그 1보행 주기당 이상 화면 보폭(px, scale=1 기준). */
export function r6EnemyStridePx(entityId: string | undefined): number {
  if (!entityId) return 32;
  if (entityId.startsWith('machine-special-')) return 44;
  if (entityId.startsWith('elf-special-')) return 42;
  if (entityId.startsWith('insect-special-')) return 36;
  if (entityId.includes('-special-')) return 38;
  const species = entityId.split('-')[0];
  const isBoss = entityId.includes('-boss-');
  const isRunner = entityId.includes('-runner-');
  const isArmored = entityId.includes('-armored-');
  const base = isBoss ? 36 : isRunner ? 34 : isArmored ? 30 : 28;
  if (species === 'stone') return Math.round(base * 0.92 * 10) / 10;
  if (species === 'insect') return Math.round(base * 1.12 * 10) / 10;
  return base;
}

/** 실제 화면 이동 속도(px/s)에 맞춘 보행 클립 배속을 계산한다. */
export function r6WalkTimeScale(screenSpeedPxPerSec: number, stridePx: number, effectiveScale: number): number {
  const denom = Math.max(8, stridePx * Math.max(0.25, effectiveScale));
  return Math.min(2.2, Math.max(0.45, screenSpeedPxPerSec / denom));
}

/** 코너 방향 전환 히스테리시스 + 100ms 스쿼시-턴 단계 계산. */
export interface TurnStepResult {
  facing: 1 | -1;
  displayFacing: 1 | -1;
  turnStartMs: number;
  scaleXFactor: number;
}

export function r6TurnStep(
  aheadDeltaX: number,
  currentFacing: 1 | -1,
  displayFacing: 1 | -1,
  turnStartMs: number,
  timeMs: number,
  reducedMotion: boolean,
  out?: TurnStepResult,
): TurnStepResult {
  const res = out ?? { facing: 1 as 1 | -1, displayFacing: 1 as 1 | -1, turnStartMs: -1, scaleXFactor: 1 };
  const facing: 1 | -1 = Math.abs(aheadDeltaX) >= 2 ? (aheadDeltaX > 0 ? 1 : -1) : currentFacing;
  if (reducedMotion) {
    res.facing = facing;
    res.displayFacing = facing;
    res.turnStartMs = -1;
    res.scaleXFactor = facing;
    return res;
  }
  if (displayFacing === facing && turnStartMs < 0) {
    res.facing = facing;
    res.displayFacing = displayFacing;
    res.turnStartMs = -1;
    res.scaleXFactor = facing;
    return res;
  }
  const startMs = turnStartMs < 0 ? timeMs : turnStartMs;
  const elapsed = Math.max(0, timeMs - startMs);
  if (elapsed >= 100) {
    res.facing = facing;
    res.displayFacing = facing;
    res.turnStartMs = -1;
    res.scaleXFactor = facing;
    return res;
  }
  if (elapsed < 50) {
    const t = elapsed / 50;
    const widthK = 1 - 0.75 * t;
    res.facing = facing;
    res.displayFacing = displayFacing;
    res.turnStartMs = startMs;
    res.scaleXFactor = displayFacing * widthK;
    return res;
  }
  const t = (elapsed - 50) / 50;
  const widthK = 0.25 + 0.75 * t;
  res.facing = facing;
  res.displayFacing = facing;
  res.turnStartMs = startMs;
  res.scaleXFactor = facing * widthK;
  return res;
}

/** 품질 단계별 동시 낙하 스켈레톤 상한. */
export function r6MaxFallingSkeletons(quality: number): number {
  if (quality <= 0) return 8;
  if (quality === 1) return 6;
  return 4;
}

/** 캐릭터가 큰 구간의 배율만 눌러 단계별 크기 차이를 남긴다. */
export function r6EnemyScale(scale: number, setupHeight: number, boss: boolean): number {
  const height = scale * setupHeight;
  const knee = boss ? 86 : 37;
  if (height <= knee) return scale;
  const compressed = knee + (height - knee) * (boss ? .13 : .28);
  return Math.min(compressed, boss ? 95 : 54) / setupHeight;
}

const R6_VISUAL_LIFT_CELLS: ReadonlyArray<readonly [prefix: string, liftCells: number]> = [
  ['elf-special-', 0.22],
  ['machine-special-', 0.19],
  ['insect-runner-', 0.16],
];

/** R6 전장에서 비행 그림자와 띄운 높이를 적용할 개체인지 판별한다. */
export function isR6VisualFlyer(entityId: string | undefined, flying: boolean): boolean {
  if (flying) return true;
  if (!entityId) return false;
  for (let i = 0; i < R6_VISUAL_LIFT_CELLS.length; i++) {
    if (entityId.startsWith(R6_VISUAL_LIFT_CELLS[i]![0])) return true;
  }
  return false;
}

/** R6 비행 개체의 시각적 부유 높이(칸). 끌어내려진 동안은 0이다. */
export function r6VisualFlyerLiftCells(entityId: string | undefined, flying: boolean, grounded: boolean): number {
  if (grounded) return 0;
  if (entityId) {
    for (const [prefix, lift] of R6_VISUAL_LIFT_CELLS) {
      if (entityId.startsWith(prefix)) return lift;
    }
  }
  return flying ? 0.20 : 0;
}

export interface FlyerShadowSpec {
  width: number;
  height: number;
  offsetY: number;
  fillAlpha: number;
  outerAlpha: number;
  tealAlpha: number;
}

/** R6 비행 그림자 크기·오프셋·불투명도를 계산해 본체에 붙어 보이게 절제한다. */
export function r6FlyerShadowSpec(cells: number, lift: number, cellPx: number): FlyerShadowSpec {
  const k = 1 - 0.22 * Math.min(1, lift / (cellPx * 0.22));
  return {
    width: cellPx * Math.min(0.46, cells * 0.48) * k,
    height: cellPx * 0.13 * k,
    offsetY: -lift * 0.12,
    fillAlpha: 0.36 * k,
    outerAlpha: 0.68 * k,
    tealAlpha: 0.46 * k,
  };
}

export interface HitFlashSpec {
  tint: number;
  knockPx: number;
}

/** V3 4종 바이옴별 적 전신 4~6% 환경광 틴트(0-추가패스 MULTIPLY용). */
export function r6BiomeAmbientTint(biome: MapBiome, lightGround: boolean): number {
  if (!lightGround) return 0xffffff;
  switch (biome) {
    case 'meadow': return 0xf8f9f0;
    case 'river': return 0xf2f7fb;
    case 'ochre': return 0xfbf4e9;
    case 'snow': return 0xf4f8fc;
  }
}

/** 상태이상(빙결 > 화상 > 방어파괴/기절) > 바이옴 환경광 우선순위로 0-추가패스 틴트를 고른다. */
export function r6EnemyBodyTint(
  enemy: Pick<Enemy, 'slows' | 'burns' | 'shreds' | 'vulns' | 'stunUntilTick'>,
  biome: MapBiome,
  lightGround: boolean,
  colorblind: boolean,
  tick: number,
): number | null {
  const slows = enemy.slows;
  for (let i = 0; i < slows.length; i++) {
    if (slows[i]!.untilTick > tick) return colorblind ? 0x99d9ff : 0x9bd7ff;
  }
  const burns = enemy.burns;
  for (let i = 0; i < burns.length; i++) {
    if (burns[i]!.expiresTick > tick) return colorblind ? 0xffcb85 : 0xffc594;
  }
  if (enemy.stunUntilTick > tick) {
    return colorblind ? 0xf6e896 : 0xf4d6a8;
  }
  const shreds = enemy.shreds;
  for (let i = 0; i < shreds.length; i++) {
    if (shreds[i]!.untilTick > tick) return colorblind ? 0xf6e896 : 0xf4d6a8;
  }
  const vulns = enemy.vulns;
  for (let i = 0; i < vulns.length; i++) {
    if (vulns[i]!.untilTick > tick) return colorblind ? 0xf6e896 : 0xf4d6a8;
  }
  const ambient = r6BiomeAmbientTint(biome, lightGround);
  return ambient === 0xffffff ? null : ambient;
}

/** 공격 타워 종류에 따른 피격 점멸(ADD) 색상 및 넉백 px. */
export function r6HitFlashSpec(towerType?: string): HitFlashSpec {
  if (towerType === 'cannon' || towerType === 'mortar') {
    return { tint: 0x543618, knockPx: 3.2 };
  }
  if (towerType === 'frost') {
    return { tint: 0x20485e, knockPx: 1.6 };
  }
  if (towerType === 'lightning' || towerType === 'rail') {
    return { tint: 0x465460, knockPx: 2.4 };
  }
  if (towerType === 'magic' || towerType === 'prism') {
    return { tint: 0x462a5c, knockPx: 2.0 };
  }
  return { tint: 0x404040, knockPx: 2.0 };
}

/** 코너 방향 전환 각도에서 ±0.08 rad 이내 뱅킹 기울기를 산출한다. */
export function r6CornerBankRad(prevDx: number, prevDy: number, dx: number, dy: number): number {
  const len0 = Math.hypot(prevDx, prevDy);
  const len1 = Math.hypot(dx, dy);
  if (len0 < 0.05 || len1 < 0.05) return 0;
  const cross = (prevDx * dy - prevDy * dx) / (len0 * len1);
  const dot = (prevDx * dx + prevDy * dy) / (len0 * len1);
  const raw = Math.atan2(cross, dot) * 0.14;
  return Math.max(-0.08, Math.min(0.08, raw));
}

export const R6_OUTLINE_COLOR = R6_COLORS.silver;
export const R6_OUTLINE_PASS_ALPHA = 0.25;
export const R6_OUTLINE_CARDINAL_ALPHA = 0.45;

const R6_OUTLINE_OFFSETS_4: ReadonlyArray<readonly [number, number]> = [
  [-1, 0], [1, 0], [0, -1], [0, 1],
];

/** 화면 1 CSS px에 대응하는 월드 좌표 보폭을 계산한다. */
export function r6OutlineStepPx(cameraZoom: number, scaleZoom: number): number {
  return Math.min(2.2, Math.max(0.5, 1 / Math.max(0.01, cameraZoom * scaleZoom)));
}

type TintedMesh2D = Phaser.GameObjects.Mesh2D & Phaser.GameObjects.Components.Tint & {
  tint2: number;
  setTint2(value: number): TintedMesh2D;
};

interface CapturedSlotMesh {
  mesh: TintedMesh2D;
  x: number;
  y: number;
  tint: number;
  tint2: number;
  tintMode: number;
  alpha: number;
}

interface SpineMeshBackend {
  type: string;
  renderMesh: (
    renderer: Phaser.Renderer.WebGL.WebGLRenderer,
    mesh: TintedMesh2D,
    baseContext: Phaser.Renderer.WebGL.DrawingContext,
    currentContext: Phaser.Renderer.WebGL.DrawingContext,
    parentMatrix?: Phaser.GameObjects.Components.TransformMatrix,
  ) => Phaser.Renderer.WebGL.DrawingContext;
}

const capturedMeshes: CapturedSlotMesh[] = [];
let capturingOutline = false;

/** 프레임별 Spine renderMesh 실제 제출 횟수를 계측하는 경량 카운터(HMR/이중 번들 간 단일 인스턴스 보장). */
const PERF_COUNTER_KEY = Symbol.for('vocabulary-td.r6PerfCounters');
const globalCounters = globalThis as Record<symbol, { renderMeshCalls: number }>;
export const r6PerfCounters: { renderMeshCalls: number } = (globalCounters[PERF_COUNTER_KEY] ??= { renderMeshCalls: 0 });

export function resetR6PerfCounters(): void {
  r6PerfCounters.renderMeshCalls = 0;
}

const countedBackends = new WeakSet<object>();

function ensureRenderMeshCounter(backend: SpineMeshBackend): void {
  if (countedBackends.has(backend)) return;
  const orig = backend.renderMesh;
  backend.renderMesh = function countedRenderMesh(renderer, mesh, baseCtx, currentCtx, parentMatrix) {
    r6PerfCounters.renderMeshCalls += 1;
    return orig.call(this, renderer, mesh, baseCtx, currentCtx, parentMatrix);
  };
  countedBackends.add(backend);
}

export interface SilhouetteOutlineOptions {
  entityId?: string | undefined;
  getEntityId?: (() => string | undefined) | undefined;
  getHitFlash?: (() => number) | undefined;
  getHitFlashTint?: (() => number) | undefined;
  getBodyTint?: (() => number | null) | undefined;
  isFalling?: (() => boolean) | undefined;
  isLightGround?: (() => boolean) | undefined;
  /** 진격 테두리 빛(밝기·색). 밝기 0이면 겹을 그리지 않는다. */
  getThreatGlow?: (() => ThreatGlow | null) | undefined;
}

/**
 * Spine 개체의 뒤쪽 실루엣을 개체 대비 등급에 맞는 4방위 FILL 모드로 1px 바깥에만 그려
 * 내부 이음매와 원본 색을 건드리지 않고 바닥 대비를 보강하며, 피격 플래시를 베이스 패스에 0-추가패스로 합친다.
 * Phaser 4의 `_renderSteps` 배열을 함께 교체해야 실제 WebGL 렌더 파이프라인에 연결된다.
 */
export function attachR6SilhouetteOutline(
  object: SpineGameObject,
  scene: Phaser.Scene,
  getQuality: () => number,
  options?: SilhouetteOutlineOptions,
): void {
  const initBackend = (object as unknown as { rendererBackend?: SpineMeshBackend }).rendererBackend;
  if (initBackend && initBackend.type === 'phaser') {
    ensureRenderMeshCounter(initBackend);
  }
  const baseRender = object.renderWebGL;
  const renderWithOuterOutline: typeof baseRender = function renderWithOuterOutline(
    this: SpineGameObject,
    renderer,
    src,
    drawingContext,
    parentMatrix,
    renderStep,
    displayList,
    displayListIndex,
  ) {
    const quality = getQuality();
    const backend = (src as unknown as { rendererBackend?: SpineMeshBackend }).rendererBackend;
    if (backend && backend.type === 'phaser' && !capturingOutline) {
      ensureRenderMeshCounter(backend);
    }
    const hitFlash = options?.getHitFlash?.() ?? 0;
    const hitTint = options?.getHitFlashTint?.() ?? 0x404040;
    const bodyTint = options?.getBodyTint?.() ?? null;
    const entityId = options?.getEntityId ? options.getEntityId() : options?.entityId;
    const falling = Boolean(options?.isFalling?.());
    const style = falling
      ? OUTLINE_OFF_SILVER
      : r6OutlineStyle(entityId, quality, Boolean(options?.isLightGround?.()));

    const glow = falling ? null : options?.getThreatGlow?.() ?? null;
    const glowOn = Boolean(glow && glow.alpha > 0.004);
    if (
      capturingOutline
      || src.alpha <= 0.01
      || !backend
      || backend.type !== 'phaser'
      || (!style.enabled && hitFlash <= 0 && bodyTint === null && !glowOn)
    ) {
      baseRender.call(this, renderer, src, drawingContext, parentMatrix, renderStep, displayList, displayListIndex);
      return;
    }

    const origRenderMesh = backend.renderMesh;
    const prevLength = capturedMeshes.length;
    capturingOutline = true;
    backend.renderMesh = (_r, mesh, _baseCtx, currentCtx) => {
      capturedMeshes.push({
        mesh,
        x: mesh.x,
        y: mesh.y,
        tint: mesh.tint,
        tint2: mesh.tint2,
        tintMode: mesh.tintMode,
        alpha: mesh.alpha,
      });
      return currentCtx;
    };
    try {
      baseRender.call(this, renderer, src, drawingContext, parentMatrix, renderStep, displayList, displayListIndex);
    } finally {
      backend.renderMesh = origRenderMesh;
      capturingOutline = false;
    }

    const count = capturedMeshes.length - prevLength;
    if (count <= 0) return;

    const camera = drawingContext.camera ?? scene.cameras.main;
    const step = r6OutlineStepPx(camera.zoom, scene.scale.zoom);
    let currentContext = drawingContext;
    try {
      // 0) 진격 테두리 빛(가장 뒤): 같은 메시를 같은 프레임에 옮겨 그리므로 몸과 어긋날 수 없다.
      if (glowOn && glow) {
        const passes = threatGlowPasses(quality);
        for (let o = 0; o < passes.length; o++) {
          const pass = passes[o]!;
          const dx = pass.dx * step;
          const dy = pass.dy * step;
          const a = glow.alpha * pass.k;
          for (let i = prevLength; i < capturedMeshes.length; i++) {
            const item = capturedMeshes[i]!;
            const { mesh } = item;
            mesh.x = item.x + dx;
            mesh.y = item.y + dy;
            mesh.setTint(glow.color);
            mesh.setTint2(0x000000);
            mesh.setTintMode(TINT_MODE_FILL);
            mesh.alpha = item.alpha * a;
            currentContext = origRenderMesh.call(backend, renderer, mesh, drawingContext, currentContext, parentMatrix);
          }
        }
      }

      // 1) 실루엣 바깥 1px 4방위 패스(뒤쪽) — 저·중대비 개체 위주
      if (style.enabled) {
        for (let o = 0; o < R6_OUTLINE_OFFSETS_4.length; o++) {
          const [ox, oy] = R6_OUTLINE_OFFSETS_4[o]!;
          const dx = ox * step;
          const dy = oy * step;
          for (let i = prevLength; i < capturedMeshes.length; i++) {
            const item = capturedMeshes[i]!;
            const { mesh } = item;
            mesh.x = item.x + dx;
            mesh.y = item.y + dy;
            mesh.setTint(style.color);
            mesh.setTint2(0x000000);
            mesh.setTintMode(TINT_MODE_FILL);
            mesh.alpha = item.alpha * style.alpha;
            currentContext = origRenderMesh.call(backend, renderer, mesh, drawingContext, currentContext, parentMatrix);
          }
        }
      }

      // 2) 원본 색 정상 패스(앞쪽) + 0-추가패스 피격 플래시(ADD)
      for (let i = prevLength; i < capturedMeshes.length; i++) {
        const item = capturedMeshes[i]!;
        const { mesh } = item;
        mesh.x = item.x;
        mesh.y = item.y;
        if (hitFlash > 0) {
          mesh.setTint(hitTint);
          mesh.setTint2(hitTint);
          mesh.setTintMode(TINT_MODE_ADD);
        } else if (bodyTint !== null) {
          mesh.setTint(bodyTint);
          mesh.setTint2(0x000000);
          mesh.setTintMode(TINT_MODE_MULTIPLY);
        } else {
          mesh.setTint(item.tint);
          mesh.setTint2(item.tint2);
          mesh.setTintMode(item.tintMode);
        }
        mesh.alpha = item.alpha;
        currentContext = origRenderMesh.call(backend, renderer, mesh, drawingContext, currentContext, parentMatrix);
      }

      if (currentContext !== drawingContext) {
        renderer.renderNodes.finishBatch();
        currentContext.release();
        drawingContext.beginDraw();
      }
    } finally {
      capturedMeshes.length = prevLength;
    }
  };
  object.renderWebGL = renderWithOuterOutline;
  const steps = (object as unknown as { _renderSteps?: Array<typeof baseRender> })._renderSteps;
  if (Array.isArray(steps)) {
    const idx = steps.indexOf(baseRender);
    if (idx >= 0) steps[idx] = renderWithOuterOutline;
  }
}

/** 3D 프레임 적의 진격 테두리 빛 상태. 층이 매 프레임 채우고, 그리기 단계가 읽는다. */
export interface ImageGlowState {
  alpha: number;
  color: number;
}

type GlowImage = Phaser.GameObjects.Image & {
  _alphaTL: number; _alphaTR: number; _alphaBL: number; _alphaBR: number;
  _renderSteps?: unknown[];
  renderWebGL: unknown;
};

interface RenderNodeHost {
  run: (...args: unknown[]) => void;
}

/**
 * Image(3D 프레임 적)의 그리기 단계 앞에 붉은 테두리 빛 겹을 끼운다.
 * 빛은 몸과 같은 객체·같은 프레임·같은 변환으로, 오프셋만 더해 같은 텍스처 묶음(batch)에 실려 그려진다.
 * 그래서 걸음·피격 찌그러짐·방향 전환·밀림이 몇 프레임이든 빛이 몸을 정확히 따라가고, 추가 게임 객체·필터 버퍼가 없다.
 */
export function attachImageThreatGlow(
  image: Phaser.GameObjects.Image,
  scene: Phaser.Scene,
  getQuality: () => number,
  state: ImageGlowState,
): void {
  const img = image as GlowImage;
  type AnyRender = (
    this: unknown,
    renderer: unknown,
    src: GlowImage,
    drawingContext: unknown,
    parentMatrix: unknown,
    renderStep: unknown,
    displayList: unknown,
    displayListIndex: unknown,
  ) => void;
  const baseRender = img.renderWebGL as unknown as AnyRender;
  const renderWithGlow: AnyRender = function renderWithGlow(
    this: unknown,
    renderer,
    s,
    drawingContext,
    parentMatrix,
    renderStep,
    displayList,
    displayListIndex,
  ) {
    if (state.alpha > 0.004 && s.alpha > 0.01 && s.visible) {
      const nodes = s as unknown as {
        customRenderNodes: Record<string, RenderNodeHost | undefined>;
        defaultRenderNodes: Record<string, RenderNodeHost>;
      };
      const submitter = nodes.customRenderNodes.Submitter ?? nodes.defaultRenderNodes.Submitter;
      const texturer = nodes.customRenderNodes.Texturer ?? nodes.defaultRenderNodes.Texturer;
      const transformer = nodes.customRenderNodes.Transformer ?? nodes.defaultRenderNodes.Transformer;
      if (submitter && texturer && transformer) {
        const camera = (drawingContext as { camera?: Phaser.Cameras.Scene2D.Camera }).camera ?? scene.cameras.main;
        const step = r6OutlineStepPx(camera.zoom, scene.scale.zoom);
        const passes = threatGlowPasses(getQuality());
        const x = s.x, y = s.y;
        const tl = s.tintTopLeft, tr = s.tintTopRight, bl = s.tintBottomLeft, br = s.tintBottomRight, mode = s.tintMode;
        const aTL = s._alphaTL, aTR = s._alphaTR, aBL = s._alphaBL, aBR = s._alphaBR;
        try {
          s.tintTopLeft = s.tintTopRight = s.tintBottomLeft = s.tintBottomRight = state.color;
          s.tintMode = TINT_MODE_FILL;
          for (let i = 0; i < passes.length; i++) {
            const pass = passes[i]!;
            const k = state.alpha * pass.k;
            s.x = x + pass.dx * step;
            s.y = y + pass.dy * step;
            s._alphaTL = aTL * k; s._alphaTR = aTR * k; s._alphaBL = aBL * k; s._alphaBR = aBR * k;
            submitter.run(drawingContext, s, parentMatrix, 0, texturer, transformer);
          }
        } finally {
          s.x = x; s.y = y;
          s.tintTopLeft = tl; s.tintTopRight = tr; s.tintBottomLeft = bl; s.tintBottomRight = br;
          s.tintMode = mode;
          s._alphaTL = aTL; s._alphaTR = aTR; s._alphaBL = aBL; s._alphaBR = aBR;
        }
      }
    }
    baseRender.call(this, renderer, s, drawingContext, parentMatrix, renderStep, displayList, displayListIndex);
  };
  img.renderWebGL = renderWithGlow;
  const steps = img._renderSteps as unknown[] | undefined;
  if (Array.isArray(steps)) {
    const idx = steps.indexOf(baseRender);
    if (idx >= 0) steps[idx] = renderWithGlow;
  }
}
