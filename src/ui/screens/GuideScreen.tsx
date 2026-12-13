import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { MotionMode } from '../../application/session';
import { getR6Battle, type LocalBalanceVersion } from '../../application/balanceSession';
import { biomeForGrade, mapThemeLabel } from '../../game/r6/mapPhase';
import { GUIDE_COPY as T } from '../copy';
import { LineIcon } from '../icons/LineIcon';
import { Card, Modal, ModalTabPanel, ModalTabs, ModalTabShell, type ModalTabOption } from '../kit';
import css from './GuideScreen.module.css';
import type { DioramaGrade } from './guide/GuideDioramaEngine';
import { GUIDE_UI as U } from './guide/guideCopy';
import {
  buildGuideChapters,
  chapterLabel,
  GUIDE_CHAPTER_IDS,
  nextGuideChapter,
  type GuideChapterId,
} from './guide/guideModel';
import { GuideRowIcon, GuideVisualStage, usePrefersReducedMotion } from './guide/GuideVisualStages';

/** 방향키·Home·End를 스스로 쓰는 입력 칸·위젯. 이 안에서 누른 키는 장 이동으로 가로채지 않는다(고르기 줄·탭 줄 포함). */
const ARROW_KEY_WIDGETS = [
  'input',
  'textarea',
  'select',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="radiogroup"]',
  '[role="listbox"]',
  '[role="combobox"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="grid"]',
  '[role="tree"]',
  '[role="treegrid"]',
  '[role="tablist"]',
  '[role="application"]',
].join(', ');

const LAST_CHAPTER = GUIDE_CHAPTER_IDS[GUIDE_CHAPTER_IDS.length - 1]!;
const GRADES: readonly DioramaGrade[] = [3, 4, 5, 6];

interface Props {
  balanceVersion: LocalBalanceVersion;
  /** 홈에서 선택한 학년(3~6학년). R6 전장 지형 시연의 초기 바이옴을 맞춘다. */
  initialGrade?: DioramaGrade | undefined;
  /** 현재 주간/야간 테마. R6 전장 캔버스 지형 톤과 동기화한다. */
  lightTheme?: boolean | undefined;
  /** 설정의 배경 움직임 단계. '전체'일 때만 시연 자동 순환·전투가 돈다(OS 동작 줄이기도 멈춘다). */
  motionMode?: MotionMode | undefined;
  /** 시연 캔버스의 길·받침 고대비 윤곽선. */
  highContrastMap?: boolean | undefined;
  onBack(): void;
}

/**
 * 사용 설명서.
 * - R6(운영 기본): 대형 풀인터랙티브 전술 아틀리에 프레임 + 4대 학년 지형 실시간 전환 + 양방향 연동 요약 카드.
 * - v1(보존 개발 판): lg 860×580 고정 프레임 + 기존 5장 시연 유지.
 */
