# R6 V5 베타 QA 기반 UX · 전투 가독성 · 문항 품질 세부 실행 계획서 (`WP-B1` ~ `WP-B7`)

- **상위 기준서**: [PRD-r6-v5-beta-ux-readability.md](../PRD-r6-v5-beta-ux-readability.md) (기준 커밋 `42320cd3`)
- **연계 문서**: [PRD-r6-v3-ui-craft.md](../PRD-r6-v3-ui-craft.md) · [PRD-r6-v4-audio-craft.md](../PRD-r6-v4-audio-craft.md) · [인수인계 기준서](../../../CR1000_HANDOFF.md) · [문항 검수 계획서](../../../CONTENT_REVIEW_PLAN.md)
- **작성일**: 2026-12-10
- **원칙**: V3 UI · V4 오디오 진행 중 파일과의 충돌을 피하기 위해 `Gate 0`(V3 UI · V4 오디오 커밋 완료) 이후 UI 통합 WP(`WP-B1`~`WP-B5`)를 순서·소유권별로 실행하고, `WP-B6`는 CR-1000 잠금([commit-lock.mjs](../../../../tools/orchestrate/commit-lock.mjs)) 하에 독립 진행한다.

---

## §0. 의존성 그래프 · 병렬 실행 및 파일 소유권 규율

```mermaid
flowchart LR
  G0["Gate 0: V3 UI · V4 Audio 커밋 완료"] --> B1["WP-B1: 모바일 연습 코치 & 오답 포커스"]
  B1 --> B2["WP-B2: 숫자키 복구 · 초점 구분 · 무마우스 완주"]
  B2 --> B3["WP-B3: 되돌리기 경로 회피 · WAVE_WRAPUP HUD"]
  G0 --> B4["WP-B4: 오답 대기 고지 · 선택형 뜻 · 결과 맞힌 낱말"]
  G0 --> B5["WP-B5: 체력바/상태 다중 신호 · Kill vs Leak · 색약 캔버스"]
  B6["WP-B6: agy.mjs 복구 · 8문항 교정 · lint 확장"] --> B7
  B3 --> B7["WP-B7: 통합 회귀 · 5종 촬영 · 실기기 현장 검증"]
  B4 --> B7
  B5 --> B7
```

### 병렬 작업 및 무충돌 규율
1. **단일 폴더 원칙**: 별도 git worktree나 사본을 만들지 않고 작업 디렉터리 한 곳에서만 수정한다.
2. **파일 소유권 분리**:
   - `WP-B1`→`WP-B2`→`WP-B3`은 [QuestionPanel.tsx](../../../../src/ui/game/QuestionPanel.tsx)·[GameScreen.tsx](../../../../src/ui/game/GameScreen.tsx) 공유 때문에 **순차 실행**한다.
   - `WP-B4`의 [ResultScreen.tsx](../../../../src/ui/screens/ResultScreen.tsx)·[guideModel.ts](../../../../src/ui/screens/guide/guideModel.ts), `WP-B5`의 `src/game/**` 레이어, `WP-B6`의 `tools/orchestrate/**`·`src/content/**`는 서로 파일이 겹치지 않아 **병렬 착수 가능**하다. (`QuestionPanel.tsx`의 선택형 뜻 보기는 `WP-B2` 완료 뒤 합류한다.)
3. **커밋·푸시 규율**: 각 WP가 완료되고 해당 범위 검증이 통과하면 `git commit --only -- <소유 파일>`로 분리 커밋하고 푸시한다. `src/content/questions/**` 수정 시 반드시 `npm run wiki:sync`를 함께 확인한다(단, 다른 세션의 미커밋 doc/wiki 변경이 남아 있는 동안은 덮어쓰지 않는다).
4. **밸런스 무변경 & 재현 우선**: 모든 버그 수정은 먼저 실패하는 재현 테스트(단위 또는 Playwright E2E)를 확인한 뒤 구현으로 녹색 전환한다.

---

## §1. `WP-B1` · 모바일 연습 코치 비중첩 배치 & 오답 진행 포커스/스크롤 보호 (`[P1]`)

