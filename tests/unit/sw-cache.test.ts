import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';

const worker = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
const origin = 'https://game.example';

test.each([
  ['navigate', '/?grade=4', 'text/html'],
  ['cors', '/assets/board.webp', 'image/webp'],
])('캐시 저장 실패 뒤에도 %s 요청에 받은 응답을 돌려준다', async (mode, pathname, contentType) => {
  const request = { method: 'GET', mode, url: `${origin}${pathname}` };
  const fresh = {
    ok: true,
    type: 'basic',
    headers: new Headers({ 'content-type': contentType }),
    clone: vi.fn(() => ({ body: 'fresh' })),
  };
  const stale = { body: 'stale' };
  const match = vi.fn().mockResolvedValue(mode === 'navigate' ? stale : undefined);
  const put = vi.fn().mockRejectedValue(new Error('QuotaExceededError'));
  const fetch = vi.fn().mockResolvedValue(fresh);
  const listeners = new Map<string, (event: unknown) => void>();
  runInNewContext(worker, {
    self: {
      location: { origin },
      registration: { scope: `${origin}/` },
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    },
    caches: { match, open: async () => ({ match, put }) },
    fetch,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
  });

  const respondWith = vi.fn<(result: Promise<unknown>) => void>();
  listeners.get('fetch')!({ request, respondWith });
  expect(respondWith).toHaveBeenCalledOnce();
  await expect(respondWith.mock.calls[0]![0]).resolves.toBe(fresh);
  expect(fetch).toHaveBeenCalledOnce();
  if (mode === 'navigate') {
    expect(fetch.mock.calls[0]![0]).toBe(`${origin}${pathname}`);
    expect(fetch.mock.calls[0]![1]).toMatchObject({ cache: 'no-cache', credentials: 'same-origin' });
  }
  expect(put).toHaveBeenCalledExactlyOnceWith(mode === 'navigate' ? `${origin}/` : request, { body: 'fresh' });
});

test('install 프리캐시는 no-cache로 shellUrl을 저장하고, activate는 현재 캐시만 남기고 이전 캐시를 정리한다', async () => {
  const stampedWorker = worker.replace('__VOCA_SW_BUILD__', 'buildbbbbbbb');
  const listeners = new Map<string, (event: unknown) => void>();
  const put = vi.fn().mockResolvedValue(undefined);
  const deletedKeys: string[] = [];
  const skipWaiting = vi.fn().mockResolvedValue(undefined);
  const claim = vi.fn().mockResolvedValue(undefined);
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    type: 'basic',
    headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
    clone: () => ({ body: 'shell-b' }),
  });

  runInNewContext(stampedWorker, {
    self: {
      location: { origin },
      registration: { scope: `${origin}/` },
      skipWaiting,
      clients: { claim },
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    },
    caches: {
      keys: vi.fn().mockResolvedValue(['voca-td-buildaaaaaaa', 'voca-td-buildbbbbbbb', 'unrelated-cache']),
      delete: vi.fn(async (key: string) => { deletedKeys.push(key); return true; }),
      open: async () => ({ put }),
    },
    fetch,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
  });

  const installWait: Promise<unknown>[] = [];
  listeners.get('install')!({ waitUntil: (p: Promise<unknown>) => installWait.push(p) });
  await Promise.all(installWait);
  expect(fetch).toHaveBeenCalledWith(`${origin}/`, expect.objectContaining({ cache: 'no-cache' }));
  expect(put).toHaveBeenCalledWith(`${origin}/`, { body: 'shell-b' });
  expect(skipWaiting).toHaveBeenCalledOnce();

  const activateWait: Promise<unknown>[] = [];
  listeners.get('activate')!({ waitUntil: (p: Promise<unknown>) => activateWait.push(p) });
  await Promise.all(activateWait);
  expect(deletedKeys).toEqual(['voca-td-buildaaaaaaa']);
  expect(claim).toHaveBeenCalledOnce();
});