export function GuideScreen({
  balanceVersion,
  initialGrade = 3,
  lightTheme = true,
  motionMode = 'full',
  highContrastMap = false,
  onBack,
}: Props) {
  const balance = balanceVersion !== '1.0.0' ? getR6Battle().balance : undefined;
  const isR6 = Boolean(balance?.r6);
  const chapters = useMemo(() => buildGuideChapters(balance), [balance]);
  const [chapterId, setChapterId] = useState<GuideChapterId>(1);
  const [grade, setGrade] = useState<DioramaGrade>(initialGrade);
  const [activeRow, setActiveRow] = useState<number>(0);
  const rowActionRef = useRef<((rowIndex: number) => void) | null>(null);
  const osReduce = usePrefersReducedMotion();
  const animate = motionMode === 'full' && !osReduce;
  const headRef = useRef<HTMLHeadingElement>(null);

  const selectChapter = (next: GuideChapterId) => {
    setChapterId(next);
    setActiveRow(0);
    rowActionRef.current = null;
  };

  const tabOptions: readonly ModalTabOption<`${GuideChapterId}`>[] = useMemo(
    () =>
      chapters.map(ch => ({
        value: `${ch.id}`,
        label: `${ch.id}. ${ch.title}`,
        id: `guide-tab-${ch.id}`,
      })),
    [chapters],
  );

  // 탭·고르기 줄 바깥(대화상자·본문)에서도 ←/→/Home/End로 장을 넘길 수 있게 둔다.
  const onDialogKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    const widget = (e.target as HTMLElement).closest<HTMLElement>(ARROW_KEY_WIDGETS);
    if (widget && e.currentTarget.contains(widget)) return;
    const next: GuideChapterId =
      e.key === 'ArrowLeft' ? nextGuideChapter(chapterId, -1)
      : e.key === 'ArrowRight' ? nextGuideChapter(chapterId, 1)
      : e.key === 'Home' ? GUIDE_CHAPTER_IDS[0]
      : LAST_CHAPTER;
    e.preventDefault();
    if (next !== chapterId) selectChapter(next);
  };

  const chapter = chapters[chapterId - 1] ?? chapters[0]!;
  const biome = biomeForGrade(grade);
  const biomeLabel = mapThemeLabel(1, grade);

  const biomeSwitcher = isR6 ? (
    <div className={css.biomeBar} data-biome={biome}>
      <span className={css.biomeCurrent}>
        <span className={css.biomeDot} aria-hidden="true" />
        <span>{biomeLabel.biomeName}</span>
      </span>
      <div role="radiogroup" aria-label={U.biomeGroup} className={css.biomeGrades}>
        {GRADES.map(g => (
          <button
            key={g}
            type="button"
            role="radio"
            aria-checked={grade === g}
            className={css.biomeBtn}
            onClick={() => setGrade(g)}
          >
            {g}학년
          </button>
        ))}
      </div>
    </div>
  ) : undefined;

  return (
    <Modal
      titleId="guideModalTitle"
      title={T.title}
      icon={<LineIcon name="hud/guide" size={18} />}
      badge={biomeSwitcher}
      size="lg"
      fixed={!isR6}
      scroll="inner"
      dialogClassName={isR6 ? css.r6Dialog : undefined}
      onClose={onBack}
      onDialogKeyDown={onDialogKeyDown}
    >
      <ModalTabShell>
        <ModalTabs<`${GuideChapterId}`>
          label={U.tabLabel}
          options={tabOptions}
          value={`${chapter.id}`}
          onChange={v => selectChapter(Number(v) as GuideChapterId)}
          controls="guide-tabpanel"
          className={css.guideTabs}
        />
        <ModalTabPanel id="guide-tabpanel" labelledBy={`guide-tab-${chapter.id}`} pad="sm" className={css.guidePanel}>
          <section
            className={css.chapter}
            aria-labelledby="guideChapterTitle"
            data-chapter={chapter.id}
            data-r6={isR6 || undefined}
            data-biome={isR6 ? biome : undefined}
          >
            <header className={css.head}>
              <h3 id="guideChapterTitle" ref={headRef} tabIndex={-1} className={css.chapterTitle}>
                {chapterLabel(chapter)}
              </h3>
              <span className={css.headSep} aria-hidden="true">·</span>
              <p className={css.headline} data-content>{chapter.headline}</p>
            </header>

            <div className={css.chapterBody}>
              <Card sunk pad="sm" className={css.stageCol}>
                <GuideVisualStage
                  chapter={chapter}
                  balance={balance}
                  animate={animate}
                  highContrastMap={highContrastMap}
                  grade={grade}
                  lightTheme={lightTheme}
                  onGradeChange={setGrade}
                  rowActionRef={rowActionRef}
                  onActiveRowChange={setActiveRow}
                />
              </Card>

              <div className={css.summaryCol}>
                <ol className={css.rows} aria-label={`${chapter.title} 요약`}>
                  {chapter.rows.map((row, idx) => {
                    const selected = isR6 && activeRow === idx;
                    return (
                      <li key={row.title} className={css.rowItem}>
                        {isR6 ? (
                          <button
                            type="button"
                            className={css.rowCardBtn}
                            aria-pressed={selected}
                            onClick={() => {
                              setActiveRow(idx);
                              rowActionRef.current?.(idx);
                            }}
                          >
                            <span className={css.rowHead}>
                              <span className={css.rowIcon} aria-hidden="true"><GuideRowIcon icon={row.icon} /></span>
                              <span className={css.rowBadge}>{row.badge}</span>
                              <strong className={css.rowTitle}>{row.title}</strong>
                            </span>
                            <span className={css.rowBody} data-content>{row.body}</span>
                            {row.chips && row.chips.length > 0 && (
                              <span className={css.rowChips}>
                                {row.chips.map(chip => (
                                  <span key={chip} className={css.rowChip}>{chip}</span>
                                ))}
                              </span>
                            )}
                          </button>
                        ) : (
                          <div className={css.rowCard}>
                            <div className={css.rowHead}>
                              <span className={css.rowIcon} aria-hidden="true"><GuideRowIcon icon={row.icon} /></span>
                              <span className={css.rowBadge}>{row.badge}</span>
                              <strong className={css.rowTitle}>{row.title}</strong>
                            </div>
                            <p className={css.rowBody} data-content>{row.body}</p>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {isR6 && chapter.tip && (
                  <p className={css.tipBar} role="note">
                    <span className={css.tipTag}>핵심 팁</span>
                    <span>{chapter.tip}</span>
                  </p>
                )}
              </div>
            </div>
          </section>
        </ModalTabPanel>
      </ModalTabShell>
    </Modal>
  );
}
