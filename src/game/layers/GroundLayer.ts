import type Phaser from 'phaser';
import type { RunState } from '../../domain/types';
import { DEFAULTS } from '../../content';
import { composeGroundArt, drawGround, isTreeCell, slotBaseSprites } from '../art';
import { ASSETS, CELL_PX, TEX, WORLD_H, WORLD_W } from '../assets';
import { composeLayoutGround, padSprites, type PadSprite } from '../layoutGround';
import { claimedDecorations, layoutFor, resolvePlacements, steleOriginY, type MapLayout, type PlacedArt } from '../layouts';
import { PAD_FADE_MS, isPlacing, padAlpha } from './cues';
import { selectedCell } from './InputLayer';
import {
  gateLayerMeta,
  R6_AURA_KEY,
  R6_GATE_BACK_KEY,
  R6_GATE_FRONT_KEY,
  R6_GROUND_KEY,
  R6_MAP_FX_KEY,
  R6_PAD_KEY,
  type MapV2Meta,
  type R6BattleAssets,
  type TerrainTier,
} from '../r6/BattleAssets';
import { biomeForGrade, mapPhase, resolveRunGrade, type MapBiome } from '../r6/mapPhase';
import { projectField, projectFieldInto, R6_MAP_SQUASH, r6Overview, r6Pad } from '../r6/mapProjection';
import { isColorblind } from '../bridge';
import { PadBeacons } from '../r6/PadBeacons';
import { R6_COLORS, r6BattlePalette } from '../r6/manifest';
import {
  padBoundsOf,
  padIntersectsAnyEnemy,
  padOcclusionRatio,
  padSamplePoints,
  R6_PAD_OCCLUSION_THRESHOLD,
  R6_PAD_OUTLINE_COLOR,
  R6_PAD_OUTLINE_RADIUS_RATIO,
  writePadCornerSegments,
  type EnemyFootprint,
  type PadBounds,
  type PadCornerSegment,
  type PadSamplePoint,
} from '../r6/padOutline';
import { DEPTH, type LayerContext } from './shared';

/** deco.stele.r1 원화에서 비석 면 가운데의 세로 위치(원화 높이 대비, 면은 약 28~130/192px). */
const STELE_FACE_Y = 0.41;

const MAX_AURA_PARTICLES = 24;

const BIOME_BACKDROP: Record<'meadow' | 'river' | 'ochre' | 'snow', { day: number; dark: number }> = {
  meadow: { day: 0x84a664, dark: 0x1a2322 },
  river: { day: 0x649d96, dark: 0x152228 },
  ochre: { day: 0xb9935b, dark: 0x241d18 },
  snow: { day: 0xa8bed3, dark: 0x18202e },
};

/** 바이옴별 성문 석재 미세 색온도(야간은 전용 야간 렌더 텍스처를 쓰므로 최소 보정). */
const BIOME_GATE_TINT: Record<MapBiome, { day: number | null; dark: number | null }> = {
  meadow: { day: null, dark: null },
  river: { day: 0xf4fbfd, dark: 0xf2f8ff },
  ochre: { day: 0xfff3e2, dark: 0xfff5ea },
  snow: { day: 0xeef5ff, dark: 0xf0f6ff },
};

/** 16진 sRGB 두 색을 비율 t(0..1)로 보간한다. */
function lerpRgb(from: number, to: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(((from >> 16) & 0xff) + (((to >> 16) & 0xff) - ((from >> 16) & 0xff)) * k);
  const g = Math.round(((from >> 8) & 0xff) + (((to >> 8) & 0xff) - ((from >> 8) & 0xff)) * k);
  const b = Math.round((from & 0xff) + ((to & 0xff) - (from & 0xff)) * k);
  return (r << 16) | (g << 8) | b;
}

const BLEND_ADD = 1 as Phaser.BlendModes;

interface V7BiomeSpots {
  readonly lanternSpots?: ReadonlyArray<readonly [number, number]>;
  readonly waterSpots?: ReadonlyArray<{ readonly x: number; readonly y: number; readonly kind?: string }>;
}

type V7MapMetaExt = MapV2Meta & {
  readonly biomes?: Readonly<Partial<Record<MapBiome, V7BiomeSpots>>>;
};

