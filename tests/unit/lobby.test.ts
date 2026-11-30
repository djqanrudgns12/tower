import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULTS, gradeContent } from '../../src/content';
import * as content from '../../src/content';
import publishedGrade3 from '../../src/content/questions/grade3.json';
import { bankFileSchema } from '../../src/contracts/questions';
import { computeHonorPoints, isRankableRun, kstDateKey, kstIsoWeekKey, matchesRegradedRun, regradeRunAnswers } from '../../src/contracts/lobby';
import {
  getOwnGradeStudyCards,
  loadAllStudyCards,
  pickRandomInitialStudyIndex,
  pickRandomStudyCard,
  pickRandomStudyGrade,
  pickRandomStudyIndex,
  recommendNickname,
  selectDailySteleCards,
} from '../../src/application/lobby';
import {
  addRecord,
  clearLocalHistory,
  enqueueRunSync,
  listPendingRunSyncs,
  listRecords,
  resetDbConnection,
  type RunRecord,
} from '../../src/persistence/db';
import {
  buildLocalRanking,
  drainAbandonedRunStash,
  fetchRanking,
} from '../../src/persistence/lobbyClient';
import { isRecordSharingEnabled, normalizeSettings, type Settings } from '../../src/persistence/settings';
import { SoundDirector } from '../../src/ui/audio/sound';
import { cleanNickname } from '../../src/ui/copy';

const sampleRecord = (overrides: Partial<RunRecord>): RunRecord => ({
  runId: crypto.randomUUID(),
  nickname: '하늘바람',
  grade: 3,
  difficulty: 'Normal',
  mapId: 'garden_u',
  pt: 1200,
  completedWave: 6,
  endedAtWave: 7,
  correct: 14,
  wrong: 2,
  skipped: 1,
  endedAt: '2026-10-30T03:00:00.000Z',
  endReason: 'DEFEAT',
  contentMode: 'published',
  balanceVersion: '2.0.0',
  bankVersion: 'pub-test',
  ...overrides,
});

const publicBank = bankFileSchema.parse(publishedGrade3);
function usePublicBanks() {
  const original = content.gradeContent;
  vi.spyOn(content, 'gradeContent').mockImplementation(g => ({ ...original(g), bank: g === 3 ? publicBank : null }));
}

