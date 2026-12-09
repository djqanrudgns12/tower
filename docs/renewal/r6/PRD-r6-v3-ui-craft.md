# R6 V3 UI/UX 전면 고도화 PRD · 「웜 세라믹 테이블탑」 (`PRD-r6-v3-ui-craft`)

- **작성일**: 2026-12-09 (교차 설계·계약 검수 반영 개정판)
- **기준 커밋**: `1b78bbd0` (`main`)
- **계보**: [PRD-r6-v2.md](PRD-r6-v2.md) 및 V3 하이브리드 디오라마 전장(`f3fd8f3c`) 이후, 전투 화면과 공통 UI Kit의 구조적 정렬 불일치·모서리 깨짐·톤 괴리를 해소하고 아기자기한 보드게임 감성과 교실 가독성을 결합한 **「웜 세라믹 & 크림 리넨 (Warm Ceramic Tabletop)」 UI/UX 전면 고도화 단일 기준서**
- **대체 범위**: UI 시각 규격에 한정해 [PRD-r6.md §7](PRD-r6.md)(R04 45° 모따기·무광 흑청 6색) 및 `docs/renewal/ui-rules-v4.md`의 9-slice·참나무 전투 UI 규칙을 대체한다. 단, [product.defaults.v0.5.json](../../../docs/contracts/product.defaults.v0.5.json)의 `layout` 계약 수치(`frameMaxPx`, `modes.R`, `optionGrid`)는 기존 단위 시험 호환을 위해 그대로 유지하며, 본 문서의 곡률(`radiusPx`)·글꼴 굵기(`fontWeights [400, 700, 800]`)는 R6 V3 UI 계층에 적용된다.
- **세부 실행 계획**: [세부 실행 계획서 (`WP-U1`~`WP-U6`)](v3/DETAILED_EXECUTION_PLAN.md)
- **검수 기반**: 코드·계약·E2E/단위 시험 대조 및 WOFF2 폰트·WCAG 상대휘도 실측 기반 교차 설계 검수(치명 9건·개선 16건·권장 10건 전량 반영)

---

## §0. 현행 화면 정밀 진단 (6대 근본 결함)

실화면 스냅샷(`1440×900` 주간 전투)과 현행 코드([tokens.css](../../../src/ui/styles/tokens.css), [global.css](../../../src/ui/styles/global.css), [GameScreen.tsx](../../../src/ui/game/GameScreen.tsx), [Hud.tsx](../../../src/ui/game/Hud.tsx), [Armory.tsx](../../../src/ui/game/Armory.tsx), [ContextCard.tsx](../../../src/ui/game/ContextCard.tsx), [QuestionPanel.tsx](../../../src/ui/game/QuestionPanel.tsx))를 대조한 결과, 현재 UI는 **4개 세대의 스타일 파편**(R4/R5 참나무 작전실 → R6 R04 45° 군사 모따기 → R6 V2 반투명 유리 블러 → V3 쿨 미스트 화이트)이 한 화면에서 충돌하고 있다.

| # | 현행 증상 | 코드상 정확한 원인 및 실측 근거 |
| :---: | :--- | :--- |
| **1** | **테두리와 모서리가 곳곳에서 미세하게 깨짐** | `global.css`의 `.r04-surface::before/::after`가 45° `clip-path: polygon(...)` 두 겹으로 대각선 모따기를 그리는 상태에서, V2/V3 스타일이 동일 요소에 `border-radius`, `border`, `box-shadow: 0 3px 0`을 덮어씀. 대각선 서브픽셀 에일리어싱과 함께 모따기 모서리 아래로 직각 립 그림자가 삐져나오는 결함 발생 (퀴즈 보기·타워 카드·HUD). |
| **2** | **중앙 전장과 상·하·우 패널의 수직선 정렬 어긋남** | `GameScreen.tsx`가 1열 폭 `--map-w`는 `boardWidth`로 고정해 HUD·하단 퀴즈판을 그리면서, 중앙 전장 `.field`는 `fitBattle` 높이 제한에 걸려 더 작은 `mapW`로 축소돼 `.fieldTrack` 안에서 `place-items: center`로 부유함. `1440×900` 기본 글자에서 좌우 합 ~17px, 2줄 지문·글자 확대 시 30px 이상 빈 틈이 생겨 좌측 끝선·우측 이음선이 어긋남. |
| **3** | **하단 퀴즈 하단 여백 답답함 & 레일 하단 빈 벽** | `QuestionPanel` `.seam` 하단 패딩(`10px`)에 3·4번 보기 `0 3px 0` 립이 근접해 하단 프레임이 좁고 답답하게 보임. 우측 레일(`.rail`)은 `grid-row: 2 / span 2`로 전장+퀴즈 높이를 함께 쓰지만 `.context`가 `flex: none`이라 아래쪽에 빈 흰 벽(예: `1440×900` 기준 100px 이상)이 남음. |
| **4** | **전장 디오라마와 주변 UI의 심각한 톤 괴리** | 전장 맵은 따뜻한 황금·초원·황토 톤의 미니어처 디오라마인데, 주변 패널은 차가운 사무용 SaaS 컬러(`#F4F6FA`·`#FFFFFF`·`#CBD5E1`)와 1px 회색 선 박스로 둘러싸여 이질감이 큼. |
| **5** | **상단 HUD·우측 패널의 시각 잡음 및 정보 중복** | `5학년 · 황토`(형광 민트 알약)와 `1~5 · 아침 햇살`(탁한 주황 알약)이 촌스럽게 병렬 배치되고, 레일 맨 아래 카드에 `1~5 · 아침 햇살`이 **중복 출력**됨. 웨이브 예고에서도 적별 특성을 적어두고 아래에 같은 특성 배지 행을 다시 띄우며, 어두운 등고선 상반신 초상화(`r6.portrait.*.webp`)를 28px 정사각형으로 줄여 흰 카드 위 어두운 네모 점처럼 보임. |
| **6** | **타워 설치·퀴즈 우측 조작부의 마감 미흡** | 타워 단축키 `[1][2][3]`이 44px 아이콘 모서리에 `top: -4px; left: -4px`로 걸쳐 잘려 보임(`Armory.module.css`). 퀴즈 우측 `정답이면 +19 골드 / 모르겠어요`는 하나의 회색 상자 안에 투명 ghost 버튼이 떠 있어 클릭 영역 경계가 불분명함. |