/** 지면 층: 바닥 그림, 설치 받침(따로 세워 투명도를 바꾼다), 나무·바위·비석·성문 원화, 웨이브 무드 색층. */
export class GroundLayer {
  private readonly c: LayerContext;
  private readonly assets: R6BattleAssets | null;
  private mood?: Phaser.GameObjects.Rectangle;
  private moodWave = -1;
  private has = { gate: false, tree: false, stele: false, rock: false };
  /** 이번 지면을 배치표로 조립했으면 그 배치표. 없으면 기존 지면(되돌림 경로). */
  private layout: MapLayout | null = null;
  /** 지면에 굽지 않고 따로 세운 설치 받침(자리 id → 그림). 받침이 구운 지면에 섞인 경로(인수 지면·임시 그림)에서는 비어 있다. */
  private pads = new Map<string, Phaser.GameObjects.Image>();
  private padList: PadSprite[] = [];
  private activePad: string | null = null;
  private padOutlines: Phaser.GameObjects.Graphics | null = null;
  /** 빈 설치 칸 금빛 테두리(숨 쉬는 빛·반짝이). 텍스처를 못 만들면 null. */
  private padBeacons: PadBeacons | null = null;
  private r6Slots: Array<{ id: string; x: number; y: number; samples: readonly PadSamplePoint[]; bounds: PadBounds }> = [];
  private r6OutlinesActive = false;
  private readonly occupiedSlots = new Set<string>();
  private readonly focusSlots = new Set<string | null | undefined>();
  private readonly padBeaconOpts: {
    placing: boolean; reducedMotion: boolean; highContrast: boolean; colorblind: boolean; quality: number; biome: MapBiome;
  } = { placing: false, reducedMotion: false, highContrast: false, colorblind: false, quality: 0, biome: 'meadow' };
  private readonly tmpProj = { x: 0, y: 0 };
  private occupiedCount = -1;
  private occupiedSig = 0;
  private padOutlineAccumMs = 999;
  private readonly cornerBuf: PadCornerSegment[] = Array.from({ length: 12 }, () => ({ x1: 0, y1: 0, x2: 0, y2: 0, alpha: 0 }));
  private r6Backdrop: Phaser.GameObjects.Rectangle | null = null;
  private r6Ground: Phaser.GameObjects.Image | null = null;
  private r6HasOverviewCrop = false;
  private gateBack: Phaser.GameObjects.Image | null = null;
  private gateFront: Phaser.GameObjects.Image | null = null;
  private pathPreviewGfx: Phaser.GameObjects.Graphics | null = null;
  private lastPathPreview = false;
  private pathPreviewStaticSig = -1;
  private v7StaticSig = -1;
  private mapPathCells: ReadonlyArray<readonly [number, number]> = [];
  private auraPool: Array<{
    sprite: Phaser.GameObjects.Image;
    baseX: number;
    baseY: number;
    phase: number;
    speed: number;
  }> = [];
  private phaseWave = -1;
  private currentTintRgb = 0xffffff;
  private targetTintRgb = 0xffffff;
  private targetAuraCount = 0;
  private targetBossAlert = false;
  private r6Biome: MapBiome = 'meadow';
  private v7FxBuilt = false;
  private lastLeaks = -1;
  private leakPulseUntilMs = 0;
  private lanternPool: Array<{ sprite: Phaser.GameObjects.Image; phase: number; speed: number }> = [];
  private waterPool: Array<{ sprite: Phaser.GameObjects.Image; baseX: number; baseY: number; phase: number; waterfall: boolean }> = [];
  private portalVeils: Array<{ sprite: Phaser.GameObjects.Image; baseW: number; baseH: number; phase: number }> = [];

  constructor(c: LayerContext, assets: R6BattleAssets | null = null) {
    this.c = c;
    this.assets = assets;
  }

  /**
   * 인수된 성문·나무·비석·바위 원화가 있으면 지면에 굽지 않고 이미지로 세운다. 맵 배치표와 ART-R1 재료가 있으면 배치표로,
   * 아니면 바닥 재료(ART-002)로, 그것도 없으면 임시 그림으로 지면을 조립한다.
   */
  bake() {
    const { scene } = this.c;
    const map = this.c.bridge.controller.ctx.map;
    const t = scene.textures;
    this.has = { gate: t.exists('map.gate'), tree: t.exists('deco.tree'), stele: t.exists('deco.stele'), rock: t.exists('deco.rock') };
    if (t.exists(R6_GROUND_KEY) || t.exists(ASSETS.ground.key)) return;
    const layout = layoutFor(map.id);
    if (layout && composeLayoutGround(scene, map, layout)) { this.layout = layout; this.padList = padSprites(scene, map); return; }
    if (composeGroundArt(scene, map)) this.padList = slotBaseSprites(scene, map);
    else drawGround(scene, map, this.has);
  }