describe('랜딩 로비 · 설정 v2 · 비석 학습 · 세분화 랭킹 단위 검증', () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(async () => {
    await resetDbConnection();
    await clearLocalHistory();
  });

  it('Settings v1 저장본에서 v2 확장 필드로 손실 없이 정규화하고 motionMode ↔ reducedMotion을 동기화한다', () => {
    const base: Settings = {
      fontScale: 'base',
      reducedMotion: false,
      lastDifficulty: 'Normal',
      lastNickname: '',
      playerId: 'p-1',
      practiceSeen: false,
      soundOn: true,
      lastGrade: 3,
      bgmVolume: 0.2,
      sfxVolume: 0.4,
      motionMode: 'full',
      highContrastMap: false,
      showKeyHints: true,
      lastSchoolName: '',
      lastSchoolCode: '',
    };

    const migrated = normalizeSettings(base, { reducedMotion: true, lastNickname: '솔방울' });
    expect(migrated.motionMode).toBe('minimal');
    expect(migrated.reducedMotion).toBe(true);
    expect(migrated.lastNickname).toBe('솔방울');

    const simple = normalizeSettings(migrated, { motionMode: 'simple' });
    expect(simple.motionMode).toBe('simple');
    expect(simple.reducedMotion).toBe(false);

    // 허용 단계 밖의 볼륨 값은 가장 가까운 단계로 클램프된다.
    const clamped = normalizeSettings(base, { bgmVolume: 0.99 as Settings['bgmVolume'], sfxVolume: 0.38 as Settings['sfxVolume'] });
    expect(clamped.bgmVolume).toBe(0.5);
    expect(clamped.sfxVolume).toBe(0.4);
  });

  it('SoundDirector.setVolumes와 preview가 배경 루프를 켜지 않고 즉시 게인과 효과음을 반영한다', () => {
    const gains: { value: number }[] = [];
    let oscillators = 0;
    const fakeCtx = {
      currentTime: 0,
      state: 'running',
      destination: {},
      createGain: () => {
        const node = {
          gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
        gains.push(node.gain);
        return node;
      },
      createOscillator: () => {
        oscillators++;
        return {
          type: 'sine',
          frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      },
      resume: vi.fn(() => Promise.resolve()),
      suspend: vi.fn(() => Promise.resolve()),
      close: vi.fn(() => Promise.resolve()),
    };

    const sd = new SoundDirector(DEFAULTS.audio, 5, () => fakeCtx as unknown as AudioContext);
    sd.setVolumes(0.35, 0.6);
    sd.preview('correct');
    sd.setEnabled(true);
    sd.setPaused(false);
    sd.setVolumes(0.2, 0.4);
    expect(sd.bgmRunning).toBe(false);
    expect(oscillators).toBeGreaterThan(0);
    // 첫 createGain은 sfxBus(0.6), 두 번째는 bgmBus(0.35)
    expect(gains[0]?.value).toBe(0.4);
    expect(gains[1]?.value).toBe(0.2);
    sd.dispose();
  });

  it('다중 문형 별명 랜덤 추천기(recommendNickname)는 500회 연속 호출해도 cleanNickname을 100% 통과하고 높은 다양성을 보장한다', () => {
    let prev = '';
    const sample100 = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const next = recommendNickname(prev);
      expect(cleanNickname(next)).toEqual({ value: next, error: null });
      expect(next).not.toBe(prev);
      if (i < 100) sample100.add(next);
      prev = next;
    }
    expect(sample100.size).toBeGreaterThanOrEqual(80);
  });

  it('오늘의 낱말 공부(selectDailySteleCards · pickRandomStudyIndex)는 5개 제한 없이 다양한 수준의 등록 낱말을 추출·순환하고 철회 문항을 배제한다', () => {
    usePublicBanks();
    const d1 = new Date('2026-10-29T15:05:00.000Z'); // KST 2026-10-30 00:05
    const d2 = new Date('2026-10-30T14:55:00.000Z'); // KST 2026-10-30 23:55 (같은 KST 일자)
    expect(kstDateKey(d1)).toBe('2026-10-30');
    expect(kstDateKey(d2)).toBe('2026-10-30');

    const cardsA = selectDailySteleCards(3, d1);
    const cardsB = selectDailySteleCards(3, d2);
    expect(cardsA.length).toBeGreaterThan(20);
    expect(cardsA).toEqual(cardsB);

    // 다양한 수준(levelLabel)이 고르게 포함되고 랜덤 선택기가 서로 다른 수준·미방문 낱말을 우선 순환하는지 확인
    const distinctLevels = new Set(cardsA.map(c => c.levelLabel));
    expect(distinctLevels.size).toBeGreaterThanOrEqual(4);
    expect(new Set(cardsA.map(c => c.gradeLabel))).toEqual(new Set(['3학년']));
    expect(selectDailySteleCards(4, d1)).toEqual([]);

    const visited = new Set<number>([0]);
    let current = 0;
    const sampledLevels = new Set<string>([cardsA[0]!.levelLabel]);
    for (let i = 0; i < 10; i++) {
      const next = pickRandomStudyIndex(cardsA, current, visited);
      expect(next).not.toBe(current);
      expect(visited.has(next)).toBe(false);
      visited.add(next);
      sampledLevels.add(cardsA[next]!.levelLabel);
      current = next;
    }
    expect(sampledLevels.size).toBeGreaterThanOrEqual(3);

    // 해당 senseKey의 모든 문항을 철회 목록에 넣으면 결과에서 즉시 빠진다(L11).
    const targetGrade = Number.parseInt(cardsA[0]!.gradeLabel, 10);
    const bank = gradeContent(targetGrade).bank!;
    const retractedTarget = bank.questions.find(q => q.id === cardsA[0]!.questionId)!;
    const sameSenseEntries = [3, 4, 5, 6]
      .flatMap(g => gradeContent(g).bank?.questions ?? [])
      .filter(q => q.target.senseKey === retractedTarget.target.senseKey)
      .map(q => ({
        questionId: q.id,
        revision: q.revision,
        reason: '검증 테스트 철회',
        retractedAt: '2026-10-30T00:00:00Z',
      }));
    const filtered = selectDailySteleCards(3, d1, {
      listVersion: '1',
      entries: sameSenseEntries,
    });
    expect(filtered.some(c => c.lemma === retractedTarget.target.lemma && c.partOfSpeech === retractedTarget.target.partOfSpeech && c.questionId === retractedTarget.id)).toBe(false);
  });

  it('전체 낱말 로더(loadAllStudyCards)는 공개 은행만 정제하고 후보 학년을 노출하지 않는다', async () => {
    usePublicBanks();
    const allCards = await loadAllStudyCards();
    const publicIds = new Set(publicBank.questions.map(q => q.id));
    expect(allCards.length).toBeGreaterThan(20);
    expect(allCards.every(c => publicIds.has(c.questionId))).toBe(true);

    const grades = new Set(allCards.map(c => c.gradeLabel));
    expect(grades).toEqual(new Set(['3학년']));

    for (const card of allCards) {
      expect(card.lemma.length).toBeGreaterThan(0);
      expect(card.meaning.length).toBeGreaterThan(0);
      const example = `${card.examplePrefix}${card.exampleHighlight}${card.exampleSuffix}`.trim();
      expect(example.length).toBeGreaterThanOrEqual(4);
      expect(example).not.toMatch(/무엇일까요|알맞은\s*것은|고르시오|고르세요|골라\s*보세요|빈칸에\s*들어갈|\(\s*\)/);
    }

    const startIdx = pickRandomInitialStudyIndex(allCards.length);
    expect(startIdx).toBeGreaterThanOrEqual(0);
    expect(startIdx).toBeLessThan(allCards.length);

    const visited = new Set<number>([startIdx]);
    let cur = startIdx;
    const sampledGrades = new Set<string>([allCards[cur]!.gradeLabel]);
    for (let i = 0; i < 30; i++) {
      const next = pickRandomStudyIndex(allCards, cur, visited);
      expect(next).not.toBe(cur);
      expect(allCards[next]!.lemma).not.toBe(allCards[cur]!.lemma);
      expect(visited.has(next)).toBe(false);
      visited.add(next);
      sampledGrades.add(allCards[next]!.gradeLabel);
      cur = next;
    }
    expect(sampledGrades).toEqual(new Set(['3학년']));

    const target = allCards[0]!;
    const afterRetract = await loadAllStudyCards({
      listVersion: '1',
      entries: [{
        questionId: target.questionId,
        revision: 1,
        reason: '단위 검증 철회',
        retractedAt: '2026-10-30T00:00:00Z',
      }],
    });
    expect(afterRetract.some(c => c.questionId === target.questionId)).toBe(false);
  });

  it('pickRandomStudyGrade는 전학년(3~6학년)을 연속 중복 없이 고르게 순환하고 단일·빈 배열에서도 안전하다', () => {
    const grades = [3, 4, 5, 6] as const;
    expect(pickRandomStudyGrade([], 3, [])).toBeNull();
    expect(pickRandomStudyGrade([3], 3, [])).toEqual({ grade: 3, remaining: [] });

    let current: number | null = 3;
    let remaining: number[] = [];
    const seen: number[] = [];
    for (let i = 0; i < 12; i++) {
      const picked = pickRandomStudyGrade(grades, current, remaining);
      expect(picked).not.toBeNull();
      expect(picked!.grade).not.toBe(current);
      seen.push(picked!.grade);
      current = picked!.grade;
      remaining = picked!.remaining;
    }

    expect(new Set(seen)).toEqual(new Set([3, 4, 5, 6]));
    // 첫 3회 리필 블록(3 제외 4·5·6)과 다음 3회 리필 블록(직전 학년 제외 나머지 3개)이 중복 없이 순환된다.
    expect(new Set(seen.slice(0, 3))).toEqual(new Set([4, 5, 6]));
    expect(new Set(seen.slice(3, 6))).toEqual(new Set(grades.filter(g => g !== seen[2])));
  });

  it('getOwnGradeStudyCards와 pickRandomStudyCard는 원학년 문항만 추출하고 철회 문항과 직전 표제어를 배제한다', () => {
    usePublicBanks();
    const g3Cards = getOwnGradeStudyCards(3);
    expect(g3Cards.length).toBeGreaterThan(20);
    expect(g3Cards.every(c => c.gradeLabel === '3학년')).toBe(true);
    expect(getOwnGradeStudyCards(4)).toEqual([]);

    const current = g3Cards[0]!;
    const visited = new Set<string>([current.questionId]);
    const next = pickRandomStudyCard(g3Cards, current, visited);
    expect(next).not.toBeNull();
    expect(next!.questionId).not.toBe(current.questionId);
    expect(next!.lemma).not.toBe(current.lemma);

    const retracted = getOwnGradeStudyCards(3, {
      listVersion: '1',
      entries: [{
        questionId: current.questionId,
        revision: 1,
        reason: '원학년 철회 검증',
        retractedAt: '2026-11-30T00:00:00Z',
      }],
    });
    expect(retracted.some(c => c.questionId === current.questionId)).toBe(false);
  });

  it('원정 명예점(computeHonorPoints)은 1웨이브 이상 지킨 판만 반영하고 0웨이브·0점 판은 0점 처리한다', () => {
    expect(computeHonorPoints({ pt: 900, difficulty: 'Crazy', completedWave: 0, correct: 5 })).toBe(0);
    expect(computeHonorPoints({ pt: 0, difficulty: 'Crazy', completedWave: 0, correct: 5 })).toBe(0);
    expect(computeHonorPoints({ pt: -10, difficulty: 'Normal', completedWave: 0, correct: 1 })).toBe(0);
    // 음수 점수여도 1웨이브 이상 생존했으면 웨이브·정답 기본 명예점은 적립된다.
    expect(computeHonorPoints({ pt: -120, difficulty: 'Normal', completedWave: 2, correct: 3 })).toBe(2 * 15 + 3 * 2);
    // Crazy(150%): trunc(1000 * 150 / 100) + 10*15 + 20*2 = 1500 + 150 + 40 = 1690
    expect(computeHonorPoints({ pt: 1000, difficulty: 'Crazy', completedWave: 10, correct: 20 })).toBe(1690);
    // 판당 상한 5000
    expect(computeHonorPoints({ pt: 99999, difficulty: 'Crazy', completedWave: 50, correct: 100 })).toBe(5000);
  });

  it('isRankableRun은 1웨이브 이상이면서 ABANDON이 아닌 공개 판만 허용한다', () => {
    expect(isRankableRun({ contentMode: 'published', completedWave: 1, endReason: 'QUIT', pt: 15, correct: 1, wrong: 0, skipped: 0 })).toBe(true);
    expect(isRankableRun({ contentMode: 'published', completedWave: 1, endReason: 'ABANDON', pt: 15, correct: 1, wrong: 0, skipped: 0 })).toBe(false);
    expect(isRankableRun({ contentMode: 'published', completedWave: 0, endReason: 'QUIT', pt: 67, correct: 5, wrong: 1, skipped: 0 })).toBe(false);
    expect(isRankableRun({ contentMode: 'published', completedWave: 0, pt: 0, correct: 1, wrong: 0, skipped: 0 })).toBe(false);
    expect(isRankableRun({ contentMode: 'published', completedWave: 0, pt: 10, correct: 0, wrong: 0, skipped: 0 })).toBe(false);
    expect(isRankableRun({ contentMode: 'development', completedWave: 2, pt: 100, correct: 5, wrong: 0, skipped: 0 })).toBe(false);

    const rules = { correctPt: 15, wrongPt: -8, waveKillPtCap: 30, bossPt: 20, bossEvery: 5, firstPrep: 5, laterPrep: 2 };
    const keys = new Map([['q1@1', 'a']]);
    const prepOnly = regradeRunAnswers(
      [{ encounterId: 1, questionId: 'q1', revision: 1, choice: 'a', phase: 'prep', wave: 1 }],
      keys, rules, 0, 1,
    );
    expect(prepOnly).not.toBeNull();
    expect(matchesRegradedRun({ pt: 15, correct: 1, wrong: 0, skipped: 0, endedWave: 1, completedWave: 0, activeTicks: 15 }, prepOnly, rules)).toBe(true);
    expect(matchesRegradedRun({ pt: 16, correct: 1, wrong: 0, skipped: 0, endedWave: 1, completedWave: 0, activeTicks: 15 }, prepOnly, rules)).toBe(false);
    expect(regradeRunAnswers([], keys, rules, 0, 1)).toBeNull();
  });

  it('항상 서버 연동(Always-On)이 활성화되며, 원격 랭킹은 서버 isMe를 보존하고 장애 시 remote_error를 반환한다', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() { return store.size; },
    });
    const migrated = normalizeSettings(
      {
        fontScale: 'base', reducedMotion: false, lastDifficulty: 'Normal', lastNickname: '',
        playerId: 'p-1', practiceSeen: false, soundOn: true, lastGrade: 3,
        bgmVolume: 0.2, sfxVolume: 0.4, motionMode: 'full', highContrastMap: false,
        showKeyHints: true, lastSchoolName: '', lastSchoolCode: '', shareRecords: false,
      },
      { shareRecords: false },
    );
    expect(migrated.shareRecords).toBe(true);
    expect(isRecordSharingEnabled()).toBe(true);

    const api = 'https://api.example';
    const device = '459d7cbc-0b34-4e94-82a5-26fe45038796';
    localStorage.setItem(`vocabulary-td.device:${api}`, JSON.stringify({ deviceId: device, token: `v1.${device}.${'A'.repeat(43)}` }));
    vi.stubEnv('VITE_API_BASE', api);

    const serverEntry = {
      rank: 1,
      playerIdHash: '0123456789abcdef',
      isMe: true,
      runIds: ['99999999-9999-4999-8999-999999999999'],
      nickname: '원격우등생',
      grade: 3 as const,
      difficulty: 'Normal' as const,
      primaryValue: 999,
      secondaryLabel: '3웨이브',
      achievedAtIso: '2026-11-30T00:00:00.000Z',
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ entries: [serverEntry], totalCount: 1, myEntry: serverEntry }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })));
    const ok = await fetchRanking({ tab: 'single_score', grade: 3, difficulty: 'Normal', period: 'all_time', limit: 8, offset: 0 }, 'p-1', '원격우등생');
    expect(ok.source).toBe('remote');
    expect(ok.myEntry?.isMe).toBe(true);
    expect(ok.entries[0]?.isMe).toBe(true);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    const err = await fetchRanking({ tab: 'single_score', grade: 3, difficulty: 'Normal', period: 'all_time', limit: 8, offset: 0 }, 'p-1', '원격우등생');
    expect(err.source).toBe('remote_error');
    expect(err.entries).toEqual([]);

    // 예전 버전이 남긴 이탈 백업(vocabulary-td.pendingAbandonRuns)은 기록·전송 큐로 올리지 않고 비운다.
    const legacy = sampleRecord({ runId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', completedWave: 0, endedAtWave: 1, pt: 15, correct: 1, wrong: 0, skipped: 0, endReason: 'ABANDON' });
    localStorage.setItem('vocabulary-td.pendingAbandonRuns', JSON.stringify([{ record: legacy, playerId: 'p-1' }]));
    await drainAbandonedRunStash();
    expect(localStorage.getItem('vocabulary-td.pendingAbandonRuns')).toBeNull();
    expect((await listRecords()).map(r => r.runId)).not.toContain(legacy.runId);
    expect((await listPendingRunSyncs()).map(q => q.runId)).not.toContain(legacy.runId);

    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('세분화 로컬 랭킹(buildLocalRanking)은 학년·난이도 리그를 분리하고 누적 명예점·동기화 큐를 정확히 관리한다', async () => {
    const rNormal = sampleRecord({ nickname: '참나무방패', grade: 3, difficulty: 'Normal', pt: 1500, completedWave: 8, correct: 18, endedAt: '2026-10-30T01:00:00.000Z' });
    const rHard = sampleRecord({ nickname: '별빛수호자', grade: 3, difficulty: 'Hard', pt: 2400, completedWave: 11, correct: 22, endedAt: '2026-10-30T02:00:00.000Z' });
    const rOldWeek = sampleRecord({ nickname: '참나무방패', grade: 3, difficulty: 'Normal', pt: 800, completedWave: 4, correct: 9, endedAt: '2026-10-01T02:00:00.000Z' });

    await addRecord(rNormal);
    await addRecord(rHard);
    await addRecord(rOldWeek);

    // 한 판 최고점(3학년 Normal): Hard 기록(2400점)이 절대 섞이지 않아야 한다(PRD §15.1).
    const normalBoard = await buildLocalRanking(
      { tab: 'single_score', grade: 3, difficulty: 'Normal', period: 'all_time', limit: 8, offset: 0 },
      '참나무방패',
      new Date('2026-10-30T04:00:00.000Z'),
    );
    expect(normalBoard.entries).toHaveLength(1);
    expect(normalBoard.entries[0]?.nickname).toBe('참나무방패');
    expect(normalBoard.entries[0]?.primaryValue).toBe(1500);

    // 누적 명예점: 주간(2026-W44) vs 누적(all_time) 분리 검증
    expect(kstIsoWeekKey(new Date('2026-10-30T04:00:00.000Z'))).toBe('2026-W44');
    const weeklyHonor = await buildLocalRanking(
      { tab: 'honor_points', grade: 'all', difficulty: 'Normal', period: 'weekly', limit: 8, offset: 0 },
      '참나무방패',
      new Date('2026-10-30T04:00:00.000Z'),
    );
    const allTimeHonor = await buildLocalRanking(
      { tab: 'honor_points', grade: 'all', difficulty: 'Normal', period: 'all_time', limit: 8, offset: 0 },
      '참나무방패',
      new Date('2026-10-30T04:00:00.000Z'),
    );
    const myWeekly = weeklyHonor.myEntry!.primaryValue;
    const myAllTime = allTimeHonor.myEntry!.primaryValue;
    expect(myAllTime).toBeGreaterThan(myWeekly);

    // 오프라인 동기화 큐 멱등 적재 및 clearLocalHistory 정리 검증
    await enqueueRunSync(rNormal, 'player-uuid');
    await enqueueRunSync(rNormal, 'player-uuid');
    expect(await listPendingRunSyncs()).toHaveLength(1);

    await clearLocalHistory();
    expect(await listRecords()).toHaveLength(0);
    expect(await listPendingRunSyncs()).toHaveLength(0);
  });

  it.each([
    ['local_device', [850, 450], [450], [1700]],
    ['single_score', [850], [450], [1700]],
    ['best_wave', [8], [4], [16]],
    ['honor_points', [1536], [538], [1968]],
  ] as const)('%s의 누적·주간·지난 시즌은 밸런스 판과 KST 주간에 맞는 기록만 집계한다', async (tab, season2, weekly, season1) => {
    const nickname = '하늘바람';
    const oldSeason = sampleRecord({ balanceVersion: '1.0.0', pt: 1700, completedWave: 16, endedAt: '2026-10-30T01:00:00.000Z' });
    const recent = sampleRecord({ pt: 450, completedWave: 4, endedAt: '2026-10-30T02:00:00.000Z' });
    const previousWeek = sampleRecord({ pt: 850, completedWave: 8, endedAt: '2026-10-25T14:59:59.000Z' });
    for (const record of [oldSeason, recent, previousWeek]) await addRecord(record);

    const now = new Date('2026-10-30T04:00:00.000Z');
    const query = { tab, grade: 3, difficulty: 'Normal', limit: 8, offset: 0 } as const;
    for (const [period, values] of [['all_time', season2], ['weekly', weekly], ['season1', season1]] as const) {
      const result = await buildLocalRanking({ ...query, period }, nickname, now);
      expect(result.entries.map(entry => entry.primaryValue)).toEqual(values);
      expect(result.myEntry?.primaryValue).toBe(values[0]);
      expect(result.totalCount).toBe(values.length);
    }

    expect((await listRecords()).map(record => [record.runId, record.balanceVersion])).toEqual([
      [recent.runId, '2.0.0'], [oldSeason.runId, '1.0.0'], [previousWeek.runId, '2.0.0'],
    ]);
  });
});
