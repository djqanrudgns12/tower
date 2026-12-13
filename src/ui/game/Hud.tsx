import { useState, type Ref } from 'react';
import type { GameView } from '../../application/view';
import type { Balance } from '../../contracts/balance';
import { fmtNumber } from '../copy';
import { LineIcon } from '../icons/LineIcon';
import { Card, IconButton } from '../kit';
import { BattleIcon } from './BattleIcon';
import css from './Hud.module.css';
import { RelicStrip } from './RelicStrip';
import { RollingNumber } from './RollingNumber';

export type HudLayoutVariant = 'pillar' | 'bar' | 'compact-col' | 'mobile-2tier';

interface Props {
  view: GameView;
  burning: Balance['burning'];
  mode: 'R' | 'S';
  compactRail?: boolean;
  /** V9.2 R6 통합 텔레메트리 명판 배치 형태. */
  layoutVariant?: HudLayoutVariant | undefined;
  /** 골드 칸(정답 금화가 날아갈 곳)을 화면이 알 수 있게 붙이는 ref. */
  goldRef?: Ref<HTMLElement>;
  reducedMotion?: boolean;
  /** 레거시 v1 최고 기록 호환용. R6 명판에서는 표시하지 않는다. */
  bestWave?: number | null;
  relicInfo?: Balance;
  icons?: Record<string, string>;
  r6?: boolean;
  remaining?: number;
  biomeLabel?: string | undefined;
  biomeTitle?: string | undefined;
  phaseBadge?: string | undefined;
  lightTheme?: boolean;
  soundOn?: boolean;
  fullscreenSupported?: boolean;
  isFullscreen?: boolean;
  onToggleFullscreen?(): void;
  onSound?(on: boolean): void;
  onToggleTheme?(): void;
  onPause(): void;
}

/** 연속 정답 불꽃 칸: 조건 수(balance.burning.streak)마다 한 바퀴 돌고, 불꽃 중에는 가득 찬다. */
export function streakGems(view: Pick<GameView, 'burningSecondsLeft' | 'battleStreak'>, rule: Pick<Balance['burning'], 'streak'>) {
  const burning = view.burningSecondsLeft > 0;
  return { burning, lit: burning ? rule.streak : view.battleStreak % rule.streak };
}

const GATE_SEGMENTS = 5;
const BOSS_INTERVAL = 5;

/**
 * 상태 카드 / V9.2 통합 텔레메트리 명판:
 * - r6=false: 기존 v1(r5-battle-hud) 구조 100% 보존.
 * - r6=true: 스모크드 월넛 통합 명판(#141210 + 플러시 오목 소켓, 돌출 0px).
 *   구역 1(성문 5칸 비취 게이지 + 웨이브/보스 진행선) | 구역 2(골드 + 점수 방패) | 구역 3(소리·테마·전체화면·일시정지 + 유물).
 */
