import {
  AMBIENT_TRACKS,
  BGM_TRACKS,
  resolveAmbientId,
  resolveBgmTrackId,
  type AmbientId,
  type BgmResolveContext,
  type BgmTrackId,
} from './bgmManifest';
import {
  BURNING_PLAYBACK_RATE,
  CROSSFADE_BOSS_SEC,
  CROSSFADE_NORMAL_SEC,
  CROSSFADE_RESULT_SEC,
  HYSTERESIS_MS,
  WATCHDOG_TIMEOUT_MS,
} from './smartAudioConfig';

export type BgmEngineMode = 'stream' | 'synth_fallback';

interface DeckSlot {
  readonly audio: HTMLAudioElement;
  readonly gain: GainNode;
  readonly source: MediaElementAudioSourceNode;
  trackId: BgmTrackId | null;
}

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const EQUAL_POWER_SAMPLES = 32;

function equalPowerCurve(fadeIn: boolean): Float32Array {
  const arr = new Float32Array(EQUAL_POWER_SAMPLES);
  for (let i = 0; i < EQUAL_POWER_SAMPLES; i++) {
    const p = i / (EQUAL_POWER_SAMPLES - 1);
    arr[i] = fadeIn ? Math.sin((Math.PI * 0.5) * p) : Math.cos((Math.PI * 0.5) * p);
  }
  return arr;
}

const CURVE_IN = equalPowerCurve(true);
const CURVE_OUT = equalPowerCurve(false);

function setGainCurve(gainNode: GainNode, fadeIn: boolean, nowSec: number, durSec: number): void {
  const g = gainNode.gain as AudioParam & {
    setValueCurveAtTime?(values: Float32Array, startTime: number, duration: number): void;
  };
  g.cancelScheduledValues?.(nowSec);
  if (typeof g.setValueCurveAtTime === 'function' && durSec > 0.02) {
    g.setValueAtTime?.(fadeIn ? 0.0001 : Math.max(0.0001, g.value), nowSec);
    g.setValueCurveAtTime(fadeIn ? CURVE_IN : CURVE_OUT, nowSec, durSec);
  } else {
    g.setValueAtTime?.(fadeIn ? 1.0 : 0.0, nowSec);
  }
}

export function selectStreamExtension(): 'ogg' | 'm4a' {
  if (typeof document === 'undefined') return 'm4a';
  try {
    const probe = document.createElement('audio');
    if (probe.canPlayType?.('audio/ogg; codecs="opus"') !== '') return 'ogg';
  } catch {
    // 무시
  }
  return 'm4a';
}

export interface StreamerCallbacks {
  onFallback(reason: string): void;
  onTrackActivated?(trackId: BgmTrackId | null): void;
  onError?(message: string): void;
}

/**
 * 2슬롯(Deck A/B) Equal-Power 크로스페이드 BGM 스트리머 + 8초 Watchdog + 히스테리시스 FSM.
 * 브라우저 스트리밍이 불가하거나 네트워크가 차단되면 즉시 synth_fallback 모드로 강등한다.
 */
export class BgmStreamer {
  private mode: BgmEngineMode = 'synth_fallback';
  private decks: [DeckSlot, DeckSlot] | null = null;
  private activeSlot: 0 | 1 = 0;
  private ambientSlot: { audio: HTMLAudioElement; gain: GainNode; id: AmbientId | null } | null = null;
  private previewAudio: { audio: HTMLAudioElement; gain: GainNode; timer: ReturnType<typeof setTimeout> | null } | null = null;

  private activeTrackId: BgmTrackId | null = null;
  private activeAmbientId: AmbientId | null = null;
  private targetTrackId: BgmTrackId | null = null;
  private transitionGen = 0;
  private hysteresisTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private cleanupTimers = new Set<ReturnType<typeof setTimeout>>();
  private burningTimer: ReturnType<typeof setInterval> | null = null;
  private onlineListener: (() => void) | null = null;
  private retryOnNextTransition = false;
  private watchdogCount = 0;
  private burning = false;
  private quality = 0;
  private ext: 'ogg' | 'm4a' = 'm4a';

