import { memo, type PointerEvent as ReactPointerEvent } from 'react';
import type { Balance, TowerId } from '../../contracts/balance';
import { R6_TOWERS, type R6TowerId } from '../../contracts/balanceV2';
import { buildCost } from '../../domain/towers';
import { fmtNumber } from '../copy';
import { ArtIcon } from '../kit';
import { BattleIcon } from './BattleIcon';
import { BattleTowerPortrait } from './BattleTowerPortrait';
import { useGameTooltipHandlers, type TooltipData } from './GameTooltip';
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
  /** V9.3 R6 보석 링 무기고 배치 모드. */
  r6Layout?: ArmoryR6Layout | undefined;
  /** 낮은 화면(압축 레일): 여백을 줄인다. */
  compact?: boolean;
  /** ③ 스플릿 우측 열: 보유 수와 상관없이 번호·아이콘·이름·가격 2열 타일로 두고, 해금 선반 대신 다음 해금 1칸만 보인다. */
  tiles?: boolean;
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

const ROW_ROLE_SHORT: Record<R6TowerId, string> = {
  rail: '고속 단일 공격',
  mortar: '광역 포탄 공격',
  cryo: '이동 속도 감속',
  prism: '다중 연쇄 광선',
  hangar: '드론 공중 추적',
  bastion: '방벽 지원 · 밀침',
};

interface OwnedCardProps {
  type: R6TowerId;
  layoutMode: ArmoryR6Layout;
  deckMode?: 'rows' | 'grid' | undefined;
  denseLabel: boolean;
  compact: boolean;
  ownedIdx: number;
  selected: boolean;
  short: boolean;
  fresh: boolean;
  gold: number;
  price: number;
  label: string;
  roleText: string;
  counters: string | null;
  hotkeyActive: boolean;
  icons: Record<string, string>;
  onArm(): void;
  onArmKeyboard(): void;
  onPress(e: ReactPointerEvent<HTMLElement>): void;
  takeClick(): boolean;
}

function OwnedTowerCard({
  type,
  layoutMode,
  deckMode,
  denseLabel,
  compact,
  ownedIdx,
  selected,
  short,
  fresh,
  gold,
  price,
  label,
  roleText,
  counters,
  hotkeyActive,
  icons,
  onArm,
  onArmKeyboard,
  onPress,
  takeClick,
}: OwnedCardProps) {
  const priceText = fmtNumber(price);
  const tip: TooltipData = {
    id: `armory-owned-${type}`,
    title: label,
    badge: `${priceText} G`,
    subtitle: roleText,
    accent: selected ? 'jade' : short ? 'danger' : 'brass',
    body: counters ?? undefined,
    stats: [
      { label: '설치 비용', value: `${priceText} G`, tone: short ? 'danger' : 'brass' },
      ...(short ? [{ label: '부족 금액', value: `${fmtNumber(price - gold)} G 부족`, tone: 'danger' as const }] : []),
    ],
    footer: layoutMode === 'grid-2x3' ? `단축키 ${ownedIdx + 1} · 누르거나 전장으로 끌어 설치` : '눌러서 빈 자리에 설치',
  };
  const { props: tipProps } = useGameTooltipHandlers(tip, { allowTap: false });
  const accessibleRole = ` 골드 · ${roleText}${short ? `, ${fmtNumber(price - gold)} 부족` : ''}`;
  const isRowDeck = layoutMode === 'grid-2x3' && deckMode === 'rows';

  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={css.jewelCard}
      data-layout={layoutMode}
      data-deck={deckMode}
      data-compact={compact || undefined}
      data-short={short || undefined}
      data-fresh={fresh || undefined}
      data-role={type}
      data-tutorial-tower={type}
      data-tutorial-target={type === 'rail' ? 'armory-rail' : undefined}
      onPointerDown={onPress}
      onClick={e => {
        if (takeClick()) {
          if (e.detail === 0) onArmKeyboard();
          else onArm();
        }
      }}
      onPointerEnter={tipProps.onPointerEnter}
      onPointerLeave={tipProps.onPointerLeave}
      onFocus={tipProps.onFocus}
      onBlur={tipProps.onBlur}
    >
      {isRowDeck ? (
        <>
          {ownedIdx >= 0 && (
            <kbd className={css.rowHotkey} data-key={ownedIdx + 1} data-active={hotkeyActive || undefined} aria-hidden="true" />
          )}
          <span className={css.jewelSocket} data-tower={type} aria-hidden="true">
            <span className={css.jewelInner}>
              <BattleTowerPortrait type={type} icons={icons} size="fill" />
            </span>
            <span className={css.jewelPicked} aria-hidden="true">
              <BattleIcon name="check" size={10} />
            </span>
          </span>
          <span className={css.rowMeta}>
            <span className={css.jewelName}>{label}</span>
            {!compact && <span className={css.jewelRole}>{ROW_ROLE_SHORT[type]}</span>}
          </span>
          <span className={css.priceBar}>
            <span aria-hidden="true"><BattleIcon name="gold" size={14} /></span>
            <span>{priceText}</span>
          </span>
          <span className="sr-only">{accessibleRole}</span>
        </>
      ) : (
        <>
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
            <>
              <span className="sr-only">{`${label} `}</span>
              {/* 독은 평소 아이콘·가격만 보이고, 넓은 독(태블릿 세로 압축형)에서만 화면이 이 이름을 드러낸다. */}
              <span className={css.dockName} data-dock-name aria-hidden="true">{label}</span>
            </>
          )}{' '}
          <span className={`${css.jewelPrice} ${layoutMode !== 'dock' && layoutMode !== 'grid-3x2' ? css.priceBar : ''}`}>
            <span aria-hidden="true"><BattleIcon name="gold" size={layoutMode === 'dock' ? 12 : 13} /></span>
            <span>{priceText}</span>
          </span>
          <span className="sr-only">{accessibleRole}</span>
        </>
      )}
    </button>
  );
}

