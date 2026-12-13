import type { R6TowerId } from '../../contracts/balanceV2';
import type { R6Manifest, TowerFormArt } from './manifest';

const TAU = Math.PI * 2;
const HYSTERESIS_BANDS = 0.5 + 3 / 22.5;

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
