import type Phaser from 'phaser';
import type { R6BattlePalette } from './manifest';
import { R6_MAP_SCALE, R6_MAP_SQUASH } from './mapProjection';
import { fragmentCount, MORTAR_SCORCH_MS, prismDelay } from './vfxTiming';

type Graphics = Phaser.GameObjects.Graphics;
type Point = { x: number; y: number };

export const PTS_PER_CUE = 8;
const TAU = Math.PI * 2;

export type CueKind = 'rail' | 'mortarImpact' | 'cryo' | 'prism' | 'bastion' | 'fragments';

export interface CueSlot {
  kind: CueKind;
  start: number;
  duration: number;
  pointCount: number;
  a: number;
  b: number;
  c: number;
  x: number;
  y: number;
}

/** 타원 지면 링·그을음 도형 그리기(투영 전장 비율 자동 반영). */
export function drawEllipseCoords(
  g: Graphics,
  projected: boolean,
  x: number,
  y: number,
  radius: number,
  tint: number,
  alpha: number,
  stroke: number,
): void {
  const r = radius * (projected ? R6_MAP_SCALE : 1);
  const h = r * (projected ? R6_MAP_SQUASH : 1);
  if (stroke) g.lineStyle(stroke, tint, alpha).strokeEllipse(x, y, r * 2, h * 2, 20);
  else g.fillStyle(tint, alpha).fillEllipse(x, y, r * 2, h * 2, 16);
}

/**
 * CueSlot 한 건을 ground/air Graphics에 그린다.
 * 반환 비트마스크: 1 = ground에 그림, 2 = air에 그림(0 할당).
 */