  constructor(
    private readonly baseUrl: string,
    private readonly callbacks: StreamerCallbacks,
  ) {}

  get engineMode(): BgmEngineMode {
    return this.mode;
  }

  get currentTrackId(): BgmTrackId | null {
    return this.activeTrackId;
  }

  get currentAmbientId(): AmbientId | null {
    return this.activeAmbientId;
  }

  get watchdogsTriggered(): number {
    return this.watchdogCount;
  }

  get canStream(): boolean {
    return this.mode === 'stream' && this.decks !== null;
  }

  /**
   * AudioContext와 DOM 환경을 검사해 스트리밍 그래프를 초기화한다.
   * 조건이 맞지 않는 단위 테스트·SSR 환경에서는 타이머를 일절 띄우지 않고 synth_fallback을 유지한다.
   */
  init(ctx: AudioContext, bgmInput: AudioNode, ambientBus: AudioNode): boolean {
    if (this.decks) return this.mode === 'stream';
    if (
      !this.baseUrl ||
      typeof HTMLAudioElement === 'undefined' ||
      typeof document === 'undefined' ||
      typeof (ctx as AudioContext & { createMediaElementSource?: unknown }).createMediaElementSource !== 'function'
    ) {
      this.mode = 'synth_fallback';
      return false;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.mode = 'synth_fallback';
      this.attachOnlineListener();
      return false;
    }

    try {
      this.ext = selectStreamExtension();
      const makeSlot = (): DeckSlot => {
        const audio = new Audio();
        audio.crossOrigin = 'anonymous';
        audio.loop = true;
        audio.preload = 'auto';
        (audio as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
        const source = ctx.createMediaElementSource(audio);
        const gain = ctx.createGain();
        gain.gain.value = 0;
        source.connect(gain);
        gain.connect(bgmInput);
        return { audio, gain, source, trackId: null };
      };
      this.decks = [makeSlot(), makeSlot()];

      const ambAudio = new Audio();
      ambAudio.crossOrigin = 'anonymous';
      ambAudio.loop = true;
      ambAudio.preload = 'auto';
      const ambSource = ctx.createMediaElementSource(ambAudio);
      const ambGain = ctx.createGain();
      ambGain.gain.value = 0.2;
      ambSource.connect(ambGain);
      ambGain.connect(ambientBus);
      this.ambientSlot = { audio: ambAudio, gain: ambGain, id: null };

      this.mode = 'stream';
      this.attachOnlineListener();
      return true;
    } catch (err) {
      this.callbacks.onError?.(err instanceof Error ? err.message : 'STREAM_INIT_FAILED');
      this.mode = 'synth_fallback';
      return false;
    }
  }

  private attachOnlineListener(): void {
    if (this.onlineListener || typeof window === 'undefined') return;
    const onOnline = () => {
      this.retryOnNextTransition = true;
    };
    window.addEventListener('online', onOnline);
    this.onlineListener = () => window.removeEventListener('online', onOnline);
  }

  /** 첫 제스처 콜스택에서 빈 덱 재생 권한을 확보한다. */
  primeOnGesture(): void {
    if (!this.decks) return;
    for (const slot of this.decks) {
      if (slot.audio.src) continue;
      try {
        slot.audio.src = SILENT_WAV_DATA_URI;
        const p = slot.audio.play?.();
        if (p && typeof p.then === 'function') {
          void p
            .then(() => {
              if (slot.trackId === null) {
                slot.audio.pause();
                slot.audio.removeAttribute('src');
                slot.audio.load();
              }
            })
            .catch(() => undefined);
        }
      } catch {
        // 프라이밍 실패는 무시
      }
    }
  }

  setQuality(quality: number): void {
    this.quality = Math.max(0, Math.floor(quality));
    if (this.quality >= 2 && this.ambientSlot) {
      this.ambientSlot.audio.pause();
      this.activeAmbientId = null;
    }
  }

  setBurning(on: boolean): void {
    if (this.burning === on) return;
    this.burning = on;
    if (!this.decks || this.mode !== 'stream') return;
    const slot = this.decks[this.activeSlot];
    const targetRate = on ? BURNING_PLAYBACK_RATE : 1.0;
    const steps = 10;
    const startRate = slot.audio.playbackRate || 1.0;
    if (this.burningTimer) clearInterval(this.burningTimer);
    let step = 0;
    this.burningTimer = setInterval(() => {
      step++;
      const t = step / steps;
      slot.audio.playbackRate = startRate + (targetRate - startRate) * t;
      if (step >= steps && this.burningTimer) {
        clearInterval(this.burningTimer);
        this.burningTimer = null;
      }
    }, on ? 60 : 80);
  }

  /** 씬 컨텍스트 변화에 따른 히스테리시스 + 세대 토큰 전환. */
  syncContext(ctx: AudioContext, scene: BgmResolveContext, audible: boolean): void {
    if (!audible) {
      this.clearTimers();
      this.pause();
      return;
    }

    if (this.mode === 'synth_fallback' && this.retryOnNextTransition && this.decks) {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        this.retryOnNextTransition = false;
        this.mode = 'stream';
      }
    }

    if (this.mode !== 'stream' || !this.decks) return;

    const nextTrack = resolveBgmTrackId(scene);
    const nextAmbient = this.quality >= 2 ? null : resolveAmbientId(scene);
    this.syncAmbient(nextAmbient);

    if (nextTrack === this.targetTrackId && (nextTrack === null || nextTrack === this.activeTrackId)) {
      if (nextTrack !== null && this.decks[this.activeSlot].audio.paused) {
        void this.decks[this.activeSlot].audio.play().catch(() => undefined);
      }
      return;
    }

    this.targetTrackId = nextTrack;
    if (this.hysteresisTimer) {
      clearTimeout(this.hysteresisTimer);
      this.hysteresisTimer = null;
    }

    const immediate =
      nextTrack === null ||
      this.activeTrackId === null ||
      (scene.isBossWave && (scene.phase === 'BATTLE' || scene.phase === 'BOSS'));

    if (immediate) {
      this.commitTrackTransition(ctx, nextTrack, scene);
      return;
    }

    this.hysteresisTimer = setTimeout(() => {
      this.hysteresisTimer = null;
      this.commitTrackTransition(ctx, nextTrack, scene);
    }, HYSTERESIS_MS);
  }

