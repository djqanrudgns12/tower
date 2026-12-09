# R6 V5 베타 QA 기반 UX · 전투 가독성 · 문항 품질 고도화 PRD (`PRD-r6-v5-beta-ux-readability`)

- **문서 ID**: `PRD-R6-V5-BETA-UX-READABILITY`
- **작성일**: 2026-12-10
- **기준 커밋**: `42320cd3` (`main`)
- **계보**: [PRD-r6.md](PRD-r6.md) · [PRD-r6-v2-grade-biome-ssot.md](PRD-r6-v2-grade-biome-ssot.md) · [PRD-r6-v3-ui-craft.md](PRD-r6-v3-ui-craft.md) · [PRD-r6-v4-audio-craft.md](PRD-r6-v4-audio-craft.md)를 계승해, V3 UI · V4 오디오 통합 이후 순차 반영하는 **정밀 베타 QA 후속 UX·전투 가독성·문항 품질 단일 기준서(SSOT)**
- **세부 실행 계획**: [세부 실행 계획서 (`WP-B1` ~ `WP-B7`)](v5/DETAILED_EXECUTION_PLAN.md)
- **선행 완료 커밋**: `42320cd3` (`[P0]` 배포 전후 열린 판 보호 · `[P2]` 연습 모드 시즌 2 전환 · `[P2]` 접근성·교실 안내 문구 정합)

---

## §0. 배경 · 현행 진단 · 베타 QA 4분류 범위 구분

시즌 2 정밀 베타 QA와 [인수인계 기준서](../../CR1000_HANDOFF.md) 실측 결과를 통합 점검한 결과, 전체 이슈를 **① 선행 완료 확정 결함**, **② V3 UI 통합 후 반영할 보류 확정 결함 4건**, **③ 핵심 UX·가독성·문항 품질 개선 제안(V5 본편)**, **④ 후속 실기·고웨이브 미검증 범위**의 4개 범주로 명확히 분리한다. 한 번에 게임 밸런스 전체를 흔들지 않으면서, 학생의 실제 모바일·키보드·교실 학습 경험을 저해하는 병목을 우선순위에 따라 해소한다.

| 구분 | 항목 | 현행 코드 · QA 근거 | 목표 WP |
| --- | --- | --- | --- |
| **1. 선행 완료 (`42320cd3`)** | `[P0]` 배포 전후 열린 판 보호 | [App.tsx](../../../src/ui/App.tsx)(`ResultScreen`·`NoteScreen` 정적 번들 + `ScreenErrorBoundary`), [ScreenErrorBoundary.tsx](../../../src/ui/ScreenErrorBoundary.tsx), [main.tsx](../../../src/main.tsx)(`__VOCA_PROTECT_SESSION__` + `vite:preloadError`), [NoteScreen.tsx](../../../src/ui/screens/NoteScreen.tsx)(`loadError` 복구), [deploy-cache.spec.ts](../../../tests/e2e/deploy-cache.spec.ts) 완료 | *(완료)* |
| **1. 선행 완료 (`42320cd3`)** | `[P2]` 연습 모드 R6 전장 통일 | `practiceContext()` 버전 `2.0.0` 통일 및 첫 연습 1W R6 6종 타워 대응([index.ts](../../../src/content/index.ts), [session.ts](../../../src/application/session.ts), [RunController.ts](../../../src/application/RunController.ts), [practiceCoach.ts](../../../src/ui/game/practiceCoach.ts), [practice.test.ts](../../../tests/unit/practice.test.ts)) 완료 | *(완료)* |
| **1. 선행 완료 (`42320cd3`)** | `[P2]` 접근성 · 교실 안내 문구 정합 | `'정지'`·`'간단'`·색약 보조·고대비 적용 범위 문구 정합([homeCopy.ts](../../../src/ui/screens/home/homeCopy.ts), [SettingsModal.tsx](../../../src/ui/screens/SettingsModal.tsx), [guideModel.ts](../../../src/ui/screens/guide/guideModel.ts), [settings-guide.test.ts](../../../tests/unit/ui/settings-guide.test.ts)) 완료 | *(완료)* |
| **2. 보류 확정 결함** | `[P1]` 모바일 연습 코치 터치 가림 & 오답 진행 | `.questionWrap > .coach`의 `position: absolute`가 360×800 타워 줄 4버튼 중앙 터치를 가로챔(`elementFromPoint`); 오답 후 `'다음 문제'`가 뷰포트 아래(`y811~855`)로 밀림([GameScreen.module.css](../../../src/ui/game/GameScreen.module.css), [QuestionPanel.tsx](../../../src/ui/game/QuestionPanel.tsx)) | `WP-B1` |
| **2. 보류 확정 결함** | `[P1]` 숫자키(`1~4`) 첫 입력 복구 · 초점 구분 | `QuestionPanel`의 `keyReady` 초기화로 마우스 진입 후 첫 숫자키 제출 실패; 전장 `1~6`과 문항 `1~4` 초점 영역 불명확; 무마우스 설치→강화→되돌리기 완주 보강([QuestionPanel.tsx](../../../src/ui/game/QuestionPanel.tsx), [Armory.tsx](../../../src/ui/game/Armory.tsx), [GameScreen.tsx](../../../src/ui/game/GameScreen.tsx)) | `WP-B2` |
| **2. 보류 확정 결함** | `[P2]` 전투 시작 `'되돌리기'` 적 가림 & `WAVE_WRAPUP` HUD | `onStart`가 `lastBuilt`를 닫지 않고 `Anchored`가 `place="above"`로 고정되어 길 위 첫 적(`0.65~1.49초`)을 가림; `WAVE_WRAPUP`에서 HUD가 다음 행동을 알리지 않음([FieldOverlay.tsx](../../../src/ui/game/FieldOverlay.tsx), [Hud.tsx](../../../src/ui/game/Hud.tsx)) | `WP-B3` |
| **3. V5 고도화 본편** | 학습 확인 · 오답 대기 규칙 UX 고도화 | 전투 중 오답 대기 사전 고지 + 비랭킹 학습 정지 옵션 검토, 비방해 선택형 `'방금 맞힌 뜻 보기'`, `ResultScreen` `'맞힌 낱말'` 복습 확장([run.ts](../../../src/domain/run.ts), [QuestionPanel.tsx](../../../src/ui/game/QuestionPanel.tsx), [ResultScreen.tsx](../../../src/ui/screens/ResultScreen.tsx)) | `WP-B4` |
| **3. V5 고도화 본편** | 소형 화면·혼전 가독성 & 색약 캔버스 연동 | 체력바 CSS 최소 높이·혼전 우선순위, 상태효과 모양+색+슬롯, Kill vs Leak 이중 분리, `colorblindPalette` 캔버스 브리지([EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts), [EffectLayer.ts](../../../src/game/layers/EffectLayer.ts), [GroundLayer.ts](../../../src/game/layers/GroundLayer.ts), [bridge.ts](../../../src/game/bridge.ts), [manifest.ts](../../../src/game/r6/manifest.ts)) | `WP-B5` |
| **3. V5 고도화 본편** | 문제은행 품질 · 난이도 검수 · CR-1000 관문 복구 | `agy.mjs` 모델 ID 정합화, 우선 교정 8문항 정식 승인 반영, 인접 학년 1,036 공유 문항 나선형 보존, 보기 범주·소재 린트 확장([agy.mjs](../../../tools/orchestrate/agy.mjs), [lint.ts](../../../src/content/lint.ts)) | `WP-B6` |
| **4. 미검증 후속 QA** | 고웨이브 전투 촬영 & 실기기·교실 현장 검증 | 5W 보스 · 20W 완주 · 타워 진화 전후 · 성문 피해 · 다수 적 겹침 촬영 및 iOS/Android 실터치·음향·스크린리더·프로젝터·공개 랭킹 중단 재확인 | `WP-B7` |

