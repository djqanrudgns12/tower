import { describe, expect, it } from 'vitest';
import { IndexPool, VFX_POOL_SIZE } from '../../src/game/r6/CombatVfx';
import { vfxGraphicsBudget, vfxParticleCap } from '../../src/game/r6/vfxTiming';

describe('R6 V8 O(1) VFX 풀과 품질 상한', () => {
  it('IndexPool은 160개 포화 후 스왑-팝 회수와 재할당을 힙 손실 없이 처리한다', () => {
    const pool = new IndexPool(VFX_POOL_SIZE);
    expect(VFX_POOL_SIZE).toBe(160);
    const allocated: number[] = [];
    for (let i = 0; i < VFX_POOL_SIZE; i++) {
      const idx = pool.allocate();
      expect(idx).toBeGreaterThanOrEqual(0);
      allocated.push(idx);
    }
    expect(new Set(allocated).size).toBe(VFX_POOL_SIZE);
    expect(pool.activeCount).toBe(VFX_POOL_SIZE);
    // 포화 시 추가 할당은 거부된다
    expect(pool.allocate()).toBe(-1);

    // 중간·앞·뒤 위치 스왑-팝 회수
    const freedA = pool.releaseAt(0);
    const freedB = pool.releaseAt(50);
    expect(pool.activeCount).toBe(VFX_POOL_SIZE - 2);
    expect(pool.freeTop).toBe(2);

    const reused1 = pool.allocate();
    const reused2 = pool.allocate();
    expect(new Set([reused1, reused2])).toEqual(new Set([freedA, freedB]));
    expect(pool.activeCount).toBe(VFX_POOL_SIZE);
  });

  it('품질·모션 설정별 파티클 및 Graphics 예산 캡이 적용된다', () => {
    const pool = new IndexPool(VFX_POOL_SIZE);
    const capQ2 = vfxParticleCap(2, false);
    expect(capQ2).toBe(48);
    for (let i = 0; i < capQ2; i++) expect(pool.allocate(capQ2)).toBeGreaterThanOrEqual(0);
    expect(pool.allocate(capQ2)).toBe(-1);
    expect(vfxGraphicsBudget(0)).toBe(280);
    expect(vfxGraphicsBudget(1)).toBe(140);
    expect(vfxGraphicsBudget(2)).toBe(70);
  });
});
