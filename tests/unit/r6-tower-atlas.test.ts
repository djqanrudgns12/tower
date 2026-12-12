import { expect, it } from 'vitest';
import { towerAtlasLayout } from '../../src/game/r6/BattleAssets';

function sheet(width: number, height: number) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) } as ImageData;
}

it('방향·프레임별 1/255 알파와 투명 한 칸을 보존하고 프레임이 겹치지 않는다', () => {
  const image = sheet(48, 32);
  for (let i = 0; i < 6; i++) {
    const x = (i % 3) * 16 + i, y = Math.floor(i / 3) * 16;
    image.data[((y + 2) * 48 + x) * 4 + 3] = 1;
    image.data[((y + 15 - i) * 48 + x + 4) * 4 + 3] = 255;
  }
  const packed = towerAtlasLayout(image, 16, 16, 6, 32)!;
  expect(packed.width).toBeLessThanOrEqual(32);
  expect(packed.height).toBeLessThanOrEqual(32);
  expect(packed.cells).toHaveLength(6);
  const occupied = new Set<number>();
  for (const { index, x, y, sx, sy, w, h, dx, dy } of packed.cells) {
    expect(x).toBe(Math.max(0, index - 1));
    expect(y).toBe(1);
    expect(x + w).toBe(index + 6);
    expect(y + h).toBe(Math.min(16, 17 - index));
    expect(sx - x).toBe((index % 3) * 16);
    expect(sy - y).toBe(Math.floor(index / 3) * 16);
    expect(dx + w).toBeLessThanOrEqual(packed.width);
    expect(dy + h).toBeLessThanOrEqual(packed.height);
    for (let v = dy; v < dy + h; v++) for (let u = dx; u < dx + w; u++) {
      const offset = v * packed.width + u;
      expect(occupied.has(offset)).toBe(false);
      occupied.add(offset);
    }
  }
});

it('빈 칸도 번호를 유지하고 줄일 수 없거나 한도를 넘으면 원래 시트를 쓴다', () => {
  const image = sheet(32, 16);
  expect(towerAtlasLayout(image, 16, 16, 2, 32)?.cells.map(c => c.index)).toEqual([0, 1]);
  image.data.fill(255);
  expect(towerAtlasLayout(image, 16, 16, 2, 32)).toBeNull();
  expect(towerAtlasLayout(image, 16, 16, 2, 8)).toBeNull();
});
