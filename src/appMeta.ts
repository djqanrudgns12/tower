/** 앱 전역 버전·빌드 ID·국영문 제품명·테마 색상 메타데이터. */
export const APP_VERSION = '2.0.1' as const;
export const APP_NAME_KO = '어휘력 타워 디펜스' as const;
export const APP_NAME_EN = 'Korean Tower Defense' as const;
export const THEME_COLOR_LIGHT = '#EFE9DC' as const;
export const THEME_COLOR_DARK = '#1B1815' as const;

export function getAppBuildId(): string {
  if (typeof document === 'undefined') return 'dev';
  const raw = document.querySelector<HTMLMetaElement>('meta[name="build-id"]')?.content?.trim();
  if (!raw || raw === '__VOCA_BUILD_ID__') return 'dev';
  return raw;
}

export const APP_BUILD_ID = getAppBuildId();
