import type Phaser from 'phaser';
import { R6_VFX_ATLAS_KEY } from './BattleAssets';

export const VFX_POOL_SIZE = 160;
const TAU = Math.PI * 2;
const ATLAS_GRID = 4;
const DEFAULT_CELL = 128;

export const VFX_FRAMES = [
  'muzzle_star',
  'muzzle_cone',
  'ring_shock',
  'beam_core',
  'smoke_soft',
  'crater_decal',
  'hex_pulse',
  'frost_shard',
  'spark_streak',
  'glow_core',
  'debris_poly',
  'tower_shadow',
  'shell_orb',
  'prism_node',
  'buff_orb',
  'ember_dot',
] as const;
export type VfxFrame = (typeof VFX_FRAMES)[number];

/** Int16Array O(1) 프리리스트 + 스왑-팝 활성 목록. 단위 시험에서도 직접 검증한다. */
export class IndexPool {
  readonly freeStack: Int16Array;
  readonly activeList: Int16Array;
  freeTop: number;
  activeCount = 0;

  constructor(readonly capacity: number) {
    this.freeStack = new Int16Array(capacity);
    this.activeList = new Int16Array(capacity);
    this.freeTop = capacity;
    for (let i = 0; i < capacity; i++) {
      this.freeStack[i] = capacity - 1 - i;
    }
  }

  allocate(cap = this.capacity): number {
    if (this.activeCount >= cap || this.freeTop <= 0) return -1;
    const idx = this.freeStack[--this.freeTop]!;
    this.activeList[this.activeCount++] = idx;
    return idx;
  }

  /** activeList의 activePos 위치를 O(1) 스왑-팝으로 해제하고 반환된 슬롯 인덱스를 돌려준다. */
  releaseAt(activePos: number): number {
    const idx = this.activeList[activePos]!;
    this.activeList[activePos] = this.activeList[--this.activeCount]!;
    this.freeStack[this.freeTop++] = idx;
    return idx;
  }

  clear() {
    this.freeTop = this.capacity;
    this.activeCount = 0;
    for (let i = 0; i < this.capacity; i++) {
      this.freeStack[i] = this.capacity - 1 - i;
    }
  }
}

/** 512×512 WebP 아틀라스 프레임을 분할하거나(테스트·미로드 시) 동일 규격의 캔버스 폴백을 1회 생성한다. */
export function ensureVfxAtlas(scene: Phaser.Scene): boolean {
  const existing = scene.textures.exists(R6_VFX_ATLAS_KEY);
  if (existing) {
    const tex = scene.textures.get(R6_VFX_ATLAS_KEY);
    if (tex.has(VFX_FRAMES[0])) return true;
    const src = tex.getSourceImage() as { width?: number; height?: number } | undefined;
    const w = src?.width || DEFAULT_CELL * ATLAS_GRID;
    const h = src?.height || DEFAULT_CELL * ATLAS_GRID;
    const cw = Math.max(1, Math.floor(w / ATLAS_GRID));
    const ch = Math.max(1, Math.floor(h / ATLAS_GRID));
    for (let i = 0; i < VFX_FRAMES.length; i++) {
      tex.add(VFX_FRAMES[i]!, 0, (i % ATLAS_GRID) * cw, Math.floor(i / ATLAS_GRID) * ch, cw, ch);
    }
    return true;
  }
  if (typeof document === 'undefined') return false;
  const size = DEFAULT_CELL * ATLAS_GRID;
  const tex = scene.textures.createCanvas(R6_VFX_ATLAS_KEY, size, size);
  if (!tex) return false;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  const cell = (index: number, draw: () => void) => {
    const col = index % ATLAS_GRID;
    const row = Math.floor(index / ATLAS_GRID);
    ctx.save();
    ctx.translate(col * DEFAULT_CELL + 64, row * DEFAULT_CELL + 64);
    draw();
    ctx.restore();
    tex.add(VFX_FRAMES[index]!, 0, col * DEFAULT_CELL, row * DEFAULT_CELL, DEFAULT_CELL, DEFAULT_CELL);
  };

  const softDot = (r: number, peak = 1) => {
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
    g.addColorStop(0, `rgba(255,255,255,${peak})`);
    g.addColorStop(0.45, `rgba(255,255,255,${peak * 0.48})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
  };

  cell(0, () => {
    softDot(48, 0.95);
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath();
    ctx.moveTo(0, -54); ctx.lineTo(7, -7); ctx.lineTo(54, 0); ctx.lineTo(7, 7);
    ctx.lineTo(0, 54); ctx.lineTo(-7, 7); ctx.lineTo(-54, 0); ctx.lineTo(-7, -7);
    ctx.closePath();
    ctx.fill();
  });
  cell(1, () => {
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.beginPath();
    ctx.moveTo(-36, -6); ctx.lineTo(50, -24); ctx.lineTo(50, 24); ctx.lineTo(-36, 6);
    ctx.closePath();
    ctx.fill();
    softDot(20, 0.95);
  });
  cell(2, () => {
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, 0, 42, 0, TAU);
    ctx.stroke();
  });
  cell(3, () => {
    const g = ctx.createLinearGradient(0, -28, 0, 28);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(0.65, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-56, -28, 112, 56);
  });
  cell(4, () => { softDot(46, 0.82); });
  cell(5, () => {
    softDot(38, 0.45);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 4;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
      ctx.lineTo(Math.cos(a + 0.14) * 28, Math.sin(a + 0.14) * 28);
      ctx.lineTo(Math.cos(a - 0.08) * 50, Math.sin(a - 0.08) * 50);
      ctx.stroke();
    }
  });
  cell(6, () => {
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const x = Math.cos(a) * 44, y = Math.sin(a) * 44;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  });
  cell(7, () => {
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(-Math.cos(a) * 44, -Math.sin(a) * 44);
      ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
      ctx.stroke();
    }
  });
  cell(8, () => {
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath();
    ctx.moveTo(-48, 0); ctx.lineTo(24, -7); ctx.lineTo(48, 0); ctx.lineTo(24, 7);
    ctx.closePath();
    ctx.fill();
  });
  cell(9, () => { softDot(48, 1); });
  cell(10, () => {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.moveTo(-26, -16); ctx.lineTo(10, -32); ctx.lineTo(32, 4); ctx.lineTo(8, 30); ctx.lineTo(-30, 20);
    ctx.closePath();
    ctx.fill();
  });
  cell(11, () => {
    ctx.save();
    ctx.scale(1, 0.62);
    softDot(48, 0.92);
    ctx.restore();
  });
  cell(12, () => {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.moveTo(-46, 0); ctx.lineTo(20, -14); ctx.lineTo(42, 0); ctx.lineTo(20, 14);
    ctx.closePath();
    ctx.fill();
  });
  cell(13, () => {
    softDot(40, 0.7);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 30, 0, TAU);
    ctx.stroke();
  });
  cell(14, () => {
    softDot(30, 0.96);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, TAU);
    ctx.stroke();
  });
  cell(15, () => { softDot(34, 0.98); });

  tex.refresh();
  return true;
}
