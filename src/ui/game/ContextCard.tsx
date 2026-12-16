import { memo, useState } from 'react';
import type { Balance, TowerId } from '../../contracts/balance';
import { speciesPortraitUrl } from '../../game/r6/mapPhase';
import type { LineIconName } from '../icons/LineIcon';
import { Badge } from '../kit';
import { BattleIcon, type BattleIconName } from './BattleIcon';
import css from './ContextCard.module.css';
import { useGameTooltipHandlers, type TooltipData } from './GameTooltip';
import type { r6Forecast } from './r6Forecast';
import { FORECAST_WARNING } from '../copy';
import { ENEMY_NAME, foeIconUrl, ROLE_TRAIT, TRAIT_ICON, type ForecastWarning, type PreviewFoe, type WavePreview } from './wavePreview';

export type ForecastVariant = 'pillar' | 'strip' | 'micro';

interface ForecastProps {
  balance: Balance;
  preview: WavePreview;
  urlOf(artId: string): string | undefined;
  icons: Record<string, string>;
  warning: ForecastWarning | null;
  compact?: boolean;
}

/**
 * 상황 카드 — v1 다음 웨이브 적 예고(레거시 ?balance=v1 보존).
 */
export const WaveForecast = memo(function WaveForecast({ balance, preview, urlOf, icons, warning, compact = false }: ForecastProps) {
  const foes: PreviewFoe[] = [...(preview.bossFoe ? [preview.bossFoe] : []), ...preview.kinds];
  const traits = preview.traits.map(t => TRAIT_ICON[t]);
  const said = foes.map(f => `${ENEMY_NAME[f.kind]} ${f.count}`).join(', ') + (traits.length ? `, 특성 ${traits.map(t => t.label).join(', ')}` : '');
  return (
    <section className={css.forecast} data-compact={compact || undefined} aria-label={`다음 적 ${preview.total}마리: ${said}`}>
      <h2 className={css.title} aria-hidden="true">
        다음 적 <span className={css.total}>{preview.total}</span>
        {traits.length > 0 && (
          <span className={css.traits}>
            {traits.map(t => <span key={t.icon} className={css.trait} title={t.label}><BattleIcon name={t.icon} size={compact ? 20 : 24} /></span>)}
          </span>
        )}
      </h2>
      <ul className={css.foes} aria-hidden="true">
        {foes.map(f => {
          const src = foeIconUrl(balance, f, urlOf, icons[`enemy.${f.kind}.0`]);
          const trait = ROLE_TRAIT[f.kind];
          return (
            <li key={f.kind} className={css.foe} data-boss={f.kind === 'boss' || undefined} title={trait ? `${ENEMY_NAME[f.kind]} · ${trait.label}` : ENEMY_NAME[f.kind]}>
              <span className={css.portrait}>{src && <img src={src} alt="" draggable={false} />}</span>
              <span className={css.count}>×{f.count}</span>
              {trait && <BattleIcon name={trait.icon} size={compact ? 20 : 24} />}
            </li>
          );
        })}
      </ul>
      {warning && (
        <p className={css.warn} role="status">
          <BattleIcon name={warning === 'air' ? 'trait.flying' : TRAIT_ICON[warning].icon} size={20} />
          {FORECAST_WARNING[warning]}
        </p>
      )}
    </section>
  );
});

/** 상황 카드 — v1 전투 중: 남은 적 수 하나. */
export const Remaining = memo(function Remaining({ count }: { count: number }) {
  return (
    <div className={css.remain} role="img" aria-label={`남은 적 ${count}마리`}>
      <span className={css.remainLabel} aria-hidden="true">남은 적</span>
      <strong className={css.remainNum} aria-hidden="true">{count}</strong>
    </div>
  );
});