  build() {
    const { scene, bridge } = this.c;
    const map = bridge.controller.ctx.map;
    if (scene.textures.exists(R6_GROUND_KEY)) {
      const meta = this.assets?.mapMeta;
      this.r6HasOverviewCrop = Boolean(meta);
      const biome = biomeForGrade(resolveRunGrade(bridge.controller));
      this.r6Biome = biome;
      const bgHex = BIOME_BACKDROP[biome][bridge.lightTheme ? 'day' : 'dark'];
      if (this.c.projected) {
        this.r6Backdrop = scene.add.rectangle(0, 0, WORLD_W, WORLD_H, bgHex, 1)
          .setOrigin(0).setDepth(DEPTH.ground - 1);
      }
      const gx = meta ? r6Overview.x : 0;
      const gy = meta ? r6Overview.y : 0;
      const gw = meta ? r6Overview.width : WORLD_W;
      const gh = meta ? r6Overview.height : WORLD_H;
      this.r6Ground = scene.add.image(gx, gy, R6_GROUND_KEY).setOrigin(0).setDisplaySize(gw, gh).setDepth(DEPTH.ground);
      this.mapPathCells = map.pathCells;
      if (this.c.projected) {
        this.drawR6Directions(map.pathCells);
        this.pathPreviewGfx = scene.add.graphics().setDepth(DEPTH.r6Marks + 0.2).setName('r6:path-preview');
      }
      if (this.c.projected && scene.textures.exists(R6_PAD_KEY)) {
        this.padOutlines = scene.add.graphics().setDepth(DEPTH.r6Marks).setName('r6:pad-outlines');
        const radius = r6Pad.radius * R6_PAD_OUTLINE_RADIUS_RATIO;
        this.r6Slots = [];
        for (const slot of map.slots) {
          const p = projectField((slot.x + 0.5) * CELL_PX, (slot.y + 0.5) * CELL_PX);
          const pad = scene.add.image(p.x, p.y, R6_PAD_KEY, 0)
            .setDisplaySize(r6Pad.size[0]!, r6Pad.size[1]!)
            .setOrigin(r6Pad.pivot[0]! / r6Pad.size[0]!, r6Pad.pivot[1]! / r6Pad.size[1]!)
            .setDepth(DEPTH.ground + 0.3).setName(`r6:pad:${slot.id}`);
          this.pads.set(slot.id, pad);
          const samples = padSamplePoints(p.x, p.y, radius, R6_MAP_SQUASH);
          this.r6Slots.push({
            id: slot.id,
            x: p.x,
            y: p.y,
            samples,
            bounds: padBoundsOf(samples),
          });
        }
        const towerCosts = Object.values(bridge.controller.ctx.balance.towers).map(t => t.cost);
        this.padBeacons = PadBeacons.create(scene, this.r6Slots, {
          squash: R6_MAP_SQUASH,
          padRadius: r6Pad.radius,
          cheapestCost: towerCosts.length ? Math.min(...towerCosts) : 0,
        });
      }
      if (this.c.projected && meta) {
        const gMeta = gateLayerMeta(meta, bridge.lightTheme, this.assets?.loadedGateTier ?? 3);
        const gateTint = BIOME_GATE_TINT[biome][bridge.lightTheme ? 'day' : 'dark'];
        if (scene.textures.exists(R6_GATE_BACK_KEY)) {
          this.gateBack = scene.add.image(gMeta.back.worldX, gMeta.back.worldY, R6_GATE_BACK_KEY)
            .setOrigin(0)
            .setDisplaySize(gMeta.back.displayW, gMeta.back.displayH)
            .setDepth(DEPTH.units + meta.gatePlaneY - 0.5)
            .setName('r6:gate:back');
          if (gateTint !== null) this.gateBack.setTint(gateTint);
        }
        if (scene.textures.exists(R6_GATE_FRONT_KEY)) {
          this.gateFront = scene.add.image(gMeta.front.worldX, gMeta.front.worldY, R6_GATE_FRONT_KEY)
            .setOrigin(0)
            .setDisplaySize(gMeta.front.displayW, gMeta.front.displayH)
            .setDepth(DEPTH.units + meta.gatePlaneY + 18)
            .setName('r6:gate:front');
          if (gateTint !== null) this.gateFront.setTint(gateTint);
        }
        if (scene.textures.exists(R6_AURA_KEY) && !meta.fxAtlas) {
          for (let i = 0; i < MAX_AURA_PARTICLES; i++) {
            const cols = 6;
            const col = i % cols;
            const row = Math.floor(i / cols);
            const baseX = r6Overview.x + ((col + 0.5 + ((i * 37) % 10) * 0.03) / cols) * r6Overview.width;
            const baseY = r6Overview.y + ((row + 0.5 + ((i * 53) % 10) * 0.03) / 4) * r6Overview.height;
            const sprite = scene.add.image(baseX, baseY, R6_AURA_KEY, i % 4)
              .setDisplaySize(26 + (i % 3) * 10, 26 + (i % 3) * 10)
              .setDepth(DEPTH.ground + 0.5)
              .setVisible(false);
            this.auraPool.push({
              sprite,
              baseX,
              baseY,
              phase: i * 0.71,
              speed: 0.45 + (i % 5) * 0.12,
            });
          }
        }
        this.ensureV7MapFx();
        if (biome !== 'meadow' && meta.biomePads?.[biome] && this.assets) {
          const grade = resolveRunGrade(bridge.controller);
          this.assets.swapMapTheme(grade, bridge.lightTheme, (gk, pk, gbk, gfk, gt) =>
            this.setGroundTexture(gk, grade, bridge.lightTheme, pk, gbk, gfk, gt));
        }
      }
      return;
    }
    scene.add.image(0, 0, ASSETS.ground.key).setOrigin(0).setScale(1 / TEX).setDepth(DEPTH.ground);
    // 설치 받침은 지면 바로 위(웨이브 무드 색층 아래)에 따로 세운다. 처음에는 평소 투명도(흐리게)다.
    for (const p of this.padList) this.pads.set(p.slotId, scene.add.image(p.x, p.y, p.key).setOrigin(p.originX, p.originY).setScale(p.scale).setDepth(DEPTH.ground + 0.5).setAlpha(padAlpha({ occupied: false, placing: false, focused: false, highContrast: false })));
    const decor = new Map<string, Phaser.GameObjects.Image>();
    // 배치표가 맡은 장식 칸(정원: 연못·바위 정원)에는 기본 나무·바위를 세우지 않는다.
    const claimed = this.layout ? claimedDecorations(this.layout) : new Set<string>();
    for (const d of map.decorations) {
      if (claimed.has(d.id)) continue;
      const [dx, dy] = d.cells[0]!;
      const key = d.kind === 'culture' ? 'deco.stele' : isTreeCell(dx, dy) ? 'deco.tree' : 'deco.rock';
      if (scene.textures.exists(key)) decor.set(`${dx},${dy}`, this.placeDecor(key, dx, dy));
    }
    if (this.has.gate) this.placeDecor('map.gate', map.exitCell[0], map.exitCell[1]);
    // 가장자리 숲·덤불(ART-R2)과 안쪽 숲 덩이는 키 큰 그림이라 지면에 굽지 않고 깊이 정렬 이미지로 세운다.
    if (this.layout) for (const p of resolvePlacements(this.layout, map)) if ((p.kind === 'edge' || p.kind === 'grove') && scene.textures.exists(p.asset)) this.placeArt(p);
    for (const d of map.decorations) if (d.kind === 'culture') {
      const [x, y] = d.cells[0]!;
      // 원화 비석은 칸보다 위로 솟아 있으므로 비석 면 가운데에 새기고, 비석 바로 위 깊이에 둔다.
      const art = decor.get(`${x},${y}`);
      const glyphY = art ? art.y - (art.originY - STELE_FACE_Y) * art.displayHeight : (y + 0.42) * CELL_PX;
      scene.add.text((x + 0.5) * CELL_PX, glyphY, '가', { fontFamily: 'Pretendard Variable, Pretendard, sans-serif', fontSize: '20px', fontStyle: '700', color: '#463c35', resolution: 2 }).setOrigin(0.5).setDepth(art ? art.depth + 0.1 : DEPTH.overlay);
    }
    this.mood = scene.add.rectangle(0, 0, WORLD_W, WORLD_H, 0xffffff, 0).setOrigin(0).setDepth(DEPTH.mood);
  }