---

## §1. 불변 제약 및 계약 보존 (6대 원칙)

1. **게임 밸런스 수치 불변**: [balance.v2.json](../../contracts/balance.v2.json), [balance.candidate.v0.4.json](../../contracts/balance.candidate.v0.4.json), [product.defaults.v0.5.json](../../contracts/product.defaults.v0.5.json)의 적 체력/수, 타워 가격/공격력, 골드 보상, 연속 정답 보너스, 오답 잠금 시간(`wrongFeedbackMinMs`: `4000ms`), 정답 자동 전환 시간(`correctFeedbackMs`: `1000ms`)을 일체 변경하지 않는다.
2. **공개 랭킹 공정성 절대 보호**: [lobby.ts](../../../src/contracts/lobby.ts)의 `isRankableRun` 계약을 유지한다. 전투 중 오답 해설 읽기 정지처럼 전투 템포를 멈추는 보조 기능을 도입하더라도, 반드시 비랭킹 모드(`practice` 또는 비랭킹 학습 토글)로만 격리해 공개 랭킹 점수 형평성을 지킨다.
3. **전투 템포 비방해(Non-Disruptive Learning)**: 정규 전투 중 정답을 맞혔을 때 강제 해설 팝업이나 대기 잠금을 걸지 않는다. 정답 해설 열람은 철저히 **학생이 원할 때만 여는 선택형(Opt-in)** 으로 제공한다.
4. **저장 계약 · 모듈 경계 · 용어 규율 준수**:
   - 기존 `RunState.quiz.history`([types.ts](../../../src/domain/types.ts))에 정답/오답/넘김 문항 기록이 전량 남으므로 IndexedDB·서버 저장 스키마(`RUN_STATE_VERSION = 8`)를 변경하지 않는다.
   - `src/ui/**`의 `src/persistence/**` 직접 참조 금지([eslint.config.js](../../../eslint.config.js)), `Math.random()` 사용 금지, [terms.test.ts](../../../tests/unit/terms.test.ts) 금지어 및 학생 노출 UI 문구 내 느낌표(`!`) `0건`을 유지한다.
5. **V3 UI · V4 오디오 디자인 시스템 정합**: V3 웜 세라믹 표면 규율(0-그라데이션, 0-블러) 및 V4 Reading-First 오디오 덕킹과 충돌하지 않도록 구현한다. 신규 외부 원화·아이콘 바이너리 추가는 `0KB`로 제한하고 기존 `LineIcon` · CSS 토큰 · Phaser 절차적 도형만 쓴다.
6. **병렬 작업 무충돌 & 단일 폴더 순차 통합**: `WP-B1`~`WP-B3`은 V3 UI 미커밋 변경 커밋 이후 착수하고, `WP-B4`(학습 UX)·`WP-B5`(전장 가독성)·`WP-B6`(CR-1000 문항)는 파일 소유권을 분리해 충돌 없이 진행한다. 모든 문항 수정은 반드시 [commit-lock.mjs](../../../tools/orchestrate/commit-lock.mjs) 경유 정식 파이프라인을 따른다.

---

## §2. 축 1 · 학습 확인 · 오답 대기 UX 고도화 (`WP-B4`)

### §2.1 전투 중 오답 해설 대기 규칙 사전 고지 및 비랭킹 학습 일시정지 검토 규격

- **현행 동작 실측**: [run.ts](../../../src/domain/run.ts) `answer()`는 오답(`wrong`) 또는 `'모르겠어요'`(`skipped`) 시 `s.quiz.feedback.nextEnabledTick = s.tick + msToTicks(wrongFeedbackMinMs)`를 설정해 `4초` 동안 `'다음 문제'`를 잠그지만, `s.pause`는 비어 있어 전투(`BATTLE`) 중 적이 계속 이동한다. 반면 `s.pause`가 차면 `run.ts`가 `PAUSED`로 `next` 명령을 거절하고 [GameScreen.tsx](../../../src/ui/game/GameScreen.tsx)가 `QuestionPanel`을 숨기고 `PauseOverlay`를 띄운다.
- **1차 필수 기준 (전 모드, 밸런스 무변경)**:
  - **사전 규칙 고지**: [guideModel.ts](../../../src/ui/screens/guide/guideModel.ts) 제2장, [SettingsModal.tsx](../../../src/ui/screens/SettingsModal.tsx) 플레이 안내, 그리고 `QuestionPanel` 전투 중 오답 해설 상자 하단 보조 줄에 `"전투 중 해설을 읽는 동안에도 적은 계속 다가와요"`를 표시해 학생이 오답 중 움직임을 버그나 정지 실패로 오해하지 않게 한다.
- **2차 선택 설계 (비랭킹 학습 일시정지 옵션 검토 기준)**:
  - `s.pause` 배열을 재사용하면 `PauseOverlay`가 해설 화면을 덮고 `'다음 문제'` 제출을 막는 모순이 생기므로, 학습 정지 모드를 도입할 경우 도메인 `RunState`에 `s.pause`와 분리된 **전투 틱 정지 플래그(예: `combatPausedForStudy` 파생 판정)** 를 둔다.
  - 동작 계약: `practice === true` 또는 사용자가 비랭킹 `'해설 읽는 동안 전투 멈춤'` 학습 옵션을 켰을 때, `s.phase === 'BATTLE' && s.quiz.feedback !== null && s.quiz.feedback.result !== 'correct'`인 동안만 적 이동·웨이브 스폰·타워 발사를 일시 정지하고(피드백 `wrongFeedbackMinMs` 해제는 별도 틱/경과 카운터로 정상 진행), [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts)의 `moving` 판정에도 반영해 보행 모션이 제자리에서 헛돌지 않게 한다.
  - **공개 랭킹 격리**: 학습 멈춤이 켜진 판은 `config`에 비랭킹 표식을 남기고 `isRankableRun()`이 `false`를 반환하게 하며, [ResultScreen.tsx](../../../src/ui/screens/ResultScreen.tsx)에 `"학습 멈춤으로 진행해 공개 랭킹에는 오르지 않아요"`를 표기한다.

