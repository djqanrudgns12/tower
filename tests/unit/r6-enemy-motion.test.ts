import { describe, expect, it } from 'vitest';
import {
  r6BiomeAmbientTint,
  r6CornerBankRad,
  r6EnemyBodyTint,
  r6EnemyStridePx,
  r6HitFlashSpec,
  r6MaxFallingSkeletons,
  r6OutlineStyle,
  r6TurnStep,
  r6WalkTimeScale,
} from '../../src/game/r6/enemyDisplay';

describe('R6 몬스터 아웃라인·속도·회전·낙하 정책', () => {
  it('개체 대비 등급과 품질에 맞춰 4방위 아웃라인과 카본/오프를 고른다', () => {
    // 고대비 일반 개체는 이중선 제거를 위해 오프, 고대비 보스는 카본 아웃라인
    expect(r6OutlineStyle('stone-special-t1', 0)).toEqual({ enabled: false, color: 0x12161b, alpha: 0 });
    expect(r6OutlineStyle('human-boss-t1', 0)).toEqual({ enabled: true, color: 0x12161b, alpha: 0.32 });

    // 중대비(path ≥ 1.5) 일반은 오프, 중대비 보스는 은회 유지
    expect(r6OutlineStyle('elf-infantry-t1', 0).enabled).toBe(false);
    expect(r6OutlineStyle('elf-infantry-t1', 1).enabled).toBe(false);
    expect(r6OutlineStyle('insect-boss-t1', 1)).toEqual({ enabled: true, color: 0xb8c0c8, alpha: 0.36 });

    // 저대비 개체는 품질 0~1 은회 적용, 품질 2+ 해제
    expect(r6OutlineStyle('machine-infantry-t1', 0)).toEqual({ enabled: true, color: 0xb8c0c8, alpha: 0.42 });
    expect(r6OutlineStyle('machine-infantry-t1', 1)).toEqual({ enabled: true, color: 0xb8c0c8, alpha: 0.42 });
    expect(r6OutlineStyle('machine-infantry-t1', 2).enabled).toBe(false);
  });

  it('화면 실이동 속도와 보폭에 맞춰 걷기 배속을 동기화하고 상하한을 지킨다', () => {
    const stride = r6EnemyStridePx('elf-infantry-t1');
    expect(stride).toBeGreaterThan(24);
    expect(r6WalkTimeScale(stride * 0.8, stride, 0.8)).toBeCloseTo(1.0, 4);
    // 세로 축소 구간(속도 절반)에서도 배속이 따라 내려가고 0.45 하한을 지킨다
    expect(r6WalkTimeScale(stride * 0.5, stride, 1.0)).toBeCloseTo(0.5, 4);
    expect(r6WalkTimeScale(1, stride, 1.0)).toBe(0.45);
    expect(r6WalkTimeScale(1000, stride, 1.0)).toBe(2.2);
  });

  it('2px 방향 히스테리시스로 미세 떨림을 막고 100ms 스쿼시 턴을 수행한다', () => {
    // ±1.9px 이내 변동에서는 방향을 유지
    expect(r6TurnStep(-1.5, 1, 1, -1, 1000, false)).toEqual({
      facing: 1, displayFacing: 1, turnStartMs: -1, scaleXFactor: 1,
    });

    // -4px 전환 시작 → 25ms(수축 중) → 75ms(반전 확장 중) → 110ms(완료)
    const t0 = r6TurnStep(-4, 1, 1, -1, 1000, false);
    expect(t0).toEqual({ facing: -1, displayFacing: 1, turnStartMs: 1000, scaleXFactor: 1 });
    const t25 = r6TurnStep(-4, t0.facing, t0.displayFacing, t0.turnStartMs, 1025, false);
    expect(t25.scaleXFactor).toBeCloseTo(0.625, 4);
    const t75 = r6TurnStep(-4, t25.facing, t25.displayFacing, t25.turnStartMs, 1075, false);
    expect(t75.displayFacing).toBe(-1);
    expect(t75.scaleXFactor).toBeCloseTo(-0.625, 4);
    const t110 = r6TurnStep(-4, t75.facing, t75.displayFacing, t75.turnStartMs, 1110, false);
    expect(t110).toEqual({ facing: -1, displayFacing: -1, turnStartMs: -1, scaleXFactor: -1 });

    // reducedMotion에서는 즉시 전환
    expect(r6TurnStep(-4, 1, 1, -1, 1000, true)).toEqual({
      facing: -1, displayFacing: -1, turnStartMs: -1, scaleXFactor: -1,
    });
  });

  it('품질 단계별 동시 낙하 스켈레톤 상한을 8/6/4로 제한한다', () => {
    expect(r6MaxFallingSkeletons(0)).toBe(8);
    expect(r6MaxFallingSkeletons(1)).toBe(6);
    expect(r6MaxFallingSkeletons(2)).toBe(4);
    expect(r6MaxFallingSkeletons(3)).toBe(4);
  });

  it('V3 밝은 지형 아웃라인은 어두운 일반 개체를 끄고 보스·밝은 개체만 4방위 카본으로 켠다', () => {
    expect(r6OutlineStyle('machine-infantry-t2', 0, true)).toEqual({ enabled: false, color: 0x12161b, alpha: 0 });
    expect(r6OutlineStyle('stone-armored-t2', 0, true)).toEqual({ enabled: false, color: 0x12161b, alpha: 0 });
    expect(r6OutlineStyle('insect-runner-t2', 0, true)).toEqual({ enabled: false, color: 0x12161b, alpha: 0 });
    expect(r6OutlineStyle('machine-boss-t4', 0, true)).toEqual({ enabled: true, color: 0x12161b, alpha: 0.36 });
    expect(r6OutlineStyle('elf-infantry-t2', 0, true)).toEqual({ enabled: true, color: 0x12161b, alpha: 0.28 });
    expect(r6OutlineStyle('elf-infantry-t2', 2, true).enabled).toBe(false);
  });

  it('상태이상 우선순위·바이옴 환경광·타워별 피격 플래시·코너 뱅킹 클램프를 적용한다', () => {
    const clean = { slows: [], burns: [], shreds: [], vulns: [], stunUntilTick: 0 };
    expect(r6BiomeAmbientTint('meadow', true)).toBe(0xf8f9f0);
    expect(r6BiomeAmbientTint('meadow', false)).toBe(0xffffff);
    expect(r6EnemyBodyTint(clean, 'meadow', false, false, 10)).toBeNull();
    expect(r6EnemyBodyTint(clean, 'snow', true, false, 10)).toBe(0xf4f8fc);

    // 빙결 > 화상 > 취약/방어파괴/기절 > 바이옴 순서
    const burning = { ...clean, burns: [{ source: 1, total: 10, expiresTick: 20 }] };
    expect(r6EnemyBodyTint(burning, 'meadow', true, false, 10)).toBe(0xffc594);
    const chilledAndBurning = { ...burning, slows: [{ source: 2, bp: 3000, untilTick: 15 }] };
    expect(r6EnemyBodyTint(chilledAndBurning, 'meadow', true, false, 10)).toBe(0x9bd7ff);
    const shredded = { ...clean, shreds: [{ source: 3, physicalBP: 1000, magicBP: 0, untilTick: 12 }] };
    expect(r6EnemyBodyTint(shredded, 'meadow', true, false, 10)).toBe(0xf4d6a8);

    // 무기별 피격 스펙 차등
    expect(r6HitFlashSpec('cannon').knockPx).toBeGreaterThan(r6HitFlashSpec('frost').knockPx);
    expect(r6HitFlashSpec('cannon').tint).not.toBe(r6HitFlashSpec('frost').tint);
    expect(r6HitFlashSpec('unknown')).toEqual({ tint: 0x404040, knockPx: 2.0 });

    // 직진 0, 급회전 ±0.08 rad 이내 클램프
    expect(r6CornerBankRad(1, 0, 1, 0)).toBe(0);
    expect(Math.abs(r6CornerBankRad(1, 0, 0, 1))).toBeLessThanOrEqual(0.08);
    expect(Math.abs(r6CornerBankRad(1, 0, -1, 0.01))).toBe(0.08);
  });
});