  private trackUrl(stem: string): string {
    return `${this.baseUrl}/${stem}.${this.ext}`;
  }

  private commitTrackTransition(
    ctx: AudioContext,
    nextTrack: BgmTrackId | null,
    scene: BgmResolveContext,
  ): void {
    if (!this.decks || this.mode !== 'stream') return;
    const gen = ++this.transitionGen;
    this.clearWatchdog();

    if (nextTrack === null) {
      const cur = this.decks[this.activeSlot];
      if (this.activeTrackId !== null) {
        setGainCurve(cur.gain, false, ctx.currentTime, CROSSFADE_RESULT_SEC);
        const oldSlot = cur;
        const t = setTimeout(() => {
          this.cleanupTimers.delete(t);
          if (this.transitionGen === gen || oldSlot !== this.decks?.[this.activeSlot]) {
            oldSlot.audio.pause();
            oldSlot.audio.currentTime = 0;
          }
        }, Math.ceil(CROSSFADE_RESULT_SEC * 1000) + 40);
        this.cleanupTimers.add(t);
      }
      this.activeTrackId = null;
      this.callbacks.onTrackActivated?.(null);
      return;
    }

    if (nextTrack === this.activeTrackId) {
      const cur = this.decks[this.activeSlot];
      if (cur.audio.paused) void cur.audio.play().catch(() => undefined);
      return;
    }

    const nextIdx: 0 | 1 = this.activeSlot === 0 ? 1 : 0;
    const inDeck = this.decks[nextIdx];
    const outDeck = this.decks[this.activeSlot];
    const fadeSec =
      this.quality >= 2
        ? 0.25
        : scene.isBossWave && (scene.phase === 'BATTLE' || scene.phase === 'BOSS')
          ? CROSSFADE_BOSS_SEC
          : CROSSFADE_NORMAL_SEC;

    const meta = BGM_TRACKS[nextTrack];
    const url = this.trackUrl(meta.fileStem);
    inDeck.trackId = nextTrack;
    inDeck.gain.gain.value = 0;
    inDeck.audio.playbackRate = this.burning ? BURNING_PLAYBACK_RATE : 1.0;

    let settled = false;
    const failToFallback = (reason: string) => {
      if (settled || gen !== this.transitionGen) return;
      settled = true;
      this.clearWatchdog();
      this.triggerFallback(reason);
    };

    this.watchdogTimer = setTimeout(() => {
      this.watchdogCount++;
      failToFallback('STREAM_WATCHDOG_TIMEOUT');
    }, WATCHDOG_TIMEOUT_MS);

    const onReady = () => {
      if (settled) return;
      settled = true;
      this.clearWatchdog();
      inDeck.audio.removeEventListener('canplay', onReady);
      inDeck.audio.removeEventListener('error', onError);

      if (gen !== this.transitionGen || this.mode !== 'stream') {
        inDeck.audio.pause();
        return;
      }

      const p = inDeck.audio.play();
      if (p && typeof p.then === 'function') {
        void p.then(() => {
          if (gen !== this.transitionGen || this.mode !== 'stream') {
            inDeck.audio.pause();
            return;
          }
          const now = ctx.currentTime;
          const hadPrev = this.activeTrackId !== null;
          setGainCurve(inDeck.gain, true, now, fadeSec);
          if (hadPrev) {
            setGainCurve(outDeck.gain, false, now, fadeSec);
            const t = setTimeout(() => {
              this.cleanupTimers.delete(t);
              if (this.activeSlot === nextIdx) {
                outDeck.audio.pause();
                outDeck.audio.currentTime = 0;
              }
            }, Math.ceil(fadeSec * 1000) + 50);
            this.cleanupTimers.add(t);
          }
          this.activeSlot = nextIdx;
          this.activeTrackId = nextTrack;
          this.callbacks.onTrackActivated?.(nextTrack);
        }).catch(err => {
          const name = err instanceof Error ? err.name : '';
          // Autoplay 정책 차단(NotAllowedError)은 네트워크 오류가 아니므로 폴백 강등하지 않고 다음 제스처를 기다린다
          if (name === 'NotAllowedError') return;
          failToFallback(`AUDIO_PLAY_FAILED:${name || 'ERR'}`);
        });
      }
    };

    const onError = () => {
      inDeck.audio.removeEventListener('canplay', onReady);
      inDeck.audio.removeEventListener('error', onError);
      failToFallback('AUDIO_ELEMENT_ERROR');
    };

    inDeck.audio.addEventListener('canplay', onReady, { once: true });
    inDeck.audio.addEventListener('error', onError, { once: true });
    inDeck.audio.src = url;
    inDeck.audio.load();
  }

