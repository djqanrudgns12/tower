import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from './tower-browser';

// 사용 설명서 창(R5 G1~G9: 그림 카드 목차 → 장 화면). R5 P0에서 home.spec.ts에서 떼어 냈다(트랙 B 소유, docs/renewal/prd-r5-oak-v2.md §7.1).

const CHAPTERS = ['한 판 흐름', '문제와 골드', '타워 놓기와 진화', '시작과 끝내기', '새 타워와 적 특성'] as const;

async function openGuide(page: Page) {
  await page.getByRole('button', { name: '사용 설명서', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '사용 설명서' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** 상단 직행 5장 탭과 장 제목. */
const guideTabs = (dialog: Locator) => dialog.getByRole('tablist', { name: '설명서 장 선택' }).getByRole('tab');
const guideTab = (dialog: Locator, n: number) => dialog.getByRole('tab', { name: `${n}. ${CHAPTERS[n - 1]}` });
const chapterHead = (dialog: Locator, n: number) => dialog.getByRole('heading', { level: 3, name: `제${n}장 · ${CHAPTERS[n - 1]}` });

async function openChapter(dialog: Locator, n: number) {
  await guideTab(dialog, n).click();
  await expect(chapterHead(dialog, n)).toBeVisible();
}

/** 그라데이션·블러 0, R04 모따기 토큰과 기존 조작 칸 반경만. */
function styleIssues(dialog: Locator) {
  return dialog.evaluate(root => {
    const allowedRadii = new Set(['0px', '4px', '6px', '8px', '10px', '999px']);
    const issues: string[] = [];
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const cs = getComputedStyle(el);
      if (cs.backgroundImage !== 'none' && cs.backgroundImage.includes('gradient')) issues.push(`gradient on ${el.tagName}.${el.className}`);
      const bf = cs.getPropertyValue('backdrop-filter') || cs.getPropertyValue('-webkit-backdrop-filter');
      if (bf && bf !== 'none') issues.push(`backdrop-filter on ${el.tagName}.${el.className}`);
      if (cs.filter.includes('blur')) issues.push(`blur on ${el.tagName}.${el.className}`);
      if (cs.textShadow !== 'none') issues.push(`text-shadow on ${el.tagName}.${el.className}`);
      if (!allowedRadii.has(cs.borderTopLeftRadius)) issues.push(`radius ${cs.borderTopLeftRadius} on ${el.tagName}.${el.className}`);
    }
    return issues;
  });
}

/** 창 안 넘침·13px·44px 하한: 세로·가로 스크롤 여부, 13px 미만 글, 44px 미만 누름 칸. 등장 애니메이션이 끝난 뒤의 크기를 잰다. */
async function fitAudit(dialog: Locator) {
  await dialog.page().waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  return dialog.evaluate(root => {
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden'; };
    const small: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (!visible(el) || el.closest('.sr-only')) continue;
      const own = [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== '');
      if (own && parseFloat(getComputedStyle(el).fontSize) < 13) small.push(`${el.tagName} "${el.textContent!.trim().slice(0, 12)}" ${getComputedStyle(el).fontSize}`);
    }
    const tiny = [...root.querySelectorAll<HTMLElement>('button, [role="tab"], [role="radio"]')]
      .filter(visible)
      .map(el => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.height < 44 || r.width < 44)
      .map(({ el, r }) => `${el.getAttribute('aria-label') ?? el.textContent!.trim().slice(0, 12)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    const wide = [root, ...root.querySelectorAll<HTMLElement>('*')].filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible' && !el.classList.contains('sr-only'));
    const r = root.getBoundingClientRect();
    return { vScroll: root.scrollHeight - root.clientHeight, hOverflow: wide.length, small, tiny, top: r.top, bottom: r.bottom, right: r.right };
  });
}

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  return result.violations.map(v => `${v.id}: ${v.nodes.length}`);
}

test.describe('사용 설명서', () => {
  test('G1·G8: 상단 5장 직행 책갈피 탭 + lg(860×580) 고정 프레임 → 시연·요약 3행 2열 배치, ←→·Home·End, 포커스 복귀, axe·스타일 전수', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?balance=v1');
    const guideTrigger = page.getByRole('button', { name: '사용 설명서', exact: true });
    const dialog = await openGuide(page);

    // 상단 5장 직행 탭: 목차 왕복·하단 쪽 넘김·'연습 판 해 보기'·'처음으로' 없이 바로 1장이 열린다.
    await expect(dialog.getByRole('button', { name: '연습 판 해 보기' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '처음으로' })).toHaveCount(0);
    await expect(dialog.getByRole('navigation', { name: '장 넘기기' })).toHaveCount(0);
    const tabs = guideTabs(dialog);
    await expect(tabs).toHaveCount(5);
    for (const [i, title] of CHAPTERS.entries()) {
      await expect(tabs.nth(i)).toHaveText(`${i + 1}. ${title}`);
    }
    const frame0 = (await dialog.boundingBox())!;
    expect(Math.round(frame0.width)).toBe(860);
    expect(Math.round(frame0.height)).toBe(580);

    // 첫 포커스는 활성 1장 탭이고, 1장 머리띠·요지·시연 무대·요약 3행(아이콘·단계 배지)이 즉시 보인다.
    await expect(tabs.nth(0)).toBeFocused();
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    const head1 = chapterHead(dialog, 1);
    await expect(head1).toBeVisible();
    const section = dialog.locator('section[data-chapter]');
    await expect(section).toContainText('문제로 골드를 모아 타워를 세우고, 성문을 끝까지 지켜요');
    const rows = section.getByRole('list', { name: '한 판 흐름 요약' }).getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('1단계');
    await expect(rows.nth(0)).toContainText('준비 문제');
    await expect(rows.nth(2)).toContainText('성문 회복과 보스');
    expect(await axe(page)).toEqual([]);
    expect(await styleIssues(dialog)).toEqual([]);
    await page.screenshot({ path: 'test-results/shots/guide-tabs-desktop.png' });

    // 탭 줄의 ←→·Home·End(roving tabindex)로 장과 포커스를 함께 옮긴다.
    await page.keyboard.press('ArrowRight');
    await expect(chapterHead(dialog, 2)).toBeVisible();
    await expect(tabs.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(chapterHead(dialog, 5)).toBeVisible();
    await expect(tabs.nth(4)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(chapterHead(dialog, 1)).toBeVisible();
    await expect(tabs.nth(0)).toBeFocused();

    // 본문 영역에서도 ←→·Home·End로 장을 넘길 수 있고, 고르기 줄 안의 방향키는 그 줄이 쓴다(장이 넘어가지 않음).
    await head1.focus();
    await page.keyboard.press('ArrowRight');
    await expect(chapterHead(dialog, 2)).toBeVisible();
    await page.keyboard.press('Home');
    await expect(chapterHead(dialog, 1)).toBeVisible();
    const beats = dialog.getByRole('radiogroup', { name: '한 판 단계 시연' });
    await beats.getByRole('radio', { name: '2. 설치' }).click();
    await page.keyboard.press('ArrowRight');
    await expect(beats.getByRole('radio', { name: '3. 전투' })).toBeChecked();
    await expect(chapterHead(dialog, 1)).toBeVisible();

    // 1~5장 모두 삽화 로드·창 크기 불변(0px 흔들림)·axe·스타일 검사를 통과한다.
    for (let n = 1; n <= 5; n++) {
      await openChapter(dialog, n);
      const art = dialog.locator(`[data-chapter="${n}"] img[src*="assets/guide/"]`);
      await expect(art).toHaveCount(1);
      await expect.poll(() => art.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(300);
      const box = (await dialog.boundingBox())!;
      expect(Math.abs(box.width - frame0.width), `${n}장 창 폭 고정`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.height - frame0.height), `${n}장 창 높이 고정`).toBeLessThanOrEqual(0.5);
      expect(await axe(page), `${n}장 axe`).toEqual([]);
      expect(await styleIssues(dialog), `${n}장 스타일`).toEqual([]);
    }

    // Esc로 창이 닫히고 홈 '사용 설명서' 단추로 포커스가 돌아간다.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(guideTrigger).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('G2~G7: 장 시연 — 수비 캔버스 4박, 결과별 골드·점수, 시작 타워 사거리, 난이도 판독·숫자키, 적 특성 상성', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?balance=v1');
    const dialog = await openGuide(page);

    // G2: 1장 — 그림 수비 캔버스(움직임 '전체'에서 돈다), 4박 고정 칸, 정답 +N골드 배지.
    await openChapter(dialog, 1);
    const stage = dialog.locator('[data-chapter="1"] canvas');
    await expect(stage).toHaveCount(1);
    await expect(stage).toHaveAttribute('data-animate', 'true');
    const beats = dialog.getByRole('radiogroup', { name: '한 판 단계 시연' });
    await expect(beats.getByRole('radio')).toHaveCount(4);
    // 고르기 줄에 포커스가 든 동안은 단계 순환이 멈춘다(roving 칸과 고른 칸이 어긋나지 않게).
    const beatNow = beats.getByRole('radio', { checked: true });
    const beatBefore = await beatNow.textContent();
    await beatNow.focus();
    await page.waitForTimeout(2800);
    await expect(beats.getByRole('radio', { checked: true }), '포커스가 든 동안 단계 순환이 멈춘다').toHaveText(beatBefore!);
    await beats.getByRole('radio', { name: '1. 준비' }).click();
    await expect(dialog.locator('section')).toContainText('정답 +19골드');
    await beats.getByRole('radio', { name: '4. 회복' }).click();
    await expect(dialog.locator('section')).toContainText('성문 15/15 회복');
    // 무한 반복은 이 캔버스 하나뿐이다(CSS 무한 애니메이션 0).
    expect(await page.evaluate(() => document.getAnimations().filter(a => a.effect?.getTiming().iterations === Infinity && a.playState === 'running').length)).toBe(0);
    await page.screenshot({ path: 'test-results/shots/guide-ch1-desktop.png' });

    // G3: 2장 — 결과를 고르면 골드·점수·성문 메모가 바뀐다. 연속 정답은 보너스 골드와 2단 속도를 보인다.
    await openChapter(dialog, 2);
    const outcomes = dialog.getByRole('radiogroup', { name: '문제 결과별 변화' });
    const hud = dialog.locator('[data-outcome]');
    // 아무것도 고르지 않으면 2.4초마다 다음 결과로 넘어간다.
    await expect(outcomes.getByRole('radio', { name: '정답', exact: true })).toBeChecked();
    await expect(outcomes.getByRole('radio', { name: '오답' })).toBeChecked({ timeout: 4000 });
    // 포커스가 고르기 줄에 들어가면 순환이 멈춰, 방향키가 포커스된 칸 바로 옆으로 간다(roving 어긋남 없음).
    const wrongRadio = outcomes.getByRole('radio', { name: '오답' });
    await wrongRadio.focus();
    await page.waitForTimeout(2800);
    await expect(wrongRadio, '포커스가 든 동안 결과 순환이 멈춘다').toBeChecked();
    await expect(wrongRadio).toHaveAttribute('tabindex', '0');
    await page.keyboard.press('ArrowRight');
    await expect(outcomes.getByRole('radio', { name: '모르겠어요' })).toBeChecked();
    await expect(outcomes.getByRole('radio', { name: '모르겠어요' })).toBeFocused();
    await outcomes.getByRole('radio', { name: '모르겠어요' }).click();
    await expect(hud).toContainText('0골드');
    await expect(hud).toContainText('0점');
    await expect(hud).toContainText('감점 없음');
    await outcomes.getByRole('radio', { name: '3연속 정답' }).click();
    await expect(hud).toContainText('+25골드(보너스 +6)');
    await expect(hud).toContainText('12초 동안 +25%');
    await expect(hud).toContainText('6연속이면 +40%');
    await page.waitForTimeout(2600);
    await expect(outcomes.getByRole('radio', { name: '3연속 정답' }), '고른 뒤에는 순환을 멈춘다').toBeChecked();

    // G4: 3장 — 시작 4종의 비용·사거리 배지와 두 갈래 진화.
    await openChapter(dialog, 3);
    const towers = dialog.getByRole('radiogroup', { name: '시작 타워 사거리와 진화' });
    await expect(towers.getByRole('radio')).toHaveCount(4);
    await towers.getByRole('radio', { name: '포탑' }).click();
    await expect(dialog.locator('section')).toContainText('포탑 · 100골드');
    await expect(dialog.locator('section')).toContainText('사거리 2.4칸');
    await expect(dialog.locator('section')).toContainText('동그라미 길 · 확산');
    await expect(dialog.locator('section')).toContainText('마름모 길 · 중포');

    // G5: 4장 — 난이도 판독 한 줄(새 게임 창과 같은 함수)과 실제 숫자키에 눌리는 1~4 키.
    await openChapter(dialog, 4);
    const readout = dialog.locator('[data-readout]');
    await expect(readout).toHaveText(/성문 15.*정답 \+19골드부터.*교과 표준 낱말/);
    await dialog.getByRole('radiogroup', { name: '난이도별 성문·골드·낱말 범위' }).getByRole('radio', { name: '어려움', exact: true }).click();
    await expect(readout).toHaveText(/성문 10.*정답 \+22골드부터.*교과 낱말 \+ 속담·관용구·방언/);
    const keys = dialog.getByRole('group', { name: '보기 단축키' });
    await page.keyboard.press('3');
    await expect(keys.getByRole('button', { name: /^3\s?번 보기$/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(keys.getByRole('button', { name: /^1\s?번 보기$/ })).toHaveAttribute('aria-pressed', 'false');
    await expect(dialog.locator('section')).toContainText('보기 3번 고르기');

    // G7: 5장 — 적 특성 아이콘 8개를 고르면 계약 strongVs의 타워가 보인다.
    await openChapter(dialog, 5);
    const traits = dialog.getByRole('radiogroup', { name: '적 특성' });
    await expect(traits.getByRole('radio')).toHaveCount(8);
    const counter = dialog.locator('[data-counter]');
    await expect(counter).toContainText('나는 적');
    for (const t of ['거대노포', '매사냥대', '바람개비탑']) await expect(counter).toContainText(t);
    await traits.getByRole('radio', { name: '단단한 적' }).click();
    await expect(counter).toContainText('석궁탑');
    await expect(counter).toContainText('마법탑');
    await expect(dialog.locator('section')).toContainText('3·6·9·12웨이브');
    await expect(dialog.locator('section')).toContainText('3초 안에는 되돌려');
    // 5장 머리 그림은 납작한 띠라 칸 높이를 그림 비율에 맞춘다(그림 위아래로 빈 칸이 크게 남지 않음).
    const art5 = dialog.locator('[data-chapter="5"] img[src*="guide.ch5.new_features"]');
    await expect(art5).toHaveAttribute('alt', /새 타워.*보물.*최고 기록.*오답 노트.*되돌리기/);
    await expect.poll(() => art5.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(680);
    const box5 = await art5.evaluate(el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height }; });
    expect(box5.w / box5.h, '5장 그림 칸 비율').toBeGreaterThan(4);
    expect(errors).toEqual([]);
  });

  test('G12: 크롬북 1366×650 — 5장 탭 화면이 글자 크기 3단계 모두 스크롤·크기 흔들림 없이 들어가고, 13px·44px 하한을 지킨다', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await page.goto('/?balance=v1');
    for (const font of ['base', 'large', 'xlarge'] as const) {
      await page.evaluate(f => { document.documentElement.dataset.font = f; }, font);
      const dialog = await openGuide(page);
      const box0 = (await dialog.boundingBox())!;
      for (let n = 1; n <= 5; n++) {
        await openChapter(dialog, n);
        const fit = await fitAudit(dialog);
        expect(fit.top, `${font} ${n}장 창 위쪽`).toBeGreaterThanOrEqual(0);
        expect(fit.vScroll, `${font} ${n}장 세로 스크롤`).toBeLessThanOrEqual(0);
        expect(fit.hOverflow, `${font} ${n}장 가로 넘침`).toBe(0);
        expect(fit.bottom, `${font} ${n}장 창 아래쪽`).toBeLessThanOrEqual(650);
        expect(fit.small, `${font} ${n}장 13px 미만`).toEqual([]);
        expect(fit.tiny, `${font} ${n}장 44px 미만`).toEqual([]);
        const b = (await dialog.boundingBox())!;
        expect(Math.abs(b.height - box0.height), `${font} ${n}장 높이 고정`).toBeLessThanOrEqual(0.5);
        if (font === 'xlarge') await page.screenshot({ path: `test-results/shots/guide-ch${n}-chromebook-xlarge.png` });
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });

  test('G13: 휴대폰 390×844·초소형 320×568 글자 아주 크게 — 5장 모두 가로 넘침 0', async ({ page }) => {
    await page.goto('/?balance=v1');
    await page.evaluate(() => { document.documentElement.dataset.font = 'xlarge'; });
    for (const [w, h] of [[390, 844], [320, 568]] as const) {
      await page.setViewportSize({ width: w, height: h });
      const dialog = await openGuide(page);
      for (let n = 1; n <= 5; n++) {
        await openChapter(dialog, n);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${w}x${h} ${n}장 문서 가로 넘침`).toBeLessThanOrEqual(0);
        const fit = await fitAudit(dialog);
        expect(fit.right, `${w}x${h} ${n}장 창 오른쪽`).toBeLessThanOrEqual(w);
        expect(fit.hOverflow, `${w}x${h} ${n}장 창 안 가로 넘침`).toBe(0);
        if (w === 390 && n === 1) await page.screenshot({ path: 'test-results/shots/guide-ch1-mobile.png' });
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });

  test('G10·G11: 기기(OS) 움직임 줄이기는 무시하고 설정 정지에서만 시연이 멈추며, 고대비 윤곽선 설정이 캔버스에 닿는다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // Windows '애니메이션 효과 끄기'와 같은 상태에서도 시연은 계속 돈다(2026-12-14 사용자 결정).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?balance=v1');
    let dialog = await openGuide(page);
    await openChapter(dialog, 1);
    await expect(dialog.locator('canvas')).toHaveAttribute('data-animate', 'true');
    await openChapter(dialog, 2);
    const outcomes = dialog.getByRole('radiogroup', { name: '문제 결과별 변화' });
    const shown = await outcomes.getByRole('radio', { checked: true }).textContent();
    await expect(outcomes.getByRole('radio', { checked: true }), '기기 설정이 줄이기여도 결과 순환은 이어진다').not.toHaveText(shown!, { timeout: 6000 });
    await page.keyboard.press('Escape');

    // 설정 '정지' + 고대비: 기기 설정과 상관없이 설정만으로 멈춘다.
    await page.getByRole('button', { name: '설정' }).click();
    const settings = page.getByRole('dialog', { name: '환경설정' });
    await settings.getByRole('tab', { name: '화면·조작' }).click();
    await settings.getByRole('radiogroup', { name: '배경 움직임 단계' }).getByRole('radio', { name: '정지' }).click();
    await settings.getByRole('switch', { name: '전장 길·받침 고대비 윤곽선' }).click();
    await settings.getByRole('button', { name: '닫기' }).click();
    dialog = await openGuide(page);
    await openChapter(dialog, 1);
    const canvas = dialog.locator('canvas');
    await expect(canvas).toHaveAttribute('data-animate', 'false');
    await expect(canvas).toHaveAttribute('data-contrast', 'true');
    await openChapter(dialog, 3);
    await expect(dialog.locator('canvas')).toHaveAttribute('data-contrast', 'true');
  });
});

