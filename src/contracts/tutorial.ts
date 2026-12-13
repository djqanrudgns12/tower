export type TutorialStageId = 'quiz-economy' | 'tower-deploy' | 'evolve-synergy';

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
