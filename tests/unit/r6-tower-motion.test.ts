import { describe, expect, it } from 'vitest';
import {
  bearingAngleOf,
  directionFromAngle,
  stepTowerAngle,
  TOWER_TURN_PROFILES,
  towerAttackMotion,
  towerDeployMotion,
  wrapAngle,
} from '../../src/game/r6/TowerPlayback';
import { towerAmbientTint } from '../../src/game/r6/vfxTiming';

const PROJ = { zeroBearingDeg: 35, squashY: 0.52 };

describe('R6 V8 타워 연속 스프링 모션과 Type A/Deploy 반동', () => {
  it('stepTowerAngle은 delta에 독립적이며 60Hz 1스텝과 120Hz 2스텝 수렴이 일치한다', () => {
    const profile = TOWER_TURN_PROFILES.rail;
    const single = stepTowerAngle(0, 1.1, 0, 1 / 60, profile.maxSpeed, profile.zeta);

    const half1 = stepTowerAngle(0, 1.1, 0, 1 / 120, profile.maxSpeed, profile.zeta);
    const half2 = stepTowerAngle(half1.angle, 1.1, half1.velocity, 1 / 120, profile.maxSpeed, profile.zeta);

    expect(Math.abs(single.angle - half2.angle)).toBeLessThan(0.002);
    expect(Math.abs(single.velocity - half2.velocity)).toBeLessThan(0.05);
  });

  it('stepTowerAngle은 최단 호(-π, π]로 회전하고 목표 도달 시 안착한다', () => {
    const start = Math.PI - 0.12;
    const target = -Math.PI + 0.12; // 실제로는 시계/반시계 0.24 rad 차이
    let state = { angle: start, velocity: 0 };
    for (let i = 0; i < 30; i++) {
      state = stepTowerAngle(state.angle, target, state.velocity, 1 / 60, 10.5, 0.86);
    }
    expect(Math.abs(wrapAngle(target - state.angle))).toBeLessThan(0.01);
  });

  it('directionFromAngle은 16방향 경계에서 ±3도 히스테리시스 데드존으로 떨림을 막는다', () => {
    const boundary = bearingAngleOf(Math.sin(((35 - 11.25) * Math.PI) / 180), -Math.cos(((35 - 11.25) * Math.PI) / 180) * PROJ.squashY, PROJ);
    // 경계 +1.5°에서는 기존 0번 방향 유지
    const slightPast = boundary - (1.5 * Math.PI) / 180;
    expect(directionFromAngle(slightPast, 0, PROJ)).toBe(0);
    // 경계 +4.5°를 넘어서면 1번 방향으로 전환
    const clearlyPast = boundary - (4.5 * Math.PI) / 180;
    expect(directionFromAngle(clearlyPast, 0, PROJ)).toBe(1);
  });

  it('Type A 절차적 공격 모션은 0ms 피크에서 시작해 감쇠하고 reducedMotion에서 0을 반환한다', () => {
    const procAttack = { mode: 'procedural' as const, fps: 20, recoilPx: 10, recoverMs: 220, pitchKick: 0.04 };
    const peak = towerAttackMotion('rail', 0, 1, procAttack, false, 0);
    const mid = towerAttackMotion('rail', 110, 1, procAttack, false, 0);
    const done = towerAttackMotion('rail', 220, 1, procAttack, false, 0);
    const reduced = towerAttackMotion('rail', 0, 1, procAttack, true, 0);

    expect(peak.recoilOffsetPx).toBeCloseTo(10, 4);
    expect(peak.muzzleReflectAlpha).toBeGreaterThan(0.4);
    expect(peak.bodyScaleY).toBeLessThan(1);
    expect(mid.recoilOffsetPx).toBeGreaterThan(0);
    expect(mid.recoilOffsetPx).toBeLessThan(peak.recoilOffsetPx);
    expect(done.recoilOffsetPx).toBe(0);
    expect(reduced).toEqual({
      recoilOffsetPx: 0, headScaleX: 1, headScaleY: 1, bodyScaleX: 1, bodyScaleY: 1, muzzleReflectAlpha: 0,
    });
  });

  it('towerDeployMotion은 스쿼시·하강 안착 뒤 180ms에 1.0으로 복원한다', () => {
    const start = towerDeployMotion(0, false);
    const impact = towerDeployMotion(40, false);
    const rebound = towerDeployMotion(130, false);
    const settled = towerDeployMotion(180, false);

    expect(start.headDropPx).toBeCloseTo(18, 2);
    expect(impact.bodyScaleX).toBeGreaterThan(1);
    expect(impact.bodyScaleY).toBeLessThan(1);
    expect(rebound.bodyScaleY).toBeGreaterThan(1);
    expect(settled).toEqual({ bodyScaleX: 1, bodyScaleY: 1, headDropPx: 0 });
  });

  it('towerAmbientTint는 V6/V7 공통 5대 바이옴·야간 색조를 반환한다', () => {
    expect(towerAmbientTint('meadow', true)).toBe(0xfffcf5);
    expect(towerAmbientTint('river', true)).toBe(0xf4fbfc);
    expect(towerAmbientTint('ochre', true)).toBe(0xfff6eb);
    expect(towerAmbientTint('snow', true)).toBe(0xf2f7ff);
    expect(towerAmbientTint('snow', false)).toBe(0xe6eef8);
  });
});
