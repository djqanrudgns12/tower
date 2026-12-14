import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import type { RunController } from '../../application/RunController';
import { DEFAULTS } from '../../content';
import type { R6TowerId } from '../../contracts/balanceV2';
import { isR6Tower } from '../../domain/r6Towers';
import type { FieldView } from '../../game/bridge';
import { biomeFromMapId } from '../audio/scales';
import { SoundDirector } from '../audio/sound';
import { coinsFor, type Flight } from './CoinFlight';
import { toScreenPoint, WORLD_CELL } from './fieldGeometry';

export interface WaveBandState {
  id: number;
  wave: number;
  boss: boolean;
  kind: 'start' | 'clear';
  gold: number;
}

export interface UseGameScreenAudioOpts {
  controller: RunController;
  view: ReturnType<RunController['getView']>;
  mapId: string;
  runGrade: number;
  soundOn: boolean;
  bgmVolume: number | undefined;
  sfxVolume: number | undefined;
  bestWave: number | null;
  goldRef: RefObject<HTMLElement | null>;
  answerFrom: MutableRefObject<{ x: number; y: number } | null>;
  motionRef: MutableRefObject<boolean>;
  fieldRef: RefObject<HTMLDivElement | null>;
  cameraRef: MutableRefObject<FieldView>;
  fxSeq: MutableRefObject<number>;
  setFlights: Dispatch<SetStateAction<Flight[]>>;
  setBand: Dispatch<SetStateAction<WaveBandState | null>>;
  setGateFlash: Dispatch<SetStateAction<number>>;
  setUnlocked: Dispatch<SetStateAction<{ tower: R6TowerId; wave: number } | null>>;
}

/** 전투 오디오(BGM·효과음·종료 팡파르)와 도메인 이벤트 기반 HUD 연출(코인 비행·배너·성문 섬광·해금 모달)을 연결한다. */
export function useGameScreenAudio({
  controller,
  view,
  mapId,
  runGrade,
  soundOn,
  bgmVolume,
  sfxVolume,
  bestWave,
  goldRef,
  answerFrom,
  motionRef,
  fieldRef,
  cameraRef,
  fxSeq,
  setFlights,
  setBand,
  setGateFlash,
  setUnlocked,
}: UseGameScreenAudioOpts): void {
  const gateFlashAt = useRef(0);
  const [sound] = useState(() => new SoundDirector(DEFAULTS.audio, controller.ctx.balance.waves.bossEveryWaves));

  useEffect(() => {
    const unlock = () => sound.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    const fly = (from: { x: number; y: number } | null, gold: number) => {
      const to = goldRef.current?.getBoundingClientRect();
      if (motionRef.current || !from || !to || to.width === 0) return;
      fxSeq.current += 1;
      const flight = { id: fxSeq.current, from, to: { x: to.left + to.width / 2, y: to.top + to.height / 2 }, coins: coinsFor(gold) };
      setFlights(f => [...f, flight]);
    };
    const fieldPoint = (wx: number, wy: number) => {
      const box = fieldRef.current?.getBoundingClientRect();
      if (!box || box.width === 0) return null;
      const p = toScreenPoint(cameraRef.current, box.width, box.height, wx, wy);
      const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
      return {
        x: clamp(box.left + p.x, box.left, box.right),
        y: clamp(box.top + p.y, box.top, box.bottom),
      };
    };
    const gateCell = controller.ctx.map.pathCells[controller.ctx.map.pathCells.length - 1]!;
    const off = controller.onEvents(events => {
      sound.handle(events);
      for (const e of events) {
        if (e.type === 'answered' && e.result === 'correct' && e.gold > 0) fly(answerFrom.current, e.gold);
        if (e.type === 'kill' && e.kind === 'boss' && e.gold > 0) fly(fieldPoint((e.x * WORLD_CELL) / 1000, (e.y * WORLD_CELL) / 1000), e.gold);
        if (e.type === 'waveComplete' && e.milestoneGold > 0) fly(fieldPoint((gateCell[0] + 0.5) * WORLD_CELL, (gateCell[1] + 0.5) * WORLD_CELL), e.milestoneGold);
        if (e.type === 'waveComplete') {
          fxSeq.current += 1;
          setBand({ id: fxSeq.current, wave: e.wave, boss: false, kind: 'clear', gold: e.milestoneGold });
        }
        if (e.type === 'leak' && e.damage > 0) {
          const now = performance.now();
          if (now - gateFlashAt.current > 700) {
            gateFlashAt.current = now;
            fxSeq.current += 1;
            setGateFlash(fxSeq.current);
          }
        }
        if (e.type === 'towerUnlocked' && isR6Tower(e.tower)) setUnlocked({ tower: e.tower, wave: e.wave });
        if (e.type === 'phase' && e.phase === 'BATTLE') {
          fxSeq.current += 1;
          setBand({ id: fxSeq.current, wave: e.wave, boss: e.wave % controller.ctx.balance.waves.bossEveryWaves === 0, kind: 'start', gold: 0 });
        }
      }
    });
    return () => {
      off();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      sound.dispose();
    };
  }, [controller, sound, goldRef, answerFrom, motionRef, fieldRef, cameraRef, fxSeq, setFlights, setBand, setGateFlash, setUnlocked]);

  useEffect(() => { sound.setEnabled(soundOn); }, [sound, soundOn]);
  useEffect(() => {
    (sound as SoundDirector & { setVolumes?: (bgm: number, sfx: number) => void }).setVolumes?.(
      bgmVolume ?? DEFAULTS.audio.bgmVolume,
      sfxVolume ?? DEFAULTS.audio.sfxVolume,
    );
  }, [sound, bgmVolume, sfxVolume]);
  useEffect(() => { sound.setPaused(view.pause.length > 0); }, [sound, view.pause.length]);

  const audioPhase = view.phase === 'GAME_OVER' ? 'RESULT'
    : view.phase === 'PREP_QUIZ' ? 'PREP_QUIZ'
      : view.phase === 'BATTLE' ? 'BATTLE' : 'BUILD';
  useEffect(() => {
    sound.setSceneContext({
      biome: biomeFromMapId(mapId, runGrade),
      phase: audioPhase,
      isBossWave: view.milestoneWave,
      isBurning: view.burningSecondsLeft > 0,
    });
    sound.setQuality(controller.renderQuality.current);
  }, [sound, mapId, runGrade, audioPhase, view.milestoneWave, view.burningSecondsLeft, controller]);

  const fanfarePlayedRef = useRef(false);
  useEffect(() => {
    if (view.phase !== 'GAME_OVER' || fanfarePlayedRef.current) return;
    fanfarePlayedRef.current = true;
    const kind = view.endReason === 'DEFEAT'
      ? 'defeat'
      : bestWave !== null && view.completedWave > bestWave
        ? 'newBest'
        : 'clear';
    sound.playResultFanfare(kind);
  }, [sound, view.phase, view.endReason, view.completedWave, bestWave]);
}
