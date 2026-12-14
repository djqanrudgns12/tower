# 어휘력 타워 디펜스 — 풀인터랙티브 튜토리얼 세션 초고도화 PRD (`v2`)

> 작성일: 2026-12-14  
> 적용 대상: R6 (`balanceVersion: 2.0.0`, Smoked Walnut & Champagne Brass 전투 셸 + v5 Studio Edition 랜딩)  
> 핵심 목표: 기존 "1웨이브 연습경기 + 하단 1줄 흰색 안내 알약" 구조를 폐기하고, **전용 풀인터랙티브 스포트라이트 튜토리얼 세션 + 자유 연습 샌드박스 + 랜딩 학년·난이도 즉시 선택 인계**로 전면 리뉴얼한다.

---

## 1. 문제 정의 및 벤치마킹

### 1.1 기존 연습 판(`startPractice` + `practiceCoach`)의 한계
1. **연습경기처럼 보임**: 진입 직후 1/20 웨이브 전투 화면이 통째로 열려 초보자가 어디를 먼저 봐야 할지 모른다.
2. **가시성 부족**: 전장 하단 중앙의 작은 흰색 알약 문구 1줄(`"문제를 풀면 골드를 받아요..."`)만 표시되어 시선을 끌지 못한다.
3. **핵심 시스템 미설명**:
   - **점수 체계**(문제 점수 + 처치 점수 → 랭킹 반영)를 알려주지 않는다.
   - **타워 6종과 웨이브 해금 구조**(기본 3종 `레일·곡사·냉각`, W3 `프리즘` · W6 `드론` · W9 `방벽`, Lv20 및 Lv6·12·18 무기 진화)를 알려주지 않는다.
   - **타워 강화·되돌리기·판매**와 **전투 중 연속 정답 보너스(3연속 공속 증가)**, **웨이브 예고**를 직접 짚어주지 않는다.
4. **완료 후 인계 단절**: 연습을 마치면 구식 모달(`NewGameScreen`)이 열리거나 단순 문구만 뜨고, v5 랜딩 페이지에서 학년·난이도를 고르는 흐름과 이어지지 않으며 "이어서 연습"을 누르면 같은 1웨이브만 반복된다.

### 1.2 우수 게임·에듀테크 튜토리얼 사례 반영
- **Kingdom Rush (Vignette Spotlight + Action Blocking)**: 현재 배울 요소 하나만 뚫어 집중시키고(Spotlight Cutout), 나머지는 어둡게 가려 인지 부하를 제거한다.
- **Bloons TD 6 (Progressive Disclosure & One Decision at a Time)**: 한 단계에 한 기능만 소개하고, 실제 UI/전장을 직접 조작하게 하여 "읽기"가 아닌 "손으로 익히기"로 체득시킨다.
- **Plants vs. Zombies (Zero-Stress Guaranteed Win)**: 초보자가 초반에 실패하거나 골드 부족으로 막히지 않도록(Soft-lock 0%) 가드레일을 둔다.
- **Duolingo (Micro-Action + Instant Gratification + Graceful Escape)**: 1분~1분 30초 안에 첫 정답·금화 비행·타워 설치·강화·격파 쾌감을 체험하게 하며, 언제든 건너뛸 수 있는 출구(`건너뛰기`)를 제공한다.

---

## 2. 핵심 요구사항 매핑

