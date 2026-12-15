import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from './tower-browser';

async function waitForSettledAnimations(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => {
          const timing = a.effect?.getComputedTiming();
          return timing ? Number.isFinite(timing.iterations) : true;
        })
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}

async function assertZeroClip(page: Page, root: Locator, label: string) {
  await expect(root).toBeVisible();
  await waitForSettledAnimations(page);
  const report = await root.evaluate((el) => {
    const csRoot = getComputedStyle(el);
    const pads = [
      parseFloat(csRoot.paddingTop),
      parseFloat(csRoot.paddingRight),
      parseFloat(csRoot.paddingBottom),
      parseFloat(csRoot.paddingLeft),
    ];
    const minPad = Math.min(...pads);
    const rootRect = el.getBoundingClientRect();

    const isVisible = (node: Element) => {
      const s = getComputedStyle(node);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
      const r = node.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };

    const clippedOverflow: string[] = [];
    const outsideBounds: string[] = [];
    const scrollOwners: Element[] = [];

    const visibleNodes = [el, ...el.querySelectorAll('*')].filter(
      node => isVisible(node) && !node.closest('.sr-only') && node.getAttribute('aria-hidden') !== 'true',
    );

    for (const node of visibleNodes) {
      const cs = getComputedStyle(node);
      if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 2) {
        scrollOwners.push(node);
      }
    }

    for (const node of visibleNodes) {
      const cs = getComputedStyle(node);
      const r = node.getBoundingClientRect();

      if (
        (cs.overflowX === 'hidden' || cs.overflowY === 'hidden')
        && cs.textOverflow !== 'ellipsis'
        && node.tagName !== 'CANVAS'
        && node.tagName !== 'IMG'
        && node.tagName !== 'svg'
        && !node.closest('svg')
        && !node.closest('[data-keyscope="field"]')
      ) {
        if (cs.overflowX === 'hidden' && node.scrollWidth > node.clientWidth + 1.5) {
          clippedOverflow.push(`x:${node.tagName}.${node.className} (${node.scrollWidth}>${node.clientWidth})`);
        }
        if (cs.overflowY === 'hidden' && node.scrollHeight > node.clientHeight + 1.5) {
          clippedOverflow.push(`y:${node.tagName}.${node.className} (${node.scrollHeight}>${node.clientHeight})`);
        }
      }

      const ownText = [...node.childNodes].some(c => c.nodeType === Node.TEXT_NODE && (c.textContent ?? '').trim().length > 0);
      const isInteractive = node.matches('button, [role="tab"], [role="radio"], [role="switch"], input, a');
      if (ownText || isInteractive) {
        const insideScrollOwner = scrollOwners.some(owner => owner !== node && owner.contains(node));
        if (insideScrollOwner) {
          if (r.left < rootRect.left + 3 || r.right > rootRect.right - 3) {
            outsideBounds.push(`h:${node.tagName}:${(node.textContent ?? '').trim().slice(0, 14)}`);
          }
        } else if (
          r.left < rootRect.left + 3
          || r.right > rootRect.right - 3
          || r.top < rootRect.top + 3
          || r.bottom > rootRect.bottom - 3
        ) {
          outsideBounds.push(`${node.tagName}:${(node.textContent ?? '').trim().slice(0, 14)}`);
        }
      }
    }

    // 중첩 이중 스크롤 검사
    let nestedScrollCount = 0;
    for (const s of scrollOwners) {
      if (scrollOwners.some(other => other !== s && other.contains(s))) {
        nestedScrollCount++;
      }
    }

    // 동일 그룹 내 형제 버튼 간 의도치 않은 겹침 검사
    const overlaps: string[] = [];
    const interactiveEls = [...el.querySelectorAll('button, [role="tab"], [role="radio"]')]
      .filter(n => isVisible(n) && !n.closest('.sr-only'));
    for (let i = 0; i < interactiveEls.length; i++) {
      for (let j = i + 1; j < interactiveEls.length; j++) {
        const a = interactiveEls[i]!;
        const b = interactiveEls[j]!;
        if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (ix > 2 && iy > 2) {
          overlaps.push(`${a.textContent?.trim()} <> ${b.textContent?.trim()}`);
        }
      }
    }

    // 0-그라데이션 / 0-블러 검사
    const styleViolations: string[] = [];
    for (const node of [el, ...el.querySelectorAll('*')]) {
      const cs = getComputedStyle(node);
      if (cs.backgroundImage !== 'none' && cs.backgroundImage.includes('gradient')) {
        styleViolations.push(`gradient:${node.tagName}.${node.className}`);
      }
      const bf = cs.getPropertyValue('backdrop-filter') || cs.getPropertyValue('-webkit-backdrop-filter');
      if (bf && bf !== 'none') {
        styleViolations.push(`backdrop:${node.tagName}.${node.className}`);
      }
    }

    return { minPad, clippedOverflow, outsideBounds, nestedScrollCount, overlaps, styleViolations };
  });

  expect(report.minPad, `${label} minPad >= 12px`).toBeGreaterThanOrEqual(12);
  expect(report.clippedOverflow, `${label} clippedOverflow`).toEqual([]);
  expect(report.outsideBounds, `${label} outsideBounds`).toEqual([]);
  expect(report.nestedScrollCount, `${label} nestedScrollCount`).toBe(0);
  expect(report.overlaps, `${label} overlaps`).toEqual([]);
  expect(report.styleViolations, `${label} styleViolations`).toEqual([]);

  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.map(v => `${v.id}: ${v.nodes.length}`), `${label} axe`).toEqual([]);
}

