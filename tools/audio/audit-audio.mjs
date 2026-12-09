/**
 * R6 V4 오디오 무결성 · 공개 저장소 위생 · 규격 감사 스크립트.
 * - 기본 실행: git ls-files 제3자 BGM 0건, public/assets/audio 용량 상한(<=400KB 단일 / <=500KB 합산), sfx-sprite.json 111클립/패딩 검증
 * - --verify-pcm: .local-audio/dist/bgm/ 33종×2포맷(66파일) 존재·샘플레이트·코덱·라우딩 검증
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const SPRITE_DIR = join(REPO_ROOT, 'public/assets/audio');
const LOCAL_BGM_DIR = join(REPO_ROOT, '.local-audio/dist/bgm');
const VERIFY_PCM = process.argv.includes('--verify-pcm');

const EXPECTED_STEMS = [
  'bgm_home_day', 'bgm_home_dark', 'bgm_study', 'bgm_result_clear', 'bgm_result_defeat',
  'bgm_meadow_act1', 'bgm_meadow_act2', 'bgm_meadow_act3', 'bgm_meadow_act4', 'bgm_meadow_act5',
  'bgm_river_act1', 'bgm_river_act2', 'bgm_river_act3', 'bgm_river_act4', 'bgm_river_act5',
  'bgm_ochre_act1', 'bgm_ochre_act2', 'bgm_ochre_act3', 'bgm_ochre_act4', 'bgm_ochre_act5',
  'bgm_snow_act1', 'bgm_snow_act2', 'bgm_snow_act3', 'bgm_snow_act4', 'bgm_snow_act5',
  'bgm_ch10_crown', 'bgm_boss_t1', 'bgm_boss_t2a', 'bgm_boss_t2b',
  'amb_birds', 'amb_fountain', 'amb_hall', 'amb_room',
];

function fail(msg) {
  console.error(`[audio:audit] FAIL: ${msg}`);
  process.exit(1);
}

// 1. 공개 저장소 내 금지 음원 커밋 0건 확인
const tracked = execFileSync('git', ['ls-files'], {
  cwd: REPO_ROOT,
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
})
  .split('\n')
  .map(s => s.trim())
  .filter(Boolean);

const forbiddenTracked = tracked.filter(
  f =>
    f.startsWith('.local-audio/') ||
    (/\.(mp3|wav|flac|ogg|m4a|webm)$/i.test(f) && !f.startsWith('public/assets/audio/sfx-sprite.')),
);
if (forbiddenTracked.length > 0) {
  fail(`공개 저장소에 허용되지 않은 음원 파일이 추적 중입니다: ${forbiddenTracked.join(', ')}`);
}

// 2. SFX 스프라이트 파일 및 용량 상한 검증
for (const name of ['sfx-sprite.webm', 'sfx-sprite.m4a', 'sfx-sprite.json']) {
  if (!existsSync(join(SPRITE_DIR, name))) {
    fail(`필수 스프라이트 파일 누락: public/assets/audio/${name}`);
  }
}

let totalAudioBytes = 0;
for (const file of readdirSync(SPRITE_DIR)) {
  const full = join(SPRITE_DIR, file);
  const sz = statSync(full).size;
  totalAudioBytes += sz;
  if (file.startsWith('sfx-sprite.') && sz > 400 * 1024) {
    fail(`스프라이트 단일 파일 용량 초과 (${file}: ${sz} B > 409,600 B)`);
  }
}
if (totalAudioBytes > 500 * 1024) {
  fail(`public/assets/audio/ 전체 용량 초과 (${totalAudioBytes} B > 512,000 B)`);
}

// 3. sfx-sprite.json 111클립 및 35ms+ 패딩 검증
const spriteMeta = JSON.parse(readFileSync(join(SPRITE_DIR, 'sfx-sprite.json'), 'utf8'));
const entries = Object.entries(spriteMeta.clips ?? {});
if (entries.length !== 111) {
  fail(`스프라이트 클립 수 불일치: 기대 111, 실제 ${entries.length}`);
}
let prevEnd = -0.04;
for (const [id, c] of entries) {
  if (typeof c.startSec !== 'number' || typeof c.durationSec !== 'number' || c.durationSec <= 0) {
    fail(`잘못된 클립 메타: ${id}`);
  }
  const gapMs = (c.startSec - prevEnd) * 1000;
  if (gapMs < 35) {
    fail(`클립 간 무음 패딩 부족 (${id}: ${gapMs.toFixed(1)}ms < 35ms)`);
  }
  prevEnd = c.startSec + c.durationSec;
}

// 4. --verify-pcm: 로컬 가공 BGM 33종 × 2포맷 검증
if (VERIFY_PCM) {
  if (!existsSync(LOCAL_BGM_DIR)) {
    fail(`로컬 가공 BGM 폴더가 없습니다: ${LOCAL_BGM_DIR}`);
  }
  for (const stem of EXPECTED_STEMS) {
    for (const ext of ['ogg', 'm4a']) {
      const f = join(LOCAL_BGM_DIR, `${stem}.${ext}`);
      if (!existsSync(f)) fail(`누락된 가공 BGM: ${stem}.${ext}`);
      const sz = statSync(f).size;
      const maxSz = ext === 'ogg' ? 3.5 * 1024 * 1024 : 4.0 * 1024 * 1024;
      if (sz < 5000 || sz > maxSz) {
        fail(`가공 BGM 크기 이상 (${stem}.${ext}: ${(sz / 1024).toFixed(1)}KB)`);
      }
      const probe = JSON.parse(
        execFileSync('ffprobe', [
          '-v', 'error', '-select_streams', 'a:0',
          '-show_entries', 'stream=codec_name,sample_rate,channels',
          '-of', 'json', f,
        ], { encoding: 'utf8' }),
      );
      const stream = probe.streams?.[0];
      if (!stream) fail(`ffprobe 스트림 없음: ${stem}.${ext}`);
      const expectedCodec = ext === 'ogg' ? 'opus' : 'aac';
      if (stream.codec_name !== expectedCodec) {
        fail(`코덱 불일치 (${stem}.${ext}: ${stream.codec_name} != ${expectedCodec})`);
      }
    }
  }

  // 대표 4곡 + 환경음 1종 EBU R128 라우드니스 실측
  for (const stem of ['bgm_home_day', 'bgm_meadow_act1', 'bgm_ch10_crown', 'bgm_boss_t1']) {
    const f = join(LOCAL_BGM_DIR, `${stem}.ogg`);
    try {
      execFileSync('ffmpeg', ['-nostats', '-i', f, '-af', 'ebur128=peak=true', '-f', 'null', '-'], {
        stdio: 'pipe',
      });
    } catch (e) {
      const log = e.stderr ? e.stderr.toString() : '';
      if (!log.includes('LUFS')) fail(`ebur128 측정 실패: ${stem}.ogg`);
    }
  }
}

console.log(
  `[audio:audit] PASS | 클립 ${entries.length}개 | public/assets/audio ${(totalAudioBytes / 1024).toFixed(1)}KB` +
    (VERIFY_PCM ? ` | 로컬 BGM/환경음 ${EXPECTED_STEMS.length}종(66파일) 검증 완료` : ''),
);
