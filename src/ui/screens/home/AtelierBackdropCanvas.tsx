import { useEffect, useRef } from 'react';
import type { MotionMode } from '../../../application/session';
import { biomeForGrade } from '../../../game/r6/mapPhase';
import {
  getLoadedDioramaImage,
  loadDioramaImage,
  type DioramaGrade,
} from './HomeDioramaEngine';

interface Props {
  grade: DioramaGrade;
  lightTheme: boolean;
  motionMode: MotionMode;
  className?: string | undefined;
}

const BACKDROP_GLOW_RGB: Readonly<Record<'meadow' | 'river' | 'ochre' | 'snow', { day: string; dark: string }>> = {
  meadow: { day: '115, 175, 102', dark: '95, 165, 85' },
  river: { day: '64, 158, 175', dark: '65, 175, 195' },
  ochre: { day: '212, 138, 62', dark: '228, 157, 82' },
  snow: { day: '118, 162, 214', dark: '130, 172, 222' },
};

interface EdgeMaskCache {
  left: HTMLCanvasElement;
  right: HTMLCanvasElement;
  key: string;
}

const EDGE_MASK_W = 240;
const EDGE_MASK_H = 410;

function renderEdgeMaskCanvas(
  off: HTMLCanvasElement,
  mapImg: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
): void {
  if (off.width !== EDGE_MASK_W || off.height !== EDGE_MASK_H) {
    off.width = EDGE_MASK_W;
    off.height = EDGE_MASK_H;
  }
  const octx = off.getContext('2d');
  if (!octx) return;
  octx.globalCompositeOperation = 'source-over';
  octx.clearRect(0, 0, EDGE_MASK_W, EDGE_MASK_H);
  octx.drawImage(mapImg, sx, sy, sw, sh, 0, 0, EDGE_MASK_W, EDGE_MASK_H);
  octx.globalCompositeOperation = 'destination-in';
  const rg = octx.createRadialGradient(
    EDGE_MASK_W * 0.5,
    EDGE_MASK_H * 0.5,
    EDGE_MASK_W * 0.08,
    EDGE_MASK_W * 0.5,
    EDGE_MASK_H * 0.5,
    Math.max(EDGE_MASK_W, EDGE_MASK_H) * 0.56,
  );
  rg.addColorStop(0, 'rgba(0,0,0,1)');
  rg.addColorStop(0.62, 'rgba(0,0,0,0.42)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  octx.fillStyle = rg;
  octx.fillRect(0, 0, EDGE_MASK_W, EDGE_MASK_H);
}

/**
 * 데스크톱 좌우 바깥 여백에만 은은한 바이옴 맵 실루엣과 등고선·먼지 입자를 투영하는 고정 배경 캔버스.
 * 선택된 학년(grade)의 맵 이미지만 요청하며 중앙 1280px 카드 열 영역은 깨끗하게 비워 둔다.
 */
export function AtelierBackdropCanvas({ grade, lightTheme, motionMode, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const edgeMaskRef = useRef<EdgeMaskCache | null>(null);

  useEffect(() => () => {
    const cache = edgeMaskRef.current;
    if (cache) {
      cache.left.width = 0;
      cache.left.height = 0;
      cache.right.width = 0;
      cache.right.height = 0;
      edgeMaskRef.current = null;
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return undefined;

    let cancelled = false;
    let rafId = 0;
    let lastDrawMs = 0;

    const biome = biomeForGrade(grade);
    const tone = lightTheme ? 'day' : 'dark';
    const base = import.meta.env.BASE_URL || '/';
    const basePrefix = `${base.endsWith('/') ? base : `${base}/`}assets/r6/`;
    const mapUrl = `${basePrefix}map/${biome}-${tone}-1x.webp`;

    const mq = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    let osReduced = Boolean(mq?.matches);
    let tabVisible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const canTick = () => !cancelled && motionMode === 'full' && !osReduced && tabVisible;

    const draw = (nowMs: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const tw = Math.max(1, Math.round(w * dpr));
      const th = Math.max(1, Math.round(h * dpr));
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const rgb = lightTheme ? BACKDROP_GLOW_RGB[biome].day : BACKDROP_GLOW_RGB[biome].dark;
      const gL = ctx.createRadialGradient(w * 0.08, h * 0.3, 10, w * 0.08, h * 0.3, w * 0.38);
      gL.addColorStop(0, `rgba(${rgb}, ${lightTheme ? 0.14 : 0.14})`);
      gL.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = gL;
      ctx.fillRect(0, 0, w, h);

      const gR = ctx.createRadialGradient(w * 0.92, h * 0.72, 10, w * 0.92, h * 0.72, w * 0.42);
      gR.addColorStop(0, `rgba(${rgb}, ${lightTheme ? 0.12 : 0.13})`);
      gR.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = gR;
      ctx.fillRect(0, 0, w, h);

      // 미세 등고선 호 (좌/우 여백)
      ctx.save();
      ctx.strokeStyle = lightTheme ? 'rgba(73, 64, 54, 0.055)' : 'rgba(244, 239, 230, 0.045)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.ellipse(20, h * 0.45, 140 + i * 72, 210 + i * 94, -0.22, -1.2, 1.2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(w - 20, h * 0.55, 140 + i * 72, 210 + i * 94, 0.25, Math.PI - 1.2, Math.PI + 1.2);
        ctx.stroke();
      }
      ctx.restore();

      // 바깥 여백 도트 격자
      ctx.save();
      ctx.fillStyle = lightTheme ? 'rgba(55, 44, 32, 0.065)' : 'rgba(244, 239, 230, 0.055)';
      for (let x = 24; x < w; x += 48) {
        if (Math.min(1, Math.abs(x - w / 2) / (w * 0.46)) < 0.36) continue;
        for (let y = 24; y < h; y += 48) ctx.fillRect(x, y, 1.5, 1.5);
      }
      ctx.restore();

      // 와이드 데스크톱 좌우 여백에만 현재 학년 바이옴 맵 실루엣을 은은하게 마스킹(오프스크린 캔버스 2개 재사용)
      const mapImg = getLoadedDioramaImage(mapUrl);
      if (mapImg && mapImg.naturalWidth > 0 && w >= 1220) {
        const cw = Math.min(440, Math.round(mapImg.naturalWidth * 0.35));
        const ch = Math.min(720, Math.round(mapImg.naturalHeight * 0.8));
        const sy = Math.max(0, Math.round((mapImg.naturalHeight - ch) * 0.3));
        const maskKey = `${mapUrl}:${mapImg.naturalWidth}x${mapImg.naturalHeight}:${cw}x${ch}:${sy}`;
        let cache = edgeMaskRef.current;
        if (!cache) {
          cache = {
            left: document.createElement('canvas'),
            right: document.createElement('canvas'),
            key: '',
          };
          edgeMaskRef.current = cache;
        }
        if (cache.key !== maskKey) {
          renderEdgeMaskCanvas(cache.left, mapImg, 0, sy, cw, ch);
          renderEdgeMaskCanvas(cache.right, mapImg, Math.max(0, mapImg.naturalWidth - cw), sy, cw, ch);
          cache.key = maskKey;
        }
        ctx.save();
        ctx.globalAlpha = lightTheme ? 0.16 : 0.15;
        ctx.drawImage(cache.left, -56, h * 0.12, EDGE_MASK_W, EDGE_MASK_H);
        ctx.drawImage(cache.right, w - 184, h * 0.24, EDGE_MASK_W, EDGE_MASK_H);
        ctx.restore();
      }

      // 결정론적 미세 부유 입자 (중앙 카드 열 회피)
      ctx.save();
      const tSec = nowMs * 0.001;
      const dotColor =
        biome === 'meadow' ? '#9EE37D' : biome === 'river' ? '#7DD3FC' : biome === 'ochre' ? '#FBBF24' : '#E0F2FE';
      ctx.fillStyle = dotColor;
      for (let i = 0; i < 12; i++) {
        const seed = i * 73.13;
        const px = ((seed * 37 + tSec * (8 + (i % 4) * 3)) % (w + 40)) - 20;
        const py = ((seed * 53 + Math.sin(tSec * 0.5 + i) * 18) % Math.max(120, h - 40)) + 20;
        if (Math.abs(px - w / 2) / Math.max(1, w * 0.5) < 0.54) continue;
        ctx.globalAlpha = (lightTheme ? 0.38 : 0.32) * (0.5 + 0.5 * Math.sin(tSec * 1.4 + i));
        ctx.beginPath();
        ctx.arc(px, py, 2 + (i % 3) * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    draw(2000);
    void loadDioramaImage(mapUrl).then(() => {
      if (!cancelled) draw(performance.now());
    });

    const onResize = () => {
      if (!cancelled) draw(performance.now());
    };
    window.addEventListener('resize', onResize);

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (now: number) => {
      rafId = 0;
      if (!canTick()) return;
      rafId = window.requestAnimationFrame(tick);
      if (now - lastDrawMs < 50) return;
      lastDrawMs = now;
      draw(now);
    };

    const startLoop = () => {
      if (!rafId && canTick()) {
        lastDrawMs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onVisibility = () => {
      tabVisible = document.visibilityState !== 'hidden';
      if (tabVisible) startLoop();
      else stopLoop();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const onMotionChange = () => {
      osReduced = Boolean(mq?.matches);
      if (canTick()) {
        startLoop();
      } else {
        stopLoop();
        draw(2000);
      }
    };
    mq?.addEventListener?.('change', onMotionChange);

    startLoop();

    return () => {
      cancelled = true;
      stopLoop();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener?.('change', onMotionChange);
    };
  }, [grade, lightTheme, motionMode]);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
}
