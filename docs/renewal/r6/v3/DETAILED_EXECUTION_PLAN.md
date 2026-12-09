# R6 V3 UI/UX 전면 고도화 세부 실행 계획서 (`DETAILED_EXECUTION_PLAN`) · `WP-U1` ~ `WP-U6`

- **상위 기준서**: [PRD-r6-v3-ui-craft.md](../PRD-r6-v3-ui-craft.md) (기준 커밋 `1b78bbd0`)
- **연계 문서**: [PRD-r6-v2.md](../PRD-r6-v2.md) · [V2 마스터 계획서](../v2/MASTER_PLAN.md)
- **작성일**: 2026-12-09 (교차 설계·계약 검수 반영 개정판)
- **범위**: 웜 세라믹 & 크림 리넨 토큰(전투 스코프 격리), 3단 폰트 Vite 자산 번들링, 순수 `computeBattleFit` 0px 칼정렬, 핵심 4대 패널(HUD·타워 설치·웨이브 예고·어휘 문제), 공통 UI Kit·보조 화면 정리, 홈/결과 승인 분리(`WP-U5b`) 및 전 뷰포트 회귀 검증

---

## §0. 전체 작업 패키지 의존성 흐름

```mermaid
flowchart LR
  U1["WP-U1: 폰트 이관 · 웜 세라믹 토큰 · UI Kit 리빌드"] --> U2["WP-U2: 순수 battleFit 0px 칼정렬 · 겹침 액자"]
  U1 --> U3["WP-U3: 상단 HUD 명패 · 타워 설치 공방 독"]
  U2 --> U3
  U1 --> U4["WP-U4: 웨이브 예고 메달리온 · 어휘 문제 카드"]
  U2 --> U4
  U2 --> U5a["WP-U5a: 전장 팝오버 · 타워 상세 · 모달 · 보조 화면"]
  U3 --> U5a
  U4 --> U5a
  U5a --> U6["WP-U6: 전 뷰포트 시각 QA · 회귀 검증 · 위키 동기화"]
  U5b["WP-U5b (별도 승인 후): 홈 v4 · 결과 톤 동기화"] -.-> U6
```

### 선행 조건 및 미커밋 충돌 회피 (매우 중요)
1. **타 세션 미커밋 변경 격리**: 기준 커밋 `1b78bbd0` 이후 작업 트리에 랭킹/결과 관련 미커밋 변경(`home.module.css`, `HomeScreen.tsx`, `RankingBoard.tsx`, `RankingModal.tsx`, `ResultScreen.tsx`, `ResultScreen.module.css`, `docs/README.md`, `wiki/*`)이 존재할 경우, **`WP-U5b`(홈·결과)와 `WP-U6`(`wiki:sync`)은 반드시 해당 변경이 커밋·정리된 뒤에 착수**한다. `WP-U1`~`WP-U5a`는 전투 화면·UI Kit·보조 모달만 다루므로 타 세션 파일과 겹치지 않는다.
2. **홈 랜딩 보호 (`L-TD-101`)**: `WP-U1`~`WP-U5a`의 웜 세라믹 색상·글꼴 토큰은 `body[data-screen='battle']` 전투 스코프(및 전투 전용 모달)에 한정해 적용하며, `home.module.css`가 쓰는 `:root` `--home-*`·`--font-display` 토큰을 임의로 바꾸지 않는다.
3. **공통 규율**: 단일 폴더 작업, `git commit --only -- <경로>`, 금지어 0건([terms.test.ts](../../../../tests/unit/terms.test.ts)), `gradient 0건` / `backdrop-filter 0건`, E2E 실행 시 `--workers=1` 및 로컬 자원 보호 규율 준수.

---

## §1. `WP-U1` · 폰트 자산 번들링 · 웜 세라믹 토큰 · UI Kit 리빌드

