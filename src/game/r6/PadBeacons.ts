import Phaser from 'phaser';
import type { RunState } from '../../domain/types';
import { DEPTH } from '../layers/shared';
import {
  PAD_BEACON_GOLD,
  PAD_BEACON_GOLD_CB,
  PAD_BEACON_GOLD_DEEP,
  PAD_GLINT_MAX,
  padBeaconAlpha,
  padBeaconMood,
  padGlintFrame,
  padHexPerimeterPoint,
  padLandingFrame,
  type PadBeaconMood,
} from './glowCues';
import type { MapBiome } from './mapPhase';

const BEACON_KEY = 'r6.pad.beacon';
const GLINT_KEY = 'r6.pad.glint';
/** 텍스처 안 육각형 반지름(px)과 번짐 여백. 화면에서는 받침 반지름에 맞춰 줄인다. */
const TEX_RADIUS = 64;
const TEX_MARGIN = 26;
/** InputLayer.strokePad와 같은 육각 테두리 반지름 비율. */
const HEX_RATIO = 0.85;

interface BeaconSlot {
  id: string;
  x: number;
  y: number;
  img: Phaser.GameObjects.Image;
  occupied: boolean;
  landingAt: number;
}

interface Glint {
  img: Phaser.GameObjects.Image;
  start: number;
  slot: number;
}

function hexPath(ctx: CanvasRenderingContext2D, r: number, squash: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const x = r * Math.cos(a), y = r * squash * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

type CanvasTextures = {
  exists: (key: string) => boolean;
  createCanvas?: (key: string, w: number, h: number) => { getContext: () => CanvasRenderingContext2D | null; refresh: () => void } | null;
};

/** 흰 육각 테두리 빛(번짐 + 가는 심지). 색은 setTint로 입힌다. */
function ensureBeaconTexture(scene: Phaser.Scene, squash: number): boolean {
  const textures = scene.textures as unknown as CanvasTextures;
  if (textures.exists(BEACON_KEY)) return true;
  if (typeof textures.createCanvas !== 'function') return false;
  const w = (TEX_RADIUS + TEX_MARGIN) * 2;
  const h = Math.ceil((TEX_RADIUS * squash + TEX_MARGIN) * 2);
  const tex = textures.createCanvas(BEACON_KEY, w, h);
  const ctx = tex?.getContext();
  if (!tex || !ctx) return false;
  ctx.translate(w / 2, h / 2);
  ctx.lineJoin = 'round';
  // 바깥 번짐 두 겹 → 가는 심지 한 줄. 번짐이 넓을수록 옅어서 테두리 중심으로 빛이 모인다.
  for (const [blur, width, alpha] of [[22, 7, 0.32], [10, 4.5, 0.55]] as const) {
    ctx.save();
    ctx.shadowColor = `rgba(255,255,255,${alpha})`;
    ctx.shadowBlur = blur;
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = width;
    hexPath(ctx, TEX_RADIUS, squash);
    ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 2.6;
  hexPath(ctx, TEX_RADIUS, squash);
  ctx.stroke();
  tex.refresh();
  return true;
}

/** 네 갈래 별 반짝이(흰색). */
function ensureGlintTexture(scene: Phaser.Scene): boolean {
  const textures = scene.textures as unknown as CanvasTextures;
  if (textures.exists(GLINT_KEY)) return true;
  if (typeof textures.createCanvas !== 'function') return false;
  const tex = textures.createCanvas(GLINT_KEY, 48, 48);
  const ctx = tex?.getContext();
  if (!tex || !ctx) return false;
  ctx.translate(24, 24);
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, 9);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = core;
  ctx.fillRect(-9, -9, 18, 18);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (const [len, thick] of [[22, 1.6], [13, 1.2]] as const) {
    ctx.beginPath();
    ctx.moveTo(0, -len); ctx.lineTo(thick, 0); ctx.lineTo(0, len); ctx.lineTo(-thick, 0); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-len, 0); ctx.lineTo(0, thick); ctx.lineTo(len, 0); ctx.lineTo(0, -thick); ctx.closePath(); ctx.fill();
    ctx.rotate(Math.PI / 4);
  }
  tex.refresh();
  return true;
}

