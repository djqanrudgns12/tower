# R6 V5 일시정지 화면(배경 · 모달) 전면 고도화 PRD · 「휴식의 망루 · 웜 세라믹 전술 수첩」 (`PRD-r6-v5-pause-sanctuary`)

- **작성일**: 2026-12-10
- **기준 커밋**: `b6bab085` (`main`)
- **계보**: [PRD-r6-v3-ui-craft.md](PRD-r6-v3-ui-craft.md) (웜 세라믹 테이블탑 UI 시스템) 및 V4 스마트 오디오(`b6bab085`) 이후, 전투 중 유일하게 R04 구세대 단일 박스·이중 회색막으로 남아 있던 **일시정지 화면(`PauseOverlay`)** 을 V3 세라믹 세계관·전장 디오라마 화풍·V4 세부 음량 제어와 완전 통합하는 단일 기준서.
- **확정 사양**:
  - 디자인 방향: **A안 「휴식의 망루 · 웜 세라믹 전술 수첩 (Sanctuary Tabletop Folio)」** (풀블리드 16:10 디오라마 창 통일)
  - 신규 에셋 범위: **풀 8종** — 4바이옴(`meadow`, `river`, `ochre`, `snow`) × 낮/밤(`day`, `night`), `768×480` WebP (`public/assets/r6/pause/rest-{biome}-{day|night}.webp`)
  - 세부 음량 조절: **포함** — `배경음`(`BGM_STEPS`)·`효과음`(`SFX_STEPS`) 5단계 세라믹 스텝 바 실시간 양방향 연동

---

## §0. 현행 화면 정밀 진단 (5대 근본 결함)

현행 코드(`src/ui/game/PauseOverlay.tsx`, `PauseOverlay.module.css`, `src/ui/kit/ui.module.css`)와 실화면 캡처 대조 결과, 어색함과 "AI slop" 인상을 유발하는 5대 원인이 확인되었다.

| # | 현행 증상 | 코드상 정확한 원인 |
| :-: | :--- | :--- |
| **1** | **전체 배경이 탁하고 죽은 콘크리트 회색(`#7E828C`)** | `.cover`가 `background: var(--bg-canvas)`를 깐 위에 공용 `<Modal>`의 `.scrim` (`background: var(--overlay)`)이 **이중 중첩**되며 전체 뷰포트가 탁한 회색 덩어리로 변질됨. |
| **2** | **모달 하단 중앙의 124px 흰 공백 구멍** | 확인 카드 전환 시 높이 흔들림을 막으려고 `.quitSlot { min-height: 124px; justify-content: flex-end; }`를 하드코딩해 평상시 소리 토글 아래 거대한 빈 공백이 방치됨. |
| **3** | **V3 전투 UI·디오라마 화풍과의 단절** | 전투 본화면은 R6 V3 「웜 세라믹 & 크림 리넨」과 3/4 미니어처 디오라마로 완성됐으나 `PauseOverlay`만 11월 말 구세대 단일 상자 구조에 머무름. |
| **4** | **불투명 가림 제약의 소극적 처리** | PRD §3.6·§12.7의 반부정행위 불투명 가림 의무를 "무채색 회색으로 덮기"로만 처리해 휴식 장면을 보여줄 수 있는 풀스크린 캔버스의 잠재력을 상실함. |
| **5** | **데스크톱·모바일 양쪽의 비례 불균형** | 데스크톱(`1440×900`~`1920×1080`)에서는 `420px` 카드 하나가 거대한 회색 바다에 고립되고, 모바일 세로(`390×844`)·짧은 가로(`844×390`)에서는 124px 공백과 여백 낭비가 심함. |

---

## §1. 디자인 철학: A안 「휴식의 망루 · 웜 세라믹 전술 수첩」