### §2.2 전투 비방해 선택형 `'방금 맞힌 뜻 보기'` (`왜 정답인가요?`)

- **설계 원칙**: 정답 제출 후 `correctFeedbackMs` (`1000ms`) 자동 전환과 골드 획득 흐름을 1ms도 지연시키지 않는다.
- **데이터 원천**: 추가 상태 저장 없이 `RunState.quiz.history`에서 가장 최근에 `answer?.correct === true`인 항목의 `questionId`를 찾아 `questions.get(questionId)`에서 `{ lemma, answerText, explanation }`을 읽어 파생한다.
- **UI/인터랙션 규격**:
  - **위치**: 새 문항이 열려 있는 동안 `QuestionPanel` 머리 영역(또는 `BUILD` 단계 준비 카드 보조 줄)에 `방금 맞힌 뜻 보기` 작은 ghost/chip 토글 버튼(`aria-expanded`)을 둔다. 직전 정답이 없으면 숨긴다.
  - **표시 내용**: 누르면 현재 문항을 가리지 않는 접이식 2줄 영역이 열려 **`표제어 · 정답 뜻`** 과 **`해설 1~2줄`** 을 보인다. 전투는 계속 흐르며, 새 답안을 고르거나 `'닫기'` · `Esc`를 누르면 자동으로 닫힌다.
  - **용어 · 키보드 규율**: 버튼명과 안내에 금지어·느낌표를 쓰지 않고, 숫자 단축키(`1~4`) 제출 흐름을 방해하지 않는다.

### §2.3 결과 화면(`ResultScreen`) `맞힌 낱말` 선택 복습 확장

- **현행 한계**: [ResultScreen.tsx](../../../src/ui/screens/ResultScreen.tsx)는 `state.quiz.history` 중 `missed = answers.filter(a => a.answer && !a.answer.correct)`만 우측 `'틀린 낱말'` 창에 표시한다. 따라서 만점(`0` 오답)이거나 찍어서 맞힌 낱말이 궁금한 학생은 판이 끝난 뒤 뜻과 해설을 확인할 수 없다.
- **확장 규격**:
  - `state.quiz.history`에서 중복 `questionId`를 제거해 `missedItems`(틀림·모름)와 `correctItems`(정답) 두 목록을 모두 구성한다(저장 계약 변경 0).
  - **우측 창 탭 전환**: `'틀린 낱말'` 창(`ResultScreen`) 머리글 옆에 세그먼트 버튼(`틀린 낱말 N` · `맞힌 낱말 M`)을 둔다. 기본 선택은 `missedItems.length > 0 ? 'missed' : 'correct'`로 두고, 기존 `정답 가리기` · `모두 펼치기` 도구와 `WordCard` 컴포넌트를 그대로 재사용한다.
  - **`hasReview` 조건**: `missedItems.length + correctItems.length > 0`이면 우측 창을 표시한다(한 문제 이상 푼 판에서 항상 만났던 낱말을 다시 읽어 볼 수 있음).
  - **불변 제약 준수**: 정답률(`%`)·숙련도 점수는 일절 표시하지 않는다(`PRD v0.5 §20.5`).

---

## §3. 축 2 · 소형 화면 · 혼전 전투 가독성 & 색약 다중 신호 체계 (`WP-B5`)

### §3.1 현행 코드 실측 갭 진단

| 영역 | 현행 코드 근거 | 베타 QA 관찰 문제 |
| --- | --- | --- |
| **체력바 크기·대비** | [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts) `w = boss ? 44 : 28`, 높이 `4px`, `fillStyle(R6_COLORS.amber)` 단일 채움, `e.hp < e.maxHp`만 표시 | 360px 모바일 축소 배율에서 `4px` 월드 높이가 CSS ~1.5px로 얇아지고 배경·처치 표찰과 같은 호박색(`#e69f24`)이라 혼전 시 잔여 체력 판독이 어려움 |
| **다중 상태효과 표식** | [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts) `r6Marks()`가 `frost`(청록 마름모 1종)만 그림 | 화상(`burns`), 기절(`stunUntilTick`), 취약(`vulns`), 저항 차감(`shreds`), 접지(`groundedUntilTick`)가 캔버스 위에 시각 구분되지 않음 |
| **Kill vs Leak 구분** | [EffectLayer.ts](../../../src/game/layers/EffectLayer.ts) `onLeak()`이 `exitCell`에 `R6_COLORS.amber` 타원(300ms)만 점멸하고 보상 표찰도 `amber`(`#e69f24`) 사용 | 성문 통과와 적 처치 보상 색상이 같고 성문 감산 문구·형상 대비가 약해 교전 중 성문 피해를 놓침 |
| **색약 보조 캔버스 연동** | [accessibility.css](../../../src/ui/styles/accessibility.css)는 `data-colorblind='true'` CSS 변수만 교체하고 [bridge.ts](../../../src/game/bridge.ts)에는 필드 없음 | 색약 보조를 켜도 전장 캔버스의 체력바·상태 마크·성문 피해 색상은 바뀌지 않음 |

### §3.2 체력바 화면 최소 크기 · 대비 · 혼전 우선 정렬 (`EnemyLayer.ts`)

1. **화면 CSS 최소 높이 보정**: [EffectLayer.ts](../../../src/game/layers/EffectLayer.ts) `floatLabel()`과 동일한 `cssPerWorld = Math.max(0.01, scene.cameras.main.zoom * scene.scale.zoom)` 보정을 `EnemyLayer` 체력바에도 적용한다.
   - 일반/정예 적: 폭 `28px` (정예 `32px`), 높이 `Math.max(4, Math.ceil(3 / cssPerWorld))` (360px 화면에서 최소 **CSS 3px** 보장).
   - 보스: 폭 `52px`, 높이 `Math.max(6, Math.ceil(5 / cssPerWorld))` (최소 **CSS 5px** 보장) + **25% · 50% · 75% 눈금선(`1px`, `carbon`)** 추가.
