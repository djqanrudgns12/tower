import { describe, expect, it } from 'vitest';
import { handleRequest, type Env } from '../../src/app';
import type { R2BucketLike, R2ObjectLike } from '../../src/audio';
import type { D1DatabaseLike } from '../../src/db';
import { TEST_ORIGIN } from '../support/harness';

function mockBucket(files: Record<string, Uint8Array>): R2BucketLike {
  return {
    async head(key: string): Promise<R2ObjectLike | null> {
      const data = files[key];
      if (!data) return null;
      return { key, size: data.byteLength, httpEtag: `"etag-${key}"` };
    },
    async get(key: string, options): Promise<R2ObjectLike | null> {
      const data = files[key];
      if (!data) return null;
      const range = options?.range;
      const offset = range?.offset ?? 0;
      const length = range?.length ?? data.byteLength - offset;
      const slice = data.subarray(offset, offset + length);
      const body = new ReadableStream<Uint8Array>({
        start(ctrl) {
          ctrl.enqueue(slice);
          ctrl.close();
        },
      });
      return { key, size: data.byteLength, httpEtag: `"etag-${key}"`, body };
    },
  };
}

function makeEnv(bucket?: R2BucketLike): Env {
  return {
    DB: {} as D1DatabaseLike,
    ALLOWED_ORIGINS: TEST_ORIGIN,
    ...(bucket ? { AUDIO_BUCKET: bucket } : {}),
  };
}

const SAMPLE = new TextEncoder().encode('0123456789ABCDEF');

describe('/v1/audio/:id R2 보안 스트리밍(WP-AU-03)', () => {
  const env = makeEnv(mockBucket({ 'bgm/v1/bgm_home_day.ogg': SAMPLE }));
  const deps = { now: () => 1_700_000_000_000 };

  it('외부 Origin, 무Referer, Sec-Fetch-Dest: document 직접 열기를 모두 403으로 차단한다', async () => {
    const badOrigin = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', { headers: { Origin: 'https://evil.example' } }),
      env,
      deps,
    );
    expect(badOrigin.status).toBe(403);

    const noRef = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg'),
      env,
      deps,
    );
    expect(noRef.status).toBe(403);
    expect((await noRef.json() as { error: string }).error).toBe('AUDIO_HOTLINK_DENIED');

    const directDoc = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', {
        headers: { Referer: `${TEST_ORIGIN}/play`, 'Sec-Fetch-Dest': 'document' },
      }),
      env,
      deps,
    );
    expect(directDoc.status).toBe(403);
    expect((await directDoc.json() as { error: string }).error).toBe('AUDIO_DIRECT_ACCESS_DENIED');
  });

  it('경로 순회·허용 외 확장자는 400, 미존재는 404, 비허용 메서드는 405, 미바인딩은 503을 반환한다', async () => {
    const invalid = await handleRequest(
      new Request('https://api.example/v1/audio/bad.mp3', { headers: { Origin: TEST_ORIGIN } }),
      env,
      deps,
    );
    expect(invalid.status).toBe(400);

    const traversal = await handleRequest(
      new Request('https://api.example/v1/audio/..%2Fsecret.ogg', { headers: { Origin: TEST_ORIGIN } }),
      env,
      deps,
    );
    expect(traversal.status).toBe(400);

    const notFound = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_missing.ogg', { headers: { Origin: TEST_ORIGIN } }),
      env,
      deps,
    );
    expect(notFound.status).toBe(404);

    const badMethod = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', { method: 'POST', headers: { Origin: TEST_ORIGIN } }),
      env,
      deps,
    );
    expect(badMethod.status).toBe(405);

    const noBucket = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', { headers: { Origin: TEST_ORIGIN } }),
      makeEnv(undefined),
      deps,
    );
    expect(noBucket.status).toBe(503);
  });

  it('PLAYER_SALT 없이도 허용 출처 GET/HEAD/206 Range/416/304를 inline·immutable 헤더로 처리한다', async () => {
    const full = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', { headers: { Origin: TEST_ORIGIN } }),
      env,
      deps,
    );
    expect(full.status).toBe(200);
    expect(full.headers.get('Content-Type')).toBe('audio/ogg');
    expect(full.headers.get('Content-Disposition')).toBe('inline');
    expect(full.headers.get('Accept-Ranges')).toBe('bytes');
    expect(full.headers.get('Cache-Control')).toContain('immutable');
    expect(full.headers.get('Access-Control-Expose-Headers')).toContain('Content-Range');
    expect(await full.text()).toBe('0123456789ABCDEF');

    // HEAD
    const head = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', { method: 'HEAD', headers: { Origin: TEST_ORIGIN } }),
      env,
      deps,
    );
    expect(head.status).toBe(200);
    expect(head.headers.get('Content-Length')).toBe('16');

    // 3종 Range -> 206
    const r1 = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', {
        headers: { Origin: TEST_ORIGIN, Range: 'bytes=0-3' },
      }),
      env,
      deps,
    );
    expect(r1.status).toBe(206);
    expect(r1.headers.get('Content-Range')).toBe('bytes 0-3/16');
    expect(await r1.text()).toBe('0123');

    const r2 = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', {
        headers: { Referer: `${TEST_ORIGIN}/`, Range: 'bytes=12-' },
      }),
      env,
      deps,
    );
    expect(r2.status).toBe(206);
    expect(await r2.text()).toBe('CDEF');

    const r3 = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', {
        headers: { Origin: TEST_ORIGIN, Range: 'bytes=-4' },
      }),
      env,
      deps,
    );
    expect(r3.status).toBe(206);
    expect(await r3.text()).toBe('CDEF');

    // 416 Range Not Satisfiable
    const r416 = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', {
        headers: { Origin: TEST_ORIGIN, Range: 'bytes=999-1000' },
      }),
      env,
      deps,
    );
    expect(r416.status).toBe(416);
    expect(r416.headers.get('Content-Range')).toBe('bytes */16');

    // 304 ETag
    const r304 = await handleRequest(
      new Request('https://api.example/v1/audio/bgm_home_day.ogg', {
        headers: { Origin: TEST_ORIGIN, 'If-None-Match': '"etag-bgm/v1/bgm_home_day.ogg"' },
      }),
      env,
      deps,
    );
    expect(r304.status).toBe(304);
  });
});