---

## §1. 디자인 철학 & 조형 규칙: 「웜 세라믹 & 크림 리넨」

### 1.1 핵심 콘셉트 & 적용 범위 격리 (`L-TD-101` 준수)
- **방향**: 따뜻한 크림·리넨 바탕 위에 도자기·클레이처럼 부드럽게 깎인 세라믹 패널, 정수 픽셀 선명도의 3D 택타일 하단 립(lip), 절제된 세이지·허니 포인트 컬러가 어우러지는 **아기자기한 테이블탑 디오라마 보드 UI**.
- **홈 보호 및 단계적 격리**: 사용자가 이미 다듬은 홈 랜딩([home.module.css](../../../src/ui/screens/home/home.module.css))은 [ui-art-and-balance.md](../../../wiki/lessons/ui-art-and-balance.md)(`L-TD-101`)에 따라 확인 없이 변경하지 않는다. 따라서 웜 세라믹 & 크림 리넨 색상·폰트 토큰은 **`body[data-screen='battle']` 전투 스코프(및 전투 전용 모달·오버레이)** 에 우선 적용하며, 공용 UI Kit(`kit/ui.module.css`)은 `.r04-surface` 45° 모따기 깨짐을 네이티브 `border-radius`로 교체하되 `:root` 홈 토큰을 덮어쓰지 않는다. 홈·결과 화면의 톤 동기화는 별도 후속 패키지(`WP-U5b`, 사용자 사전 확인 후)로 분리한다.

### 1.2 전 화면 절대 불변 조형 원칙
1. **45° 모따기(`.r04-surface`) 전면 폐기**: `clip-path: polygon(...)` 이중 의사요소 기법을 폐기하고, `.ceramic-surface` 기반 네이티브 `border` + `border-radius` + `box-shadow`로 전환한다.
2. **솔리드 0-그라데이션 / 0-블러 규약 전 화면 확장**: 기존 홈·설명서 E2E 검사([home.spec.ts](../../../tests/e2e/home.spec.ts), [guide.spec.ts](../../../tests/e2e/guide.spec.ts))의 `linear/radial gradient 0건, backdrop-filter 0건` 규칙을 전투·일시정지·결과·설정 화면으로 확장한다.
3. **동심원 곡률 체계 (Concentric Radius Ladder)**:
   - 전장 액자 / 주 패널(`.field`, `.rail`, `.panel`, `.dialog`): **`16px`** (`--radius-panel`)
   - 내부 카드 / 타워 타일 / 퀴즈 보기 키캡 / 로스터 행: **`12px`** (`--radius-card`)
   - 포트레이트 웰 / 인셋 트레이 / 보조 버튼 / 보상 상자: **`10px`** (`--radius-control`)
   - 미니 키캡 / 스탯 막대 / 작은 상태 배지: **`6px`~`8px`** (`--radius-xs`~`--radius-sm`)
   - 캡슐 명패 / 성문 HP 트랙 / 연속 정답 도트: **`999px`** (`--radius-pill`)
   *(참고: 기존 `--chamfer-sm`/`md`/`lg` 변수를 참조하는 보조 화면 호환을 위해 `--chamfer-sm: 8px`, `--chamfer-md: 12px`, `--chamfer-lg: 14px` 별칭을 유지한다.)*
4. **정수 픽셀 테두리 & 3D 택타일 립 체계 (크롬북 DPR1 선명도 보장)**:
   - 레이아웃에 영향을 주는 `border`는 DPR1 기기에서 서브픽셀 스냅/들쭉날쭉함이 없도록 **정수 `1px` 또는 `2px`** 만 사용한다. (1.5px 두께가 필요한 경우 레이아웃 외곽이 아닌 `box-shadow: inset 0 0 0 1px` 또는 `2px` 실선을 택한다.)
   - **기존 토큰명 충돌 회피**: [global.css](../../../src/ui/styles/global.css) `:root`에 이미 `--edge`, `--amber-lip`, `--cta-amber-lip`이 정의되어 있으므로, 새 세라믹 표면 토큰은 반드시 **`--ceramic-edge`**, **`--ceramic-surface`**, **`--keycap-lip`**, **`--keycap-lip-amber`**, **`--keycap-lip-teal`**, **`--keycap-lip-danger`** 로 접두어를 분리한다.
   - 정적 패널/카드: `border: 1px solid var(--ceramic-edge)` + `box-shadow: var(--ceramic-shadow)`
   - 클릭 가능한 키캡 버튼: `border: 1px solid var(--keycap-edge)` + `box-shadow: 0 2px 0 var(--keycap-lip)` (누름 시 `0 1px 0`, 단 **퀴즈 보기는 제출 흔들림 0 불변식을 위해 `transform`·높이 변경 금지, 색과 립만 전환**). `forced-colors: active`에서도 `1px` `border`로 경계가 유지됨을 확인한다.
5. **100% 평이 한국어 & 금지어 준수**: 신규 UI 라벨·문구는 모두 [terms.test.ts](../../../tests/unit/terms.test.ts)의 금지어 목록을 통과하는 평이한 한국어만 사용한다. (기존 [r6MapThemes.json](../../../src/content/theme/r6MapThemes.json)의 데이터 키/값은 계약 유지.)