1. **선행 조건 / 범위**: `Gate 0` (V3 UI 커밋 완료) / 360×800·390×844 모바일 연습 터치 가림 해소 및 오답 해설 시 다음 행동 가시성·포커스 연결
2. **소유 파일**:
   - 수정: [GameScreen.module.css](../../../../src/ui/game/GameScreen.module.css), [QuestionPanel.tsx](../../../../src/ui/game/QuestionPanel.tsx), [QuestionPanel.module.css](../../../../src/ui/game/QuestionPanel.module.css), [mobile-wrong-answer.spec.ts](../../../../tests/e2e/mobile-wrong-answer.spec.ts)
3. **세부 구현 명세**:
   - **`GameScreen.module.css`**:
     - `.coach` 공통 규칙에 `pointer-events: none`을 추가해 비대화형 상태 배지(`role="status"`)가 포인터·터치 이벤트를 가로채지 못하게 한다.
     - `.modeS .questionWrap > .coach`(세로 스택 배치)는 `position: static; transform: none; margin-bottom: var(--s2)`로 전환해 [Armory.tsx](../../../../src/ui/game/Armory.tsx) 타워 줄(`variant="strip"`)과 절대 겹치지 않는 독립 행에 놓는다.
   - **`QuestionPanel.tsx`**:
     - 오답/넘김 채점 직후 `explainRef.current?.focus({ preventScroll: true })` 호출 뒤 `explainRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })`를 실행한다. (`'nearest'` 정렬만 사용해 이미 화면 안에 있는 보기를 멀리 날리지 않으면서 `'다음 문제'`와 해설 시작이 뷰포트 안에 들어오게 한다.)
     - 해설 상자 맨 위에 `aria-live="polite"` 상태 요약을 두어 해설 시작을 스크린리더에 알린다.
     - `canNext`가 활성화된 뒤 `'다음 문제'`를 누르면 `prevEncounterIdRef` 변화 효과에서 새 문항의 `firstOptionRef.current?.focus({ preventScroll: true })`가 반드시 연결되도록 한다(`nextBtnRef`에서 넘어온 경우에도 포커스 복원).
4. **완료 조건 (DoD) · 재현 테스트**:
   - `360×800` 밝음·기본 및 어두움·아주 크게에서 연습 진입 후 타워 4개 버튼 각각의 **정중앙 좌표**로 `document.elementFromPoint` 및 실제 Playwright `.tap()`/.`click()` 호출 시 4개 모두 `Armory` 옵션 버튼이 히트되고 설치 선택이 활성화된다.
   - `360×800` · `390×844` · 기본/아주 크게 · 밝음/어두움에서 오답 후 `'다음 문제'` 버튼의 바운딩 박스가 뷰포트 내에 들어가고 클릭/Enter 후 새 문항 첫 보기에 초점이 연결된다.
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/game/ tests/e2e/mobile-wrong-answer.spec.ts
   npx playwright test tests/e2e/mobile-wrong-answer.spec.ts
   ```

---

## §2. `WP-B2` · 숫자키(`1~4`) 첫 입력 복구 · 문항/전장 초점 구분 · 무마우스 완주 (`[P1]`)

1. **선행 조건 / 범위**: `WP-B1` 완료 / 마우스 후 첫 숫자키 제출 실패 수정, 타워 단축키(`1~6`)와 답안 단축키(`1~4`) 활성 구분, 키보드 설치→강화→되돌리기 완주 보장
2. **소유 파일**:
   - 수정: [QuestionPanel.tsx](../../../../src/ui/game/QuestionPanel.tsx), [Armory.tsx](../../../../src/ui/game/Armory.tsx), [GameScreen.tsx](../../../../src/ui/game/GameScreen.tsx), [firstRunCoach.ts](../../../../src/ui/game/firstRunCoach.ts), [keyboard-placement.spec.ts](../../../../tests/e2e/keyboard-placement.spec.ts)
3. **세부 구현 명세**:
   - **`QuestionPanel.tsx`**:
     - `keyReady` 전역 boolean을 제거하고 `heldKeysRef = useRef(new Set<string>())`로 대체한다.
     - 문항 전환(`question.encounterId`) 시 현재 물리적으로 눌려 있는 키(`e.type === 'keydown'`으로 등록되고 아직 `'keyup'`되지 않은 키)만 `blockedUntilUpRef`에 복사해, 이전 문항에서 `3`을 꾹 누른 채 넘어간 중복 입력만 막고 **마우스·터치 뒤 처음 누른 `1~4` 키는 1타째에 즉시 제출**되게 한다.
     - 신규 prop `hotkeyActive?: boolean` 추가: `fieldFocused === true`일 때는 보기 번호 키캡(`1~4`)을 음영/비활성 스타일(`data-hotkey-muted="true"`)로 낮춰 전장 `1~6`과 혼동하지 않게 한다.
   - **`Armory.tsx` · `GameScreen.tsx` · `firstRunCoach.ts`**:
     - `Armory` `hotkeyActive={view.phase === 'BUILD' || fieldFocused}`를 CSS 시각 대비로 명확히 구분하고, 문제 패널과 전장이 동시에 `1~4`를 활성 스타일로 보이지 않도록 상호 배타 바인딩한다.
     - `FIELD_KEY_HINT` 및 연습 안내 문구가 실제 동작(`타워 선택 1~4 → 방향키 자리 이동 → Enter 설치/강화 메뉴, Z·Backspace 최근 설치 되돌리기`)과 일치하도록 맞춘다.
4. **완료 조건 (DoD) · 재현 테스트**:
   - 연습에서 마우스 클릭 한 번 뒤(키보드 `keyup` 없이) 첫 번째 문제에 숫자 `3`을 눌렀을 때 즉시 제출된다.
   - 정규 `BATTLE`에서 전장 포커스 상태일 때 `1`이 타워 선택을, `Tab`으로 문제 카드 이동 후 `3`이 답안 3번 제출을 수행하며 각 상태에서 활성 키캡 시각 구분이 맞는다.
   - `keyboard-placement.spec.ts`에 마우스 이동 0회로 `타워 선택 → 방향키 → Enter(자리/설치) → 기존 타워 Enter → 강화(골드 차감/다음 가격 변경) → 되돌리기` 전 과정을 검증하는 케이스가 통과한다.
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/game/ tests/e2e/keyboard-placement.spec.ts
   npx playwright test tests/e2e/keyboard-placement.spec.ts
   ```

