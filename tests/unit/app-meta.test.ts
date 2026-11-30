import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_NAME_EN, APP_NAME_KO, APP_VERSION } from '../../src/appMeta';
import { readImageInfo } from './imageMeta';

describe('앱 버전 · 영문명 · 아이콘 세트 정합성', () => {
  it('APP_VERSION은 package.json 버전(2.0.1)과 일치한다', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(APP_VERSION).toBe('2.0.1');
    expect(pkg.version).toBe(APP_VERSION);
  });

  it('브랜드 크레스트(brand-crest.webp)는 192×192 RGBA WebP다', () => {
    const buf = readFileSync('public/assets/r6/home/brand-crest.webp');
    expect(buf.byteLength).toBeGreaterThanOrEqual(2048);
    expect(buf.byteLength).toBeLessThanOrEqual(64 * 1024);
    expect(readImageInfo(buf, 'brand-crest.webp')).toEqual({
      format: 'webp',
      width: 192,
      height: 192,
      hasAlpha: true,
    });
  });

  it('파비콘·Apple Touch Icon·PWA 아이콘·OG 이미지가 정해진 규격으로 존재한다', () => {
    const ico = readFileSync('public/favicon.ico');
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(3);

    const pngSpecs = [
      { file: 'public/favicon-16x16.png', width: 16, height: 16, hasAlpha: true },
      { file: 'public/favicon-32x32.png', width: 32, height: 32, hasAlpha: true },
      { file: 'public/apple-touch-icon.png', width: 180, height: 180, hasAlpha: true },
      { file: 'public/icons/icon-192.png', width: 192, height: 192, hasAlpha: true },
      { file: 'public/icons/icon-512.png', width: 512, height: 512, hasAlpha: true },
      { file: 'public/icons/icon-maskable-512.png', width: 512, height: 512, hasAlpha: true },
      { file: 'public/og-image.png', width: 1200, height: 630, hasAlpha: false },
    ] as const;

    for (const spec of pngSpecs) {
      expect(existsSync(spec.file), `${spec.file} 누락`).toBe(true);
      expect(readImageInfo(readFileSync(spec.file), spec.file), spec.file).toEqual({
        format: 'png',
        width: spec.width,
        height: spec.height,
        hasAlpha: spec.hasAlpha,
      });
    }
  });

  it('manifest.webmanifest와 index.html이 국영문명·버전·아이콘 경로를 정확히 참조한다', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as {
      name: string;
      short_name: string;
      description: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
    };

    expect(manifest.name).toContain(APP_NAME_KO);
    expect(manifest.name).toContain(APP_NAME_EN);
    expect(manifest.short_name).toBe(APP_NAME_KO);
    expect(manifest.description).toContain(APP_NAME_EN);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      const rel = icon.src.replace(/^\.\//, '');
      expect(existsSync(path.join('public', rel)), `${icon.src} 파일 없음`).toBe(true);
    }

    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('/favicon.ico');
    expect(html).toContain('/apple-touch-icon.png');
    expect(html).toContain('/manifest.webmanifest');
    expect(html).toContain('og-image.png');
    expect(html).toContain(APP_NAME_EN);
    expect(html).toContain(APP_VERSION);
    expect(html).not.toContain('Deffense');
    expect(html).not.toContain('#754b2d');
  });
});
