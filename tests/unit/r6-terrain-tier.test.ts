import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import {
  gateFile,
  gateLayerMeta,
  PAD_TIER_DENSITY,
  pickPadTier,
  pickTerrainTier,
  R6_MAP_META_KEY,
  R6BattleAssets,
  TERRAIN_TIER_DENSITY,
  type MapV2Meta,
} from '../../src/game/r6/BattleAssets';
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

describe('성문 1x/2x/3x 및 주·야간 파일·메타 선택과 무피크 스왑', () => {
  const sampleLayer = (file: string, w: number) => ({ file, worldX: 673, worldY: 365, displayW: w, displayH: 121 });
  const sampleMeta: MapV2Meta = {
    version: 4,
    overview: { x: 135, y: 43, width: 730, height: 454 },
    gatePlaneY: 462.33,
    portalInteriorCells: [15.7, 7.5],
    gateBack: sampleLayer('gate-back.webp', 243),
    gateFront: sampleLayer('gate-front.webp', 61),
    gates: {
      day: {
        '1x': { back: sampleLayer('gate-back-1x.webp', 260), front: sampleLayer('gate-front-1x.webp', 65) },
        '2x': { back: sampleLayer('gate-back-2x.webp', 183), front: sampleLayer('gate-front-2x.webp', 91) },
        '3x': { back: sampleLayer('gate-back.webp', 243), front: sampleLayer('gate-front.webp', 61) },
      },
      dark: {
        '1x': { back: sampleLayer('gate-back-dark-1x.webp', 260), front: sampleLayer('gate-front-dark-1x.webp', 65) },
        '2x': { back: sampleLayer('gate-back-dark-2x.webp', 183), front: sampleLayer('gate-front-dark-2x.webp', 91) },
        '3x': { back: sampleLayer('gate-back-dark.webp', 243), front: sampleLayer('gate-front-dark.webp', 61) },
      },
    },
    terrains: { 'meadow-day': { '3x': {} }, 'meadow-dark': { '3x': {} } },
    aura: { file: 'wave-aura.webp', size: [128, 128] },
  };

  it('gateFile과 gateLayerMeta가 테마·단계별 정확한 파일과 배치 좌표를 돌려준다', () => {
    expect(gateFile('back', true, 1)).toBe('map/gate-back-1x.webp');
    expect(gateFile('front', true, 2)).toBe('map/gate-front-2x.webp');
    expect(gateFile('back', true, 3)).toBe('map/gate-back.webp');
    expect(gateFile('back', false, 1)).toBe('map/gate-back-dark-1x.webp');
    expect(gateFile('front', false, 3)).toBe('map/gate-front-dark.webp');

    expect(gateLayerMeta(sampleMeta, true, 1).back.file).toBe('gate-back-1x.webp');
    expect(gateLayerMeta(sampleMeta, false, 2).front.file).toBe('gate-front-dark-2x.webp');
    expect(gateLayerMeta(sampleMeta, false, 3).back.file).toBe('gate-back-dark.webp');
  });

  it('mapMeta.gates가 있으면 밀도·야간 전환 시 이전 성문 텍스처를 먼저 해제하고 새 단계로 교체한다', async () => {
    const ops: string[] = [];
    const textures = new Set<string>(['r6.ground', 'r6.map.pad', 'r6.gate.back', 'r6.gate.front']);
    const scene = {
      sys: { isActive: () => true },
      cache: { json: { get: (k: string) => (k === R6_MAP_META_KEY ? sampleMeta : undefined) } },
      load: {
        on: vi.fn(), once: vi.fn(), off: vi.fn(),
        isLoading: () => true, start: vi.fn(), json: vi.fn(), spritesheet: vi.fn(), image: vi.fn(),
      },
      textures: {
        exists: (key: string) => textures.has(key),
        remove: (key: string) => { ops.push(`remove:${key}`); textures.delete(key); },
        addImage: (key: string) => { ops.push(`addImage:${key}`); textures.add(key); },
        addSpriteSheet: (key: string) => { ops.push(`addSpriteSheet:${key}`); textures.add(key); },
      },
    } as unknown as Phaser.Scene;

    class FakeImage {
      decoding = 'sync';
      src = '';
      complete = true;
      naturalWidth = 10;
      decode() { return Promise.resolve(); }
    }
    vi.stubGlobal('Image', FakeImage);
    try {
      const assets = new R6BattleAssets(scene, () => true);
      assets.preload('garden_u', ['rail'], 3, true);
      expect(assets.loadedGateTier).toBe(2);
      assets.setTerrainDemand(3.4);
      expect(assets.terrainDensityChanged()).toBe(true);

      const swapped = await new Promise<unknown[]>(resolve => {
        assets.swapMapTheme(3, false, (...args) => resolve(args));
      });
      expect(swapped).toEqual(['r6.ground.alt', 'r6.map.pad.alt', 'r6.gate.back.alt', 'r6.gate.front.alt', 3]);
      expect(assets.loadedGateTier).toBe(3);
      expect(ops.indexOf('remove:r6.gate.back')).toBeLessThan(ops.indexOf('addImage:r6.gate.back.alt'));
      expect(ops.indexOf('remove:r6.gate.front')).toBeLessThan(ops.indexOf('addImage:r6.gate.front.alt'));
      expect(textures.has('r6.gate.back')).toBe(false);
      expect(textures.has('r6.gate.back.alt')).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
