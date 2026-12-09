/**
 * R6 V4 BGM(29곡) + 바닥 환경음(4종) 오프라인 마스터링 스크립트.
 * - 입력: ../bgm/ (또는 BGM_SOURCE_DIR 환경변수)
 * - 출력: .local-audio/dist/bgm/<fileStem>.{ogg,m4a} (git 미포함, R2 업로드/로컬 dev 서빙용)
 * - BGM 목표: -18.0 LUFS / True Peak <= -1.5 dBTP, 무음 트림 + 선별 EQ + 50ms 경계 페이드
 */
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const BGM_SOURCE_DIR = process.env.BGM_SOURCE_DIR
  ? resolve(process.env.BGM_SOURCE_DIR)
  : resolve(REPO_ROOT, '../bgm');
const DIST_DIR = join(REPO_ROOT, '.local-audio/dist/bgm');
const FORCE = process.argv.includes('--force');

// PRD §3 확정 29곡 + 4환경음 스펙
const TRACK_SPECS = [
  { stem: 'bgm_home_day', sourceId: 'amacha-24', inSec: 0.0, tailSec: 2.99, eq: '' },
  { stem: 'bgm_home_dark', sourceId: 'amacha-30', inSec: 0.5, tailSec: 4.4, eq: '' },
  { stem: 'bgm_study', sourceId: 'amacha-42', inSec: 0.13, tailSec: 2.65, eq: '' },
  { stem: 'bgm_result_clear', sourceId: 'amacha-23', inSec: 0.5, tailSec: 3.1, eq: '' },
  { stem: 'bgm_result_defeat', sourceId: 'amacha-46', inSec: 0.5, tailSec: 2.85, eq: '' },

  { stem: 'bgm_meadow_act1', sourceId: 'amacha-26', inSec: 0.5, tailSec: 1.3, eq: 'highshelf=f=5500:g=-2' },
  { stem: 'bgm_meadow_act2', sourceId: 'opentracks-23766', inSec: 0.14, tailSec: 4.6, eq: '' },
  { stem: 'bgm_meadow_act3', sourceId: 'opentracks-14483', inSec: 1.3, tailSec: 0.0, eq: '', edgeFade: true },
  { stem: 'bgm_meadow_act4', sourceId: 'amacha-52', inSec: 0.5, tailSec: 3.5, eq: '' },
  { stem: 'bgm_meadow_act5', sourceId: 'amacha-32', inSec: 0.53, tailSec: 2.65, eq: '' },

  { stem: 'bgm_river_act1', sourceId: 'amacha-21', inSec: 0.0, tailSec: 2.7, eq: '' },
  { stem: 'bgm_river_act2', sourceId: 'opentracks-23692', inSec: 0.0, tailSec: 3.05, eq: '' },
  { stem: 'bgm_river_act3', sourceId: 'opentracks-14539', inSec: 0.18, tailSec: 0.0, eq: '', edgeFade: true },
  { stem: 'bgm_river_act4', sourceId: 'amacha-58', inSec: 0.48, tailSec: 3.2, eq: '' },
  { stem: 'bgm_river_act5', sourceId: 'amacha-54', inSec: 0.6, tailSec: 2.9, eq: 'highpass=f=55,lowshelf=f=180:g=-2' },

  { stem: 'bgm_ochre_act1', sourceId: 'amacha-80', inSec: 0.53, tailSec: 3.0, eq: '' },
  { stem: 'bgm_ochre_act2', sourceId: 'amacha-31', inSec: 0.51, tailSec: 3.0, eq: '' },
  { stem: 'bgm_ochre_act3', sourceId: 'user-16', inSec: 0.52, tailSec: 3.1, eq: '' },
  { stem: 'bgm_ochre_act4', sourceId: 'opentracks-22955', inSec: 0.12, tailSec: 4.0, eq: '' },
  { stem: 'bgm_ochre_act5', sourceId: 'amacha-51', inSec: 0.53, tailSec: 3.65, eq: '' },

  { stem: 'bgm_snow_act1', sourceId: 'amacha-29', inSec: 0.56, tailSec: 3.2, eq: '' },
  { stem: 'bgm_snow_act2', sourceId: 'amacha-28', inSec: 0.15, tailSec: 2.4, eq: '' },
  { stem: 'bgm_snow_act3', sourceId: 'amacha-33', inSec: 0.57, tailSec: 2.3, eq: '' },
  { stem: 'bgm_snow_act4', sourceId: 'opentracks-23544', inSec: 0.45, tailSec: 4.1, eq: '' },
  { stem: 'bgm_snow_act5', sourceId: 'amacha-81', inSec: 0.55, tailSec: 3.15, eq: 'acompressor=threshold=-16dB:ratio=2:attack=20:release=250' },

  { stem: 'bgm_ch10_crown', sourceId: 'amacha-35', inSec: 0.54, tailSec: 2.15, eq: '' },
  { stem: 'bgm_boss_t1', sourceId: 'amacha-67', inSec: 0.28, tailSec: 4.6, eq: 'highshelf=f=5500:g=-2.5' },
  { stem: 'bgm_boss_t2a', sourceId: 'user-4', inSec: 0.54, tailSec: 4.65, eq: 'highshelf=f=5500:g=-2' },
  { stem: 'bgm_boss_t2b', sourceId: 'user-6', inSec: 0.62, tailSec: 4.75, eq: '' },
];