2. **고대비 이중 트랙 & 3단계 잔여 색**:
   - 외곽 테두리 `1.5px`(`carbon` `#12161b`) + 빈 체력 배경 트랙(`0x262d36`, alpha `0.94`)으로 밝은 정원 배경과 어두운 밤 배경 모두에서 배경-전경 대비를 확보한다.
   - 일반 적 체력 비율에 따라 단계 색상을 적용한다(기본: `> 60%` `#2fb5a3` / `30~60%` `#e69f24` / `< 30%` `#d94f3d`; 색약 모드: `#56b4e9` / `#e69f00` / `#d55e00`). 보스는 항상 고유 강조색(`#e69f24` / 색약 `#e69f00`)과 좌측 삼각 표식을 유지한다.
   - **피격 잔상 델타 바**: 피격 시 `120ms` 동안 직전 체력 감소 구간을 밝은 크림색(`0xf8f4ec`)으로 표시해 연사 중 피해량 체감을 높인다(정지/움직임 줄이기 설정 시 즉시 전환).
3. **혼전 우선순위 그리기 순서**: `hpBars`를 단순 적 배열 순회가 아니라 **(1) 만피 일반 적 → (2) 피격 적(체력 비율 낮은 순) → (3) 진행도(`progress`) 높은 선두 적 → (4) 보스** 순서로 그려, 적이 5마리 이상 겹쳐도 선두 위협과 보스 체력바가 가려지지 않게 한다.

### §3.3 적 특성 · 상태 효과 다중 인코딩 규격 (색 + 도형 + 고정 슬롯)

색각 이상 학생과 음소거 교실 환경 모두에서 색상에만 의존하지 않고 **도형 모양 + 위치 슬롯 + 색상** 3채널을 동시에 사용한다.

| 구분 | 대상 (`domain/types.ts`) | 고정 슬롯 | 기하 도형 · 아이콘 규격 | 기본 색 / 색약 색 |
| --- | --- | --- | --- | --- |
| **적 고유 특성** | `armored` · `swift` · `burrow` · `regen` · `split` · `siege` · `flying` | 체력바 **좌측 끝** | 기존 `traitBadge`(`TRAIT_BADGE_PX = 18`) + 비행 적은 그림자-본체 사이 수직 점선/날개 윤곽 보조 | 기존 원화 배지 + 테두리 |
| **냉기 · 감속** | `e.slows` (`untilTick > s.tick`) | 체력바 **우측 슬롯** (1순위) | **육각/마름모 결정**(6px) + 흰색 내측 사선 | `#2fb5a3` / `#56b4e9` |
| **화상 · 지속피해** | `e.burns` (`expiresTick > s.tick`) | 체력바 **우측 슬롯** (2순위) | **상향 이등변 삼각형 화염 프레임**(높이 7px) + 어두운 외곽선 | `#f08a3c` / `#e69f00` |
| **기절 · 행동불가** | `e.stunUntilTick > s.tick` | 체력바 **중앙 상단** | **4각 별 스파크**(`6px`, `reducedMotion` 시 고정) | `#ffd859` / `#f0e442` |
| **취약 · 저항차감** | `e.vulns` / `e.shreds` (`untilTick > s.tick`) | 체력바 **우측 슬롯** (3순위) | **이중 테두리 조준 마름모**(`▼` 표식) | `#d94f3d` / `#d55e00` |
| **공중 해제(접지)** | `e.flying && e.groundedUntilTick > s.tick` | 체력바 **하단/그림자** | **이중 하향 꺾쇠 `v v`** (땅으로 끌어내려졌음을 명시) | `#b8c0c8` / `#56b4e9` |

- 우측 슬롯에는 동시에 **최대 2개**의 상태 도형만 우선순위에 따라 나란히 그려 소형 화면에서 도형이 서로 겹치지 않게 한다.

### §3.4 처치(Kill) vs 성문 통과(Leak) 이중 분리 규격 (`EffectLayer.ts`, `Hud.tsx`)

| 비교 채널 | 적 처치 (`onKill` / `spawnKillCallout`) | 성문 통과 (`onLeak` + HUD 연동) |
| --- | --- | --- |
| **발생 위치** | 적 소멸 지점(길 위 세계 좌표) | 성문 출구 셀(`map.exitCell`) 앞문 |
| **색상** | 금색/호박 (`#e69f24` / 색약 `#f0e442`) + `carbon` 배경 | 경고 적홍 (`#d94f3d` / 색약 `#d55e00`) + 짙은 적갈 테두리 |
| **이동 방향 · 형태** | **위로 떠오름** (`y - rise`), `+N골드` (보스 `+N골드 · +N점`) 사각 표찰 + 적 파편 | **아래로 짧게 내려감** (`y + drop`), `-1 성문` (또는 `-N 성문`) 표찰 + **균열 방패/`×` 충격 고리(360ms)** |
| **HUD · 접근성** | 골드 칸으로 `CoinFlight` 금화 비행 | `Hud.tsx` 성문 막대 `360ms` 적색 테두리/채움 경보 펄스 + 스크린리더 `aria-live` (`"적이 성문을 통과해 성문 체력이 N 남았어요"`) |

- `reducedMotion` 또는 `'정지'` 모드에서는 부유 표찰 상승/낙하와 충격 고리 확대를 끄고 투명도 페이드만 사용한다.

### §3.5 색약 보조(`colorblindPalette`) 캔버스 브리지 연동 (`bridge.ts`, `manifest.ts`, `SettingsModal.tsx`)

- [bridge.ts](../../../src/game/bridge.ts) `FieldBridge` / `FieldBridgeHandle.update()`에 `colorblindPalette: boolean` 필드를 추가하고 [GameScreen.tsx](../../../src/ui/game/GameScreen.tsx) → [App.tsx](../../../src/ui/App.tsx)에서 설정값을 그대로 전달한다.
- [manifest.ts](../../../src/game/r6/manifest.ts)에 `R6_COLORS_CB` 상수(Okabe-Ito 안전 배색: `teal: 0x56b4e9`, `amber: 0xe69f00`, `gold: 0xf0e442`, `danger: 0xd55e00`)와 선택 헬퍼 `r6Colors(colorblind: boolean)`를 추가해 `EnemyLayer`, `EffectLayer`, `GroundLayer`(사거리 원·이동 경로 미리보기·설치 가능 윤곽)가 일관되게 읽도록 연결한다.
- **문구 동기 규칙**: 위 캔버스 연동 구현이 끝난 **같은 PR/커밋 안에서만** [SettingsModal.tsx](../../../src/ui/screens/SettingsModal.tsx) 색약 보조 힌트 문구를 `"화면과 전장 표시(체력·상태·성문 피해)에 청록·주홍 안전 배색과 모양을 함께 써요."`로 갱신한다(구현 전 선반영 금지).

