import 'fake-indexeddb/auto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { localBalanceSession } from '../../src/application/balanceSession';
import { loadGradeContent } from '../../src/content';
import { biomeForGrade, mapThemeLabel, resolveRunGrade } from '../../src/game/r6/mapPhase';
import { R6BattleAssets } from '../../src/game/r6/BattleAssets';
import { r6BiomeAmbientKind } from '../../src/game/r6/vfxTiming';
import { biomeFromMapId } from '../../src/ui/audio/scales';
import { r6BiomePreview } from '../../src/ui/screens/r6Map';

const PROJECT = path.resolve(__dirname, '../..');

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) collectTsFiles(p, out);
    else if (/\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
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

  it('resolveRunGrade는 state.config.grade → ctx.questionGrade → ctx.map.grade 순으로 폴백한다', () => {
    // ?previewMap: 문제는 3학년, 표시·지형은 5학년
    expect(resolveRunGrade({
      ctx: { map: { grade: 5 }, questionGrade: 3 },
      state: { config: { grade: 5 } },
    })).toBe(5);

    // 부분 mock: state가 없으면 questionGrade 사용
    expect(resolveRunGrade({
      ctx: { map: { grade: 3 }, questionGrade: 4 },
    })).toBe(4);

    // 최소 mock: map.grade만 있는 경우
    expect(resolveRunGrade({
      ctx: { map: { grade: 6 } },
    })).toBe(6);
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

    const textures = new Set<string>();
    const scene = {
      load: {
        on,
        once,
        off,
        isLoading: () => true,
        start: vi.fn(),
        json: vi.fn(),
        spritesheet: vi.fn(),
        image: (key: string, imgPath: string) => { loaded.push({ key, path: imgPath }); },
      },
      textures: {
        exists: (key: string) => textures.has(key),
        remove: (key: string) => { textures.delete(key); },
      },
    } as unknown as Phaser.Scene;

    const assets = new R6BattleAssets(scene, () => false);
    assets.preload('garden_u', ['rail'], 5, true);
    expect(loaded).toContainEqual({ key: 'r6.ground', path: 'assets/r6/map/ochre-day-1x.webp' });

    // 다크 스왑 첫 시도에서 loaderror가 발생하면 pending 잠금이 풀려 재시도가 가능해야 한다.
    const onSwapped = vi.fn();
    assets.swapMapTheme(5, false, onSwapped);
    expect(loaded.filter(x => x.path === 'assets/r6/map/ochre-dark-1x.webp')).toHaveLength(1);
    emit('loaderror', { key: 'r6.ground.alt' });
    expect(onSwapped).not.toHaveBeenCalled();

    // 재시도 시 정상 등록 및 완료 콜백 호출 (어두운 화면 전환 시 패드 스프라이트시트도 함께 스왑된다)
    assets.swapMapTheme(5, false, onSwapped);
    expect(loaded.filter(x => x.path === 'assets/r6/map/ochre-dark-1x.webp')).toHaveLength(2);
    emit('filecomplete-image-r6.ground.alt');
    emit('filecomplete-spritesheet-r6.map.pad.alt');
    expect(onSwapped).toHaveBeenCalledTimes(1);
  });

  it('r6BiomePreview는 3~6학년 및 주/야간 설정에 따라 정확한 바이옴 이름과 이미지를 반환한다', () => {
    expect(r6BiomePreview(3, true, 'home')).toMatchObject({
      biome: 'meadow',
      name: '햇살 초원 고원',
      short: '3학년 · 초원',
      src: '/assets/r6/home/hero-meadow-daylight.webp',
    });
    expect(r6BiomePreview(5, true, 'home')).toMatchObject({
      biome: 'ochre',
      name: '황토 단층 분지',
      short: '5학년 · 황토',
      src: '/assets/r6/map/ochre-day-1x.webp',
    });
    expect(r6BiomePreview(5, false, 'modal')).toMatchObject({
      biome: 'ochre',
      src: '/assets/r6/map/ochre-dark-1x.webp',
    });
    expect(r6BiomePreview(6, true, 'modal')).toMatchObject({
      biome: 'snow',
      name: '설원 수정 성채',
      src: '/assets/r6/map/snow-day-1x.webp',
    });
  });

  it('정적 가드: src/game 및 src/ui 코드에서 resolveRunGrade 폴백 외에 ctx.map.grade / map.grade를 직접 읽지 않는다', () => {
    const targets = [
      ...collectTsFiles(path.join(PROJECT, 'src/game')),
      ...collectTsFiles(path.join(PROJECT, 'src/ui')),
    ];
    const allowedRel = new Set(['src/game/r6/mapPhase.ts']);
    const violations: string[] = [];

    for (const file of targets) {
      const rel = path.relative(PROJECT, file);
      if (allowedRel.has(rel)) continue;
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        if (/\.map\.grade\b/.test(line)) {
          violations.push(`${rel}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });
});