---

## §3. `WP-B3` · 전투 시작 `'되돌리기'` 접기/경로 회피 & `WAVE_WRAPUP` HUD 안내 (`[P2]`)

1. **선행 조건 / 범위**: `WP-B2` 완료 / `8번` 받침 등 길 인접 슬롯의 `'되돌리기 +100'` 첫 적 가림 제거 및 적 `0` 이후 마무리 문제 안내
2. **소유 파일**:
   - 수정: [GameScreen.tsx](../../../../src/ui/game/GameScreen.tsx), [FieldOverlay.tsx](../../../../src/ui/game/FieldOverlay.tsx), [Hud.tsx](../../../../src/ui/game/Hud.tsx), [ContextCard.tsx](../../../../src/ui/game/ContextCard.tsx), [play.spec.ts](../../../../tests/e2e/play.spec.ts)
3. **세부 구현 명세**:
   - **`GameScreen.tsx`**:
     - `onStart()`에서 `controller.dispatch({ type: 'startBattle' })`가 `ok: true`를 반환하면 즉시 `setLastBuilt(null)`과 `clear()`를 호출해 전투 시작 전 남아 있던 선택 메뉴·되돌리기 팝오버를 닫는다(전투 시작 이후 새로 설치한 타워만 `lastBuilt` 적용).
   - **`FieldOverlay.tsx`**:
     - `Anchored` 컴포넌트(또는 `undoTower` 배치 계산기)에 `map.pathCells` 조회를 연결한다. 기본 `place="above"`일 때 슬롯 좌표 `(s.x, s.y - 1)`이 `pathCells`에 포함되면 `place="below"`(반대쪽 비경로 방향)로 자동 전환한다(아래도 길이면 좌/우 비경로 측면 폴백).
     - `BUILD` 단계에서도 사거리 원(`GroundLayer`) 외에 길 셀 중심 위를 팝오버가 덮지 않도록 보장한다.
   - **`Hud.tsx` · `ContextCard.tsx` · `QuestionPanel.tsx`**:
     - `view.phase === 'WAVE_WRAPUP'`일 때 R6 `Hud`의 `남은 적` 슬롯이 `0` 대신 **`방어 성공 · 마무리 문제`** 배지(정식 `aria-label`: `"방어 성공 · 마무리 문제를 풀면 다음 웨이브"`)를 표시한다.
     - 모바일(`mode === 'S'`)에서는 `QuestionPanel`의 `마무리` 국면 태그 옆 보조 라벨에 **`방어 성공 · 풀면 다음 웨이브`** 를 1줄 표시한다.