/**
 * 빈 설치 칸의 금빛 테두리: 숨 쉬듯 밝아졌다 흐려지고(칸마다 물결처럼 위상이 밀림), 테두리 위에 가끔 별빛이 반짝인다.
 * 타워가 서면 그 칸은 착지 빛 한 번 뒤 꺼진다. 그림은 처음 한 번 구운 텍스처 하나를 칸마다 재사용하고 매 프레임 밝기만 바꾼다.
 */
export class PadBeacons {
  private readonly slots: BeaconSlot[] = [];
  private readonly glints: Glint[] = [];
  private readonly radius: number;
  private nextGlintAt = 0;
  private primed = false;
  private readonly occupiedNow = new Set<string>();
  private occupiedCount = -1;
  private occupiedSig = 0;
  private mood: PadBeaconMood = { intensity: 0, periodMs: 2400 };
  private readonly moodInput: { phase: RunState['phase']; placing: boolean; affordable: boolean; towersBuilt: number } = {
    phase: 'BUILD', placing: false, affordable: false, towersBuilt: 0,
  };
  private readonly tmpLanding = { alpha: 0, scale: 1 };
  private readonly tmpGlint = { alpha: 0, scale: 1, rotation: 0 };
  /** 반짝이 위치·간격용 연출 난수(mulberry32). 게임 판정과 무관하고, 판정 시드와도 섞이지 않는다. */
  private randState = 0x9e3779b9;
  private rand(): number {
    let t = (this.randState = (this.randState + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private constructor(
    private readonly squash: number,
    padRadius: number,
    private readonly cheapestCost: number,
  ) {
    this.radius = padRadius * HEX_RATIO;
  }

  /** 텍스처를 만들 수 없는 환경(캔버스 없음)이면 null: 받침은 기존 모습 그대로다. */
  static create(
    scene: Phaser.Scene,
    slots: ReadonlyArray<{ id: string; x: number; y: number }>,
    opts: { squash: number; padRadius: number; cheapestCost: number },
  ): PadBeacons | null {
    if (!ensureBeaconTexture(scene, opts.squash)) return null;
    const beacons = new PadBeacons(opts.squash, opts.padRadius, opts.cheapestCost);
    const k = beacons.radius / TEX_RADIUS;
    for (const slot of slots) {
      const img = scene.add.image(slot.x, slot.y, BEACON_KEY)
        .setScale(k).setDepth(DEPTH.ground + 0.35).setAlpha(0).setVisible(false)
        .setName(`r6:pad-beacon:${slot.id}`);
      beacons.slots.push({ id: slot.id, x: slot.x, y: slot.y, img, occupied: false, landingAt: -Infinity });
    }
    if (ensureGlintTexture(scene)) {
      for (let i = 0; i < PAD_GLINT_MAX; i++) {
        const img = scene.add.image(0, 0, GLINT_KEY).setDepth(DEPTH.ground + 0.36).setVisible(false).setName('r6:pad-glint');
        beacons.glints.push({ img, start: -Infinity, slot: -1 });
      }
    }
    return beacons;
  }

  sync(
    s: RunState,
    time: number,
    o: { placing: boolean; reducedMotion: boolean; highContrast: boolean; colorblind: boolean; quality: number; biome: MapBiome },
  ) {
    const snow = o.biome === 'snow';
    const color = o.colorblind ? PAD_BEACON_GOLD_CB : snow ? PAD_BEACON_GOLD_DEEP : PAD_BEACON_GOLD;
    // 밝은 눈 바닥에서 더하기(ADD) 빛은 하얗게 날아가므로 보통 섞기로 진한 금색을 얹는다.
    const blend = snow ? Phaser.BlendModes.NORMAL : Phaser.BlendModes.ADD;
    const mi = this.moodInput;
    mi.phase = s.phase;
    mi.placing = o.placing;
    mi.affordable = s.gold >= this.cheapestCost;
    mi.towersBuilt = s.towers.length;
    padBeaconMood(mi, this.mood);
    const still = o.reducedMotion || o.highContrast;
    let sig = 0;
    for (let i = 0; i < s.towers.length; i++) sig = (sig * 31 + s.towers[i]!.id) | 0;
    if (s.towers.length !== this.occupiedCount || sig !== this.occupiedSig) {
      this.occupiedNow.clear();
      for (let i = 0; i < s.towers.length; i++) this.occupiedNow.add(s.towers[i]!.slotId);
      this.occupiedCount = s.towers.length;
      this.occupiedSig = sig;
    }
    const baseScale = this.radius / TEX_RADIUS;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      const occupied = this.occupiedNow.has(slot.id);
      if (occupied && !slot.occupied && this.primed && !o.reducedMotion) slot.landingAt = time;
      slot.occupied = occupied;
      const img = slot.img;
      if (img.blendMode !== blend) img.setBlendMode(blend);
      if (img.tintTopLeft !== color) img.setTint(color);
      if (occupied) {
        const landing = padLandingFrame(time - slot.landingAt, this.tmpLanding);
        if (landing) {
          img.setVisible(true).setAlpha(landing.alpha).setScale(baseScale * landing.scale);
        } else if (img.visible) {
          img.setVisible(false).setAlpha(0).setScale(baseScale);
        }
        continue;
      }
      const alpha = padBeaconAlpha(time, slot.x, this.mood, still);
      if (alpha <= 0.004) {
        if (img.visible) img.setVisible(false);
        continue;
      }
      if (img.scaleX !== baseScale) img.setScale(baseScale);
      img.setVisible(true).setAlpha(alpha);
    }
    this.primed = true;
    this.syncGlints(time, o.quality, still, color, blend);
  }

  private syncGlints(time: number, quality: number, still: boolean, color: number, blend: Phaser.BlendModes) {
    const cap = still || this.mood.intensity <= 0 ? 0 : quality <= 0 ? PAD_GLINT_MAX : quality === 1 ? 2 : 0;
    let active = 0;
    for (let i = 0; i < this.glints.length; i++) {
      const g = this.glints[i]!;
      const slot = g.slot >= 0 ? this.slots[g.slot] : undefined;
      const frame = slot && !slot.occupied && i < cap ? padGlintFrame(time - g.start, this.tmpGlint) : null;
      if (!frame) {
        if (g.img.visible) g.img.setVisible(false);
        g.slot = -1;
        continue;
      }
      active++;
      g.img.setVisible(true).setAlpha(frame.alpha * Math.min(1, 0.45 + this.mood.intensity))
        .setScale(0.42 * frame.scale).setRotation(frame.rotation);
    }
    if (cap === 0 || active >= cap || time < this.nextGlintAt) return;
    // 빈 칸 하나를 골라 테두리 위 한 점에 별빛을 띄운다. 고르는 중이면 더 자주 반짝인다.
    let empty = 0;
    for (const slot of this.slots) if (!slot.occupied) empty++;
    if (empty === 0) return;
    let pick = Math.floor(this.rand() * empty);
    let slotIndex = -1;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i]!.occupied) continue;
      if (pick-- === 0) { slotIndex = i; break; }
    }
    let free: Glint | undefined;
    for (let i = 0; i < this.glints.length && i < cap; i++) {
      if (this.glints[i]!.slot < 0) { free = this.glints[i]; break; }
    }
    if (!free || slotIndex < 0) return;
    const slot = this.slots[slotIndex]!;
    const off = padHexPerimeterPoint(this.rand(), this.radius, this.squash);
    free.slot = slotIndex;
    free.start = time;
    free.img.setPosition(slot.x + off.x, slot.y + off.y).setTint(color).setBlendMode(blend);
    const base = this.mood.periodMs <= 1400 ? 260 : 620;
    this.nextGlintAt = time + base + this.rand() * base;
  }
}
