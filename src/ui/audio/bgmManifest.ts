import type { AudioBiome, AudioPhase, ResultFanfareKind } from './scales';
import type { ReadingFocusState } from './ducking';

export type AppAudioScreen = 'home' | 'study' | 'game' | 'result' | 'result_afterglow';

export type BgmTrackId =
  | 'bgm_home_day'
  | 'bgm_home_dark'
  | 'bgm_study'
  | 'bgm_result_clear'
  | 'bgm_result_defeat'
  | 'bgm_meadow_act1'
  | 'bgm_meadow_act2'
  | 'bgm_meadow_act3'
  | 'bgm_meadow_act4'
  | 'bgm_meadow_act5'
  | 'bgm_river_act1'
  | 'bgm_river_act2'
  | 'bgm_river_act3'
  | 'bgm_river_act4'
  | 'bgm_river_act5'
  | 'bgm_ochre_act1'
  | 'bgm_ochre_act2'
  | 'bgm_ochre_act3'
  | 'bgm_ochre_act4'
  | 'bgm_ochre_act5'
  | 'bgm_snow_act1'
  | 'bgm_snow_act2'
  | 'bgm_snow_act3'
  | 'bgm_snow_act4'
  | 'bgm_snow_act5'
  | 'bgm_ch10_crown'
  | 'bgm_boss_t1'
  | 'bgm_boss_t2a'
  | 'bgm_boss_t2b';

export type AmbientId = 'amb_birds' | 'amb_fountain' | 'amb_hall' | 'amb_room';

export type CreditDisplayRule = 'original' | 'standard';

export interface BgmTrackMeta {
  readonly id: BgmTrackId;
  readonly fileStem: BgmTrackId;
  readonly sourceId: string;
  readonly title: string;
  readonly composer: string;
  readonly source: '甘茶の音楽工房' | 'OpenTracks（旧DOVA-SYNDROME）';
  readonly license: string;
  readonly credit: string;
  readonly displayRule: CreditDisplayRule;
  readonly durationSec: number;
  readonly targetLufs: number;
}

export interface AmbientMeta {
  readonly id: AmbientId;
  readonly fileStem: AmbientId;
  readonly sourceId: string;
  readonly label: string;
  readonly author: string;
  readonly source: 'Freesound';
  readonly license: 'CC0 1.0';
  readonly credit: string;
  readonly targetLufs: number;
}

export interface BgmResolveContext {
  readonly biome: AudioBiome;
  readonly phase: AudioPhase;
  readonly isBossWave: boolean;
  readonly isBurning: boolean;
  readonly screen?: AppAudioScreen;
  readonly wave?: number;
  readonly chapterIndex?: number;
  readonly readingFocus?: ReadingFocusState;
  readonly lightTheme?: boolean;
  readonly resultKind?: ResultFanfareKind;
}

const AMACHA_CREDIT = '甘茶の音楽工房 (amachamusic.chagasi.com)';
const AMACHA_LICENSE = '甘茶 이용규약(표기 권장)';
const OPENTRACKS_LICENSE = 'OpenTracks License (상업·웹앱 무료, 원제 표기, 파일 추출 불가)';