const TRAIT_NAMES: Partial<Record<LineIconName, string>> = {
  'traits/armor': '장갑',
  'traits/ward': '마법 저항',
  'traits/fast': '신속',
  'traits/flying': '비행',
  'traits/split': '분열',
  'traits/regen': '재생',
  'traits/siege': '공성',
};

const TRAIT_DESC: Partial<Record<LineIconName, string>> = {
  'traits/armor': '물리 피해를 줄여 막아요',
  'traits/ward': '에너지 피해를 줄여 막아요',
  'traits/fast': '이동 속도가 매우 빨라요',
  'traits/flying': '하늘을 날아 이동해요 (대공 필요)',
  'traits/split': '쓰러지면 작은 적으로 나뉘어요',
  'traits/regen': '이동 중 체력을 서서히 회복해요',
  'traits/siege': '성문에 큰 피해를 입혀요',
};

const toBattleTraitIcon = (t: LineIconName): BattleIconName => {
  switch (t) {
    case 'traits/armor':
    case 'traits/ward':
    case 'traits/fast':
    case 'traits/flying':
    case 'traits/split':
    case 'traits/regen':
    case 'traits/siege':
      return t;
    default:
      return 'trait.armor';
  }
};

function R6PillarSpeciesRow({
  species,
  compact,
  onPathPreview,
}: {
  species: ReturnType<typeof r6Forecast>['species'][number];
  compact: boolean;
  onPathPreview?: ((active: boolean) => void) | undefined;
}) {
  const { id, count, name, traits, boss } = species;
  const shownTraits = traits.slice(0, compact ? 2 : 3);
  const extraTraits = Math.max(0, traits.length - shownTraits.length);
  const tip: TooltipData = {
    id: `forecast-species-${id}`,
    title: name,
    badge: boss ? `보스 ×${count}` : `×${count}마리`,
    thumbSrc: speciesPortraitUrl(id),
    accent: boss ? 'danger' : 'brass',
    body: traits.length > 0
      ? traits.map(t => `${TRAIT_NAMES[t] ?? t}: ${TRAIT_DESC[t] ?? ''}`).join('\n')
      : '특별한 저항 없이 전진하는 기본 무리예요.',
    footer: onPathPreview ? '전장에 적이 지나갈 이동 경로가 표시돼요.' : undefined,
  };
  const { props: tipProps } = useGameTooltipHandlers(tip, { allowTap: true });

  return (
    <li
      className={css.v9SpeciesRow}
      data-boss={boss || undefined}
      onPointerEnter={e => {
        tipProps.onPointerEnter?.(e);
        onPathPreview?.(true);
      }}
      onPointerLeave={() => {
        tipProps.onPointerLeave?.();
        onPathPreview?.(false);
      }}
      onClick={tipProps.onClick}
      onFocus={e => {
        tipProps.onFocus?.(e);
        onPathPreview?.(true);
      }}
      onBlur={() => {
        tipProps.onBlur?.();
        onPathPreview?.(false);
      }}
    >
      <span className={css.v9SpeciesArtWrap}>
        <img src={speciesPortraitUrl(id)} alt="" className={css.speciesArt} draggable={false} />
      </span>
      <div className={css.v9SpeciesInfo}>
        <span className={css.v9SpeciesName}>
          {name}
          <span className="sr-only"> {count}마리</span>
          {boss && <span className={css.v9BossTag}><span className="sr-only">, </span>보스</span>}
        </span>
        {shownTraits.length > 0 && (
          <span className={css.v9TraitRow}>
            {shownTraits.map(t => (
              <span key={t} className={css.v9TraitChip}>
                <BattleIcon name={toBattleTraitIcon(t)} size={12} />
                <span>{TRAIT_NAMES[t]}</span>
              </span>
            ))}
            {extraTraits > 0 && <span className={css.v9TraitExtra}>+{extraTraits}</span>}
          </span>
        )}
      </div>
      <span className={`${css.v9SpeciesCount} num`} aria-hidden="true">×{count}</span>
    </li>
  );
}