1. **선행 조건 / 범위**: 없음 (기반 WP) / 폰트 자산·글로벌 토큰·공통 UI Kit
2. **수정·신규·삭제 파일**:
   - **신규 폰트 자산 (`src/assets/fonts/` — Vite 해시 번들링 + SW 자동 캐싱)**:
     - `src/assets/fonts/Paperlogy-7Bold.woff2` (`165,732 B`)
     - `src/assets/fonts/Paperlogy-8ExtraBold.woff2` (`160,432 B`)
     - `src/assets/fonts/SchoolSafeNadeuriB.woff2` (`182,244 B`)
     - `src/assets/fonts/Paperlogy-OFL.txt`, `src/assets/fonts/KERIS-OFL.txt`
   - **정리 대상**: 기존 `public/fonts/IBMPlexSansKR-Bold.woff2`, `public/fonts/IBM-Plex-OFL.txt` *(대체 완료 후 제거; `public/fonts/SUIT-Variable.woff2`·`SUIT-OFL.txt`는 유지 또는 `src/assets/fonts/`로 통합 이동)*
   - **수정**: `index.html`(필요 시 메타 `theme-color` 및 폰트 사전 로드 전략 정합), `src/ui/styles/tokens.css`, `src/ui/styles/global.css`, `src/ui/styles/accessibility.css`, `src/ui/kit/index.tsx`, `src/ui/kit/ui.module.css`
   - **신규 단위 시험**: `tests/unit/ui/token-contrast.test.ts` (주간/야간/퀴즈/색약 텍스트 `≥ 4.5:1` 및 비텍스트 대비 검증)
   - **`.r04-surface` 별칭 전환 대상 (이번 WP에서는 별칭 유지, `WP-U5a`에서 완전 제거)**:
     - `src/ui/game/Armory.tsx`, `src/ui/game/ChoiceCard.tsx`, `src/ui/game/RelicCard.tsx`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **폰트 선언 (`global.css`)**:
     - `Paperlogy` (`font-weight: 700 / 800`), `SchoolSafeNadeuriB` (`font-weight: 700`), `SUIT Variable` (`100 900`) `@font-face` 선언 (`url('../../assets/fonts/...')`).
     - `html { font-synthesis: none; }` 선언으로 가짜 볼드 번짐 차단.
   - **토큰 격리 & 충돌 회피 (`tokens.css`)**:
     - `:root`의 기존 홈 토큰(`--home-*`, `--edge`, `--amber-lip`, `--cta-amber*`, `--font-display`, `--teal-border`, `--accent-teal-soft`)은 `WP-U5b` 전까지 보존한다.
     - `body[data-screen='battle']` (야간 기본 Cozy Espresso Cocoa) 및 `:root[data-theme='light'] body[data-screen='battle']` (주간 Warm Ceramic & Cream Linen) 스코프 내부에 새 토큰과 3단 폰트(`--font-accent`, `--font-display`, `--font-num`, `--font-body`)를 정의한다.
     - **접두어 분리**: `--ceramic-edge`, `--ceramic-surface`, `--ceramic-shadow`, `--keycap-edge`, `--keycap-lip`, `--keycap-lip-amber`, `--keycap-lip-teal`, `--keycap-lip-danger`, `--dot-off`, `--field-frame-border`, `--field-frame-shadow`, `--popover-shadow`, `--hud-h: 54px`.
     - **6타워 솔리드 웰 & 4바이옴 배경/도트**: `--tower-well-{rail,mortar,cryo,prism,hangar,bastion}`, `--bg-canvas-{meadow,river,ochre,snow}`, `--biome-dot-{meadow,river,ochre,snow}` (주간·야간 쌍, `radial-gradient` 완전 제거).
     - **곡률 토큰**: `--radius-panel: 16px`, `--radius-card: 12px`, `--radius-control: 10px`, `--radius-sm: 8px`, `--radius-xs: 6px`, `--radius-pill: 999px` (보조 화면 호환용 `--chamfer-sm: 8px`, `--chamfer-md: 12px`, `--chamfer-lg: 14px` 유지).
   - **전투 바깥 배경 그라데이션 제거 (`global.css`)**:
     - `:root[data-theme='light'] body[data-screen='battle']`의 `linear-gradient(...)` 제거 → `background: var(--bg-canvas);` + `body[data-screen='battle'][data-biome="<biome>"]` 단색 매핑.
   - **`.ceramic-surface` 신설 & UI Kit 동시 교체 (`global.css`, `kit/index.tsx`, `kit/ui.module.css`)**:
     - `global.css`: `.r04-surface::before/::after` `clip-path` 이중 의사요소를 삭제하고, `.ceramic-surface, .r04-surface` 공통 규칙으로 네이티브 `border: 1px solid var(--ceramic-edge, var(--border-hairline)); border-radius: var(--radius, var(--radius-card)); background: var(--ceramic-surface, var(--bg-card));`를 정의한다.
     - **특이도 덮어쓰기 동시 수정**: `kit/ui.module.css`의 `.btn`에서 `border: 0; background: transparent;`를 제거하고 `border: 1px solid var(--keycap-edge, var(--border-hairline)); background: var(--face, var(--bg-card)); border-radius: var(--radius-control); box-shadow: 0 2px 0 var(--lip, var(--keycap-lip));`로 동일 커밋에서 교체한다(`.iconBtn`의 `position: relative` 유지 및 `forced-colors: active` 블록 보존).
     - `kit/index.tsx`: `surface = 'ceramic-surface'`, 전투 모달 호환을 위해 `panelColors = 'r04-panel-colors'`는 기존 별칭 매핑을 유지하되 전투 스코프(`.battle-ceramic`) 내부에서는 새 세라믹 변수를 상속한다.
     - `accessibility.css`: Okabe-Ito 색약 토큰이 새 크림 퀴즈/패널 위에서도 `AA ≥ 4.5:1`을 만족하는지 검증.
