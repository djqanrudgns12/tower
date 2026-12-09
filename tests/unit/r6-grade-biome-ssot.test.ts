import 'fake-indexeddb/auto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type Phaser from 'phaser';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { localBalanceSession } from '../../src/application/balanceSession';
import { loadGradeContent } from '../../src/content';
import { biomeForGrade, mapThemeLabel, resolveRunGrade } from '../../src/game/r6/mapPhase';
import { R6BattleAssets } from '../../src/game/r6/BattleAssets';
import { r6BiomeAmbientKind } from '../../src/game/r6/vfxTiming';
import { biomeFromMapId } from '../../src/ui/audio/scales';
import { R6_MAP_DIAGRAM, R6_MAP_PREVIEW, r6BiomePreview, showMapDiagram } from '../../src/ui/screens/r6Map';

const PROJECT = path.resolve(__dirname, '../..');

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) collectTsFiles(p, out);
    else if (/\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

function createMockSwapScene(opts?: { useHigh?: () => boolean; active?: () => boolean }) {
  const loaded: Array<{ key: string; path: string }> = [];
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const on = (event: string, fn: (...args: unknown[]) => void) => {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(fn);
  };
  const once = (event: string, fn: (...args: unknown[]) => void) => {
    const wrapped = (...args: unknown[]) => {
      off(event, wrapped);
      fn(...args);
    };
    on(event, wrapped);
  };
  const off = (event: string, fn: (...args: unknown[]) => void) => {
    listeners.get(event)?.delete(fn);
  };
  const emit = (event: string, ...args: unknown[]) => {
    for (const fn of [...(listeners.get(event) ?? [])]) fn(...args);
  };

  const textures = new Set<string>(['r6.ground', 'r6.map.pad']);
  const scene = {
    sys: { isActive: opts?.active ?? (() => true) },
    load: {
      on,
      once,
      off,
      isLoading: () => true,
      start: vi.fn(),
      json: vi.fn(),
      spritesheet: vi.fn((key: string, imgPath: string) => {
        textures.add(key);
        loaded.push({ key, path: imgPath });
      }),
      image: (key: string, imgPath: string) => {
        textures.add(key);
        loaded.push({ key, path: imgPath });
      },
    },
    textures: {
      exists: (key: string) => textures.has(key),
      remove: (key: string) => { textures.delete(key); },
    },
  } as unknown as Phaser.Scene;

  const assets = new R6BattleAssets(scene, opts?.useHigh ?? (() => false));
  return { assets, loaded, textures, emit };
}

describe('R6 학년-바이옴 단일 진실 공급원(SSOT)', () => {
  it('3~6학년 정규 R6 세션은 공용 지형(garden_u)을 유지하면서도 HUD·전장·입자·BGM 기준 학년을 정확히 보존한다', async () => {
    const expected = [
      { grade: 3 as const, biome: 'meadow', short: '3학년 · 초원', name: '햇살 초원 고원' },
      { grade: 4 as const, biome: 'river', short: '4학년 · 수로', name: '청류 협곡 수로' },
      { grade: 5 as const, biome: 'ochre', short: '5학년 · 황토', name: '황토 단층 분지' },
      { grade: 6 as const, biome: 'snow', short: '6학년 · 설원', name: '설원 수정 성채' },
    ];

    for (const row of expected) {
      await loadGradeContent(row.grade);
      const session = localBalanceSession('2.0.0', row.grade, 'Normal', {
        runId: `ssot-g${row.grade}`,
        playerId: 'ssot-player',
        nickname: '별빛탐험가',
        seed: 20261130 + row.grade,
        rankingEligibility: 'personal',
        createdAt: '2026-11-30T00:00:00.000Z',
      });

      expect(session.ctx.map.id).toBe('garden_u');
      expect(session.ctx.map.grade).toBe(3);
      expect(session.state.config.grade).toBe(row.grade);

      const resolved = resolveRunGrade(session);
      expect(resolved).toBe(row.grade);
      expect(biomeForGrade(resolved)).toBe(row.biome);
      expect(mapThemeLabel(1, resolved).biomeShort).toBe(row.short);
      expect(mapThemeLabel(1, resolved).biomeName).toBe(row.name);
      expect(biomeFromMapId(session.ctx.map.id, resolved)).toBe(row.biome);
      expect(r6BiomeAmbientKind(session.ctx.map.id, resolved)).toBe(row.biome);
    }
  });

  it('resolveRunGrade는 state.config.grade → ctx.questionGrade → ctx.map.grade 순으로 폴백하고 비정상 값을 방어한다', () => {
    expect(resolveRunGrade({
      ctx: { map: { grade: 5 }, questionGrade: 3 },
      state: { config: { grade: 5 } },
    })).toBe(5);

    expect(resolveRunGrade({
      ctx: { map: { grade: 3 }, questionGrade: 4 },
    })).toBe(4);

    expect(resolveRunGrade({
      ctx: { map: { grade: 6 } },
    })).toBe(6);

    // 손상된/범위 밖 학년 값 방어
    expect(resolveRunGrade({
      ctx: { map: { grade: 3 }, questionGrade: 5 },
      state: { config: { grade: 0 } },
    })).toBe(5);
    expect(resolveRunGrade({
      ctx: { map: { grade: 99 }, questionGrade: Number.NaN },
      state: { config: { grade: 7 } },
    })).toBe(3);
  });

  it('4대 바이옴 × 주/야간 × 1x/2x 지형 WebP 자산 16종이 디스크에 모두 존재한다', () => {
    for (const biome of ['meadow', 'river', 'ochre', 'snow'] as const) {
      for (const tone of ['day', 'dark'] as const) {
        for (const scale of ['1x', '2x'] as const) {
          const diskPath = path.join(PROJECT, `public/assets/r6/map/${biome}-${tone}-${scale}.webp`);
          expect(existsSync(diskPath), diskPath).toBe(true);
        }
      }
    }
  });

  it('R6BattleAssets는 전달받은 학년의 지형 이미지를 프리로드·스왑하고 loaderror 시 교착 없이 재시도할 수 있다', () => {
    const { assets, loaded, emit } = createMockSwapScene();
    assets.preload('garden_u', ['rail'], 5, true);
    expect(loaded).toContainEqual({ key: 'r6.ground', path: 'assets/r6/map/ochre-day-1x.webp' });

    const onSwapped = vi.fn();
    assets.swapMapTheme(5, false, onSwapped);
    expect(loaded.filter(x => x.path === 'assets/r6/map/ochre-dark-1x.webp')).toHaveLength(1);
    emit('loaderror', { key: 'r6.ground.alt' });
    expect(onSwapped).not.toHaveBeenCalled();

    assets.swapMapTheme(5, false, onSwapped);
    expect(loaded.filter(x => x.path === 'assets/r6/map/ochre-dark-1x.webp')).toHaveLength(2);
    emit('filecomplete-image-r6.ground.alt');
    emit('filecomplete-spritesheet-r6.map.pad.alt');
    expect(onSwapped).toHaveBeenCalledTimes(1);
  });

  it('R6BattleAssets.swapMapTheme은 왕복 토글·연속 1x→2x 전환·비활성 씬에서 지연 완료를 무시하고 텍스처를 안전하게 보존한다', () => {
    // Case A: Day → Dark → Day 왕복 토글 시 지연된 Dark 완료가 현재 Day를 덮어쓰지 않아야 한다.
    const caseA = createMockSwapScene();
    caseA.assets.preload('garden_u', ['rail'], 5, true);
    const onSwappedA = vi.fn();
    caseA.assets.swapMapTheme(5, false, onSwappedA);
    caseA.assets.swapMapTheme(5, true, onSwappedA);
    caseA.emit('filecomplete-image-r6.ground.alt');
    caseA.emit('filecomplete-spritesheet-r6.map.pad.alt');
    expect(onSwappedA).not.toHaveBeenCalled();
    expect(caseA.textures.has('r6.ground')).toBe(true);

    // Case B: Dark 1x 로딩 중 Dark 2x 연속 스왑 시 2x 완료만 1회 호출되고 새 텍스처가 삭제되지 않아야 한다.
    let high = false;
    const caseB = createMockSwapScene({ useHigh: () => high });
    caseB.assets.preload('garden_u', ['rail'], 5, true);
    const onSwappedB = vi.fn();
    caseB.assets.swapMapTheme(5, false, onSwappedB);
    high = true;
    caseB.assets.swapMapTheme(5, false, onSwappedB);
    caseB.emit('filecomplete-image-r6.ground.alt');
    caseB.emit('filecomplete-spritesheet-r6.map.pad.alt');
    expect(onSwappedB).toHaveBeenCalledTimes(1);
    expect(caseB.textures.has('r6.ground.alt')).toBe(true);
    expect(caseB.textures.has('r6.ground')).toBe(false);

    // Case C: 씬이 비활성화된 뒤 도착한 완료 콜백은 실행하지 않는다.
    let active = true;
    const caseC = createMockSwapScene({ active: () => active });
    caseC.assets.preload('garden_u', ['rail'], 5, true);
    const onSwappedC = vi.fn();
    caseC.assets.swapMapTheme(5, false, onSwappedC);
    active = false;
    caseC.emit('filecomplete-image-r6.ground.alt');
    caseC.emit('filecomplete-spritesheet-r6.map.pad.alt');
    expect(onSwappedC).not.toHaveBeenCalled();
  });

  it('WP-G0: terrainDensityChanged 감지와 오프-스레드 스왑 시 이전 텍스처 선해제(무피크 VRAM) 순서를 보장한다', async () => {
    let high = true;
    const ops: string[] = [];
    const textures = new Set<string>(['r6.ground', 'r6.map.pad']);
    const scene = {
      sys: { isActive: () => true },
      load: {
        on: vi.fn(),
        once: vi.fn(),
        off: vi.fn(),
        isLoading: () => true,
        start: vi.fn(),
        json: vi.fn(),
        spritesheet: vi.fn(),
        image: vi.fn(),
      },
      textures: {
        exists: (key: string) => textures.has(key),
        remove: (key: string) => {
          ops.push(`remove:${key}`);
          textures.delete(key);
        },
        addImage: (key: string) => {
          ops.push(`addImage:${key}`);
          textures.add(key);
        },
        addSpriteSheet: (key: string) => {
          ops.push(`addSpriteSheet:${key}`);
          textures.add(key);
        },
      },
    } as unknown as Phaser.Scene;

    const origImage = globalThis.Image;
    class FakeImage {
      decoding = 'sync';
      src = '';
      complete = true;
      naturalWidth = 10;
      decode() { return Promise.resolve(); }
    }
    vi.stubGlobal('Image', FakeImage);
    try {
      const assets = new R6BattleAssets(scene, () => high);
      assets.preload('garden_u', ['rail'], 3, true);
      expect(assets.terrainDensityChanged()).toBe(false);

      high = false;
      expect(assets.terrainDensityChanged()).toBe(true);

      const onSwapped = vi.fn();
      assets.swapMapTheme(3, true, onSwapped);
      await new Promise(resolve => setTimeout(resolve, 10));

      expect(onSwapped).toHaveBeenCalledTimes(1);
      expect(assets.terrainDensityChanged()).toBe(false);
      expect(ops.indexOf('remove:r6.ground')).toBeGreaterThanOrEqual(0);
      expect(ops.indexOf('remove:r6.ground')).toBeLessThan(ops.indexOf('addImage:r6.ground.alt'));
      expect(ops.indexOf('remove:r6.map.pad')).toBeLessThan(ops.indexOf('addSpriteSheet:r6.map.pad.alt'));
    } finally {
      vi.stubGlobal('Image', origImage);
    }
  });

  it('r6BiomePreview와 showMapDiagram은 학년·테마 정규화와 다중 폴백/무한루프 방어를 지킨다', () => {
    expect(r6BiomePreview(3, true, 'home')).toMatchObject({
      grade: 3,
      biome: 'meadow',
      name: '햇살 초원 고원',
      short: '3학년 · 초원',
      src: '/assets/r6/home/hero-meadow-daylight.webp',
    });
    expect(r6BiomePreview(5, true, 'home')).toMatchObject({
      grade: 5,
      biome: 'ochre',
      name: '황토 단층 분지',
      short: '5학년 · 황토',
      src: '/assets/r6/map/ochre-day-1x.webp',
    });
    expect(r6BiomePreview(5, false, 'modal')).toMatchObject({
      grade: 5,
      biome: 'ochre',
      src: '/assets/r6/map/ochre-dark-1x.webp',
    });
    expect(r6BiomePreview(99, true, 'modal').grade).toBe(3);

    const img = {
      src: '/assets/r6/map/ochre-day-1x.webp',
      dataset: {} as Record<string, string>,
      getAttribute: (name: string) => (name === 'src' ? img.src : null),
    };
    showMapDiagram({ currentTarget: img } as unknown as Parameters<typeof showMapDiagram>[0]);
    expect(img.src).toBe(R6_MAP_PREVIEW);
    showMapDiagram({ currentTarget: img } as unknown as Parameters<typeof showMapDiagram>[0]);
    expect(img.src).toBe(R6_MAP_DIAGRAM);
    // 학년이 바뀌어 새 src가 들어오면 다시 1회 폴백이 가능해야 한다.
    img.src = '/assets/r6/map/snow-day-1x.webp';
    showMapDiagram({ currentTarget: img } as unknown as Parameters<typeof showMapDiagram>[0]);
    expect(img.src).toBe(R6_MAP_PREVIEW);
  });

  it('AST 정적 가드: src/game 및 src/ui에서 resolveRunGrade 폴백 외에 map.grade 접근이 0건이다', () => {
    const targets = [
      ...collectTsFiles(path.join(PROJECT, 'src/game')),
      ...collectTsFiles(path.join(PROJECT, 'src/ui')),
    ];
    const allowedRel = new Set(['src/game/r6/mapPhase.ts']);
    const violations: string[] = [];

    for (const file of targets) {
      const rel = path.relative(PROJECT, file);
      if (allowedRel.has(rel)) continue;
      const code = readFileSync(file, 'utf8');
      const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const visit = (node: ts.Node) => {
        if (ts.isPropertyAccessExpression(node) && node.name.text === 'grade') {
          const owner = node.expression;
          const isMapProp =
            (ts.isIdentifier(owner) && owner.text === 'map') ||
            (ts.isPropertyAccessExpression(owner) && owner.name.text === 'map');
          if (isMapProp) {
            const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
            violations.push(`${rel}:${line}: ${node.getText(sf)}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect(violations).toEqual([]);
  });
});
