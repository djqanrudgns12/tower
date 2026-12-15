import { expect, test } from './tower-browser';

test.describe('모바일 오답 진행 레이아웃 및 포커스 복원', () => {
  test('360×800 연습 첫 문제 오답: 해설과 다음 문제가 뷰포트 안에 위치하고 포커스가 BODY로 빠지지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');

    // 튜토리얼 시작 → 1단계 통과 → 2단계 문제 풀이 진입
    await page.getByRole('button', { name: '튜토리얼 추천' }).click();
    const coach = page.getByRole('region', { name: '튜토리얼 안내' });
    await expect(coach).toHaveAttribute('data-tutorial-step', 'welcome-field', { timeout: 15_000 });
    await coach.getByRole('button', { name: '튜토리얼 시작' }).click();
    await expect(coach).toHaveAttribute('data-tutorial-step', 'quiz-try');
    const panel = page.getByRole('region', { name: '어휘 문제' });
    await expect(panel).toBeVisible({ timeout: 15_000 });

    const opts = panel.getByRole('group', { name: '보기' }).getByRole('button');
    await expect(opts).toHaveCount(4);

    // 첫 보기(또는 오답) 선택: 연습 첫 문제에서 오답이 되는 보기를 찾는다.
    let pickedWrong = false;
    for (let i = 0; i < 4; i++) {
      await opts.nth(i).focus();
      await page.keyboard.press('Enter');
      const state = await opts.nth(i).getAttribute('data-state');
      if (state === 'wrong') {
        pickedWrong = true;
        break;
      }
      // 만약 정답이었으면 다음 판에서 다시 오답 시도
      if (state === 'correct') break;
    }
    if (!pickedWrong) {
      await page.goto('/');
      await page.getByRole('button', { name: '튜토리얼 추천' }).click();
      await expect(coach).toHaveAttribute('data-tutorial-step', 'welcome-field', { timeout: 15_000 });
      await coach.getByRole('button', { name: '튜토리얼 시작' }).click();
      await expect(panel).toBeVisible({ timeout: 15_000 });
      await opts.nth(1).focus();
      await page.keyboard.press('Enter');
    }

    const explainRegion = panel.getByRole('region', { name: '문제 해설' });
    await expect(explainRegion).toBeVisible();
    const nextBtn = explainRegion.getByRole('button');
    await expect(nextBtn).toBeVisible();
    await expect(nextBtn).toBeDisabled();

    // 해설과 '다음 문제' 버튼이 360×800 뷰포트 안에 있어야 한다.
    const box = (await explainRegion.boundingBox())!;
    const btnBox = (await nextBtn.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(800);
    expect(btnBox.y).toBeGreaterThanOrEqual(0);
    expect(btnBox.y + btnBox.height).toBeLessThanOrEqual(800);

    // 잠금 중에도 포커스가 BODY로 빠지지 않아야 한다.
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');

    // 4초 뒤 '다음 문제' 활성화 및 포커스 이동 확인
    await expect(nextBtn).toHaveText('다음 문제', { timeout: 6500 });
    await expect(nextBtn).toBeEnabled();
    await expect(nextBtn).toBeFocused();

    // Enter로 다음 단계(연습은 1문제 후 BUILD 또는 다른 문제) 또는 정규에서 다음 문제로 포커스 복원
    await page.keyboard.press('Enter');
  });

  test('360×800 및 390×844 큰 글자(xlarge): 정규 오답 후 키보드로 다음 문제 진입 시 새 문제 보기로 포커스가 복원된다', async ({ page }) => {
    for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(vp);
      await page.addInitScript(() => {
        localStorage.setItem('vocabulary-td.settings', JSON.stringify({ fontScale: 'xlarge', soundOn: false }));
      });
      await page.goto('/');
      await page.getByRole('textbox', { name: '닉네임' }).fill('모바일시험');
      await page.getByRole('button', { name: '새로 시작', exact: true }).click();
      const panel = page.getByRole('region', { name: '어휘 문제' });
      await expect(panel).toBeVisible({ timeout: 15_000 });

      // 1번 키로 답하거나, 모르겠어요(해설 진입)로 오답 해설 흐름을 키보드로 진입한다.
      const skipBtn = panel.getByRole('button', { name: '모르겠어요' });
      await skipBtn.focus();
      await page.keyboard.press('Enter');

      const explainRegion = panel.getByRole('region', { name: '문제 해설' });
      await expect(explainRegion).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');

      const nextBtn = explainRegion.getByRole('button');
      await expect(nextBtn).toHaveText('다음 문제', { timeout: 6500 });
      await expect(nextBtn).toBeEnabled();
      await expect(nextBtn).toBeFocused();

      const btnBox = (await nextBtn.boundingBox())!;
      expect(btnBox.y + btnBox.height, `${vp.width}×${vp.height} xlarge 다음 문제 뷰포트 안`).toBeLessThanOrEqual(vp.height);
      const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflowX).toBeLessThanOrEqual(0);

      await page.keyboard.press('Enter');
      await expect(page.getByRole('img', { name: '준비 2/5' })).toBeVisible();
      await expect(panel.getByRole('group', { name: '보기' }).getByRole('button').first()).toBeFocused();
    }
  });

  test('360×800 밝음·기본 및 어두움·아주 크게 튜토리얼: 코치 카드가 타워 선택 버튼 중앙 터치를 가로채지 않고 실제 탭 선택이 된다', async ({ page }) => {
    const combos = [
      { lightTheme: true, fontScale: 'base' },
      { lightTheme: false, fontScale: 'xlarge' },
    ] as const;

    for (const combo of combos) {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto('/');
      await page.evaluate((settings) => {
        indexedDB.deleteDatabase('vocabulary-td');
        localStorage.setItem('vocabulary-td.settings', JSON.stringify({ ...settings, soundOn: false }));
      }, combo);
      await page.reload();

      await page.getByRole('button', { name: '튜토리얼 추천' }).click();
      const coach = page.getByRole('region', { name: '튜토리얼 안내' });
      await expect(coach).toHaveAttribute('data-tutorial-step', 'welcome-field', { timeout: 15_000 });
      await coach.getByRole('button', { name: '튜토리얼 시작' }).click();
      await expect(coach).toHaveAttribute('data-tutorial-step', 'quiz-try');

      const panel = page.getByRole('region', { name: '어휘 문제' });
      await expect(panel).toBeVisible({ timeout: 15_000 });

      // 준비 문제 완료 후 HUD → 타워 도감 → 5단계 타워 선택으로 진입
      const firstOpt = panel.getByRole('group', { name: '보기' }).getByRole('button').first();
      await firstOpt.click();
      await expect(firstOpt).toBeDisabled();
      const explainRegion = panel.getByRole('region', { name: '문제 해설' });
      const sawExplain = await explainRegion.waitFor({ state: 'visible', timeout: 1500 }).then(() => true).catch(() => false);
      if (sawExplain) {
        const nextBtn = explainRegion.getByRole('button');
        await expect(nextBtn).toHaveText('다음 문제', { timeout: 6500 });
        await expect(nextBtn).toBeEnabled();
        await nextBtn.click();
      }

      await expect(coach).toHaveAttribute('data-tutorial-step', 'hud-metrics', { timeout: 8000 });
      await coach.getByRole('button', { name: '다음으로' }).click();
      await expect(coach).toHaveAttribute('data-tutorial-step', 'armory-showcase');
      await coach.getByRole('button', { name: '타워 세워 보기' }).click();
      await expect(coach).toHaveAttribute('data-tutorial-step', 'build-select');

      const railTower = page.locator('[data-tutorial-target="armory-rail"]');
      await expect(railTower).toBeVisible();
      const coachBox = (await coach.boundingBox())!;
      const railBox = (await railTower.boundingBox())!;
      const overlap = !(
        railBox.x + railBox.width <= coachBox.x
        || coachBox.x + coachBox.width <= railBox.x
        || railBox.y + railBox.height <= coachBox.y
        || coachBox.y + coachBox.height <= railBox.y
      );
      expect(overlap, `${combo.lightTheme ? '밝음' : '어두움'}·${combo.fontScale} 튜토리얼 코치 카드와 레일 포탑 비겹침`).toBe(false);

      // 레일 포탑 버튼 정중앙 좌표의 hit test 대상이 타워 버튼 자신(role=option)이어야 한다.
      const cx = railBox.x + railBox.width / 2;
      const cy = railBox.y + railBox.height / 2;
      const hitInfo = await page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        const opt = el?.closest('[role="option"]');
        return {
          tag: el?.tagName ?? null,
          role: opt?.getAttribute('role') ?? null,
          label: opt?.getAttribute('aria-label') ?? null,
        };
      }, { x: cx, y: cy });
      expect(hitInfo.role, '레일 포탑 중앙 hit test').toBe('option');

      await page.mouse.click(cx, cy);
      await expect(railTower).toHaveAttribute('aria-selected', 'true');
      await expect(coach).toHaveAttribute('data-tutorial-step', 'build-place');
    }
  });
});
