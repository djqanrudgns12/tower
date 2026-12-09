import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintQuestion, lintSemanticQuality, type LintInput } from '../../src/content/lint';

function loadBankQuestions(grade: 3 | 5 | 6): LintInput[] {
  const file = path.resolve(__dirname, `../../src/content/questions/grade${grade}.json`);
  return (JSON.parse(readFileSync(file, 'utf8')) as { questions: LintInput[] }).questions;
}

describe('WP-B6 의미·소재·범주 린트 확장(lintSemanticQuality)', () => {
  it('현행 베타 QA 지적 문항(안전 소재·인용 경계·해설 단절·멜 범주 소거)을 각각 검출한다', () => {
    const g5 = loadBankQuestions(5);
    const g6 = loadBankQuestions(6);

    const byId = (list: LintInput[], id: string) => {
      const found = list.find(q => q.id === id);
      expect(found, `${id} 존재`).toBeDefined();
      return found!;
    };

    expect(lintSemanticQuality(byId(g5, 'g5-argon-1037')).some(m => m.includes('독버섯'))).toBe(true);
    expect(lintSemanticQuality(byId(g5, 'g5-argon-0116')).some(m => m.includes('인용 경계'))).toBe(true);
    expect(lintSemanticQuality(byId(g5, 'g5-argon-0148')).some(m => m.includes('조사 결합'))).toBe(true);
    expect(lintSemanticQuality(byId(g6, 'g6-argon-0097')).some(m => m.includes('상위 범주 불일치'))).toBe(true);
    expect(lintSemanticQuality(byId(g6, 'g6-argon-0197')).some(m => m.includes('상위 범주 불일치'))).toBe(true);
  });

  it('V5 PRD §5.2 확정 교정 8문항 초안은 기본 린트와 의미 린트를 모두 0건으로 통과한다', () => {
    const drafts: LintInput[] = [
      {
        id: 'g5-argon-1037',
        grade: 5,
        type: 'definition',
        target: { lemma: '구별하다', senseKey: '구별하다-01' },
        stem: '‘구별하다’의 뜻은 무엇일까요? "재활용 쓰레기를 종이와 플라스틱으로 알맞게 구별해 분리배출했습니다."',
        options: [
          { id: 'a', text: '성질이나 종류에 따라 갈라놓다' },
          { id: 'b', text: '서로 다른 것을 한데 섞어 합치다' },
          { id: 'c', text: '필요 없는 물건을 아낌없이 버리다' },
          { id: 'd', text: '원래 크기보다 훨씬 크게 늘리다' },
        ],
        correctOptionId: 'a',
        explanation: '‘구별하다’는 성질이나 종류에 따라 갈라놓는다는 뜻이에요.',
        distractorRationales: { b: '‘합치다’와 반대예요.', c: '‘버리다’와 뜻이 달라요.', d: '‘늘리다’와 뜻이 달라요.' },
      },
      {
        id: 'g3-argon-0623',
        grade: 3,
        type: 'synonym_context',
        target: { lemma: '다짐하다', senseKey: '다짐하다/동사/74882-1' },
        stem: '‘출발하기 전에 친구들과 규칙을 꼭 지키겠다고 다짐했다.’에서 ‘다짐했다’의 뜻으로 알맞은 것은?',
        options: [
          { id: 'a', text: '앞으로 할 일을 굳게 마음먹었다' },
          { id: 'b', text: '바쁜 틈에 약속을 깜빡 잊었다' },
          { id: 'c', text: '중간에 귀찮아서 그만두었다' },
          { id: 'd', text: '남이 모르게 뒤로 숨겼다' },
        ],
        correctOptionId: 'a',
        explanation: '여기서 ‘다짐하다’는 앞으로 할 일을 굳게 마음먹는다는 뜻이에요.',
        distractorRationales: { b: '잊어버리는 것과 반대예요.', c: '중간에 그만두지 않고 끝까지 하려는 마음이에요.', d: '숨기는 행동이 아니에요.' },
      },
      {
        id: 'g6-argon-0935',
        grade: 6,
        type: 'usage',
        target: { lemma: '입론', senseKey: '입론-01' },
        stem: '‘입론’을 뜻에 맞게 쓴 문장은?',
        options: [
          { id: 'a', text: '상대편 설문 자료의 빈틈을 캐묻는 입론을 이어 갔다.' },
          { id: 'b', text: '찬성 측 첫 발언자가 주제에 대한 주장과 근거를 밝히며 입론을 폈다.' },
          { id: 'c', text: '발언이 모두 끝난 뒤 판정단이 표결로 최종 입론을 가렸다.' },
          { id: 'd', text: '두 모둠이 서로 양보해 절충안으로 최종 입론을 정했다.' },
        ],
        correctOptionId: 'b',
        explanation: '‘입론’은 토론 첫 발언에서 자기 측 주장과 근거를 세워 말함을 뜻해요.',
        distractorRationales: { a: '캐묻는 것은 질의예요.', c: '표결은 판정이에요.', d: '절충은 합의예요.' },
      },
      {
        id: 'g5-argon-0116',
        grade: 5,
        type: 'antonym',
        target: { lemma: '감싸다', senseKey: '감싸다-01' },
        stem: '‘깨지기 쉬운 도자기를 부드러운 천으로 감싸다’와 뜻이 반대되는 표현은 무엇일까요?',
        options: [
          { id: 'a', text: '싸개를 벗겨 겉으로 드러내다' },
          { id: 'b', text: '전체를 꼼꼼하게 둘러서 싸다' },
          { id: 'c', text: '겉면을 보자기로 폭 덮어 싸다' },
          { id: 'd', text: '사방을 부드럽게 감아 두르다' },
        ],
        correctOptionId: 'a',
        explanation: '‘감싸다’는 전체를 둘러 싸는 것이므로 벗겨 드러내는 것과 반대돼요.',
        distractorRationales: { b: '비슷한 뜻이에요.', c: '덮어 싸는 것은 비슷한 행동이에요.', d: '감아 두르는 것은 비슷한 행동이에요.' },
      },
      {
        id: 'g5-argon-0148',
        grade: 5,
        type: 'cloze',
        difficultyTier: 'challenge',
        variantTag: 'dialect',
        dialectRegion: '경상',
        target: { lemma: '단디', senseKey: '단디-01' },
        stem: '경상도 아버지께서 신발 끈을 단단히 묶으라며 “산길이 미끄러우니 끈을 (    ) 매거라.”라고 방언으로 당부하셨습니다.',
        options: [
          { id: 'a', text: '설마' },
          { id: 'b', text: '하필' },
          { id: 'c', text: '차마' },
          { id: 'd', text: '단디' },
        ],
        correctOptionId: 'd',
        explanation: '빈틈없이 꼭 조인다는 뜻의 표준어 ‘단단히’를 경상 방언으로 ‘단디’라고 해요.',
        distractorRationales: { a: '설마는 뜻이 달라요.', b: '하필은 뜻이 달라요.', c: '차마는 뜻이 달라요.' },
      },
      {
        id: 'g3-argon-0712',
        grade: 3,
        type: 'antonym',
        target: { lemma: '모퉁이', senseKey: '모퉁이-01' },
        stem: '‘담장 모퉁이를 돌아 걸어갔다.’에서 ‘모퉁이’처럼 꺾인 길과 모양이 반대인 곳은?',
        options: [
          { id: 'a', text: '구부러져서 돌아가는 자리' },
          { id: 'b', text: '꺾이지 않고 곧게 뻗은 자리' },
          { id: 'c', text: '네모난 담장이 꺾어진 자리' },
          { id: 'd', text: '길이 옆으로 굽어 도는 자리' },
        ],
        correctOptionId: 'b',
        explanation: '‘모퉁이’는 꺾여 돌아가는 자리이므로 곧게 뻗은 자리와 모양이 반대예요.',
        distractorRationales: { a: '모퉁이와 비슷한 모습이에요.', c: '꺾어진 자리는 모퉁이와 비슷해요.', d: '굽어 도는 자리는 모퉁이와 같아요.' },
      },
      {
        id: 'g6-argon-0097',
        grade: 6,
        type: 'cloze',
        difficultyTier: 'challenge',
        variantTag: 'dialect',
        dialectRegion: '제주',
        target: { lemma: '멜', senseKey: '멜-01' },
        stem: '제주 외할머니께서 바닷바람에 말린 은빛 생선을 냄비에 넣으시며 “국물을 우려내는 데는 제주 말로 멜, 표준어로 (    ) 한 줌이 최고지.”라고 하셨습니다.',
        options: [
          { id: 'a', text: '고등어' },
          { id: 'b', text: '삼치' },
          { id: 'c', text: '멸치' },
          { id: 'd', text: '갈치' },
        ],
        correctOptionId: 'c',
        explanation: '제주와 전라 방언 ‘멜’은 육수에 많이 쓰는 작은 바닷물고기 ‘멸치’를 뜻해요.',
        distractorRationales: { a: '등 푸른 큰 생선이에요.', b: '크기가 훨씬 큰 생선이에요.', d: '길쭉한 은빛 큰 생선이에요.' },
      },
      {
        id: 'g6-argon-0197',
        grade: 6,
        type: 'cloze',
        difficultyTier: 'challenge',
        variantTag: 'dialect',
        dialectRegion: '제주',
        target: { lemma: '멜', senseKey: '멜-02' },
        stem: '제주 삼촌이 바닷가에서 뼈째 조려 먹는 작은 은빛 (    ) 반찬을 올리며 “예전엔 이걸 멜이라 불렀지.”라고 하셨습니다.',
        options: [
          { id: 'a', text: '멸치' },
          { id: 'b', text: '꽁치' },
          { id: 'c', text: '전어' },
          { id: 'd', text: '빙어' },
        ],
        correctOptionId: 'a',
        explanation: '제주·전라 방언 ‘멜’은 볶음이나 육수에 많이 쓰는 작은 바닷물고기 ‘멸치’를 뜻해요.',
        distractorRationales: { b: '크기가 더 큰 생선이에요.', c: '가을 전어는 다른 생선이에요.', d: '민물·기수 물고기예요.' },
      },
    ];

    for (const draft of drafts) {
      expect(lintQuestion(draft), `${draft.id} 기본 린트`).toEqual([]);
      expect(lintSemanticQuality(draft), `${draft.id} 의미 린트`).toEqual([]);
    }
  });
});
