import type { AudioPrng } from './prng';
import { RESULT_FANFARE } from './scales';
import type { Sfx } from './soundPolicy';

export type Note = { f: number; t: number; d: number; type: OscillatorType; gain: number; to?: number };
export type NoiseLayer = { t: number; d: number; gain: number; filter: BiquadFilterType; freq: number; Q?: number };

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;
const E6 = 1318.5;
const G6 = 1567.98;
export const STREAK_PITCH_RATIOS = [1, 1.0595, 1.1225, 1.1892, 1.2599, 1.3348] as const;

/** 0KB/미로드 폴백용 효과음 악보(초 단위). */
export const SCORE: Record<Sfx, readonly Note[]> = {
  'fire.archer': [{ f: 740, to: 520, t: 0, d: 0.06, type: 'triangle', gain: 0.35 }],
  'fire.cannon': [{ f: 150, to: 70, t: 0, d: 0.14, type: 'sine', gain: 0.7 }],
  'fire.frost': [
    { f: 1480, t: 0, d: 0.12, type: 'sine', gain: 0.25 },
    { f: 1975, t: 0.03, d: 0.1, type: 'sine', gain: 0.15 },
  ],
  'fire.crossbow': [{ f: 820, to: 560, t: 0, d: 0.06, type: 'triangle', gain: 0.35 }],
  'fire.mage': [{ f: 1200, to: 1600, t: 0, d: 0.1, type: 'sine', gain: 0.2 }],
  'fire.lightning': [{ f: 900, to: 300, t: 0, d: 0.08, type: 'sawtooth', gain: 0.2 }],
  'fire.flame': [{ f: 300, to: 260, t: 0, d: 0.1, type: 'triangle', gain: 0.25 }],
  'fire.spear': [{ f: 220, to: 160, t: 0, d: 0.08, type: 'square', gain: 0.2 }],
  'fire.guardian': [{ f: 180, to: 140, t: 0, d: 0.1, type: 'square', gain: 0.2 }],
  'fire.banner': [{ f: 600, t: 0, d: 0.08, type: 'triangle', gain: 0.2 }],
  'fire.sling': [{ f: 520, to: 380, t: 0, d: 0.06, type: 'triangle', gain: 0.3 }],
  'fire.ballista': [{ f: 640, to: 300, t: 0, d: 0.1, type: 'triangle', gain: 0.35 }],
  'fire.falcon': [{ f: 1600, to: 1100, t: 0, d: 0.08, type: 'sine', gain: 0.2 }],
  'fire.mortar': [
    { f: 135, to: 58, t: 0, d: 0.16, type: 'sine', gain: 0.68 },
    { f: 92, to: 48, t: 0, d: 0.12, type: 'triangle', gain: 0.32 },
  ],
  'fire.hwacha': [{ f: 700, to: 500, t: 0, d: 0.05, type: 'triangle', gain: 0.25 }],
  'fire.roller': [{ f: 110, to: 90, t: 0, d: 0.18, type: 'triangle', gain: 0.4 }],
  'fire.alchemist': [{ f: 500, to: 800, t: 0, d: 0.1, type: 'sine', gain: 0.2 }],
  'fire.wind': [{ f: 400, to: 250, t: 0, d: 0.12, type: 'sine', gain: 0.2 }],
  'fire.trap': [{ f: 260, to: 200, t: 0, d: 0.08, type: 'square', gain: 0.18 }],
  'fire.bell': [{ f: 523, t: 0, d: 0.25, type: 'sine', gain: 0.3 }],
  'fire.rail': [{ f: 1240, to: 420, t: 0, d: 0.06, type: 'triangle', gain: 0.28 }],
  'fire.cryo': [
    { f: 980, to: 740, t: 0, d: 0.15, type: 'sine', gain: 0.26 },
    { f: 1960, to: 1480, t: 0.015, d: 0.09, type: 'sine', gain: 0.12 },
  ],
  'fire.prism': [
    { f: 760, to: 1520, t: 0, d: 0.11, type: 'sine', gain: 0.22 },
    { f: 1140, to: 2280, t: 0.01, d: 0.09, type: 'sine', gain: 0.11 },
  ],
  'fire.hangar': [
    { f: 540, t: 0, d: 0.045, type: 'triangle', gain: 0.22 },
    { f: 645, t: 0.04, d: 0.045, type: 'triangle', gain: 0.18 },
  ],
  'fire.bastion': [{ f: 230, to: 110, t: 0, d: 0.13, type: 'triangle', gain: 0.4 }],
  'impact.shell': [{ f: 112, to: 42, t: 0, d: 0.19, type: 'sine', gain: 0.55 }],
  'impact.aftershock': [{ f: 86, to: 46, t: 0, d: 0.17, type: 'sine', gain: 0.35 }],
  'impact.zone': [{ f: 122, to: 78, t: 0, d: 0.11, type: 'triangle', gain: 0.22 }],
  kill: [{ f: 880, to: 1320, t: 0, d: 0.06, type: 'triangle', gain: 0.16 }],
  'kill.elite': [
    { f: 740, to: 1110, t: 0, d: 0.07, type: 'triangle', gain: 0.25 },
    { f: 1480, t: 0.05, d: 0.09, type: 'sine', gain: 0.22 },
  ],
  'kill.boss': [
    { f: 220, to: 110, t: 0, d: 0.18, type: 'triangle', gain: 0.45 },
    { f: 880, to: 1320, t: 0.04, d: 0.14, type: 'triangle', gain: 0.22 },
  ],
  leak: [{ f: 196, to: 164, t: 0, d: 0.24, type: 'sine', gain: 0.48 }],
  correct: [
    { f: C6, t: 0, d: 0.09, type: 'triangle', gain: 0.5 },
    { f: E6, t: 0.09, d: 0.14, type: 'triangle', gain: 0.5 },
  ],
  wrong: [
    { f: 330, t: 0, d: 0.12, type: 'sine', gain: 0.45 },
    { f: 262, t: 0.12, d: 0.18, type: 'sine', gain: 0.45 },
  ],
  skipped: [{ f: C5, t: 0, d: 0.08, type: 'sine', gain: 0.3 }],
  wave: [
    { f: C5, t: 0, d: 0.1, type: 'triangle', gain: 0.4 },
    { f: E5, t: 0.1, d: 0.1, type: 'triangle', gain: 0.4 },
    { f: G5, t: 0.2, d: 0.2, type: 'triangle', gain: 0.4 },
  ],
  milestone: [
    { f: 196, t: 0, d: 0.18, type: 'triangle', gain: 0.5 },
    { f: 196, t: 0.3, d: 0.3, type: 'triangle', gain: 0.5 },
  ],
  burning: [
    { f: E5, to: G5, t: 0, d: 0.11, type: 'triangle', gain: 0.38 },
    { f: C6, to: E6, t: 0.08, d: 0.18, type: 'sine', gain: 0.36 },
  ],
  towerStage: [
    { f: G5, t: 0, d: 0.07, type: 'triangle', gain: 0.35 },
    { f: C6, t: 0.06, d: 0.13, type: 'triangle', gain: 0.38 },
  ],
  towerUnlocked: [
    { f: C5, t: 0, d: 0.08, type: 'triangle', gain: 0.38 },
    { f: E5, t: 0.07, d: 0.08, type: 'triangle', gain: 0.38 },
    { f: G5, t: 0.14, d: 0.1, type: 'triangle', gain: 0.4 },
    { f: C6, t: 0.22, d: 0.22, type: 'triangle', gain: 0.42 },
    { f: G6, t: 0.24, d: 0.18, type: 'sine', gain: 0.22 },
  ],
  'tower.build': [
    { f: 196, to: 147, t: 0, d: 0.08, type: 'sine', gain: 0.36 },
    { f: 587, t: 0.03, d: 0.07, type: 'triangle', gain: 0.26 },
  ],
  'tower.upgrade': [
    { f: 880, t: 0, d: 0.06, type: 'triangle', gain: 0.28 },
    { f: 1175, t: 0.05, d: 0.12, type: 'triangle', gain: 0.32 },
  ],
  'tower.sell': [
    { f: 1175, t: 0, d: 0.06, type: 'sine', gain: 0.26 },
    { f: 880, t: 0.06, d: 0.11, type: 'sine', gain: 0.26 },
  ],
  'tower.undo': [
    { f: 740, t: 0, d: 0.06, type: 'sine', gain: 0.25 },
    { f: 587, t: 0.06, d: 0.1, type: 'sine', gain: 0.25 },
  ],
  'relic.pick': [
    { f: 587, t: 0, d: 0.08, type: 'triangle', gain: 0.32 },
    { f: 880, t: 0.07, d: 0.09, type: 'triangle', gain: 0.34 },
    { f: 1175, t: 0.14, d: 0.22, type: 'sine', gain: 0.36 },
  ],
  'boss.skill.stance': [{ f: 320, to: 220, t: 0, d: 0.18, type: 'triangle', gain: 0.32 }],
  'boss.skill.ward': [{ f: 1760, to: 880, t: 0, d: 0.11, type: 'triangle', gain: 0.24 }],
  'boss.skill.mend': [
    { f: 523, t: 0, d: 0.1, type: 'sine', gain: 0.24 },
    { f: 659, t: 0.08, d: 0.14, type: 'sine', gain: 0.24 },
  ],
  'boss.skill.escort': [{ f: 392, to: 523, t: 0, d: 0.16, type: 'triangle', gain: 0.28 }],
  'ui.tap': [{ f: 1175, t: 0, d: 0.035, type: 'triangle', gain: 0.22 }],
  'ui.toggle.on': [
    { f: 880, t: 0, d: 0.06, type: 'triangle', gain: 0.22 },
    { f: 1175, t: 0.05, d: 0.08, type: 'triangle', gain: 0.22 },
  ],
  'ui.toggle.off': [
    { f: 1175, t: 0, d: 0.06, type: 'triangle', gain: 0.22 },
    { f: 880, t: 0.05, d: 0.08, type: 'triangle', gain: 0.22 },
  ],
  'ui.sheet.open': [{ f: 520, to: 980, t: 0, d: 0.09, type: 'sine', gain: 0.16 }],
  'ui.sheet.close': [{ f: 980, to: 520, t: 0, d: 0.09, type: 'sine', gain: 0.16 }],
  'ui.page': [{ f: 1320, to: 880, t: 0, d: 0.045, type: 'sine', gain: 0.15 }],
  'ui.card.known': [
    { f: 740, t: 0, d: 0.06, type: 'triangle', gain: 0.26 },
    { f: 1175, t: 0.05, d: 0.11, type: 'sine', gain: 0.28 },
  ],
  'ui.blocked': [
    { f: 240, t: 0, d: 0.04, type: 'sine', gain: 0.26 },
    { f: 210, t: 0.06, d: 0.05, type: 'sine', gain: 0.22 },
  ],
  'result.clear': RESULT_FANFARE.clear,
  'result.newBest': RESULT_FANFARE.newBest,
  'result.defeat': RESULT_FANFARE.defeat,
};

