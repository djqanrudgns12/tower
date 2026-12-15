import { APP_NAME_EN, APP_NAME_KO, APP_VERSION } from '../../../appMeta';
import { R6_HOME_CREST } from '../r6Map';
import type { PolicyTabId } from './StudioPolicyModal';
import css from './home.module.css';

/** 정적 안내 페이지(검색 노출용). 경로는 public/ 아래 폴더와 같다. */
const GUIDE_PAGES = [
  { path: 'guide/', label: '쓰는 법' },
  { path: 'vocabulary/', label: '초등 국어 어휘 학습' },
  { path: 'classroom/', label: '교실 수업 활용' },
  { path: 'check/', label: '학교망 점검' },
] as const;

interface Props {
  onFocusPlay(): void;
  onStartTutorial?: (() => void) | undefined;
  onOpenRanking(): void;
  onFocusStudy(): void;
  onOpenNote?: (() => void) | undefined;
  onOpenGuide(): void;
  onOpenQr(): void;
  onOpenSettings(): void;
  onOpenPolicy(tab: PolicyTabId): void;
}

/**
 * ROW 4: 4열 Atelier 스튜디오 푸터 + 공식 4요소 저작권 스트립.
 * Playwright E2E의 버튼 이름 충돌을 막기 위해 탐색 항목은 의미론적 링크/구분 명칭을 사용한다.
 */
export function AtelierFooter({
  onFocusPlay,
  onStartTutorial,
  onOpenRanking,
  onFocusStudy,
  onOpenNote,
  onOpenGuide,
  onOpenQr,
  onOpenSettings,
  onOpenPolicy,
}: Props) {
  return (
    <div className={css.footerOuter}>
      <div className={css.footerCrestSeam} aria-hidden="true">
        <svg viewBox="0 0 1200 22" width="1200" height="22" preserveAspectRatio="xMidYMax meet">
          <path
            d="M0 22H522L530 10H542V5H554V10H566V2H578V7H590V2H610V7H622V2H634V10H646V5H658V10H670L678 22H1200"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
          />
        </svg>
      </div>

      <footer className={css.siteFooter}>
        <div className={css.footerInner} id="footerInner">
          <div className={css.footerTopGrid}>
            <div className={css.footerBrandCol}>
              <div className={css.footerBrandHead}>
                <div className={css.footerCrestFrame} aria-hidden="true">
                  <img src={R6_HOME_CREST} width={28} height={28} alt="" className={css.footerCrestImg} draggable={false} />
                </div>
                <div>
                  <strong className={css.footerBrandTitle}>{APP_NAME_KO}</strong>
                  <span className={css.footerBrandEn}>{APP_NAME_EN}</span>
                </div>
              </div>
              <p className={css.footerBrandDesc}>
                초등 3~6학년 국어 낱말 문제로 뜻·쓰임·비슷한 말·반대말을 익히고, 맞힌 만큼 성문을 지키는 어휘 학습
              </p>
              <div className={css.footerMetaPills}>
                <span className={css.footerMetaPill}>{`v${APP_VERSION}`}</span>
                <span className={css.footerMetaPill}>voca.ssamuniverse.com</span>
              </div>
              {/* 검색 안내 페이지(public/<경로>/index.html)로 가는 일반 링크. 새 창 없이 같은 탭에서 정적 페이지를 연다. */}
              <nav className={css.footerMetaPills} style={{ columnGap: 14, rowGap: 0 }} aria-label="안내 페이지">
                {GUIDE_PAGES.map(page => (
                  <a key={page.path} href={`${import.meta.env.BASE_URL}${page.path}`} className={css.footerLink}>
                    {page.label}
                  </a>
                ))}
              </nav>
            </div>

            <nav className={css.footerNavCol} aria-label="학습 바로가기">
              <h2 className={css.footerColTitle}>학습 안내</h2>
              <ul className={css.footerLinkList}>
                <li>
                  <a
                    href="#launchDeckCard"
                    className={css.footerLink}
                    onClick={e => {
                      e.preventDefault();
                      onFocusPlay();
                    }}
                  >
                    학습 준비로 이동
                  </a>
                </li>
                {onStartTutorial && (
                  <li>
                    <button type="button" className={css.footerLink} onClick={onStartTutorial}>
                      입문 가이드 따라 하기
                    </button>
                  </li>
                )}
                <li>
                  <button type="button" className={css.footerLink} onClick={onOpenRanking}>
                    전체 랭킹 보기
                  </button>
                </li>
                <li>
                  <a
                    href="#steleStudyPanel"
                    className={css.footerLink}
                    onClick={e => {
                      e.preventDefault();
                      onFocusStudy();
                    }}
                  >
                    오늘의 낱말 도감
                  </a>
                </li>
              </ul>
            </nav>

            <nav className={css.footerNavCol} aria-label="교실 및 학습 도구">
              <h2 className={css.footerColTitle}>교실·학습</h2>
              <ul className={css.footerLinkList}>
                {onOpenNote && (
                  <li>
                    <button type="button" className={css.footerLink} onClick={onOpenNote}>
                      틀린 낱말 복습
                    </button>
                  </li>
                )}
                <li>
                  <button type="button" className={css.footerLink} onClick={onOpenGuide}>
                    사용 설명서
                  </button>
                </li>
                <li>
                  <button type="button" className={css.footerLink} onClick={onOpenQr}>
                    모바일 QR 입장
                  </button>
                </li>
                <li>
                  <button type="button" className={css.footerLink} onClick={onOpenSettings}>
                    화면·소리 옵션
                  </button>
                </li>
              </ul>
            </nav>

            <nav className={css.footerNavCol} aria-label="정책 및 저작권">
              <h2 className={css.footerColTitle}>정책·권리</h2>
              <ul className={css.footerLinkList}>
                <li>
                  {/* 법정 명칭 「개인정보 처리방침」 전문(public/privacy/index.html). 다른 항목과 구별되게 굵게 둔다. */}
                  <a href={`${import.meta.env.BASE_URL}privacy/`} className={css.footerLink}>
                    <strong>개인정보 처리방침</strong>
                  </a>
                </li>
                <li>
                  <button type="button" className={css.footerLink} onClick={() => onOpenPolicy('privacy')}>
                    개인정보 처리 안내
                  </button>
                </li>
                <li>
                  <button type="button" className={css.footerLink} onClick={() => onOpenPolicy('copyright')}>
                    저작권 및 이용 범위
                  </button>
                </li>
                <li>
                  <button type="button" className={css.footerLink} onClick={() => onOpenPolicy('curriculum')}>
                    문항 교차검수 기준
                  </button>
                </li>
              </ul>
            </nav>
          </div>

          <div className={css.footerLegalBar}>
            <div className={css.legalPrimary}>
              <span className={css.legalCopyright}>Copyright © 2026 초등교사 찰떡쌤. All rights reserved.</span>
              <span className={css.legalSep} aria-hidden="true">·</span>
              <span className={css.legalKoNotice}>모든 권리 보유 · 무단 전재 및 재배포 금지</span>
            </div>
            <p className={css.legalSubNote}>
              학교·교실 비상업적 수업 활용 자유 허용 · 쿠키·광고·트래커 미사용
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
