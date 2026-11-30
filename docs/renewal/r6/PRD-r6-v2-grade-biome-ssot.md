# PRD: R6 V2 학년-바이옴 단일 진실 공급원(SSOT) 정합성 고도화 (`PRD-r6-v2-grade-biome-ssot`)

- **문서 ID**: `PRD-R6-V2-GRADE-BIOME-SSOT`
- **작성일**: 2026-11-30
- **기준 커밋**: `2ca1f724` (`main`)
- **상위 기준서**: [PRD-r6-v2.md](PRD-r6-v2.md) · [PRD-r6-v2-companion.md](PRD-r6-v2-companion.md)
- **상태**: 구현·검증 통합 완료

---

## §0. 배경 및 베타 제보 증상

베타 테스터 제보에서 **"게임을 5학년으로 설정했는데, 게임 위쪽 표시줄에는 '3학년 · 초원'이라고 나왔다. 문제는 5학년 문제로 나왔고 결과 화면도 '5학년'이라 표시줄만 잘못된 버그로 보인다"**는 현상이 확인되었다.

코드 전수 점검 결과, 실제 결함은 상단 표시줄 1곳에 국한되지 않고 **4·5·6학년의 전투 지형·배경·입자·BGM·챕터 표기·보조 UI까지 총 12건의 연쇄 불일치**로 이어져 있었다.

| # | 영역 | 기존 동작 | 기대 동작 (`5학년` 예시) |
| --- | --- | --- | --- |
| 1 | 전투 상단 표시줄(`GameScreen.tsx`, `Hud.tsx`) | `mapThemeLabel(..., map.grade)` → `"3학년 · 초원"` 고정 | `resolveRunGrade(controller)` → `"5학년 · 황토"` |
| 2 | 전투 BGM 음계(`GameScreen.tsx`, `scales.ts`) | `biomeFromMapId(map.id, map.grade)` → 3학년 `meadow` C장조 고정 | `5학년` `ochre` D도리안 음계 재생 |
| 3 | 전장 지형 텍스처(`BattleScene.ts`, `BattleAssets.ts`) | `preload(..., ctx.map.grade, ...)` → `meadow-day/dark` 고정 | `ochre-day/dark` 지형 로드 |
| 4 | 주/야간 테마 전환(`BattleScene.ts`) | `controller.ctx.map.grade` → 항상 `meadow`로 스왑 | `resolveRunGrade(controller)` 기준 `ochre` 스왑 |
| 5 | 전장 외곽 배경색(`GroundLayer.ts`) | `biomeForGrade(map.grade)` → 초원 배경색 고정 | `ochre` 배경색(`BIOME_BACKDROP`) 적용 |
| 6 | 5웨이브 구간 무드(`GroundLayer.ts`) | `mapPhase(wave, ctx.map.grade)` → `biome: 'meadow'` 고정 | `biome: 'ochre'` 전달 |
| 7 | 외곽 환경 입자(`AmbientLayer.ts`) | `initR6Motes(map.id, map.grade)` → 초원 입자 고정 | 황토 모래 입자 적용 |
| 8 | 결과 화면 10챕터 명칭(`resultModel.ts`) | 독자 `R6_CHAPTER_NAMES` 사용 → HUD(`r6MapThemes.json`)와 불일치 (`"구름 능선"`/`"저녁 노을"` vs `"황금 노을"`/`"푸른 달밤"`) | `r6MapThemes.json` 단일 원천에서 동일 명칭 조회 |
| 9 | 홈·새 게임 전장 미리보기(`LaunchDeck.tsx`, `NewGameScreen.tsx`, `r6Map.ts`) | 학년을 바꿔도 `"초원 고원"` 3학년 미리보기만 표시 | 선택한 학년·테마의 바이옴 이름과 지형 이미지 즉시 반영 |
| 10 | 설정 BGM 미리 듣기(`SettingsModal.tsx`) | `settings.lastGrade` 미전달로 항상 `meadow` 선율 재생 | `settings.lastGrade` 기준 바이옴 선율 미리 듣기 |
| 11 | 사용 설명서 4장 문구(`guideModel.ts`) | R6에서 `"교과 낱말을 정해요"`로 지도 연관 안내 생략 | `"교과 낱말과 지도를 정해요"`로 실제 바이옴 변화와 일치 |
| 12 | 텍스처 스왑 오류 복구(`BattleAssets.ts`) & HUD 반응형(`Hud.module.css`) | `swapMapTheme` `loaderror` 시 `pendingTerrainSpec` 교착 / 960px 이하에서 학년·바이옴 배지 전체 숨김 | `loaderror` 시 잠금 해제 / 1020px 이하 `.phaseChip` 우선 숨김, 780px까지 `.biomeChip` 유지 |

---

## §1. 근본 원인 및 계층 경계 분석

