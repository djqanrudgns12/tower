import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  getDioramaStaticWorld,
  simulateDioramaAt,
  STATIC_DIORAMA_TIME_MS,
  type DioramaGrade,
} from '../../../src/ui/screens/home/HomeDioramaEngine';

describe('HomeDioramaEngine (0% 하드코딩 SSOT + 30Hz 결정론 시뮬레이터)', () => {
  it('정적 전장 월드는 maps 계약에서 garden_u 20개 슬롯과 경로 세그먼트를 그대로 구축한다', () => {
    const world = getDioramaStaticWorld();
    expect(world.slotMap.size).toBe(20);
    expect(world.pathSegs.length).toBeGreaterThanOrEqual(4);
    expect(world.totalPathDist).toBeGreaterThan(500);
    expect(world.overview.width).toBeGreaterThan(0);
    expect(world.overview.height).toBeGreaterThan(0);
  });

  it.each<DioramaGrade>([3, 4, 5, 6])('%i학년 전장 시뮬레이션은 동일 시각에 결정론적이며 초기 대표 시각에 활성 교전 상태를 생성한다', grade => {
    const world = getDioramaStaticWorld();
    const snapA = simulateDioramaAt(world, grade, STATIC_DIORAMA_TIME_MS);
    const snapB = simulateDioramaAt(world, grade, STATIC_DIORAMA_TIME_MS);

    expect(snapA.targetTick).toBe(snapB.targetTick);
    expect(snapA.gold).toBe(snapB.gold);
    expect(snapA.toastVisible).toBe(true);
    expect(snapA.enemies.some(e => e.alive)).toBe(true);
    expect(snapA.towers.some(tw => tw.lastFireTick > 0)).toBe(true);
    expect(snapA.vfxEvents.length).toBeGreaterThan(0);
  });

  it('towerKinematics 및 HomeDioramaEngine은 phaser import 및 Math.random() 호출이 0건이다', () => {
    const kinematicsSrc = readFileSync('src/game/r6/towerKinematics.ts', 'utf8');
    const engineSrc = readFileSync('src/ui/screens/home/HomeDioramaEngine.ts', 'utf8');
    for (const [name, src] of [['towerKinematics.ts', kinematicsSrc], ['HomeDioramaEngine.ts', engineSrc]] as const) {
      expect(src, `${name} phaser import`).not.toMatch(/from\s+['"]phaser['"]/);
      expect(src, `${name} Math.random`).not.toContain('Math.random');
    }
  });
});
