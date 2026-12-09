import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AudioCreditsList } from '../../src/ui/audio/AudioCreditsList';
import { AudioProvider, useAudioOrFallback } from '../../src/ui/audio/AudioProvider';
import { SoundDirector } from '../../src/ui/audio/sound';

function Probe({ grade }: { grade: number }) {
  const dir = useAudioOrFallback(grade);
  return createElement('span', null, dir.sceneContext.biome);
}

describe('AudioProvider & 출처 자동 렌더링', () => {
  it('Provider 없이도 useAudioOrFallback이 학년 바이옴 컨텍스트를 설정한다', () => {
    const spy = vi.spyOn(SoundDirector.prototype, 'setSceneContext');
    const html = renderToStaticMarkup(createElement(Probe, { grade: 5 }));
    expect(html).toContain('ochre');
    expect(spy).toHaveBeenCalledWith({ biome: 'ochre' });
    spy.mockRestore();
  });

  it('AudioProvider와 AudioCreditsList가 SSR에서 오류 없이 출처를 렌더링한다', () => {
    const html = renderToStaticMarkup(
      createElement(AudioProvider, {
        soundOn: true,
        bgmVolume: 0.2,
        sfxVolume: 0.4,
        lastGrade: 4,
        children: createElement(AudioCreditsList),
      }),
    );
    expect(html).toContain('Seasons');
    expect(html).toContain('OpenTracks（旧DOVA-SYNDROME）');
    expect(html).toContain('甘茶の音楽工房');
    expect(html).toContain('CC0 1.0');
  });
});
