import type Phaser from 'phaser';
import { WORLD_H } from '../assets';
import { DEPTH, type LayerContext } from '../layers/shared';
import { R6_VFX3D_KEYS, R6_VFX_ATLAS_KEY } from './BattleAssets';
import { ensureVfxAtlas, IndexPool, VFX_POOL_SIZE, type VfxFrame } from './combatVfxAtlas';
import { R6_MAP_SCALE } from './mapProjection';
import {
  flipAlpha,
  flipFrameAt,
  VFX3D_EFFECTS,
  VFX3D_ORDER,
  VFX3D_TEXEL,
  vfxParticleCap,
  type Vfx3dEffect,
} from './vfxTiming';

/** 3D 플립북 한 장 띄우기 선택값. size는 렌더 크기 대비 배수, rot는 화면 회전(rad), delay는 시작 지연(ms). */
export interface FlipOpts {
  ms?: number;
  delay?: number;
  rot?: number;
  vx?: number;
  vy?: number;
  gravity?: number;
  grow?: number;
  tint?: number;
  alpha?: number;
  additive?: boolean;
  depth?: number;
}

export const BLEND_NORMAL = 0 as Phaser.BlendModes;
export const BLEND_ADD = 1 as Phaser.BlendModes;

// 4개 고정 Z-Band (유닛 계층 내부 BLEND_ADD 진입 0건, 블렌드 전환 최소화)
export const DEPTH_GROUND_NORMAL = DEPTH.overlay + 2.4;
export const DEPTH_GROUND_ADD = DEPTH.overlay + 2.8;
export const DEPTH_AIR_NORMAL = DEPTH.fx - 10;
export const DEPTH_AIR_ADD = DEPTH.fx + 10;

const VFX3D_INDEX: Readonly<Record<Vfx3dEffect, number>> = Object.fromEntries(
  VFX3D_ORDER.map((name, i) => [name, i]),
) as Record<Vfx3dEffect, number>;

interface ParticleSlot {
  img: Phaser.GameObjects.Image;
  start: number;
  duration: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  gravity: number;
  sx0: number;
  sx1: number;
  sy0: number;
  sy1: number;
  rot0: number;
  rotSpeed: number;
  alpha0: number;
  /** 3D 플립북이면 VFX3D_ORDER 번호, 아니면 -1. */
  flip: number;
  /** 플립북 밀도(0 고밀도, 1 저밀도). */
  flipSet: number;
  flipFrame: number;
  peak: number;
}

/** O(1) 스왑-팝 입자 및 3D 플립북 스프라이트 풀. */
export class VfxParticlePool {
  private readonly particlePool: ParticleSlot[] = [];
  private readonly particleIdxPool = new IndexPool(VFX_POOL_SIZE);
  readonly atlasReady: boolean;
  /** 플립북 프레임(밀도 → 이펙트 → 프레임). 아틀라스가 실리면 한 번 풀어 둔다. */
  private readonly flipFrames: Array<Phaser.Textures.Frame[][] | null> = [null, null];

  constructor(private readonly c: LayerContext) {
    const { scene } = c;
    this.atlasReady = ensureVfxAtlas(scene);
    if (this.atlasReady) {
      for (let i = 0; i < VFX_POOL_SIZE; i++) {
        const img = scene.add.image(0, 0, R6_VFX_ATLAS_KEY, 'glow_core').setVisible(false).setActive(false);
        this.particlePool.push({
          img, start: 0, duration: 200,
          x0: 0, y0: 0, vx: 0, vy: 0, gravity: 0,
          sx0: 1, sx1: 1, sy0: 1, sy1: 1, rot0: 0, rotSpeed: 0, alpha0: 1,
          flip: -1, flipSet: 0, flipFrame: 0, peak: 0,
        });
      }
    }
  }

  get activeCount(): number { return this.particleIdxPool.activeCount; }

  /** 지금 3D 플립북을 쓸 수 있는지(시험·진단용). */
  get flipbookReady(): boolean {
    return this.atlasReady && this.flipSetIndex() >= 0;
  }

  destroy() {
    for (const p of this.particlePool) p.img.destroy();
    this.particlePool.length = 0;
    this.particleIdxPool.clear();
    this.flipFrames[0] = this.flipFrames[1] = null;
  }

  /** 평면 전장(칸 64 world px)에서는 플립북을 칸 크기에 맞춰 키운다(렌더는 투영 전장 칸 52 world px 기준). */
  private get cellK(): number {
    return this.c.projected ? 1 : 1 / R6_MAP_SCALE;
  }