| 요구사항 | 설계 해법 |
| --- | --- |
| 1. 연습경기가 아닌 **기능 전달 + 가벼운 체험** | 8단계 구조화 인터랙티브 투어(전장 흐름 → 문제 풀이 → HUD/점수 → 타워 6종/해금 → 타워 설치 → 강화/되돌리기 → 웨이브 예고/전투 시작 → 가벼운 3마리 자동 전투 체험) |
| 2. **진행법·타워 설치·문제 보상·점수·후속 타워 해금** 전체 설명 | 각 영역을 실제 UI 위에서 1:1 스포트라이트 + 대화형 탭(HUD 4종) + 실제 초상화 기반 6종 타워 해금 도감 + 실제 클릭/드래그 설치·Lv2 강화 체험 |
| 3. 완료 시 **이어서 연습 vs 실제 플레이 선택** + **랜딩 학년·난이도 선택** | `TutorialCompleteModal`에서 2가지 명확한 분기 제공:<br>① **실제 플레이 하러 가기**: `HomeScreen`으로 이동, `LaunchDeck`의 학년·난이도·닉네임 영역에 안내 배너 + 강조 링 표시 및 즉시 포커스.<br>② **이어서 자유 연습하기**: 기록 미반영 자유 연습 샌드박스 세션(`startFreePracticeRun`, 선택 학년 실제 문제은행 + 넉넉한 골드 240G + 상단 자유 연습 바)으로 즉시 이어가기. |
| 4. **전용 세션 + 포커스 외 영역 블러 처리 + 누르면 실제 동작** | **4분할 프로스트 블러 스크림(`backdrop-filter: blur(5px)` + 딤 처리)**으로 포커스 대상 바깥 4방향(상·하·좌·우)만 덮고, **포커스된 구멍(Cutout)은 DOM을 비워 두어** 클릭·드래그·호버·Phaser 캔버스 탭·키보드 입력이 100% 네이티브로 통과! |
| 5. **직관적 애니메이션 + 마우스 포인터 표시 + 차근차근 빌드업** | 커스텀 고대비 SVG **움직이는 마우스/클릭 포인터**(클릭 딥 + 이중 물결 리플, 드래그 곡선 궤적, 항목 포인팅) + Phaser 카메라 동기화 **전장 경로 화살표 흐름·핀 배지·설치 칸 비콘 링** + 부드러운 스포트라이트 모핑 전환 |

---

## 3. 8단계 풀인터랙티브 스토리보드 (세부 흐름)

### 공통 규칙
- **세션 격리**: `recordOnFinish: false`, `bypassRankingSubmission: true` — 랭킹·오답 노트·개인 기록에 일절 남지 않는다.
- **즉시 시작**: `practice.json`(검수 완료 4문항) + R6 `garden_u` 초원 고원으로 0ms 즉시 실행. 동시에 사용자가 랜딩에서 고른 학년 은행(`grade3~6.json`)을 백그라운드 프리페치해 "이어서 자유 연습하기" 전환 시 1,100+ 문항을 바로 제공한다.
- **상단 진행 바 (`TutorialProgressBar`)**: 현재 단계(`1 / 8`), 완료 점, `건너뛰기`(홈/완료 선택 이동) 버튼을 상단 중앙에 간결하게 고정.
- **접근성 및 모션 존중**: `reducedMotion` 또는 `motionMode === 'minimal'` 시 반복 이동 애니메이션을 정지하고 선명한 정적 지시 화살표·테두리만 유지. 모든 안내 카드·모달은 WCAG AA 명도 대비 및 키보드 조작(Tab/Enter/Esc/1~4)을 완전 지원한다.
- **정규 전투 화면 스타일 규칙 보호**: 스포트라이트 블러(`backdrop-filter`)는 **튜토리얼 전용 오버레이 컴포넌트(`src/ui/tutorial/**`)가 마운트된 튜토리얼 세션에서만** 활성화되며, 정규 게임·홈·일시정지·설명서·결과 화면의 `0-gradient / 0-backdrop-filter` 불변식을 100% 보존한다.

### 단계별 상세 명세

