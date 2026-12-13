import { R6_HOME_CREATOR } from '../r6Map';
import css from './home.module.css';

interface EcoToolItem {
  readonly name: string;
  readonly role: string;
  readonly active?: boolean;
}

const CLASSROOM_ECOSYSTEM: readonly EcoToolItem[] = [
  { name: '어휘력 타워 디펜스', role: '현재', active: true },
  { name: '슉쇽 ShookShok', role: '판서·캡처' },
  { name: '롤린썬더', role: '구슬 추첨' },
  { name: 'Tidy Task', role: '수업 할 일' },
];

/**
 * ROW 3: 1280px 상단 허브와 수직 축(1.32fr : 1fr)이 정확히 맞물리는
 * 제작자 철학 + 교실 도구 생태계 + 안전·개인정보 투명 원칙 Bento 밴드.
 */
export function StudioGovernanceBand() {
  return (
    <section className={css.studioBand} aria-label="개발자 및 교실 서비스 안내">
      <article className={`${css.ceramicCard} ${css.studioLeftCard}`}>
        <div className={css.studioCreatorTop}>
          <div className={css.creatorAvatarFrame} aria-hidden="true">
            <img
              src={R6_HOME_CREATOR}
              width={64}
              height={64}
              alt=""
              className={css.creatorAvatarImg}
              draggable={false}
            />
          </div>
          <div className={css.creatorIdentity}>
            <div className={css.creatorBadgeRow}>
              <span className={css.madeInBadge}>MADE IN CLASSROOM</span>
              <span className={css.creatorRoleChip}>기획 · 디자인 · 1인 개발</span>
            </div>
            <h2 className={css.creatorName}>초등교사 찰떡쌤</h2>
            <p className={css.creatorBio}>
              교실에서 아이들과 매일 국어 어휘를 익히는 초등교사가 직접 설계하고 만들었습니다.
              광고나 회원 가입 없이 수업 1분 만에 전 학년이 함께 몰입하는 전략 어휘 학습을 지향합니다.
            </p>
          </div>
        </div>

        <div className={css.studioMetricsGrid} aria-label="교실 서비스 핵심 지표">
          <div className={css.studioMetricWell}>
            <strong className={css.studioMetricNum}>5,547+</strong>
            <span className={css.studioMetricLabel}>3~6학년 교차검수 어휘</span>
          </div>
          <div className={css.studioMetricWell}>
            <strong className={css.studioMetricNum}>4종 · 20종</strong>
            <span className={css.studioMetricLabel}>학년별 전장 · 3단 진화 타워</span>
          </div>
          <div className={css.studioMetricWell}>
            <strong className={css.studioMetricNum}>0원 · 무가입</strong>
            <span className={css.studioMetricLabel}>교실 크롬북·태블릿 최적화</span>
          </div>
        </div>
      </article>

      <article className={`${css.ceramicCard} ${css.studioRightCard}`}>
        <div className={css.ecoCardHead}>
          <h2 className={css.ecoTitle}>찰떡쌤의 교실 도구</h2>
          <span className={css.ecoMetaBadge}>수업 현장 제작</span>
        </div>

        <div className={css.ecoToolsGrid} role="list" aria-label="교실 도구 목록">
          {CLASSROOM_ECOSYSTEM.map(tool => (
            <div
              key={tool.name}
              role="listitem"
              className={css.ecoToolChip}
              data-active={tool.active ? 'true' : undefined}
            >
              <span className={css.ecoToolName}>{tool.name}</span>
              <span className={tool.active ? css.ecoNowTag : css.ecoRoleTag}>{tool.role}</span>
            </div>
          ))}
        </div>

        <div className={css.privacyWell}>
          <div className={css.privacyHead}>
            <h3 className={css.privacyTitle}>교실 안전 · 개인정보 투명 원칙</h3>
            <span className={css.privacyCleanTag}>쿠키·광고 0건</span>
          </div>
          <ul className={css.privacyList}>
            <li>회원 가입 · 로그인 · 행동 추적 분석 도구를 쓰지 않습니다.</li>
            <li>오답 노트 · 화면 설정은 사용 중인 브라우저에만 안전하게 보관됩니다.</li>
            <li>정규 게임의 닉네임과 점수 · 웨이브 기록만 순위에 반영됩니다.</li>
          </ul>
        </div>
      </article>
    </section>
  );
}
