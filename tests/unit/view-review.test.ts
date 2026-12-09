import { describe, expect, it } from 'vitest';
import { selectView, viewKey } from '../../src/application/view';
import { answerCurrent, newRun } from './helpers';

describe('WP-B4 직전 정답 해설 뷰 파생(GameView.lastCorrectReview)', () => {
  it('정답 이력이 없으면 null이고, 정답 제출 뒤에는 직전 정답 표제어·정답·해설을 반환한다', () => {
    const { ctx, s } = newRun();
    expect(selectView(ctx, s).lastCorrectReview).toBeNull();
    const beforeKey = viewKey(s);

    const enc = s.quiz.current!;
    const q = ctx.questions.get(enc.questionId)!;
    const expectedAnswer = q.options.find(o => o.id === q.correctOptionId)!.text;

    answerCurrent(ctx, s, 'correct');

    const afterView = selectView(ctx, s);
    expect(afterView.lastCorrectReview).toEqual({
      encounterId: enc.id,
      lemma: q.target.lemma,
      answerText: expectedAnswer,
      explanation: q.explanation,
    });
    expect(viewKey(s)).not.toBe(beforeKey);

    // 이어서 오답이 나와도 직전 정답 1건은 유지된다.
    answerCurrent(ctx, s, 'wrong');
    expect(selectView(ctx, s).lastCorrectReview).toEqual({
      encounterId: enc.id,
      lemma: q.target.lemma,
      answerText: expectedAnswer,
      explanation: q.explanation,
    });
  });
});
