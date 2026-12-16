import { existsSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './tower-browser';
import defaults from '../../docs/contracts/product.defaults.v0.5.json' with { type: 'json' };
import { projectField, r6Overview } from '../../src/game/r6/mapProjection';
import grade3 from '../../src/content/questions/grade3.json' with { type: 'json' };
import grade3Dev from '../../src/content/questions/grade3.dev.json' with { type: 'json' };

// 후보 은행은 검증 후보가 공개분보다 많을 때만 생긴다(tools/build-bank.mjs). 없으면 공개·개발 은행만 쓴다.
const candidatePath = new URL('../../src/content/questions/grade3.candidate.json', import.meta.url);
const grade3Candidate: typeof grade3Dev = existsSync(candidatePath) ? JSON.parse(readFileSync(candidatePath, 'utf8')) : { ...grade3Dev, questions: [] };

// WP-UI 화면 배치 실측(PRD §12.1·§12.4·§12.5, 시안 1 v3). 계산식을 다시 쓰지 않고 실제 DOM 좌표를 잰다.
// 전용 포트: E2E_PORT=5182 npx playwright test tests/e2e/layout.spec.ts --workers=1

const TOLERANCE = 0.5;
const railGap = defaults.layout.modes.R.railGapPx;
/** 두 칸 문제판 높이 예산(기본 글자). PRD §12.5: 지문·보기가 길면 이 예산을 넘어 늘어날 수 있다. */
const budget = defaults.layout.modes.R.questionBaseHeightPx + defaults.layout.questionFontExtraPx.base;

/** 보기 네 개의 글자 묶음으로 정답 글자를 찾는다(3학년 은행 전체에서 보기 묶음이 겹치지 않음을 확인함). */
const answerBySet = new Map<string, string>();
for (const bank of [grade3, grade3Candidate, grade3Dev]) {
  for (const q of bank.questions) {
    const key = q.options.map(o => o.text).sort().join('|');
    answerBySet.set(key, q.options.find(o => o.id === q.correctOptionId)!.text);
  }
}

interface Rect { x: number; y: number; w: number; h: number }
interface Snapshot {
  options: Rect[];
  panel: Rect;
  stemH: number;
  cols: string;
  overflowY: number;
  overflowX: number;
}

async function startGame(page: Page, width: number, height: number, extraSettings: Record<string, unknown> = {}) {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await page.evaluate((extra) => {
    indexedDB.deleteDatabase('vocabulary-td');
    localStorage.clear();
    localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true, ...extra }));
  }, extraSettings);
  await page.reload();
  await page.getByRole('textbox', { name: '닉네임' }).fill('수직선검사');
  await page.getByRole('button', { name: '새로 시작', exact: true }).click();
  await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const panelOf = (page: Page) => page.getByRole('region', { name: '어휘 문제' });
const optionsOf = (page: Page) => panelOf(page).getByRole('group', { name: '보기' }).getByRole('button');

/** 문서 좌표(스크롤 포함)로 보기·문제판 상자와 문서 넘침을 잰다. */
async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const abs = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + window.scrollX, y: r.y + window.scrollY, w: r.width, h: r.height };
    };
    const panel = document.querySelector('section[aria-label="어휘 문제"]')!;
    const stemEl = panel.querySelector('[data-content] > p');
    const stemH = stemEl ? stemEl.getBoundingClientRect().height : 0;
    const options = [...panel.querySelectorAll('[role="group"][aria-label="보기"] > button')].map(abs);
    const doc = document.documentElement;
    const cols = panel.querySelector('[role="group"][aria-label="보기"]')!.getAttribute('data-cols') ?? '?';
    return { options, panel: abs(panel), stemH, cols, overflowY: doc.scrollHeight - window.innerHeight, overflowX: doc.scrollWidth - window.innerWidth };
  });
}

function maxDelta(before: Snapshot, after: Snapshot) {
  let d = 0;
  before.options.forEach((r, i) => {
    const a = after.options[i]!;
    d = Math.max(d, Math.abs(r.x - a.x), Math.abs(r.y - a.y), Math.abs(r.w - a.w), Math.abs(r.h - a.h));
  });
  return d;
}

type Outcome = 'wrong' | 'correct' | 'skip';

