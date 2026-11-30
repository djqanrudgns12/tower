import { expect, test, type Page } from './tower-browser';

async function selectHomeGrade(page: Page, grade: '3' | '4' | '5' | '6') {
  const gradeSelect = page.getByRole('combobox', { name: '학년', exact: true });
  await gradeSelect.click();
  await page.locator(`[role="listbox"][aria-label="학년"] [role="option"][data-value="${grade}"]`).click();
}

test('홈 4개 학년 전환 및 다크 테마 전환 시 전장 미리보기 이미지와 배지가 즉시 일치한다', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');

  const cases = [
    { grade: '3' as const, name: '햇살 초원 고원', path: '/assets/r6/home/hero-meadow-daylight.webp', biome: 'meadow' },
    { grade: '4' as const, name: '청류 협곡 수로', path: '/assets/r6/map/river-day-1x.webp', biome: 'river' },
    { grade: '5' as const, name: '황토 단층 분지', path: '/assets/r6/map/ochre-day-1x.webp', biome: 'ochre' },
    { grade: '6' as const, name: '설원 수정 성채', path: '/assets/r6/map/snow-day-1x.webp', biome: 'snow' },
  ];

  for (const row of cases) {
    await selectHomeGrade(page, row.grade);
    const preview = page.getByRole('img', { name: `${row.name} 전장 미리보기` });
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate(el => {
      const img = el as HTMLImageElement;
      return img.complete && img.naturalWidth > 0 ? new URL(img.currentSrc).pathname : '';
    })).toBe(row.path);
    await expect(page.getByText(`${row.grade}학년 · ${row.name}`)).toBeVisible();
  }

  // 5학년 선택 후 다크 전환 시 어두운 황토 미리보기로 즉시 교체된다.
  await selectHomeGrade(page, '5');
  await page.locator('#themeToggleBtn').click();
  const darkPreview = page.getByRole('img', { name: '황토 단층 분지 전장 미리보기' });
  await expect.poll(() => darkPreview.evaluate(el => {
    const img = el as HTMLImageElement;
    return img.complete && img.naturalWidth > 0 ? new URL(img.currentSrc).pathname : '';
  })).toBe('/assets/r6/map/ochre-dark-1x.webp');
});

test('5학년 선택 시 전투 상단 표시줄·지형 텍스처·태블릿 HUD·결과 화면·다시 하기 모달이 모두 5학년 황토 바이옴으로 일관된다', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');

  await page.getByRole('textbox', { name: '닉네임' }).fill('황토탐험가');
  await selectHomeGrade(page, '5');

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

  const biomeChip = page.locator('[data-biome-chip]');
  await expect(biomeChip).toBeVisible();
  await expect(biomeChip).toHaveText('5학년 · 황토');
  await expect(page.locator('section[aria-label="전투 상태"]')).not.toContainText('3학년 · 초원');

  await expect.poll(() => requests.some(p => /^\/assets\/r6\/map\/ochre-day-(1x|2x)\.webp$/.test(p))).toBe(true);
  expect(requests.some(p => /^\/assets\/r6\/map\/meadow-day-(1x|2x)\.webp$/.test(p))).toBe(false);

  // 어두운 화면 전환 시 황토 야간 지형으로 스왑
  await page.getByRole('button', { name: '어두운 화면으로 바꾸기' }).click();
  await expect.poll(() => requests.some(p => /^\/assets\/r6\/map\/ochre-dark-(1x|2x)\.webp$/.test(p))).toBe(true);
  expect(requests.some(p => /^\/assets\/r6\/map\/meadow-dark-(1x|2x)\.webp$/.test(p))).toBe(false);

  // 태블릿 900×700에서도 학년·바이옴 배지("5학년 · 황토")는 유지되고 가로 넘침이 없어야 한다.
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(biomeChip).toBeVisible();
  await expect(biomeChip).toHaveText('5학년 · 황토');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await page.setViewportSize({ width: 1366, height: 768 });

  // 일시정지 → 이번 판 끝내기 → 결과 화면에서 5학년 및 챕터 확인 → 다시 하기 모달 확인
  await page.getByRole('button', { name: '일시정지' }).click();
  await page.getByRole('button', { name: '이번 판 끝내기' }).click();
  await page.getByRole('button', { name: '끝내기' }).click();

  await expect(page.getByText(/황토탐험가 · 5학년 ·/)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('ul[aria-label="전장 성취 요약"]')).toContainText('아침 햇살');

  await page.getByRole('button', { name: '다시 하기' }).click();
  const modal = page.getByRole('dialog', { name: '새 게임' });
  await expect(modal).toBeVisible();
  await expect(modal.getByText('5학년 · 황토 단층 분지')).toBeVisible();
  await expect.poll(() => modal.getByRole('img', { name: '황토 단층 분지 지도' }).evaluate(el => {
    const img = el as HTMLImageElement;
    return img.complete && img.naturalWidth > 0 ? new URL(img.currentSrc).pathname : '';
  })).toBe('/assets/r6/map/ochre-dark-1x.webp');
});

test('4학년·6학년 전투 진입 시 각각 수로·설원 HUD 배지와 지형 텍스처가 로드된다', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });

  const cases = [
    { grade: '4' as const, nick: '수로탐험가', biome: 'river', chip: '4학년 · 수로', pattern: /^\/assets\/r6\/map\/river-day-(1x|2x)\.webp$/ },
    { grade: '6' as const, nick: '설원탐험가', biome: 'snow', chip: '6학년 · 설원', pattern: /^\/assets\/r6\/map\/snow-day-(1x|2x)\.webp$/ },
  ];

  for (const row of cases) {
    const requests: string[] = [];
    const onReq = (req: { url(): string }) => {
      const url = req.url();
      if (url.includes('/assets/r6/map/')) requests.push(new URL(url).pathname);
    };
    page.on('request', onReq);

    await page.goto('/');
    await page.getByRole('textbox', { name: '닉네임' }).fill(row.nick);
    await selectHomeGrade(page, row.grade);
    await page.locator('#newGameBtn').click();

    const battleMain = page.locator('main[data-r6="true"]');
    await expect(battleMain).toBeVisible({ timeout: 15_000 });
    await expect(battleMain).toHaveAttribute('data-grade', row.grade);
    await expect(battleMain).toHaveAttribute('data-biome', row.biome);
    await expect(page.locator('[data-biome-chip]')).toHaveText(row.chip);
    await expect.poll(() => requests.some(p => row.pattern.test(p))).toBe(true);
    expect(requests.some(p => /^\/assets\/r6\/map\/meadow-day-(1x|2x)\.webp$/.test(p))).toBe(false);

    page.off('request', onReq);
  }
});
