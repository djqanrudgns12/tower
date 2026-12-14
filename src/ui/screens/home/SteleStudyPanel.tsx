import { useEffect, useMemo, useRef, useState } from 'react';
import {
  fnv1a32,
  getLoadedStudyCards,
  getOwnGradeStudyCards,
  kstDateKey,
  pickRandomStudyCard,
  pickRandomStudyGrade,
  type SteleCardItem,
} from '../../../application/lobby';
import { gradeContent, loadGradeContent, PUBLISHED_GRADES } from '../../../content/banks';
import { useGradeContent } from '../../useGradeContent';
import { R6_HOME_ICONS } from '../r6Map';
import css from './home.module.css';
import {
  STUDY_MONSTER_ARTS,
  advancePortraitDeck,
  createPortraitDeckState,
} from './portraitDeck';

export { STUDY_MONSTER_ARTS };

interface Props {
  id?: string | undefined;
  preferredGrade: number;
}

export function SteleStudyPanel({ id, preferredGrade }: Props) {
  const date = kstDateKey();
  // 초기 화면에서는 첫 학년 1개만 적재(W6 지연 적재)하고, 랜덤 전환 시 전학년을 순환한다.
  const [seedGrade] = useState(preferredGrade);
  const { status, retry } = useGradeContent(seedGrade);
  const initialCard = useMemo(() => {
    if (status !== 'ready') return null;
    const cards = getOwnGradeStudyCards(seedGrade);
    if (cards.length === 0) return null;
    const idx = fnv1a32(`${date}:stele:${seedGrade}`) % cards.length;
    return cards[idx]!;
  }, [seedGrade, date, status]);

  const [pickedCard, setPickedCard] = useState<SteleCardItem | null>(null);
  const [loadingRandom, setLoadingRandom] = useState(false);
  const [artDeck, setArtDeck] = useState(() => createPortraitDeckState());
  const remainingGradesRef = useRef<number[]>([]);
  const visitedIdsRef = useRef<Set<string>>(new Set());
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const currentArt = artDeck.deck[artDeck.cursor]!;
  const nextArt = artDeck.deck[artDeck.cursor + 1];

  // 다음 1장만 백그라운드로 예열하여 초기 네트워크 비용과 클릭 전환 지연을 함께 줄인다.
  useEffect(() => {
    if (!nextArt || typeof Image === 'undefined') return;
    const preload = new Image();
    preload.decoding = 'async';
    preload.src = `${import.meta.env.BASE_URL}${nextArt.path}`;
  }, [nextArt]);

  const card = pickedCard ?? initialCard;

  if (!card) {
    return (
      <section id={id} className={`${css.ceramicCard} ${css.studyCard}`} aria-label="오늘의 낱말">
        <div className={css.studyHeader}>
          <div className={css.studyTitleWrap}>
            <img src={R6_HOME_ICONS.lexicon} width={20} height={20} alt="" aria-hidden="true" className={css.studyHeadingIcon} />
            <h2 className={css.studyHeading}>오늘의 낱말</h2>
          </div>
        </div>
        <p className={css.exampleText} role="status">
          {status === 'error'
            ? '낱말을 불러오지 못했어요.'
            : status === 'ready' || status === 'unavailable'
              ? '검수된 오늘의 낱말을 준비하는 중이에요.'
              : '오늘의 낱말을 불러오는 중이에요.'}
        </p>
        {status === 'error' && (
          <button type="button" className={css.studyRandomBtn} onClick={retry}>
            다시 불러오기
          </button>
        )}
      </section>
    );
  }

  const handleRandom = () => {
    visitedIdsRef.current.add(card.questionId);
    const parsedGrade = Number.parseInt(card.gradeLabel, 10);
    const currentGrade = Number.isFinite(parsedGrade) ? parsedGrade : null;
    const next = pickRandomStudyGrade(PUBLISHED_GRADES, currentGrade, remainingGradesRef.current);
    if (!next) return;

    remainingGradesRef.current = next.remaining;
    const seq = ++requestSeqRef.current;

    const commitFromCards = (pool: readonly SteleCardItem[]): boolean => {
      if (pool.length === 0) return false;
      if (pool.every(c => visitedIdsRef.current.has(c.questionId))) {
        for (const c of pool) visitedIdsRef.current.delete(c.questionId);
        visitedIdsRef.current.add(card.questionId);
      }
      const chosen = pickRandomStudyCard(pool, card, visitedIdsRef.current);
      if (!chosen) return false;
      visitedIdsRef.current.add(chosen.questionId);
      setPickedCard(chosen);
      setArtDeck(prev => advancePortraitDeck(prev));
      setLoadingRandom(false);
      return true;
    };

    if (gradeContent(next.grade).bank?.status === 'published') {
      if (!commitFromCards(getOwnGradeStudyCards(next.grade))) {
        if (!commitFromCards(getLoadedStudyCards())) setLoadingRandom(false);
      }
      return;
    }

    setLoadingRandom(true);
    void loadGradeContent(next.grade).then(
      () => {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        if (!commitFromCards(getOwnGradeStudyCards(next.grade))) {
          if (!commitFromCards(getLoadedStudyCards())) setLoadingRandom(false);
        }
      },
      () => {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        if (!commitFromCards(getLoadedStudyCards())) setLoadingRandom(false);
      },
    );
  };

  return (
    <section id={id} className={`${css.ceramicCard} ${css.studyCard}`} aria-label="오늘의 낱말">
      <div className={css.studyHeader}>
        <div className={css.studyTitleWrap}>
          <img src={R6_HOME_ICONS.lexicon} width={20} height={20} alt="" aria-hidden="true" className={css.studyHeadingIcon} />
          <h2 className={css.studyHeading}>오늘의 낱말</h2>
          <span className={css.studyMeta}>
            {`${card.gradeLabel} · ${card.levelLabel}`}
          </span>
        </div>
        <button
          type="button"
          className={css.studyRandomBtn}
          aria-busy={loadingRandom || undefined}
          onClick={handleRandom}
        >
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M2.5 5h2.6a2 2 0 0 1 1.6.8l2.6 3.4a2 2 0 0 0 1.6.8h2.6M11.8 8.2 13.8 10l-2 1.8M2.5 11h2.6a2 2 0 0 0 1.6-.8l.7-.9M9.5 6.7l.6-.9a2 2 0 0 1 1.6-.8h1.8M11.8 3.2 13.8 5l-2 1.8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>랜덤</span>
        </button>
      </div>

      <div className={css.wordStudyBody}>
        <div className={css.steleGardenFrame} data-race={currentArt.race} aria-hidden="true">
          <img
            src={`${import.meta.env.BASE_URL}${currentArt.path}`}
            width={256}
            height={256}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            className={css.steleStudyArt}
          />
        </div>

        <div className={css.wordStudyContent}>
          <div className={css.lemmaHeader}>
            <strong className={css.lemmaWord}>{card.lemma}</strong>
            <span className={css.posTag}>{card.partOfSpeech}</span>
          </div>

          <p className={css.meaningText} data-content>
            <span className="sr-only">뜻풀이: </span>
            {card.meaning}
          </p>

          <div className={css.exampleBox}>
            <p className={css.exampleText} data-content>
              ‘{card.examplePrefix}
              {card.exampleHighlight && <strong className={css.exampleHighlight}>{card.exampleHighlight}</strong>}
              {card.exampleSuffix}’
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