1. **전투 멈춤의 정서적 재정의**: 일시정지를 차가운 오류/중단 팝업이 아니라, 전장의 돌받침 망루 옆에서 열린 낱말책과 등불을 두고 잠시 숨을 고르는 **평온한 휴식 장면**으로 전환한다.
2. **V3 조형 규율 100% 계승**:
   - **0-그라데이션 · 0-블러**: CSS `linear/radial/conic-gradient`와 `backdrop-filter` 사용 전면 금지(`tests/e2e/layout.spec.ts` `WP-U6` 준수).
   - **동심원 곡률 체계**: 외곽 수첩 `16px`(`--radius-panel`), 내부 설정 카드·디오라마 창·키캡 `12px`(`--radius-card`), 수치 웰·세그먼트 `10px`(`--radius-control`), 배지 `999px`(`--radius-pill`).
   - **3단 글꼴 계층**: 제목·주 CTA(`SchoolSafeNadeuriB`), 숫자·라벨(`Paperlogy` + `tabular-nums`), 본문·안내(`SUIT Variable`).
   - **100% 평이 한국어**: `tests/unit/terms.test.ts` 금지어 목록(`초원`, `수호`, `작전실`, `출정`, `원정`, `고비`, `대장`, `버닝`, `불꽃`, `처음으로` 등) 0건 유지. 바이옴 명칭은 `mapThemeLabel` JSON 원천을 props로 주입받는다.

---

## §2. 전체 불투명 배경 3-레이어 아키텍처

`<Modal>`의 반투명 `.scrim` 중첩을 제거하고, `Modal`에 `scrimClassName` · `dialogClassName` · `hideHeader` · `backdrop` optional 슬롯을 추가하여 완전 불투명 정지 캔버스(`.backdrop`, `opacity: 1`)를 단일 층으로 구성한다.

| 계층 | 구현 방식 | 주간 (`lightTheme=true`) | 야간 (`lightTheme=false`) | 비용 및 제약 |
| :-: | :--- | :--- | :--- | :--- |
| **Layer 0** | 단색 바탕 (`--bg-canvas`) | 바이옴별 웜 린넨 (`#EBF0E2`·`#E7EFEF`·`#F2EBD9`·`#ECF0F5`) | 바이옴별 에스프레소 (`#191D17`·`#161C1E`·`#1E1914`·`#171B22`) | 0-그라데이션, 완전 불투명 |
| **Layer 1** | `PauseBackdropDecor` 무봉제 등고선 `<svg>` | 미세 스톤 등고선 (`#8C7E68`, 낮은 투명도) | 미세 토프 등고선 (`#9A8D7B`, 낮은 투명도) | 순수 벡터, GPU/프레임 부하 0 |
| **Layer 2** | 데스크톱 4모서리 제도 프레임·나침반·식물 `<svg>` | `≥ 900px` 바깥 여백에만 배치 | 동일 (금속/세이지 톤 자동 연동) | `< 900px` 및 `forced-colors` 자동 숨김 |

---

## §3. 반응형 레이아웃 · 제로 보이드 · 제로 점프 규격

### 3.1 데스크톱 (`width ≥ 820px && height ≥ 480px`, 태블릿 `720~819px` 포함)
- **외곽 수첩 (`.folio`)**: `max-width: 780px` (`720~819px`에서는 `680px`), 2열 그리드 `43% : 57%`, `gap: 20px`, `padding: 20px`, `background: var(--bg-panel)`, `border: 1px solid var(--ceramic-edge)`, `border-radius: 16px`, `box-shadow: var(--popover-shadow)`. 좌상단에 세이지 틸 책갈피 리본 SVG(`PauseBookmarkRibbon`)를 부착한다.
- **좌열 `.sanctuary` (비대화형 정보 영역 — `<button>` 0개 엄수)**:
  1. **풀블리드 16:10 쉼터 디오라마 창 (`.dioramaFrame`)**: `aspect-ratio: 16 / 10`, `border-radius: 12px`, `border: 1px solid var(--ceramic-edge)`, `rest-{biome}-{day|night}.webp` (`768×480`, `alt=""`) 표시.
  2. **여정 캡슐 (`.stageChip`)**: 디오라마 아래(모바일 세로는 크라운 좌상단) `[8px 바이옴 도트] {biomeLabel} │ {difficultyLabel}` (`--bg-pressed`, `999px` 알약).
  3. **제목 & 상태 문구**: `<h2 id="pause-title">일시정지</h2>` (`SchoolSafeNadeuriB`, `24px`, `NUMERIC_LIMIT`일 땐 `잠깐만요`) + `PAUSE_COPY[main]`.
  4. **2×2 음각 세라믹 요약 웰 (`.metrics`, `--bg-pressed`, `10px` 라운드)**:
     - **웨이브**: `wave <= 20 ? "${wave} / 20" : "${wave}웨이브"` (`Hud.tsx` 표기와 동일)
     - **성문**: `${gateHp} / ${gateMaxHp}` + 6px 둥근 세이지 HP 미니 바
     - **골드**: `fmtNumber(gold)` (`--accent-amber`)
     - **맞힌 낱말**: `${correct}개` (`--accent-teal`)
     - *반부정행위 원칙*: 현재 출제 중인 문제·보기·남은 적 위치는 일절 표시하지 않는다.