export const NOISE_SCORE: Partial<Record<Sfx, NoiseLayer>> = {
  'fire.rail': { t: 0, d: 0.04, gain: 0.12, filter: 'highpass', freq: 2400 },
  'fire.mortar': { t: 0, d: 0.14, gain: 0.26, filter: 'lowpass', freq: 460, Q: 1.2 },
  'fire.cryo': { t: 0.01, d: 0.1, gain: 0.14, filter: 'bandpass', freq: 3800, Q: 3.0 },
  'fire.hangar': { t: 0, d: 0.055, gain: 0.1, filter: 'bandpass', freq: 1400, Q: 2.0 },
  'fire.bastion': { t: 0, d: 0.1, gain: 0.16, filter: 'lowpass', freq: 360, Q: 1.4 },
  'impact.shell': { t: 0, d: 0.18, gain: 0.24, filter: 'lowpass', freq: 620, Q: 1.1 },
  'impact.aftershock': { t: 0, d: 0.14, gain: 0.14, filter: 'lowpass', freq: 320, Q: 1.0 },
  'kill.boss': { t: 0, d: 0.22, gain: 0.25, filter: 'lowpass', freq: 620, Q: 1.0 },
  burning: { t: 0, d: 0.2, gain: 0.15, filter: 'bandpass', freq: 1700, Q: 1.4 },
};

