import { useSyncExternalStore } from 'react';

interface FullscreenDocument extends Document {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export interface FullscreenState {
  supported: boolean;
  active: boolean;
}

function isIosPhone(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPod/i.test(ua);
}

/** 자동화 브라우저(Playwright E2E 등)에서는 뷰포트 크기 변형을 막기 위해 자동 진입을 생략한다. */
export function isAutomatedBrowser(): boolean {
  return typeof navigator !== 'undefined' && navigator.webdriver === true;
}

export function supportsFullscreen(): boolean {
  if (typeof document === 'undefined' || isIosPhone()) return false;
  const doc = document as FullscreenDocument;
  const root = document.documentElement as FullscreenElement | null;
  const enabled = Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
  const canRequest = Boolean(root && (typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function'));
  return enabled && canRequest;
}

export function isFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

/**
 * 사용자 클릭 제스처 내부에서 호출해야 브라우저 권한 거부를 피할 수 있다.
 * 실패 시 예외를 삼켜 게임 진입 흐름을 방해하지 않는다.
 */
export async function enterFullscreen(): Promise<boolean> {
  if (!supportsFullscreen()) return false;
  if (isFullscreen()) return true;
  const root = document.documentElement as FullscreenElement;
  try {
    if (typeof root.requestFullscreen === 'function') {
      await root.requestFullscreen();
      return true;
    }
    if (typeof root.webkitRequestFullscreen === 'function') {
      await root.webkitRequestFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function exitFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined' || !isFullscreen()) return false;
  const doc = document as FullscreenDocument;
  try {
    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
      return true;
    }
    if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function toggleFullscreen(): Promise<boolean> {
  return isFullscreen() ? !(await exitFullscreen()) : enterFullscreen();
}

let cachedState: FullscreenState | null = null;

function snapshot(): FullscreenState {
  const supported = supportsFullscreen();
  const active = isFullscreen();
  if (!cachedState || cachedState.supported !== supported || cachedState.active !== active) {
    cachedState = { supported, active };
  }
  return cachedState;
}

function subscribe(cb: () => void) {
  if (typeof document === 'undefined') return () => undefined;
  document.addEventListener('fullscreenchange', cb);
  document.addEventListener('webkitfullscreenchange', cb);
  return () => {
    document.removeEventListener('fullscreenchange', cb);
    document.removeEventListener('webkitfullscreenchange', cb);
  };
}

export function useFullscreen(): FullscreenState & { toggle(): void } {
  const state = useSyncExternalStore(subscribe, snapshot, () => ({ supported: false, active: false }));
  return { ...state, toggle: () => { void toggleFullscreen(); } };
}