---

## §4. V3 UI 머지 후 통합할 보류 확정 결함 4건 명세 (`WP-B1` ~ `WP-B3`)

### §4.1 `[P1]` 모바일 연습 코치 비중첩 배치 & 오답 진행 포커스/스크롤 보호 (`WP-B1`)

- **결함 1 (터치 가로챔)**: [GameScreen.module.css](../../../src/ui/game/GameScreen.module.css)의 `.questionWrap > .coach`가 `position: absolute; left: 50%; bottom: calc(100% + var(--s3))`로 떠 있어, 360×800(`modeS`)에서 아래쪽 타워 줄(`Armory` strip) 4개 버튼 중앙을 가리고 `document.elementFromPoint(cx, cy)`가 타워 버튼이 아닌 `role="status"` 요소를 반환한다.
  - **해결**:
    1. `modeS`(또는 세로 스택 배치)에서는 연습 안내 `.coach`를 `position: static` 전용 흐름 행으로 배치해 타워 줄과 절대 겹치지 않게 한다.
    2. 모든 비대화형 안내 배지(`.coach`, `.flash`)에 `pointer-events: none`을 강제해 어떠한 경우에도 하위 버튼 터치를 가로채지 않도록 한다.
- **결함 2 (오답 해설/다음 행동 비가시·포커스 유실)**: 360×800(기본/아주 크게) 첫 문제 `'밝아요'` 오답 시 해설과 `'다음 문제'` 버튼이 뷰포트 아래(`y811~855`)로 밀리고 `scrollY=0`, `document.activeElement === BODY` 상태가 발생한다.
  - **해결**:
    1. 오답 채점 직후 [QuestionPanel.tsx](../../../src/ui/game/QuestionPanel.tsx)가 `explainRef`에 초점을 준 뒤 `explainRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })`를 호출해 **강제 대형 스크롤 없이** 해설 시작과 `'다음 문제'` 버튼이 뷰포트 안에 들어오게 한다(보기 영역을 불필요하게 화면 밖으로 밀지 않음).
    2. 해설 영역(`role="region"`) 내부에 `aria-live="polite"` 상태 머리글(예: `"오답 해설 · 4초 뒤 다음 문제로 넘어가요"`)을 두어 스크린리더가 즉시 해설 시작을 인지하게 한다.
    3. `'다음 문제'` 클릭 후 새 문항이 열리면 `QuestionPanel.tsx`가 직전 포커스가 `'다음 문제'` 또는 해설 내부에 있던 경우에도 새 문항 첫 번째 보기(`firstOptionRef`)로 포커스를 매끄럽게 연결한다.

### §4.2 `[P1]` 숫자키(`1~4`) 첫 입력 복구 · 문항/전장 초점 구분 · 무마우스 완주 (`WP-B2`)

- **결함 원인**:
  1. [QuestionPanel.tsx](../../../src/ui/game/QuestionPanel.tsx) `keyReady.current = false`가 문항이 바뀔 때마다(최초 마운트 포함) 전역 `keyup` 한 번을 요구해, 마우스/터치 직후 숫자키(`1~4`)를 처음 누르면 제출되지 않는다.
  2. 정규 전투(`BATTLE`)나 배치(`BUILD`)에서 포커스가 전장(`[data-keyscope="field"]`)에 있을 때 `1~6`은 타워 선택이고, 그 밖에서는 `1~4`가 답안 선택이나 현재 키캡 표시는 두 영역의 활성 상태를 뚜렷이 구분하지 못한다.
  3. [keyboard-placement.spec.ts](../../../tests/e2e/keyboard-placement.spec.ts)가 설치 이후 강화·되돌리기까지의 연속 무마우스 흐름을 충분히 검증하지 못한다.
- **해결 규격**:
  - **`keyReady` 오동작 제거**: 전역 boolean 잠금 대신 **직전 문항에서 눌린 채 아직 떨어지지 않은 키 집합(`heldKeysRef: Set<string>`)** 만 추적한다. 유휴 상태에서 마우스/터치로 진입한 뒤 처음 누른 `1~4` 키는 1회차에 즉시 제출되고, 직전 문항에서 `3`을 꾹 누른 채 새 문항으로 넘어온 오입력만 차단한다.
  - **오입력 방지 시각 구분**:
    - 전장 포커스(`fieldFocused === true`) 또는 `view.phase === 'BUILD'`일 때만 [Armory.tsx](../../../src/ui/game/Armory.tsx)의 타워 슬롯 번호 `1~6`을 활성 키캡(`data-active="true"`)으로 강조하고, 이때 `QuestionPanel`의 보기 번호 `1~4`는 비활성/음영 톤으로 낮춰 `"지금 1~4는 타워 선택, Tab으로 문제로 옮기면 1~4가 답안 선택"`임을 한눈에 알린다(반대 상황에서는 보기 번호 `1~4`만 강조).
  - **연습 안내 · 구현 100% 일치**: `BUILD` 단계 키보드 포커스 시 `[data-keyscope="field"]`에 `"1~4 타워 고르기 · 방향키 자리 이동 · Enter 자리 열기/설치"`를 일관되게 안내한다. 특히 `타워 미선택 → 빈 자리 Enter`는 설치 메뉴를 여는 동작, `타워 선택(armed) → 방향키 → Enter`는 즉시 설치, `설치된 타워 → 방향키 → Enter`는 강화/되돌리기 메뉴 진입임을 구분 안내하고, 무마우스 설치 → 강화 → 되돌리기 E2E 시나리오를 통과시킨다.

### §4.3 `[P2]` 전투 시작 `'되돌리기'` 자동 접기 및 경로 회피 배치 (`WP-B3`)

- **결함 원인**: [GameScreen.tsx](../../../src/ui/game/GameScreen.tsx) `onStart`가 `lastBuilt`와 선택 상태를 정리하지 않으며, [FieldOverlay.tsx](../../../src/ui/game/FieldOverlay.tsx)는 `undoTower`의 `Anchored`를 `place="above"`로 고정한다. 길 바로 아래 `8번` 받침에 타워를 놓고 선택을 유지한 채 전투를 시작하면 `'되돌리기 +100'` 칩이 `0.65~1.49초` 동안 길 위 첫 적과 체력바를 가린다.
- **해결 규격**:
  1. `onStart`에서 전투를 정상 시작하면 `setLastBuilt(null)`과 `clear()`(설치/타워 팝오버 닫기)를 호출해 준비 단계의 되돌리기 팝오버와 선택 오버레이를 즉시 접는다(전투 시작 뒤 새로 지은 타워의 `undo`만 허용).
  2. [FieldOverlay.tsx](../../../src/ui/game/FieldOverlay.tsx) `Anchored`에 `map.pathCells` 기반 경로 회피 판정을 추가한다. `place="above"`일 때 해당 슬롯 바로 위 셀(`x, y - 1`)이 길(`pathCells`)이면 자동으로 `place="below"`(또는 길 셀이 아닌 인접 측면)로 전환해 전투 중 신규 설치한 타워의 `'되돌리기'` 칩도 이동 경로 위 적을 가리지 않게 한다.

