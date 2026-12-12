import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { BGM_STEPS, SFX_STEPS, type FontScale, type VolumeStepBgm, type VolumeStepSfx } from '../../application/session';
import type { PauseReason } from '../../domain/types';
import type { MapBiome } from '../../game/r6/mapPhase';
import { fmtNumber, PAUSE_COPY, RENDER_WAIT } from '../copy';
import { LineIcon } from '../icons/LineIcon';
import { Button, Modal, nextSegment, Segmented } from '../kit';
import { PauseBackdropDecor, PauseBookmarkRibbon } from './PauseDecor';
import css from './PauseOverlay.module.css';

export interface PauseSummary {
  wave: number;
  totalWaves?: number | undefined;
  gateHp: number;
  gateMaxHp: number;
  gold: number;
  correct: number;
}

interface Props {
  reasons: PauseReason[];
  /** 화면(WebGL)이 아직 돌아오지 않았다. ‘계속’을 막되 포커스는 받도록 aria-disabled를 쓴다. */
  renderLost: boolean;
  fontScale: FontScale;
  soundOn: boolean;
  /** R6 학년 바이옴(쉼터 디오라마 원화 선택). */
  biome?: MapBiome | undefined;
  /** 여정 배지 라벨(예: '5학년 · 황토'). */
  biomeLabel?: string | undefined;
  /** 난이도/모드 라벨(예: '보통' · '연습'). */
  difficultyLabel?: string | undefined;
  /** 현재 판 비유출 진행 요약(웨이브·성문·골드·맞힌 낱말). */
  summary?: PauseSummary | undefined;
  /** 밝은 화면 여부(낮/밤 쉼터 원화 및 실시간 테마 전환 연동). */
  lightTheme?: boolean | undefined;
  bgmVolume?: number | undefined;
  sfxVolume?: number | undefined;
  onResume(): void;
  onFont(scale: FontScale): void;
  onSound(on: boolean): void;
  onToggleTheme?(): void;
  onBgmVolume?(volume: VolumeStepBgm): void;
  onSfxVolume?(volume: VolumeStepSfx): void;
  /** 이번 판 끝내기(확인 뒤). 기록·오답 노트·결과 화면으로 간다. */
  onQuit(): void;
  /** 수치 한계로 막힌 판에서 처음 화면으로 나간다. 그 판은 기록하지 않는다. */
  onLeave(): void;
  /** 연 단추를 찾지 못했을 때(정지 층이 열리며 화면이 비활성화돼 포커스가 풀린 경우) 돌아갈 곳. */
  restoreFocus?(): void;
}

/** 정지 창은 닫기 단추·Esc·막 누르기로 닫히지 않는다(계속하기로만 돌아간다). Modal은 dismissable={false}라 이것을 부르지 않는다. */
const stay = () => undefined;

const clampPct = (value: number, max: number) => (max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0);

function nearestStep<T extends number>(steps: readonly T[], value: number | undefined, fallback: T): T {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  let best = steps[0]!;
  let bestDiff = Math.abs(value - best);
  for (const s of steps) {
    const diff = Math.abs(value - s);
    if (diff < bestDiff) { best = s; bestDiff = diff; }
  }
  return best;
}