1. **공용 경로 계약과 `ctx.map.grade` 덮어쓰기**:
   - [`docs/contracts/balance.v2.json`](../../../docs/contracts/balance.v2.json)의 `"prototypeMap": "garden_u"` 및 서버 승인 조건([`server/seed/question_keys.sql`](../../../server/seed/question_keys.sql), [`src/domain/run.ts`](../../../src/domain/run.ts))에 따라 R6(`2.0.0`)은 전 학년(3~6학년)이 `garden_u` 경로·슬롯 좌표를 공유한다.
   - [`src/application/balanceSession.ts`](../../../src/application/balanceSession.ts)의 `localBalanceContext('2.0.0', grade, ...)`는 문제은행과 `questionGrade`만 선택한 학년으로 두고 `ctx.map`은 `MAPS.find(m => m.id === 'garden_u')`로 교체한다. `garden_u`의 메타 `grade`가 `3`이므로 **`ctx.map.grade`는 항상 `3`**이 된다.
   - 문제 출제([`src/domain/quiz.ts`](../../../src/domain/quiz.ts))와 결과 화면([`src/ui/screens/ResultScreen.tsx`](../../../src/ui/screens/ResultScreen.tsx))은 각각 `ctx.questionGrade`와 `state.config.grade`를 읽어 정상이었으나, 전장·HUD·오디오 7곳은 `ctx.map.grade`를 읽어 3학년으로 고정되었다.

2. **5개 실행 모드별 학년 기준 비교**:

| 실행 모드 | `state.config.grade` | `ctx.questionGrade` | `ctx.map.grade` |
| --- | --- | --- | --- |
| 정규 R6 (`2.0.0`) | 선택 학년 (`3~6`) | 선택 학년 (`3~6`) | `3` (`garden_u` 고정) |
| 클래식 (`1.0.0`) | 선택 학년 (`3~6`) | 선택 학년 (`3~6`) | 선택 학년 (`3~6`) |
| 연습 판 (`practice`) | `3` | `3` | `3` |
| QA 장면 (`?qaRun=1`) | 저장된 `state.config.grade` | 저장된 학년 | `3` (`2.0.0`일 때) |
| 맵 미리보기 (`?previewMap`) | 대상 맵 학년 (`map.grade`) | `3` (개발용 문제은행) | 대상 맵 학년 (`map.grade`) |

- 모든 실행 모드에서 화면·지형·음향 표시의 단일 진실 공급원(SSOT)은 **`state.config.grade`**이며, 부분 mock 테스트(`ambient-cues.test.ts` 등)를 위한 폴백 순서는 `state?.config?.grade ?? ctx.questionGrade ?? ctx.map.grade`가 된다.

3. **기존 테스트가 결함을 놓친 이유**:
   - 단위 테스트(`mapPhase.test.ts`, `sound.test.ts`, `r6-vfx.test.ts`)는 학년 숫자 `3, 4, 5, 6`을 리터럴로 직접 넘겨 순수 함수만 검사했다.
   - `localBalanceSession('2.0.0', ...)`를 호출하는 단위·E2E 테스트는 모두 `grade = 3`으로만 실행해 `ctx.map.grade !== state.config.grade` 괴리를 드러내지 못했다.

---

## §2. 불변 제약 및 계약 보존

1. **서버·도메인 계약 불변**: `ctx.map.id = 'garden_u'`, `MAPS` 원본 객체, `docs/contracts/*.json`, `server/seed/question_keys.sql`은 변경하지 않는다.
2. **화면 용어 금지어 준수 (`tests/unit/terms.test.ts`)**: `src/ui/**`, `src/application/**` 코드 문자열에 `'초원'` 등 금지어를 직접 쓰지 않고 반드시 `src/content/theme/r6MapThemes.json` 원천에서 읽는다.
3. **계층 경계 (`eslint.config.js`)**: `src/game/**`과 `src/ui/**` 경계를 침범하지 않으며 `Math.random()`을 쓰지 않는다.
4. **신규 미디어 자산 `0KB`**: 기존 `public/assets/r6/map/{meadow,river,ochre,snow}-{day,dark}-{1x,2x}.webp` 16종을 그대로 활용한다.

---

## §3. SSOT 아키텍처 및 작업 패키지 (`WP-GB-01` ~ `WP-GB-05`)

