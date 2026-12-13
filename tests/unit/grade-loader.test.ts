import { expect, it, vi } from 'vitest';
import { createGradeLoader } from '../../src/content/gradeLoader';
import { readingLoad, sharedBankFileSchema, type BankManifest } from '../../src/contracts/questions';

const bank = sharedBankFileSchema.parse({ bankId: 'g5', bankVersion: 'fixture-v1', grade: 5, status: 'published',
  questions: Array.from({ length: 30 }, (_, i) => ({
    id: `g5-loader-${String(i + 1).padStart(4, '0')}`, revision: 1, status: 'published', grade: 5,
    type: 'definition', difficultyTier: 'core', variantTag: 'standard',
    target: { lemma: `시험어${i}`, partOfSpeech: '명사', senseKey: `fixture/${i}` },
    stem: `시험용 낱말 ${i}의 뜻을 고르세요.`,
    options: [{ id: 'a', text: '첫째 뜻' }, { id: 'b', text: '둘째 뜻' }, { id: 'c', text: '셋째 뜻' }, { id: 'd', text: '넷째 뜻' }],
    correctOptionId: 'a', explanation: '시험에서 쓰는 뜻이에요.', distractorRationales: { b: '다른 뜻이에요.', c: '다른 뜻이에요.', d: '다른 뜻이에요.' },
  })),
});
const manifest: BankManifest = { schemaVersion: '1', banks: [
  { grade: 5, bankId: 'g5', bankVersion: 'fixture-v1', questionCount: 30, ownCount: 30, sharedCount: 0 },
] };

it('공개 목록만으로 이용 가능 여부를 알고, 요청을 합쳐 한 번만 파일을 읽는다', async () => {
  const fetchBank = vi.fn(async () => bank), loader = createGradeLoader(manifest, { 5: fetchBank });
  const changed = vi.fn();
  const unsubscribe = loader.subscribe(changed);
  expect(loader.state(5)).toBe('unloaded');
  expect(loader.state(6)).toBe('unavailable');
  expect(await loader.load(6)).toBeNull();
  expect(fetchBank).not.toHaveBeenCalled();
  const first = loader.load(5), second = loader.load(5);
  expect(first).toBe(second);
  expect(loader.state(5)).toBe('loading');
  expect(loader.peek(5)).toBeNull();
  await first;
  expect(loader.state(5)).toBe('ready');
  expect(loader.peek(5)?.bankVersion).toBe('fixture-v1');
  expect(await loader.load(5)).toBe(loader.peek(5));
  expect(fetchBank).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenCalledTimes(2);
  unsubscribe();
});

it('전송 실패는 미공개와 구분하고, 다시 요청하면 재시도한다', async () => {
  const fetchBank = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(bank);
  const loader = createGradeLoader(manifest, { 5: fetchBank });
  await expect(loader.load(5)).rejects.toThrow('network');
  expect(loader.state(5)).toBe('error');
  expect(loader.available(5)).toBe(true);
  expect(loader.peek(5)).toBeNull();
  await loader.load(5);
  expect(loader.state(5)).toBe('ready');
  expect(fetchBank).toHaveBeenCalledTimes(2);
});

it.each([
  ['판 번호', { ...bank, bankVersion: 'stale' }],
  ['문항 수', { ...bank, questions: [...bank.questions, { ...bank.questions[0]!, id: 'g5-loader-0031' }] }],
  ['후보 은행', { ...bank, status: 'verified_candidate', questions: bank.questions.map(q => ({ ...q, status: 'verified_candidate' })) }],
])('%s가 목록과 다르면 적재하지 않는다', async (_name, incoming) => {
  const loader = createGradeLoader(manifest, { 5: async () => incoming });
  await expect(loader.load(5)).rejects.toThrow();
  expect(loader.state(5)).toBe('error');
  expect(loader.peek(5)).toBeNull();
});

it('WP-C2-07: prefetch는 중복 요청을 내지 않고 실패를 외부로 던지지 않는다', async () => {
  const fetchBank = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(bank);
  const loader = createGradeLoader(manifest, { 5: fetchBank });
  expect(() => loader.prefetch(6)).not.toThrow();
  expect(fetchBank).not.toHaveBeenCalled();

  loader.prefetch(5);
  loader.prefetch(5);
  await vi.waitFor(() => expect(loader.state(5)).toBe('error'));
  expect(fetchBank).toHaveBeenCalledTimes(1);

  await expect(loader.load(5)).resolves.toEqual(bank);
  expect(loader.state(5)).toBe('ready');
  loader.prefetch(5);
  expect(fetchBank).toHaveBeenCalledTimes(2);
});

it('A2 runtime 모드: 정상 공개 은행을 적재하고 매니페스트 불일치·표본 손상은 거절한다', async () => {
  const okLoader = createGradeLoader(manifest, { 5: async () => bank }, {}, { validate: 'runtime' });
  await expect(okLoader.load(5)).resolves.toEqual(bank);
  expect(okLoader.state(5)).toBe('ready');

  const invalidCases: Array<[string, unknown]> = [
    ['판 번호', { ...bank, bankVersion: 'stale' }],
    ['문항 수', { ...bank, questions: [...bank.questions, { ...bank.questions[0]!, id: 'g5-loader-0031' }] }],
    ['후보 은행', { ...bank, status: 'verified_candidate', questions: bank.questions.map(q => ({ ...q, status: 'verified_candidate' })) }],
    ['알 수 없는 키', { ...bank, extraKey: true }],
    ['표본 문항 손상', { ...bank, questions: [{ ...bank.questions[0]!, options: bank.questions[0]!.options.slice(0, 2) }, ...bank.questions.slice(1)] }],
  ];
  for (const [label, incoming] of invalidCases) {
    const badLoader = createGradeLoader(manifest, { 5: async () => incoming }, {}, { validate: 'runtime' });
    await expect(badLoader.load(5), label).rejects.toThrow();
    expect(badLoader.state(5), label).toBe('error');
    expect(badLoader.peek(5), label).toBeNull();
  }
});

it('A2 readingLoad는 NFC와 NFD 한글 문자열에서 동일한 음절 수를 반환한다', () => {
  const nfc = {
    stem: '가나다라 (    ) 마바사',
    options: [
      { id: 'a' as const, text: '하늘' },
      { id: 'b' as const, text: '바다' },
      { id: 'c' as const, text: '구름' },
      { id: 'd' as const, text: '바람' },
    ],
  };
  const nfd = {
    stem: nfc.stem.normalize('NFD'),
    options: nfc.options.map(o => ({ ...o, text: o.text.normalize('NFD') })),
  };
  expect(readingLoad(nfc)).toBe(15);
  expect(readingLoad(nfd)).toBe(15);
});
