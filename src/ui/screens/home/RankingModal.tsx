import { useEffect, useState } from 'react';
import { DIFFICULTY_IDS } from '../../../contracts/balance';
import {
  HOME_RANKING_TAB_IDS,
  type HomeRankingTabId,
  type RankingDifficultyFilter,
  type RankingGradeFilter,
  type RankingResponse,
} from '../../../contracts/lobby';
import { fetchRanking, flushPendingRunSyncs, subscribeRankingSync } from '../../../application/lobby';
import { DIFFICULTY_COPY } from '../../copy';
import { LineIcon } from '../../icons/LineIcon';
import { Button, Card, Modal, ModalTabPanel, ModalTabs, ModalTabShell, Segmented, type ModalTabOption, type SegmentOption } from '../../kit';
import { RANKING_EXTRA } from './homeCopy';
import { avatarForNickname, formatPrimaryMetric, formatRankingSubLabel, TAB_LABELS } from './RankingBoard';
import css from './home.module.css';

interface Props {
  initialTab: HomeRankingTabId;
  initialGrade: RankingGradeFilter;
  initialDifficulty: RankingDifficultyFilter;
  playerId: string;
  currentNickname: string;
  onClose(): void;
}

export function RankingModal({
  initialTab,
  initialGrade,
  initialDifficulty,
  playerId,
  currentNickname,
  onClose,
}: Props) {
  const [tab, setTab] = useState<HomeRankingTabId>(initialTab);
  const [grade, setGrade] = useState<RankingGradeFilter>(initialGrade);
  const [difficulty, setDifficulty] = useState<RankingDifficultyFilter>(initialDifficulty);
  const [syncTick, setSyncTick] = useState(0);
  const [result, setResult] = useState<{ key: string; data: RankingResponse } | null>(null);

  useEffect(() => subscribeRankingSync(() => setSyncTick(t => t + 1)), []);

  const queryKey = `${tab}|${grade}|${difficulty}`;

  useEffect(() => {
    let active = true;
    void fetchRanking(
      {
        tab,
        grade,
        difficulty,
        limit: 100,
        offset: 0,
      },
      playerId,
      currentNickname,
    ).then(res => {
      if (active) setResult({ key: queryKey, data: res });
    });
    return () => { active = false; };
  }, [tab, grade, difficulty, queryKey, playerId, currentNickname, syncTick]);

  const tabOptions: ModalTabOption<HomeRankingTabId>[] = HOME_RANKING_TAB_IDS.map(id => ({
    value: id,
    label: TAB_LABELS[id],
    id: `rank-modal-tab-${id}`,
  }));
  const gradeOptions: SegmentOption<string>[] = [
    { value: 'all', label: '전체', ariaLabel: '전체 학년' },
    ...([3, 4, 5, 6] as const).map(g => ({ value: String(g), label: `${g}학년` })),
  ];
  const difficultyOptions: SegmentOption<RankingDifficultyFilter>[] = [
    { value: 'all', label: '전체', ariaLabel: '전체 난이도' },
    ...DIFFICULTY_IDS.map(d => ({ value: d, label: DIFFICULTY_COPY[d].label })),
  ];
  const data = result?.key === queryKey ? result.data : null;
  const remoteError = data?.source === 'remote_error';

  return (
    <Modal titleId="rankingModalTitle" title="전체 랭킹 (상위 100위)" icon={<LineIcon name="hud/trophy" size={18} />} size="md" fixed initialFocus="close" onClose={onClose}>
      <ModalTabShell>
        <ModalTabs<HomeRankingTabId>
          label="랭킹 분류"
          options={tabOptions}
          value={tab}
          onChange={setTab}
          controls="rank-modal-tabpanel"
        />
        <ModalTabPanel id="rank-modal-tabpanel" labelledBy={`rank-modal-tab-${tab}`} pad="sm" className={css.rankModalPanel}>
          <div className={css.modalFilterBar}>
            <Segmented
              className={css.compactSeg}
              label="상세 학년 범위"
              options={gradeOptions}
              value={String(grade)}
              onChange={v => setGrade(v === 'all' ? 'all' : (Number(v) as 3 | 4 | 5 | 6))}
            />
            <Segmented<RankingDifficultyFilter>
              className={css.compactSeg}
              label="상세 난이도 범위"
              options={difficultyOptions}
              value={difficulty}
              onChange={setDifficulty}
            />
            {tab === 'local_device' && <span className={css.filterMeta}>{RANKING_EXTRA.localShort}</span>}
          </div>

          {!data ? (
            <Card sunk className={css.modalEmptyRank}><span role="status">기록을 불러오는 중이에요.</span></Card>
          ) : remoteError ? (
            <Card sunk className={css.modalEmptyRank}>
              <strong>{data.error ?? '서버 랭킹을 불러오지 못했어요.'}</strong>
              <Button onClick={() => void flushPendingRunSyncs({ force: true }).finally(() => setSyncTick(t => t + 1))}>
                다시 시도
              </Button>
            </Card>
          ) : data.entries.length === 0 ? (
            <Card sunk className={css.modalEmptyRank}>
              <strong>{tab === 'local_device' ? '아직 기록이 없어요.' : '표시할 순위 기록이 아직 없어요.'}</strong>
            </Card>
          ) : (
            <div className={css.rankScrollModal} tabIndex={0} role="region" aria-label={RANKING_EXTRA.listLabel}>
              <ol className={`${css.rankList} ${css.rankListModal}`} data-tab={tab}>
                {data.entries.map(entry => (
                  <li key={`${entry.rank}-${entry.playerIdHash}`} className={css.rankRow} data-tab={tab} data-me={entry.isMe || undefined}>
                    <span className={css.rankNum} data-tab={tab} data-rank={entry.rank <= 3 ? entry.rank : undefined}>
                      {tab === 'local_device' ? `#${entry.rank}` : entry.rank}
                    </span>
                    <img
                      src={avatarForNickname(entry.nickname)}
                      width={26}
                      height={26}
                      alt=""
                      aria-hidden="true"
                      className={css.rowAvatar}
                    />
                    <div className={css.rankInfo}>
                      <span className={css.rankNickWrap}>
                        <span className={css.rankNick}>{entry.nickname}</span>
                        {entry.isMe && <span className={css.meTag}>나</span>}
                      </span>
                      <span className={css.rankSub}>
                        {formatRankingSubLabel(tab, entry, grade, difficulty)}
                      </span>
                    </div>
                    <strong className={css.rankScore} data-tab={tab}>{formatPrimaryMetric(tab, entry.primaryValue)}</strong>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {data?.myEntry && (
            <div className={`${css.myRankDock} ${css.myRankDockModal}`} data-tab={tab}>
              <div className={css.myRankTop}>
                <span className={css.myRankLabel}>내 순위 · {data.myEntry.nickname}</span>
                <span className={css.myRankValue} data-has-entry="true">
                  {tab === 'local_device'
                    ? `최고 ${formatPrimaryMetric(tab, data.myEntry.primaryValue)}`
                    : `${data.myEntry.rank}위 · ${formatPrimaryMetric(tab, data.myEntry.primaryValue)}`}
                </span>
              </div>
            </div>
          )}
        </ModalTabPanel>
      </ModalTabShell>
    </Modal>
  );
}
