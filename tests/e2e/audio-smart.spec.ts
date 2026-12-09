import { existsSync, readFileSync } from 'node:fs';
import type { AudioDiagSnapshot } from '../../src/ui/audio/sound';
import grade3 from '../../src/content/questions/grade3.json' with { type: 'json' };
import grade3Dev from '../../src/content/questions/grade3.dev.json' with { type: 'json' };
import { expect, test, type Page } from './tower-browser';

const candidatePath = new URL('../../src/content/questions/grade3.candidate.json', import.meta.url);
const grade3Candidate: typeof grade3Dev = existsSync(candidatePath)
  ? JSON.parse(readFileSync(candidatePath, 'utf8'))
  : { ...grade3Dev, questions: [] };

const answerBySet = new Map<string, string>();
for (const bank of [grade3, grade3Candidate, grade3Dev]) {
  for (const q of bank.questions) {
    const correct = q.options.find(o => o.id === q.correctOptionId)?.text;
    if (correct) answerBySet.set(q.options.map(o => o.text).sort().join('|'), correct);
  }
}

async function setupCleanHome(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate(() => {
    indexedDB.deleteDatabase('vocabulary-td');
    localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true }));
  });
  await page.reload();
}

async function readAudioDiag(page: Page): Promise<AudioDiagSnapshot | null> {
  return page.evaluate(() => {
    const win = window as Window & { __VOCA_AUDIO_DIAG__?: () => AudioDiagSnapshot };
    return win.__VOCA_AUDIO_DIAG__ ? win.__VOCA_AUDIO_DIAG__() : null;
  });
}

async function triggerGameGestureUnlock(page: Page): Promise<void> {
  const panel = page.getByRole('region', { name: '어휘 문제' });
  await expect(panel).toBeVisible();
  const firstOpt = panel.getByRole('group', { name: '보기' }).getByRole('button').first();
  if (await firstOpt.isEnabled({ timeout: 2000 }).catch(() => false)) {
    await firstOpt.click();
    return;
  }
  await page.locator('canvas').click({ position: { x: 40, y: 40 } });
}

async function finishPrepWithAnswers(page: Page): Promise<void> {
  for (let i = 0; i < 24; i++) {
    if (await page.getByRole('button', { name: '전투 시작' }).isVisible().catch(() => false)) return;
    const panel = page.getByRole('region', { name: '어휘 문제' });
    const opts = panel.getByRole('group', { name: '보기' }).getByRole('button');
    if (await opts.first().isEnabled({ timeout: 500 }).catch(() => false)) {
      const shown = await panel.locator('[data-option-text]').allInnerTexts();
      const correct = answerBySet.get([...shown].sort().join('|'));
      const idx = correct ? shown.findIndex(t => t === correct) : 0;
      const target = opts.nth(idx >= 0 ? idx : 0);
      await target.click();
      await expect(target).toBeDisabled();
    }
    const next = panel.getByRole('button', { name: '다음 문제' });
    if (
      (await next.isVisible({ timeout: 1500 }).catch(() => false)) ||
      (await panel.getByText('해설을 읽어 주세요').isVisible().catch(() => false))
    ) {
      await expect(next).toBeEnabled({ timeout: 6000 });
      await next.click();
    }
    await page.waitForTimeout(900);
  }
}

