import type { Phase } from '../../domain/types';

// 전장 빛 연출 계산(Phaser 없음): 빈 설치 칸의 금빛 테두리와 진격하는 적의 붉은 테두리 빛.
// 층은 이 값(밝기·색·주기)만 그리고, 위치는 몸·받침을 그리는 같은 자리에서 정해 빛이 따로 놀지 않게 한다.

// ── 빈 설치 칸: 금빛 숨 쉬는 테두리 ─────────────────────────────────────────────

/** 받침 테두리 금빛(기본·색약). 색약 팔레트도 금색 계열이 이미 Okabe-Ito 노랑이라 그대로 쓸 수 있다. */
export const PAD_BEACON_GOLD = 0xffcf5a;
export const PAD_BEACON_GOLD_CB = 0xf0e442;
/** 눈 지형(밝은 바닥)에서는 더 진한 금색으로 대비를 지킨다. */
export const PAD_BEACON_GOLD_DEEP = 0xd99a1e;
/** 빛 물결이 화면 가로로 퍼지는 속도: 이 px만큼 오른쪽 칸이 한 주기 늦다. */
export const PAD_BEACON_WAVE_PX = 1200;
/** 타워가 선 순간의 착지 빛 길이(ms). */
export const PAD_LANDING_MS = 420;
/** 반짝이 한 개의 수명(ms)과 화면 전체 동시 개수 상한. */
export const PAD_GLINT_LIFE_MS = 620;
export const PAD_GLINT_MAX = 3;

export interface PadBeaconMood {
  /** 0이면 빛을 끈다. 1이 최대 세기. */
  intensity: number;
  periodMs: number;
}

/**
 * 지금 상황의 받침 빛 세기·주기. 고르는 중이 가장 밝고 빠르며, 전투 중에는 적의 빛이 주인공이 되도록 낮춘다.
 * 살 돈이 없으면 흐리게, 처음 타워 3개를 세우기 전에는 자리를 익히도록 조금 더 밝게 한다.
 */
export function padBeaconMood(
  o: { phase: Phase; placing: boolean; affordable: boolean; towersBuilt: number },
  out?: PadBeaconMood,
): PadBeaconMood {
  const res = out ?? { intensity: 0, periodMs: 2400 };
  if (o.phase === 'GAME_OVER') { res.intensity = 0; res.periodMs = 2400; return res; }
  if (o.placing) { res.intensity = 1; res.periodMs = 1400; return res; }
  let intensity = o.phase === 'BATTLE' ? 0.42 : 0.78;
  const periodMs = o.phase === 'BATTLE' ? 2600 : 2400;
  if (!o.affordable) intensity *= 0.5;
  else if (o.towersBuilt < 3) intensity = Math.min(1, intensity * 1.2);
  res.intensity = intensity;
  res.periodMs = periodMs;
  return res;
}

/** 받침 하나의 빛 밝기(0~1). 칸의 화면 x만큼 위상을 밀어 빛이 왼쪽에서 오른쪽으로 물결처럼 지나간다. */
export function padBeaconAlpha(timeMs: number, worldX: number, mood: PadBeaconMood, reducedMotion: boolean): number {
  if (mood.intensity <= 0) return 0;
  if (reducedMotion) return mood.intensity * 0.6;
  const cycles = timeMs / mood.periodMs - worldX / PAD_BEACON_WAVE_PX;
  const breath = 0.5 - 0.5 * Math.cos(2 * Math.PI * cycles);
  // 어두운 구간을 길게, 밝아지는 순간을 짧게 둬서 "깜빡임"이 아니라 "숨"처럼 보이게 한다.
  return mood.intensity * (0.3 + 0.7 * breath ** 1.6);
}

/** 타워가 선 칸의 착지 빛: 커지며 사라진다. 끝나면 null. */
export function padLandingFrame(elapsedMs: number, out?: { alpha: number; scale: number }): { alpha: number; scale: number } | null {
  if (elapsedMs < 0 || elapsedMs >= PAD_LANDING_MS) return null;
  const t = elapsedMs / PAD_LANDING_MS;
  const outEase = 1 - (1 - t) ** 3;
  const alpha = 0.9 * (1 - t) ** 1.5;
  const scale = 1 + 0.32 * outEase;
  if (out) { out.alpha = alpha; out.scale = scale; return out; }
  return { alpha, scale };
}

