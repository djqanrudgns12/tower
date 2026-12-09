import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { loadGradeContent, reviewQuestions } from '../../../src/content';
import r6MapThemes from '../../../src/content/theme/r6MapThemes.json';
import type { Encounter, RunState } from '../../../src/domain/types';
import { ResultScreen } from '../../../src/ui/screens/ResultScreen';
import { buildReviewLists, countUpAt, r6WaveChapter, runLog, summarizeR6Run } from '../../../src/ui/screens/resultModel';

const senses: Record<string, string> = { q1: 'a', q2: 'a', q3: 'b' };
const senseOf = (id: string) => senses[id];

describe('결과 이번 판 기록(R5 R1)', () => {
  it('푼 문제는 정답+오답, 모르겠어요는 따로 센다(퍼센트·숙련도 필드가 없다)', () => {
    const r = runLog({ correct: 3, wrong: 1, skipped: 2 }, [{ questionId: 'q1' }, { questionId: 'q3' }], senseOf);
    expect(r.solved).toBe(4);
    expect(r.skipped).toBe(2);
    expect(Object.keys(r).sort()).toEqual(['perfect', 'skipped', 'solved', 'words']);
  });

  it('만난 낱말은 서로 다른 뜻 수다: 같은 뜻의 다른 문항은 한 번, 사라진 문항은 문항 id로', () => {
    const r = runLog({ correct: 4, wrong: 0, skipped: 0 }, [{ questionId: 'q1' }, { questionId: 'q2' }, { questionId: 'q3' }, { questionId: 'gone' }], senseOf);
    expect(r.words).toBe(3);
  });
});

describe('만점 칭찬(R5 R2)', () => {
  it('하나 이상 맞히고 틀린 것도 모르겠어요도 없을 때만', () => {
    expect(runLog({ correct: 5, wrong: 0, skipped: 0 }, [], senseOf).perfect).toBe(true);
    expect(runLog({ correct: 5, wrong: 1, skipped: 0 }, [], senseOf).perfect).toBe(false);
    expect(runLog({ correct: 5, wrong: 0, skipped: 1 }, [], senseOf).perfect).toBe(false);
    expect(runLog({ correct: 0, wrong: 0, skipped: 0 }, [], senseOf).perfect).toBe(false);
  });
});