function R6StripSpeciesChip({ species }: { species: ReturnType<typeof r6Forecast>['species'][number] }) {
  const { id, name, count, traits, boss } = species;
  const tip: TooltipData = {
    id: `forecast-strip-${id}`,
    title: name,
    badge: `×${count}마리`,
    thumbSrc: speciesPortraitUrl(id),
    accent: boss ? 'danger' : 'brass',
    body: traits.length > 0
      ? traits.map(t => `${TRAIT_NAMES[t] ?? t}: ${TRAIT_DESC[t] ?? ''}`).join(' · ')
      : '기본 무리예요.',
  };
  const { props: tipProps } = useGameTooltipHandlers(tip, { allowTap: true });

  return (
    <li className={css.v9StripChip} data-boss={boss || undefined} {...tipProps}>
      <span className={css.v9StripArt}>
        <img src={speciesPortraitUrl(id)} alt="" draggable={false} />
      </span>
      <span className={css.v9StripName}>{name}</span>
      <span className={`${css.v9StripCount} num`}>×{count}</span>
    </li>
  );
}

/**
 * V9.3 R6 컴팩트 웨이브 예고 브리핑 모듈:
 * - pillar(데스크톱 독립 패널, 호버/탭 시 종족 특성 프리뷰 + 경로 연동)
 * - strip(모바일/태블릿 세로 전술 바)
 * - micro(크롬북·모바일 가로 독 칩)
 */
