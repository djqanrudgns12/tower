import { Profiler, useEffect, useRef, useState, type CSSProperties, type ProfilerOnRenderCallback, type ReactNode } from 'react';
import type { Notice } from '../../application/view';
import type { Balance, TowerId } from '../../contracts/balance';
import type { R6TowerId } from '../../contracts/balanceV2';
import { buildCost } from '../../domain/towers';
import type { FieldSelection } from '../../game/bridge';
import { isBattlePerfEnabled, recordReactCommit } from '../../game/perfProbe';
import { BATTLE_FRAME_MAX_PX, type BattleFit } from '../battleFit';
import type { Layout } from '../useLayout';
import type { TooltipData } from './GameTooltip';
import type { PhaseTag } from './QuestionPanel';
import { battleTowerName, battleTowerRole } from './r6Display';

export const EMPTY: FieldSelection = { slotId: null, towerId: null, previewType: null, previewBranch: null };
export const EMPTY_FRESH_SET: ReadonlySet<TowerId> = new Set();
export const EMPTY_AFFORDABLE: readonly { readonly name: string; readonly cost: number }[] = [];
export const PHASE_WRAPUP: PhaseTag = { text: '마무리', tone: 'prep' };
export const PHASE_PREP: PhaseTag = { text: '준비', tone: 'prep' };
export const PHASE_BOSS: PhaseTag = { text: '보스', tone: 'boss' };
export const PHASE_BATTLE: PhaseTag = { text: '전투', tone: 'battle' };
export const FLASH_MS = 2400;
export const HINT_WAVES = 3;
export const READY_HINT = '준비되면 전투 시작을 눌러요.';

export const spoken = (n: Notice) => n.text.replace(/버닝|불꽃/g, '연속 정답 보너스').replace(/고비|대장/g, '보스');

const onPerfRender: ProfilerOnRenderCallback = (id, _phase, actualDuration, baseDuration) => {
  if (import.meta.env.DEV) recordReactCommit(id, actualDuration, baseDuration);
};

export function DevProfiler({ id, children }: { id: string; children: ReactNode }) {
  if (import.meta.env.DEV && isBattlePerfEnabled()) {
    return <Profiler id={id} onRender={onPerfRender}>{children}</Profiler>;
  }
  return <>{children}</>;
}

const safePad = (px: number) =>
  `max(${px}px, env(safe-area-inset-top, 0px)) max(${px}px, env(safe-area-inset-right, 0px)) max(${px}px, env(safe-area-inset-bottom, 0px)) max(${px}px, env(safe-area-inset-left, 0px))`;

export function buildGameMainStyle(
  isV9: boolean,
  battleFit: BattleFit,
  sideDock: boolean,
  legacyShortLandscape: boolean,
  layout: Layout,
  boardWidth: number,
  mapH: number,
): CSSProperties {
  if (isV9) {
    return {
      padding: `${battleFit.padTop}px ${battleFit.padRight}px ${battleFit.padBottom}px ${battleFit.padLeft}px`,
      '--frame-max': `${BATTLE_FRAME_MAX_PX}px`,
      '--map-w': `${battleFit.fitW}px`,
      '--map-h': `${battleFit.fitH}px`,
      '--frame-px': `${battleFit.framePx}px`,
      '--col-w': `${battleFit.colW}px`,
      '--rail-w': `${battleFit.railW}px`,
      '--outer-w': `${battleFit.outerW}px`,
      '--outer-h': `${battleFit.outerH}px`,
      '--hud-h': `${battleFit.hudH}px`,
      '--q-h': `${battleFit.qH}px`,
      '--armory-h': `${battleFit.armoryH}px`,
      '--wave-strip-h': `${battleFit.waveStripH}px`,
      '--v9-gap': `${battleFit.gap}px`,
    } as CSSProperties;
  }
  if (sideDock) {
    return {
      padding: safePad(legacyShortLandscape ? 8 : layout.pad),
      '--map-w': `${boardWidth}px`,
      '--map-h': `${mapH}px`,
      '--rail-w': `${layout.railW}px`,
      '--q-h': `${layout.q}px`,
    } as CSSProperties;
  }
  return { padding: safePad(layout.pad) };
}