export const BGM_TRACKS: Readonly<Record<BgmTrackId, BgmTrackMeta>> = {
  bgm_home_day: {
    id: 'bgm_home_day',
    fileStem: 'bgm_home_day',
    sourceId: 'amacha-24',
    title: '雨上がりの空に',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「雨上がりの空に」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 158,
    targetLufs: -18,
  },
  bgm_home_dark: {
    id: 'bgm_home_dark',
    fileStem: 'bgm_home_dark',
    sourceId: 'amacha-30',
    title: 'ジェーン・グレイの肖像',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「ジェーン・グレイの肖像」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 149,
    targetLufs: -18,
  },
  bgm_study: {
    id: 'bgm_study',
    fileStem: 'bgm_study',
    sourceId: 'amacha-42',
    title: '赤毛のアン～よろこびの白い道',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「赤毛のアン～よろこびの白い道」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 111,
    targetLufs: -18,
  },
  bgm_result_clear: {
    id: 'bgm_result_clear',
    fileStem: 'bgm_result_clear',
    sourceId: 'amacha-23',
    title: '明日へ続く空',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「明日へ続く空」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 162,
    targetLufs: -18,
  },
  bgm_result_defeat: {
    id: 'bgm_result_defeat',
    fileStem: 'bgm_result_defeat',
    sourceId: 'amacha-46',
    title: '夕べの星',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「夕べの星」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 154,
    targetLufs: -18,
  },
  bgm_meadow_act1: {
    id: 'bgm_meadow_act1',
    fileStem: 'bgm_meadow_act1',
    sourceId: 'amacha-26',
    title: '楽しい冒険',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「楽しい冒険」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 106,
    targetLufs: -18,
  },
  bgm_meadow_act2: {
    id: 'bgm_meadow_act2',
    fileStem: 'bgm_meadow_act2',
    sourceId: 'opentracks-23766',
    title: 'Seasons',
    composer: 'のる',
    source: 'OpenTracks（旧DOVA-SYNDROME）',
    license: OPENTRACKS_LICENSE,
    credit: '「Seasons」 作曲: のる / フリーBGM OpenTracks（旧DOVA-SYNDROME）',
    displayRule: 'original',
    durationSec: 184,
    targetLufs: -18,
  },
  bgm_meadow_act3: {
    id: 'bgm_meadow_act3',
    fileStem: 'bgm_meadow_act3',
    sourceId: 'opentracks-14483',
    title: '腹ペコうさぎの冒険',
    composer: '秦暁',
    source: 'OpenTracks（旧DOVA-SYNDROME）',
    license: OPENTRACKS_LICENSE,
    credit: '「腹ペコうさぎの冒険」 作曲: 秦暁 / フリーBGM OpenTracks（旧DOVA-SYNDROME）',
    displayRule: 'original',
    durationSec: 150,
    targetLufs: -18,
  },
  bgm_meadow_act4: {
    id: 'bgm_meadow_act4',
    fileStem: 'bgm_meadow_act4',
    sourceId: 'amacha-52',
    title: 'ミルキーウェイ',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「ミルキーウェイ」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 228,
    targetLufs: -18,
  },
  bgm_meadow_act5: {
    id: 'bgm_meadow_act5',
    fileStem: 'bgm_meadow_act5',
    sourceId: 'amacha-32',
    title: '月明かりの庭園',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「月明かりの庭園」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 171,
    targetLufs: -18,
  },
  bgm_river_act1: {
    id: 'bgm_river_act1',
    fileStem: 'bgm_river_act1',
    sourceId: 'amacha-21',
    title: 'お出かけ日和',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「お出かけ日和」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 89,
    targetLufs: -18,
  },
  bgm_river_act2: {
    id: 'bgm_river_act2',
    fileStem: 'bgm_river_act2',
    sourceId: 'opentracks-23692',
    title: '夏の海風',
    composer: 'のる',
    source: 'OpenTracks（旧DOVA-SYNDROME）',
    license: OPENTRACKS_LICENSE,
    credit: '「夏の海風」 作曲: のる / フリーBGM OpenTracks（旧DOVA-SYNDROME）',
    displayRule: 'original',
    durationSec: 185,
    targetLufs: -18,
  },
  bgm_river_act3: {
    id: 'bgm_river_act3',
    fileStem: 'bgm_river_act3',
    sourceId: 'opentracks-14539',
    title: '魔法使いの箱庭',
    composer: '秦暁',
    source: 'OpenTracks（旧DOVA-SYNDROME）',
    license: OPENTRACKS_LICENSE,
    credit: '「魔法使いの箱庭」 作曲: 秦暁 / フリーBGM OpenTracks（旧DOVA-SYNDROME）',
    displayRule: 'original',
    durationSec: 117,
    targetLufs: -18,
  },
  bgm_river_act4: {
    id: 'bgm_river_act4',
    fileStem: 'bgm_river_act4',
    sourceId: 'amacha-58',
    title: '蛍舞う空',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「蛍舞う空」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 226,
    targetLufs: -18,
  },
  bgm_river_act5: {
    id: 'bgm_river_act5',
    fileStem: 'bgm_river_act5',
    sourceId: 'amacha-54',
    title: 'オーヴⅡ',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「オーヴⅡ」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 151,
    targetLufs: -18,
  },
  bgm_ochre_act1: {
    id: 'bgm_ochre_act1',
    fileStem: 'bgm_ochre_act1',
    sourceId: 'amacha-80',
    title: '秋の野を行く',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「秋の野を行く」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 120,
    targetLufs: -18,
  },
  bgm_ochre_act2: {
    id: 'bgm_ochre_act2',
    fileStem: 'bgm_ochre_act2',
    sourceId: 'amacha-31',
    title: 'クロスワートの白い丘',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「クロスワートの白い丘」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 130,
    targetLufs: -18,
  },
  bgm_ochre_act3: {
    id: 'bgm_ochre_act3',
    fileStem: 'bgm_ochre_act3',
    sourceId: 'user-16',
    title: '6人のラッパ吹き',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「6人のラッパ吹き」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 118,
    targetLufs: -18,
  },
  bgm_ochre_act4: {
    id: 'bgm_ochre_act4',
    fileStem: 'bgm_ochre_act4',
    sourceId: 'opentracks-22955',
    title: '祈りを胸に、歌を天に',
    composer: 'のる',
    source: 'OpenTracks（旧DOVA-SYNDROME）',
    license: OPENTRACKS_LICENSE,
    credit: '「祈りを胸に、歌を天に」 作曲: のる / フリーBGM OpenTracks（旧DOVA-SYNDROME）',
    displayRule: 'original',
    durationSec: 145,
    targetLufs: -18,
  },
  bgm_ochre_act5: {
    id: 'bgm_ochre_act5',
    fileStem: 'bgm_ochre_act5',
    sourceId: 'amacha-51',
    title: 'オーヴⅠ',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「オーヴⅠ」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 124,
    targetLufs: -18,
  },
  bgm_snow_act1: {
    id: 'bgm_snow_act1',
    fileStem: 'bgm_snow_act1',
    sourceId: 'amacha-29',
    title: '雪の広原',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「雪の広原」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 150,
    targetLufs: -18,
  },
  bgm_snow_act2: {
    id: 'bgm_snow_act2',
    fileStem: 'bgm_snow_act2',
    sourceId: 'amacha-28',
    title: '月の都',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「月の都」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 168,
    targetLufs: -18,
  },
  bgm_snow_act3: {
    id: 'bgm_snow_act3',
    fileStem: 'bgm_snow_act3',
    sourceId: 'amacha-33',
    title: 'お城の舞踏会',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「お城の舞踏会」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 118,
    targetLufs: -18,
  },
  bgm_snow_act4: {
    id: 'bgm_snow_act4',
    fileStem: 'bgm_snow_act4',
    sourceId: 'opentracks-23544',
    title: '玻璃の洞窟',
    composer: 'のる',
    source: 'OpenTracks（旧DOVA-SYNDROME）',
    license: OPENTRACKS_LICENSE,
    credit: '「玻璃の洞窟」 作曲: のる / フリーBGM OpenTracks（旧DOVA-SYNDROME）',
    displayRule: 'original',
    durationSec: 228,
    targetLufs: -18,
  },
  bgm_snow_act5: {
    id: 'bgm_snow_act5',
    fileStem: 'bgm_snow_act5',
    sourceId: 'amacha-81',
    title: '粉雪のワルツ',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「粉雪のワルツ」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 123,
    targetLufs: -18,
  },
  bgm_ch10_crown: {
    id: 'bgm_ch10_crown',
    fileStem: 'bgm_ch10_crown',
    sourceId: 'amacha-35',
    title: '夜明けの賛歌',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「夜明けの賛歌」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 157,
    targetLufs: -18,
  },
  bgm_boss_t1: {
    id: 'bgm_boss_t1',
    fileStem: 'bgm_boss_t1',
    sourceId: 'amacha-67',
    title: '王様とお城',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「王様とお城」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 115,
    targetLufs: -18,
  },
  bgm_boss_t2a: {
    id: 'bgm_boss_t2a',
    fileStem: 'bgm_boss_t2a',
    sourceId: 'user-4',
    title: 'モーツァルト風オマージュ',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「モーツァルト風オマージュ」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 89,
    targetLufs: -18,
  },
  bgm_boss_t2b: {
    id: 'bgm_boss_t2b',
    fileStem: 'bgm_boss_t2b',
    sourceId: 'user-6',
    title: 'ヴェルディ風オマージュ',
    composer: '甘茶',
    source: '甘茶の音楽工房',
    license: AMACHA_LICENSE,
    credit: `「ヴェルディ風オマージュ」 / ${AMACHA_CREDIT}`,
    displayRule: 'standard',
    durationSec: 124,
    targetLufs: -18,
  },
};

