import { ANTI_PUMPING_HOLD_MS } from './smartAudioConfig';

export type ReadingFocusState = 'none' | 'study' | 'battle_feedback' | 'battle_quiz' | 'prep';

export type SidechainEventKind =
  | 'correct'
  | 'wrong'
  | 'leak'
  | 'milestone'
  | 'burning'
  | 'towerUnlocked'
  | 'kill.boss'
  | 'result';

export interface ReadingFocusProfile {
  readonly bgmGain: number;
  readonly bgmLpfHz: number;
  readonly presenceDipDb: number;
  readonly fireSfxGain: number;
  readonly fireSfxLpfHz: number;
}

export interface SidechainProfile {
  readonly bgmDuckGain: number;
  readonly fireDuckGain: number;
  readonly attackMs: number;
  readonly holdMs: number;
  readonly releaseTauSec: number;
}

const FOCUS_RANK: Readonly<Record<ReadingFocusState, number>> = {
  none: 0,
  study: 1,
  battle_feedback: 2,
  battle_quiz: 3,
  prep: 4,
};

export const READING_FOCUS_PROFILES: Readonly<Record<ReadingFocusState, ReadingFocusProfile>> = {
  none: {
    bgmGain: 1.0,
    bgmLpfHz: 18000,
    presenceDipDb: 0.0,
    fireSfxGain: 1.0,
    fireSfxLpfHz: 18000,
  },
  study: {
    bgmGain: 0.72,
    bgmLpfHz: 4200,
    presenceDipDb: -3.5,
    fireSfxGain: 1.0,
    fireSfxLpfHz: 18000,
  },
  battle_feedback: {
    bgmGain: 0.76,
    bgmLpfHz: 3200,
    presenceDipDb: -4.5,
    fireSfxGain: 0.84,
    fireSfxLpfHz: 7200,
  },
  battle_quiz: {
    bgmGain: 0.68,
    bgmLpfHz: 2600,
    presenceDipDb: -6.0,
    fireSfxGain: 0.74,
    fireSfxLpfHz: 5500,
  },
  prep: {
    bgmGain: 0.56,
    bgmLpfHz: 1650,
    presenceDipDb: -7.5,
    fireSfxGain: 1.0,
    fireSfxLpfHz: 18000,
  },
};

export const SIDECHAIN_PROFILES: Readonly<Record<SidechainEventKind, SidechainProfile>> = {
  correct: {
    bgmDuckGain: 0.6,
    fireDuckGain: 0.5,
    attackMs: 18,
    holdMs: 140,
    releaseTauSec: 0.22,
  },
  wrong: {
    bgmDuckGain: 0.53,
    fireDuckGain: 0.42,
    attackMs: 20,
    holdMs: 220,
    releaseTauSec: 0.28,
  },
  leak: {
    bgmDuckGain: 0.53,
    fireDuckGain: 0.42,
    attackMs: 20,
    holdMs: 220,
    releaseTauSec: 0.28,
  },
  milestone: {
    bgmDuckGain: 0.47,
    fireDuckGain: 0.4,
    attackMs: 22,
    holdMs: 320,
    releaseTauSec: 0.32,
  },
  burning: {
    bgmDuckGain: 0.47,
    fireDuckGain: 0.4,
    attackMs: 22,
    holdMs: 320,
    releaseTauSec: 0.32,
  },
  towerUnlocked: {
    bgmDuckGain: 0.47,
    fireDuckGain: 0.4,
    attackMs: 22,
    holdMs: 320,
    releaseTauSec: 0.32,
  },
  'kill.boss': {
    bgmDuckGain: 0.4,
    fireDuckGain: 0.32,
    attackMs: 12,
    holdMs: 380,
    releaseTauSec: 0.42,
  },
  result: {
    bgmDuckGain: 0.0001,
    fireDuckGain: 0.0001,
    attackMs: 450,
    holdMs: 0,
    releaseTauSec: 0.4,
  },
};

export const TAU_IN_GAIN_SEC = 0.14;
export const TAU_IN_EQ_SEC = 0.18;
export const TAU_OUT_GAIN_SEC = 0.42;
export const TAU_OUT_EQ_SEC = 0.48;

export interface AudioParamLike {
  value: number;
  cancelAndHoldAtTime?(cancelTime: number): void;
  cancelScheduledValues?(cancelTime: number): void;
  setValueAtTime?(value: number, startTime: number): void;
  setTargetAtTime?(target: number, startTime: number, timeConstant: number): void;
}

/** 클릭 방지용 선행 캔슬 후 1차 지수 응답(setTargetAtTime) 또는 즉시 폴백을 적용한다. */
export function rampParam(
  param: AudioParamLike | null | undefined,
  target: number,
  nowSec: number,
  tauSec: number,
): void {
  if (!param) return;
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(nowSec);
  } else {
    param.cancelScheduledValues?.(nowSec);
    param.setValueAtTime?.(param.value, nowSec);
  }
  if (typeof param.setTargetAtTime === 'function' && tauSec > 0) {
    param.setTargetAtTime(target, nowSec, tauSec);
  } else {
    param.value = target;
  }
}

export interface DuckingSnapshot {
  readonly applied: ReadingFocusState;
  readonly target: ReadingFocusState;
  readonly holdUntilMs: number;
}

