import { generateUuidV4 } from './uuid';

// 환경설정은 기기에 따로 저장하며 전투 판정에 영향을 주지 않는다(PRD §2, §17.1).
export type FontScale = 'base' | 'large' | 'xlarge';
export type MotionMode = 'full' | 'simple' | 'minimal';
export type VolumeStepBgm = 0 | 0.1 | 0.2 | 0.35 | 0.5;
export type VolumeStepSfx = 0 | 0.2 | 0.4 | 0.6 | 0.8;

export const BGM_STEPS: readonly VolumeStepBgm[] = [0, 0.1, 0.2, 0.35, 0.5];
export const SFX_STEPS: readonly VolumeStepSfx[] = [0, 0.2, 0.4, 0.6, 0.8];

export const SETTINGS_CHANGED_EVENT = 'vocabulary-td.settingsChanged';

export interface Settings {
  /** 공개 기록은 명시적으로 켠 기기에서만 통신한다. 구 저장본은 false. */
  shareRecords?: boolean;
  /** 첫 새 게임 진입 시 순위표 공유 여부 1회 동의를 이미 물었는지 여부. */
  shareRecordsAsked?: boolean;
  fontScale: FontScale;
  /** motionMode === 'minimal'의 파생 호환 필드(PRD §17.1). */
  reducedMotion: boolean;
  lastDifficulty: string;
  lastNickname: string;
  playerId: string;
  /** 첫 연습 판을 마치거나 건너뛰었다(하위 호환 유지). */
  practiceSeen: boolean;
  /** 소리 켜기(PRD §11.5 음소거). 전투 판정과 무관하다. */
  soundOn: boolean;
  /** 마지막으로 고른 학년(3~6). */
  lastGrade: 3 | 4 | 5 | 6;
  /** 배경 음악 크기 단계(기본 0.2). */
  bgmVolume: VolumeStepBgm;
  /** 효과음 크기 단계(기본 0.4). */
  sfxVolume: VolumeStepSfx;
  /** 배경 움직임 단계: 전체('full') · 바람/낙엽만('simple') · 정지('minimal'). */
  motionMode: MotionMode;
  /** 사용자가 환경설정에서 배경 움직임 단계를 직접 선택했는지 여부. */
  motionCustomized?: boolean;
  /** 전장 길·돌 받침 고대비 보조 윤곽선 표시. */
  highContrastMap: boolean;
  /** 색약 보조 배색(Okabe-Ito 안전 색상 + 테두리 구분). */
  colorblindPalette?: boolean;
  /** 밝은 화면 색상. 예전 저장본은 어두운 화면으로 연다. */
  lightTheme?: boolean;
  lightGraphics?: boolean;
  /** 문제 보기(1~4) 단축키 번호 배지 표시. */
  showKeyHints: boolean;
  /** 학교 이름 (선택/NEIS 연동용). */
  lastSchoolName: string;
  /** NEIS 표준학교코드 (선택). */
  lastSchoolCode: string;
  /** 전투 시작 시 자동 전체화면 진입 여부(기본 true). */
  autoFullscreen?: boolean;
}

const KEY = 'vocabulary-td.settings';

function nearestStep<T extends number>(steps: readonly T[], value: unknown, fallback: T): T {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  let best = steps[0]!;
  let bestDiff = Math.abs(value - best);
  for (const s of steps) {
    const diff = Math.abs(value - s);
    if (diff < bestDiff) { best = s; bestDiff = diff; }
  }
  return best;
}

function normalizeGrade(value: unknown): 3 | 4 | 5 | 6 {
  return value === 3 || value === 4 || value === 5 || value === 6 ? value : 3;
}

function normalizeFontScale(value: unknown): FontScale {
  return value === 'base' || value === 'large' || value === 'xlarge' ? value : 'base';
}

const defaults = (): Settings => ({
  fontScale: 'base',
  shareRecords: true,
  shareRecordsAsked: true,
  // 움직임은 기본으로 모두 켠다. 기기(OS)의 '애니메이션 효과 끄기'(prefers-reduced-motion)는 따르지 않고
  // 환경설정의 배경 움직임 단계만 따른다(2026-12-14 사용자 결정: 학교 Windows PC에서 몬스터가 정지 자세로 미끄러짐).
  reducedMotion: false,
  lastDifficulty: 'Normal',
  lastNickname: '',
  playerId: generateUuidV4(),
  practiceSeen: false,
  soundOn: true,
  lastGrade: 3,
  bgmVolume: 0.2,
  sfxVolume: 0.4,
  motionMode: 'full',
  motionCustomized: false,
  highContrastMap: false,
  colorblindPalette: false,
  lightTheme: true,
  lightGraphics: false,
  showKeyHints: true,
  lastSchoolName: '',
  lastSchoolCode: '',
  autoFullscreen: true,
});

