import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './tower-browser';
import { runnerImport } from 'vite';
import type { TowerId } from '../../src/contracts/balance';
import type * as QaStatesModule from '../../tools/qa/states';
import maps from '../../docs/contracts/maps.candidate.v0.4.json' with { type: 'json' };
import { projectField, r6Overview } from '../../src/game/r6/mapProjection';
import grade3 from '../../src/content/questions/grade3.json' with { type: 'json' };
import grade3Dev from '../../src/content/questions/grade3.dev.json' with { type: 'json' };

// 후보 은행은 검증 후보가 공개분보다 많을 때만 생긴다(tools/build-bank.mjs). 없으면 공개·개발 은행만 쓴다.
const candidatePath = new URL('../../src/content/questions/grade3.candidate.json', import.meta.url);
const grade3Candidate: typeof grade3Dev = existsSync(candidatePath) ? JSON.parse(readFileSync(candidatePath, 'utf8')) : { ...grade3Dev, questions: [] };

// 실제 브라우저에서 첫 판 흐름(PRD §18 P1)을 따라간다. 화면 캡처는 test-results/shots에 남긴다.
const garden = maps.maps.find(m => m.id === 'garden_u')!;

/** 보기 네 개의 글자 묶음으로 정답 글자를 찾는다(layout.spec과 같은 방법: 3학년 은행 안에서 보기 묶음이 겹치지 않는다). */
const answerBySet = new Map<string, string>();
for (const bank of [grade3, grade3Candidate, grade3Dev]) {
  for (const q of bank.questions) answerBySet.set(q.options.map(o => o.text).sort().join('|'), q.options.find(o => o.id === q.correctOptionId)!.text);
}
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png` });

async function newGame(page: Page) {
  await page.goto('/');
  await page.evaluate(() => {
    indexedDB.deleteDatabase('vocabulary-td');
    localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true }));
  });
  await page.reload();
  await page.getByRole('textbox', { name: '닉네임' }).fill('하늘바람');
  await page.getByRole('button', { name: '새로 시작', exact: true }).click();
  await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible();
}

/** 정답을 골라 준비 문제를 끝낸다. 답을 찾지 못하면 첫 보기를 누른다. */
async function finishPrep(page: Page) {
  for (let i = 0; i < 12; i++) {
    if (await page.getByRole('button', { name: '전투 시작' }).isVisible()) return;
    const panel = page.getByRole('region', { name: '어휘 문제' });
    const opts = panel.getByRole('group', { name: '보기' }).getByRole('button');
    if (await opts.first().isEnabled({ timeout: 300 }).catch(() => false)) {
      const shown = await panel.locator('[data-option-text]').allInnerTexts();
      const correct = answerBySet.get([...shown].sort().join('|'));
      const idx = correct ? shown.findIndex(t => t === correct) : 0;
      const target = opts.nth(idx >= 0 ? idx : 0);
      await target.click();
      // 답안은 다음 논리 틱(1/30초)에 채점된다. 채점되어 보기가 잠길 때까지 기다린다.
      await expect(target).toBeDisabled();
    }
    const next = panel.getByRole('button', { name: '다음 문제' });
    if (await next.isVisible({ timeout: 1500 }).catch(() => false) || await panel.getByText('해설을 읽어 주세요').isVisible().catch(() => false)) {
      await expect(next).toBeEnabled({ timeout: 6000 });
      await next.click();
    }
    await page.waitForTimeout(1200);
  }
}

async function cellCenter(page: Page, x: number, y: number) {
  const box = (await page.locator('canvas').boundingBox())!;
  const isR6 = await page.locator('main[data-r6]').count() > 0;
  if (isR6) {
    const p = projectField((x + 0.5) * 64, (y + 0.5) * 64);
    const fit = Math.min(box.width / r6Overview.width, box.height / r6Overview.height);
    const viewW = box.width / fit;
    const viewH = box.height / fit;
    const viewX = r6Overview.x + r6Overview.width / 2 - viewW / 2;
    const viewY = r6Overview.y + r6Overview.height / 2 - viewH / 2;
    return { x: box.x + (p.x - viewX) * fit, y: box.y + (p.y - viewY) * fit };
  }
  const cell = box.width / 15;
  return { x: box.x + (x + 0.5) * cell, y: box.y + (y + 0.5) * cell };
}

async function tapCell(page: Page, x: number, y: number) {
  const at = await cellCenter(page, x, y);
  await page.mouse.click(at.x, at.y);
}

/** 장착 홈 소켓을 눌러 전장 칸까지 끌어 놓는다(ui-rules-v2 §4). 칸 가장자리 근처에 놓아도 자석으로 붙는다. */
async function dragTower(page: Page, name: RegExp, x: number, y: number, offset = { dx: 0, dy: 0 }) {
  const socket = (await page.getByRole('listbox', { name: '타워 칸' }).getByRole('option', { name }).boundingBox())!;
  const to = await cellCenter(page, x, y);
  await page.mouse.move(socket.x + socket.width / 2, socket.y + socket.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + offset.dx, to.y + offset.dy, { steps: 12 });
  await page.mouse.up();
}

const towerCount = (page: Page, n: number) => expect(page.getByRole('application', { name: new RegExp(`타워 ${n}개`) })).toBeVisible();
/** 전투 중 문제 카드의 국면 태그(R4 PRD §9.1: 준비·전투·대장 태그 하나). 1웨이브는 ‘전투’다. */
const battleTag = (page: Page) => page.getByRole('region', { name: '어휘 문제' }).getByText('전투', { exact: true });

test('1440×900: 준비 → 설치 → 전투 → 정지 가림 → 재개', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  await shot(page, 'desktop-prep');
  const cell = await page.locator('canvas').boundingBox();
  expect(cell!.width / 15).toBeGreaterThanOrEqual(64);
  expect(cell!.y + cell!.height).toBeLessThanOrEqual(900);
  await finishPrep(page);
  await expect(page.getByRole('button', { name: '전투 시작' })).toBeVisible();
  // 첫 판 '놓기' 안내는 준비 바가 아니라 전장 쪽지 한 문장(R5 B11). 상시 문장 1개 규칙: 준비 바에는 같은 문장이 없다.
  const placeNote = page.locator('main').getByText('타워를 끌어 놓거나 고른 뒤 빈 돌 받침에서 엔터로 놓아요.');
  await expect(placeNote).toHaveCount(1);
  await expect(placeNote).toBeVisible();
  await expect(page.getByRole('region', { name: '전투 준비' }).getByText('타워를 끌어 놓거나 고른 뒤 빈 돌 받침에서 엔터로 놓아요.')).toHaveCount(0);
  expect(await placeNote.evaluate(el => el.closest('aside, section') === null)).toBe(true);
  // R6 우측 상황 카드에 웨이브 예고(제목 'N웨이브 예고' + 총 N마리 + 종족 마릿수)가 보인다.
  // R6 예고 카드는 '다음 적 N' 대신 제목 옆 '총 N마리' 배지를 쓴다('다음 적 N'은 R5 예고 카드 문구). 총계는 종족 마릿수의 합이다.
  const forecast = page.getByRole('region', { name: '웨이브 미리보기' });
  await expect(forecast.getByRole('heading', { name: /^1웨이브 예고/ })).toBeVisible();
  const totalBadge = forecast.getByText(/^총 \d+마리$/);
  await expect(totalBadge).toBeVisible();
  await expect(forecast.getByRole('listitem')).toHaveCount(2);
  const speciesCounts = (await forecast.getByRole('listitem').allTextContents()).map(t => Number(/×(\d+)/.exec(t)?.[1] ?? NaN));
  expect(speciesCounts.every(n => n > 0)).toBe(true);
  expect(await totalBadge.textContent()).toBe(`총 ${speciesCounts.reduce((a, n) => a + n, 0)}마리`);

  // 끌어 놓기: 칸 가운데에서 조금 벗어나 놓아도 가장 가까운 빈 자리에 바로 설치된다(확인 단계 없음).
  const slot = garden.slots.find(s => s.x === 8 && s.y === 2)!;
  await dragTower(page, /레일 포탑/, slot.x, slot.y, { dx: 14, dy: -8 });
  await towerCount(page, 1);
  // 놓은 뒤에는 쪽지가 사라진다(그 조작을 한 번 해 봤다).
  await expect(placeNote).toHaveCount(0);
  await shot(page, 'desktop-dragged');
  // 타워를 먼저 고르고 빈 자리를 누르면 바로 설치된다. 골드가 남으면 같은 타워가 계속 골라져 있다.
  await page.getByRole('listbox', { name: '타워 칸' }).getByRole('option', { name: /레일 포탑/ }).click();
  await expect(page.getByRole('option', { name: /레일 포탑/ })).toHaveAttribute('aria-selected', 'true');
  const second = garden.slots.find(s => s.x === 5 && s.y === 4)!;
  await tapCell(page, second.x, second.y);
  await towerCount(page, 2);
  // 설치된 타워를 누르면 레일에 도구 묶음(강화·판매)과 능력치 막대가 보인다.
  await tapCell(page, slot.x, slot.y);
  await expect(page.getByRole('group', { name: '레일 포탑 레벨 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^강화 \d+ 골드$/ })).toBeVisible();
  await expect(page.getByText('Lv1 / 20', { exact: true })).toBeVisible();
  await shot(page, 'desktop-built');

  await page.getByRole('button', { name: '전투 시작' }).click();
  await expect(battleTag(page)).toBeVisible();
  await page.waitForTimeout(6000);
  await shot(page, 'desktop-battle');

  await page.getByRole('button', { name: '일시정지' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  // 정지 중에는 문제·보기가 DOM에서 빠진다(PRD §3.6).
  await expect(page.getByRole('region', { name: '어휘 문제' })).toHaveCount(0);
  await shot(page, 'desktop-paused');
  // 소리(PRD §11.5): 정지 화면에서 끄고 켤 수 있고, 기기 설정에 남는다. 합성 소리는 오류 없이 켜져 있어야 한다.
  const soundToggle = page.getByRole('switch', { name: '소리' });
  await expect(soundToggle).toBeChecked();
  await soundToggle.uncheck();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary-td.settings') ?? '{}').soundOn)).toBe(false);
  await soundToggle.check();
  expect(errors).toEqual([]);
  await page.getByRole('button', { name: '계속하기' }).click();
  await expect(page.getByRole('region', { name: '어휘 문제' })).toBeVisible();
});

test('이어하기 없음: 정지 메뉴에 저장이 없고, 1웨이브 전에 새로고침하면 그 판은 기록 없이 사라져 홈으로 온다(PRD §14.1)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  await finishPrep(page);
  await page.getByRole('button', { name: '일시정지' }).first().click();
  const pause = page.getByRole('dialog');
  // 정지 메뉴: 계속하기·글자 크기·소리·이번 판 끝내기만 있고, 끝내기 확인으로 바뀌어도 창 높이가 흔들리지 않는다.
  await expect(pause.getByRole('button', { name: '계속하기' })).toBeVisible();
  const quitBtn = pause.getByRole('button', { name: '이번 판 끝내기' });
  await expect(quitBtn).toBeVisible();
  await expect(pause.getByText(/저장|이어/)).toHaveCount(0);
  const pauseBox0 = (await pause.boundingBox())!;
  await quitBtn.click();
  const pauseBox1 = (await pause.boundingBox())!;
  expect(Math.abs(pauseBox1.height - pauseBox0.height), '일시정지 끝내기 확인 높이 고정').toBeLessThanOrEqual(0.5);
  await pause.getByRole('button', { name: '취소' }).click();
  await expect(quitBtn).toBeFocused();
  await page.reload();
  await expect(page.getByRole('button', { name: '새로 시작', exact: true })).toBeVisible();
  await expect(page.getByText(/이어하기|저장된 판/)).toHaveCount(0);
  // 진행 중 판을 담던 옛 저장소(run)는 없고, 1웨이브도 못 지킨 판은 나가도 기록되지 않는다(1웨이브 이상은 끝내기로 기록: api-connected).
  const stored = await page.evaluate(() => new Promise<{ stores: string[]; records: number }>((resolve, reject) => {
    const req = indexedDB.open('vocabulary-td');
    req.onsuccess = () => {
      const db = req.result;
      const stores = [...db.objectStoreNames];
      const count = db.transaction('records', 'readonly').objectStore('records').count();
      count.onsuccess = () => { db.close(); resolve({ stores, records: count.result }); };
      count.onerror = () => reject(count.error);
    };
    req.onerror = () => reject(req.error);
  }));
  // DB v4는 완료 문항의 전역 이력을 별도로 보존한다. 진행 중 판을 저장하는 공간은 여전히 없다.
  expect(stored).toEqual({ stores: ['questionHistory', 'records', 'syncQueue'], records: 0 });
});

test('390×844 휴대폰: 가로 넘침 없음, 문제 전체가 보이고 확대 선택이 열린다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await newGame(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await shot(page, 'phone-prep');
  await finishPrep(page);
  await shot(page, 'phone-build');
  // 빈 자리를 먼저 누르면 확대되고 그 자리 옆에 작은 고르기 메뉴가 뜬다. 고르면 바로 설치된다.
  await tapCell(page, 8, 2);
  await expect(page.getByRole('button', { name: '전체 지도' })).toBeVisible();
  const menu = page.getByRole('group', { name: '이 자리에 놓을 타워' });
  await expect(menu).toBeVisible();
  await shot(page, 'phone-magnify');
  await menu.getByRole('button', { name: /레일 포탑/ }).click();
  await towerCount(page, 1);
  await expect(page.getByRole('button', { name: '전체 지도' })).toHaveCount(0);
  const after = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(after).toBeLessThanOrEqual(0);
  await shot(page, 'phone-built');
});

test('키보드: 전장 화살표·Enter로 자리를 고르고, 설치 자리 목록으로도 고른다(PRD §12.4)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  await finishPrep(page);
  const field = page.getByRole('application', { name: /전장/ });
  await field.focus();
  // 첫 자리(가로 1, 세로 1)에서 오른쪽으로 한 칸 → 가로 4, 세로 1.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('자리 2 · 가로 4, 세로 1 · 비어 있음', { exact: true }).first()).toBeAttached();
  // 전장에 포커스가 있을 때 숫자 키는 문제 답이 아니다. Enter로 자리를 고른다.
  await page.keyboard.press('Enter');
  const menu = page.getByRole('group', { name: '이 자리에 놓을 타워' });
  await expect(menu).toBeVisible();
  // 메뉴의 첫 타워로 포커스가 가고, Esc는 메뉴를 닫고 전장으로 돌아간다.
  await expect(menu.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(field).toBeFocused();
  // 설치 자리 목록은 평소 숨어 있고(R4 PRD §3 #10) 키보드 포커스가 닿으면 나타난다. 엔터로 펼친다.
  const summary = page.locator('summary', { hasText: '설치 자리 목록' });
  const clip = () => summary.evaluate(el => getComputedStyle(el.closest('details')!).clipPath);
  expect(await clip()).toBe('inset(50%)');
  await summary.focus();
  expect(await clip()).toBe('none');
  await expect(summary).toBeInViewport();
  // 포커스로 나타났을 때도 상황 카드([data-context])와 겹치지 않고, 펼치면 상황 카드가 숨어 레일 안에서만 자리잡는다.
  const details = page.locator('aside[aria-label="타워 관리"] details');
  const contextCard = page.locator('aside[aria-label="타워 관리"] [data-context]');
  const [dBox0, cBox0] = [(await details.boundingBox())!, (await contextCard.boundingBox())!];
  const separated = dBox0.y + dBox0.height <= cBox0.y + 0.5 || cBox0.y + cBox0.height <= dBox0.y + 0.5;
  expect(separated, '설치 자리 목록 요약이 상황 카드와 겹치지 않음').toBe(true);
  await page.keyboard.press('Enter');
  await expect(contextCard).toBeHidden();
  const [dBox1, railBox] = [(await details.boundingBox())!, (await page.locator('aside[aria-label="타워 관리"]').boundingBox())!];
  expect(dBox1.y + dBox1.height, '펼친 목록이 레일 안에 수납됨').toBeLessThanOrEqual(railBox.y + railBox.height + 0.5);
  await page.getByRole('button', { name: '자리 9 · 가로 9, 세로 3 · 비어 있음' }).click();
  await expect(menu).toBeInViewport();
  // 목록은 접히고 포커스는 메뉴의 첫 타워로 간다. 엔터로 바로 설치한다.
  await expect(menu.getByRole('button', { name: /레일 포탑/ })).toBeFocused();
  await shot(page, 'desktop-slot-list');
  await page.keyboard.press('Enter');
  await towerCount(page, 1);
});

test('WebGL 문맥 손실: 멈추고, 화면이 돌아온 뒤 계속하면 같은 문제로 이어진다(PRD §12.7)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  // 문제 줄은 국면 태그·준비 점과 지문을 한 줄에 둔다. 줄바꿈이 끼는 innerText 대신 글자 그대로(textContent)를 비교한다.
  const stem = (await page.getByRole('region', { name: '어휘 문제' }).locator('p').first().textContent())!;
  // 잃은 문맥에서는 확장을 다시 얻을 수 없으므로 처음 얻은 것을 window에 둔다.
  const lose = (restore: boolean) => page.evaluate(r => {
    const w = window as unknown as { loseExt?: WEBGL_lose_context };
    if (!w.loseExt) {
      const canvas = document.querySelector('canvas')!;
      const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext;
      w.loseExt = gl.getExtension('WEBGL_lose_context')!;
    }
    if (r) w.loseExt.restoreContext(); else w.loseExt.loseContext();
  }, restore);
  await lose(false);
  await expect(page.getByRole('dialog')).toContainText('화면을 다시 그리는 중이에요');
  await expect(page.getByRole('button', { name: '계속하기' })).toHaveAttribute('aria-disabled', 'true');
  // 막힌 ‘계속’은 눌러도 풀리지 않는다(aria-disabled라 Playwright 기본 클릭은 기다리므로 강제로 누른다).
  await page.getByRole('button', { name: '계속하기' }).click({ force: true });
  await expect(page.getByRole('dialog')).toBeVisible();
  await lose(true);
  await expect(page.getByRole('dialog')).toContainText('화면이 잠시 꺼졌다가 돌아왔어요');
  await page.getByRole('button', { name: '계속하기' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '어휘 문제' }).locator('p').first()).toHaveText(stem);
  await shot(page, 'desktop-context-restored');
});

test('사용 설명서 완독 후 새 게임 시작: 목차에서 1장을 열어 다섯 장을 넘겨 읽고, 닫으면 바로 본 게임으로 진입한다(R5 G1)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.evaluate(() => { indexedDB.deleteDatabase('vocabulary-td'); localStorage.clear(); });
  await page.reload();

  // 바닥글에도 '사용 설명서' 글자 단추가 있어 상단 단추를 id로 고른다.
  await page.locator('#guideBtn').click();
  const guide = page.getByRole('dialog', { name: '사용 설명서' });
  await expect(guide).toBeVisible();
  await expect(guide.getByRole('button', { name: '연습 판 해 보기' })).toHaveCount(0);
  await expect(guide.getByRole('button', { name: '처음으로' })).toHaveCount(0);

  // 상단 직행 5장 탭으로 1장부터 5장까지 모두 둘러본다.
  const tabs = guide.getByRole('tablist', { name: '설명서 장 선택' }).getByRole('tab');
  await expect(tabs).toHaveCount(5);
  for (let n = 1; n <= 5; n++) {
    await tabs.nth(n - 1).click();
    await expect(guide.getByRole('heading', { level: 3, name: new RegExp(`^제${n}장 · `) })).toBeVisible();
  }
  await guide.getByRole('button', { name: '닫기' }).click();
  await expect(guide).toHaveCount(0);

  await page.evaluate(() => localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true })));
  await page.reload();
  await page.getByRole('textbox', { name: '닉네임' }).fill('작전교범수호자');
  await page.getByRole('button', { name: '새로 시작', exact: true }).click();
  await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible();
});

test('첫 연습 판: 풀인터랙티브 8단계 튜토리얼(스포트라이트·문제·타워·강화·전투) 완료 후 랜딩 인계 및 기록 미저장', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.evaluate(() => { indexedDB.deleteDatabase('vocabulary-td'); localStorage.clear(); });
  await page.reload();
  await page.getByRole('button', { name: '튜토리얼 추천' }).click();
  const coach = page.getByRole('region', { name: '튜토리얼 안내' });
  await expect(coach).toHaveAttribute('data-tutorial-step', 'welcome-field');
  await coach.getByRole('button', { name: '튜토리얼 시작' }).click();
  await expect(coach).toHaveAttribute('data-tutorial-step', 'quiz-try');
  await expect(page.getByRole('img', { name: '준비 1/1' })).toBeVisible();
  await shot(page, 'practice-question');
  await finishPrep(page);
  await expect(coach).toHaveAttribute('data-tutorial-step', 'hud-metrics', { timeout: 8000 });
  await coach.getByRole('button', { name: '다음으로' }).click();
  await expect(coach).toHaveAttribute('data-tutorial-step', 'armory-showcase');
  await coach.getByRole('button', { name: '타워 세워 보기' }).click();
  await expect(coach).toHaveAttribute('data-tutorial-step', 'build-select');
  await page.locator('[data-tutorial-target="armory-rail"]').click();
  await expect(coach).toHaveAttribute('data-tutorial-step', 'build-place');
  await tapCell(page, 8, 2);
  await towerCount(page, 1);
  await expect(coach).toHaveAttribute('data-tutorial-step', 'upgrade-select');
  await tapCell(page, 8, 2);
  await expect(coach).toHaveAttribute('data-tutorial-step', 'upgrade-action');
  await page.locator('[data-tower-tools] button[aria-label^="강화"]').click();
  await expect(coach).toHaveAttribute('data-tutorial-step', 'battle-start');
  await shot(page, 'practice-start');
  await page.getByRole('button', { name: '전투 시작' }).click();
  const complete = page.getByRole('dialog', { name: '튜토리얼을 모두 마쳤어요' });
  await expect(complete).toBeVisible({ timeout: 90_000 });
  await shot(page, 'practice-done');
  await complete.getByRole('button', { name: /실제 플레이 하러 가기/ }).click();
  // 닉네임이 없으면 홈의 닉네임 칸으로 안내하고 학년·난이도 선택 영역을 강조한다.
  await expect(page.getByRole('textbox', { name: '닉네임' })).toBeFocused();
  await expect(page.locator('[data-tutorial-handoff-banner]')).toBeVisible();
  // 다시 홈에 오면 추천 배지 대신 ‘튜토리얼’이 보인다. 연습은 기록에 남지 않는다.
  await expect(page.getByRole('button', { name: '튜토리얼', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '튜토리얼 추천' })).toHaveCount(0);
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
  // 연습은 언제든 건너뛸 수 있다.
  await page.getByRole('button', { name: '튜토리얼', exact: true }).click();
  await page.getByRole('button', { name: '연습 건너뛰기' }).click();
  await expect(page.getByRole('button', { name: '새로 시작', exact: true })).toBeVisible();
});

test('키보드: 설치·판매로 단추가 사라져도 포커스가 body로 떨어지지 않고, Enter가 전투를 몰래 시작하지 않는다(PRD §12.4)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  await finishPrep(page);
  await tapCell(page, 8, 2);
  await page.getByRole('group', { name: '이 자리에 놓을 타워' }).getByRole('button', { name: /레일 포탑/ }).click();
  await towerCount(page, 1);
  // 설치 메뉴가 사라지면 포커스를 전장으로 옮긴다(화살표로 다음 자리를 고를 수 있게).
  const field = page.getByRole('application', { name: /전장/ });
  await expect(field).toBeFocused();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await expect(page.getByRole('button', { name: '전투 시작' })).toBeVisible();
  await expect(battleTag(page)).toHaveCount(0);
  await page.keyboard.press('Escape');

  // 되돌리기 창(3초)이 지나면 도구 묶음의 판매가 보인다. 판매 확인 뒤 도구 묶음이 사라지면 다시 전장으로 옮긴다.
  await expect(page.getByRole('button', { name: /^설치 되돌리기/ })).toHaveCount(0, { timeout: 6000 });
  await tapCell(page, 8, 2);
  const tools = page.getByRole('group', { name: '레일 포탑 레벨 1' });
  await tools.getByRole('button', { name: /^판매 \+\d+ 골드$/ }).click();
  await tools.getByRole('button', { name: /^판매 확인 \+\d+ 골드$/ }).click();
  await towerCount(page, 0);
  await expect(field).toBeFocused();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await expect(battleTag(page)).toHaveCount(0);
});

test('설치 되돌리기: 설치 직후 그 타워 위 칩을 누르면 전액 환불되고, 3초가 지나면 칩이 사라진다(ui-rules-v2 §4)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  await finishPrep(page);
  const goldOf = async () => Number((await page.getByLabel(/^골드 \d+$/).first().getAttribute('aria-label'))!.replace(/\D/g, ''));
  const gold0 = await goldOf();
  await tapCell(page, 8, 2);
  await page.getByRole('group', { name: '이 자리에 놓을 타워' }).getByRole('button', { name: /레일 포탑/ }).click();
  await towerCount(page, 1);
  const undo = page.getByRole('button', { name: /^설치 되돌리기 \+\d+ 골드$/ });
  await expect(undo).toBeVisible();
  await shot(page, 'desktop-undo');
  await undo.click();
  await towerCount(page, 0);
  await expect.poll(goldOf).toBe(gold0);
  // 다시 놓고 기다리면 칩이 사라지고 타워는 남는다.
  await tapCell(page, 8, 2);
  await page.getByRole('group', { name: '이 자리에 놓을 타워' }).getByRole('button', { name: /레일 포탑/ }).click();
  await expect(undo).toBeVisible();
  await expect(undo).toHaveCount(0, { timeout: 6000 });
  await towerCount(page, 1);
});

test('1366×650 크롬북: R 모드와 칸 크기', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await newGame(page);
  await expect(page.getByRole('complementary', { name: '타워 관리' })).toBeVisible();
  const box = (await page.locator('canvas').boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(512);
  expect(box.height).toBeGreaterThanOrEqual(320);
  expect(box.y + box.height).toBeLessThanOrEqual(650);
  const docOverflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));
  expect(docOverflow.x).toBeLessThanOrEqual(0);
  expect(docOverflow.y).toBeLessThanOrEqual(0);
  await shot(page, 'chromebook-prep');
  // R6 레일: 타워 칸(시작 3종 + 잠긴 칸 1; ③ 스플릿은 이름·가격 2열 타일, 그 밖은 1열)과 고른 타워 상세(역할·Lv1/20·능력치 3막대·무기 단계 I~IV)가 표시된다.
  await finishPrep(page);
  const rail = page.getByRole('complementary', { name: '타워 관리' });
  await rail.getByRole('listbox', { name: '타워 칸' }).getByRole('option', { name: /냉각 중계탑/ }).click();
  const detail = rail.getByRole('region', { name: '냉각 중계탑 능력치' });
  await expect(detail).toBeVisible();
  await expect(detail.getByText('주변 적의 이동 속도 감소', { exact: true })).toBeVisible();
  await expect(detail.getByText('Lv1 / 20', { exact: true })).toBeVisible();
  await expect(detail.getByRole('region', { name: '무기 단계 I ~ IV' }).getByRole('listitem')).toHaveCount(4);
  await expect(detail.locator('dl > div')).toHaveCount(3);
  const fit = await rail.evaluate(aside => {
    const isSplit = document.querySelector('main')?.getAttribute('data-arrangement') === '3';
    const sockets = [...aside.querySelectorAll('[role="listbox"] > *')].map(el => el.getBoundingClientRect());
    const buttons = [...aside.querySelectorAll<HTMLButtonElement>('[role="listbox"] > button')].map(el => el.getBoundingClientRect());
    return {
      isSplit,
      cells: sockets.length,
      cols: new Set(sockets.map(r => Math.round(r.left))).size,
      rows: new Set(sockets.map(r => Math.round(r.top))).size,
      minBtnH: Math.min(...buttons.map(r => r.height)),
      sameW: (isSplit ? buttons : sockets).every(r => Math.abs(r.width - (isSplit ? buttons : sockets)[0]!.width) <= 0.5),
      railHOverflow: aside.scrollWidth - aside.clientWidth,
    };
  });
  await shot(page, 'chromebook-detail');
  expect(fit.cells).toBe(4);
  if (fit.isSplit) {
    expect(fit.cols).toBe(2);
    expect(fit.rows).toBe(2);
  } else expect(fit.cols).toBe(1);
  expect(fit.minBtnH).toBeGreaterThanOrEqual(44);
  expect(fit.sameW).toBe(true);
  expect(fit.railHOverflow).toBeLessThanOrEqual(0);
});

test('접근성: 홈·준비 화면 axe 위반 없음(캔버스 제외)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const home = await new AxeBuilder({ page }).analyze();
  expect(home.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  await newGame(page);
  const game = await new AxeBuilder({ page }).exclude('canvas').analyze();
  expect(game.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test('학년 단추는 공동검수를 통과한 공개 은행만 시작할 수 있고, 가장 높은 공개 학년의 아주 어려움으로 진입한다(PRD §9.3·§12.2)', async ({ page }) => {
  // 공개 은행(grade<N>.json, status=published)만 게임에 싣는다. 후보 은행은 수량과 상관없이 "문제 준비 중"이다.
  const published = new Map<number, number>();
  for (const g of [3, 4, 5, 6]) {
    const file = path.resolve(import.meta.dirname, `../../src/content/questions/grade${g}.json`);
    if (!existsSync(file)) continue;
    const bank = JSON.parse(readFileSync(file, 'utf8')) as { status: string; questions: unknown[] };
    if (bank.status === 'published') published.set(g, bank.questions.length);
  }
  expect(published.size).toBeGreaterThan(0);

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/');
  await page.evaluate(() => {
    indexedDB.deleteDatabase('vocabulary-td');
    localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true }));
  });
  await page.reload();
  await page.getByRole('textbox', { name: '닉네임' }).fill('어휘수호대');

  const gradeSelect = page.getByRole('combobox', { name: '학년', exact: true });
  await gradeSelect.click();
  const gradeList = page.locator('[role="listbox"][aria-label="학년"]');
  for (const g of [3, 4, 5, 6]) {
    const opt = gradeList.locator(`[role="option"][data-value="${g}"]`);
    if (!published.has(g)) {
      await expect(opt).toHaveAttribute('aria-disabled', 'true');
    } else {
      await expect(opt).not.toHaveAttribute('aria-disabled', 'true');
    }
  }

  const top = Math.max(...published.keys());
  await gradeList.locator(`[role="option"][data-value="${top}"]`).click();
  await page.getByRole('combobox', { name: '난이도', exact: true }).click();
  await page.locator('[role="listbox"][aria-label="난이도"] [role="option"][data-value="Crazy"]').click();

  const newGameA11y = await new AxeBuilder({ page }).analyze();
  expect(newGameA11y.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);

  await page.getByRole('button', { name: '새로 시작', exact: true }).click();
  await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible();
  await expect(page.getByRole('region', { name: '어휘 문제' })).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await shot(page, `grade${top}-crazy-prep`);
});

type QaStates = typeof QaStatesModule;
let qaStates: Promise<QaStates> | null = null;
/** 화면 점검 장비의 장면 상태 만들기(tools/qa/states.ts)를 vite로 읽는다. 제품 엔진으로 상태를 만든다. */
const loadQaStates = () => (qaStates ??= runnerImport<QaStates>(path.join(process.cwd(), 'tools/qa/states.ts'), { configFile: false, logLevel: 'error' }).then(r => r.module));

/**
 * 새 타워 고르기가 열린 상태 fixture: 앱은 아직 시범 3종이라 실제 판에서 새 타워 고르기가 열리지 않으므로, 장면 상태
 * 'recruit-fixture'(리뉴얼 전 10종 사용 가능, 시작 4종 장착, 후보 3종)를 개발 전용 QA 장면 로더(`/?qaRun=1`)로 열고 계속한다.
 */
async function openRecruitFixture(page: Page, offers: TowerId[]) {
  const states = await loadQaStates();
  const { state } = states.buildScene('recruit-fixture', { offers });
  await page.goto('/');
  await page.evaluate(({ key, json }) => { indexedDB.deleteDatabase('vocabulary-td'); sessionStorage.setItem(key, json); }, { key: states.QA_RUN_KEY, json: JSON.stringify(state) });
  await page.goto(`/?${states.QA_RUN_PARAM}=1`);
  await page.getByRole('dialog').getByRole('button', { name: '계속하기' }).click();
}

for (const [w, h, name] of [[1440, 900, 'desktop'], [390, 844, 'phone']] as const) {
  test(`${w}×${h} 새 타워: 카드 3장 전체가 고르기 버튼 하나, 막이 문제 카드까지 덮고, 고르면 타워 칸에 들어온다(R4 PRD §9.2)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await openRecruitFixture(page, ['crossbow', 'flame', 'banner']);
    const recruit = page.getByRole('dialog', { name: '새 타워' });
    await expect(recruit).toBeVisible();
    // 라디오 + 공통 확정 단추 대신 카드 전체를 한 번 눌러 바로 고른다.
    await expect(recruit.getByRole('radio')).toHaveCount(0);
    const picks = recruit.getByRole('button', { name: /고르기$/ });
    await expect(picks).toHaveCount(3);
    // 카드는 원화·이름·한 줄 역할·상성 아이콘만 둔다: 능력치 막대(dl)와 하늘·땅 표시 줄이 없다.
    await expect(recruit.locator('dl')).toHaveCount(0);
    await expect(recruit.getByText('하늘 적 공격')).toHaveCount(0);
    // 꼭 고르는 창: 닫기가 없고 Esc로 닫히지 않는다. 포커스는 창 안에서 시작한다.
    await expect(recruit.getByRole('button', { name: '닫기' })).toHaveCount(0);
    await expect(picks.first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(recruit).toBeVisible();
    // 막이 전장과 문제 카드까지 덮는다: 문제 카드가 있는 본문은 inert라 보기를 누를 수 없다.
    const options = page.getByRole('region', { name: '어휘 문제' }).getByRole('group', { name: '보기' }).getByRole('button');
    await expect(options.first()).toBeAttached();
    expect(await page.evaluate(() => document.querySelector('main')!.inert)).toBe(true);
    const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflowX).toBeLessThanOrEqual(0);
    // 카드 3장이 창 안에서 다 보인다(휴대폰은 카드가 세로로 쌓인다).
    for (let i = 0; i < 3; i++) await expect(picks.nth(i)).toBeInViewport();
    await shot(page, `recruit-${name}`);
    await recruit.getByRole('button', { name: '석궁탑 고르기' }).click();
    await expect(recruit).toHaveCount(0);
    const armory = page.getByRole('listbox', { name: '타워 칸' });
    await expect(armory.getByRole('option')).toHaveCount(5);
    await expect(armory.getByRole('option', { name: /석궁탑/ })).toBeVisible();
    // 창이 닫히면 문제 카드로 돌아와 바로 답할 수 있다.
    expect(await page.evaluate(() => document.querySelector('main')!.inert)).toBe(false);
    await expect(options.first()).toBeEnabled();
  });
}