describe('웨이브 숫자 올라가기(R5 R2)', () => {
  it('0에서 시작해 끝 값에 닿고, 중간 값은 정수로 끝 값을 넘지 않는다', () => {
    expect(countUpAt(9, 0)).toBe(0);
    expect(countUpAt(9, 1)).toBe(9);
    for (let i = 0; i <= 20; i++) {
      const v = countUpAt(9, i / 20);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(9);
    }
  });

  it('올라가기만 하고(단조) 범위 밖 진행도는 잘라 쓴다', () => {
    let prev = -1;
    for (let i = 0; i <= 50; i++) {
      const v = countUpAt(40, i / 50);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(countUpAt(7, -3)).toBe(0);
    expect(countUpAt(7, 4)).toBe(7);
  });
});

describe('R6 결과 요약과 복습 편의(WP-C2-03)', () => {
  it('r6WaveChapter는 0~55 범위 웨이브를 r6MapThemes 10구간 한국어 명칭으로 일관 매핑한다', () => {
    expect(r6WaveChapter(0)).toEqual({ index: 1, rangeLabel: '1~5웨이브', name: '아침 햇살' });
    expect(r6WaveChapter(5).index).toBe(1);
    expect(r6WaveChapter(6).index).toBe(2);
    expect(r6WaveChapter(20)).toEqual({ index: 4, rangeLabel: '16~20웨이브', name: '푸른 달밤' });
    expect(r6WaveChapter(50)).toEqual({ index: 10, rangeLabel: '46~50웨이브', name: '태양 왕관' });
    expect(r6WaveChapter(65).index).toBe(10);
    r6MapThemes.chapters.forEach((chapter, idx) => {
      expect(r6WaveChapter(idx * 5 + 1).name).toBe(chapter.title);
    });
  });

  it('summarizeR6Run은 1.0.0에서는 null이고 R6에서는 챕터·보스·최고 연속·주력 타워를 퍼센트 없이 요약한다', () => {
    const baseState = {
      config: { balanceVersion: '1.0.0', grade: 3, difficulty: 'Normal', nickname: '다람쥐', contentMode: 'published' },
      completedWave: 12,
      endReason: 'QUIT',
      pt: 4500,
      stats: { correct: 5, wrong: 1, skipped: 0, kills: 40, bossKills: 2, bossLeaks: 0, leaks: 0, goldEarned: 100, ptFromQuestions: 500, ptFromKills: 4000, activeTicks: 100, battleTicks: 100 },
      towers: [
        { id: 1, type: 'rail', attacks: 18 },
        { id: 2, type: 'mortar', attacks: 24 },
      ],
      quiz: {
        history: [
          { id: 1, questionId: 'Q50-G3-001', answer: { correct: true } },
          { id: 2, questionId: 'Q50-G3-002', answer: { correct: true } },
          { id: 3, questionId: 'Q50-G3-003', answer: { correct: false } },
          { id: 4, questionId: 'Q50-G3-004', answer: { correct: true } },
        ],
      },
    } as unknown as RunState;

    expect(summarizeR6Run(baseState)).toBeNull();
    const r6 = summarizeR6Run({ ...baseState, config: { ...baseState.config, balanceVersion: '2.1.0' } })!;
    expect(r6.chapter.name).toBe('황금 노을');
    expect(r6.bossKills).toBe(2);
    expect(r6.maxStreak).toBe(2);
    expect(r6.topTower).toEqual({ type: 'mortar', name: '곡사 포대', attacks: 24 });
    expect(JSON.stringify(r6)).not.toMatch(/percent|rate|ratio/i);

    const html = renderToStaticMarkup(createElement(ResultScreen, {
      state: { ...baseState, config: { ...baseState.config, balanceVersion: '2.0.0' } },
      controller: { getSaveStatus: () => 'saved' as const, subscribe: () => () => undefined, retrySave: vi.fn() },
      onAgain: vi.fn(),
      onHome: vi.fn(),
    }));
    expect(html).toContain('전장 성취 요약');
    expect(html).toContain('곡사 포대');
    expect(html).toContain('기록 저장됨');

    const syncedHtml = renderToStaticMarkup(createElement(ResultScreen, {
      state: { ...baseState, config: { ...baseState.config, balanceVersion: '2.0.0' } },
      controller: { getSaveStatus: () => 'synced' as const, subscribe: () => () => undefined, retrySave: vi.fn() },
      onAgain: vi.fn(),
      onHome: vi.fn(),
    }));
    expect(syncedHtml).toContain('서버 랭킹에 반영됐어요');
  });

  it('buildReviewLists는 틀린·넘긴 낱말과 맞힌 낱말을 각각 중복 제거해 분리하고 철회 문항을 뺀다', async () => {
    await loadGradeContent(3);
    const questions = reviewQuestions(3);
    const history = [
      { id: 1, questionId: 'g3-argon-0001', answer: { choice: 'a', tick: 10, correct: true, pt: 15, gold: 19 } },
      { id: 2, questionId: 'g3-argon-0001', answer: { choice: 'a', tick: 20, correct: true, pt: 15, gold: 19 } },
      { id: 3, questionId: 'g3-argon-0002', answer: { choice: 'skipped', tick: 30, correct: false, pt: 0, gold: 0 } },
      { id: 4, questionId: 'gone-id', answer: { choice: 'b', tick: 40, correct: false, pt: -5, gold: 0 } },
    ] as unknown as Encounter[];

    const { missed, correct } = buildReviewLists(history, questions);
    expect(missed).toHaveLength(1);
    expect(missed[0]?.lemma).toBe('정성');
    expect(correct).toHaveLength(1);
    expect(correct[0]?.lemma).toBe('꼼꼼하다');
  });

  it('ResultScreen은 오답이 없을 때 맞힌 낱말 창을, 둘 다 있으면 틀린·맞힌 낱말 탭을 표시한다', async () => {
    await loadGradeContent(3);
    const controller = { getSaveStatus: () => 'saved' as const, subscribe: () => () => undefined, retrySave: vi.fn() };
    const baseConfig = { balanceVersion: '2.0.0', grade: 3, difficulty: 'Normal', nickname: '다람쥐', contentMode: 'published' };
    const stats = { correct: 2, wrong: 0, skipped: 0, kills: 10, bossKills: 0, bossLeaks: 0, leaks: 0, goldEarned: 38, ptFromQuestions: 30, ptFromKills: 10, activeTicks: 10, battleTicks: 10 };

    const allCorrectState = {
      config: baseConfig,
      completedWave: 2,
      endReason: 'QUIT',
      pt: 40,
      stats,
      towers: [],
      quiz: {
        history: [
          { id: 1, questionId: 'g3-argon-0001', answer: { choice: 'a', tick: 10, correct: true, pt: 15, gold: 19 } },
          { id: 2, questionId: 'g3-argon-0002', answer: { choice: 'a', tick: 20, correct: true, pt: 15, gold: 19 } },
        ],
      },
    } as unknown as RunState;

    const correctOnlyHtml = renderToStaticMarkup(createElement(ResultScreen, {
      state: allCorrectState,
      controller,
      onAgain: vi.fn(),
      onHome: vi.fn(),
    }));
    expect(correctOnlyHtml).toContain('맞힌 낱말');
    expect(correctOnlyHtml).not.toContain('틀린 낱말');
    expect(correctOnlyHtml).toContain('꼼꼼하다');
    expect(correctOnlyHtml).not.toMatch(/%|퍼센트|숙련도/);

    const mixedState = {
      ...allCorrectState,
      stats: { ...stats, correct: 2, wrong: 1 },
      quiz: {
        history: [
          ...allCorrectState.quiz.history,
          { id: 3, questionId: 'g3-argon-0003', answer: { choice: 'b', tick: 30, correct: false, pt: -8, gold: 0 } },
        ],
      },
    } as unknown as RunState;

    const mixedHtml = renderToStaticMarkup(createElement(ResultScreen, {
      state: mixedState,
      controller,
      onAgain: vi.fn(),
      onHome: vi.fn(),
    }));
    expect(mixedHtml).toContain('role="tablist"');
    expect(mixedHtml).toContain('틀린 낱말 1');
    expect(mixedHtml).toContain('맞힌 낱말 2');
    expect(mixedHtml).toContain('뿌듯하다');
  });
});
