import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from './tower-browser';
import grade3 from '../../src/content/questions/grade3.json' with { type: 'json' };
import grade3Dev from '../../src/content/questions/grade3.dev.json' with { type: 'json' };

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

const DIST_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

const distAnswerBySet = new Map<string, string>();
for (const bank of [grade3, grade3Dev]) {
  for (const q of bank.questions) {
    distAnswerBySet.set(
      q.options.map(o => o.text).sort().join('|'),
      q.options.find(o => o.id === q.correctOptionId)!.text,
    );
  }
}

function ensureDistBuilt(rootDir: string) {
  if (existsSync(path.join(rootDir, 'dist/index.html'))) return;
  const built = spawnSync('npm', ['run', 'build'], { cwd: rootDir, encoding: 'utf8' });
  if (built.status !== 0) {
    throw new Error(`dist 빌드 실패: ${built.stdout}\n${built.stderr}`);
  }
}

function createDistDeployServer(distDir: string) {
  let phase: 'A' | 'B' = 'A';
  const rejectedAssetRequests: string[] = [];

  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
    if (urlPath === '/' || urlPath === '/index.html') {
      const rawHtml = readFileSync(path.join(distDir, 'index.html'), 'utf8');
      const buildId = phase === 'A' ? 'aaaa1111aaaa' : 'bbbb2222bbbb';
      const html = rawHtml.replace(/<meta name="build-id" content="[^"]*"\s*\/?>/, `<meta name="build-id" content="${buildId}" />`);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=600',
      });
      res.end(html);
      return;
    }

    if (phase === 'B' && (urlPath.endsWith('.js') || urlPath.endsWith('.css')) && urlPath !== '/sw.js') {
      rejectedAssetRequests.push(urlPath);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Old chunk evicted after B deploy');
      return;
    }

    const rel = urlPath.replace(/^\/+/, '');
    const filePath = path.resolve(distDir, rel);
    if (!filePath.startsWith(distDir + path.sep) || !existsSync(filePath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      'Content-Type': DIST_MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': urlPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=600',
    });
    res.end(readFileSync(filePath));
  });

  return {
    server,
    rejectedAssetRequests,
    setPhase(next: 'A' | 'B') {
      phase = next;
    },
  };
}

async function solvePrepInDist(page: Page, missFirstQuestion: boolean) {
  for (let i = 0; i < 12; i++) {
    if (await page.getByRole('button', { name: '전투 시작' }).isVisible().catch(() => false)) return;
    const panel = page.getByRole('region', { name: '어휘 문제' });
    const opts = panel.getByRole('group', { name: '보기' }).getByRole('button');
    if (await opts.first().isEnabled({ timeout: 400 }).catch(() => false)) {
      const shown = await panel.locator('[data-option-text]').allInnerTexts();
      const correct = distAnswerBySet.get([...shown].sort().join('|'));
      const idx = missFirstQuestion && i === 0
        ? shown.findIndex(t => t !== correct)
        : (correct ? shown.findIndex(t => t === correct) : 0);
      const target = opts.nth(idx >= 0 ? idx : 0);
      await target.click();
      await expect(target).toBeDisabled();
    }
    const next = panel.getByRole('button', { name: '다음 문제' });
    if (await next.isVisible({ timeout: 1500 }).catch(() => false) || await panel.getByText('해설을 읽어 주세요').isVisible().catch(() => false)) {
      await expect(next).toBeEnabled({ timeout: 6000 });
      await next.click();
    }
    await page.waitForTimeout(1150);
  }
  await expect(page.getByRole('button', { name: '전투 시작' })).toBeVisible({ timeout: 10_000 });
}