  /** 긴 직선마다 한 개씩, 길 중심에서 비켜난 방향 표시를 그린다. */
  private drawR6Directions(path: ReadonlyArray<readonly [number, number]>) {
    const marks = this.c.scene.add.graphics().setDepth(DEPTH.r6Marks).setName('r6:route');
    for (let start = 0, end = 1; end < path.length; start = end - 1) {
      const [x, y] = path[start]!;
      const [nx, ny] = path[end]!;
      const dx = nx - x, dy = ny - y;
      while (end < path.length && path[end]![0] === x + dx * (end - start) &&
        path[end]![1] === y + dy * (end - start)) end++;
      const steps = end - start - 1;
      if (steps < 3) continue;
      const mid = steps / 2;
      const centerX = x + .5 + mid * dx - dy * .31;
      const centerY = y + .5 + mid * dy + dx * .31;
      const at = (along: number, across: number) => projectField(
        (centerX + dx * along - dy * across) * CELL_PX, (centerY + dy * along + dx * across) * CELL_PX);
      const a = at(-.10, -.10), b = at(.08, 0), c = at(-.10, .10);
      for (const [weight, color, alpha] of [[2.8, R6_COLORS.carbon, 0.42], [1.4, 0xf2f7fc, 0.72]] as const) {
        marks.lineStyle(weight, color, alpha).beginPath().moveTo(a.x, a.y).lineTo(b.x, b.y).lineTo(c.x, c.y).strokePath();
      }
    }
  }

  private placeDecor(key: string, x: number, y: number) {
    const img = this.c.scene.add.image((x + 0.5) * CELL_PX, (y + 0.5) * CELL_PX, key);
    const src = img.texture.getSourceImage() as { width: number; height: number };
    const cells = key === 'map.gate' ? 1.8 : 1.05;
    return img.setOrigin(0.5, key === 'map.gate' ? 0.75 : key === 'deco.stele' ? steleOriginY(y) : 0.85).setDisplaySize(CELL_PX * cells, (CELL_PX * cells * src.height) / src.width).setDepth(DEPTH.units + (y + 0.5) * CELL_PX);
  }

  private placeArt(p: PlacedArt) {
    const img = this.c.scene.add.image(p.cx * CELL_PX, p.cy * CELL_PX, p.asset);
    const src = img.texture.getSourceImage() as { width: number; height: number };
    const w = p.w * CELL_PX;
    // 맵 위쪽 밖에 기준점이 있는 조각도 지면 위에 오도록 깊이는 맵 안쪽(0칸 이상)으로 자른다.
    return img.setOrigin(p.ox, p.oy).setDisplaySize(w, (w * src.height) / src.width).setDepth(DEPTH.units + Math.max(0, p.cy) * CELL_PX);
  }