test('3학년: 111클립 SFX 스프라이트 + 로컬 BGM 스트리밍 + 퀴즈·전투 무중단 동작', async ({ page }) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const audioResponses: Array<{ url: string; status: number }> = [];
  const spriteResponses: Array<{ url: string; status: number }> = [];

  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('response', res => {
    const url = res.url();
    if (url.includes('/__audio/')) audioResponses.push({ url, status: res.status() });
    if (url.includes('/assets/audio/sfx-sprite.')) spriteResponses.push({ url, status: res.status() });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await setupCleanHome(page);
  await page.getByRole('textbox', { name: '닉네임' }).fill('오디오검수');
  await page.locator('#newGameBtn').click();

  await expect(page.locator('main[data-r6="true"]')).toBeVisible();
  await triggerGameGestureUnlock(page);

  await expect
    .poll(async () => readAudioDiag(page), { timeout: 10000 })
    .toMatchObject({
      engineMode: 'stream',
      activeTrackId: 'bgm_meadow_act1',
      ambientId: 'amb_birds',
      spriteLoaded: true,
      spriteClipCount: 111,
      bgmRunning: true,
    });

  const diagPrep = await readAudioDiag(page);
  expect(['prep', 'battle_feedback']).toContain(diagPrep?.readingFocus);
  expect(diagPrep?.errors).toEqual([]);
  expect(audioResponses.some(r => r.url.includes('bgm_meadow_act1') && (r.status === 200 || r.status === 206))).toBe(true);
  expect(spriteResponses.some(r => r.url.endsWith('.json') && r.status === 200)).toBe(true);

  await finishPrepWithAnswers(page);
  await expect(page.getByRole('button', { name: '전투 시작' })).toBeVisible();
  await page.getByRole('button', { name: '전투 시작' }).click();
  const emptyConfirm = page.getByRole('button', { name: '시작', exact: true });
  if (await emptyConfirm.isVisible({ timeout: 500 }).catch(() => false)) {
    await emptyConfirm.click();
  }

  await expect(page.getByRole('region', { name: '어휘 문제' }).getByText('전투', { exact: true })).toBeVisible();
  await page.waitForTimeout(1500);

  const diagBattle = await readAudioDiag(page);
  expect(diagBattle?.engineMode).toBe('stream');
  expect(diagBattle?.activeTrackId).toBe('bgm_meadow_act1');
  expect(diagBattle?.bgmRunning).toBe(true);
  expect(diagBattle?.errors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('6학년: 설원 바이옴(bgm_snow_act1 + amb_hall) 자동 전환', async ({ page }) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await setupCleanHome(page);
  await page.getByRole('textbox', { name: '닉네임' }).fill('설원검수');
  await page.getByRole('combobox', { name: '학년', exact: true }).click();
  await page.locator('[role="listbox"][aria-label="학년"] [role="option"][data-value="6"]').click();
  await page.locator('#newGameBtn').click();

  const main = page.locator('main[data-r6="true"]');
  await expect(main).toBeVisible();
  await expect(main).toHaveAttribute('data-grade', '6');

  await triggerGameGestureUnlock(page);

  await expect
    .poll(async () => readAudioDiag(page), { timeout: 10000 })
    .toMatchObject({
      engineMode: 'stream',
      activeTrackId: 'bgm_snow_act1',
      ambientId: 'amb_hall',
      spriteLoaded: true,
      bgmRunning: true,
      errors: [],
    });

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('네트워크 차단 시 0KB WebAudio 비상 폴백(synth_fallback) 자동 전환', async ({ page }) => {
  const pageErrors: string[] = [];
  const nonNetworkConsoleErrors: string[] = [];
  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (text.includes('net::ERR_FAILED') || text.includes('Failed to load resource')) return;
    nonNetworkConsoleErrors.push(text);
  });

  await page.route('**/__audio/**', route => route.abort('failed'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await setupCleanHome(page);
  await page.getByRole('textbox', { name: '닉네임' }).fill('폴백검수');
  await page.locator('#newGameBtn').click();

  await expect(page.locator('main[data-r6="true"]')).toBeVisible();
  await triggerGameGestureUnlock(page);

  await expect
    .poll(async () => readAudioDiag(page), { timeout: 12000 })
    .toMatchObject({
      engineMode: 'synth_fallback',
      bgmRunning: true,
    });

  expect(pageErrors).toEqual([]);
  expect(nonNetworkConsoleErrors).toEqual([]);
});

test('전역 M 음소거 단축키 및 설정 모달 3종 미리듣기 무오류 확인', async ({ page }) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await setupCleanHome(page);

  await page.keyboard.press('m');
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary-td.settings') ?? '{}').soundOn),
    )
    .toBe(false);

  await page.keyboard.press('m');
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary-td.settings') ?? '{}').soundOn),
    )
    .toBe(true);

  await page.getByRole('button', { name: '설정' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: '정답음 들어보기' }).click();
  await dialog.getByRole('button', { name: '발사음 들어보기' }).click();
  await dialog.getByRole('button', { name: '배경음 미리 듣기' }).click();
  await page.waitForTimeout(350);

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
