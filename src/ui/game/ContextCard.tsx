import { Badge } from '../kit';
import { LineIcon, type LineIconName } from '../icons/LineIcon';
import { speciesPortraitUrl } from '../../game/r6/mapPhase';
import type { R6TowerId } from '../../contracts/balanceV2';
import type { r6Forecast } from './r6Forecast';
import { BattleIcon } from './BattleIcon';
import { BattleTowerPortrait } from './BattleTowerPortrait';
import type { Balance, TowerId } from '../../contracts/balance';
import { FORECAST_WARNING } from '../copy';
import css from './ContextCard.module.css';
import { ENEMY_NAME, foeIconUrl, ROLE_TRAIT, TRAIT_ICON, type ForecastWarning, type PreviewFoe, type WavePreview } from './wavePreview';

interface ForecastProps {
  balance: Balance;
  preview: WavePreview;
  urlOf(artId: string): string | undefined;
  icons: Record<string, string>;
  warning: ForecastWarning | null;
  compact?: boolean;
}

/**
 * 상황 카드 — v1 다음 웨이브 적 예고.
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

/** 상황 카드 — 전투 중: 남은 적 수 하나. */
export function Remaining({ count }: { count: number }) {
  return (
    <div className={css.remain} role="img" aria-label={`남은 적 ${count}마리`}>
      <span className={css.remainLabel} aria-hidden="true">남은 적</span>
      <strong className={css.remainNum} aria-hidden="true">{count}</strong>
    </div>
  );
}

const TRAIT_NAMES: Partial<Record<LineIconName, string>> = {
  'traits/armor': '장갑', 'traits/ward': '마법 저항', 'traits/fast': '신속',
  'traits/flying': '비행', 'traits/split': '분열', 'traits/regen': '재생', 'traits/siege': '공성',
};

const COUNTER_TOWER_SHORT: Record<R6TowerId, string> = {
  rail: '레일', mortar: '곡사', cryo: '냉각', prism: '프리즘', hangar: '격납고', bastion: '방벽',
};

export function R6WaveForecast({ preview, airGap, wave, owned, icons = {}, compact = false, onArm, onPathPreview }: {
  preview: ReturnType<typeof r6Forecast>;
  airGap: boolean;
  wave?: number;
  owned?: readonly string[];
  icons?: Record<string, string>;
  compact?: boolean;
  onArm?(type: TowerId): void;
  onPathPreview?(active: boolean): void;
}) {
  const orderedCounters = [...preview.counterTowers].sort((a, b) => Number(owned?.includes(b) ?? false) - Number(owned?.includes(a) ?? false));
  return (
    <section
      className={css.forecast}
      data-compact={compact || undefined}
      data-boss={preview.boss || undefined}
      aria-label="웨이브 미리보기"
      onPointerEnter={onPathPreview ? () => onPathPreview(true) : undefined}
      onPointerLeave={onPathPreview ? () => onPathPreview(false) : undefined}
      onFocus={onPathPreview ? () => onPathPreview(true) : undefined}
      onBlur={onPathPreview ? () => onPathPreview(false) : undefined}
    >
      <h2 className={css.title}>
        <span className={css.titleText}>
          <LineIcon name="hud/wave" size={16} />
          <span>{wave ? `${wave}웨이브 예고` : '웨이브 예고'}</span>
        </span>
        <span className={css.headBadges}>
          {preview.boss && <span className={css.bossBadge}>보스</span>}
          <Badge tone="teal">총 {preview.total}마리</Badge>
        </span>
      </h2>
      <ul className={css.species}>
        {preview.species.map(({ id, count, name, traits, boss }) => {
          const shownTraits = traits.slice(0, 3);
          const extraTraits = Math.max(0, traits.length - shownTraits.length);
          return (
            <li key={id} className={css.speciesItem} data-boss={boss || undefined}>
              <span className={css.speciesArtWrap}>
                <img src={speciesPortraitUrl(id)} alt="" className={css.speciesArt} draggable={false} />
              </span>
              <div className={css.speciesInfo}>
                <span className={css.speciesText}>
                  {name}
                  <span className="sr-only"> {count}마리</span>
                  {boss && <span className={css.speciesBoss}><span className="sr-only">, </span>보스</span>}
                </span>
                {!compact && shownTraits.length > 0 && (
                  <span className={css.speciesTraits}>
                    {shownTraits.map(t => (
                      <span key={t} className={css.speciesTrait}>
                        <LineIcon name={t} size={13} />{TRAIT_NAMES[t]}
                      </span>
                    ))}
                    {extraTraits > 0 && <span className={css.speciesExtra}>+{extraTraits}</span>}
                  </span>
                )}
              </div>
              <span className={css.speciesCount} aria-hidden="true">×{count}</span>
            </li>
          );
        })}
      </ul>
      {orderedCounters.length > 0 && (
        <div className={css.counterRow}>
          <span className={css.counterLabel}>추천 대응</span>
          <div className={css.counterBtns}>
            {orderedCounters.map(tid => {
              const label = COUNTER_TOWER_SHORT[tid];
              const canPick = Boolean(onArm && owned?.includes(tid));
              return canPick ? (
                <button key={tid} type="button" className={css.counterBtn} onClick={() => onArm?.(tid as TowerId)} aria-label={`${label} 타워 고르기`}>
                  <span className={css.counterArt} aria-hidden="true">
                    <BattleTowerPortrait type={tid} icons={icons} size={20} />
                  </span>
                  <span>{label}</span>
                </button>
              ) : (
                <span key={tid} className={css.counterLocked}>
                  <LineIcon name="hud/lock" size={13} />
                  <span>{label}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
      {airGap && <p className={css.warn} role="status"><LineIcon name="traits/flying" size={16} />날아오는 적이 있어요. 공중 공격 타워를 준비해요.</p>}
      {!compact && onPathPreview && (
        <p className={css.previewHint}>
          <LineIcon name="hud/wave" size={14} />
          <span>마우스를 올리면 이동 경로 미리보기</span>
        </p>
      )}
    </section>
  );
}
