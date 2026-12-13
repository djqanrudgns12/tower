import mapsJson from '../../docs/contracts/maps.candidate.v0.4.json';
import { mapsFileSchema, type MapConfig } from '../contracts/maps';

let cachedMaps: readonly MapConfig[] | undefined;

/** 지도 계약을 처음 사용할 때 한 번만 파싱해 메모한다. 운영 번들은 빌드 시 검증된 정적 계약을 바로 반환한다. */
export function getMaps(): readonly MapConfig[] {
  return (cachedMaps ??= import.meta.env.PROD
    ? (mapsJson.maps as unknown as readonly MapConfig[])
    : mapsFileSchema.parse(mapsJson).maps);
}

/** 기존 호출처 호환용 상수(롤다운 트리 셰이킹을 위해 PURE 표기). */
export const MAPS: readonly MapConfig[] = /* @__PURE__ */ getMaps();
