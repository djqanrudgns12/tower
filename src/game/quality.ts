import type { QualityLevel } from '../application/renderQuality';

/**
 * 캔버스 내부 해상도 배율(물리 px / CSS px).
 * 해상도를 깎으면 지형·타워·몬스터가 한꺼번에 흐려진다(학교 PC에서 자동 화질이 3단계로 내려가 늘 흐려지던 원인).
 * 그래서 최저 단계(3·가벼운 화면)도 CSS 1px = 물리 1px 아래로는 내리지 않고, 고밀도 화면에서만 0.75배까지 줄인다.
 * 성능은 효과 생략·자세 갱신 간격으로 먼저 확보한다(renderQuality 단계 1~2).
 */
export function battlefieldDensity(level: QualityLevel): number {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  return level === 3 ? Math.max(1, dpr * 0.75) : dpr;
}