  /**
   * 설치 받침 밝기: 평소 흐리게, 타워를 고르거나 끌어 놓는 동안에만 밝게(cues.padAlpha). 타워가 선 받침·선택·키보드 커서·고대비 설정이면 늘 밝다.
   * 움직임 줄이기면 바로 바뀌고, 아니면 PAD_FADE_MS 동안 부드럽게 바뀐다. 받침이 구운 지면에 섞인 경로에서는 할 일이 없다.
   */
  syncPads(s: RunState, deltaMs: number, enemies: readonly EnemyFootprint[] = []) {
    if (this.pads.size === 0) return;
    const { bridge } = this.c;
    if (this.c.projected) {
      const id = bridge.drag ? bridge.drag.slotId : selectedCell(bridge)?.id ?? null;
      if (id !== this.activePad) {
        if (this.activePad) this.pads.get(this.activePad)?.setFrame(0);
        if (id) this.pads.get(id)?.setFrame(1);
        this.activePad = id;
      }
      if (this.padBeacons) {
        const opts = this.padBeaconOpts;
        opts.placing = isPlacing(s.phase, bridge.selection, Boolean(bridge.drag));
        opts.reducedMotion = bridge.reducedMotion;
        opts.highContrast = Boolean((bridge as { highContrastMap?: boolean }).highContrastMap);
        opts.colorblind = isColorblind(bridge);
        opts.quality = bridge.controller.renderQuality.current;
        opts.biome = this.r6Biome;
        this.padBeacons.sync(s, this.c.scene.time.now, opts);
      }
      this.syncR6PadOutlines(s, enemies, deltaMs);
      return;
    }
    const placing = isPlacing(s.phase, bridge.selection, Boolean(bridge.drag));
    const occupied = this.occupiedSlots;
    occupied.clear();
    for (let i = 0; i < s.towers.length; i++) occupied.add(s.towers[i]!.slotId);
    const focus = this.focusSlots;
    focus.clear();
    focus.add(selectedCell(bridge)?.id);
    focus.add(bridge.keyboardSlotId);
    focus.add(bridge.drag?.slotId);
    const highContrast = Boolean((bridge as { highContrastMap?: boolean }).highContrastMap);
    const step = bridge.reducedMotion || bridge.controller.renderQuality.current >= 2 ? 1 : Math.min(1, deltaMs / PAD_FADE_MS);
    for (const [slotId, img] of this.pads) {
      const target = padAlpha({ occupied: occupied.has(slotId), placing, focused: focus.has(slotId), highContrast });
      const d = target - img.alpha;
      if (Math.abs(d) > 0.004) img.setAlpha(Math.abs(d) <= step ? target : img.alpha + Math.sign(d) * step);
    }
  }

  /**
   * 비어 있는 설치 칸이 앞쪽 적에게 50% 넘게 가려질 때만 R04 1px 짧은 모서리 표식을 그린다.
   * 이미 타워가 놓인 칸과 50% 이하 가림 칸에는 그리지 않는다. AABB 선탈락 + 버퍼 재사용으로 힙 할당을 0으로 유지한다.
   */
  private syncR6PadOutlines(s: RunState, enemies: readonly EnemyFootprint[], deltaMs: number) {
    if (!this.padOutlines || this.r6Slots.length === 0) return;
    const quality = this.c.bridge.controller.renderQuality.current;
    if (quality >= 2 || enemies.length === 0) {
      if (this.r6OutlinesActive) {
        this.padOutlines.clear();
        this.r6OutlinesActive = false;
      }
      this.padOutlineAccumMs = 999;
      return;
    }
    const interval = quality >= 1 ? 50 : 33;
    this.padOutlineAccumMs += deltaMs;
    if (this.padOutlineAccumMs < interval) return;
    this.padOutlineAccumMs = 0;

    if (this.r6OutlinesActive) {
      this.padOutlines.clear();
      this.r6OutlinesActive = false;
    }
    let sig = 0;
    for (let i = 0; i < s.towers.length; i++) sig = (sig * 31 + s.towers[i]!.id) | 0;
    if (s.towers.length !== this.occupiedCount || sig !== this.occupiedSig) {
      this.occupiedSlots.clear();
      for (let i = 0; i < s.towers.length; i++) this.occupiedSlots.add(s.towers[i]!.slotId);
      this.occupiedCount = s.towers.length;
      this.occupiedSig = sig;
    }
    const radius = r6Pad.radius * R6_PAD_OUTLINE_RADIUS_RATIO;
    for (let i = 0; i < this.r6Slots.length; i++) {
      const slot = this.r6Slots[i]!;
      if (this.occupiedSlots.has(slot.id)) continue;
      if (!padIntersectsAnyEnemy(slot.y, slot.bounds, enemies)) continue;
      if (padOcclusionRatio(slot.y, slot.samples, enemies) <= R6_PAD_OCCLUSION_THRESHOLD) continue;
      const segCount = writePadCornerSegments(slot.x, slot.y, radius, R6_MAP_SQUASH, slot.y, enemies, this.cornerBuf);
      for (let k = 0; k < segCount; k++) {
        const seg = this.cornerBuf[k]!;
        this.padOutlines
          .lineStyle(1, R6_PAD_OUTLINE_COLOR, seg.alpha)
          .beginPath()
          .moveTo(seg.x1, seg.y1)
          .lineTo(seg.x2, seg.y2)
          .strokePath();
      }
      this.r6OutlinesActive = true;
    }
  }

  /** 웨이브 무드: 지면 위 약한 색층 또는 V2 5웨이브 규격 아우라를 바꾼다(PRD §11.5). */
  applyMood(immediate: boolean) {
    const { scene, bridge } = this.c;
    if (this.c.projected && this.r6Ground) {
      const wave = Math.max(1, bridge.controller.state.wave);
      const grade = resolveRunGrade(bridge.controller);
      if (wave === this.phaseWave && !immediate) return;
      this.phaseWave = wave;
      const spec = mapPhase(wave, grade);
      this.targetTintRgb = spec.terrainTint;
      this.targetAuraCount = spec.particleCount;
      this.targetBossAlert = spec.bossAlert;
      if (immediate || bridge.reducedMotion || bridge.controller.renderQuality.current >= 2) {
        this.currentTintRgb = this.targetTintRgb;
        this.r6Ground.setTint(this.currentTintRgb);
      }
      for (let i = 0; i < this.auraPool.length; i++) {
        const entry = this.auraPool[i]!;
        entry.sprite.setFrame(spec.auraFrame).setTint(spec.auraColor);
      }
      return;
    }
    const mood = this.mood;
    if (!mood) return;
    const wave = Math.max(1, bridge.controller.state.wave);
    if (wave === this.moodWave) return;
    this.moodWave = wave;
    const entry = DEFAULTS.mood.entries[(wave - 1) % 5]!;
    const color = entry.tint ? Number.parseInt(entry.tint.slice(1), 16) : 0xffffff;
    scene.tweens.killTweensOf(mood);
    if (immediate || bridge.reducedMotion || bridge.controller.renderQuality.current >= 2) { mood.setFillStyle(color, entry.alpha); return; }
    scene.tweens.add({ targets: mood, fillAlpha: 0, duration: 300, onComplete: () => { mood.setFillStyle(color, 0); scene.tweens.add({ targets: mood, fillAlpha: entry.alpha, duration: 300 }); } });
  }

