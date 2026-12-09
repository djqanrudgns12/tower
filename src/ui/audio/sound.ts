import { resolveAudioBaseUrl, resolveSfxSpriteBaseUrl } from '../../application/audioEnv';
import type { DomainEvent, EngineTowerId } from '../../domain/engineTypes';
import { BgmEngine, type BgmSceneContext } from './bgmEngine';
import { resolveBgmTrackId, type AmbientId, type BgmTrackId } from './bgmManifest';
import { BgmStreamer, type BgmEngineMode } from './bgmStreamer';
import {
  DuckingEnvelopeController,
  rampParam,
  SidechainMerger,
  TAU_IN_EQ_SEC,
  TAU_IN_GAIN_SEC,
  TAU_OUT_EQ_SEC,
  TAU_OUT_GAIN_SEC,
  type ReadingFocusProfile,
  type ReadingFocusState,
  type SidechainEventKind,
} from './ducking';
import { unlockIosAudio, type IosUnlockHandle } from './iosUnlock';
import { AudioPrng, DeterministicVariationPicker } from './prng';
import { RESULT_FANFARE, type ResultFanfareKind } from './scales';
import { resolveSpriteClip, SfxSpritePlayer } from './sfxSprite';
import { RESULT_AFTERGLOW_DELAY_MS } from './smartAudioConfig';
import {
  panFromWorldX,
  SmartVoiceGovernor,
  type AreaImpactEvent,
  type FireLikeEvent,
} from './voiceGovernor';

// R6 V4 스마트 오디오 총괄 디렉터:
// 1) Cloudflare R2/로컬 스트리밍 2슬롯 크로스페이드 BGM + CC0 환경음 + 8초 Watchdog 0KB 비상 폴백
// 2) 111클립 SFX 오디오 스프라이트 + 결정론 라운드로빈 + 타워 X좌표 패닝 + 미로드 시 WebAudio 폴백
// 3) Reading-First 5단계 스펙트럼 카빙·사이드체인 + SmartVoiceGovernor 동적 밀도 감쇠·병합
// 4) 기존 PRD §11.5 계약(fire 4ch / total 8ch / sameFireMinGapMs 80ms / admit / sfxFor) 100% 보존

export interface AudioConfig {
  bgmVolume: number;
  sfxVolume: number;
  /** 발사음 동시 채널. */
  fireChannels: number;
  /** 전체 효과음 동시 채널. */
  sfxChannels: number;
  /** 같은 발사 종류의 최소 간격. */
  sameFireMinGapMs: number;
}

export type UiSfx =
  | 'ui.tap'
  | 'ui.toggle.on'
  | 'ui.toggle.off'
  | 'ui.sheet.open'
  | 'ui.sheet.close'
  | 'ui.page'
  | 'ui.card.known'
  | 'ui.blocked';

export type Sfx =
  | `fire.${EngineTowerId}`
  | 'impact.shell'
  | 'impact.aftershock'
  | 'impact.zone'
  | 'kill'
  | 'kill.elite'
  | 'kill.boss'
  | 'leak'
  | 'correct'
  | 'wrong'
  | 'skipped'
  | 'wave'
  | 'milestone'
  | 'burning'
  | 'towerStage'
  | 'towerUnlocked'
  | 'tower.build'
  | 'tower.upgrade'
  | 'tower.sell'
  | 'tower.undo'
  | 'relic.pick'
  | 'boss.skill.stance'
  | 'boss.skill.ward'
  | 'boss.skill.mend'
  | 'boss.skill.escort'
  | UiSfx
  | `result.${ResultFanfareKind}`;

const PRIORITY: Record<string, number> = {
  correct: 3,
  wrong: 3,
  leak: 3,
  burning: 3,
  'result.clear': 3,
  'result.newBest': 3,
  'result.defeat': 3,
  skipped: 2,
  wave: 2,
  milestone: 2,
  towerUnlocked: 2,
  towerStage: 2,
  'kill.boss': 2,
  'relic.pick': 2,
  'tower.build': 2,
  'tower.upgrade': 2,
  'tower.sell': 2,
  'tower.undo': 2,
  'kill.elite': 2,
  'impact.shell': 2,
  'boss.skill.stance': 2,
  'boss.skill.ward': 2,
  'boss.skill.mend': 2,
  'boss.skill.escort': 2,
  kill: 1,
  'impact.aftershock': 1,
  'impact.zone': 1,
  'ui.tap': 1,
  'ui.toggle.on': 1,
  'ui.toggle.off': 1,
  'ui.sheet.open': 1,
  'ui.sheet.close': 1,
  'ui.page': 1,
  'ui.card.known': 1,
  'ui.blocked': 1,
};
const priorityOf = (s: Sfx) => PRIORITY[s] ?? 0;

export interface Voice {
  sfx: Sfx;
  startMs: number;
  endMs: number;
  stop(): void;
}

/**
 * 채널 배정(순수 함수). 새 소리를 낼 수 있으면 비울 소리(없으면 null)를 돌려주고, 못 내면 false다.
 * 끝난 소리는 호출자가 미리 빼 둔다.
 */
export function admit(
  active: readonly Voice[],
  sfx: Sfx,
  nowMs: number,
  lastFire: ReadonlyMap<Sfx, number>,
  cfg: AudioConfig,
): Voice | null | false {
  const fire = sfx.startsWith('fire.');
  if (fire) {
    const last = lastFire.get(sfx);
    if (last !== undefined && nowMs - last < cfg.sameFireMinGapMs) return false;
    if (active.filter(v => v.sfx.startsWith('fire.')).length >= cfg.fireChannels) return false;
  }
  if (active.length < cfg.sfxChannels) return null;
  const victim = [...active]
    .filter(v => priorityOf(v.sfx) < priorityOf(sfx))
    .sort((a, b) => priorityOf(a.sfx) - priorityOf(b.sfx) || a.startMs - b.startMs)[0];
  return victim ?? false;
}