  /** 쓸 수 있는 플립북 밀도(고밀도 우선). 실린 아틀라스가 없으면 -1(옛 입자로 대신한다). */
  private flipSetIndex(): number {
    const textures = this.c.scene.textures;
    for (let d = 0; d < 2; d++) {
      if (this.flipFrames[d]) return d;
      const key = d === 0 ? R6_VFX3D_KEYS.hi : R6_VFX3D_KEYS.lo;
      if (!textures?.exists?.(key)) continue;
      const tex = textures.get(key);
      const sets: Phaser.Textures.Frame[][] = [];
      let complete = true;
      for (const name of VFX3D_ORDER) {
        const frames: Phaser.Textures.Frame[] = [];
        for (let i = 0; i < VFX3D_EFFECTS[name].frames; i++) {
          const id = `${name}.${i}`;
          if (!tex.has(id)) { complete = false; break; }
          frames.push(tex.get(id));
        }
        if (!complete) break;
        sets.push(frames);
      }
      if (!complete) continue;
      this.flipFrames[d] = sets;
      return d;
    }
    return -1;
  }

  /**
   * 3D 플립북 한 장을 풀에서 띄운다. 같은 입자 풀·품질 상한(vfxParticleCap)을 쓴다. 아틀라스가 없거나 풀이 차면 false.
   * 화면 깊이는 공중 일반 띠 안에서 y로 조금씩 나눠 아래쪽 폭발이 위쪽 폭발을 덮게 한다.
   */
  spawnFlip(effect: Vfx3dEffect, x: number, y: number, size: number, o: FlipOpts = {}): boolean {
    if (!this.atlasReady || this.particlePool.length === 0) return false;
    const set = this.flipSetIndex();
    if (set < 0) return false;
    const { bridge, scene } = this.c;
    const reduced = bridge.reducedMotion;
    const idx = this.particleIdxPool.allocate(vfxParticleCap(bridge.controller.renderQuality.current, reduced));
    if (idx < 0) return false;
    const spec = VFX3D_EFFECTS[effect];
    const order = VFX3D_INDEX[effect];
    const frames = this.flipFrames[set]![order]!;
    const k = (size * this.cellK) / (set === 0 ? VFX3D_TEXEL.hi : VFX3D_TEXEL.lo);
    const grow = o.grow ?? 1;
    const delay = o.delay ?? 0;
    const slot = this.particlePool[idx]!;
    slot.start = scene.time.now + delay;
    slot.duration = o.ms ?? spec.ms;
    slot.x0 = x;
    slot.y0 = y;
    slot.vx = o.vx ?? 0;
    slot.vy = o.vy ?? 0;
    slot.gravity = o.gravity ?? 0;
    slot.sx0 = slot.sy0 = k;
    slot.sx1 = slot.sy1 = k * grow;
    slot.rot0 = o.rot ?? 0;
    slot.rotSpeed = 0;
    slot.alpha0 = o.alpha ?? 1;
    slot.flip = order;
    slot.flipSet = set;
    slot.flipFrame = flipFrameAt(0, spec.frames, reduced, spec.peak);
    slot.peak = spec.peak;
    const depth = o.depth ?? DEPTH_AIR_NORMAL + Math.min(1, Math.max(0, y / WORLD_H)) * 0.5;
    slot.img
      .setTexture(frames[slot.flipFrame]!.texture.key, frames[slot.flipFrame]!.name)
      .setOrigin(spec.origin[0], spec.origin[1])
      .setPosition(x, y)
      .setScale(k)
      .setRotation(slot.rot0)
      .setTint(o.tint ?? 0xffffff)
      .setAlpha(slot.alpha0)
      .setBlendMode(o.additive ? BLEND_ADD : BLEND_NORMAL)
      .setDepth(depth)
      .setActive(true)
      .setVisible(delay <= 0);
    return true;
  }