export const AMBIENT_TRACKS: Readonly<Record<AmbientId, AmbientMeta>> = {
  amb_birds: {
    id: 'amb_birds',
    fileStem: 'amb_birds',
    sourceId: 'fs-274134',
    label: '들판 새소리',
    author: 'brick_on_de',
    source: 'Freesound',
    license: 'CC0 1.0',
    credit: 'birds-in-park-2 by brick_on_de (Freesound, CC0 1.0)',
    targetLufs: -38,
  },
  amb_fountain: {
    id: 'amb_fountain',
    fileStem: 'amb_fountain',
    sourceId: 'fs-434815',
    label: '맑은 물결 소리',
    author: 'kkingotu',
    source: 'Freesound',
    license: 'CC0 1.0',
    credit: 'garden-fountain by kkingotu (Freesound, CC0 1.0)',
    targetLufs: -40,
  },
  amb_hall: {
    id: 'amb_hall',
    fileStem: 'amb_hall',
    sourceId: 'fs-569166',
    label: '조용한 성채 공간음',
    author: 'gravity_proof',
    source: 'Freesound',
    license: 'CC0 1.0',
    credit: 'museum-ambience by gravity_proof (Freesound, CC0 1.0)',
    targetLufs: -42,
  },
  amb_room: {
    id: 'amb_room',
    fileStem: 'amb_room',
    sourceId: 'fs-641306',
    label: '차분한 실내 공기',
    author: 'aleclubin',
    source: 'Freesound',
    license: 'CC0 1.0',
    credit: 'house-room-tone by aleclubin (Freesound, CC0 1.0)',
    targetLufs: -42,
  },
};