export function buildMilestoneTipData(
  r6: boolean,
  b: Balance,
  milestoneWave: boolean,
  nextBossWave: number,
  nextUnlock: { readonly wave: number; readonly type: TowerId | R6TowerId } | null,
): TooltipData | null {
  if (!r6) return null;
  return {
    id: 'pillar-milestone',
    title: nextUnlock
      ? `다음 해금 · ${nextUnlock.wave}웨이브`
      : '모든 타워 해금 완료',
    badge: milestoneWave ? '보스 웨이브' : `${nextBossWave}W 보스`,
    icon: milestoneWave ? 'boss' : nextUnlock ? 'lock' : 'check',
    accent: milestoneWave ? 'danger' : 'brass',
    body: nextUnlock
      ? `${nextUnlock.wave}웨이브를 막아내면 '${battleTowerName(b, nextUnlock.type)}' (${battleTowerRole(b, nextUnlock.type)})가 열려요.`
      : '여섯 종류의 모든 타워를 사용할 수 있어요.',
    footer: milestoneWave
      ? '이번 웨이브 보스를 막아내면 큰 보상을 받아요!'
      : `${nextBossWave}웨이브마다 강력한 보스가 등장합니다.`,
  };
}

export interface GameScreenHotkeysOpts {
  active: boolean;
  phase: string;
  viewTowers: readonly { readonly id: number; readonly undoable?: boolean }[];
  towers: readonly TowerId[];
  lastBuilt: number | null;
  onArm: (type: TowerId, keepArmed: boolean, quiet?: boolean) => void;
  onUndo: (towerId: number) => void;
  onToggleFullscreen: () => void;
  /** 튜토리얼 안내 단계(전장 소개·HUD·무기고 소개)에서는 BUILD 단계 1~6·되돌리기 단축키를 막는다. */
  blockBuildHotkeys?: boolean;
}

/** 전투 화면 전역 단축키(Ctrl/Cmd+Z·Backspace 되돌리기, F 전체화면, BUILD 단계 1~6 타워 무장)를 연결한다. */
export function useGameScreenHotkeys({
  active,
  phase,
  viewTowers,
  towers,
  lastBuilt,
  onArm,
  onUndo,
  onToggleFullscreen,
  blockBuildHotkeys = false,
}: GameScreenHotkeysOpts): void {
  useEffect(() => {
    if (!active) return;
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        const undoTower = lastBuilt !== null ? viewTowers.find(t => t.id === lastBuilt && t.undoable) : null;
        if (undoTower) {
          e.preventDefault();
          onUndo(undoTower.id);
        }
        return;
      }
      if (e.ctrlKey || e.metaKey) return;
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        onToggleFullscreen();
        return;
      }
      if (phase === 'BUILD') {
        if (blockBuildHotkeys) return;
        const idx = ['1', '2', '3', '4', '5', '6'].indexOf(e.key);
        if (idx >= 0 && towers[idx] && !target?.closest('[data-keyscope="field"]')) {
          e.preventDefault();
          onArm(towers[idx]!, true, false);
          return;
        }
        if ((e.key === 'Backspace' || e.key.toLowerCase() === 'z') && !target?.closest('[data-keyscope="field"]')) {
          const undoTower = lastBuilt !== null ? viewTowers.find(t => t.id === lastBuilt && t.undoable) : null;
          if (undoTower) {
            e.preventDefault();
            onUndo(undoTower.id);
          }
        }
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [active, phase, viewTowers, towers, lastBuilt, onArm, onUndo, onToggleFullscreen, blockBuildHotkeys]);
}

/** 골드가 늘어 새로 살 수 있게 된 타워 집합을 700ms 동안 반짝임 강조용으로 반환한다. */
export function useNewlyAffordableTowers(gold: number, towers: readonly TowerId[], balance: Balance): ReadonlySet<TowerId> {
  const prevGoldRef = useRef(gold);
  const [freshBurst, setFreshBurst] = useState<{ fresh: ReadonlySet<TowerId>; n: number }>({ fresh: EMPTY_FRESH_SET, n: 0 });
  useEffect(() => {
    const prevGold = prevGoldRef.current;
    prevGoldRef.current = gold;
    if (gold <= prevGold) return;
    let newlyAffordable: Set<TowerId> | null = null;
    for (let i = 0; i < towers.length; i++) {
      const t = towers[i]!;
      const cost = buildCost(balance, t);
      if (prevGold < cost && gold >= cost) {
        if (!newlyAffordable) newlyAffordable = new Set();
        newlyAffordable.add(t);
      }
    }
    if (newlyAffordable) {
      const fresh = newlyAffordable;
      setFreshBurst(prev => ({ fresh, n: prev.n + 1 }));
    }
  }, [gold, towers, balance]);
  useEffect(() => {
    if (freshBurst.n === 0) return undefined;
    const t = window.setTimeout(() => setFreshBurst(g => (g.fresh.size > 0 ? { ...g, fresh: EMPTY_FRESH_SET } : g)), 700);
    return () => window.clearTimeout(t);
  }, [freshBurst.n]);
  return freshBurst.fresh;
}
