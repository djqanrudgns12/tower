/**
 * iPadOS / iOS Safari 첫 제스처 오디오 언락 및 interrupted 상태 자동 복구 유틸리티.
 */
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface IosUnlockHandle {
  dispose(): void;
}

export function unlockIosAudio(ctx: AudioContext, onResumeRequest?: () => void): IosUnlockHandle {
  // iOS 17+ 하드웨어 무음 스위치 영향 최소화 및 미디어 재생 세션 확보
  try {
    const nav = typeof navigator !== 'undefined'
      ? (navigator as Navigator & { audioSession?: { type: string } })
      : null;
    if (nav?.audioSession && typeof nav.audioSession === 'object') {
      nav.audioSession.type = 'playback';
    }
  } catch {
    // 지원하지 않는 환경 무시
  }

  // 1샘플 무음 WebAudio 버퍼 재생
  try {
    if (typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    }
  } catch {
    // 테스트 목업 또는 제한 환경 무시
  }

  // WebKit HTMLAudioElement 미디어 파이프라인 1회 프라이밍
  try {
    if (typeof Audio !== 'undefined') {
      const a = new Audio(SILENT_WAV_DATA_URI);
      a.volume = 0;
      const p = a.play?.();
      if (p && typeof p.then === 'function') {
        void p.then(() => {
          a.pause?.();
          a.src = '';
        }).catch(() => undefined);
      }
    }
  } catch {
    // 브라우저 자동재생 정책 실패 무시
  }

  const target = ctx as AudioContext & {
    addEventListener?(type: string, fn: () => void): void;
    removeEventListener?(type: string, fn: () => void): void;
  };
  if (typeof target.addEventListener !== 'function') {
    return { dispose() {} };
  }

  const onStateChange = () => {
    const state = ctx.state as string;
    if (state === 'interrupted') {
      void ctx.resume?.().then(() => onResumeRequest?.()).catch(() => undefined);
    }
  };
  target.addEventListener('statechange', onStateChange);
  return {
    dispose() {
      target.removeEventListener?.('statechange', onStateChange);
    },
  };
}