4. **완료 조건 (DoD) · 재현 테스트**:
   - 연습에서 길 옆 `8번` 받침에 포탑(레일 포탑)을 설치하고 선택을 유지한 채 `'전투 시작'`을 눌러도 `0.65~1.49초` 구간 동안 `'되돌리기 +100'`이 첫 적 및 체력바를 가리지 않는다.
   - 전투 중 웨이브 적 전멸 후 `WAVE_WRAPUP` 국면에서 데스크톱 HUD 및 모바일 문제 카드에 `'방어 성공'`·마무리 다음 행동 안내가 표시된다.
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/game/ tests/e2e/play.spec.ts
   npx playwright test tests/e2e/play.spec.ts
   ```

---

## §4. `WP-B4` · 오답 대기 규칙 고지 · 선택형 정답 해설 · 결과 `'맞힌 낱말'` (`UX 축 1`)

1. **선행 조건 / 범위**: `Gate 0` 완료(`QuestionPanel.tsx` 편집은 `WP-B2` 이후) / 밸런스 불변 원칙 아래 학습 확인·오답 대기 맥락 강화
2. **소유 파일**:
   - 수정: [guideModel.ts](../../../../src/ui/screens/guide/guideModel.ts), [ResultScreen.tsx](../../../../src/ui/screens/ResultScreen.tsx), [ResultScreen.module.css](../../../../src/ui/screens/ResultScreen.module.css), [QuestionPanel.tsx](../../../../src/ui/game/QuestionPanel.tsx) (`WP-B2` 이후), [settings-guide.test.ts](../../../../tests/unit/ui/settings-guide.test.ts)
   - 검토/조건부 수정(비랭킹 학습 멈춤 옵션 도입 시): [types.ts](../../../../src/domain/types.ts), [run.ts](../../../../src/domain/run.ts), [lobby.ts](../../../../src/contracts/lobby.ts)
3. **세부 구현 명세**:
   - **전투 중 오답 대기 안내**:
     - `guideModel.ts` 제2장 `'오답과 모르겠어요'` 행 및 `QuestionPanel` 전투 중 오답 해설 상단/하단 보조 줄에 `"전투 중 해설을 읽는 동안에도 적은 계속 다가와요"`를 명시한다(정규 전투 일시정지 금지, 밸런스 수치 불변).
     - **학습 전용 일시정지 옵션(도입 시 필수 격리 규약)**: `s.pause` 배열에 넣지 않고(`PauseOverlay` 차단 방지) `tickBattle` 내 전투 진행(`advanceEnemies`, 스폰, 타워 사격)만 정지시키는 별도 조건을 사용하며, `practice === true` 또는 `studyPauseOnWrong === true`(이 경우 `isRankableRun` 반드시 `false`)에서만 활성화한다.
   - **선택형 `'방금 맞힌 뜻 보기'` (`QuestionPanel.tsx`)**:
     - `GameScreen` 또는 `QuestionPanel`에 직전 정답 1건(`RunState.quiz.history` 마지막 `answer?.correct === true` 항목에서 `lemma`, `correctText`, `explanation` 추출)을 전달한다.
     - 기본 접힘 버튼 `직전 정답 뜻` (`aria-expanded`)을 제공하고, 클릭 시 현재 문제/보기를 가리지 않는 최대 2줄 접이식 카드로 뜻과 해설을 표시한다. 정답 직후 `correctFeedbackMs`(`1000ms`) 자동 전환이나 숫자키(`1~4`) 제출을 절대 막지 않는다.
   - **`ResultScreen.tsx` `맞힌 낱말` 선택 열람**:
     - `state.quiz.history`에서 중복 제거한 `missedItems`와 `correctItems`를 모두 생성한다.
     - 우측 `'틀린 낱말'` 창 상단에 탭(`틀린 낱말 N` · `맞힌 낱말 M`)을 추가하고, 기존 `WordCard` + `정답 가리기` + `모두 펼치기`를 양쪽 탭 모두에서 재사용한다(퍼센트·숙련도 지표 금지, 저장 스키마 불변).
4. **완료 조건 (DoD)**:
   - 정답 1회 후 다음 문항에서 `직전 정답 뜻` 토글로 방금 맞힌 낱말 해설을 열람 가능하며, 정답 자동 전환 타이머(`1000ms`)에 지연이 `0ms`다.
   - `ResultScreen`에서 틀린 문항이 0개여도 `맞힌 낱말` 탭으로 모든 푼 어휘의 뜻·해설을 펼쳐 확인할 수 있다.
   - `tests/unit/terms.test.ts` 금지어 · `!` 위반 `0건`.
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/ src/domain/ src/contracts/
   npx vitest run tests/unit/terms.test.ts tests/unit/ui/settings-guide.test.ts
   ```

