import type { HTMLAttributes, ReactNode } from 'react';
import type { Balance, TowerId } from '../../contracts/balance';
import type { R6TowerId } from '../../contracts/balanceV2';
import { speciesPortraitUrl } from '../../game/r6/mapPhase';
import type { BattleFit } from '../battleFit';
import { Button, Card } from '../kit';
import type { Layout } from '../useLayout';
import type { ArmoryR6Layout } from './Armory';
import { BattleIcon } from './BattleIcon';
import type { ForecastVariant } from './ContextCard';
import { NEXT_FOES } from './gameCopy';
import css from './GameScreen.module.css';
import type { HudLayoutVariant } from './Hud';
import { battleTowerName } from './r6Display';
import type { r6Forecast } from './r6Forecast';
import { ENEMY_NAME, foeIconUrl, type PreviewFoe, type WavePreview } from './wavePreview';

type R6WavePreview = ReturnType<typeof r6Forecast>;

export interface GameScreenShellProps {
  isV9: boolean;
  sideDock: boolean;
  battleFit: BattleFit;
  layout: Layout;
  phase: string;
  milestoneWave: boolean;
  practiceDone: boolean;
  balance: Balance;
  towers: readonly TowerId[];
  nextUnlock: { readonly wave: number; readonly type: TowerId | R6TowerId } | null;
  nextBossWave: number;
  milestoneTipProps: HTMLAttributes<HTMLElement>;
  field: ReactNode;
  bottom: ReactNode;
  detail: ReactNode;
  tools: ReactNode;
  skip: ReactNode;
  slotList: ReactNode;
  legacyContextBody: ReactNode;
  mobileLegacyContext: ReactNode;
  renderHud: (variant?: HudLayoutVariant) => ReactNode;
  renderArmory: (variant: 'rail' | 'strip', r6Layout?: ArmoryR6Layout) => ReactNode;
  r6ForecastNode: (variant: ForecastVariant, compactPreview?: boolean) => ReactNode;
  coachLine: (at: 'question' | 'field' | 'panel') => ReactNode;
}

