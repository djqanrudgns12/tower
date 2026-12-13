import { memo } from 'react';
import { BattleIcon } from './BattleIcon';
import { fmtNumber } from '../copy';
import css from './WaveBand.module.css';

interface Props {
  wave: number;
  boss: boolean;
  /** 'start'는 웨이브 시작, 'clear'는 웨이브 방어 성공 띠. 기본은 시작. */
  kind?: 'start' | 'clear';
  /** 방어 성공 띠에 붙이는 웨이브 생존 골드(0이면 칩 없음). */
  gold?: number;
  /** 보스 웨이브: 이번 종족 보스 초상화(wavePreview의 bossFoe → foeIconUrl). */
  bossArt?: string | undefined;
  onDone(): void;
}

/**
 * 전장 위 가운데 배너(R4 PRD §9.2 → 2026-12 UI 고도화): 약 1.3초 동안 위에서 내려와 머문 뒤 올라가며 사라진다.
 * - 시작: 틸 웨이브 표식 + 작은 머리말 '웨이브 시작' + 큰 'N웨이브'
 * - 보스: 붉은 면 + 머리말 '보스 웨이브'(+ 보스 초상화가 있으면 함께)
 * - 방어 성공: 틸 체크 + '방어 성공' + 받은 웨이브 골드 칩
 * 움직임을 줄이면(OS·게임 설정) 자리에서 나타났다 사라진다. 화면 읽기에는 상태 카드·알림이 이미 알리므로 숨긴다.
 */
export const WaveBand = memo(function WaveBand({ wave, boss, kind = 'start', gold = 0, bossArt, onDone }: Props) {
  const clear = kind === 'clear';
  const kicker = clear ? '방어 성공' : boss ? '보스 웨이브' : '웨이브 시작';
  return (
    <div className={css.band} data-kind={kind} data-boss={(!clear && boss) || undefined} aria-hidden="true" onAnimationEnd={e => { if (e.target === e.currentTarget) onDone(); }}>
      <span className={css.emblem}>
        {!clear && boss && bossArt
          ? <img className={css.boss} src={bossArt} alt="" draggable={false} />
          : clear
            ? <BattleIcon name="check" size={24} />
            : <BattleIcon name={boss ? 'boss' : 'wave'} size={24} />}
      </span>
      <span className={css.copy}>
        <span className={css.kicker}>{kicker}</span>
        <span className={css.text}>{wave}웨이브</span>
      </span>
      {clear && gold > 0 && (
        <span className={css.reward}>
          <BattleIcon name="coin" size={18} />
          +{fmtNumber(gold)}
        </span>
      )}
    </div>
  );
});
