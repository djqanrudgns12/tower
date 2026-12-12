import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  calloutFontPx,
  calloutPopScale,
  CALLOUT_POP_MS,
  explosionSize,
  flipAlpha,
  flipFrameAt,
  impactShakePx,
  killDustSize,
  pickVfx3dDensity,
  R6_REWARD_MS,
  shakeDecay,
  shakeIntensity,
  VFX3D_EFFECTS,
  VFX3D_ORDER,
  VFX3D_TEXEL,
} from '../../src/game/r6/vfxTiming';

const VFX_DIR = path.resolve(__dirname, '../../public/assets/r6/vfx');

interface AtlasFrame {
  frame: { x: number; y: number; w: number; h: number };
  trimmed: boolean;
  spriteSourceSize: { x: number; y: number; w: number; h: number };
  sourceSize: { w: number; h: number };
}
interface Atlas {
  frames: Record<string, AtlasFrame>;
  meta: {
    image: string;
    size: { w: number; h: number };
    texelPerWorld: number;
    effects: Record<string, { frames: number; origin: [number, number]; peak: number; sourcePx: number }>;
  };
}

const atlas = (density: 'hi' | 'lo') => JSON.parse(readFileSync(path.join(VFX_DIR, `vfx3d-${density}.json`), 'utf8')) as Atlas;

/** WebP(VP8X/VP8L/VP8) 머리에서 그림 크기를 읽는다. */
function webpSize(file: string): { w: number; h: number } {
  const b = readFileSync(file);
  expect(b.toString('ascii', 0, 4)).toBe('RIFF');
  expect(b.toString('ascii', 8, 12)).toBe('WEBP');
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (chunk === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
  }
  return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
}

describe('R6 3D 플립북 이펙트 아틀라스', () => {
  it.each(['hi', 'lo'] as const)('%s 아틀라스는 표의 모든 이펙트·프레임을 담고 meta가 런타임 표와 같다', density => {
    const a = atlas(density);
    expect(a.meta.texelPerWorld).toBe(VFX3D_TEXEL[density]);
    expect(Object.keys(a.meta.effects).sort()).toEqual([...VFX3D_ORDER].sort());
    for (const name of VFX3D_ORDER) {
      const spec = VFX3D_EFFECTS[name];
      const meta = a.meta.effects[name]!;
      expect(meta.frames, name).toBe(spec.frames);
      expect(meta.origin, name).toEqual([...spec.origin]);
      expect(meta.peak, name).toBe(spec.peak);
      expect(spec.peak).toBeLessThan(spec.frames);
      // 한 이펙트의 프레임은 모두 같은 원래 칸 크기(원점이 흔들리지 않는다)이고, 잘린 상자가 칸 안에 있다.
      const sizes = new Set<string>();
      for (let i = 0; i < spec.frames; i++) {
        const f = a.frames[`${name}.${i}`];
        expect(f, `${name}.${i}`).toBeDefined();
        sizes.add(`${f!.sourceSize.w}x${f!.sourceSize.h}`);
        expect(f!.spriteSourceSize.x + f!.spriteSourceSize.w).toBeLessThanOrEqual(f!.sourceSize.w);
        expect(f!.spriteSourceSize.y + f!.spriteSourceSize.h).toBeLessThanOrEqual(f!.sourceSize.h);
        expect(f!.frame.x + f!.frame.w).toBeLessThanOrEqual(a.meta.size.w);
        expect(f!.frame.y + f!.frame.h).toBeLessThanOrEqual(a.meta.size.h);
      }
      expect(sizes.size, name).toBe(1);
    }
  });

  it('저밀도는 고밀도의 정확히 절반이고, 그림 파일 크기가 JSON과 같다', () => {
    const hi = atlas('hi');
    const lo = atlas('lo');
    expect(lo.meta.size).toEqual({ w: hi.meta.size.w / 2, h: hi.meta.size.h / 2 });
    for (const [name, f] of Object.entries(hi.frames)) {
      expect(lo.frames[name]!.sourceSize).toEqual({ w: f.sourceSize.w / 2, h: f.sourceSize.h / 2 });
    }
    for (const [density, a] of [['hi', hi], ['lo', lo]] as const) {
      const file = path.join(VFX_DIR, a.meta.image);
      expect(a.meta.image).toBe(`vfx3d-${density}.webp`);
      expect(existsSync(file)).toBe(true);
      expect(webpSize(file)).toEqual(a.meta.size);
    }
  });

  it('고밀도 아틀라스는 GPU 한 장(4096 이하)이고 VRAM·내려받기 크기가 이펙트 한 벌로 감당할 만하다', () => {
    const hi = atlas('hi');
    expect(Math.max(hi.meta.size.w, hi.meta.size.h)).toBeLessThanOrEqual(4096);
    // RGBA VRAM 24MiB·파일 3MiB를 넘으면 실수로 프레임이 폭증한 것이다(품질을 깎으라는 상한이 아니다).
    expect(hi.meta.size.w * hi.meta.size.h * 4).toBeLessThanOrEqual(24 * 1024 * 1024);
    expect(statSync(path.join(VFX_DIR, 'vfx3d-hi.webp')).size).toBeLessThanOrEqual(3 * 1024 * 1024);
  });

  it('격납고·방벽 포함 11종이 정의되고 타격·충격파 플립북은 적을 오래 가리지 않는다', () => {
    expect(VFX3D_ORDER).toEqual(
      expect.arrayContaining(['launch', 'microblast', 'shieldwave', 'shieldflash']),
    );
    expect(VFX3D_ORDER).toHaveLength(11);
    for (const name of ['spark', 'prism', 'launch', 'microblast', 'shieldwave', 'shieldflash'] as const) {
      expect(VFX3D_EFFECTS[name].ms, name).toBeLessThanOrEqual(300);
    }
    for (const name of ['shatter', 'dust'] as const) {
      expect(VFX3D_EFFECTS[name].ms, name).toBeLessThanOrEqual(360);
    }
  });
});