/** 보기가 다시 눌릴 수 있을 때까지(새 문제) 기다린다. */
async function waitForFreshQuestion(page: Page) {
  await expect(optionsOf(page).first()).toBeEnabled({ timeout: 8000 });
  // 측정(2단계 레이아웃 효과)이 끝난 프레임 뒤에 잰다.
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function submit(page: Page, outcome: Outcome) {
  const panel = panelOf(page);
  if (outcome === 'skip') {
    await panel.getByRole('button', { name: '모르겠어요' }).click();
  } else {
    const texts = await optionsOf(page).allInnerTexts();
    const shown = await panel.locator('[data-option-text]').allInnerTexts();
    const correct = answerBySet.get([...shown].sort().join('|'));
    expect(correct, `은행에서 보기 묶음을 찾지 못함: ${shown.join(' / ')}`).toBeTruthy();
    const index = shown.findIndex(t => (outcome === 'correct' ? t === correct : t !== correct));
    expect(index).toBeGreaterThanOrEqual(0);
    expect(texts.length).toBe(4);
    await optionsOf(page).nth(index).click();
  }
  await expect(optionsOf(page).first()).toBeDisabled();
  // 정답은 ‘정답!’, 오답·모르겠어요는 정답 키가 초록이 되고 해설 한 칸이 보인다(R4 PRD §9.1).
  if (outcome === 'correct') await expect(panel.getByText('정답!')).toBeVisible();
  else {
    await expect(panel.locator('[data-explain]')).toBeVisible();
    await expect(panel.locator('[data-state="correct"]')).toHaveCount(1);
  }
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function advance(page: Page, outcome: Outcome) {
  if (outcome === 'correct') return; // 정답은 1초 뒤 저절로 넘어간다.
  const next = panelOf(page).getByRole('button', { name: '다음 문제' });
  await expect(next).toBeEnabled({ timeout: 8000 });
  await next.click();
}

/** R 모드 수직선: v1은 [전장 | 레일] / [문제판], R6 V9.2는 ①-A/② [전장 | 필러] / [문제판 | 필러], ③은 [전장 | 스플릿 우측열]. */
async function seams(page: Page) {
  return page.evaluate(() => {
    const mainEl = document.querySelector('main');
    const isR6 = mainEl?.hasAttribute('data-r6') ?? false;
    const arrangement = mainEl?.getAttribute('data-arrangement') ?? '';
    const hasFitBattle = mainEl?.hasAttribute('data-fit-battle') ?? false;
    const isShortLandscape = mainEl?.hasAttribute('data-short-landscape') ?? false;
    const rail = document.querySelector('aside[aria-label="타워 관리"]')!;
    const panel = document.querySelector('section[aria-label="어휘 문제"]')!;
    const canvas = document.querySelector('canvas')!;
    const frame = canvas.closest('[class*="fieldFrame"]') ?? canvas;
    const hud = document.querySelector('section[aria-label="전투 상태"]');
    const main = panel.children[0]!;
    const card = panel.children[1]!;
    const canvasRect = canvas.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const railRect = rail.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const hudRect = hud?.getBoundingClientRect() ?? null;
    return {
      isR6,
      arrangement,
      hasFitBattle,
      isShortLandscape,
      fieldLeft: canvasRect.left,
      fieldRight: canvasRect.right,
      fieldTop: canvasRect.top,
      fieldBottom: canvasRect.bottom,
      frameLeft: frameRect.left,
      frameRight: frameRect.right,
      frameTop: frameRect.top,
      frameBottom: frameRect.bottom,
      railLeft: railRect.left,
      railRight: railRect.right,
      railTop: railRect.top,
      railBottom: railRect.bottom,
      panelLeft: panelRect.left,
      panelRight: panelRect.right,
      panelTop: panelRect.top,
      panelBottom: panelRect.bottom,
      hudLeft: hudRect?.left ?? null,
      hudRight: hudRect?.right ?? null,
      hudTop: hudRect?.top ?? null,
      hudBottom: hudRect?.bottom ?? null,
      cardLeft: card.getBoundingClientRect().left,
      mainRight: main.getBoundingClientRect().right,
    };
  });
}

async function r6CellCenter(page: Page, x: number, y: number) {
  const box = (await page.locator('canvas').boundingBox())!;
  const p = projectField((x + 0.5) * 64, (y + 0.5) * 64);
  const fit = Math.min(box.width / r6Overview.width, box.height / r6Overview.height);
  const viewW = box.width / fit;
  const viewH = box.height / fit;
  const viewX = r6Overview.x + r6Overview.width / 2 - viewW / 2;
  const viewY = r6Overview.y + r6Overview.height / 2 - viewH / 2;
  return { x: box.x + (p.x - viewX) * fit, y: box.y + (p.y - viewY) * fit };
}

const VIEWPORTS: Array<{ w: number; h: number; mode: 'R' | 'S' }> = [
  { w: 1440, h: 900, mode: 'R' },
  { w: 1366, h: 650, mode: 'R' },
  { w: 1024, h: 690, mode: 'R' },
  { w: 820, h: 1060, mode: 'S' },
  { w: 390, h: 844, mode: 'S' },
];

for (const vp of VIEWPORTS) {
  test(`${vp.w}×${vp.h} ${vp.mode}: 오답·정답·모르겠어요 제출 전후 보기 위치·문제판 높이 그대로, 문서 넘침 0`, async ({ page }) => {
    const errors: string[] = [];
    await page.addInitScript(() => {
      const bucket = ((window as unknown as { __roErrors?: string[] }).__roErrors ??= []);
      window.addEventListener('error', (e) => {
        if (/ResizeObserver loop/i.test(e.message ?? '')) bucket.push(e.message);
      });
    });
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', msg => {
      if (/ResizeObserver loop/i.test(msg.text())) errors.push(msg.text());
    });
    await startGame(page, vp.w, vp.h);
    await expect(page.getByRole('complementary', { name: '타워 관리' })).toHaveCount(vp.mode === 'R' ? 1 : 0);

    const report: string[] = [];
    for (const outcome of ['wrong', 'correct', 'skip'] as const) {
      await waitForFreshQuestion(page);
      const before = await snapshot(page);
      expect(before.options).toHaveLength(4);
      expect(before.stemH, `${outcome} 제출 전 지문 높이`).toBeGreaterThanOrEqual(20);
      await submit(page, outcome);
      const after = await snapshot(page);
      expect(after.stemH, `${outcome} 제출 후 지문 높이`).toBeGreaterThanOrEqual(20);
      const delta = maxDelta(before, after);
      const panelDelta = Math.abs(after.panel.h - before.panel.h) + Math.abs(after.panel.y - before.panel.y);
      // 문제판이 예산 안이면 세로 넘침은 0이어야 한다. 지문·보기 글이 길어 제출 전부터 예산을 넘으면(PRD §12.5 허용)
      // 그 초과분만큼만 넘칠 수 있고, 제출로 넘침이 늘어서는 안 된다.
      const contentOver = vp.mode === 'R' ? Math.max(0, Math.ceil(before.panel.h - budget)) : 0;
      report.push(`${outcome}: 보기Δ=${delta.toFixed(2)} 문제판Δ=${panelDelta.toFixed(2)} 높이=${before.panel.h.toFixed(2)} 열=${before.cols} 보기높이=${before.options[0]!.h.toFixed(2)} 세로넘침=${before.overflowY}/${after.overflowY} 가로넘침=${before.overflowX}/${after.overflowX}${contentOver ? ` 예산초과=${contentOver}` : ''}`);
      expect(delta, `${outcome} 보기 이동`).toBeLessThanOrEqual(TOLERANCE);
      expect(panelDelta, `${outcome} 문제판 높이·위치`).toBeLessThanOrEqual(TOLERANCE);
      expect(after.overflowY, `${outcome} 제출로 늘어난 세로 넘침`).toBeLessThanOrEqual(before.overflowY);
      for (const s of [before, after]) {
        expect(s.overflowY, `${outcome} 문서 세로 넘침`).toBeLessThanOrEqual(contentOver);
        expect(s.overflowX, `${outcome} 문서 가로 넘침`).toBeLessThanOrEqual(0);
      }
      // 같은 문제판 안 보기 네 개는 같은 크기다(PRD §12.5).
      for (const r of after.options) {
        expect(Math.abs(r.w - after.options[0]!.w)).toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(r.h - after.options[0]!.h)).toBeLessThanOrEqual(TOLERANCE);
        expect(r.h).toBeGreaterThanOrEqual(defaults.layout.touchMinPx);
      }
      if (vp.w === 390 && outcome !== 'correct') {
        // 휴대폰 해설은 문제판 아래로만 펼쳐져 위쪽 타워 칸(Armory)을 덮지 않는다.
        const armoryBox = (await page.getByRole('listbox', { name: '타워 칸' }).boundingBox())!;
        const explainBox = (await panelOf(page).locator('[data-explain]').boundingBox())!;
        expect(explainBox.y, '휴대폰 해설이 타워 칸을 덮지 않음').toBeGreaterThan(armoryBox.y + armoryBox.height);
      }
      if (vp.mode === 'R') {
        const s = await seams(page);
        if (s.isR6) {
          if (s.arrangement === '3') {
            const splitDelta = Math.max(
              Math.abs(s.frameRight + railGap - s.railLeft),
              Math.abs(s.frameTop - s.railTop),
              Math.abs(s.frameBottom - s.railBottom),
            );
            expect(splitDelta, 'R6 ③ 스플릿 좌우 칼정렬').toBeLessThanOrEqual(TOLERANCE + 1);
            expect(s.panelLeft, '③ 문제판이 우측 열 안에 수납').toBeGreaterThanOrEqual(s.railLeft - 1);
            expect(s.panelRight, '③ 문제판이 우측 열 안에 수납').toBeLessThanOrEqual(s.railRight + 1);
          } else {
            const vGap = defaults.layout.modes.R.verticalGapPx;
            const alignDelta = Math.max(
              Math.abs(s.frameLeft - s.panelLeft),
              Math.abs(s.frameRight - s.panelRight),
              Math.abs(s.frameTop - s.railTop),
              Math.abs(s.frameBottom + vGap - s.panelTop),
              Math.abs(s.panelBottom - s.railBottom),
              Math.abs(s.panelRight + railGap - s.railLeft),
            );
            report.push(`  R6수직선Δ=${alignDelta.toFixed(2)} (프레임 [${s.frameLeft.toFixed(1)}, ${s.frameRight.toFixed(1)}] 문제판 [${s.panelLeft.toFixed(1)}, ${s.panelRight.toFixed(1)}] 레일 [${s.railLeft.toFixed(1)}, ${s.railRight.toFixed(1)}])`);
            expect(alignDelta, 'R6 V9.2 전장액자·필러·문제판 0px 칼정렬').toBeLessThanOrEqual(TOLERANCE + 1);
            expect(s.hudLeft ?? s.railLeft, '통합 명판이 필러 안에 수납').toBeGreaterThanOrEqual(s.railLeft - 1);
            expect(s.hudRight ?? s.railRight, '통합 명판이 필러 안에 수납').toBeLessThanOrEqual(s.railRight + 1);
          }
        } else {
          const seamDelta = Math.max(Math.abs(s.fieldRight + railGap - s.railLeft), Math.abs(s.railLeft - s.cardLeft), Math.abs(s.fieldRight - s.mainRight));
          report.push(`  수직선Δ=${seamDelta.toFixed(2)} (전장 ${s.fieldRight.toFixed(2)} 레일 ${s.railLeft.toFixed(2)} 카드 ${s.cardLeft.toFixed(2)})`);
          expect(seamDelta, '수직선').toBeLessThanOrEqual(TOLERANCE);
        }
      }
      await advance(page, outcome);
    }
    test.info().annotations.push({ type: 'measure', description: report.join('\n') });
    console.log(`[layout ${vp.w}×${vp.h}]\n${report.join('\n')}`);
    const roErrors = await page.evaluate(() => (window as unknown as { __roErrors?: string[] }).__roErrors ?? []);
    expect([...errors, ...roErrors]).toEqual([]);
  });
}

