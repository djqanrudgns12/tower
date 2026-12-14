export type TutorialStageId = 'quiz-economy' | 'tower-deploy' | 'evolve-synergy';

/** 튜토리얼 실행 방식: 단계별 스포트라이트 안내('guided') 또는 완료 후 이어지는 자유 연습('free-practice'). */
export type TutorialMode = 'guided' | 'free-practice';

/** 8장(10세부 단계) 풀인터랙티브 튜토리얼 단계 식별자. */
export type TutorialStepId =
  | 'welcome-field'
  | 'quiz-try'
  | 'hud-metrics'
  | 'armory-showcase'
  | 'build-select'
  | 'build-place'
  | 'upgrade-select'
  | 'upgrade-action'
  | 'battle-start'
  | 'battle-live';

/** 지휘 명판(HUD) 대화형 설명 탭 식별자. */
export type TutorialHudMetricId = 'gate' | 'wave' | 'gold' | 'score';

/** 튜토리얼 완료 또는 종료 시 다음 이동 분기. */
export type TutorialFinishAction = 'play' | 'continue-practice' | 'restart' | 'home';

export interface TutorialLaunchOptions {
  readonly mode: 'tutorial';
  readonly grade: 3 | 4 | 5 | 6;
  readonly nickname: string;
  readonly scenarioId: TutorialStageId;
  readonly guideVersion: 'v2';
  readonly bypassRankingSubmission: true;
}

/** 튜토리얼 시나리오 확장 인터페이스(기존 연습 모드와 후속 3단계 시나리오 연동을 겸한다). */
export function createTutorialLaunchOptions(input: {
  grade: 3 | 4 | 5 | 6;
  nickname: string;
  scenarioId?: TutorialStageId;
}): TutorialLaunchOptions {
  return {
    mode: 'tutorial',
    grade: input.grade,
    nickname: input.nickname,
    scenarioId: input.scenarioId ?? 'quiz-economy',
    guideVersion: 'v2',
    bypassRankingSubmission: true,
  };
}
