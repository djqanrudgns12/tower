/**
 * 오디오 스트림·스프라이트 URL 해결기.
 * src/ui/**가 src/persistence/**를 직접 import하지 않도록 application 계층에서 환경 경계를 제공한다.
 */
const DEFAULT_PROD_API_BASE = 'https://voca-api.ssamuniverse.com';

export function resolveAudioBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  const metaEnv = (import.meta as { env?: Record<string, unknown> }).env ?? {};
  const explicit = typeof metaEnv.VITE_API_BASE === 'string' ? metaEnv.VITE_API_BASE.trim().replace(/\/+$/, '') : '';
  if (explicit) return `${explicit}/v1/audio`;
  if (metaEnv.DEV === true) return '/__audio';
  return `${DEFAULT_PROD_API_BASE}/v1/audio`;
}

export function resolveSfxSpriteBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  const metaEnv = (import.meta as { env?: Record<string, unknown> }).env ?? {};
  const baseUrl = typeof metaEnv.BASE_URL === 'string' ? metaEnv.BASE_URL : '/';
  const normalized = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${normalized}assets/audio/sfx-sprite`;
}