test('1366×650 크롬북: R6는 ③ 스플릿으로 전장을 극대화하고 통합 명판 텍스트가 줄바꿈 없이 수납된다', async ({ page }) => {
  await startGame(page, 1366, 650);
  const rail = page.getByRole('complementary', { name: '타워 관리' });
  const isR6 = await page.locator('main[data-r6]').count() > 0;
  if (isR6) {
    await expect(page.locator('main[data-arrangement="3"]')).toHaveCount(1);
    const hud = page.getByRole('region', { name: '전투 상태' });
    const audit = await hud.evaluate(el => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let wrapped = false;
      let node: Node | null;
      while ((node = walker.nextNode())) {
        if (!node.textContent?.trim()) continue;
        if (node.parentElement?.closest('.sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if (range.getClientRects().length > 1) wrapped = true;
      }
      return {
        allSingleLine: !wrapped,
        hudH: el.getBoundingClientRect().height,
        hudRight: el.getBoundingClientRect().right,
      };
    });
    const railRect = await rail.evaluate(aside => aside.getBoundingClientRect());
    const canvasRect = await page.locator('canvas').evaluate(c => c.getBoundingClientRect());
    console.log(`[③ Chromebook 1366×650] ${JSON.stringify({ ...audit, railRight: railRect.right, canvasH: canvasRect.height })}`);
    expect(audit.allSingleLine).toBe(true);
    expect(audit.hudH).toBeLessThanOrEqual(112);
    expect(audit.hudRight).toBeLessThanOrEqual(railRect.right + TOLERANCE);
    expect(canvasRect.height).toBeGreaterThanOrEqual(540);
    const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const overflowY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    expect(overflowX).toBeLessThanOrEqual(0);
    expect(overflowY).toBeLessThanOrEqual(0);
    return;
  }
  const rows = await rail.evaluate(aside => {
    const hud = aside.firstElementChild!;
    const tops = new Set<number>();
    for (const row of hud.children) tops.add(Math.round(row.getBoundingClientRect().top));
    // 두 번째 줄(골드·점수·연속 정답) 칸이 한 줄에 나란히 있고 칸 안 글자가 줄바꿈되지 않는다.
    const cells = [...hud.children[1]!.children].map(c => ({ top: Math.round(c.getBoundingClientRect().top), wrapped: c.scrollHeight > c.clientHeight + 1 }));
    return { rowCount: hud.children.length, distinctTops: tops.size, cells, hudH: hud.getBoundingClientRect().height };
  });
  console.log(`[compact HUD 1366×650] ${JSON.stringify(rows)}`);
  expect(rows.rowCount).toBe(2);
  expect(rows.distinctTops).toBe(2);
  expect(rows.cells.length).toBeGreaterThanOrEqual(3);
  expect(new Set(rows.cells.map(c => c.top)).size).toBe(1);
  expect(rows.cells.every(c => !c.wrapped)).toBe(true);
  // 세로 넘침은 문제 글 길이에 따라 위 제출 전후 시험에서 잰다. 여기서는 HUD 두 줄이 가로로 넘치지 않는지만 본다.
  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflowX).toBeLessThanOrEqual(0);
  const hudRight = await rail.evaluate(aside => aside.firstElementChild!.getBoundingClientRect().right - aside.getBoundingClientRect().right);
  expect(hudRight).toBeLessThanOrEqual(TOLERANCE);
});

