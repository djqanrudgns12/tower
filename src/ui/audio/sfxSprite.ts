import type { EngineTowerId } from '../../domain/engineTypes';
import type { DeterministicVariationPicker } from './prng';

export interface SfxClipEntry {
  readonly startSec: number;
  readonly durationSec: number;
  readonly baseGain?: number;
}

export interface SfxSpriteManifest {
  readonly version: number;
  readonly sampleRate: number;
  readonly paddingMs: number;
  readonly clips: Readonly<Record<string, SfxClipEntry>>;
}

export interface ResolvedSpritePlay {
  readonly clipId: string;
  readonly pitchRate: number;
  readonly gainMul: number;
}

const V1_TOWER_MAP: Readonly<
  Record<string, { readonly clipId: string; readonly pitchRate: number; readonly gainMul: number }>
> = {
  archer: { clipId: 'fire.rail.w1', pitchRate: 0.92, gainMul: 0.9 },
  crossbow: { clipId: 'fire.rail.w2', pitchRate: 0.84, gainMul: 0.95 },
  cannon: { clipId: 'fire.mortar.w2', pitchRate: 1.05, gainMul: 0.95 },
  mage: { clipId: 'fire.prism.w1', pitchRate: 0.9, gainMul: 0.9 },
  frost: { clipId: 'fire.cryo.w1', pitchRate: 1.04, gainMul: 0.95 },
  lightning: { clipId: 'fire.prism.w3', pitchRate: 1.1, gainMul: 0.95 },
  flame: { clipId: 'impact.zone', pitchRate: 1.3, gainMul: 1.15 },
  spear: { clipId: 'fire.rail.w1', pitchRate: 0.76, gainMul: 0.78 },
  guardian: { clipId: 'fire.bastion.w1', pitchRate: 0.95, gainMul: 0.95 },
  banner: { clipId: 'fire.bastion.w2', pitchRate: 1.25, gainMul: 0.8 },
  sling: { clipId: 'fire.hangar.w1', pitchRate: 0.88, gainMul: 0.9 },
  ballista: { clipId: 'fire.rail.w4', pitchRate: 0.78, gainMul: 1.0 },
  falcon: { clipId: 'fire.hangar.w2', pitchRate: 1.12, gainMul: 0.92 },
  hwacha: { clipId: 'fire.rail.w3', pitchRate: 1.02, gainMul: 0.9 },
  roller: { clipId: 'fire.mortar.w1', pitchRate: 0.82, gainMul: 0.95 },
  alchemist: { clipId: 'fire.cryo.w2', pitchRate: 0.86, gainMul: 0.9 },
  wind: { clipId: 'fire.cryo.w3', pitchRate: 0.8, gainMul: 0.95 },
  trap: { clipId: 'tower.build', pitchRate: 1.12, gainMul: 0.68 },
  bell: { clipId: 'fire.prism.w4', pitchRate: 0.75, gainMul: 0.92 },
};

const R6_RR_COUNTS: Readonly<Record<string, number>> = {
  rail: 3,
  hangar: 3,
  mortar: 2,
  cryo: 2,
  prism: 2,
  bastion: 2,
};

const RR_CLIPS: Readonly<Record<string, number>> = {
  'impact.shell': 3,
  'impact.aftershock': 2,
  'impact.zone': 2,
  'tower.build': 2,
  'tower.upgrade': 2,
  kill: 3,
  'kill.elite': 2,
  leak: 2,
  'boss.skill.ward': 2,
  'ui.tap': 2,
  'ui.page': 2,
};

