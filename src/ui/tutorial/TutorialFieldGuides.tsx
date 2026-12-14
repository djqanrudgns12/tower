import type { MapConfig } from '../../contracts/maps';
import type { TutorialStepId } from '../../contracts/tutorial';
import type { FieldView } from '../../game/bridge';
import { cellRect, toScreenPoint, WORLD_CELL } from '../game/fieldGeometry';
import { RECOMMENDED_TUTORIAL_SLOT_ID } from './tutorialModel';
import css from './TutorialSpotlight.module.css';

interface Props {
  readonly step: TutorialStepId;
  readonly dragging: boolean;
  readonly map: MapConfig;
  readonly camera: FieldView;
  readonly boxW: number;
  readonly boxH: number;
  readonly builtSlotId: string | null;
}

/**
 * Phaser 전장 캔버스 바로 위에 좌표 동기화로 겹쳐 그리는 직관적 전장 가이드.
 * - 1단계(welcome-field): 적 출발 문 → 이동 경로 움직이는 점선 → 우리 성문 + 설치 칸 핀
 * - 5단계(build-place / 드래그 중): 추천 돌 받침 황금 비콘 펄스 링 + 핀
 * - 6단계(upgrade-select): 방금 세운 타워 위 제이드 선택 링 + 핀
 */
export function TutorialFieldGuides({
  step,
  dragging,
  map,
  camera,
  boxW,
  boxH,
  builtSlotId,
}: Props) {
  if (boxW < 10 || boxH < 10) return null;

  const pt = (gx: number, gy: number) =>
    toScreenPoint(camera, boxW, boxH, (gx + 0.5) * WORLD_CELL, (gy + 0.5) * WORLD_CELL);

  if (step === 'welcome-field') {
    const waypoints = map.waypoints.map(([x, y]) => pt(x, y));
    const poly = waypoints.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const entry = pt(map.entryCell[0], map.entryCell[1]);
    const exit = pt(map.exitCell[0], map.exitCell[1]);
    const recSlot = map.slots.find(s => s.id === RECOMMENDED_TUTORIAL_SLOT_ID) ?? map.slots[0];
    const padPt = recSlot ? pt(recSlot.x, recSlot.y) : null;

    // 경로 중간 지점 3곳에 진행 방향 화살표(셰브론)를 배치한다.
    const chevrons: { x: number; y: number; deg: number }[] = [];
    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i]!;
      const b = waypoints[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 72) continue;
      const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      chevrons.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, deg });
    }

    const clampPinX = (x: number) => Math.max(58, Math.min(boxW - 58, x));
    const clampPinY = (y: number) => Math.max(34, Math.min(boxH - 12, y));

    return (
      <div className={css.fieldGuideLayer} data-tutorial-field-guide="welcome" aria-hidden="true">
        <svg className={css.fieldSvg} viewBox={`0 0 ${boxW} ${boxH}`}>
          <polyline points={poly} className={css.pathShadow} />
          <polyline points={poly} className={css.pathFlow} />
          {chevrons.map((c, idx) => (
            <g key={idx} transform={`translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) rotate(${c.deg.toFixed(1)})`}>
              <path d="M-7 -6 L4 0 L-7 6" fill="none" stroke="#171310" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M-7 -6 L4 0 L-7 6" fill="none" stroke="#FFF4D6" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          ))}
        </svg>

        <span
          className={css.mapPin}
          data-tone="enemy"
          style={{ left: clampPinX(entry.x + 12), top: clampPinY(entry.y - 14) }}
        >
          <span className={css.pinDot} />
          적 출발 문
        </span>

        {padPt && (
          <span
            className={css.mapPin}
            data-tone="pad"
            style={{ left: clampPinX(padPt.x), top: clampPinY(padPt.y - 16) }}
          >
            <span className={css.pinDot} />
            빈 돌 받침 (타워 설치)
          </span>
        )}

        <span
          className={css.mapPin}
          data-tone="gate"
          style={{ left: clampPinX(exit.x - 28), top: clampPinY(exit.y - 34) }}
        >
          <span className={css.pinDot} />
          우리 성문
        </span>
      </div>
    );
  }

  if (step === 'build-place' || (step === 'build-select' && dragging)) {
    const recSlot = map.slots.find(s => s.id === RECOMMENDED_TUTORIAL_SLOT_ID) ?? map.slots[0];
    if (!recSlot) return null;
    const r = cellRect(camera, boxW, boxH, recSlot.x, recSlot.y);
    const cx = r.left + r.size / 2;
    const cy = r.top + r.height / 2;
    const ringSize = Math.max(r.size, r.height) * 1.35;
    return (
      <div className={css.fieldGuideLayer} data-tutorial-field-guide="build-pad" aria-hidden="true">
        <span
          className={css.padBeacon}
          style={{ left: cx, top: cy, width: ringSize, height: ringSize * 0.72 }}
        />
        <span
          className={css.mapPin}
          data-tone="pad"
          style={{
            left: Math.max(66, Math.min(boxW - 66, cx)),
            top: Math.max(34, cy - ringSize * 0.45),
          }}
        >
          <span className={css.pinDot} />
          여기를 눌러 설치
        </span>
      </div>
    );
  }

  if (step === 'upgrade-select' && builtSlotId) {
    const slot = map.slots.find(s => s.id === builtSlotId);
    if (!slot) return null;
    const r = cellRect(camera, boxW, boxH, slot.x, slot.y);
    const cx = r.left + r.size / 2;
    const cy = r.top + r.height / 2;
    const ringSize = Math.max(r.size, r.height) * 1.4;
    return (
      <div className={css.fieldGuideLayer} data-tutorial-field-guide="upgrade-tower" aria-hidden="true">
        <span
          className={css.padBeacon}
          data-tone="jade"
          style={{ left: cx, top: cy, width: ringSize, height: ringSize * 0.72 }}
        />
        <span
          className={css.mapPin}
          data-tone="gate"
          style={{
            left: Math.max(66, Math.min(boxW - 66, cx)),
            top: Math.max(34, cy - ringSize * 0.55),
          }}
        >
          <span className={css.pinDot} />
          방금 세운 타워 클릭
        </span>
      </div>
    );
  }

  return null;
}