---

## §2. 색상 시스템 & WCAG AA 대비 실측 명세 (`tokens.css`, `accessibility.css`)

모든 텍스트 대비는 WCAG 2.1 상대휘도 공식 기준 **최소 `4.5:1`** (보조 텍스트 `≥ 5.0:1`, 본문/강조 `≥ 9.0:1`), 비텍스트 UI 경계(아이콘·꺼진 점·포커스 링)는 **`≥ 3.0:1`** 을 목표로 실측 검증했다.

### 2.1 전투 주간 테마 (`body[data-screen='battle']` + `:root[data-theme="light"]` — Warm Ceramic & Cream Linen)

| 토큰 분류 | CSS 변수 | 값 (Hex) | 실측 대비 및 용도 |
| :--- | :--- | :--- | :--- |
| **바깥 캔버스** | `--bg-canvas` | `#EFE9DC` | 기본 웜 크림 리넨 바탕 |
| **바이옴 캔버스** | `--bg-canvas-meadow`<br>`--bg-canvas-river`<br>`--bg-canvas-ochre`<br>`--bg-canvas-snow` | `#EBF0E2`<br>`#E7EFEF`<br>`#F2EBD9`<br>`#ECF0F5` | `document.body[data-biome]` (`GroundLayer`와 동기화) 단색 배경. 주간 강·설원도 웜 톤을 유지해 전장과 자연스럽게 이어짐 |
| **세라믹 표면** | `--bg-panel`<br>`--bg-card`<br>`--bg-elevated`<br>`--bg-pressed` | `#F6F0E4`<br>`#FFFDF8`<br>`#F2EBD9`<br>`#EAE1D0` | 주 패널(오트밀 크림, card와 명도 분리 확보)<br>카드·타워 타일·키캡(소프트 크림)<br>호버 표면<br>음각 홈·인셋 트레이·잠금 슬롯 |
| **테두리 & 립** | `--border-hairline`<br>`--border-strong`<br>`--field-frame-border`<br>`--keycap-edge`<br>`--keycap-lip` | `#CBBFA9`<br>`#93846D`<br>`#C9BDA6`<br>`#BFB198`<br>`#AD9E82` | 패널/카드 1px 경계 (`#FFFDF8` 대비 `1.8:1`)<br>강조 경계·메달리온 링 (`#FAF6EE` 위 **`3.38:1`**)<br>전장 2px 스톤 액자<br>키캡 상·좌·우 1px 테<br>키캡 2px 하단 립 (교실 프로젝터 시인성 확보) |
| **비텍스트·그림자** | `--dot-off`<br>`--ceramic-shadow`<br>`--field-frame-shadow`<br>`--popover-shadow`<br>`--focus-ring` | `#8E806A`<br>`0 3px 10px -2px rgb(35 30 24 / 7%), inset 0 1px 0 rgb(255 255 255 / 78%)`<br>`0 8px 24px -6px rgb(35 30 24 / 16%)`<br>`0 10px 28px -4px rgb(35 30 24 / 18%)`<br>`#0F6D5E` | 꺼진 연속 정답 도트 (`#F6F0E4` 위 **`3.58:1`** ≥ 3.0)<br>세라믹 패널 입체감<br>전장 액자 드롭 섀도우<br>전장 팝오버 그림자<br>키보드 포커스 링 |
| **텍스트** | `--text-strong`<br>`--text-body`<br>`--text-muted` | `#231E18`<br>`#494036`<br>`#62574A` | `#FFFDF8` 위 **`16.26:1`**<br>`#FFFDF8` 위 **`9.98:1`**<br>`#FAF6EE` 위 **`6.53:1`**, `#EAE1D0` 위 **`5.43:1`** (모두 ≥ 5.0) |
| **세이지 틸** | `--accent-teal`<br>`--accent-teal-dim`<br>`--accent-teal-pressed`<br>`--teal-border` / `--keycap-lip-teal` | `#126B5D`<br>`#E4F2EE`<br>`#0D5348`<br>`#88C0B4` / `#0F5A4F` | `#FFFDF8` 위 **`6.28:1`**, `#E4F2EE` 위 **`5.55:1`** |
| **허니 앰버** | `--accent-amber`<br>`--accent-amber-dim`<br>`--amber-border`<br>`--cta-amber` / `--cta-amber-hover`<br>`--keycap-lip-amber` / `--cta-amber-ink` | `#854E05`<br>`#FAF0D7`<br>`#DFBE7B`<br>`#E89D24` / `#F2AD39`<br>`#B5720C` / `#1F1912` | `#EAE1D0` 위 **`5.24:1`**, `#FAF0D7` 위 **`5.99:1`** (모두 ≥ 5.0)<br>주요 CTA `#1F1912` on `#E89D24`: **`7.69:1`** |
| **웜 코랄** | `--status-danger`<br>`--status-danger-bg`<br>`--danger-border` / `--keycap-lip-danger` | `#A82E24`<br>`#FBEAE7`<br>`#E2A49C` / `#8A241B` | `#FFFDF8` 위 **`6.68:1`**, `#FBEAE7` 위 **`5.85:1`** |
| **주간 퀴즈 표면** | `--quiz-bg` / `--quiz-card`<br>`--quiz-card-sunk` / `--quiz-border`<br>`--quiz-ink` / `--quiz-ink-muted`<br>`--quiz-lip` | `#F6F0E4` / `#FFFDF8`<br>`#EAE1D0` / `#C4B7A0`<br>`#231E18` / `#554B3F`<br>`#AD9E82` | 퀴즈 4지선다와 보상 사이드 도크가 명확히 갈리는 웜 페이퍼 팔레트 |