/** 장면 상태(tools/qa/states.ts)를 열어 계속한다. mutate로 상태를 조금 고쳐 화면 표시만 확인할 수 있다(판정은 제품 엔진). */
async function openQaScene(page: Page, builder: string, mutate?: (state: QaState) => void) {
  const states = await loadQaStates();
  const { state } = states.buildScene(builder);
  mutate?.(state);
  await page.goto('/');
  await page.evaluate(({ key, json }) => { indexedDB.deleteDatabase('vocabulary-td'); sessionStorage.setItem(key, json); }, { key: states.QA_RUN_KEY, json: JSON.stringify(state) });
  await page.goto(`/?${states.QA_RUN_PARAM}=1`);
  await page.getByRole('dialog').getByRole('button', { name: '계속하기' }).click();
}
type QaState = ReturnType<QaStates['buildScene']>['state'];

/** 기기가 느려 멈춤 층이 뜨면(PERFORMANCE, layout.spec nextQuestion과 같은 처리) 계속한다. 멈춘 동안 문제는 DOM에서 빠진다. */
async function resumeIfPaused(page: Page) {
  const resume = page.getByRole('dialog', { name: '일시정지' }).getByRole('button', { name: '계속하기' });
  if (await resume.isVisible()) await resume.click();
}

/** 지금 문제의 정답(또는 오답) 키를 누르고 채점을 기다린다. */
async function answerNow(page: Page, outcome: 'correct' | 'wrong') {
  const panel = page.getByRole('region', { name: '어휘 문제' });
  const options = panel.getByRole('group', { name: '보기' }).getByRole('button');
  await expect.poll(async () => { await resumeIfPaused(page); return options.first().isEnabled().catch(() => false); }, { timeout: 8000 }).toBe(true);
  const shown = await panel.locator('[data-option-text]').allInnerTexts();
  const correct = answerBySet.get([...shown].sort().join('|'));
  expect(correct, `은행에서 보기 묶음을 찾지 못함: ${shown.join(' / ')}`).toBeTruthy();
  await options.nth(shown.findIndex(t => (outcome === 'correct' ? t === correct : t !== correct))).click();
  await expect.poll(async () => { await resumeIfPaused(page); return options.first().isDisabled().catch(() => false); }, { timeout: 5000 }).toBe(true);
}

