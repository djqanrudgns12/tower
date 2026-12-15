import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from './tower-browser';

async function selectHomeOption(scope: Page | Locator, name: string, value: string) {
  const trigger = scope.getByRole('combobox', { name, exact: true });
  await trigger.click();
  await scope.locator(`[role="listbox"][aria-label="${name}"] [role="option"][data-value="${value}"]`).click();
}

/** 서로 다른 닉네임 count개의 기록을 이 기기 IndexedDB에 심는다(로컬 랭킹은 닉네임마다 한 줄이라 줄 수 = 닉네임 수). */
async function seedRecords(
  page: Page,
  count: number,
  opts: { grade?: 3 | 4 | 5 | 6; difficulty?: 'Easy' | 'Normal' | 'Hard' | 'Crazy'; prefix?: string; basePt?: number; idOffset?: number } = {},
) {
  const { grade = 3, difficulty = 'Normal', prefix = '도전자', basePt = 25000, idOffset = 0 } = opts;
  await page.evaluate(async ({ count, grade, difficulty, prefix, basePt, idOffset }) => {
    const req = indexedDB.open('vocabulary-td');
    await new Promise<void>((resolve, reject) => {
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('records', 'readwrite');
        const store = tx.objectStore('records');
        for (let i = 0; i < count; i++) {
          store.put({
            runId: `00000000-0000-4000-8000-${String(idOffset + i).padStart(12, '0')}`,
            nickname: idOffset === 0 && i === 13 ? '하하호호' : `${prefix}${String(i + 1).padStart(3, '0')}`,
            grade,
            difficulty,
            mapId: 'garden_u',
            pt: basePt - i * 150,
            completedWave: Math.max(1, 20 - (i % 15)),
            endedAtWave: Math.max(2, 21 - (i % 15)),
            correct: 30,
            wrong: 3,
            skipped: 1,
            endedAt: new Date(Date.now() - i * 3600_000).toISOString(),
            endReason: 'DEFEAT',
            contentMode: 'published',
            balanceVersion: '2.0.0',
            bankVersion: 'pub-test',
          });
        }
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, { count, grade, difficulty, prefix, basePt, idOffset });
}

test.describe('v3 홈 화면 통합 검증', () => {
  test('1-Click 시작 · 닉네임 랜덤 추천 · 학교 UI 0건 · 중복 내 기록 버튼 제거', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => {
      indexedDB.deleteDatabase('vocabulary-td');
      localStorage.clear();
      localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true }));
    });
    await page.reload();

    // 기본 밝은 테마 적용 확인
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 처음 온 학생에게는 '튜토리얼 추천'을 보이고, 학교 입력/검색·중복 '내 기록' 헤더 버튼은 없다.
    await expect(page.getByRole('button', { name: '튜토리얼 추천' })).toBeVisible();
    await expect(page.getByRole('button', { name: '새로 시작' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: '학교 이름' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '학교 검색' })).toHaveCount(0);
    await expect(page.locator('#recordsBtn')).toHaveCount(0);

    // 닉네임 미입력 상태에서 '새 게임' 클릭 시 전투로 들어가지 않고 입력칸에 포커스가 간다.
    const nickInput = page.getByRole('textbox', { name: '닉네임' });
    await page.getByRole('button', { name: '새로 시작' }).click();
    await expect(page.getByRole('img', { name: '준비 1/5' })).toHaveCount(0);
    await expect(nickInput).toBeFocused();
    await expect(page.locator('#landingNickStatus')).toContainText(/닉네임|별명/);

    // '랜덤 추천' 클릭 시 닉네임이 들어가고 내 순위 요약과 즉시 연동된다.
    const recommendBtn = page.getByRole('button', { name: '랜덤 추천' });
    await recommendBtn.click();
    const firstRec = await nickInput.inputValue();
    expect(firstRec.length).toBeGreaterThanOrEqual(2);
    await expect(page.getByLabel('내 순위 요약')).toContainText(firstRec);

    await recommendBtn.click();
    const secondRec = await nickInput.inputValue();
    expect(secondRec).not.toBe(firstRec);
    await expect(page.getByLabel('내 순위 요약')).toContainText(secondRec);

    // 닉네임·학년·난이도 선택 후 '새 게임' 클릭 한 번으로 즉시 전투 화면에 진입한다.
    await nickInput.fill('참나무기사');
    const diffTrigger = page.getByRole('combobox', { name: '난이도', exact: true });
    await selectHomeOption(page, '난이도', 'Hard');
    await expect(diffTrigger).toHaveAttribute('data-value', 'Hard');
    // 키보드 탐색 검증: 열기 → 아래 → Enter 선택 → 닫힘
    await diffTrigger.press('ArrowDown');
    await expect(diffTrigger).toHaveAttribute('aria-expanded', 'true');
    await diffTrigger.press('ArrowUp');
    await diffTrigger.press('Enter');
    await expect(diffTrigger).toHaveAttribute('aria-expanded', 'false');
    await expect(diffTrigger).toHaveAttribute('data-value', 'Normal');
    await selectHomeOption(page, '난이도', 'Hard');
    await expect(page.getByRole('region', { name: '새로 시작 준비' })).toContainText('성문');
    await page.getByRole('button', { name: '새로 시작' }).click();
    await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('오답 노트 버튼: 기록이 없으면 접근 이름이 정확히 「오답 노트」', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();

    const noteBtn = page.getByRole('button', { name: '오답 노트', exact: true });
    await expect(noteBtn).toBeVisible();
    await expect(noteBtn).toHaveAttribute('id', 'noteBtn');
    await expect(page.getByRole('button', { name: /오답 노트 \d+개/ })).toHaveCount(0);
  });

  test('오늘의 낱말 · 3탭 통합 랭킹(최고 점수·최고 웨이브·내 기록) · 설정 연동', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true }));
    });
    await page.reload();

    // 오늘의 낱말: 랜덤 버튼 단일 배치 + 1:1 정사각형 초상
    const stele = page.getByRole('region', { name: '오늘의 낱말' });
    await expect(stele.getByRole('button')).toHaveCount(1);
    await expect(stele.getByRole('button', { name: '랜덤' })).toBeVisible();
    const studyImg = stele.locator('img[src*="r6.portrait."]');
    await expect(studyImg).toHaveCount(1);
    await expect
      .poll(() => studyImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth === 256 && el.naturalHeight === 256))
      .toBe(true);

    const firstLemma = await stele.locator('strong').first().innerText();
    const randomBtn = stele.getByRole('button', { name: '랜덤' });
    await randomBtn.click();
    await expect(randomBtn).not.toHaveAttribute('aria-busy', 'true');
    await expect(stele.locator('strong').first()).not.toHaveText(firstLemma);

    // 3학년이 선택된 상태에서도 랜덤 클릭 시 3학년 외 다른 학년 낱말이 순환 노출된다.
    const seenGrades3 = new Set<string>();
    for (let i = 0; i < 4; i++) {
      await randomBtn.click();
      await expect(randomBtn).not.toHaveAttribute('aria-busy', 'true');
      const meta = await stele.innerText();
      const match = /([3-6])학년/.exec(meta);
      if (match?.[1]) seenGrades3.add(match[1]);
    }
    expect(seenGrades3.size).toBeGreaterThanOrEqual(2);
    expect([...seenGrades3].some(g => g !== '3')).toBe(true);

    // 드롭다운에서 5학년으로 바꿔도 오늘의 낱말 랜덤은 전학년(5학년 외 학년 포함)을 계속 노출한다.
    await selectHomeOption(page, '학년', '5');
    const seenGrades5 = new Set<string>();
    for (let i = 0; i < 4; i++) {
      await randomBtn.click();
      await expect(randomBtn).not.toHaveAttribute('aria-busy', 'true');
      const meta = await stele.innerText();
      const match = /([3-6])학년/.exec(meta);
      if (match?.[1]) seenGrades5.add(match[1]);
    }
    expect(seenGrades5.size).toBeGreaterThanOrEqual(2);
    expect([...seenGrades5].some(g => g !== '5')).toBe(true);
    await selectHomeOption(page, '학년', '3');

    for (const [vw, vh] of [[1440, 900], [1366, 650], [390, 844]] as const) {
      await page.setViewportSize({ width: vw, height: vh });
      const artBox = (await studyImg.boundingBox())!;
      expect(artBox.width, `${vw}x${vh} 액자 폭`).toBeGreaterThanOrEqual(70);
      expect(Math.abs(artBox.width - artBox.height), `${vw}x${vh} 1:1 종횡비`).toBeLessThanOrEqual(0.5);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // 랭킹 3탭(랭킹 점수 없음) 및 학년·난이도 전체 통합 필터(집계 기간·시즌 배지 없음) 검증
    await expect(page.locator('header')).not.toContainText('시즌');
    const rankBoard = page.getByRole('complementary', { name: '랭킹', exact: true });
    const tabs = rankBoard.getByRole('tab');
    await expect(tabs).toHaveCount(3);
    await expect(tabs).toHaveText(['최고 점수', '최고 웨이브', '내 기록']);
    await expect(rankBoard.getByRole('combobox', { name: '집계 기간' })).toHaveCount(0);
    await expect(rankBoard.getByRole('combobox', { name: '학년 범위' })).toHaveAttribute('data-value', 'all');
    await expect(rankBoard.getByRole('combobox', { name: '난이도 범위' })).toHaveAttribute('data-value', 'all');

    await rankBoard.getByRole('tab', { name: '최고 웨이브' }).click();
    await expect(rankBoard.getByRole('combobox', { name: '학년 범위' })).toBeVisible();
    await expect(rankBoard.getByRole('combobox', { name: '난이도 범위' })).toBeVisible();
    await rankBoard.getByRole('tab', { name: '내 기록' }).click();
    await expect(rankBoard.getByRole('combobox', { name: '학년 범위' })).toBeVisible();
    await expect(rankBoard.getByRole('combobox', { name: '난이도 범위' })).toBeVisible();

    // 설정 모달에서 단축키 배지 끄고 1-Click 진입 확인
    await page.getByRole('button', { name: '설정' }).click();
    const settingsDialog = page.getByRole('dialog', { name: '환경설정' });
    await settingsDialog.getByRole('tab', { name: '화면·조작' }).click();
    const keyHints = settingsDialog.getByRole('switch', { name: '단축키 번호 배지 표시' });
    await keyHints.click();
    await expect(keyHints).toHaveAttribute('aria-checked', 'false');
    await settingsDialog.getByRole('button', { name: '닫기' }).click();

    await page.getByRole('textbox', { name: '닉네임' }).fill('단축키검증');
    await page.getByRole('button', { name: '새로 시작' }).click();
    const firstOption = page.getByRole('region', { name: '어휘 문제' }).getByRole('group', { name: '보기' }).getByRole('button').first();
    await expect(firstOption).toBeVisible();
    await expect(firstOption.locator('[aria-hidden="true"]')).toHaveCount(0);
  });

  test('1명 희소 안내 · 100명 세로 스크롤 · 좌우 높이 일치 · 내 위치 점프 · 학년/난이도 통합 및 세분화 필터', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecords: false, lastNickname: '하하호호' })));
    await page.goto('/');

    // 기록 1명 희소 상태에서는 '내 위치' 버튼이 숨고 빈 순위 초대 슬롯이 보인다.
    const soloBoard = page.getByRole('complementary', { name: '랭킹', exact: true });
    await expect(soloBoard.getByRole('button', { name: '내 위치' })).toHaveCount(0);

    await seedRecords(page, 98, { grade: 3, difficulty: 'Normal', prefix: '삼보통', basePt: 25000, idOffset: 0 });
    await seedRecords(page, 2, { grade: 5, difficulty: 'Hard', prefix: '오어려움', basePt: 30000, idOffset: 1000 });
    await page.reload();

    const board = page.getByRole('complementary', { name: '랭킹', exact: true });
    const leftCol = page.locator('main > div').first();

    // 비동기 오늘의 낱말·Top 3 포디움 로딩이 끝난 뒤 좌측 열과 우측 랭킹 패널 높이 1.5px 이내 일치 확인
    await expect(page.getByRole('region', { name: '오늘의 낱말' }).getByRole('button', { name: '랜덤' })).toBeVisible();
    await expect(board.getByLabel('상위 3위')).toBeVisible();
    // 기본 통합 랭킹(전체 학년·전체 난이도)에서 5학년 어려움 1위와 3학년 보통이 함께 표시된다.
    await expect(board.getByLabel('상위 3위')).toContainText('오어려움001');
    await expect(board.getByLabel('상위 3위')).toContainText('5학년 · 어려움');
    const [leftBox, boardBox] = await Promise.all([leftCol.boundingBox(), board.boundingBox()]);
    expect(Math.abs(leftBox!.height - boardBox!.height), '좌우 컬럼 높이 일치').toBeLessThanOrEqual(1.5);

    // 4~100위(97명) 세로 스크롤 확인
    const boardList = board.getByRole('region', { name: '랭킹 목록' });
    await expect(boardList.getByRole('listitem')).toHaveCount(97);

    const scrollGap = (el: Locator) => el.evaluate(n => n.scrollHeight - n.clientHeight);
    const scrollTop = (el: Locator) => el.evaluate(n => n.scrollTop);
    expect(await scrollGap(boardList)).toBeGreaterThan(200);

    // '내 위치' 버튼 클릭 시 하하호호 행으로 자동 스크롤
    await board.getByRole('button', { name: '내 위치' }).click();
    await expect.poll(() => scrollTop(boardList)).toBeGreaterThan(50);

    // 5학년으로 세분화하면 5학년 기록 2명만 표시된다
    await selectHomeOption(board, '학년 범위', '5');
    await expect(boardList.getByRole('listitem')).toHaveCount(2);
    await expect(boardList).toContainText('오어려움001');

    // 다시 전체 학년 + 보통 난이도로 세분화하면 3학년 보통 98명(포디움 3 + 리스트 95)
    await selectHomeOption(board, '학년 범위', 'all');
    await selectHomeOption(board, '난이도 범위', 'Normal');
    await expect(boardList.getByRole('listitem')).toHaveCount(95);
    await expect(boardList).not.toContainText('오어려움001');

    // 전체 보기 모달에서도 3탭·전체 학년·전체 난이도 확인
    await page.locator('#openRankingModalBtn').click();
    const modal = page.getByRole('dialog', { name: '전체 랭킹 (상위 100위)' });
    await expect(modal.getByRole('tab')).toHaveText(['최고 점수', '최고 웨이브', '내 기록']);
    await expect(modal.getByRole('radiogroup', { name: '상세 학년 범위' }).getByRole('radio', { name: '전체 학년' })).toBeChecked();
    await modal.getByRole('radiogroup', { name: '상세 난이도 범위' }).getByRole('radio', { name: '전체 난이도' }).click();
    await expect(modal).toContainText('오어려움001');
    await modal.getByRole('button', { name: '닫기' }).click();
  });

  test('시각 · 접근성 · 스타일 감사: 전 뷰포트 가로 넘침 0px, 울트라와이드 축 정렬, 크롬북 무스크롤, axe 위반 0건, §12.8 위반 0건', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await seedRecords(page, 20);
    await page.reload();

    await page.getByRole('textbox', { name: '닉네임' }).fill('하하호호');
    await expect(page.getByRole('complementary', { name: '랭킹', exact: true })).toContainText('하하호호');

    const heroImg = page.getByRole('img', { name: '초원 고원 전장 미리보기' });
    await expect.poll(() => heroImg.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

    const homeAxe = await new AxeBuilder({ page }).analyze();
    expect(homeAxe.violations.flatMap(v => v.nodes.map(node => `${v.id}: ${node.target.join(' ')}`))).toEqual([]);
    await page.screenshot({ path: 'test-results/shots/v4-desktop-light.png' });

    // 커스텀 난이도 드롭다운 열린 상태 캡처 + Esc 닫기
    await page.getByRole('combobox', { name: '난이도', exact: true }).click();
    await page.screenshot({ path: 'test-results/shots/v4-dropdown-open.png' });
    await page.keyboard.press('Escape');

    // 1920×1080 울트라와이드 4행(헤더·본문 허브·스튜디오 밴드·푸터) 좌우 축 정렬 일치 확인
    await page.setViewportSize({ width: 1920, height: 1080 });
    const headerInnerBox = (await page.locator('header > div').first().boundingBox())!;
    const gridBox = (await page.locator('main').boundingBox())!;
    const studioBox = (await page.getByLabel('개발자 및 교실 서비스 안내').boundingBox())!;
    const footerBox = (await page.locator('#footerInner').boundingBox())!;
    expect(Math.abs(headerInnerBox.x - gridBox.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((headerInnerBox.x + headerInnerBox.width) - (gridBox.x + gridBox.width))).toBeLessThanOrEqual(1);
    expect(Math.abs(studioBox.x - gridBox.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((studioBox.x + studioBox.width) - (gridBox.x + gridBox.width))).toBeLessThanOrEqual(1);
    expect(Math.abs(footerBox.x - gridBox.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((footerBox.x + footerBox.width) - (gridBox.x + gridBox.width))).toBeLessThanOrEqual(1);

    // 하단 스튜디오 거버넌스 및 공식 4요소 저작권 문구 노출 검증
    await expect(page.getByText('MADE IN CLASSROOM')).toBeVisible();
    await expect(page.getByText('Copyright © 2026 초등교사 찰떡쌤. All rights reserved.')).toBeVisible();

    // PRD §12.8 스타일 검사: linear/radial gradient 0건, backdrop-filter 0건
    const styleViolations = await page.evaluate(() => {
      const issues: string[] = [];
      for (const el of document.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        if (cs.backgroundImage !== 'none' && cs.backgroundImage.includes('gradient')) {
          issues.push(`gradient on ${el.tagName}.${el.className}`);
        }
        const bf = cs.getPropertyValue('backdrop-filter') || cs.getPropertyValue('-webkit-backdrop-filter');
        if (bf && bf !== 'none') {
          issues.push(`backdrop-filter on ${el.tagName}.${el.className}`);
        }
      }
      return issues;
    });
    expect(styleViolations).toEqual([]);

    // 1366×650 크롬북 저높이 뷰포트에서 스크롤 없이 '새 게임' CTA와 좌우 패널이 온전히 들어오는지 검증
    await page.setViewportSize({ width: 1366, height: 650 });
    const newBtnBox = await page.getByRole('button', { name: '새로 시작' }).boundingBox();
    expect(newBtnBox).not.toBeNull();
    expect(newBtnBox!.y + newBtnBox!.height).toBeLessThanOrEqual(650);
    await page.screenshot({ path: 'test-results/shots/v4-chromebook.png' });

    // 태블릿 세로 (768×1024)
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.screenshot({ path: 'test-results/shots/v4-tablet.png' });

    for (const [w, h] of [
      [1920, 1080],
      [1440, 900],
      [1366, 650],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [320, 568],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${w}x${h} overflow`).toBeLessThanOrEqual(0);
      if (w === 390) {
        const board = page.getByRole('complementary', { name: '랭킹', exact: true });
        await expect(board.getByLabel('상위 3위')).toBeVisible();
        await page.screenshot({ path: 'test-results/shots/v4-mobile-light.png', fullPage: true });
      }
    }
  });
});

test('밝은 화면(기본) ↔ 어두운 화면 원클릭 헤더 전환 및 설정 연동이 유지된다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await seedRecords(page, 12);
  await page.reload();

  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('complementary', { name: '랭킹', exact: true }).getByLabel('상위 3위')).toBeVisible();

  // 헤더 원클릭 토글로 다크모드 즉시 전환
  const headerToggle = page.locator('#themeToggleBtn');
  await expect(headerToggle).toHaveAttribute('aria-pressed', 'false');
  await headerToggle.click();
  await expect(headerToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => undefined))));
  const darkAxe = await new AxeBuilder({ page }).analyze();
  expect(darkAxe.violations.flatMap(v => v.nodes.map(node => `${v.id}: ${node.target.join(' ')} (${node.failureSummary ?? ''})`))).toEqual([]);
  await page.screenshot({ path: 'test-results/shots/v4-desktop-dark.png' });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: 'test-results/shots/v4-ultrawide-dark.png' });
  await page.setViewportSize({ width: 1440, height: 900 });

  // 설정 모달 스위치와도 동기화 확인 뒤 다시 다크 유지 검증
  await page.getByRole('button', { name: '설정' }).click();
  const dialog = page.getByRole('dialog', { name: '환경설정' });
  await dialog.getByRole('tab', { name: '화면·조작' }).click();
  await expect(dialog.getByRole('switch', { name: '밝은 화면' })).not.toBeChecked();
  await dialog.getByRole('button', { name: '닫기' }).click();

  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
});

test('교실 QR 창에서 학년 선택이 입장 주소에 반영되고 학교 토글은 없다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: '교실 QR', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '교실 입장 QR · 주소' });
  await expect(dialog.getByRole('img', { name: '교실 입장 QR 코드' })).toBeVisible();
  await expect(dialog.getByRole('switch', { name: /학교/ })).toHaveCount(0);
  await dialog.getByRole('radio', { name: '4학년', exact: true }).click();
  await expect(dialog).toContainText('grade=4');
  await expect(dialog).not.toContainText('school=');
});