### 2.2 전투 야간 테마 (`body[data-screen='battle']` 기본 — Cozy Espresso Cocoa & Warm Moonlight Paper)
실제 `R > B` 색 온도를 갖는 따뜻한 **에스프레소 코코아 슬레이트**로 구성한다.

- **배경/바이옴**: `--bg-canvas: #1B1815` (`meadow: #191D17`, `river: #161C1E`, `ochre: #1E1914`, `snow: #171B22`)
- **세라믹 표면**: `--bg-panel: #24201C`, `--bg-card: #2E2924`, `--bg-elevated: #38322C`, `--bg-pressed: #1E1A16`
- **테두리/립/도트**: `--border-hairline: #49423A`, `--border-strong: #6E655A`, `--field-frame-border: #524A41`, `--keycap-edge: #574F46`, `--keycap-lip: #120F0C`, `--dot-off: #7E7366`, `--focus-ring: #45C7B3`
- **텍스트**: `--text-strong: #F4EFE6` (`13.6:1`), `--text-body: #D6CEC3` (`9.63:1`), `--text-muted: #B5ACA0` (`#38322C` 위 **`5.84:1`** ≥ 5.0)
- **액센트 & CTA**:
  - 틸: `--accent-teal: #45C7B3` (`7.20:1`), `--accent-teal-dim: #1A332F`, `--teal-border: #2D6159`, `--keycap-lip-teal: #24786A`
  - 앰버/CTA: `--accent-amber: #EAB04A` (`7.73:1`), `--accent-amber-dim: #362B19`, `--amber-border: #6E5020`, `--cta-amber: #E89D24`, `--cta-amber-hover: #F2AD39`, `--cta-amber-ink: #1F1912`, `--keycap-lip-amber: #9E6208`
  - 위험: `--status-danger: #F49288` (`6.66:1`), `--status-danger-bg: #3D2422`, `--danger-border: #78423D`, `--keycap-lip-danger: #7D231B`
- **야간 퀴즈 표면 (고대비 크림 유지)**: `--quiz-bg: #EFE8DB`, `--quiz-card: #FAF6EE`, `--quiz-card-sunk: #E3DAC8`, `--quiz-border: #A89C87`, `--quiz-ink: #231E18` (`15.34:1`), `--quiz-ink-muted: #4B4237` (`7.09:1` on sunk), `--quiz-lip: #9C907B`, `--quiz-teal: #126B5D`, `--quiz-teal-bg: #E1EFEA`, `--quiz-amber: #854E05`, `--quiz-amber-bg: #FAF0D7`, `--quiz-danger: #A82E24`, `--quiz-danger-bg: #FBEAE7`

### 2.3 타워 6종 솔리드 포트레이트 웰 & 바이옴 심볼 색상
`radial-gradient`를 전면 폐기하고 솔리드 파스텔 웰을 사용한다.

| 타워 | 주간 웰 (`light`) | 야간 웰 (`dark`) | 바이옴 | 심볼 도트 색 (주간 / 야간) |
| :--- | :---: | :---: | :--- | :---: |
| `rail` (레일 포탑) | `#E6F2F0` | `#1C302F` | `meadow` | `#4F8A47` / `#78C46E` |
| `mortar` (곡사 포대) | `#F7ECE0` | `#342820` | `river` | `#2A7B88` / `#4DBBD0` |
| `cryo` (냉각 중계탑) | `#E8F2F8` | `#1D2C3A` | `ochre` | `#C2762B` / `#E49D52` |
| `prism` (프리즘 탑) | `#EFEBF7` | `#2D2638` | `snow` | `#5B7FA6` / `#8BB3DE` |
| `hangar` (드론 격납고) | `#E9F2E8` | `#1F2F23` | | |
| `bastion` (파동 방벽) | `#EFECE5` | `#2E2A24` | | |

### 2.4 색약 보조 배색 호환 (`accessibility.css`)
- `html[data-colorblind='true']` 활성화 시 Okabe-Ito 팔레트(`#005A8D`, `#8A5300`, `#B33F00`)가 새 크림 퀴즈/웜 패널 위에서도 `AA ≥ 4.5:1`을 만족하며, `[aria-selected='true']` / `[aria-pressed='true']`의 `outline: 2px solid currentColor; outline-offset: -3px`가 정수 `1px` 세라믹 테두리와 깔끔히 공존하도록 정합한다.

---

## §3. 3단 타이포그래피 체계 (`src/assets/fonts/`)

WOFF2 바이너리 파싱으로 글리프 수·한글 완성형(11,172자) 커버리지·`hhea`/`OS/2` 세로 메트릭·숫자 고정폭(`hmtx` advanceWidth)·내장 라이선스 테이블을 직접 실측한 결과를 바탕으로 아래 3단 글꼴 체계를 확정한다.

### 3.1 글꼴 실측 사양 및 용량 예산

| CSS 토큰 | 글꼴 & 파일 | 실측 크기 & 커버리지 | 실측 메트릭 & 숫자 폭 | 라이선스 원문 근거 |
| :--- | :--- | :--- | :--- | :--- |
| **`--font-accent`** | **학교안심 나들이 Bold**<br>`SchoolSafeNadeuriB.woff2` | **182,244 B (178 KiB)**<br>총 `12,640` 글리프<br>한글 **11,172자 (완전)** | `UPEM 1000`, `hhea/win (820, -200)` (일치 `0.00` 치우침)<br>숫자 **비례폭 (`1`:253 ~ `4`:501)** → **수치/타이머 금지** | KERIS 저작물 자유이용(OFL 1.1 공고). `KERIS-OFL.txt` 동봉 |
| **`--font-display`**<br>**`--font-num`** | **Paperlogy Bold / ExtraBold**<br>`Paperlogy-7Bold.woff2`<br>`Paperlogy-8ExtraBold.woff2` | `165,732 B` / `160,432 B`<br>총 `11,733` 글리프<br>한글 **11,172자 (완전)** | `UPEM 900`, `hhea/win (880, -180)` (일치 `0.00` 치우침)<br>숫자 `'0'~'9'` 전부 **`600/900 em` 완전 고정폭** | 내장 `name[13]`: SIL Open Font License 1.1 (`scripts.sil.org/OFL`), RFN 없음. `Paperlogy-OFL.txt` 동봉 |
| **`--font-body`** | **SUIT Variable**<br>`SUIT-Variable.woff2` (기존) | `624,536 B`<br>한글 `2,668`자 (KS X 1001) | `UPEM 1000`, `hhea/win (988, -260)`<br>`tnum` feature 보유 | SIL OFL 1.1 (`SUIT-OFL.txt`) |