  sync(now: number, reduced: boolean) {
    if (!this.atlasReady || this.particlePool.length === 0) return;
    for (let i = 0; i < this.particleIdxPool.activeCount; ) {
      const idx = this.particleIdxPool.activeList[i]!;
      const p = this.particlePool[idx]!;
      const age = now - p.start;
      if (age < 0) {
        if (p.img.visible) p.img.setVisible(false);
        i++;
        continue;
      }
      if (age >= p.duration) {
        p.img.setVisible(false).setActive(false);
        this.particleIdxPool.releaseAt(i);
        continue;
      }
      if (!p.img.visible) p.img.setVisible(true);
      i++;
      const t = age / p.duration;
      const sec = age / 1000;
      const easeOut = 1 - (1 - t) * (1 - t);
      const px = reduced ? p.x0 : p.x0 + p.vx * sec;
      const py = reduced ? p.y0 : p.y0 + p.vy * sec + 0.5 * p.gravity * sec * sec;
      const sx = p.sx0 + (p.sx1 - p.sx0) * easeOut;
      const sy = p.sy0 + (p.sy1 - p.sy0) * easeOut;
      let alpha = p.alpha0 * (1 - t);
      if (p.flip >= 0) {
        // 3D 플립북: 수명 비율로 프레임을 고른다(바뀔 때만 프레임 교체). 그림이 스스로 흩어지므로 끝에서만 옅어진다.
        const frames = this.flipFrames[p.flipSet]?.[p.flip];
        if (frames) {
          const fi = flipFrameAt(t, frames.length, reduced, p.peak);
          if (fi !== p.flipFrame) {
            p.flipFrame = fi;
            p.img.setFrame(frames[fi]!);
          }
        }
        alpha = p.alpha0 * flipAlpha(t, reduced);
      }
      p.img
        .setPosition(px, py)
        .setScale(sx, sy)
        .setRotation(reduced ? p.rot0 : p.rot0 + p.rotSpeed * sec)
        .setAlpha(alpha);
    }
  }

  spawnBeamQuad(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    thicknessScale: number,
    tint: number,
    durationMs: number,
    alpha0: number,
    delayMs = 0,
  ) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    if (dist < 2) return;
    // beam_core 셀(128px) 내부 실질 활성 폭 112px에 맞춰 정확히 시점-종점 정합
    const sx = dist / 112;
    const rot = Math.atan2(y1 - y0, x1 - x0);
    this.spawnParticleSquashed(
      'beam_core', x0, y0, tint,
      sx, sx, thicknessScale, thicknessScale * 0.35,
      durationMs, 0, 0, 0, rot, 0, DEPTH_AIR_ADD, true, alpha0, delayMs, 8 / 128, 0.5,
    );
  }

  spawnParticle(
    frame: VfxFrame,
    x: number,
    y: number,
    tint: number,
    scale0: number,
    scale1: number,
    duration: number,
    vx: number,
    vy: number,
    gravity: number,
    rot0: number,
    rotSpeed: number,
    additive: boolean,
    originX = 0.5,
    originY = 0.5,
    delayMs = 0,
  ) {
    const depth = additive ? DEPTH_AIR_ADD : DEPTH_AIR_NORMAL;
    const alpha0 = additive ? 0.92 : 0.78;
    this.spawnParticleSquashed(
      frame, x, y, tint, scale0, scale1, scale0, scale1, duration,
      vx, vy, gravity, rot0, rotSpeed, depth, additive, alpha0, delayMs, originX, originY,
    );
  }

  spawnParticleSquashed(
    frame: VfxFrame,
    x: number,
    y: number,
    tint: number,
    sx0: number,
    sx1: number,
    sy0: number,
    sy1: number,
    duration: number,
    vx: number,
    vy: number,
    gravity: number,
    rot0: number,
    rotSpeed: number,
    depth: number,
    additive: boolean,
    alpha0: number,
    delayMs = 0,
    originX = 0.5,
    originY = 0.5,
  ) {
    if (!this.atlasReady) return;
    const { bridge, scene } = this.c;
    const cap = vfxParticleCap(bridge.controller.renderQuality.current, bridge.reducedMotion);
    const idx = this.particleIdxPool.allocate(cap);
    if (idx < 0) return;
    const slot = this.particlePool[idx]!;
    slot.flip = -1;
    slot.start = scene.time.now + delayMs;
    slot.duration = duration;
    slot.x0 = x;
    slot.y0 = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.gravity = gravity;
    slot.sx0 = sx0;
    slot.sx1 = sx1;
    slot.sy0 = sy0;
    slot.sy1 = sy1;
    slot.rot0 = rot0;
    slot.rotSpeed = rotSpeed;
    slot.alpha0 = alpha0;
    slot.img
      .setTexture(R6_VFX_ATLAS_KEY, frame)
      .setOrigin(originX, originY)
      .setPosition(x, y)
      .setScale(sx0, sy0)
      .setRotation(rot0)
      .setTint(tint)
      .setAlpha(alpha0)
      .setBlendMode(additive ? BLEND_ADD : BLEND_NORMAL)
      .setDepth(depth)
      .setActive(true)
      .setVisible(delayMs <= 0);
  }
}