/** 사건 → 효과음. 화면에 보이는 결과를 따라갈 뿐 새 사건을 만들지 않는다. */
export function sfxFor(e: DomainEvent, bossEveryWaves: number): Sfx | null {
  switch (e.type) {
    case 'fire':
    case 'strike':
      return `fire.${e.towerType}`;
    case 'areaImpact':
      return `impact.${e.part}`;
    case 'kill':
      return e.kind === 'boss' ? 'kill.boss' : e.elite ? 'kill.elite' : 'kill';
    case 'leak':
      return 'leak';
    case 'answered':
      return e.result === 'correct' ? 'correct' : e.result === 'wrong' ? 'wrong' : 'skipped';
    case 'burning':
      return 'burning';
    case 'towerUnlocked':
      return 'towerUnlocked';
    case 'towerStage':
      return e.stage > 0 ? 'towerStage' : null;
    case 'towerBuilt':
      return 'tower.build';
    case 'towerUpgraded':
      return 'tower.upgrade';
    case 'towerSold':
      return 'tower.sell';
    case 'bossSkill':
      if (e.skill === 'iron_stance') return 'boss.skill.stance';
      if (e.skill === 'ward_layers') return 'boss.skill.ward';
      if (e.skill === 'snack_mend') return 'boss.skill.mend';
      if (e.skill === 'call_escort') return 'boss.skill.escort';
      return null;
    case 'relicPicked':
      return 'relic.pick';
    case 'draftPicked':
      return 'towerUnlocked';
    case 'auraGold':
      return 'ui.tap';
    case 'waveComplete':
      return 'wave';
    case 'phase':
      return e.phase === 'BATTLE' && e.wave % bossEveryWaves === 0 ? 'milestone' : null;
    default:
      return null;
  }
}

type Note = { f: number; t: number; d: number; type: OscillatorType; gain: number; to?: number };
type NoiseLayer = { t: number; d: number; gain: number; filter: BiquadFilterType; freq: number; Q?: number };

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;
const E6 = 1318.5;
const G6 = 1567.98;
const STREAK_PITCH_RATIOS = [1, 1.0595, 1.1225, 1.1892, 1.2599, 1.3348] as const;