test('R5 문제판: 정답 보상 미리보기 +N 골드가 연속 정답에 커지고, 오답 뒤 이유 한 줄·해설 잠금 문구, 정답 키는 떠오르고 오답 키는 눌린다(B2·B3·B10·B14)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  const panel = page.getByRole('region', { name: '어휘 문제' });
  const side = panel.locator('[data-feedback]');
  const stake = async () => Number((await side.getByText(/^\+\d+ 골드$/).innerText()).replace(/\D/g, ''));

  // B2: 첫 문제의 미리보기 → 정답 → 받은 골드가 미리보기와 같고, 다음 문제 미리보기는 연속 정답 보너스만큼 커진다.
  const first = await stake();
  expect(first).toBeGreaterThan(0);
  await expect(side.getByRole('button', { name: '모르겠어요' })).toBeVisible();
  await answerNow(page, 'correct');
  await expect(side.getByText('정답!')).toBeVisible();
  await expect(side.locator('[data-earned]')).toContainText(`+${first} 골드`);
  await shot(page, 'r5-correct-cb');
  await expect.poll(async () => { await resumeIfPaused(page); return panel.getByRole('group', { name: '보기' }).getByRole('button').first().isEnabled().catch(() => false); }, { timeout: 8000 }).toBe(true);
  const second = await stake();
  expect(second, '연속 정답 2번째 미리보기').toBeGreaterThan(first);
  await answerNow(page, 'correct');
  await expect.poll(async () => { await resumeIfPaused(page); return panel.getByRole('group', { name: '보기' }).getByRole('button').first().isEnabled().catch(() => false); }, { timeout: 8000 }).toBe(true);
  expect(await stake(), '연속 정답 3번째 미리보기').toBeGreaterThan(second);

  // B3: 오답 → 해설 칸 맨 위에 "왜 그 보기가 아닌지" 한 줄, 잠금 동안 "해설을 읽어 주세요 · N초".
  await answerNow(page, 'wrong');
  const why = panel.locator('[data-why]');
  await expect(why).toBeVisible();
  const [whyBox, explainBox] = [(await why.boundingBox())!, (await panel.locator('[data-explain]').boundingBox())!];
  expect(whyBox.y).toBeLessThan(explainBox.y);
  await expect(panel.getByRole('button', { name: /^해설을 읽어 주세요 · \d+초$/ })).toBeDisabled();
  await shot(page, 'r5-wrong-explain-cb');
  // 미리보기는 채점 뒤 사라진다(오답 −점수 칩은 없다).
  await expect(side.getByText(/^\+\d+ 골드$/)).toHaveCount(0);

  // R04 고대비 키: 정답 키는 틸(--quiz-teal), 오답 키는 위험(--quiz-danger) 면·테·글자·아이콘으로 구분되고 위치 이동(transform)은 없다.
  // 2026-12-10 키트 키캡 개편 뒤 면은 버튼 자체 배경(--face), 테는 테두리(--button-edge)다(옛 ::after 면·::before 테는 없다).
  // 값은 낮 테마 전투 화면의 퀴즈 종이 토큰(:root[data-theme='light'] body[data-screen='battle']:
  // --quiz-teal #126B5D·--quiz-teal-bg #E4F2EE·--quiz-danger #A82E24·--quiz-danger-bg #FBEAE7). 밤 테마는 면만 #E1EFEA로 다르다.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const keys = await panel.evaluate(p => {
    const read = (sel: string) => {
      const el = p.querySelector(sel)!;
      const cs = getComputedStyle(el);
      return {
        color: cs.color,
        bg: cs.backgroundColor,
        edge: cs.borderTopColor,
        sr: el.querySelector('.sr-only')?.textContent ?? '',
        hasSvg: Boolean(el.querySelector('svg')),
      };
    };
    return {
      correct: read('[data-state="correct"]'),
      wrong: read('[data-state="wrong"]'),
      tf: [...p.querySelectorAll('[data-option-id]')].map(el => getComputedStyle(el).transform),
    };
  });
  expect(keys.correct).toEqual({
    color: 'rgb(18, 107, 93)',
    bg: 'rgb(228, 242, 238)',
    edge: 'rgb(18, 107, 93)',
    sr: '정답',
    hasSvg: true,
  });
  expect(keys.wrong).toEqual({
    color: 'rgb(168, 46, 36)',
    bg: 'rgb(251, 234, 231)',
    edge: 'rgb(168, 46, 36)',
    sr: '고른 답',
    hasSvg: true,
  });
  expect(keys.tf.every(t => t === 'none')).toBe(true);
  await expect(panel.getByRole('button', { name: '다음 문제' })).toBeEnabled({ timeout: 8000 });
});

