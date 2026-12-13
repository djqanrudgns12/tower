import { resolveAudioBaseUrl, resolveSfxSpriteBaseUrl } from '../../application/audioEnv';
import type { DomainEvent } from '../../domain/engineTypes';
import {
  applyDuckingToGraph,
  applySidechainToGraph,
  buildAudioBusGraph,
  type AudioBusGraph,
} from './audioBusGraph';
import { BgmEngine, type BgmSceneContext } from './bgmEngine';
import { resolveBgmTrackId } from './bgmManifest';
import { BgmStreamer } from './bgmStreamer';
import {
  DuckingEnvelopeController,
  SidechainMerger,
  type ReadingFocusProfile,
  type ReadingFocusState,
  type SidechainEventKind,
} from './ducking';
import { unlockIosAudio, type IosUnlockHandle } from './iosUnlock';
import { AudioPrng, DeterministicVariationPicker } from './prng';
import type { ResultFanfareKind } from './scales';
import { resolveSpriteClip, SfxSpritePlayer } from './sfxSprite';
import {
  createNoiseBuffer,
  lengthOf,
  NOISE_SCORE,
  scheduleNoise,
  scheduleTone,
  SCORE,
  STREAK_PITCH_RATIOS,
  type NoiseLayer,
  type Note,
} from './sfxSynth';
import { RESULT_AFTERGLOW_DELAY_MS } from './smartAudioConfig';
import {
  admit,
  sfxFor,
  sidechainFor,
  type AudioConfig,
  type AudioDiagSnapshot,
  type Sfx,
  type UiSfx,
  type Voice,
} from './soundPolicy';
import {
  panFromWorldX,
  SmartVoiceGovernor,
  type AreaImpactEvent,
  type FireLikeEvent,
} from './voiceGovernor';

export { admit, sfxFor, type AudioConfig, type AudioDiagSnapshot, type Sfx, type UiSfx, type Voice };

// R6 V4 스마트 오디오 총괄 디렉터:
// 1) Cloudflare R2/로컬 스트리밍 2슬롯 크로스페이드 BGM + CC0 환경음 + 8초 Watchdog 0KB 비상 폴백
// 2) 111클립 SFX 오디오 스프라이트 + 결정론 라운드로빈 + 타워 X좌표 패닝 + 미로드 시 WebAudio 폴백
// 3) Reading-First 5단계 스펙트럼 카빙·사이드체인 + SmartVoiceGovernor 동적 밀도 감쇠·병합
// 4) 기존 PRD §11.5 계약(fire 4ch / total 8ch / sameFireMinGapMs 80ms / admit / sfxFor) 100% 보존

export class SoundDirector {
  private ctx: AudioContext | null = null;
  private graph: AudioBusGraph | null = null;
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
    return this.graph?.compressor !== null && this.graph !== null;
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
    if (this.ctx && this.graph) return true;
    try {
      const ctx = this.create();
      this.ctx = ctx;
      const graph = buildAudioBusGraph(ctx, this.bgmVolume, this.sfxVolume);
      this.graph = graph;
      this.streamer.init(ctx, graph.bgmInput, graph.ambientBus);
      void this.sprite.ensureLoaded(resolveSfxSpriteBaseUrl(), ctx);
      this.attachVisibility();
      if (this.ducking.state.applied !== 'none') {
        this.applyDuckingNodes(this.ducking.profile, 'in', true);
      }
      return true;
    } catch (err) {
      this.errors.push(err instanceof Error ? err.message : 'AUDIO_CONTEXT_INIT_FAILED');
      this.ctx = null;
      this.graph = null;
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
    if (this.graph) {
      this.graph.bgmBus.gain.value = this.bgmVolume;
      this.graph.sfxBus.gain.value = this.sfxVolume;
    }
  }

  /** 설정 모달의 효과음 미리 듣기. */
  preview(sfx: Sfx): void {
    if (!this.enabled) return;
    if (!this.ensureContext() || !this.ctx || !this.graph) return;
    void this.ctx.resume?.().catch(() => undefined);
    this.play(sfx);
  }

  /** 전역 UI 상호작용음 재생(버튼·토글·모달·페이지 넘김 등). */
  playUi(sfx: UiSfx): void {
    if (!this.enabled || this.hidden) return;
    if (!this.ensureContext() || !this.ctx || !this.graph) return;
    void this.ctx.resume?.().catch(() => undefined);
    this.play(sfx);
  }

  /** 전액 환불 되돌리기 전용 효과음. */
  playUndo(): void {
    if (!this.enabled || this.paused || this.hidden) return;
    if (!this.ensureContext() || !this.ctx || !this.graph) return;
    this.play('tower.undo');
  }

  /** 설정 모달에서 현재 바이옴 배경 선율을 짧게 미리 듣는다(기존 bgmEngine 상태를 덮어쓰지 않음). */
  previewBgm(durationMs = 1600): void {
    if (!this.enabled) return;
    if (!this.ensureContext() || !this.ctx || !this.graph) return;
    void this.ctx.resume?.().catch(() => undefined);
    this.stopPreview();

    if (this.streamer.canStream) {
      const trackId = resolveBgmTrackId({
        biome: this.bgmEngine.currentContext.biome,
        phase: 'BATTLE',
        isBossWave: false,
        isBurning: false,
        screen: 'game',
        wave: 1,
        chapterIndex: 0,
      });
      if (trackId && this.streamer.previewTrack(this.ctx, trackId, this.graph.bgmInput, Math.max(durationMs, 2600))) {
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
    const targetBus = this.graph.bgmInput;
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
    if (!this.ensureContext() || !this.ctx || !this.graph) return;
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
    this.graph = null;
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
    if (!this.ctx || !this.graph) return;
    applyDuckingToGraph(this.ctx, this.graph, profile, direction, immediate);
  }

  private triggerSidechain(kind: SidechainEventKind): void {
    if (!this.ctx || !this.graph) return;
    const merged = this.sidechain.trigger(kind, this.ctx.currentTime * 1000);
    applySidechainToGraph(this.ctx, this.graph, kind, merged);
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
    if (!this.ctx || !this.graph) return;
    const resolved = resolveSpriteClip(sfx, this.picker, {
      weaponIdx: opts.weaponIdx ?? 0,
      correctStreak: this.correctStreakCount,
    });
    const played = this.sprite.play(this.ctx, resolved.clipId, this.graph.sfxFireBus, {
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
    const graph = this.graph!;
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
    const targetBus = isFireBus ? graph.sfxFireBus : graph.sfxBus;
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

  private noise(n: NoiseLayer, pitchScale: number, at: number, bus: GainNode): (() => void) | null {
    const ctx = this.ctx!;
    const buf = (this.noiseBuffer ??= createNoiseBuffer(ctx, this.prng));
    if (!buf) return null;
    return scheduleNoise(ctx, buf, n, pitchScale, at, bus);
  }

  private tone(n: Note, at: number, bus: GainNode): () => void {
    return scheduleTone(this.ctx!, n, at, bus);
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
    if (this.bgmTimer || !this.ctx || !this.graph) return;
    if (this.bgmEngine.currentContext.phase === 'RESULT') return;
    const targetBus = this.graph.bgmInput;
    this.bgmNext = this.ctx.currentTime + 0.1;
    const schedule = () => {
      const ctx = this.ctx;
      if (!ctx) return;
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
