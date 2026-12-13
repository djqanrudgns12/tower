import { describe, expect, it } from 'vitest';
import { getR6Battle } from '../../../src/application/balanceSession';
import { SPECIES } from '../../../src/contracts/balanceV2';
import { monster3dMeta } from '../../../src/game/r6/monsters3d';
import {
  coveredPathCellsForSlot,
  getGuidePathCells,
  getGuideSlots,
  GUIDE_DEFAULT_SANDBOX_SLOT,
  hitTestGuideSlot,
  SPECIES_SHOWCASE_LINEUP,
} from '../../../src/ui/screens/guide/GuideDioramaEngine';
import { buildGuideChapters, GUIDE_PRACTICE_QUIZZES } from '../../../src/ui/screens/guide/guideModel';

describe('R6 사용 설명서 실전 전장 엔진 및 정제 문안', () => {
  it('실제 garden_u 15×9 설치 받침 20칸과 길 41칸을 SSOT로 계산하며 안쪽 길목이 가장자리보다 길 커버가 넓다', () => {
    const slots = getGuideSlots();
    const pathCells = getGuidePathCells();
    expect(slots).toHaveLength(20);
    expect(pathCells).toHaveLength(41);

    const centerCovered = coveredPathCellsForSlot(GUIDE_DEFAULT_SANDBOX_SLOT, 2500);
    const cornerCovered = coveredPathCellsForSlot('garden_u-s20', 2500);
    expect(centerCovered.length).toBeGreaterThan(cornerCovered.length);
    expect(centerCovered.length).toBeGreaterThanOrEqual(8);

    const target = slots[7]!;
    const identityMapper = { toX: (wx: number) => wx, toY: (wy: number) => wy, fitScale: 1 };
    expect(hitTestGuideSlot(identityMapper, target.wx + 3, target.wy - 2)).toBe(target.id);
    expect(hitTestGuideSlot(identityMapper, -500, -500)).toBeNull();
  });

  it('적 5계열 3D 쇼케이스 라인업 15개체 모두 monsters3d 아틀라스 메타에 실존한다', () => {
    for (const sp of SPECIES) {
      const lineup = SPECIES_SHOWCASE_LINEUP[sp];
      expect(lineup).toHaveLength(3);
      for (const id of lineup) {
        const meta = monster3dMeta(id);
        expect(meta, `${id} 3D 메타`).not.toBeNull();
        expect(meta?.lo.image).toMatch(/\.webp$/);
      }
    }
  });

  it('R6 5장 정제 문안은 계약 기반이며 글자 수·금지어·영문 Lv·느낌표 규칙을 준수하고 칩·팁·체험 퀴즈를 갖춘다', () => {
    const r6 = getR6Battle();
    const chapters = buildGuideChapters(r6.balance);
    expect(chapters).toHaveLength(5);

    const allTexts: string[] = [];
    for (const ch of chapters) {
      expect(ch.headline.length, `${ch.id}장 요지`).toBeLessThanOrEqual(40);
      expect(ch.tip && ch.tip.length > 10, `${ch.id}장 핵심 팁`).toBe(true);
      allTexts.push(ch.title, ch.headline, ch.tip ?? '');
      for (const row of ch.rows) {
        expect(row.body.length, `${ch.id}장 ${row.title}`).toBeLessThanOrEqual(95);
        expect(row.chips?.length ?? 0, `${ch.id}장 ${row.title} 칩`).toBeGreaterThanOrEqual(2);
        allTexts.push(row.badge, row.title, row.body, ...(row.chips ?? []));
      }
    }
    for (const q of GUIDE_PRACTICE_QUIZZES) {
      allTexts.push(q.word, q.prompt, ...q.choices, q.meaning);
    }

    const joined = allTexts.join('\n');
    expect(joined).not.toMatch(/\bLv\d/);
    expect(joined).not.toContain('!');
    expect(joined).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(joined).not.toMatch(/[A-Za-z]{2,}/);
    expect(joined).not.toMatch(/버닝|불꽃|고비|대장|징집|명예점|출정|군자금|원정|종족|수호|왕국|초원|처음으로/);
  });
});