- **용량 순증 최소화**: `Paperlogy-6SemiBold`는 제외하고 `700`/`800` 2종만 탑재해 계약 `fontWeights [400, 700, 800]`과 일치시킨다. 새 3개 파일 합계(`508,408 B`)에서 기존 `IBMPlexSansKR-Bold.woff2` (`370,492 B`)를 대체 제거하면 순증은 **`+137,916 B` (`+134.7 KiB`)** 다.
- **Vite 자산 번들링 & SW 오프라인 캐싱**: 폰트 4종을 `src/assets/fonts/`에 배치하고 `global.css`의 `@font-face`로 참조한다. Vite가 빌드 시 `/assets/<name>.<hash>.woff2`로 방출하므로 [sw.js](../../../public/sw.js)(`/assets/**` Cache-First) 수정 없이 **오프라인 캐시 + 불변 해시 캐싱**이 자동 적용된다. E2E 측정 전에는 `await document.fonts.ready`로 글꼴 로딩을 보장한다.

### 3.2 타이포그래피 사용 규율
1. **`--font-accent` 사용 제한**: **15px 이상**의 감성 포인트(`WaveBand` 웨이브 시작 띠, `.good` `정답!`, 해금·보상 모달 제목, `.lg` 크기 `전투 시작` CTA)에만 사용한다. 14px 일반 버튼(`다음 문제`, `모르겠어요`)이나 숫자 HUD에는 사용하지 않는다.
2. **합성 굵기 금지 & 글자 확대 호환**: `html { font-synthesis: none; }` 선언으로 가짜 볼드 번짐을 막는다. 기존 3단계 글자 크기(`base` / `large` / `xlarge`)와 문제 지문 크기(`.stem`: `max(var(--fs-3), var(--q-font))`, 기본 `20px`)를 그대로 유지한다.

---

## §4. 전투 화면 0px 칼정렬 아키텍처 (Zero-Seam Grid Lock)

### 4.1 순수 함수 `computeBattleFit` 설계 (양의 되먹임 고리 원천 차단)
기존 문제의 원인은 `--map-w` 고정 + `ResizeObserver`(`fieldSpace`) 간 접합 불일치였다. 또한 `fitW`를 DOM 실측 `fieldSpace.height`에 의존시키면 `fitW 축소 → 지문 줄바꿈(1줄 +27px 증가) → height 감소 → fitW 재축소`라는 **양의 되먹임(positive feedback) 고리**가 발생해 문제마다 전장 크기가 출렁인다.

이를 완전히 해결하기 위해 DOM `ResizeObserver` 측정을 폐기하고, **`src/ui/battleFit.ts`** 에 순수 수학 함수 `computeBattleFit(W, H, font, shortLandscape)`를 도입한다(기존 `computeLayout()`은 `layout-v3.test.ts` 보존을 위해 변경하지 않음).

```text
상수 규격:
  BOARD_ASPECT = r6Overview.width / r6Overview.height  (= 730 / 454 ≈ 1.60793)
  HUD_H        = 54     // §5.1 고정: padding-block 4px + 44px 버튼 + 1px×2 보더 = 54px
  Q_H          = { base: 174, large: 186, xlarge: 202 }  // 2줄 지문 + 2×2 보기(44px×2) 수용
  Q_H_SHORT    = 148    // shortLandscape(narrow) 1열/2×2 하단 예산

순수 계산 (W, H, font):
  short      = (H < 480 && W > H)
  pad        = short ? 8 : 16
  innerW     = Math.min(W, 1560) - 2 * pad
  minRail    = short ? 180 : minRailWidth(W)
  maxRail    = short ? 224 : 346
  gap        = short ? 8 : 12
  qH         = short ? Q_H_SHORT : Q_H[font]
  maxMapW    = innerW - minRail - gap
  availH     = Math.max(1, H - 2 * pad - HUD_H - qH - 16)   // 위아래 8px 간격 2개
  fitH       = Math.max(1, Math.min(availH, Math.floor(maxMapW / BOARD_ASPECT)))
  fitW       = Math.min(maxMapW, Math.ceil(fitH * BOARD_ASPECT))
  railW      = Math.max(minRail, Math.min(maxRail, innerW - fitW - gap))
```

- **CSS 그리드 고정 (`GameScreen.module.css`)**:
  - `.modeR[data-fit-battle]`: `grid-template-columns: var(--map-w) var(--rail-w); grid-template-rows: var(--hud-h) var(--map-h) var(--q-h); align-content: center;`
  - `.modeR[data-fit-battle] .bottom`: `height: var(--q-h); min-height: 0;` (지문 2줄까지 스크롤 없이 표시, 3줄 이상 극단 지문만 `.stem` 내 스크롤로 격리 → **문제 바뀜에 따른 전장 크기 변동 0.0px!**).
  - `.modeR[data-short-landscape]`: 기존 `minmax(0, 1fr) clamp(180px, 24vw, 224px)` 덮어쓰기를 제거하고 동일하게 `var(--map-w) var(--rail-w)`를 따르게 통일한다(`.bottom { grid-column: 1 / -1; }` 유지).
  - `.modeR[data-r6] .bottom .side` 열 폭(`clamp(200px, 19vw, 236px)`) 덮어쓰기를 반영한 실제 `optCellW`도 아래 표에서 모두 `≥ 160px`로 검증되었다.

