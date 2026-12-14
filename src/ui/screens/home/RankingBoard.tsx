import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from 'react';
import { DIFFICULTY_IDS, type DifficultyId } from '../../../contracts/balanceIds';
import {
  HOME_RANKING_TAB_IDS,
  type HomeRankingTabId,
  type RankingDifficultyFilter,
  type RankingEntry,
  type RankingGradeFilter,
  type RankingResponse,
  type RankingTabId,
} from '../../../contracts/lobby';
import { isGradeAvailable } from '../../../content/banks';
import {
  fetchRanking,
  flushPendingRunSyncs,
  fnv1a32,
  getPublicRecordNotice,
  lobbyTelemetryStore,
  subscribePublicRecordNotice,
  subscribeRankingSync,
} from '../../../application/lobby';
import { DIFFICULTY_COPY, fmtNumber } from '../../copy';
import { R6_HOME_ICONS } from '../r6Map';
import { HomeSelect, type HomeSelectOption, type HomeSelectTone } from './HomeSelect';
import { RANKING_EXTRA } from './homeCopy';
import { R6_PORTRAITS } from './portraitDeck';
import css from './home.module.css';

const DIFFICULTY_DOT_TONES: Record<DifficultyId, HomeSelectTone> = {
  Easy: 'emerald',
  Normal: 'teal',
  Hard: 'amber',
  Crazy: 'coral',
};

export const TAB_LABELS: Record<RankingTabId, string> = {
  single_score: '최고 점수',
  best_wave: '최고 웨이브',
  local_device: '내 기록',
};

export function formatPrimaryMetric(tab: RankingTabId, value: number): string {
  if (tab === 'best_wave') return `${fmtNumber(value)}웨이브`;
  return `${fmtNumber(value)}점`;
}

function formatSecondarySegment(label: string): string {
  return label.replace(/(-?\d{4,})(점|웨이브)/g, (_, num: string, unit: string) => `${fmtNumber(Number(num))}${unit}`);
}

export function formatRankingSubLabel(
  tab: RankingTabId,
  entry: RankingEntry,
  gradeFilter: RankingGradeFilter,
  difficultyFilter: RankingDifficultyFilter,
): string {
  const formatted = formatSecondarySegment(entry.secondaryLabel);
  if (tab === 'local_device') return formatted;
  const tags: string[] = [];
  if (gradeFilter === 'all') tags.push(`${entry.grade}학년`);
  if (difficultyFilter === 'all') tags.push(DIFFICULTY_COPY[entry.difficulty].label);
  if (formatted) tags.push(formatted);
  return tags.join(' · ');
}

export function formatPodiumMeta(
  entry: RankingEntry,
  gradeFilter: RankingGradeFilter,
  difficultyFilter: RankingDifficultyFilter,
): string | null {
  const tags: string[] = [];
  if (gradeFilter === 'all') tags.push(`${entry.grade}학년`);
  if (difficultyFilter === 'all') tags.push(DIFFICULTY_COPY[entry.difficulty].label);
  return tags.length > 0 ? tags.join(' · ') : null;
}

export function avatarForNickname(nickname: string): string {
  const idx = fnv1a32(nickname || 'player') % R6_PORTRAITS.length;
  return `${import.meta.env.BASE_URL}${R6_PORTRAITS[idx]!.path}`;
}

const TAB_DOT_TONES: Record<RankingTabId, 'amber' | 'teal' | 'slate'> = {
  single_score: 'amber',
  best_wave: 'teal',
  local_device: 'slate',
};

const TAB_COLUMN_LABELS: Record<RankingTabId, string> = {
  single_score: '최고 점수',
  best_wave: '도달 웨이브',
  local_device: '기록 점수',
};

function PodiumCrownArt() {
  return (
    <img
      src={R6_HOME_ICONS.crown}
      width={26}
      height={26}
      alt=""
      aria-hidden="true"
      className={css.podiumCrown}
    />
  );
}

