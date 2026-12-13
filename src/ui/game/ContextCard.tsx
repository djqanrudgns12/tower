import { useState } from 'react';
import type { Balance, TowerId } from '../../contracts/balance';
import { speciesPortraitUrl } from '../../game/r6/mapPhase';
import type { LineIconName } from '../icons/LineIcon';
import { Badge } from '../kit';
import { BattleIcon, type BattleIconName } from './BattleIcon';
import css from './ContextCard.module.css';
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
export function WaveForecast({ balance, preview, urlOf, icons, warning, compact = false }: ForecastProps) {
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
}

/** 상황 카드 — v1 전투 중: 남은 적 수 하나. */
export function Remaining({ count }: { count: number }) {
  return (
    <div className={css.remain} role="img" aria-label={`남은 적 ${count}마리`}>
      <span className={css.remainLabel} aria-hidden="true">남은 적</span>
      <strong className={css.remainNum} aria-hidden="true">{count}</strong>
    </div>
  );
}

const TRAIT_NAMES: Partial<Record<LineIconName, string>> = {
  'traits/armor': '장갑',
  'traits/ward': '마법 저항',
  'traits/fast': '신속',
  'traits/flying': '비행',
  'traits/split': '분열',
  'traits/regen': '재생',
  'traits/siege': '공성',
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

/**
 * V9.2 R6 컴팩트 웨이브 예고 인레이:
 * - 기존 '추천 대응' 트레이 및 '마우스를 올리면 이동 경로 미리보기' 문구 제거.
 * - pillar(데스크톱 필러 인레이) · strip(모바일/태블릿 세로 전술 바) · micro(크롬북·모바일 가로 독 칩).
 */
export function R6WaveForecast({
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
          title={wave ? `${wave}웨이브 예고 · 총 ${preview.total}마리 (누르면 경로 보기)` : '다음 웨이브 경로 보기'}
          onClick={togglePath}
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
          <h2 className={css.v9StripTitle}>{wave ? `${wave}웨이브 예고` : '웨이브 예고'}</h2>
          {preview.boss && <span className={css.v9BossTag}>보스</span>}
          <span className={`${css.v9StripTotal} num`}>총 {preview.total}마리</span>
        </div>
        <ul className={css.v9StripSpecies}>
          {preview.species.map(({ id, name, count, boss }) => (
            <li key={id} className={css.v9StripChip} data-boss={boss || undefined} title={`${name} ${count}마리`}>
              <span className={css.v9StripArt}>
                <img src={speciesPortraitUrl(id)} alt="" draggable={false} />
              </span>
              <span className={css.v9StripName}>{name}</span>
              <span className={`${css.v9StripCount} num`}>×{count}</span>
            </li>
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

  // 기본 pillar 변형 (①-A / ② 데스크톱 필러 인레이)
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
          <BattleIcon name={preview.boss ? 'boss' : 'wave'} size={16} />
          <span>{wave ? `${wave}웨이브 예고` : '웨이브 예고'}</span>
        </h2>
        <div className={css.headBadges}>
          {preview.boss && <span className={css.v9BossTag}>보스</span>}
          <Badge tone="teal">총 {preview.total}마리</Badge>
        </div>
      </div>
      <ul className={css.v9SpeciesList}>
        {preview.species.map(({ id, count, name, traits, boss }) => {
          const shownTraits = traits.slice(0, compact ? 2 : 3);
          const extraTraits = Math.max(0, traits.length - shownTraits.length);
          return (
            <li key={id} className={css.v9SpeciesRow} data-boss={boss || undefined}>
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
        })}
      </ul>
      {airGap && (
        <p className={css.v9Warn} role="status">
          <BattleIcon name="traits/flying" size={15} />
          <span>공중 적 출현 · 대공 타워를 준비해요</span>
        </p>
      )}
    </section>
  );
}