test('R5 복습 배지: 오답 노트 복습 문항에만 책 아이콘 + "복습"(B4)', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  // 복습 문항: 엔진의 복습 출제 표시(Encounter.review)를 켠 첫 준비 문제. 판정·보상은 일반 문항과 같다.
  await openQaScene(page, 'recruit-fixture', s => { s.draft = null; s.quiz.current!.review = true; });
  const panel = page.getByRole('region', { name: '어휘 문제' });
  await expect(panel.getByText('복습', { exact: true })).toBeVisible();
  await shot(page, 'r5-review-badge');
  // 일반 문항에는 없다.
  await openQaScene(page, 'recruit-fixture', s => { s.draft = null; });
  await expect(panel.getByRole('group', { name: '보기' })).toBeVisible();
  await expect(panel.getByText('복습', { exact: true })).toHaveCount(0);
});

test('R5 준비 바: R04 무광 원칙상 대기 중 무한 애니메이션은 0이고, 설정 움직임 줄이기에서만 전환·애니메이션 0s(기기 설정 무시)(B5)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openQaScene(page, 'evolve-w7');
  const bar = page.getByRole('region', { name: '전투 준비' });
  const startBtn = bar.getByRole('button', { name: '전투 시작' });
  await expect(startBtn).toBeVisible();
  await expect(bar.getByRole('img', { name: /^다음 적 \d+마리/ })).toBeVisible();
  const looping = () => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity).length);
  await expect.poll(looping).toBe(0);
  await page.evaluate(() => { document.documentElement.dataset.motion = 'minimal'; });
  expect(await startBtn.evaluate(el => ({
    td: getComputedStyle(el).transitionDuration,
    ad: getComputedStyle(el).animationDuration,
  }))).toEqual({ td: '0s', ad: '0s' });
  // 2026-12-14 사용자 결정: 기기(OS) 움직임 줄이기(Windows '애니메이션 효과 끄기')는 따르지 않는다.
  await page.evaluate(() => { document.documentElement.dataset.motion = 'full'; });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await startBtn.evaluate(el => getComputedStyle(el).transitionDuration)).not.toMatch(/^0s(, 0s)*$/);
  await expect.poll(looping).toBe(0);
});