4. **완료 조건 (DoD)**:
   - `tokens.css`·`global.css`·`kit/ui.module.css`에 `gradient` 및 `clip-path: polygon` 0건.
   - `tests/unit/ui/token-contrast.test.ts` 통과 및 `home.spec.ts`·`guide.spec.ts` 무회귀(홈 화면 시각 변화 0).
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/
   npx vitest run tests/unit/ui/token-contrast.test.ts tests/unit/ui/kit-segments.test.ts tests/unit/terms.test.ts
   npm run test:e2e -- tests/e2e/home.spec.ts tests/e2e/guide.spec.ts --workers=1
   ```
6. **리스크 & 복구**: `WP-U1`에서 `Armory.module.css:32-33`의 `.socket` (`border: 0; background: transparent`)가 남아 있으면 타워 타일 테두리가 사라질 수 있으므로, `Armory.module.css`의 해당 2줄도 `WP-U1` 직후(또는 같은 커밋의 과도기 규칙 `.socket { border-color: var(--ceramic-edge); }`)로 안전하게 보강해 둔다.

---

## §2. `WP-U2` · 순수 `computeBattleFit` 0px 칼정렬 · 겹침 전장 액자

1. **선행 조건 / 범위**: `WP-U1` 완료 / `src/ui/battleFit.ts`(신규), `GameScreen.tsx`, `GameScreen.module.css`
2. **수정·신규 파일**:
   - **신규**: `src/ui/battleFit.ts`, `tests/unit/battle-fit.test.ts`
   - **수정**: `src/ui/game/GameScreen.tsx`, `src/ui/game/GameScreen.module.css`, `tests/e2e/layout.spec.ts`
   - *(주의: `src/ui/useLayout.ts`의 `computeLayout()`은 `layout-v3.test.ts` 보존을 위해 수정하지 않는다.)*
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **순수 함수 `computeBattleFit(input)` (`src/ui/battleFit.ts`)**:
     - DOM `fieldTrack` `ResizeObserver`와 `fieldSpace` 상태를 **완전히 제거**해 양의 되먹임(폭→줄바꿈→높이→폭)을 원천 차단한다.
     - 확정 상수: `HUD_H = 54`, `Q_H = { base: 188, large: 202, xlarge: 216 }`, `Q_H_SHORT = 164`, `BOARD_ASPECT = r6Overview.width / r6Overview.height` (`730 / 454`).
     - 공식:
       - `short = H < DEFAULTS.layout.portraitHintBelowHeightPx && W > H`
       - `pad = short ? 8 : layout.pad`
       - `innerW = Math.min(W, 1560) - 2 * pad`
       - `minRail = short ? 180 : minRailWidth(W)`, `maxRail = short ? 224 : 346`, `gap = short ? 8 : 12`
       - `maxMapW = innerW - minRail - gap`
       - `availH = Math.max(1, H - 2 * pad - HUD_H - qH - 16)`
       - `fitH = Math.max(1, Math.min(availH, Math.floor(maxMapW / BOARD_ASPECT)))`
       - `fitW = Math.min(maxMapW, Math.ceil(fitH * BOARD_ASPECT))`
       - `railW = Math.max(minRail, Math.min(maxRail, innerW - fitW - gap))`
     - `GameScreen.tsx`에서 `window` 크기(`useLayout`이 이미 구독하는 `W×H`)와 `fontScale`로부터 `computeBattleFit`을 호출해 `--map-w: ${fitW}px`, `--map-h: ${fitH}px`, `--rail-w: ${railW}px`, `--hud-h: 54px`, `--q-h: ${qH}px`를 바인딩한다.
   - **전장 바이옴 배경 동기화 (`GameScreen.tsx`)**:
     - `useEffect`에서 `document.body.dataset.screen = 'battle'`과 함께 **`document.body.dataset.biome = r6 ? biomeForGrade(runGrade) : ''`** 를 동기화하고 cleanup 시 함께 제거해 사각 경계 없는 풀스크린 웜 바이옴 배경을 구현한다.
   - **CSS 고정 행·열 정렬 (`GameScreen.module.css`)**:
     - `.modeR[data-fit-battle]`: `grid-template-columns: var(--map-w) var(--rail-w); grid-template-rows: var(--hud-h) var(--map-h) minmax(var(--q-h), auto); align-content: center;`
     - `.modeR[data-fit-battle] .bottom`: `height: var(--q-h); min-height: 0;` (R6 `--quiz-side-w: clamp(150px, 23%, 216px)`)
     - `.modeR[data-short-landscape]`: 기존 `grid-template-columns: minmax(0, 1fr) clamp(...)`를 제거하고 `var(--map-w) var(--rail-w)`를 따르게 통일(`.bottom { grid-column: 1 / -1; }` 유지).
     - `.modeR[data-r6] .rail`: `backdrop-filter` 제거, `background: var(--bg-panel)`, `border: 1px solid var(--ceramic-edge)`, `border-radius: var(--radius-panel)`, `box-shadow: var(--ceramic-shadow)`.
   - **겹침 전장 액자 (`.modeR .field::after`)**:
     - 캔버스 크기(`fitW × fitH`)와 투영 좌표를 1px도 밀지 않기 위해 `.field`에 실제 `border`를 쓰지 않고 `::after`에 `inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 2px var(--field-frame-border), inset 0 0 0 3px rgb(255 255 255 / 26%);`로 액자를 그린다. 포커스 링은 `outline-offset: calc(-3px - 2px - 2px)` 적용.
   - **`tests/e2e/layout.spec.ts` 확장**:
     - 기존 5대 뷰포트 + `1920×1080`, `1366×768`, `1280×800`, `844×390`, `360×800` 추가(핵심 매트릭스).
     - 허용치 `0.5px` 통일: `|fieldLeft - panelLeft| ≤ 0.5`, `|fieldRight - panelRight| ≤ 0.5`, `|fieldTop - railTop| ≤ 0.5`, `|fieldBottom + 8 - panelTop| ≤ 0.5`.
     - `window.addEventListener('error')`로 `ResizeObserver loop` 오류 **0건** 단언 추가.
4. **완료 조건 (DoD)**:
   - `tests/unit/battle-fit.test.ts` 전 뷰포트 계산 검증 통과.
   - `layout.spec.ts`, `keyboard-placement.spec.ts`, `r6-battlefield.spec.ts` 전 항목 통과 및 캔버스 좌표·정렬 오차 `≤ 0.5px`.
5. **범위 검증 명령**:
   ```bash
   npx vitest run tests/unit/battle-fit.test.ts tests/unit/layout-v3.test.ts
   npm run test:e2e -- tests/e2e/layout.spec.ts tests/e2e/keyboard-placement.spec.ts tests/e2e/r6-battlefield.spec.ts --workers=1
   ```
6. **리스크 & 복구**: `1366×650` `large`/`xlarge` 글자 단계에서 지문 2줄이 `Q_H`를 넘기지 않도록 `QuestionPanel` 내부 `.stem`이 2줄 초과 시에만 내부 스크롤되게 제어한다(`WP-U4` 연계).

---

## §3. `WP-U3` · 상단 HUD 통합 명패 · 타워 설치 공방 독

1. **선행 조건 / 범위**: `WP-U1`, `WP-U2` 완료 / `Hud.tsx`, `Hud.module.css`, `Armory.tsx`, `Armory.module.css`, `BattleTowerPortrait.tsx`
2. **수정 파일**: `src/ui/game/Hud.tsx`, `src/ui/game/Hud.module.css`, `src/ui/game/Armory.tsx`, `src/ui/game/Armory.module.css`, `src/ui/game/BattleTowerPortrait.tsx`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **상단 HUD (`Hud.tsx/module.css`)**:
     - `backdrop-filter` 제거, `.tactical` 높이 **`54px` (`--hud-h`)** 고정(`padding: 4px 12px`, `border: 1px solid var(--ceramic-edge)`, `border-radius: var(--radius-panel)`, `background: var(--bg-panel)`).
     - **3-클러스터 정렬**:
       - 좌: `gateMeter` (`10px` 둥근 HP 트랙 + `Paperlogy Bold`) + `gold` (허니 크림 칩 `--accent-amber-dim` + `--amber-border`, `Paperlogy ExtraBold` 고정폭 숫자).
       - 중: `wave` (`Paperlogy Bold`) + **통합 「전장 여정 명패 (`.stagePlaque`)」** + 남은 적.
       - 우: `flames` (기존 12태그 골격 유지, 8px 도트 `--dot-off` ≥ 3.5:1) + `relics` + `score` + 우측 3버튼(`min-height: 44px`).
     - **`.stagePlaque` 구현**:
       - `<span className={css.stagePlaque}>` 내부에 바이옴 컬러 도트(`.biomeDot`) + `<span data-biome-chip>{biomeLabel}</span>` + `1px` 구분선 + `<span className={css.phaseText}>{phaseLabel}</span>` (`'1~5 · 아침 햇살'`의 `' · '`는 반드시 실제 텍스트 노드로 유지).
       - `role` 없는 `span`에 `aria-label` 대신 `.sr-only` 안내 문구 사용.
     - **컨테이너 쿼리 반응형**: `.hudRow { container-type: inline-size; container-name: hud; }` 기준으로 `1160px`·`860px`·`680px` 단계에서 보조 라벨 → 챕터명 → 명패 순으로 접어 **1366×650 HUD 한 줄(`hudH ≤ 56px`, `rowSpreadY ≤ 4px`)** 을 절대 보장.
   - **타워 설치 공방 독 (`Armory.tsx/module.css`, `BattleTowerPortrait.tsx`)**:
     - `.dockHead`: `타워 설치` (`Paperlogy Bold`) + 우측 보유 카운터 배지(`{towers.length} / {maxTowers}`).
     - `.socket`: `ceramic-surface` 적용(`12px` 라운드, `1px solid var(--keycap-edge)`, `0 2px 0 var(--keycap-lip)`), `data-tower={type}` 기반 6타워 파스텔 포트레이트 웰(`46×46px`, `compact` 시 `36×36px`). `BattleTowerPortrait.tsx`에서 `size="fill"`일 때 불필요한 여백/테두리 이중 중첩이 없도록 정리.
     - **인라인 단축키 `<kbd>` & 혼동 방지**: `top: -4px; left: -4px` 가상요소 삭제. 이름 왼쪽에 `<kbd className={css.hotkey}>{index + 1}</kbd>` (`13px`) 배치하되, `activeHotkey` 상태(준비 단계이거나 전장/레일 포커스 시)에서만 강조하고 전투 중에는 톤다운해 퀴즈 1~4 키캡과 시각적으로 분리한다.
     - **잠긴 슬롯 (`.locked`)**: R6에서는 점선 크래프트 카드 + 자물쇠 웰 + 타워명 + **`"{lockedWave}웨이브에 열림"`** (평이한 한국어). `!balance.r6`일 때는 `r5-battle-hud.test.ts` 호환(`icon.lock.webp` + `icon.wave.webp` + `{lockedWave}`) 보존.
     - **1366×650 `compactRail` 2열 압축**: `compactRail && towers.length >= 5`일 때 `.rail[data-r6]`를 2열(`repeat(2, minmax(0, 1fr))`)로 전환하고 소켓 높이 `44px`·`36px` 웰로 맞춰 레일 세로 스크롤 `0px` 달성.
4. **완료 조건 (DoD)**:
   - `1366×650` HUD 높이 `≤ 56px` 단일 줄, `r6-grade-biome.spec.ts` 및 `r5-battle-hud.test.ts` 통과.
   - 3타워·6타워 모두에서 단축키 겹침 0, 레일 세로 넘침 0.
5. **범위 검증 명령**:
   ```bash
   npx vitest run tests/unit/r5-battle-hud.test.ts tests/unit/terms.test.ts
   npm run test:e2e -- tests/e2e/r6-grade-biome.spec.ts tests/e2e/layout.spec.ts --workers=1
   ```
6. **리스크 & 복구**: `1024×690`(최소 레일 `272px` 근접 시)에서 `<kbd>`+타워명+가격칩이 1줄을 넘는지 확인하고, 필요 시 `.identity > span` 역할 설명만 말줄임 처리한다.

---

## §4. `WP-U4` · 웨이브 예고 메달리온 · 어휘 문제 스터디 카드

1. **선행 조건 / 범위**: `WP-U1`, `WP-U2` 완료 / `ContextCard.tsx/module.css`, `QuestionPanel.tsx/module.css`, `GameScreen.tsx`
2. **수정 파일**: `src/ui/game/ContextCard.tsx`, `src/ui/game/ContextCard.module.css`, `src/ui/game/QuestionPanel.tsx`, `src/ui/game/QuestionPanel.module.css`, `src/ui/game/GameScreen.tsx`, `src/ui/game/GameScreen.module.css`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **웨이브 예고 카드 (`ContextCard.tsx/module.css`)**:
     - 헤더: `1웨이브 예고` + 우측 보스 배지(보스 웨이브 시) + `총 {preview.total}마리` 세이지 크림 캡슐.
     - **적 로스터 카드 (`.species`)**: 미니 세라믹 행(`10px` 라운드, `1px` 테두리).
       - **얼굴 중심 크롭 메달리온 (`.speciesArt`)**: `38×38px` (`compactRail` 시 `30×30px`), `border-radius: 10px`, `border: 2px solid var(--border-strong)`, 이미지에 `object-fit: cover; object-position: 50% 24%; transform: scale(1.38);` 적용해 어두운 배경 썸네일이 상반신/얼굴 배지로 선명하게 보이도록 개선.
       - 중앙: 적 이름 + 특성 칩(**최대 3개 표시 + 4개 이상 시 `+{n}` 칩**으로 정보 손실 0), 우측 `×{count}` 수량 알약.
       - 로스터 아래 중복 특성 배지 나열(`div.traits`) 제거(공중 적 경고 `.warn`만 유지).
     - **린넨 인셋 「추천 대응」 트레이**: 보유 타워 우선 정렬 + 미해금 타워 점선 잠금 칩. 보유 타워 버튼은 **`min-height: 44px`** 준수, 내부에 `20×20` `<BattleTowerPortrait>` + 짧은 이름(`GameScreen.tsx`에서 `icons` prop 전달).
     - `compactRail`(1366×650): 로스터 특성 칩·하단 경로 미리보기 문구를 숨겨 세로 예산(`≤ 240px`) 안에 수납.
   - **레일 중간 공백 해소 & 하단 다음 목표 스트립 (`GameScreen.tsx/module.css`)**:
     - `.rail .context`에 **`flex: 1 1 auto;`** 를 부여해 남는 높이를 채우고 중간 공백을 없앤다.
     - `.roadmap`: 상단 HUD 중복 `1~5 · 아침 햇살` 제거, **`다음 목표` + `5웨이브 보스` + 해금 안내 + 5스텝 마일스톤 바**로 깔끔히 바닥 마감.
   - **하단 「어휘 문제」 스터디 카드 (`QuestionPanel.tsx/module.css`)**:
     - `.panel`: `border-radius: var(--radius-panel)`, `border: 1px solid var(--quiz-border)`, `background: var(--quiz-bg)`, `box-shadow: var(--ceramic-shadow)`.
     - `.panel.seam`: `height: 100%` (`.bottom` `--q-h` 164px 채움), `padding: 8px 16px 12px` (`large`/`xlarge` 시 `padding-block: var(--s2)` 예외 보존). `.stem`은 현행 `max(var(--fs-3), var(--q-font))` (`20px`) 유지, 2줄 초과 극단 지문만 `.stem` 내부 스크롤로 격리해 `fitBattle` 높이 불변 보장.
     - 빈칸 `.blank`: `--accent-amber-dim` 배경 + `3px solid var(--accent-amber)` 밑줄.
     - **4지선다 키캡 (`.option`)**: `12px` 라운드, `1px solid var(--quiz-border)`, `background: var(--quiz-card)`, `box-shadow: 0 2px 0 var(--quiz-lip)`, 번호 배지 `26×26px` 스쿼클. **제출 흔들림 `0.0px`** (채점 후 색·립만 전환).
     - **우측 2단 분리 (`.side`)**: `background: var(--quiz-card-sunk)`, `border: 1px solid var(--quiz-border)`, `border-radius: var(--radius-card)`, `padding: 8px 10px` 안에 상단 허니 골드 보상 카드(`정답이면 +N 골드`)와 하단 `모르겠어요` 독립 세라믹 버튼(`min-height: 44px`, `1px` 테두리 + `0 2px 0 var(--quiz-lip)`) 분리.
     - 정답 `'정답!'` (`.good`)에 `--font-accent` 적용 (`14px` `.btn` `다음 문제`는 `--font-display` 유지). 준비 바(`.build`)의 `.lg` `전투 시작` 버튼은 `--font-accent` 적용.
4. **완료 조건 (DoD)**:
   - `layout.spec.ts` 전 뷰포트 제출 흔들림 `≤ 0.5px`, `0px` 넘침, 3·4번 보기 립 여유.
   - `mobile-wrong-answer.spec.ts`, `r6-battle-ui.test.ts`, `r5-battle-cards.test.ts` 통과.
5. **범위 검증 명령**:
   ```bash
   npx vitest run tests/unit/ui/r6-battle-ui.test.ts tests/unit/r5-battle-cards.test.ts tests/unit/terms.test.ts
   npm run test:e2e -- tests/e2e/layout.spec.ts tests/e2e/mobile-wrong-answer.spec.ts --workers=1
   ```
6. **리스크 & 복구**: `1366×650` `large`/`xlarge` 글자 확대 시 `.stem` 2줄이 `Q_H` 안에서 보기 44px를 압박하면 `.options` 최소 44px를 지키기 위해 `.main` 내 `.stem`의 `max-height`를 명시해 보기 크기를 최우선 보호한다.

---

## §5. `WP-U5a` · 전장 팝오버 · 타워 상세 · 보조 화면 & 모달 정리

1. **선행 조건 / 범위**: `WP-U2`, `WP-U3`, `WP-U4` 완료 / 전투 중 팝오버·모달·보조 화면 전수
2. **수정 파일**:
   - 전투 UI: `src/ui/game/FieldOverlay.module.css`, `src/ui/game/WaveBand.module.css`, `src/ui/game/TowerDetail.module.css`, `src/ui/game/BattleDialogs.module.css`, `src/ui/game/ChoiceCard.module.css`, `src/ui/game/ChoiceCard.tsx`, `src/ui/game/RelicCard.tsx`, `src/ui/game/PauseOverlay.module.css`, `src/ui/game/SlotList.module.css`, `src/ui/game/EvolvePillar.module.css`, `src/ui/game/CoinFlight.module.css`, `src/ui/game/CounterIcons.module.css`, `src/ui/game/GameScreen.tsx`
   - 보조 화면: `src/ui/screens/SettingsModal.module.css`, `src/ui/screens/NoteScreen.module.css`, `src/ui/screens/NoteFlashcard.module.css`, `src/ui/screens/GuideScreen.module.css`, `src/ui/screens/home/ClassroomQrModal.module.css`, `src/ui/screens/home/lobby.module.css` *(소문자 파일명 주의)*
   - 최종 정리: `src/ui/styles/global.css`, `src/ui/kit/index.tsx`에서 `.r04-surface` 별칭 완전 삭제(`.ceramic-surface` 단일화)
3. **핵심 인터페이스 & 세부 구현 로직**:
   - `FieldOverlay`, `WaveBand`: `backdrop-filter` 전부 제거 → 솔리드 세라믹 플로팅 독(`14px` 라운드, `1px solid var(--border-strong)`, `--popover-shadow`). `WaveBand`에 `--font-accent` 적용.
   - `TowerDetail`, `ChoiceCard`, `BattleDialogs`, `PauseOverlay`, `SlotList`: `.r04-surface` 제거 후 `.ceramic-surface` + 동심원 곡률 적용, 스탯 칸 `4px` 라운드, 무기 I~IV 4열 탭 정돈.
   - 보조 화면 CSS (`SettingsModal`, `NoteScreen`, `NoteFlashcard`, `GuideScreen`, `ClassroomQrModal`, `lobby.module.css`): `--chamfer-*`를 `--radius-*`로 정돈하고 모서리·립 일관성 확보(단, 홈에서 열리는 모달의 배경색은 `:root` 홈 토큰을 유지해 `WP-U5b` 전까지 톤 충돌 방지).
   - `EvolvePillar`, `CoinFlight`, `CounterIcons`: 새 토큰 색상(`--accent-amber`, `--accent-teal`, `--status-danger`) 호환 확인.
4. **완료 조건 (DoD)**:
   - `src/ui/game/` 내 `.r04-surface` 및 `backdrop-filter` 0건.
   - Playwright `getComputedStyle` 전수 스타일 검사(전투·일시정지·설정·오답노트·설명서)에서 `gradient 0건`, `backdrop-filter 0건`, `axe-core` 0위반 통과.
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/
   npm run test:e2e -- tests/e2e/home.spec.ts tests/e2e/guide.spec.ts tests/e2e/note.spec.ts --workers=1
   ```
