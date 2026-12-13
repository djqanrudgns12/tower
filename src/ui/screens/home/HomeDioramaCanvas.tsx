import { useEffect, useRef, useState } from 'react';
import type { MotionMode } from '../../../application/session';
import {
  DIORAMA_TOWER_LINEUP,
  ensureGradeDioramaResources,
  getDioramaStaticWorld,
  INITIAL_DIORAMA_PHASE_MS,
  renderDioramaStage,
  STATIC_DIORAMA_TIME_MS,
  type DioramaGrade,
  type StageCoordMapper,
} from './HomeDioramaEngine';

interface Props {
  grade: DioramaGrade;
  lightTheme: boolean;
  motionMode: MotionMode;
  paused: boolean;
  onHudChange?(hud: { gold: number; toastVisible: boolean }): void;
  className?: string | undefined;
}

/**
 * 실제 15×9 R6 맵 · 3D 타워 · 3D 몬스터 · 3D VFX 플립북으로 실시간 교전을 그리는 디오라마 캔버스.
 * SSR 안전(`useEffect` 전용) · `prefers-reduced-motion` 및 비가시 탭 자동 정지 · 0% 하드코딩 SSOT.
 */
export function HomeDioramaCanvas({
  grade,
  lightTheme,
  motionMode,
  paused,
  onHudChange,
  className,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coordRef = useRef<StageCoordMapper | null>(null);
  const hoveredSlotRef = useRef<string | null>(null);
  const hudChangeRef = useRef(onHudChange);
  const lastHudRef = useRef<{ gold: number; toastVisible: boolean } | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    hudChangeRef.current = onHudChange;
  }, [onHudChange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return undefined;

    let cancelled = false;
    let rafId = 0;
    let lastDrawMs = 0;
    let disposed = false;
    let cleanupInner: (() => void) | null = null;
    const world = getDioramaStaticWorld();
    const osReduced = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate = motionMode === 'full' && !osReduced && !paused;

    const pushHud = (gold: number, toastVisible: boolean) => {
      const prev = lastHudRef.current;
      if (prev && prev.gold === gold && prev.toastVisible === toastVisible) return;
      lastHudRef.current = { gold, toastVisible };
      hudChangeRef.current?.({ gold, toastVisible });
    };

    const startTime = performance.now();

    void ensureGradeDioramaResources(grade, lightTheme).then(assets => {
      if (cancelled || !assets) return;

      const drawAt = (timeMs: number) => {
        const res = renderDioramaStage(canvas, world, assets, grade, lightTheme, timeMs, hoveredSlotRef.current);
        if (!res) return;
        coordRef.current = res.coordMap;
        pushHud(res.sim.gold, res.sim.toastVisible);
      };

      drawAt(animate ? INITIAL_DIORAMA_PHASE_MS : STATIC_DIORAMA_TIME_MS);
      setReady(true);

      const handlePointerMove = (e: MouseEvent) => {
        const mapper = coordRef.current;
        if (!mapper) return;
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        let hit: string | null = null;
        for (const td of DIORAMA_TOWER_LINEUP) {
          const pos = world.slotMap.get(td.slotId);
          if (!pos) continue;
          const sx = mapper.toX(pos.x);
          const sy = mapper.toY(pos.y) - 10;
          if (Math.hypot(mx - sx, my - sy) < 26) {
            hit = td.slotId;
            break;
          }
        }
        if (hoveredSlotRef.current !== hit) {
          hoveredSlotRef.current = hit;
          const elapsed = animate ? performance.now() - startTime + INITIAL_DIORAMA_PHASE_MS : STATIC_DIORAMA_TIME_MS;
          drawAt(elapsed);
        }
      };

      const handlePointerLeave = () => {
        if (!hoveredSlotRef.current) return;
        hoveredSlotRef.current = null;
        const elapsed = animate ? performance.now() - startTime + INITIAL_DIORAMA_PHASE_MS : STATIC_DIORAMA_TIME_MS;
        drawAt(elapsed);
      };

      canvas.addEventListener('mousemove', handlePointerMove);
      canvas.addEventListener('mouseleave', handlePointerLeave);

      const ro = typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            if (cancelled) return;
            const elapsed = animate ? performance.now() - startTime + INITIAL_DIORAMA_PHASE_MS : STATIC_DIORAMA_TIME_MS;
            drawAt(elapsed);
          })
        : null;
      ro?.observe(canvas);

      const tick = (now: number) => {
        if (cancelled || disposed) return;
        rafId = window.requestAnimationFrame(tick);
        if (document.visibilityState === 'hidden') return;
        if (now - lastDrawMs < 33) return;
        lastDrawMs = now;
        drawAt(now - startTime + INITIAL_DIORAMA_PHASE_MS);
      };

      if (animate) {
        rafId = window.requestAnimationFrame(tick);
      }

      const prevCleanup = cleanupInner;
      cleanupInner = () => {
        prevCleanup?.();
        canvas.removeEventListener('mousemove', handlePointerMove);
        canvas.removeEventListener('mouseleave', handlePointerLeave);
        ro?.disconnect();
      };
    });

    return () => {
      cancelled = true;
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      cleanupInner?.();
    };
  }, [grade, lightTheme, motionMode, paused]);

  return (
    <canvas
      ref={canvasRef}
      data-ready={ready ? 'true' : undefined}
      aria-hidden="true"
      className={className}
    />
  );
}