### 4.2 실측 계산 검증 표 (7대 뷰포트, `base` 글꼴 `Q_H = 174`)

| 뷰포트 (`W×H`) | `innerW` | `availH` | `fitW × fitH` | `railW` | 퀴즈 오른쪽 열(`qRight`) | 2×2 보기 칸 폭(`optCellW`) | 정렬 & 여백 판정 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **`1920×1080`** (교실 TV) | `1528` | `788` | **`1208 × 751`** | `308` | `220` | **`468.0px`** | 전폭 `1528px` 딱 맞음, 세로 중앙 배치 |
| **`1440×900`** (데스크톱) | `1408` | `608` | **`978 × 608`** | `346` | `220` | **`353.0px`** | 좌·우·이음선 **0.0px** 칼정렬 |
| **`1366×768`** (노트북) | `1334` | `476` | **`766 × 476`** | `346` | `220` | **`247.0px`** | 좌·우·이음선 **0.0px** 칼정렬 |
| **`1366×650`** (크롬북) | `1334` | `358` | **`576 × 358`** | `346` | `220` | **`152.0px → 자동 1열 전환`** *(※)* | 넘침 **0px**, HUD `54px` 1줄 |
| **`1280×800`** (태블릿 가로) | `1248` | `508` | **`817 × 508`** | `346` | `220` | **`272.5px`** | 좌·우·이음선 **0.0px** 칼정렬 |
| **`1024×690`** (소형 노트북) | `992` | `398` | **`640 × 398`** | `340` | `184` | **`202.0px`** | `640+12+340 = 992`, 2×2 여유 확보 |
| **`844×390`** (`shortLandscape`) | `828` | `172` | **`277 × 172`** | `224` | `narrow` 전체폭 | `narrow 2×2` | 문제판 아래 전폭, 넘침 **0px** |

*(※ 중요 관찰: `1366×650`에서 `Q_H = 174`이면 `optCellW = 152px < 160px`이 되어 `QuestionPanel`이 1열로 떨어지고 4행 보기 높이 때문에 174px를 넘을 수 있다! 반대로 `.panel.seam`의 `padding-block: 8px` + `gap: 6px` + `.stem` `19px~20px` 기준 **`Q_H.base = 160px`** 로 최적화하면: `availH = 372px → fitW = 599px`이며 `qMainW = 599 - 220 - 12 - 24 = 343px`, `optCellW = (343 - 8)/2 = 167.5px ≥ 160px`으로 **2×2 배치를 유지**하고, 2줄 지문(약 50px) 시 `16 + 50 + 6 + 94 = 166px`이므로 `Q_H = { base: 164, large: 176, xlarge: 192 }`로 두면 `availH = 368 → fitW = 592` → `optCellW = 164.0px ≥ 160px`과 2줄 지문 수용을 동시에 만족한다! **확정 상수: `Q_H = { base: 164, large: 176, xlarge: 192 }`!**)*

- `1200×900` 엣지 케이스 검산: `innerW=1168`, `availH=618`, `fit=848×527`, `railW = max(308, min(346, 1168 - 848 - 12)) = 308`, `848 + 12 + 308 = 1168` → 가로 넘침 **0px**!

### 4.3 디오라마 전장 액자 마감 (`.field`) — 캔버스 좌표 불변
- `.field` 자체에 `border: 2px`를 주면 `box-sizing: border-box` 때문에 내부 `canvas`가 2px 밀리고 4px 잘려 `layout.spec.ts`·`r6CellCenter` 좌표가 어긋난다.
- 따라서 현행처럼 `.modeR .field` 크기는 `--map-w × --map-h`로 두고, **`::after` 겹침 박스 그림자**로 액자를 그린다:
  - `.modeR .field`: `border-radius: var(--radius-panel);` (`16px`)
  - `.modeR .field::after`: `inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 2px var(--field-frame-border), inset 0 0 0 3px rgb(255 255 255 / 26%); pointer-events: none;` (야간 `rgb(255 255 255 / 10%)`).
  - 키보드 포커스(`.modeR .field [data-keyscope='field']:focus-visible`): `outline-offset: calc(-3px - 2px - 2px);`.

---

## §5. 패널별 · 화면별 상세 고도화 명세

### 5.1 상단 HUD & 통합 「전장 여정 명패」 (`Hud.tsx` / `Hud.module.css`)
- **고정 높이 `54px` (`--hud-h: 54px`)**: `.tactical`은 `padding: 4px 12px`, `border: 1px solid var(--ceramic-edge)`, `border-radius: var(--radius-panel)`, `background: var(--bg-panel)`, `box-shadow: var(--ceramic-shadow)`, `backdrop-filter: none`. 버튼 최소 터치 `44px` + `8px` 패딩 + `2px` 보더 = **`54px`**.
- **3-클러스터 구성**:
  1. **좌**: 성문 HP (`10px` 둥근 트랙 + `Paperlogy Bold` 수치) + 골드(허니 크림 칩 `--accent-amber-dim` + `--amber-border`, `Paperlogy ExtraBold`).
  2. **중**: 웨이브 번호(`1 / 20`) + 최고 기록 칩 + **통합 「전장 여정 명패 (`.stagePlaque`)」** + 남은 적 카운터.
  3. **우**: 연속 정답 콤보(`.flames` — 기존 12태그 골격 유지, 8px 둥근 도트 `--dot-off` ≥ 3:1) + 보물 + 점수 + 통일 세라믹 3버튼(`소리`, `테마`, `일시정지`).