/** 도메인/UI SFX 키와 무기·연속 정답 상태에서 실제 스프라이트 클립 ID를 해석한다. */
export function resolveSpriteClip(
  sfx: string,
  picker: DeterministicVariationPicker,
  opts: {
    readonly weaponIdx?: number;
    readonly correctStreak?: number;
    readonly weaponPromoted?: boolean;
    readonly isR6?: boolean;
  } = {},
): ResolvedSpritePlay {
  if (sfx.startsWith('fire.')) {
    const tower = sfx.slice(5) as EngineTowerId;
    if (tower === 'mortar' && opts.isR6 === false) {
      const idx = picker.next('fire.mortar.w3', 2) + 1;
      return { clipId: `fire.mortar.w3.r${idx}`, pitchRate: 0.92, gainMul: 1.0 };
    }
    const r6Rr = R6_RR_COUNTS[tower];
    if (r6Rr !== undefined) {
      const w = Math.max(1, Math.min(4, (opts.weaponIdx ?? 0) + 1));
      const base = `fire.${tower}.w${w}`;
      const r = picker.next(base, r6Rr) + 1;
      return { clipId: `${base}.r${r}`, pitchRate: 1.0, gainMul: 1.0 };
    }
    const v1 = V1_TOWER_MAP[tower];
    if (v1) {
      const rr = RR_CLIPS[v1.clipId];
      if (rr) {
        const r = picker.next(v1.clipId, rr) + 1;
        return { clipId: `${v1.clipId}.r${r}`, pitchRate: v1.pitchRate, gainMul: v1.gainMul };
      }
      const m = /^fire\.([^.]+)\.w\d$/.exec(v1.clipId);
      const count = m ? R6_RR_COUNTS[m[1]!] ?? 2 : 1;
      if (count > 1) {
        const r = picker.next(v1.clipId, count) + 1;
        return { clipId: `${v1.clipId}.r${r}`, pitchRate: v1.pitchRate, gainMul: v1.gainMul };
      }
      return { clipId: v1.clipId, pitchRate: v1.pitchRate, gainMul: v1.gainMul };
    }
  }

  if (sfx === 'correct') {
    const step = Math.max(1, Math.min(6, opts.correctStreak ?? 1));
    return { clipId: `quiz.correct.s${step}`, pitchRate: 1.0, gainMul: 1.0 };
  }
  if (sfx === 'wrong') return { clipId: 'quiz.wrong', pitchRate: 1.0, gainMul: 1.0 };
  if (sfx === 'skipped') return { clipId: 'quiz.skipped', pitchRate: 1.0, gainMul: 1.0 };
  if (sfx === 'burning') {
    const tier = (opts.correctStreak ?? 0) >= 6 ? 2 : 1;
    return { clipId: `quiz.burning.t${tier}`, pitchRate: 1.0, gainMul: 1.0 };
  }
  if (sfx === 'wave') return { clipId: 'wave.complete', pitchRate: 1.0, gainMul: 1.0 };
  if (sfx === 'towerUnlocked') return { clipId: 'tower.unlocked', pitchRate: 1.0, gainMul: 1.0 };
  if (sfx === 'towerStage') {
    return {
      clipId: opts.weaponPromoted ? 'tower.stage.weapon' : 'tower.stage.form',
      pitchRate: 1.0,
      gainMul: 1.0,
    };
  }

  const rrCount = RR_CLIPS[sfx];
  if (rrCount !== undefined) {
    const r = picker.next(sfx, rrCount) + 1;
    return { clipId: `${sfx}.r${r}`, pitchRate: 1.0, gainMul: 1.0 };
  }

  return { clipId: sfx, pitchRate: 1.0, gainMul: 1.0 };
}

function selectSpriteExt(): 'webm' | 'm4a' {
  if (typeof document === 'undefined') return 'm4a';
  try {
    const probe = document.createElement('audio');
    if (probe.canPlayType?.('audio/webm; codecs="opus"') !== '') return 'webm';
    if (probe.canPlayType?.('audio/ogg; codecs="opus"') !== '') return 'webm';
  } catch {
    // 무시
  }
  return 'm4a';
}

export class SfxSpritePlayer {
  private manifest: SfxSpriteManifest | null = null;
  private buffer: AudioBuffer | null = null;
  private loading: Promise<void> | null = null;
  private loadGen = 0;