  /** 주간/야간 지형·설치대·성문 텍스처를 교체한다. */
  setGroundTexture(
    key: string,
    grade: number,
    lightTheme: boolean,
    padKey?: string,
    gateBackKey?: string,
    gateFrontKey?: string,
    gateTier?: TerrainTier,
  ) {
    if (!this.r6Ground) return;
    const gw = this.r6HasOverviewCrop ? r6Overview.width : WORLD_W;
    const gh = this.r6HasOverviewCrop ? r6Overview.height : WORLD_H;
    const biome = biomeForGrade(grade);
    this.r6Biome = biome;
    this.r6Ground.setTexture(key).setDisplaySize(gw, gh).setTint(this.currentTintRgb);
    if (this.r6Backdrop) {
      this.r6Backdrop.setFillStyle(BIOME_BACKDROP[biome][lightTheme ? 'day' : 'dark'], 1);
    }
    if (padKey && this.pads.size > 0) {
      for (const [slotId, pad] of this.pads) {
        const frame = slotId === this.activePad ? 1 : 0;
        pad.setTexture(padKey, frame)
          .setDisplaySize(r6Pad.size[0]!, r6Pad.size[1]!)
          .setOrigin(r6Pad.pivot[0]! / r6Pad.size[0]!, r6Pad.pivot[1]! / r6Pad.size[1]!);
      }
    }
    const meta = this.assets?.mapMeta;
    const gateTint = BIOME_GATE_TINT[biome][lightTheme ? 'day' : 'dark'];
    if (meta && gateBackKey && this.gateBack) {
      const gMeta = gateLayerMeta(meta, lightTheme, gateTier ?? this.assets?.loadedGateTier ?? 3);
      this.gateBack
        .setTexture(gateBackKey)
        .setPosition(gMeta.back.worldX, gMeta.back.worldY)
        .setDisplaySize(gMeta.back.displayW, gMeta.back.displayH);
    }
    if (meta && gateFrontKey && this.gateFront) {
      const gMeta = gateLayerMeta(meta, lightTheme, gateTier ?? this.assets?.loadedGateTier ?? 3);
      this.gateFront
        .setTexture(gateFrontKey)
        .setPosition(gMeta.front.worldX, gMeta.front.worldY)
        .setDisplaySize(gMeta.front.displayW, gMeta.front.displayH);
    }
    for (const img of [this.gateBack, this.gateFront]) {
      if (!img) continue;
      if (gateTint !== null) img.setTint(gateTint);
      else img.clearTint();
    }
  }