function VolumeMeterRow<T extends number>({
  id,
  label,
  groupLabel,
  steps,
  value,
  onChange,
}: {
  id: string;
  label: string;
  groupLabel: string;
  steps: readonly T[];
  value: T;
  onChange(step: T): void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const options = steps.map(s => ({ value: String(s), label: `${Math.round(s * 100)}%` }));
  const currentIdx = Math.max(0, steps.findIndex(s => s === value));
  const pct = Math.round((steps[currentIdx] ?? value) * 100);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = nextSegment(options, currentIdx, e.key);
    if (next === currentIdx || next < 0) return;
    e.preventDefault();
    onChange(steps[next]!);
    refs.current[next]?.focus();
  };

  return (
    <div className={css.volumeRow}>
      <div className={css.volumeMeta}>
        <span id={id} className={css.volumeLabel}>{label}</span>
        <span className={`${css.volumePct} num`} aria-hidden="true">{pct}%</span>
      </div>
      <div
        role="radiogroup"
        aria-label={groupLabel}
        className={css.volumeTrack}
        onKeyDown={onKeyDown}
      >
        {steps.map((step, i) => {
          const checked = i === currentIdx;
          const filled = value > 0 && i <= currentIdx;
          const stepPct = Math.round(step * 100);
          return (
            <button
              key={step}
              ref={el => { refs.current[i] = el; }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`${groupLabel} ${stepPct}%`}
              tabIndex={checked ? 0 : -1}
              className={css.volStep}
              onClick={() => onChange(step)}
            >
              <span
                className={css.volBar}
                data-filled={filled || undefined}
                data-zero={step === 0 || undefined}
                data-current={checked || undefined}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * 일시정지 화면(R6 V5 「휴식의 망루 · 웜 세라믹 전술 수첩」, PRD-r6-v5-pause-sanctuary).
 * - 전체 화면 불투명 바탕 + 무봉제 SVG 등고선(0-그라데이션 · 0-블러), 문제·보기·해설은 정지 중 DOM에서 빠진다(PRD §3.6, §12.7).
 * - DOM 첫 번째 <button>은 반드시 계속하기(또는 수치 한계 시 처음 화면으로)다. 좌열(.sanctuary)에는 버튼을 두지 않는다.
 * - 데스크톱은 2열 세라믹 수첩 + 좌열 기준 높이 고정으로 끝내기 확인 전환 시 높이 변화 0px, 모바일 세로는 시닉 크라운 + 바닥 시트로 전환한다.
 */
export function PauseOverlay(p: Props) {
  const first = useRef<HTMLButtonElement>(null);
  const quitRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const blocked = p.reasons.includes('NUMERIC_LIMIT');
  const main = blocked ? 'NUMERIC_LIMIT' : p.reasons[p.reasons.length - 1] ?? 'USER';
  const isNoticeTone = blocked || p.renderLost || main !== 'USER';

  // 연 단추로 돌려주기는 Modal이 한다. 연 단추가 사라졌으면(자동 정지 때 포커스가 있던 보기처럼 정지 동안 DOM에서 빠진 것)
  // Modal 정리와 화면 inert 해제가 끝난 다음 화면이 알려 준 곳으로 돌려준다.
  const restore = useRef(p.restoreFocus);
  useLayoutEffect(() => { restore.current = p.restoreFocus; });
  useEffect(() => () => queueMicrotask(() => {
    if (document.activeElement === document.body || !document.activeElement) restore.current?.();
  }), []);
  // 열린 채 막힘으로 바뀌면(끝내기 중 수치 한계) 누른 단추가 사라지므로 새 첫 단추로 옮긴다.
  useEffect(() => {
    first.current?.focus();
  }, [blocked]);

  const line = p.renderLost && !blocked ? RENDER_WAIT : PAUSE_COPY[main];
  const biome: MapBiome = p.biome ?? 'meadow';
  const tone = p.lightTheme === false ? 'night' : 'day';
  const dioramaSrc = `${import.meta.env.BASE_URL}assets/r6/pause/rest-${biome}-${tone}.webp`;
  const hasStageChip = Boolean(p.biomeLabel || p.difficultyLabel);
  const hasVolumeControls = Boolean(p.onBgmVolume || p.onSfxVolume);
  const bgmStep = nearestStep(BGM_STEPS, p.bgmVolume, BGM_STEPS[2]!);
  const sfxStep = nearestStep(SFX_STEPS, p.sfxVolume, SFX_STEPS[2]!);
  const gatePct = p.summary ? clampPct(p.summary.gateHp, p.summary.gateMaxHp) : 0;

  return (
    <Modal
      titleId="pause-title"
      title={blocked ? '잠깐만요' : '일시정지'}
      dismissable={false}
      hideHeader
      scrimClassName={css.backdrop}
      dialogClassName={css.folio}
      backdrop={<PauseBackdropDecor />}
      onClose={stay}
    >
      <PauseBookmarkRibbon className={css.ribbon} />

      <div className={css.sanctuary} data-blocked={blocked || undefined}>
        <div className={css.dioramaFrame}>
          <img
            src={dioramaSrc}
            width={768}
            height={480}
            alt=""
            draggable={false}
            className={css.dioramaImg}
          />
          {hasStageChip && (
            <div className={`${css.stageChip} ${css.stageChipCrown}`}>
              <span className={css.biomeDot} aria-hidden="true" />
              {p.biomeLabel && <span>{p.biomeLabel}</span>}
              {p.biomeLabel && p.difficultyLabel && <span className={css.chipSep} aria-hidden="true" />}
              {p.difficultyLabel && <span className={css.chipDiff}>{p.difficultyLabel}</span>}
            </div>
          )}
        </div>

        <div className={css.sanctuaryBody}>
          {hasStageChip && (
            <div className={`${css.stageChip} ${css.stageChipInline}`}>
              <span className={css.biomeDot} aria-hidden="true" />
              {p.biomeLabel && <span>{p.biomeLabel}</span>}
              {p.biomeLabel && p.difficultyLabel && <span className={css.chipSep} aria-hidden="true" />}
              {p.difficultyLabel && <span className={css.chipDiff}>{p.difficultyLabel}</span>}
            </div>
          )}

          <div className={css.titleBlock}>
            <div className={css.titleRow}>
              <span className={css.titleIcon} aria-hidden="true">
                <LineIcon name="hud/pause" size={20} />
              </span>
              <h2 id="pause-title" className={css.title}>{blocked ? '잠깐만요' : '일시정지'}</h2>
            </div>
            <p className={css.line} data-notice={isNoticeTone || undefined}>{line}</p>
          </div>

          {p.summary && (
            <dl className={css.metrics} aria-label="현재 판 요약">
              <div className={css.metricWell}>
                <dt className={css.metricLabel}>웨이브</dt>
                <dd className={`${css.metricValue} num`}>
                  <span>
                    {p.summary.wave}
                    {p.summary.totalWaves ? <span className={css.metricSub}> / {p.summary.totalWaves}</span> : '웨이브'}
                  </span>
                </dd>
              </div>
              <div className={css.metricWell} data-low={gatePct <= 34 || undefined}>
                <dt className={css.metricLabel}>성문</dt>
                <dd className={`${css.metricValue} num`}>
                  <span>
                    {p.summary.gateHp}
                    <span className={css.metricSub}> / {p.summary.gateMaxHp}</span>
                  </span>
                  <span className={css.hpTrack} aria-hidden="true">
                    <span
                      className={css.hpFill}
                      data-low={gatePct <= 34 || undefined}
                      style={{ transform: `scaleX(${gatePct / 100})` }}
                    />
                  </span>
                </dd>
              </div>
              <div className={css.metricWell}>
                <dt className={css.metricLabel}>골드</dt>
                <dd className={`${css.metricValue} ${css.valAmber} num`}>{fmtNumber(p.summary.gold)}</dd>
              </div>
              <div className={css.metricWell}>
                <dt className={css.metricLabel}>맞힌 낱말</dt>
                <dd className={`${css.metricValue} ${css.valTeal} num`}>{fmtNumber(p.summary.correct)}</dd>
              </div>
            </dl>
          )}
        </div>
      </div>

      <div className={css.controls} data-blocked={blocked || undefined}>
        {blocked ? (
          <div className={css.blockedPanel}>
            <div className={css.blockedNote}>
              <p>계산 한계에 도달해 이 판을 안전하게 마쳤어요.</p>
            </div>
            <Button ref={first} variant="primary" size="lg" block className={css.resumeBtn} onClick={p.onLeave}>
              처음 화면으로
            </Button>
          </div>
        ) : (
          <>
            <Button
              ref={first}
              variant="primary"
              size="lg"
              block
              className={css.resumeBtn}
              aria-disabled={p.renderLost || undefined}
              onClick={() => { if (!p.renderLost) p.onResume(); }}
            >
              <LineIcon name="hud/play" size={20} />
              계속하기
            </Button>

            <div className={css.settingsCard}>
              <div className={css.fontGroup}>
                <span className={css.label} id="pause-font">글자 크기</span>
                <Segmented
                  label="글자 크기"
                  value={p.fontScale}
                  onChange={p.onFont}
                  options={[
                    { value: 'base', label: '보통' },
                    { value: 'large', label: '크게' },
                    { value: 'xlarge', label: '아주 크게' },
                  ]}
                />
              </div>

              <div className={css.tileGrid} data-single={!p.onToggleTheme || undefined}>
                <button
                  type="button"
                  role="switch"
                  aria-label="소리"
                  aria-checked={p.soundOn}
                  className={css.toggleTile}
                  onClick={() => p.onSound(!p.soundOn)}
                >
                  <span className={css.tileMain}>
                    <span className={css.tileIcon} aria-hidden="true">
                      <LineIcon name={p.soundOn ? 'hud/sound-on' : 'hud/sound-off'} size={18} />
                    </span>
                    <span className={css.tileText}>
                      <span className={css.tileTitle}>소리</span>
                      <span className={css.tileState} aria-hidden="true">{p.soundOn ? '켜짐' : '꺼짐'}</span>
                    </span>
                  </span>
                  <span className={css.pillTrack} aria-hidden="true">
                    <span className={css.pillKnob} />
                  </span>
                </button>

                {p.onToggleTheme && (
                  <button
                    type="button"
                    role="switch"
                    aria-label="화면"
                    aria-checked={p.lightTheme !== false}
                    className={css.toggleTile}
                    data-tone={tone}
                    onClick={p.onToggleTheme}
                  >
                    <span className={css.tileMain}>
                      <span className={css.tileIcon} aria-hidden="true">
                        <LineIcon name={p.lightTheme === false ? 'hud/moon' : 'hud/sun'} size={18} />
                      </span>
                      <span className={css.tileText}>
                        <span className={css.tileTitle}>화면</span>
                        <span className={css.tileState} aria-hidden="true">{p.lightTheme === false ? '어둡게' : '밝게'}</span>
                      </span>
                    </span>
                    <span className={css.pillTrack} data-theme-pill aria-hidden="true">
                      <span className={css.pillKnob} />
                    </span>
                  </button>
                )}
              </div>

              {hasVolumeControls && (
                <div className={css.volumeSection} data-muted={!p.soundOn || undefined}>
                  {p.onBgmVolume && (
                    <VolumeMeterRow
                      id="pause-bgm-vol"
                      label="배경음"
                      groupLabel="배경 음악 크기"
                      steps={BGM_STEPS}
                      value={bgmStep}
                      onChange={p.onBgmVolume}
                    />
                  )}
                  {p.onSfxVolume && (
                    <VolumeMeterRow
                      id="pause-sfx-vol"
                      label="효과음"
                      groupLabel="효과음 크기"
                      steps={SFX_STEPS}
                      value={sfxStep}
                      onChange={p.onSfxVolume}
                    />
                  )}
                </div>
              )}
            </div>

            <div className={css.quitFooter}>
              {confirmQuit ? (
                <div className={css.confirmBox} role="region" aria-label="끝내기 확인">
                  <p className={css.confirmText}>이번 판을 끝낼까요? 지금까지의 점수가 기록돼요.</p>
                  <div className={css.confirmRow}>
                    <Button variant="danger" className={css.confirmBtn} onClick={p.onQuit}>끝내기</Button>
                    <Button
                      ref={cancelRef}
                      variant="secondary"
                      className={css.confirmBtn}
                      onClick={() => {
                        setConfirmQuit(false);
                        requestAnimationFrame(() => quitRef.current?.focus());
                      }}
                    >
                      취소
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  ref={quitRef}
                  variant="ghost"
                  block
                  className={css.quitBtn}
                  onClick={() => {
                    setConfirmQuit(true);
                    requestAnimationFrame(() => cancelRef.current?.focus());
                  }}
                >
                  <LineIcon name="hud/exit" size={18} />
                  이번 판 끝내기
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