function LockedShelfChip({
  type,
  name,
  roleText,
  counters,
  unlockWave,
  icons,
}: {
  type: R6TowerId;
  name: string;
  roleText: string;
  counters: string | null;
  unlockWave: number | undefined;
  icons: Record<string, string>;
}) {
  const tip: TooltipData = {
    id: `armory-locked-${type}`,
    title: name,
    badge: unlockWave !== undefined ? `${unlockWave}웨이브 해금` : '잠김',
    subtitle: roleText,
    icon: 'lock',
    accent: 'brass',
    body: counters ?? undefined,
    footer: unlockWave !== undefined ? `${unlockWave}웨이브를 마친 뒤 자동으로 해금돼요.` : undefined,
  };
  const { props: tipProps } = useGameTooltipHandlers(tip, { allowTap: true });

  return (
    <div className={css.unlockChip} data-tutorial-tower={type} aria-hidden="true" {...tipProps}>
      <span className={css.unlockTopRow}>
        <span className={css.unlockSocket}>
          <span className={css.silhouetteWrap}>
            <BattleTowerPortrait type={type} icons={icons} size="fill" />
          </span>
          <span className={css.lockOverlay}>
            <BattleIcon name="lock" size={12} />
          </span>
        </span>
        {unlockWave !== undefined && (
          <span className={css.unlockWaveBadge}>{unlockWave}W</span>
        )}
      </span>
      <span className={css.unlockName}>{name}</span>
    </div>
  );
}

function DockLockedChip({
  locked,
  lockedWave,
  lockedType,
  balance,
}: {
  locked: string;
  lockedWave: number | null;
  lockedType?: R6TowerId | null | undefined;
  balance: Balance;
}) {
  const name = lockedType ? battleTowerName(balance, lockedType) : '새 타워';
  const tip: TooltipData = {
    id: 'armory-dock-locked',
    title: `${name} 해금 예정`,
    badge: lockedWave !== null ? `${lockedWave}W` : undefined,
    icon: 'lock',
    accent: 'brass',
    body: lockedType ? battleTowerRole(balance, lockedType) : locked,
    footer: locked,
  };
  const { props: tipProps } = useGameTooltipHandlers(tip, { allowTap: true });

  return (
    <span className={css.lockedDock} aria-hidden="true" {...tipProps}>
      <span className={css.lockOverlayDock}>
        <BattleIcon name="lock" size={14} />
      </span>
      {lockedWave !== null && (
        <span className={css.lockedDockWave}>{lockedWave}W</span>
      )}
      {/* 좁은 독은 자물쇠·웨이브만, ③ 2열 타일에서는 다음에 열리는 타워 이름까지 보인다. */}
      <span className={css.lockedDockName}>{name}</span>
    </span>
  );
}

/**
 * 타워 설치 공방 독 / V9.3 독립 무기고 캐비닛:
 * - r6=false: 기존 v1(r5-battle-hud) 구조 100% 보존.
 * - r6=true (V9.3):
 *   - grid-2x3(데스크톱 필러): 독립 월넛 캐비닛(#1C1713). 보유 타워 2단 위계(초반 1열 럭셔리 행 카드 / 5종+ 2열 카드) + 하단 슬림 잠금 도크 분리.
 *   - grid-3x2(모바일 세로) · strip-6(태블릿 세로) · dock(크롬북·모바일 가로·소형 세로).
 */
function armoryGoldEquivalent(prev: Props, next: Props): boolean {
  if (prev.gold === next.gold) return true;
  // 모든 보유 타워를 이전·다음 모두 살 수 있으면(short 없음) 골드 변동이 무기고 UI·툴팁을 바꾸지 않는다.
  for (let i = 0; i < next.towers.length; i++) {
    const cost = buildCost(next.balance, next.towers[i]!);
    if (prev.gold < cost || next.gold < cost) return false;
  }
  return true;
}

