import { describe, expect, it } from 'vitest';
import { isRecordSharingEnabled, loadSettings, normalizeSettings } from '../../../src/persistence/settings';
import { SETTINGS_COPY } from '../../../src/ui/copy';

describe('항상 서버 랭킹 연동 설정 전환', () => {
  it('기본 설정과 레거시 shareRecords:false 저장본 모두 서버 랭킹 연동(true)으로 정규화한다', () => {
    const base = loadSettings();
    expect(base.shareRecords).toBe(true);
    expect(base.shareRecordsAsked).toBe(true);
    expect(isRecordSharingEnabled()).toBe(true);

    const legacyOptedIn = normalizeSettings(base, { shareRecords: true });
    expect(legacyOptedIn.shareRecords).toBe(true);
    expect(legacyOptedIn.shareRecordsAsked).toBe(true);

    const legacyDeclined = normalizeSettings(base, { shareRecords: false, shareRecordsAsked: false });
    expect(legacyDeclined.shareRecords).toBe(true);
    expect(legacyDeclined.shareRecordsAsked).toBe(true);
  });

  it('환경설정 문구는 공개 기록 토글 대신 Always-On 서버 랭킹 연동 안내를 쓴다', () => {
    expect(SETTINGS_COPY.share).toBe('서버 랭킹 연동');
    expect(SETTINGS_COPY.share).not.toContain('공개 기록 나누기');
    expect(SETTINGS_COPY.shareHint).toContain('자동 반영');
  });
});