| 단계 ID | 진행 | 제목 | 스포트라이트 대상 | 포인터 & 시각 연출 | 사용자 상호작용 (진행 조건) |
| --- | --- | --- | --- | --- | --- |
| `welcome-field` | 1/8 | 전장과 게임 흐름 | 전장 전체 (`fieldFrame`) | Phaser 좌표 동기화 SVG: 적 출발 문(`0,1`)→석판 길(움직이는 셰브론 화살표)→우리 성문(`14,7`) + `적 출발` / `우리 성문` / `설치 칸` 핀 배지 + 3단계 루프 칩(`① 문제 풀이 → ② 타워 배치 → ③ 성문 방어`) | **`튜토리얼 시작`** 클릭 또는 `Enter` |
| `quiz-try` | 2/8 | 어휘 문제 풀기 | 하단 어휘 문제판 (`[data-tutorial-target="quiz-panel"]`) | 보기 영역으로 이동해 클릭 딥+리플을 반복하는 마우스 포인터 + `+17 골드` 강조 칩. 정답/오답/모르겠어요 규칙 안내 | **실제 보기 클릭 또는 숫자키 `1~4`** (정답 시 금화 비행 + 축하 배지 후 자동 전환 / 오답·모르겠어요 시 해설 확인 후 `다음 문제` 클릭 시 전환) |
| `hud-metrics` | 3/8 | 성문 · 웨이브 · 골드 · 점수 | 우측 상단 지휘 명판 (`[data-tutorial-target="hud-metrics"]`) | 코치 카드 안 **4개 대화형 탭(`성문`·`웨이브`·`골드`·`점수`)** 제공. 탭을 누르면 포인터와 내부 링이 해당 계기판 칸으로 즉시 이동하며 설명 갱신. 특히 **점수 = 문제 점수 + 처치 점수 → 랭킹 반영**을 명확히 안내 | 탭 자유 탐색 후 **`다음으로`** 클릭 또는 `Enter` |
| `armory-showcase` | 4/8 | 타워 6종과 해금 | 우측 타워 설치 캐비닛 (`[data-tutorial-target="armory"]`, 보유 3종 + 해금 예정 3종) | 실제 `BattleTowerPortrait` WebP 초상화로 **기본 3종(`레일·곡사·냉각`) + 해금 3종(`3W 프리즘·6W 드론·9W 방벽`)** 대화형 카드를 코치 카드 안에 배치. 타워 칩을 클릭하면 해당 타워의 역할·비용·해금 시점·특징(공중/광역/감속/연쇄/지원)과 **Lv20·무기 4단계 진화**를 즉시 확인 | 6종 타워 자유 확인 후 **`타워 세워 보기`** 클릭 또는 `Enter` |
| `build-select` | 5/8 | 타워 고르기 | 레일 포탑 카드 (`[data-tutorial-target="armory-rail"]`) *(드래그 시작 시 즉시 전장 칸으로 스포트라이트 전환)* | `레일 포탑`을 클릭하는 포인터 + "전장으로 끌어 놓아도 돼요" 힌트. *(만약 사용자가 바로 드래그해서 빈 칸에 놓으면 5B를 자동 통과해 6단계로 직행!)* | **`레일 포탑` 클릭(또는 `1`키) 또는 전장에 바로 드래그 설치** |
| `build-place` | 5/8 | 빈 돌 받침에 놓기 | 전장 중앙 명당 설치 칸 `garden_u-s09` (`x=8, y=2`, 넉넉한 패딩) *(단, 키보드 배치나 다른 빈 칸 클릭으로 설치해도 자동 인정)* | 해당 육각 돌 받침 위 황금 비콘 펄스 링 + 클릭 모션 포인터 + 무기고에서 받침으로 이어지는 부드러운 점선 가이드 아크 | **빈 돌 받침 클릭(또는 드롭·키보드 `Enter`)으로 실제 타워 1개 설치** |
| `upgrade-select` | 6/8 | 세운 타워 살펴보기 | 방금 세운 타워 위치 (실제 `view.towers[0].slotId` 동적 추적) | 방금 세운 타워 위 클릭 모션 포인터 | **방금 세운 타워 클릭**(또는 키보드 `Enter`) → `TowerDetail` + `TowerTools` 열림 시 자동 전환 |
| `upgrade-action` | 6/8 | 타워 강화 · 되돌리기 | 타워 도구 묶음 (`[data-tutorial-target="tower-tools"]` / `[data-tower-tools]`) | `강화` 버튼을 가리키는 클릭 포인터 + **3초 이내 되돌리기(100% 환불)·판매** 안내 칩 | **실제 `강화` 클릭 → Lv2 달성** (모습 변화 + 축하 뱃지 후 자동 전환). *안전장치: 되돌리기/판매로 타워가 0개가 되면 `build-select`로 친절히 복귀, 골드 부족 시 `다음으로` 버튼 제공.* |
| `battle-start` | 7/8 | 웨이브 예고와 전투 시작 | 웨이브 예고 + `전투 시작` 버튼 (`[data-tutorial-target="battle-start"]`) | 전장에 **적 이동 경로 미리보기(`pathPreview=true`)** 활성화 + `전투 시작` 버튼 위 클릭 포인터 + "1웨이브 적 3마리가 길을 따라와요" 요약 | **실제 `전투 시작` 클릭** |
| `battle-live` | 8/8 | 실전 전투 & 연속 정답 보너스 | **블러 해제 (전장 전체 선명 노출!)** — 상단 비차단 플로팅 코치 바 + 하단 `연속 정답 0/3` 불꽃 강조 포인터 | Lv2 레일 포탑이 적 3마리를 자동 조준·격파하는 장면을 가리지 않고 감상. 동시에 전투 중 문제 풀이로 골드·점수 추가 획득 및 **3연속 정답 보너스(공속 +25%, 처치 골드 2배)** 안내 | 적 3마리 방어 완료(`completedWave >= 1`) 시 자동 완료 모달 전환 (또는 플로팅 바의 **`마치기`** 버튼으로 즉시 완료 모달 이동 가능) |