async function seedCleanHome(page: Page) {
  await page.goto('/');
  await page.evaluate(() => {
    indexedDB.deleteDatabase('vocabulary-td');
    localStorage.clear();
    localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true }));
  });
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
}

async function startRunWithGrade5(page: Page, nickname = '하하호호') {
  await page.getByRole('textbox', { name: '닉네임' }).fill(nickname);
  await page.getByRole('combobox', { name: '학년', exact: true }).click();
  await page.locator('[role="listbox"][aria-label="학년"] [role="option"][data-value="5"]').click();
  await page.getByRole('button', { name: '새로 시작' }).click();
  await expect(page.getByRole('region', { name: '어휘 문제' })).toBeVisible({ timeout: 15_000 });
}

test.describe('R6 V8 웜 세라믹 아틀리에 · Zero-Clip 전 모달·결과·홈 감사', () => {
  test('0웨이브 결과 화면(버그 제보 재현) · 4대 뷰포트 · 주야/색약/큰글자 무잘림 및 1-Click 다시 하기', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedCleanHome(page);

    // 홈 주간/야간 캡처 및 스타일 확인
    await page.screenshot({ path: 'test-results/shots/v8-home-light.png' });
    await page.locator('#themeToggleBtn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await waitForSettledAnimations(page);
    await page.screenshot({ path: 'test-results/shots/v8-home-dark.png' });
    await page.locator('#themeToggleBtn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 5학년 보통 전투 진입 → 일시정지 감사 → 이번 판 끝내기
    await startRunWithGrade5(page, '하하호호');
    await page.getByRole('button', { name: '일시정지' }).click();
    const pauseDialog = page.getByRole('dialog');
    await expect(pauseDialog).toBeVisible();
    await assertZeroClip(page, pauseDialog, '일시정지 모달');
    await page.screenshot({ path: 'test-results/shots/v8-pause-desktop.png' });

    await pauseDialog.getByRole('button', { name: '이번 판 끝내기' }).click();
    await assertZeroClip(page, pauseDialog, '일시정지 끝내기 확인');
    await pauseDialog.getByRole('button', { name: '끝내기' }).click();

    // 0웨이브 결과 화면 확인 (기존 버그 제보 상황)
    const summaryWin = page.locator('section[aria-labelledby="resultWave"]');
    await expect(summaryWin).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('body')).toHaveAttribute('data-screen', 'result');
    await expect(page.locator('body')).toHaveAttribute('data-biome', 'ochre');
    await expect(page.getByText('1웨이브 이상 지켜야 공개 랭킹에 올라가요.')).toBeVisible();

    for (const [w, h] of [[1440, 900], [1366, 650], [390, 844], [320, 568]] as const) {
      await page.setViewportSize({ width: w, height: h });
      const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(docOverflow, `결과 ${w}x${h} 가로 넘침`).toBeLessThanOrEqual(0);
      await assertZeroClip(page, summaryWin, `결과 0웨이브 ${w}x${h}`);
      if (w === 1440) await page.screenshot({ path: 'test-results/shots/v8-result-0wave-desktop.png' });
      if (w === 390) await page.screenshot({ path: 'test-results/shots/v8-result-0wave-mobile.png' });
    }

    // 큰 글자(xlarge) + 야간 + 색약 모드 감사
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      document.documentElement.dataset.font = 'xlarge';
      document.documentElement.dataset.theme = 'dark';
      document.documentElement.dataset.colorblind = 'true';
    });
    await assertZeroClip(page, summaryWin, '결과 야간·색약·xlarge');
    await page.screenshot({ path: 'test-results/shots/v8-result-0wave-dark.png' });

    // 1-Click 다시 하기: 새 게임 모달이 아니라 즉시 같은 설정의 전투로 진입한다
    await page.evaluate(() => {
      document.documentElement.dataset.font = 'base';
      document.documentElement.dataset.theme = 'light';
      document.documentElement.dataset.colorblind = 'false';
    });
    await page.getByRole('button', { name: '다시 하기' }).click();
    await expect(page.getByRole('region', { name: '어휘 문제' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('main[data-grade="5"]')).toBeVisible();
  });

  test('보조 모달 5종(설정·새 게임·랭킹·교실 QR) 및 결과 복습 2열 + 오답 노트 Zero-Clip 감사', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedCleanHome(page);

    // 1. 설정 모달 3탭
    await page.getByRole('button', { name: '설정' }).click();
    const settings = page.getByRole('dialog', { name: '환경설정' });
    for (const tabName of ['소리', '화면·조작', '기록 관리']) {
      await settings.getByRole('tab', { name: tabName }).click();
      await assertZeroClip(page, settings, `설정-${tabName}`);
    }
    await settings.getByRole('button', { name: '닫기' }).click();

    // 2. 교실 QR 모달 (기본 + 크게 보기)
    await page.getByRole('button', { name: '교실 QR', exact: true }).click();
    const qr = page.getByRole('dialog', { name: '교실 입장 QR · 주소' });
    await assertZeroClip(page, qr, '교실 QR 기본');
    await qr.getByRole('button', { name: '교실 화면 크게 보기' }).click();
    await assertZeroClip(page, qr, '교실 QR 프로젝터');
    await qr.getByRole('button', { name: '닫기' }).click();

    // 3. 전체 랭킹 모달 (1440×900 + 390×844)
    await page.locator('#openRankingModalBtn').click();
    const ranking = page.getByRole('dialog', { name: '전체 랭킹 (상위 100위)' });
    await assertZeroClip(page, ranking, '전체 랭킹 1440x900');
    await page.setViewportSize({ width: 390, height: 844 });
    await assertZeroClip(page, ranking, '전체 랭킹 390x844');
    await ranking.getByRole('button', { name: '닫기' }).click();
    await page.setViewportSize({ width: 1440, height: 900 });

    // 4. 오답 1건 만들고 결과 2열 복습 창 + 오답 노트 감사
    await startRunWithGrade5(page, '복습검사');
    await page.getByRole('button', { name: '모르겠어요' }).click();
    await page.getByRole('button', { name: '일시정지' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '이번 판 끝내기' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '끝내기' }).click();

    const summaryWin = page.locator('section[aria-labelledby="resultWave"]');
    const reviewWin = page.locator('section[aria-labelledby="resultReview"]');
    await expect(summaryWin).toBeVisible({ timeout: 15_000 });
    await expect(reviewWin).toBeVisible();
    await assertZeroClip(page, summaryWin, '결과 복습 요약 창');
    await assertZeroClip(page, reviewWin, '결과 복습 낱말 창');
    await page.screenshot({ path: 'test-results/shots/v8-result-review-desktop.png' });

    await page.getByRole('button', { name: '노트 보기' }).click();
    const noteWin = page.locator('main > div').first();
    await expect(page.getByRole('heading', { level: 1, name: '오답 노트' })).toBeVisible();
    await expect(page.locator('body')).toHaveAttribute('data-screen', 'note');
    await assertZeroClip(page, noteWin, '오답 노트');
    await page.screenshot({ path: 'test-results/shots/v8-note-desktop.png' });
  });
});
