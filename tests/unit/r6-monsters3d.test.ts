import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  monster3dDir,
  monster3dEntities,
  monster3dHitSquash,
  monster3dMeta,
  monster3dOnceFrame,
  monster3dWalkFrame,
  MONSTER3D_HI_BUDGET,
  monster3dPortrait,
  monster3dWavePlan,
  pickMonster3dDensity,
  pickWaveMonster3dDensity,
} from '../../src/game/r6/monsters3d';

const ASSETS = join(process.cwd(), 'public/assets/r6');

describe('3D 프리렌더 몬스터 색인', () => {
  it('색인의 모든 아틀라스가 실제 파일·크기·해시와 맞고 프레임이 빠짐없다', () => {
    expect(monster3dEntities().length).toBeGreaterThan(0);
    for (const id of monster3dEntities()) {
      const meta = monster3dMeta(id)!;
      for (const d of ['hi', 'lo'] as const) {
        const spec = meta[d];
        const image = join(ASSETS, spec.image);
        expect(existsSync(image), image).toBe(true);
        expect(statSync(image).size).toBe(spec.bytes);
        expect(createHash('sha256').update(readFileSync(image)).digest('hex').slice(0, 16)).toBe(spec.hash);
        const atlas = JSON.parse(readFileSync(join(ASSETS, spec.atlas), 'utf8')) as { frames: Record<string, unknown>; meta: { size: { w: number; h: number } } };
        expect([atlas.meta.size.w, atlas.meta.size.h]).toEqual(spec.pixels);
        // WebGL 최대 텍스처 4096 안, 저밀도는 고밀도의 정확히 절반.
        expect(Math.max(...spec.pixels)).toBeLessThanOrEqual(4096);
        for (const anim of ['walk', 'hit', 'fall'] as const) {
          for (const dir of meta.dirs) {
            for (let f = 0; f < meta.frames[anim]; f++) expect(atlas.frames[`${anim}.${dir}.${f}`], `${id} ${d} ${anim}.${dir}.${f}`).toBeDefined();
          }
        }
      }
      expect(meta.lo.pixels).toEqual([meta.hi.pixels[0] / 2, meta.hi.pixels[1] / 2]);
      expect(meta.hi.texelPerWorld).toBe(meta.lo.texelPerWorld * 2);
    }
  });

  it('크기 배율 1에서 몸높이가 0.5~1.6칸(26~84 world px)이고 너비도 칸 안팎이다', () => {
    // 낮고 넓은 거미·드론은 키가 작은 대신 너비가 넓다.
    for (const id of monster3dEntities()) {
      const { bodyHeight, bodyHalfWidth } = monster3dMeta(id)!;
      expect(bodyHeight, id).toBeGreaterThan(26);
      expect(bodyHeight, id).toBeLessThan(84);
      expect(bodyHalfWidth * 2, id).toBeGreaterThan(20);
      expect(bodyHalfWidth * 2, id).toBeLessThan(110);
    }
  });
});

