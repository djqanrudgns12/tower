import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const worker = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
const origin = 'https://game.example';

function bootSw(fetchImpl: ReturnType<typeof vi.fn>, putImpl = vi.fn().mockResolvedValue(undefined)) {
  const listeners = new Map<string, (event: unknown) => void>();
  runInNewContext(worker, {
    self: {
      location: { origin },
      registration: { scope: `${origin}/` },
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    },
    caches: {
      match: vi.fn().mockResolvedValue(undefined),
      open: async () => ({ match: vi.fn(), put: putImpl }),
    },
    fetch: fetchImpl,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
  });
  return { onFetch: listeners.get('fetch')!, put: putImpl };
}

describe('Service Worker 오디오 캐시 3중 가드(WP-AU-04)', () => {
  it('Range 요청과 /assets/audio/bgm/ 경로는 SW가 가로채지 않는다', () => {
    const { onFetch } = bootSw(vi.fn());

    const r1 = vi.fn();
    onFetch({
      request: { method: 'GET', mode: 'cors', url: `${origin}/assets/audio/sfx-sprite.webm`, headers: new Headers({ Range: 'bytes=0-100' }) },
      respondWith: r1,
    });
    expect(r1).not.toHaveBeenCalled();

    const r2 = vi.fn();
    onFetch({
      request: { method: 'GET', mode: 'cors', url: `${origin}/assets/audio/bgm/bgm_home_day.ogg`, headers: new Headers() },
      respondWith: r2,
    });
    expect(r2).not.toHaveBeenCalled();
  });

  it('206 응답과 1MiB 초과 정적 응답은 캐시에 저장하지 않고, sfx-sprite.webm(200, 180KB)은 캐시한다', async () => {
    const put = vi.fn().mockResolvedValue(undefined);
    const resp206 = { ok: true, status: 206, type: 'basic', headers: new Headers({ 'content-type': 'audio/webm', 'content-length': '1024' }), clone: vi.fn() };
    const respBig = { ok: true, status: 200, type: 'basic', headers: new Headers({ 'content-type': 'audio/webm', 'content-length': String(2 * 1024 * 1024) }), clone: vi.fn() };
    const respSprite = { ok: true, status: 200, type: 'basic', headers: new Headers({ 'content-type': 'audio/webm', 'content-length': String(185 * 1024) }), clone: vi.fn(() => ({ body: 'sprite' })) };

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(resp206)
      .mockResolvedValueOnce(respBig)
      .mockResolvedValueOnce(respSprite);
    const { onFetch } = bootSw(fetchMock, put);

    const w1 = vi.fn<(p: Promise<unknown>) => void>();
    onFetch({ request: { method: 'GET', mode: 'cors', url: `${origin}/assets/audio/x.webm`, headers: new Headers() }, respondWith: w1 });
    await w1.mock.calls[0]![0];
    expect(put).not.toHaveBeenCalled();

    const w2 = vi.fn<(p: Promise<unknown>) => void>();
    onFetch({ request: { method: 'GET', mode: 'cors', url: `${origin}/assets/audio/huge.webm`, headers: new Headers() }, respondWith: w2 });
    await w2.mock.calls[0]![0];
    expect(put).not.toHaveBeenCalled();

    const w3 = vi.fn<(p: Promise<unknown>) => void>();
    const spriteReq = { method: 'GET', mode: 'cors', url: `${origin}/assets/audio/sfx-sprite.webm`, headers: new Headers() };
    onFetch({ request: spriteReq, respondWith: w3 });
    await w3.mock.calls[0]![0];
    expect(put).toHaveBeenCalledWith(spriteReq, { body: 'sprite' });
  });
});
