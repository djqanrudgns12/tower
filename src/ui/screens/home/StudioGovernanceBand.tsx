import { APP_NAME_KO } from '../../../appMeta';
import { R6_HOME_CREATOR } from '../r6Map';
import css from './home.module.css';

interface EcoToolItem {
  readonly name: string;
  readonly desc: string;
  readonly href?: string;
  readonly active?: boolean;
  readonly comingSoon?: boolean;
}

type SocialChannelId = 'instagram' | 'threads' | 'youtube';

interface SocialChannelItem {
  readonly id: SocialChannelId;
  readonly name: string;
  readonly handle: string;
  readonly href: string;
}

const CLASSROOM_ECOSYSTEM: readonly EcoToolItem[] = [
  { name: APP_NAME_KO, desc: '초등 국어 어휘 학습', active: true },
  { name: '슉쇽 ShookShok', desc: '화면 판서 · 캡처', href: 'https://shookshok.link' },
  { name: '롤린썬더', desc: '학급 구슬 추첨', href: 'https://rollinthunder.net' },
  { name: '우리들의 아트 갤러리', desc: '갤러리워크 · 작품 전시', href: 'https://gallery.ssamuniverse.com' },
  { name: '쌤유 글방', desc: '단계별 글쓰기 가이드', href: 'https://write.ssamuniverse.com' },
  { name: 'Tidy Task', desc: '수업 할 일 관리', href: 'https://djqanrudgns12.github.io/Tidy-Task-Local/' },
];

const CREATOR_CHANNELS: readonly SocialChannelItem[] = [
  {
    id: 'instagram',
    name: '인스타그램',
    handle: '@chaltteokteacher',
    href: 'https://www.instagram.com/chaltteokteacher/',
  },
  {
    id: 'threads',
    name: '쓰레드',
    handle: '@chaltteokteach',
    href: 'https://www.threads.com/@chaltteokteach',
  },
  {
    id: 'youtube',
    name: '유튜브',
    handle: '@찰떡쌤-g2z',
    href: 'https://www.youtube.com/@찰떡쌤-g2z',
  },
];

function ExternalArrowIcon({ className }: { className?: string | undefined }) {
  return (
    <svg
      className={className}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M7 17L17 7M9 7h8v8"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SocialBrandIcon({ id }: { id: SocialChannelId }) {
  if (id === 'instagram') {
    return (
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <defs>
          <radialGradient
            id="studioIgGradA"
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(7.5 28.5) rotate(-65) scale(30.5)"
          >
            <stop offset="0" stopColor="#FFDD55" />
            <stop offset="0.34" stopColor="#FF543E" />
            <stop offset="0.72" stopColor="#C837AB" />
          </radialGradient>
          <radialGradient
            id="studioIgGradB"
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(2.5 3) rotate(55) scale(19)"
          >
            <stop offset="0" stopColor="#3771C8" />
            <stop offset="0.6" stopColor="#6600FF" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="28" height="28" rx="7" fill="url(#studioIgGradA)" />
        <rect width="28" height="28" rx="7" fill="url(#studioIgGradB)" />
        <rect
          x="6.25"
          y="6.25"
          width="15.5"
          height="15.5"
          rx="4.35"
          stroke="#FFFFFF"
          strokeWidth="1.8"
        />
        <circle cx="14" cy="14" r="3.6" stroke="#FFFFFF" strokeWidth="1.8" />
        <circle cx="18.35" cy="9.65" r="1.05" fill="#FFFFFF" />
      </svg>
    );
  }

  if (id === 'threads') {
    return (
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <rect
          x="0.5"
          y="0.5"
          width="27"
          height="27"
          rx="6.5"
          fill="#181615"
          stroke="rgba(255,255,255,0.16)"
        />
        <svg x="5" y="5" width="18" height="18" viewBox="0 0 192 192" fill="none">
          <path
            fill="#FFFFFF"
            d="M141.537 88.988a66.667 66.667 0 0 0-2.518-1.143c-1.482-27.307-16.403-42.94-41.457-43.1h-.34c-14.986 0-27.449 6.396-35.12 18.036l13.779 9.452c5.73-8.695 14.724-10.548 21.348-10.548h.229c8.249.053 14.474 2.452 18.503 7.129 2.932 3.405 4.893 8.111 5.864 14.05-7.314-1.243-15.224-1.626-23.68-1.14-23.82 1.371-39.134 15.264-38.105 34.568.522 9.792 5.4 18.216 13.735 23.719 7.047 4.652 16.124 6.927 25.557 6.412 12.458-.683 22.231-5.436 29.049-14.127 5.178-6.6 8.453-15.153 9.899-25.93 5.937 3.583 10.337 8.298 12.767 13.966 4.132 9.635 4.373 25.468-8.546 38.376-11.319 11.308-24.925 16.2-45.488 16.351-22.809-.169-40.06-7.484-51.275-21.742C35.236 139.966 29.808 120.682 29.605 96c.203-24.682 5.63-43.966 16.133-57.317C56.954 24.425 74.204 17.11 97.013 16.94c22.975.17 40.526 7.52 52.171 21.847 5.71 7.026 10.015 15.86 12.853 26.162l16.147-4.308c-3.44-12.68-8.853-23.606-16.219-32.668C147.036 9.607 125.202.195 97.07 0h-.113C68.882.195 47.292 9.643 32.788 28.08 19.882 44.485 13.224 67.315 13.001 95.932L13 96v.067c.224 28.617 6.882 51.447 19.788 67.854C47.292 182.358 68.882 191.806 96.957 192h.113c24.96-.173 42.554-6.708 57.048-21.19 18.963-18.945 18.392-42.691 12.142-57.27-4.484-10.454-13.033-18.945-24.723-24.552ZM98.44 129.507c-10.44.588-21.286-4.098-21.82-14.135-.397-7.442 5.296-15.746 22.461-16.735 1.966-.113 3.895-.169 5.79-.169 6.235 0 12.068.606 17.37 1.765-1.978 24.702-13.58 28.713-23.801 29.274Z"
          />
        </svg>
      </svg>
    );
  }

  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect width="28" height="28" rx="7" fill="#FF0000" />
      <path d="M11.2 9.2v9.6l8.2-4.8-8.2-4.8z" fill="#FFFFFF" />
    </svg>
  );
}

