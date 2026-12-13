import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Balance, TowerId } from '../../contracts/balance';
import { R6_TOWERS, type R6TowerId } from '../../contracts/balanceV2';
import { buildCost } from '../../domain/towers';
import { fmtNumber } from '../copy';
import { ArtIcon } from '../kit';
import { BattleIcon } from './BattleIcon';
import { BattleTowerPortrait } from './BattleTowerPortrait';
import css from './Armory.module.css';
import { counterText } from './counters';
import { battleTowerName, battleTowerRole } from './r6Display';

export type ArmoryR6Layout = 'grid-2x3' | 'grid-3x2' | 'strip-6' | 'dock';

interface Props {
  balance: Balance;
  towers: readonly TowerId[];
  gold: number;
  /** 먼저 골라 둔 타워(빈 자리를 누르면 바로 설치). */
  armed: TowerId | null;
  icons: Record<string, string>;
  /** rail: 우측 카드 목록, strip: 휴대폰 전장 아래 한 줄. */
  variant: 'rail' | 'strip';
  /** V9.2 R6 보석 링 무기고 배치 모드. */
  r6Layout?: ArmoryR6Layout | undefined;
  /** 낮은 화면(압축 레일): 여백을 줄인다. */
  compact?: boolean;
  /** 막 살 수 있게 된 타워(황동/호박색 링). */
  fresh?: ReadonlySet<TowerId>;
  /** 다음 새 타워를 받는 때(잠긴 칸 안내, 화면 읽기). */
  locked?: string | null;
  lockedWave?: number | null;
  lockedType?: R6TowerId | null;
  /** 숫자 단축키(1~6)가 현재 바로 동작하는 상태인지. */
  hotkeyActive?: boolean;
  onArm(type: TowerId, viaKeyboard?: boolean): void;
  onPress(type: TowerId, e: ReactPointerEvent<HTMLElement>): void;
  /** 끌기 뒤 따라오는 click을 거른다. true면 누르기로 친다. */
  takeClick(): boolean;
}

function unlockWaveMap(balance: Balance): Partial<Record<R6TowerId, number>> {
  if (!balance.r6) return {};
  const map: Partial<Record<R6TowerId, number>> = {};
  for (const [waveStr, tid] of Object.entries(balance.r6.rules.unlocks.afterCompletedWave)) {
    map[tid] = Number(waveStr);
  }
  return map;
}

const asTower = (t: R6TowerId): TowerId => t as unknown as TowerId;

/**
 * 타워 설치 공방 독:
 * - r6=false: 기존 v1(r5-battle-hud) 구조 100% 보존.
 * - r6=true (V9.2): 스모크드 월넛 원형 보석 소켓 무기고.
 *   grid-2x3(데스크톱 필러), grid-3x2(모바일 세로), strip-6(태블릿 세로), dock(크롬북·모바일 가로·소형 세로).
 */
