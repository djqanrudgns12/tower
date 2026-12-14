import type { GameContext } from './context';
import { add, mulDivFloor } from './num';

export type CorrectGoldRule = Pick<GameContext['difficulty'], 'correctGold' | 'correctGoldPerWaveBP'>;

/**
 * 정답 1회 골드(prd-r4 §7.2 B): correctGold + floor(correctGoldPerWaveBP × (웨이브 − 1) / 10000). 웨이브는 문항이 나온 웨이브
 * (준비 문항은 그 웨이브, 마무리 문항은 막 지킨 웨이브)다. 오답·'모르겠어요'는 0골드 그대로다(확정).
 */
export function correctGoldAt(d: CorrectGoldRule, wave: number): number {
  const perWave = d.correctGoldPerWaveBP ?? 0;
  return perWave === 0 ? d.correctGold : add(d.correctGold, mulDivFloor(perWave, Math.max(0, wave - 1), 10000, 'correctGold'), 'correctGold');
}
