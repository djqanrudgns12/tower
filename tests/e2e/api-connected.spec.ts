import { readFileSync } from 'node:fs';
import { expect, test } from './tower-browser';
import type { RunAnswer, RunRecord, QuestionHistory } from '../../src/persistence/db';
import { projectField, r6Overview } from '../../src/game/r6/mapProjection';
import maps from '../../docs/contracts/maps.candidate.v0.4.json' with { type: 'json' };

/**
 * 단계 5: 앱이 로컬 기록·랭킹 서버(server/, wrangler dev)에 붙었을 때. 평소 e2e(서버 없는 모드)에서는 건너뛴다.
 * 로컬 전용 DB·서버를 함께 준비: resource-guard run --profile test -- npm run test:api-connected
 * 이미 준비한 로컬 서버: E2E_PORT=5199 VITE_API_BASE=http://127.0.0.1:8799 E2E_API_BASE=http://127.0.0.1:8799
 *   npx playwright test tests/e2e/api-connected.spec.ts --workers=1
 */
const apiBase = process.env.E2E_API_BASE;

test.describe('새 서버 연결 모드', () => {
  test.skip(!apiBase, 'E2E_API_BASE(로컬 wrangler dev 주소)가 있을 때만 돈다');

  test('별도 동의 설정 없이도 기기 발급 → 홈 방문 → 랭킹을 새 서버로 보내고 홈 지표가 서버 값으로 바뀐다', async ({ page }) => {
    const calls: string[] = [];
    page.on('response', response => {
      if (!response.url().startsWith(apiBase!) || response.request().method() === 'OPTIONS') return;
      calls.push(`${response.request().method()} ${new URL(response.url()).pathname} ${response.status()}`);
    });
    await page.goto('/');
    await expect.poll(() => calls, { timeout: 20_000 }).toEqual(expect.arrayContaining([
      'POST /v1/device 200', 'POST /v1/lobby-visit 200', 'GET /v1/leaderboard 200',
    ]));
    const summary = page.getByLabel('내 순위 요약');
    // 서버에 붙으면 현황판(6b6ae6ee 중계 기록판)에 최근 5분 접속 기기 수와 오늘·누적 방문자·플레이 수가 표시된다.
    await expect(summary).not.toContainText('오프라인');
    const live = summary.getByRole('region', { name: '접속·플레이 현황' });
    await expect(live.getByRole('table')).toHaveAccessibleName(/^지금 \d+명 접속 중/);
    await expect(live.getByRole('row', { name: /^방문자 \d+ 명 \d+ 명$/ })).toBeVisible();
    await expect(live.getByRole('button', { name: /^접속·플레이 현황 새로고침/ })).toBeVisible();
    const device = await page.evaluate(base => localStorage.getItem(`vocabulary-td.device:${base}`), apiBase!);
    expect(JSON.parse(device ?? 'null')).toMatchObject({ deviceId: expect.any(String), token: expect.stringMatching(/^v1\./) });

    // 다시 열면 저장한 기기 토큰을 다시 쓴다(발급은 한 번).
    calls.length = 0;
    await page.reload();
    await expect.poll(() => calls, { timeout: 20_000 }).toEqual(expect.arrayContaining(['POST /v1/lobby-visit 200']));
    expect(calls).not.toContain('POST /v1/device 200');
  });

  // 3학년도 자기 학년 공개 1,000개를 넘겨(CR-1000) 같은 재채점 경로를 확인한다.
  for (const grade of [3, 4, 5, 6]) {
    test(`${grade}학년: 첫 웨이브 완료 → 판 종료 → 실제 서버 재채점과 전역 풀이 이력 저장`, async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      const bank = JSON.parse(readFileSync(new URL(`../../src/content/questions/grade${grade}.json`, import.meta.url), 'utf8')) as {
        bankVersion: string;
        questions: { id: string; revision: number; stem: string; correctOptionId: string; options: { id: string; text: string }[] }[];
      };
      const answerByOptions = new Map<string, Set<string>>();
      for (const q of bank.questions) {
        const key = q.options.map(o => o.text).sort().join('|');
        const answers = answerByOptions.get(key) ?? new Set<string>();
        answers.add(q.options.find(o => o.id === q.correctOptionId)!.text);
        answerByOptions.set(key, answers);
      }
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(String(error)));
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript(() => localStorage.setItem('vocabulary-td.settings', JSON.stringify({ shareRecords: true, soundOn: false })));
      await page.goto('/');
      await page.getByRole('textbox', { name: '닉네임' }).fill(`서버검수${grade}`);
      await page.getByRole('combobox', { name: '학년', exact: true }).click();
      await page.locator(`[role="listbox"][aria-label="학년"] [role="option"][data-value="${grade}"]`).click();
      await page.getByRole('combobox', { name: '난이도', exact: true }).click();
      await page.locator('[role="listbox"][aria-label="난이도"] [role="option"][data-value="Normal"]').click();
      const start = page.getByRole('button', { name: '새로 시작', exact: true });
      await expect(start).not.toHaveAttribute('aria-disabled', 'true');
      const started = page.waitForResponse(r => r.url() === `${apiBase}/v1/runs/start` && r.request().method() === 'POST');
      await start.click();
      expect((await started).status()).toBe(200);
      const panel = page.getByRole('region', { name: '어휘 문제' });
      const answerVisible = async () => {
        const texts = await panel.locator('[data-option-text]').allTextContents();
        const key = texts.sort().join('|');
        let answers = [...(answerByOptions.get(key) ?? [])];
        if (answers.length > 1) {
          // 유의어/반의어 문항처럼 같은 보기라도 질문에 따라 정답이 달라질 수 있다.
          const normalize = (text: string) => text.replace(/\(\s+\)/g, '').replace(/\s+/g, '');
          const stem = normalize(await panel.locator('p').first().locator(':scope > span').last().innerText());
          answers = [...new Set(bank.questions.filter(q => q.options.map(o => o.text).sort().join('|') === key && normalize(q.stem) === stem)
            .map(q => q.options.find(o => o.id === q.correctOptionId)!.text))];
        }
        expect(answers, '현재 공개 은행에서 보기의 정답을 하나로 찾는다').toHaveLength(1);
        const choice = panel.getByRole('button').filter({ has: page.locator('[data-option-text]', { hasText: new RegExp(`^${answers[0]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
        await choice.click();
        await expect(choice).toHaveAttribute('data-state', 'correct');
      };
      for (let i = 1; i <= 5; i++) {
        await expect(page.getByRole('img', { name: `준비 ${i}/5` })).toBeVisible();
        await answerVisible();
      }
      await expect(page.getByRole('button', { name: '전투 시작' })).toBeVisible();
      const isR6 = await page.locator('main[data-r6]').count() > 0;
      const map = isR6 ? maps.maps.find(m => m.id === 'garden_u')! : maps.maps.find(m => m.grade === grade)!;
      // 길에 오래 닿는 중앙 자리 세 곳에 실제 조작으로 설치한다. 게임 상태·시계·서버 응답을 주입하지 않는다.
      const slots = map.slots.filter(s => s.y >= 2 && s.y <= 6).sort((a, b) => {
        const coverage = (slot: { x: number; y: number }) => map.pathCells.filter(c => Math.hypot(c[0]! - slot.x, c[1]! - slot.y) <= 2.5).length;
        return coverage(b) - coverage(a);
      }).slice(0, 3);
      for (const [index, slot] of slots.entries()) {
        const starterTower = page.getByRole('listbox', { name: '타워 칸' }).getByRole('option', { name: /레일 포탑|궁수탑/ });
        if (await starterTower.getAttribute('aria-selected') !== 'true') await starterTower.click();
        const box = (await page.locator('canvas').boundingBox())!;
        if (isR6) {
          const p = projectField((slot.x + 0.5) * 64, (slot.y + 0.5) * 64);
          const fit = Math.min(box.width / r6Overview.width, box.height / r6Overview.height);
          const viewW = box.width / fit;
          const viewH = box.height / fit;
          const viewX = r6Overview.x + r6Overview.width / 2 - viewW / 2;
          const viewY = r6Overview.y + r6Overview.height / 2 - viewH / 2;
          await page.mouse.click(box.x + (p.x - viewX) * fit, box.y + (p.y - viewY) * fit);
        } else {
          const cell = box.width / map.gridWidth;
          await page.mouse.click(box.x + (slot.x + 0.5) * cell, box.y + (slot.y + 0.5) * cell);
        }
        await expect(page.getByRole('application', { name: new RegExp(`타워 ${index + 1}개`) })).toBeVisible();
      }
      await page.getByRole('button', { name: '전투 시작' }).click();
      // 전투 중에도 실제 정답 입력. 웨이브가 끝나면 마무리 답안을 처리한 뒤 2웨이브 준비로 넘어간다.
      const deadline = Date.now() + 100_000;
      while (!(await page.getByRole('img', { name: '준비 1/2' }).isVisible()) && Date.now() < deadline) {
        const first = panel.getByRole('group', { name: '보기' }).getByRole('button').first();
        if (await first.isVisible() && await first.isEnabled()) await answerVisible();
        await page.waitForTimeout(1100);
      }
      await expect(page.getByRole('img', { name: '준비 1/2' })).toBeVisible();
      await page.getByRole('button', { name: '일시정지' }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: '이번 판 끝내기' }).click();
      const submitted = page.waitForResponse(r => r.url() === `${apiBase}/v1/runs/submit` && r.request().method() === 'POST', { timeout: 20_000 });
      await page.getByRole('dialog').getByRole('button', { name: '끝내기', exact: true }).click();
      const response = await submitted;
      const result = await response.json();
      expect(result).toEqual({ ok: true, status: 'recorded', verificationLevel: 'question_regraded_combat_bounded' });
      expect(response.status()).toBe(200);
      const claim = response.request().postDataJSON();
      expect(claim).toMatchObject({ p_grade: grade, p_difficulty: 'Normal', p_completed_wave: 1, p_ended_at_wave: 2,
        p_bank_version: bank.bankVersion, p_map_id: map.id, p_content_mode: 'published', p_wrong: 0, p_skipped: 0 });
      const answers = claim.p_answers as RunAnswer[];
      expect(answers.filter(a => a.phase === 'prep' && a.wave === 1)).toHaveLength(5);
      expect(answers.filter(a => a.phase === 'battle').length).toBeGreaterThan(0);
      expect(new Set(answers.map(a => a.questionId)).size).toBe(answers.length);
      for (const a of answers) {
        const question = bank.questions.find(q => q.id === a.questionId && q.revision === a.revision);
        expect(question?.correctOptionId).toBe(a.choice);
      }
      const stored = await page.evaluate(() => new Promise<{ records: RunRecord[]; history: QuestionHistory[] }>((resolve, reject) => {
        const open = indexedDB.open('vocabulary-td');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['records', 'questionHistory'], 'readonly');
          const records = tx.objectStore('records').getAll();
          const history = tx.objectStore('questionHistory').getAll();
          tx.oncomplete = () => { db.close(); resolve({ records: records.result, history: history.result }); };
          tx.onerror = () => { db.close(); reject(tx.error); };
        };
      }));
      expect(stored.records).toHaveLength(1);
      expect(stored.records[0]).toMatchObject({ runId: claim.p_run_id, grade, completedWave: 1, bankVersion: bank.bankVersion, answers });
      expect(stored.history.map(q => q.questionId).sort()).toEqual(answers.map(a => a.questionId).sort());
      await expect.poll(() => page.evaluate(() => new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('vocabulary-td');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('syncQueue', 'readonly');
          const pending = tx.objectStore('syncQueue').count();
          tx.oncomplete = () => { db.close(); resolve(pending.result); };
          tx.onerror = () => { db.close(); reject(tx.error); };
        };
      }))).toBe(0);
      expect(errors).toEqual([]);
      await testInfo.attach(`grade-${grade}-regraded`, { contentType: 'application/json', body: JSON.stringify({
        grade, bankVersion: bank.bankVersion, mapId: map.id, completedWave: claim.p_completed_wave,
        answers: answers.length, activeTicks: claim.p_active_ticks, result, history: stored.history.length,
      }) });
    });
  }

  test('1웨이브도 못 지킨 판은 새로고침·탭 닫기·끝내기 모두 공개 랭킹에서 제외된다', async ({ context, page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      if (!localStorage.getItem('vocabulary-td.settings')) {
        localStorage.setItem('vocabulary-td.settings', JSON.stringify({ soundOn: false }));
      }
    });
    const bank = JSON.parse(readFileSync(new URL('../../src/content/questions/grade3.json', import.meta.url), 'utf8')) as {
      questions: { id: string; revision: number; stem: string; correctOptionId: string; options: { id: string; text: string }[] }[];
    };
    const answerByOptions = new Map<string, Set<string>>();
    for (const q of bank.questions) {
      const key = q.options.map(o => o.text).sort().join('|');
      const answers = answerByOptions.get(key) ?? new Set<string>();
      answers.add(q.options.find(o => o.id === q.correctOptionId)!.text);
      answerByOptions.set(key, answers);
    }

    const answerPrepQuestions = async (targetPage: typeof page, count: number) => {
      const panel = targetPage.getByRole('region', { name: '어휘 문제' });
      for (let i = 0; i < count; i++) {
        await expect(targetPage.getByRole('img', { name: `준비 ${i + 1}/5` })).toBeVisible({ timeout: 15_000 });
        const texts = await panel.locator('[data-option-text]').allTextContents();
        const key = texts.sort().join('|');
        let answers = [...(answerByOptions.get(key) ?? [])];
        if (answers.length > 1) {
          const normalize = (text: string) => text.replace(/\(\s+\)/g, '').replace(/\s+/g, '');
          const stem = normalize(await panel.locator('p').first().locator(':scope > span').last().innerText());
          answers = [...new Set(bank.questions.filter(q => q.options.map(o => o.text).sort().join('|') === key && normalize(q.stem) === stem)
            .map(q => q.options.find(o => o.id === q.correctOptionId)!.text))];
        }
        expect(answers, '현재 공개 은행에서 보기의 정답을 하나로 찾는다').toHaveLength(1);
        const choice = panel.getByRole('button').filter({
          has: targetPage.locator('[data-option-text]', { hasText: new RegExp(`^${answers[0]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }),
        });
        await choice.click();
        await expect(choice).toHaveAttribute('data-state', 'correct');
      }
    };

    const submitUrls: string[] = [];
    const trackSubmits = (targetPage: typeof page) => {
      targetPage.on('request', req => {
        if (req.url() === `${apiBase}/v1/runs/submit` && req.method() === 'POST') submitUrls.push(req.url());
      });
    };
    trackSubmits(page);

    await page.goto('/');
    await page.getByRole('textbox', { name: '닉네임' }).fill('중단차단');
    await page.getByRole('combobox', { name: '학년', exact: true }).click();
    await page.locator('[role="listbox"][aria-label="학년"] [role="option"][data-value="3"]').click();
    const startBtn = page.getByRole('button', { name: '새로 시작', exact: true });
    await expect(startBtn).not.toHaveAttribute('aria-disabled', 'true');

    // 1) 일반 새로고침: 준비 5문항 풀고 1웨이브 시작 후(아직 0웨이브) '이번 판 끝내기' 없이 새로고침 → 저장/제출 없음
    const startRefresh = page.waitForResponse(r => r.url() === `${apiBase}/v1/runs/start`);
    await startBtn.click();
    expect((await startRefresh).status()).toBe(200);
    await answerPrepQuestions(page, 5);
    await expect(page.getByRole('button', { name: '전투 시작' })).toBeVisible();
    await page.getByRole('button', { name: '전투 시작' }).click();
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByRole('button', { name: '새로 시작', exact: true })).toBeVisible();
    expect(submitUrls).toHaveLength(0);

    // 2) 탭 닫기: 새 탭에서 준비 1문항 풀이 후 page.close() → 저장/제출 없음
    const tab2 = await context.newPage();
    trackSubmits(tab2);
    await tab2.setViewportSize({ width: 1440, height: 900 });
    await tab2.goto('/');
    await expect(tab2.getByRole('button', { name: '새로 시작', exact: true })).not.toHaveAttribute('aria-disabled', 'true');
    const startClose = tab2.waitForResponse(r => r.url() === `${apiBase}/v1/runs/start`);
    await tab2.getByRole('button', { name: '새로 시작', exact: true }).click();
    expect((await startClose).status()).toBe(200);
    await answerPrepQuestions(tab2, 1);
    await tab2.close();
    await page.waitForTimeout(300);
    expect(submitUrls).toHaveLength(0);
    const localAfterAbandon = await page.evaluate(() => new Promise<{ records: number; queue: number; stash: string | null }>((resolve, reject) => {
      const open = indexedDB.open('vocabulary-td');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(['records', 'syncQueue'], 'readonly');
        const records = tx.objectStore('records').count();
        const queue = tx.objectStore('syncQueue').count();
        tx.oncomplete = () => { db.close(); resolve({ records: records.result, queue: queue.result, stash: localStorage.getItem('vocabulary-td.pendingAbandonRuns') ?? localStorage.getItem('vocabulary-td.leftRuns.v2') }); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    }));
    expect(localAfterAbandon).toEqual({ records: 0, queue: 0, stash: null });

    // 3) 0웨이브 명시적 종료(이번 판 끝내기): 개인 기록에만 남고 서버 랭킹에는 올리지 않는다.
    const startQuit0 = page.waitForResponse(r => r.url() === `${apiBase}/v1/runs/start`);
    await page.getByRole('button', { name: '새로 시작', exact: true }).click();
    expect((await startQuit0).status()).toBe(200);
    await answerPrepQuestions(page, 1);
    await page.getByRole('button', { name: '일시정지' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: '이번 판 끝내기' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '끝내기', exact: true }).click();
    await expect(page.getByText('기록 저장됨')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('1웨이브 이상 지켜야 공개 랭킹에 올라가요.')).toBeVisible();
    await page.waitForTimeout(400);
    expect(submitUrls).toHaveLength(0);

    await page.getByRole('button', { name: '홈', exact: true }).click();
    const board = page.getByRole('complementary', { name: '랭킹', exact: true });
    await expect(board.getByRole('tabpanel')).toContainText('아직 이 부문 기록이 없어요');
    await expect(board.getByLabel('내 순위 요약')).toContainText('기록 없음');
    await board.getByRole('tab', { name: '내 기록' }).click();
    await expect(board.getByRole('tabpanel')).toContainText('아직 기록이 없어요');
  });
  test('1웨이브를 지킨 뒤 새로고침으로 나가도 그때까지의 기록이 끝내기(QUIT)로 한 번만 저장되고 랭킹에 오른다', async ({ page }) => {
    test.setTimeout(180_000);
    const grade = 3;
    const bank = JSON.parse(readFileSync(new URL(`../../src/content/questions/grade${grade}.json`, import.meta.url), 'utf8')) as {
      questions: { id: string; revision: number; stem: string; correctOptionId: string; options: { id: string; text: string }[] }[];
    };
    const answerByOptions = new Map<string, Set<string>>();
    for (const q of bank.questions) {
      const key = q.options.map(o => o.text).sort().join('|');
      const answers = answerByOptions.get(key) ?? new Set<string>();
      answers.add(q.options.find(o => o.id === q.correctOptionId)!.text);
      answerByOptions.set(key, answers);
    }
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(String(error)));
    const submits: { status: number; body: unknown; claim: Record<string, unknown> }[] = [];
    page.on('response', async response => {
      if (response.url() !== `${apiBase}/v1/runs/submit` || response.request().method() !== 'POST') return;
      submits.push({ status: response.status(), body: await response.json().catch(() => null), claim: response.request().postDataJSON() });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      if (!localStorage.getItem('vocabulary-td.settings')) localStorage.setItem('vocabulary-td.settings', JSON.stringify({ soundOn: false }));
    });
    await page.goto('/');
    await page.getByRole('textbox', { name: '닉네임' }).fill('나가도기록');
    await page.getByRole('combobox', { name: '학년', exact: true }).click();
    await page.locator(`[role="listbox"][aria-label="학년"] [role="option"][data-value="${grade}"]`).click();
    const start = page.getByRole('button', { name: '새로 시작', exact: true });
    await expect(start).not.toHaveAttribute('aria-disabled', 'true');
    const started = page.waitForResponse(r => r.url() === `${apiBase}/v1/runs/start` && r.request().method() === 'POST');
    await start.click();
    expect((await started).status()).toBe(200);
    const panel = page.getByRole('region', { name: '어휘 문제' });
    const answerVisible = async () => {
      const texts = await panel.locator('[data-option-text]').allTextContents();
      const key = texts.sort().join('|');
      let answers = [...(answerByOptions.get(key) ?? [])];
      if (answers.length > 1) {
        const normalize = (text: string) => text.replace(/\(\s+\)/g, '').replace(/\s+/g, '');
        const stem = normalize(await panel.locator('p').first().locator(':scope > span').last().innerText());
        answers = [...new Set(bank.questions.filter(q => q.options.map(o => o.text).sort().join('|') === key && normalize(q.stem) === stem)
          .map(q => q.options.find(o => o.id === q.correctOptionId)!.text))];
      }
      expect(answers, '현재 공개 은행에서 보기의 정답을 하나로 찾는다').toHaveLength(1);
      const choice = panel.getByRole('button').filter({ has: page.locator('[data-option-text]', { hasText: new RegExp(`^${answers[0]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
      await choice.click();
      await expect(choice).toHaveAttribute('data-state', 'correct');
    };
    for (let i = 1; i <= 5; i++) {
      await expect(page.getByRole('img', { name: `준비 ${i}/5` })).toBeVisible();
      await answerVisible();
    }
    await expect(page.getByRole('button', { name: '전투 시작' })).toBeVisible();
    const isR6 = await page.locator('main[data-r6]').count() > 0;
    const map = isR6 ? maps.maps.find(m => m.id === 'garden_u')! : maps.maps.find(m => m.grade === grade)!;
    const slots = map.slots.filter(s => s.y >= 2 && s.y <= 6).sort((a, b) => {
      const coverage = (slot: { x: number; y: number }) => map.pathCells.filter(c => Math.hypot(c[0]! - slot.x, c[1]! - slot.y) <= 2.5).length;
      return coverage(b) - coverage(a);
    }).slice(0, 3);
    for (const [index, slot] of slots.entries()) {
      const starterTower = page.getByRole('listbox', { name: '타워 칸' }).getByRole('option', { name: /레일 포탑|궁수탑/ });
      if (await starterTower.getAttribute('aria-selected') !== 'true') await starterTower.click();
      const box = (await page.locator('canvas').boundingBox())!;
      if (isR6) {
        const p = projectField((slot.x + 0.5) * 64, (slot.y + 0.5) * 64);
        const fit = Math.min(box.width / r6Overview.width, box.height / r6Overview.height);
        const viewW = box.width / fit;
        const viewH = box.height / fit;
        const viewX = r6Overview.x + r6Overview.width / 2 - viewW / 2;
        const viewY = r6Overview.y + r6Overview.height / 2 - viewH / 2;
        await page.mouse.click(box.x + (p.x - viewX) * fit, box.y + (p.y - viewY) * fit);
      } else {
        const cell = box.width / map.gridWidth;
        await page.mouse.click(box.x + (slot.x + 0.5) * cell, box.y + (slot.y + 0.5) * cell);
      }
      await expect(page.getByRole('application', { name: new RegExp(`타워 ${index + 1}개`) })).toBeVisible();
    }
    await page.getByRole('button', { name: '전투 시작' }).click();
    const deadline = Date.now() + 100_000;
    while (!(await page.getByRole('img', { name: '준비 1/2' }).isVisible()) && Date.now() < deadline) {
      const first = panel.getByRole('group', { name: '보기' }).getByRole('button').first();
      if (await first.isVisible() && await first.isEnabled()) await answerVisible();
      await page.waitForTimeout(1100);
    }
    await expect(page.getByRole('img', { name: '준비 1/2' })).toBeVisible();
    // 웨이브를 마치는 순간 기기에 백업이 남는다.
    const stashed = await page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary-td.leftRuns.v2') ?? '[]') as { record: { runId: string; endReason: string; completedWave: number } }[]);
    expect(stashed).toHaveLength(1);
    expect(stashed[0]!.record).toMatchObject({ endReason: 'QUIT', completedWave: 1 });
    const runId = stashed[0]!.record.runId;
    expect(submits).toEqual([]);

    // '이번 판 끝내기' 없이 새로고침: 창이 닫힐 때 보내고(keepalive), 다시 열린 홈이 남은 백업을 한 번 더 보낸다.
    await page.reload();
    await expect(page.getByRole('button', { name: '새로 시작', exact: true })).toBeVisible();
    await expect.poll(() => submits.filter(s => s.claim.p_run_id === runId).length, { timeout: 30_000 }).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('vocabulary-td.leftRuns.v2')), { timeout: 30_000 }).toBeNull();
    for (const submit of submits) {
      expect(submit.status).toBe(200);
      expect(submit.body).toMatchObject({ ok: true, status: expect.stringMatching(/^(recorded|already_recorded)$/) });
      expect(submit.claim).toMatchObject({ p_run_id: runId, p_end_reason: 'QUIT', p_completed_wave: 1, p_ended_at_wave: 2, p_nickname: '나가도기록' });
    }
    const local = await page.evaluate(() => new Promise<{ records: { runId: string; endReason: string }[]; queue: number }>((resolve, reject) => {
      const open = indexedDB.open('vocabulary-td');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(['records', 'syncQueue'], 'readonly');
        const records = tx.objectStore('records').getAll();
        const queue = tx.objectStore('syncQueue').count();
        tx.oncomplete = () => { db.close(); resolve({ records: records.result, queue: queue.result }); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    }));
    expect(local.records).toEqual([expect.objectContaining({ runId, endReason: 'QUIT' })]);
    expect(local.queue).toBe(0);

    const board = page.getByRole('complementary', { name: '랭킹', exact: true });
    await expect(board.getByLabel('내 순위 요약')).not.toContainText('기록 없음', { timeout: 20_000 });
    await expect(board.getByRole('tabpanel')).toContainText('나가도기록');
    expect(errors).toEqual([]);
  });
});
