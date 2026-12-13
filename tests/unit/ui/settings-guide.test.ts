import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getR6Battle } from '../../../src/application/balanceSession';
import { loadSettings, normalizeSettings } from '../../../src/persistence/settings';
import { SoundDirector } from '../../../src/ui/audio/sound';
import { GuideScreen } from '../../../src/ui/screens/GuideScreen';
import { R6SpeciesStage, R6TowerStage } from '../../../src/ui/screens/guide/R6GuideStages';
import { SettingsModal } from '../../../src/ui/screens/SettingsModal';

describe('R6 도감과 설정 고도화(WP-C2-04)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('GuideScreen은 2.0.0과 2.1.0 모두 R6 도감으로 열고 영문 Lv 표기를 남기지 않는다', () => {
    for (const v of ['2.0.0', '2.1.0'] as const) {
      const html = renderToStaticMarkup(createElement(GuideScreen, {
        balanceVersion: v as '2.0.0',
        onBack: vi.fn(),
      }));
      expect(html).not.toMatch(/\bLv\d/);
      expect(html).toContain('단계');
    }

    const r6 = getR6Battle();
    const towerHtml = renderToStaticMarkup(createElement(R6TowerStage, {
      runtime: r6.balance.r6!,
      balance: r6.balance,
      highContrastMap: false,
    }));
    expect(towerHtml).not.toMatch(/\bLv\d/);
    expect(towerHtml).toContain('무기 1');

    const speciesHtml = renderToStaticMarkup(createElement(R6SpeciesStage, {
      runtime: r6.balance.r6!,
    }));
    expect(speciesHtml).toContain('assets/ui/study/r6.portrait.elf.01.webp');
    expect(speciesHtml).toContain('추천 대응 타워');
    expect(speciesHtml).toContain('전장 해금과 보물 12종');
    expect(speciesHtml).toContain('보물 예시');
    expect(speciesHtml).not.toContain('언덕 받침');
  });

  it('설정 저장본이 colorblindPalette를 정규화하고 SettingsModal은 스냅샷 안내·색약·배경음 듣기를 그린다', () => {
    const base = loadSettings();
    expect(base.colorblindPalette).toBe(false);
    expect(normalizeSettings(base, { colorblindPalette: true }).colorblindPalette).toBe(true);

    const spy = vi.spyOn(SoundDirector.prototype, 'setSceneContext');
    const html5 = renderToStaticMarkup(createElement(SettingsModal, {
      settings: { ...base, lastGrade: 5 },
      inRun: true,
      onUpdate: vi.fn(),
      onHistoryCleared: vi.fn(),
      onClose: vi.fn(),
    }));
    expect(html5).toContain('배경음 듣기');
    expect(html5).toContain('M키');
    expect(spy).toHaveBeenCalledWith({ biome: 'ochre' });

    spy.mockClear();
    renderToStaticMarkup(createElement(SettingsModal, {
      settings: { ...base, lastGrade: 6 },
      onUpdate: vi.fn(),
      onHistoryCleared: vi.fn(),
      onClose: vi.fn(),
    }));
    expect(spy).toHaveBeenCalledWith({ biome: 'snow' });

    const displayHtml = renderToStaticMarkup(createElement(SettingsModal, {
      settings: base,
      initialTab: 'display',
      onUpdate: vi.fn(),
      onHistoryCleared: vi.fn(),
      onClose: vi.fn(),
    }));
    expect(displayHtml).toContain('간단은 꾸밈을, 정지는 자동 시연과 화면 효과를 줄여요. 적은 계속 움직여요');
    expect(displayHtml).toContain('화면과 전장 표시(체력·상태·성문 피해)에 청록·주홍 안전 배색과 모양을 함께 써요.');
  });
});