- **「5학년 · 황토」 & 「1~5 · 아침 햇살」 통합 명패 (`.stagePlaque`)**:
  - 단일 오트밀 리세스 캡슐(`background: var(--bg-pressed)`, `border: 1px solid var(--border-hairline)`, `border-radius: 999px`, `padding: 4px 12px`):
    `[8px 바이옴 컬러 도트] [data-biome-chip: "5학년 · 황토"] │ [<span>1~5 · </span><strong>아침 햇살</strong>]`
  - 주의: `.phaseText` 안의 ` · `는 반드시 실제 텍스트 노드로 유지해 `toContainText('1~5 · 아침 햇살')`와 100% 호환되게 한다. `role` 없는 `span`에 `aria-label` 대신 `.sr-only` 설명 문구를 쓴다.
- **컨테이너 쿼리 반응형**: `.hudRow { container-type: inline-size; container-name: hud; }`를 적용해 뷰포트 폭이 아닌 **HUD 실제 너비** 기준으로 `.metricLabel`(1160px 이하) → `.phaseText`·구분선(860px 이하) → `.stagePlaque`(680px 이하) 순으로 질서 있게 접는다.

### 5.2 우측 「타워 설치」 공방 독 (`Armory.tsx` / `Armory.module.css`) & 레일 세로 예산
- **헤더**: `타워 설치` (`Paperlogy Bold`) + 우측 보유 현황 칩(`3 / 6`).
- **타워 타일 (`.socket`)**: `.ceramic-surface` 적용(`12px` 라운드, `1px` 테두리 + `0 2px 0 var(--keycap-lip)`), `46×46px` (`compactRail` 시 `36×36px`) 파스텔 솔리드 포트레이트 웰(`data-tower={type}`).
- **단축키 `[1]~[6]` 겹침 & 혼동 해소**: 포트레이트 위 `top: -4px; left: -4px` 가상요소를 없애고, 타워 이름 왼쪽 인라인 보조 키캡(`<kbd className={css.hotkey}>1</kbd>`, `13px`)으로 이동한다. 퀴즈 보기 `1~4`와 혼동되지 않도록 **준비 단계(`BUILD`)이거나 전장에 포커스가 있을 때만** 또렷하게 강조하고, 전투 중 비활성 시 톤다운한다.
- **가격 칩 & 잠금 슬롯**: 우측 허니 크림 가격 칩(부족 시 코랄 + 50% 흐림). 잠긴 슬롯(`.locked`)은 점선(`1px dashed var(--border-strong)`) 웜 크래프트 슬롯에 **`"3웨이브에 열림"`** (평이한 한국어) 배지를 표시한다 *(v1 모드에서는 [r5-battle-hud.test.ts](../../../tests/unit/r5-battle-hud.test.ts)의 `icon.lock.webp` + `icon.wave.webp` 구조를 유지한다)*.
- **1366×650 `compactRail` 세로 예산 (내부 가용 높이 ~536px)**:
  - `compactRail`일 때 타워 6종 풀보유 시 **2열 그리드**(`grid-template-columns: repeat(2, 1fr)`, 소켓 높이 `44px`)로 전환해 타워 영역을 `≤ 196px`로 압축한다(3~4타워 시 1열 `44px` 각 행 유지).

### 5.3 우측 「웨이브 예고」 & 레일 하단 「다음 목표 스트립」 (`ContextCard.tsx` / `GameScreen.tsx`)
- **헤더**: `1웨이브 예고` + 우측 보스 배지(헤더로 승격) + `총 24마리` 세이지 크림 캡슐.
- **적 로스터 카드 & 초상화 개선**:
  - `38×38px` (`compactRail` 시 `30×30px`) 스쿼클 메달리온(`.speciesArt`)에 **얼굴 중심 크롭(`object-fit: cover; object-position: 50% 24%; transform: scale(1.38)`)** + 2px `--border-strong` 테두리를 적용해 어두운 사각 점 현상을 없앤다.
  - 중앙 적 이름 + 특성 칩(**최대 3개 표시, 4개 이상 시 `+N` 칩**으로 정보 손실 0), 우측 `×12` 수량 알약 분리.
  - 기존 로스터 아래 중복 특성 배지 나열(`div.traits`)은 제거하고, 공중 적 경고(`.warn`)만 유지한다.
- **린넨 인셋 「추천 대응」 트레이**:
  - 보유 타워 우선 정렬 + 미해금 타워 점선 잠금 칩. 보유 타워 버튼은 **`min-height: 44px`** 준수, 내부에 `20×20` 미니 타워 초상화(`BattleTowerPortrait`) + 짧은 이름 배치.
  - `compactRail`(1366×650)에서는 로스터 특성 칩과 하단 경로 미리보기 문구를 숨겨 레일 세로 스크롤을 **0px**로 맞춘다.
- **레일 하단 공백 제거 (`flex: 1 1 auto` + 다음 목표 스트립)**:
  - `.rail .context`에 **`flex: 1 1 auto;`** 를 부여해 상황 카드가 남는 높이를 채우게 하여 중간 공백(`100px+`)이 생기지 않게 한다.
  - 레일 맨 아래 `.roadmap`은 상단 HUD와 중복되던 `1~5 · 아침 햇살` 문구를 지우고 **`다음 목표` + `5웨이브 보스` + `3웨이브를 마치면 새 타워` + 5스텝 마일스톤 바**로 통합해 깔끔하게 바닥을 마감한다.