### 완료 분기 모달 (`TutorialCompleteModal`)
- **제목**: `"튜토리얼 완료"` / `"어휘력 타워 디펜스의 모든 기본 기능을 익혔어요."`
- **마스터 배지 5종**: `어휘 문제 · 골드` · `점수 · 랭킹` · `타워 6종 · 해금` · `설치 · Lv2 강화` · `자동 전투 · 연속 보너스`
- **체험 요약 칩**: 이번 튜토리얼에서 맞힌 문제 수 · 세운 타워 수 · 체험 점수 (`기록·랭킹에는 반영되지 않아요`)
- **2대 핵심 선택 버튼**:
  1. **`실제 플레이 하러 가기`** (Primary):
     - `practiceSeen = true` 저장 후 `HomeScreen`으로 복귀(`fromTutorial: true`).
     - `LaunchDeck`에 축하 인계 배너(`"튜토리얼 완료! 학년과 난이도를 고른 뒤 ‘새 게임’을 눌러 시작해 보세요."`) + **학년·난이도 선택 영역 강조 하이라이트** 표시.
     - 닉네임이 비어 있으면 닉네임 입력칸에 포커스, 이미 있으면 학년 선택기에 포커스!
  2. **`이어서 자유 연습하기`** (Secondary):
     - `practiceSeen = true` 저장 후 즉시 **자유 연습 세션(`startFreePracticeRun`)**으로 전환!
     - 선택 학년의 실제 공개 문제은행(1,140~2,011문항, 미로딩 시 연습 은행 폴백) + Easy 난이도 + 시작 골드 `240G` + `recordOnFinish: false`.
     - 블러·스포트라이트 없이 자유롭게 문제를 풀고 3종 타워 설치·강화·웨이브를 무한 연습.
     - 상단에 슬림 **`FreePracticeBar`** 표시: `자유 연습 중 · 기록 미반영` | `튜토리얼 다시 하기` | `실제 플레이 하러 가기`.
- **보조 액션**: `튜토리얼 처음부터 다시 하기` / `홈으로`

---

## 4. 기술 아키텍처 및 계층 설계

### 4.1 7계층 경계 준수 (`eslint.config.js`)
- `src/contracts/tutorial.ts` (Contracts): 튜토리얼 모드·단계 ID·완료 액션·런치 옵션 순수 타입 및 팩토리.
- `src/application/session.ts` (Application):
  - `startTutorialSession(playerId, options?)`: `practiceContext()` 기반 전용 튜토리얼 `RunController` 생성 (`recordOnFinish: false`). 기존 `startPractice`는 호환 유지.
  - `startFreePracticeRun(input: { playerId, grade, balanceVersion })`: 선택 학년 공개 문제은행 기반 자유 연습 `RunController` 생성 (`startGold: 240`, `difficulty: 'Easy'`, `recordOnFinish: false`). 미로딩 시 안전하게 `loadGradeContent(grade)` 후 생성, 실패 시 `practiceContext()` 폴백.
