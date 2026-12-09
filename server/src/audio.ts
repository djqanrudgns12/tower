import { errorResponse, HttpError, parseAllowedOrigins } from './http';

export interface R2Range {
  offset?: number;
  length?: number;
  suffix?: number;
}

export interface R2ObjectLike {
  readonly key: string;
  readonly size: number;
  readonly httpEtag: string;
  readonly body?: ReadableStream<Uint8Array>;
}

export interface R2BucketLike {
  head(key: string): Promise<R2ObjectLike | null>;
  get(key: string, options?: { range?: R2Range }): Promise<R2ObjectLike | null>;
}

export interface AudioEnv {
  AUDIO_BUCKET?: R2BucketLike;
  ALLOWED_ORIGINS?: string;
}

const AUDIO_PATH_RE = /^\/v1\/audio\/([a-z0-9_-]{3,48}\.(?:ogg|m4a))$/;

function extractRefererOrigin(referer: string | null): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

function parseByteRange(
  header: string,
  totalSize: number,
): { offset: number; length: number; end: number } | 'invalid' {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || totalSize <= 0) return 'invalid';
  const rawStart = m[1] ?? '';
  const rawEnd = m[2] ?? '';
  if (!rawStart && !rawEnd) return 'invalid';

  if (!rawStart && rawEnd) {
    const suffix = Number(rawEnd);
    if (!Number.isInteger(suffix) || suffix <= 0) return 'invalid';
    const len = Math.min(suffix, totalSize);
    const offset = totalSize - len;
    return { offset, length: len, end: totalSize - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isInteger(start) || start < 0 || start >= totalSize) return 'invalid';

  if (!rawEnd) {
    const length = totalSize - start;
    return { offset: start, length, end: totalSize - 1 };
  }

  const endReq = Number(rawEnd);
  if (!Number.isInteger(endReq) || endReq < start) return 'invalid';
  const end = Math.min(endReq, totalSize - 1);
  return { offset: start, length: end - start + 1, end };
}

function contentTypeFor(id: string): string {
  return id.endsWith('.ogg') ? 'audio/ogg' : 'audio/mp4';
}

function baseAudioHeaders(id: string, etag: string): Headers {
  return new Headers({
    'Content-Type': contentTypeFor(id),
    'Content-Disposition': 'inline',
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Cache-Control': 'public, max-age=2592000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
}

function etagsMatch(ifNoneMatch: string | null, httpEtag: string): boolean {
  if (!ifNoneMatch) return false;
  const norm = (s: string) => s.trim().replace(/^W\//i, '').replace(/^"|"$/g, '');
  return ifNoneMatch.split(',').some(part => norm(part) === norm(httpEtag));
}

export async function handleAudioRequest(request: Request, env: AudioEnv, url: URL): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }), {
      status: 405,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Allow: 'GET, HEAD, OPTIONS',
      },
    });
  }

  const match = AUDIO_PATH_RE.exec(url.pathname);
  if (!match) {
    return errorResponse(new HttpError(400, 'INVALID_AUDIO_ID'));
  }

  const dest = request.headers.get('Sec-Fetch-Dest');
  if (dest === 'document') {
    return errorResponse(new HttpError(403, 'AUDIO_DIRECT_ACCESS_DENIED'));
  }

  const origin = request.headers.get('Origin');
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  if (origin === null) {
    const refOrigin = extractRefererOrigin(request.headers.get('Referer'));
    if (!refOrigin || !allowed.has(refOrigin)) {
      return errorResponse(new HttpError(403, 'AUDIO_HOTLINK_DENIED'));
    }
  }

  if (!env.AUDIO_BUCKET) {
    return errorResponse(new HttpError(503, 'AUDIO_BUCKET_UNAVAILABLE'));
  }

  const id = match[1]!;
  const key = `bgm/v1/${id}`;
  const head = await env.AUDIO_BUCKET.head(key);
  if (!head) {
    return errorResponse(new HttpError(404, 'AUDIO_NOT_FOUND'));
  }

  if (etagsMatch(request.headers.get('If-None-Match'), head.httpEtag)) {
    return new Response(null, {
      status: 304,
      headers: baseAudioHeaders(id, head.httpEtag),
    });
  }

  if (request.method === 'HEAD') {
    const headers = baseAudioHeaders(id, head.httpEtag);
    headers.set('Content-Length', String(head.size));
    return new Response(null, { status: 200, headers });
  }

  const rangeHeader = request.headers.get('Range');
  if (rangeHeader) {
    const parsed = parseByteRange(rangeHeader, head.size);
    if (parsed === 'invalid') {
      return new Response(JSON.stringify({ error: 'RANGE_NOT_SATISFIABLE' }), {
        status: 416,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Range': `bytes */${head.size}`,
        },
      });
    }

    const obj = await env.AUDIO_BUCKET.get(key, {
      range: { offset: parsed.offset, length: parsed.length },
    });
    if (!obj || !obj.body) {
      return errorResponse(new HttpError(404, 'AUDIO_NOT_FOUND'));
    }

    const headers = baseAudioHeaders(id, obj.httpEtag);
    headers.set('Content-Range', `bytes ${parsed.offset}-${parsed.end}/${head.size}`);
    headers.set('Content-Length', String(parsed.length));
    return new Response(obj.body, { status: 206, headers });
  }

  const obj = await env.AUDIO_BUCKET.get(key);
  if (!obj || !obj.body) {
    return errorResponse(new HttpError(404, 'AUDIO_NOT_FOUND'));
  }
  const headers = baseAudioHeaders(id, obj.httpEtag);
  headers.set('Content-Length', String(obj.size));
  return new Response(obj.body, { status: 200, headers });
}
