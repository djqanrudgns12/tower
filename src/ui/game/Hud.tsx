import { memo, useState, type Ref } from 'react';
import type { GameView } from '../../application/view';
import type { Balance } from '../../contracts/balance';
import type { MapBiome } from '../../game/r6/mapPhase';
import { fmtNumber } from '../copy';
import { LineIcon } from '../icons/LineIcon';
import { Card, IconButton } from '../kit';
import { BattleIcon, type BattleIconName } from './BattleIcon';
import { useGameTooltipHandlers, type TooltipData } from './GameTooltip';
import css from './Hud.module.css';
import { RelicStrip } from './RelicStrip';
import { RollingNumber } from './RollingNumber';

export type HudLayoutVariant = 'pillar' | 'bar' | 'compact-col' | 'ml-compact' | 'mobile-2tier';

interface Props {
  view: GameView;
  burning: Balance['burning'];
  mode: 'R' | 'S';
  compactRail?: boolean;
  /** V9.3 R6 통합 텔레메트리 명판 배치 형태. */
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
  biome?: MapBiome | undefined;
  biomeLabel?: string | undefined;
  biomeTitle?: string | undefined;
  phaseBadge?: string | undefined;
  phaseId?: string | undefined;
  phaseIndex?: number | undefined;
  affordableTowers?: readonly { readonly name: string; readonly cost: number }[] | undefined;
  nextCorrectGold?: number | undefined;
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

const CHAPTER_GLYPHS: Record<string, BattleIconName> = {
  morning_sun: 'chapter.morning_sun',
  high_noon: 'chapter.high_noon',
  golden_dusk: 'chapter.golden_dusk',
  blue_moon: 'chapter.blue_moon',
  mist_dawn: 'chapter.mist_dawn',
  jade_storm: 'chapter.jade_storm',
  amber_twilight: 'chapter.amber_twilight',
  amethyst_star: 'chapter.amethyst_star',
  aurora_ridge: 'chapter.aurora_ridge',
  solar_crown: 'chapter.solar_crown',
};

const CYCLE_STEP_LABELS = ['아침', '한낮', '노을', '달밤'] as const;

/** 골드 증감 팝업 배지: Hud 본체의 이중 렌더를 막기 위해 작은 독립 컴포넌트로 분리한다. */
const GoldDeltaBadge = memo(function GoldDeltaBadge({ gold, reducedMotion }: { gold: number; reducedMotion: boolean }) {
  const [fx, setFx] = useState({ gold, delta: 0, n: 0 });
  if (fx.gold !== gold) setFx({ gold, delta: gold - fx.gold, n: fx.n + 1 });
  if (reducedMotion || fx.n === 0 || fx.delta === 0) return null;
  return (
    <span key={fx.n} className={css.delta} data-sign={fx.delta > 0 ? 'gain' : 'spend'} aria-hidden="true">
      {fx.delta > 0 ? '+' : '−'}{fmtNumber(Math.abs(fx.delta))}
    </span>
  );
});

/**
 * 상태 카드 / V9.3 통합 지휘 명판 & 전장·챕터 크레스트:
 * - r6=false: 기존 v1(r5-battle-hud) 구조 100% 보존.
 * - r6=true: 스모크드 월넛 독립 모듈(#13100E + 샴페인 브라스 크라운).
 *   1단(미니맵·바이옴·시간대 StageCrest) | 2단(성문·웨이브·골드·점수 2×2 계기판) | 3단(통합 세그먼트 컨트롤 레일).
 */
export const Hud = memo(function Hud({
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
  biome,
  biomeLabel,
  biomeTitle,
  phaseBadge,
  phaseId = 'morning_sun',
  phaseIndex = 0,
  affordableTowers = [],
  nextCorrectGold,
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

  const phone = mode === 'S';
  const big = !phone && !compactRail;
  const low = ratio <= 0.34;
  const hitPhase = gate.hits > 0 ? (gate.hits % 2 ? 'a' : 'b') : undefined;
  const variant: HudLayoutVariant = layoutVariant ?? (phone ? 'mobile-2tier' : 'pillar');

  // Hooks는 항상 최상단에서 호출해 v1/r6 분기와 무관하게 호출 순서를 고정한다.
  const thumbUrl = biome
    ? `${import.meta.env.BASE_URL}assets/r6/ui/thumb-${biome}-${lightTheme ? 'day' : 'dark'}.webp`
    : undefined;
  const bossLeft = view.milestoneWave ? 0 : BOSS_INTERVAL - ((waveNo - 1) % BOSS_INTERVAL) - 1;
  const nextBossWave = view.milestoneWave ? waveNo : waveNo + bossLeft;
  const chapterGlyph = CHAPTER_GLYPHS[phaseId] ?? 'chapter.morning_sun';
  const phaseParts = phaseBadge ? phaseBadge.split(' · ') : null;
  const phaseName = phaseParts && phaseParts.length === 2 ? phaseParts[1] : phaseBadge;
  const curCycle = phaseIndex % 4;

  const crestTip: TooltipData | null = r6 && (biomeLabel || phaseBadge)
    ? {
        id: 'hud-crest',
        title: biomeTitle ?? biomeLabel ?? '전장 정보',
        badge: biomeLabel,
        subtitle: phaseBadge,
        thumbSrc: thumbUrl,
        accent: 'jade',
        progress: {
          segments: CYCLE_STEP_LABELS.map((label, i) => ({
            label,
            state: i < curCycle ? 'done' : i === curCycle ? 'active' : 'todo',
          })),
        },
        footer: `5웨이브마다 보스 등장 · ${lightTheme ? '낮 지형' : '어두운 밤 지형'}`,
      }
    : null;

  const gateTip: TooltipData | null = r6
    ? {
        id: 'hud-gate',
        title: '성문 내구도',
        badge: `${view.gateHp} / ${view.gateMaxHp}`,
        icon: 'gate',
        accent: low ? 'danger' : 'jade',
        body: low
          ? '위험해요! 성문이 얼마 남지 않았습니다. 타워를 보강하세요.'
          : '적이 성문에 닿으면 내구도가 줄어들고, 0이 되면 패배해요.',
        stats: [
          { label: '현재 상태', value: low ? '위기 (34% 이하)' : '안정', tone: low ? 'danger' : 'jade' },
          { label: '남은 비율', value: `${Math.round(ratio * 100)}%`, tone: low ? 'danger' : 'brass' },
        ],
      }
    : null;

  const waveTip: TooltipData | null = r6
    ? {
        id: 'hud-wave',
        title: waveNo <= 20 ? `${waveNo} / 20 웨이브` : `${waveNo} 웨이브`,
        badge: phaseName ?? '진행 중',
        icon: view.milestoneWave ? 'boss' : 'wave',
        accent: view.milestoneWave ? 'danger' : 'jade',
        body: view.milestoneWave
          ? '이번 웨이브는 강력한 보스가 나타나요! 단일·대공 화력을 점검하세요.'
          : `${nextBossWave}웨이브 보스 등장까지 ${bossLeft}웨이브 남았어요.`,
        stats: [
          { label: '현재 구간', value: phaseBadge ?? `${waveNo}웨이브`, tone: 'brass' },
          { label: '다음 보스', value: view.milestoneWave ? '이번 웨이브!' : `${nextBossWave}웨이브`, tone: view.milestoneWave ? 'danger' : 'muted' },
        ],
      }
    : null;

  const goldTip: TooltipData | null = r6
    ? {
        id: 'hud-gold',
        title: '보유 골드',
        badge: `${fmtNumber(view.gold)} G`,
        icon: 'gold',
        accent: 'brass',
        body: affordableTowers.length > 0
          ? `지금 바로 설치할 수 있어요: ${affordableTowers.map(t => `${t.name}(${fmtNumber(t.cost)})`).join(' · ')}`
          : '어휘 문제를 맞히거나 적을 처치해 골드를 모으세요.',
        stats: nextCorrectGold !== undefined
          ? [{ label: '다음 정답 보상', value: `+${fmtNumber(nextCorrectGold)} G`, tone: 'brass' }]
          : undefined,
      }
    : null;

  const scoreTip: TooltipData | null = r6
    ? {
        id: 'hud-score',
        title: '누적 점수',
        badge: `${fmtNumber(view.pt)} 점`,
        icon: 'score',
        accent: 'brass',
        body: '문제를 빠르고 정확하게 풀고 적을 막을수록 점수가 올라가요.',
        splitBar: {
          leftLabel: '문제 점수',
          leftValue: view.stats.ptFromQuestions,
          rightLabel: '처치 점수',
          rightValue: view.stats.ptFromKills,
        },
      }
    : null;

  const soundTip: TooltipData | null = r6 && onSound
    ? {
        id: 'hud-sound',
        title: soundOn ? '소리 켜짐' : '소리 꺼짐',
        badge: '단축키 M',
        icon: soundOn ? 'sound-on' : 'sound-off',
        accent: soundOn ? 'jade' : 'brass',
        body: soundOn ? '누르면 배경음과 효과음을 끕니다.' : '누르면 배경음과 효과음을 켭니다.',
      }
    : null;

  const themeTip: TooltipData | null = r6 && onToggleTheme
    ? {
        id: 'hud-theme',
        title: lightTheme ? '낮 지형 모드' : '밤 지형 모드',
        icon: lightTheme ? 'moon' : 'sun',
        accent: 'sky',
        body: lightTheme ? '어두운 밤 전장으로 전환해요.' : '밝은 낮 전장으로 전환해요.',
      }
    : null;

  const fsTip: TooltipData | null = r6 && fullscreenSupported && onToggleFullscreen
    ? {
        id: 'hud-fs',
        title: isFullscreen ? '전체화면 해제' : '전체화면 전환',
        badge: '단축키 F',
        icon: isFullscreen ? 'exit-fullscreen' : 'fullscreen',
        accent: isFullscreen ? 'jade' : 'brass',
        body: isFullscreen ? '창 모드로 돌아갑니다.' : '화면 여백 없이 전장을 크게 봅니다.',
      }
    : null;

  const pauseTip: TooltipData | null = r6
    ? {
        id: 'hud-pause',
        title: '일시정지 및 설정',
        badge: 'Esc',
        icon: 'pause',
        accent: 'brass',
        body: '전투를 멈추고 소리·글자 크기·도움말을 조절해요.',
      }
    : null;

  const crestHandlers = useGameTooltipHandlers(crestTip, { allowTap: true });
  const gateHandlers = useGameTooltipHandlers(gateTip, { allowTap: true });
  const waveHandlers = useGameTooltipHandlers(waveTip, { allowTap: true });
  const goldHandlers = useGameTooltipHandlers(goldTip, { allowTap: true });
  const scoreHandlers = useGameTooltipHandlers(scoreTip, { allowTap: true });
  const soundHandlers = useGameTooltipHandlers(soundTip);
  const themeHandlers = useGameTooltipHandlers(themeTip);
  const fsHandlers = useGameTooltipHandlers(fsTip);
  const pauseHandlers = useGameTooltipHandlers(pauseTip);

  if (r6) {
    const segFillCount = Math.round(ratio * GATE_SEGMENTS);
    const bossStep = ((waveNo - 1) % BOSS_INTERVAL) + 1;
    const isWrapup = view.phase === 'WAVE_WRAPUP';
    const isCompact = variant === 'compact-col' || variant === 'ml-compact' || variant === 'mobile-2tier';
    const iconSize = variant === 'ml-compact' ? 15 : variant === 'mobile-2tier' ? 18 : variant === 'compact-col' ? 19 : 21;

    const gateSocket = (
      <div
        className={`${css.socket} ${css.gateSocket}`}
        data-tutorial-metric="gate"
        role="meter"
        aria-label="성문"
        aria-valuemin={0}
        aria-valuemax={view.gateMaxHp}
        aria-valuenow={view.gateHp}
        data-low={low || undefined}
        data-hit={!reducedMotion ? hitPhase : undefined}
        {...gateHandlers.props}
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
        data-tutorial-metric="wave"
        data-boss={view.milestoneWave || undefined}
        role="img"
        aria-label={`웨이브 ${waveNo}${view.milestoneWave ? ', 보스 웨이브' : ''}`}
        {...waveHandlers.props}
      >
        <BattleIcon name={view.milestoneWave ? 'boss' : 'wave'} size={iconSize} className={css.emblem} />
        <div className={css.waveReadout}>
            <span className={`${css.waveVal} num`}>
            <strong>{waveNo}</strong>
            {waveNo <= 20 && <span className={css.valMuted}> / 20</span>}
          </span>
          {variant !== 'compact-col' && variant !== 'ml-compact' && (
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
      <div
        className={`${css.socket} ${css.goldSocket}`}
        data-tutorial-metric="gold"
        role="img"
        aria-label={`골드 ${view.gold}`}
        {...goldHandlers.props}
      >
        <BattleIcon name="gold" size={iconSize} className={css.emblem} />
        <span className={css.goldReadout}>
          <RollingNumber ref={goldRef} value={view.gold} className={`${css.goldVal} num`} reducedMotion={reducedMotion} />
          <GoldDeltaBadge gold={view.gold} reducedMotion={reducedMotion} />
        </span>
      </div>
    );

    const scoreSocket = (
      <div
        className={`${css.socket} ${css.scoreSocket}`}
        data-tutorial-metric="score"
        role="img"
        aria-label={`점수 ${view.pt}점, 문제 ${view.stats.ptFromQuestions} · 처치 ${view.stats.ptFromKills}`}
        {...scoreHandlers.props}
      >
        <BattleIcon name="score" size={variant === 'mobile-2tier' ? 17 : 19} className={css.emblem} />
        <span className={`${css.scoreVal} num`}>{fmtNumber(view.pt)}</span>
      </div>
    );

    const relics = relicInfo && view.relics.length > 0 ? (
      <div className={css.relicBox}>
        <RelicStrip balance={relicInfo} relics={view.relics} icons={icons} variant={variant === 'pillar' || variant === 'bar' ? 'icons' : 'count'} size={18} max={3} />
      </div>
    ) : null;

    const controls = (
      <div className={variant === 'pillar' ? css.ctrlRail : css.ctrlCluster}>
        {onSound && (
          <button
            type="button"
            className={css.ctrlBtn}
            aria-label={soundOn ? '소리 끄기' : '소리 켜기'}
            data-active={soundOn || undefined}
            onClick={() => onSound(!soundOn)}
            {...soundHandlers.props}
          >
            <BattleIcon name={soundOn ? 'sound-on' : 'sound-off'} size={17} />
          </button>
        )}
        {onToggleTheme && variant !== 'mobile-2tier' && variant !== 'compact-col' && (
          <button
            type="button"
            className={css.ctrlBtn}
            aria-label={lightTheme ? '어두운 화면으로 바꾸기' : '밝은 화면으로 바꾸기'}
            onClick={onToggleTheme}
            {...themeHandlers.props}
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
            data-active={isFullscreen || undefined}
            onClick={onToggleFullscreen}
            {...fsHandlers.props}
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
          onClick={onPause}
          {...pauseHandlers.props}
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
      >
        <BattleIcon name="check" size={14} />
        <span>방어 성공</span>
        <strong>마무리 문제</strong>
      </div>
    ) : null;

    return (
      <section
        className={css.plaque}
        data-tutorial-target="hud-metrics"
        data-variant={variant}
        data-compact={isCompact || undefined}
        data-gate-low={low || undefined}
        aria-label="전투 상태"
      >
        {variant === 'pillar' && (
          <>
            {(biomeLabel || phaseBadge) && (
              <div
                className={css.stageCrest}
                data-biome={biome ?? 'meadow'}
                {...crestHandlers.props}
              >
                <span className={css.biomeBar} aria-hidden="true" />
                {thumbUrl && (
                  <span className={css.thumbFrame} aria-hidden="true">
                    <img src={thumbUrl} width={26} height={18} alt="" draggable={false} />
                  </span>
                )}
                {biomeLabel && (
                  <span className={css.biomeText} data-biome-chip>{biomeLabel}</span>
                )}
                {biomeLabel && phaseBadge && <span className={css.crestPin} aria-hidden="true" />}
                {phaseBadge && (
                  <span className={css.phaseCapsule} data-phase={phaseId}>
                    <BattleIcon name={chapterGlyph} size={14} className={css.phaseGlyph} />
                    <span className={css.phaseText}>
                      {phaseParts && phaseParts.length === 2 ? (
                        <>
                          <span className={css.phaseRange}>{phaseParts[0]} · </span>
                          <strong>{phaseParts[1]}</strong>
                        </>
                      ) : phaseBadge}
                    </span>
                  </span>
                )}
                <span className={css.cycleRail} aria-hidden="true">
                  {[0, 1, 2, 3].map(seg => (
                    <span
                      key={seg}
                      className={css.cycleSeg}
                      data-state={seg < curCycle ? 'done' : seg === curCycle ? 'active' : 'todo'}
                    />
                  ))}
                </span>
              </div>
            )}
            <div className={css.plaqueGrid}>
              {gateSocket}
              {waveSocket}
              {goldSocket}
              {scoreSocket}
            </div>
            {controls}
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
            {biomeLabel && (
              <div className={css.stageMini} data-biome={biome ?? 'meadow'} {...crestHandlers.props}>
                {thumbUrl && (
                  <span className={css.thumbFrameMini} aria-hidden="true">
                    <img src={thumbUrl} width={20} height={14} alt="" draggable={false} />
                  </span>
                )}
                <span data-biome-chip>{biomeLabel}</span>
              </div>
            )}
            {relics}
            {wrapupBadge}
            {controls}
          </div>
        )}

        {variant === 'ml-compact' && (
          <div className={css.plaqueMlRow}>
            <div className={css.mlStatsGrid}>
              {gateSocket}
              {goldSocket}
              {waveSocket}
              {scoreSocket}
            </div>
            {relics}
            {wrapupBadge}
            <div className={css.mlBtns}>
              {onSound && (
                <button
                  type="button"
                  className={css.ctrlBtn}
                  aria-label={soundOn ? '소리 끄기' : '소리 켜기'}
                  data-active={soundOn || undefined}
                  onClick={() => onSound(!soundOn)}
                  {...soundHandlers.props}
                >
                  <BattleIcon name={soundOn ? 'sound-on' : 'sound-off'} size={15} />
                </button>
              )}
              <button
                type="button"
                className={`${css.ctrlBtn} ${css.pauseBtn}`}
                aria-label="일시정지"
                onClick={onPause}
                {...pauseHandlers.props}
              >
                <BattleIcon name="pause" size={15} />
              </button>
            </div>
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
                onClick={onPause}
                {...pauseHandlers.props}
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
                  data-active={soundOn || undefined}
                  onClick={() => onSound(!soundOn)}
                  {...soundHandlers.props}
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
                  data-active={isFullscreen || undefined}
                  onClick={onToggleFullscreen}
                  {...fsHandlers.props}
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
                onClick={onPause}
                {...pauseHandlers.props}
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
                <div className={css.stageMini} data-biome={biome ?? 'meadow'} {...crestHandlers.props}>
                  {thumbUrl ? (
                    <span className={css.thumbFrameMini} aria-hidden="true">
                      <img src={thumbUrl} width={18} height={12} alt="" draggable={false} />
                    </span>
                  ) : (
                    <span className={css.biomeDot} aria-hidden="true" />
                  )}
                  <span data-biome-chip>{biomeLabel}</span>
                </div>
              )}
              <div className={css.mobileBotCtrls}>
                {onSound && (
                  <button
                    type="button"
                    className={css.ctrlBtn}
                    aria-label={soundOn ? '소리 끄기' : '소리 켜기'}
                    data-active={soundOn || undefined}
                    onClick={() => onSound(!soundOn)}
                    {...soundHandlers.props}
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
                    data-active={isFullscreen || undefined}
                    onClick={onToggleFullscreen}
                    {...fsHandlers.props}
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
}, (prev, next) => (
  prev.view.gateHp === next.view.gateHp
  && prev.view.gateMaxHp === next.view.gateMaxHp
  && prev.view.wave === next.view.wave
  && prev.view.milestoneWave === next.view.milestoneWave
  && prev.view.gold === next.view.gold
  && prev.view.pt === next.view.pt
  && prev.view.stats.ptFromQuestions === next.view.stats.ptFromQuestions
  && prev.view.stats.ptFromKills === next.view.stats.ptFromKills
  && prev.view.battleStreak === next.view.battleStreak
  && prev.view.burningSecondsLeft === next.view.burningSecondsLeft
  && prev.view.relics === next.view.relics
  && prev.view.phase === next.view.phase
  && prev.burning === next.burning
  && prev.mode === next.mode
  && prev.compactRail === next.compactRail
  && prev.layoutVariant === next.layoutVariant
  && prev.goldRef === next.goldRef
  && prev.reducedMotion === next.reducedMotion
  && prev.relicInfo === next.relicInfo
  && prev.icons === next.icons
  && prev.r6 === next.r6
  && prev.remaining === next.remaining
  && prev.biome === next.biome
  && prev.biomeLabel === next.biomeLabel
  && prev.biomeTitle === next.biomeTitle
  && prev.phaseBadge === next.phaseBadge
  && prev.phaseId === next.phaseId
  && prev.phaseIndex === next.phaseIndex
  && prev.affordableTowers === next.affordableTowers
  && prev.nextCorrectGold === next.nextCorrectGold
  && prev.lightTheme === next.lightTheme
  && prev.soundOn === next.soundOn
  && prev.fullscreenSupported === next.fullscreenSupported
  && prev.isFullscreen === next.isFullscreen
  && prev.onToggleFullscreen === next.onToggleFullscreen
  && prev.onSound === next.onSound
  && prev.onToggleTheme === next.onToggleTheme
  && prev.onPause === next.onPause
));
