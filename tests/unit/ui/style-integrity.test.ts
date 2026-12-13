import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const PROJECT = path.resolve(__dirname, '../../..');
const UI_ROOT = path.join(PROJECT, 'src/ui');

function walkFiles(dir: string, extRe: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walkFiles(p, extRe, out);
    else if (extRe.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('UI CSS 모듈·토큰·패딩 무결성 (Zero-Clip 정적 가드)', () => {
  const cssFiles = walkFiles(UI_ROOT, /\.css$/);
  const tsxFiles = walkFiles(UI_ROOT, /\.tsx$/);

  it('모든 TSX의 CSS 모듈 클래스 참조가 대응 *.module.css에 실존한다', () => {
    const allSources = walkFiles(UI_ROOT, /\.tsx?$/).map(f => readFileSync(f, 'utf8')).join('\n');
    const missing: string[] = [];
    for (const tsx of tsxFiles) {
      // 어디에서도 import되지 않는 고아 레거시 파일(예: TelemetryStrip.tsx)은 제외한다.
      const base = path.basename(tsx, path.extname(tsx));
      if (base !== 'App' && !new RegExp(`['"][^'"]*/${base}['"]`).test(allSources)) continue;

      const code = readFileSync(tsx, 'utf8');
      const importRe = /import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+\.module\.css)['"]/g;
      for (const m of code.matchAll(importRe)) {
        const alias = m[1]!;
        const relCss = m[2]!;
        const absCss = path.resolve(path.dirname(tsx), relCss);
        const cssText = stripCssComments(readFileSync(absCss, 'utf8'));
        const definedClasses = new Set(
          [...cssText.matchAll(/\.([A-Za-z_-][A-Za-z0-9_-]*)/g)].map(cm => cm[1]!),
        );
        const refRe = new RegExp(`\\b${alias}\\.([A-Za-z_][A-Za-z0-9_]*)\\b`, 'g');
        for (const r of code.matchAll(refRe)) {
          const cls = r[1]!;
          if (!definedClasses.has(cls)) {
            missing.push(`${path.relative(PROJECT, tsx)} -> ${alias}.${cls} (${path.relative(PROJECT, absCss)}에 없음)`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('모든 CSS var(--*) 참조가 정의된 CSS 커스텀 프로퍼티에 연결된다', () => {
    const definedVars = new Set<string>();
    for (const file of cssFiles) {
      const text = stripCssComments(readFileSync(file, 'utf8'));
      for (const m of text.matchAll(/(--[a-z0-9-]+)\s*:/gi)) {
        definedVars.add(m[1]!);
      }
    }
    for (const file of walkFiles(UI_ROOT, /\.tsx?$/)) {
      const code = readFileSync(file, 'utf8');
      for (const m of code.matchAll(/['"](--[a-z0-9-]+)['"]/gi)) {
        definedVars.add(m[1]!);
      }
    }

    const undefinedVars: string[] = [];
    for (const file of cssFiles) {
      const text = stripCssComments(readFileSync(file, 'utf8'));
      for (const m of text.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
        const name = m[1]!;
        if (!definedVars.has(name)) {
          undefinedVars.push(`${path.relative(PROJECT, file)}: ${name}`);
        }
      }
    }
    expect(undefinedVars).toEqual([]);
  });

  it('.window 기본 패딩이 0px로 회귀하지 않고 UI Kit·전투 밖 화면·결과 화면에 gradient/backdrop-filter가 없다', () => {
    const uiCss = stripCssComments(readFileSync(path.join(UI_ROOT, 'kit/ui.module.css'), 'utf8'));
    expect(uiCss).toMatch(/\.window\s*\{[^}]*padding\s*:/);
    const guarded = [
      'kit/ui.module.css',
      'screens/ResultScreen.module.css',
      'screens/home/home.module.css',
      'screens/home/liveBroadcast.module.css',
      'screens/home/lobby.module.css',
      'screens/SettingsModal.module.css',
      'screens/GuideScreen.module.css',
      'screens/NoteScreen.module.css',
      'screens/NoteFlashcard.module.css',
      'game/PauseOverlay.module.css',
    ];
    for (const rel of guarded) {
      const css = stripCssComments(readFileSync(path.join(UI_ROOT, rel), 'utf8'));
      expect(css, `${rel} gradient`).not.toMatch(/gradient\s*\(/i);
      expect(css, `${rel} backdrop-filter`).not.toMatch(/backdrop-filter\s*:/i);
    }
  });
});