### §4.4 `[P2]` `WAVE_WRAPUP` 마무리 문제 HUD 다음 행동 안내 (`WP-B3`)

- **결함 원인**: 웨이브의 마지막 적이 쓰러져 `remaining === 0`이 된 뒤 `WAVE_WRAPUP` 국면으로 들어가도 [Hud.tsx](../../../src/ui/game/Hud.tsx)가 `남은 적 0`만 표시해 학생이 다음 웨이브 진입 조건(현재 남은 마무리 문제 제출)을 즉각 파악하기 어렵다.
- **해결 규격**:
  - `view.phase === 'WAVE_WRAPUP'`일 때:
    - 데스크톱/태블릿 R6 HUD(`Hud.tsx`)의 `남은 적` 슬롯을 **`방어 성공 · 마무리 문제`** 배지로 전환한다(`title` 및 `aria-label`: `"방어 성공 · 마무리 문제를 풀면 다음 웨이브"`).
    - 휴대폰(`mode === 'S'`)에서는 상단 바 폭 제한을 지키기 위해 `QuestionPanel`의 `마무리` 국면 태그 옆 보조 안내 줄에 **`방어 성공 · 풀면 다음 웨이브`** 를 1줄 표시한다.

---

## §5. 축 3 · 문제은행 품질 · 난이도 검수 고도화 (`WP-B6`)

### §5.1 CR-1000 자동 관문 복구 (`tools/orchestrate/agy.mjs`)

- **현행 차단 원인**: [agy.mjs](../../../tools/orchestrate/agy.mjs)의 `AGY_MODEL = 'gemini-4-argon-high'`가 현행 CLI 모델 목록에서 거부되어 CR-1000 초안 심의 S1 단계에서 실패한다.
- **복구 규격**:
  - 현행 CLI가 수락하는 유효 Argon/Gemini 모델 표기(환경 설정 또는 CLI `--list-models` 응답 검증 기반 기본값 갱신)로 `AGY_MODEL`을 정합화한다.
  - 실행 전 모델 유효성을 1회 사전 점검하는 헬스체크와 파서 회귀 단위 시험을 추가한다.

### §5.2 우선 교정 8문항 확정 교정안 (우선 6건 + 6학년 `멜` 2건)

아래 8문항은 베타 QA에서 확정된 내용·소재·정답 축 결함이며, 반드시 [commit-lock.mjs](../../../tools/orchestrate/commit-lock.mjs) 잠금과 CR-1000 정식 승인 관문(`npm run build:bank`, `bank-build.test.ts`)을 거쳐 [grade3.json](../../../src/content/questions/grade3.json) ~ [grade6.json](../../../src/content/questions/grade6.json), `manifest.json`, `question_keys.sql`에 일괄 반영한다.

| 문항 ID (학년) | 표제어 | 현행 결함 근거 | 확정 교정 방향 (발문 · 4선지 · 정답 · 해설) |
| --- | --- | --- | --- |
| `g5-argon-1037` (5학년) | 구별하다 | 독버섯 섭취 연상 소재 + 지문('모양·색깔로 알아보다')과 정답('갈라놓다')의 뜻 축 분리 | **안전 소재 교체**: `"재활용 쓰레기를 종이와 플라스틱으로 알맞게 구별해 분리배출했습니다."` / 정답 `'성질이나 종류에 따라 갈라놓다'` (오답: 섞어 합치다 · 아낌없이 버리다 · 크게 늘리다) / 지문-정답-해설 축을 '분류해 가르기'로 일치 |
| `g3-argon-0623` (3학년) | 다짐하다 | `'약속을 다짐했다'`와 정답 `'단단히 확인했다'`의 호응 부자연스러움 | **호응·정답 교정**: `‘출발하기 전에 친구들과 규칙을 꼭 지키겠다고 다짐했다.’` / 정답 `'앞으로 할 일을 굳게 마음먹었다'` (오답: 대충 잊어버렸다 · 중간에 그만두었다 · 몰래 숨겼다) |
| `g6-argon-0935` (6학년) | 입론 | `'제안 목적과 말할 차례를 짚으며'`는 토론 사회·진행 설명에 가까움 | **토론 첫 발언 사례화**: `"찬성 측 첫 발언자가 주제에 대한 자기 측 주장과 핵심 근거를 밝히며 입론을 펼쳤다."` / 정답 해당 문장 유지, 오답은 질의·반박·최종 표결 사례로 대조 / 해설에 '입론(첫 주장을 세움) vs 질의·반박' 구분 명시 |
| `g5-argon-0116` (5학년) | 감싸다 | 인용 따옴표 경계 모호 + `'감싸다와'` 조사 결합 부자연스러움 | **문장 경계 정리**: `‘깨지기 쉬운 도자기를 부드러운 천으로 감싸다’와 뜻이 반대되는 표현은 무엇일까요?` / 정답 `'싸개를 벗겨 겉으로 드러내다'` (오답: 천으로 겹겹이 두르다 · 보자기로 폭 덮어 싸다 · 사방을 꼼꼼히 동여매다) |
| `g5-argon-0148` (5학년) | 단디 | 해설 첫머리 `'빈틈없이 꼭을 뜻하는'` 문맥 단절감 | **해설 교정**: `'빈틈없이 꼭 조인다는 뜻의 표준어 ‘단단히’를 경상 방언으로 ‘단디’라고 해요.'` (발문·선지 유지) |
| `g3-argon-0712` (3학년) | 모퉁이 | 명사의 반의어가 아닌 '길 모양의 대조'임이 발문에 덜 분명함 | **발문 명확화**: `‘담장 모퉁이를 돌아 걸어갔다.’에서 ‘모퉁이’처럼 꺾인 길과 모양이 반대인 곳은?` / 정답 `'꺾이지 않고 곧게 뻗은 자리'` |
| `g6-argon-0097` (6학년) | 멜 | 오답이 `전복·미역·문어`(어류가 아님)라 방언을 몰라도 `'물고기'` 단서만으로 소거 가능 | **상위 범주 동질화**: 발문의 노골적 `'물고기'` 직접 단서 완화(`"바닷바람에 말린 은빛 멜 한 줌으로 육수를 냈다"`) + 선지를 **작은 바닷물고기 4종**(`멸치` · `고등어` · `갈치` · `삼치`)으로 통일 |
| `g6-argon-0197` (6학년) | 멜 | 오답 `전복·성게·미역`으로 `멸치`만 물고기 소거 가능 | **상위 범주 동질화**: `"뼈째 먹는 작은 멜로 밑반찬을 만들었다"` + 선지를 **반찬·조림용 작은 생선/해산 4종**(`멸치` · `꽁치` · `전어` · `빙어`)으로 통일 |