export function drawCueSlot(
  ground: Graphics,
  air: Graphics,
  projected: boolean,
  ptsX: Float32Array,
  ptsY: Float32Array,
  polyPts: readonly Point[],
  cue: CueSlot,
  slotIdx: number,
  age: number,
  reduced: boolean,
  quality: number,
  pal: R6BattlePalette,
): number {
  const base = slotIdx * PTS_PER_CUE;
  let mask = 0;
  switch (cue.kind) {
    case 'rail': {
      const fx = ptsX[base]!, fy = ptsY[base]!;
      const ex = ptsX[base + 1]!, ey = ptsY[base + 1]!;
      const dx = ex - fx, dy = ey - fy;
      const length = Math.hypot(dx, dy) || 1;
      const nx = -dy / length, ny = dx / length;
      const alpha = 1 - age / 130;
      const lanes = cue.a;
      air.lineStyle(2, cue.b, alpha);
      for (let i = 0; i < lanes; i++) {
        const n = (i - (lanes - 1) / 2) * 4;
        air.lineBetween(fx + nx * n, fy + ny * n, ex + nx * n, ey + ny * n);
      }
      air.fillStyle(cue.c, alpha).fillCircle(ex, ey, 3.0);
      mask |= 2;
      break;
    }
    case 'mortarImpact': {
      const shell = cue.b > 0;
      if (shell) {
        drawEllipseCoords(ground, projected, cue.x, cue.y, cue.a * 0.34, pal.carbon, 0.76 * (1 - age / MORTAR_SCORCH_MS), 0);
        mask |= 1;
      }
      if (age < 240) {
        const f = age / 240;
        const reach = reduced ? 1 : 0.25 + 0.75 * (1 - (1 - f) ** 2);
        // 실제 피해 반경 표시(얇은 선). 불덩이 플립북이 주인공이라 옅게 둔다.
        drawEllipseCoords(ground, projected, cue.x, cue.y, cue.a * reach, pal.amber, (shell ? 0.5 : 0.92) * (1 - f), shell ? 1.4 : 2);
        if (shell) drawEllipseCoords(ground, projected, cue.x, cue.y, cue.a * reach * 0.67, pal.silver, 0.4 * (1 - f), 1);
        mask |= 1;
      }
      break;
    }
    case 'cryo': {
      const f = age / 350;
      const reach = cue.a * (reduced ? 1 : 0.16 + 0.84 * (1 - (1 - f) ** 2));
      drawEllipseCoords(ground, projected, cue.x, cue.y, reach, cue.b, 0.9 * (1 - f), 1.8);
      if (quality === 0) {
        drawEllipseCoords(ground, projected, cue.x, cue.y, reach * 0.68, pal.silver, 0.55 * (1 - f), 1.1);
      }
      mask |= 1;
      break;
    }
    case 'prism': {
      const segDur = 195;
      const pts = cue.a;
      for (let i = 1; i < pts; i++) {
        const elapsed = age - prismDelay(i - 1, reduced);
        if (elapsed < 0 || elapsed >= segDur) continue;
        const x0 = ptsX[base + i - 1]!, y0 = ptsY[base + i - 1]!;
        const x1 = ptsX[base + i]!, y1 = ptsY[base + i]!;
        air.lineStyle(2.2, cue.b, Math.min(1, (segDur - elapsed) / 64)).lineBetween(x0, y0, x1, y1);
        if (quality === 0) {
          air.lineStyle(1, cue.c, Math.min(1, (segDur - elapsed) / 56)).lineBetween(x0, y0, x1, y1);
        }
        mask |= 2;
      }
      break;
    }
    case 'bastion': {
      const squash = projected ? R6_MAP_SQUASH : 1;
      const heading = cue.a;
      const radius = cue.b;
      const fx = cue.x, fy = cue.y;
      const alpha = 1 - age / 320;
      const reach = radius * (reduced ? 1 : 0.4 + 0.6 * (1 - alpha * alpha));
      for (let i = 0; i < 9; i++) {
        const angle = heading + (i - 4) * Math.PI / 24;
        const pt = polyPts[i]!;
        pt.x = fx + reach * Math.cos(angle);
        pt.y = fy + reach * squash * Math.sin(angle);
      }
      ground.fillStyle(cue.c, 0.22 * alpha).beginPath().moveTo(fx, fy);
      for (let i = 0; i < 9; i++) ground.lineTo(polyPts[i]!.x, polyPts[i]!.y);
      ground.closePath().fillPath();
      ground.lineStyle(2.8, cue.c, 0.96 * alpha).beginPath().moveTo(polyPts[0]!.x, polyPts[0]!.y);
      for (let i = 1; i < 9; i++) ground.lineTo(polyPts[i]!.x, polyPts[i]!.y);
      ground.strokePath();

      // 다중 2차 충격 호(품질 0 전용)
      if (quality === 0 && !reduced) {
        const innerReach = reach * 0.68;
        ground.lineStyle(1.4, pal.silver, 0.62 * alpha).beginPath();
        for (let i = 0; i < 9; i++) {
          const angle = heading + (i - 4) * Math.PI / 24;
          const px = fx + innerReach * Math.cos(angle);
          const py = fy + innerReach * squash * Math.sin(angle);
          if (i === 0) ground.moveTo(px, py); else ground.lineTo(px, py);
        }
        ground.strokePath();
      }

      ground.lineStyle(1, cue.c, 0.62 * alpha);
      for (let i = 0; i < cue.pointCount; i++) {
        ground.lineBetween(fx, fy, ptsX[base + i]!, ptsY[base + i]!);
      }
      mask |= 1;
      break;
    }
    case 'fragments': {
      const f = age / cue.duration;
      const rail = cue.b === 0;
      const n = fragmentCount(rail ? 'rail' : 'kill', quality, reduced);
      for (let i = 0; i < n; i++) {
        const angle = (i / (rail ? 4 : 5) + cue.a * 0.618) * TAU;
        const spread = 4 + (reduced ? 0 : f * (rail ? 9 : 16));
        const px = cue.x + Math.cos(angle) * spread;
        const py = cue.y + Math.sin(angle) * spread * 0.72 + (reduced || rail ? 0 : f * f * 9);
        air.fillStyle(i % 2 ? pal.silver : rail ? pal.amber : cue.c, 0.9 * (1 - f))
          .fillTriangle(px - 1.7, py + 1, px + 2, py, px, py - 2.6);
      }
      if (n > 0) mask |= 2;
      break;
    }
  }
  return mask;
}