for (const [w, h] of [[1440, 900], [390, 844]] as const) {
  test(`${w}×${h} 키보드: 새 타워 창은 방향키·Home·End로 카드 사이를 옮기고, 옮기기만 해서는 고르지 않으며 Enter로 고른다(R5 B13)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await openRecruitFixture(page, ['crossbow', 'flame', 'banner']);
    const recruit = page.getByRole('dialog', { name: '새 타워' });
    const picks = recruit.getByRole('button', { name: /고르기$/ });
    await expect(picks).toHaveCount(3);
    await expect(picks.first()).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(picks.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(picks.nth(2)).toBeFocused();
    // 끝에서 처음으로 돈다.
    await page.keyboard.press('ArrowRight');
    await expect(picks.first()).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(picks.nth(2)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(picks.first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(picks.nth(2)).toBeFocused();
    // ↓↑도 같은 방향(휴대폰 세로 쌓임). 옮기기만 해서는 창이 닫히지 않는다.
    await page.keyboard.press('ArrowUp');
    await expect(picks.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(picks.nth(2)).toBeFocused();
    await expect(recruit).toBeVisible();
    // Tab 가둠은 그대로: 마지막 카드에서 Tab → 첫 카드.
    await page.keyboard.press('Tab');
    await expect(picks.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(recruit.getByRole('button', { name: '화염탑 고르기' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(recruit).toHaveCount(0);
    await expect(page.getByRole('listbox', { name: '타워 칸' }).getByRole('option', { name: /화염탑/ })).toBeVisible();
  });
}

for (const [w, h] of [[390, 844], [560, 900]] as const) {
  test(`${w}×${h} 휴대폰 문제판: 짧은 문제에서 답해도 보기 자리·문제판 높이가 그대로, 보상 칩은 답한 순간 값 → 받은 골드(R5 B2·B10)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    // 짧은 문제(3학년 공개 은행에서 가장 짧은 축)를 첫 준비 문제로 건다. 판정·보상은 제품 엔진 그대로다.
    await openQaScene(page, 'recruit-fixture', s => {
      s.draft = null;
      Object.assign(s.quiz.current!, { questionId: 'g3-argon-0033', revision: 1, optionOrder: ['a', 'b', 'c', 'd'] });
    });
    const panel = page.getByRole('region', { name: '어휘 문제' });
    const measure = () => panel.evaluate(p => {
      const r = (el: Element) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return {
        options: [...p.querySelectorAll('[data-option-id]')].map(r),
        panel: r(p),
        side: r(p.querySelector('[data-feedback]')!),
        stem: r(p.querySelector('p')!),
        shown: p.querySelector('[data-stake] [data-shown]')?.textContent ?? '',
      };
    });
    await expect(panel.getByRole('group', { name: '보기' }).getByRole('button').first()).toBeEnabled({ timeout: 8000 });
    const before = await measure();
    // 560px에서는 문제가 한 줄이다(오른쪽 칸 '모르겠어요' 44px보다 낮다): 칸이 비면 1행이 줄어드는 경우를 잰다.
    if (w === 560) expect(before.stem.h).toBeLessThan(44);
    expect(before.shown).toMatch(/^\+\d+$/);

    // 오답: 오른쪽 칸은 44px를 지키고, 보기·문제판은 제자리. 칩은 받은 골드 +0.
    await answerNow(page, 'wrong');
    await expect(panel.locator('[data-explain]')).toBeVisible();
    const after = await measure();
    expect(after.side.h).toBeGreaterThanOrEqual(44);
    expect(Math.abs(after.panel.h - before.panel.h)).toBeLessThanOrEqual(0.5);
    after.options.forEach((r, i) => {
      expect(Math.abs(r.y - before.options[i]!.y), `보기 ${i + 1} 세로`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(r.x - before.options[i]!.x), `보기 ${i + 1} 가로`).toBeLessThanOrEqual(0.5);
    });
    expect(after.shown).toBe('+0');
    await shot(page, `r5-phone-wrong-${w}`);

    // 다음 문제를 맞히면 칩은 답하기 전에 보던 값 그대로(= 받은 골드)다. 연속 정답 수가 바뀐 다음 문제 값으로 바뀌지 않는다.
    const next = panel.getByRole('button', { name: '다음 문제' });
    await expect(next).toBeEnabled({ timeout: 8000 });
    await next.click();
    await expect.poll(async () => { await resumeIfPaused(page); return panel.getByRole('group', { name: '보기' }).getByRole('button').first().isEnabled().catch(() => false); }, { timeout: 8000 }).toBe(true);
    const seen = (await measure()).shown;
    await answerNow(page, 'correct');
    await expect(panel.getByText('정답!')).toBeVisible();
    await expect(panel.locator('[data-stake] [data-shown]')).toHaveText(seen);
  });
}