test('WP-C2-07: 오프라인 폴백 시 캐시 응답을 돌려주고 clients 알림을 안전하게 보낸다', async () => {
  const postMessage = vi.fn();
  const cached = { body: 'offline-shell' };
  const listeners = new Map<string, (event: unknown) => void>();
  runInNewContext(worker, {
    self: {
      location: { origin },
      registration: { scope: `${origin}/` },
      clients: { matchAll: vi.fn().mockResolvedValue([{ postMessage }]) },
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    },
    caches: { match: vi.fn().mockResolvedValue(cached), open: async () => ({ match: vi.fn(), put: vi.fn() }) },
    fetch: vi.fn().mockRejectedValue(new Error('offline')),
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
  });

  const respondWith = vi.fn<(result: Promise<unknown>) => void>();
  listeners.get('fetch')!({ request: { method: 'GET', mode: 'navigate', url: `${origin}/` }, respondWith });
  await expect(respondWith.mock.calls[0]![0]).resolves.toBe(cached);
  expect(postMessage).toHaveBeenCalledWith({ type: 'vocabulary-td.offlineFallback' });
});

test.each(['/guide/', '/vocabulary/', '/vocabulary/grade-3/', '/vocabulary/proverbs/', '/vocabulary-game/', '/classroom/', '/check/', '/404.html'])(
  '정적 안내 페이지 %s 진입은 가로채지 않아 게임 셸 캐시를 덮어쓰지 않는다',
  pathname => {
    const listeners = new Map<string, (event: unknown) => void>();
    const fetch = vi.fn();
    const put = vi.fn();
    runInNewContext(worker, {
      self: {
        location: { origin },
        registration: { scope: `${origin}/` },
        addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
      },
      caches: { match: vi.fn(), open: async () => ({ match: vi.fn(), put }) },
      fetch,
      URL,
      AbortController,
      setTimeout,
      clearTimeout,
    });

    const respondWith = vi.fn();
    listeners.get('fetch')!({ request: { method: 'GET', mode: 'navigate', url: `${origin}${pathname}` }, respondWith });
    expect(respondWith).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  },
);

test.each(['/', '/assets/r6/home/brand-crest.webp', '/assets/audio/sfx-sprite.m4a'])(
  '/check/ 학교망 점검 요청(%s?voca-check=…)은 캐시로 대신 답하지 않고 그대로 망에 맡긴다',
  pathname => {
    const listeners = new Map<string, (event: unknown) => void>();
    const fetch = vi.fn();
    const match = vi.fn();
    const put = vi.fn();
    runInNewContext(worker, {
      self: {
        location: { origin },
        registration: { scope: `${origin}/` },
        addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
      },
      caches: { match, open: async () => ({ match, put }) },
      fetch,
      URL,
      AbortController,
      setTimeout,
      clearTimeout,
    });

    const respondWith = vi.fn();
    listeners.get('fetch')!({ request: { method: 'GET', mode: 'cors', url: `${origin}${pathname}?voca-check=1` }, respondWith });
    expect(respondWith).not.toHaveBeenCalled();
    expect(match).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  },
);

test('게임 셸 index.html 직접 진입은 계속 셸로 다룬다', async () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const fresh = { ok: true, type: 'basic', headers: new Headers({ 'content-type': 'text/html' }), clone: () => ({ body: 'shell' }) };
  const put = vi.fn().mockResolvedValue(undefined);
  runInNewContext(worker, {
    self: {
      location: { origin },
      registration: { scope: `${origin}/` },
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    },
    caches: { match: vi.fn(), open: async () => ({ match: vi.fn(), put }) },
    fetch: vi.fn().mockResolvedValue(fresh),
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
  });

  const respondWith = vi.fn<(result: Promise<unknown>) => void>();
  listeners.get('fetch')!({ request: { method: 'GET', mode: 'navigate', url: `${origin}/index.html?grade=5` }, respondWith });
  await expect(respondWith.mock.calls[0]![0]).resolves.toBe(fresh);
  expect(put).toHaveBeenCalledWith(`${origin}/`, { body: 'shell' });
});
