import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type * as BattleFitModule from '../../../src/ui/battleFit';
import type * as UseLayoutModule from '../../../src/ui/useLayout';

vi.mock('../../../src/ui/useLayout', async importOriginal => {
  const actual = await importOriginal<typeof UseLayoutModule>();
  const sample = actual.computeLayout(1440, 900, false, 'base');
  return { ...actual, useLayout: () => sample };
});

vi.mock('../../../src/ui/battleFit', async importOriginal => {
  const actual = await importOriginal<typeof BattleFitModule>();
  const sample = actual.computeBattleFit(1440, 900, 'base');
  return { ...actual, useBattleFit: () => sample };
});

import maps from '../../../docs/contracts/maps.candidate.v0.4.json';
import { BALANCE } from '../../../src/content';
import type { GameView, QuestionView } from '../../../src/application/view';
import { resolveUndoPlace } from '../../../src/ui/game/FieldOverlay';
import { Hud } from '../../../src/ui/game/Hud';
import { QuestionPanel } from '../../../src/ui/game/QuestionPanel';

const noop = () => undefined;

describe('WP-B1~B4 UI 모델 · 오버레이 · 문제 카드 동작', () => {
  it('resolveUndoPlace는 길 위·경계에 겹치지 않는 방향(below/side/above)을 선택한다', () => {
    const garden = maps.maps.find(m => m.id === 'garden_u')!;
    const pathCells = garden.pathCells.map((cell): readonly [number, number] => [cell[0] ?? 0, cell[1] ?? 0]);
    const s01 = garden.slots.find(s => s.id === 'garden_u-s01')!;
    const s07 = garden.slots.find(s => s.id === 'garden_u-s07')!;
    const s08 = garden.slots.find(s => s.id === 'garden_u-s08')!;

    // y=0(상단 경계) -> below (단 s01은 y+1이 길이라 side)
    expect(resolveUndoPlace(s01, pathCells, garden.gridHeight)).toBe('side');
    // s07: 위는 길, 아래는 잔디 -> below
    expect(resolveUndoPlace(s07, pathCells, garden.gridHeight)).toBe('below');
    // s08: 위·아래 모두 길 -> side(경로 회피)
    expect(resolveUndoPlace(s08, pathCells, garden.gridHeight)).toBe('side');
    // 상단이 비경로면 기본 above
    expect(resolveUndoPlace({ x: 6, y: 5 }, [[0, 0]], garden.gridHeight)).toBe('above');
  });

  it('Hud는 WAVE_WRAPUP 국면에서 방어 성공 · 마무리 문제 안내 배지를 표시한다', () => {
    const wrapupView = {
      phase: 'WAVE_WRAPUP',
      gateHp: 15,
      gateMaxHp: 15,
      wave: 2,
      completedWave: 2,
      gold: 180,
      milestoneWave: false,
      pt: 120,
      stats: { ptFromQuestions: 90, ptFromKills: 30 },
      burningSecondsLeft: 0,
      battleStreak: 1,
      relics: [],
    } as unknown as GameView;

    const html = renderToStaticMarkup(createElement(Hud, {
      view: wrapupView,
      burning: BALANCE.burning,
      mode: 'R',
      r6: true,
      remaining: 0,
      onPause: noop,
    }));

    expect(html).toContain('방어 성공 · 마무리 문제를 풀면 다음 웨이브');
    expect(html).toContain('마무리 문제');
  });

  it('QuestionPanel은 직전 정답 뜻 토글, 전투 중 오답 안내, 마무리 보조, 전장 초점 키캡 음영을 렌더한다', () => {
    const baseQuestion: QuestionView = {
      encounterId: 11,
      label: '전투 문제',
      badge: null,
      isReview: false,
      stem: '‘씩씩하다’와 뜻이 비슷한 말은?',
      options: [
        { id: 'a', text: '당당하다' },
        { id: 'b', text: '소심하다' },
        { id: 'c', text: '조용하다' },
        { id: 'd', text: '수줍다' },
      ],
      chosen: 'b',
      reward: { pt: -8, gold: 0 },
      feedback: {
        result: 'wrong',
        correctOptionId: 'a',
        correctText: '당당하다',
        explanation: '씩씩하다는 기세가 좋고 당당하다는 뜻이에요.',
        chosenRationale: '소심하다는 반대 뜻이에요.',
        secondsLeft: 4,
        canNext: false,
      },
      wrapup: false,
    };

    const battleHtml = renderToStaticMarkup(createElement(QuestionPanel, {
      question: baseQuestion,
      phase: { text: '전투', tone: 'battle' },
      prep: null,
      correctGold: 19,
      variant: 'seam',
      hotkeyActive: false,
      lastCorrectReview: {
        encounterId: 10,
        lemma: '다짐하다',
        answerText: '굳게 마음먹었다',
        explanation: '앞으로 할 일을 굳게 마음먹음을 뜻해요.',
      },
      onAnswer: noop,
      onSkip: noop,
      onNext: noop,
    }));

    expect(battleHtml).toContain('data-hotkey-muted="true"');
    expect(battleHtml).toContain('전장에 초점이 있어 숫자키는 타워 고르기에 쓰여요.');
    expect(battleHtml).toContain('직전 정답 뜻');
    expect(battleHtml).toContain('전투 중 해설을 읽는 동안에도 적은 계속 다가와요.');
    expect(battleHtml).toContain('오답 해설이 열렸어요.');

    const wrapupHtml = renderToStaticMarkup(createElement(QuestionPanel, {
      question: { ...baseQuestion, chosen: null, reward: null, feedback: null, wrapup: true, label: '마무리 문제' },
      phase: { text: '마무리', tone: 'prep' },
      prep: null,
      correctGold: 19,
      variant: 'narrow',
      onAnswer: noop,
      onSkip: noop,
      onNext: noop,
    }));

    expect(wrapupHtml).toContain('방어 성공 · 풀면 다음 웨이브');
    expect(wrapupHtml).not.toContain('전투 중 해설을 읽는 동안에도 적은 계속 다가와요.');

    const sameEncounterHtml = renderToStaticMarkup(createElement(QuestionPanel, {
      question: baseQuestion,
      phase: { text: '전투', tone: 'battle' },
      prep: null,
      correctGold: 19,
      variant: 'seam',
      lastCorrectReview: {
        encounterId: baseQuestion.encounterId,
        lemma: '다짐하다',
        answerText: '굳게 마음먹었다',
        explanation: '앞으로 할 일을 굳게 마음먹음을 뜻해요.',
      },
      onAnswer: noop,
      onSkip: noop,
      onNext: noop,
    }));

    expect(sameEncounterHtml).not.toContain('직전 정답 뜻');
  });
});