test('제출 뒤 화면 회전(R 1024×690 ↔ S 820×1060)에서 보기 배치를 다시 재고, 돌아오면 같은 자리로 온다', async ({ page }) => {
  await startGame(page, 1024, 690);
  await waitForFreshQuestion(page);
  await submit(page, 'wrong');
  const r1 = await snapshot(page);

  await page.setViewportSize({ width: 820, height: 1060 });
  await expect(page.getByRole('complementary', { name: '타워 관리' })).toHaveCount(0);
  // 부하가 높으면 멈춤 층이 재는 도중에도 뜬다(그동안 보기가 DOM에서 빠짐) → 보기가 없으면 계속하고 다시 잰다.
  let s: { cols: string | null; cellOk: boolean; textFits: boolean; linesOk: boolean; sameSize: boolean; overflowX: number } | null = null;
  for (let attempt = 0; attempt < 5 && !s; attempt++) {
  await resumeIfPaused(page);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  s = await page.evaluate(({ minCell, maxLines }) => {
    const group = document.querySelector('section[aria-label="어휘 문제"] [role="group"][aria-label="보기"]') as HTMLElement | null;
    if (!group) return null;
    const cols = group.getAttribute('data-cols');
    const texts = [...group.querySelectorAll<HTMLElement>('[data-option-text]')];
    const lineHeight = Number.parseFloat(getComputedStyle(texts[0]!).lineHeight);
    const buttons = [...group.querySelectorAll<HTMLElement>(':scope > button')];
    const gap = Number.parseFloat(getComputedStyle(group).columnGap) || 0;
    return {
      cols,
      cellOk: cols === '1' || (group.clientWidth - gap) / 2 >= minCell,
      // 굵은 글자(정답)까지 포함해 모든 보기 글자가 상자 안에 들어오고, 2열이면 2줄 이하다.
      textFits: buttons.every(b => b.scrollHeight <= b.clientHeight + 1),
      linesOk: cols === '1' || texts.every(t => t.scrollHeight <= Math.max(t.clientHeight, lineHeight * maxLines + 2)),
      sameSize: buttons.every(b => Math.abs(b.offsetHeight - buttons[0]!.offsetHeight) <= 0.5 && Math.abs(b.offsetWidth - buttons[0]!.offsetWidth) <= 0.5),
      overflowX: document.documentElement.scrollWidth - innerWidth,
    };
  }, { minCell: defaults.layout.optionGrid.twoByTwoMinCellWidthPx, maxLines: defaults.layout.optionGrid.twoByTwoMaxLines });
  }
  console.log(`[rotate] R=${r1.cols} → S=${JSON.stringify(s)}`);
  if (!s) throw new Error('회전 뒤 보기를 다섯 번 모두 재지 못했다(멈춤 층)');
  expect(s.cellOk).toBe(true);
  expect(s.textFits).toBe(true);
  expect(s.linesOk).toBe(true);
  expect(s.sameSize).toBe(true);
  expect(s.overflowX).toBeLessThanOrEqual(0);

  await page.setViewportSize({ width: 1024, height: 690 });
  await expect(page.getByRole('complementary', { name: '타워 관리' })).toHaveCount(1);
  await resumeIfPaused(page);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const r2 = await snapshot(page);
  expect(r2.cols).toBe(r1.cols);
  expect(maxDelta(r1, r2)).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(r2.panel.h - r1.panel.h)).toBeLessThanOrEqual(TOLERANCE);
});