export const FOLEY_CREDITS: readonly string[] = [
  'page-turn-1, page-turn-2 by owlstorm (Freesound, CC0 1.0)',
  'door-close-4 by stubb (Freesound, CC0 1.0)',
  'fabric-sofa-rubbing-wooshes by sonicquinn (Freesound, CC0 1.0)',
  'applause-polite-short-echoey-space by peridactyloptrix (Freesound, CC0 1.0)',
  'wood_10a_startassneakers_walk by sturmankin (Freesound, CC0 1.0)',
  'foley_object_clock_old_tick by nox_sound (Freesound, CC0 1.0)',
];

const BIOME_ACT_TABLE: Readonly<Record<AudioBiome, readonly [BgmTrackId, BgmTrackId, BgmTrackId, BgmTrackId, BgmTrackId]>> = {
  meadow: ['bgm_meadow_act1', 'bgm_meadow_act2', 'bgm_meadow_act3', 'bgm_meadow_act4', 'bgm_meadow_act5'],
  river: ['bgm_river_act1', 'bgm_river_act2', 'bgm_river_act3', 'bgm_river_act4', 'bgm_river_act5'],
  ochre: ['bgm_ochre_act1', 'bgm_ochre_act2', 'bgm_ochre_act3', 'bgm_ochre_act4', 'bgm_ochre_act5'],
  snow: ['bgm_snow_act1', 'bgm_snow_act2', 'bgm_snow_act3', 'bgm_snow_act4', 'bgm_snow_act5'],
};

