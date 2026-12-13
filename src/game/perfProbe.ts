/**
 * 개발 전용(`import.meta.env.DEV`) 전투 렌더·React 커밋 경량 계측기.
 * 운영 빌드에서는 호출부의 `import.meta.env.DEV` 분기로 완전히 제거된다.
 * 링 버퍼를 미리 할당해 계측 자체의 프레임당 힙 할당을 0으로 유지한다.
 */

export const PERF_SECTIONS = [
  'themeAndResize',
  'updateModels',
  'enemyAdvance',
  'enemySync',
  'towerSync',
  'ambientUpdate',
  'groundAtmosphere',
  'groundPads',
  'effectsHazards',
  'effectsShots',
  'inputDraw',
  'cameraAndMini',
] as const;

export type PerfSection = (typeof PERF_SECTIONS)[number];

const SECTION_INDEX: Readonly<Record<PerfSection, number>> = {
  themeAndResize: 0,
  updateModels: 1,
  enemyAdvance: 2,
  enemySync: 3,
  towerSync: 4,
  ambientUpdate: 5,
  groundAtmosphere: 6,
  groundPads: 7,
  effectsHazards: 8,
  effectsShots: 9,
  inputDraw: 10,
  cameraAndMini: 11,
};

const MAX_FRAME_SAMPLES = 16_384;

export interface PerfSectionSummary {
  totalMs: number;
  meanMs: number;
  maxMs: number;
  calls: number;
  sharePct: number;
}

export interface PerfReactSummary {
  totalCommits: number;
  actualDurationMs: number;
  baseDurationMs: number;
  byId: Record<string, { commits: number; actualMs: number; baseMs: number }>;
}

export interface BattlePerfReport {
  frames: number;
  elapsedMs: number;
  totalUpdateMs: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  sections: Record<PerfSection, PerfSectionSummary>;
  react: PerfReactSummary;
}

export interface BattlePerfController {
  enabled: boolean;
  start(): void;
  stop(): void;
  reset(): void;
  report(): BattlePerfReport;
}

let enabled = false;
let initialized = false;
let startedAt = 0;
let frameCount = 0;
let totalUpdateMs = 0;
let maxUpdateMs = 0;

const frameSamples = new Float64Array(MAX_FRAME_SAMPLES);
const sectionTotal = new Float64Array(PERF_SECTIONS.length);
const sectionMax = new Float64Array(PERF_SECTIONS.length);
const sectionCalls = new Uint32Array(PERF_SECTIONS.length);

let reactTotalCommits = 0;
let reactActualMs = 0;
let reactBaseMs = 0;
const reactById = new Map<string, { commits: number; actualMs: number; baseMs: number }>();

function resetData() {
  startedAt = typeof performance !== 'undefined' ? performance.now() : 0;
  frameCount = 0;
  totalUpdateMs = 0;
  maxUpdateMs = 0;
  sectionTotal.fill(0);
  sectionMax.fill(0);
  sectionCalls.fill(0);
  reactTotalCommits = 0;
  reactActualMs = 0;
  reactBaseMs = 0;
  reactById.clear();
}

function percentile(sorted: Float64Array, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

function buildReport(): BattlePerfReport {
  const n = Math.min(frameCount, MAX_FRAME_SAMPLES);
  const copy = new Float64Array(n);
  for (let i = 0; i < n; i++) copy[i] = frameSamples[i]!;
  copy.sort();

  const sections = {} as Record<PerfSection, PerfSectionSummary>;
  let sectionSum = 0;
  for (let i = 0; i < PERF_SECTIONS.length; i++) sectionSum += sectionTotal[i]!;
  const denom = totalUpdateMs > 0 ? totalUpdateMs : sectionSum > 0 ? sectionSum : 1;

  for (let i = 0; i < PERF_SECTIONS.length; i++) {
    const name = PERF_SECTIONS[i]!;
    const calls = sectionCalls[i]!;
    const total = sectionTotal[i]!;
    sections[name] = {
      totalMs: Number(total.toFixed(3)),
      meanMs: calls > 0 ? Number((total / calls).toFixed(4)) : 0,
      maxMs: Number(sectionMax[i]!.toFixed(3)),
      calls,
      sharePct: Number(((total / denom) * 100).toFixed(2)),
    };
  }

  const byId: Record<string, { commits: number; actualMs: number; baseMs: number }> = {};
  for (const [id, stat] of reactById) {
    byId[id] = {
      commits: stat.commits,
      actualMs: Number(stat.actualMs.toFixed(3)),
      baseMs: Number(stat.baseMs.toFixed(3)),
    };
  }

  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  return {
    frames: frameCount,
    elapsedMs: Number(Math.max(0, now - startedAt).toFixed(1)),
    totalUpdateMs: Number(totalUpdateMs.toFixed(3)),
    meanMs: frameCount > 0 ? Number((totalUpdateMs / frameCount).toFixed(4)) : 0,
    p50Ms: Number(percentile(copy, 50).toFixed(4)),
    p95Ms: Number(percentile(copy, 95).toFixed(4)),
    p99Ms: Number(percentile(copy, 99).toFixed(4)),
    maxMs: Number(maxUpdateMs.toFixed(4)),
    sections,
    react: {
      totalCommits: reactTotalCommits,
      actualDurationMs: Number(reactActualMs.toFixed(3)),
      baseDurationMs: Number(reactBaseMs.toFixed(3)),
      byId,
    },
  };
}

function ensureInit() {
  if (initialized) return;
  initialized = true;
  if (typeof location !== 'undefined' && location.search.includes('perf=1')) {
    enabled = true;
    resetData();
  }
  const g = globalThis as { __battlePerf?: BattlePerfController };
  if (!g.__battlePerf) {
    g.__battlePerf = {
      get enabled() { return enabled; },
      set enabled(value: boolean) {
        enabled = Boolean(value);
        if (enabled && startedAt === 0) resetData();
      },
      start() {
        resetData();
        enabled = true;
      },
      stop() {
        enabled = false;
      },
      reset() {
        resetData();
      },
      report() {
        return buildReport();
      },
    };
  }
}

export function isBattlePerfEnabled(): boolean {
  if (!initialized) ensureInit();
  return enabled;
}

export function recordBattleFrame(durationMs: number): void {
  frameSamples[frameCount % MAX_FRAME_SAMPLES] = durationMs;
  frameCount++;
  totalUpdateMs += durationMs;
  if (durationMs > maxUpdateMs) maxUpdateMs = durationMs;
}

export function recordBattleSection(section: PerfSection, durationMs: number): void {
  const idx = SECTION_INDEX[section];
  sectionTotal[idx] = sectionTotal[idx]! + durationMs;
  sectionCalls[idx] = sectionCalls[idx]! + 1;
  if (durationMs > sectionMax[idx]!) sectionMax[idx] = durationMs;
}

export function recordReactCommit(
  id: string,
  actualDuration: number,
  baseDuration: number,
): void {
  if (!enabled) return;
  reactTotalCommits++;
  reactActualMs += actualDuration;
  reactBaseMs += baseDuration;
  let stat = reactById.get(id);
  if (!stat) {
    stat = { commits: 0, actualMs: 0, baseMs: 0 };
    reactById.set(id, stat);
  }
  stat.commits++;
  stat.actualMs += actualDuration;
  stat.baseMs += baseDuration;
}