describe('3D 몬스터 표시 규칙', () => {
  it('화면 밀도 2.3 물리px/world를 넘으면 고밀도, 모르면 고해상도 화면 여부로 고른다', () => {
    expect(pickMonster3dDensity(1.5, true)).toBe('lo');
    expect(pickMonster3dDensity(2.3, true)).toBe('lo');
    expect(pickMonster3dDensity(3.0, false)).toBe('hi');
    expect(pickMonster3dDensity(0, true)).toBe('hi');
    expect(pickMonster3dDensity(0, false)).toBe('lo');
  });

  it('격자 진행 방향을 네 방향으로 고르고 대각에서는 지금 방향을 붙든다', () => {
    expect(monster3dDir(1, 0, null)).toBe('e');
    expect(monster3dDir(-1, 0.2, null)).toBe('w');
    expect(monster3dDir(0.1, 1, null)).toBe('s');
    expect(monster3dDir(0, -1, null)).toBe('n');
    expect(monster3dDir(1, 1.1, 'e')).toBe('e');
    expect(monster3dDir(1, 1.3, 'e')).toBe('s');
    expect(monster3dDir(0, 0, 'w')).toBe('w');
  });

  it('걷기 프레임은 이동 거리로 정해져 한 보폭마다 한 주기를 돈다(발 미끄럼 없음)', () => {
    const meta = { strideCells: 0.5, frames: { walk: 12, hit: 6, fall: 11 } };
    expect(monster3dWalkFrame(0, meta, 1, 0)).toBe(0);
    expect(monster3dWalkFrame(250, meta, 1, 0)).toBe(6);
    expect(monster3dWalkFrame(500, meta, 1, 0)).toBe(0);
    // 크기 배율 2면 보폭도 두 배라 같은 거리에서 반 주기만 돈다.
    expect(monster3dWalkFrame(500, meta, 2, 0)).toBe(6);
    expect(monster3dWalkFrame(0, meta, 1, 0.5)).toBe(6);
    for (let p = 0; p < 3000; p += 37) {
      const f = monster3dWalkFrame(p, meta, 1.15, 0.3);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(12);
    }
  });

  it('한 번 재생 동작은 끝나면 null, 붙들면 마지막 프레임', () => {
    expect(monster3dOnceFrame(0, 6, 30)).toBe(0);
    expect(monster3dOnceFrame(100, 6, 30)).toBe(3);
    expect(monster3dOnceFrame(200, 6, 30)).toBeNull();
    expect(monster3dOnceFrame(5000, 11, 30, true)).toBe(10);
    expect(monster3dOnceFrame(-Infinity, 6, 30)).toBe(0);
  });

  it('피격 찌그러짐은 맞는 순간 가장 크고 160ms 뒤 원래 크기다', () => {
    const first = monster3dHitSquash(0);
    expect(first.sx).toBeGreaterThan(1.05);
    expect(first.sy).toBeLessThan(0.93);
    expect(monster3dHitSquash(160)).toEqual({ sx: 1, sy: 1 });
    expect(monster3dHitSquash(Infinity)).toEqual({ sx: 1, sy: 1 });
  });
});

describe('3D 몬스터 VRAM 예산·초상화', () => {
  const sheet = (w: number, h: number) => ({ hi: { pixels: [w, h] }, lo: { pixels: [w / 2, h / 2] } }) as never;

  it('웨이브 고밀도 합이 예산 안이면 고밀도, 넘으면 저밀도, 화면이 저밀도면 그대로 저밀도', () => {
    const one = 2048 * 2048 * 4;
    const fit = Math.floor(MONSTER3D_HI_BUDGET / one);
    expect(pickWaveMonster3dDensity('hi', Array.from({ length: fit }, () => sheet(2048, 2048)))).toBe('hi');
    expect(pickWaveMonster3dDensity('hi', Array.from({ length: fit + 1 }, () => sheet(2048, 2048)))).toBe('lo');
    expect(pickWaveMonster3dDensity('lo', [sheet(256, 256)])).toBe('lo');
    expect(pickWaveMonster3dDensity('hi', [])).toBe('hi');
  });

  it('색인의 초상화가 실제 파일·해시와 맞는다', () => {
    for (const id of monster3dEntities()) {
      const portrait = monster3dMeta(id)!.portrait;
      if (!portrait) continue;
      const file = join(ASSETS, portrait.image);
      expect(existsSync(file), id).toBe(true);
      expect(statSync(file).size, id).toBe(portrait.bytes);
      expect(createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, portrait.hash.length), id).toBe(portrait.hash);
      expect(monster3dPortrait(id)).toBe(portrait.image);
    }
  });
});

describe('3D 종족 웨이브 적재 계획', () => {
  it('개체가 모두 3D면 Spine을 건너뛰고, 대장이 있으면 호위 개체를 함께 싣는다', () => {
    const three = monster3dEntities().filter(id => id.startsWith('machine-'));
    expect(three.length).toBeGreaterThan(0);
    expect(monster3dWavePlan('machine', [three[0]!])).toEqual({ load3d: [three[0]!], skipSpine: true });
    // 3D가 아닌 개체(옛 판 대장 등)가 섞이면 Spine이 필요하다.
    const plan = monster3dWavePlan('machine', [three[0]!, 'machine-boss-t9']);
    expect(plan.skipSpine).toBe(false);
    expect(plan.load3d).toContain('machine-infantry-t1');
    expect(monster3dWavePlan('machine', [undefined]).skipSpine).toBe(false);
    expect(monster3dWavePlan('machine', []).skipSpine).toBe(false);
  });
});
