import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { R6_TOWERS } from '../../src/contracts/balanceV2';
import { r6ManifestSchema, r6TowerPackSchema } from '../../src/game/r6/manifest';
import { readImageInfo } from './imageMeta';

const R6_ROOT = 'public/assets/r6';
const TOWERS_DIR = `${R6_ROOT}/towers`;
const MAX_SINGLE_FILE_BYTES = 512 * 1024;
const MAX_TOWERS_TOTAL_BYTES = 8.5 * 1024 * 1024;
const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

describe('R6 V8 타워 매니페스트, 16방향 포구 및 에셋 예산', () => {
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

  it('6종 타워 매니페스트·해시·16방향 muzzles·Type A/B 규격 및 총 용량(<= 8.5MB)을 만족한다', () => {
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

    // 모든 시트 파일 존재·SHA-256·단일 파일 <= 512 KiB 확인
    for (const [id, spec] of Object.entries(allSheets)) {
      for (const rel of [spec.file, spec.file2x]) {
        if (!rel) continue;
        const full = `${R6_ROOT}/${rel}`;
        expect(existsSync(full), `${id}: ${full} 없음`).toBe(true);
        const buf = readFileSync(full);
        expect(buf.byteLength, `${full} 용량 초과`).toBeLessThanOrEqual(MAX_SINGLE_FILE_BYTES);
        const expectedHash = rel === spec.file2x ? spec.artifactHash2x : spec.artifactHash;
        if (expectedHash) expect(sha256(buf), `${full} SHA-256 불일치`).toBe(expectedHash);
      }
    }

    // Type A (rail, mortar) procedural & 6종 66형태 16방향 muzzles 검증
    for (const tid of R6_TOWERS) {
      const forms = formsByTower[tid];
      expect(forms, `${tid} 형태 누락`).toBeDefined();
      expect(forms!).toHaveLength(11);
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

    // public/assets/r6/towers 총 용량 <= 8.5 MB 및 Type A 잔여 attack 시트 없음
    let totalBytes = 0;
    const files = (readdirSync(TOWERS_DIR, { recursive: true }) as string[]).filter(f => {
      const full = join(TOWERS_DIR, f);
      return statSync(full).isFile();
    });
    for (const rel of files) {
      const full = join(TOWERS_DIR, rel);
      const size = statSync(full).size;
      totalBytes += size;
      expect(size, `${full} 단일 파일 상한 초과`).toBeLessThanOrEqual(MAX_SINGLE_FILE_BYTES);
      expect(rel).not.toMatch(/^(rail|mortar)\/(rail|mortar)-attack-/);
    }
    expect(totalBytes).toBeLessThanOrEqual(MAX_TOWERS_TOTAL_BYTES);
  });
});
