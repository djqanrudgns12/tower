import { describe, expect, it } from 'vitest';
import { getR6Battle } from '../../../src/application/balanceSession';
import { startFreePracticeRun, startTutorialSession } from '../../../src/application/session';
import { selectView } from '../../../src/application/view';
import { BALANCE, freePracticeContext, practiceContext } from '../../../src/content';
import type { TowerId } from '../../../src/contracts/balance';
import { R6_TOWERS } from '../../../src/contracts/balanceV2';
import { createTutorialLaunchOptions } from '../../../src/contracts/tutorial';
import {
  buildTutorialHudMetrics,
  buildTutorialTowers,
  nextAckStep,
  prevTutorialStep,
  RECOMMENDED_TUTORIAL_SLOT_ID,
  resolveTutorialTransition,
  TUTORIAL_STEPS,
  TUTORIAL_TOTAL_CHAPTERS,
} from '../../../src/ui/tutorial/tutorialModel';

const RAIL = 'rail' as unknown as TowerId;

describe('튜토리얼 세션 상태 머신 및 SSOT 데이터 (PRD-tutorial-v2)', () => {
  it('8장(10세부 단계) 구성과 문구 규칙(느낌표 0건 · 명확한 상호작용 유형)을 만족한다', () => {
    expect(TUTORIAL_STEPS).toHaveLength(10);
    expect(Math.max(...TUTORIAL_STEPS.map(s => s.chapter))).toBe(TUTORIAL_TOTAL_CHAPTERS);
    expect(TUTORIAL_STEPS.filter(s => s.blurScrim)).toHaveLength(9);
    expect(TUTORIAL_STEPS.find(s => s.id === 'battle-live')?.blurScrim).toBe(false);
    // 차분한 평서문/청유형 유지(PRD §12.8 느낌표 절제)
    for (const step of TUTORIAL_STEPS) {
      expect(step.title.includes('!')).toBe(false);
      expect(step.body.includes('!')).toBe(false);
    }
  });

  it('타워 6종 도감 데이터가 balance.v2.json SSOT(기본 3종 + 3W/6W/9W 해금 3종)와 정확히 일치한다', () => {
    const { balance } = getR6Battle();
    const items = buildTutorialTowers(balance);
    expect(items.map(t => t.id)).toEqual([...R6_TOWERS]);
    expect(items.filter(t => t.unlockWave === null).map(t => t.id)).toEqual(['rail', 'mortar', 'cryo']);
    expect(items.filter(t => t.unlockWave !== null).map(t => [t.id, t.unlockWave])).toEqual([
      ['prism', 3],
      ['hangar', 6],
      ['bastion', 9],
    ]);
    expect(items.find(t => t.id === 'rail')?.cost).toBe(60);
    expect(items.find(t => t.id === 'mortar')?.cost).toBe(100);
    expect(items.find(t => t.id === 'hangar')?.canHitAir).toBe(true);
  });

  it('HUD 4종 계기판 설명에 문제 점수·처치 점수 합산과 실시간 값이 반영된다', () => {
    const ctrl = startTutorialSession('p-hud', createTutorialLaunchOptions({ grade: 4, nickname: '체험학생' }));
    try {
      const view = selectView(ctrl.ctx, ctrl.state);
      const metrics = buildTutorialHudMetrics(view, ctrl.ctx.balance);
      expect(metrics.map(m => m.id)).toEqual(['gold', 'score', 'gate', 'wave']);
      expect(metrics.find(m => m.id === 'gold')?.value).toBe('120 G');
      expect(metrics.find(m => m.id === 'gate')?.value).toBe('20 / 20');
      expect(metrics.find(m => m.id === 'score')?.summary).toContain('문제 0점 + 처치 0점');
    } finally {
      ctrl.dispose();
    }
  });

  it('8단계 정상 흐름 전이 + 드래그 직행 스킵 + 되돌리기 안전 복귀 + 완료 분기를 정확히 판정한다', () => {
    const base = {
      phase: 'PREP_QUIZ' as const,
      armed: null,
      dragging: false,
      towers: [],
      selectedTowerId: null,
      completedWave: 0,
      endReason: null,
    };

    // 1 → 2 ack
    expect(nextAckStep('welcome-field')).toBe('quiz-try');
    expect(resolveTutorialTransition('welcome-field', base).step).toBe('welcome-field');

    // 2 quiz-try → BUILD 전환 시 3 hud-metrics 자동 진입
    expect(resolveTutorialTransition('quiz-try', { ...base, phase: 'BUILD' }).step).toBe('hud-metrics');

    // 3 → 4 → 5A ack & prev
    expect(nextAckStep('hud-metrics')).toBe('armory-showcase');
    expect(prevTutorialStep('armory-showcase')).toBe('hud-metrics');
    expect(nextAckStep('armory-showcase')).toBe('build-select');
    expect(prevTutorialStep('build-select')).toBe('armory-showcase');

    // 5A build-select: 레일 선택 시 5B build-place
    expect(resolveTutorialTransition('build-select', { ...base, phase: 'BUILD', armed: RAIL }).step).toBe('build-place');

    // 5A build-select: 드래그로 바로 설치해 버리면 5B를 건너뛰고 6A upgrade-select로 직행
    const lv1Tower = { id: 1, slotId: RECOMMENDED_TUTORIAL_SLOT_ID, level: 1, type: RAIL };
    expect(resolveTutorialTransition('build-select', { ...base, phase: 'BUILD', towers: [lv1Tower] }).step).toBe('upgrade-select');

    // 6A → 6B 타워 클릭 시 강화 단계 진입
    expect(resolveTutorialTransition('upgrade-select', { ...base, phase: 'BUILD', towers: [lv1Tower], selectedTowerId: 1 }).step).toBe('upgrade-action');

    // 6B에서 되돌리기로 타워를 없애면 build-select로 안전 복귀 + 안내 문구 반환
    const recovered = resolveTutorialTransition('upgrade-action', { ...base, phase: 'BUILD', towers: [], selectedTowerId: null });
    expect(recovered.step).toBe('build-select');
    expect(recovered.recoveryNotice).toContain('골드를 돌려받았어요');

    // 6B에서 Lv2 강화 성공 시 7 battle-start 진입
    const lv2Tower = { ...lv1Tower, level: 2 };
    expect(resolveTutorialTransition('upgrade-action', { ...base, phase: 'BUILD', towers: [lv2Tower], selectedTowerId: 1 }).step).toBe('battle-start');

    // 7 전투 시작 시 8 battle-live 진입
    expect(resolveTutorialTransition('battle-start', { ...base, phase: 'BATTLE', towers: [lv2Tower] }).step).toBe('battle-live');

    // 8 웨이브 1 방어 완료 시 completed: true
    expect(resolveTutorialTransition('battle-live', { ...base, phase: 'WAVE_WRAPUP', towers: [lv2Tower], completedWave: 1 }).completed).toBe(true);
    // 문항 소진(CONTENT_COMPLETE)도 완료로 처리
    expect(resolveTutorialTransition('battle-live', { ...base, phase: 'GAME_OVER', endReason: 'CONTENT_COMPLETE', towers: [lv2Tower] }).completed).toBe(true);
  });

  it('자유 연습 세션(startFreePracticeRun)은 정규 밸런스를 건드리지 않고 넉넉한 240G·기록 미반영으로 시작한다', async () => {
    practiceContext();
    const fp = freePracticeContext(3);
    expect(fp.ctx.balance.run.startGold).toBe(240);
    expect(BALANCE.run.startGold).not.toBe(240);
    expect(getR6Battle().balance.run.startGold).toBe(120);

    const ctrl = await startFreePracticeRun({ playerId: 'p-free', grade: 3, nickname: '자유연습생' });
    try {
      expect(ctrl.state.gold).toBe(240);
      expect(ctrl.state.config.runId.startsWith('free-practice-')).toBe(true);
      expect(ctrl.state.config.balanceVersion).toContain('+practice');
      expect(ctrl.state.owned).toEqual(['rail', 'mortar', 'cryo']);
    } finally {
      ctrl.dispose();
    }
  });
});