---

## §5. `WP-B5` · 소형 화면·혼전 가독성 & 색약 다중 신호 · Kill vs Leak 분리 (`가독성 축 2`)

1. **선행 조건 / 범위**: `Gate 0` 완료(`Hud.tsx` 편집은 `WP-B3` 이후) / 작은 화면(360px)·다수 적 혼전 가독성과 색약·무음 교실 다중 신호 완성
2. **소유 파일**:
   - 수정: [bridge.ts](../../../../src/game/bridge.ts), [manifest.ts](../../../../src/game/r6/manifest.ts), [EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts), [EffectLayer.ts](../../../../src/game/layers/EffectLayer.ts), [GroundLayer.ts](../../../../src/game/layers/GroundLayer.ts), [GameScreen.tsx](../../../../src/ui/game/GameScreen.tsx)(브리지 1줄), [SettingsModal.tsx](../../../../src/ui/screens/SettingsModal.tsx)(힌트 문구 동기화)
3. **세부 구현 명세**:
   - **`bridge.ts` · `manifest.ts`**:
     - `FieldBridge` / `FieldBridgeHandle`에 `colorblindPalette: boolean` 추가, `GameScreen` → `App` 설정값 연결.
     - `manifest.ts`에 `R6_COLORS_CB` (`teal: 0x56b4e9`, `amber: 0xe69f00`, `gold: 0xf0e442`, `danger: 0xd55e00`) 및 `r6Colors(colorblind)` 헬퍼 추가.
   - **`EnemyLayer.ts`**:
     - 체력바 CSS 최소 높이 보장: `cssPerWorld` 기반 일반 적 최소 **CSS 3px** · 보스 최소 **CSS 5px**(`52px` 폭 + 25%/50%/75% 눈금선).
     - `1.5px` 테두리(`carbon`), 어두운 빈 트랙(`0x262d36`), 체력 구간 3단계 색(안전/주의/위험) 및 피격 `120ms` 흰색 감소 잔상 바 구현.
     - `hpBars` 렌더 순서를 `boss`·피격·`progress` 오름차순으로 정렬해 선두·피격·보스가 항상 최상단에 그려지도록 한다.
     - 우측 상태 슬롯(최대 2개): 냉기(육각 결정)·화상(상향 삼각)·취약/저항차감(이중 마름모), 상단 기절(4각 별), 비행 적 접지(`groundedUntilTick`: 이중 하향 꺾쇠 `v v`)를 도형+색 이중 인코딩으로 그린다.
   - **`EffectLayer.ts` · `Hud.tsx`**:
     - `onLeak(damage)` 확장: 성문 출구 셀에서 **아래로 내려가는 `-N 성문`** 표찰 + 적홍(`#d94f3d` / 색약 `#d55e00`) 균열 방패/`×` 펄스(`360ms`, `reducedMotion` 시 페이드만)로 처치 보상(`+N골드` 상승)과 방향·색·형태 모두 정반대로 분리한다.
     - `Hud.tsx` 성문 게이지 경보 펄스 및 스크린리더 `aria-live` 고지 연동.
   - **`SettingsModal.tsx`**: 캔버스 브리지 연동이 끝난 뒤 색약 보조 힌트를 `"화면과 전장 표시(체력·상태·성문 피해)에 청록·주홍 안전 배색과 모양을 함께 써요."`로 갱신한다.
