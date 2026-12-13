import {
  rampParam,
  TAU_IN_EQ_SEC,
  TAU_IN_GAIN_SEC,
  TAU_OUT_EQ_SEC,
  TAU_OUT_GAIN_SEC,
  type ReadingFocusProfile,
  type SidechainEventKind,
} from './ducking';

export interface AudioBusGraph {
  readonly sfxBus: GainNode;
  readonly sfxFireBus: GainNode;
  readonly sfxFireLpf: BiquadFilterNode | null;
  readonly sfxFireDuckGain: GainNode;
  readonly sfxFireSidechainGain: GainNode;
  readonly bgmBus: GainNode;
  readonly bgmInput: GainNode;
  readonly bgmLpf: BiquadFilterNode | null;
  readonly bgmPresenceDip: BiquadFilterNode | null;
  readonly bgmDuckGain: GainNode;
  readonly bgmSidechainGain: GainNode;
  readonly ambientBus: GainNode;
  readonly compressor: DynamicsCompressorNode | null;
}

/** 마스터 출력부(De-Harsh + DynamicsCompressor + Safety Trim) 및 BGM·SFX 덕킹/사이드체인 버스 그래프를 구성한다. */
export function buildAudioBusGraph(ctx: AudioContext, bgmVolume: number, sfxVolume: number): AudioBusGraph {
  const sfxBus = ctx.createGain();
  const bgmBus = ctx.createGain();
  sfxBus.gain.value = sfxVolume;
  bgmBus.gain.value = bgmVolume;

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

  let masterSink: AudioNode = ctx.destination;
  let compressor: DynamicsCompressorNode | null = null;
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
    compressor = comp;
    masterSink = comp;
  }

  let bgmLpf: BiquadFilterNode | null = null;
  let bgmPresenceDip: BiquadFilterNode | null = null;
  let sfxFireLpf: BiquadFilterNode | null = null;
  if (typeof ctx.createBiquadFilter === 'function') {
    const deHarsh = ctx.createBiquadFilter();
    deHarsh.type = 'highshelf';
    deHarsh.frequency.value = 6500;
    if (deHarsh.gain) deHarsh.gain.value = -2.5;
    deHarsh.connect(masterSink);
    masterSink = deHarsh;

    bgmLpf = ctx.createBiquadFilter();
    bgmLpf.type = 'lowpass';
    bgmLpf.frequency.value = 18000;
    if (bgmLpf.Q) bgmLpf.Q.value = 0.707;

    bgmPresenceDip = ctx.createBiquadFilter();
    bgmPresenceDip.type = 'peaking';
    bgmPresenceDip.frequency.value = 2600;
    if (bgmPresenceDip.Q) bgmPresenceDip.Q.value = 1.1;
    if (bgmPresenceDip.gain) bgmPresenceDip.gain.value = 0;

    bgmInput.connect(bgmLpf);
    bgmLpf.connect(bgmPresenceDip);
    bgmPresenceDip.connect(bgmDuckGain);

    sfxFireLpf = ctx.createBiquadFilter();
    sfxFireLpf.type = 'lowpass';
    sfxFireLpf.frequency.value = 18000;
    if (sfxFireLpf.Q) sfxFireLpf.Q.value = 0.707;

    sfxFireBus.connect(sfxFireLpf);
    sfxFireLpf.connect(sfxFireDuckGain);
  } else {
    bgmInput.connect(bgmDuckGain);
    sfxFireBus.connect(sfxFireDuckGain);
  }

  bgmDuckGain.connect(bgmSidechainGain);
  bgmSidechainGain.connect(bgmBus);
  bgmBus.connect(masterSink);

  ambientBus.connect(bgmDuckGain);

  sfxFireDuckGain.connect(sfxFireSidechainGain);
  sfxFireSidechainGain.connect(sfxBus);
  sfxBus.connect(masterSink);

  return {
    sfxBus,
    sfxFireBus,
    sfxFireLpf,
    sfxFireDuckGain,
    sfxFireSidechainGain,
    bgmBus,
    bgmInput,
    bgmLpf,
    bgmPresenceDip,
    bgmDuckGain,
    bgmSidechainGain,
    ambientBus,
    compressor,
  };
}

export function applyDuckingToGraph(
  ctx: AudioContext,
  graph: AudioBusGraph,
  profile: ReadingFocusProfile,
  direction: 'in' | 'out',
  immediate = false,
): void {
  const now = ctx.currentTime;
  const tauGain = immediate ? 0.001 : direction === 'in' ? TAU_IN_GAIN_SEC : TAU_OUT_GAIN_SEC;
  const tauEq = immediate ? 0.001 : direction === 'in' ? TAU_IN_EQ_SEC : TAU_OUT_EQ_SEC;
  rampParam(graph.bgmDuckGain.gain, profile.bgmGain, now, tauGain);
  rampParam(graph.bgmLpf?.frequency, profile.bgmLpfHz, now, tauEq);
  rampParam(graph.bgmPresenceDip?.gain, profile.presenceDipDb, now, tauEq);
  rampParam(graph.sfxFireDuckGain.gain, profile.fireSfxGain, now, tauGain);
  rampParam(graph.sfxFireLpf?.frequency, profile.fireSfxLpfHz, now, tauEq);
}

export function applySidechainToGraph(
  ctx: AudioContext,
  graph: AudioBusGraph,
  kind: SidechainEventKind,
  merged: { readonly bgmDuckGain: number; readonly fireDuckGain: number; readonly attackMs: number; readonly holdUntilMs: number; readonly releaseTauSec: number },
): void {
  const nowSec = ctx.currentTime;
  const atkTau = Math.max(0.005, merged.attackMs / 3000);
  rampParam(graph.bgmSidechainGain.gain, merged.bgmDuckGain, nowSec, atkTau);
  rampParam(graph.sfxFireSidechainGain.gain, merged.fireDuckGain, nowSec, atkTau);
  if (kind !== 'result') {
    const releaseAtSec = merged.holdUntilMs / 1000;
    graph.bgmSidechainGain.gain.setTargetAtTime?.(1.0, releaseAtSec, merged.releaseTauSec);
    graph.sfxFireSidechainGain.gain.setTargetAtTime?.(1.0, releaseAtSec, merged.releaseTauSec);
  }
}
