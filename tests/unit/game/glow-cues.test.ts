import { describe, expect, it } from 'vitest';
import {
  PAD_LANDING_MS,
  THREAT_BOSS,
  THREAT_CB,
  THREAT_RED,
  padBeaconAlpha,
  padBeaconMood,
  padGlintFrame,
  padHexPerimeterPoint,
  padLandingFrame,
  threatGlow,
  threatGlowPasses,
  threatUrgency,
  type ThreatGlowInput,
} from '../../../src/game/r6/glowCues';

const base: ThreatGlowInput = {
  timeMs: 0, seed: 0, progressRatio: 0.2, boss: false, elite: false,
  reducedMotion: false, colorblind: false, hitFlash: false, hidden: false, sinceSpawnMs: 5000,
};

describe('설치 칸 금빛 테두리', () => {
  it('고르는 중이 가장 밝고 빠르며, 전투 중에는 낮춘다', () => {
    const placing = padBeaconMood({ phase: 'BATTLE', placing: true, affordable: true, towersBuilt: 5 });
    const build = padBeaconMood({ phase: 'BUILD', placing: false, affordable: true, towersBuilt: 5 });
    const battle = padBeaconMood({ phase: 'BATTLE', placing: false, affordable: true, towersBuilt: 5 });
    expect(placing.intensity).toBe(1);
    expect(placing.periodMs).toBeLessThan(build.periodMs);
    expect(build.intensity).toBeGreaterThan(battle.intensity);
  });

  it('게임 끝이면 끄고, 살 돈이 없으면 흐리게, 처음 3개 전에는 조금 더 밝게', () => {
    expect(padBeaconMood({ phase: 'GAME_OVER', placing: false, affordable: true, towersBuilt: 0 }).intensity).toBe(0);
    const poor = padBeaconMood({ phase: 'BUILD', placing: false, affordable: false, towersBuilt: 5 });
    const rich = padBeaconMood({ phase: 'BUILD', placing: false, affordable: true, towersBuilt: 5 });
    const fresh = padBeaconMood({ phase: 'BUILD', placing: false, affordable: true, towersBuilt: 0 });
    expect(poor.intensity).toBeLessThan(rich.intensity);
    expect(fresh.intensity).toBeGreaterThan(rich.intensity);
  });

  it('숨 쉬는 밝기는 세기의 30%~100% 사이이고, 칸의 x만큼 위상이 밀린다', () => {
    const mood = { intensity: 0.8, periodMs: 2000 };
    const samples = Array.from({ length: 200 }, (_, i) => padBeaconAlpha(i * 10, 0, mood, false));
    expect(Math.min(...samples)).toBeCloseTo(0.24, 2);
    expect(Math.max(...samples)).toBeCloseTo(0.8, 2);
    expect(padBeaconAlpha(500, 0, mood, false)).not.toBeCloseTo(padBeaconAlpha(500, 300, mood, false), 3);
  });

  it('움직임 줄이기면 시간과 상관없이 같은 밝기다', () => {
    const mood = { intensity: 0.8, periodMs: 2000 };
    expect(padBeaconAlpha(0, 0, mood, true)).toBe(padBeaconAlpha(777, 123, mood, true));
  });

  it('착지 빛·반짝이는 수명이 끝나면 null이다', () => {
    expect(padLandingFrame(0)!.scale).toBe(1);
    expect(padLandingFrame(PAD_LANDING_MS)).toBeNull();
    expect(padGlintFrame(-1)).toBeNull();
    expect(padGlintFrame(100)!.alpha).toBeGreaterThan(0);
  });

  it('육각 둘레 점은 꼭짓점에서 반지름·찌그러짐과 맞는다', () => {
    const p0 = padHexPerimeterPoint(0, 20, 0.5);
    expect(p0.x).toBeCloseTo(20);
    expect(p0.y).toBeCloseTo(0);
    const p1 = padHexPerimeterPoint(1 / 6, 20, 0.5);
    expect(p1.x).toBeCloseTo(10);
    expect(p1.y).toBeCloseTo(20 * 0.5 * Math.sin(Math.PI / 3));
  });
});

describe('적 진격 테두리 빛', () => {
  it('피격 섬광 중·땅굴 속이면 끈다', () => {
    expect(threatGlow({ ...base, hitFlash: true }).alpha).toBe(0);
    expect(threatGlow({ ...base, hidden: true }).alpha).toBe(0);
  });

  it('성문에 가까울수록 최대 밝기가 커진다', () => {
    expect(threatUrgency(0.5)).toBe(0);
    expect(threatUrgency(0.95)).toBe(1);
    const peak = (progressRatio: number) => Math.max(...Array.from({ length: 400 }, (_, i) =>
      threatGlow({ ...base, progressRatio, timeMs: i * 5 }).alpha));
    expect(peak(0.95)).toBeGreaterThan(peak(0.3) + 0.15);
  });

  it('개체마다 위상이 달라 함께 깜빡이지 않는다', () => {
    expect(threatGlow({ ...base, seed: 0 }).alpha).not.toBeCloseTo(threatGlow({ ...base, seed: 0.5 }).alpha, 2);
  });

  it('색: 일반 빨강, 대장 진홍, 색약 팔레트는 Okabe-Ito 주홍', () => {
    expect(threatGlow(base).color).toBe(THREAT_RED);
    expect(threatGlow({ ...base, boss: true }).color).toBe(THREAT_BOSS);
    expect(threatGlow({ ...base, boss: true, colorblind: true }).color).toBe(THREAT_CB);
  });

  it('등장 직후 한 번 크게 퍼지고, 움직임 줄이기면 고정 밝기다', () => {
    expect(threatGlow({ ...base, sinceSpawnMs: 0 }).alpha).toBeGreaterThanOrEqual(0.85);
    const a = threatGlow({ ...base, reducedMotion: true, timeMs: 0 }).alpha;
    expect(threatGlow({ ...base, reducedMotion: true, timeMs: 913 }).alpha).toBe(a);
  });

  it('out 객체를 재사용한다(매 프레임 할당 없음)', () => {
    const out = { alpha: 0, color: 0 };
    expect(threatGlow(base, out)).toBe(out);
  });

  it('모든 품질 단계에서 테두리 빛이 있고, 저사양일수록 겹이 적다', () => {
    const q0 = threatGlowPasses(0).length, q1 = threatGlowPasses(1).length, q2 = threatGlowPasses(2).length;
    expect(q2).toBeGreaterThan(0);
    expect(q0).toBeGreaterThan(q1);
    expect(q1).toBeGreaterThan(q2);
    expect(threatGlowPasses(3)).toBe(threatGlowPasses(2));
  });
});
