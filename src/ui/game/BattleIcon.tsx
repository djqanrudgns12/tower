import type { ArtIconName } from '../kit';

export type BattleIconName =
  | ArtIconName
  | 'gold'
  | 'score'
  | 'boss'
  | 'hearth'
  | 'review'
  | 'antiair'
  | 'traits/armor'
  | 'traits/ward'
  | 'traits/fast'
  | 'traits/flying'
  | 'traits/split'
  | 'traits/regen'
  | 'traits/siege'
  | 'stat.power'
  | 'stat.speed'
  | 'stat.range'
  | 'sound-on'
  | 'sound-off'
  | 'fullscreen'
  | 'exit-fullscreen'
  | 'pause'
  | 'play'
  | 'moon'
  | 'sun'
  | 'upgrade'
  | 'sell'
  | 'undo'
  | 'check'
  | 'cross'
  | 'exit'
  | 'chapter.morning_sun'
  | 'chapter.high_noon'
  | 'chapter.golden_dusk'
  | 'chapter.blue_moon'
  | 'chapter.mist_dawn'
  | 'chapter.jade_storm'
  | 'chapter.amber_twilight'
  | 'chapter.amethyst_star'
  | 'chapter.aurora_ridge'
  | 'chapter.solar_crown';

type EmblemFile =
  | 'emblem-gate'
  | 'emblem-gold'
  | 'emblem-wave'
  | 'emblem-score'
  | 'emblem-boss'
  | 'emblem-lock'
  | 'emblem-hearth'
  | 'emblem-chest';

const EMBLEM_WEBPS: Partial<Record<BattleIconName, EmblemFile>> = {
  gate: 'emblem-gate',
  coin: 'emblem-gold',
  gold: 'emblem-gold',
  wave: 'emblem-wave',
  star: 'emblem-score',
  score: 'emblem-score',
  boss: 'emblem-boss',
  lock: 'emblem-lock',
  flame: 'emblem-hearth',
  hearth: 'emblem-hearth',
  chest: 'emblem-chest',
};

interface Props {
  name: BattleIconName;
  size?: number;
  label?: string | undefined;
  className?: string | undefined;
}

/**
 * R6 V9.2 3계층 커스텀 아이콘:
 * - A계층: 3D 스컬프트 WebP 엠블럼(성문·골드·웨이브·점수·보스·자물쇠·불씨·보물)
 * - B계층: 황동·법랑 듀오톤 배지(적 특성·능력치·복습)
 * - C계층: 챔퍼드 솔리드 각인 유틸 글리프(소리·전체화면·일시정지·강화·체크/X 등)
 */
export function BattleIcon({ name, size = 20, label, className }: Props) {
  const webp = EMBLEM_WEBPS[name];
  if (webp) {
    return (
      <img
        src={`${import.meta.env.BASE_URL}assets/r6/ui/${webp}.webp`}
        width={size}
        height={size}
        alt={label ?? ''}
        aria-hidden={label ? undefined : true}
        draggable={false}
        decoding="async"
        className={className}
        style={{ display: 'inline-block', flex: 'none', objectFit: 'contain' }}
      />
    );
  }

  const a11y = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      style={{ display: 'inline-block', flex: 'none' }}
      {...a11y}
    >
      {renderVectorGlyph(name)}
    </svg>
  );
}

