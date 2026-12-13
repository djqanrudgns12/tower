import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENTITY_IDS } from '../../src/contracts/balanceV2';
import projection from '../../src/game/r6/mapProjection.json';
import displayScale from '../../src/game/r6/monsterScale.json';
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
  planWaveMonster3dDensity,
  monster3dDisplayScale,
} from '../../src/game/r6/monsters3d';

const ASSETS = join(process.cwd(), 'public/assets/r6');

describe('3D 프리렌더 몬스터 색인', () => {
  it('중밀도가 없는 대장 뒤에도 패킹을 계속하고 색인에 두 개체를 모두 쓴다', () => {
    // 이미지 처리 없이 패커의 실제 CLI 출력과 잠금·색인 저장 경로만 실행한다.
    const output = execFileSync('python3', ['-B', '-c', `
import json, sys, tempfile
from pathlib import Path
from unittest.mock import Mock
sys.path.insert(0, 'tools/r6/monsters3d')
sys.modules['numpy'] = sys.modules['PIL'] = Mock()
import pack

with tempfile.TemporaryDirectory() as tmp:
    pack.INDEX = Path(tmp) / 'index.json'
    def sheet(n):
        return dict(pixels=[n, n], bytes=1024, texelPerWorld=n)
    pack.frames_from_render = Mock(return_value=({}, []))
    pack.pack_entity = Mock(side_effect=[
        dict(hi=sheet(3), lo=sheet(2), bodyHeight=80),
        dict(hi=sheet(4), md=sheet(3), lo=sheet(2), bodyHeight=50),
    ])
    sys.argv = ['pack.py', '--src', tmp, '--entity', 'boss', '--entity', 'normal']
    pack.main()
    sys.argv = ['pack.py', '--from-atlas']
    pack.main()
    print(json.dumps(json.loads(pack.INDEX.read_text())['entities']))
`], { encoding: 'utf8' });
    const [boss, normal, index] = output.trim().split('\n');
    expect(boss).toMatch(/boss: hi .*lo /);
    expect(boss).not.toContain('md');
    expect(normal).toContain('md');
    expect(JSON.parse(index!)).toMatchObject({
      boss: { hi: { texelPerWorld: 3 }, lo: { texelPerWorld: 2 } },
      normal: { md: { texelPerWorld: 3 } },
    });
  });

  it('색인의 모든 아틀라스가 실제 파일·크기·해시와 맞고 프레임이 빠짐없다', () => {
    expect(monster3dEntities().length).toBeGreaterThan(0);
    for (const id of monster3dEntities()) {
      const meta = monster3dMeta(id)!;
      for (const d of ['hi', 'md', 'lo'] as const) {
        const spec = meta[d];
        if (!spec) continue;
        const image = join(ASSETS, spec.image);
        expect(existsSync(image), image).toBe(true);
        expect(statSync(image).size).toBe(spec.bytes);
        expect(createHash('sha256').update(readFileSync(image)).digest('hex').slice(0, 16)).toBe(spec.hash);
        const atlas = JSON.parse(readFileSync(join(ASSETS, spec.atlas), 'utf8')) as { frames: Record<string, unknown>; meta: { size: { w: number; h: number } } };
        expect([atlas.meta.size.w, atlas.meta.size.h]).toEqual(spec.pixels);
        // WebGL 최대 텍스처 4096 안, 칸 크기는 밀도 비율(@4:@3:@2) 그대로.
        expect(Math.max(...spec.pixels)).toBeLessThanOrEqual(4096);
        const cell = (atlas.frames['walk.s.0'] as { sourceSize: { w: number } }).sourceSize.w;
        // 칸은 384px(고밀도)×구운 배율을 4의 배수로 반올림한 크기: world로 96×bakedScale ±1.
        expect(Math.abs(cell / spec.texelPerWorld - 96 * meta.bakedScale), `${id} ${d}`).toBeLessThanOrEqual(1);
        for (const anim of ['walk', 'hit', 'fall'] as const) {
          for (const dir of meta.dirs) {
            for (let f = 0; f < meta.frames[anim]; f++) expect(atlas.frames[`${anim}.${dir}.${f}`], `${id} ${d} ${anim}.${dir}.${f}`).toBeDefined();
          }
        }
      }
      // 밀도 단계: 고 @4·중 @3·저 @2. 큰 보스는 @4가 4096을 넘어 고밀도가 @3이고 중밀도가 없다.
      expect(meta.lo.texelPerWorld, id).toBe(2);
      expect([3, 4], id).toContain(meta.hi.texelPerWorld);
      if (meta.md) expect([meta.hi.texelPerWorld, meta.md.texelPerWorld], id).toEqual([4, 3]);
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
  it('화면 밀도에 확대 흐림 없는 가장 작은 단계(DPR1 저·DPR2 중·그 위 고), 모르면 고해상도 화면 여부로 고른다', () => {
    expect(pickMonster3dDensity(1.6, true)).toBe('lo');
    expect(pickMonster3dDensity(2.06, true)).toBe('lo');
    expect(pickMonster3dDensity(2.7, false)).toBe('md');
    expect(pickMonster3dDensity(3.09, false)).toBe('md');
    expect(pickMonster3dDensity(3.3, false)).toBe('hi');
    expect(pickMonster3dDensity(0, true)).toBe('md');
    expect(pickMonster3dDensity(0, false)).toBe('lo');
    // 화질 1단계는 최대 중밀도(@3), 화질 2~3단계(저화질·가벼운 화면)는 저밀도(@2) 고정
    expect(pickMonster3dDensity(3.8, true, 1)).toBe('md');
    expect(pickMonster3dDensity(2.7, true, 1)).toBe('md');
    expect(pickMonster3dDensity(1.6, true, 1)).toBe('lo');
    expect(pickMonster3dDensity(3.8, true, 2)).toBe('lo');
    expect(pickMonster3dDensity(3.8, true, 3)).toBe('lo');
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

  it('예산 안에서 대장 → 많이 나오는 개체 순으로 고밀도를 주고 나머지는 저밀도, 화면이 저밀도면 모두 저밀도', () => {
    const one = 2048 * 2048 * 4;
    const lo = one / 4;
    const entries = [
      { id: 'a', meta: sheet(2048, 2048), count: 1, boss: false },
      { id: 'b', meta: sheet(2048, 2048), count: 6, boss: false },
      { id: 'c', meta: sheet(2048, 2048), count: 3, boss: false },
      { id: 'boss', meta: sheet(2048, 2048), count: 1, boss: true },
    ];
    // 저밀도 4개 + 고밀도로 올린 2개의 차이만 들어가는 예산
    const plan = planWaveMonster3dDensity('hi', entries, lo * 4 + (one - lo) * 2);
    expect(Object.fromEntries(plan)).toEqual({ boss: 'hi', b: 'hi', c: 'lo', a: 'lo' });
    expect(Object.fromEntries(planWaveMonster3dDensity('hi', entries, MONSTER3D_HI_BUDGET))).toEqual({ boss: 'hi', b: 'hi', c: 'hi', a: 'hi' });
    expect([...planWaveMonster3dDensity('lo', entries).values()]).toEqual(['lo', 'lo', 'lo', 'lo']);
    expect(planWaveMonster3dDensity('hi', []).size).toBe(0);
  });

  it('GPU 한도는 너비·높이를 모두 검사하고 중밀도가 없는 시트도 안전하게 내린다', () => {
    const meta = { hi: { pixels: [2000, 3000] }, md: { pixels: [2048, 1700] }, lo: { pixels: [1200, 1000] } } as never;
    const entries = [
      { id: 'tall', meta, count: 1, boss: false },
      { id: 'wide', meta: sheet(3000, 2000), count: 1, boss: false },
    ];
    expect(Object.fromEntries(planWaveMonster3dDensity('hi', entries, MONSTER3D_HI_BUDGET, 2048)))
      .toEqual({ tall: 'md', wide: 'lo' });
  });

  it('100종 시트마다 배율이 하나씩 있고 파생체는 정규화한 몸의 80%다', () => {
    expect(Object.keys(displayScale).sort()).toEqual([...ENTITY_IDS].sort());
    for (const id of ENTITY_IDS) {
      const scale = monster3dDisplayScale(id);
      expect(scale, id).toBeGreaterThan(0);
      expect(monster3dDisplayScale(id, true), id).toBeCloseTo(scale * 0.8, 6);
      const meta = monster3dMeta(id)!;
      const cell = projection.pixelsPerCell;
      if (!id.includes('-boss-')) {
        expect(meta.bodyHeight * scale, id).toBeLessThanOrEqual(cell * 1.5);
        continue;
      }
      // 저·중·고밀도 모두 발 원점에서 양옆 한 칸, 전체 높이 두 칸 이내(투명 여백 포함).
      for (const sheet of [meta.lo, meta.md, meta.hi]) {
        if (!sheet) continue;
        const atlas = JSON.parse(readFileSync(join(ASSETS, sheet.atlas), 'utf8')) as {
          frames: Record<string, { sourceSize: { w: number }; spriteSourceSize: { x: number; w: number; h: number } }>;
        };
        let radius = 0, height = 0;
        for (const [key, frame] of Object.entries(atlas.frames)) {
          if (!key.startsWith('walk.')) continue;
          const { x, w, h } = frame.spriteSourceSize;
          const center = frame.sourceSize.w * meta.origin.move[0];
          radius = Math.max(radius, center - x, x + w - center);
          height = Math.max(height, h);
        }
        expect(radius * scale / sheet.texelPerWorld, sheet.atlas).toBeLessThanOrEqual(cell);
        expect(height * scale / sheet.texelPerWorld, sheet.atlas).toBeLessThanOrEqual(2 * cell);
      }
    }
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