/** 0KB/미로드 폴백용 효과음 악보(초 단위). */
const SCORE: Record<Sfx, readonly Note[]> = {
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

const NOISE_SCORE: Partial<Record<Sfx, NoiseLayer>> = {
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

const lengthOf = (notes: readonly Note[]) => Math.max(...notes.map(n => n.t + n.d));

function sidechainFor(sfx: Sfx): SidechainEventKind | null {
  if (sfx === 'correct') return 'correct';
  if (sfx === 'wrong') return 'wrong';
  if (sfx === 'leak') return 'leak';
  if (sfx === 'milestone') return 'milestone';
  if (sfx === 'burning') return 'burning';
  if (sfx === 'towerUnlocked') return 'towerUnlocked';
  if (sfx === 'kill.boss') return 'kill.boss';
  if (sfx.startsWith('result.')) return 'result';
  return null;
}

export interface AudioDiagSnapshot {
  readonly engineMode: BgmEngineMode;
  readonly activeTrackId: BgmTrackId | null;
  readonly ambientId: AmbientId | null;
  readonly spriteLoaded: boolean;
  readonly spriteClipCount: number;
  readonly readingFocus: ReadingFocusState;
  readonly bgmRunning: boolean;
  readonly activeVoiceCount: number;
  readonly watchdogCount: number;
  readonly errors: readonly string[];
}

export class SoundDirector {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private sfxFireBus: GainNode | null = null;
  private sfxFireLpf: BiquadFilterNode | null = null;
  private sfxFireDuckGain: GainNode | null = null;
  private sfxFireSidechainGain: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private bgmInput: GainNode | null = null;
  private bgmLpf: BiquadFilterNode | null = null;
  private bgmPresenceDip: BiquadFilterNode | null = null;
  private bgmDuckGain: GainNode | null = null;
  private bgmSidechainGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private voices: Voice[] = [];
  private lastFire = new Map<Sfx, number>();
  private readonly towerWeapons = new Map<number, number>();
  private readonly towerXCell = new Map<number, number>();
  private readonly bossEnemyIds = new Set<number>();
  private readonly bgmEngine = new BgmEngine();
  private readonly prng = new AudioPrng(0x9e3779b9);
  private readonly picker = new DeterministicVariationPicker(this.prng);
  private readonly ducking = new DuckingEnvelopeController();
  private readonly sidechain = new SidechainMerger();
  private readonly governor = new SmartVoiceGovernor();
  private readonly sprite = new SfxSpritePlayer();
  private readonly streamer: BgmStreamer;
  private readonly errors: string[] = [];

  private iosHandle: IosUnlockHandle | null = null;
  private duckingHoldTimer: ReturnType<typeof setTimeout> | null = null;
  private feedbackTimer: ReturnType<typeof setTimeout> | null = null;
  private afterglowTimer: ReturnType<typeof setTimeout> | null = null;
  private correctStreakCount = 0;
  private quality = 0;
  private enabled = true;
  private backgroundUnlocked = false;
  private paused = false;
  private hidden = false;
  private bgmVolume: number;
  private sfxVolume: number;
  private bgmTimer: ReturnType<typeof setInterval> | null = null;
  private bgmNext = 0;
  private previewStopTimer: ReturnType<typeof setTimeout> | null = null;
  private previewStops: Array<() => void> = [];
  private visibilityListener: (() => void) | null = null;

  constructor(
    private readonly cfg: AudioConfig,
    private readonly bossEveryWaves: number,
    private readonly create: () => AudioContext = () => new AudioContext(),
  ) {
    this.bgmVolume = cfg.bgmVolume;
    this.sfxVolume = cfg.sfxVolume;
    this.streamer = new BgmStreamer(resolveAudioBaseUrl(), {
      onFallback: reason => {
        if (!reason.includes('WATCHDOG')) this.errors.push(reason);
        if (this.ctx && this.enabled && !this.paused && !this.hidden && this.backgroundUnlocked) {
          this.startBgm();
        }
      },
      onError: message => {
        this.errors.push(message);
      },
    });
    this.registerDiagHook(true);
  }

  private registerDiagHook(onlyIfUnset = false): void {
    if (typeof window === 'undefined') return;
    const win = window as Window & { __VOCA_AUDIO_DIAG__?: () => AudioDiagSnapshot };
    if (onlyIfUnset && win.__VOCA_AUDIO_DIAG__) return;
    win.__VOCA_AUDIO_DIAG__ = () => this.diagSnapshot();
  }

  /** 현재 퀴즈 연속 정답 단계(테스트·검증 조회용). */
  get correctStreak(): number {
    return this.correctStreakCount;
  }
  get hasCompressor(): boolean {
    return this.compressor !== null;
  }
  get sceneContext(): Readonly<BgmSceneContext> {
    return this.bgmEngine.currentContext;
  }
  get activeVoices(): readonly Voice[] {
    return this.voices;
  }
  get bgmRunning(): boolean {
    return this.bgmTimer !== null || (this.streamer.canStream && this.streamer.currentTrackId !== null);
  }

  diagSnapshot(): AudioDiagSnapshot {
    return {
      engineMode: this.streamer.engineMode,
      activeTrackId: this.streamer.currentTrackId,
      ambientId: this.streamer.currentAmbientId,
      spriteLoaded: this.sprite.isLoaded,
      spriteClipCount: this.sprite.clipCount,
      readingFocus: this.ducking.state.applied,
      bgmRunning: this.bgmRunning,
      activeVoiceCount: this.voices.length,
      watchdogCount: this.streamer.watchdogsTriggered,
      errors: [...this.errors],
    };
  }

  private ensureContext(): boolean {
    if (this.ctx) return true;
    try {
      const ctx = this.create();
      this.ctx = ctx;

      const sfxBus = ctx.createGain();
      const bgmBus = ctx.createGain();
      sfxBus.gain.value = this.sfxVolume;
      bgmBus.gain.value = this.bgmVolume;
      this.sfxBus = sfxBus;
      this.bgmBus = bgmBus;

      const bgmInput = ctx.createGain();
      const bgmDuckGain = ctx.createGain();
      const bgmSidechainGain = ctx.createGain();
      const ambientBus = ctx.createGain();
      const sfxFireBus = ctx.createGain();
      const sfxFireDuckGain = ctx.createGain();
      const sfxFireSidechainGain = ctx.createGain();

      bgmInput.gain.value = 1;
      bgmDuckGain.gain.value = 1;
      bgmSidechainGain.gain.value = 1;
      ambientBus.gain.value = 1;
      sfxFireBus.gain.value = 1;
      sfxFireDuckGain.gain.value = 1;
      sfxFireSidechainGain.gain.value = 1;

      this.bgmInput = bgmInput;
      this.bgmDuckGain = bgmDuckGain;
      this.bgmSidechainGain = bgmSidechainGain;
      this.sfxFireBus = sfxFireBus;
      this.sfxFireDuckGain = sfxFireDuckGain;
      this.sfxFireSidechainGain = sfxFireSidechainGain;

      // 마스터 출력부 구성 (De-Harsh + DynamicsCompressor + Safety Trim)
      let masterSink: AudioNode = ctx.destination;
      if (typeof ctx.createDynamicsCompressor === 'function') {
        const trim = ctx.createGain();
        trim.gain.value = 0.92;
        trim.connect(ctx.destination);

        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 12;
        comp.ratio.value = 6;
        comp.attack.value = 0.005;
        comp.release.value = 0.18;
        comp.connect(trim);
        this.compressor = comp;
        masterSink = comp;
      } else {
        this.compressor = null;
      }

      if (typeof ctx.createBiquadFilter === 'function') {
        const deHarsh = ctx.createBiquadFilter();
        deHarsh.type = 'highshelf';
        deHarsh.frequency.value = 6500;
        if (deHarsh.gain) deHarsh.gain.value = -2.5;
        deHarsh.connect(masterSink);
        masterSink = deHarsh;

        const bgmLpf = ctx.createBiquadFilter();
        bgmLpf.type = 'lowpass';
        bgmLpf.frequency.value = 18000;
        if (bgmLpf.Q) bgmLpf.Q.value = 0.707;

        const bgmDip = ctx.createBiquadFilter();
        bgmDip.type = 'peaking';
        bgmDip.frequency.value = 2600;
        if (bgmDip.Q) bgmDip.Q.value = 1.1;
        if (bgmDip.gain) bgmDip.gain.value = 0;

        bgmInput.connect(bgmLpf);
        bgmLpf.connect(bgmDip);
        bgmDip.connect(bgmDuckGain);
        this.bgmLpf = bgmLpf;
        this.bgmPresenceDip = bgmDip;

        const fireLpf = ctx.createBiquadFilter();
        fireLpf.type = 'lowpass';
        fireLpf.frequency.value = 18000;
        if (fireLpf.Q) fireLpf.Q.value = 0.707;

        sfxFireBus.connect(fireLpf);
        fireLpf.connect(sfxFireDuckGain);
        this.sfxFireLpf = fireLpf;
      } else {
        bgmInput.connect(bgmDuckGain);
        sfxFireBus.connect(sfxFireDuckGain);
        this.bgmLpf = null;
        this.bgmPresenceDip = null;
        this.sfxFireLpf = null;
      }

      bgmDuckGain.connect(bgmSidechainGain);
      bgmSidechainGain.connect(bgmBus);
      bgmBus.connect(masterSink);

      ambientBus.connect(bgmDuckGain);

      sfxFireDuckGain.connect(sfxFireSidechainGain);
      sfxFireSidechainGain.connect(sfxBus);
      sfxBus.connect(masterSink);

      this.streamer.init(ctx, bgmInput, ambientBus);
      void this.sprite.ensureLoaded(resolveSfxSpriteBaseUrl(), ctx);
      this.attachVisibility();
      if (this.ducking.state.applied !== 'none') {
        this.applyDuckingNodes(this.ducking.profile, 'in', true);
      }
      return true;
    } catch (err) {
      this.errors.push(err instanceof Error ? err.message : 'AUDIO_CONTEXT_INIT_FAILED');
      this.ctx = null;
      this.sfxBus = null;
      this.sfxFireBus = null;
      this.bgmBus = null;
      this.bgmInput = null;
      this.compressor = null;
      return false;
    }
  }

  private attachVisibility(): void {
    if (this.visibilityListener || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    this.hidden = document.visibilityState === 'hidden';
    const onChange = () => {
      this.hidden = document.visibilityState === 'hidden';
      this.sync();
    };
    document.addEventListener('visibilitychange', onChange);
    this.visibilityListener = () => document.removeEventListener('visibilitychange', onChange);
  }

  /** 첫 사용자 입력에서 부른다. 만들 수 없으면 무음으로 둔다. */
  unlock(): void {
    this.registerDiagHook();
    this.backgroundUnlocked = true;
    if (!this.ensureContext() || !this.ctx) return;
    if (!this.iosHandle) {
      this.iosHandle = unlockIosAudio(this.ctx, () => this.sync());
    }
    this.streamer.primeOnGesture();
    this.sync();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) {
      this.stopPreview();
      this.cancelAfterglow();
    }
    this.sync();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.stopPreview();
    this.sync();
  }

  setQuality(quality: number): void {
    this.quality = Math.max(0, Math.floor(quality));
    this.bgmEngine.setQuality(this.quality);
    this.streamer.setQuality(this.quality);
  }

  /** 타워의 전장 X좌표를 동기화해 스테레오 패닝(±0.42)을 계산한다. */
  syncTowerPositions(
    towers: ReadonlyArray<{ id: number; slotId: string }>,
    slots: ReadonlyArray<{ id: string; x: number }>,
  ): void {
    const slotX = new Map<string, number>();
    for (const s of slots) slotX.set(s.id, s.x);
    this.towerXCell.clear();
    for (const t of towers) {
      const x = slotX.get(t.slotId);
      if (x !== undefined) this.towerXCell.set(t.id, x);
    }
  }

  /** 어휘 집중 상태를 수동 설정한다(전투/모달/복습 등). */
  setReadingFocus(next: ReadingFocusState): void {
    const nowMs = (this.ctx?.currentTime ?? 0) * 1000;
    const res = this.ducking.request(next, nowMs);
    if (res.changed) {
      this.clearDuckingHoldTimer();
      this.applyDuckingNodes(res.profile, res.direction);
      return;
    }
    const snap = this.ducking.state;
    if (snap.holdUntilMs > nowMs && typeof window !== 'undefined') {
      this.clearDuckingHoldTimer();
      const delay = Math.max(10, Math.ceil(snap.holdUntilMs - nowMs));
      this.duckingHoldTimer = setTimeout(() => {
        this.duckingHoldTimer = null;
        const done = this.ducking.tick((this.ctx?.currentTime ?? 0) * 1000 + delay);
        if (done.changed) this.applyDuckingNodes(done.profile, done.direction);
      }, delay);
    }
  }

  /** 전장 국면·바이옴 변화 알림(오디오 국면 전환). */
  setSceneContext(patch: Partial<BgmSceneContext>): void {
    this.registerDiagHook();
    const prev = this.bgmEngine.currentContext;
    const nextChapter =
      patch.chapterIndex !== undefined
        ? patch.chapterIndex
        : patch.wave !== undefined
          ? Math.min(9, Math.floor((Math.max(1, patch.wave) - 1) / 5))
          : prev.chapterIndex;

    const mergedPatch: Partial<BgmSceneContext> = {
      ...patch,
      ...(nextChapter !== undefined ? { chapterIndex: nextChapter } : {}),
    };

    this.bgmEngine.setContext(mergedPatch, this.ctx?.currentTime ?? 0);
    const cur = this.bgmEngine.currentContext;

    if (patch.readingFocus !== undefined) {
      this.setReadingFocus(patch.readingFocus);
    } else if (patch.phase === 'PREP_QUIZ') {
      this.setReadingFocus('prep');
    } else if (patch.phase === 'BUILD' || patch.phase === 'RESULT') {
      this.setReadingFocus('none');
    } else if (patch.phase === 'BATTLE' && this.ducking.state.applied === 'prep') {
      this.setReadingFocus('none');
    }

    if (patch.phase === 'RESULT') {
      this.stopBgm();
      this.streamer.setBurning(false);
    } else if (patch.phase) {
      this.cancelAfterglow();
    }

    if (patch.isBurning !== undefined) {
      this.streamer.setBurning(cur.isBurning && (cur.phase === 'BATTLE' || cur.phase === 'BOSS'));
    }

    if (this.ctx && this.backgroundUnlocked) {
      this.sync();
    }
  }

  /** 배경 음악·효과음 크기를 즉시 갱신한다(설정 모달·전투 중 공통). */
  setVolumes(bgmVolume: number, sfxVolume: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, bgmVolume));
    this.sfxVolume = Math.max(0, Math.min(1, sfxVolume));
    if (this.bgmBus) this.bgmBus.gain.value = this.bgmVolume;
    if (this.sfxBus) this.sfxBus.gain.value = this.sfxVolume;
  }

  /** 설정 모달의 효과음 미리 듣기. */
  preview(sfx: Sfx): void {
    if (!this.enabled) return;
    if (!this.ensureContext() || !this.ctx || !this.sfxBus) return;
    void this.ctx.resume?.().catch(() => undefined);
    this.play(sfx);
  }

  /** 전역 UI 상호작용음 재생(버튼·토글·모달·페이지 넘김 등). */
  playUi(sfx: UiSfx): void {
    if (!this.enabled || this.hidden) return;
    if (!this.ensureContext() || !this.ctx || !this.sfxBus) return;
    void this.ctx.resume?.().catch(() => undefined);
    this.play(sfx);
  }

  /** 전액 환불 되돌리기 전용 효과음. */
  playUndo(): void {
    if (!this.enabled || this.paused || this.hidden) return;
    if (!this.ensureContext() || !this.ctx || !this.sfxBus) return;
    this.play('tower.undo');
  }

  /** 설정 모달에서 현재 바이옴 배경 선율을 짧게 미리 듣는다(기존 bgmEngine 상태를 덮어쓰지 않음). */
  previewBgm(durationMs = 1600): void {
    if (!this.enabled) return;
    if (!this.ensureContext() || !this.ctx || !this.bgmBus) return;
    void this.ctx.resume?.().catch(() => undefined);
    this.stopPreview();

    if (this.streamer.canStream && this.bgmInput) {
      const trackId = resolveBgmTrackId({
        biome: this.bgmEngine.currentContext.biome,
        phase: 'BATTLE',
        isBossWave: false,
        isBurning: false,
        screen: 'game',
        wave: 1,
        chapterIndex: 0,
      });
      if (trackId && this.streamer.previewTrack(this.ctx, trackId, this.bgmInput, Math.max(durationMs, 2600))) {
        return;
      }
    }

    const previewEngine = new BgmEngine();
    previewEngine.setContextImmediate({
      biome: this.bgmEngine.currentContext.biome,
      phase: 'BATTLE',
      isBossWave: false,
      isBurning: false,
    });
    const t0 = this.ctx.currentTime;
    const step = previewEngine.stepDurationSec();
    const targetBus = this.bgmInput ?? this.bgmBus;
    for (let i = 0; i < 3; i++) {
      previewEngine.scheduleStep(
        t0 + i * step,
        targetBus,
        (n, at, bus) => {
          this.previewStops.push(this.tone(n, at, bus));
        },
        (gain, freq, d, filter, at, bus) => {
          const stop = this.noise({ t: 0, d, gain, filter, freq, Q: 1.0 }, 1, at, bus);
          if (stop) this.previewStops.push(stop);
        },
      );
    }
    this.previewStopTimer = setTimeout(() => {
      this.previewStopTimer = null;
      this.stopPreview();
    }, durationMs);
  }

  /** 결과 화면 3종 팡파르(clear · newBest · defeat)를 BGM 정지 직후 안전하게 울린다. */
  playResultFanfare(kind: ResultFanfareKind): void {
    this.setSceneContext({ phase: 'RESULT', resultKind: kind });
    this.stopPreview();
    if (!this.enabled || this.hidden) return;
    if (!this.ensureContext() || !this.ctx || !this.sfxBus) return;
    void this.ctx.resume?.().catch(() => undefined);
    this.play(`result.${kind}`);

    if (this.streamer.canStream) {
      this.cancelAfterglow();
      this.afterglowTimer = setTimeout(() => {
        this.afterglowTimer = null;
        if (!this.enabled || this.hidden || !this.ctx) return;
        this.streamer.syncContext(
          this.ctx,
          {
            ...this.bgmEngine.currentContext,
            screen: 'result_afterglow',
            phase: 'BUILD',
            resultKind: kind,
          },
          true,
        );
      }, RESULT_AFTERGLOW_DELAY_MS);
    }
  }

  private cancelAfterglow(): void {
    if (this.afterglowTimer) {
      clearTimeout(this.afterglowTimer);
      this.afterglowTimer = null;
    }
  }

  private clearDuckingHoldTimer(): void {
    if (this.duckingHoldTimer) {
      clearTimeout(this.duckingHoldTimer);
      this.duckingHoldTimer = null;
    }
  }

  private clearFeedbackTimer(): void {
    if (this.feedbackTimer) {
      clearTimeout(this.feedbackTimer);
      this.feedbackTimer = null;
    }
  }

  private stopPreview(): void {
    if (this.previewStopTimer) {
      clearTimeout(this.previewStopTimer);
      this.previewStopTimer = null;
    }
    this.streamer.stopPreview();
    for (const stop of this.previewStops) stop();
    this.previewStops = [];
  }

  /** 한 판 종료 후 다음 판을 위한 휘발 상태만 초기화한다(전역 AudioContext 유지). */
  clearRunState(): void {
    this.towerWeapons.clear();
    this.towerXCell.clear();
    this.bossEnemyIds.clear();
    this.governor.reset();
    this.ducking.reset();
    this.sidechain.reset();
    this.correctStreakCount = 0;
    this.clearFeedbackTimer();
    this.clearDuckingHoldTimer();
    this.cancelAfterglow();
  }

  /** 소리를 낼 수 있는 상태(켜짐·정지 아님·준비됨)에서만 효과음을 낸다. */
  handle(events: readonly DomainEvent[]): void {
    if (!this.ctx || !this.enabled || this.paused || this.hidden) return;
    const nowMs = this.ctx.currentTime * 1000;

    // 틱 내 선행 컨텍스트 수집 (웨이브·보스·타워 진화·업그레이드 억제·집중 상태)
    const stagedTowers = new Set<number>();
    const fireEvents: FireLikeEvent[] = [];
    const areaImpacts: AreaImpactEvent[] = [];
    const otherEvents: DomainEvent[] = [];

    for (const e of events) {
      if (e.type === 'phase') {
        const ch = Math.min(9, Math.floor((Math.max(1, e.wave) - 1) / 5));
        this.bgmEngine.setContext({ wave: e.wave, chapterIndex: ch }, this.ctx.currentTime);
      } else if (e.type === 'spawn' && e.kind === 'boss') {
        this.bossEnemyIds.add(e.enemyId);
      } else if (e.type === 'kill' && e.kind === 'boss') {
        this.bossEnemyIds.delete(e.enemyId);
      } else if (e.type === 'towerSold') {
        this.towerWeapons.delete(e.towerId);
        this.towerXCell.delete(e.towerId);
      } else if (e.type === 'towerBuilt') {
        this.governor.markTowerFresh(e.towerId, nowMs);
      } else if (e.type === 'towerStage' && e.stage > 0) {
        stagedTowers.add(e.towerId);
        this.governor.markTowerFresh(e.towerId, nowMs);
      } else if (e.type === 'encounter' && this.bgmEngine.currentContext.phase === 'BATTLE') {
        this.clearFeedbackTimer();
        this.setReadingFocus('battle_quiz');
      }

      if (e.type === 'fire' || e.type === 'strike') {
        fireEvents.push(e);
      } else if (e.type === 'areaImpact') {
        areaImpacts.push(e);
      } else {
        otherEvents.push(e);
      }
    }

    // 1) 일반 도메인 이벤트 우선 처리 (정답/오답/누출/버닝/진화/보스/처치 등)
    for (const e of otherEvents) {
      let weaponPromoted = false;
      if (e.type === 'towerStage') {
        const hadPrev = this.towerWeapons.has(e.towerId);
        const prevW = this.towerWeapons.get(e.towerId) ?? 0;
        const nextW = Math.max(0, Math.min(3, e.weapon - 1));
        this.towerWeapons.set(e.towerId, nextW);
        weaponPromoted = hadPrev && nextW > prevW;
      } else if (e.type === 'towerUpgraded' && stagedTowers.has(e.towerId)) {
        continue;
      } else if (e.type === 'answered') {
        if (e.result === 'correct') this.correctStreakCount = Math.min(5, this.correctStreakCount + 1);
        else this.correctStreakCount = 0;

        if (this.bgmEngine.currentContext.phase === 'BATTLE') {
          this.setReadingFocus('battle_feedback');
          if (typeof window !== 'undefined') {
            this.clearFeedbackTimer();
            this.feedbackTimer = setTimeout(() => {
              this.feedbackTimer = null;
              if (this.ducking.state.applied === 'battle_feedback') {
                this.setReadingFocus('none');
              }
            }, 4000);
          }
        }
      }

      const sfx = sfxFor(e, this.bossEveryWaves);
      if (!sfx) continue;

      let pitchScale = 1;
      if (sfx === 'correct') {
        pitchScale = STREAK_PITCH_RATIOS[Math.max(0, this.correctStreakCount - 1)] ?? 1;
      }
      const pan =
        e.type === 'kill'
          ? panFromWorldX(e.x)
          : e.type === 'towerBuilt' || e.type === 'towerUpgraded' || e.type === 'towerSold' || e.type === 'towerStage'
            ? panFromWorldX(
                this.towerXCell.has(e.towerId) ? (this.towerXCell.get(e.towerId)! + 0.5) * 1000 : undefined,
              )
            : 0;
      const gainMul = sfx === 'ui.tap' ? 0.45 : 1;

      this.play(sfx, pitchScale, {
        pan,
        gainScale: gainMul,
        weaponPromoted,
      });
    }

    // 2) areaImpact 중복 폭발 병합 처리
    const mergedImpacts = this.governor.mergeAreaImpacts(areaImpacts, nowMs, this.ducking.state.applied);
    for (const imp of mergedImpacts) {
      this.play(`impact.${imp.part}`, 1, {
        pan: imp.pan,
        gainScale: imp.gainScale,
      });
    }

    // 3) 발사/타격 이벤트 동적 밀도 제어 처리
    if (fireEvents.length > 0) {
      const activeFireCount = this.voices.filter(v => v.endMs > nowMs && v.sfx.startsWith('fire.')).length;
      const planned = this.governor.planFires(fireEvents, {
        nowMs,
        activeFireCount: Math.max(1, activeFireCount),
        readingFocus: this.ducking.state.applied,
        bossEnemyIds: this.bossEnemyIds,
        isBossWave: this.bgmEngine.currentContext.isBossWave,
        towerWeapons: this.towerWeapons,
        towerFreshUntilMs: this.governor.freshMap,
        towerXCell: this.towerXCell,
        sameFireMinGapMs: this.cfg.sameFireMinGapMs,
      });

      for (const item of planned) {
        const e = item.event;
        const sfx = sfxFor(e, this.bossEveryWaves);
        if (!sfx) continue;
        this.governor.recordFireRequest(nowMs);
        const weaponIdx = this.towerWeapons.get(e.towerId) ?? 0;
        const jitter = 1 + (this.prng.nextFloat() * 2 - 1) * 0.035;
        const pitchScale = (1 + weaponIdx * 0.05) * jitter;
        const accepted = this.play(sfx, pitchScale, {
          pan: item.pan,
          gainScale: item.gainScale,
          delayOffsetSec: item.delayOffsetSec,
          weaponIdx,
          effectiveMinGapMs: item.effectiveMinGapMs,
        });
        // cryo W-IV 2차 에코(300ms 후 -4.5dB + HPF 1.8kHz)
        if (accepted && e.towerType === 'cryo' && weaponIdx >= 3 && this.sprite.isLoaded) {
          this.playSpriteOnly('fire.cryo', {
            whenOffsetSec: 0.3,
            gainScale: item.gainScale * 0.6,
            pan: item.pan,
            hpfHz: 1800,
            weaponIdx,
          });
        }
      }
    }
  }

  dispose(): void {
    this.stopBgm();
    this.stopPreview();
    this.clearDuckingHoldTimer();
    this.clearFeedbackTimer();
    this.cancelAfterglow();
    this.visibilityListener?.();
    this.visibilityListener = null;
    this.iosHandle?.dispose();
    this.iosHandle = null;
    this.streamer.dispose();
    this.sprite.dispose();
    for (const v of this.voices) v.stop();
    this.voices = [];
    this.noiseBuffer = null;
    this.compressor = null;
    this.sfxBus = null;
    this.sfxFireBus = null;
    this.sfxFireLpf = null;
    this.sfxFireDuckGain = null;
    this.sfxFireSidechainGain = null;
    this.bgmBus = null;
    this.bgmInput = null;
    this.bgmLpf = null;
    this.bgmPresenceDip = null;
    this.bgmDuckGain = null;
    this.bgmSidechainGain = null;
    this.towerWeapons.clear();
    this.towerXCell.clear();
    this.bossEnemyIds.clear();
    this.governor.reset();
    this.ducking.reset();
    this.sidechain.reset();
    this.correctStreakCount = 0;
    void this.ctx?.close?.().catch(() => undefined);
    this.ctx = null;
  }

  private applyDuckingNodes(
    profile: ReadingFocusProfile,
    direction: 'in' | 'out',
    immediate = false,
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const tauGain = immediate ? 0.001 : direction === 'in' ? TAU_IN_GAIN_SEC : TAU_OUT_GAIN_SEC;
    const tauEq = immediate ? 0.001 : direction === 'in' ? TAU_IN_EQ_SEC : TAU_OUT_EQ_SEC;
    rampParam(this.bgmDuckGain?.gain, profile.bgmGain, now, tauGain);
    rampParam(this.bgmLpf?.frequency, profile.bgmLpfHz, now, tauEq);
    rampParam(this.bgmPresenceDip?.gain, profile.presenceDipDb, now, tauEq);
    rampParam(this.sfxFireDuckGain?.gain, profile.fireSfxGain, now, tauGain);
    rampParam(this.sfxFireLpf?.frequency, profile.fireSfxLpfHz, now, tauEq);
  }

  private triggerSidechain(kind: SidechainEventKind): void {
    if (!this.ctx) return;
    const nowSec = this.ctx.currentTime;
    const nowMs = nowSec * 1000;
    const merged = this.sidechain.trigger(kind, nowMs);
    const atkTau = Math.max(0.005, merged.attackMs / 3000);
    rampParam(this.bgmSidechainGain?.gain, merged.bgmDuckGain, nowSec, atkTau);
    rampParam(this.sfxFireSidechainGain?.gain, merged.fireDuckGain, nowSec, atkTau);
    if (kind !== 'result') {
      const releaseAtSec = merged.holdUntilMs / 1000;
      this.bgmSidechainGain?.gain.setTargetAtTime?.(1.0, releaseAtSec, merged.releaseTauSec);
      this.sfxFireSidechainGain?.gain.setTargetAtTime?.(1.0, releaseAtSec, merged.releaseTauSec);
    }
  }

  private playSpriteOnly(
    sfx: Sfx,
    opts: {
      readonly whenOffsetSec: number;
      readonly gainScale: number;
      readonly pan: number;
      readonly hpfHz?: number;
      readonly weaponIdx?: number;
    },
  ): void {
    if (!this.ctx || !this.sfxFireBus) return;
    const resolved = resolveSpriteClip(sfx, this.picker, {
      weaponIdx: opts.weaponIdx ?? 0,
      correctStreak: this.correctStreakCount,
    });
    const played = this.sprite.play(this.ctx, resolved.clipId, this.sfxFireBus, {
      whenSec: this.ctx.currentTime + opts.whenOffsetSec,
      gain: opts.gainScale * resolved.gainMul,
      pitchRate: resolved.pitchRate,
      pan: opts.pan,
      enablePan: this.quality < 2,
      ...(opts.hpfHz !== undefined ? { hpfHz: opts.hpfHz } : {}),
    });
    if (played) {
      const startMs = this.ctx.currentTime * 1000 + opts.whenOffsetSec * 1000;
      this.voices.push({ sfx, startMs, endMs: startMs + played.durationSec * 1000, stop: played.stop });
    }
  }

  private play(
    sfx: Sfx,
    pitchScale = 1,
    opts: {
      readonly pan?: number;
      readonly gainScale?: number;
      readonly delayOffsetSec?: number;
      readonly weaponIdx?: number;
      readonly weaponPromoted?: boolean;
      readonly effectiveMinGapMs?: number;
    } = {},
  ): boolean {
    const ctx = this.ctx!;
    const nowMs = ctx.currentTime * 1000;
    this.voices = this.voices.filter(v => v.endMs > nowMs);

    const cfgForAdmit: AudioConfig =
      opts.effectiveMinGapMs !== undefined && opts.effectiveMinGapMs !== this.cfg.sameFireMinGapMs
        ? { ...this.cfg, sameFireMinGapMs: opts.effectiveMinGapMs }
        : this.cfg;

    const slot = admit(this.voices, sfx, nowMs, this.lastFire, cfgForAdmit);
    if (slot === false) return false;
    if (slot) {
      slot.stop();
      this.voices = this.voices.filter(v => v !== slot);
    }
    if (sfx.startsWith('fire.')) this.lastFire.set(sfx, nowMs);

    const sc = sidechainFor(sfx);
    if (sc) this.triggerSidechain(sc);

    const isFireBus = sfx.startsWith('fire.') || sfx.startsWith('impact.');
    const targetBus = (isFireBus ? this.sfxFireBus : this.sfxBus) ?? this.sfxBus!;
    const whenSec = ctx.currentTime + (opts.delayOffsetSec ?? 0);
    const gainScale = opts.gainScale ?? 1.0;

    // 1순위: 로드된 111클립 SFX 스프라이트 재생
    if (this.sprite.isLoaded) {
      const resolved = resolveSpriteClip(sfx, this.picker, {
        weaponIdx: opts.weaponIdx ?? 0,
        correctStreak: this.correctStreakCount,
        ...(opts.weaponPromoted !== undefined ? { weaponPromoted: opts.weaponPromoted } : {}),
      });
      const jitter = sfx.startsWith('fire.') ? 1 + (this.prng.nextFloat() * 2 - 1) * 0.022 : 1;
      const spritePlay = this.sprite.play(ctx, resolved.clipId, targetBus, {
        whenSec,
        gain: gainScale * resolved.gainMul,
        pitchRate: resolved.pitchRate * jitter * (sfx === 'correct' ? pitchScale : 1),
        pan: opts.pan ?? 0,
        enablePan: this.quality < 2,
      });
      if (spritePlay) {
        const startMs = whenSec * 1000;
        this.voices.push({
          sfx,
          startMs,
          endMs: startMs + spritePlay.durationSec * 1000,
          stop: spritePlay.stop,
        });
        return true;
      }
    }

    // 2순위(폴백/테스트 환경): WebAudio 즉시 합성 재생
    const notes = SCORE[sfx];
    const stops = notes.map(n =>
      this.tone(
        {
          ...n,
          gain: n.gain * gainScale,
          f: n.f * pitchScale,
          ...(n.to !== undefined ? { to: n.to * pitchScale } : {}),
        },
        whenSec,
        targetBus,
      ),
    );
    const noiseLayer = NOISE_SCORE[sfx];
    if (noiseLayer) {
      const stopNoise = this.noise(
        { ...noiseLayer, gain: noiseLayer.gain * gainScale },
        pitchScale,
        whenSec,
        targetBus,
      );
      if (stopNoise) stops.push(stopNoise);
    }
    this.voices.push({
      sfx,
      startMs: whenSec * 1000,
      endMs: whenSec * 1000 + lengthOf(notes) * 1000,
      stop: () => stops.forEach(s => s()),
    });
    return true;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) return this.noiseBuffer;
    if (typeof ctx.createBuffer !== 'function') return null;
    const rate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.floor(rate * 0.35));
    const buf = ctx.createBuffer(1, length, rate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < length; i++) ch[i] = this.prng.nextFloat() * 2 - 1;
    this.noiseBuffer = buf;
    return buf;
  }

  private noise(n: NoiseLayer, pitchScale: number, at: number, bus: GainNode): (() => void) | null {
    const ctx = this.ctx!;
    if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createBiquadFilter !== 'function') return null;
    const buf = this.ensureNoiseBuffer(ctx);
    if (!buf) return null;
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
  private tone(n: Note, at: number, bus: GainNode): () => void {
    const ctx = this.ctx!;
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

  /** 켜짐·정지·숨김 상태를 맞춘다. 배경 선율 타이머는 하나만 둔다. */
  private sync(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const audible = this.enabled && !this.paused && !this.hidden;
    if (audible) {
      void ctx.resume?.().catch(() => undefined);
      if (this.backgroundUnlocked) {
        if (this.streamer.canStream) {
          this.stopBgmTimerOnly();
          this.streamer.syncContext(ctx, this.bgmEngine.currentContext, true);
        } else {
          this.startBgm();
        }
      }
    } else {
      this.stopBgm();
      for (const v of this.voices) v.stop();
      this.voices = [];
      if (this.paused || this.hidden) void ctx.suspend?.().catch(() => undefined);
    }
  }

  private startBgm(): void {
    if (this.bgmTimer || !this.ctx || !this.bgmBus) return;
    if (this.bgmEngine.currentContext.phase === 'RESULT') return;
    const targetBus = this.bgmInput ?? this.bgmBus;
    this.bgmNext = this.ctx.currentTime + 0.1;
    const schedule = () => {
      const ctx = this.ctx;
      if (!ctx || !targetBus) return;
      if (this.bgmNext < ctx.currentTime - 0.1) {
        this.bgmNext = ctx.currentTime + 0.05;
      }
      let steps = 0;
      while (this.bgmNext < ctx.currentTime + 0.6 && steps < 4) {
        steps++;
        const step = this.bgmEngine.stepDurationSec();
        this.bgmEngine.scheduleStep(
          this.bgmNext,
          targetBus,
          (n, at, bus) => {
            this.tone(n, at, bus);
          },
          (gain, freq, d, filter, at, bus) => {
            this.noise({ t: 0, d, gain, filter, freq, Q: 1.0 }, 1, at, bus);
          },
        );
        this.bgmNext += step;
      }
    };
    schedule();
    this.bgmTimer = setInterval(schedule, 200);
  }

  private stopBgmTimerOnly(): void {
    if (this.bgmTimer) clearInterval(this.bgmTimer);
    this.bgmTimer = null;
  }

  private stopBgm(): void {
    this.stopBgmTimerOnly();
    if (this.ctx) {
      this.streamer.syncContext(this.ctx, { ...this.bgmEngine.currentContext, phase: 'RESULT' }, false);
    } else {
      this.streamer.pause();
    }
  }
}