6. **리스크 & 복구**: `WP-U5a` 마지막에 `.r04-surface` 별칭을 지우기 전 `grep -rn "r04-surface" src/`로 잔존 참조가 0건인지 먼저 확인한다.

---

## §5B. `WP-U5b` (별도 승인 후) · 홈 v4 · 결과 화면 웜 톤 동기화

1. **선행 조건 / 범위**: 현재 작업 트리의 미커밋 랭킹 변경 커밋·정리 완료 + **홈 랜딩 변경에 대한 사용자 사전 승인(`L-TD-101`)**
2. **수정 파일**: `src/ui/styles/tokens.css`(`:root` `--home-*` 확장), `src/ui/screens/home/home.module.css`, `src/ui/screens/ResultScreen.module.css`
3. **세부 계획**: 홈 v4의 2열 그리드·통합 랭킹·커스텀 드롭다운·0-gradient/0-blur 구조는 100% 보존한 채, `--home-canvas`·`--home-card-bg`·`--home-card-border`를 웜 세라믹 크림 톤에 맞추고 브랜드 타이틀·결과 큰 제목에 `--font-accent` / `--font-num`을 연결한 뒤 홈 전후 캡처 대조를 실시한다.

---

## §6. `WP-U6` · 전 뷰포트 시각 QA · 회귀 검증 · 위키 동기화

