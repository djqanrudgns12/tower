import { difficulties } from '../../docs/contracts/balance.v2.json';
import type { DifficultyId } from '../contracts/balanceIds';

export interface DifficultyReadoutSource {
  readonly gateHp: number;
  readonly correctGold: number;
  readonly correctGoldPerWaveBP?: number | undefined;
}

export type DifficultyReadoutTable = Readonly<Record<DifficultyId, DifficultyReadoutSource>>;

/** R6(v2) 계약의 난이도 4행만 경량 노출한다(홈 첫 진입에서 v1 balance·전투 엔진을 끌어오지 않는다). */
export const R6_DIFFICULTIES: DifficultyReadoutTable = difficulties;