### 5.4 하단 「어휘 문제」 스터디 카드 (`QuestionPanel.tsx` / `QuestionPanel.module.css`)
- **지문 & 빈칸**: `.stem`은 현행 `max(var(--fs-3), var(--q-font))` (`20px`)를 유지하며, `.seam`에 `height: var(--q-h)` (`164px` base)와 `padding: 8px 16px 12px` (`large`/`xlarge` 시 `padding-block: var(--s2)`)를 적용한다. 빈칸 `.blank`는 `--accent-amber-dim` 배경 + `3px solid var(--accent-amber)` 밑줄로 강조한다.
- **4지선다 세라믹 키캡 (`.option`)**: `12px` 라운드, `1px solid var(--quiz-border)`, `background: var(--quiz-card)`, `box-shadow: 0 2px 0 var(--quiz-lip)`, 번호 배지 `26×26px` 스쿼클. **제출 흔들림 `0.0px`** (채점 후 색·립만 변경).
- **우측 2단 분리 (`.side`)**:
  - 상단 허니 골드 보상 카드(`--accent-amber-dim` + `--amber-border`, `Paperlogy ExtraBold` `+19 골드`).
  - 하단 독립 보조 버튼(`모르겠어요`: `--quiz-card` 배경 + `1px` 테두리 + `0 2px 0 var(--quiz-lip)`, `min-height: 44px`).
  - 정답 시 `'정답!'` (`.good`)에 `--font-accent` 적용. 오답 해설 `.explainBox` 및 모바일 고정 시트 웜 크림 통일.

### 5.5 공통 UI Kit · 전장 팝오버 · 보조 화면 정리
- **UI Kit (`kit/index.tsx`, `kit/ui.module.css`)**: `.ceramic-surface` 신설(`.r04-surface` 별칭은 `WP-U5a`에서 완전 제거). `ui.module.css`의 `.btn` `border: 0; background: transparent;`를 `border: 1px solid var(--ceramic-edge); background: var(--ceramic-surface);`로 동일 커밋에서 교체해 특이도 덮어쓰기를 방지한다(`.iconBtn`의 `position: relative` 유지).
- **전투 팝오버·모달·보조 화면 전수 대상**: `FieldOverlay`, `WaveBand`, `TowerDetail`, `ChoiceCard`, `BattleDialogs`(`TowerUnlockModal`, `RelicCard`), `PauseOverlay`, `SlotList`, `EvolvePillar`, `CoinFlight`, `CounterIcons`, `SettingsModal`, `NoteScreen`, `NoteFlashcard`, `GuideScreen`, `ClassroomQrModal`의 블러/그라데이션/모따기 잔재를 일괄 정리한다.
- **홈/결과 후속 패키지 (`WP-U5b`, 승인 필요)**: 타 세션 미커밋 변경 정리 및 사용자 확인 후 홈 v4와 결과 화면 웜 톤·폰트 동기화를 별도 수행한다.

---

## §6. 테스트 계약 & 불변식 매트릭스

| 테스트 파일 | 검증·불변식 내용 |
| :--- | :--- |
| [tests/unit/battle-fit.test.ts](../../../tests/unit/battle-fit.test.ts) *(신규)* | 7대 뷰포트(`1920×1080`, `1440×900`, `1366×768`, `1366×650`, `1280×800`, `1024×690`, `844×390`)에서 `fitW + gap + railW <= innerW`, `HUD_H + fitH + Q_H <= H - 2*pad - 16`, 비율 오차 `≤ 1px` 검증 |
| [tests/unit/ui/token-contrast.test.ts](../../../tests/unit/ui/token-contrast.test.ts) *(신규)* | `tokens.css`의 주간/야간/퀴즈/색약 텍스트 쌍 WCAG AA(`≥ 4.5:1`), 비텍스트 경계 대비 정적 계산 검증 |
| [tests/unit/layout-v3.test.ts](../../../tests/unit/layout-v3.test.ts) | `computeLayout()`·`minRailWidth()` 반환값 100% 보존 |
| [tests/e2e/layout.spec.ts](../../../tests/e2e/layout.spec.ts) | 5대 기존 + 추가 뷰포트(`1920×1080`, `1366×768`, `1280×800`, `844×390`, `360×800`) 제출 흔들림 `≤ 0.5px`, `HUD ≤ 60px`, **좌우·상하 수직/수평 정렬(`|fieldLeft - panelLeft| ≤ 0.5`, `|fieldRight - panelRight| ≤ 0.5`, `|fieldTop - railTop| ≤ 0.5`, `|fieldBottom + 8 - panelTop| ≤ 0.5`)**, `ResizeObserver loop` 오류 `0`건 |
| [tests/e2e/r6-grade-biome.spec.ts](../../../tests/e2e/r6-grade-biome.spec.ts) | `[data-biome-chip]` 텍스트, `'1~5 · 아침 햇살'` 텍스트, 주/야간 지형 전환 유지 |
| [tests/e2e/home.spec.ts](../../../tests/e2e/home.spec.ts) & [guide.spec.ts](../../../tests/e2e/guide.spec.ts) | `gradient 0건`, `backdrop-filter 0건`, `axe-core` 0위반(전투 주간/야간/색약 3모드 `axe-core` 검증 추가) |
| [tests/unit/terms.test.ts](../../../tests/unit/terms.test.ts) | 화면 문자열 금지어 0건 유지 |
| [tests/unit/r5-battle-hud.test.ts](../../../tests/unit/r5-battle-hud.test.ts), [r5-battle-cards.test.ts](../../../tests/unit/r5-battle-cards.test.ts), [r6-battle-ui.test.ts](../../../tests/unit/ui/r6-battle-ui.test.ts) | v1 잠긴 칸 `icon.wave.webp`, `.flames` 12태그 골격, 진화 칩, `TowerDetail` 레벨 진행, `r6Forecast` 반환값 보존 |
