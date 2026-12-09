import type { R6TowerId } from '../../contracts/balanceV2';

/**
 * R6 V4 스마트 오디오 제어 상수.
 * 기존 docs/contracts/product.defaults.v0.5.json의 audio 5필드 계약을 변경하지 않고 분리 유지한다.
 */
export const SLIDING_WINDOW_MS = 500;
export const ANTI_PUMPING_HOLD_MS = 650;
export const HYSTERESIS_MS = 800;
export const WATCHDOG_TIMEOUT_MS = 8000;
export const MAX_PAN = 0.42;
export const BURNING_PLAYBACK_RATE = 1.04;
export const CROSSFADE_NORMAL_SEC = 1.5;
export const CROSSFADE_BOSS_SEC = 1.0;
export const CROSSFADE_RESULT_SEC = 0.45;
export const RESULT_AFTERGLOW_DELAY_MS = 1500;
export const AFTERSHOCK_MERGE_WINDOW_MS = 120;
export const SHELL_GLOBAL_MIN_GAP_MS = 90;
export const ZONE_TOWER_COOLDOWN_MS = 260;
export const ZONE_GLOBAL_COOLDOWN_MS = 160;
export const FRESH_TOWER_BONUS_MS = 5000;

export const TOWER_BASE_COOLDOWN_MS: Readonly<Record<R6TowerId, number>> = {
  rail: 95,
  hangar: 115,
  prism: 130,
  cryo: 140,
  mortar: 140,
  bastion: 160,
};

export const HEAVY_TOWER_SET: ReadonlySet<string> = new Set([
  'mortar',
  'cannon',
  'bastion',
  'ballista',
]);