interface Props {
  tab: HomeRankingTabId;
  onTabChange(next: HomeRankingTabId): void;
  playerId: string;
  currentNickname: string;
  defaultGrade: 3 | 4 | 5 | 6;
  defaultDifficulty: DifficultyId;
  refreshTick: number;
  reducedMotion?: boolean;
  boardRef: RefObject<HTMLElement | null>;
  onOpenDetailModal(initial: {
    tab: HomeRankingTabId;
    grade: RankingGradeFilter;
    difficulty: RankingDifficultyFilter;
  }): void;
}

export function RankingBoard({
  tab,
  onTabChange,
  playerId,
  currentNickname,
  defaultGrade,
  defaultDifficulty,
  refreshTick,
  reducedMotion = false,
  boardRef,
  onOpenDetailModal,
}: Props) {
  const [grade, setGrade] = useState<RankingGradeFilter>('all');
  const [difficulty, setDifficulty] = useState<RankingDifficultyFilter>('all');
  const [syncTick, setSyncTick] = useState(0);
  const [result, setResult] = useState<{ key: string; data: RankingResponse } | null>(null);
  const [highlightedMe, setHighlightedMe] = useState(false);

  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const scrollRegionRef = useRef<HTMLDivElement | null>(null);
  const myRowRef = useRef<HTMLLIElement | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [canScroll, setCanScroll] = useState(false);

  const notice = useSyncExternalStore(subscribePublicRecordNotice, getPublicRecordNotice, () => null);
  const telemetry = useSyncExternalStore(
    lobbyTelemetryStore.subscribe,
    lobbyTelemetryStore.getSnapshot,
    lobbyTelemetryStore.getSnapshot,
  );

  useEffect(() => lobbyTelemetryStore.start(playerId), [playerId]);
  useEffect(() => subscribeRankingSync(() => setSyncTick(t => t + 1)), []);
  useEffect(() => {
    if (refreshTick > 0) void lobbyTelemetryStore.refreshCounts(playerId);
  }, [playerId, refreshTick]);

  // 특정 학년·난이도를 보고 있을 때만 플레이 허브 변경에 맞춰 동기화한다(통합 '전체' 선택은 유지).
  const [prevDefaultGrade, setPrevDefaultGrade] = useState(defaultGrade);
  if (prevDefaultGrade !== defaultGrade) {
    setPrevDefaultGrade(defaultGrade);
    if (grade !== 'all') setGrade(defaultGrade);
  }
  const [prevDefaultDifficulty, setPrevDefaultDifficulty] = useState(defaultDifficulty);
  if (prevDefaultDifficulty !== defaultDifficulty) {
    setPrevDefaultDifficulty(defaultDifficulty);
    if (difficulty !== 'all') setDifficulty(defaultDifficulty);
  }

  useEffect(() => () => {
    if (highlightTimerRef.current !== null) clearTimeout(highlightTimerRef.current);
  }, []);

  const gradeList: readonly RankingGradeFilter[] = ['all', 3, 4, 5, 6];
  const bankMissing = grade !== 'all' && tab !== 'local_device' && !isGradeAvailable(grade);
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
    return () => {
      active = false;
    };
  }, [tab, grade, difficulty, queryKey, playerId, currentNickname, refreshTick, syncTick]);

  const moveTabRoving = (e: KeyboardEvent, idx: number) => {
    let nextIdx = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % HOME_RANKING_TAB_IDS.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (idx - 1 + HOME_RANKING_TAB_IDS.length) % HOME_RANKING_TAB_IDS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = HOME_RANKING_TAB_IDS.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      onTabChange(HOME_RANKING_TAB_IDS[nextIdx]!);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const displayName = currentNickname.trim() || '닉네임 미설정';
  const data = result?.key === queryKey ? result.data : null;
  const myEntry = data?.myEntry ?? null;
  const showPodium = tab !== 'local_device' && Boolean(data && data.entries.length >= 3);
  const listEntries: readonly RankingEntry[] = showPodium ? data!.entries.slice(3) : (data?.entries ?? []);
  const myEntryInList = Boolean(data?.entries.some(e => e.isMe));
  const showSparseInvite = tab !== 'local_device' && Boolean(data && data.entries.length > 0 && data.entries.length < 3);

  useEffect(() => {
    const el = scrollRegionRef.current;
    if (!el) {
      setCanScroll(false);
      return undefined;
    }
    const measure = () => {
      setCanScroll(el.scrollHeight - el.clientHeight > 8);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab, data?.entries.length, showPodium]);

  const gradeOptions: HomeSelectOption<string>[] = gradeList.map(g => ({
    value: String(g),
    label: g === 'all' ? '전체 학년' : `${g}학년`,
  }));

  const difficultyOptions: HomeSelectOption<RankingDifficultyFilter>[] = [
    { value: 'all', label: '전체 난이도', dotTone: 'slate' },
    ...DIFFICULTY_IDS.map(d => ({
      value: d,
      label: DIFFICULTY_COPY[d].label,
      dotTone: DIFFICULTY_DOT_TONES[d],
    })),
  ];

  const localBestScore = tab === 'local_device' && data && data.entries.length > 0
    ? Math.max(...data.entries.map(e => e.primaryValue))
    : 0;
  const localBestWave = tab === 'local_device' && data && data.entries.length > 0
    ? Math.max(...data.entries.map(e => {
        const m = /(\d+)웨이브/.exec(e.secondaryLabel);
        return m ? Number(m[1]) : 0;
      }))
    : 0;

  const handleJumpToMe = () => {
    if (!myRowRef.current) return;
    myRowRef.current.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'center',
    });
    setHighlightedMe(true);
    if (highlightTimerRef.current !== null) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlightedMe(false), 1100);
  };

  const handleRetryRanking = () => {
    void flushPendingRunSyncs({ force: true }).finally(() => setSyncTick(t => t + 1));
  };

  const showLiveMeta = telemetry.status === 'live' && telemetry.onlineNow !== null;
  const scopeLabel = tab === 'local_device'
    ? '내 기록'
    : data?.source === 'remote_error'
      ? '연결 필요'
      : grade === 'all' && difficulty === 'all'
        ? '통합 TOP 100'
        : 'TOP 100';

  return (
    <aside ref={boardRef} className={css.rankingColLock} aria-label="랭킹">
      <div className={`${css.ceramicCard} ${css.rankingPanel}`} data-tab={tab}>
        <div className={css.rankHeader}>
          <div className={css.rankTitleGroup}>
            <img src={R6_HOME_ICONS.trophy} width={22} height={22} alt="" aria-hidden="true" className={css.rankTrophyImg} />
            <h2 className={css.sectionTitle}>랭킹</h2>
            <span className={css.rankScopeChip}>{scopeLabel}</span>
          </div>
          <button
            id="openRankingModalBtn"
            type="button"
            className={css.rankTextLink}
            onClick={() =>
              onOpenDetailModal({
                tab,
                grade,
                difficulty,
              })
            }
          >
            전체 보기
          </button>
        </div>

        <div className={css.rankTabRail} role="tablist" aria-label="순위 분류" data-tab={tab}>
          {HOME_RANKING_TAB_IDS.map((id, i) => (
            <button
              key={id}
              ref={el => {
                tabRefs.current[i] = el;
              }}
              id={`rank-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls="rank-tabpanel"
              tabIndex={tab === id ? 0 : -1}
              data-tab-id={id}
              className={css.rankTabBtn}
              onClick={() => onTabChange(id)}
              onKeyDown={e => moveTabRoving(e, i)}
            >
              <span className={css.rankTabDot} data-tone={TAB_DOT_TONES[id]} aria-hidden="true" />
              {TAB_LABELS[id]}
            </button>
          ))}
        </div>

        <div
          id="rank-tabpanel"
          role="tabpanel"
          aria-labelledby={`rank-tab-${tab}`}
          className={css.rankPanelBody}
        >
          <div className={css.rankFilterRow}>
            <HomeSelect
              ariaLabel="학년 범위"
              compact
              className={css.rankFilterSelect}
              value={String(grade)}
              options={gradeOptions}
              onChange={v => setGrade(v === 'all' ? 'all' : (Number(v) as 3 | 4 | 5 | 6))}
            />

            <HomeSelect<RankingDifficultyFilter>
              ariaLabel="난이도 범위"
              compact
              align="end"
              className={css.rankFilterSelect}
              value={difficulty}
              options={difficultyOptions}
              onChange={setDifficulty}
            />
          </div>

          <div className={css.rankBodyBox}>
            {notice && (
              <p role="status" className={css.rankNoticeBanner}>
                {notice.message}
              </p>
            )}
            {bankMissing ? (
              <div className={css.emptyShowcase}>
                <strong>{grade}학년 문제은행 준비 중</strong>
                <p>문제가 공개되면 이 학년 순위표가 열려요.</p>
              </div>
            ) : !data ? (
              <div className={css.emptyShowcase} role="status">기록을 불러오는 중이에요.</div>
            ) : data.source === 'remote_error' ? (
              <div className={css.emptyShowcase}>
                <strong>{data.error ?? '서버 랭킹을 불러오지 못했어요.'}</strong>
                <p>네트워크 연결을 확인한 뒤 다시 시도해 주세요.</p>
                <button type="button" className={css.retryBtn} onClick={handleRetryRanking}>
                  다시 시도
                </button>
              </div>
            ) : data.entries.length === 0 ? (
              <div className={css.emptyShowcase}>
                <strong>{tab === 'local_device' ? '아직 기록이 없어요' : '아직 이 부문 기록이 없어요'}</strong>
                <p>새 게임을 시작해 첫 기록을 남겨 보세요.</p>
              </div>
            ) : (
              // 안에서 스크롤하므로 키보드로 닿도록 포커스 가능한 이름 있는 영역으로 감싼다(WCAG 2.1.1).
              <div ref={scrollRegionRef} className={css.rankScroll} tabIndex={0} role="region" aria-label={RANKING_EXTRA.listLabel}>
                {tab === 'local_device' && (
                  <div className={css.localKpiGrid}>
                    <div className={css.localKpiBox}>
                      <span className={css.localKpiLabel}>내 최고 점수</span>
                      <strong className={css.localKpiVal}>{fmtNumber(localBestScore)}점</strong>
                    </div>
                    <div className={css.localKpiBox} data-accent="teal">
                      <span className={css.localKpiLabel}>최고 웨이브</span>
                      <strong className={css.localKpiVal}>{fmtNumber(localBestWave)}웨이브</strong>
                    </div>
                    <div className={css.localKpiBox}>
                      <span className={css.localKpiLabel}>기록 수</span>
                      <strong className={css.localKpiVal}>{fmtNumber(data.totalCount)}판</strong>
                    </div>
                  </div>
                )}

                {showPodium && (
                  <div className={css.podiumGrid} data-tab={tab} aria-label="상위 3위">
                    {[data.entries[1]!, data.entries[0]!, data.entries[2]!].map((entry, idx) => {
                      const place = idx === 1 ? 1 : idx === 0 ? 2 : 3;
                      const podiumMeta = formatPodiumMeta(entry, grade, difficulty);
                      return (
                        <div
                          key={`${entry.rank}-${entry.playerIdHash}`}
                          className={css.podiumCard}
                          data-place={place}
                          data-tab={tab}
                          data-me={entry.isMe || undefined}
                        >
                          {place === 1 && <PodiumCrownArt />}
                          <div className={css.podiumAvatarWrap}>
                            <img
                              src={avatarForNickname(entry.nickname)}
                              width={place === 1 ? 40 : 32}
                              height={place === 1 ? 40 : 32}
                              alt=""
                              aria-hidden="true"
                              className={css.podiumAvatar}
                            />
                            <span className={css.podiumBadge} data-place={place}>
                              {entry.rank}
                            </span>
                          </div>
                          <span className={css.podiumNick}>
                            {entry.nickname}
                            {entry.isMe && <span className={css.meTagInline}>나</span>}
                          </span>
                          <strong className={css.podiumScore} data-tab={tab}>
                            {formatPrimaryMetric(tab, entry.primaryValue)}
                          </strong>
                          {podiumMeta && <span className={css.podiumMeta}>{podiumMeta}</span>}
                        </div>
                      );
                    })}
                  </div>
                )}

                {listEntries.length > 0 && (
                  <div className={css.rankListHeader} data-tab={tab} aria-hidden="true">
                    <span className={css.rankListHeaderLeft}>
                      {tab === 'local_device' ? '최근 도전 기록' : showPodium ? '4위 이하 순위' : '전체 순위'}
                    </span>
                    <span className={css.rankListHeaderRight}>{TAB_COLUMN_LABELS[tab]}</span>
                  </div>
                )}

                <ol className={css.rankList} data-tab={tab}>
                  {listEntries.map(entry => (
                    <li
                      key={`${entry.rank}-${entry.playerIdHash}`}
                      ref={entry.isMe ? myRowRef : undefined}
                      className={css.rankRow}
                      data-tab={tab}
                      data-rank-num={entry.rank <= 3 ? entry.rank : undefined}
                      data-me={entry.isMe || undefined}
                      data-highlighted={entry.isMe && highlightedMe ? 'true' : undefined}
                    >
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
                      <strong className={css.rankScore} data-tab={tab}>
                        {formatPrimaryMetric(tab, entry.primaryValue)}
                      </strong>
                    </li>
                  ))}
                </ol>
                {listEntries.length > 0 && listEntries.length <= 5 && !showSparseInvite && (
                  <p className={css.rankListFooterHint}>
                    {tab === 'local_device'
                      ? '이 기기에서 완주한 판이 순서대로 기록돼요.'
                      : '새 게임을 마칠 때마다 순위가 실시간으로 반영돼요.'}
                  </p>
                )}
                {showSparseInvite && (
                  <div className={css.sparseInvite}>
                    {[2, 3].filter(rank => rank > data!.entries.length).map(rank => (
                      <div key={rank} className={css.sparseSlot}>
                        <span className={css.sparseBadge}>{rank}</span>
                        <span className={css.sparseLabel}>{rank}위 도전자를 기다리고 있어요</span>
                      </div>
                    ))}
                    <p className={css.sparseHint}>
                      지금 새 게임을 완주하면 상위 3위 포디움에 바로 오를 수 있어요.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className={css.myRankDock} data-tab={tab} aria-label="내 순위 요약">
            <div className={css.myRankTop}>
              <span className={css.myRankLabel}>내 순위 · {displayName}</span>
              <div className={css.myRankRight}>
                <span className={css.myRankValue} data-has-entry={myEntry ? 'true' : undefined}>
                  {myEntry
                    ? tab === 'local_device'
                      ? `최고 ${formatPrimaryMetric(tab, myEntry.primaryValue)}`
                      : `${myEntry.rank}위 · ${formatPrimaryMetric(tab, myEntry.primaryValue)}`
                    : data ? '기록 없음' : '불러오는 중'}
                </span>
                {canScroll && tab !== 'local_device' && myEntryInList && !showPodium && (
                  <button type="button" className={css.jumpBtn} onClick={handleJumpToMe}>
                    내 위치
                  </button>
                )}
                {canScroll && tab !== 'local_device' && myEntryInList && showPodium && myEntry && myEntry.rank > 3 && (
                  <button type="button" className={css.jumpBtn} onClick={handleJumpToMe}>
                    내 위치
                  </button>
                )}
              </div>
            </div>
            {showLiveMeta && (
              <p className={css.liveMetaLine}>
                <span className={css.liveDot} aria-hidden="true" />
                실시간 {fmtNumber(telemetry.onlineNow!)}명 · 오늘 {fmtNumber(telemetry.todayPlays)}판
              </p>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
