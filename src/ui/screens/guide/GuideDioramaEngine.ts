import { R6_TOWERS, type EntityId } from '../../../contracts/balanceV2';
import { evolutionAt } from '../../../domain/r6Towers';
import { headDirection } from '../../../game/r6/manifest';
import { R6_MAP_SCALE, R6_MAP_SQUASH } from '../../../game/r6/mapProjection';
import { monster3dDir, type Monster3dDir } from '../../../game/r6/monsters3d';
import { BIOME_MONSTER_LINEUP, getDioramaStaticWorld, type DioramaGrade, type StageCoordMapper } from '../home/HomeDioramaEngine';
import {
  coveredPathCellsForSlot,
  createOverviewMapper,
  drawGate,
  drawMonsterSprite,
  drawPads,
  drawRangeOverlay,
  drawTerrainBase,
  drawTowerSprite,
  drawVfxFrame,
  EMPTY_SLOT_SET,
  ensureGuideAssets,
  ensureGuideBiomeResources,
  ensureGuideMonsters,
  ensureGuideTowerForms,
  FALLBACK_PROJECTION,
  getGuidePathCells,
  getGuideSlots,
  GUIDE_DEFAULT_SANDBOX_SLOT,
  GUIDE_FEATURED_SLOT_SET,
  GUIDE_FEATURED_SLOTS,
  hitTestGuideSlot,
  QUIZ_OCCUPIED_SET,
  ROLE_ACCENT,
  sampleWorldPath,
  SCRATCH_OCCUPIED_SET,
  setupCanvas,
  SPECIES_SHOWCASE_LINEUP,
  TICK_MS,
  type GuideAssets,
  type GuideFlowRenderOpts,
  type GuidePathCellInfo,
  type GuidePlacedTower,
  type GuideQuizMiniOpts,
  type GuideSandboxRenderOpts,
  type GuideSlotInfo,
  type GuideSpeciesShowcaseOpts,
} from './guideDioramaCore';

export {
  coveredPathCellsForSlot,
  ensureGuideAssets,
  ensureGuideBiomeResources,
  ensureGuideMonsters,
  ensureGuideTowerForms,
  getGuidePathCells,
  getGuideSlots,
  GUIDE_DEFAULT_SANDBOX_SLOT,
  GUIDE_FEATURED_SLOTS,
  hitTestGuideSlot,
  SPECIES_SHOWCASE_LINEUP,
  type DioramaGrade,
  type GuideAssets,
  type GuideFlowRenderOpts,
  type GuidePathCellInfo,
  type GuidePlacedTower,
  type GuideQuizMiniOpts,
  type GuideSandboxRenderOpts,
  type GuideSlotInfo,
  type GuideSpeciesShowcaseOpts,
  type StageCoordMapper,
};

