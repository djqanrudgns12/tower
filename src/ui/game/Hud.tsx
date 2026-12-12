import { BattleIcon } from './BattleIcon';
import { useState, type Ref } from 'react';
import type { Balance } from '../../contracts/balance';
import type { GameView } from '../../application/view';
import { bestLine, fmtNumber } from '../copy';
import { LineIcon } from '../icons/LineIcon';
import { Card, IconButton } from '../kit';
import css from './Hud.module.css';
import { RelicStrip } from './RelicStrip';
import { RollingNumber } from './RollingNumber';

interface Props {
  view: GameView;
  burning: Balance['burning'];
  mode: 'R' | 'S';
  compactRail?: boolean;
  /** 골드 칸(정답 금화가 날아갈 곳)을 화면이 알 수 있게 붙이는 ref. */
  goldRef?: Ref<HTMLElement>;
  reducedMotion?: boolean;
  /** 이 기기의 같은 학년·난이도 최고 기록(그 판 전까지, 판 안에서 바뀌지 않는다). 없으면 null·생략. */
  bestWave?: number | null;
  /** 원정 보물 이름·규칙을 읽을 밸런스(prd-r4 §7.2-F). 없으면 보물 칸을 그리지 않는다. 휴대폰 한 줄에는 자리가 없어 상황 카드가 보인다. */
  relicInfo?: Balance;
  /** 보물 아이콘(타워 초상화)용 전장 텍스처 그림. */
  icons?: Record<string, string>;
  r6?: boolean;
  remaining?: number;
  biomeLabel?: string | undefined;
  biomeTitle?: string | undefined;
  phaseBadge?: string | undefined;
  lightTheme?: boolean;
  soundOn?: boolean;
  onSound?(on: boolean): void;
  onToggleTheme?(): void;
  onPause(): void;
}


/** 연속 정답 불꽃 칸: 조건 수(balance.burning.streak)마다 한 바퀴 돌고, 불꽃(버닝) 중에는 가득 찬다(PRD §5). */
export function streakGems(view: Pick<GameView, 'burningSecondsLeft' | 'battleStreak'>, rule: Pick<Balance['burning'], 'streak'>) {
  const burning = view.burningSecondsLeft > 0;
  return { burning, lit: burning ? rule.streak : view.battleStreak % rule.streak };
}

/**
 * 상태 카드: 성문 막대, 골드, 웨이브, 전장 여정 명패(R6), 점수, 연속 정답 칸, 제어 버튼.
 * R6 넓은 화면(tactical)은 54px 고정 단일 줄에 3-클러스터 리듬으로 배치한다.
 */