export function Hud({
  view,
  burning: rule,
  mode,
  compactRail = false,
  layoutVariant,
  goldRef,
  reducedMotion = false,
  relicInfo,
  icons = {},
  r6 = false,
  biomeLabel,
  biomeTitle,
  phaseBadge,
  lightTheme = true,
  soundOn = true,
  fullscreenSupported = false,
  isFullscreen = false,
  onToggleFullscreen,
  onSound,
  onToggleTheme,
  onPause,
}: Props) {
  const ratio = view.gateMaxHp ? Math.max(0, Math.min(1, view.gateHp / view.gateMaxHp)) : 0;
  const waveNo = Math.max(1, view.wave);
  const { burning, lit } = streakGems(view, rule);
  const speed = `공격 속도 +${rule.attackSpeedBP / 100}%`;
  const [gate, setGate] = useState({ hp: view.gateHp, hits: 0, lost: 0 });
  if (gate.hp !== view.gateHp) {
    const lost = view.gateHp < gate.hp;
    setGate({ hp: view.gateHp, hits: lost ? gate.hits + 1 : gate.hits, lost: lost ? gate.hp - view.gateHp : gate.lost });
  }
  const [goldFx, setGoldFx] = useState({ gold: view.gold, delta: 0, n: 0 });
  if (goldFx.gold !== view.gold) setGoldFx({ gold: view.gold, delta: view.gold - goldFx.gold, n: goldFx.n + 1 });

  const phone = mode === 'S';
  const big = !phone && !compactRail;
  const low = ratio <= 0.34;
  const hitPhase = gate.hits > 0 ? (gate.hits % 2 ? 'a' : 'b') : undefined;
  const variant: HudLayoutVariant = layoutVariant ?? (phone ? 'mobile-2tier' : 'pillar');

  if (r6) {
    const segFillCount = Math.round(ratio * GATE_SEGMENTS);
    const bossStep = ((waveNo - 1) % BOSS_INTERVAL) + 1;
    const isWrapup = view.phase === 'WAVE_WRAPUP';
    const isCompact = variant === 'compact-col' || variant === 'mobile-2tier';
    const iconSize = variant === 'mobile-2tier' ? 17 : variant === 'compact-col' ? 18 : 20;
    const phaseParts = phaseBadge ? phaseBadge.split(' · ') : null;

    const gateSocket = (
      <div
        className={`${css.socket} ${css.gateSocket}`}
        role="meter"
        aria-label="성문"
        aria-valuemin={0}
        aria-valuemax={view.gateMaxHp}
        aria-valuenow={view.gateHp}
        title={`성문 ${view.gateHp}/${view.gateMaxHp}`}
        data-low={low || undefined}
        data-hit={!reducedMotion ? hitPhase : undefined}
      >
        <BattleIcon name="gate" size={iconSize} className={css.emblem} />
        <div className={css.gateReadout}>
          <span className={`${css.gateVal} num`}>
            {view.gateHp}<span className={css.valMuted}>/{view.gateMaxHp}</span>
          </span>
          <span className={css.segTrack} aria-hidden="true">
            {Array.from({ length: GATE_SEGMENTS }, (_, i) => (
              <span key={i} className={css.segCell} data-on={i < segFillCount || undefined} data-low={low || undefined} />
            ))}
          </span>
          {!reducedMotion && gate.hits > 0 && (
            <span key={gate.hits} className={css.delta} data-sign="hurt" aria-hidden="true">−{gate.lost}</span>
          )}
        </div>
      </div>
    );

    const waveSocket = (
      <div
        className={`${css.socket} ${css.waveSocket}`}
        data-boss={view.milestoneWave || undefined}
        role="img"
        aria-label={`웨이브 ${waveNo}${view.milestoneWave ? ', 보스 웨이브' : ''}`}
        title={biomeTitle ? `${biomeTitle} · ${waveNo}웨이브` : `${waveNo}웨이브`}
      >
        <BattleIcon name={view.milestoneWave ? 'boss' : 'wave'} size={iconSize} className={css.emblem} />
        <div className={css.waveReadout}>
          <span className={`${css.waveVal} num`}>
            <strong>{waveNo}</strong>
            {waveNo <= 20 && <span className={css.valMuted}> / 20</span>}
          </span>
          {variant !== 'compact-col' && (
            <span className={css.bossTrack} aria-hidden="true">
              {Array.from({ length: BOSS_INTERVAL }, (_, i) => {
                const step = i + 1;
                const done = step < bossStep;
                const active = step === bossStep;
                const boss = step === BOSS_INTERVAL;
                return (
                  <span
                    key={step}
                    className={boss ? css.bossDiamond : css.bossNode}
                    data-done={done || undefined}
                    data-active={active || undefined}
                  />
                );
              })}
            </span>
          )}
        </div>
      </div>
    );

    const goldSocket = (
      <div className={`${css.socket} ${css.goldSocket}`} role="img" aria-label={`골드 ${view.gold}`} title="골드">
        <BattleIcon name="gold" size={iconSize} className={css.emblem} />
        <span className={css.goldReadout}>
          <RollingNumber ref={goldRef} value={view.gold} className={`${css.goldVal} num`} reducedMotion={reducedMotion} />
          {!reducedMotion && goldFx.n > 0 && goldFx.delta !== 0 && (
            <span key={goldFx.n} className={css.delta} data-sign={goldFx.delta > 0 ? 'gain' : 'spend'} aria-hidden="true">
              {goldFx.delta > 0 ? '+' : '−'}{fmtNumber(Math.abs(goldFx.delta))}
            </span>
          )}
        </span>
      </div>
    );

    const scoreSocket = (
      <div
        className={`${css.socket} ${css.scoreSocket}`}
        role="img"
        aria-label={`점수 ${view.pt}점, 문제 ${view.stats.ptFromQuestions} · 처치 ${view.stats.ptFromKills}`}
        title={`점수 ${fmtNumber(view.pt)} · 문제 ${fmtNumber(view.stats.ptFromQuestions)} · 처치 ${fmtNumber(view.stats.ptFromKills)}`}
      >
        <BattleIcon name="score" size={variant === 'mobile-2tier' ? 16 : 18} className={css.emblem} />
        <span className={`${css.scoreVal} num`}>{fmtNumber(view.pt)}</span>
      </div>
    );

    const relics = relicInfo && view.relics.length > 0 ? (
      <div className={css.relicBox}>
        <RelicStrip balance={relicInfo} relics={view.relics} icons={icons} variant={variant === 'pillar' || variant === 'bar' ? 'icons' : 'count'} size={18} max={3} />
      </div>
    ) : null;

    const controls = (
      <div className={css.ctrlCluster}>
        {onSound && (
          <button
            type="button"
            className={css.ctrlBtn}
            aria-label={soundOn ? '소리 끄기' : '소리 켜기'}
            title={soundOn ? '소리 끄기 (M)' : '소리 켜기 (M)'}
            data-active={soundOn || undefined}
            onClick={() => onSound(!soundOn)}
          >
            <BattleIcon name={soundOn ? 'sound-on' : 'sound-off'} size={17} />
          </button>
        )}
        {onToggleTheme && variant !== 'mobile-2tier' && variant !== 'compact-col' && (
          <button
            type="button"
            className={css.ctrlBtn}
            aria-label={lightTheme ? '어두운 화면으로 바꾸기' : '밝은 화면으로 바꾸기'}
            title={lightTheme ? '어두운 화면으로 바꾸기' : '밝은 화면으로 바꾸기'}
            onClick={onToggleTheme}
          >
            <BattleIcon name={lightTheme ? 'moon' : 'sun'} size={16} />
          </button>
        )}
        {fullscreenSupported && onToggleFullscreen && (
          <button
            type="button"
            className={`${css.ctrlBtn} ${variant === 'bar' ? css.ctrlBtnText : ''}`}
            aria-label={isFullscreen ? '전체화면 나가기' : '전체화면'}
            aria-pressed={isFullscreen}
            title={isFullscreen ? '전체화면 나가기 (F)' : '전체화면 (F)'}
            data-active={isFullscreen || undefined}
            onClick={onToggleFullscreen}
          >
            <BattleIcon name={isFullscreen ? 'exit-fullscreen' : 'fullscreen'} size={16} />
            {variant === 'bar' && (
              <span className={css.ctrlLabel}>{isFullscreen ? '해제' : '전체'}</span>
            )}
          </button>
        )}
        <button
          type="button"
          className={`${css.ctrlBtn} ${css.pauseBtn} ${variant === 'bar' ? css.ctrlBtnText : ''}`}
          aria-label="일시정지"
          title="일시정지 (Esc)"
          onClick={onPause}
        >
          <BattleIcon name="pause" size={16} />
          {variant === 'bar' && <span className={css.ctrlLabel}>일시정지</span>}
        </button>
      </div>
    );

    const wrapupBadge = isWrapup ? (
      <div
        className={css.wrapupBar}
        role="status"
        aria-label="방어 성공 · 마무리 문제를 풀면 다음 웨이브"
        title="방어 성공 · 마무리 문제를 풀면 다음 웨이브"
      >
        <BattleIcon name="check" size={14} />
        <span>방어 성공</span>
        <strong>마무리 문제</strong>
      </div>
    ) : null;

    return (
      <section
        className={css.plaque}
        data-variant={variant}
        data-compact={isCompact || undefined}
        data-gate-low={low || undefined}
        aria-label="전투 상태"
      >
        {variant === 'pillar' && (
          <>
            {(biomeLabel || phaseBadge) && (
              <div className={css.stageRibbon} title={biomeTitle ?? biomeLabel}>
                {biomeLabel && (
                  <span className={css.biomeGroup}>
                    <span className={css.biomeDot} aria-hidden="true" />
                    <span className={css.biomeText} data-biome-chip>{biomeLabel}</span>
                  </span>
                )}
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
              </div>
            )}
            <div className={css.plaqueTopBar}>
              {controls}
            </div>
            <div className={css.plaqueGrid}>
              {gateSocket}
              {waveSocket}
              {goldSocket}
              {scoreSocket}
            </div>
            {relics}
            {wrapupBadge}
          </>
        )}

        {variant === 'bar' && (
          <div className={css.plaqueBarRow}>
            {gateSocket}
            {waveSocket}
            {goldSocket}
            {scoreSocket}
            {relics}
            {wrapupBadge}
            {controls}
          </div>
        )}

        {variant === 'compact-col' && (
          <>
            <div className={css.plaqueCompactTop}>
              {gateSocket}
              {goldSocket}
              <button
                type="button"
                className={`${css.ctrlBtn} ${css.pauseBtn}`}
                aria-label="일시정지"
                title="일시정지 (Esc)"
                onClick={onPause}
              >
                <BattleIcon name="pause" size={16} />
              </button>
            </div>
            <div className={css.plaqueCompactSub}>
              {waveSocket}
              {scoreSocket}
              {relics}
              {wrapupBadge}
              {onSound && (
                <button
                  type="button"
                  className={css.ctrlBtn}
                  aria-label={soundOn ? '소리 끄기' : '소리 켜기'}
                  title={soundOn ? '소리 끄기 (M)' : '소리 켜기 (M)'}
                  data-active={soundOn || undefined}
                  onClick={() => onSound(!soundOn)}
                >
                  <BattleIcon name={soundOn ? 'sound-on' : 'sound-off'} size={16} />
                </button>
              )}
              {fullscreenSupported && onToggleFullscreen && (
                <button
                  type="button"
                  className={css.ctrlBtn}
                  aria-label={isFullscreen ? '전체화면 나가기' : '전체화면'}
                  aria-pressed={isFullscreen}
                  title={isFullscreen ? '전체화면 나가기 (F)' : '전체화면 (F)'}
                  data-active={isFullscreen || undefined}
                  onClick={onToggleFullscreen}
                >
                  <BattleIcon name={isFullscreen ? 'exit-fullscreen' : 'fullscreen'} size={16} />
                </button>
              )}
            </div>
          </>
        )}

        {variant === 'mobile-2tier' && (
          <>
            <div className={css.plaqueMobileTop}>
              {gateSocket}
              {waveSocket}
              <button
                type="button"
                className={`${css.ctrlBtn} ${css.pauseBtn}`}
                aria-label="일시정지"
                title="일시정지 (Esc)"
                onClick={onPause}
              >
                <BattleIcon name="pause" size={16} />
              </button>
            </div>
            <div className={css.plaqueMobileBot}>
              {goldSocket}
              {scoreSocket}
              {relics}
              {wrapupBadge}
              {biomeLabel && (
                <span className={css.stageMini} title={biomeTitle ?? biomeLabel}>
                  <span className={css.biomeDot} aria-hidden="true" />
                  <span data-biome-chip>{biomeLabel}</span>
                </span>
              )}
              <div className={css.mobileBotCtrls}>
                {onSound && (
                  <button
                    type="button"
                    className={css.ctrlBtn}
                    aria-label={soundOn ? '소리 끄기' : '소리 켜기'}
                    title={soundOn ? '소리 끄기 (M)' : '소리 켜기 (M)'}
                    data-active={soundOn || undefined}
                    onClick={() => onSound(!soundOn)}
                  >
                    <BattleIcon name={soundOn ? 'sound-on' : 'sound-off'} size={16} />
                  </button>
                )}
                {fullscreenSupported && onToggleFullscreen && (
                  <button
                    type="button"
                    className={css.ctrlBtn}
                    aria-label={isFullscreen ? '전체화면 나가기' : '전체화면'}
                    aria-pressed={isFullscreen}
                    title={isFullscreen ? '전체화면 나가기 (F)' : '전체화면 (F)'}
                    data-active={isFullscreen || undefined}
                    onClick={onToggleFullscreen}
                  >
                    <BattleIcon name={isFullscreen ? 'exit-fullscreen' : 'fullscreen'} size={16} />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    );
  }

  // ── 레거시 v1 (?balance=v1) 보존 분기 (r5-battle-hud.test.ts 100% 호환) ──
  const gateMeter = (
    <div className={css.gate} role="meter" aria-label="성문" aria-valuemin={0} aria-valuemax={view.gateMaxHp} aria-valuenow={view.gateHp} title="성문">
      <BattleIcon name="gate" size={phone ? 18 : 20} />
      <span className={css.track}>
        <span className={css.fill} data-low={low || undefined} style={{ transform: `scaleX(${ratio})` }} />
        {gate.hits > 0 && <span key={gate.hits} className={css.hit} />}
      </span>
      <span className={css.gateNum}>{view.gateHp}<span className={css.of}>/{view.gateMaxHp}</span></span>
    </div>
  );
  const pause = <IconButton label="일시정지" icon={<LineIcon name="hud/pause" />} variant="secondary" still={!phone} className={css.pause} onClick={onPause} />;
  const gold = (
    <span className={css.gold} role="img" aria-label={`골드 ${view.gold}`} title="골드">
      <BattleIcon name="coin" size={big ? 26 : 18} />
      <RollingNumber ref={goldRef} value={view.gold} className={big ? css.goldBig : css.goldNum} reducedMotion={reducedMotion} />
    </span>
  );
  const wave = (
    <span className={css.waveCell}>
      <span className={css.stat} data-boss={view.milestoneWave || undefined} role="img" aria-label={`웨이브 ${waveNo}${view.milestoneWave ? ', 보스 웨이브' : ''}`} title="웨이브">
        <BattleIcon name="wave" size={phone ? 16 : 18} />
        <strong>{waveNo}</strong>
      </span>
    </span>
  );
  const score = (
    <span className={`${css.stat} ${css.score}`} role="img" aria-label={`점수 ${view.pt}점`}>
      <BattleIcon name="star" size={16} />
      <span>{fmtNumber(view.pt)}</span>
    </span>
  );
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
        {Array.from({ length: rule.streak }, (_, i) => (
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
          <div className={css.row}>{gold}{flames}</div>
          <div className={css.row}>{wave}{relics}{score}</div>
        </>
      ) : (
        <div className={css.row}>{gold}{wave}{relics}{score}{flames}</div>
      )}
    </Card>
  );
}
