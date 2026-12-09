import { AMBIENT_TRACKS, BGM_TRACKS, FOLEY_CREDITS } from './bgmManifest';

/**
 * 설정 모달 등에 연결 가능한 음악·소리 출처 자동 렌더링 컴포넌트.
 * OpenTracks 원제 표기 원칙과 甘茶·Freesound CC0 출처를 누락 없이 출력한다.
 */
export function AudioCreditsList() {
  const tracks = Object.values(BGM_TRACKS);
  const openTracks = tracks.filter(t => t.source === 'OpenTracks（旧DOVA-SYNDROME）');
  const amachaTracks = tracks.filter(t => t.source === '甘茶の音楽工房');
  const ambients = Object.values(AMBIENT_TRACKS);

  return (
    <div data-audio-credits="true">
      <p>배경음악 (OpenTracks · 원제 표기)</p>
      <ul>
        {openTracks.map(t => (
          <li key={t.id}>{t.credit}</li>
        ))}
      </ul>
      <p>배경음악 (甘茶の音楽工房, amachamusic.chagasi.com)</p>
      <ul>
        {amachaTracks.map(t => (
          <li key={t.id}>
            {t.title} — {t.composer}
          </li>
        ))}
      </ul>
      <p>환경음 · 효과음 (Freesound CC0 1.0)</p>
      <ul>
        {ambients.map(a => (
          <li key={a.id}>{a.credit}</li>
        ))}
        {FOLEY_CREDITS.map(line => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}
