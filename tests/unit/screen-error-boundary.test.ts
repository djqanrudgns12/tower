import type { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { RunSaveStatus } from '../../src/application/RunController';
import { isChunkLoadError, ScreenErrorBoundary } from '../../src/ui/ScreenErrorBoundary';

function renderBoundaryFallback(error: unknown, saveStatus: RunSaveStatus) {
  const boundary = new ScreenErrorBoundary({
    resetKey: 'result:test-run',
    controller: {
      getSaveStatus: () => saveStatus,
      subscribe: () => () => undefined,
    },
    onGoHome: vi.fn(),
    children: null,
  });
  boundary.state = {
    ...boundary.state,
    ...ScreenErrorBoundary.getDerivedStateFromError(error),
    saveStatus,
  };
  return renderToStaticMarkup(boundary.render() as ReturnType<typeof createElement>);
}

describe('ScreenErrorBoundary', () => {
  it('동적 import·청크 로드 실패 오류와 일반 런타임 오류를 구분한다', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://voca.ssamuniverse.com/assets/ResultScreen-ZSGkFe8m.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('ChunkLoadError: Loading chunk 12 failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('일반 렌더링 오류'))).toBe(false);
  });

  it('청크 오류 발생 시 빈 화면 대신 복구 화면을 그리고 기록 저장 중에는 새로고침을 잠근다', () => {
    const html = renderBoundaryFallback(
      new TypeError('Failed to fetch dynamically imported module: /assets/ResultScreen-old.js'),
      'saving',
    );
    expect(html).toContain('화면을 불러오지 못했어요');
    expect(html).toContain('새 버전이 올라와 화면을 다시 불러와야 해요.');
    expect(html).toContain('기록을 저장하는 중이에요. 잠시만 기다려 주세요.');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>새로고침<\/button>/);
  });

  it('기록 저장 완료 후에는 안전 저장 안내와 함께 새로고침·홈 이동 버튼을 활성화한다', () => {
    const html = renderBoundaryFallback(new Error('알 수 없는 화면 오류'), 'saved');
    expect(html).toContain('화면을 불러오지 못했어요');
    expect(html).toContain('잠시 뒤 다시 시도하거나 홈으로 돌아가 주세요.');
    expect(html).toContain('기록을 안전하게 저장했어요. 새로고침하면 새 화면이 열려요.');
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>새로고침<\/button>/);
  });
});