- `src/ui/tutorial/` (UI 계층 신규 모듈):
  - `tutorialModel.ts`: 순수 상태 머신(단계 정의, 자동 진행/복귀 리듀서, 6종 타워 도감 뷰모델, HUD 4종 설명 데이터, 문구 SSOT). 단위 테스트 100% 커버.
  - `useSpotlightRect.ts`: DOM 셀렉터 + Phaser `cameraRef`/`fieldRef` 좌표 변환 통합 측정 훅(`ResizeObserver`, `MutationObserver`, `requestAnimationFrame` 동기화).
  - `TutorialSpotlight.tsx` + `TutorialSpotlight.module.css`: 4분할 프로스트 블러 스크림 + 스포트라이트 링 + 컷아웃 클릭 관통 + 바깥 클릭 시 부드러운 넛지 애니메이션.
  - `TutorialPointer.tsx`: 고대비 SVG 마우스/손 포인터 (`click` / `drag` / `inspect` 키네틱 애니메이션).
  - `TutorialFieldGuides.tsx`: 전장 위 카메라 동기화 SVG 경로 화살표 흐름 + 출발문/성문/설치칸 핀 + 설치 대상 비콘 링.
  - `TutorialCoachCard.tsx`: 충돌 회피 스마트 포지셔닝 코치 카드 + 대화형 HUD 탭 + 대화형 6종 타워 쇼케이스 + `battle-live` 비차단 플로팅 배너.
  - `TutorialCompleteModal.tsx`: 완료 축하 + 2-Way 선택(`실제 플레이 하러 가기` / `이어서 자유 연습하기`) + 체험 통계.
  - `FreePracticeBar.tsx`: 자유 연습 중 상단 컨트롤 바.
  - `TutorialSessionLayer.tsx`: 위 모든 하위 요소를 통합 관리하고 `GameScreen`과 최소 인터페이스로 연결하는 최상위 오케스트레이터.

### 4.2 `GameScreen` · `App` · `HomeScreen` 최소 침습 연동
- `GameScreen.tsx`:
  - `Hud`, `Armory`, `QuestionPanel`, `v9Bottom(BUILD)`, `FieldOverlay`/`TowerTools`에 시맨틱 `data-tutorial-target` 속성만 추가(정규 게임 렌더·스타일 영향 0%).
  - `practice` prop을 확장해 `mode: 'guided' | 'free-practice'`와 `onStartFreePractice`, `onRestartGuided`, `onGoRealPlay`, `onLeaveHome` 콜백을 연결.
  - 튜토리얼 `battle-start` 단계에서 `pathPreview`를 자동으로 켜 적 이동 경로를 보여주고, `welcome-field`·`build-select`·`build-place` 등에서 필요한 카메라/선택 정보를 `TutorialSessionLayer`에 전달.
- `App.tsx`:
  - `screen` 상태에 `fromTutorial?: boolean` (home) 및 `tutorialMode?: 'guided' | 'free-practice'` (game) 추가.
  - 튜토리얼 진입 시 사용자의 `settings.lastGrade` 문제은행을 백그라운드 `prefetchGradeContent` 호출.
  - `finishTutorial('play')` → `practiceSeen: true` 저장 후 `HomeScreen`으로 이동(`fromTutorial: true`, `initialModal: null` — 랜딩 페이지에서 직접 학년·난이도 선택!).
- `HomeScreen.tsx` & `LaunchDeck.tsx`:
  - `fromTutorial` 수신 시 `LaunchDeck` 상단 제어줄(닉네임 · 학년 · 난이도)에 깔끔한 세라믹 인계 강조 상태(`data-tutorial-handoff="true"`) + 안내 메시지 표시.
  - 닉네임이 비었으면 닉네임 입력칸 포커스, 이미 유효하면 `#landingGradeSelect`(학년 선택기) 포커스! 학년이나 난이도를 조작하거나 새 게임을 누르면 강조 상태 자연 해제.

---

## 5. 반응형 5대 뷰포트 및 예외 처리 매트릭스

| 뷰포트 | 레이아웃 모드 | 스포트라이트 & 코치 카드 배치 전략 |
| --- | --- | --- |
| `1920×1080` / `1440×900` | `1A` / `2` (데스크톱 필러) | 우측 필러 타겟(`hud-metrics`, `armory`, `tower-tools`)은 카드 좌측 배치, 하단 문제판은 카드 상단(전장 하부) 배치, 전장 칸은 반대편 사분면 배치 |
| `1366×650` | `3` (크롬북 스플릿) | 세로 높이가 낮으므로 코치 카드 컴팩트 모드(`max-width: 340px`, 6종 타워 3×2 그리드)로 전장·퀴즈 가림 최소화 |
| `768×1024` | `T-P` (태블릿 세로) | 상단 바 HUD → 카드 하단, 하단 문제판 → 카드 상단 배치 |
| `390×844` / `360×800` | `M-P` / `M-P-compact` (모바일 세로) | 코치 카드는 좌우 `12px` 여백의 풀폭 도크형으로 스포트라이트 위/아래 중 넓은 쪽 자동 선택, 스크롤 0px, 터치 영역 ≥ 44px 보장 |