test('WP-B3: 전투 시작 시 되돌리기 칩이 즉시 닫히고, WAVE_WRAPUP에서는 방어 성공·마무리 문제를 안내한다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  await finishPrep(page);

  // 길 옆 8번 받침(garden_u-s08)에 설치해 되돌리기 칩이 열린 상태로 전투 시작
  const s08 = garden.slots.find(s => s.id === 'garden_u-s08')!;
  await page.getByRole('listbox', { name: '타워 칸' }).getByRole('option', { name: /레일 포탑/ }).click();
  await tapCell(page, s08.x, s08.y);
  await towerCount(page, 1);
  await expect(page.getByRole('button', { name: /^설치 되돌리기/ })).toBeVisible();

  await page.getByRole('button', { name: '전투 시작' }).click();
  await expect(battleTag(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /^설치 되돌리기/ })).toHaveCount(0);

  // WAVE_WRAPUP 국면에서 HUD·문제 카드 다음 행동 안내 확인
  await openQaScene(page, 'recruit-fixture', s => {
    s.config.balanceVersion = '2.0.0';
    s.config.availableTowers = ['rail', 'mortar', 'cryo', 'prism', 'hangar', 'bastion'] as unknown as typeof s.config.availableTowers;
    s.owned = ['rail', 'mortar', 'cryo', 'prism'] as unknown as typeof s.owned;
    s.draft = null;
    s.phase = 'WAVE_WRAPUP';
    s.wave = 1;
    s.completedWave = 1;
    s.enemies = [];
    s.battle = null;
    s.quiz.feedback = null;
    Object.assign(s.quiz.current!, { phase: 'battle', wrapup: true, answer: null });
  });
  await expect(page.getByRole('status', { name: '방어 성공 · 마무리 문제를 풀면 다음 웨이브' })).toBeVisible();
  const panel = page.getByRole('region', { name: '어휘 문제' });
  await expect(panel.getByText('방어 성공 · 풀면 다음 웨이브')).toBeVisible();
});