// -----------------------------------------------------------------------------
// 1장 렌더러: 실전 4대 바이옴 4박 인터랙티브 전장
// -----------------------------------------------------------------------------
export function renderGuideFlowStage(
  canvas: HTMLCanvasElement,
  assets: GuideAssets,
  opts: GuideFlowRenderOpts,
): StageCoordMapper | null {
  const setup = setupCanvas(canvas, 640, 390);
  if (!setup) return null;
  const { ctx, cssW, cssH } = setup;
  const world = getDioramaStaticWorld();
  const mapper = createOverviewMapper(world, cssW, cssH, 'cover');

  drawTerrainBase(ctx, cssW, cssH, world, assets, mapper, opts.grade, opts.lightTheme, opts.timeMs, opts.highContrastMap);

  const activeTowers = opts.beat === 0 ? [] : opts.placedTowers;
  const occupied = SCRATCH_OCCUPIED_SET;
  occupied.clear();
  for (let i = 0; i < activeTowers.length; i++) occupied.add(activeTowers[i]!.slotId);
  const featured = opts.beat === 1 ? GUIDE_FEATURED_SLOT_SET : EMPTY_SLOT_SET;
  drawPads(
    ctx,
    mapper,
    opts.grade,
    opts.lightTheme,
    occupied,
    featured,
    null,
    opts.hoveredSlotId,
    opts.highContrastMap,
    opts.timeMs,
    opts.animate,
  );

  // 1단계(설치) 또는 호버 시 사거리 표시
  if (opts.beat === 1) {
    for (const tw of activeTowers) {
      const pos = world.slotMap.get(tw.slotId);
      if (!pos) continue;
      const rangeMilli = tw.type === 'cryo' ? 2000 : tw.type === 'mortar' ? 2400 : 2500;
      const covered = coveredPathCellsForSlot(tw.slotId, rangeMilli);
      drawRangeOverlay(ctx, mapper, pos.x, pos.y, rangeMilli, covered);
    }
  } else if (opts.hoveredSlotId) {
    const ht = activeTowers.find(t => t.slotId === opts.hoveredSlotId);
    const pos = ht ? world.slotMap.get(ht.slotId) : null;
    if (ht && pos) {
      const rangeMilli = ht.type === 'cryo' ? 2000 : ht.type === 'mortar' ? 2400 : 2500;
      drawRangeOverlay(ctx, mapper, pos.x, pos.y, rangeMilli, coveredPathCellsForSlot(ht.slotId, rangeMilli));
    }
  }

  // 0단계(준비): 길 입구 방향 표시
  if (opts.beat === 0) {
    const startPt = sampleWorldPath(world, 0.03);
    const nextPt = sampleWorldPath(world, 0.08);
    const pulse = opts.animate ? 0.5 + 0.5 * Math.sin(opts.timeMs * 0.006) : 0.7;
    ctx.save();
    ctx.strokeStyle = '#EAB04A';
    ctx.fillStyle = `rgba(234, 176, 74, ${0.22 + pulse * 0.16})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(startPt.x), mapper.toY(startPt.y), 20 * mapper.fitScale, 12 * mapper.fitScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(mapper.toX(startPt.x), mapper.toY(startPt.y));
    ctx.lineTo(mapper.toX(nextPt.x), mapper.toY(nextPt.y));
    ctx.stroke();
    ctx.restore();
  }

  // 2단계(전투): 실제 3D 적 행군
  const mLineup = BIOME_MONSTER_LINEUP[opts.grade];
  const cycleT = opts.animate ? ((opts.timeMs % 9000) / 9000) : 0.44;
  interface FlowEnemy {
    entityId: EntityId;
    boss: boolean;
    wx: number;
    wy: number;
    dir: Monster3dDir;
    cellProg: number;
    hpRatio: number;
    slowed: boolean;
    isHit: boolean;
  }
  const enemies: FlowEnemy[] = [];
  if (opts.beat === 2) {
    const specs: ReadonlyArray<{ idx: number; offset: number; span: number; boss: boolean }> = [
      { idx: 0, offset: 0.12, span: 0.68, boss: false },
      { idx: 1, offset: 0.24, span: 0.62, boss: false },
      { idx: 0, offset: 0.03, span: 0.65, boss: false },
      { idx: 2, offset: 0.0, span: 0.52, boss: true },
    ];
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i]!;
      const t01 = (sp.offset + cycleT * sp.span) % 0.88;
      const pt = sampleWorldPath(world, t01);
      const hpRatio = Math.max(0.22, 1 - t01 * (sp.boss ? 0.52 : 0.85));
      enemies.push({
        entityId: mLineup[sp.idx]!,
        boss: sp.boss,
        wx: pt.x,
        wy: pt.y,
        dir: monster3dDir(pt.dx, pt.dy, 'e'),
        cellProg: pt.cellProg,
        hpRatio,
        slowed: i === 1 && t01 > 0.25,
        isHit: i === 0 && opts.animate && ((opts.timeMs % 950) > 740),
      });
    }
  }

  // Y-Sort 렌더링 (성문 뒤 · 타워 · 3D 적 · 성문 앞)
  type QItem =
    | { y: number; kind: 'gateBack' }
    | { y: number; kind: 'gateFront' }
    | { y: number; kind: 'tower'; tw: GuidePlacedTower; wx: number; wy: number }
    | { y: number; kind: 'enemy'; e: FlowEnemy };

  const queue: QItem[] = [
    { y: assets.mapV2Meta.gatePlaneY - 0.5, kind: 'gateBack' },
    { y: assets.mapV2Meta.gatePlaneY + 18, kind: 'gateFront' },
  ];
  for (const tw of activeTowers) {
    const pos = world.slotMap.get(tw.slotId);
    if (pos) queue.push({ y: pos.y, kind: 'tower', tw, wx: pos.x, wy: pos.y });
  }
  for (const e of enemies) queue.push({ y: e.wy, kind: 'enemy', e });
  queue.sort((a, b) => a.y - b.y);

  const muzzles = new Map<string, { mx: number; my: number }>();
  const lead = enemies[0];
  const shotPhase = opts.animate ? ((opts.timeMs % 950) / 950) : 0.32;

  for (const item of queue) {
    if (item.kind === 'gateBack') {
      drawGate(ctx, assets, mapper, opts.lightTheme, 'back');
    } else if (item.kind === 'gateFront') {
      drawGate(ctx, assets, mapper, opts.lightTheme, 'front');
    } else if (item.kind === 'tower') {
      const target = lead;
      const dir = target
        ? headDirection(target.wx - item.wx, target.wy - item.wy, assets.projection ?? FALLBACK_PROJECTION)
        : 5;
      const deployAge = item.tw.placedAtMs > 0 ? Math.max(0, opts.timeMs - item.tw.placedAtMs) : -1;
      const attackAge = opts.beat === 2 ? shotPhase * 950 : 9999;
      const m = drawTowerSprite(
        ctx,
        assets,
        mapper,
        item.tw.type,
        item.tw.level,
        item.wx,
        item.wy,
        dir,
        deployAge,
        attackAge,
        opts.goldPulseMs > 0 && opts.timeMs - opts.goldPulseMs < 1100,
      );
      muzzles.set(item.tw.slotId, m);
    } else {
      const e = item.e;
      drawMonsterSprite(ctx, mapper, e.entityId, e.wx, e.wy, e.dir, e.cellProg, e.hpRatio, {
        boss: e.boss,
        slowed: e.slowed,
        isHit: e.isHit,
      });
    }
  }

  // 전투 빔 & 3D VFX
  if (opts.beat === 2 && lead) {
    for (const tw of activeTowers) {
      const m = muzzles.get(tw.slotId);
      if (!m) continue;
      if (tw.type === 'rail' && shotPhase < 0.35) {
        ctx.save();
        ctx.globalAlpha = 1 - shotPhase / 0.35;
        ctx.strokeStyle = '#45C7B3';
        ctx.lineWidth = 2.8 * mapper.fitScale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(mapper.toX(m.mx), mapper.toY(m.my));
        ctx.lineTo(mapper.toX(lead.wx), mapper.toY(lead.wy - 14));
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.1 * mapper.fitScale;
        ctx.stroke();
        ctx.restore();
        drawVfxFrame(ctx, assets, mapper, 'spark', lead.wx, lead.wy - 14, shotPhase / 0.35, 0.56);
      } else if (tw.type === 'cryo' && shotPhase < 0.45) {
        const p = shotPhase / 0.45;
        const pos = world.slotMap.get(tw.slotId);
        if (pos) {
          ctx.save();
          ctx.globalAlpha = 1 - p;
          ctx.strokeStyle = '#7DB8E8';
          ctx.lineWidth = 2.2 * mapper.fitScale;
          const r = (24 + p * 86) * mapper.fitScale;
          ctx.beginPath();
          ctx.ellipse(mapper.toX(pos.x), mapper.toY(pos.y), r, r * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      } else if (tw.type === 'mortar') {
        const ft = shotPhase;
        const px = m.mx + (lead.wx - m.mx) * ft;
        const py = m.my + (lead.wy - 8 - m.my) * ft - Math.sin(ft * Math.PI) * 44;
        ctx.save();
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(mapper.toX(px), mapper.toY(py), 4 * mapper.fitScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (ft > 0.8) {
          drawVfxFrame(ctx, assets, mapper, 'explosion', lead.wx, lead.wy - 6, (ft - 0.8) / 0.2, 0.62);
        }
      }
    }
  }

  // 배치 먼지 VFX
  for (const tw of activeTowers) {
    if (tw.placedAtMs <= 0) continue;
    const age = opts.timeMs - tw.placedAtMs;
    if (age >= 0 && age < 450) {
      const pos = world.slotMap.get(tw.slotId);
      if (pos) drawVfxFrame(ctx, assets, mapper, 'dust', pos.x, pos.y + 4, age / 450, 0.72);
    }
  }

  // 4단계(회복): 성문 회복 파동
  if (opts.beat === 3) {
    const gx = assets.mapV2Meta.gates[opts.lightTheme ? 'day' : 'dark']['1x'].front.worldX + 26;
    const gy = assets.mapV2Meta.gatePlaneY - 8;
    const waveP = opts.animate ? ((opts.timeMs % 1800) / 1800) : 0.45;
    ctx.save();
    ctx.strokeStyle = '#45C7B3';
    ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.85 - waveP * 0.65;
    const rx = (28 + waveP * 44) * mapper.fitScale;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(gx), mapper.toY(gy), rx, rx * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 전투 중 정답 골드 체험 팝업
  if (opts.goldPulseMs > 0) {
    const age = opts.timeMs - opts.goldPulseMs;
    if (age >= 0 && age < 1200) {
      const p = age / 1200;
      ctx.save();
      ctx.globalAlpha = 1 - p * 0.85;
      ctx.font = `800 ${Math.round(16 * Math.max(0.9, mapper.fitScale))}px "Paperlogy", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FCD34D';
      ctx.strokeStyle = '#1F1912';
      ctx.lineWidth = 3;
      const text = '+19골드';
      ctx.strokeText(text, cssW * 0.5, cssH * 0.24 - p * 26);
      ctx.fillText(text, cssW * 0.5, cssH * 0.24 - p * 26);
      ctx.restore();
    }
  }

  return mapper;
}

