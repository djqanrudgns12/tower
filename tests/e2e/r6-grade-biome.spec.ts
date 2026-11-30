import { readFileSync } from 'node:fs';
import { expect, test } from './tower-browser';

const GRADE_CASES = [
  {
    grade: 3 as const,
    difficulty: 'Normal' as const,
    difficultyLabel: '보통',
    biome: 'meadow',
    short: '3학년 · 초원',
    name: '햇살 초원 고원',
    homeSrc: '/assets/r6/home/hero-meadow-daylight.webp',
  },
  {
    grade: 4 as const,
    difficulty: 'Normal' as const,
    difficultyLabel: '보통',
    biome: 'river',
    short: '4학년 · 수로',
    name: '청류 협곡 수로',
    homeSrc: '/assets/r6/map/river-day-1x.webp',
  },
  {
    grade: 5 as const,
    difficulty: 'Normal' as const,
    difficultyLabel: '보통',
    biome: 'ochre',
    short: '5학년 · 황토',
    name: '황토 단층 분지',
    homeSrc: '/assets/r6/map/ochre-day-1x.webp',
  },
  {
    grade: 6 as const,
    difficulty: 'Hard' as const,
    difficultyLabel: '어려움',
    biome: 'snow',
    short: '6학년 · 설원',
    name: '설원 수정 성채',
    homeSrc: '/assets/r6/map/snow-day-1x.webp',
  },
] as const;

for (const row of GRADE_CASES) {
  test(`${row.grade}학년(${row.difficultyLabel}): 홈 미리보기·상단 학년/단계 구분·지형 텍스처·출제 은행·결과 화면이 일치한다`, async ({ page }) => {
    const bank = JSON.parse(readFileSync(new URL(`../../src/content/questions/grade${row.grade}.json`, import.meta.url), 'utf8')) as {
      questions: { options: { text: string }[] }[];
    };
    const optionKeys = new Set(bank.questions.map(q => q.options.map(o => o.text).sort().join('|')));

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');

    // 1. 홈에서 닉네임 입력 및 학년·난이도 선택
    await page.getByRole('textbox', { name: '닉네임' }).fill(`탐험가${row.grade}`);
    await page.getByRole('combobox', { name: '학년', exact: true }).click();
    await page.locator(`[role="listbox"][aria-label="학년"] [role="option"][data-value="${row.grade}"]`).click();
    if (row.difficulty !== 'Normal') {
      await page.getByRole('combobox', { name: '난이도', exact: true }).click();
      await page.locator(`[role="listbox"][aria-label="난이도"] [role="option"][data-value="${row.difficulty}"]`).click();
    }

    const homePreview = page.getByRole('img', { name: `${row.name} 전장 미리보기` });
    await expect(homePreview).toBeVisible();
    await expect.poll(() => homePreview.evaluate(el => {
      const img = el as HTMLImageElement;
      return img.complete && img.naturalWidth > 0 ? new URL(img.currentSrc).pathname : '';
    })).toBe(row.homeSrc);
    await expect(page.getByText(`${row.grade}학년 · ${row.name}`)).toBeVisible();

    // 2. 새 게임 진입 시 지형 WebP 요청 추적
    const requests: string[] = [];
    page.on('request', req => {
      const url = req.url();
      if (url.includes('/assets/r6/map/')) requests.push(new URL(url).pathname);
    });

    await page.locator('#newGameBtn').click();

    const battleMain = page.locator('main[data-r6="true"]');
    await expect(battleMain).toBeVisible({ timeout: 15_000 });
    await expect(battleMain).toHaveAttribute('data-grade', String(row.grade));
    await expect(battleMain).toHaveAttribute('data-biome', row.biome);

    // 상단 표시줄(HUD) 배지에 선택 학년·바이옴과 전장 단계(1~5 · 아침 햇살)가 구분 표시된다.
    const biomeChip = page.locator('[data-biome-chip]');
    await expect(biomeChip).toBeVisible();
    await expect(biomeChip).toHaveText(row.short);
    const hud = page.locator('section[aria-label="전투 상태"]');
    await expect(hud).toContainText('1~5 · 아침 햇살');
    if (row.grade !== 3) {
      await expect(hud).not.toContainText('3학년 · 초원');
    }

    // 해당 학년 주간 지형이 로드되어야 한다.
    const dayRe = new RegExp(`^/assets/r6/map/${row.biome}-day-(1x|2x)\\.webp$`);
    await expect.poll(() => requests.some(p => dayRe.test(p))).toBe(true);
    if (row.biome !== 'meadow') {
      expect(requests.some(p => /^\/assets\/r6\/map\/meadow-day-(1x|2x)\.webp$/.test(p))).toBe(false);
    }

    // 출제된 첫 준비 문제가 선택 학년 문제은행(grade{grade}.json)에 속해야 한다.
    const questionPanel = page.getByRole('region', { name: '어휘 문제' });
    await expect(questionPanel).toBeVisible();
    const shownOptions = await questionPanel.locator('[data-option-text]').allTextContents();
    expect(shownOptions).toHaveLength(4);
    expect(optionKeys.has([...shownOptions].sort().join('|'))).toBe(true);

    // 3. 전투 중 어두운 화면 전환 시 해당 학년 야간 지형으로 스왑
    await page.getByRole('button', { name: '어두운 화면으로 바꾸기' }).click();
    const darkRe = new RegExp(`^/assets/r6/map/${row.biome}-dark-(1x|2x)\\.webp$`);
    await expect.poll(() => requests.some(p => darkRe.test(p))).toBe(true);
    if (row.biome !== 'meadow') {
      expect(requests.some(p => /^\/assets\/r6\/map\/meadow-dark-(1x|2x)\.webp$/.test(p))).toBe(false);
    }

    // 4. 일시정지 → 이번 판 끝내기 → 결과 화면에서 학년·난이도 및 10챕터 이름('아침 햇살') 확인
    await page.getByRole('button', { name: '일시정지' }).click();
    await page.getByRole('button', { name: '이번 판 끝내기' }).click();
    await page.getByRole('button', { name: '끝내기' }).click();

    await expect(page.getByText(new RegExp(`탐험가${row.grade} · ${row.grade}학년 · ${row.difficultyLabel}`))).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('ul[aria-label="전장 성취 요약"]')).toContainText('아침 햇살');
  });
}