4. **완료 조건 (DoD)**:
   - `360×800`에서 측정된 체력바 화면 표시 높이가 일반 적 `≥ 3px`, 보스 `≥ 5px`.
   - `colorblindPalette = true`일 때 `EnemyLayer`·`EffectLayer`·`GroundLayer` 색상이 `R6_COLORS_CB`로 즉시 전환됨을 단위 테스트로 검증.
   - `onLeak()`과 `spawnKillCallout()`이 서로 다른 색상·도형·이동 방향(`dy > 0` vs `dy < 0`)을 사용.
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/game/ src/ui/screens/SettingsModal.tsx
   npx vitest run tests/unit/
   ```

---

## §6. `WP-B6` · `agy.mjs` 복구 · 우선 교정 8문항 정식 승인 · 의미/범주 린트 확장 (`문항 축 3`)

1. **선행 조건 / 범위**: 독립 실행(단 `content-source/**`, `src/content/questions/**`, `server/seed/question_keys.sql` 쓰기는 반드시 [commit-lock.mjs](../../../../tools/orchestrate/commit-lock.mjs) 잠금 내부에서만 실행)
2. **소유 파일**:
   - 수정: [agy.mjs](../../../../tools/orchestrate/agy.mjs), [lint.ts](../../../../src/content/lint.ts), (CR-1000 잠금 내) [grade3.json](../../../../src/content/questions/grade3.json) ~ [grade6.json](../../../../src/content/questions/grade6.json), [manifest.json](../../../../src/content/questions/manifest.json), [question_keys.sql](../../../../server/seed/question_keys.sql)
3. **세부 구현 명세**:
   - **`tools/orchestrate/agy.mjs`**:
     - 구 모델 ID(`gemini-4-argon-high`)를 현행 CLI가 수락하는 유효 모델 값으로 정합화하고, 실행 전 CLI 모델 가용성 헬스체크 분기를 추가한다.
   - **우선 교정 8문항 정식 승인 반영**:
     - 상위 PRD §5.2 교정표(`g5-argon-1037`, `g3-argon-0623`, `g6-argon-0935`, `g5-argon-0116`, `g5-argon-0148`, `g3-argon-0712`, `g6-argon-0097`, `g6-argon-0197`)를 CR-1000 정식 심의·승인 배치로 통과시켜 `npm run build:bank`로 배포 정본에 반영한다.
     - 인접 학년 공유 `1,036`문항(4학년 `302` · 5학년 `361` · 6학년 `373`)은 나선형 복습 자산으로 보존하고 삭제하지 않는다.
   - **`src/content/lint.ts`**:
     - 아동 안전 비권장 소재 경고(독버섯 등), 방언/분류 문항 보기 범주 일관성 점검, 인용 경계(`‘...’`)·조사 결합·음절 읽기 길이 정합성 규칙을 `lintBatch`에 추가한다(기존 [bank-build.test.ts](../../../../tests/unit/bank-build.test.ts) 회귀 확인 포함).
4. **완료 조건 (DoD)**:
   - `agy.mjs` 모델 호출 정상화 및 단위 검증 통과.
   - 교정 8문항이 `grade{3..6}.json`, `manifest.json`, `question_keys.sql`까지 일관되게 반영되고 `npm run validate:content` 및 `bank-build.test.ts`를 통과.
5. **범위 검증 명령**:
   ```bash
   npm run build:bank
   npm run validate:content
   npx vitest run tests/unit/bank-build.test.ts
   ```

---

## §7. `WP-B7` · 통합 회귀 매트릭스 · 별도 촬영 5종 · 실기기 현장 검증 (`QA 마감`)

1. **선행 조건 / 범위**: `WP-B1` ~ `WP-B6` 전량 완료 후 스테이징(비공개 랭킹 환경)에서 실행
2. **실행 절차**:
   - **단계 1 (전체 정적·단위·서버 검증)**: `npm run verify`, `npm run test:server`, `npm run build`를 `resource-guard` 규칙 하에 1회씩 순차 실행해 통과 및 신규 빌드 ID를 기록한다.
   - **단계 2 (자동 E2E 매트릭스)**: `360×800`, `390×844`, `1366×768`, `1440×900` × `밝음/어두움` × `기본/아주 크게` × `색약 보조` × `키보드 전용`에서 `deploy-cache`, `mobile-wrong-answer`, `keyboard-placement`, `play`를 전수 통과한다.
   - **단계 3 (전투 별도 촬영 5종 확보)**: 상위 PRD §7.2 `C-1`~`C-5`(5W 보스, 20W 완주, 타워 진화 전후, 성문 피해 Kill vs Leak, 다수 적 겹침) 스크린샷을 캡처해 육안 검수한다.
   - **단계 4 (실기기·교실 현장 5종 검증)**: 상위 PRD §7.2 `F-1`~`F-5`(iOS/Android 실터치·음향, VoiceOver/TalkBack, 프로젝터 3~5m, 저사양 성능, 공개 랭킹 중단 정책)를 실기기에서 점검하고, 미완료 항목은 절대로 '통과'로 표기하지 않고 잔여 추적 상태로 분리 보고한다.