  /** V2 지형 광원 보간·아우라 입자 부유·5웨이브 보스 성문 펄스·이동 경로 미리보기를 갱신한다. */
  syncAtmosphere(timeMs: number, deltaMs: number, phase: string) {
    if (!this.c.projected || !this.r6Ground) return;
    this.ensureV7MapFx();
    const { bridge } = this.c;
    const quality = bridge.controller.renderQuality.current;
    const lowQuality = quality >= 2;
    const reduced = bridge.reducedMotion;
    const lightTheme = bridge.lightTheme;
    const leaks = bridge.controller.state.stats?.leaks ?? 0;
    if (this.lastLeaks >= 0 && leaks > this.lastLeaks) {
      this.leakPulseUntilMs = timeMs + 240;
    }
    this.lastLeaks = leaks;
    const preview = Boolean(bridge.pathPreview);
    if (this.pathPreviewGfx && this.mapPathCells.length > 1) {
      if (preview) {
        const cb = isColorblind(bridge);
        const staticSig = reduced ? (cb ? 2 : 1) : -1;
        if (!this.lastPathPreview || !reduced || this.pathPreviewStaticSig !== staticSig) {
          this.lastPathPreview = true;
          this.pathPreviewStaticSig = staticSig;
          this.pathPreviewGfx.clear();
          const palette = r6BattlePalette(cb);
          const tSecPreview = timeMs / 1000;
          const n = this.mapPathCells.length;
          // 전체 도로를 궤적으로 연결하고, 움직임 허용 시 순환 하이라이트 파동을 비춘다.
          this.pathPreviewGfx.lineStyle(4, palette.teal, 0.36).beginPath();
          for (let i = 0; i < n; i++) {
            const [cx, cy] = this.mapPathCells[i]!;
            const p = projectFieldInto((cx + 0.5) * CELL_PX, (cy + 0.5) * CELL_PX, this.tmpProj);
            if (i === 0) this.pathPreviewGfx.moveTo(p.x, p.y);
            else this.pathPreviewGfx.lineTo(p.x, p.y);
          }
          this.pathPreviewGfx.strokePath();
          const head = reduced ? -1 : ((tSecPreview * 10) % n);
          for (let i = 0; i < n; i += 2) {
            const [cx, cy] = this.mapPathCells[i]!;
            const p = projectFieldInto((cx + 0.5) * CELL_PX, (cy + 0.5) * CELL_PX, this.tmpProj);
            const dist = head < 0 ? 99 : Math.min(Math.abs(i - head), n - Math.abs(i - head));
            const highlight = dist < 4 ? 1 - dist / 4 : 0;
            const color = highlight > 0.35 ? palette.amber : palette.teal;
            const alpha = 0.45 + highlight * 0.5;
            this.pathPreviewGfx.fillStyle(color, alpha).fillEllipse(p.x, p.y, 10 + highlight * 4, 6 + highlight * 2);
          }
        }
      } else if (this.lastPathPreview) {
        this.lastPathPreview = false;
        this.pathPreviewStaticSig = -1;
        this.pathPreviewGfx.clear();
      }
    }
    if (this.currentTintRgb !== this.targetTintRgb) {
      this.currentTintRgb = reduced || lowQuality
        ? this.targetTintRgb
        : lerpRgb(this.currentTintRgb, this.targetTintRgb, Math.min(1, deltaMs / 450));
      this.r6Ground.setTint(this.currentTintRgb);
    }
    const activeCount = lowQuality ? 0 : Math.min(this.auraPool.length, this.targetAuraCount);
    const tSec = timeMs / 1000;
    for (let i = 0; i < this.auraPool.length; i++) {
      const item = this.auraPool[i]!;
      if (i >= activeCount || this.v7FxBuilt) {
        if (item.sprite.visible) item.sprite.setVisible(false);
        continue;
      }
      if (!item.sprite.visible) item.sprite.setVisible(true);
      if (reduced) {
        item.sprite.setPosition(item.baseX, item.baseY).setAlpha(0.14);
      } else {
        const driftX = Math.sin(tSec * item.speed + item.phase) * 10;
        const driftY = Math.cos(tSec * item.speed * 0.8 + item.phase) * 6;
        const alpha = 0.14 + 0.1 * (0.5 + 0.5 * Math.sin(tSec * 1.4 + item.phase));
        item.sprite.setPosition(item.baseX + driftX, item.baseY + driftY).setAlpha(alpha);
      }
    }
    this.syncV7MapFx(timeMs, tSec, phase, quality, reduced, lightTheme);
  }

  /** V7 단일 아틀라스 기반 등불·수면 쉬머·성문 포털을 최초 1회 사전 풀링한다. */
  private ensureV7MapFx() {
    if (this.v7FxBuilt || !this.c.projected) return;
    const meta = this.assets?.mapMeta as V7MapMetaExt | null | undefined;
    const { scene } = this.c;
    if (!meta || !scene.textures.exists(R6_MAP_FX_KEY)) return;
    const tex = scene.textures.get(R6_MAP_FX_KEY);
    if (!tex || typeof tex.has !== 'function' || !tex.has('lantern_glow')) return;

    this.v7FxBuilt = true;
    const biomeSpots = meta.biomes?.[this.r6Biome];
    const lanterns = biomeSpots?.lanternSpots ?? meta.lanternSpots ?? [];
    for (let i = 0; i < lanterns.length; i++) {
      const [lx, ly] = lanterns[i]!;
      const p = projectField(lx * CELL_PX, ly * CELL_PX);
      const sprite = scene.add.image(p.x, p.y - 11, R6_MAP_FX_KEY, 'lantern_glow')
        .setBlendMode(BLEND_ADD)
        .setTint(0xffcf70)
        .setDisplaySize(44, 44)
        .setDepth(DEPTH.fx - 50)
        .setVisible(false)
        .setName(`r6:fx:lantern:${i}`);
      this.lanternPool.push({
        sprite,
        phase: i * 1.17,
        speed: 3.3 + (i % 3) * 0.6,
      });
    }

    const waters = biomeSpots?.waterSpots ?? meta.waterSpots ?? [];
    for (let i = 0; i < waters.length; i++) {
      const w = waters[i]!;
      const p = projectField(w.x * CELL_PX, w.y * CELL_PX);
      const waterfall = w.kind === 'waterfall';
      const frame = waterfall && tex.has('splash_puff') ? 'splash_puff' : 'water_shimmer';
      if (!tex.has(frame)) continue;
      const sprite = scene.add.image(p.x, p.y, R6_MAP_FX_KEY, frame)
        .setDisplaySize(waterfall ? 30 : 42, waterfall ? 22 : 16)
        .setTint(waterfall ? 0xe8fffd : 0xcbfcf6)
        .setDepth(DEPTH.ground + 0.45)
        .setVisible(false)
        .setName(`r6:fx:water:${i}`);
      this.waterPool.push({
        sprite,
        baseX: p.x,
        baseY: p.y,
        phase: i * 1.45,
        waterfall,
      });
    }

    if (this.gateBack && tex.has('portal_veil')) {
      const portalPos = projectField(15.12 * CELL_PX, 7.5 * CELL_PX);
      for (let i = 0; i < 2; i++) {
        const w = i === 0 ? 40 : 30;
        const h = i === 0 ? 50 : 40;
        const sprite = scene.add.image(portalPos.x + (i === 0 ? 1 : -1), portalPos.y - 18, R6_MAP_FX_KEY, 'portal_veil')
          .setBlendMode(BLEND_ADD)
          .setTint(0x7cf5ec)
          .setDisplaySize(w, h)
          .setDepth(DEPTH.units + meta.gatePlaneY + 1 + i * 0.2)
          .setVisible(false)
          .setName(`r6:fx:portal:${i}`);
        this.portalVeils.push({
          sprite,
          baseW: w,
          baseH: h,
          phase: i * Math.PI * 0.5,
        });
      }
    }
  }