  private syncAmbient(nextId: AmbientId | null): void {
    if (!this.ambientSlot || this.mode !== 'stream') return;
    if (nextId === this.activeAmbientId) {
      if (nextId && this.ambientSlot.audio.paused) {
        void this.ambientSlot.audio.play().catch(() => undefined);
      }
      return;
    }
    this.activeAmbientId = nextId;
    if (!nextId) {
      this.ambientSlot.audio.pause();
      this.ambientSlot.id = null;
      return;
    }
    const meta = AMBIENT_TRACKS[nextId];
    this.ambientSlot.id = nextId;
    this.ambientSlot.audio.src = this.trackUrl(meta.fileStem);
    void this.ambientSlot.audio.play().catch(() => undefined);
  }

  /** 설정 모달에서 선택 학년 바이옴 대표 곡을 짧게 미리 듣는다. */
  previewTrack(ctx: AudioContext, trackId: BgmTrackId, bgmInput: AudioNode, durationMs = 2600): boolean {
    if (this.mode !== 'stream' || !this.baseUrl || typeof HTMLAudioElement === 'undefined') return false;
    this.stopPreview();
    try {
      const audio = new Audio(this.trackUrl(BGM_TRACKS[trackId].fileStem));
      audio.crossOrigin = 'anonymous';
      const src = ctx.createMediaElementSource(audio);
      const gain = ctx.createGain();
      gain.gain.value = 0.85;
      src.connect(gain);
      gain.connect(bgmInput);
      void audio.play().catch(() => undefined);
      const timer = setTimeout(() => this.stopPreview(), durationMs);
      this.previewAudio = { audio, gain, timer };
      return true;
    } catch {
      return false;
    }
  }

