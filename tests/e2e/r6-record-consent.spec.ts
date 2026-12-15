import { expect, test } from './tower-browser';

test.describe('항상 서버 랭킹 연동 (동의 모달 제거)', () => {
  test('첫 새 게임 클릭 시 동의 모달 없이 바로 전투로 진입하고 서버 랭킹 연동이 기본 활성화된다', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');
    await page.evaluate(() => {
      indexedDB.deleteDatabase('vocabulary-td');
      localStorage.clear();
    });
    await page.reload();

    await page.getByRole('textbox', { name: '닉네임' }).fill('수호자테스트');
    await page.getByRole('button', { name: '새로 시작', exact: true }).click();

    await expect(page.getByRole('dialog', { name: '순위표에 기록을 올릴까요?' })).toHaveCount(0);
    await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible();

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary-td.settings') ?? '{}'));
    expect(stored.shareRecords).toBe(true);
    expect(stored.shareRecordsAsked).toBe(true);
    expect(errors).toEqual([]);
  });
});