1. **선행 조건 / 범위**: `WP-U1`~`WP-U5a` (및 승인 시 `WP-U5b`) 완료, 타 세션 미커밋 정리 완료
2. **실화면 시각 캡처 QA & 접근성·강제색상 검증 매트릭스**:
   - **뷰포트 6종**: `1920×1080`, `1440×900`, `1366×650`, `1024×690`, `844×390`, `390×844`
   - **상태·모드 매트릭스**:
     1. 주간 전투 (퀴즈 준비 · 3/4/5/6학년 바이옴 중 2종 이상)
     2. 주간 전투 (타워 선택 · 추천 대응 · 6타워 풀보유 `compactRail` 2열)
     3. 주간 전투 (오답 해설 — 데스크톱 우측 도크 & 모바일 하단 시트)
     4. 야간 전투 (`Cozy Espresso Cocoa` + `Warm Moonlight Paper`)
     5. 색약 보조 모드 (`html[data-colorblind='true']`) 및 강제 색상 모드 (`forced-colors: active` 테두리 경계 유지 확인)
   - **자동 스타일·접근성 검사**: 전투 화면 주간/야간/색약 3모드 `axe-core` 0위반 + `getComputedStyle` 기반 `gradient 0건` / `backdrop-filter 0건` + `await document.fonts.ready` 후 폰트 적용 실측.