function renderVectorGlyph(name: BattleIconName) {
  switch (name) {
    // ── B계층: 황동 테 + 법랑 듀오톤 특성/스탯/복습 배지 ──
    case 'trait.armor':
    case 'traits/armor':
      return (
        <>
          <path d="M12 2.5 4.5 5.4v5.8c0 4.9 3.2 8.9 7.5 10.3 4.3-1.4 7.5-5.4 7.5-10.3V5.4L12 2.5Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M12 5.2 6.8 7.2v4c0 3.6 2.2 6.6 5.2 7.8V5.2Z" fill="currentColor" fillOpacity="0.48" />
          <path d="M9.5 10.2h5M12 7.8v6.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    case 'trait.ward':
    case 'traits/ward':
    case 'trait.clay':
      return (
        <>
          <polygon points="12,2.4 20.5,7.3 20.5,16.7 12,21.6 3.5,16.7 3.5,7.3" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <polygon points="12,6.2 16.5,12 12,17.8 7.5,12" fill="currentColor" fillOpacity="0.6" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        </>
      );
    case 'trait.fast':
    case 'traits/fast':
      return (
        <>
          <path d="M13.6 2.5 5.2 13.2h6l-1.4 8.3 9-11.1h-6l.8-7.9Z" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M3 9h4M2.5 13h2.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      );
    case 'trait.flying':
    case 'traits/flying':
    case 'antiair':
      return (
        <>
          <path d="M2.5 10.5C5.2 6.4 8.7 5.5 12 9.2c3.3-3.7 6.8-2.8 9.5 1.3-2.6 1.8-5.1 2.4-7.6 1.8l-1.9 6.2-1.9-6.2c-2.5.6-5 0-7.6-1.8Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <circle cx="12" cy="11.5" r="2.1" fill="currentColor" />
        </>
      );
    case 'trait.split':
    case 'traits/split':
      return (
        <>
          <polygon points="8,4 13,8.5 8,13 3,8.5" fill="currentColor" fillOpacity="0.34" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <polygon points="16,11 21,15.5 16,20 11,15.5" fill="currentColor" fillOpacity="0.65" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M12.5 11.5 14 13" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </>
      );
    case 'trait.swarm':
      return (
        <>
          <circle cx="8" cy="9" r="3.4" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="16.2" cy="8.5" r="2.9" fill="currentColor" fillOpacity="0.5" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="12" cy="16" r="3.6" fill="currentColor" fillOpacity="0.4" stroke="currentColor" strokeWidth="1.7" />
        </>
      );
    case 'traits/regen':
      return (
        <>
          <rect x="4" y="4" width="16" height="16" rx="4.5" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.8" />
          <path d="M10.4 7.5h3.2v2.9h2.9v3.2h-2.9v2.9h-3.2v-2.9H7.5v-3.2h2.9V7.5Z" fill="currentColor" />
        </>
      );
    case 'trait.burrow':
    case 'traits/siege':
      return (
        <>
          <path d="M4.5 15.5 11.5 4.5l8 5-4.5 7.2H4.5Z" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <rect x="3" y="17.5" width="18" height="3" rx="1.5" fill="currentColor" />
        </>
      );
    case 'stat.power':
      return (
        <>
          <path d="M18.5 3.8 14 4.5 6.8 11.7l5.5 5.5 7.2-7.2.7-4.5-1.7-1.7Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M5.5 13 11 18.5M4 20l3.2-3.2" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </>
      );
    case 'stat.speed':
      return (
        <>
          <circle cx="12" cy="13" r="7.5" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.8" />
          <path d="M12 13V8.6M12 13l3.3 2.2M9.5 3h5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </>
      );
    case 'stat.range':
      return (
        <>
          <circle cx="12" cy="12" r="7.8" fill="currentColor" fillOpacity="0.15" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="12" cy="12" r="3.4" fill="currentColor" fillOpacity="0.45" stroke="currentColor" strokeWidth="1.5" />
          <path d="M12 2.2v3M12 18.8v3M2.2 12h3M18.8 12h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    case 'note':
    case 'review':
      return (
        <>
          <rect x="4.5" y="3.5" width="15" height="17" rx="2.8" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.8" />
          <path d="M8.5 8.5h7M8.5 12.2h7M8.5 15.8h4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );

    // ── C계층: 챔퍼드 솔리드 각인 유틸 글리프 ──
    case 'sound-on':
      return (
        <>
          <path d="M4.5 9.4h3.8L13.5 5v14l-5.2-4.4H4.5a1.5 1.5 0 0 1-1.5-1.5v-2.2a1.5 1.5 0 0 1 1.5-1.5Z" fill="currentColor" />
          <path d="M16.5 8.7a4.6 4.6 0 0 1 0 6.6M19 6.3a8 8 0 0 1 0 11.4" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </>
      );
    case 'sound-off':
      return (
        <>
          <path d="M4.5 9.4h3.8L13.5 5v14l-5.2-4.4H4.5a1.5 1.5 0 0 1-1.5-1.5v-2.2a1.5 1.5 0 0 1 1.5-1.5Z" fill="currentColor" fillOpacity="0.55" />
          <path d="m16.5 9.2 4.5 5.6m0-5.6-4.5 5.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </>
      );
    case 'fullscreen':
      return (
        <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      );
    case 'exit-fullscreen':
      return (
        <path d="M9 4v5H4M15 4v5h5M15 20v-5h5M9 20v-5H4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      );
    case 'pause':
      return (
        <>
          <rect x="6" y="4.5" width="4.4" height="15" rx="1.6" fill="currentColor" />
          <rect x="13.6" y="4.5" width="4.4" height="15" rx="1.6" fill="currentColor" />
        </>
      );
    case 'play':
      return (
        <path d="M7.2 4.8a1.2 1.2 0 0 1 1.8-.95l10.8 6.95a1.2 1.2 0 0 1 0 2.02L9 19.77a1.2 1.2 0 0 1-1.8-1V4.8Z" fill="currentColor" />
      );
    case 'moon':
      return (
        <path d="M20.2 13.8A8.2 8.2 0 0 1 10.2 3.8a8.5 8.5 0 1 0 10 10Z" fill="currentColor" fillOpacity="0.88" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      );
    case 'sun':
      return (
        <>
          <circle cx="12" cy="12" r="4.5" fill="currentColor" />
          <path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </>
      );
    case 'upgrade':
      return (
        <path d="M12 3.5 19 11h-4.2v9H9.2v-9H5l7-7.5Z" fill="currentColor" />
      );
    case 'sell':
      return (
        <>
          <circle cx="12" cy="12" r="8.5" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="2" />
          <path d="M12 7v10M9.3 10.2h4.2a1.7 1.7 0 0 1 0 3.4H10a1.7 1.7 0 0 0 0 3.4h4.7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </>
      );
    case 'undo':
      return (
        <path d="M8.5 5 3.5 10l5 5v-3.2h5.2a4.3 4.3 0 0 1 0 8.6H11" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
      );
    case 'check':
      return (
        <path d="m4.8 12.6 4.7 4.7 9.7-10.1" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      );
    case 'cross':
      return (
        <path d="m6 6 12 12m0-12L6 18" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      );
    case 'exit':
      return (
        <>
          <path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M15 7.5 20 12l-5 4.5M9 12h10" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );

    // ── D계층: 10챕터 시간대 듀오톤 글리프 ──
    case 'chapter.morning_sun':
      return (
        <>
          <path d="M6.5 16a5.5 5.5 0 0 1 11 0H6.5Z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M3 16.5h18M5.5 20h13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M12 4.5v2.4M6.7 6.8l1.6 1.6M17.3 6.8l-1.6 1.6M4 12h2M18 12h2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    case 'chapter.high_noon':
      return (
        <>
          <circle cx="12" cy="12" r="4.6" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.8" />
          <path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M18.5 5.5l-1.6 1.6M7.1 16.9l-1.6 1.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    case 'chapter.golden_dusk':
      return (
        <>
          <path d="M7.2 14.5a4.8 4.8 0 0 1 9.6 0H7.2Z" fill="currentColor" fillOpacity="0.4" stroke="currentColor" strokeWidth="1.8" />
          <path d="M2.5 15.2c3-1.6 6-1.6 9.5 0s6.5 1.6 9.5 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M5 19.2h14M12 5.2v2M7.3 7.5l1.3 1.3M16.7 7.5l-1.3 1.3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </>
      );
    case 'chapter.blue_moon':
      return (
        <>
          <path d="M17.8 14.2a6.6 6.6 0 0 1-8-8 6.8 6.8 0 1 0 8 8Z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M17 4.2v3M15.5 5.7h3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </>
      );
    case 'chapter.mist_dawn':
      return (
        <>
          <path d="M7.5 12.5a4.5 4.5 0 0 1 9 0" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M3.5 15h17M5.5 18.8h13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    case 'chapter.jade_storm':
      return (
        <>
          <path d="M6.5 13.5h10.8a3.2 3.2 0 0 0 .4-6.4 4.6 4.6 0 0 0-8.9-1A3.6 3.6 0 0 0 6.5 13.5Z" fill="currentColor" fillOpacity="0.26" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="m12.8 13.5-2.3 3.6h2.7l-1.5 3.7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case 'chapter.amber_twilight':
      return (
        <>
          <path d="M16.6 15.2a6.2 6.2 0 0 1-7.4-7.4 6.4 6.4 0 1 0 7.4 7.4Z" fill="currentColor" fillOpacity="0.34" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M4 19.5h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    case 'chapter.amethyst_star':
      return (
        <>
          <path d="m12 3.5 1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2-5.2-1.8 5.2-1.8L12 3.5Z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <circle cx="18.2" cy="17.8" r="1.3" fill="currentColor" />
        </>
      );
    case 'chapter.aurora_ridge':
      return (
        <>
          <path d="M3.5 10.5c2.8-3 5.4-3 8.2 0s5.4 3 8.8 0" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M3 19.2 9 13.5l4.2 3.6 3.5-2.8 4.3 4.9H3Z" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        </>
      );
    case 'chapter.solar_crown':
      return (
        <>
          <path d="m4.2 17.5 1.6-8.8 4.2 3.8 2-6 2 6 4.2-3.8 1.6 8.8H4.2Z" fill="currentColor" fillOpacity="0.36" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M4.2 20h15.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    default:
      return null;
  }
}
