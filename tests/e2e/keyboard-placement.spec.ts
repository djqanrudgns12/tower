import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from './tower-browser';
import grade3 from '../../src/content/questions/grade3.json' with { type: 'json' };
import grade3Dev from '../../src/content/questions/grade3.dev.json' with { type: 'json' };

const candidatePath = new URL('../../src/content/questions/grade3.candidate.json', import.meta.url);
const grade3Candidate: typeof grade3Dev = existsSync(candidatePath) ? JSON.parse(readFileSync(candidatePath, 'utf8')) : { ...grade3Dev, questions: [] };
const answerBySet = new Map<string, string>();
for (const bank of [grade3, grade3Candidate, grade3Dev]) {
  for (const q of bank.questions) answerBySet.set(q.options.map(o => o.text).sort().join('|'), q.options.find(o => o.id === q.correctOptionId)!.text);
}

async function answerAllPrep(page: Page) {
  for (let i = 0; i < 10; i++) {
    if (await page.getByRole('button', { name: '전투 시작' }).isVisible()) return;
    const panel = page.getByRole('region', { name: '어휘 문제' });
    const opts = panel.getByRole('group', { name: '보기' }).getByRole('button');
    if (await opts.first().isEnabled({ timeout: 300 }).catch(() => false)) {
      const shown = await panel.locator('[data-option-text]').allInnerTexts();
      const correct = answerBySet.get([...shown].sort().join('|'));
      const idx = correct ? shown.findIndex(t => t === correct) : 0;
      const target = opts.nth(idx >= 0 ? idx : 0);
      await target.click();
      await expect(target).toBeDisabled();
    }
    const next = panel.getByRole('button', { name: '다음 문제' });
    if (await next.isVisible({ timeout: 500 }).catch(() => false)) {
      await expect(next).toBeEnabled({ timeout: 6000 });
      await next.click();
    }
    await page.waitForTimeout(1050);
  }
}