  private syncV7MapFx(timeMs: number, tSec: number, phase: string, quality: number, reduced: boolean, lightTheme: boolean) {
    if (!this.v7FxBuilt) return;

    const leakLeftMs = this.leakPulseUntilMs - timeMs;
    const leaking = !reduced && leakLeftMs > 0;
    const bossReady = this.targetBossAlert && phase === 'PREP_QUIZ' && !reduced;
    const staticMode = (quality >= 2 || reduced) && !leaking && !bossReady;
    const staticSig = staticMode ? (quality * 4 + (reduced ? 2 : 0) + (lightTheme ? 1 : 0)) : -1;
    if (staticMode && this.v7StaticSig === staticSig) return;
    this.v7StaticSig = staticSig;

    // 1. 등불 빛무리 (Q0~Q1 호흡, Q2+/reduced 야간 정적·주간 숨김, Q3 전체 숨김)
    for (let i = 0; i < this.lanternPool.length; i++) {
      const item = this.lanternPool[i]!;
      if (quality >= 3) {
        if (item.sprite.visible) item.sprite.setVisible(false);
        continue;
      }
      if (quality >= 2 || reduced) {
        if (lightTheme) {
          if (item.sprite.visible) item.sprite.setVisible(false);
        } else {
          item.sprite.setVisible(true).setAlpha(0.24).setDisplaySize(40, 40);
        }
        continue;
      }
      const wave = 0.5 + 0.5 * Math.sin(tSec * item.speed + item.phase);
      const alpha = lightTheme ? 0.12 + 0.08 * wave : 0.36 + 0.18 * wave;
      const sz = 41 + wave * 6;
      item.sprite.setVisible(true).setAlpha(alpha).setDisplaySize(sz, sz);
    }

    // 2. 물결 쉬머 & 폭포 물보라 (Q0~Q1 & !reduced 전용, Q2+ 숨김)
    const showWater = quality <= 1 && !reduced;
    for (let i = 0; i < this.waterPool.length; i++) {
      const item = this.waterPool[i]!;
      if (!showWater) {
        if (item.sprite.visible) item.sprite.setVisible(false);
        continue;
      }
      const wave = Math.sin(tSec * (item.waterfall ? 3.4 : 2.1) + item.phase);
      if (item.waterfall) {
        item.sprite
          .setVisible(true)
          .setPosition(item.baseX + wave * 1.6, item.baseY - Math.abs(wave) * 3.5)
          .setAlpha(0.32 + 0.24 * (0.5 + 0.5 * wave));
      } else {
        item.sprite
          .setVisible(true)
          .setPosition(item.baseX + wave * 3.2, item.baseY)
          .setAlpha(0.22 + 0.22 * (0.5 + 0.5 * wave));
      }
    }

    // 3. 성문 중앙 에너지 장막 (보스 예고 · 침투 파문 · 평시 호흡 — 돌 아치는 틴트 없음)
    for (let i = 0; i < this.portalVeils.length; i++) {
      const v = this.portalVeils[i]!;
      if (quality >= 3) {
        if (v.sprite.visible) v.sprite.setVisible(false);
        continue;
      }
      if (leaking) {
        const p = 1 - Math.max(0, Math.min(1, leakLeftMs / 240));
        const sc = 1 + p * 0.38;
        v.sprite
          .setVisible(true)
          .setTint(0xff8a65)
          .setAlpha(0.8 - p * 0.55)
          .setDisplaySize(v.baseW * sc, v.baseH * sc);
      } else if (bossReady) {
        const pulse = 0.5 + 0.5 * Math.sin(tSec * 1.2 * Math.PI * 2 + v.phase);
        const sc = 0.96 + pulse * 0.12;
        v.sprite
          .setVisible(true)
          .setTint(lerpRgb(0x7efce8, 0xffd27d, pulse * 0.6))
          .setAlpha(0.38 + pulse * 0.32)
          .setDisplaySize(v.baseW * sc, v.baseH * sc);
      } else if (quality >= 2 || reduced) {
        v.sprite
          .setVisible(true)
          .setTint(0x7cf5ec)
          .setAlpha(i === 0 ? 0.28 : 0.18)
          .setDisplaySize(v.baseW, v.baseH);
      } else {
        const breath = 0.5 + 0.5 * Math.sin(tSec * 2.1 + v.phase);
        const sc = 0.95 + breath * 0.08;
        v.sprite
          .setVisible(true)
          .setTint(0x7cf5ec)
          .setAlpha((i === 0 ? 0.24 : 0.16) + breath * 0.16)
          .setDisplaySize(v.baseW * sc, v.baseH * sc);
      }
    }
  }
}
