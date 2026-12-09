import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { RankingEntry } from '../../../src/contracts/lobby';
import { HomeScreen } from '../../../src/ui/screens/HomeScreen';
import { formatPodiumMeta, formatRankingSubLabel, RankingBoard } from '../../../src/ui/screens/home/RankingBoard';
import { RankingModal } from '../../../src/ui/screens/home/RankingModal';

describe('통합 랭킹 UI (시즌·주간·랭킹 점수 제거 + 학년/난이도 전체)', () => {
  it.each(['single_score', 'best_wave', 'local_device'] as const)('%s 홈과 상세 창은 3탭·학년/난이도 전체 기본이며 시즌·주간·랭킹 점수가 없다', tab => {
    const common = { playerId: '', currentNickname: '' };
    const noop = () => {};
    const board = renderToStaticMarkup(createElement(RankingBoard, {
      ...common, tab, onTabChange: noop, defaultGrade: 5, defaultDifficulty: 'Hard', refreshTick: 0,
      boardRef: { current: null }, onOpenDetailModal: noop,
    }));
    expect(board).toContain('최고 점수');
    expect(board).toContain('최고 웨이브');
    expect(board).toContain('내 기록');
    expect(board).not.toContain('랭킹 점수');
    expect(board).not.toContain('집계 기간');
    expect(board).not.toContain('시즌 1');
    expect(board).not.toContain('시즌 2');
    expect(board).not.toContain('이번 주');
    expect(board).toMatch(/role="combobox"[^>]*aria-label="학년 범위"[^>]*data-value="all"[^>]*>.*?전체 학년/);
    expect(board).toMatch(/role="combobox"[^>]*aria-label="난이도 범위"[^>]*data-value="all"[^>]*>.*?전체 난이도/);

    const detail = renderToStaticMarkup(createElement(RankingModal, {
      ...common, initialTab: tab, initialGrade: 'all', initialDifficulty: 'all', onClose: noop,
    }));
    expect(detail).toContain('최고 점수');
    expect(detail).toContain('최고 웨이브');
    expect(detail).toContain('내 기록');
    expect(detail).not.toContain('랭킹 점수');
    expect(detail).not.toContain('상세 집계 기간');
    expect(detail).not.toContain('시즌 1');
    expect(detail).not.toContain('시즌 2');
    expect(detail).not.toContain('이번 주');
    expect(detail).toMatch(/aria-label="상세 학년 범위".*?aria-checked="true"[^>]*aria-label="전체 학년"/);
    expect(detail).toMatch(/aria-label="상세 난이도 범위".*?aria-checked="true"[^>]*aria-label="전체 난이도"/);
  });

  it('홈 상단 헤더에도 시즌 배지가 없다', () => {
    const html = renderToStaticMarkup(createElement(HomeScreen, {
      balanceVersion: '2.0.0',
      message: null,
      settings: {
        fontScale: 'base',
        reducedMotion: false,
        lastDifficulty: 'Normal',
        lastNickname: '하하호호',
        playerId: 'p-1',
        practiceSeen: true,
        soundOn: true,
        lastGrade: 5,
        bgmVolume: 0.2,
        sfxVolume: 0.4,
        motionMode: 'full',
        highContrastMap: false,
        showKeyHints: true,
        lastSchoolName: '',
        lastSchoolCode: '',
        shareRecords: true,
        lightTheme: true,
        lightGraphics: false,
      },
      onClearMessage: () => {},
      onStartNew: async () => {},
      onSettings: () => {},
    }));
    expect(html).not.toContain('시즌 2');
  });

  it('통합 랭킹 필터 상태에 따라 행 보조 설명과 포디움 메타에 학년·난이도 맥락을 알맞게 붙인다', () => {
    const entry: RankingEntry = {
      rank: 1,
      playerIdHash: 'abc',
      isMe: false,
      nickname: '도전자',
      grade: 5,
      difficulty: 'Hard',
      primaryValue: 1291,
      secondaryLabel: '11웨이브',
      achievedAtIso: '2026-12-01T00:00:00.000Z',
    };
    expect(formatRankingSubLabel('single_score', entry, 'all', 'all')).toBe('5학년 · 어려움 · 11웨이브');
    expect(formatRankingSubLabel('single_score', entry, 5, 'all')).toBe('어려움 · 11웨이브');
    expect(formatRankingSubLabel('single_score', entry, 'all', 'Hard')).toBe('5학년 · 11웨이브');
    expect(formatRankingSubLabel('single_score', entry, 5, 'Hard')).toBe('11웨이브');
    expect(formatRankingSubLabel('best_wave', { ...entry, secondaryLabel: '1291점' }, 'all', 'all')).toBe('5학년 · 어려움 · 1,291점');

    expect(formatPodiumMeta(entry, 'all', 'all')).toBe('5학년 · 어려움');
    expect(formatPodiumMeta(entry, 5, 'all')).toBe('어려움');
    expect(formatPodiumMeta(entry, 'all', 'Hard')).toBe('5학년');
    expect(formatPodiumMeta(entry, 5, 'Hard')).toBeNull();
  });
});