/** 반짝이 한 개의 모양: 빠르게 커졌다가 천천히 사라진다. 끝나면 null. */
export function padGlintFrame(elapsedMs: number, out?: { alpha: number; scale: number; rotation: number }): { alpha: number; scale: number; rotation: number } | null {
  if (elapsedMs < 0 || elapsedMs >= PAD_GLINT_LIFE_MS) return null;
  const t = elapsedMs / PAD_GLINT_LIFE_MS;
  const env = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
  const scale = 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 1.25));
  const rotation = t * 0.9;
  if (out) { out.alpha = env; out.scale = scale; out.rotation = rotation; return out; }
  return { alpha: env, scale, rotation };
}

/** 받침 육각 테두리 위 한 점(가운데 기준 오프셋). t는 0~1 둘레 비율. InputLayer.strokePad와 같은 육각형이다. */
export function padHexPerimeterPoint(t: number, radius: number, squash: number): { x: number; y: number } {
  const u = ((t % 1) + 1) % 1 * 6;
  const i = Math.floor(u);
  const f = u - i;
  const a0 = (i * Math.PI) / 3;
  const a1 = ((i + 1) * Math.PI) / 3;
  const x = radius * (Math.cos(a0) + (Math.cos(a1) - Math.cos(a0)) * f);
  const y = radius * squash * (Math.sin(a0) + (Math.sin(a1) - Math.sin(a0)) * f);
  return { x, y };
}

// ── 진격하는 적: 붉은 테두리 빛 ─────────────────────────────────────────────

export const THREAT_RED = 0xff3d2e;
export const THREAT_ELITE = 0xff7a1f;
export const THREAT_BOSS = 0xff2448;
/** 색약 팔레트의 위험색(R6_COLORS_CB.danger, Okabe-Ito 주홍). */
export const THREAT_CB = 0xd55e00;
/** 등장 직후 빛이 한 번 크게 퍼지는 시간(ms). */
export const THREAT_SPAWN_MS = 900;

export interface ThreatGlowInput {
  timeMs: number;
  /** 개체마다 다른 위상(0~1): 모든 적이 같이 깜빡이지 않게 한다. */
  seed: number;
  /** 길 진행률(0~1). 성문에 가까울수록 빛이 진하고 빠르다. */
  progressRatio: number;
  boss: boolean;
  elite: boolean;
  reducedMotion: boolean;
  colorblind: boolean;
  /** 피격 흰 섬광 중이면 붉은 빛을 잠깐 끈다(색이 섞여 탁해지지 않게). */
  hitFlash: boolean;
  /** 땅굴 속처럼 표적이 아닌 동안은 끈다. */
  hidden: boolean;
  /** 화면에 나타난 뒤 지난 시간(ms). */
  sinceSpawnMs: number;
}

export interface ThreatGlow {
  alpha: number;
  color: number;
}

/** 성문 가까움(0~1): 길의 60%부터 차오르기 시작해 95%에서 가득 찬다. */
export function threatUrgency(progressRatio: number): number {
  return Math.max(0, Math.min(1, (progressRatio - 0.6) / 0.35));
}

