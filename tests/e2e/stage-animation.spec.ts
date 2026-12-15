import { expect, test } from './tower-browser';

test.describe('홈 전장 미리보기 및 움직임 줄이기 설정 검증', () => {
  test('기기(OS) 움직임 줄이기가 켜져 있어도 기본은 전체 움직임이고, 직접 고른 정지만 유지한다', async ({ page }) => {
    // Windows '애니메이션 효과 끄기'·macOS '동작 줄이기'와 같은 상태(2026-12-14 사용자 결정: 기기 설정을 따르지 않는다).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 예전 기본값이 기기 설정을 따라 자동 저장한 '정지'(직접 고른 표시 없음)는 전체 움직임으로 되돌린다.
    await page.evaluate(() => {
      localStorage.setItem('vocabulary-td.settings', JSON.stringify({
        lastNickname: '따뜻한학자',
        lastGrade: 5,
        reducedMotion: true,
        motionMode: 'minimal',
      }));
    });
    await page.reload();

    // R6 홈 전장 미리보기는 저장된 학년(5학년)에 맞는 황토 단층 분지 WebP 이미지로 표시된다.
    const preview = page.getByRole('img', { name: '황토 단층 분지 전장 미리보기' });
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate(el => {
      const img = el as HTMLImageElement;
      return img.complete && img.naturalWidth > 0 ? new URL(img.currentSrc).pathname : '';
    })).toBe('/assets/r6/map/ochre-day-1x.webp');

    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
    // 다른 저장값은 그대로 둔다(되돌린 움직임 값은 다음 저장 때 함께 기록된다).
    expect(await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('vocabulary-td.settings') ?? '{}');
      return { lastNickname: saved.lastNickname, lastGrade: saved.lastGrade };
    })).toEqual({ lastNickname: '따뜻한학자', lastGrade: 5 });
    // 기기 설정이 '줄이기'여도 CSS 애니메이션 시간을 0으로 만들지 않는다.
    expect(await page.getByRole('button', { name: '새로 시작', exact: true }).evaluate(el => getComputedStyle(el).transitionDuration)).not.toMatch(/^0s(, 0s)*$/);

    // 홈 디오라마 캔버스는 계속 움직인다(같은 캔버스를 0.6초 간격으로 찍으면 화면이 다르다).
    const stage = page.locator('canvas[data-ready="true"]').first();
    await expect(stage).toBeVisible();
    const first = await stage.screenshot();
    await page.waitForTimeout(600);
    const second = await stage.screenshot();
    expect(first.equals(second)).toBe(false);

    // 사용자가 환경설정에서 직접 '정지'를 고르면 새로고침 후에도 유지된다.
    const choose = async (name: string) => {
      await page.getByRole('button', { name: '설정' }).click();
      const settingsDialog = page.getByRole('dialog', { name: '환경설정' });
      await settingsDialog.getByRole('tab', { name: '화면·조작' }).click();
      await settingsDialog.getByRole('radiogroup', { name: '배경 움직임 단계' }).getByRole('radio', { name }).click();
      await settingsDialog.getByRole('button', { name: '닫기' }).click();
    };
    await choose('정지');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'minimal');
    expect(await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('vocabulary-td.settings') ?? '{}');
      return { motionMode: saved.motionMode, motionCustomized: saved.motionCustomized, animDur: getComputedStyle(document.body).animationDuration };
    })).toEqual({ motionMode: 'minimal', motionCustomized: true, animDur: '0s' });

    // 다시 전체 연출을 고르면 전체 움직임으로 돌아온다.
    await choose('전체 연출');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
  });
});

test('설정 라디오는 방향키로 선택하고 하나의 Tab 진입점을 유지한다', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '설정', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '환경설정' });
  await dialog.getByRole('tab', { name: '화면·조작' }).click();
  const group = dialog.getByRole('radiogroup', { name: '글자 크기', exact: true });
  const base = group.getByRole('radio', { name: '글자 보통' });
  const large = group.getByRole('radio', { name: '글자 크게' });
  const xlarge = group.getByRole('radio', { name: '글자 아주 크게' });
  await expect(base).toHaveAttribute('tabindex', '0');
  await expect(large).toHaveAttribute('tabindex', '-1');
  await expect(xlarge).toHaveAttribute('tabindex', '-1');
  await base.focus(); await page.keyboard.press('ArrowLeft');
  // 끝에서 왼쪽으로 가면 반대쪽 끝으로 돌아간다.
  await expect(xlarge).toBeFocused(); await expect(xlarge).toHaveAttribute('aria-checked', 'true');
  await expect(xlarge).toHaveAttribute('tabindex', '0'); await expect(base).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('ArrowRight');
  await expect(base).toBeFocused(); await expect(base).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(large).toBeFocused(); await expect(large).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-font', 'large');
  await page.keyboard.press('Home');
  await expect(base).toBeFocused(); await expect(base).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('End');
  await expect(xlarge).toBeFocused(); await expect(xlarge).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Home');
  await expect(group.locator('[role="radio"][tabindex="0"]')).toHaveCount(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary-td.settings')!).fontScale)).toBe('base');
});

test('설정 기록 관리 탭은 서버 랭킹 연동을 표시하고, switch(단축키 번호 배지)는 Space로 켜고 끈다', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '설정', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '환경설정' });
  await dialog.getByRole('tab', { name: '기록 관리' }).click();
  await expect(dialog.getByRole('switch', { name: '공개 기록 나누기' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '지금 동기화' })).toBeVisible();

  await dialog.getByRole('tab', { name: '화면·조작' }).click();
  const hints = dialog.getByRole('switch', { name: '단축키 번호 배지 표시' });
  const savedHints = () => page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary-td.settings') ?? '{}').showKeyHints);
  await expect(hints).toHaveAttribute('aria-checked', 'true');
  await hints.focus(); await page.keyboard.press('Space');
  await expect(hints).toHaveAttribute('aria-checked', 'false'); await expect(hints).toBeFocused();
  await expect.poll(savedHints).toBe(false);
  await page.keyboard.press('Enter');
  await expect(hints).toHaveAttribute('aria-checked', 'true');
  await expect.poll(savedHints).toBe(true);
});
