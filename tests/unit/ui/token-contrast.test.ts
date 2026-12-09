import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tokensCss = readFileSync(new URL('../../../src/ui/styles/tokens.css', import.meta.url), 'utf8');
const accessCss = readFileSync(new URL('../../../src/ui/styles/accessibility.css', import.meta.url), 'utf8');

function extractBlock(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`));
  if (!match) throw new Error(`블록을 찾지 못함: ${selector}`);
  const vars: Record<string, string> = {};
  for (const line of match[1]!.split('\n')) {
    const clean = line.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    const m = clean.match(/^(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (m) vars[m[1]!] = m[2]!.trim();
  }
  return vars;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const rgb = [0, 2, 4].map(i => Number.parseInt(clean.slice(i, i + 2), 16) / 255);
  const lin = rgb.map(s => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = hexLuminance(fg);
  const l2 = hexLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('전투 스코프 웜 세라믹 토큰 WCAG AA 대비 실측', () => {
  const dark = extractBlock(tokensCss, "body[data-screen='battle']");
  const light = extractBlock(tokensCss, ":root[data-theme='light'] body[data-screen='battle']");
  const cbLight = extractBlock(accessCss, ":root[data-theme='light'][data-colorblind='true'],\n:root[data-theme='light'][data-colorblind='true'] body[data-screen='battle']");

  it('주간 전투(Warm Ceramic & Cream Linen)의 모든 텍스트 대비가 AA(≥ 4.5:1)를 충족한다', () => {
    const pairs: Array<[string, string, number]> = [
      ['--text-strong', '--bg-card', 14.0],
      ['--text-body', '--bg-card', 9.0],
      ['--text-muted', '--bg-panel', 5.0],
      ['--text-muted', '--bg-pressed', 5.0],
      ['--accent-teal', '--bg-card', 5.5],
      ['--accent-teal', '--accent-teal-dim', 5.0],
      ['--accent-amber', '--bg-pressed', 5.0],
      ['--accent-amber', '--accent-amber-dim', 5.5],
      ['--cta-amber-ink', '--cta-amber', 7.0],
      ['--status-danger', '--bg-card', 5.5],
      ['--status-danger', '--status-danger-bg', 5.0],
      ['--quiz-ink', '--quiz-card', 14.0],
      ['--quiz-ink-muted', '--quiz-card-sunk', 5.0],
      ['--quiz-teal', '--quiz-teal-bg', 5.0],
      ['--quiz-amber', '--quiz-amber-bg', 5.0],
      ['--quiz-danger', '--quiz-danger-bg', 5.0],
    ];
    for (const [fg, bg, min] of pairs) {
      expect(contrastRatio(light[fg]!, light[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
    }
  });

  it('주간 비텍스트 핵심 경계(--dot-off, --border-strong) 대비가 3.0:1 이상이다', () => {
    expect(contrastRatio(light['--dot-off']!, light['--bg-panel']!)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(light['--border-strong']!, light['--bg-panel']!)).toBeGreaterThanOrEqual(3.0);
  });

  it('야간 전투(Cozy Espresso Cocoa & Moonlight Paper)의 모든 텍스트 대비가 AA(≥ 4.5:1)를 충족한다', () => {
    const pairs: Array<[string, string, number]> = [
      ['--text-strong', '--bg-card', 12.0],
      ['--text-body', '--bg-card', 9.0],
      ['--text-muted', '--bg-elevated', 5.0],
      ['--accent-teal', '--bg-card', 6.5],
      ['--accent-amber', '--bg-card', 7.0],
      ['--status-danger', '--bg-card', 6.0],
      ['--cta-amber-ink', '--cta-amber', 7.0],
      ['--quiz-ink', '--quiz-card', 14.0],
      ['--quiz-ink-muted', '--quiz-card-sunk', 6.5],
      ['--quiz-teal', '--quiz-teal-bg', 5.0],
      ['--quiz-amber', '--quiz-amber-bg', 5.0],
      ['--quiz-danger', '--quiz-danger-bg', 5.0],
    ];
    for (const [fg, bg, min] of pairs) {
      expect(contrastRatio(dark[fg]!, dark[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
    }
  });

  it('주간 색약 보조 팔레트가 새 크림 배경 위에서 AA(≥ 4.5:1)를 충족한다', () => {
    expect(contrastRatio(cbLight['--accent-teal']!, cbLight['--accent-teal-dim']!)).toBeGreaterThanOrEqual(5.0);
    expect(contrastRatio(cbLight['--accent-amber']!, cbLight['--accent-amber-dim']!)).toBeGreaterThanOrEqual(5.0);
    expect(contrastRatio(cbLight['--status-danger']!, cbLight['--status-danger-bg']!)).toBeGreaterThanOrEqual(4.5);
  });

  it('tokens.css 전투 스코프와 퀴즈 토큰에 gradient/backdrop-filter가 없다', () => {
    expect(tokensCss).not.toMatch(/gradient\s*\(/i);
    expect(tokensCss).not.toMatch(/backdrop-filter\s*:/i);
  });

  it('전역 홈·결과·노트 주간(:root[data-theme="light"])과 야간(:root) 토큰의 모든 텍스트 대비가 AA(≥ 4.5:1)를 충족한다', () => {
    const globalDark = extractBlock(tokensCss, ':root');
    const globalLight = extractBlock(tokensCss, ':root[data-theme="light"]');

    const lightPairs: Array<[string, string, number]> = [
      ['--text-strong', '--home-card-bg', 14.0],
      ['--text-body', '--home-card-bg', 9.0],
      ['--home-text-muted', '--home-elevated-bg', 5.0],
      ['--home-tab-active-ink', '--home-card-bg', 5.5],
      ['--home-tab-active-ink', '--accent-teal-soft', 5.0],
      ['--on-accent', '--accent-teal', 5.5],
      ['--on-danger', '--status-danger', 5.5],
      ['--cta-amber-ink', '--cta-amber', 7.0],
      ['--accent-amber', '--accent-amber-dim', 5.0],
    ];
    for (const [fg, bg, min] of lightPairs) {
      expect(contrastRatio(globalLight[fg]!, globalLight[bg]!), `light ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
    }

    const darkPairs: Array<[string, string, number]> = [
      ['--text-strong', '--home-card-bg', 12.0],
      ['--text-body', '--home-card-bg', 9.0],
      ['--home-text-muted', '--home-elevated-bg', 5.0],
      ['--home-tab-active-ink', '--home-card-bg', 7.0],
      ['--home-tab-active-ink', '--accent-teal-soft', 5.5],
      ['--on-accent', '--accent-teal', 7.0],
      ['--on-danger', '--status-danger', 7.0],
      ['--cta-amber-ink', '--cta-amber', 7.0],
      ['--accent-amber', '--accent-amber-dim', 7.0],
    ];
    for (const [fg, bg, min] of darkPairs) {
      expect(contrastRatio(globalDark[fg]!, globalDark[bg]!), `dark ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
    }
  });
});
