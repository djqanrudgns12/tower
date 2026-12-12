import type { R6TowerId } from '../../contracts/balanceV2';
import { BattleIcon } from './BattleIcon';
import { battleTowerName, battleTowerRole } from './r6Display';
import { BattleTowerPortrait } from './BattleTowerPortrait';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Balance, TowerId } from '../../contracts/balance';
import { buildCost } from '../../domain/towers';
import { fmtNumber } from '../copy';

import { counterText } from './counters';
import { ArtIcon } from '../kit';
import { LineIcon } from '../icons/LineIcon';
import css from './Armory.module.css';

interface Props {
  balance: Balance;
  towers: readonly TowerId[];
  gold: number;
  /** 먼저 골라 둔 타워(빈 자리를 누르면 바로 설치). */
  armed: TowerId | null;
  icons: Record<string, string>;
  /** rail: 우측 카드 목록, strip: 휴대폰 전장 아래 한 줄. */
  variant: 'rail' | 'strip';
  /** 낮은 화면(압축 레일): 그림·여백을 줄여 스크롤을 막는다. */
  compact?: boolean;
  /** 막 살 수 있게 된 타워(호박색 링이 한 번 켜진다). */
  fresh?: ReadonlySet<TowerId>;
  /** 다음 새 타워를 받는 때(잠긴 칸 하나의 안내, 화면 읽기·호버). */
  locked?: string | null;
  /** 다음 새 타워를 받는 웨이브 번호. */
  lockedWave?: number | null;
  lockedType?: R6TowerId | null;
  /** 숫자 단축키(1~6)가 현재 바로 동작하는 상태인지(준비 단계 또는 전장 포커스). */
  hotkeyActive?: boolean;
  onArm(type: TowerId, viaKeyboard?: boolean): void;
  onPress(type: TowerId, e: ReactPointerEvent<HTMLElement>): void;
  /** 끌기 뒤 따라오는 click을 거른다. true면 누르기로 친다. */
  takeClick(): boolean;
}

/**
 * 타워 설치 공방 독: 가진 타워와 잠긴 칸 하나만 보인다.
 * 누르면 연속 설치 선택, 끌면 전장에 바로 배치한다.
 */
export function Armory({ balance, towers, gold, armed, icons, variant, compact = false, fresh, locked = null, lockedWave = null, lockedType = null, hotkeyActive = false, onArm, onPress, takeClick }: Props) {
  const lockId = `armory-lock-${variant}`;
  const Icon = balance.r6 ? BattleIcon : ArtIcon;
  const maxTowers = balance.r6 ? Object.keys(balance.r6.rules.towers).length : balance.draft.maxOwned;
  const dense = Boolean(balance.r6 && variant === 'rail' && compact && towers.length >= 5);
  return (
    <section className={css.dock} aria-labelledby={`armory-title-${variant}`}>
      <div className={css.dockHead}>
        <h2 className={css.title} id={`armory-title-${variant}`}>타워 설치</h2>
        {balance.r6 && variant === 'rail' && (
          <span className={css.ownedCount} aria-hidden="true">{towers.length} / {maxTowers}</span>
        )}
      </div>
      <div
        className={variant === 'rail' ? css.rail : css.strip}
        data-compact={compact || undefined}
        data-dense={dense || undefined}
        data-r6={!!balance.r6 || undefined}
        onKeyDown={e => {
          const direction = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
          if (!direction) return;
          const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
          const at = items.indexOf(e.target as HTMLButtonElement);
          if (at < 0) return;
          e.preventDefault();
          items[(at + direction + items.length) % items.length]?.focus();
        }}
        role="listbox"
        aria-label="타워 칸"
        aria-orientation={variant === 'rail' ? 'vertical' : 'horizontal'}
        aria-describedby={locked ? lockId : undefined}
      >
        {towers.map((type, index) => {
          const price = buildCost(balance, type);
          const short = gold < price;
          const label = battleTowerName(balance, type);
          const role = balance.r6 ? ` ${battleTowerRole(balance, type)}` : '';
          const counters = counterText(balance, type, 'base');
          return (
            <button
              key={type}
              type="button"
              role="option"
              aria-selected={armed === type}
              aria-label={`${label}${role} ${price} 골드${short ? `, ${price - gold} 부족` : ''}`}
              title={counters ? `${label} · ${counters}` : label}
              className={`ceramic-surface ${css.socket}`}
              data-short={short || undefined}
              data-fresh={fresh?.has(type) || undefined}
              data-role={balance.r6 ? type : undefined}
              onPointerDown={e => onPress(type, e)}
              onClick={e => { if (takeClick()) onArm(type, e.detail === 0); }}
            >
              <span className={css.art} data-tower={balance.r6 ? type : undefined}>
                <span className={css.artModel}>
                  <BattleTowerPortrait type={type} icons={icons} size="fill" />
                </span>
              </span>
              {balance.r6 && variant === 'rail' && (
                <span className={css.picked} aria-hidden="true"><LineIcon name="hud/check" size={12} /></span>
              )}
              {balance.r6 && (
                <span className={css.identity} aria-hidden="true">
                  <span className={css.nameLine}>
                    {variant === 'rail' && !dense && (
                      <kbd className={css.hotkey} data-key={String(index + 1)} data-active={hotkeyActive || undefined} aria-hidden="true" />
                    )}
                    <strong>{label}</strong>
                  </span>{' '}
                  <span>{battleTowerRole(balance, type)}</span>
                </span>
              )}{' '}
              <span className={css.price} aria-hidden="true">
                <Icon name="coin" size={variant === 'strip' ? 12 : 13} />
                {fmtNumber(price)}
              </span>
            </button>
          );
        })}
        {locked && (
          balance.r6 ? (
            <span className={css.locked} title={locked} aria-hidden="true">
              <span className={css.lockWell}>
                <Icon name="lock" size={variant === 'strip' ? 16 : 20} className={css.lockArt} />
              </span>
              {lockedType && (
                <span className={css.identity}>
                  <strong>{battleTowerName(balance, lockedType)}</strong>
                </span>
              )}
              {lockedWave !== null && (
                <span className={css.lockWave}>
                  {variant === 'rail' ? `${lockedWave}웨이브에 열림` : <><Icon name="wave" size={12} />{lockedWave}</>}
                </span>
              )}
            </span>
          ) : (
            <span className={`ceramic-surface ${css.locked}`} title={locked} aria-hidden="true">
              <Icon name="lock" size={variant === 'strip' ? 18 : 24} className={css.lockArt} />
              {lockedWave !== null && (
                <span className={css.lockWave}>
                  <Icon name="wave" size={variant === 'strip' ? 12 : 14} />
                  {lockedWave}
                </span>
              )}
            </span>
          )
        )}
      </div>
      {locked && <span id={lockId} className="sr-only">잠긴 칸: {locked}</span>}
    </section>
  );
}