test('실제 dist 빌드 A로 판을 연 뒤 B가 배포되어 구 JS 청크가 404가 되어도 명시 종료·오답 노트·자연 패배가 빈 #root 없이 완료된다', async ({ context, page }) => {
  test.setTimeout(150_000);
  // URL.pathname은 한글 경로를 퍼센트 인코딩해 돌려주므로 파일 경로로 바꿔 쓴다.
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  ensureDistBuilt(rootDir);
  const distDir = path.join(rootDir, 'dist');
  const srv = createDistDeployServer(distDir);
  await new Promise<void>(resolve => srv.server.listen(0, '127.0.0.1', resolve));
  const address = srv.server.address();
  if (!address || typeof address === 'string') throw new Error('서버 포트 바인딩 실패');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));

    // 1. 빌드 A에서 판 시작 (1문항 오답 + 나머지 정답 → BUILD 진입)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(baseUrl);
    await page.evaluate(() => {
      indexedDB.deleteDatabase('vocabulary-td');
      localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true }));
    });
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.dataset.buildId)).toBe('aaaa1111aaaa');

    await page.getByRole('textbox', { name: '닉네임' }).fill('배포보호');
    await page.getByRole('button', { name: '새로 시작', exact: true }).click();
    await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible({ timeout: 15_000 });
    await solvePrepInDist(page, true);

    // 2. 배포 B 전환: 이후 구 JS/CSS 청크 요청은 모두 HTTP 404
    srv.setPhase('B');

    // 3. 명시 종료 → 결과 화면 → 오답 노트 진입
    await page.getByRole('button', { name: '일시정지' }).click();
    await page.getByRole('button', { name: '이번 판 끝내기' }).click();
    await page.getByRole('button', { name: '끝내기', exact: true }).click();
    await expect(page.getByText('이번 판을 마쳤어요')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: '노트 보기' }).click();
    await expect(page.getByRole('heading', { name: '오답 노트' })).toBeVisible({ timeout: 10_000 });
    expect(await page.locator('#root').innerHTML()).not.toBe('');
    expect(errors).toEqual([]);
    expect(srv.rejectedAssetRequests).toEqual([]);

    // 4. 두 번째 탭에서 빌드 A로 아주 어려움(성문 7) 판을 연 뒤 다시 빌드 B 전환 → 자연 패배(DEFEAT) 확인
    srv.setPhase('A');
    const tab2 = await context.newPage();
    const errors2: string[] = [];
    tab2.on('pageerror', e => errors2.push(String(e)));
    await tab2.setViewportSize({ width: 1440, height: 900 });
    await tab2.goto(baseUrl);
    expect(await tab2.evaluate(() => document.documentElement.dataset.buildId)).toBe('aaaa1111aaaa');
    await tab2.getByRole('combobox', { name: '난이도', exact: true }).click();
    await tab2.locator('[role="listbox"][aria-label="난이도"] [role="option"][data-value="Crazy"]').click();
    await tab2.getByRole('textbox', { name: '닉네임' }).fill('자연패배');
    await tab2.getByRole('button', { name: '새로 시작', exact: true }).click();
    await expect(tab2.getByRole('img', { name: '준비 1/5' })).toBeVisible({ timeout: 15_000 });
    await solvePrepInDist(tab2, false);

    srv.setPhase('B');
    await tab2.getByRole('button', { name: '전투 시작' }).click();
    await tab2.getByRole('button', { name: '시작', exact: true }).click();
    await expect(tab2.getByRole('heading', { name: /0웨이브/ })).toBeVisible({ timeout: 90_000 });
    await expect(tab2.getByText('성문이 무너졌어요')).toBeVisible();
    expect(await tab2.locator('#root').innerHTML()).not.toBe('');
    expect(errors2).toEqual([]);

    // 기록 중복 집계 없음(명시 종료 1건 + 자연 패배 1건 = 2건)
    const recordCount = await tab2.evaluate(() => new Promise<number>((resolve, reject) => {
      const req = indexedDB.open('vocabulary-td');
      req.onsuccess = () => {
        const db = req.result;
        const count = db.transaction('records', 'readonly').objectStore('records').count();
        count.onsuccess = () => { db.close(); resolve(count.result); };
        count.onerror = () => reject(count.error);
      };
      req.onerror = () => reject(req.error);
    }));
    expect(recordCount).toBe(2);

    // 5. 새로고침 시 새 빌드 B로 전환
    await tab2.reload();
    expect(await tab2.evaluate(() => document.documentElement.dataset.buildId)).toBe('bbbb2222bbbb');
    await tab2.close();
  } finally {
    await new Promise<void>(resolve => srv.server.close(() => resolve()));
  }
});