| 패키지 | 범위 | 핵심 파일 |
| --- | --- | --- |
| `WP-GB-01` | `resolveRunGrade` SSOT 신설 및 전투 7개 소비처 전면 전환 | `src/game/r6/mapPhase.ts`, `src/ui/game/GameScreen.tsx`, `src/game/BattleScene.ts`, `src/game/layers/{GroundLayer,AmbientLayer}.ts` |
| `WP-GB-02` | 결과 화면 10챕터 명칭을 `r6MapThemes.json` 단일 원천으로 통합 | `src/ui/screens/resultModel.ts`, `tests/unit/ui/result-model.test.ts` |
| `WP-GB-03` | 홈·새 게임 미리보기·설정 BGM 미리듣기·도감 문구·HUD 반응형 연동 | `src/ui/screens/{r6Map,HomeScreen,NewGameScreen,SettingsModal}.ts(x)`, `src/ui/screens/home/LaunchDeck.tsx`, `src/ui/screens/guide/guideModel.ts`, `src/ui/game/Hud.{tsx,module.css}` |
| `WP-GB-04` | `swapMapTheme` `loaderror` 발생 시 `pendingTerrainSpec` 잠금 해제 | `src/game/r6/BattleAssets.ts` |
| `WP-GB-05` | 정적 `map.grade` 금지 가드·전 학년 통합 단위 시험·5학년 실브라우저 Playwright E2E 검증 | `tests/unit/r6-grade-biome-ssot.test.ts`, `tests/unit/ambient-cues.test.ts`, `tests/unit/ui/{r6-entry,settings-guide}.test.ts`, `tests/e2e/{r6-grade-biome,stage-animation}.spec.ts` |

---

## §4. 완료 기준 및 정량 검증 관문 (`Go / No-Go`)

- `src/game/**`·`src/ui/**`에서 `resolveRunGrade` 폴백 1곳을 제외하고 `map.grade` 직접 참조 `0건` (TypeScript AST `PropertyAccessExpression` 가드 통과)
- 3·4·5·6학년 정규 R6 세션(`localBalanceSession('2.0.0', grade, ...)`)에서 HUD 라벨·지형 WebP·외곽 배경·환경 입자·BGM 바이옴이 모두 해당 학년과 100% 일치
- 5학년 실브라우저 E2E: 홈 미리보기(`ochre-day-1x.webp`) → 전투 HUD(`"5학년 · 황토"`)·지형(`ochre-day-*`) → 다크 스왑(`ochre-dark-*`) → 태블릿(`900×700`) HUD 유지 → 결과 화면(`"5학년"`, `"아침 햇살"`) → `"다시 하기"` 모달 일관 통과 + 4학년(`river`)·6학년(`snow`) 교차 확인
- `npm run verify`, `npm run test:server`, `npm run build`, `npm run wiki:check`, 대상 Playwright E2E `0오류`

---

## §5. 심층 검수 및 장애 시뮬레이션 보강 (`2026-11-30`)

초기 구현(`3aca42d9`) 이후 잠재 경합·입력 경계·테스트 누락을 재점검해 다음 5건을 추가 보강하였다.

1. **`swapMapTheme` 비동기 경합 2종 및 비활성 씬 방어 (`src/game/r6/BattleAssets.ts`)**: `terrainSwapSeq` 세대 번호와 `cancelPendingTerrainSwap`을 도입해 `Day → Dark → Day` 왕복 토글 시 지연 도착한 텍스처의 역덮어쓰기와 연속 스왑(`1x → 2x`) 시 이전 정리 함수의 텍스처 오삭제, 파괴된 씬 콜백 호출을 차단했다.
2. **비정상 학년 입력 방어 (`src/game/r6/mapPhase.ts`, `src/ui/screens/r6Map.ts`)**: `resolveRunGrade`와 `r6BiomePreview`가 `0`·`NaN`·범위 밖 숫자 입력 시에도 유효 학년(`3 | 4 | 5 | 6`)으로 정규화하고, `showMapDiagram`이 `dataset.fallbackFrom`으로 실패 원본을 추적해 학년 전환 뒤에도 폴백이 정상 작동하도록 개선했다.
3. **홈 미리보기 로딩 배경 및 설정 초기 음향 동기화 (`LaunchDeck.tsx`, `home.module.css`, `SettingsModal.tsx`)**: `.stageViewport` 배경색을 바이옴·밝기에 맞춰 로딩 중 초원 초록 번쩍임을 제거하고, `SettingsModal` `SoundDirector` 초기화 시점에도 즉시 학년 바이옴을 주입했다.
4. **TypeScript AST 정적 가드 및 실제 컴포넌트 테스트 (`r6-grade-biome-ssot.test.ts`, `settings-guide.test.ts`)**: 정규식 가드를 AST `PropertyAccessExpression` 검사로 격상해 `map.grade`/`ctx.map.grade`/`this.map.grade`를 모두 탐지하고, `SettingsModal` 실렌더 스파이·`swapMapTheme` 경합 3시나리오를 단위 시험으로 고정했다.
5. **전 학년·태블릿 E2E 및 도감 표기 정합성 (`r6-grade-biome.spec.ts`, `guide.spec.ts`)**: 3~6학년 홈 전환, 4·5·6학년 전장 진입, `900×700` 태블릿 HUD 유지, 결과 화면 → `다시 하기` 모달, 그리고 `guide.spec.ts`의 한국어 표기(`20단계`·`무기 1~4`)를 동기화했다.
