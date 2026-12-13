import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { DEFAULTS, getBalance } from '../../content';
import { biomeFromMapId } from './scales';
import { SoundDirector } from './sound';

const AudioCtx = createContext<SoundDirector | null>(null);

export interface AudioProviderProps {
  readonly soundOn: boolean;
  readonly bgmVolume: number;
  readonly sfxVolume: number;
  readonly lastGrade: number;
  readonly bossEveryWaves?: number;
  readonly children: ReactNode;
}

/** 앱 루트용 단일 SoundDirector 공급자(비전투·전투 간 오디오 연속성 보장). */
export function AudioProvider({
  soundOn,
  bgmVolume,
  sfxVolume,
  lastGrade,
  bossEveryWaves,
  children,
}: AudioProviderProps) {
  const [director] = useState(
    () => new SoundDirector(DEFAULTS.audio, bossEveryWaves ?? getBalance().waves.bossEveryWaves),
  );

  useEffect(() => {
    const unlock = () => director.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      director.dispose();
    };
  }, [director]);

  useEffect(() => {
    director.setEnabled(soundOn);
  }, [director, soundOn]);

  useEffect(() => {
    director.setVolumes(bgmVolume, sfxVolume);
  }, [director, bgmVolume, sfxVolume]);

  useEffect(() => {
    director.setSceneContext({ biome: biomeFromMapId(undefined, lastGrade) });
  }, [director, lastGrade]);

  return <AudioCtx.Provider value={director}>{children}</AudioCtx.Provider>;
}

/** Provider가 보장된 환경에서 전역 SoundDirector를 반환한다. */
export function useAudio(): SoundDirector | null {
  return useContext(AudioCtx);
}

/**
 * Provider가 없는 단독 SSR/단위 테스트(<SettingsModal /> 등)에서도
 * 로컬 SoundDirector 폴백과 setSceneContext({ biome }) 호출을 유지한다.
 */
export function useAudioOrFallback(grade: number): SoundDirector {
  const shared = useContext(AudioCtx);
  const [fallback] = useState(() => {
    if (shared) return null;
    const dir = new SoundDirector(DEFAULTS.audio, 5);
    dir.setSceneContext({ biome: biomeFromMapId(undefined, grade) });
    return dir;
  });

  useEffect(() => {
    if (!fallback) return undefined;
    return () => fallback.dispose();
  }, [fallback]);

  return shared ?? fallback!;
}