### §5.3 인접 학년 공유 1,036문항 나선형 복습 보존 정책

[gradeSharing.ts](../../../tools/content/gradeSharing.ts), [sharedBankPlan.ts](../../../tools/content/sharedBankPlan.ts), [levels.ts](../../../tools/content/levels.ts)와 현행 `src/content/questions/grade{3..6}.json` 실측 결과, 총 `6,583`은행행 중 고유 문항 `5,547`개와 인접 학년 공유 문항 `1,036`개(4학년 `302`건 [`core 164 · basic 62 · advanced 41 · challenge 35`], 5학년 `361`건 [`core 205 · basic 94 · advanced 54 · challenge 8`], 6학년 `373`건 [`core 175 · basic 159 · advanced 39`])가 존재한다.

1. **일괄 삭제 금지**: 나선형 교육과정 복습용 공유 문항이므로 단순 중복으로 간주해 일괄 삭제하지 않는다.
2. **단계 하향·출제 우선순위 유지**: 상위 학년으로 이월된 공유 문항은 주로 `basic`/`core` 난이도로 배치되어 있어 학년별 고유 문항이 `challenge`/`advanced`와 `pilot.publicDistinctLemmasPerGradeMin(150)`을 안정적으로 견인하도록 유지한다.
3. **등급 차등 근거 기록**: 향후 공유 문항 교정 시 `lintGradeBasisUnit()`([lint.ts](../../../src/content/lint.ts)) 규격에 따라 받는 학년 기준 등급·나선형 복습 사유를 메타데이터로 남긴다.

### §5.4 의미·난이도 검수 루브릭 및 `src/content/lint.ts` 확장

1. **신규 4대 검수 규칙**:
   - **아동 안전 생활 소재 필터**: 독버섯·위험 약물·음주/흡연·폭력/사고 연상 예문을 자동 경고 목록으로 탐지한다.
   - **보기 상위 범주 동질성 검사**: 방언·어휘 문항에서 발문에 분류 단서(예: 물고기·채소·악기)가 있을 때 4개 선지가 동일 범주인지 LLM 심의 및 규칙 점검으로 확인한다.
   - **인용 경계 · 조사 결합 검사**: `‘...’` 닫힘 뒤에 조사(`와/과`, `을/를`)를 붙이거나 발문 끝 `‘...’` 짝이 어긋난 문장을 검출한다.
   - **읽기 길이 · 추론 난이도 점검**: 생소한 단어 여부뿐 아니라 보기 유사성, 문맥 추론 강도, 음절 수 상한(`GRADE_BATTLE_READING_LOAD`)을 함께 평가한다.
2. **층화 표본 검수 거버넌스**: 기존 47문항 층화 검수는 표본 확인이므로 **전수 의미 검수로 오기하지 않는다**. 학년 × 문항 유형별 층화 표본 검수 확대 비율과 교정 이력을 별도 원장에 기록한다.

---

## §6. 작업 패키지 로드맵 · 파일 소유권 · 의존성

```mermaid
flowchart LR
  G0["Gate 0: V3 UI · V4 오디오 커밋 완료"] --> B1["WP-B1: 모바일 연습 코치 비중첩 · 오답 포커스/스크롤"]
  B1 --> B2["WP-B2: 숫자키 첫 입력 · 초점 구분 · 무마우스 완주"]
  B2 --> B3["WP-B3: 전투 시작 되돌리기 접기/경로 회피 · WAVE_WRAPUP HUD"]
  G0 --> B4["WP-B4: 오답 대기 고지 · 선택형 정답 뜻 · 결과 맞힌 낱말"]
  G0 --> B5["WP-B5: 체력바/상태 다중 신호 · Kill vs Leak · 색약 캔버스"]
  G0 --> B6["WP-B6: agy.mjs 복구 · 8문항 CR-1000 반영 · lint 확장"]
  B3 --> B7["WP-B7: 통합 회귀 매트릭스 · 별도 촬영 5종 · 실기기 QA"]
  B4 --> B7
  B5 --> B7
  B6 --> B7
```

| WP ID | 목표 | 독점 소유 파일 (주요 수정 대상) | 선행 조건 | 핵심 검증 |
| --- | --- | --- | --- | --- |
| **`WP-B1`** | 모바일 연습 코치 터치 가림 해소 · 오답 포커스/스크롤 보호 | `src/ui/game/GameScreen.module.css`, `src/ui/game/QuestionPanel.tsx`, `tests/e2e/mobile-wrong-answer.spec.ts` | Gate 0 (V3 UI 커밋) | `elementFromPoint` 4버튼 중앙 타워 적중, 360/390 `'다음 문제'` 가시성·새 문항 포커스 |
| **`WP-B2`** | 숫자키(`1~4`) 첫 입력 복구 · 문항/전장 초점 구분 · 무마우스 완주 | `src/ui/game/QuestionPanel.tsx`, `src/ui/game/Armory.tsx`, `src/ui/game/GameScreen.tsx`, `src/ui/game/firstRunCoach.ts`, `tests/e2e/keyboard-placement.spec.ts` | `WP-B1` | 마우스 후 첫 `1~4` 제출 성공, 활성 키캡 배타 강조, 키보드 설치→강화→되돌리기 완주 |
| **`WP-B3`** | 전투 시작 `'되돌리기'` 접기/경로 회피 · `WAVE_WRAPUP` HUD 안내 | `src/ui/game/GameScreen.tsx`, `src/ui/game/FieldOverlay.tsx`, `src/ui/game/Hud.tsx`, `src/ui/game/ContextCard.tsx`, `tests/e2e/play.spec.ts` | `WP-B2` | 8번 받침 `'되돌리기'` 경로 미가림, `WAVE_WRAPUP` 마무리 안내 HUD 표시 |
| **`WP-B4`** | 오답 대기 사전 고지 · 비방해 `'방금 맞힌 뜻 보기'` · 결과 `'맞힌 낱말'` | `src/ui/screens/ResultScreen.tsx`, `src/ui/screens/ResultScreen.module.css`, `src/ui/game/QuestionPanel.tsx` (`WP-B2` 후), `src/ui/screens/guide/guideModel.ts`, `src/domain/run.ts`(옵션 시) | Gate 0 (`QuestionPanel`은 `WP-B2` 후) | 정답 자동전환 `1000ms` 무지연, `ResultScreen` 맞힌 낱말 토글, `terms.test.ts` 통과 |
| **`WP-B5`** | 체력바·상태 다중 신호 · Kill vs Leak 분리 · 색약 캔버스 연동 | `src/game/bridge.ts`, `src/game/r6/manifest.ts`, `src/game/layers/EnemyLayer.ts`, `src/game/layers/EffectLayer.ts`, `src/game/layers/GroundLayer.ts`, `src/ui/game/Hud.tsx`(`WP-B3` 후), `src/ui/screens/SettingsModal.tsx` | Gate 0 | 360px CSS 체력바 높이 ≥ 3px, Kill vs Leak 반대 벡터·색·도형, `colorblindPalette` 캔버스 반영 |
| **`WP-B6`** | `agy.mjs` 복구 · 우선 교정 8문항 정식 승인 · 의미/범주 린트 확장 | `tools/orchestrate/agy.mjs`, `src/content/lint.ts`, `src/content/questions/grade{3..6}.json`(lock 경유), `server/seed/question_keys.sql` | 독립 (단 `commit-lock` 필수) | `npm run build:bank`, `npm run validate:content`, `bank-build.test.ts` 통과 |
| **`WP-B7`** | 전체 매트릭스 회귀 · 5종 별도 촬영 · 실기기/교실 현장 검증 | `tests/e2e/*`, QA 증적 원장(리포트) | `WP-B1`~`WP-B6` | 스테이징 전수 통과 + 미검증 10항목 실측 확인 완료 |

