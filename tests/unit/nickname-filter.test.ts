import { describe, expect, it } from 'vitest';
import { listRecommendableNicknames } from '../../src/application/lobby';
import { cleanPublicNickname } from '../../src/contracts/lobby';
import { isBlockedNickname } from '../../src/contracts/nicknameFilter';
import { cleanNickname } from '../../src/ui/copy';

// 누가 봐도 욕설·비속어·성적·혐오·자해 표현. 띄어쓰기·숫자·기호·자모·로마자로 바꿔 써도 막힌다.
const BLOCKED = [
  '씨발', '시발점', '시1발', '씨 바', 'ㅅㅂ', 'ㅆㅂ왕', 'ㅅ.ㅂ', '쉬벌',
  '병신', '븅신', '빙1신', 'ㅂㅅ', 'ㅄ', '등신',
  '개새끼', '개색기', '개 새 끼', '이새끼야', '미친놈', '미친새끼', '호로자식',
  '지랄', 'ㅈㄹ', '좆밥', '존나강함', '썅년', '씹새', '염병', '니애미', '느금마', '엠창',
  '섹스왕', '야동왕', '보지', '자지왕', '꼴리네', '강간', '자살각', '뒤져라',
  '한남충', '짱깨', '쪽바리', '18놈', 'ㅗㅗ',
  'fuck', 'FuCk', 'f u c k', 'fu*k', 'sh1t', 'bitch', 'nigga', 'sibal', 'byungsin', 'p0rn',
];

// 평범한 말에 막을 글자가 섞였거나, 거칠어도 욕설로 보기 어려운 말. 지나치게 막지 않는다.
const ALLOWED = [
  '시바견', '시바', '새끼손가락', '새끼곰', '졸라맨', '보지마세요', '자지마', '자지러지는',
  '쌍둥이', '개구리', '개미대장', '번개같은', '무지개같은', '꿈을좇는소년', '미친토끼', '십팔번노래',
  '등신대', '걸레질왕', '흑돼지', '곤충박사', '이건니거야', '멸치대가리', '꺼져라모기',
  '하하호호', '김금붕어', '슈퍼잼민', '급식특공대', '섹시한펭귄', 'Kim 2024', 'class', 'Essay',
];

describe('닉네임 욕설·비속어 차단(nicknameFilter)', () => {
  it.each(BLOCKED)('막는다: %s', name => {
    expect(isBlockedNickname(name)).toBe(true);
  });

  it.each(ALLOWED)('막지 않는다: %s', name => {
    expect(isBlockedNickname(name)).toBe(false);
  });

  it('랜덤 추천이 낼 수 있는 닉네임은 하나도 막히지 않는다(전수)', () => {
    const all = listRecommendableNicknames();
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter(isBlockedNickname)).toEqual([]);
  });

  it('공개 닉네임 판정에 연결돼 있고, 화면에는 「닉네임」으로 보인다', () => {
    expect(cleanPublicNickname('개새끼').error).toBe('욕설이나 나쁜 말은 별명으로 쓸 수 없어요');
    expect(cleanNickname('개 새 끼').error).toBe('욕설이나 나쁜 말은 닉네임으로 쓸 수 없어요');
    expect(cleanNickname('시바견').error).toBeNull();
  });
});