export const Armory = memo(function Armory({
  balance,
  towers,
  gold,
  armed,
  icons,
  variant,
  r6Layout,
  compact = false,
  tiles = false,
  fresh,
  locked = null,
  lockedWave = null,
  lockedType = null,
  hotkeyActive = false,
  onArm,
  onPress,
  takeClick,
}: Props) {
  const lockId = `armory-lock-${variant}`;
  const isR6 = Boolean(balance.r6);

  if (isR6) {
    const layoutMode: ArmoryR6Layout = r6Layout ?? (variant === 'rail' ? 'grid-2x3' : 'dock');
    const isPillarCabinet = layoutMode === 'grid-2x3';
    const isDock = layoutMode === 'dock';
    const unlockMap = unlockWaveMap(balance);
    const ownedR6 = R6_TOWERS.filter(t => towers.includes(asTower(t)));
    const lockedR6 = R6_TOWERS.filter(t => !towers.includes(asTower(t)));
    const itemsToShow: readonly R6TowerId[] = isPillarCabinet || isDock ? ownedR6 : R6_TOWERS;
    const deckMode: 'rows' | 'grid' | undefined = isPillarCabinet
      ? (tiles || ownedR6.length <= 4 ? 'rows' : 'grid')
      : undefined;
    const showHeader = layoutMode === 'grid-2x3' || layoutMode === 'grid-3x2' || layoutMode === 'strip-6';
    const denseLabel = layoutMode === 'grid-3x2' || layoutMode === 'strip-6' || layoutMode === 'dock';

    return (
      <section
        className={css.v9Dock}
        data-tutorial-target="armory"
        data-layout={layoutMode}
        aria-labelledby={`armory-title-${variant}`}
      >
        <div className={showHeader ? css.v9Head : 'sr-only'}>
          <h2 className={css.v9Title} id={`armory-title-${variant}`}>
            <span className={css.titlePip} aria-hidden="true" />
            <span>타워 설치</span>
          </h2>
          <span className={css.v9Count} aria-hidden="true">{towers.length} / {R6_TOWERS.length}</span>
        </div>

        <div
          className={css.v9Grid}
          data-layout={layoutMode}
          data-deck={deckMode}
          data-tiles={tiles || undefined}
          role="listbox"
          aria-label="타워 칸"
          aria-orientation={isPillarCabinet ? 'vertical' : 'horizontal'}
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
                  data-tutorial-tower={type}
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
                    <span className={css.lockedWaveBadge}>{unlockWave}W</span>
                  )}
                </span>
              );
            }

            const ownedIdx = towers.indexOf(towerId);
            const price = buildCost(balance, type);
            return (
              <OwnedTowerCard
                key={type}
                type={type}
                layoutMode={layoutMode}
                deckMode={deckMode}
                denseLabel={denseLabel}
                compact={compact}
                ownedIdx={ownedIdx}
                selected={armed === towerId}
                short={gold < price}
                fresh={Boolean(fresh?.has(towerId))}
                gold={gold}
                price={price}
                label={battleTowerName(balance, type)}
                roleText={battleTowerRole(balance, type)}
                counters={counterText(balance, towerId, 'base')}
                hotkeyActive={hotkeyActive}
                icons={icons}
                onArm={() => onArm(towerId, false)}
                onArmKeyboard={() => onArm(towerId, true)}
                onPress={e => onPress(towerId, e)}
                takeClick={takeClick}
              />
            );
          })}

          {(isDock || tiles) && locked && (
            <DockLockedChip
              locked={locked}
              lockedWave={lockedWave}
              lockedType={lockedType}
              balance={balance}
            />
          )}
        </div>

        {isPillarCabinet && !tiles && lockedR6.length > 0 && (
          <div className={css.unlockShelf}>
            <div className={css.unlockHead}>
              <span className={css.unlockLine} aria-hidden="true" />
              <span className={css.unlockTitle}>해금 예정</span>
              <span className={css.unlockLine} aria-hidden="true" />
            </div>
            <div className={css.unlockGrid}>
              {lockedR6.map(type => {
                const towerId = asTower(type);
                return (
                  <LockedShelfChip
                    key={type}
                    type={type}
                    name={battleTowerName(balance, type)}
                    roleText={battleTowerRole(balance, type)}
                    counters={counterText(balance, towerId, 'base')}
                    unlockWave={unlockMap[type]}
                    icons={icons}
                  />
                );
              })}
            </div>
          </div>
        )}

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
}, (prev, next) => (
  prev.balance === next.balance
  && prev.towers === next.towers
  && armoryGoldEquivalent(prev, next)
  && prev.armed === next.armed
  && prev.icons === next.icons
  && prev.variant === next.variant
  && prev.r6Layout === next.r6Layout
  && prev.compact === next.compact
  && prev.tiles === next.tiles
  && prev.fresh === next.fresh
  && prev.locked === next.locked
  && prev.lockedWave === next.lockedWave
  && prev.lockedType === next.lockedType
  && prev.hotkeyActive === next.hotkeyActive
  && prev.onArm === next.onArm
  && prev.onPress === next.onPress
  && prev.takeClick === next.takeClick
));