export function Armory({
  balance,
  towers,
  gold,
  armed,
  icons,
  variant,
  r6Layout,
  compact = false,
  fresh,
  locked = null,
  lockedWave = null,
  hotkeyActive = false,
  onArm,
  onPress,
  takeClick,
}: Props) {
  const lockId = `armory-lock-${variant}`;
  const isR6 = Boolean(balance.r6);

  if (isR6) {
    const layoutMode: ArmoryR6Layout = r6Layout ?? (variant === 'rail' ? 'grid-2x3' : 'dock');
    const isDock = layoutMode === 'dock';
    const isFullGrid = !isDock;
    const unlockMap = unlockWaveMap(balance);
    const itemsToShow: readonly R6TowerId[] = isFullGrid
      ? R6_TOWERS
      : R6_TOWERS.filter(t => towers.includes(asTower(t)));
    const showHeader = layoutMode === 'grid-2x3' || layoutMode === 'grid-3x2' || layoutMode === 'strip-6';
    const denseLabel = layoutMode === 'grid-3x2' || layoutMode === 'strip-6' || layoutMode === 'dock';

    return (
      <section
        className={css.v9Dock}
        data-layout={layoutMode}
        aria-labelledby={`armory-title-${variant}`}
      >
        <div className={showHeader ? css.v9Head : 'sr-only'}>
          <h2 className={css.v9Title} id={`armory-title-${variant}`}>타워 설치</h2>
          <span className={css.v9Count} aria-hidden="true">{towers.length} / {R6_TOWERS.length}</span>
        </div>

        <div
          className={css.v9Grid}
          data-layout={layoutMode}
          role="listbox"
          aria-label="타워 칸"
          aria-orientation={layoutMode === 'grid-2x3' ? 'vertical' : 'horizontal'}
          aria-describedby={locked ? lockId : undefined}
          onKeyDown={e => {
            const direction = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
            if (!direction) return;
            const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
            const at = items.indexOf(e.target as HTMLButtonElement);
            if (at < 0) return;
            e.preventDefault();
            items[(at + direction + items.length) % items.length]?.focus();
          }}
        >
          {itemsToShow.map(type => {
            const towerId = asTower(type);
            const unlocked = towers.includes(towerId);
            if (!unlocked) {
              const unlockWave = unlockMap[type];
              const name = battleTowerName(balance, type);
              return (
                <span
                  key={type}
                  className={css.lockedCard}
                  data-layout={layoutMode}
                  title={unlockWave ? `${name} · ${unlockWave}웨이브 완료 시 해금` : name}
                  aria-hidden="true"
                >
                  <span className={css.jewelSocket} data-locked="true">
                    <span className={css.silhouetteWrap}>
                      <BattleTowerPortrait type={type} icons={icons} size="fill" />
                    </span>
                    <span className={css.lockOverlay}>
                      <BattleIcon name="lock" size={layoutMode === 'grid-3x2' ? 14 : 16} />
                    </span>
                  </span>
                  <span className={css.lockedName}>{name}</span>
                  {unlockWave !== undefined && (
                    <span className={css.lockedWaveBadge}>{unlockWave}웨이브</span>
                  )}
                </span>
              );
            }

            const ownedIdx = towers.indexOf(towerId);
            const price = buildCost(balance, type);
            const priceText = fmtNumber(price);
            const short = gold < price;
            const label = battleTowerName(balance, type);
            const roleText = battleTowerRole(balance, type);
            const counters = counterText(balance, towerId, 'base');
            const accessibleRole = ` 골드 · ${roleText}${short ? `, ${fmtNumber(price - gold)} 부족` : ''}`;

            return (
              <button
                key={type}
                type="button"
                role="option"
                aria-selected={armed === towerId}
                title={counters ? `${label} · ${counters}` : label}
                className={css.jewelCard}
                data-layout={layoutMode}
                data-short={short || undefined}
                data-fresh={fresh?.has(towerId) || undefined}
                data-role={type}
                onPointerDown={e => onPress(towerId, e)}
                onClick={e => { if (takeClick()) onArm(towerId, e.detail === 0); }}
              >
                <span className={css.jewelSocket} data-tower={type} aria-hidden="true">
                  <span className={css.jewelInner}>
                    <BattleTowerPortrait type={type} icons={icons} size="fill" />
                  </span>
                  {!denseLabel && ownedIdx >= 0 && (
                    <kbd className={css.jewelHotkey} data-key={ownedIdx + 1} data-active={hotkeyActive || undefined} aria-hidden="true" />
                  )}
                  <span className={css.jewelPicked} aria-hidden="true">
                    <BattleIcon name="check" size={10} />
                  </span>
                </span>
                {layoutMode !== 'dock' ? (
                  <span className={css.jewelName}>{label}</span>
                ) : (
                  <span className="sr-only">{`${label} `}</span>
                )}{' '}
                <span className={css.jewelPrice}>
                  <span aria-hidden="true"><BattleIcon name="gold" size={layoutMode === 'dock' ? 11 : 12} /></span>
                  <span>{priceText}</span>
                </span>
                <span className="sr-only">{accessibleRole}</span>
              </button>
            );
          })}

          {isDock && locked && (
            <span className={css.lockedDock} title={locked} aria-hidden="true">
              <span className={css.lockOverlayDock}>
                <BattleIcon name="lock" size={14} />
              </span>
              {lockedWave !== null && (
                <span className={css.lockedDockWave}>{lockedWave}W</span>
              )}
            </span>
          )}
        </div>
        {locked && <span id={lockId} className="sr-only">잠긴 칸: {locked}</span>}
      </section>
    );
  }

  // ── 레거시 v1 (?balance=v1) 보존 분기 (r5-battle-hud.test.ts 100% 호환) ──
  return (
    <section className={css.dock} aria-labelledby={`armory-title-${variant}`}>
      <div className={css.dockHead}>
        <h2 className={css.title} id={`armory-title-${variant}`}>타워 설치</h2>
      </div>
      <div
        className={variant === 'rail' ? css.rail : css.strip}
        data-compact={compact || undefined}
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
        {towers.map(type => {
          const price = buildCost(balance, type);
          const short = gold < price;
          const label = battleTowerName(balance, type);
          const counters = counterText(balance, type, 'base');
          return (
            <button
              key={type}
              type="button"
              role="option"
              aria-selected={armed === type}
              aria-label={`${label} ${price} 골드${short ? `, ${price - gold} 부족` : ''}`}
              title={counters ? `${label} · ${counters}` : label}
              className={`ceramic-surface ${css.socket}`}
              data-short={short || undefined}
              data-fresh={fresh?.has(type) || undefined}
              onPointerDown={e => onPress(type, e)}
              onClick={e => { if (takeClick()) onArm(type, e.detail === 0); }}
            >
              <span className={css.art}>
                <span className={css.artModel}>
                  <BattleTowerPortrait type={type} icons={icons} size="fill" />
                </span>
              </span>{' '}
              <span className={css.price} aria-hidden="true">
                <ArtIcon name="coin" size={variant === 'strip' ? 12 : 13} />
                {fmtNumber(price)}
              </span>
            </button>
          );
        })}
        {locked && (
          <span className={`ceramic-surface ${css.locked}`} title={locked} aria-hidden="true">
            <ArtIcon name="lock" size={variant === 'strip' ? 18 : 24} className={css.lockArt} />
            {lockedWave !== null && (
              <span className={css.lockWave}>
                <ArtIcon name="wave" size={variant === 'strip' ? 12 : 14} />
                {lockedWave}
              </span>
            )}
          </span>
        )}
      </div>
      {locked && <span id={lockId} className="sr-only">잠긴 칸: {locked}</span>}
    </section>
  );
}
