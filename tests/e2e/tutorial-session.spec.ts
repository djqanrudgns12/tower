import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './tower-browser';
import maps from '../../docs/contracts/maps.candidate.v0.4.json' with { type: 'json' };
import practiceBank from '../../src/content/questions/practice.json' with { type: 'json' };
import { projectField, r6Overview } from '../../src/game/r6/mapProjection';

const garden = maps.maps.find(m => m.id === 'garden_u')!;
const recSlot = garden.slots.find(s => s.id === 'garden_u-s09')!;

const practiceCorrectBySet = new Map<string, string>();
for (const q of practiceBank.questions) {
  const key = q.options.map(o => o.text).sort().join('|');
  const correct = q.options.find(o => o.id === q.correctOptionId)!.text;
  practiceCorrectBySet.set(key, correct);
}

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png` });

async function cellCenter(page: Page, x: number, y: number) {
  const box = (await page.locator('canvas').boundingBox())!;
  const p = projectField((x + 0.5) * 64, (y + 0.5) * 64);
  const fit = Math.min(box.width / r6Overview.width, box.height / r6Overview.height);
  const viewW = box.width / fit;
  const viewH = box.height / fit;
  const viewX = r6Overview.x + r6Overview.width / 2 - viewW / 2;
  const viewY = r6Overview.y + r6Overview.height / 2 - viewH / 2;
  return { x: box.x + (p.x - viewX) * fit, y: box.y + (p.y - viewY) * fit };
}

async function answerPracticeCorrectly(page: Page) {
  const panel = page.getByRole('region', { name: '어휘 문제' });
  const opts = panel.getByRole('group', { name: '보기' }).getByRole('button');
  await expect(opts.first()).toBeEnabled({ timeout: 10_000 });
  const shown = await panel.locator('[data-option-text]').allInnerTexts();
  const correct = practiceCorrectBySet.get([...shown].sort().join('|'));
  expect(correct, `연습 문제 정답 매칭: ${shown.join(' / ')}`).toBeTruthy();
  const idx = shown.findIndex(t => t === correct);
  await opts.nth(idx).click();
  await expect(opts.nth(idx)).toBeDisabled();
}

async function walkToBattleLive(page: Page, capturePrefix?: string) {
  const coach = page.getByRole('region', { name: '튜토리얼 안내' });

  // 1단계: 전장과 게임 흐름
  await expect(coach).toHaveAttribute('data-tutorial-step', 'welcome-field');
  await expect(page.locator('[data-tutorial-field-guide="welcome"]')).toBeVisible();
  if (capturePrefix) await shot(page, `${capturePrefix}-01-welcome`);
  await coach.getByRole('button', { name: '튜토리얼 시작' }).click();

  // 2단계: 어휘 문제 풀이 (직접 클릭)
  await expect(coach).toHaveAttribute('data-tutorial-step', 'quiz-try');
  await expect(page.locator('[data-tutorial-pointer="click"]')).toBeVisible();
  if (capturePrefix) await shot(page, `${capturePrefix}-02-quiz`);
  await answerPracticeCorrectly(page);

  // 3단계: 지휘 명판 · 점수 · 골드
  await expect(coach).toHaveAttribute('data-tutorial-step', 'hud-metrics', { timeout: 8000 });
  const metricTabs = coach.getByRole('tablist', { name: '지휘 명판 항목 선택' });
  await metricTabs.getByRole('tab', { name: /점수/ }).click();
  await expect(coach).toContainText('문제 10점 + 처치 0점');
  if (capturePrefix) await shot(page, `${capturePrefix}-03-hud`);
  await coach.getByRole('button', { name: '다음으로' }).click();

  // 4단계: 타워 6종 & 해금 도감
  await expect(coach).toHaveAttribute('data-tutorial-step', 'armory-showcase');
  const towerTabs = coach.getByRole('tablist', { name: '타워 6종 미리보기' });
  await expect(towerTabs.getByRole('tab')).toHaveCount(6);
  await towerTabs.getByRole('tab', { name: /프리즘 탑/ }).click();
  await expect(coach).toContainText('3웨이브를 막으면 해금돼요');
  await towerTabs.getByRole('tab', { name: /드론 격납고/ }).click();
  await expect(coach).toContainText('6웨이브를 막으면 해금돼요');
  await towerTabs.getByRole('tab', { name: /방벽 기지/ }).click();
  await expect(coach).toContainText('9웨이브를 막으면 해금돼요');
  if (capturePrefix) await shot(page, `${capturePrefix}-04-towers`);
  await coach.getByRole('button', { name: '타워 세워 보기' }).click();

  // 5단계 ①: 레일 포탑 선택
  await expect(coach).toHaveAttribute('data-tutorial-step', 'build-select');
  await page.locator('[data-tutorial-target="armory-rail"]').click();

  // 5단계 ②: 중앙 명당 받침에 설치
  await expect(coach).toHaveAttribute('data-tutorial-step', 'build-place');
  await expect(page.locator('[data-tutorial-field-guide="build-pad"]')).toBeVisible();
  if (capturePrefix) await shot(page, `${capturePrefix}-05-place`);
  const padPt = await cellCenter(page, recSlot.x, recSlot.y);
  await page.mouse.click(padPt.x, padPt.y);
  await expect(page.getByRole('application', { name: /타워 1개/ })).toBeVisible();

  // 6단계 ①: 세운 타워 선택
  await expect(coach).toHaveAttribute('data-tutorial-step', 'upgrade-select');
  await page.mouse.click(padPt.x, padPt.y);

  // 6단계 ②: Lv2 강화 실행
  await expect(coach).toHaveAttribute('data-tutorial-step', 'upgrade-action');
  if (capturePrefix) await shot(page, `${capturePrefix}-06-upgrade`);
  await page.locator('[data-tower-tools] button[aria-label^="강화"]').click();

  // 7단계: 웨이브 예고 및 전투 시작
  await expect(coach).toHaveAttribute('data-tutorial-step', 'battle-start');
  if (capturePrefix) await shot(page, `${capturePrefix}-07-start`);
  await page.locator('[data-tutorial-target="battle-start"]').click();

  // 8단계: 블러 해제된 실전 전투 체험
  const liveBanner = page.getByRole('region', { name: '튜토리얼 실전 체험 안내' });
  await expect(liveBanner).toBeVisible();
  await expect(page.locator('[data-tutorial-scrim]')).toHaveCount(0);
  if (capturePrefix) await shot(page, `${capturePrefix}-08-live`);
}

test.describe('풀인터랙티브 튜토리얼 전용 세션 (PRD-tutorial-v2)', () => {
  test('1440×900: 8단계 스포트라이트 블러·포인터·실제 조작 완주 → 랜딩 학년·난이도 선택 인계 → 본 게임 시작', async ({ page }) => {
    test.setTimeout(150_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => {
      indexedDB.deleteDatabase('vocabulary-td');
      localStorage.clear();
      localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true, soundOn: false }));
    });
    await page.reload();

    await page.getByRole('button', { name: '튜토리얼 추천' }).click();

    // 스포트라이트 4분할 블러 스크림이 활성화됐는지 검증
    const scrims = page.locator('[data-tutorial-scrim]');
    await expect(scrims.first()).toBeVisible({ timeout: 15_000 });
    const blurApplied = await scrims.first().evaluate(el => {
      const cs = getComputedStyle(el);
      return cs.backdropFilter || (cs as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter || '';
    });
    expect(blurApplied).toContain('blur');

    // 1단계에서 숫자키 1을 눌러도 배후 문제판이 오작동하지 않는다
    await page.keyboard.press('1');
    await expect(page.getByRole('region', { name: '튜토리얼 안내' })).toHaveAttribute('data-tutorial-step', 'welcome-field');

    // 접근성(WCAG AA) 1단계 감사
    const step1Axe = await new AxeBuilder({ page }).exclude('canvas').analyze();
    expect(step1Axe.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);

    await walkToBattleLive(page, 'tut');

    // 적 3마리 방어 완료(자동 전환) 대기
    const completeDialog = page.getByRole('dialog', { name: '튜토리얼을 모두 마쳤어요' });
    await expect(completeDialog).toBeVisible({ timeout: 75_000 });
    await expect(completeDialog.getByRole('button', { name: /실제 플레이 하러 가기/ })).toBeVisible();
    await expect(completeDialog.getByRole('button', { name: /이어서 연습하기/ })).toBeVisible();
    await shot(page, 'tut-09-complete');

    const modalAxe = await new AxeBuilder({ page }).exclude('canvas').analyze();
    expect(modalAxe.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);

    // ‘실제 플레이 하러 가기’ → 구식 모달이 아니라 랜딩 페이지의 학년·난이도 선택 영역으로 인계
    await completeDialog.getByRole('button', { name: /실제 플레이 하러 가기/ }).click();
    await expect(page.getByRole('dialog', { name: '새로 시작' })).toHaveCount(0);
    await expect(page.locator('[data-tutorial-handoff-banner]')).toBeVisible();
    await expect(page.locator('[data-tutorial-handoff="true"]').first()).toBeVisible();
    await expect(page.getByRole('textbox', { name: '닉네임' })).toBeFocused();
    await expect(page.getByRole('button', { name: '튜토리얼', exact: true })).toBeVisible();
    await shot(page, 'tut-10-handoff');

    // 랜딩 페이지에서 직접 닉네임·학년(4학년)·난이도(어려움)를 고르고 실전 진입
    await page.getByRole('textbox', { name: '닉네임' }).fill('튜토졸업생');
    await page.getByRole('combobox', { name: '학년', exact: true }).click();
    await page.locator('[role="listbox"][aria-label="학년"] [role="option"][data-value="4"]').click();
    await page.getByRole('combobox', { name: '난이도', exact: true }).click();
    await page.locator('[role="listbox"][aria-label="난이도"] [role="option"][data-value="Hard"]').click();
    await page.getByRole('button', { name: '새로 시작', exact: true }).click();
    await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible({ timeout: 15_000 });

    // 튜토리얼은 개인 기록(IndexedDB)에 0건이어야 한다
    const records = await page.evaluate(() => new Promise<number>((resolve, reject) => {
      const req = indexedDB.open('vocabulary-td');
      req.onsuccess = () => {
        const db = req.result;
        const count = db.transaction('records', 'readonly').objectStore('records').count();
        count.onsuccess = () => { db.close(); resolve(count.result); };
        count.onerror = () => reject(count.error);
      };
      req.onerror = () => reject(req.error);
    }));
    expect(records).toBe(0);
    expect(errors).toEqual([]);
  });

  test('완료 후 ‘이어서 연습하기’는 240G 자유 연습 샌드박스로 연결되고 기록을 남기지 않는다', async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => {
      indexedDB.deleteDatabase('vocabulary-td');
      localStorage.clear();
      localStorage.setItem('vocabulary-td.settings', JSON.stringify({ lastNickname: '자유연습가', soundOn: false }));
    });
    await page.reload();

    await page.getByRole('button', { name: '튜토리얼 추천' }).click();
    await walkToBattleLive(page);

    // 8단계 플로팅 배너에서 바로 마치기 클릭 → 완료 모달 → 이어서 연습하기
    await page.getByRole('button', { name: '튜토리얼 마치기' }).click();
    const completeDialog = page.getByRole('dialog', { name: '튜토리얼을 모두 마쳤어요' });
    await expect(completeDialog).toBeVisible();
    await completeDialog.getByRole('button', { name: /이어서 연습하기/ }).click();

    // 자유 연습 상단 바 + 240G + 블러 스크림 0개 검증
    const freeBar = page.locator('[data-free-practice-bar]');
    await expect(freeBar).toBeVisible({ timeout: 15_000 });
    await expect(freeBar).toContainText('자유 연습 중');
    await expect(page.locator('[data-tutorial-scrim]')).toHaveCount(0);
    await expect(page.getByRole('img', { name: '골드 240' })).toBeVisible();
    await shot(page, 'tut-free-practice');

    // 자유 연습에서 ‘실제 플레이 하러 가기’ → 닉네임이 이미 있으므로 학년 선택기로 포커스
    await freeBar.getByRole('button', { name: '실제 플레이 하러 가기' }).click();
    await expect(page.locator('[data-tutorial-handoff-banner]')).toBeVisible();
    await expect(page.getByRole('combobox', { name: '학년', exact: true })).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('크롬북(1366×650) 및 모바일(390×844) 반응형: 가로 넘침 0px · 코치 카드 뷰포트 내 수납 · 스포트라이트 관통 클릭', async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));

    for (const vp of [
      { name: 'cb', width: 1366, height: 650 },
      { name: 'mob', width: 390, height: 844 },
    ] as const) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await page.evaluate(() => {
        indexedDB.deleteDatabase('vocabulary-td');
        localStorage.clear();
        localStorage.setItem('vocabulary-td.settings', JSON.stringify({ soundOn: false }));
      });
      await page.reload();
      await page.getByRole('button', { name: '튜토리얼 추천' }).click();

      const coach = page.getByRole('region', { name: '튜토리얼 안내' });
      await expect(coach).toHaveAttribute('data-tutorial-step', 'welcome-field', { timeout: 15_000 });
      await shot(page, `tut-${vp.name}-welcome`);

      const overflow0 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow0, `${vp.name} 1단계 가로 넘침`).toBeLessThanOrEqual(0);
      const box1 = (await coach.boundingBox())!;
      expect(box1.x, `${vp.name} 코치 좌측`).toBeGreaterThanOrEqual(0);
      expect(box1.x + box1.width, `${vp.name} 코치 우측`).toBeLessThanOrEqual(vp.width + 1);
      expect(box1.y + box1.height, `${vp.name} 코치 하단`).toBeLessThanOrEqual(vp.height + 1);

      await coach.getByRole('button', { name: '튜토리얼 시작' }).click();
      await expect(coach).toHaveAttribute('data-tutorial-step', 'quiz-try');
      await shot(page, `tut-${vp.name}-quiz`);
      await answerPracticeCorrectly(page);

      await expect(coach).toHaveAttribute('data-tutorial-step', 'hud-metrics', { timeout: 8000 });
      await coach.getByRole('button', { name: '다음으로' }).click();
      await expect(coach).toHaveAttribute('data-tutorial-step', 'armory-showcase');
      await shot(page, `tut-${vp.name}-towers`);

      const box4 = (await coach.boundingBox())!;
      expect(box4.x + box4.width, `${vp.name} 4단계 우측`).toBeLessThanOrEqual(vp.width + 1);
      expect(box4.y + box4.height, `${vp.name} 4단계 하단`).toBeLessThanOrEqual(vp.height + 1);

      // 언제든 상단 ‘연습 건너뛰기’로 안전하게 탈출
      await page.getByRole('button', { name: '연습 건너뛰기' }).click();
      await expect(page.getByRole('button', { name: '새로 시작', exact: true })).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
});
