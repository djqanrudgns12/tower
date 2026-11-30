import { expect, test } from './tower-browser';

test('5학년 선택 시 홈 미리보기·전투 상단 표시줄·지형 텍스처·다크 스왑·결과 화면이 모두 5학년 황토 바이옴으로 일관된다', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');

  // 1. 홈에서 닉네임 입력 및 5학년 선택
  await page.getByRole('textbox', { name: '닉네임' }).fill('황토탐험가');
  const gradeSelect = page.getByRole('combobox', { name: '학년', exact: true });
  await gradeSelect.click();
  await page.locator('[role="listbox"][aria-label="학년"] [role="option"][data-value="5"]').click();

  const homePreview = page.getByRole('img', { name: '황토 단층 분지 전장 미리보기' });
  await expect(homePreview).toBeVisible();
  await expect.poll(() => homePreview.evaluate(el => {
    const img = el as HTMLImageElement;
    return img.complete && img.naturalWidth > 0 ? new URL(img.currentSrc).pathname : '';
  })).toBe('/assets/r6/map/ochre-day-1x.webp');
  await expect(page.getByText('5학년 · 황토 단층 분지')).toBeVisible();

  // 2. 새 게임 진입 시 지형 WebP 요청 추적
  const requests: string[] = [];
  page.on('request', req => {
    const url = req.url();
    if (url.includes('/assets/r6/map/')) requests.push(new URL(url).pathname);
  });

  await page.locator('#newGameBtn').click();

  const battleMain = page.locator('main[data-r6="true"]');
  await expect(battleMain).toBeVisible({ timeout: 15_000 });
  await expect(battleMain).toHaveAttribute('data-grade', '5');
  await expect(battleMain).toHaveAttribute('data-biome', 'ochre');

  // 상단 표시줄(HUD) 배지가 3학년 · 초원이 아닌 5학년 · 황토로 표시되어야 한다.
  const biomeChip = page.locator('[data-biome-chip]');
  await expect(biomeChip).toBeVisible();
  await expect(biomeChip).toHaveText('5학년 · 황토');
  await expect(page.locator('section[aria-label="전투 상태"]')).not.toContainText('3학년 · 초원');

  // 5학년 황토 주간 지형이 로드되고 초원 주간 지형은 요청되지 않아야 한다.
  await expect.poll(() => requests.some(p => /^\/assets\/r6\/map\/ochre-day-(1x|2x)\.webp$/.test(p))).toBe(true);
  expect(requests.some(p => /^\/assets\/r6\/map\/meadow-day-(1x|2x)\.webp$/.test(p))).toBe(false);

  // 3. 전투 중 어두운 화면 전환 시 5학년 황토 야간 지형으로 스왑
  await page.getByRole('button', { name: '어두운 화면으로 바꾸기' }).click();
  await expect.poll(() => requests.some(p => /^\/assets\/r6\/map\/ochre-dark-(1x|2x)\.webp$/.test(p))).toBe(true);
  expect(requests.some(p => /^\/assets\/r6\/map\/meadow-dark-(1x|2x)\.webp$/.test(p))).toBe(false);

  // 4. 일시정지 → 이번 판 끝내기 → 결과 화면에서 5학년 및 일치된 10챕터 이름('아침 햇살') 확인
  await page.getByRole('button', { name: '일시정지' }).click();
  await page.getByRole('button', { name: '이번 판 끝내기' }).click();
  await page.getByRole('button', { name: '끝내기' }).click();

  await expect(page.getByText(/황토탐험가 · 5학년 ·/)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('ul[aria-label="전장 성취 요약"]')).toContainText('아침 햇살');
});
