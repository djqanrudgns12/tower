import type { DomainEvent, EngineTowerId } from '../../domain/engineTypes';
import type { AmbientId, BgmTrackId } from './bgmManifest';
import type { BgmEngineMode } from './bgmStreamer';
import type { ReadingFocusState, SidechainEventKind } from './ducking';
import type { ResultFanfareKind } from './scales';

export interface AudioConfig {
  bgmVolume: number;
  sfxVolume: number;
  /** 발사음 동시 채널. */
  fireChannels: number;
  /** 전체 효과음 동시 채널. */
  sfxChannels: number;
  /** 같은 발사 종류의 최소 간격. */
  sameFireMinGapMs: number;
}

export type UiSfx =
  | 'ui.tap'
  | 'ui.toggle.on'
  | 'ui.toggle.off'
  | 'ui.sheet.open'
  | 'ui.sheet.close'
  | 'ui.page'
  | 'ui.card.known'
  | 'ui.blocked';

export type Sfx =
  | `fire.${EngineTowerId}`
  | 'impact.shell'
  | 'impact.aftershock'
  | 'impact.zone'
  | 'kill'
  | 'kill.elite'
  | 'kill.boss'
  | 'leak'
  | 'correct'
  | 'wrong'
  | 'skipped'
  | 'wave'
  | 'milestone'
  | 'burning'
  | 'towerStage'
  | 'towerUnlocked'
  | 'tower.build'
  | 'tower.upgrade'
  | 'tower.sell'
  | 'tower.undo'
  | 'relic.pick'
  | 'boss.skill.stance'
  | 'boss.skill.ward'
  | 'boss.skill.mend'
  | 'boss.skill.escort'
  | UiSfx
  | `result.${ResultFanfareKind}`;

const PRIORITY: Record<string, number> = {
  correct: 3,
  wrong: 3,
  leak: 3,
  burning: 3,
  'result.clear': 3,
  'result.newBest': 3,
  'result.defeat': 3,
  skipped: 2,
  wave: 2,
  milestone: 2,
  towerUnlocked: 2,
  towerStage: 2,
  'kill.boss': 2,
  'relic.pick': 2,
  'tower.build': 2,
  'tower.upgrade': 2,
  'tower.sell': 2,
  'tower.undo': 2,
  'kill.elite': 2,
  'impact.shell': 2,
  'boss.skill.stance': 2,
  'boss.skill.ward': 2,
  'boss.skill.mend': 2,
  'boss.skill.escort': 2,
  kill: 1,
  'impact.aftershock': 1,
  'impact.zone': 1,
  'ui.tap': 1,
  'ui.toggle.on': 1,
  'ui.toggle.off': 1,
  'ui.sheet.open': 1,
  'ui.sheet.close': 1,
  'ui.page': 1,
  'ui.card.known': 1,
  'ui.blocked': 1,
};
const priorityOf = (s: Sfx) => PRIORITY[s] ?? 0;

export interface Voice {
  sfx: Sfx;
  startMs: number;
  endMs: number;
  stop(): void;
}

/**
 * 채널 배정(순수 함수). 새 소리를 낼 수 있으면 비울 소리(없으면 null)를 돌려주고, 못 내면 false다.
 * 끝난 소리는 호출자가 미리 빼 둔다.
 */
export function admit(
  active: readonly Voice[],
  sfx: Sfx,
  nowMs: number,
  lastFire: ReadonlyMap<Sfx, number>,
  cfg: AudioConfig,
): Voice | null | false {
  const fire = sfx.startsWith('fire.');
  if (fire) {
    const last = lastFire.get(sfx);
    if (last !== undefined && nowMs - last < cfg.sameFireMinGapMs) return false;
    if (active.filter(v => v.sfx.startsWith('fire.')).length >= cfg.fireChannels) return false;
  }
  if (active.length < cfg.sfxChannels) return null;
  const victim = [...active]
    .filter(v => priorityOf(v.sfx) < priorityOf(sfx))
    .sort((a, b) => priorityOf(a.sfx) - priorityOf(b.sfx) || a.startMs - b.startMs)[0];
  return victim ?? false;
}

/** 사건 → 효과음. 화면에 보이는 결과를 따라갈 뿐 새 사건을 만들지 않는다. */
export function sfxFor(e: DomainEvent, bossEveryWaves: number): Sfx | null {
  switch (e.type) {
    case 'fire':
    case 'strike':
      return `fire.${e.towerType}`;
    case 'areaImpact':
      return `impact.${e.part}`;
    case 'kill':
      return e.kind === 'boss' ? 'kill.boss' : e.elite ? 'kill.elite' : 'kill';
    case 'leak':
      return 'leak';
    case 'answered':
      return e.result === 'correct' ? 'correct' : e.result === 'wrong' ? 'wrong' : 'skipped';
    case 'burning':
      return 'burning';
    case 'towerUnlocked':
      return 'towerUnlocked';
    case 'towerStage':
      return e.stage > 0 ? 'towerStage' : null;
    case 'towerBuilt':
      return 'tower.build';
    case 'towerUpgraded':
      return 'tower.upgrade';
    case 'towerSold':
      return 'tower.sell';
    case 'bossSkill':
      if (e.skill === 'iron_stance') return 'boss.skill.stance';
      if (e.skill === 'ward_layers') return 'boss.skill.ward';
      if (e.skill === 'snack_mend') return 'boss.skill.mend';
      if (e.skill === 'call_escort') return 'boss.skill.escort';
      return null;
    case 'relicPicked':
      return 'relic.pick';
    case 'draftPicked':
      return 'towerUnlocked';
    case 'auraGold':
      return 'ui.tap';
    case 'waveComplete':
      return 'wave';
    case 'phase':
      return e.phase === 'BATTLE' && e.wave % bossEveryWaves === 0 ? 'milestone' : null;
    default:
      return null;
  }
}

export function sidechainFor(sfx: Sfx): SidechainEventKind | null {
  if (sfx === 'correct') return 'correct';
  if (sfx === 'wrong') return 'wrong';
  if (sfx === 'leak') return 'leak';
  if (sfx === 'milestone') return 'milestone';
  if (sfx === 'burning') return 'burning';
  if (sfx === 'towerUnlocked') return 'towerUnlocked';
  if (sfx === 'kill.boss') return 'kill.boss';
  if (sfx.startsWith('result.')) return 'result';
  return null;
}

export interface AudioDiagSnapshot {
  readonly engineMode: BgmEngineMode;
  readonly activeTrackId: BgmTrackId | null;
  readonly ambientId: AmbientId | null;
  readonly spriteLoaded: boolean;
  readonly spriteClipCount: number;
  readonly readingFocus: ReadingFocusState;
  readonly bgmRunning: boolean;
  readonly activeVoiceCount: number;
  readonly watchdogCount: number;
  readonly errors: readonly string[];
}
