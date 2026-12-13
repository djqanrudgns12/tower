import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './ui/styles/global.css';
import './ui/styles/accessibility.css';
import { APP_BUILD_ID } from './appMeta';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadSettings, normalizeSettings, saveSettings } from './persistence/settings';
import { App } from './ui/App';

document.documentElement.dataset.buildId = APP_BUILD_ID;
(window as Window & { __VOCA_BUILD_ID__?: string }).__VOCA_BUILD_ID__ = APP_BUILD_ID;

const root = document.getElementById('root');
if (!root) throw new Error('root 요소가 없다');

// 글꼴이 준비된 뒤 그리면 Phaser 글자·보기 줄 수 측정이 바뀌지 않는다.
// 학교 와이파이 지연·방화벽으로 글꼴 조각 요청이 정체돼도 1.2초 안에 화면을 먼저 띄운다.
const fontsReady = typeof document.fonts?.ready?.then === 'function'
  ? Promise.race([document.fonts.ready, new Promise<void>(resolve => setTimeout(resolve, 1200))])
  : Promise.resolve();

const settingsStore = { load: loadSettings, normalize: normalizeSettings, save: saveSettings };

void fontsReady.finally(() => {
  createRoot(root).render(
    <StrictMode>
      <App settingsStore={settingsStore} />
    </StrictMode>,
  );
});

window.addEventListener('vite:preloadError', event => {
  const win = window as Window & { __VOCA_PROTECT_SESSION__?: boolean };
  if (win.__VOCA_PROTECT_SESSION__) {
    event.preventDefault();
    return;
  }
  try {
    const key = 'vocabulary-td.preloadReload';
    if (sessionStorage.getItem(key) === APP_BUILD_ID) return;
    sessionStorage.setItem(key, APP_BUILD_ID);
  } catch {
    // 저장소를 못 쓰는 환경에서는 새로고침 복구를 생략해 무한 반복을 막는다.
    return;
  }
  window.location.reload();
});

const swOptIn = typeof location !== 'undefined' && new URLSearchParams(location.search).get('sw') === '1';
if (import.meta.env.PROD && 'serviceWorker' in navigator && (!navigator.webdriver || swOptIn)) {
  const registerSw = () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' })
      .then(registration => {
        let lastCheckAt = Date.now();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') return;
          const now = Date.now();
          if (now - lastCheckAt < 30_000) return;
          lastCheckAt = now;
          void registration.update().catch(() => {});
        });
      })
      .catch(() => {});
  };
  if (document.readyState === 'complete') registerSw();
  else window.addEventListener('load', registerSw, { once: true });
}
