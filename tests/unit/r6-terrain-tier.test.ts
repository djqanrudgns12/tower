import { describe, expect, it, vi } from 'vitest';
import { PAD_TIER_DENSITY, pickPadTier, pickTerrainTier, TERRAIN_TIER_DENSITY } from '../../src/game/r6/BattleAssets';
import { battlefieldDensity } from '../../src/game/quality';

describe('지형 원본 단계 선택(확대 블러 방지)', () => {
  it('수요를 모르면 고밀도 여부로 1x/2x를 고른다', () => {
    expect(pickTerrainTier(0, false, true)).toBe(1);
    expect(pickTerrainTier(0, true, true)).toBe(2);
  });

  it('화면 밀도를 덮는 가장 작은 단계를 고르고, 3x가 없으면 2x에 머문다', () => {
    expect(pickTerrainTier(1.6, true, true)).toBe(1);
    expect(pickTerrainTier(2.5, false, true)).toBe(2);
    expect(pickTerrainTier(3.0, true, true)).toBe(3);
    expect(pickTerrainTier(3.0, true, false)).toBe(2);
    // 3% 이하 확대는 같은 단계로 본다.
    expect(pickTerrainTier(TERRAIN_TIER_DENSITY[2] * 1.02, true, true)).toBe(2);
  });
});

describe('캔버스 해상도 하한', () => {
  it('최저 화질에서도 CSS 1px = 물리 1px 아래로 내리지 않는다', () => {
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    expect(battlefieldDensity(3)).toBe(1);
    expect(battlefieldDensity(0)).toBe(1);
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    expect(battlefieldDensity(3)).toBe(1.5);
    expect(battlefieldDensity(1)).toBe(2);
    vi.unstubAllGlobals();
  });
});

describe('설치대 시트 단계(지형과 따로, 화면 밀도로)', () => {
  it('DPR1 노트북(1.6 px/world)에서는 지형이 1x여도 설치대는 2x로 확대 흐림이 없다', () => {
    expect(pickTerrainTier(1.6, false, true)).toBe(1);
    expect(pickPadTier(1.6, false, true)).toBe(2);
  });

  it('밀도 경계·3x 유무·수요 모름', () => {
    expect(pickPadTier(0, false, true)).toBe(1);
    expect(pickPadTier(0, true, true)).toBe(2);
    expect(pickPadTier(PAD_TIER_DENSITY[1] * 1.02, false, true)).toBe(1);
    expect(pickPadTier(2.3, true, true)).toBe(3);
    expect(pickPadTier(2.3, true, false)).toBe(2);
    expect(pickPadTier(3.2, true, true)).toBe(3);
  });
});