export function Hud({ view, burning: rule, mode, compactRail = false, goldRef, reducedMotion = false, bestWave = null, relicInfo, icons = {}, r6 = false, remaining = 0, biomeLabel, biomeTitle, phaseBadge, lightTheme = true, soundOn = true, onSound, onToggleTheme, onPause }: Props) {
  const ratio = view.gateMaxHp ? view.gateHp / view.gateMaxHp : 0;
  const waveNo = Math.max(1, view.wave);
  const { burning, lit } = streakGems(view, rule);
  const speed = `공격 속도 +${rule.attackSpeedBP / 100}%`;
  const [gate, setGate] = useState({ hp: view.gateHp, hits: 0, lost: 0 });
  if (gate.hp !== view.gateHp) {
    const lost = view.gateHp < gate.hp;
    setGate({ hp: view.gateHp, hits: lost ? gate.hits + 1 : gate.hits, lost: lost ? gate.hp - view.gateHp : gate.lost });
  }
  // 골드 증감 표식(+19 / −60): 값이 바뀔 때마다 칩 위로 잠깐 떠올랐다 사라진다. 화면 읽기는 골드 칸의 aria-label이 맡는다.
  const [goldFx, setGoldFx] = useState({ gold: view.gold, delta: 0, n: 0 });
  if (goldFx.gold !== view.gold) setGoldFx({ gold: view.gold, delta: view.gold - goldFx.gold, n: goldFx.n + 1 });
  const phone = mode === 'S';
  const big = !phone && !compactRail;
  const low = ratio <= 0.34;
  // 피격 흔들림은 짝·홀 두 키프레임을 번갈아 걸어 연속으로 맞아도 다시 재생된다.
  const hitPhase = gate.hits > 0 ? (gate.hits % 2 ? 'a' : 'b') : undefined;

  const gateMeter = (
    <div className={css.gate} role="meter" aria-label="성문" aria-valuemin={0} aria-valuemax={view.gateMaxHp} aria-valuenow={view.gateHp} title="성문"
      data-low={(r6 && low) || undefined} data-hit={r6 && !reducedMotion ? hitPhase : undefined}>
      <BattleIcon name="gate" size={phone ? 18 : 20} />
      {r6 && !phone && <span className={css.metricLabel} aria-hidden="true">성문</span>}
      <span className={css.track}>
        <span className={css.fill} data-low={low || undefined} style={{ transform: `scaleX(${Math.max(0, Math.min(1, ratio))})` }} />
        {gate.hits > 0 && <span key={gate.hits} className={css.hit} />}
      </span>
      <span className={css.gateNum}>
        {view.gateHp}<span className={css.of}>/{view.gateMaxHp}</span>
        {r6 && !reducedMotion && gate.hits > 0 && <span key={gate.hits} className={css.delta} data-sign="hurt" aria-hidden="true">−{gate.lost}</span>}
      </span>
    </div>
  );
  const pause = <IconButton label="일시정지" icon={<LineIcon name="hud/pause" />} showLabel={r6 && !phone} variant="secondary" still={!phone} className={css.pause} onClick={onPause} />;
  const gold = (
    <span className={css.gold} role="img" aria-label={`골드 ${view.gold}`} title="골드">
      <BattleIcon name="coin" size={big && !r6 ? 26 : 18} />
      {r6 && !phone && <span className={css.metricLabel} aria-hidden="true">골드</span>}
      <RollingNumber ref={goldRef} value={view.gold} className={big ? css.goldBig : css.goldNum} reducedMotion={reducedMotion} />
      {r6 && !reducedMotion && goldFx.n > 0 && goldFx.delta !== 0 && (
        <span key={goldFx.n} className={css.delta} data-sign={goldFx.delta > 0 ? 'gain' : 'spend'} aria-hidden="true">
          {goldFx.delta > 0 ? '+' : '−'}{fmtNumber(Math.abs(goldFx.delta))}
        </span>
      )}
    </span>
  );
  const best = bestLine(bestWave, waveNo, view.completedWave, phone || !big);
  const wave = (
    <span className={css.waveCell}>
      <span className={css.stat} data-boss={view.milestoneWave || undefined} role="img" aria-label={`웨이브 ${waveNo}${view.milestoneWave ? ', 보스 웨이브' : ''}`} title="웨이브">
        <BattleIcon name="wave" size={phone ? 16 : 18} />
        {r6 && !phone && <span className={css.metricLabel} aria-hidden="true">웨이브</span>}
        <strong>{waveNo}{r6 && waveNo <= 20 ? <span className={css.waveMax}> / 20</span> : ''}</strong>
        {r6 && !phone && view.milestoneWave && <span className={css.bossChip} aria-hidden="true">보스</span>}
      </span>
      {best && <span className={css.best} data-kind={best.kind} data-calm={reducedMotion || undefined}>{best.text}</span>}
    </span>
  );
  const score = (
    <span
      className={`${css.stat} ${css.score}`}
      role="img"
      aria-label={`점수 ${view.pt}점, 문제 ${view.stats.ptFromQuestions} · 처치 ${view.stats.ptFromKills}`}
      title={`점수 · 문제 ${fmtNumber(view.stats.ptFromQuestions)} · 처치 ${fmtNumber(view.stats.ptFromKills)}`}
    >
      <BattleIcon name="star" size={16} />
      {r6 && !phone && <span className={css.metricLabel} aria-hidden="true">점수</span>}
      <span>{fmtNumber(view.pt)}</span>
    </span>
  );
  // 연속 정답 칸 묶음: r5-battle-hud.test.ts의 12태그 골격 동일성 보존.
  const flameSize = phone ? 16 : 18;
  const flames = (
    <span
      className={css.flames}
      data-burning={burning || undefined}
      data-calm={reducedMotion || undefined}
      role="img"
      aria-label={burning ? `연속 정답 보너스 ${view.burningSecondsLeft}초 남음, ${speed}` : `연속 정답 ${lit}/${rule.streak}, 다 모으면 보너스 ${speed}`}
      title={burning ? `연속 정답 보너스 · ${speed}` : `연속 정답 · 다 모으면 보너스(${speed})`}
    >
      <span className={css.gems}>
        {r6 ? (
          <>
            <LineIcon name="status/burn" size={flameSize} />
            {!phone && <span className={css.metricLabel} aria-hidden="true">연속</span>}
            <span className={css.streakDots} aria-hidden="true">
              {Array.from({ length: rule.streak }, (_, i) => (
                <span key={i} className={css.streakDot} data-lit={i < lit || undefined} />
              ))}
            </span>
            <strong>{lit}/{rule.streak}</strong>
          </>
        ) : Array.from({ length: rule.streak }, (_, i) => (
          <BattleIcon key={i} name="flame" size={flameSize} className={(i < lit ? css.lit : css.unlit) ?? ''} />
        ))}
      </span>
      <span className={css.burn}>
        <BattleIcon name="flame" size={flameSize} />
        <span className={css.burnNum}>{view.burningSecondsLeft}초</span>
      </span>
    </span>
  );

  const relics = relicInfo && !phone ? <RelicStrip balance={relicInfo} relics={view.relics} icons={icons} variant={big ? 'icons' : 'count'} /> : null;
  const phaseParts = phaseBadge ? phaseBadge.split(' · ') : null;

  if (r6) {
    return (
      <Card as="section" material="plaque" className={`${css.hud} ${css.tactical}`} data-gate-low={low || undefined} aria-label="전투 상태">
        {gateMeter}
        {gold}
        {wave}
        {!phone && (biomeLabel || phaseBadge) && (
          <span className={css.stagePlaque}>
            {biomeLabel && <span className={css.biomeDot} aria-hidden="true" />}
            {biomeLabel && <span className={css.biomeText} data-biome-chip title={biomeTitle ?? biomeLabel}>{biomeLabel}</span>}
            {biomeLabel && phaseBadge && <span className={css.plaqueDivider} aria-hidden="true" />}
            {phaseBadge && (
              <span className={css.phaseText}>
                {phaseParts && phaseParts.length === 2 ? (
                  <>
                    <span className={css.phaseRange}>{phaseParts[0]} · </span>
                    <strong>{phaseParts[1]}</strong>
                  </>
                ) : phaseBadge}
              </span>
            )}
          </span>
        )}
        {!phone && (
          view.phase === 'WAVE_WRAPUP' ? (
            <span
              className={`${css.stat} ${css.wrapup}`}
              role="status"
              aria-label="방어 성공 · 마무리 문제를 풀면 다음 웨이브"
              title="방어 성공 · 마무리 문제를 풀면 다음 웨이브"
            >
              <LineIcon name="hud/check" size={16} />
              <span className={css.metricLabel} aria-hidden="true">방어 성공</span>
              <strong>마무리 문제</strong>
            </span>
          ) : (
            <span className={css.stat} role="img" aria-label={`남은 적 ${remaining}마리`} title="남은 적">
              <LineIcon name="hud/enemies" size={16} />
              <span className={css.metricLabel} aria-hidden="true">남은 적</span>
              <strong>{fmtNumber(remaining)}</strong>
            </span>
          )
        )}
        {flames}
        {!phone && relics}
        {!phone && score}
        {!phone && onSound && (
          <IconButton
            label={soundOn ? '소리 끄기' : '소리 켜기'}
            icon={<LineIcon name={soundOn ? 'hud/sound-on' : 'hud/sound-off'} />}
            variant="secondary"
            still
            className={css.hudIconBtn}
            onClick={() => onSound(!soundOn)}
          />
        )}
        {!phone && onToggleTheme && (
          <IconButton
            label={lightTheme ? '어두운 화면으로 바꾸기' : '밝은 화면으로 바꾸기'}
            icon={<LineIcon name={lightTheme ? 'hud/moon' : 'hud/sun'} />}
            variant="secondary"
            still
            className={css.hudIconBtn}
            onClick={onToggleTheme}
          />
        )}
        {pause}
      </Card>
    );
  }
  if (phone) {
    return (
      <Card material="plaque" className={`${css.hud} ${css.bar}`}>
        {gateMeter}
        {gold}
        {wave}
        {flames}
        {pause}
      </Card>
    );
  }
  return (
    <Card material="plaque" className={`${css.hud} ${big ? css.rail : css.compact}`}>
      <div className={css.row}>
        {gateMeter}
        {pause}
      </div>
      {big ? (
        <>
          <div className={css.row}>
            {gold}
            {flames}
          </div>
          <div className={css.row}>
            {wave}
            {relics}
            {score}
          </div>
        </>
      ) : (
        <div className={css.row}>
          {gold}
          {wave}
          {relics}
          {score}
          {flames}
        </div>
      )}
    </Card>
  );
}