/** V9 4종 배치(1A·2 / 3 / M-L / Stack)와 레거시 2종 배치(sideDock / stack)의 순수 레이아웃 셸. */
export function GameScreenShell({
  isV9,
  sideDock,
  battleFit,
  layout,
  phase,
  milestoneWave,
  practiceDone,
  balance,
  towers,
  nextUnlock,
  nextBossWave,
  milestoneTipProps,
  field,
  bottom,
  detail,
  tools,
  skip,
  slotList,
  legacyContextBody,
  mobileLegacyContext,
  renderHud,
  renderArmory,
  r6ForecastNode,
  coachLine,
}: GameScreenShellProps) {
  const isTP = isV9 && battleFit.arrangement === 'T-P';

  if (isV9) {
    if (battleFit.arrangement === '1A' || battleFit.arrangement === '2') {
      return (
        <div className={css.v9DeskWrap}>
          <div className={css.fieldTrack}>
            <div className={css.fieldFrame}>{field}</div>
          </div>
          <div className={css.v9Bottom}>{bottom}</div>
          <aside aria-label="타워 관리" className={css.v9Pillar}>
            {renderHud('pillar')}
            {!practiceDone && (
              <div className={css.sockets}>
                {renderArmory('rail', 'grid-2x3')}
                {coachLine('panel')}
              </div>
            )}
            {!practiceDone && <div className={css.slotDock}>{slotList}</div>}
            <div className={css.v9PillarContext} tabIndex={0} data-context data-forecast={!detail || undefined}>
              {skip}
              {!practiceDone && (detail ? <>{detail}{tools}</> : r6ForecastNode('pillar', battleFit.compactRail))}
            </div>
            {!practiceDone && (
              <div className={css.v9MilestoneBar} data-boss={milestoneWave || undefined} {...milestoneTipProps}>
                <span className={css.milestoneLeft}>
                  <span className={css.milestoneDot} data-done={!nextUnlock || undefined} aria-hidden="true" />
                  <span className={css.milestoneText}>
                    {nextUnlock
                      ? `다음 해금 · ${nextUnlock.wave}W ${battleTowerName(balance, nextUnlock.type)}`
                      : `타워 ${towers.length}/6 해금 완료`}
                  </span>
                </span>
                <span className={css.milestoneBoss} data-now={milestoneWave || undefined}>
                  {milestoneWave ? '보스 웨이브!' : `보스 ${nextBossWave}W`}
                </span>
              </div>
            )}
          </aside>
        </div>
      );
    }
    if (battleFit.arrangement === '3') {
      return (
        <div className={css.v9SplitWrap}>
          <div className={css.fieldTrack}>
            <div className={css.fieldFrame}>{field}</div>
          </div>
          <aside aria-label="타워 관리" className={css.v9SplitCol}>
            {renderHud('compact-col')}
            <div className={css.v9SplitQuiz}>
              {phase === 'BUILD' && !practiceDone && detail ? (
                <div className={css.v9SplitBuildStack}>
                  {detail}
                  {tools}
                  {bottom}
                </div>
              ) : bottom}
            </div>
            {!practiceDone && (
              <div className={css.v9SplitDock}>
                {renderArmory('strip', 'dock')}
                {r6ForecastNode('micro', true)}
              </div>
            )}
            {!practiceDone && <div className={css.slotDock}>{slotList}</div>}
            {skip && <div className={css.phoneExtras}>{skip}</div>}
          </aside>
        </div>
      );
    }
    if (battleFit.arrangement === 'M-L') {
      return (
        <div className={css.v9MlWrap}>
          <div className={css.v9MlLeft}>
            <div className={css.fieldTrack}>
              <div className={css.fieldFrame}>{field}</div>
            </div>
            {!practiceDone && (
              <div className={css.v9MlDock}>
                {renderArmory('strip', 'dock')}
                {r6ForecastNode('micro', true)}
              </div>
            )}
          </div>
          <aside aria-label="타워 관리" className={css.v9MlRight}>
            {renderHud('ml-compact')}
            <div className={css.v9SplitQuiz}>{bottom}</div>
            {skip && <div className={css.phoneExtras}>{skip}</div>}
          </aside>
        </div>
      );
    }
    return (
      <div className={css.v9StackWrap} data-arrangement={battleFit.arrangement}>
        <div className={css.v9StackHud}>{renderHud(isTP ? 'bar' : 'mobile-2tier')}</div>
        <div className={css.fieldTrack}>
          <div className={css.fieldFrame}>{field}</div>
        </div>
        {!practiceDone && (
          <div className={css.v9StackWave}>
            {r6ForecastNode('strip', !isTP)}
          </div>
        )}
        {!practiceDone && (
          <div className={css.v9StackArmory}>
            {renderArmory('strip', isTP ? 'strip-6' : battleFit.towerGridCols === 3 ? 'grid-3x2' : 'dock')}
            {coachLine('panel')}
          </div>
        )}
        <div className={css.v9StackBottom}>{bottom}</div>
        {!practiceDone && skip && <div className={css.phoneExtras}>{skip}</div>}
      </div>
    );
  }

  if (sideDock) {
    return (
      <>
        {field}
        <Card as="aside" material="board" pad="none" className={css.rail} style={{ height: layout.mapH }} aria-label="타워 관리">
          {renderHud()}
          {!practiceDone && (
            <div className={css.sockets}>
              {renderArmory('rail')}
              {coachLine('panel')}
            </div>
          )}
          {!practiceDone && <div className={css.slotDock}>{slotList}</div>}
          <Card className={css.context} tabIndex={0} data-context>
            {skip}
            {practiceDone ? null : legacyContextBody}
          </Card>
        </Card>
        <div className={css.bottom}>{bottom}</div>
      </>
    );
  }

  return (
    <>
      {renderHud()}
      {layout.portraitHint && <p className={css.hint}>세로로 돌리면 더 편해요.</p>}
      {field}
      {!practiceDone && (
        <div className={css.stripRow}>
          {renderArmory('strip')}
          {coachLine('panel')}
        </div>
      )}
      {bottom}
      {mobileLegacyContext}
      {!practiceDone && (
        <div className={css.phoneExtras}>
          {skip}
          {slotList}
        </div>
      )}
    </>
  );
}

