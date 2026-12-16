/**
 * 공개 닉네임의 욕설·비속어 차단(2026-12-16 사용자 요청).
 *
 * 화면(`cleanPublicNickname`)과 서버(`server/src/nickname.ts`)가 같은 함수를 쓴다.
 * 원칙: 누가 봐도 욕설·성적 표현·혐오 표현·자해 표현인 것만 막는다. 지나친 규제를 피하려고
 * '시바견·새끼손가락·졸라맨·보지 마·자지러지다·등신대'처럼 평범한 말에 섞인 글자는 통과시키고,
 * '미친·꺼져·닥쳐·찐따'처럼 거칠지만 욕설로 보기 어려운 말은 막지 않는다.
 *
 * 우회 대비: 띄어쓰기·숫자·기호를 끼운 글('시1발', '개 새 끼', 'f*ck', 'ㅅ.ㅂ')과 자모만 쓴 글('ㅅㅂ', 'ㅄ')도 잡는다.
 * NFKC가 호환 자모(ㅅ)를 첫소리·끝소리 자모(ᄉ·ᆹ)로 바꾸므로 비교 전에 호환 자모로 되돌린다.
 */

const CHOSEONG = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNGSEONG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONGSEONG = 'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';

/** 첫소리(U+1100~)·가운뎃소리(U+1161~)·끝소리(U+11A8~) 자모를 호환 자모(U+3131~)로 바꾼다. */
function toCompatibilityJamo(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x1100 && code < 0x1100 + CHOSEONG.length) out += CHOSEONG[code - 0x1100];
    else if (code === 0x1121) out += 'ㅄ'; // 호환 자모 ㅄ은 NFKC 뒤 옛 첫소리 ᄡ가 된다
    else if (code >= 0x1161 && code < 0x1161 + JUNGSEONG.length) out += JUNGSEONG[code - 0x1161];
    else if (code >= 0x11a8 && code < 0x11a8 + JONGSEONG.length) out += JONGSEONG[code - 0x11a8];
    else out += ch;
  }
  return out;
}

/** 평범한 말인데 막을 글자가 들어 있는 낱말. 비교 전에 지운다(지운 뒤 남은 글에 욕이 있으면 그대로 막힌다). */
const ALLOWED_WORDS = [
  '시바견', '시바이누', '새끼손가락', '새끼발가락', '등신대', '자지러',
  '보지마', '보지말', '보지않', '보지못', '보지도', '보지만',
  '자지마', '자지말', '자지않', '자지못', '자지도', '자지만',
];

/** 한글(완성형·호환 자모)만 남긴 글에서 찾는 표현. */
const HANGUL_PATTERNS: readonly RegExp[] = [
  // 씨발 계열('시바'는 개 품종이라 막지 않는다)
  /(씨|쒸|씌|쓔|싀)(발|빨|팔|벌|뻘|바|불|벨)/,
  /(시|쉬)(발|빨|팔|벌|뻘)/,
  /[ㅅㅆ]ㅂ|[ㅅㅆ](발|빨|팔)|(씨|시)ㅂ/,
  // 병신·지랄·좆·존나·염병·썅·등신
  /(병|븅|빙|뷩|볭)(신|싄|쉰|딱)|ㅂㅅ|ㅄ/,
  /(지|찌)(랄|럴)|ㅈㄹ/,
  /좆|좃|좇같|ㅈ같|존(나|니|내)/,
  /(염|옘|얌)병/,
  /썅|쌍(년|놈)/,
  /등신/,
  // 개새끼 계열('번개같은·무지개같은'을 막지 않도록 '개같'은 맨 앞일 때만)
  /개(새|쌔|섀|세|쉐|쇄|색)(끼|기|키|히)|개(년|놈)|^개같|개돼지|개쓰레기/,
  /^(이|저|그|니|너)(새|쌔|섀)(끼|기|키)/,
  /(미친|씹|좆|느금|병신|호로|후레)(새|쌔|섀)(끼|기|키)/,
  /미친(놈|년|넘|새|개)/,
  /씹(새|쌔|할|창|년|놈|팔|덕|탱|같|빨)|^씹$/,
  /(호로|후레)(자식|새끼|아들)/,
  // 부모 욕
  /니(애|에)(미|비)|느(금|개비)|니미럴|니기미|(애|에)(미|비)(뒤|없)|(엠|앰|엄)창/,
  // 성적 표현
  /섹스|쎅스|섹쓰|야동|포르노|보지|자지|딸딸이|딸치|꼴리|꼴려|보빨|섹파|창녀|걸레년/,
  /강간|성폭행|성추행/,
  // 자해·위협
  /자살|자해|뒤져라|뒤질래|뒈져|디져라|디질래|죽여버/,
  // 혐오 표현('니거'는 '니 거야'와 겹쳐 로마자 쪽에서만 막는다)
  /한남충|맘충|급식충|틀딱|김치녀|된장녀|짱깨|쪽바리|쪽발이|조센징|깜둥/,
  // 손가락 욕(ㅗ만으로 된 닉네임)
  /^ㅗ+$/,
];

/** 한글과 숫자를 함께 남긴 글에서 찾는 표현(숫자로 쓴 욕). */
const HANGUL_DIGIT_PATTERNS: readonly RegExp[] = [/18(놈|년|새|쌔|럼|색)|십팔(놈|년|새)/];

/** 로마자(숫자 바꿔 읽기 포함)만 남긴 글에서 찾는 표현. */
const LATIN_PATTERNS: readonly RegExp[] = [
  /fuck|fuk|fck|phuck|shit|bitch|biatch|cunt|nigg|fagg|asshole|motherf|porn|sex|retard|whore|slut/,
  /s+h?i+b+a+l|byung?sin|byeong?sin|byung?shin|jiral|gaesaek|gaesaki/,
];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

/** 닉네임이 욕설·비속어·혐오·성적·자해 표현이면 true. 입력은 정규화 전이어도 된다. */
export function isBlockedNickname(raw: string): boolean {
  const text = toCompatibilityJamo(raw.normalize('NFKC')).toLowerCase();
  const hangulOnly = (s: string) => s.replace(/[^가-힣ㄱ-ㅣ]/g, '');
  let hangul = hangulOnly(text);
  for (const word of ALLOWED_WORDS) hangul = hangul.split(word).join('');
  if (HANGUL_PATTERNS.some(re => re.test(hangul))) return true;

  const hangulDigits = text.replace(/[^가-힣ㄱ-ㅣ0-9]/g, '');
  if (HANGUL_DIGIT_PATTERNS.some(re => re.test(hangulDigits))) return true;

  const latin = [...text].map(ch => LEET[ch] ?? ch).join('').replace(/[^a-z]/g, '');
  return LATIN_PATTERNS.some(re => re.test(latin));
}