### 소프트락 및 엣지 케이스 방지
1. **드래그 즉시 설치**: `build-select`에서 사용자가 레일 포탑을 클릭 대신 바로 전장에 드래그해 놓으면 `view.towers.length >= 1` 감지 → `build-place`를 건너뛰고 `upgrade-select`로 즉시 전이.
2. **빈 받침 직접 탭 설치**: 사용자가 무기고 대신 빈 받침을 직접 눌러 팝업 메뉴로 타워를 설치해도 `view.towers.length >= 1`로 즉시 인정.
3. **되돌리기/판매로 타워 삭제**: `upgrade-select`/`upgrade-action` 중 타워가 0개가 되면 `build-select`로 안전하게 복귀하고 격려 안내 표시.
4. **골드 부족으로 강화 불가**: `upgrade-action`에서 `gold < upgradeCost`이면 자동으로 `다음으로` 진행 버튼 노출.
5. **모바일/데스크톱 타워 도구 위치 차이**: 데스크톱 R6에서는 `FieldOverlay` 또는 우측 레일 `[data-tower-tools]`에 도구가 렌더되므로, `[data-tower-tools]`를 공통 타겟으로 추적하고, 만약 스크롤 영역 안이면 `scrollIntoView({ block: 'nearest' })`로 스포트라이트 전에 자동 노출.
6. **전투 중 문항 소진 (`CONTENT_COMPLETE`)**: 튜토리얼 중 전투 3문항을 모두 풀어 문항 풀이 끝나도 패배/결과 화면으로 가지 않고 튜토리얼 완료 모달로 자연 연결.
7. **일시정지(Esc) 연동**: 일시정지 모달이 열리면 튜토리얼 오버레이는 일시 숨김(`paused` 시 숨김), 재개하면 현재 단계 그대로 복원.

---

## 6. 검증 계획

1. **단위 시험 (`vitest`)**:
   - `tests/unit/ui/tutorial-model.test.ts`: 8단계 전이, 드래그 직행 스킵, 되돌리기 복귀, 골드 부족 폴백, 6종 타워 SSOT 정합성, HUD 4탭 데이터, 완료 분기 검증.
   - `tests/unit/practice.test.ts`: 기존 `practiceContext` / `practiceCoach` / 정규 밸런스 불변식 100% 통과 유지.
   - `tests/unit/ui/style-integrity.test.ts`: 기존 가드 파일들의 `0-gradient / 0-backdrop-filter` 및 CSS 변수·클래스 참조 무결성 통과.
2. **E2E 실브라우저 시험 (`playwright`)**:
   - `tests/e2e/tutorial-session.spec.ts`:
     - 데스크톱(`1440×900`) 8단계 풀 완주(스포트라이트 블러 확인 → 실제 문제 정답 → HUD 4탭 → 타워 6종 도감 → 레일 포탑 선택 → 빈 돌 받침 설치 → 타워 클릭 → Lv2 강화 → 전투 시작 → 자동 방어 → 완료 모달)
     - 완료 분기 ①: **`실제 플레이 하러 가기`** → 랜딩 페이지 복귀 + 학년·난이도 하이라이트 + 학년/난이도 선택 후 본 게임 진입 검증
     - 완료 분기 ②: **`이어서 자유 연습하기`** → 자유 연습 바 표시 + 다수 문항 풀이 + 기록 0건(IndexedDB 미저장) 검증
     - 크롬북(`1366×650`) · 모바일(`390×844`) 반응형 레이아웃, 가로 넘침 0px, 스포트라이트 컷아웃 비겹침, axe-core WCAG AA 위반 0건, 콘솔/페이지 에러 0건.
     - 단계별 스크린샷 캡처 및 육안 검수.
   - 기존 `tests/e2e/play.spec.ts`, `tests/e2e/keyboard-placement.spec.ts`, `tests/e2e/mobile-wrong-answer.spec.ts`, `tests/e2e/home.spec.ts`, `tests/e2e/layout.spec.ts` 회귀 통과 확인.
3. **통합 관문 및 배포**:
   - `npm run wiki:sync && npm run wiki:check`
   - `npm run verify` (`resource-guard --profile test`)
   - `npm run test:server` (`resource-guard --profile test`)
   - `npm run build` (`resource-guard --profile build`)
   - 커밋 · 푸시 → `main` 반영 및 GitHub Pages 자동 배포 완료 확인 → `https://voca.ssamuniverse.com` 실서비스 점검.
