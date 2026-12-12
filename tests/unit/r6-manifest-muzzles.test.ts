import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { R6_TOWERS } from '../../src/contracts/balanceV2';
import { r6ManifestSchema, r6TowerPackSchema } from '../../src/game/r6/manifest';
import { readImageInfo } from './imageMeta';

const R6_ROOT = 'public/assets/r6';
const TOWERS_DIR = `${R6_ROOT}/towers`;
const KiB = 1024;
const MiB = 1024 * KiB;
// 1x 예산을 기준으로 밀도에 비례해 총량을 제한하고, 단일 파일은 3x에만 추가 여유를 준다.
const limits = {
  1: { file: 512 * KiB, total: 8.5 * MiB },
  2: { file: 512 * KiB, total: 17 * MiB },
  3: { file: MiB, total: 21 * MiB },
};
// V8 1레벨 0방향의 첫 포구. 576px로 렌더해도 오프셋은 128px 게임 좌표다.
const firstMuzzle = {
  rail: [23.7, -30.4], mortar: [11.1, -20.7], cryo: [0, -29.4],
  prism: [0, -4.1], hangar: [-3.3, -0.3], bastion: [6.1, -7.3],
};
const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

describe('R6 타워 매니페스트, 16방향 포구 및 에셋 예산', () => {
  it('vfx-atlas.webp는 512x512 POT 및 64 KiB 이하 정적 RGBA WebP다', () => {
    const path = `${R6_ROOT}/vfx/vfx-atlas.webp`;
    expect(existsSync(path)).toBe(true);
    const bytes = readFileSync(path);
    expect(bytes.byteLength).toBeLessThanOrEqual(64 * 1024);
    expect(readImageInfo(bytes, path)).toEqual({
      format: 'webp',
      width: 512,
      height: 512,
      hasAlpha: true,
    });
  });

  it('6종 타워 매니페스트·해시·16방향 muzzles·Type A/B 규격 및 1x·2x·3x 치수와 용량을 만족한다', () => {
    const manifest = r6ManifestSchema.parse(JSON.parse(readFileSync(`${R6_ROOT}/manifest-v2.json`, 'utf8')));
    const allSheets = { ...manifest.sheets };
    const formsByTower: Record<string, typeof manifest.towers.rail> = { ...manifest.towers };

    for (const tid of R6_TOWERS) {
      if (formsByTower[tid]) continue;
      const packPath = `${TOWERS_DIR}/${tid}/pack.json`;
      expect(existsSync(packPath), `${packPath} 없음`).toBe(true);
      const pack = r6TowerPackSchema.parse(JSON.parse(readFileSync(packPath, 'utf8')));
      Object.assign(allSheets, pack.sheets);
      formsByTower[tid] = pack.forms;
    }

    // 몸체 6×2(마지막 한 칸은 비움), 포두 4×4, 공격 8×8, 드론 8×4.
    const referenced = new Set<string>();
    const highBytes = new Map<string, number>();
    expect(Object.keys(allSheets)).toHaveLength(113); // 몸체 6 + 포두 66 + 공격 40 + 드론 1
    for (const [id, spec] of Object.entries(allSheets)) {
      const [cols, rows, frames] = id.endsWith('-bodies') ? [6, 2, 11] as const
        : id.endsWith('-heads') ? [4, 4, 16] as const
        : id === 'hangar-flight' ? [8, 4, 32] as const : [8, 8, 64] as const;
      expect(spec.count, id).toBe(frames);
      // 3x 공격 시트 한 장이 11.5MiB를 초과하는 6개 묶음만 2x까지 허용한다.
      const capped = /^(?:(?:prism|bastion)-attack-lv18|(?:cryo|prism|hangar|bastion)-attack-lv20)-[01]$/.test(id);
      const bytes = spec.width * cols * spec.height * rows * 4;
      expect(frames === 64 && bytes * 9 > 11.5 * MiB, id).toBe(capped);
      highBytes.set(id, bytes * (capped ? 4 : 9));
      for (const [density, rel, hash] of [
        [1, spec.file, spec.artifactHash], [2, spec.file2x, spec.artifactHash2x], [3, spec.file3x, spec.artifactHash3x],
      ] as const) {
        if (density === 3 && capped) {
          expect(rel, id).toBeUndefined();
          expect(hash, id).toBeUndefined();
          continue;
        }
        const suffix = density === 1 ? '' : `-${density}x`;
        expect(rel, id).toBe(`towers/${id.split('-')[0]}/${id}${suffix}.webp`);
        const full = `${R6_ROOT}/${rel}`;
        const buf = readFileSync(full);
        expect(sha256(buf), full).toBe(hash);
        const width = spec.width * cols * density, height = spec.height * rows * density;
        expect(Math.max(width, height), full).toBeLessThanOrEqual(4096);
        expect(readImageInfo(buf, full), full).toEqual({ format: 'webp', width, height, hasAlpha: true });
        referenced.add(full);
      }
    }

    expect(referenced.size).toBe(327); // 113개씩 1x·2x, 101개 3x
    // 성능 시험과 같은 6종 동시 설치. 320MiB 중 몬스터 160MiB, 지형·효과·기본 아이콘 등에 44MiB를 남긴다.
    for (const level of [1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20]) {
      const active = new Set(['hangar-flight']);
      for (const tid of R6_TOWERS) {
        const form = formsByTower[tid]![Math.floor(level / 2)]!;
        active.add(form.body);
        active.add(form.head);
        if ('sheets' in form.attack) for (const id of form.attack.sheets) active.add(id);
      }
      const total = [...active].reduce((sum, id) => sum + highBytes.get(id)!, 0);
      expect(total, `Lv${level} 타워 VRAM`).toBeLessThanOrEqual(116 * MiB);
    }

    // Type A (rail, mortar) procedural & 6종 66형태 16방향 muzzles 검증
    for (const tid of R6_TOWERS) {
      const forms = formsByTower[tid];
      expect(forms, `${tid} 형태 누락`).toBeDefined();
      expect(forms!).toHaveLength(11);
      firstMuzzle[tid].forEach((offset, axis) => {
        expect(Math.abs(forms![0]!.muzzles![0]![0]![axis]! - offset), tid).toBeLessThanOrEqual(0.4);
      });
      for (const form of forms!) {
        expect(form.muzzles, `${tid} muzzles 누락`).toBeDefined();
        expect(form.muzzles!).toHaveLength(16);
        if (tid === 'rail' || tid === 'mortar') {
          expect('mode' in form.attack && form.attack.mode === 'procedural', `${tid}는 procedural이어야 합니다`).toBe(true);
        } else {
          expect('sheets' in form.attack, `${tid}는 방향 공격 시트를 사용해야 합니다`).toBe(true);
        }
      }
    }

    // 각 밀도의 실제 파일 합계를 제한하고 매니페스트에 없는 구형 시트도 잡는다.
    const totals = { 1: 0, 2: 0, 3: 0 };
    const files = (readdirSync(TOWERS_DIR, { recursive: true }) as string[]).filter(f => {
      const full = join(TOWERS_DIR, f);
      return statSync(full).isFile();
    });
    for (const rel of files) {
      const full = join(TOWERS_DIR, rel);
      const size = statSync(full).size;
      const density = rel.endsWith('-3x.webp') ? 3 : rel.endsWith('-2x.webp') ? 2 : 1;
      totals[density] += size;
      expect(size, full).toBeLessThanOrEqual(limits[density].file);
      if (rel.endsWith('.webp') && !rel.endsWith('-portraits.webp')) expect(referenced.has(full), full).toBe(true);
      expect(rel).not.toMatch(/^(rail|mortar)\/(rail|mortar)-attack-/);
    }
    for (const d of [1, 2, 3] as const) expect(totals[d], `${d}x`).toBeLessThanOrEqual(limits[d].total);
  });
});
