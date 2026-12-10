import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sharedBankFileSchema } from '../src/contracts/questions.ts';
import { sharedBankVersion } from './content/sharedBankVersion.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quote = value => `'${String(value).replaceAll("'", "''")}'`;

const HEADER = [
  '-- 공개 은행 정답 키·검증 규칙(D1). server/migrations 적용 뒤에 넣는다.',
  '--   로컬: npm run server:db:local · 운영: npm run server:seed:remote',
  '-- tools/build-question-keys.mjs가 만든다. 손으로 고치지 않는다.',
].join('\n');

/**
 * 승인된 은행과 철회 오버레이로 재현 가능한 서버 seed를 D1(SQLite) 문법으로 만든다.
 * D1은 BEGIN/COMMIT 문을 받지 않는다. `wrangler d1 execute --file`이 파일 하나를 한 번에 실행한다.
 * Supabase(Postgres) 판은 2026-11-05 단계 6에서 멈췄다. 마지막 출력은 docs/archive/supabase/question_keys.seed.sql.
 */
export function buildQuestionKeySeed(input) {
  return buildSeed(input, (q, bank) => q.grade === bank.grade);
}

/** 원 ID·학년을 보존하고 실제 받는 은행의 버전·학년으로 키를 만든다. 공개 CLI와 같은 경로다. */
export function buildSharedQuestionKeySeed(input) {
  const banks = input.banks.map(bank => bank.status === 'published' ? sharedBankFileSchema.parse(bank) : bank);
  for (const bank of banks) {
    if (bank.status !== 'published') continue;
    if (bank.bankVersion !== sharedBankVersion(bank.grade, bank.questions)) {
      throw new Error(`${bank.bankId}: 받는 학년 은행 판 번호가 현재 문항과 일치하지 않는다`);
    }
  }
  return buildSeed({ ...input, banks }, (q, bank) => q.grade === bank.grade || q.grade + 1 === bank.grade);
}

function buildSeed({ banks, balance, balanceV2, maps, retractions }, belongs) {
  const sql = [HEADER];
  const balances = balanceV2 ? [balance, balanceV2] : [balance];
  const retracted = new Set();
  for (const entry of retractions.entries) {
    if (!Number.isSafeInteger(entry.revision) || entry.revision < 1) throw new Error('잘못된 철회 revision');
    retracted.add(`${entry.questionId}@${entry.revision}`);
    sql.push(`delete from question_keys where question_id=${quote(entry.questionId)} and revision=${entry.revision};`);
  }
  const publishedBanks = [];
  const publishedGrades = new Set();
  for (const bank of banks) {
    if (bank.status !== 'published') continue;
    const grade = bank.grade;
    if (![3, 4, 5, 6].includes(grade)) throw new Error('잘못된 공개 학년');
    const questions = bank.questions.filter(q => q.status === 'published' && !retracted.has(`${q.id}@${q.revision}`));
    if (questions.length === 0) continue;
    publishedGrades.add(grade);
    publishedBanks.push({ bank, grade, questions });
  }
  // 공개 문항이 사라진 미공개 학년만 비활성화하고, 이미 공개된 학년의 기존 승인 조건은 누적 랭킹·진행 중 판을 위해 유지한다.
  const unpublishedGrades = [3, 4, 5, 6].filter(g => !publishedGrades.has(g));
  if (unpublishedGrades.length > 0) {
    sql.push(`update approved_run_conditions set active=0 where grade in (${unpublishedGrades.join(',')}) and balance_version in (${balances.map(b => quote(b.balanceVersion)).join(',')});`);
  }
  const seen = new Set();
  for (const { bank, grade, questions } of publishedBanks) {
    for (const q of questions) {
      if (!belongs(q, bank) || !Number.isSafeInteger(q.revision) || q.revision < 1 || !['a', 'b', 'c', 'd'].includes(q.correctOptionId)) throw new Error(`잘못된 정답 키: ${q.id}`);
      const key = `${bank.bankVersion}:${q.id}@${q.revision}`;
      if (seen.has(key)) throw new Error(`중복 정답 키: ${key}`);
      seen.add(key);
      sql.push(`insert into question_keys(bank_version,question_id,revision,correct_option,grade) values(${quote(bank.bankVersion)},${quote(q.id)},${q.revision},${quote(q.correctOptionId)},${grade}) on conflict do nothing;`);
    }
    const map = maps.maps.find(m => m.grade === grade);
    if (!map) throw new Error(`${grade}학년 맵이 없다`);
    for (const season of balances) {
      const mapId = season.prototypeMap ?? map.id;
      if (!maps.maps.some(m => m.id === mapId)) throw new Error(`알 수 없는 시즌 지도: ${mapId}`);
      sql.push(`insert into approved_run_conditions(bank_version,grade,balance_version,map_id) values(${quote(bank.bankVersion)},${grade},${quote(season.balanceVersion)},${quote(mapId)}) on conflict(bank_version,grade,balance_version,map_id) do update set active=1;`);
    }
  }
  for (const season of balances) {
    appendRules(sql, season);
  }
  return sql.join('\n') + '\n';
}

function appendRules(sql, balance) {
  for (const [difficulty, diff] of Object.entries(balance.difficulties)) {
    const rules = { correctPt: diff.correctPt, wrongPt: diff.wrongPt, waveKillPtCap: diff.waveKillPtCap, bossPt: diff.killPt.boss, bossEvery: balance.waves.bossEveryWaves, firstPrep: balance.run.prepAttempts.firstWave, laterPrep: balance.run.prepAttempts.laterWaves, countBase: balance.waves.count.base, countStep: balance.waves.count.step, countEvery: balance.waves.count.stepEveryWaves, countMax: balance.waves.count.max, spawnOverrides: balance.waves.spawnIntervalMs.overrides, spawnMin: balance.waves.spawnIntervalMs.min, spawnBase: balance.waves.spawnIntervalMs.base, spawnStep: balance.waves.spawnIntervalMs.perWave };
    // 같은 판에 다른 규칙을 덮어쓰려 하면 rules의 NOT NULL 제약으로 시드 전체를 중단한다.
    sql.push(`insert into run_verification_rules(balance_version,difficulty,rules) values(${quote(balance.balanceVersion)},${quote(difficulty)},${quote(JSON.stringify(rules))}) on conflict(balance_version,difficulty) do update set rules=null where rules<>excluded.rules;`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const readJson = async relative => JSON.parse(await readFile(path.join(root, relative), 'utf8'));
  const balance = await readJson('docs/contracts/balance.candidate.v0.4.json');
  const balanceV2 = await readJson('docs/contracts/balance.v2.json');
  const maps = await readJson('docs/contracts/maps.candidate.v0.4.json');
  const retractions = await readJson('src/content/retractions.json');
  const banks = [];
  for (const grade of [3, 4, 5, 6]) {
    try { banks.push(await readJson(`src/content/questions/grade${grade}.json`)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const sql = buildSharedQuestionKeySeed({ banks, balance, balanceV2, maps, retractions });
  await writeFile(path.join(root, 'server/seed/question_keys.sql'), sql);
  const count = sql.split('\n').filter(line => line.startsWith('insert into question_keys(')).length;
  console.log(`공개 정답 키 ${count}개, 검증 규칙 ${Object.keys(balance.difficulties).length + Object.keys(balanceV2.difficulties).length}개 생성(server/seed/question_keys.sql)`);
}