3. **최종 대표 검증 명령 (커밋·푸시 직전 1회 실행, 중복 제거)**:
   ```bash
   npm run verify
   npm run test:e2e -- tests/e2e/layout.spec.ts tests/e2e/r6-grade-biome.spec.ts tests/e2e/home.spec.ts tests/e2e/guide.spec.ts tests/e2e/note.spec.ts tests/e2e/mobile-wrong-answer.spec.ts tests/e2e/keyboard-placement.spec.ts tests/e2e/r6-battlefield.spec.ts --workers=1
   npm run build
   npm run wiki:sync
   npm run wiki:check
   ```
4. **완료 조건 (DoD)**:
   - 위 명령 모두 실패 0건, 캡처 5대 체크포인트(모서리 깨짐 0 · 0px 정렬 · 54px 단일 HUD · 단축키/메달리온/퀴즈 분리감 · `13px/44px` 하한) 육안 통과.
   - `git status`에 임시 스크린샷이나 미추적 산출물 잔존 0건.
5. **리스크 & 복구**: `E2E`는 `--workers=1`로 순차 실행해 로컬 부하를 제어한다. 좌표 정렬 `0.5px` 경계 이슈가 발견되면 `Math.floor`/`Math.ceil` 반올림 단위를 조정하고 테스트 허용치를 임의로 늘리지 않는다.