export const lengthOf = (notes: readonly Note[]) => Math.max(...notes.map(n => n.t + n.d));

export function createNoiseBuffer(ctx: AudioContext, prng: AudioPrng): AudioBuffer | null {
  if (typeof ctx.createBuffer !== 'function') return null;
  const rate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(rate * 0.35));
  const buf = ctx.createBuffer(1, length, rate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < length; i++) ch[i] = prng.nextFloat() * 2 - 1;
  return buf;
}

export function scheduleNoise(
  ctx: AudioContext,
  buf: AudioBuffer,
  n: NoiseLayer,
  pitchScale: number,
  at: number,
  bus: GainNode,
): (() => void) | null {
  if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createBiquadFilter !== 'function') return null;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = n.filter;
  filter.frequency.setValueAtTime(n.freq * pitchScale, at + n.t);
  if (n.Q !== undefined) filter.Q.setValueAtTime(n.Q, at + n.t);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, at + n.t);
  env.gain.linearRampToValueAtTime(Math.max(0.0002, n.gain), at + n.t + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, at + n.t + n.d);
  src.connect(filter);
  filter.connect(env);
  env.connect(bus);
  src.start(at + n.t);
  src.stop(at + n.t + n.d + 0.02);
  return () => {
    try {
      src.stop();
    } catch {
      // 이미 끝남
    }
  };
}

/** 짧은 음 하나: 빠르게 올라갔다 지수로 사라진다. 돌려준 함수로 즉시 멈춘다. */
export function scheduleTone(ctx: AudioContext, n: Note, at: number, bus: GainNode): () => void {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = n.type;
  osc.frequency.setValueAtTime(n.f, at + n.t);
  if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, at + n.t + n.d);
  env.gain.setValueAtTime(0.0001, at + n.t);
  env.gain.linearRampToValueAtTime(Math.max(0.0002, n.gain), at + n.t + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, at + n.t + n.d);
  osc.connect(env);
  env.connect(bus);
  osc.start(at + n.t);
  osc.stop(at + n.t + n.d + 0.02);
  return () => {
    try {
      osc.stop();
    } catch {
      // 이미 끝남
    }
  };
}