describe('R6 플립북 재생 규칙', () => {
  it('화면 밀도가 저밀도의 1.15배를 넘으면 고밀도, 수요를 모르면 고해상도 화면 여부로 고른다', () => {
    expect(pickVfx3dDensity(0, true)).toBe('hi');
    expect(pickVfx3dDensity(0, false)).toBe('lo');
    expect(pickVfx3dDensity(1.2, true)).toBe('lo');
    expect(pickVfx3dDensity(1.8, false)).toBe('hi');
    expect(pickVfx3dDensity(2.9, false)).toBe('hi');
  });

  it('수명 비율로 프레임을 고르고 마지막 프레임을 넘지 않으며, 움직임 줄이기면 대표 프레임에 멈춘다', () => {
    expect([0, 0.25, 0.5, 0.99, 1, 1.5].map(t => flipFrameAt(t, 12, false, 3))).toEqual([0, 3, 6, 11, 11, 11]);
    expect([0, 0.5, 1].map(t => flipFrameAt(t, 12, true, 3))).toEqual([3, 3, 3]);
  });

  it('플립북은 끝 18%에서만 옅어지고, 움직임 줄이기는 처음부터 선형으로 옅어진다', () => {
    expect(flipAlpha(0.5, false)).toBe(1);
    expect(flipAlpha(0.82, false)).toBe(1);
    expect(flipAlpha(0.91, false)).toBeCloseTo(0.5, 5);
    expect(flipAlpha(1, false)).toBe(0);
    expect(flipAlpha(0.25, true)).toBe(0.75);
  });

  it('폭발 크기는 착탄 반경 비(0.8~1.25로 묶음)와 무기 단계 절반을 따른다', () => {
    expect(explosionSize(0.95, 1)).toBe(1);
    expect(explosionSize(0.75, 1)).toBeCloseTo(0.8, 4);
    expect(explosionSize(3, 1)).toBe(1.25);
    expect(explosionSize(0.95, 1.4)).toBeCloseTo(1.2, 4);
    expect(killDustSize(true)).toBeGreaterThan(killDustSize(false));
    expect(killDustSize(false, 10)).toBeCloseTo(0.9 * 1.6, 4);
  });
});

describe('R6 타격감 흔들림과 보상 표찰', () => {
  it('곡사 2px·보스 3px, 움직임 줄이기·화질 1단계 이상이면 끈다', () => {
    expect(impactShakePx('mortar', 0, false)).toBe(2);
    expect(impactShakePx('boss', 0, false)).toBe(3);
    expect(impactShakePx('boss', 1, false)).toBe(0);
    expect(impactShakePx('mortar', 0, true)).toBe(0);
  });

  it('흔들림 세기는 Phaser 변위식(세기×축×zoom²×scale.zoom)을 거꾸로 풀어 정확히 원하는 CSS px가 된다', () => {
    const cases = [
      { css: 2, axis: 2200, camZoom: 3.0, scaleZoom: 0.5 },
      { css: 3, axis: 1366, camZoom: 1.87, scaleZoom: 1 },
    ];
    for (const c of cases) {
      const i = shakeIntensity(c.css, c.axis, c.camZoom, c.scaleZoom);
      expect(i * c.axis * c.camZoom * c.camZoom * c.scaleZoom).toBeCloseTo(c.css, 9);
    }
    expect(shakeIntensity(0, 100, 1, 1)).toBe(0);
    expect(shakeIntensity(2, 0, 1, 1)).toBe(0);
    expect(shakeDecay(0)).toBe(1);
    expect(shakeDecay(0.5)).toBe(0.25);
    expect(shakeDecay(1)).toBe(0);
  });

  it('표찰은 0.6에서 1.08을 넘어 120ms에 1로 자리 잡고, 움직임 줄이기는 늘 1이다', () => {
    expect(calloutPopScale(0, false)).toBe(0.6);
    expect(calloutPopScale(70, false)).toBeCloseTo(1.08, 5);
    const curve = [0, 20, 40, 60, 70].map(ms => calloutPopScale(ms, false));
    for (let i = 1; i < curve.length; i++) expect(curve[i]!).toBeGreaterThan(curve[i - 1]!);
    expect(calloutPopScale(CALLOUT_POP_MS, false)).toBe(1);
    expect(calloutPopScale(400, false)).toBe(1);
    expect(calloutPopScale(0, true)).toBe(1);
    expect(R6_REWARD_MS).toBeGreaterThan(CALLOUT_POP_MS * 3);
  });

  it('표찰 글자는 화면 13px 하한을 지키고 골드 숫자는 더 굵게 크다', () => {
    for (const cssPerWorld of [0.5, 1, 1.5, 3]) {
      const { gold, point } = calloutFontPx(13, cssPerWorld);
      expect(point).toBeGreaterThanOrEqual(13);
      expect(point * cssPerWorld).toBeGreaterThanOrEqual(13 - 1e-9);
      expect(gold).toBeGreaterThan(point);
    }
  });
});