// -----------------------------------------------------------------------------
// 2장 렌더러: 문제 풀이 · 연속 정답 보너스 연동 미니 전장
// -----------------------------------------------------------------------------
export function renderGuideQuizMiniStage(
  canvas: HTMLCanvasElement,
  assets: GuideAssets,
  opts: GuideQuizMiniOpts,
): void {
  const setup = setupCanvas(canvas, 300, 170);
  if (!setup) return;
  const { ctx, cssW, cssH } = setup;
  const world = getDioramaStaticWorld();
  const focusPos = world.slotMap.get('garden_u-s12') ?? { x: 480, y: 286 };

  // s12 주변 클로즈업 크롭
  const zoom = Math.max(cssW / 290, cssH / 165);
  const mapper: StageCoordMapper = {
    toX: (wx: number) => (wx - focusPos.x) * zoom + cssW * 0.44,
    toY: (wy: number) => (wy - focusPos.y) * zoom + cssH * 0.62,
    fitScale: zoom,
  };

  drawTerrainBase(ctx, cssW, cssH, world, assets, mapper, opts.grade, opts.lightTheme, opts.timeMs, false);

  const speedMul = opts.boostTier === 2 ? 1.4 : opts.boostTier === 1 ? 1.25 : 1.0;
  const fireCycleMs = Math.round(920 / speedMul);
  const shotPhase = opts.animate ? ((opts.timeMs % fireCycleMs) / fireCycleMs) : 0.28;
  const t01 = opts.animate ? 0.46 + ((opts.timeMs % 4800) / 4800) * 0.18 : 0.54;
  const ep = sampleWorldPath(world, t01);
  const dir = headDirection(ep.x - focusPos.x, ep.y - focusPos.y, assets.projection ?? FALLBACK_PROJECTION);

  const mLineup = BIOME_MONSTER_LINEUP[opts.grade];
  const level = opts.boostTier === 2 ? 12 : opts.boostTier === 1 ? 6 : 1;

  // 발밑 패드
  drawPads(ctx, mapper, opts.grade, opts.lightTheme, QUIZ_OCCUPIED_SET, EMPTY_SLOT_SET, null, null, false, opts.timeMs, opts.animate);

  const items: Array<{ y: number; draw: () => void }> = [
    {
      y: ep.y,
      draw: () =>
        drawMonsterSprite(ctx, mapper, mLineup[0], ep.x, ep.y, monster3dDir(ep.dx, ep.dy, 'w'), ep.cellProg, 0.72, {
          isHit: shotPhase < 0.24,
        }),
    },
    {
      y: focusPos.y,
      draw: () => {
        const m = drawTowerSprite(
          ctx,
          assets,
          mapper,
          'rail',
          level,
          focusPos.x,
          focusPos.y,
          dir,
          -1,
          shotPhase * fireCycleMs,
          opts.boostTier > 0,
        );
        if (shotPhase < 0.32) {
          ctx.save();
          ctx.globalAlpha = 1 - shotPhase / 0.32;
          ctx.strokeStyle = opts.boostTier > 0 ? '#EAB04A' : '#45C7B3';
          ctx.lineWidth = (opts.boostTier === 2 ? 3.8 : 2.6) * Math.min(1.3, zoom);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(mapper.toX(m.mx), mapper.toY(m.my));
          ctx.lineTo(mapper.toX(ep.x), mapper.toY(ep.y - 14));
          ctx.stroke();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
          drawVfxFrame(ctx, assets, mapper, 'spark', ep.x, ep.y - 14, shotPhase / 0.32, 0.52);
        }
      },
    },
  ];
  items.sort((a, b) => a.y - b.y);
  for (const it of items) it.draw();

  if (opts.rewardFlashMs > 0) {
    const age = opts.timeMs - opts.rewardFlashMs;
    if (age >= 0 && age < 1000) {
      const p = age / 1000;
      ctx.save();
      ctx.globalAlpha = 1 - p * 0.85;
      ctx.font = '800 15px "Paperlogy", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#1F1912';
      ctx.lineWidth = 3;
      const msg = opts.boostTier > 0 ? '연속 가속 발동' : '+골드 획득';
      ctx.strokeText(msg, cssW * 0.5, cssH * 0.22 - p * 18);
      ctx.fillStyle = '#FCD34D';
      ctx.fillText(msg, cssW * 0.5, cssH * 0.22 - p * 18);
      ctx.restore();
    }
  }
}