- **우열 `.controls` (`display: flex; flex-direction: column; gap: 12px;`)**:
  1. **Hero CTA (`계속하기`) — DOM 첫 `<button>` 불변식 준수**: `min-height: 56px`, 풀폭, `--cta-amber` 배경 + `0 3px 0 var(--keycap-lip-amber)` 입체 립, `--font-accent`. 열림 시 항상 첫 포커스 대상.
  2. **빠른 설정 카드 (`.settingsCard`, `--bg-card`, `12px` 라운드, `1px solid var(--ceramic-edge)`)**:
     - **글자 크기**: `<Segmented>` (`보통` · `크게` · `아주 크게`, 각 `≥ 44px`).
     - **2열 택타일 토글 타일 (`.tileGrid`)**:
       - 좌: **소리** (`role="switch"`, `켜짐` / `꺼짐`, `hud/sound-on|off`, `min-height: 52px`)
       - 우: **화면** (`role="switch"`, `밝게` / `어둡게`, `hud/sun|moon`, `min-height: 52px` — 클릭 즉시 일시정지 화면 전체 낮/밤 실시간 전환)
     - **세부 음량 조절 (`.volumeSection`)**:
       - `배경음` (`BGM_STEPS`: `[0, 0.1, 0.2, 0.35, 0.5]`) + `효과음` (`SFX_STEPS`: `[0, 0.2, 0.4, 0.6, 0.8]`) **2개 풀폭 가로 행으로 수직 적층**하여 좁은 폭에서도 각 스텝 `<button role="radio">`의 터치 영역 **`min-width: 44px; min-height: 44px;`** 보장. 버튼 내부에 `10px` 높이 세라믹 스텝 바를 중앙 정렬한다.
  3. **제로 보이드 · 제로 점프 끝내기 푸터 (`.quitFooter`)**:
     - 기존 `.quitSlot { min-height: 124px }` 완전 삭제.
     - `margin-top: auto; padding-top: 12px; border-top: 1px solid var(--border-hairline);` 아래 `44px` `이번 판 끝내기` 버튼(`hud/exit` + `--status-danger`).
     - 클릭 시 그 자리에서 코랄 인셋 확인 카드(`.confirmBox`, `"이번 판을 끝낼까요? 지금까지의 점수가 기록돼요."` + `끝내기` · `취소`)로 전환. 좌열이 수첩 최소 높이를 안정적으로 잡아주므로 데스크톱에서 **모달 외곽 높이 변화 `≤ 1px`** (제로 점프) 달성.

### 3.2 모바일 세로 (`max-width: 719px && min-height: 480px`, `390×844` · `360×800`)
- 풀스크린 단일 시트(`height: 100dvh`, 외곽 패딩/테두리 0).
- **상단 시닉 크라운**: `.dioramaFrame`이 `height: clamp(156px, 24dvh, 216px)` 풀블리드 상단 장면을 채우고, `.stageChip`은 좌상단 안전 영역 아래 플로팅 캡슐로 배치.
- **하단 바닥 밀착 세라믹 시트**: `margin-top: -18px; border-radius: 24px 24px 0 0; border-top: 1px solid var(--ceramic-edge); background: var(--bg-panel); padding: 16px 16px max(16px, env(safe-area-inset-bottom)); flex: 1; overflow-y: auto;`.
- 요약 지표는 **1줄 4칩 레일**(`.metricsRail`)로 압축해 세로 높이를 절약하고, `배경음` / `효과음` 5단계 바는 라벨 아래 풀폭(`~328px`, 칸당 ~60px)으로 배치해 `360×800`에서도 44px 터치 타깃과 0px 가로 넘침을 유지한다.