export interface BuildPrepCardProps {
  seamClass: string | undefined;
  isV9: boolean;
  r6: boolean;
  wave: number;
  milestoneWave: boolean;
  mobileLandscape: boolean;
  r6Preview: R6WavePreview | null;
  forecast: WavePreview | null;
  nextFoes: readonly PreviewFoe[];
  balance: Balance;
  icons: Record<string, string>;
  urlOf: (id: string) => string | undefined;
  buildHint: string | null;
  confirmEmpty: boolean;
  onStart: () => void;
  onCancelEmpty: () => void;
}

/** 전투 준비(BUILD) 단계 하단 카드: 다음 웨이브 적 예고·힌트·전투 시작 확인 버튼. */
export function BuildPrepCard({
  seamClass,
  isV9,
  r6,
  wave,
  milestoneWave,
  mobileLandscape,
  r6Preview,
  forecast,
  nextFoes,
  balance,
  icons,
  urlOf,
  buildHint,
  confirmEmpty,
  onStart,
  onCancelEmpty,
}: BuildPrepCardProps) {
  return (
    <Card as="section" float className={`${css.build} ${seamClass}`} data-r6={isV9 || undefined} aria-label="전투 준비">
      <div className={css.buildMain}>
        <h2 className={css.buildTitle} data-boss={milestoneWave || undefined}>
          <span className={css.buildEmblem} aria-hidden="true"><BattleIcon name={milestoneWave ? 'boss' : 'wave'} size={r6 ? 20 : 32} /></span>
          {wave}웨이브
          {milestoneWave && <span className={css.bossTag}>보스</span>}
        </h2>
        {r6Preview && r6Preview.species.length > 0 && !mobileLandscape && (
          <div className={css.foeRow} data-r6 role="img" aria-label={`${NEXT_FOES} ${r6Preview.total}마리: ${r6Preview.species.map(sp => `${sp.name} ${sp.count}`).join(', ')}`}>
            <span className={css.foeLabel} aria-hidden="true">{NEXT_FOES}</span>
            {r6Preview.species.map(sp => (
              <span key={sp.id} className={css.foeChip} data-boss={sp.boss || undefined} aria-hidden="true">
                <span className={css.foeArt}><img src={speciesPortraitUrl(sp.id)} alt="" draggable={false} /></span>
                ×{sp.count}
              </span>
            ))}
          </div>
        )}
        {forecast && nextFoes.length > 0 && (
          <div className={css.foeRow} role="img" aria-label={`${NEXT_FOES} ${forecast.total}마리: ${nextFoes.map(f => `${ENEMY_NAME[f.kind]} ${f.count}`).join(', ')}`}>
            <span className={css.foeLabel} aria-hidden="true">{NEXT_FOES}</span>
            {nextFoes.map(f => {
              const src = foeIconUrl(balance, f, urlOf, icons[`enemy.${f.kind}.0`]);
              return (
                <span key={f.kind} className={css.foeChip} data-boss={f.kind === 'boss' || undefined} aria-hidden="true">
                  <span className={css.foeArt}>{src && <img src={src} alt="" draggable={false} />}</span>
                  ×{f.count}
                </span>
              );
            })}
          </div>
        )}
        {buildHint && <p className={css.buildHint} role="status">{buildHint}</p>}
      </div>
      <div className={css.buildSide}>
        {confirmEmpty ? (
          <div className={css.confirm}>
            <p className={css.confirmText}>타워 없이 시작할까요?</p>
            <div className={css.confirmRow}>
              <Button variant="secondary" onClick={onStart}>시작</Button>
              <Button variant="secondary" data-cancel-empty onClick={onCancelEmpty}>
                취소
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="primary" size="lg" block onClick={onStart}>
            <BattleIcon name="play" size={18} />
            전투 시작
          </Button>
        )}
      </div>
    </Card>
  );
}