/**
 * Reading-First 5단계 덕킹 & Anti-Pumping Hold 상태 제어기.
 * 더 강한 집중 상태로의 전이는 즉시 반영하고, 완화 전이는 650ms 홀드 뒤 실행해
 * 문항 전환 사이의 펌핑 현상을 원천 차단한다.
 */
export class DuckingEnvelopeController {
  private appliedState: ReadingFocusState = 'none';
  private pendingState: ReadingFocusState | null = null;
  private holdUntilMs = -1;

  constructor(private readonly holdMs = ANTI_PUMPING_HOLD_MS) {}

  get state(): DuckingSnapshot {
    return {
      applied: this.appliedState,
      target: this.pendingState ?? this.appliedState,
      holdUntilMs: this.holdUntilMs,
    };
  }

  get profile(): ReadingFocusProfile {
    return READING_FOCUS_PROFILES[this.appliedState];
  }

  /**
   * 목표 집중 상태를 요청한다.
   * 즉시 전환이 필요하면 `{ changed: true, direction, profile }`을 반환한다.
   */
  request(
    next: ReadingFocusState,
    nowMs: number,
  ): { changed: boolean; direction: 'in' | 'out'; profile: ReadingFocusProfile } {
    if (next === this.appliedState) {
      this.pendingState = null;
      this.holdUntilMs = -1;
      return { changed: false, direction: 'in', profile: this.profile };
    }
    if (FOCUS_RANK[next] > FOCUS_RANK[this.appliedState]) {
      this.appliedState = next;
      this.pendingState = null;
      this.holdUntilMs = -1;
      return { changed: true, direction: 'in', profile: this.profile };
    }
    if (this.pendingState !== next) {
      this.pendingState = next;
      if (this.holdUntilMs < 0) {
        this.holdUntilMs = nowMs + this.holdMs;
      }
    }
    return this.tick(nowMs);
  }

  /** 홀드 만료 여부를 확인하고 완화 전이를 확정한다. */
  tick(nowMs: number): { changed: boolean; direction: 'in' | 'out'; profile: ReadingFocusProfile } {
    if (this.pendingState === null || this.holdUntilMs < 0) {
      return { changed: false, direction: 'out', profile: this.profile };
    }
    if (nowMs < this.holdUntilMs) {
      return { changed: false, direction: 'out', profile: this.profile };
    }
    this.appliedState = this.pendingState;
    this.pendingState = null;
    this.holdUntilMs = -1;
    return { changed: true, direction: 'out', profile: this.profile };
  }

  reset(): void {
    this.appliedState = 'none';
    this.pendingState = null;
    this.holdUntilMs = -1;
  }
}

export interface MergedSidechainEnvelope {
  readonly bgmDuckGain: number;
  readonly fireDuckGain: number;
  readonly attackMs: number;
  readonly holdUntilMs: number;
  readonly releaseTauSec: number;
}

/**
 * 동일 틱 또는 홀드 구간 내 핵심 이벤트 중첩 시 가장 깊은 덕킹과 가장 긴 홀드로 병합해
 * 이중 점프·클릭을 방지하는 Max-Depth Envelope 병합기.
 */
export class SidechainMerger {
  private bgmDuckGain = 1.0;
  private fireDuckGain = 1.0;
  private holdUntilMs = -1;
  private releaseTauSec = 0.25;
  private released = true;

  trigger(kind: SidechainEventKind, nowMs: number): MergedSidechainEnvelope {
    const p = SIDECHAIN_PROFILES[kind];
    const nextHoldUntil = nowMs + p.attackMs + p.holdMs;
    if (this.released || nowMs > this.holdUntilMs) {
      this.bgmDuckGain = p.bgmDuckGain;
      this.fireDuckGain = p.fireDuckGain;
      this.holdUntilMs = nextHoldUntil;
      this.releaseTauSec = p.releaseTauSec;
      this.released = false;
    } else {
      this.bgmDuckGain = Math.min(this.bgmDuckGain, p.bgmDuckGain);
      this.fireDuckGain = Math.min(this.fireDuckGain, p.fireDuckGain);
      this.holdUntilMs = Math.max(this.holdUntilMs, nextHoldUntil);
      this.releaseTauSec = Math.max(this.releaseTauSec, p.releaseTauSec);
    }
    return {
      bgmDuckGain: this.bgmDuckGain,
      fireDuckGain: this.fireDuckGain,
      attackMs: p.attackMs,
      holdUntilMs: this.holdUntilMs,
      releaseTauSec: this.releaseTauSec,
    };
  }

  /** 홀드가 끝나 1.0으로 복귀할 시점인지 확인한다. */
  pollRelease(nowMs: number): { shouldRelease: boolean; releaseTauSec: number } {
    if (this.released || this.holdUntilMs < 0) return { shouldRelease: false, releaseTauSec: 0 };
    if (nowMs < this.holdUntilMs) return { shouldRelease: false, releaseTauSec: 0 };
    this.released = true;
    this.holdUntilMs = -1;
    const tau = this.releaseTauSec;
    this.bgmDuckGain = 1.0;
    this.fireDuckGain = 1.0;
    return { shouldRelease: true, releaseTauSec: tau };
  }

  reset(): void {
    this.bgmDuckGain = 1.0;
    this.fireDuckGain = 1.0;
    this.holdUntilMs = -1;
    this.releaseTauSec = 0.25;
    this.released = true;
  }
}
