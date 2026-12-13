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

/**
 * 데스크톱 좌우 바깥 여백에만 은은한 바이옴 맵 실루엣과 등고선·먼지 입자를 투영하는 고정 배경 캔버스.
 * 선택된 학년(grade)의 맵 이미지만 요청하며 중앙 1280px 카드 열 영역은 깨끗하게 비워 둔다.
 */
export function AtelierBackdropCanvas({ grade, lightTheme, motionMode, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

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

    const osReduced = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate = motionMode === 'full' && !osReduced;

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

      // 와이드 데스크톱 좌우 여백에만 현재 학년 바이옴 맵 실루엣을 은은하게 마스킹
      const mapImg = getLoadedDioramaImage(mapUrl);
      if (mapImg && mapImg.naturalWidth > 0 && w >= 1220) {
        const edgeMaskDraw = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => {
          const off = document.createElement('canvas');
          off.width = Math.round(dw);
          off.height = Math.round(dh);
          const octx = off.getContext('2d');
          if (!octx) return;
          octx.drawImage(mapImg, sx, sy, sw, sh, 0, 0, dw, dh);
          octx.globalCompositeOperation = 'destination-in';
          const rg = octx.createRadialGradient(dw * 0.5, dh * 0.5, dw * 0.08, dw * 0.5, dh * 0.5, Math.max(dw, dh) * 0.56);
          rg.addColorStop(0, 'rgba(0,0,0,1)');
          rg.addColorStop(0.62, 'rgba(0,0,0,0.42)');
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          octx.fillStyle = rg;
          octx.fillRect(0, 0, dw, dh);
          ctx.save();
          ctx.globalAlpha = lightTheme ? 0.16 : 0.15;
          ctx.drawImage(off, dx, dy, dw, dh);
          ctx.restore();
        };

        const cw = Math.min(440, Math.round(mapImg.naturalWidth * 0.35));
        const ch = Math.min(720, Math.round(mapImg.naturalHeight * 0.8));
        const sy = Math.max(0, Math.round((mapImg.naturalHeight - ch) * 0.3));
        edgeMaskDraw(0, sy, cw, ch, -56, h * 0.12, 240, 410);
        edgeMaskDraw(Math.max(0, mapImg.naturalWidth - cw), sy, cw, ch, w - 184, h * 0.24, 240, 410);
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

    const tick = (now: number) => {
      if (cancelled) return;
      rafId = window.requestAnimationFrame(tick);
      if (document.visibilityState === 'hidden') return;
      if (now - lastDrawMs < 50) return;
      lastDrawMs = now;
      draw(now);
    };
    if (animate) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [grade, lightTheme, motionMode]);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
}