export const R6WaveForecast = memo(function R6WaveForecast({
  preview,
  airGap,
  wave,
  compact = false,
  variant = 'pillar',
  onPathPreview,
}: {
  preview: ReturnType<typeof r6Forecast>;
  airGap: boolean;
  wave?: number;
  owned?: readonly string[];
  icons?: Record<string, string>;
  compact?: boolean;
  variant?: ForecastVariant | undefined;
  onArm?(type: TowerId): void;
  onPathPreview?(active: boolean): void;
}) {
  const [pinnedPreview, setPinnedPreview] = useState(false);

  const microTip: TooltipData = {
    id: 'forecast-micro',
    title: wave ? `${wave}웨이브 예고` : '다음 웨이브 예고',
    badge: `총 ${preview.total}마리`,
    icon: preview.boss ? 'boss' : 'wave',
    accent: preview.boss ? 'danger' : 'jade',
    body: preview.species.map(s => `${s.name} ×${s.count}`).join(' · '),
    footer: '누르면 전장에 이동 경로가 켜지고 꺼져요.',
  };
  const { props: microTipProps } = useGameTooltipHandlers(microTip, { allowTap: false });

  const togglePath = () => {
    if (!onPathPreview) return;
    const next = !pinnedPreview;
    setPinnedPreview(next);
    onPathPreview(next);
  };

  if (variant === 'micro') {
    return (
      <section
        className={css.v9Micro}
        data-boss={preview.boss || undefined}
        data-preview-on={pinnedPreview || undefined}
        aria-label="웨이브 미리보기"
        onPointerEnter={onPathPreview ? () => onPathPreview(true) : undefined}
        onPointerLeave={onPathPreview ? () => onPathPreview(pinnedPreview) : undefined}
      >
        <h2 className="sr-only">{wave ? `${wave}웨이브 예고` : '웨이브 예고'}</h2>
        <span className="sr-only">총 {preview.total}마리</span>
        <button
          type="button"
          className={css.v9MicroBtn}
          aria-pressed={pinnedPreview}
          onClick={togglePath}
          {...microTipProps}
        >
          <span className={css.v9MicroTop}>
            <BattleIcon name={preview.boss ? 'boss' : 'wave'} size={14} />
            <strong className="num">{wave ? `${wave}W` : '다음'}</strong>
            <span className={`${css.v9MicroTotal} num`}>· {preview.total}</span>
          </span>
          <ul className={css.v9MicroList}>
            {preview.species.slice(0, 2).map(({ id, name, count, boss }) => (
              <li key={id} className={css.v9MicroChip} data-boss={boss || undefined}>
                <img src={speciesPortraitUrl(id)} alt="" className={css.v9MicroImg} draggable={false} />
                <span className="sr-only">{name}</span>
                <span className="num">×{count}</span>
              </li>
            ))}
          </ul>
        </button>
      </section>
    );
  }

  if (variant === 'strip') {
    return (
      <section
        className={css.v9Strip}
        data-compact={compact || undefined}
        data-boss={preview.boss || undefined}
        data-preview-on={pinnedPreview || undefined}
        aria-label="웨이브 미리보기"
        onPointerEnter={onPathPreview ? () => onPathPreview(true) : undefined}
        onPointerLeave={onPathPreview ? () => onPathPreview(pinnedPreview) : undefined}
      >
        <div className={css.v9StripLead}>
          <BattleIcon name={preview.boss ? 'boss' : 'wave'} size={compact ? 15 : 17} />
          {/* 좁은 띠(440px 미만)에서는 '10W 예고'로 줄여 적 칸 자리를 넓힌다(잠긴 타워 칸의 '3W'와 같은 표기). */}
          <h2 className={css.v9StripTitle}>
            {wave ? (
              <>
                <span className="sr-only">{wave}웨이브 예고</span>
                <span aria-hidden="true">{wave}<span className={css.v9StripLong}>웨이브</span><span className={css.v9StripShort}>W</span> 예고</span>
              </>
            ) : '웨이브 예고'}
          </h2>
          {preview.boss && <span className={css.v9BossTag}>보스</span>}
          <span className={`${css.v9StripTotal} num`}>총 {preview.total}마리</span>
        </div>
        <ul className={css.v9StripSpecies}>
          {preview.species.map(sp => (
            <R6StripSpeciesChip key={sp.id} species={sp} />
          ))}
        </ul>
        {airGap && (
          <span className={css.v9StripWarn} role="status" title="날아오는 적이 있어요">
            <BattleIcon name="traits/flying" size={14} />
            <span className="sr-only">날아오는 적이 있어요. 공중 공격 타워를 준비해요.</span>
          </span>
        )}
      </section>
    );
  }

  // 기본 pillar 변형 (①-A / ② 데스크톱 전술 브리핑 모듈)
  return (
    <section
      className={css.v9Inlay}
      data-compact={compact || undefined}
      data-boss={preview.boss || undefined}
      aria-label="웨이브 미리보기"
      onPointerEnter={onPathPreview ? () => onPathPreview(true) : undefined}
      onPointerLeave={onPathPreview ? () => onPathPreview(false) : undefined}
      onFocus={onPathPreview ? () => onPathPreview(true) : undefined}
      onBlur={onPathPreview ? () => onPathPreview(false) : undefined}
    >
      <div className={css.v9InlayHead}>
        <h2 className={css.v9InlayTitle}>
          <BattleIcon name={preview.boss ? 'boss' : 'wave'} size={17} />
          <span>{wave ? `${wave}웨이브 예고` : '웨이브 예고'}</span>
        </h2>
        <div className={css.headBadges}>
          {preview.boss && <span className={css.v9BossTag}>보스</span>}
          <Badge tone="teal">총 {preview.total}마리</Badge>
        </div>
      </div>
      <ul className={css.v9SpeciesList}>
        {preview.species.map(sp => (
          <R6PillarSpeciesRow
            key={sp.id}
            species={sp}
            compact={compact}
            onPathPreview={onPathPreview}
          />
        ))}
      </ul>
      {airGap && (
        <p className={css.v9Warn} role="status">
          <BattleIcon name="traits/flying" size={15} />
          <span>공중 적 출현 · 대공 타워를 준비해요</span>
        </p>
      )}
    </section>
  );
});
