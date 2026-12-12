import type { R6TowerId } from '../../contracts/balanceV2';

/**
 * R6 타워 6종 × 11진화 단계(Lv1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20) 런타임 표시 배율.
 * 기준: docs/renewal/r6/tech/scale-hierarchy.md §3(1칸 = 52 world px, S1 몬스터와 동일한 0.58 체급 환산).
 * - Lv1 체급 0.638칸(1.1×0.58) → Lv20 체급 0.870칸(1.5×0.58) 단조 증가, 6종 편차 ±10% 이내(실측 ±3.6%).
 * - 최대 키 상한 1.14(Lv1) → 1.50(Lv20)칸으로 제한해 대장 t4(최대 2.0칸)와 성문(2.2~2.6칸) 아래 위계를 유지한다.
 * - 원화 시트(public/assets/r6/towers/**)를 다시 렌더하지 않고 표시 배율로 정규화한다.
 */
export const R6_TOWER_SCALES: Readonly<Record<R6TowerId, readonly number[]>> = {
  rail: [0.7003, 0.7, 0.6718, 0.6634, 0.6843, 0.6733, 0.6565, 0.6475, 0.628, 0.6501, 0.6307],
  mortar: [0.8059, 0.756, 0.7084, 0.6812, 0.6251, 0.5959, 0.5818, 0.5614, 0.5507, 0.5354, 0.5248],
  cryo: [0.8591, 0.8863, 0.8604, 0.8071, 0.7936, 0.7823, 0.799, 0.775, 0.7603, 0.7312, 0.7169],
  prism: [0.727, 0.7007, 0.674, 0.6617, 0.6544, 0.6343, 0.623, 0.6118, 0.6007, 0.5832, 0.5731],
  hangar: [0.9736, 0.9271, 0.8979, 0.8076, 0.7783, 0.7416, 0.7051, 0.6862, 0.6735, 0.6443, 0.63],
  bastion: [1.0657, 0.9588, 0.9212, 0.8616, 0.8298, 0.8109, 0.7635, 0.7478, 0.7225, 0.695, 0.6794],
};

/**
 * 각 타워 단계의 1x 원본 시트 기준 불투명 본체 폭(px).
 * 공용 본체 시트 프레임 폭(최대 레벨 기준) 대신 현재 단계의 실제 폭을 써서 Lv1 그림자가 과대해지지 않게 한다.
 */
export const R6_TOWER_BODY_WIDTHS: Readonly<Record<R6TowerId, readonly number[]>> = {
  rail: [56, 56, 56, 57, 59, 59, 63, 72, 72, 73, 81],
  mortar: [62, 80, 82, 86, 88, 96, 100, 108, 112, 116, 120],
  cryo: [36, 36, 45, 45, 49, 49, 49, 56, 56, 56, 56],
  prism: [47, 61, 73, 73, 79, 83, 83, 87, 91, 91, 99],
  hangar: [43, 50, 51, 54, 61, 64, 64, 70, 77, 77, 81],
  bastion: [44, 58, 64, 67, 73, 79, 83, 89, 92, 95, 99],
};

/** 타워 종류와 진화 단계(0..10)에 맞는 정규화 표시 배율을 반환한다. */
export function r6TowerScale(type: R6TowerId | undefined, stage: number, fallbackScale: number): number {
  if (!type) return fallbackScale;
  const table = R6_TOWER_SCALES[type];
  const clamped = Math.max(0, Math.min(table.length - 1, Math.trunc(stage)));
  return table[clamped] ?? fallbackScale;
}

/** 타워 현재 단계 본체 폭과 표시 배율에 맞춘 접지 그림자 폭(world px)을 반환한다. */
export function r6TowerShadowWidth(
  type: R6TowerId | undefined,
  stage: number,
  displayScale: number,
  fallbackBodyWidth: number,
): number {
  const rawW = type ? (R6_TOWER_BODY_WIDTHS[type][Math.max(0, Math.min(10, Math.trunc(stage)))] ?? fallbackBodyWidth) : fallbackBodyWidth;
  return rawW * displayScale * 0.86;
}

/**
 * 격납고 드론 표시 배율(1x 시트 px → world px).
 * 건물 시트 자체가 커지며 건물 배율이 내려가더라도 드론은 Lv1→Lv20에서 부드럽게 성장하도록 사다리 비율에 맞춘다.
 */
export function r6HangarDroneScale(stage: number, formScale: number): number {
  const t = Math.max(0, Math.min(10, stage)) / 10;
  return (formScale / 2.6) * (0.84 + 0.22 * t);
}