/** v1 저장본과 부분 패치를 정규화하고 motionMode ↔ reducedMotion을 일치시킨다. */
export function normalizeSettings(base: Settings, raw: Partial<Settings>): Settings {
  const motionCustomized =
    typeof raw.motionCustomized === 'boolean' ? raw.motionCustomized : Boolean(base.motionCustomized);
  let motionMode: MotionMode = base.motionMode;
  if (raw.motionMode === 'full' || raw.motionMode === 'simple' || raw.motionMode === 'minimal') {
    motionMode = raw.motionMode;
  } else if (typeof raw.reducedMotion === 'boolean') {
    motionMode = raw.reducedMotion ? 'minimal' : (base.motionMode === 'minimal' ? 'full' : base.motionMode);
  }
  // 예전 기본값은 기기의 '애니메이션 효과 끄기'를 따라 '정지'로 저장됐다. 사용자가 환경설정에서 직접 고르지 않은
  // 저장본의 '정지'는 기본값(전체 움직임)으로 되돌린다. 직접 고른 값(motionCustomized)은 그대로 둔다.
  if (motionMode === 'minimal' && !motionCustomized) motionMode = 'full';
  const reducedMotion = motionMode === 'minimal';
  // 모든 정규 판은 항상 서버 랭킹에 연동한다(이전 로컬 전용 저장본도 자동 전환).
  const shareRecords = true;
  const shareRecordsAsked = true;
  return {
    shareRecords,
    shareRecordsAsked,
    fontScale: raw.fontScale !== undefined ? normalizeFontScale(raw.fontScale) : base.fontScale,
    reducedMotion,
    lastDifficulty: typeof raw.lastDifficulty === 'string' && raw.lastDifficulty ? raw.lastDifficulty : base.lastDifficulty,
    lastNickname: typeof raw.lastNickname === 'string' ? raw.lastNickname : base.lastNickname,
    playerId: typeof raw.playerId === 'string' && raw.playerId ? raw.playerId : base.playerId,
    practiceSeen: typeof raw.practiceSeen === 'boolean' ? raw.practiceSeen : base.practiceSeen,
    soundOn: typeof raw.soundOn === 'boolean' ? raw.soundOn : base.soundOn,
    lastGrade: raw.lastGrade !== undefined ? normalizeGrade(raw.lastGrade) : base.lastGrade,
    bgmVolume: raw.bgmVolume !== undefined ? nearestStep(BGM_STEPS, raw.bgmVolume, base.bgmVolume) : base.bgmVolume,
    sfxVolume: raw.sfxVolume !== undefined ? nearestStep(SFX_STEPS, raw.sfxVolume, base.sfxVolume) : base.sfxVolume,
    motionMode,
    motionCustomized,
    highContrastMap: typeof raw.highContrastMap === 'boolean' ? raw.highContrastMap : base.highContrastMap,
    colorblindPalette: typeof raw.colorblindPalette === 'boolean' ? raw.colorblindPalette : Boolean(base.colorblindPalette),
    lightTheme: typeof raw.lightTheme === 'boolean' ? raw.lightTheme : (base.lightTheme ?? true),
    lightGraphics: typeof raw.lightGraphics === 'boolean' ? raw.lightGraphics : (base.lightGraphics ?? false),
    showKeyHints: typeof raw.showKeyHints === 'boolean' ? raw.showKeyHints : base.showKeyHints,
    lastSchoolName: typeof raw.lastSchoolName === 'string' ? raw.lastSchoolName : (base.lastSchoolName ?? ''),
    lastSchoolCode: typeof raw.lastSchoolCode === 'string' ? raw.lastSchoolCode : (base.lastSchoolCode ?? ''),
    autoFullscreen: typeof raw.autoFullscreen === 'boolean' ? raw.autoFullscreen : (base.autoFullscreen ?? true),
  };
}

let fallbackEntry: { storage: unknown; value: Settings } | null = null;

function currentStorageRef(): unknown {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

function readFallback(): Settings | null {
  if (!fallbackEntry) return null;
  const ref = currentStorageRef();
  if (ref !== null && fallbackEntry.storage !== null && ref !== fallbackEntry.storage) {
    fallbackEntry = null;
    return null;
  }
  return fallbackEntry.value;
}

export function loadSettings(): Settings {
  const base = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>;
      return normalizeSettings(base, parsed);
    }
  } catch {
    const mem = readFallback();
    if (mem) return normalizeSettings(base, mem);
  }
  const mem = readFallback();
  if (mem) return normalizeSettings(base, mem);
  saveSettings(base);
  return base;
}

export function saveSettings(settings: Settings): void {
  const ref = currentStorageRef();
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
    fallbackEntry = null;
  } catch {
    fallbackEntry = { storage: ref, value: settings };
  }
  if (typeof window !== 'undefined') queueMicrotask(() => window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT)));
}

/** 모든 기기가 항상 서버 랭킹과 연동된다(기존 호출부 호환을 위해 export 유지). */
export function isRecordSharingEnabled(): boolean {
  return true;
}