  stopPreview(): void {
    if (!this.previewAudio) return;
    if (this.previewAudio.timer) clearTimeout(this.previewAudio.timer);
    try {
      this.previewAudio.audio.pause();
      this.previewAudio.audio.src = '';
    } catch {
      // 무시
    }
    this.previewAudio = null;
  }

  private triggerFallback(reason: string): void {
    this.mode = 'synth_fallback';
    this.activeTrackId = null;
    this.activeAmbientId = null;
    if (this.decks) {
      for (const slot of this.decks) {
        try {
          slot.audio.pause();
          slot.audio.removeAttribute('src');
          slot.audio.load();
          slot.gain.gain.value = 0;
        } catch {
          // 무시
        }
      }
    }
    if (this.ambientSlot) {
      try {
        this.ambientSlot.audio.pause();
        this.ambientSlot.audio.removeAttribute('src');
        this.ambientSlot.audio.load();
      } catch {
        // 무시
      }
    }
    this.callbacks.onFallback(reason);
  }

  pause(): void {
    if (!this.decks) return;
    for (const slot of this.decks) {
      if (!slot.audio.paused) slot.audio.pause();
    }
    if (this.ambientSlot && !this.ambientSlot.audio.paused) {
      this.ambientSlot.audio.pause();
    }
    this.stopPreview();
  }

  resume(): void {
    if (this.mode !== 'stream' || !this.decks) return;
    const active = this.decks[this.activeSlot];
    if (this.activeTrackId && active.audio.paused) {
      void active.audio.play().catch(() => undefined);
    }
    if (this.quality < 2 && this.ambientSlot && this.activeAmbientId && this.ambientSlot.audio.paused) {
      void this.ambientSlot.audio.play().catch(() => undefined);
    }
  }

  private clearWatchdog(): void {
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearWatchdog();
    if (this.hysteresisTimer) {
      clearTimeout(this.hysteresisTimer);
      this.hysteresisTimer = null;
    }
    if (this.burningTimer) {
      clearInterval(this.burningTimer);
      this.burningTimer = null;
    }
    for (const t of this.cleanupTimers) clearTimeout(t);
    this.cleanupTimers.clear();
  }

  dispose(): void {
    this.transitionGen++;
    this.clearTimers();
    this.stopPreview();
    this.onlineListener?.();
    this.onlineListener = null;
    if (this.decks) {
      for (const slot of this.decks) {
        try {
          slot.audio.pause();
          slot.audio.removeAttribute('src');
        } catch {
          // 무시
        }
      }
      this.decks = null;
    }
    if (this.ambientSlot) {
      try {
        this.ambientSlot.audio.pause();
        this.ambientSlot.audio.removeAttribute('src');
      } catch {
        // 무시
      }
      this.ambientSlot = null;
    }
    this.activeTrackId = null;
    this.activeAmbientId = null;
    this.targetTrackId = null;
  }
}
