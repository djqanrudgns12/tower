import { R6_COLORS } from './manifest';

/** 화면 위 적 한 기의 발밑 Y와 바운딩 박스(월드 px). */
export interface EnemyFootprint {
  footY: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PadSamplePoint {
  x: number;
  y: number;
}

export interface PadBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface PadCornerSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
}

export const R6_PAD_OCCLUSION_THRESHOLD = 0.5;
export const R6_PAD_OUTLINE_RADIUS_RATIO = 0.83;
export const R6_PAD_OUTLINE_COLOR = R6_COLORS.silver;
export const R6_PAD_CORNER_RATIO_CLEAR = 0.26;
export const R6_PAD_CORNER_ALPHA_CLEAR = 0.44;
export const R6_PAD_CORNER_RATIO_OVERLAP = 0.20;
export const R6_PAD_CORNER_ALPHA_OVERLAP = 0.32;

const INNER_RING_RATIO = 0.48;
const OUTER_RING_RATIO = 0.86;
const FRONT_LIP_X_OFFSETS = [-0.75, -0.45, -0.15, 0.15, 0.45, 0.75] as const;

/** 설치 받침의 윗면과 앞쪽 경사면을 대표하는 19개 표본점을 생성한다. */
export function padSamplePoints(cx: number, cy: number, radius: number, squash: number): PadSamplePoint[] {
  const ry = radius * squash;
  const points: PadSamplePoint[] = [{ x: cx, y: cy }];
  for (const ring of [INNER_RING_RATIO, OUTER_RING_RATIO]) {
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3;
      points.push({
        x: cx + radius * ring * Math.cos(angle),
        y: cy + ry * ring * Math.sin(angle),
      });
    }
  }
  const frontY = cy + ry * 0.65;
  for (const offset of FRONT_LIP_X_OFFSETS) {
    points.push({ x: cx + radius * offset, y: frontY });
  }
  return points;
}

/** 설치대 표본점 집합의 정적 화면 경계 상자(AABB)를 계산한다. */
export function padBoundsOf(samples: readonly PadSamplePoint[]): PadBounds {
  if (samples.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = samples[0]!.x;
  let minY = samples[0]!.y;
  let maxX = minX;
  let maxY = minY;
  for (let i = 1; i < samples.length; i++) {
    const pt = samples[i]!;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  return { minX, minY, maxX, maxY };
}

/** 앞쪽 적 가운데 슬롯 AABB와 겹치는 개체가 하나라도 있는지 O(E) Broad-Phase로 판정한다. */
export function padIntersectsAnyEnemy(padY: number, bounds: PadBounds, enemies: readonly EnemyFootprint[]): boolean {
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]!;
    if (e.footY < padY) continue;
    if (e.right >= bounds.minX && e.left <= bounds.maxX && e.bottom >= bounds.minY && e.top <= bounds.maxY) {
      return true;
    }
  }
  return false;
}

/** 적 바운딩 박스 내접 타원이 한 점을 가리는지 판정한다(모서리 투명 여백 오탐 제외). */
export function enemyCoversPoint(enemy: EnemyFootprint, px: number, py: number): boolean {
  if (px < enemy.left || px > enemy.right || py < enemy.top || py > enemy.bottom) return false;
  const rx = Math.max(1, (enemy.right - enemy.left) * 0.46);
  const ry = Math.max(1, (enemy.bottom - enemy.top) * 0.48);
  const dx = (px - (enemy.left + enemy.right) * 0.5) / rx;
  const dy = (py - (enemy.top + enemy.bottom) * 0.5) / ry;
  return dx * dx + dy * dy <= 1;
}

/** 설치 칸보다 앞에 있는 적들이 표본점을 가리는 비율(0~1)을 계산한다. */
export function padOcclusionRatio(
  padY: number,
  samples: readonly PadSamplePoint[],
  enemies: readonly EnemyFootprint[],
): number {
  if (samples.length === 0 || enemies.length === 0) return 0;
  let covered = 0;
  for (let i = 0; i < samples.length; i++) {
    const pt = samples[i]!;
    for (let j = 0; j < enemies.length; j++) {
      const e = enemies[j]!;
      if (e.footY >= padY && enemyCoversPoint(e, pt.x, pt.y)) {
        covered++;
        break;
      }
    }
  }
  return covered / samples.length;
}

/** 육각 6개 꼭짓점의 R04 짧은 L자 모서리 선분(총 12개)을 사전 할당 버퍼에 기록한다(Zero-Alloc). */
export function writePadCornerSegments(
  cx: number,
  cy: number,
  radius: number,
  squash: number,
  padY: number,
  enemies: readonly EnemyFootprint[],
  out: PadCornerSegment[],
): number {
  const ry = radius * squash;
  const vx0 = cx + radius;
  const vy0 = cy;
  const cos60 = 0.5;
  const sin60 = 0.8660254037844386;
  const vx1 = cx + radius * cos60;
  const vy1 = cy + ry * sin60;
  const vx2 = cx - radius * cos60;
  const vy2 = vy1;
  const vx3 = cx - radius;
  const vy3 = cy;
  const vx4 = vx2;
  const vy4 = cy - ry * sin60;
  const vx5 = vx1;
  const vy5 = vy4;

  const vertsX = [vx0, vx1, vx2, vx3, vx4, vx5];
  const vertsY = [vy0, vy1, vy2, vy3, vy4, vy5];
  let count = 0;
  for (let i = 0; i < 6; i++) {
    const curX = vertsX[i]!;
    const curY = vertsY[i]!;
    const prevIdx = (i + 5) % 6;
    const nextIdx = (i + 1) % 6;
    const prevX = vertsX[prevIdx]!;
    const prevY = vertsY[prevIdx]!;
    const nextX = vertsX[nextIdx]!;
    const nextY = vertsY[nextIdx]!;
    let overlap = false;
    for (let j = 0; j < enemies.length; j++) {
      const e = enemies[j]!;
      if (e.footY >= padY && enemyCoversPoint(e, curX, curY)) {
        overlap = true;
        break;
      }
    }
    const ratio = overlap ? R6_PAD_CORNER_RATIO_OVERLAP : R6_PAD_CORNER_RATIO_CLEAR;
    const alpha = overlap ? R6_PAD_CORNER_ALPHA_OVERLAP : R6_PAD_CORNER_ALPHA_CLEAR;
    const write = (x1: number, y1: number, x2: number, y2: number) => {
      const slot = out[count];
      if (slot) {
        slot.x1 = x1;
        slot.y1 = y1;
        slot.x2 = x2;
        slot.y2 = y2;
        slot.alpha = alpha;
      } else {
        out.push({ x1, y1, x2, y2, alpha });
      }
      count++;
    };
    write(curX, curY, curX + (prevX - curX) * ratio, curY + (prevY - curY) * ratio);
    write(curX, curY, curX + (nextX - curX) * ratio, curY + (nextY - curY) * ratio);
  }
  return count;
}

/** 육각 6개 꼭짓점의 R04 짧은 L자 모서리 선분(총 12개)을 계산한다. */
export function padCornerSegments(
  cx: number,
  cy: number,
  radius: number,
  squash: number,
  padY: number,
  enemies: readonly EnemyFootprint[],
): PadCornerSegment[] {
  const segments: PadCornerSegment[] = [];
  writePadCornerSegments(cx, cy, radius, squash, padY, enemies, segments);
  return segments;
}