/** 적 한 기의 테두리 빛 밝기·색. `out`을 주면 그 객체에 써서 돌려준다(매 프레임 할당 없음). */
export function threatGlow(o: ThreatGlowInput, out: ThreatGlow = { alpha: 0, color: THREAT_RED }): ThreatGlow {
  out.color = o.colorblind ? THREAT_CB : o.boss ? THREAT_BOSS : o.elite ? THREAT_ELITE : THREAT_RED;
  if (o.hitFlash || o.hidden) { out.alpha = 0; return out; }
  const urgency = threatUrgency(o.progressRatio);
  let lo = 0.12 + 0.08 * urgency;
  let hi = 0.4 + 0.22 * urgency + (o.elite ? 0.06 : 0);
  let periodMs = 1700 - 650 * urgency;
  if (o.boss) { lo = 0.24; hi = 0.66; periodMs = 1300; }
  let alpha: number;
  if (o.reducedMotion) alpha = (lo + hi) / 2;
  else {
    const pulse = 0.5 - 0.5 * Math.cos(2 * Math.PI * (o.timeMs / periodMs + o.seed));
    alpha = lo + (hi - lo) * pulse ** 1.4;
    if (o.sinceSpawnMs >= 0 && o.sinceSpawnMs < THREAT_SPAWN_MS) alpha = Math.max(alpha, 0.85 * (1 - o.sinceSpawnMs / THREAT_SPAWN_MS));
  }
  out.alpha = Math.min(1, alpha);
  return out;
}

/** 테두리 빛 한 겹: CSS px 단위 오프셋과 그 겹의 밝기 배율. */
export interface GlowPass {
  dx: number;
  dy: number;
  k: number;
}

const D = Math.SQRT1_2;
const INNER: GlowPass[] = [
  { dx: -1, dy: 0, k: 0.55 }, { dx: 1, dy: 0, k: 0.55 }, { dx: 0, dy: -1, k: 0.55 }, { dx: 0, dy: 1, k: 0.55 },
];
const OUTER_8: GlowPass[] = [
  { dx: -2.2, dy: 0, k: 0.26 }, { dx: 2.2, dy: 0, k: 0.26 }, { dx: 0, dy: -2.2, k: 0.26 }, { dx: 0, dy: 2.2, k: 0.26 },
  { dx: -2.2 * D, dy: -2.2 * D, k: 0.26 }, { dx: 2.2 * D, dy: -2.2 * D, k: 0.26 },
  { dx: -2.2 * D, dy: 2.2 * D, k: 0.26 }, { dx: 2.2 * D, dy: 2.2 * D, k: 0.26 },
];
const OUTER_4: GlowPass[] = [
  { dx: -2 * D, dy: -2 * D, k: 0.32 }, { dx: 2 * D, dy: -2 * D, k: 0.32 },
  { dx: -2 * D, dy: 2 * D, k: 0.32 }, { dx: 2 * D, dy: 2 * D, k: 0.32 },
];
/** 품질 0의 가장 바깥 옅은 번짐: 선이 아니라 빛으로 보이게 한다. */
const BLOOM_8: GlowPass[] = [
  { dx: -3.4, dy: 0, k: 0.12 }, { dx: 3.4, dy: 0, k: 0.12 }, { dx: 0, dy: -3.4, k: 0.12 }, { dx: 0, dy: 3.4, k: 0.12 },
  { dx: -3.4 * D, dy: -3.4 * D, k: 0.12 }, { dx: 3.4 * D, dy: -3.4 * D, k: 0.12 },
  { dx: -3.4 * D, dy: 3.4 * D, k: 0.12 }, { dx: 3.4 * D, dy: 3.4 * D, k: 0.12 },
];
const PASSES_Q0: readonly GlowPass[] = [...BLOOM_8, ...OUTER_8, ...INNER];
const PASSES_Q1: readonly GlowPass[] = [...OUTER_4, ...INNER];
const PASSES_Q2: readonly GlowPass[] = [
  { dx: -1.4, dy: 0, k: 0.6 }, { dx: 1.4, dy: 0, k: 0.6 }, { dx: 0, dy: -1.4, k: 0.6 }, { dx: 0, dy: 1.4, k: 0.6 },
];

/**
 * 품질 단계별 테두리 빛 겹(바깥 겹 먼저, 안쪽 겹 나중). 모든 적에 적용하되 저사양일수록 겹 수를 줄인다.
 * 0: 번짐 8 + 바깥 8 + 안 4(부드러운 빛) · 1: 바깥 4 + 안 4 · 2 이상: 4방향 한 겹.
 */
export function threatGlowPasses(quality: number): readonly GlowPass[] {
  return quality <= 0 ? PASSES_Q0 : quality === 1 ? PASSES_Q1 : PASSES_Q2;
}
