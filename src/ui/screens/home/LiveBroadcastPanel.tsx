import type { TelemetrySnapshot } from '../../../contracts/lobby';
import { fmtNumber } from '../../copy';
import css from './liveBroadcast.module.css';

interface Props {
  telemetry: TelemetrySnapshot;
}

/** 값이 바뀔 때만 다시 붙어 짧게 깜빡이도록 key를 값으로 준다(방송 기록판의 숫자 갱신 느낌). */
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
      {fmtNumber(value)}
      <span className={css.unit}>{unit}</span>
    </span>
  );
}

/**
 * 랭킹 패널 하단 중계 기록판.
 * 지금 접속(최근 5분 홈 방문 기기) · 오늘/누적 방문 기기 · 오늘/누적 판 수를 서버 집계로 보여 준다.
 * 서버 연결이 없거나 기록 공유를 끈 상태에서는 이 기기 기록과 섞이지 않게 숨긴다.
 */
export function LiveBroadcastPanel({ telemetry }: Props) {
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
          <tr>
            <td className={css.cornerCell} aria-hidden="true">
              <span className={css.liveTag}>
                <span className={css.liveDot} />
                {live ? 'LIVE' : 'SYNC'}
              </span>
              <span className={css.nowLine}>
                <span className={css.nowLabel}>지금</span>
                <span key={onlineText} className={css.nowNum}>{onlineText}</span>
                <span className={css.nowUnit}>명</span>
              </span>
            </td>
            <th scope="col" className={css.colHead}>오늘</th>
            <th scope="col" className={css.colHead}>누적</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className={css.rowHead}>방문자</th>
            <td className={css.cell}><Figure value={live ? telemetry.todayVisitors : null} unit="명" tone="today" /></td>
            <td className={css.cell}><Figure value={live ? telemetry.totalVisitors : null} unit="명" tone="total" /></td>
          </tr>
          <tr>
            <th scope="row" className={css.rowHead}>플레이</th>
            <td className={css.cell}><Figure value={live ? telemetry.todayPlays : null} unit="판" tone="today" /></td>
            <td className={css.cell}><Figure value={live ? telemetry.totalPlays : null} unit="판" tone="total" /></td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
