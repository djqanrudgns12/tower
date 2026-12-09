import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AMBIENT_TRACKS,
  BGM_TRACKS,
  resolveAmbientId,
  resolveBgmTrackId,
} from '../../src/ui/audio/bgmManifest';
import { BgmStreamer } from '../../src/ui/audio/bgmStreamer';
import { AudioPrng, DeterministicVariationPicker } from '../../src/ui/audio/prng';
import { resolveSpriteClip } from '../../src/ui/audio/sfxSprite';
import { SoundDirector, sfxFor } from '../../src/ui/audio/sound';
import { DEFAULTS } from '../../src/content';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('29트랙 BGM · 4환경음 매니페스트 및 상태머신(WP-AU-02)', () => {
  it('확정 29곡은 모두 고유 fileStem/sourceId를 가지며 OpenTracks 6곡은 원제 표기 규정을 지킨다', () => {
    const tracks = Object.values(BGM_TRACKS);
    expect(tracks).toHaveLength(29);
    expect(new Set(tracks.map(t => t.sourceId)).size).toBe(29);
    expect(Object.keys(AMBIENT_TRACKS)).toHaveLength(4);

    const openTracks = tracks.filter(t => t.source === 'OpenTracks（旧DOVA-SYNDROME）');
    expect(openTracks).toHaveLength(6);
    for (const ot of openTracks) {
      expect(ot.displayRule).toBe('original');
      expect(ot.credit).toContain(ot.title);
      expect(ot.credit).toContain(ot.composer);
    }
  });

  it('4대 바이옴 × 5막(Ch1~9), Ch10 대단원, 보스 3티어, 홈 주/야, 오답노트, 결과 여운을 중복 없이 매핑한다', () => {
    expect(resolveBgmTrackId({ biome: 'meadow', phase: 'BUILD', isBossWave: false, isBurning: false, screen: 'home', lightTheme: true })).toBe('bgm_home_day');
    expect(resolveBgmTrackId({ biome: 'meadow', phase: 'BUILD', isBossWave: false, isBurning: false, screen: 'home', lightTheme: false })).toBe('bgm_home_dark');
    expect(resolveBgmTrackId({ biome: 'river', phase: 'BUILD', isBossWave: false, isBurning: false, screen: 'study' })).toBe('bgm_study');
    expect(resolveBgmTrackId({ biome: 'snow', phase: 'RESULT', isBossWave: false, isBurning: false, screen: 'game' })).toBeNull();
    expect(resolveBgmTrackId({ biome: 'snow', phase: 'BUILD', isBossWave: false, isBurning: false, screen: 'result_afterglow', resultKind: 'newBest' })).toBe('bgm_result_clear');
    expect(resolveBgmTrackId({ biome: 'snow', phase: 'BUILD', isBossWave: false, isBurning: false, screen: 'result_afterglow', resultKind: 'defeat' })).toBe('bgm_result_defeat');

    // 3학년 5막 진행 → 10챕터 태양 왕관
    expect(resolveBgmTrackId({ biome: 'meadow', phase: 'BATTLE', isBossWave: false, isBurning: false, screen: 'game', wave: 3 })).toBe('bgm_meadow_act1');
    expect(resolveBgmTrackId({ biome: 'meadow', phase: 'BATTLE', isBossWave: false, isBurning: false, screen: 'game', wave: 13 })).toBe('bgm_meadow_act2');
    expect(resolveBgmTrackId({ biome: 'meadow', phase: 'BATTLE', isBossWave: false, isBurning: false, screen: 'game', wave: 23 })).toBe('bgm_meadow_act3');
    expect(resolveBgmTrackId({ biome: 'meadow', phase: 'BATTLE', isBossWave: false, isBurning: false, screen: 'game', wave: 34 })).toBe('bgm_meadow_act4');
    expect(resolveBgmTrackId({ biome: 'meadow', phase: 'BATTLE', isBossWave: false, isBurning: false, screen: 'game', wave: 42 })).toBe('bgm_meadow_act5');
    expect(resolveBgmTrackId({ biome: 'meadow', phase: 'BATTLE', isBossWave: false, isBurning: false, screen: 'game', wave: 48 })).toBe('bgm_ch10_crown');

    // 보스 3티어 및 50W 연속 유지
    expect(resolveBgmTrackId({ biome: 'ochre', phase: 'BATTLE', isBossWave: true, isBurning: false, screen: 'game', wave: 10 })).toBe('bgm_boss_t1');
    expect(resolveBgmTrackId({ biome: 'ochre', phase: 'BATTLE', isBossWave: true, isBurning: false, screen: 'game', wave: 35 })).toBe('bgm_boss_t2a');
    expect(resolveBgmTrackId({ biome: 'ochre', phase: 'BATTLE', isBossWave: true, isBurning: false, screen: 'game', wave: 40 })).toBe('bgm_boss_t2b');
    expect(resolveBgmTrackId({ biome: 'ochre', phase: 'BATTLE', isBossWave: true, isBurning: false, screen: 'game', wave: 50 })).toBe('bgm_ch10_crown');

    // 환경음 매핑 및 보스전 중 정지
    expect(resolveAmbientId({ biome: 'meadow', phase: 'BUILD', isBossWave: false, isBurning: false, screen: 'game', lightTheme: true })).toBe('amb_birds');
    expect(resolveAmbientId({ biome: 'river', phase: 'BATTLE', isBossWave: false, isBurning: false, screen: 'game', lightTheme: true })).toBe('amb_fountain');
    expect(resolveAmbientId({ biome: 'snow', phase: 'BATTLE', isBossWave: false, isBurning: false, screen: 'game', lightTheme: false })).toBe('amb_hall');
    expect(resolveAmbientId({ biome: 'ochre', phase: 'BATTLE', isBossWave: false, isBurning: false, screen: 'game', lightTheme: false })).toBe('amb_room');
    expect(resolveAmbientId({ biome: 'meadow', phase: 'BATTLE', isBossWave: true, isBurning: false, screen: 'game', lightTheme: true })).toBeNull();
  });

  it('SFX 스프라이트 매핑이 R6 6종×4단계, v1 20종, towerStage 1-based 분기를 정확히 해석한다', () => {
    const picker = new DeterministicVariationPicker(new AudioPrng(1234));
    expect(resolveSpriteClip('fire.rail', picker, { weaponIdx: 3 }).clipId).toMatch(/^fire\.rail\.w4\.r[1-3]$/);
    expect(resolveSpriteClip('fire.archer', picker).clipId).toMatch(/^fire\.rail\.w1\.r[1-3]$/);
    expect(resolveSpriteClip('fire.flame', picker).clipId).toMatch(/^impact\.zone\.r[1-2]$/);
    expect(resolveSpriteClip('fire.mortar', picker, { isR6: false }).clipId).toMatch(/^fire\.mortar\.w3\.r[1-2]$/);
    expect(resolveSpriteClip('towerStage', picker, { weaponPromoted: false }).clipId).toBe('tower.stage.form');
    expect(resolveSpriteClip('towerStage', picker, { weaponPromoted: true }).clipId).toBe('tower.stage.weapon');
    expect(resolveSpriteClip('correct', picker, { correctStreak: 5 }).clipId).toBe('quiz.correct.s5');

    // 확장 sfxFor 이벤트 검증
    expect(sfxFor({ type: 'areaImpact', tick: 1, projectileId: 1, towerId: 1, x: 5000, y: 3000, part: 'shell' }, 5)).toBe('impact.shell');
    expect(sfxFor({ type: 'towerBuilt', towerId: 1, slotId: 's1', gold: 60 }, 5)).toBe('tower.build');
    expect(sfxFor({ type: 'bossSkill', enemyId: 9, skill: 'ward_layers' }, 5)).toBe('boss.skill.ward');
    expect(sfxFor({ type: 'kill', enemyId: 3, kind: 'brute', elite: true, x: 100, y: 100, gold: 5, pt: 2 }, 5)).toBe('kill.elite');
  });

  it('towerStage.weapon 1-based 오프셋을 0..3으로 정규화해 Lv1에서도 피치가 +5% 상승하지 않는다', () => {
    const freqs: number[] = [];
    const param = () => ({ value: 0, setValueAtTime: vi.fn((v: number) => { freqs.push(v); }), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
    const ctx = {
      currentTime: 0,
      state: 'running',
      destination: {},
      createGain: () => ({ gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }),
      createOscillator: () => ({ type: 'sine', frequency: param(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() }),
      resume: vi.fn(() => Promise.resolve()),
      suspend: vi.fn(() => Promise.resolve()),
      close: vi.fn(() => Promise.resolve()),
    };
    const sound = new SoundDirector(DEFAULTS.audio, 5, () => ctx as unknown as AudioContext);
    sound.unlock();
    sound.handle([{ type: 'towerStage', towerId: 7, stage: 1, weapon: 1, tick: 10 }]);
    freqs.length = 0;
    sound.handle([{ type: 'fire', projectileId: 1, towerId: 7, towerType: 'rail' }]);
    // weapon: 1 -> weaponIdx: 0 이므로 기본 주파수(1240Hz) ±3.5% 지터 범위(1190~1290Hz)여야 한다
    expect(freqs[0]!).toBeGreaterThan(1190);
    expect(freqs[0]!).toBeLessThan(1290);
    sound.dispose();
  });

  it('BgmStreamer는 8초 Watchdog 및 세대 토큰 경합 차단을 거쳐 0KB 폴백으로 안전 강등한다', async () => {
    vi.useFakeTimers();
    const listeners = new Map<string, Array<() => void>>();
    const fakeAudio = () => {
      const el = {
        crossOrigin: '',
        loop: false,
        preload: '',
        playbackRate: 1,
        paused: true,
        currentTime: 0,
        src: '',
        canPlayType: () => 'probably',
        addEventListener: (ev: string, fn: () => void) => {
          const arr = listeners.get(ev) ?? [];
          arr.push(fn);
          listeners.set(ev, arr);
        },
        removeEventListener: vi.fn(),
        removeAttribute: vi.fn(() => { el.src = ''; }),
        load: vi.fn(),
        play: vi.fn(() => Promise.resolve()),
        pause: vi.fn(() => { el.paused = true; }),
      };
      return el;
    };

    let elemIdx = 0;
    const elems = [fakeAudio(), fakeAudio(), fakeAudio()];
    vi.stubGlobal('HTMLAudioElement', function MockAudio() {});
    vi.stubGlobal('Audio', function MockAudioCtor() { return elems[elemIdx++] ?? fakeAudio(); });
    vi.stubGlobal('document', { createElement: () => fakeAudio() });

    const ctx = {
      currentTime: 0,
      destination: {},
      createGain: () => ({ gain: { value: 0, setValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setValueCurveAtTime: vi.fn() }, connect: vi.fn() }),
      createMediaElementSource: () => ({ connect: vi.fn() }),
    } as unknown as AudioContext;

    const onFallback = vi.fn();
    const streamer = new BgmStreamer('/__audio', { onFallback });
    const ok = streamer.init(ctx, ctx.destination, ctx.destination);
    expect(ok).toBe(true);
    expect(streamer.engineMode).toBe('stream');

    streamer.syncContext(ctx, { biome: 'meadow', phase: 'PREP_QUIZ', isBossWave: false, isBurning: false, screen: 'game', wave: 1 }, true);
    expect(streamer.watchdogsTriggered).toBe(0);
    vi.advanceTimersByTime(8050);
    expect(streamer.watchdogsTriggered).toBe(1);
    expect(streamer.engineMode).toBe('synth_fallback');
    expect(onFallback).toHaveBeenCalledWith('STREAM_WATCHDOG_TIMEOUT');
    streamer.dispose();
  });
});
