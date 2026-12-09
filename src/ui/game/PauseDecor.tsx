import { useId } from 'react';
import css from './PauseOverlay.module.css';

/**
 * 일시정지 전체 불투명 배경 장식 레이어(0-그라데이션 · 0-블러 · 순수 벡터 SVG).
 * - Layer 1: 전장의 계단식 언덕과 호응하는 무봉제(C1 연속) 지형 등고선 패턴
 * - Layer 2: 데스크톱(≥ 900px) 바깥 네 귀퉁이 제도 프레임 · 나침반 로즈 · 잎사귀 모티프
 */
export function PauseBackdropDecor() {
  const uid = useId().replace(/:/g, '');
  const patternId = `pause-contour-${uid}`;

  return (
    <div className={css.decorLayer} aria-hidden="true">
      <svg className={css.contourSvg} focusable="false">
        <defs>
          {/* 640x480 무봉제 타일: 각 수평 곡선은 양끝 Y좌표와 기울기(C1)를 정확히 맞춰 이음선이 보이지 않는다. */}
          <pattern id={patternId} width="640" height="480" patternUnits="userSpaceOnUse">
            <g fill="none" stroke="currentColor" strokeWidth="1.05">
              <path d="M0 46 C 120 14, 210 78, 330 46 C 450 14, 520 78, 640 46" />
              <path d="M0 104 C 130 72, 220 136, 350 104 C 460 76, 530 132, 640 104" />
              <path d="M0 166 C 110 140, 240 198, 360 164 C 470 132, 540 192, 640 166" />
              <path d="M0 238 C 140 208, 250 266, 380 232 C 490 204, 550 262, 640 238" />
              <path d="M0 308 C 120 282, 230 338, 360 304 C 480 272, 550 330, 640 308" />
              <path d="M0 378 C 135 348, 245 408, 375 376 C 485 348, 555 404, 640 378" />
              <path d="M0 442 C 125 416, 235 468, 365 440 C 480 416, 545 464, 640 442" />
              {/* 유기적 고립 봉우리 등고선 */}
              <path d="M126 124 C 166 106, 222 118, 232 142 C 242 168, 192 184, 146 170 C 106 158, 96 138, 126 124 Z" />
              <path d="M148 134 C 172 124, 204 132, 208 146 C 212 160, 182 168, 156 160 C 134 152, 130 142, 148 134 Z" opacity="0.72" />
              <path d="M446 254 C 484 236, 548 246, 558 274 C 566 298, 514 318, 466 302 C 424 288, 416 268, 446 254 Z" />
              <path d="M468 266 C 492 256, 526 264, 530 278 C 534 292, 502 300, 476 292 C 454 284, 450 274, 468 266 Z" opacity="0.72" />
              <path d="M276 344 C 310 328, 356 336, 362 356 C 368 376, 326 390, 290 380 C 258 370, 250 356, 276 344 Z" opacity="0.8" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>

      <div className={css.decorCorners}>
        <svg className={css.cornerFrame} viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth="1.2" focusable="false" data-pos="tl">
          <path d="M16 96 V16 H96" />
          <path d="M24 64 V24 H64" opacity="0.65" />
          <path d="M10 16 H22 M16 10 V22" />
          <path d="M36 24 C46 14, 62 14, 68 24 C56 30, 44 30, 36 24 Z" opacity="0.55" />
        </svg>

        <svg className={css.cornerCompass} viewBox="0 0 128 128" fill="none" stroke="currentColor" strokeWidth="1.2" focusable="false" data-pos="tr">
          <circle cx="64" cy="64" r="34" opacity="0.65" />
          <circle cx="64" cy="64" r="24" strokeDasharray="3 4" opacity="0.55" />
          <path d="M64 18 V110 M18 64 H110" opacity="0.5" />
          <polygon points="64,34 71,57 64,64 57,57" fill="currentColor" opacity="0.55" />
          <polygon points="64,94 71,71 64,64 57,71" opacity="0.7" />
          <polygon points="34,64 57,57 64,64 57,71" opacity="0.7" />
          <polygon points="94,64 71,57 64,64 71,71" opacity="0.7" />
          <circle cx="64" cy="64" r="3.5" fill="currentColor" />
        </svg>

        <svg className={css.cornerCompass} viewBox="0 0 128 128" fill="none" stroke="currentColor" strokeWidth="1.2" focusable="false" data-pos="bl">
          <circle cx="64" cy="64" r="28" opacity="0.55" />
          <path d="M64 26 V102 M26 64 H102" opacity="0.45" />
          <path d="M44 44 L84 84 M84 44 L44 84" opacity="0.3" />
          <polygon points="64,40 69,59 64,64 59,59" fill="currentColor" opacity="0.45" />
          <polygon points="64,88 69,69 64,64 59,69" opacity="0.6" />
        </svg>

        <svg className={css.cornerFrame} viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth="1.2" focusable="false" data-pos="br">
          <path d="M104 24 V104 H24" />
          <path d="M96 56 V96 H56" opacity="0.65" />
          <path d="M98 104 H110 M104 98 V110" />
          <path d="M60 96 C66 84, 80 78, 92 84 C84 96, 70 100, 60 96 Z" opacity="0.55" />
        </svg>
      </div>
    </div>
  );
}

/** 수첩 좌상단 가장자리에 걸치는 세이지 틸 책갈피 리본 탭. */
export function PauseBookmarkRibbon({ className }: { className?: string | undefined }) {
  return (
    <svg
      className={className}
      viewBox="0 0 22 36"
      width="22"
      height="36"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2 0 H20 V33 L11 26 L2 33 Z" fill="currentColor" />
      <path d="M5.5 0 V27.5 M16.5 0 V27.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1" fill="none" />
    </svg>
  );
}