---

## §7. 정량 완료 기준 (Go/No-Go) 및 후속 검증·촬영 매트릭스 (`WP-B7`)

### §7.1 자동 회귀 및 릴리스 게이트 기준 (스테이징 전용, 공개 랭킹 오염 금지)

1. **뷰포트 · 테마 · 글자 · 접근성 매트릭스**:
   - 해상도: `360×800` · `390×844` · `1366×768` · `1440×900`
   - 테마/글자: `밝음/어두움` × `기본/아주 크게` × `색약 보조 켬/끔` × `움직임 정지/보통`
   - 입력: 마우스/터치 단독 + 키보드 전용(마우스 이동 0회)
2. **필수 Pass 조건**:
   - 360×800 연습에서 타워 4버튼 중앙 `elementFromPoint` 히트율 `100%`, 오답 직후 `'다음 문제'` 버튼이 추가 강제 스크롤 없이 클릭/Enter 가능하며 진행 후 새 문항 첫 보기에 초점이 이동한다.
   - 마우스 클릭 직후 첫 숫자키(`1~4`) 제출 성공률 `100%`, 전장 포커스(`1~6`)와 문항 포커스(`1~4`) 키캡 상태가 충돌 없이 분리된다.
   - 8번 받침 선택 상태로 전투 시작 시 첫 적 경로 가림 시간 `0ms`.
   - `npm run verify` (`tsc` · `eslint` · `terms.test.ts` · 단위 테스트) 및 `npm run build` / `npm run test:server` 오류 `0건`.
   - 모든 테스트는 스테이징(`contentMode` / 비공개 랭킹 엔드포인트)에서만 실행하며 운영 공개 랭킹 DB를 오염시키지 않는다.

### §7.2 미검증 영역 추적 체크리스트 (통과 오기 금지 — 별도 검증 필수)

아래 10개 항목은 기존 QA에서 **미검증 범위**이므로 코드 수정만으로 완료 처리하지 않고, `WP-B7`에서 별도 촬영·실기기 시험 결과를 첨부해 닫는다.

| 분류 | 번호 | 검증 대상 | 촬영 · 계측 합격 기준 |
| --- | --- | --- | --- |
| **전투 별도 촬영 5종** | `C-1` | **5웨이브 보스 등장·기믹·격파** | 보스 예고 띠, `52px` 눈금 체력바, 기믹 표식(방패 고리·겹방패·호위), 처치 시 팡파르·금화 비행 프레임 캡처 |
| **전투 별도 촬영 5종** | `C-2` | **20웨이브 완주** | 20W 클리어 전이, `ResultScreen` 도달 구간·주력 타워 요약, 정상 판 종료(`GAME_OVER`) 흰 화면 0건 |
| **전투 별도 촬영 5종** | `C-3` | **타워 진화 전후** | Lv4(`A/B`)·Lv7(`A1~B2`) 진화 빛기둥, 외형(몸체/포신/발사체) 변화, 사거리·툴팁 일관성 비교 컷 |
| **전투 별도 촬영 5종** | `C-4` | **성문 피해 (Kill vs Leak 대비)** | 처치(`+N골드` 상승)와 성문 통과(`-N 성문` 하강 + 적색 균열 방패 + HUD 성문 펄스) 동시 구분 확인 |
| **전투 별도 촬영 5종** | `C-5` | **다수 적 겹침 혼전** | 적 5기 이상 밀집 시 체력바 우선 정렬, 상태 도형 2슬롯 비중첩, 최소 CSS 3px 판독성 확인 |
| **실기기 · 현장 5종** | `F-1` | **iOS / Android 실터치 · 음향** | 실제 모바일 사파리/크롬 터치 지연·스크롤 잠금·iOS 오디오 언락·SFX/BGM 재생 동작 확인 |
| **실기기 · 현장 5종** | `F-2` | **VoiceOver / TalkBack 스크린리더** | 문제 줄(`빈칸`), 보기 번호, 오답 해설 시작 `aria-live`, 성문 피해, `'다음 문제'` 포커스 이동 낭독 확인 |
| **실기기 · 현장 5종** | `F-3` | **교실 프로젝터 시야거리(3~5m)** | 프로젝터 투사 해상도에서 본문 대비, 체력바, 상태 도형, `ClassroomQrModal` 대형 QR 스캔 인식률 확인 |
| **실기기 · 현장 5종** | `F-4` | **저사양 기기(크롬북/구형 태블릿) 성능** | 20타워 + 다수 적 + 이펙트 환경에서 프레임 유지, `lightGraphics`·`renderQuality` 자동 강등 동작 확인 |
| **실기기 · 현장 5종** | `F-5` | **공개 랭킹 중단 정책 최신 빌드 재확인** | `1웨이브` 미만 종료(`!rankable`), `studyPause` 학습 모드, 오프라인 대기·운영/스테이징 격리 동작 최신 빌드 검증 |
