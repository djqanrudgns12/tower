import {
  bankFileSchema,
  bankManifestSchema,
  bankQuestionSchema,
  sharedBankFileSchema,
  sharedBankQuestionSchema,
  type BankFile,
  type BankManifest,
} from '../contracts/questions';

export type GradeLoadState = 'unavailable' | 'unloaded' | 'loading' | 'ready' | 'error';
export type BankLoader = () => Promise<unknown>;
export type BankValidationMode = 'full' | 'runtime';

export interface GradeLoaderOptions {
  /** full: 전 문항 zod 검사(개발·시험 기본), runtime: 머리·매니페스트 일치 전수 검사 + 표본 zod 검사(운영 기본). */
  validate?: BankValidationMode;
}

const RUNTIME_BANK_KEYS = new Set(['bankId', 'bankVersion', 'grade', 'status', 'note', 'questions']);
const RUNTIME_SAMPLE_COUNT = 8;

function sampleIndices(length: number): number[] {
  if (length <= RUNTIME_SAMPLE_COUNT) return Array.from({ length }, (_, i) => i);
  const indices: number[] = [];
  const last = length - 1;
  for (let i = 0; i < RUNTIME_SAMPLE_COUNT; i++) {
    const idx = Math.round((i * last) / (RUNTIME_SAMPLE_COUNT - 1));
    if (indices.length === 0 || indices[indices.length - 1] !== idx) indices.push(idx);
  }
  return indices;
}

/**
 * 운영 런타임 경량 검사: 빌드·시험(validate:content, bank-build.test)이 전 문항 스키마를 보장하므로
 * 런타임에서는 은행 머리 구조·전 문항 상태/학년·매니페스트 일치(판 번호·문항 수·자기 학년 수)와
 * 균등 표본(최대 8문항 + 공유 문항 1건)의 zod 스키마만 검사한다.
 */
function parseBankRuntime(raw: unknown, grade: number, entry: BankManifest['banks'][number] | undefined): BankFile {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('문제은행 형식이 올바르지 않다');
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!RUNTIME_BANK_KEYS.has(key)) throw new Error(`알 수 없는 문제은행 키: ${key}`);
  }
  const { bankId, bankVersion, grade: rawGrade, status, note, questions } = obj;
  if (
    typeof bankId !== 'string' || bankId.length === 0
    || typeof bankVersion !== 'string' || bankVersion.length === 0
    || typeof rawGrade !== 'number' || !Number.isInteger(rawGrade) || rawGrade < 3 || rawGrade > 6
    || (status !== 'published' && status !== 'verified_candidate' && status !== 'dev_fixture')
    || (note !== undefined && typeof note !== 'string')
    || !Array.isArray(questions) || questions.length === 0
  ) {
    throw new Error('문제은행 머리 형식이 올바르지 않다');
  }
  if (rawGrade !== grade || (entry ? status !== 'published' : status !== 'dev_fixture')) {
    throw new Error('요청한 학년·공개 상태와 은행이 다르다');
  }
  let ownCount = 0;
  let firstSharedIdx = -1;
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i] as Record<string, unknown> | null;
    if (typeof q !== 'object' || q === null || typeof q.id !== 'string' || q.id.length === 0 || q.status !== status) {
      throw new Error('문제은행 문항의 기본 상태가 올바르지 않다');
    }
    if (q.grade === grade) ownCount++;
    else if (entry && q.grade === grade - 1) {
      if (firstSharedIdx === -1) firstSharedIdx = i;
    } else {
      throw new Error('문제은행 문항의 학년이 은행과 다르다');
    }
  }
  if (entry && (bankId !== entry.bankId || bankVersion !== entry.bankVersion
    || questions.length !== entry.questionCount || ownCount !== entry.ownCount)) {
    throw new Error('문제 목록과 은행의 판 번호·문항 수가 다르다');
  }
  const questionSchema = entry ? sharedBankQuestionSchema : bankQuestionSchema;
  const indices = sampleIndices(questions.length);
  if (firstSharedIdx !== -1 && !indices.includes(firstSharedIdx)) indices.push(firstSharedIdx);
  for (const idx of indices) {
    questionSchema.parse(questions[idx]);
  }
  return raw as BankFile;
}

/** 학년별 요청을 합치고 실패한 요청은 사용자가 다시 시도할 수 있게 비운다. */
export function createGradeLoader(
  rawManifest: BankManifest,
  loaders: Readonly<Record<number, BankLoader>>,
  fallbacks: Readonly<Record<number, BankLoader>> = {},
  options: GradeLoaderOptions = {},
) {
  const manifest = bankManifestSchema.parse(rawManifest);
  const validateMode: BankValidationMode = options.validate ?? (import.meta.env.PROD ? 'runtime' : 'full');
  const entries = new Map(manifest.banks.map(bank => [bank.grade, bank]));
  const banks = new Map<number, BankFile>();
  const pending = new Map<number, Promise<BankFile | null>>();
  const states = new Map<number, GradeLoadState>();
  const listeners = new Set<() => void>();
  const available = (grade: number) => entries.has(grade) || grade in fallbacks;
  const notify = () => { for (const listener of listeners) listener(); };
  return {
    publishedGrades: manifest.banks.map(bank => bank.grade),
    available,
    peek: (grade: number): BankFile | null => banks.get(grade) ?? null,
    state: (grade: number): GradeLoadState => states.get(grade) ?? (available(grade) ? 'unloaded' : 'unavailable'),
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    load,
    prefetch(grade: number): void {
      if (banks.has(grade) || pending.has(grade) || !available(grade)) return;
      void load(grade).catch(() => undefined);
    },
  };
  function load(grade: number): Promise<BankFile | null> {
    if (banks.has(grade)) return Promise.resolve(banks.get(grade)!);
    const running = pending.get(grade);
    if (running) return running;
    if (!available(grade)) return Promise.resolve(null);
    const entry = entries.get(grade);
    const promise = Promise.resolve().then(async () => {
      const loader = entry ? loaders[grade] : fallbacks[grade];
      if (!loader) throw new Error(`${grade}학년 문제 파일을 찾을 수 없다`);
      const raw = await loader();
      let bank: BankFile;
      if (validateMode === 'runtime') {
        bank = parseBankRuntime(raw, grade, entry);
      } else {
        bank = entry ? sharedBankFileSchema.parse(raw) : bankFileSchema.parse(raw);
        if (bank.grade !== grade || (entry ? bank.status !== 'published' : bank.status !== 'dev_fixture')) {
          throw new Error('요청한 학년·공개 상태와 은행이 다르다');
        }
        if (entry) {
          let ownCount = 0;
          for (let i = 0; i < bank.questions.length; i++) {
            if (bank.questions[i]!.grade === grade) ownCount++;
          }
          if (bank.bankId !== entry.bankId || bank.bankVersion !== entry.bankVersion
            || bank.questions.length !== entry.questionCount || ownCount !== entry.ownCount) {
            throw new Error('문제 목록과 은행의 판 번호·문항 수가 다르다');
          }
        }
      }
      banks.set(grade, bank); states.set(grade, 'ready'); notify(); return bank;
    }).catch((error: unknown) => { states.set(grade, 'error'); notify(); throw error; }).finally(() => { pending.delete(grade); });
    pending.set(grade, promise); states.set(grade, 'loading'); notify();
    return promise;
  }
}