/** 웨이브(1~50+)에서 0~9 챕터 인덱스를 산출한다. */
export function resolveChapterIndex(ctx: Pick<BgmResolveContext, 'chapterIndex' | 'wave'>): number {
  if (ctx.chapterIndex !== undefined && Number.isFinite(ctx.chapterIndex)) {
    return Math.max(0, Math.min(9, Math.floor(ctx.chapterIndex)));
  }
  const wave = ctx.wave ?? 1;
  return Math.max(0, Math.min(9, Math.floor((Math.max(1, wave) - 1) / 5)));
}

/** 현재 국면·화면·학년 바이옴·5웨이브 챕터에서 재생할 BGM 트랙 ID를 결정한다. */
export function resolveBgmTrackId(ctx: BgmResolveContext): BgmTrackId | null {
  if (ctx.phase === 'RESULT' || ctx.screen === 'result') {
    return null;
  }
  if (ctx.screen === 'result_afterglow') {
    return ctx.resultKind === 'defeat' ? 'bgm_result_defeat' : 'bgm_result_clear';
  }
  if (ctx.screen === 'home') {
    return ctx.lightTheme ? 'bgm_home_day' : 'bgm_home_dark';
  }
  if (ctx.screen === 'study') {
    return 'bgm_study';
  }

  const chapterIdx = resolveChapterIndex(ctx);
  if (ctx.isBossWave && (ctx.phase === 'BATTLE' || ctx.phase === 'BOSS')) {
    if (chapterIdx >= 9) return 'bgm_ch10_crown';
    if (chapterIdx >= 5) {
      const wave = ctx.wave ?? (chapterIdx + 1) * 5;
      return wave % 10 === 5 ? 'bgm_boss_t2a' : 'bgm_boss_t2b';
    }
    return 'bgm_boss_t1';
  }

  if (chapterIdx >= 9) return 'bgm_ch10_crown';
  const actIdx = chapterIdx >= 8 ? 4 : chapterIdx >= 6 ? 3 : chapterIdx >= 4 ? 2 : chapterIdx >= 2 ? 1 : 0;
  return BIOME_ACT_TABLE[ctx.biome][actIdx]!;
}

/** 현재 장면·바이옴·주야간에 맞는 바닥 환경음 ID를 결정한다. */
export function resolveAmbientId(ctx: BgmResolveContext): AmbientId | null {
  if (ctx.phase === 'RESULT' || ctx.screen === 'result') return null;
  if (ctx.isBossWave && (ctx.phase === 'BATTLE' || ctx.phase === 'BOSS')) return null;
  if (ctx.screen === 'study' || ctx.screen === 'result_afterglow') return 'amb_room';
  if (ctx.screen === 'home') {
    return ctx.lightTheme ? 'amb_birds' : 'amb_room';
  }
  if (ctx.lightTheme === false) {
    if (ctx.biome === 'ochre') return 'amb_room';
    if (ctx.biome === 'river') return 'amb_fountain';
    return 'amb_hall';
  }
  if (ctx.biome === 'meadow') return 'amb_birds';
  if (ctx.biome === 'river') return 'amb_fountain';
  return 'amb_hall';
}