test('모달 포커스: 열면 내용의 첫 요소, 키보드로 설정을 바꿔도 제자리, 닫으면 연 버튼으로 복귀', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const settingsBtn = page.locator('#settingsBtn');
  await settingsBtn.click();
  const settingsDialog = page.getByRole('dialog', { name: '환경설정' });
  await expect(settingsDialog).toBeVisible();
  // R4/R5 kit Modal: 첫 포커스는 머리줄의 닫기가 아니라 내용의 첫 조작 요소다(설정은 활성 '소리' 탭).
  await expect(settingsDialog.getByRole('tab', { name: '소리' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(settingsDialog.getByRole('tab', { name: '화면·조작' })).toBeFocused();

  // 키보드로 항목을 바꿔 부모가 다시 렌더돼도(onClose가 새 함수) 포커스가 그 라디오에 남는다.
  const large = settingsDialog
    .getByRole('radiogroup', { name: '글자 크기', exact: true })
    .getByRole('radio', { name: '글자 크게', exact: true });
  await large.focus();
  await page.keyboard.press('Space');
  await expect(large).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-font', 'large');
  await expect(large).toBeFocused();
  // switch도 키보드(Space)로 바꾸고 포커스가 남는다.
  const contrast = settingsDialog.getByRole('switch', { name: '전장 길·받침 고대비 윤곽선' });
  await contrast.focus();
  const before = await contrast.getAttribute('aria-checked');
  await page.keyboard.press('Space');
  await expect(contrast).not.toHaveAttribute('aria-checked', before!);
  await expect(contrast).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(settingsDialog).toHaveCount(0);
  await expect(settingsBtn).toBeFocused();

  const openRanking = page
    .getByRole('complementary', { name: '랭킹', exact: true })
    .getByRole('button', { name: '전체 보기' });
  await openRanking.click();
  const rankingDialog = page.getByRole('dialog', { name: /전체 랭킹/ });
  await expect(rankingDialog).toBeVisible();
  await expect(rankingDialog.getByRole('button', { name: '닫기' })).toBeFocused();
  await rankingDialog.getByRole('button', { name: '닫기' }).click();
  await expect(rankingDialog).toHaveCount(0);
  await expect(openRanking).toBeFocused();
});

test('홈 랭킹 탭: 방향키·Home·End가 선택과 포커스를 함께 옮긴다(roving tabindex)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const board = page.getByRole('complementary', { name: '랭킹', exact: true });
  const tablist = board.getByRole('tablist', { name: '순위 분류' });
  const tabs = tablist.getByRole('tab');
  const count = await tabs.count();
  expect(count).toBe(3);
  await expect(tabs).toHaveText(['최고 점수', '최고 웨이브', '내 기록']);

  await expect(tablist.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await tabs.first().focus();
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('tabindex', '0');
  await expect(tabs.first()).toHaveAttribute('tabindex', '-1');

  await page.keyboard.press('End');
  await expect(tabs.nth(count - 1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(count - 1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(count - 1)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.first()).toBeFocused();
});

test('전체 랭킹 창 탭: 방향키·Home·End가 선택과 포커스를 함께 옮긴다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page
    .getByRole('complementary', { name: '랭킹', exact: true })
    .getByRole('button', { name: '전체 보기' })
    .click();
  const dialog = page.getByRole('dialog', { name: /전체 랭킹/ });
  const tablist = dialog.getByRole('tablist', { name: '랭킹 분류' });
  const tabs = tablist.getByRole('tab');
  // 랭킹 창은 지연 적재(WP-A4)라 탭이 그려질 때까지 기다린다.
  await expect(tabs).toHaveCount(3);
  const count = await tabs.count();
  await expect(tabs).toHaveText(['최고 점수', '최고 웨이브', '내 기록']);

  await expect(tablist.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(tabs.first()).toBeFocused();
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('tabindex', '0');
  await expect(tabs.first()).toHaveAttribute('tabindex', '-1');

  await page.keyboard.press('End');
  await expect(tabs.nth(count - 1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(count - 1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(count - 1)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.first()).toBeFocused();
});

/** 보이는 글자의 최소 계산 글자 크기와, 누르는 요소의 실제 누름 영역(elementFromPoint로 잰 가로·세로) 최소값. */
async function floors(page: Page, scope: string) {
  return page.evaluate(sel => {
    const root = document.querySelector(sel) ?? document.body;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.clipPath !== 'inset(50%)' && !el.closest('.sr-only, [aria-hidden="true"]');
    };
    let minFont = Infinity; let fontAt = '';
    for (const el of root.querySelectorAll('*')) {
      if (!visible(el) || el.closest('svg, canvas')) continue;
      const hasText = [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
      if (!hasText) continue;
      const fs = Number.parseFloat(getComputedStyle(el).fontSize);
      if (fs < minFont) { minFont = fs; fontAt = `${el.tagName}.${el.className}:${el.textContent!.trim().slice(0, 12)}`; }
    }
    const hitSpan = (el: Element, axis: 'x' | 'y') => {
      // 화면 아래로 걸친 단추는 스크롤하면 다 누를 수 있다. 보이는 부분만 재지 않도록 먼저 화면 안으로 옮긴다.
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let lo = 0, hi = 0;
      const hit = (d: number) => {
        const t = axis === 'x' ? document.elementFromPoint(cx + d, cy) : document.elementFromPoint(cx, cy + d);
        return !!t && (t === el || el.contains(t));
      };
      while (lo < 60 && hit(-(lo + 1))) lo++;
      while (hi < 60 && hit(hi + 1)) hi++;
      return lo + hi + 1;
    };
    let minTouch = Infinity; let touchAt = '';
    for (const el of root.querySelectorAll('button, [role="tab"], [role="radio"], a[href], input, select, summary')) {
      if (!visible(el) || (el as HTMLButtonElement).disabled) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const top = document.elementFromPoint(cx, cy);
      if (!top || !(top === el || el.contains(top))) continue; // 다른 층에 가려진 요소(대화상자 뒤 배경)는 뺀다.
      const size = Math.min(hitSpan(el, 'x'), hitSpan(el, 'y'));
      if (size < minTouch) { minTouch = size; touchAt = `${el.tagName}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 12)}`; }
    }
    // 하한을 맞추느라 대화상자 안에 스크롤이 새로 생기거나 가로로 넘치지 않았는지 함께 본다.
    const scrollers = [...root.querySelectorAll<HTMLElement>('*')].filter(el => {
      const o = getComputedStyle(el).overflowY;
      return (o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1;
    }).map(el => `${el.className}:${el.scrollHeight - el.clientHeight}`);
    return { minFont, fontAt, minTouch, touchAt, scrollers, overflowX: document.documentElement.scrollWidth - innerWidth };
  }, scope);
}

test('13px·44px 하한: 홈·전체 랭킹·설정·사용 설명서(목차·장 화면)·오답 노트(1366×650)', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/');
  const results: Record<string, Awaited<ReturnType<typeof floors>>> = {};
  results.home = await floors(page, 'body');

  await page.getByRole('complementary', { name: '랭킹', exact: true }).getByRole('button', { name: '전체 보기' }).click();
  // 전체 랭킹은 지연 적재 모달이라 뜬 것을 확인한 뒤 재고, Esc 뒤 닫힌 것까지 기다린다.
  await expect(page.getByRole('dialog')).toBeVisible();
  results.ranking = await floors(page, '[role="dialog"]');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.locator('#settingsBtn').click();
  const settings = page.getByRole('dialog', { name: '환경설정' });
  results.settingsSound = await floors(page, '[role="dialog"]');
  await settings.getByRole('tab', { name: '화면·조작' }).click();
  results.settingsDisplay = await floors(page, '[role="dialog"]');
  await settings.getByRole('tab', { name: '기록 관리' }).click();
  results.settingsRecords = await floors(page, '[role="dialog"]');
  await page.keyboard.press('Escape');

  await page.locator('#guideBtn').click();
  const guide = page.getByRole('dialog', { name: '사용 설명서' });
  await expect(guide.getByRole('heading', { level: 3, name: '제1장 · 한 판 흐름' })).toBeVisible();
  results.guideCh1 = await floors(page, '[role="dialog"]');
  await guide.getByRole('tab', { name: '5. 적 종류와 보상' }).click();
  await expect(guide.getByRole('heading', { level: 3, name: '제5장 · 적 종류와 보상' })).toBeVisible();
  results.guideCh5 = await floors(page, '[role="dialog"]');
  await page.keyboard.press('Escape');

  // 오답 노트(빈 상태): 홈의 '오답 노트' 단추로 들어간다.
  await page.getByRole('button', { name: '오답 노트' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '오답 노트' })).toBeVisible();
  results.note = await floors(page, 'body');

  console.log(`[floors] ${JSON.stringify(results, null, 1)}`);
  for (const [name, r] of Object.entries(results)) {
    expect(r.minFont, `${name} 최소 글자 ${r.fontAt}`).toBeGreaterThanOrEqual(13);
    expect(r.minTouch, `${name} 최소 누름 영역 ${r.touchAt}`).toBeGreaterThanOrEqual(defaults.layout.touchMinPx);
    expect(r.overflowX, `${name} 가로 넘침`).toBeLessThanOrEqual(0);
  }
});

// ── R1 전투 화면 리뉴얼 수용 시험(ui-rules-v2 §2·§3·§4). 위 WP-UI 실측과 같은 요구를 새 화면 구조(장착 홈·도구 묶음)에서 잰다.

async function newGame(page: Page) {
  await page.goto('/');
  await page.evaluate(() => {
    indexedDB.deleteDatabase('vocabulary-td');
    localStorage.removeItem('vocabulary-td.coach');
    localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true }));
  });
  await page.reload();
  await page.getByRole('textbox', { name: '닉네임' }).fill('하늘바람');
  await page.getByRole('button', { name: '새로 시작', exact: true }).click();
  await expect(page.getByRole('img', { name: '준비 1/5' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const panel = (page: Page) => page.getByRole('region', { name: '어휘 문제' });
const options = (page: Page) => panel(page).getByRole('group', { name: '보기' }).getByRole('button');

async function boxes(page: Page) {
  return options(page).evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
}

const boxDelta = (a: number[][], b: number[][]) => Math.max(...a.flatMap((row, i) => row.map((v, j) => Math.abs(v - b[i]![j]!))));

async function overflow(page: Page) {
  return page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));
}

/** 보이는 글자의 가장 작은 크기와, 보이는 조작부의 가장 작은 변(px). sr-only·캔버스는 뺀다. */
async function minimums(page: Page) {
  return page.locator('main').evaluate(main => {
    // 화면 읽기 전용(sr-only)·포커스 때만 보이는 보조 목록처럼 잘라 숨긴 조상이 있으면 보이지 않는 것으로 본다.
    const clipped = (el: Element | null): boolean => {
      for (let n = el; n && n !== main; n = n.parentElement) if (getComputedStyle(n).clipPath === 'inset(50%)') return true;
      return false;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden' && !clipped(el);
    };
    let font = Infinity;
    let touch = Infinity;
    let smallest = '';
    for (const el of main.querySelectorAll('*')) {
      if (!visible(el)) continue;
      const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim().length > 0);
      if (hasText) font = Math.min(font, Number.parseFloat(getComputedStyle(el).fontSize));
      if (el.matches('button, [role="option"], summary, input, a[href]')) {
        const r = el.getBoundingClientRect();
        const side = Math.min(r.width, r.height);
        if (side < touch) { touch = side; smallest = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName; }
      }
    }
    return { font, touch, smallest };
  });
}

/** 정답·오답·모르겠어요 어느 쪽이든 제출 전후 보기 위치·크기와 문제판 높이가 그대로다. */
async function submitWithoutShift(page: Page, how: 'first' | 'skip') {
  await expect(options(page).first()).toBeEnabled();
  const before = await boxes(page);
  const h0 = (await panel(page).boundingBox())!.height;
  if (how === 'first') await options(page).first().click();
  else await panel(page).getByRole('button', { name: '모르겠어요' }).click();
  await expect(options(page).first()).toBeDisabled();
  await page.waitForTimeout(300);
  const after = await boxes(page);
  const h1 = (await panel(page).boundingBox())!.height;
  expect(boxDelta(before, after)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(h1 - h0)).toBeLessThanOrEqual(0.5);
}

/** 화면 크기를 바꾼 직후 긴 프레임으로 기기 느려짐 멈춤 층(PERFORMANCE)이 떴으면 계속하고, 보기가 다시 보일 때까지 기다린다. */
async function resumeIfPaused(page: Page) {
  const resume = page.getByRole('button', { name: '계속하기' });
  // 멈춤 층은 크기를 바꾸고 조금 뒤에 뜰 수도 있어 보기가 잠시 보이는 것만으로 끝내지 않고 한 번 더 확인한다.
  let steady = 0;
  for (let i = 0; i < 40 && steady < 2; i++) {
    if (await resume.isVisible()) { await resume.click(); steady = 0; }
    else if (await options(page).first().isVisible()) steady++;
    await page.waitForTimeout(250);
  }
  await expect(options(page).first()).toBeVisible();
}

/** 다음 보기가 열리거나 준비가 끝날 때까지 기다린다. 오답·모르겠어요는 해설 뒤 ‘다음 문제’를 누른다. */
async function nextQuestion(page: Page) {
  for (let i = 0; i < 60; i++) {
    if (await page.getByRole('button', { name: '전투 시작' }).isVisible()) return;
    // 기기가 느려 멈춤 층이 뜨면(PERFORMANCE) 계속한다. 멈춘 동안 문제는 DOM에서 빠지므로 기다리지 않고 짧게 묻는다.
    const resume = page.getByRole('button', { name: '계속하기' });
    if (await resume.isVisible()) await resume.click();
    if (await options(page).first().isEnabled({ timeout: 300 }).catch(() => false)) return;
    const next = panel(page).getByRole('button', { name: '다음 문제' });
    if (await next.isEnabled({ timeout: 300 }).catch(() => false)) await next.click();
    await page.waitForTimeout(300);
  }
}

for (const [w, h, mode] of [[1440, 900, 'R'], [1366, 650, 'R'], [1024, 690, 'R'], [820, 1060, 'S'], [390, 844, 'S']] as const) {
  test(`${w}×${h}: 제출 흔들림 0, 넘침 0, 하한(13px·44px)${mode === 'R' ? ', 수직선 잠금' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await newGame(page);

    const o = await overflow(page);
    expect(o.x).toBeLessThanOrEqual(0);
    expect(o.y).toBeLessThanOrEqual(0);

    const isR6 = await page.locator('main[data-r6]').count() > 0;
    if (mode === 'R') {
      const s = await seams(page);
      if (isR6) {
        if (s.arrangement === '3') {
          expect(Math.abs(s.frameRight + 12 - s.railLeft)).toBeLessThanOrEqual(1);
          expect(s.panelLeft).toBeGreaterThanOrEqual(s.railLeft - 1);
          expect(s.panelRight).toBeLessThanOrEqual(s.railRight + 1);
        } else {
          expect(Math.abs(s.panelRight + 12 - s.railLeft)).toBeLessThanOrEqual(1);
          expect(Math.abs(s.frameLeft - s.panelLeft)).toBeLessThanOrEqual(1);
          expect(Math.abs(s.frameRight - s.panelRight)).toBeLessThanOrEqual(1);
          expect(s.hudLeft ?? s.railLeft).toBeGreaterThanOrEqual(s.railLeft - 1);
          expect(s.hudRight ?? s.railRight).toBeLessThanOrEqual(s.railRight + 1);
        }
      } else {
        const field = (await page.locator('canvas').boundingBox())!;
        const rail = (await page.getByRole('complementary', { name: '타워 관리' }).boundingBox())!;
        const board = (await panel(page).boundingBox())!;
        // 전장 오른쪽 + 12px = 레일 왼쪽 = 하단 오른쪽 열 왼쪽.
        const side = (await panel(page).locator('[data-feedback]').boundingBox())!;
        expect(Math.abs(field.x + field.width + 12 - rail.x)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(rail.x - side.x)).toBeLessThanOrEqual(0.5);
        // 하단 판 바깥 오른쪽 끝 = 레일 바깥 오른쪽 끝.
        expect(Math.abs(rail.x + rail.width - (board.x + board.width))).toBeLessThanOrEqual(0.5);
      }
    }
    if (w === 1366) {
      const meter = (await page.getByRole('meter', { name: '성문' }).boundingBox())!;
      const gold = (await page.getByLabel(/^골드 \d+/).first().boundingBox())!;
      if (isR6) {
        const hud = (await page.getByRole('region', { name: '전투 상태' }).boundingBox())!;
        expect(Math.abs((gold.y + gold.height / 2) - (meter.y + meter.height / 2))).toBeLessThanOrEqual(6);
        expect(hud.height).toBeLessThanOrEqual(112);
      } else {
        // 압축 상태 바는 두 줄(성문 줄 + 골드·점수·웨이브 줄)이다.
        expect(gold.y).toBeGreaterThan(meter.y + meter.height / 2);
        expect(gold.y - meter.y).toBeLessThan(56);
      }
    }

    const m = await minimums(page);
    expect(m.font).toBeGreaterThanOrEqual(13);
    expect(m.touch, m.smallest).toBeGreaterThanOrEqual(44);

    await submitWithoutShift(page, 'first');
    expect((await overflow(page)).y).toBeLessThanOrEqual(0);
    await nextQuestion(page);
    await submitWithoutShift(page, 'skip');
    expect((await overflow(page)).y).toBeLessThanOrEqual(0);
  });
}

test('1440×900: 설치 뒤 도구 묶음·능력치 막대도 13px·44px 하한을 지킨다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  for (let i = 0; i < 12 && !(await page.getByRole('button', { name: '전투 시작' }).isVisible()); i++) {
    if (await options(page).first().isEnabled({ timeout: 300 }).catch(() => false)) {
      const shown = await panel(page).locator('[data-option-text]').allInnerTexts();
      const correct = answerBySet.get([...shown].sort().join('|'));
      const idx = correct ? shown.findIndex(t => t === correct) : 0;
      await options(page).nth(idx >= 0 ? idx : 0).click();
    }
    await page.waitForTimeout(200);
    await nextQuestion(page);
  }
  await expect(page.getByRole('button', { name: '전투 시작' })).toBeVisible();
  await page.getByRole('listbox', { name: '타워 칸' }).getByRole('option', { name: /레일 포탑/ }).click();
  const at = await r6CellCenter(page, 8, 2);
  await page.mouse.click(at.x, at.y);
  await expect(page.getByRole('application', { name: /타워 1개/ })).toBeVisible();
  await page.mouse.click(at.x, at.y);
  await expect(page.getByRole('group', { name: '레일 포탑 레벨 1' })).toBeVisible();
  // 도구 묶음 등장(크기 0.94→1, 180ms)이 끝난 뒤 잰다.
  await page.waitForTimeout(400);
  const m = await minimums(page);
  expect(m.font).toBeGreaterThanOrEqual(13);
  expect(m.touch, m.smallest).toBeGreaterThanOrEqual(44);
  const o = await overflow(page);
  expect([o.x, o.y].every(v => v <= 0)).toBe(true);
  // 장착 홈·도구 묶음·능력치 막대가 보이는 상태의 접근성 위반 0(캔버스 제외).
  const axe = await new AxeBuilder({ page }).exclude('canvas').analyze();
  expect(axe.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test('정지 화면: 열면 첫 단추에 한 번 포커스, Tab은 안에서만 돌고, 닫으면 연 단추로 돌아간다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newGame(page);
  const pause = page.getByRole('button', { name: '일시정지' });
  await pause.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: '계속하기' })).toBeFocused();
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  }
  // 글자 크기를 키보드로 바꿔도 포커스가 그 자리에 남는다.
  await dialog.getByRole('radio', { name: '크게', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(dialog.getByRole('radio', { name: '크게', exact: true })).toBeFocused();
  await dialog.getByRole('radio', { name: '보통', exact: true }).check();
  await dialog.getByRole('button', { name: '계속하기' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(pause).toBeFocused();
});

test('WP-U6 추가 뷰포트(1920×1080·1366×768·1280×800·844×390): 넘침·정렬·3계층 폰트·ResizeObserver 루프 0', async ({ page }) => {
  const errors: string[] = [];
  await page.addInitScript(() => {
    const bucket = ((window as unknown as { __roErrors?: string[] }).__roErrors ??= []);
    window.addEventListener('error', (e) => {
      if (/ResizeObserver loop/i.test(e.message ?? '')) bucket.push(e.message);
    });
  });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', msg => {
    if (/ResizeObserver loop/i.test(msg.text())) errors.push(msg.text());
  });

  const vGap = defaults.layout.modes.R.verticalGapPx;
  for (const [w, h] of [[1920, 1080], [1366, 768], [1280, 800]] as const) {
    await startGame(page, w, h);
    await expect(page.locator('main[data-fit-battle]')).toHaveCount(1);
    const s = await seams(page);
    const o = await overflow(page);
    const m = await minimums(page);
    const hudH = await page.getByRole('region', { name: '전투 상태' }).evaluate(el => el.getBoundingClientRect().height);
    expect(o.x, `${w}×${h} 가로 넘침`).toBeLessThanOrEqual(0);
    expect(o.y, `${w}×${h} 세로 넘침`).toBeLessThanOrEqual(0);
    expect(hudH, `${w}×${h} 통합 명판 높이`).toBeLessThanOrEqual(168);
    expect(m.font, `${w}×${h} 최소 글자`).toBeGreaterThanOrEqual(13);
    expect(m.touch, `${w}×${h} 최소 터치(${m.smallest})`).toBeGreaterThanOrEqual(44);
    const alignDelta = Math.max(
      Math.abs(s.frameLeft - s.panelLeft),
      Math.abs(s.frameRight - s.panelRight),
      Math.abs(s.frameTop - s.railTop),
      Math.abs(s.frameBottom + vGap - s.panelTop),
      Math.abs(s.panelBottom - s.railBottom),
    );
    expect(alignDelta, `${w}×${h} V9.2 정렬`).toBeLessThanOrEqual(TOLERANCE + 1);

    if (w === 1920) {
      await page.getByRole('button', { name: '일시정지' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const loadedFamilies = await page.evaluate(() => {
        const loaded = new Set<string>();
        for (const face of document.fonts) {
          if (face.status === 'loaded') loaded.add(face.family.replace(/^['"]|['"]$/g, ''));
        }
        return [...loaded];
      });
      expect(loadedFamilies).toEqual(expect.arrayContaining(['GyeonggiTitle', 'GmarketSans', 'MaruBuri', 'NanumSquareNeo', 'Paperlogy', 'SUIT Variable', 'SchoolSafeNadeuriB']));
      await page.getByRole('button', { name: '계속하기' }).click();
    }
    const ro = await page.evaluate(() => (window as unknown as { __roErrors?: string[] }).__roErrors ?? []);
    errors.push(...ro);
  }

  // 모바일 가로(844×390 · M-L) 2열 풀블리드 확인
  await startGame(page, 844, 390);
  await expect(page.locator('main[data-short-landscape]')).toHaveCount(1);
  const shortOverflow = await overflow(page);
  const shortMins = await minimums(page);
  const shortSeams = await seams(page);
  expect(shortOverflow.x, '844×390 가로 넘침').toBeLessThanOrEqual(0);
  expect(shortOverflow.y, '844×390 세로 넘침').toBeLessThanOrEqual(0);
  expect(shortMins.font, '844×390 최소 글자').toBeGreaterThanOrEqual(13);
  expect(shortMins.touch, `844×390 최소 터치(${shortMins.smallest})`).toBeGreaterThanOrEqual(44);
  expect(shortSeams.frameRight, '844×390 전장·우측 열 비겹침').toBeLessThanOrEqual(shortSeams.railLeft + 1);
  expect(shortSeams.panelLeft, '844×390 문제판 우측 열 수납').toBeGreaterThanOrEqual(shortSeams.railLeft - 1);
  expect(Math.abs(shortSeams.frameTop - shortSeams.railTop), '844×390 전장·우측 열 상단 정렬').toBeLessThanOrEqual(TOLERANCE + 1);

  const roShort = await page.evaluate(() => (window as unknown as { __roErrors?: string[] }).__roErrors ?? []);
  expect([...errors, ...roShort]).toEqual([]);
});

test('WP-U6 전투 화면 세라믹 기준: gradient 0·backdrop-filter 0 및 낮/밤/색약 모드 WCAG AA 위반 0', async ({ page }) => {
  const modes = [
    { name: '낮 기본', lightTheme: true, colorblindPalette: false },
    { name: '밤 기본', lightTheme: false, colorblindPalette: false },
    { name: '낮 색약', lightTheme: true, colorblindPalette: true },
    { name: '밤 색약', lightTheme: false, colorblindPalette: true },
  ] as const;

  for (const mode of modes) {
    await startGame(page, 1440, 900, { lightTheme: mode.lightTheme, colorblindPalette: mode.colorblindPalette });
    await expect(page.locator('body[data-screen="battle"]')).toHaveCount(1);
    const audit = await page.evaluate(() => {
      const gradients: string[] = [];
      const blurs: string[] = [];
      const brokenCeramics: string[] = [];
      for (const el of document.querySelectorAll('*')) {
        if (el.tagName === 'CANVAS') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        if (cs.backgroundImage && cs.backgroundImage !== 'none' && /gradient\(/i.test(cs.backgroundImage)) {
          gradients.push(`${el.tagName}.${el.className}`);
        }
        const bf = cs.backdropFilter || (cs as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter || 'none';
        if (bf && bf !== 'none') {
          blurs.push(`${el.tagName}.${el.className}:${bf}`);
        }
        if (el.classList.contains('ceramic-surface')) {
          if (cs.clipPath && cs.clipPath !== 'none') {
            brokenCeramics.push(`clipPath:${el.tagName}.${el.className}`);
          }
          if (cs.borderTopStyle === 'none') {
            brokenCeramics.push(`noBorder:${el.tagName}.${el.className}`);
          }
        }
      }
      return { gradients, blurs, brokenCeramics };
    });
    expect(audit.gradients, `${mode.name} gradient 0건`).toEqual([]);
    expect(audit.blurs, `${mode.name} backdrop-filter 0건`).toEqual([]);
    expect(audit.brokenCeramics, `${mode.name} 세라믹 표면 기준`).toEqual([]);

    const axe = await new AxeBuilder({ page }).exclude('canvas').analyze();
    expect(
      axe.violations.flatMap(v => v.nodes.map(n => `${v.id}: ${n.target.join(' ')} (${n.failureSummary ?? ''})`)),
      `${mode.name} WCAG AA 위반 0건`,
    ).toEqual([]);
  }
});

test('WP-P4 일시정지 화면(A안): 낮/밤/색약 0-그라데이션·0-블러·WCAG AA·6대 뷰포트·제로점프·테마/음량 연동', async ({ page }) => {
  test.setTimeout(120_000);
  const modes = [
    { name: '낮 기본', lightTheme: true, colorblindPalette: false },
    { name: '밤 기본', lightTheme: false, colorblindPalette: false },
    { name: '낮 색약', lightTheme: true, colorblindPalette: true },
    { name: '밤 색약', lightTheme: false, colorblindPalette: true },
  ] as const;

  for (const mode of modes) {
    await startGame(page, 1440, 900, { lightTheme: mode.lightTheme, colorblindPalette: mode.colorblindPalette });
    await page.getByRole('button', { name: '일시정지' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('img').first()).toHaveJSProperty('complete', true);
    const imgWidth = await dialog.locator('img').first().evaluate((img: HTMLImageElement) => img.naturalWidth);
    expect(imgWidth, `${mode.name} 쉼터 디오라마 WebP 로드`).toBe(768);
    const firstBtnText = await dialog.locator('button').first().innerText();
    expect(firstBtnText, `${mode.name} DOM 첫 버튼 계속하기`).toContain('계속하기');

    const audit = await page.evaluate(() => {
      const gradients: string[] = [];
      const blurs: string[] = [];
      for (const el of document.querySelectorAll('*')) {
        if (el.tagName === 'CANVAS') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        if (cs.backgroundImage && cs.backgroundImage !== 'none' && /gradient\(/i.test(cs.backgroundImage)) {
          gradients.push(`${el.tagName}.${el.className}`);
        }
        const bf = cs.backdropFilter || (cs as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter || 'none';
        if (bf && bf !== 'none') {
          blurs.push(`${el.tagName}.${el.className}:${bf}`);
        }
      }
      return { gradients, blurs };
    });
    expect(audit.gradients, `${mode.name} 일시정지 gradient 0건`).toEqual([]);
    expect(audit.blurs, `${mode.name} 일시정지 backdrop-filter 0건`).toEqual([]);

    const axe = await new AxeBuilder({ page }).exclude('canvas').analyze();
    expect(
      axe.violations.flatMap(v => v.nodes.map(n => `${v.id}: ${n.target.join(' ')} (${n.failureSummary ?? ''})`)),
      `${mode.name} 일시정지 WCAG AA 위반 0건`,
    ).toEqual([]);
  }

  // 데스크톱 인터랙션: 화면 낮/밤 실시간 전환, 세부 음량, 끝내기 제로점프
  await startGame(page, 1440, 900, { lightTheme: true });
  await page.getByRole('button', { name: '일시정지' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  const themeSwitch = dialog.getByRole('switch', { name: '화면' });
  await expect(themeSwitch).toBeChecked();
  await themeSwitch.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(dialog.locator('img').first()).toHaveAttribute('src', /rest-meadow-night\.webp$/);
  await themeSwitch.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(dialog.locator('img').first()).toHaveAttribute('src', /rest-meadow-day\.webp$/);

  await dialog.getByRole('radio', { name: '배경 음악 크기 35%' }).click();
  await dialog.getByRole('radio', { name: '효과음 크기 60%' }).click();
  const savedAudio = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('vocabulary-td.settings') ?? '{}');
    return { bgm: s.bgmVolume, sfx: s.sfxVolume };
  });
  expect(savedAudio).toEqual({ bgm: 0.35, sfx: 0.6 });

  const boxBefore = (await dialog.boundingBox())!;
  await dialog.getByRole('button', { name: '이번 판 끝내기' }).click();
  const boxAfter = (await dialog.boundingBox())!;
  expect(Math.abs(boxAfter.height - boxBefore.height), '끝내기 확인 전환 시 높이 점프 0').toBeLessThanOrEqual(0.5);
  await dialog.getByRole('button', { name: '취소' }).click();

  // 6대 뷰포트 넘침·터치·글자 검사
  for (const [w, h] of [[1920, 1080], [1440, 900], [1366, 650], [390, 844], [360, 800], [844, 390]] as const) {
    await startGame(page, w, h, { lightTheme: true });
    await page.getByRole('button', { name: '일시정지' }).first().click();
    const d = page.getByRole('dialog');
    await expect(d).toBeVisible();
    await expect(d.locator('img').first()).toHaveJSProperty('complete', true);
    const check = await d.evaluate((root) => {
      const doc = document.documentElement;
      const overflowX = doc.scrollWidth - window.innerWidth;
      const overflowY = doc.scrollHeight - window.innerHeight;
      let minTouch = Infinity;
      let minTouchTarget = '';
      for (const btn of root.querySelectorAll('button')) {
        const r = btn.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const m = Math.min(r.width, r.height);
        if (m < minTouch) {
          minTouch = m;
          minTouchTarget = `${btn.textContent?.trim() || btn.getAttribute('aria-label') || 'btn'} (${r.width.toFixed(1)}x${r.height.toFixed(1)})`;
        }
      }
      let minFont = Infinity;
      for (const el of root.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const hasText = [...el.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
        if (!hasText) continue;
        const fs = Number.parseFloat(cs.fontSize);
        if (Number.isFinite(fs) && fs < minFont) minFont = fs;
      }
      return { overflowX, overflowY, minTouch, minTouchTarget, minFont };
    });
    expect(check.overflowX, `${w}×${h} 일시정지 가로 넘침`).toBeLessThanOrEqual(0);
    expect(check.overflowY, `${w}×${h} 일시정지 세로 넘침`).toBeLessThanOrEqual(0);
    expect(check.minTouch, `${w}×${h} 일시정지 최소 터치 (${check.minTouchTarget})`).toBeGreaterThanOrEqual(43.5);
    expect(check.minFont, `${w}×${h} 일시정지 최소 글자`).toBeGreaterThanOrEqual(13);
  }
});
