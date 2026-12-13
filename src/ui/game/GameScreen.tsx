import { Profiler, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ProfilerOnRenderCallback, type ReactNode } from 'react';
import type { RunController } from '../../application/RunController';
import { remainingEnemies, type Notice } from '../../application/view';
import type { FontScale, VolumeStepBgm, VolumeStepSfx } from '../../application/session';
import { DEFAULTS } from '../../content';
import type { TowerId } from '../../contracts/balance';
import type { R6TowerId } from '../../contracts/balanceV2';
import type { OptionId } from '../../contracts/questions';
import { relicBalance } from '../../domain/relics';
import { isR6Tower } from '../../domain/r6Towers';
import { buildCost } from '../../domain/towers';
import { FieldBridgeHandle, type FieldDrag, type FieldSelection, type FieldTap, type FieldView } from '../../game/bridge';
import { PhaserBattlefield } from '../../game/PhaserBattlefield';
import { isBattlePerfEnabled, recordReactCommit } from '../../game/perfProbe';
import { biomeForGrade, mapThemeLabel, resolveRunGrade, speciesPortraitUrl } from '../../game/r6/mapPhase';
import { r6Overview } from '../../game/r6/mapProjection';
import { biomeFromMapId } from '../audio/scales';
import { SoundDirector } from '../audio/sound';
import { useLobbySprites } from '../screens/home/canvasAssets';
import { BATTLE_FRAME_MAX_PX, useBattleFit } from '../battleFit';
import { commandErrorText, DIFFICULTY_COPY } from '../copy';
import { useFullscreen } from '../fullscreen';
import { Button, Card } from '../kit';
import { useLayout } from '../useLayout';
import { Armory, type ArmoryR6Layout } from './Armory';
import { BattleIcon } from './BattleIcon';
import { BattlePortraits, BattleTowerPortrait, useBattlePortraits } from './BattleTowerPortrait';
import { CoinFlight, coinsFor, type Flight } from './CoinFlight';
import { R6WaveForecast, Remaining, WaveForecast, type ForecastVariant } from './ContextCard';
import { EvolveCard } from './EvolveCard';
import { GameTooltipProvider, useGameTooltipHandlers, type TooltipData } from './GameTooltip';
import { evolutionChoices, previewForm, previewMarker, towerForm, undoBuildCommand, upgradeCommand, upgradeCost, type FormId } from './evolution';
import { FULL_VIEW, toScreenPoint, WORLD_CELL } from './fieldGeometry';
import { FieldOverlay, TowerTools, type FieldFlash } from './FieldOverlay';
import { COACH_TEXT, currentCoach, FIELD_KEY_HINT, markCoachDone, readCoachDone } from './firstRunCoach';
import { NEXT_FOES } from './gameCopy';
import css from './GameScreen.module.css';
import { Hud, type HudLayoutVariant } from './Hud';
import { PauseOverlay } from './PauseOverlay';
import { practiceCoach } from './practiceCoach';
import { QuestionPanel, type PhaseTag } from './QuestionPanel';
import { nextTowerUnlock, battleTowerName, battleTowerRole } from './r6Display';
import { r6Forecast } from './r6Forecast';
import { recruitCardInfo, recruitCommand, recruitOffer, relicCommand, showRecruit, showRelic } from './recruit';
import { RecruitCard } from './RecruitCard';
import { RelicCard } from './RelicCard';
import { RelicStrip } from './RelicStrip';
import { nextSlot, SlotList, slotDescription, type Arrow } from './SlotList';
import { TowerDetail } from './TowerDetail';
import { TowerUnlockModal } from './TowerUnlockModal';
import { useTowerDrag } from './useTowerDrag';
import { WaveBand } from './WaveBand';
import { ENEMY_NAME, foeIconUrl, forecastWarning, wavePreview, type PreviewFoe } from './wavePreview';

interface Props {
  controller: RunController;
  towers: readonly TowerId[];
  fontScale: FontScale;
  reducedMotion: boolean;
  lightGraphics?: boolean;
  lightTheme?: boolean;
  soundOn: boolean;
  bgmVolume?: number;
  sfxVolume?: number;
  highContrastMap?: boolean;
  showKeyHints?: boolean;
  bestWave?: number | null;
  onFont(scale: FontScale): void;
  onSound(on: boolean): void;
  onToggleTheme?(): void;
  onBgmVolume?(volume: VolumeStepBgm): void;
  onSfxVolume?(volume: VolumeStepSfx): void;
  onExit(reason: 'over' | 'abandon'): void;
  practice?: { onFinish(next: 'new' | 'again' | 'home'): void };
}

const EMPTY: FieldSelection = { slotId: null, towerId: null, previewType: null, previewBranch: null };
const EMPTY_FRESH_SET: ReadonlySet<TowerId> = new Set();
const EMPTY_AFFORDABLE: readonly { readonly name: string; readonly cost: number }[] = [];
const PHASE_WRAPUP: PhaseTag = { text: '마무리', tone: 'prep' };
const PHASE_PREP: PhaseTag = { text: '준비', tone: 'prep' };
const PHASE_BOSS: PhaseTag = { text: '보스', tone: 'boss' };
const PHASE_BATTLE: PhaseTag = { text: '전투', tone: 'battle' };
const FLASH_MS = 2400;
const HINT_WAVES = 3;
const READY_HINT = '준비되면 전투 시작을 눌러요.';

const spoken = (n: Notice) => n.text.replace(/버닝|불꽃/g, '연속 정답 보너스').replace(/고비|대장/g, '보스');

const onPerfRender: ProfilerOnRenderCallback = (id, _phase, actualDuration, baseDuration) => {
  if (import.meta.env.DEV) recordReactCommit(id, actualDuration, baseDuration);
};

function DevProfiler({ id, children }: { id: string; children: ReactNode }) {
  if (import.meta.env.DEV && isBattlePerfEnabled()) {
    return <Profiler id={id} onRender={onPerfRender}>{children}</Profiler>;
  }
  return <>{children}</>;
}