/**
 * ROW 3: 1280px 상단 허브와 수직 축(1.32fr : 1fr)이 정확히 맞물리는
 * 초등교사 찰떡쌤 소개 · 공식 SNS 채널 + 찰떡쌤의 교실 도구 Bento 밴드.
 */
export function StudioGovernanceBand() {
  return (
    <section className={css.studioBand} aria-label="개발자 및 교실 서비스 안내">
      <article className={`${css.ceramicCard} ${css.studioLeftCard}`}>
        <div className={css.studioCreatorTop}>
          <div className={css.creatorAvatarFrame} aria-hidden="true">
            <img
              src={R6_HOME_CREATOR}
              width={66}
              height={66}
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
              선생님들을 위한 AI 디지털 도구와 수업 자료를 개발하는 찰떡쌤입니다.
              학생들의 즐거운 어휘 학습을 위해 {APP_NAME_KO}를 만들었습니다.
            </p>
          </div>
        </div>

        <div className={css.studioSocialSection}>
          <div className={css.studioSocialHead}>
            <h3 className={css.studioSocialTitle}>공식 채널</h3>
            <span className={css.studioSocialNote}>수업 도구 소식 · 활용 팁</span>
          </div>

          <ul className={css.studioSocialGrid} aria-label="찰떡쌤 공식 채널">
            {CREATOR_CHANNELS.map(channel => (
              <li key={channel.id} className={css.studioSocialItem}>
                <a
                  href={channel.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={css.studioSocialCard}
                  title="새 탭에서 열림"
                >
                  <div className={css.socialCardTop}>
                    <span className={css.socialIconWrap}>
                      <SocialBrandIcon id={channel.id} />
                    </span>
                    <span className={css.socialPlatform}>{channel.name}</span>
                    <ExternalArrowIcon className={css.socialArrow} />
                  </div>
                  <span className={css.socialHandle}>{channel.handle}</span>
                  <span className={css.srOnly}> (새 탭에서 열림)</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </article>

      <article className={`${css.ceramicCard} ${css.studioRightCard}`}>
        <div className={css.ecoCardHead}>
          <h2 className={css.ecoTitle}>찰떡쌤의 교실 도구</h2>
          <span className={css.ecoMetaBadge}>수업 현장 제작</span>
        </div>

        <ul className={css.ecoToolsGrid} aria-label="교실 도구 목록">
          {CLASSROOM_ECOSYSTEM.map(tool => (
            <li key={tool.name} className={css.ecoToolItem}>
              {tool.href ? (
                <a
                  href={tool.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${css.ecoToolTile} ${css.ecoToolTileLink}`}
                  title="새 탭에서 열림"
                >
                  <div className={css.ecoToolTop}>
                    <span className={css.ecoToolName}>{tool.name}</span>
                    <ExternalArrowIcon className={css.ecoExternalArrow} />
                  </div>
                  <span className={css.ecoToolDesc}>{tool.desc}</span>
                  <span className={css.srOnly}> (새 탭에서 열림)</span>
                </a>
              ) : (
                <div
                  className={css.ecoToolTile}
                  data-active={tool.active ? 'true' : undefined}
                  data-soon={tool.comingSoon ? 'true' : undefined}
                >
                  <div className={css.ecoToolTop}>
                    <span className={css.ecoToolName}>{tool.name}</span>
                    {tool.active && <span className={css.ecoNowTag}>현재</span>}
                    {tool.comingSoon && <span className={css.ecoSoonTag}>준비 중</span>}
                  </div>
                  <span className={css.ecoToolDesc}>{tool.desc}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </article>
    </section>
  );
}