test.describe('키보드 배치·되돌리기 및 연습/정규 조작 안내 통일', () => {
  test('정규 판: 타워 선택 → 방향키 → Enter로 배치가 완료되고, Z/Backspace로 되돌릴 수 있다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => {
      indexedDB.deleteDatabase('vocabulary-td');
      localStorage.setItem('vocabulary-td.settings', JSON.stringify({ soundOn: false }));
    });
    await page.reload();

    await page.getByRole('textbox', { name: '닉네임' }).fill('키보드수비');
    await page.getByRole('button', { name: '새로 시작', exact: true }).click();
    await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible({ timeout: 15_000 });
    await answerAllPrep(page);

    await expect(page.getByRole('button', { name: '전투 시작' })).toBeVisible();
    // 정규 판 조작 안내 문구 확인
    const commonHint = '타워를 끌어 놓거나 고른 뒤 빈 돌 받침에서 엔터로 놓아요.';
    await expect(page.locator('main').getByText(commonHint)).toBeVisible();

    const goldTextBefore = await page.getByRole('img', { name: /^골드 \d+/ }).getAttribute('aria-label');
    const goldBefore = Number(goldTextBefore?.match(/\d+/)?.[0] ?? 0);

    // 타워 칸에서 키보드로 첫 타워 선택 → 전장에 자동 포커스 → 방향키 → Enter로 즉시 배치 완료
    const firstTowerOption = page.getByRole('listbox', { name: '타워 칸' }).getByRole('option').first();
    await firstTowerOption.focus();
    await page.keyboard.press('Enter');
    await expect(firstTowerOption).toHaveAttribute('aria-selected', 'true');

    const field = page.getByRole('application', { name: /전장/ });
    await expect(field).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');

    await expect(page.getByRole('application', { name: /타워 1개/ })).toBeVisible();
    const goldTextAfterBuild = await page.getByRole('img', { name: /^골드 \d+/ }).getAttribute('aria-label');
    const goldAfterBuild = Number(goldTextAfterBuild?.match(/\d+/)?.[0] ?? 0);
    expect(goldAfterBuild).toBeLessThan(goldBefore);

    // 3초 이내 키보드 Z로 방금 설치 되돌리기 → 타워 0개, 골드 전액 환불
    await expect(field).toBeFocused();
    await page.keyboard.press('z');
    await expect(page.getByRole('application', { name: /타워 0개/ })).toBeVisible();
    await expect(page.getByRole('img', { name: `골드 ${goldBefore}` })).toBeVisible();

    // 숫자키 1로 재선택 → 방향키 → Enter 배치 → Backspace로 되돌리기
    await page.keyboard.press('1');
    await expect(firstTowerOption).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('application', { name: /타워 1개/ })).toBeVisible();

    await page.keyboard.press('Backspace');
    await expect(page.getByRole('application', { name: /타워 0개/ })).toBeVisible();
    await expect(page.getByRole('img', { name: `골드 ${goldBefore}` })).toBeVisible();
  });

  test('연습 판: 풀인터랙티브 튜토리얼에서도 키보드만으로 배치·되돌리기·강화를 할 수 있다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => {
      indexedDB.deleteDatabase('vocabulary-td');
      localStorage.removeItem('vocabulary-td.settings');
    });
    await page.reload();
    await page.getByRole('button', { name: '튜토리얼 추천' }).click();

    const coach = page.getByRole('region', { name: '튜토리얼 안내' });
    await expect(coach).toHaveAttribute('data-tutorial-step', 'welcome-field', { timeout: 15_000 });
    await coach.getByRole('button', { name: '튜토리얼 시작' }).click();

    const panel = page.getByRole('region', { name: '어휘 문제' });
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await answerAllPrep(page);

    await expect(coach).toHaveAttribute('data-tutorial-step', 'hud-metrics', { timeout: 8000 });
    await coach.getByRole('button', { name: '다음으로' }).click();
    await expect(coach).toHaveAttribute('data-tutorial-step', 'armory-showcase');
    await coach.getByRole('button', { name: '타워 세워 보기' }).click();
    await expect(coach).toHaveAttribute('data-tutorial-step', 'build-select');

    // 숫자키 1로 타워 선택 후 방향키 → Enter 배치
    await page.keyboard.press('1');
    const field = page.getByRole('application', { name: /전장/ });
    await expect(field).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('application', { name: /타워 1개/ })).toBeVisible();

    // Z 키로 되돌리기 → build-select로 안전 복귀 후 다시 배치
    await page.keyboard.press('z');
    await expect(page.getByRole('application', { name: /타워 0개/ })).toBeVisible();
    await expect(coach).toHaveAttribute('data-tutorial-step', 'build-select');
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('application', { name: /타워 1개/ })).toBeVisible();

    // 마우스 없이 설치된 타워에서 Enter → 강화 메뉴 진입 → 강화 실행(골드 차감·다음 단계 진입) → Esc 복귀
    const goldTextAfterRebuild = await page.getByRole('img', { name: /^골드 \d+/ }).getAttribute('aria-label');
    const goldBeforeUpgrade = Number(goldTextAfterRebuild?.match(/\d+/)?.[0] ?? 0);
    await expect(field).toBeFocused();
    await page.keyboard.press('Enter');
    const upgradeBtn = page.getByRole('button', { name: /^강화 \d+ 골드$/ });
    await expect(upgradeBtn).toBeFocused();
    const upgradeCost1 = Number((await upgradeBtn.getAttribute('aria-label'))?.match(/\d+/)?.[0] ?? 0);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('img', { name: `골드 ${goldBeforeUpgrade - upgradeCost1}` })).toBeVisible();
    await expect(coach).toHaveAttribute('data-tutorial-step', 'battle-start');
    await expect(upgradeBtn).toBeVisible();
    const upgradeCost2 = Number((await upgradeBtn.getAttribute('aria-label'))?.match(/\d+/)?.[0] ?? 0);
    expect(upgradeCost2).toBeGreaterThan(upgradeCost1);
    await page.keyboard.press('Escape');
    await expect(field).toBeFocused();
  });

  test('숫자키 1~4: 튜토리얼 2단계 진입 직후 첫 숫자키 3 제출 및 정규 전장·문항 초점 구분', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => {
      indexedDB.deleteDatabase('vocabulary-td');
      localStorage.setItem('vocabulary-td.settings', JSON.stringify({ soundOn: false }));
    });
    await page.reload();

    // 마우스로 '튜토리얼 추천' → '시작하기' 클릭 직후(키보드 keyup 선행 없이) 숫자 3 한 번에 제출
    await page.getByRole('button', { name: '튜토리얼 추천' }).click();
    const coach = page.getByRole('region', { name: '튜토리얼 안내' });
    await expect(coach).toHaveAttribute('data-tutorial-step', 'welcome-field', { timeout: 15_000 });
    await coach.getByRole('button', { name: '튜토리얼 시작' }).click();
    await expect(coach).toHaveAttribute('data-tutorial-step', 'quiz-try');
    const panel = page.getByRole('region', { name: '어휘 문제' });
    await expect(panel).toBeVisible({ timeout: 15_000 });
    const opts = panel.getByRole('group', { name: '보기' }).getByRole('button');
    await expect(opts.first()).toBeEnabled();
    await page.keyboard.press('3');
    await expect(opts.nth(2)).toBeDisabled();
    await expect(opts.nth(2)).toHaveAttribute('aria-pressed', 'true');

    // 정규 전투 중: 전장 초점에서는 1이 타워 선택(문항 음영), 문항으로 초점을 옮기면 1이 답안 제출
    await page.goto('/');
    await page.getByRole('textbox', { name: '닉네임' }).fill('키구분');
    await page.getByRole('button', { name: '새로 시작', exact: true }).click();
    await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible({ timeout: 15_000 });
    await answerAllPrep(page);
    await page.getByRole('button', { name: '전투 시작' }).click();
    await page.getByRole('button', { name: '시작', exact: true }).click();
    await expect(panel).toBeVisible();

    const field = page.getByRole('application', { name: /전장/ });
    await field.focus();
    await expect(panel).toHaveAttribute('data-hotkey-muted', 'true');
    await page.keyboard.press('1');
    await expect(page.getByRole('listbox', { name: '타워 칸' }).getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    await expect(panel.getByRole('group', { name: '보기' }).getByRole('button').first()).toBeEnabled();

    await panel.getByRole('group', { name: '보기' }).getByRole('button').first().focus();
    await expect(panel).not.toHaveAttribute('data-hotkey-muted', 'true');
    await page.keyboard.press('1');
    await expect(panel.getByRole('group', { name: '보기' }).getByRole('button').first()).toBeDisabled();
  });
});
