import { expect, test, type Locator, type Page } from './tower-browser';

async function seedCleanHome(page: Page) {
  await page.goto('/');
  await page.evaluate(() => {
    indexedDB.deleteDatabase('vocabulary-td');
    localStorage.clear();
    localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecordsAsked: true, soundOn: false }));
  });
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
}

/** 텍스트 노드 줄바꿈 개수를 잰다(1이면 단일 줄, 2 이상이면 줄바꿈 발생). */
async function textLineCount(locator: Locator): Promise<number> {
  return locator.evaluate(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let maxRects = 0;
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (!node.textContent?.trim()) continue;
      if (node.parentElement?.closest('.sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter(r => r.width > 0.5 && r.height > 0.5);
      // 미세 부동소수점 y 차이를 같은 줄로 묶기 위해 상단 좌표 반올림 비교
      const distinctYs = new Set(rects.map(r => Math.round(r.top / 4)));
      maxRects = Math.max(maxRects, distinctYs.size);
    }
    return maxRects;
  });
}

async function docOverflow(page: Page) {
  return page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));
}

async function startRunFromHome(page: Page, nickname = '반응형검증') {
  const nick = page.locator('#landingNickInput');
  await nick.fill(nickname);
  await page.locator('#newGameBtn').click();
  await expect(page.getByRole('region', { name: '어휘 문제' })).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

test.describe('모바일·태블릿 전 구간 반응형 검증', () => {
  test('홈·교실 QR·전체 랭킹·사용 설명서: 스마트폰(360/390) 및 태블릿(768/1024) 단일 줄·터치·가로 넘침 0', async ({ page }) => {
    test.setTimeout(120_000);
    await seedCleanHome(page);

    for (const vp of [
      { width: 360, height: 740 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(vp);
      const overflowHome = await docOverflow(page);
      expect(overflowHome.x, `홈 ${vp.width}x${vp.height} 가로 넘침`).toBeLessThanOrEqual(0);

      // iOS 자동 줌 차단: 닉네임 입력창 font-size >= 16px
      const nickFontSize = await page.locator('#landingNickInput').evaluate(el => Number.parseFloat(getComputedStyle(el).fontSize));
      expect(nickFontSize, `${vp.width}x${vp.height} 닉네임 fontSize >= 16px`).toBeGreaterThanOrEqual(16);

      // 1. 교실 QR 모달: 난이도 5종 모두 1줄 & 넘침 0
      await page.getByRole('button', { name: '교실 QR', exact: true }).click();
      const qrDialog = page.getByRole('dialog', { name: '교실 입장 QR · 주소' });
      await expect(qrDialog).toBeVisible();
      const qrRadios = qrDialog.getByRole('radiogroup', { name: '입장 난이도' }).getByRole('radio');
      await expect(qrRadios).toHaveCount(5);
      for (let i = 0; i < 5; i++) {
        const r = qrRadios.nth(i);
        expect(await textLineCount(r), `QR 난이도[${i}] ${vp.width} 단일 줄`).toBe(1);
        const box = (await r.boundingBox())!;
        expect(box.height, `QR 난이도[${i}] ${vp.width} 높이 >= 44px`).toBeGreaterThanOrEqual(44);
      }
      expect((await docOverflow(page)).x, `QR ${vp.width} 가로 넘침`).toBeLessThanOrEqual(0);
      await qrDialog.getByRole('button', { name: '닫기' }).click();
      await expect(qrDialog).toHaveCount(0);

      // 2. 전체 랭킹 모달: 학년 5종 + 난이도 5종 모두 1줄 & 44px 이상
      await page.locator('#openRankingModalBtn').click();
      const rankDialog = page.getByRole('dialog', { name: '전체 랭킹 (상위 100위)' });
      await expect(rankDialog).toBeVisible();
      for (const groupName of ['상세 학년 범위', '상세 난이도 범위']) {
        const radios = rankDialog.getByRole('radiogroup', { name: groupName }).getByRole('radio');
        const count = await radios.count();
        for (let i = 0; i < count; i++) {
          const r = radios.nth(i);
          expect(await textLineCount(r), `랭킹 ${groupName}[${i}] ${vp.width} 단일 줄`).toBe(1);
          const box = (await r.boundingBox())!;
          expect(Math.min(box.width, box.height), `랭킹 ${groupName}[${i}] ${vp.width} 터치 >= 44`).toBeGreaterThanOrEqual(43.5);
        }
      }
      expect((await docOverflow(page)).x, `랭킹 ${vp.width} 가로 넘침`).toBeLessThanOrEqual(0);
      await rankDialog.getByRole('button', { name: '닫기' }).click();
      await expect(rankDialog).toHaveCount(0);

      // 3. 사용 설명서 모달: 상단 5장 탭 단일 줄 & hOverflow === 0
      // 머리띠 단추(#guideBtn)와 바닥글 링크 두 곳에 같은 이름이 있어 머리띠 단추를 누른다.
      await page.locator('#guideBtn').click();
      const guideDialog = page.getByRole('dialog', { name: '사용 설명서' });
      await expect(guideDialog).toBeVisible();
      const tabs = guideDialog.getByRole('tablist', { name: '설명서 장 선택' }).getByRole('tab');
      await expect(tabs).toHaveCount(5);
      for (let i = 0; i < 5; i++) {
        const t = tabs.nth(i);
        expect(await textLineCount(t), `설명서 탭[${i}] ${vp.width} 단일 줄`).toBe(1);
        const box = (await t.boundingBox())!;
        expect(box.height, `설명서 탭[${i}] ${vp.width} 높이 >= 44`).toBeGreaterThanOrEqual(44);
      }
      await tabs.nth(4).click();
      const speciesRadios = guideDialog.getByRole('radiogroup', { name: '적 종류' }).getByRole('radio');
      await expect(speciesRadios).toHaveCount(5);
      const guideHOverflow = await guideDialog.evaluate(root => {
        const wide = [root, ...root.querySelectorAll<HTMLElement>('*')].filter(
          el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible' && !el.classList.contains('sr-only'),
        );
        return wide.length;
      });
      expect(guideHOverflow, `설명서 ${vp.width} hOverflow`).toBe(0);
      await guideDialog.getByRole('button', { name: '닫기' }).click();
      await expect(guideDialog).toHaveCount(0);
    }
  });

  test('짧은 가로 홈(667×375 · 844×390): 새 게임 CTA 첫 화면 노출 및 모달 이중 스크롤 0', async ({ page }) => {
    await seedCleanHome(page);
    for (const vp of [{ width: 667, height: 375 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(vp);
      const ov = await docOverflow(page);
      expect(ov.x, `짧은 가로 홈 ${vp.width}x${vp.height} 가로 넘침`).toBeLessThanOrEqual(0);
      const ctaBox = (await page.locator('#newGameBtn').boundingBox())!;
      expect(ctaBox.y + ctaBox.height, `짧은 가로 홈 ${vp.width}x${vp.height} 새 게임 첫 화면 수납`).toBeLessThanOrEqual(vp.height);

      // 랭킹 모달 이중 스크롤 0 확인
      await page.locator('#openRankingModalBtn').click();
      const rankDialog = page.getByRole('dialog', { name: '전체 랭킹 (상위 100위)' });
      await expect(rankDialog).toBeVisible();
      const nestedScrolls = await rankDialog.evaluate(root => {
        const owners = [root, ...root.querySelectorAll<HTMLElement>('*')].filter(el => {
          const cs = getComputedStyle(el);
          return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 2;
        });
        return owners.filter(s => owners.some(o => o !== s && o.contains(s))).length;
      });
      expect(nestedScrolls, `짧은 가로 랭킹 ${vp.width} 이중 스크롤 0`).toBe(0);
      await rankDialog.getByRole('button', { name: '닫기' }).click();
    }
  });

  test('전투 휴대폰 세로(360×740 · 375×667): HUD 성문 아이콘·웨이브 비겹침, 문제판 stacked-header 제출 흔들림 0', async ({ page }) => {
    test.setTimeout(120_000);
    for (const vp of [{ width: 360, height: 740 }, { width: 375, height: 667 }]) {
      await page.setViewportSize(vp);
      await seedCleanHome(page);
      await startRunFromHome(page, `모바일${vp.width}`);

      const ov = await docOverflow(page);
      expect(ov.x, `전투 ${vp.width}x${vp.height} 가로 넘침`).toBeLessThanOrEqual(0);

      const hudAudit = await page.getByRole('region', { name: '전투 상태' }).evaluate(hud => {
        const meterIcon = hud.querySelector('[role="meter"] > :is(img, svg)')?.getBoundingClientRect();
        const meterBox = hud.querySelector('[role="meter"]')?.getBoundingClientRect();
        const gold = hud.querySelector('[aria-label^="골드"]')?.getBoundingClientRect();
        const wave = hud.querySelector('[aria-label^="웨이브"]')?.getBoundingClientRect();
        const pauseBtn = hud.querySelector('button[aria-label="일시정지"]')?.getBoundingClientRect();
        return {
          meterIconW: meterIcon?.width ?? 0,
          meterIconH: meterIcon?.height ?? 0,
          meterRight: meterBox?.right ?? 0,
          waveLeft: wave?.left ?? 0,
          waveRight: wave?.right ?? 0,
          pauseLeft: pauseBtn?.left ?? 9999,
          goldBottom: gold?.bottom ?? 0,
        };
      });
      expect(hudAudit.meterIconW, `${vp.width} 성문 아이콘 폭 >= 14px`).toBeGreaterThanOrEqual(14);
      expect(hudAudit.meterIconH, `${vp.width} 성문 아이콘 높이 >= 14px`).toBeGreaterThanOrEqual(14);
      expect(hudAudit.meterRight, `${vp.width} 성문과 웨이브 비겹침`).toBeLessThanOrEqual(hudAudit.waveLeft + 0.5);
      expect(hudAudit.waveRight, `${vp.width} 웨이브와 일시정지 비겹침`).toBeLessThanOrEqual(hudAudit.pauseLeft + 0.5);

      const panel = page.getByRole('region', { name: '어휘 문제' });
      await expect(panel.locator('[aria-label^="연속 정답"]')).toHaveCount(1);
      await expect(panel).toHaveAttribute('data-stacked-header', 'true');

      const snap = () => panel.evaluate(el => {
        const pr = el.getBoundingClientRect();
        const opts = [...el.querySelectorAll('[role="group"][aria-label="보기"] > button')].map(b => {
          const r = b.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height };
        });
        return { panel: { x: pr.x, y: pr.y, w: pr.width, h: pr.height }, opts };
      });
      const before = await snap();
      await panel.getByRole('button', { name: '모르겠어요' }).click();
      await expect(panel.locator('[data-explain]')).toBeVisible();
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const after = await snap();

      expect(Math.abs(after.panel.h - before.panel.h), `${vp.width} 제출 후 패널 높이 고정`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(after.panel.y - before.panel.y), `${vp.width} 제출 후 패널 y 고정`).toBeLessThanOrEqual(0.5);
      for (let i = 0; i < 4; i++) {
        const b = before.opts[i]!;
        const a = after.opts[i]!;
        const d = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h));
        expect(d, `${vp.width} 보기[${i}] 이동 0`).toBeLessThanOrEqual(0.5);
      }
    }
  });

  test('전투·일시정지 짧은 가로(667×375 · 844×390): 보기·해설 뷰포트 수납, 레일 비겹침, 일시정지 무잘림', async ({ page }) => {
    test.setTimeout(120_000);
    for (const vp of [{ width: 667, height: 375 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(vp);
      await seedCleanHome(page);
      await startRunFromHome(page, `가로${vp.width}`);

      await expect(page.locator('main[data-short-landscape="true"]')).toHaveCount(1);
      const ov = await docOverflow(page);
      expect(ov.x, `짧은 가로 ${vp.width}x${vp.height} 가로 넘침`).toBeLessThanOrEqual(0);
      expect(ov.y, `짧은 가로 ${vp.width}x${vp.height} 세로 넘침`).toBeLessThanOrEqual(0);

      // M-L 2열 풀블리드: 좌(전장+무기고 독) · 우(명판+문제판) 비겹침 + 보기 4개 뷰포트 안 수납
      const battleBoxes = await page.evaluate(() => {
        const field = document.querySelector('canvas')!.getBoundingClientRect();
        const armory = document.querySelector('[role="listbox"][aria-label="타워 칸"]')!.getBoundingClientRect();
        const rightCol = document.querySelector('aside[aria-label="타워 관리"]')!.getBoundingClientRect();
        const hud = document.querySelector('section[aria-label="전투 상태"]')!.getBoundingClientRect();
        const panel = document.querySelector('section[aria-label="어휘 문제"]')!.getBoundingClientRect();
        const optBottoms = [...document.querySelectorAll('section[aria-label="어휘 문제"] [role="group"][aria-label="보기"] > button')]
          .map(b => b.getBoundingClientRect().bottom);
        return {
          fieldRight: field.right,
          fieldBottom: field.bottom,
          armoryTop: armory.top,
          armoryRight: armory.right,
          rightColLeft: rightCol.left,
          hudBottom: hud.bottom,
          panelTop: panel.top,
          maxOptBottom: Math.max(...optBottoms),
        };
      });
      expect(battleBoxes.fieldRight, `${vp.width} 전장이 우측 열과 겹치지 않음`).toBeLessThanOrEqual(battleBoxes.rightColLeft + 1);
      expect(battleBoxes.armoryRight, `${vp.width} 무기고 독이 우측 열과 겹치지 않음`).toBeLessThanOrEqual(battleBoxes.rightColLeft + 1);
      expect(battleBoxes.fieldBottom, `${vp.width} 전장과 하단 무기고 비겹침`).toBeLessThanOrEqual(battleBoxes.armoryTop + 1);
      expect(battleBoxes.hudBottom, `${vp.width} 우측 명판과 문제판 비겹침`).toBeLessThanOrEqual(battleBoxes.panelTop + 1);
      expect(battleBoxes.maxOptBottom, `${vp.width} 보기 4개 모두 뷰포트 안`).toBeLessThanOrEqual(vp.height + 0.5);

      // 오답 해설이 문제판 안에 수납되고 뷰포트를 넘지 않음
      const panel = page.getByRole('region', { name: '어휘 문제' });
      await panel.getByRole('button', { name: '모르겠어요' }).click();
      const explainBoxEl = panel.getByRole('region', { name: '문제 해설' });
      await expect(explainBoxEl).toBeVisible();
      const explainAudit = await page.evaluate(() => {
        const main = document.querySelector('main')!.getBoundingClientRect();
        const box = document.querySelector('section[aria-label="어휘 문제"] [role="region"][aria-label="문제 해설"]')!.getBoundingClientRect();
        const nextBtn = document.querySelector('section[aria-label="어휘 문제"] [role="region"][aria-label="문제 해설"] button')!.getBoundingClientRect();
        return {
          inMainX: box.left >= main.left - 1 && box.right <= main.right + 1,
          bottom: box.bottom,
          nextBottom: nextBtn.bottom,
        };
      });
      expect(explainAudit.inMainX, `${vp.width} 해설 가로 수납`).toBe(true);
      expect(explainAudit.bottom, `${vp.width} 해설 하단 뷰포트 안`).toBeLessThanOrEqual(vp.height + 0.5);
      expect(explainAudit.nextBottom, `${vp.width} 다음 문제 버튼 뷰포트 안`).toBeLessThanOrEqual(vp.height + 0.5);

      // 일시정지 모달 무잘림 검증
      await page.getByRole('button', { name: '일시정지' }).first().click();
      const pauseDialog = page.getByRole('dialog');
      await expect(pauseDialog).toBeVisible();
      const pauseAudit = await pauseDialog.evaluate(root => {
        const fr = root.getBoundingClientRect();
        const items = [...root.querySelectorAll('button, dt, dd')].map(el => {
          const r = el.getBoundingClientRect();
          return {
            text: el.textContent?.trim().slice(0, 12) ?? '',
            outside: r.width > 1 && r.height > 1 && (r.bottom > fr.bottom + 1 || r.top < fr.top - 1 || r.right > fr.right + 1 || r.left < fr.left - 1),
          };
        }).filter(x => x.outside);
        let minTouch = Infinity;
        for (const btn of root.querySelectorAll('button')) {
          const r = btn.getBoundingClientRect();
          if (r.width > 1 && r.height > 1) minTouch = Math.min(minTouch, r.width, r.height);
        }
        return {
          docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
          docOverflowY: document.documentElement.scrollHeight - window.innerHeight,
          outsideItems: items,
          minTouch,
        };
      });
      expect(pauseAudit.docOverflowX, `${vp.width} 일시정지 가로 넘침`).toBeLessThanOrEqual(0);
      expect(pauseAudit.docOverflowY, `${vp.width} 일시정지 세로 넘침`).toBeLessThanOrEqual(0);
      expect(pauseAudit.outsideItems, `${vp.width} 일시정지 잘린 항목 0`).toEqual([]);
      expect(pauseAudit.minTouch, `${vp.width} 일시정지 최소 터치 >= 43.5`).toBeGreaterThanOrEqual(43.5);
    }
  });

  test('결과 화면·오답 노트(360×740 · 768×1024): 결과 요약 3열 유지, 오답 노트 복습 우선 단일 줄', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 360, height: 740 });
    await seedCleanHome(page);
    await startRunFromHome(page, '결과노트검증');

    await page.getByRole('region', { name: '어휘 문제' }).getByRole('button', { name: '모르겠어요' }).click();
    await page.getByRole('button', { name: '일시정지' }).first().click();
    const pauseDialog = page.getByRole('dialog');
    await pauseDialog.getByRole('button', { name: '이번 판 끝내기' }).click();
    await pauseDialog.getByRole('button', { name: '끝내기', exact: true }).click();
    await expect(page.getByRole('button', { name: '다시 하기' })).toBeVisible({ timeout: 15_000 });

    // 360×740 결과 화면: 전장 성취 요약 3열(동일 행 y) + 가로 넘침 0
    expect((await docOverflow(page)).x, '360×740 결과 가로 넘침').toBeLessThanOrEqual(0);
    const stripTops = await page.getByRole('list', { name: '전장 성취 요약' }).evaluate(ul =>
      [...ul.children].map(li => li.getBoundingClientRect().top),
    );
    expect(stripTops).toHaveLength(3);
    expect(Math.max(...stripTops) - Math.min(...stripTops), '360×740 결과 성취 요약 3열 1행').toBeLessThanOrEqual(2);

    // 오답 노트 진입 → 360×740 및 768×1024에서 '복습 우선' 1줄 유지
    await page.getByRole('button', { name: '노트 보기' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '오답 노트' })).toBeVisible();

    for (const vp of [{ width: 360, height: 740 }, { width: 768, height: 1024 }]) {
      await page.setViewportSize(vp);
      expect((await docOverflow(page)).x, `오답 노트 ${vp.width}x${vp.height} 가로 넘침`).toBeLessThanOrEqual(0);
      const priorityBtn = page.getByRole('radiogroup', { name: '정렬 방식' }).getByRole('radio', { name: '복습 우선' });
      expect(await textLineCount(priorityBtn), `오답 노트 ${vp.width}x${vp.height} '복습 우선' 1줄`).toBe(1);
    }
  });
});