// -----------------------------------------------------------------------------
// 3장 렌더러: 실전 맵 6종 타워 배치 · 20단계 진화 · 무기 I~IV 샌드박스
// -----------------------------------------------------------------------------
export function renderGuideTowerSandbox(
  canvas: HTMLCanvasElement,
  assets: GuideAssets,
  opts: GuideSandboxRenderOpts,
): StageCoordMapper | null {
  const setup = setupCanvas(canvas, 640, 360);
  if (!setup) return null;
  const { ctx, cssW, cssH } = setup;
  const world = getDioramaStaticWorld();
  const mapper = createOverviewMapper(world, cssW, cssH, 'cover');

  drawTerrainBase(ctx, cssW, cssH, world, assets, mapper, opts.grade, opts.lightTheme, opts.timeMs, opts.highContrastMap);

  const selectedPos = world.slotMap.get(opts.slotId) ?? world.slotMap.get(GUIDE_DEFAULT_SANDBOX_SLOT)!;
  const neighborSlotId = opts.towerId === 'bastion'
    ? (opts.slotId === 'garden_u-s12' ? 'garden_u-s08' : 'garden_u-s12')
    : null;
  const occupied = SCRATCH_OCCUPIED_SET;
  occupied.clear();
  occupied.add(opts.slotId);
  if (neighborSlotId) occupied.add(neighborSlotId);

  drawPads(
    ctx,
    mapper,
    opts.grade,
    opts.lightTheme,
    occupied,
    GUIDE_FEATURED_SLOT_SET,
    opts.slotId,
    opts.hoveredSlotId,
    opts.highContrastMap,
    opts.timeMs,
    opts.animate,
  );

  // 사거리 + 커버 길 칸
  const covered = coveredPathCellsForSlot(opts.slotId, opts.rangeMilli);
  const roleAccent = ROLE_ACCENT;
  drawRangeOverlay(
    ctx,
    mapper,
    selectedPos.x,
    selectedPos.y,
    opts.rangeMilli,
    covered,
    roleAccent[opts.towerId],
    'rgba(69, 199, 179, 0.13)',
    'rgba(234, 176, 74, 0.32)',
  );

  // 방벽 기지: 아군 지원 오라 링 추가 표시
  if (opts.towerId === 'bastion') {
    const auraMilli = opts.level >= 18 ? 2700 : opts.level >= 12 ? 2500 : opts.level >= 6 ? 2350 : 2200;
    const rx = (auraMilli / 1000) * 64 * R6_MAP_SCALE * mapper.fitScale;
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#EAB04A';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(selectedPos.x), mapper.toY(selectedPos.y), rx, rx * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 가상 표적 적들 (사거리 근처 경로를 통과)
  const targetEntity: EntityId = opts.towerId === 'hangar' ? 'elf-special-t1' : BIOME_MONSTER_LINEUP[opts.grade][0];
  const isFlying = opts.towerId === 'hangar';
  const cycle = opts.animate ? ((opts.timeMs % 5200) / 5200) : 0.42;
  const targets = [0, 0.08, 0.16].map((offset, idx) => {
    const t01 = (0.28 + cycle * 0.45 + offset) % 0.88;
    const pt = sampleWorldPath(world, t01);
    return {
      idx,
      wx: pt.x,
      wy: pt.y,
      dir: monster3dDir(pt.dx, pt.dy, 'e'),
      cellProg: pt.cellProg,
      hpRatio: Math.max(0.3, 0.92 - idx * 0.18),
    };
  });

  // 가장 가까운 표적 선택
  let mainTarget = targets[0]!;
  let bestD = Infinity;
  for (const t of targets) {
    const d = Math.hypot(t.wx - selectedPos.x, (t.wy - selectedPos.y) / R6_MAP_SQUASH);
    if (d < bestD) {
      bestD = d;
      mainTarget = t;
    }
  }

  const weaponTier = evolutionAt(opts.level).weapon; // 0..3
  const shotPhase = opts.animate ? ((opts.timeMs % 1050) / 1050) : 0.25;
  const dir = headDirection(mainTarget.wx - selectedPos.x, mainTarget.wy - selectedPos.y, assets.projection ?? FALLBACK_PROJECTION);

  type Q =
    | { y: number; kind: 'gateBack' }
    | { y: number; kind: 'gateFront' }
    | { y: number; kind: 'mainTower' }
    | { y: number; kind: 'neighborTower'; wx: number; wy: number }
    | { y: number; kind: 'target'; t: (typeof targets)[number] };

  const queue: Q[] = [
    { y: assets.mapV2Meta.gatePlaneY - 0.5, kind: 'gateBack' },
    { y: assets.mapV2Meta.gatePlaneY + 18, kind: 'gateFront' },
    { y: selectedPos.y, kind: 'mainTower' },
  ];
  if (neighborSlotId) {
    const np = world.slotMap.get(neighborSlotId);
    if (np) queue.push({ y: np.y, kind: 'neighborTower', wx: np.x, wy: np.y });
  }
  for (const t of targets) queue.push({ y: t.wy, kind: 'target', t });
  queue.sort((a, b) => a.y - b.y);

  let muzzle = { mx: selectedPos.x, my: selectedPos.y - 16 };
  const deployAge = opts.placedAtMs > 0 ? Math.max(0, opts.timeMs - opts.placedAtMs) : -1;

  for (const item of queue) {
    if (item.kind === 'gateBack') {
      drawGate(ctx, assets, mapper, opts.lightTheme, 'back');
    } else if (item.kind === 'gateFront') {
      drawGate(ctx, assets, mapper, opts.lightTheme, 'front');
    } else if (item.kind === 'neighborTower') {
      drawTowerSprite(ctx, assets, mapper, 'rail', 6, item.wx, item.wy, 5, -1, 9999, true);
    } else if (item.kind === 'mainTower') {
      muzzle = drawTowerSprite(
        ctx,
        assets,
        mapper,
        opts.towerId,
        opts.level,
        selectedPos.x,
        selectedPos.y,
        dir,
        deployAge,
        shotPhase * 1050,
        false,
      );
    } else {
      drawMonsterSprite(ctx, mapper, targetEntity, item.t.wx, item.t.wy, item.t.dir, item.t.cellProg, item.t.hpRatio, {
        flying: isFlying,
        slowed: opts.towerId === 'cryo',
        isHit: item.t === mainTarget && shotPhase < 0.25,
      });
    }
  }

  // 무기 단계(I~IV) 고유 공격 시각 효과
  if (opts.towerId === 'rail' && shotPhase < 0.36) {
    const alpha = 1 - shotPhase / 0.36;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = weaponTier === 3 ? '#FBBF24' : '#45C7B3';
    ctx.lineWidth = (2.4 + weaponTier * 0.7) * mapper.fitScale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mapper.toX(muzzle.mx), mapper.toY(muzzle.my));
    ctx.lineTo(mapper.toX(mainTarget.wx), mapper.toY(mainTarget.wy - 14));
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.2 * mapper.fitScale;
    ctx.stroke();
    ctx.restore();
    drawVfxFrame(ctx, assets, mapper, 'spark', mainTarget.wx, mainTarget.wy - 14, shotPhase / 0.36, 0.55 + weaponTier * 0.08);
  } else if (opts.towerId === 'mortar') {
    const ft = shotPhase;
    const px = muzzle.mx + (mainTarget.wx - muzzle.mx) * ft;
    const py = muzzle.my + (mainTarget.wy - 8 - muzzle.my) * ft - Math.sin(ft * Math.PI) * 52;
    ctx.save();
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(mapper.toX(px), mapper.toY(py), (4 + weaponTier * 0.5) * mapper.fitScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (ft > 0.72) {
      drawVfxFrame(ctx, assets, mapper, 'explosion', mainTarget.wx, mainTarget.wy - 6, (ft - 0.72) / 0.28, 0.58 + weaponTier * 0.12);
    }
  } else if (opts.towerId === 'cryo' && shotPhase < 0.55) {
    const p = shotPhase / 0.55;
    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.strokeStyle = '#7DB8E8';
    ctx.lineWidth = (2 + weaponTier * 0.5) * mapper.fitScale;
    const r = (24 + p * 96) * mapper.fitScale;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(selectedPos.x), mapper.toY(selectedPos.y), r, r * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else if (opts.towerId === 'prism' && shotPhase < 0.42) {
    const chainCount = Math.min(targets.length, weaponTier + 2);
    ctx.save();
    ctx.globalAlpha = 1 - shotPhase / 0.42;
    ctx.strokeStyle = weaponTier === 3 ? '#F59E0B' : '#C084FC';
    ctx.lineWidth = 2.6 * mapper.fitScale;
    ctx.beginPath();
    ctx.moveTo(mapper.toX(muzzle.mx), mapper.toY(muzzle.my));
    for (let i = 0; i < chainCount; i++) {
      const t = targets[i]!;
      ctx.lineTo(mapper.toX(t.wx), mapper.toY(t.wy - 14));
    }
    ctx.stroke();
    ctx.restore();
    drawVfxFrame(ctx, assets, mapper, 'prism', mainTarget.wx, mainTarget.wy - 14, shotPhase / 0.42, 0.62);
  } else if (opts.towerId === 'hangar') {
    const droneCount = weaponTier + 1;
    for (let i = 0; i < droneCount; i++) {
      const ang = (opts.animate ? opts.timeMs * 0.003 : 0.8) + (i * Math.PI * 2) / droneCount;
      const dx = mainTarget.wx + Math.cos(ang) * 28;
      const dy = mainTarget.wy - 22 + Math.sin(ang) * 14;
      ctx.save();
      ctx.fillStyle = '#7CC46E';
      ctx.strokeStyle = '#181410';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(mapper.toX(dx), mapper.toY(dy), 4.2 * mapper.fitScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (shotPhase < 0.3) {
        ctx.strokeStyle = '#A7F3D0';
        ctx.lineWidth = 1.4 * mapper.fitScale;
        ctx.beginPath();
        ctx.moveTo(mapper.toX(dx), mapper.toY(dy));
        ctx.lineTo(mapper.toX(mainTarget.wx), mapper.toY(mainTarget.wy - 16));
        ctx.stroke();
      }
      ctx.restore();
    }
  } else if (opts.towerId === 'bastion' && shotPhase < 0.5) {
    const p = shotPhase / 0.5;
    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.strokeStyle = '#EAB04A';
    ctx.lineWidth = 2.6 * mapper.fitScale;
    const r = (22 + p * 72) * mapper.fitScale;
    ctx.beginPath();
    ctx.ellipse(mapper.toX(selectedPos.x), mapper.toY(selectedPos.y), r, r * R6_MAP_SQUASH, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 배치/강화 착지 먼지 & 판매 환급 연출
  if (deployAge >= 0 && deployAge < 420) {
    drawVfxFrame(ctx, assets, mapper, 'dust', selectedPos.x, selectedPos.y + 4, deployAge / 420, 0.7);
  }
  if (opts.sellFlashMs > 0) {
    const age = opts.timeMs - opts.sellFlashMs;
    if (age >= 0 && age < 1100) {
      const p = age / 1100;
      ctx.save();
      ctx.globalAlpha = 1 - p * 0.85;
      ctx.font = '800 15px "Paperlogy", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#1F1912';
      ctx.lineWidth = 3;
      ctx.strokeText('60% 골드 환급', mapper.toX(selectedPos.x), mapper.toY(selectedPos.y - 36) - p * 22);
      ctx.fillStyle = '#FCD34D';
      ctx.fillText('60% 골드 환급', mapper.toX(selectedPos.x), mapper.toY(selectedPos.y - 36) - p * 22);
      ctx.restore();
    }
  }

  return mapper;
}

// -----------------------------------------------------------------------------
// 5장 렌더러: 적 종류 5종 × 3D 실물 보행 쇼케이스 (보병 · 특수 · 보스)
// -----------------------------------------------------------------------------
export function renderGuideSpeciesShowcase(
  canvas: HTMLCanvasElement,
  assets: GuideAssets,
  opts: GuideSpeciesShowcaseOpts,
): void {
  const setup = setupCanvas(canvas, 560, 176);
  if (!setup) return;
  const { ctx, cssW, cssH } = setup;
  const world = getDioramaStaticWorld();
  const centerPt = sampleWorldPath(world, 0.16);
  const zoom = Math.max(cssW / 320, cssH / 120);
  const mapper: StageCoordMapper = {
    toX: (wx: number) => (wx - centerPt.x) * zoom + cssW * 0.5,
    toY: (wy: number) => (wy - centerPt.y) * zoom + cssH * 0.62,
    fitScale: zoom,
  };

  drawTerrainBase(ctx, cssW, cssH, world, assets, mapper, opts.grade, opts.lightTheme, opts.timeMs, false);

  const lineup = SPECIES_SHOWCASE_LINEUP[opts.species];
  const walkProg = opts.animate ? (opts.timeMs / 1000) * 1.4 : 0.35;
  const slots: ReadonlyArray<{ idx: number; dx: number; dy: number; boss: boolean; flying: boolean; scaleMul: number }> = [
    { idx: 0, dx: -76, dy: 4, boss: false, flying: false, scaleMul: 1.12 },
    { idx: 1, dx: 0, dy: 0, boss: false, flying: opts.species === 'elf', scaleMul: 1.18 },
    { idx: 2, dx: 82, dy: 8, boss: true, flying: false, scaleMul: 1.05 },
  ];

  for (const s of slots) {
    const id = lineup[s.idx]!;
    const wx = centerPt.x + s.dx;
    const wy = centerPt.y + s.dy;
    const isFocused = opts.focusedIndex === s.idx;
    drawMonsterSprite(ctx, mapper, id, wx, wy, 'e', walkProg + s.idx * 0.3, 0, {
      boss: s.boss,
      flying: s.flying,
      spotlight: isFocused,
      scaleMul: s.scaleMul,
    });

    // 바위 거인 특수(재생 수정) 초록 재생 펄스
    if (opts.species === 'stone' && s.idx === 1) {
      const p = opts.animate ? ((opts.timeMs % 1600) / 1600) : 0.5;
      ctx.save();
      ctx.strokeStyle = '#45C7B3';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.85 - p * 0.7;
      const rr = (14 + p * 18) * zoom;
      ctx.beginPath();
      ctx.ellipse(mapper.toX(wx), mapper.toY(wy - 8), rr, rr * 0.56, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

export const ALL_R6_TOWER_IDS = R6_TOWERS;
export const GUIDE_TICK_MS = TICK_MS;