const AMBIENT_SPECS = [
  { stem: 'amb_birds', sourceId: 'fs-274134', targetLufs: -38, eq: 'lowpass=f=6000' },
  { stem: 'amb_fountain', sourceId: 'fs-434815', targetLufs: -40, eq: 'highpass=f=120,lowpass=f=4500' },
  { stem: 'amb_hall', sourceId: 'fs-569166', targetLufs: -42, eq: 'highpass=f=80' },
  { stem: 'amb_room', sourceId: 'fs-641306', targetLufs: -42, eq: 'lowpass=f=3000' },
];

function probeDuration(file) {
  const out = execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file,
  ], { encoding: 'utf8' });
  return parseFloat(out.trim());
}

async function processBgm(spec, sourcePath) {
  const oggOut = join(DIST_DIR, `${spec.stem}.ogg`);
  const m4aOut = join(DIST_DIR, `${spec.stem}.m4a`);
  if (!FORCE && existsSync(oggOut) && existsSync(m4aOut) && statSync(oggOut).size > 1000 && statSync(m4aOut).size > 1000) {
    return { stem: spec.stem, skipped: true };
  }

  const totalDur = probeDuration(sourcePath);
  const start = Math.max(0, spec.inSec);
  const end = Math.max(start + 10, totalDur - spec.tailSec + (spec.tailSec > 0 ? 0.1 : 0));
  const dur = end - start;
  const fadeOutSec = spec.edgeFade ? 0.05 : 0.35;
  const fadeInSec = spec.edgeFade ? 0.05 : 0.02;

  const chainParts = [
    `atrim=start=${start.toFixed(3)}:end=${end.toFixed(3)}`,
    'asetpts=PTS-STARTPTS',
    `afade=t=in:st=0:d=${fadeInSec}`,
    `afade=t=out:st=${Math.max(0.1, dur - fadeOutSec).toFixed(3)}:d=${fadeOutSec}`,
  ];
  if (spec.eq) chainParts.push(spec.eq);
  const preChain = chainParts.join(',');

  // 1-pass 측정
  const { stderr } = await execFileAsync('ffmpeg', [
    '-nostats', '-i', sourcePath, '-af', `${preChain},loudnorm=I=-18:TP=-1.5:LRA=5.5:print_format=json`,
    '-f', 'null', '-',
  ], { maxBuffer: 8 * 1024 * 1024 });

  const jsonMatch = stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  let normFilter = 'loudnorm=I=-18:TP=-1.5:LRA=5.5';
  if (jsonMatch) {
    const m = JSON.parse(jsonMatch[0]);
    if (Number.isFinite(Number(m.input_i)) && Number.isFinite(Number(m.input_tp))) {
      normFilter = `loudnorm=I=-18:TP=-1.5:LRA=5.5:measured_I=${m.input_i}:measured_LRA=${m.input_lra}:measured_TP=${m.input_tp}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
    }
  }
  const fullChain = `${preChain},${normFilter},alimiter=limit=-1.5dB`;

  await Promise.all([
    execFileAsync('ffmpeg', [
      '-y', '-v', 'error', '-i', sourcePath, '-af', fullChain,
      '-ac', '2', '-ar', '48000', '-c:a', 'libopus', '-b:a', '96k', '-vbr', 'on',
      oggOut,
    ]),
    execFileAsync('ffmpeg', [
      '-y', '-v', 'error', '-i', sourcePath, '-af', fullChain,
      '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-b:a', '112k', '-movflags', '+faststart',
      m4aOut,
    ]),
  ]);
  return { stem: spec.stem, skipped: false };
}

async function processAmbient(spec, sourcePath) {
  const oggOut = join(DIST_DIR, `${spec.stem}.ogg`);
  const m4aOut = join(DIST_DIR, `${spec.stem}.m4a`);
  if (!FORCE && existsSync(oggOut) && existsSync(m4aOut) && statSync(oggOut).size > 1000 && statSync(m4aOut).size > 1000) {
    return { stem: spec.stem, skipped: true };
  }

  const totalDur = probeDuration(sourcePath);
  const clipDur = Math.min(totalDur, 55);
  const pre = `atrim=start=0:end=${clipDur.toFixed(2)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.5,afade=t=out:st=${(clipDur - 0.5).toFixed(2)}:d=0.5,${spec.eq}`;

  const { stderr } = await execFileAsync('ffmpeg', [
    '-nostats', '-i', sourcePath, '-af', `${pre},ebur128=peak=true`, '-f', 'null', '-',
  ], { maxBuffer: 8 * 1024 * 1024 });

  const iMatches = [...stderr.matchAll(/\bI:\s*(-?[0-9.]+)\s*LUFS/g)];
  const curI = iMatches.length ? parseFloat(iMatches[iMatches.length - 1][1]) : -35;
  const gainDb = Math.max(-24, Math.min(24, spec.targetLufs - curI));
  const fullChain = `${pre},volume=${gainDb.toFixed(2)}dB,alimiter=limit=-1.5dB`;

  await Promise.all([
    execFileAsync('ffmpeg', [
      '-y', '-v', 'error', '-i', sourcePath, '-af', fullChain,
      '-ac', '2', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on',
      oggOut,
    ]),
    execFileAsync('ffmpeg', [
      '-y', '-v', 'error', '-i', sourcePath, '-af', fullChain,
      '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart',
      m4aOut,
    ]),
  ]);
  return { stem: spec.stem, skipped: false };
}

async function main() {
  const manifestPath = join(BGM_SOURCE_DIR, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`BGM 원천 manifest.json을 찾을 수 없습니다: ${manifestPath}`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const byId = new Map([
    ...manifest.tracks.map(t => [t.id, join(BGM_SOURCE_DIR, t.path)]),
    ...manifest.sounds.map(s => [s.id, join(BGM_SOURCE_DIR, s.path)]),
  ]);

  mkdirSync(DIST_DIR, { recursive: true });

  const queue = [
    ...TRACK_SPECS.map(s => ({ type: 'bgm', spec: s, path: byId.get(s.sourceId) })),
    ...AMBIENT_SPECS.map(s => ({ type: 'amb', spec: s, path: byId.get(s.sourceId) })),
  ];
  for (const q of queue) {
    if (!q.path || !existsSync(q.path)) {
      throw new Error(`누락된 원천 음원: ${q.spec.sourceId} (${q.path})`);
    }
  }

  let built = 0;
  let skipped = 0;
  const CONC = 3;
  for (let i = 0; i < queue.length; i += CONC) {
    const batch = queue.slice(i, i + CONC);
    const res = await Promise.all(
      batch.map(item =>
        item.type === 'bgm' ? processBgm(item.spec, item.path) : processAmbient(item.spec, item.path),
      ),
    );
    for (const r of res) {
      if (r.skipped) skipped++;
      else built++;
    }
  }
  console.log(`[audio:prepare-bgm] 완료: 총 ${queue.length}종 (신규 가공 ${built}, 기존 유지 ${skipped}) -> ${DIST_DIR}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
