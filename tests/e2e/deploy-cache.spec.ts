import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { expect, test } from './tower-browser';

const swTemplate = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

function createDeployServer() {
  let activeBuild = { id: 'aaaa1111aaaa', chunk: 'index-BUILD_A.js' };
  const requests: { url: string; cacheControl: string | undefined; ifNoneMatch: string | undefined }[] = [];

  const server = createServer((req, res) => {
    const urlPath = (req.url ?? '/').split('?')[0] ?? '/';
    requests.push({
      url: urlPath,
      cacheControl: req.headers['cache-control'],
      ifNoneMatch: req.headers['if-none-match'],
    });

    if (urlPath === '/' || urlPath === '/index.html') {
      const etag = `"html-${activeBuild.id}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, {
          'Cache-Control': 'public, max-age=600',
          ETag: etag,
        });
        res.end();
        return;
      }
      const html = `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="build-id" content="${activeBuild.id}" />
    <title>Deploy Cache Verification</title>
  </head>
  <body>
    <main>
      <div id="build-badge" data-build="${activeBuild.id}">build:${activeBuild.id}</div>
      <div id="bundle-badge">pending</div>
      <div id="offline-notice">online</div>
    </main>
    <script type="module" src="/assets/${activeBuild.chunk}"></script>
    <script>
      const meta = document.querySelector('meta[name="build-id"]')?.getAttribute('content') || 'dev';
      document.documentElement.dataset.buildId = meta;
      window.__VOCA_BUILD_ID__ = meta;
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', event => {
          if (event.data && event.data.type === 'vocabulary-td.offlineFallback') {
            window.__OFFLINE_FALLBACK__ = true;
            document.getElementById('offline-notice').textContent = 'offline-fallback';
          }
        });
        navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(reg => {
          window.__SW_REG__ = reg;
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') reg.update().catch(() => {});
          });
        });
      }
    </script>
  </body>
</html>`;
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=600',
        ETag: etag,
      });
      res.end(html);
      return;
    }

    if (urlPath === '/sw.js') {
      const etag = `"sw-${activeBuild.id}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, {
          'Cache-Control': 'public, max-age=600',
          ETag: etag,
        });
        res.end();
        return;
      }
      const body = swTemplate.replace('__VOCA_SW_BUILD__', activeBuild.id);
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=600',
        ETag: etag,
      });
      res.end(body);
      return;
    }

    if (urlPath.startsWith('/assets/index-') && urlPath.endsWith('.js')) {
      const match = urlPath.match(/^\/assets\/(index-([A-Z0-9_]+)\.js)$/);
      const chunkName = match?.[1] ?? activeBuild.chunk;
      const buildTag = match?.[2] ?? activeBuild.id;
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      res.end(
        `window.__APP_BUNDLE__ = ${JSON.stringify(chunkName)}; document.getElementById('bundle-badge').textContent = ${JSON.stringify(chunkName + ':' + buildTag)};`,
      );
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  return {
    server,
    requests,
    setBuild(id: string, chunk: string) {
      activeBuild = { id, chunk };
    },
  };
}

test('A→B→C 배포 시 max-age=600 HTML 재검증, SW 갱신, 구 캐시 삭제, 빌드 ID 노출, 오프라인 폴백이 모두 동작한다', async ({ context, page }) => {
  const srv = createDeployServer();
  await new Promise<void>(resolve => srv.server.listen(0, '127.0.0.1', resolve));
  const address = srv.server.address();
  if (!address || typeof address === 'string') throw new Error('서버 포트 바인딩 실패');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. 빌드 A 진입: SW A 활성화, 캐시 voca-td-aaaa1111aaaa 생성, 빌드 ID 노출
    await page.goto(baseUrl);
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await expect(page.locator('#build-badge')).toHaveText('build:aaaa1111aaaa');
    await expect(page.locator('#bundle-badge')).toHaveText('index-BUILD_A.js:BUILD_A');
    expect(await page.evaluate(() => document.documentElement.dataset.buildId)).toBe('aaaa1111aaaa');
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['voca-td-aaaa1111aaaa']);

    // 2. 서버를 빌드 B로 전환(max-age=600 만료 전). 기존 탭에서 update() 시 SW B가 즉시 활성화되고 이전 캐시 A가 삭제된다.
    srv.setBuild('bbbb2222bbbb', 'index-BUILD_B.js');
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg?.update();
    });
    await expect.poll(async () => {
      const keys = await page.evaluate(() => caches.keys());
      return keys;
    }, { timeout: 10_000 }).toEqual(['voca-td-bbbb2222bbbb']);

    // 3. 기존 탭에서 일반 새로고침(max-age=600 이내) → cache: 'no-cache' 재검증으로 빌드 B HTML·JS·빌드 ID 로드
    await page.reload();
    await expect(page.locator('#build-badge')).toHaveText('build:bbbb2222bbbb');
    await expect(page.locator('#bundle-badge')).toHaveText('index-BUILD_B.js:BUILD_B');
    expect(await page.evaluate(() => document.documentElement.dataset.buildId)).toBe('bbbb2222bbbb');

    // 4. 같은 브라우저 컨텍스트에서 새 탭 오픈 → 빌드 B 즉시 로드
    const tab2 = await context.newPage();
    await tab2.goto(baseUrl);
    await expect(tab2.locator('#build-badge')).toHaveText('build:bbbb2222bbbb');
    await expect(tab2.locator('#bundle-badge')).toHaveText('index-BUILD_B.js:BUILD_B');

    // 5. 오프라인 후 재접속: 오프라인 상태에서 빌드 B 폴백 및 열린 탭으로의 offlineFallback 알림 유지 확인
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('#build-badge')).toHaveText('build:bbbb2222bbbb');
    await expect(page.locator('#bundle-badge')).toHaveText('index-BUILD_B.js:BUILD_B');
    await expect.poll(() => tab2.evaluate(() => Boolean((window as Window & { __OFFLINE_FALLBACK__?: boolean }).__OFFLINE_FALLBACK__))).toBe(true);
    await tab2.close();

    // 6. 온라인 복귀 + 빌드 C 배포 후 재접속: 새 빌드 C로 정상 전환 및 구 캐시 B 삭제 확인
    srv.setBuild('cccc3333cccc', 'index-BUILD_C.js');
    await context.setOffline(false);
    await page.reload();
    await expect(page.locator('#build-badge')).toHaveText('build:cccc3333cccc');
    await expect(page.locator('#bundle-badge')).toHaveText('index-BUILD_C.js:BUILD_C');
    await expect.poll(() => page.evaluate(() => caches.keys()), { timeout: 10_000 }).toEqual(['voca-td-cccc3333cccc']);
  } finally {
    await new Promise<void>(resolve => srv.server.close(() => resolve()));
  }
});