### 3.3 모바일 짧은 가로 (`max-height: 479px` & 가로 방향, `844×390`)
- 압축 2열 가로 수첩(`padding: 12px; gap: 12px; max-height: calc(100dvh - 16px); grid-template-columns: 36% 64%;`).
- 좌열: 소형 `16:10` 썸네일(`height: 84px`) + 컴팩트 제목 + 2×2 미니 지표.
- 우열: 내부 세로 스크롤 허용(`overflow-y: auto`) + `44px` 높이 조작부 → 세로 잘림 0, 최소 터치 `44px` 보장.

---

## §4. 세부 음량 조절 & 실시간 테마 연동 계약

- **`App.tsx` → `GameScreen.tsx` → `PauseOverlay.tsx`**:
  - `onBgmVolume?: (volume: VolumeStepBgm) => void`
  - `onSfxVolume?: (volume: VolumeStepSfx) => void`
  - `onToggleTheme?: () => void`
- **키보드 내비게이션**: 각 음량 행(`role="radiogroup"`)은 `nextSegment`를 공유해 `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown`/`Home`/`End`로 단계 이동과 포커스 이동을 함께 처리한다.
- **`soundOn === false`일 때**: 음량 영역에 `data-muted="true"` 시각적 흐림(opacity 0.58)을 주되 `SettingsModal`과 동일하게 값 조절 자체는 막지 않는다.

---

## §5. 신규 제작 에셋 8종 명세 (`DEC-06` WebP 규칙)

- **원본 저장**: `asset-source/r6/pause/rest-{biome}-{day|night}.png` (`768×480`)
- **배포 자산**: `public/assets/r6/pause/rest-{biome}-{day|night}.webp` (`tools/assets/to-webp.mjs`, `cwebp -q 85 -alpha_q 100 -m 6`)
- **지연 적재**: 현재 학년 바이옴 × 현재 주/야간 테마 **1장(`~25~55 KiB`)만** 요청한다. `sw.js`의 `/assets/**` Cache-First 정책을 별도 수정 없이 그대로 적용받는다.
- **화풍 기준**: 기존 R6 맵 원화(`public/assets/r6/map/{biome}-{day|dark}-1x.webp`) 및 `brand-crest.webp`와 동일한 3/4 아이소메트릭 하이브리드 손그림+3D 미니어처 디오라마. 팔각 돌받침 위 소형 돌망루·열린 낱말책(세이지 책갈피)·황동 가로등을 공통 모티프로 통일하며, 원화 내 텍스트/UI/캐릭터는 일절 포함하지 않는다.

---

## §6. 접근성 · 특수 정지 상태 · 테스트 매트릭스

1. **`NUMERIC_LIMIT`**: 우열에 안내 카드와 첫 포커스 단일 버튼 `처음 화면으로`만 노출(`r5-battle-hud.test.ts` 호환).
2. **`renderLost`**: `계속하기`에 `aria-disabled="true"` 유지 + `RENDER_WAIT` 안내 강조.
3. **포커스·닫힘 불변식**: `role="dialog"` 1개, `#pause-title`, 닫기 `X` 버튼 없음, `Esc`·배경 클릭 무시, `Tab` 내부 트랩, 닫힘 시 HUD `일시정지`로 포커스 복귀.
4. **DOM 첫 `<button>` 불변식**: 좌열에 `<button>` 미배치 → `document.querySelector('[aria-labelledby="pause-title"] button')`는 항상 `계속하기`(또는 `처음 화면으로`).
5. **검증 스위트**:
   - 단위 시험: `tests/unit/r5-battle-hud.test.ts`, `tests/unit/terms.test.ts`, `tests/unit/ui/token-contrast.test.ts`, `tests/unit/webp-assets.test.ts`
   - E2E: `tests/e2e/layout.spec.ts` (낮/밤/색약 `gradient 0` · `backdrop-filter 0` · `axe-core` 0위반 · 7대 뷰포트 넘침 0 / 터치 ≥44px / 글자 ≥13px · 제로점프 끝내기 · 테마/음량 실시간 전환), `tests/e2e/r6-grade-biome.spec.ts`
