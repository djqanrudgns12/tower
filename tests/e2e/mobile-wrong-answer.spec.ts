import { expect, test } from './tower-browser';

test.describe('모바일 오답 진행 레이아웃 및 포커스 복원', () => {
  test('360×800 연습 첫 문제 오답: 해설과 다음 문제가 뷰포트 안에 위치하고 포커스가 BODY로 빠지지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');

    // 연습 시작
    await page.getByRole('button', { name: '처음이라면 연습부터' }).click();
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
      await page.getByRole('button', { name: '처음이라면 연습부터' }).click();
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
      await page.getByRole('button', { name: '새 게임', exact: true }).click();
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
});