  get isLoaded(): boolean {
    return this.manifest !== null && this.buffer !== null;
  }

  get clipCount(): number {
    return this.manifest ? Object.keys(this.manifest.clips).length : 0;
  }

  /** 브라우저 환경에서 1회 non-Range fetch로 스프라이트 JSON과 오디오 버퍼를 디코드한다. */
  ensureLoaded(baseUrl: string, ctx: AudioContext): Promise<void> {
    if (this.isLoaded) return Promise.resolve();
    if (this.loading) return this.loading;
    if (!baseUrl || typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
      return Promise.resolve();
    }

    const gen = this.loadGen;
    const ext = selectSpriteExt();
    this.loading = (async () => {
      try {
        const [metaRes, binRes] = await Promise.all([
          fetch(`${baseUrl}.json`, { credentials: 'same-origin' }),
          fetch(`${baseUrl}.${ext}`, { credentials: 'same-origin' }),
        ]);
        if (!metaRes.ok || !binRes.ok || this.loadGen !== gen) return;
        const meta = (await metaRes.json()) as SfxSpriteManifest;
        const raw = await binRes.arrayBuffer();
        if (this.loadGen !== gen) return;
        const decoded = await ctx.decodeAudioData(raw);
        if (this.loadGen !== gen) return;
        this.manifest = meta;
        this.buffer = decoded;
      } catch {
        // 스프라이트 미로드 시 WebAudio 합성 폴백을 자동 유지한다.
      } finally {
        this.loading = null;
      }
    })();

    return this.loading;
  }

  hasClip(clipId: string): boolean {
    return Boolean(this.manifest?.clips[clipId] && this.buffer);
  }

  /**
   * 스프라이트에서 단일 클립을 재생하고 즉시 중단 함수를 반환한다.
   * 버퍼가 아직 준비되지 않았으면 null을 반환해 호출자가 즉시 WebAudio 폴백으로 발음하게 한다.
   */
  play(
    ctx: AudioContext,
    clipId: string,
    bus: GainNode,
    opts: {
      readonly whenSec?: number;
      readonly gain?: number;
      readonly pitchRate?: number;
      readonly pan?: number;
      readonly enablePan?: boolean;
      readonly hpfHz?: number;
    } = {},
  ): { stop(): void; durationSec: number } | null {
    const entry = this.manifest?.clips[clipId];
    if (!entry || !this.buffer || typeof ctx.createBufferSource !== 'function') return null;

    const whenSec = opts.whenSec ?? ctx.currentTime;
    const rate = Math.max(0.5, Math.min(2.0, opts.pitchRate ?? 1.0));
    const gainVal = Math.max(0.0001, (opts.gain ?? 1.0) * (entry.baseGain ?? 1.0));
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    if (src.playbackRate) {
      src.playbackRate.setValueAtTime?.(rate, whenSec);
    }

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime?.(gainVal, whenSec);

    let tail: AudioNode = src;
    if (opts.hpfHz && typeof ctx.createBiquadFilter === 'function') {
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.setValueAtTime?.(opts.hpfHz, whenSec);
      tail.connect(hpf);
      tail = hpf;
    }

    tail.connect(gainNode);

    const panVal = opts.pan ?? 0;
    if (opts.enablePan && Math.abs(panVal) > 0.01 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime?.(panVal, whenSec);
      gainNode.connect(panner);
      panner.connect(bus);
    } else {
      gainNode.connect(bus);
    }

    const safeStart = Math.max(0, entry.startSec);
    const maxDur = Math.max(0.02, this.buffer.duration - safeStart);
    const playDur = Math.min(entry.durationSec, maxDur);
    src.start(whenSec, safeStart, playDur);

    return {
      durationSec: playDur / rate,
      stop: () => {
        try {
          src.stop();
        } catch {
          // 이미 끝난 경우 무시
        }
      },
    };
  }

  dispose(): void {
    this.loadGen++;
    this.buffer = null;
    this.manifest = null;
    this.loading = null;
  }
}