test('기본 설명서(R6) 대형 풀인터랙티브 5장 — 실전 4대 바이옴·라이브 퀴즈·타워 샌드박스·단축키·3D 적 쇼케이스 및 반응형·axe·스타일 전수', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.setViewportSize({ width: 1440, height: 900 });
  // 크기·대비를 전환 도중이 아닌 정지 상태에서 잰다. 기기(OS) 줄이기는 따르지 않으므로(2026-12-14) 설정 '정지'로 고정한다.
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('vocabulary-td.settings', JSON.stringify({ motionMode: 'minimal', reducedMotion: true, motionCustomized: true }));
  });
  await page.reload();
  const dialog = await openGuide(page);

  // 대형 모달 크기 확인 (기존 860×580 대비 대폭 확장)
  const boxDesktop = (await dialog.boundingBox())!;
  expect(boxDesktop.width).toBeGreaterThanOrEqual(1000);
  expect(boxDesktop.height).toBeGreaterThanOrEqual(640);

  // 1장: 실전 15×9 전장 캔버스 + 4대 학년 지형 전환기 + 4박 시연
  const flowCanvas = dialog.locator('[data-chapter="1"] canvas');
  await expect(flowCanvas).toBeVisible();
  await expect(flowCanvas).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
  await dialog.getByRole('radiogroup', { name: '학년별 전장 지형 선택' }).getByRole('radio', { name: '5학년' }).click();
  await expect(dialog).toContainText('황토 단층 분지');
  await dialog.getByRole('radio', { name: '2. 설치' }).click();
  await expect(dialog).toContainText(/빈 받침에 타워를 놓아요.*레일 포탑/);
  expect(await axe(page), 'R6 1장 axe').toEqual([]);
  expect(await styleIssues(dialog), 'R6 1장 스타일').toEqual([]);
  await page.screenshot({ path: 'test-results/shots/r6-guide-ch1-desktop.png' });

  // 2장: 라이브 어휘 퀴즈 체험 + 연속 정답 게이지
  await dialog.getByRole('tab', { name: '2. 문제와 골드' }).click();
  await expect(dialog).toContainText('직접 풀어 보기');
  const quizGroup = dialog.getByRole('group', { name: '어휘 문제 체험 보기' });
  await quizGroup.getByRole('button').first().click();
  await expect(dialog).toContainText('정답 ·');
  await dialog.getByRole('button', { name: '모르겠어요 (감점 0점)' }).click();
  await expect(dialog).toContainText('오답 노트 자동 기록');
  expect(await axe(page), 'R6 2장 axe').toEqual([]);
  expect(await styleIssues(dialog), 'R6 2장 스타일').toEqual([]);
  await page.screenshot({ path: 'test-results/shots/r6-guide-ch2-desktop.png' });

  // 3장: 타워 6종 실전 맵 샌드박스 + 20단계 진화 + 판매 체험
  await dialog.getByRole('tab', { name: '3. 타워 놓기와 진화' }).click();
  const towers = dialog.getByRole('radiogroup', { name: '타워 종류' });
  await expect(towers.getByRole('radio')).toHaveText(['레일 포탑', '곡사 포대', '냉각 중계탑', '프리즘 탑', '드론 격납고', '방벽 기지']);
  await expect(dialog).toContainText('최대 20단계');
  const sandboxCanvas = dialog.locator('[data-chapter="3"] canvas');
  await expect(sandboxCanvas).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
  const weapons = dialog.getByRole('list', { name: '무기 단계' });
  await expect(weapons.getByRole('listitem')).toHaveText([
    /1단계 · 무기 1.*단포신/, /6단계 · 무기 2.*쌍포신/, /12단계 · 무기 3.*삼연장/, /18단계 · 무기 4.*가속 고리/,
  ]);
  await dialog.getByRole('radiogroup', { name: '타워 강화 단계 체험' }).getByRole('radio', { name: '18단계' }).click();
  await expect(dialog).toContainText('금테 완성');
  await dialog.getByRole('button', { name: /판매 \+/ }).click();
  await expect(dialog).toContainText('환급');
  await towers.getByRole('radio', { name: '곡사 포대' }).click();
  await expect(weapons).toContainText('최대');
  expect(await axe(page), 'R6 3장 axe').toEqual([]);
  expect(await styleIssues(dialog), 'R6 3장 스타일').toEqual([]);
  await page.screenshot({ path: 'test-results/shots/r6-guide-ch3-desktop.png' });

  // 4장: 4대 지형 프리뷰 + 난이도 비교 + 실전 단축키 체험
  await dialog.getByRole('tab', { name: '4. 시작과 끝내기' }).click();
  await dialog.getByRole('radiogroup', { name: '난이도별 성문·골드·낱말 범위' }).getByRole('radio', { name: '어려움', exact: true }).click();
  await expect(dialog.locator('[data-readout]')).toContainText('속담·관용구·방언');
  await dialog.getByRole('group', { name: '전장 조작 단축키' }).getByRole('button', { name: /M키/ }).click();
  await expect(dialog).toContainText('소리를 켜거나 끌 수 있어요');
  expect(await axe(page), 'R6 4장 axe').toEqual([]);
  expect(await styleIssues(dialog), 'R6 4장 스타일').toEqual([]);
  await page.screenshot({ path: 'test-results/shots/r6-guide-ch4-desktop.png' });

  // 5장: 적 5계열 3D 보행 쇼케이스 + 대응 타워 + 해금/보물 타임라인
  await dialog.getByRole('tab', { name: '5. 적 종류와 보상' }).click();
  const species = dialog.getByRole('radiogroup', { name: '적 종류' });
  await expect(species.getByRole('radio')).toHaveText(['숲 엘프', '철갑 인간', '기계 군단', '군체 벌레', '바위 거인']);
  await species.getByRole('radio', { name: '바위 거인' }).click();
  await expect(dialog).toContainText('바위 거인 · 20개체');
  await expect(dialog).toContainText('체력을 회복해요');
  await dialog.getByRole('button', { name: /다른 보물 보기/ }).click();
  await expect(dialog).toContainText('2/12');
  expect(await axe(page), 'R6 5장 axe').toEqual([]);
  expect(await styleIssues(dialog), 'R6 5장 스타일').toEqual([]);
  await page.screenshot({ path: 'test-results/shots/r6-guide-ch5-desktop.png' });

  // 야간 테마 실제 전환(홈 테마 버튼 클릭) 후 1장 캡처 및 야간 지형/스타일 확인
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.locator('#themeToggleBtn').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const darkDialog = await openGuide(page);
  await expect(darkDialog.locator('[data-chapter="1"] canvas')).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
  // 기기 움직임 줄이기를 따르지 않으므로(2026-12-14) 테마 색 전환이 끝난 뒤에 대비를 잰다.
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  expect(await axe(page), 'R6 야간 axe').toEqual([]);
  await page.screenshot({ path: 'test-results/shots/r6-guide-ch1-dark.png' });
  await page.keyboard.press('Escape');
  await page.locator('#themeToggleBtn').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const lightDialog = await openGuide(page);

  // 크롬북 1366×650: 1~5장 가로 넘침·13px·44px 하한 확인
  await page.setViewportSize({ width: 1366, height: 650 });
  for (const name of ['1. 한 판 흐름', '2. 문제와 골드', '3. 타워 놓기와 진화', '4. 시작과 끝내기', '5. 적 종류와 보상']) {
    await lightDialog.getByRole('tab', { name }).click();
    const fit = await fitAudit(lightDialog);
    expect(fit.hOverflow, `크롬북 ${name} 가로 넘침`).toBe(0);
    expect(fit.small, `크롬북 ${name} 13px 미만`).toEqual([]);
    expect(fit.tiny, `크롬북 ${name} 44px 미만`).toEqual([]);
  }
  await page.screenshot({ path: 'test-results/shots/r6-guide-chromebook.png' });

  // 모바일 390×844: 가로 넘침 0 확인
  await page.setViewportSize({ width: 390, height: 844 });
  await lightDialog.getByRole('tab', { name: '3. 타워 놓기와 진화' }).click();
  expect((await fitAudit(lightDialog)).hOverflow, '모바일 3장 가로 넘침').toBe(0);
  await page.screenshot({ path: 'test-results/shots/r6-guide-mobile.png' });
  expect(errors).toEqual([]);
});