export function GameScreen({
  controller,
  fontScale,
  reducedMotion,
  lightGraphics = false,
  lightTheme = true,
  soundOn,
  bgmVolume,
  sfxVolume,
  highContrastMap = false,
  showKeyHints = true,
  bestWave = null,
  onFont,
  onSound,
  onToggleTheme,
  onBgmVolume,
  onSfxVolume,
  onExit,
  practice,
}: Props) {
  const view = useSyncExternalStore(controller.subscribe, controller.getView);
  const relicKey = view.relics.join('|');
  const b = useMemo(() => relicBalance(controller.ctx.balance, relicKey ? relicKey.split('|') : []), [controller.ctx.balance, relicKey]);
  const map = controller.ctx.map;
  const runGrade = resolveRunGrade(controller);
  const r6Runtime = controller.ctx.balance.r6;
  const r6 = r6Runtime !== undefined;
  const manifest = useBattlePortraits(r6, view.owned);
  const portraits = useMemo(() => ({ r6, manifest }), [r6, manifest]);
  const [unlocked, setUnlocked] = useState<{ tower: R6TowerId; wave: number } | null>(null);
  const goldRef = useRef<HTMLElement>(null);
  const answerFrom = useRef<{ x: number; y: number } | null>(null);
  const motionRef = useRef(reducedMotion);
  useEffect(() => { motionRef.current = reducedMotion; }, [reducedMotion]);
  const fxSeq = useRef(0);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [band, setBand] = useState<{ id: number; wave: number; boss: boolean; kind: 'start' | 'clear'; gold: number } | null>(null);
  const [gateFlash, setGateFlash] = useState(0);
  const gateFlashAt = useRef(0);
  const [pillar, setPillar] = useState<{ id: number; slotId: string } | null>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<FieldView>(FULL_VIEW);
  const fullscreen = useFullscreen();

  const [sound] = useState(() => new SoundDirector(DEFAULTS.audio, controller.ctx.balance.waves.bossEveryWaves));
  useEffect(() => {
    const unlock = () => sound.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    const fly = (from: { x: number; y: number } | null, gold: number) => {
      const to = goldRef.current?.getBoundingClientRect();
      if (motionRef.current || !from || !to || to.width === 0) return;
      fxSeq.current += 1;
      const flight = { id: fxSeq.current, from, to: { x: to.left + to.width / 2, y: to.top + to.height / 2 }, coins: coinsFor(gold) };
      setFlights(f => [...f, flight]);
    };
    const fieldPoint = (wx: number, wy: number) => {
      const box = fieldRef.current?.getBoundingClientRect();
      if (!box || box.width === 0) return null;
      const p = toScreenPoint(cameraRef.current, box.width, box.height, wx, wy);
      const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
      return {
        x: clamp(box.left + p.x, box.left, box.right),
        y: clamp(box.top + p.y, box.top, box.bottom),
      };
    };
    const gateCell = controller.ctx.map.pathCells[controller.ctx.map.pathCells.length - 1]!;
    const off = controller.onEvents(events => {
      sound.handle(events);
      for (const e of events) {
        if (e.type === 'answered' && e.result === 'correct' && e.gold > 0) fly(answerFrom.current, e.gold);
        if (e.type === 'kill' && e.kind === 'boss' && e.gold > 0) fly(fieldPoint((e.x * WORLD_CELL) / 1000, (e.y * WORLD_CELL) / 1000), e.gold);
        if (e.type === 'waveComplete' && e.milestoneGold > 0) fly(fieldPoint((gateCell[0] + 0.5) * WORLD_CELL, (gateCell[1] + 0.5) * WORLD_CELL), e.milestoneGold);
        if (e.type === 'waveComplete') {
          fxSeq.current += 1;
          setBand({ id: fxSeq.current, wave: e.wave, boss: false, kind: 'clear', gold: e.milestoneGold });
        }
        if (e.type === 'leak' && e.damage > 0) {
          const now = performance.now();
          if (now - gateFlashAt.current > 700) {
            gateFlashAt.current = now;
            fxSeq.current += 1;
            setGateFlash(fxSeq.current);
          }
        }
        if (e.type === 'towerUnlocked' && isR6Tower(e.tower)) setUnlocked({ tower: e.tower, wave: e.wave });
        if (e.type === 'phase' && e.phase === 'BATTLE') {
          fxSeq.current += 1;
          setBand({ id: fxSeq.current, wave: e.wave, boss: e.wave % controller.ctx.balance.waves.bossEveryWaves === 0, kind: 'start', gold: 0 });
        }
      }
    });
    return () => {
      off();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      sound.dispose();
    };
  }, [controller, sound]);
  useEffect(() => { sound.setEnabled(soundOn); }, [sound, soundOn]);
  useEffect(() => {
    (sound as SoundDirector & { setVolumes?: (bgm: number, sfx: number) => void }).setVolumes?.(
      bgmVolume ?? DEFAULTS.audio.bgmVolume,
      sfxVolume ?? DEFAULTS.audio.sfxVolume,
    );
  }, [sound, bgmVolume, sfxVolume]);
  useEffect(() => { sound.setPaused(view.pause.length > 0); }, [sound, view.pause.length]);
  const audioPhase = view.phase === 'GAME_OVER' ? 'RESULT'
    : view.phase === 'PREP_QUIZ' ? 'PREP_QUIZ'
      : view.phase === 'BATTLE' ? 'BATTLE' : 'BUILD';
  useEffect(() => {
    sound.setSceneContext({
      biome: biomeFromMapId(map.id, runGrade),
      phase: audioPhase,
      isBossWave: view.milestoneWave,
      isBurning: view.burningSecondsLeft > 0,
    });
    sound.setQuality(controller.renderQuality.current);
  }, [sound, map.id, runGrade, audioPhase, view.milestoneWave, view.burningSecondsLeft, controller]);
  const fanfarePlayedRef = useRef(false);
  useEffect(() => {
    if (view.phase !== 'GAME_OVER' || fanfarePlayedRef.current) return;
    fanfarePlayedRef.current = true;
    const kind = view.endReason === 'DEFEAT'
      ? 'defeat'
      : bestWave !== null && view.completedWave > bestWave
        ? 'newBest'
        : 'clear';
    sound.playResultFanfare(kind);
  }, [sound, view.phase, view.endReason, view.completedWave, bestWave]);

  const layout = useLayout();
  const battleFit = useBattleFit();
  const isV9 = r6;
  const r6Plateau = r6 && map.id === 'garden_u';
  const legacyShortLandscape = !isV9 && layout.portraitHint;
  const sideDock = isV9 ? battleFit.mode === 'R' : (layout.mode === 'R' || legacyShortLandscape);
  const fitBattle = isV9 && battleFit.mode === 'R';
  const boardAspect = r6Overview.width / r6Overview.height;
  const stackedHeight = r6Plateau && layout.mode === 'S' ? Math.ceil(layout.mapW / boardAspect) : layout.mapH;
  const boardWidth = r6Plateau ? Math.min(layout.mapW, Math.ceil(stackedHeight * boardAspect)) : layout.mapW;
  const mapH = isV9 ? battleFit.fitH : stackedHeight;
  const mapW = isV9 ? battleFit.fitW : boardWidth;
  const currentCell = isV9 ? battleFit.cell : layout.cell;

  const [rawSelection, setSelection] = useState<FieldSelection>(EMPTY);
  const [evolveOpen, setEvolveOpen] = useState(false);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const sprites = useLobbySprites();
  const urlOf = useCallback((id: string) => sprites.get(id)?.url, [sprites]);
  const [flash, setFlash] = useState<FieldFlash | null>(null);
  const flashSeq = useRef(0);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [camera, setCamera] = useState<FieldView>(FULL_VIEW);
  const [dragging, setDragging] = useState(false);
  const [coachDone, setCoachDone] = useState(readCoachDone);
  const [cursor, setCursor] = useState<string | null>(null);
  const [fieldFocused, setFieldFocused] = useState(false);
  const [lastBuilt, setLastBuilt] = useState<number | null>(null);
  const [pathPreview, setPathPreview] = useState(false);
  const paused = view.pause.length > 0;
  const recruitChoices = showRecruit(view) ? recruitOffer(view) : null;
  const relicChoices = !unlocked && showRelic(view) ? view.relicOffer!.offers : null;
  const recruitOpen = recruitChoices !== null || relicChoices !== null || unlocked !== null;
  const [recruitSeen, setRecruitSeen] = useState(recruitOpen);
  if (recruitSeen !== recruitOpen) {
    setRecruitSeen(recruitOpen);
    if (recruitOpen) {
      setSelection(EMPTY);
      setEvolveOpen(false);
    }
  }
  const towerGone = rawSelection.towerId !== null && !view.towers.some(t => t.id === rawSelection.towerId);
  const selection = towerGone ? EMPTY : rawSelection;
  const selectedTower = selection.towerId !== null ? view.towers.find(t => t.id === selection.towerId) ?? null : null;
  const armed = selection.slotId === null && selection.towerId === null ? selection.previewType : null;
  const hasSelection = selection.slotId !== null || selection.towerId !== null;
  const magnify = currentCell < layout.magnifyBelow && hasSelection && !dragging;
  const trading = view.phase === 'BUILD' || view.phase === 'BATTLE';
  const lock = view.phase === 'PREP_QUIZ' ? '준비 문제를 먼저 풀어 주세요' : view.phase === 'WAVE_WRAPUP' ? '다음 웨이브 준비 중이에요' : null;
  const towers = view.owned;
  const occupied = useMemo(() => new Set(view.towers.map(t => t.slotId)), [view.towers]);
  const prevGoldRef = useRef(view.gold);
  const [freshBurst, setFreshBurst] = useState<{ fresh: ReadonlySet<TowerId>; n: number }>({ fresh: EMPTY_FRESH_SET, n: 0 });
  useEffect(() => {
    const prevGold = prevGoldRef.current;
    prevGoldRef.current = view.gold;
    if (view.gold <= prevGold) return;
    let newlyAffordable: Set<TowerId> | null = null;
    for (let i = 0; i < towers.length; i++) {
      const t = towers[i]!;
      const cost = buildCost(b, t);
      if (prevGold < cost && view.gold >= cost) {
        if (!newlyAffordable) newlyAffordable = new Set();
        newlyAffordable.add(t);
      }
    }
    if (newlyAffordable) {
      const fresh = newlyAffordable;
      setFreshBurst(prev => ({ fresh, n: prev.n + 1 }));
    }
  }, [view.gold, towers, b]);
  useEffect(() => {
    if (freshBurst.n === 0) return undefined;
    const t = window.setTimeout(() => setFreshBurst(g => (g.fresh.size > 0 ? { ...g, fresh: EMPTY_FRESH_SET } : g)), 700);
    return () => window.clearTimeout(t);
  }, [freshBurst.n]);

  const showFlash = useCallback((text: string, slotId: string | null = null) => {
    flashSeq.current += 1;
    setFlash({ id: flashSeq.current, text, slotId });
  }, []);
  useEffect(() => {
    if (!flash) return undefined;
    const t = window.setTimeout(() => setFlash(f => (f?.id === flash.id ? null : f)), FLASH_MS);
    return () => window.clearTimeout(t);
  }, [flash]);

  const clear = useCallback(() => {
    setSelection(EMPTY);
    setEvolveOpen(false);
  }, []);

  const refocusField = useCallback(() => requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement && active.isConnected) return;
    fieldRef.current?.querySelector<HTMLElement>('[data-keyscope="field"]')?.focus();
  }), []);

  const build = useCallback((slotId: string, type: TowerId, keepArmed: boolean) => {
    const curGold = controller.state.gold;
    const r = controller.dispatch({ type: 'build', slotId, tower: type });
    if (!r.ok) {
      showFlash(commandErrorText(r.error, r.error === 'NOT_ENOUGH_GOLD' ? { need: buildCost(b, type) - curGold } : undefined), slotId);
      return false;
    }
    for (const e of r.events) if (e.type === 'towerBuilt') setLastBuilt(e.towerId);
    setFlash(null);
    setCoachDone(d => markCoachDone(d, 'place'));
    refocusField();
    const cost = buildCost(b, type);
    setSelection(keepArmed && curGold - cost >= cost ? { ...EMPTY, previewType: type } : EMPTY);
    setEvolveOpen(false);
    return true;
  }, [controller, b, showFlash, refocusField]);

  const onTap = useCallback((tap: FieldTap) => {
    if (tap.kind === 'empty') {
      clear();
      return;
    }
    if (tap.kind === 'tower') {
      setSelection({ ...EMPTY, towerId: tap.towerId });
      setEvolveOpen(false);
      return;
    }
    if (armed) {
      build(tap.slotId, armed, true);
      return;
    }
    if (!trading) {
      showFlash(lock ?? '지금은 할 수 없어요', tap.slotId);
      return;
    }
    setSelection({ ...EMPTY, slotId: tap.slotId });
  }, [armed, build, clear, trading, lock, showFlash]);

  const [bridge] = useState(() => new FieldBridgeHandle(controller));
  useLayoutEffect(() => { controller.renderQuality.setLight(lightGraphics); }, [controller, lightGraphics]);
  const keyboardSlotId = fieldFocused ? cursor : null;
  const onCamera = useCallback((v: FieldView) => {
    cameraRef.current = v;
    setCamera(v);
  }, []);
  useLayoutEffect(() => {
    bridge.update({
      selection,
      magnify,
      keyboardSlotId,
      reducedMotion,
      highContrastMap,
      lightTheme,
      pathPreview,
      onTap,
      onIcons: setIcons,
      onCamera,
    });
  }, [bridge, selection, magnify, keyboardSlotId, reducedMotion, highContrastMap, lightTheme, pathPreview, onTap, onCamera]);

  const blockReason = useCallback((type: TowerId) => {
    if (!trading) return lock ?? '지금은 할 수 없어요';
    const cost = buildCost(b, type);
    const curGold = controller.state.gold;
    return curGold < cost ? `골드 ${cost - curGold} 부족` : null;
  }, [trading, lock, b, controller]);

  const { begin: beginDrag, takeClick, ghostRef, ghostType } = useTowerDrag({
    fieldRef,
    viewRef: cameraRef,
    slots: map.slots,
    occupied,
    blockReason,
    onBlocked: reason => showFlash(reason),
    onDrag: (d: FieldDrag | null) => {
      bridge.update({ drag: d });
      if (d && !dragging) {
        setDragging(true);
        setSelection(EMPTY);
        setEvolveOpen(false);
      } else if (!d) setDragging(false);
    },
    onDrop: (type, slotId) => { build(slotId, type, false); },
  });

  const onArm = useCallback((type: TowerId, viaKeyboard = false, toggle = true) => {
    if (armed === type) {
      if (toggle) {
        clear();
        return;
      }
      if (viaKeyboard) {
        setCursor(c => c ?? map.slots.find(s => !occupied.has(s.id))?.id ?? map.slots[0]?.id ?? null);
        requestAnimationFrame(() => fieldRef.current?.querySelector<HTMLElement>('[data-keyscope="field"]')?.focus());
      }
      return;
    }
    setSelection({ ...EMPTY, previewType: type });
    setEvolveOpen(false);
    const reason = blockReason(type);
    if (reason) {
      showFlash(reason);
      return;
    }
    if (viaKeyboard) {
      setCursor(c => c ?? map.slots.find(s => !occupied.has(s.id))?.id ?? map.slots[0]?.id ?? null);
      requestAnimationFrame(() => fieldRef.current?.querySelector<HTMLElement>('[data-keyscope="field"]')?.focus());
    }
  }, [armed, clear, blockReason, showFlash, map.slots, occupied]);

  const focusOverlay = useCallback(() => requestAnimationFrame(() => {
    const control = fieldRef.current?.querySelector<HTMLElement>('[data-overlay] button:not([disabled])')
      ?? document.querySelector<HTMLElement>('[data-tower-tools] button:not([disabled])');
    control?.focus();
  }), []);

  const pickSlot = useCallback((slotId: string) => {
    const tower = view.towers.find(t => t.slotId === slotId);
    onTap(tower ? { kind: 'tower', towerId: tower.id, slotId } : { kind: 'slot', slotId });
  }, [view.towers, onTap]);

  const onFieldBlur = useCallback(() => setFieldFocused(false), []);
  const onFieldFocus = useCallback(() => {
    setFieldFocused(true);
    setCursor(c => c ?? selection.slotId ?? selectedTower?.slotId ?? map.slots[0]?.id ?? null);
  }, [selection.slotId, selectedTower?.slotId, map.slots]);

  const onUndo = useCallback((towerId: number) => {
    const tower = view.towers.find(t => t.id === towerId);
    const r = controller.dispatch(undoBuildCommand(towerId));
    if (!r.ok) {
      showFlash(commandErrorText(r.error), tower?.slotId ?? null);
      return;
    }
    setFlash(null);
    setLastBuilt(null);
    clear();
    refocusField();
  }, [controller, view.towers, showFlash, clear, refocusField]);

  const onFieldKey = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (!e.altKey && !e.ctrlKey && !e.metaKey) {
      const idx = ['1', '2', '3', '4', '5', '6'].indexOf(e.key);
      if (idx >= 0 && towers[idx]) {
        e.preventDefault();
        onArm(towers[idx]!, true, false);
        return;
      }
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setCursor(c => nextSlot(map.slots, c, e.key as Arrow));
    } else if (e.key === 'Enter' || e.key === ' ') {
      const targetSlot = cursor ?? map.slots.find(s => !occupied.has(s.id))?.id ?? map.slots[0]?.id ?? null;
      if (!targetSlot) return;
      e.preventDefault();
      if (cursor !== targetSlot) setCursor(targetSlot);
      const builtHere = view.towers.some(t => t.slotId === targetSlot);
      if (armed && !builtHere) {
        build(targetSlot, armed, true);
      } else {
        pickSlot(targetSlot);
        focusOverlay();
      }
    } else if ((e.key === 'Backspace' || e.key.toLowerCase() === 'z') && !e.altKey) {
      const undoTower = lastBuilt !== null ? view.towers.find(t => t.id === lastBuilt && t.undoable) : null;
      if (undoTower) {
        e.preventDefault();
        onUndo(undoTower.id);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      clear();
    }
  }, [towers, onArm, map.slots, cursor, occupied, view.towers, armed, build, pickSlot, focusOverlay, lastBuilt, onUndo, clear]);

  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);
  const activeBiome = r6 ? biomeForGrade(runGrade) : undefined;
  useEffect(() => {
    document.body.dataset.screen = 'battle';
    return () => { delete document.body.dataset.screen; };
  }, []);
  useEffect(() => {
    if (activeBiome) document.body.dataset.biome = activeBiome;
    else delete document.body.dataset.biome;
    return () => { delete document.body.dataset.biome; };
  }, [activeBiome]);
  useEffect(() => {
    if (view.phase === 'GAME_OVER') {
      const t = setTimeout(() => onExit('over'), 900);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [view.phase, onExit]);

  const practiceDone = !!practice && view.completedWave >= 1;
  useEffect(() => {
    if (practiceDone) controller.stop();
  }, [practiceDone, controller]);
  const coach = practice ? practiceCoach(view, selection) : null;
  const coachLine = (at: NonNullable<typeof coach>['at']) =>
    coach?.at === at ? <p className={css.coach} role="status">{coach.text}</p> : null;
  const mark = practice ? null : currentCoach(view, coachDone);
  const skip = practice && !practiceDone ? (
    <Button variant="ghost" className={css.skipPractice} onClick={() => practice.onFinish('home')}>
      연습 건너뛰기
    </Button>
  ) : null;

  const onAnswer = useCallback((choice: OptionId) => {
    if (!view.question) return;
    const key = document.querySelector<HTMLElement>(`[data-option-id="${choice}"]`)?.getBoundingClientRect();
    answerFrom.current = key ? { x: key.left + key.width / 2, y: key.top + key.height / 2 } : null;
    controller.dispatch({ type: 'answer', encounterId: view.question.encounterId, choice });
  }, [controller, view.question]);
  const onSkip = useCallback(() => {
    if (view.question) controller.dispatch({ type: 'skip', encounterId: view.question.encounterId });
  }, [controller, view.question]);
  const onNext = useCallback(() => {
    if (view.question) controller.dispatch({ type: 'next', encounterId: view.question.encounterId });
  }, [controller, view.question]);

  const towerResult = useCallback((r: ReturnType<RunController['dispatch']>, need?: number) => {
    if (r.ok) setFlash(null);
    else showFlash(commandErrorText(r.error, need !== undefined ? { need } : undefined), selectedTower?.slotId ?? null);
    return r.ok;
  }, [showFlash, selectedTower?.slotId]);
  const onUpgrade = useCallback(() => {
    if (!selectedTower) return;
    const cost = upgradeCost(b, selectedTower.type, selectedTower.level);
    towerResult(controller.dispatch(upgradeCommand(selectedTower.id)), cost !== null ? cost - controller.state.gold : undefined);
  }, [selectedTower, b, controller, towerResult]);
  const onEvolve = useCallback(() => {
    if (!selectedTower) return;
    if (!trading && lock) { showFlash(lock, selectedTower.slotId); return; }
    setEvolveOpen(true);
  }, [selectedTower, trading, lock, showFlash]);
  const onChooseForm = (form: FormId) => {
    if (!selectedTower) return;
    const cost = upgradeCost(b, selectedTower.type, selectedTower.level);
    if (towerResult(controller.dispatch(upgradeCommand(selectedTower.id, form)), cost !== null ? cost - controller.state.gold : undefined)) {
      fxSeq.current += 1;
      setPillar({ id: fxSeq.current, slotId: selectedTower.slotId });
      setEvolveOpen(false);
      setSelection(s => ({ ...s, previewBranch: null }));
      focusOverlay();
    }
  };

  useEffect(() => {
    if (paused || evolveOpen || recruitOpen) return;
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        const undoTower = lastBuilt !== null ? view.towers.find(t => t.id === lastBuilt && t.undoable) : null;
        if (undoTower) {
          e.preventDefault();
          onUndo(undoTower.id);
        }
        return;
      }
      if (e.ctrlKey || e.metaKey) return;
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        fullscreen.toggle();
        return;
      }
      if (view.phase === 'BUILD') {
        const idx = ['1', '2', '3', '4', '5', '6'].indexOf(e.key);
        if (idx >= 0 && towers[idx] && !target?.closest('[data-keyscope="field"]')) {
          e.preventDefault();
          onArm(towers[idx]!, true, false);
          return;
        }
        if ((e.key === 'Backspace' || e.key.toLowerCase() === 'z') && !target?.closest('[data-keyscope="field"]')) {
          const undoTower = lastBuilt !== null ? view.towers.find(t => t.id === lastBuilt && t.undoable) : null;
          if (undoTower) {
            e.preventDefault();
            onUndo(undoTower.id);
          }
        }
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [paused, evolveOpen, recruitOpen, view.phase, view.towers, towers, lastBuilt, onArm, onUndo, fullscreen]);

  const onSell = useCallback(() => {
    if (!selectedTower) return;
    if (towerResult(controller.dispatch({ type: 'sell', towerId: selectedTower.id }))) {
      clear();
      refocusField();
    }
  }, [selectedTower, controller, towerResult, clear, refocusField]);
  const onPause = useCallback(() => controller.pause('USER'), [controller]);
  const onPillarDone = useCallback((id: number) => setPillar(p => (p?.id === id ? null : p)), []);
  const onOverlayBuild = useCallback((slotId: string, type: TowerId) => { build(slotId, type, false); }, [build]);
  const onOverlayPreview = useCallback((type: TowerId | null) => setSelection(s => (s.slotId ? { ...s, previewType: type } : s)), []);
  const onOverlayClose = useCallback(() => {
    clear();
    fieldRef.current?.querySelector<HTMLElement>('[role="application"]')?.focus();
  }, [clear]);
  const onCoinFlightDone = useCallback((id: number) => setFlights(f => f.filter(x => x.id !== id)), []);
  const onBandDone = useCallback(() => setBand(x => (x ? null : x)), []);
  const onStart = () => {
    if (view.towers.length === 0 && !confirmEmpty) {
      setConfirmEmpty(true);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-cancel-empty]')?.focus());
      return;
    }
    setConfirmEmpty(false);
    const r = controller.dispatch({ type: 'startBattle' });
    if (!r.ok) showFlash(commandErrorText(r.error));
    else {
      setFlash(null);
      setLastBuilt(null);
      clear();
      setCoachDone(d => markCoachDone(d, 'start'));
    }
  };

  const compact = isV9 ? battleFit.compactRail : layout.compactRail;
  const hasPillarContext = isV9 ? (battleFit.arrangement === '1A' || battleFit.arrangement === '2') : layout.mode === 'R';
  const detail = selectedTower ? (() => {
    const form = towerForm(selectedTower);
    const cost = upgradeCost(b, selectedTower.type, selectedTower.level);
    const evolving = evolutionChoices(b, selectedTower) !== null;
    const preview = previewForm(b, selectedTower, selection.previewBranch);
    const next = cost === null ? null : evolving ? (preview ? { level: selectedTower.level + 1, form: preview } : null) : { level: selectedTower.level + 1, form };
    return <TowerDetail balance={b} type={selectedTower.type} level={selectedTower.level} form={form} icons={icons} next={next} compact={compact} />;
  })() : selection.previewType ? (
    <TowerDetail balance={b} type={selection.previewType} level={1} form="base" icons={icons} compact={compact} />
  ) : null;

  const between = view.phase === 'PREP_QUIZ' || view.phase === 'BUILD' || view.phase === 'WAVE_WRAPUP';
  const nextWave = Math.max(1, view.wave + (view.phase === 'WAVE_WRAPUP' || (r6 && view.phase === 'BATTLE') ? 1 : 0));
  const st = controller.state;
  const seed = st.config.seed;
  const r6Preview = useMemo(() => r6Runtime ? r6Forecast(r6Runtime, map.id, seed, nextWave) : null, [r6Runtime, map.id, seed, nextWave]);
  const forecast = useMemo(() => b.r6 ? null : wavePreview(b, map.id, nextWave), [b, map.id, nextWave]);
  const canHitAir = (type: TowerId) => recruitCardInfo(b, type).air === true;
  const warning = forecast ? forecastWarning(b, forecast, canHitAir, towers, view.towers) : null;
  const remaining = remainingEnemies(st);
  const tools = r6 && !camera.projected && selectedTower && !evolveOpen ? (
    <TowerTools key={selectedTower.id} tower={selectedTower} balance={b} gold={view.gold} dock
      onUpgrade={onUpgrade} onEvolve={onEvolve} onSell={onSell} onUndo={onUndo} />
  ) : null;

  const nextUnlock = nextTowerUnlock(b, view.completedWave, st.config.availableTowers, towers);
  const nextDraft = nextUnlock?.wave ?? b.draft.afterWaves.find(w => w > view.completedWave);
  const canGrow = towers.length < b.draft.maxOwned && st.config.availableTowers.some(t => !towers.includes(t));
  const locked = canGrow && nextDraft !== undefined && !view.draft ? `${nextDraft}웨이브를 마치면 새 타워` : null;

  const renderArmory = (variant: 'rail' | 'strip', r6Layout?: ArmoryR6Layout) => (
    <DevProfiler id="Armory">
      <Armory
        balance={b}
        towers={towers}
        gold={view.gold}
        armed={armed}
        icons={icons}
        variant={variant}
        r6Layout={r6Layout}
        compact={variant === 'rail' && compact}
        fresh={freshBurst.fresh}
        locked={locked}
        lockedWave={locked ? nextDraft ?? null : null}
        lockedType={nextUnlock?.type ?? null}
        hotkeyActive={view.phase === 'BUILD' || fieldFocused}
        onArm={onArm}
        onPress={beginDrag}
        takeClick={takeClick}
      />
    </DevProfiler>
  );

  const pickFromList = useCallback((slotId: string) => {
    pickSlot(slotId);
    focusOverlay();
  }, [pickSlot, focusOverlay]);
  const slotList = (
    <SlotList
      ctx={controller.ctx}
      view={view}
      towers={towers}
      onPick={pickFromList}
      selectedSlotId={selection.slotId ?? selectedTower?.slotId ?? null}
    />
  );

  const r6ForecastNode = (forecastVariant: ForecastVariant, compactPreview = false) => r6Preview ? (
    <R6WaveForecast
      preview={r6Preview}
      wave={nextWave}
      airGap={r6Preview.traits.includes('traits/flying') && !towers.some(canHitAir)}
      owned={towers}
      icons={icons}
      compact={compactPreview}
      variant={forecastVariant}
      onArm={onArm}
      onPathPreview={setPathPreview}
    />
  ) : null;

  const legacyContextBody: ReactNode = detail ? <>{detail}{tools}</> : (between && forecast
    ? <WaveForecast balance={b} preview={forecast} urlOf={urlOf} icons={icons} warning={warning} compact={compact || layout.mode === 'S'} />
    : view.phase === 'BATTLE' ? <Remaining count={remaining} /> : null);

  const isBuildSeam = isV9 ? (battleFit.arrangement === '1A' || battleFit.arrangement === '2' || battleFit.arrangement === 'T-P') : layout.mode === 'R';
  const seamClass = isBuildSeam ? css.seamR : css.stack;
  const phase: PhaseTag = view.question?.wrapup || view.phase === 'WAVE_WRAPUP'
    ? PHASE_WRAPUP
    : view.phase === 'PREP_QUIZ' ? PHASE_PREP
      : view.milestoneWave ? PHASE_BOSS : PHASE_BATTLE;
  const placeNote = mark === 'place' && !hasSelection && !armed && !dragging;
  const buildHint = practice
    ? (coach?.at === 'start' ? coach.text : null)
    : mark === 'place' ? null : mark ? COACH_TEXT[mark] : view.wave <= HINT_WAVES ? (view.towers.length === 0 ? COACH_TEXT.place : READY_HINT) : null;
  const nextFoes: PreviewFoe[] = forecast ? [...(forecast.bossFoe ? [forecast.bossFoe] : []), ...forecast.kinds] : [];

  const qVariant: 'seam' | 'wide' | 'narrow' = isV9
    ? (battleFit.arrangement === '1A' || battleFit.arrangement === '2'
        ? 'seam'
        : battleFit.arrangement === 'T-P'
          ? 'wide'
          : 'narrow')
    : (legacyShortLandscape ? 'narrow' : layout.mode === 'R' ? 'seam' : layout.wideQuestion ? 'wide' : 'narrow');
  const qStackedHeader = isV9
    ? (battleFit.mobilePortrait || battleFit.mobileLandscape || battleFit.desktopSplit)
    : (!legacyShortLandscape && layout.mode !== 'R' && !layout.wideQuestion);
  const qForceCols: 1 | undefined = isV9 && battleFit.desktopSplit ? 1 : undefined;

  const bottom = practiceDone ? (
    <Card as="section" float className={`${css.build} ${seamClass}`} data-r6={isV9 || undefined} aria-label="연습 끝">
      <div className={css.buildMain}>
        <h2 className={css.buildTitle}>연습을 마쳤어요</h2>
        <p className={css.buildHint}>성문이 다시 가득 찼어요. 이제 새 게임에서 성문을 지켜요.</p>
      </div>
      <div className={css.buildSide}>
        <Button variant="primary" size="lg" block onClick={() => practice.onFinish('new')}>새 게임 시작</Button>
        <Button variant="secondary" block onClick={() => practice.onFinish('again')}>연습 다시 하기</Button>
      </div>
    </Card>
  ) : view.phase === 'BUILD' ? (
    <Card as="section" float className={`${css.build} ${seamClass}`} data-r6={isV9 || undefined} aria-label="전투 준비">
      <div className={css.buildMain}>
        <h2 className={css.buildTitle} data-boss={view.milestoneWave || undefined}>
          <span className={css.buildEmblem} aria-hidden="true"><BattleIcon name={view.milestoneWave ? 'boss' : 'wave'} size={r6 ? 20 : 32} /></span>
          {view.wave}웨이브
          {view.milestoneWave && <span className={css.bossTag}>보스</span>}
        </h2>
        {r6Preview && r6Preview.species.length > 0 && !battleFit.mobileLandscape && (
          <div className={css.foeRow} data-r6 role="img" aria-label={`${NEXT_FOES} ${r6Preview.total}마리: ${r6Preview.species.map(sp => `${sp.name} ${sp.count}`).join(', ')}`}>
            <span className={css.foeLabel} aria-hidden="true">{NEXT_FOES}</span>
            {r6Preview.species.map(sp => (
              <span key={sp.id} className={css.foeChip} data-boss={sp.boss || undefined} aria-hidden="true">
                <span className={css.foeArt}><img src={speciesPortraitUrl(sp.id)} alt="" draggable={false} /></span>
                ×{sp.count}
              </span>
            ))}
          </div>
        )}
        {forecast && nextFoes.length > 0 && (
          <div className={css.foeRow} role="img" aria-label={`${NEXT_FOES} ${forecast.total}마리: ${nextFoes.map(f => `${ENEMY_NAME[f.kind]} ${f.count}`).join(', ')}`}>
            <span className={css.foeLabel} aria-hidden="true">{NEXT_FOES}</span>
            {nextFoes.map(f => {
              const src = foeIconUrl(b, f, urlOf, icons[`enemy.${f.kind}.0`]);
              return (
                <span key={f.kind} className={css.foeChip} data-boss={f.kind === 'boss' || undefined} aria-hidden="true">
                  <span className={css.foeArt}>{src && <img src={src} alt="" draggable={false} />}</span>
                  ×{f.count}
                </span>
              );
            })}
          </div>
        )}
        {buildHint && <p className={css.buildHint} role="status">{buildHint}</p>}
      </div>
      <div className={css.buildSide}>
        {confirmEmpty ? (
          <div className={css.confirm}>
            <p className={css.confirmText}>타워 없이 시작할까요?</p>
            <div className={css.confirmRow}>
              <Button variant="secondary" onClick={onStart}>시작</Button>
              <Button
                variant="secondary"
                data-cancel-empty
                onClick={() => { setConfirmEmpty(false); requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-label="전투 준비"] button')?.focus()); }}
              >
                취소
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="primary" size="lg" block onClick={onStart}>
            <BattleIcon name="play" size={18} />
            전투 시작
          </Button>
        )}
      </div>
    </Card>
  ) : view.question && !paused ? (
    <div className={css.questionWrap}>
      {coachLine('question')}
      <DevProfiler id="QuestionPanel">
        <QuestionPanel
          question={view.question}
          phase={phase}
          prep={view.question.label.startsWith('준비') ? view.prep : null}
          correctGold={view.stakes.correctGold}
          variant={qVariant}
          stackedHeader={qStackedHeader}
          keepTwoColumns={isV9 && battleFit.mobileLandscape}
          forceCols={qForceCols}
          r6={r6}
          streak={view.battleStreak}
          streakMax={b.burning.streak}
          burningSeconds={view.burningSecondsLeft}
          twoByTwoMinPx={isV9 && (battleFit.mobileLandscape || battleFit.arrangement === 'M-P-compact') ? 124 : DEFAULTS.layout.optionGrid.twoByTwoMinCellWidthPx}
          showKeyHints={showKeyHints}
          hotkeyActive={!fieldFocused && !paused && !evolveOpen && !recruitOpen}
          lastCorrectReview={view.lastCorrectReview}
          onAnswer={onAnswer}
          onSkip={onSkip}
          onNext={onNext}
        />
      </DevProfiler>
    </div>
  ) : view.phase === 'GAME_OVER' ? (
    <Card as="section" float className={`${css.build} ${css.stack}`} data-r6={isV9 || undefined}>
      <h2 className={css.buildTitle}>{view.endReason === 'DEFEAT' ? '성문이 무너졌어요' : '이번 판을 마쳤어요'}</h2>
    </Card>
  ) : null;

  const onRecruit = (type: TowerId) => {
    const r = controller.dispatch(recruitCommand(type));
    if (!r.ok) showFlash(commandErrorText(r.error));
  };
  const onRelic = (relic: string) => {
    const r = controller.dispatch(relicCommand(relic));
    if (!r.ok) showFlash(commandErrorText(r.error));
  };

  const bossWave = band?.boss && band.kind === 'start' ? band.wave : null;
  const bossArt = useMemo(() => {
    if (bossWave === null) return undefined;
    if (r6) {
      const species = r6Runtime ? r6Forecast(r6Runtime, map.id, seed, bossWave).species.find(sp => sp.boss) : undefined;
      return species ? speciesPortraitUrl(species.id) : undefined;
    }
    const foe = wavePreview(b, map.id, bossWave).bossFoe;
    return foe ? foeIconUrl(b, foe, urlOf, icons['enemy.boss.0']) : icons['enemy.boss.0'];
  }, [bossWave, r6, r6Runtime, map.id, seed, b, urlOf, icons]);

  const field = (
    <div
      ref={fieldRef}
      className={`${css.field} ${!isV9 && layout.fieldBleed ? css.bleed : ''}`}
      style={{ width: mapW, height: mapH, ...(!isV9 && layout.fieldBleed ? { marginInline: -layout.pad } : {}) }}
    >
      <PhaserBattlefield
        bridge={bridge}
        width={mapW}
        height={mapH}
        layoutTrigger={magnify ? (selection.slotId ?? (selection.towerId !== null ? String(selection.towerId) : null)) : null}
        label={`전장: 웨이브 ${view.wave}, 성문 ${view.gateHp}/${view.gateMaxHp}, 타워 ${view.towers.length}개`}
        hintId="field-keys"
        onKeyDown={onFieldKey}
        onFocus={onFieldFocus}
        onBlur={onFieldBlur}
      />
      <p id="field-keys" className="sr-only">{FIELD_KEY_HINT}</p>
      <p className="sr-only" aria-live="polite">
        {keyboardSlotId
          ? `${slotDescription(controller.ctx, view, keyboardSlotId)} · ${
              occupied.has(keyboardSlotId)
                ? '엔터로 강화·되돌리기 메뉴 열기'
                : armed
                  ? '엔터로 바로 설치'
                  : '엔터로 타워 고르기'
            }`
          : ''}
      </p>
      <div data-overlay>
        <FieldOverlay
          balance={b}
          map={map}
          towers={towers}
          built={view.towers}
          gold={view.gold}
          icons={icons}
          boxW={mapW}
          boxH={mapH}
          camera={camera}
          slotId={trading || selection.slotId === null ? selection.slotId : null}
          tower={evolveOpen || (r6 && hasPillarContext && !camera.projected) ? null : selectedTower}
          flash={flash}
          pillar={pillar}
          onPillarDone={onPillarDone}
          avoidTopLeft={magnify}
          avoidBottom={coach?.at === 'field'}
          onBuild={onOverlayBuild}
          onPreview={onOverlayPreview}
          onUpgrade={onUpgrade}
          onEvolve={onEvolve}
          onSell={onSell}
          undo={lastBuilt !== null && (!r6 || !selectedTower) ? view.towers.find(t => t.id === lastBuilt) ?? null : null}
          onUndo={onUndo}
          onClose={onOverlayClose}
        />
      </div>
      {band && (
        <WaveBand key={band.id} wave={band.wave} boss={band.boss} kind={band.kind} gold={band.gold} bossArt={bossArt} onDone={onBandDone} />
      )}
      {r6 && gateFlash > 0 && (
        <span key={gateFlash} className={css.gateFlash} aria-hidden="true" onAnimationEnd={() => setGateFlash(f => (f === gateFlash ? 0 : f))} />
      )}
      <div className="sr-only" aria-live="polite">
        {view.notices.map(n => <p key={n.id}>{spoken(n)}</p>)}
      </div>
      {magnify && (
        <Button variant="secondary" className={css.fullMap} onClick={clear}>
          전체 지도
        </Button>
      )}
      {coach?.at === 'field' && <div className={css.coachField}>{coachLine('field')}</div>}
      {placeNote && (
        <div className={sideDock ? css.noteNearRail : css.coachField}>
          <p className={css.coach} role="status">{COACH_TEXT.place}</p>
        </div>
      )}
    </div>
  );

  const safePad = (px: number) =>
    `max(${px}px, env(safe-area-inset-top, 0px)) max(${px}px, env(safe-area-inset-right, 0px)) max(${px}px, env(safe-area-inset-bottom, 0px)) max(${px}px, env(safe-area-inset-left, 0px))`;

  const mainStyle: CSSProperties = isV9
    ? ({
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
      } as CSSProperties)
    : sideDock
      ? ({
          padding: safePad(legacyShortLandscape ? 8 : layout.pad),
          '--map-w': `${boardWidth}px`,
          '--map-h': `${mapH}px`,
          '--rail-w': `${layout.railW}px`,
          '--q-h': `${layout.q}px`,
        } as CSSProperties)
      : { padding: safePad(layout.pad) };

  const themeLabel = r6 ? mapThemeLabel(Math.max(1, view.wave), runGrade) : null;
  const runBiome = r6 ? biomeForGrade(runGrade) : undefined;
  let affordMask = 0;
  if (r6) {
    for (let i = 0; i < towers.length; i++) {
      if (view.gold >= buildCost(b, towers[i]!)) affordMask |= 1 << i;
    }
  }
  const affordableTowers = useMemo(() => {
    if (!r6 || affordMask === 0) return EMPTY_AFFORDABLE;
    const list: { readonly name: string; readonly cost: number }[] = [];
    for (let i = 0; i < towers.length; i++) {
      if ((affordMask & (1 << i)) !== 0) {
        const t = towers[i]!;
        list.push({ name: battleTowerName(b, t), cost: buildCost(b, t) });
      }
    }
    return list;
  }, [r6, towers, b, affordMask]);

  const nextBossWave = Math.ceil(Math.max(1, view.wave) / 5) * 5;
  const milestoneTipData: TooltipData | null = r6
    ? {
        id: 'pillar-milestone',
        title: nextUnlock
          ? `다음 해금 · ${nextUnlock.wave}웨이브`
          : '모든 타워 해금 완료',
        badge: view.milestoneWave ? '보스 웨이브' : `${nextBossWave}W 보스`,
        icon: view.milestoneWave ? 'boss' : nextUnlock ? 'lock' : 'check',
        accent: view.milestoneWave ? 'danger' : 'brass',
        body: nextUnlock
          ? `${nextUnlock.wave}웨이브를 막아내면 '${battleTowerName(b, nextUnlock.type)}' (${battleTowerRole(b, nextUnlock.type)})가 열려요.`
          : '여섯 종류의 모든 타워를 사용할 수 있어요.',
        footer: view.milestoneWave
          ? '이번 웨이브 보스를 막아내면 큰 보상을 받아요!'
          : `${nextBossWave}웨이브마다 강력한 보스가 등장합니다.`,
      }
    : null;
  const { props: milestoneTipProps } = useGameTooltipHandlers(milestoneTipData, { allowTap: true });

  const renderHud = (layoutVariant?: HudLayoutVariant) => (
    <DevProfiler id="Hud">
      <Hud
        view={view}
        burning={b.burning}
        relicInfo={b}
        icons={icons}
        mode={isV9 ? battleFit.mode : layout.mode}
        compactRail={compact}
        layoutVariant={layoutVariant}
        goldRef={goldRef}
        reducedMotion={reducedMotion}
        bestWave={bestWave}
        r6={r6}
        remaining={remaining}
        biome={runBiome}
        biomeLabel={themeLabel?.biomeShort}
        biomeTitle={themeLabel?.biomeName}
        phaseBadge={themeLabel?.chapterBadge}
        phaseId={themeLabel?.phaseId}
        phaseIndex={themeLabel?.phaseIndex}
        affordableTowers={affordableTowers}
        nextCorrectGold={view.stakes.correctGold}
        lightTheme={lightTheme}
        soundOn={soundOn}
        fullscreenSupported={fullscreen.supported}
        isFullscreen={fullscreen.active}
        onToggleFullscreen={fullscreen.toggle}
        onSound={onSound}
        {...(onToggleTheme ? { onToggleTheme } : {})}
        onPause={onPause}
      />
    </DevProfiler>
  );

  const mobileLegacyContext = !isV9 && !practiceDone && legacyContextBody && view.phase !== 'BATTLE' ? (
    <Card className={css.contextS} data-covered={(!layout.wideQuestion && !!view.question?.feedback && view.question.feedback.result !== 'correct') || undefined}>
      {legacyContextBody}
      <RelicStrip balance={b} relics={view.relics} icons={icons} variant="icons" size={20} max={6} labeled />
    </Card>
  ) : null;

  const isTP = isV9 && battleFit.arrangement === 'T-P';

  return (
    <DevProfiler id="GameScreen">
    <BattlePortraits.Provider value={portraits}>
      <GameTooltipProvider>
        <main
        className={`r04-panel-colors ${css.screen} ${isV9 ? css.v9Root : (sideDock ? css.modeR : css.modeS)}`}
        style={mainStyle}
        data-r6={r6 || undefined}
        data-grade={runGrade}
        data-biome={r6 ? biomeForGrade(runGrade) : undefined}
        data-arrangement={isV9 ? battleFit.arrangement : undefined}
        data-fit-battle={fitBattle || undefined}
        data-short-landscape={(isV9 ? battleFit.mobileLandscape : legacyShortLandscape) || undefined}
        inert={paused || evolveOpen || recruitOpen}
      >
        <h1 className="sr-only">어휘력 타워 디펜스 · {runGrade}학년 · {Math.max(1, view.wave)}웨이브</h1>

        {isV9 ? (
          battleFit.arrangement === '1A' || battleFit.arrangement === '2' ? (
            <div className={css.v9DeskWrap}>
              <div className={css.fieldTrack}>
                <div className={css.fieldFrame}>{field}</div>
              </div>
              <div className={css.v9Bottom}>{bottom}</div>
              <aside aria-label="타워 관리" className={css.v9Pillar}>
                {renderHud('pillar')}
                {!practiceDone && (
                  <div className={css.sockets}>
                    {renderArmory('rail', 'grid-2x3')}
                    {coachLine('panel')}
                  </div>
                )}
                {!practiceDone && <div className={css.slotDock}>{slotList}</div>}
                <div className={css.v9PillarContext} tabIndex={0} data-context data-forecast={!detail || undefined}>
                  {skip}
                  {!practiceDone && (detail ? <>{detail}{tools}</> : r6ForecastNode('pillar', battleFit.compactRail))}
                </div>
                {!practiceDone && (
                  <div className={css.v9MilestoneBar} data-boss={view.milestoneWave || undefined} {...milestoneTipProps}>
                    <span className={css.milestoneLeft}>
                      <span className={css.milestoneDot} data-done={!nextUnlock || undefined} aria-hidden="true" />
                      <span className={css.milestoneText}>
                        {nextUnlock
                          ? `다음 해금 · ${nextUnlock.wave}W ${battleTowerName(b, nextUnlock.type)}`
                          : `타워 ${towers.length}/6 해금 완료`}
                      </span>
                    </span>
                    <span className={css.milestoneBoss} data-now={view.milestoneWave || undefined}>
                      {view.milestoneWave ? '보스 웨이브!' : `보스 ${nextBossWave}W`}
                    </span>
                  </div>
                )}
              </aside>
            </div>
          ) : battleFit.arrangement === '3' ? (
            <div className={css.v9SplitWrap}>
              <div className={css.fieldTrack}>
                <div className={css.fieldFrame}>{field}</div>
              </div>
              <aside aria-label="타워 관리" className={css.v9SplitCol}>
                {renderHud('compact-col')}
                <div className={css.v9SplitQuiz}>
                  {view.phase === 'BUILD' && !practiceDone && detail ? (
                    <div className={css.v9SplitBuildStack}>
                      {detail}
                      {tools}
                      {bottom}
                    </div>
                  ) : bottom}
                </div>
                {!practiceDone && (
                  <div className={css.v9SplitDock}>
                    {renderArmory('strip', 'dock')}
                    {r6ForecastNode('micro', true)}
                  </div>
                )}
                {!practiceDone && <div className={css.slotDock}>{slotList}</div>}
                {skip && <div className={css.phoneExtras}>{skip}</div>}
              </aside>
            </div>
          ) : battleFit.arrangement === 'M-L' ? (
            <div className={css.v9MlWrap}>
              <div className={css.v9MlLeft}>
                <div className={css.fieldTrack}>
                  <div className={css.fieldFrame}>{field}</div>
                </div>
                {!practiceDone && (
                  <div className={css.v9MlDock}>
                    {renderArmory('strip', 'dock')}
                    {r6ForecastNode('micro', true)}
                  </div>
                )}
              </div>
              <aside aria-label="타워 관리" className={css.v9MlRight}>
                {renderHud('ml-compact')}
                <div className={css.v9SplitQuiz}>{bottom}</div>
                {skip && <div className={css.phoneExtras}>{skip}</div>}
              </aside>
            </div>
          ) : (
            <div className={css.v9StackWrap} data-arrangement={battleFit.arrangement}>
              <div className={css.v9StackHud}>{renderHud(isTP ? 'bar' : 'mobile-2tier')}</div>
              <div className={css.fieldTrack}>
                <div className={css.fieldFrame}>{field}</div>
              </div>
              {!practiceDone && (
                <div className={css.v9StackWave}>
                  {r6ForecastNode('strip', !isTP)}
                </div>
              )}
              {!practiceDone && (
                <div className={css.v9StackArmory}>
                  {renderArmory('strip', isTP ? 'strip-6' : battleFit.towerGridCols === 3 ? 'grid-3x2' : 'dock')}
                  {coachLine('panel')}
                </div>
              )}
              <div className={css.v9StackBottom}>{bottom}</div>
              {!practiceDone && skip && <div className={css.phoneExtras}>{skip}</div>}
            </div>
          )
        ) : sideDock ? (
          <>
            {field}
            <Card as="aside" material="board" pad="none" className={css.rail} style={{ height: layout.mapH }} aria-label="타워 관리">
              {renderHud()}
              {!practiceDone && (
                <div className={css.sockets}>
                  {renderArmory('rail')}
                  {coachLine('panel')}
                </div>
              )}
              {!practiceDone && <div className={css.slotDock}>{slotList}</div>}
              <Card className={css.context} tabIndex={0} data-context>
                {skip}
                {practiceDone ? null : legacyContextBody}
              </Card>
            </Card>
            <div className={css.bottom}>{bottom}</div>
          </>
        ) : (
          <>
            {renderHud()}
            {layout.portraitHint && <p className={css.hint}>세로로 돌리면 더 편해요.</p>}
            {field}
            {!practiceDone && (
              <div className={css.stripRow}>
                {renderArmory('strip')}
                {coachLine('panel')}
              </div>
            )}
            {bottom}
            {mobileLegacyContext}
            {!practiceDone && (
              <div className={css.phoneExtras}>
                {skip}
                {slotList}
              </div>
            )}
          </>
        )}
      </main>

      {flights.length > 0 && <CoinFlight flights={flights} onDone={onCoinFlightDone} />}
      {ghostType && (
        <div ref={ghostRef} className={css.ghost} aria-hidden="true">
          <BattleTowerPortrait type={ghostType} icons={icons} size={Math.max(44, Math.round(currentCell * 1.1))} />
        </div>
      )}
      {unlocked && !paused && (
        <TowerUnlockModal balance={b} tower={unlocked.tower} wave={unlocked.wave} owned={towers} icons={icons}
          onClose={() => { setUnlocked(null); refocusField(); }} />
      )}
      {recruitChoices && (
        <RecruitCard balance={b} choices={recruitChoices} icons={icons} compact={layout.mode === 'S' && !layout.wideQuestion} onPick={onRecruit} />
      )}
      {relicChoices && (
        <RelicCard key={view.relicOffer?.wave} wave={view.relicOffer?.wave} balance={b} choices={relicChoices} icons={icons} compact={layout.mode === 'S' && !layout.wideQuestion} onPick={onRelic} />
      )}
      {evolveOpen && selectedTower && evolutionChoices(b, selectedTower) && (
        <EvolveCard
          balance={b}
          tower={selectedTower}
          gold={view.gold}
          icons={icons}
          lock={trading ? null : lock}
          compact={layout.mode === 'S' && !layout.wideQuestion}
          onPreview={form => setSelection(s => ({ ...s, previewBranch: previewMarker(b, selectedTower, form) }))}
          onChoose={onChooseForm}
          onClose={() => {
            setEvolveOpen(false);
            setSelection(s => ({ ...s, previewBranch: null }));
            focusOverlay();
          }}
        />
      )}
      {paused && view.phase !== 'GAME_OVER' && (
        <PauseOverlay
          reasons={view.pause}
          renderLost={view.renderLost}
          fontScale={fontScale}
          soundOn={soundOn}
          biome={r6 ? biomeForGrade(runGrade) : undefined}
          biomeLabel={r6 ? themeLabel?.biomeShort : undefined}
          difficultyLabel={practice ? '연습' : DIFFICULTY_COPY[controller.state.config.difficulty].label}
          summary={{
            wave: Math.max(1, view.wave),
            totalWaves: r6 && view.wave <= 20 ? 20 : undefined,
            gateHp: view.gateHp,
            gateMaxHp: view.gateMaxHp,
            gold: view.gold,
            correct: view.stats.correct,
          }}
          lightTheme={lightTheme}
          bgmVolume={bgmVolume ?? DEFAULTS.audio.bgmVolume}
          sfxVolume={sfxVolume ?? DEFAULTS.audio.sfxVolume}
          onResume={() => controller.resume()}
          onFont={onFont}
          onSound={onSound}
          {...(onToggleTheme ? { onToggleTheme } : {})}
          {...(onBgmVolume ? { onBgmVolume } : {})}
          {...(onSfxVolume ? { onSfxVolume } : {})}
          onQuit={() => {
            controller.resume();
            controller.dispatch({ type: 'quit' });
          }}
          onLeave={() => onExit('abandon')}
          restoreFocus={() => document.querySelector<HTMLElement>('main button[aria-label="일시정지"]')?.focus()}
        />
      )}
      </GameTooltipProvider>
    </BattlePortraits.Provider>
    </DevProfiler>
  );
}
