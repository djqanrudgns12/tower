import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintQuestion, lintSemanticQuality, type LintInput } from '../../src/content/lint';

function loadBankQuestions(grade: 3 | 5 | 6): Array<LintInput & { revision: number }> {
  const file = path.resolve(__dirname, `../../src/content/questions/grade${grade}.json`);
  return (JSON.parse(readFileSync(file, 'utf8')) as { questions: Array<LintInput & { revision: number }> }).questions;
}

describe('WP-B6 의미·소재·범주 린트 확장(lintSemanticQuality)', () => {
  it('현행 베타 QA 지적 패턴(안전 소재·인용 경계·해설 단절·멜 범주 소거)을 각각 검출한다', () => {
    const base = {
      distractorRationales: { b: '오답1', c: '오답2', d: '오답3' },
      correctOptionId: 'a' as const,
    };

    const g5_1037_legacy: LintInput = {
      ...base,
      id: 'g5-argon-1037',
      grade: 5,
      type: 'definition',
      target: { lemma: '구별하다', senseKey: '구별하다-01' },
      stem: '‘구별하다’의 뜻은 무엇일까요? "식용 버섯과 독버섯을 모양과 색깔로 정확히 구별했습니다."',
      options: [
        { id: 'a', text: '성질이나 종류에 따라 갈라놓다' },
        { id: 'b', text: '서로 다른 것을 합치다' },
        { id: 'c', text: '물건을 버리다' },
        { id: 'd', text: '크기를 늘리다' },
      ],
      explanation: '‘구별하다’는 성질이나 종류에 따라 갈라놓는다는 뜻이에요.',
    };

    const g5_0116_legacy: LintInput = {
      ...base,
      id: 'g5-argon-0116',
      grade: 5,
      type: 'antonym_context',
      target: { lemma: '감싸다', senseKey: '감싸다-01' },
      stem: '깨지기 쉬운 도자기를 부드러운 천으로 ‘감싸다’와 뜻이 반대되는 표현은 무엇일까요?',
      options: [
        { id: 'a', text: '싸개를 벗겨 겉으로 드러내다' },
        { id: 'b', text: '전체를 둘러서 싸다' },
        { id: 'c', text: '겉면을 덮어 싸다' },
        { id: 'd', text: '사방을 감아 두르다' },
      ],
      explanation: '‘감싸다’는 전체를 둘러 싸는 것이므로 벗겨 드러내는 것과 반대돼요.',
    };

    const g5_0148_legacy: LintInput = {
      id: 'g5-argon-0148',
      grade: 5,
      type: 'cloze',
      target: { lemma: '단디', senseKey: '단디-01' },
      stem: '경상도 아버지께서 신발 끈을 단단히 묶으라며 “산길이 미끄러우니 끈을 (    ) 매거라.”라고 방언으로 당부하셨습니다.',
      options: [
        { id: 'a', text: '퍼뜩' },
        { id: 'b', text: '억수로' },
        { id: 'c', text: '고마' },
        { id: 'd', text: '단디' },
      ],
      correctOptionId: 'd',
      explanation: '빈틈없이 꼭을 뜻하는 ‘단단히’를 경상 방언으로 ‘단디’라고 해요.',
      distractorRationales: { a: '오답1', b: '오답2', c: '오답3' },
    };

    const g6_0097_legacy: LintInput = {
      ...base,
      id: 'g6-argon-0097',
      grade: 6,
      type: 'definition',
      target: { lemma: '멜', senseKey: '멜-01' },
      stem: '제주 외할머니께서 바닷바람에 말린 작고 은빛 나는 물고기 한 줌을 냄비에 넣으시며 "국물을 우려내는 데는 마른 멜이 최고지."라고 하셨습니다.',
      options: [
        { id: 'a', text: '멸치' },
        { id: 'b', text: '전복' },
        { id: 'c', text: '미역' },
        { id: 'd', text: '문어' },
      ],
      explanation: '제주 방언 ‘멜’은 ‘멸치’를 뜻해요.',
    };

    const g6_0197_legacy: LintInput = {
      ...base,
      id: 'g6-argon-0197',
      grade: 6,
      type: 'cloze',
      target: { lemma: '멜', senseKey: '멜-02' },
      stem: '제주 삼촌이 뼈째 먹는 은빛 작은 바닷물고기를 고추장에 볶으시며 "칼슘이 풍부한 멜로 밑반찬을 만들었단다."라고 하셨습니다. 이는 표준어로 ‘(    )’입니다.',
      options: [
        { id: 'a', text: '멸치' },
        { id: 'b', text: '전복' },
        { id: 'c', text: '성게' },
        { id: 'd', text: '미역' },
      ],
      explanation: '제주 방언 ‘멜’은 ‘멸치’를 뜻해요.',
    };

    expect(lintSemanticQuality(g5_1037_legacy).some(m => m.includes('독버섯'))).toBe(true);
    expect(lintSemanticQuality(g5_0116_legacy).some(m => m.includes('인용 경계'))).toBe(true);
    expect(lintSemanticQuality(g5_0148_legacy).some(m => m.includes('조사 결합'))).toBe(true);
    expect(lintSemanticQuality(g6_0097_legacy).some(m => m.includes('상위 범주 불일치'))).toBe(true);
    expect(lintSemanticQuality(g6_0197_legacy).some(m => m.includes('상위 범주 불일치'))).toBe(true);
  });

  it('실제 공개 은행에 반영된 우선 교정 8문항(새 revision)은 기본 린트와 의미 린트를 모두 0건으로 통과한다', () => {
    const banks: Record<3 | 5 | 6, Array<LintInput & { revision: number }>> = {
      3: loadBankQuestions(3),
      5: loadBankQuestions(5),
      6: loadBankQuestions(6),
    };
    const targets: Array<{ grade: 3 | 5 | 6; id: string; revision: number }> = [
      { grade: 3, id: 'g3-argon-0623', revision: 4 },
      { grade: 3, id: 'g3-argon-0712', revision: 2 },
      { grade: 5, id: 'g5-argon-0116', revision: 3 },
      { grade: 5, id: 'g5-argon-0148', revision: 3 },
      { grade: 5, id: 'g5-argon-1037', revision: 3 },
      { grade: 6, id: 'g6-argon-0097', revision: 2 },
      { grade: 6, id: 'g6-argon-0197', revision: 2 },
      { grade: 6, id: 'g6-argon-0935', revision: 5 },
    ];

    for (const target of targets) {
      const q = banks[target.grade].find(item => item.id === target.id);
      expect(q, `${target.id} 공개 은행 존재`).toBeDefined();
      expect(q!.revision, `${target.id} 교정 revision`).toBe(target.revision);
      expect(lintQuestion(q!), `${target.id} 기본 린트`).toEqual([]);
      expect(lintSemanticQuality(q!), `${target.id} 의미 린트`).toEqual([]);
    }
  });
});
