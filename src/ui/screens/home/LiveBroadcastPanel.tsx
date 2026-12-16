import { useEffect, useRef, useState } from 'react';
import type { TelemetrySnapshot } from '../../../contracts/lobby';
import { fmtNumber } from '../../copy';
import css from './liveBroadcast.module.css';

interface Props {
  telemetry: TelemetrySnapshot;
  /** 새로고침 단추를 눌렀을 때. 끝날 때까지 단추가 돌고, 연달아 누르지 못하게 잠시 잠긴다. */
  onRefresh?: () => Promise<void>;
}

/** 새로고침을 연달아 눌러 서버 속도 제한(기기당 분당 10번)에 닿지 않게 하는 최소 간격. */
const REFRESH_COOLDOWN_MS = 10_000;

function RefreshIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.75" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <path d="M12.4 1.9v2.9H9.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 집계 새로고침 단추. 누르면 서버에서 오늘·누적·지금 접속을 다시 받고, 끝난 뒤 10초 동안 잠긴다. */
function RefreshButton({ onRefresh, updatedAtIso }: { onRefresh: () => Promise<void>; updatedAtIso: string | null }) {
  const [busy, setBusy] = useState(false);
  const [cooling, setCooling] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current); }, []);
  const at = updatedAtIso ? new Date(updatedAtIso) : null;
  const atText = at && !Number.isNaN(at.getTime())
    ? at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Seoul' })
    : null;
  const label = atText ? `접속·플레이 현황 새로고침 (${atText} 기준)` : '접속·플레이 현황 새로고침';
  const click = () => {
    if (busy || cooling) return;
    setBusy(true);
    setCooling(true);
    void onRefresh().finally(() => {
      setBusy(false);
      timer.current = setTimeout(() => setCooling(false), REFRESH_COOLDOWN_MS);
    });
  };
  return (
    <button
      type="button"
      className={css.refreshBtn}
      onClick={click}
      disabled={cooling}
      data-busy={busy || undefined}
      aria-label={label}
      title={label}
    >
      <RefreshIcon />
    </button>
  );
}

/** 방문자 선 아이콘(1.75px, 웜 세라믹 아틀리에 선화 규격). */
function VisitorsIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="5.2" r="2.5" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M3.1 13.4c.6-2.3 2.4-3.6 4.9-3.6s4.3 1.3 4.9 3.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 플레이(성문 수호) 선 아이콘. */
function PlaysIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.1 13 3.9v3.6c0 3-2.1 5-5 6-2.9-1-5-3-5-6V3.9L8 2.1Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M6.8 6.1 10.2 8 6.8 9.9V6.1Z" fill="currentColor" />
    </svg>
  );
}

/** 값이 바뀔 때만 부드럽게 강조 전환되도록 key를 값으로 둔다. */
function Figure({ value, unit, tone }: { value: number | null; unit: string; tone: 'today' | 'total' }) {
  if (value === null) {
    return (
      <span className={css.figure} data-tone={tone} data-empty="true" aria-label="집계 전">
        —
      </span>
    );
  }
  return (
    <span key={value} className={css.figure} data-tone={tone}>
      <span className={css.numVal}>{fmtNumber(value)}</span>
      <span className={css.unit}>{unit}</span>
    </span>
  );
}

/**
 * 랭킹 도크 하단 웜 세라믹 실시간 현황판.
 * 지금 접속(최근 5분 안에 홈을 열었거나 게임 중인 기기) · 오늘/누적 방문 기기 · 오늘/누적 판 수를 서버 집계로 보여 준다.
 * 서버 연결이 없거나 기록 공유를 끈 상태에서는 이 기기 기록과 섞이지 않게 숨긴다.
 */
export function LiveBroadcastPanel({ telemetry, onRefresh }: Props) {
  const loading = telemetry.status === 'loading';
  const live = telemetry.status === 'live' && telemetry.onlineNow !== null;
  if (!loading && !live) return null;

  const onlineText = live ? fmtNumber(telemetry.onlineNow!) : '—';

  return (
    <section className={css.panel} data-state={live ? 'live' : 'loading'} aria-label="접속·플레이 현황">
      <table className={css.board}>
        <caption className={css.srOnly}>
          {live ? `지금 ${onlineText}명 접속 중. 오늘과 누적 방문자·플레이 수` : '접속 현황을 불러오는 중'}
        </caption>
        <thead>
          <tr className={css.headRow}>
            <td className={css.cornerCell}>
              <span aria-hidden="true">
                <span className={css.livePill}>
                  <span className={css.liveDot} />
                  <span className={css.liveWord}>{live ? 'LIVE' : '연결'}</span>
                </span>
                <span className={css.nowLine}>
                  <span className={css.nowLabel}>지금</span>
                  <strong key={onlineText} className={css.nowNum}>{onlineText}</strong>
                  <span className={css.nowUnit}>명</span>
                </span>
              </span>
              {live && onRefresh && <RefreshButton onRefresh={onRefresh} updatedAtIso={telemetry.updatedAtIso} />}
            </td>
            <th scope="col" className={`${css.colHead} ${css.colToday}`}>
              <span className={css.colHeadInner}>
                <span className={css.todayDot} aria-hidden="true" />
                오늘
              </span>
            </th>
            <th scope="col" className={`${css.colHead} ${css.colTotal}`}>누적</th>
          </tr>
        </thead>
        <tbody>
          <tr className={css.bodyRow}>
            <th scope="row" className={css.rowHead}>
              <span className={css.rowLabelWrap}>
                <span className={css.rowIcon} data-kind="visitors" aria-hidden="true">
                  <VisitorsIcon />
                </span>
                <span>방문자</span>
              </span>
            </th>
            <td className={`${css.cell} ${css.colToday}`}>
              <Figure value={live ? telemetry.todayVisitors : null} unit="명" tone="today" />
            </td>
            <td className={`${css.cell} ${css.colTotal}`}>
              <Figure value={live ? telemetry.totalVisitors : null} unit="명" tone="total" />
            </td>
          </tr>
          <tr className={css.bodyRow}>
            <th scope="row" className={css.rowHead}>
              <span className={css.rowLabelWrap}>
                <span className={css.rowIcon} data-kind="plays" aria-hidden="true">
                  <PlaysIcon />
                </span>
                <span>플레이</span>
              </span>
            </th>
            <td className={`${css.cell} ${css.colToday}`}>
              <Figure value={live ? telemetry.todayPlays : null} unit="판" tone="today" />
            </td>
            <td className={`${css.cell} ${css.colTotal}`}>
              <Figure value={live ? telemetry.totalPlays : null} unit="판" tone="total" />
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
