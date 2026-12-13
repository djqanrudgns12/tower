# WP-A 성능 리팩터링 결과 (로딩·파싱·번들)

- 작업 날짜: 2026-12-14
- 기준 커밋: `4234a21b` (`djqanrudgns12/리팩토링`)
- 측정 환경: macOS (Apple Silicon, 12코어 32GB), Node `v26.13.1`, Vite `8.3.5` (Rolldown/Oxc), Chromium(Playwright `1.64.1`, `vite preview` 운영 빌드, CPU 4배 감속, 1440×900)
- 참고 지침: [REFACTOR_PERF_GUIDE.md](../REFACTOR_PERF_GUIDE.md)

---

## 1. 항목별 실행 요약 및 커밋

| 항목 | 상태 | 한 일 | 커밋 |
| --- | --- | --- | --- |
| **A1** JSON 파싱 경로 | **건너뜀 (실측 기각)** | Vite 8 `json: { namedExports: false, stringify: 'auto' }` A/B 실측 결과, Oxc 축소기가 문자열을 템플릿 리터럴(`JSON.parse(\`...\`)`)로 출력해 6학년 청크가 `+111.5 kB`(gzip `+5.0 kB`) 커지고 평가 시간도 `14.70 ms → 16.10 ms`(+9.5%) 느려져 원복함(§3 상세). | — |
| **A2** 문제은행 실행 검사 | **완료** | 운영 빌드(`import.meta.env.PROD`)에서 전 문항 zod 검사 대신 은행 머리 구조·전 문항 상태/학년·매니페스트 일치(판 번호·문항 수·자기 학년 수) + 균등 표본(최대 8건 + 공유 1건) zod 검사로 경량화(개발·시험은 전체 검사 유지). `readingLoad()`에서 NFD 자모 없을 때 불필요한 문자열 결합·NFC 정규화 생략. | `c41fb861` |
| **A3** 시작 시 동기 작업 | **완료** | `src/content/index.ts` 최상위 동기 `parse` 제거(`balance.ts`·`maps.ts`·`banks.ts`·`context.ts` 분리 + 지연 메모 함수). 운영 빌드에서 빌드 검증 완료된 정적 계약(`maps`, `balance`, `balanceV2`, `retractions`, `difficultyGate`, `manifest`, `practice`)의 중복 런타임 zod 파싱 생략. | `d6cf81ca`, `3e8f2a9b` |
| **A4** 첫 진입 청크 분해 | **완료** | `App.tsx`의 `ResultScreen`·`NoteScreen`·`session.ts`(전투 시작/연습)·DEV 전용 `mapPreview`/`qaRun` 동적 분리(`main.tsx`에서 `settingsStore` 주입), `HomeScreen.tsx`의 `NewGameScreen`·`SettingsModal`·`ClassroomQrModal`·`RankingModal`·`StudioPolicyModal` `React.lazy` 분리 + `requestIdleCallback` 유휴/포커스 prefetch. `src/contracts/balanceIds.ts` 분리로 스키마 트리 셰이킹 지원. | `4ea8429c` |
| **A5** CSS·글꼴 | **완료** | 홈에서 미사용인 `pretendardvariable-dynamic-subset.css`(54 kB, `@font-face` 92건)를 `main.tsx`에서 분리해 `GameScreen` 지연 로드로 이동. `global.css`·`tokens.css`·`accessibility.css`의 미사용 레거시 변수 70개와 미사용 `data-font-scale` 선택자 제거. 첫 화면 실사용 글꼴 4종만 `<link rel="preload" as="font">` 주입(전투 글꼴은 `font-display: swap` 유지). | `278b0f63` |
| **A6** 오디오 지연 적재 | **완료** | `SettingsModal`(`sound-*.js` 62.3 kB 포함)을 첫 진입 청크 및 수동 유휴 프리페치에서 분리하고 첫 사용자 입력(`pointerdown`·`keydown`) 또는 설정 버튼 포커스/호버 시점에만 적재. | `8b789b64` |
| **A7** 모듈화(순수 이동) | **완료** | `src/ui/audio/sound.ts`(1,383줄)을 동작 변경 없이 `sound.ts`(856줄) + `soundPolicy.ts`(197줄) + `sfxSynth.ts`(235줄) + `audioBusGraph.ts`(165줄) 4개 책임 모듈로 분리(기존 공개 심볼 재내보내기 유지). | `0c8e6143` |

---

## 2. 번들 크기 전후 비교 (`npx vite build`)

### 2.1 첫 진입(홈 화면) 필수 JS·CSS

| 구분 | 기준선 원본 (B) | 변경 후 원본 (B) | 차이 | 기준선 gzip (B) | 변경 후 gzip (B) | gzip 차이 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 엔트리 `index-*.js` | 914,875 | 367,937 | **-59.8%** (-546,938 B) | 275,024 | 118,627 | **-56.9%** |
| 홈 즉시 적재 JS 합계(`script` + `modulepreload`) | 914,875 | 784,567 | **-14.2%** (-130,308 B) | 275,024 | 238,585 | **-13.2%** |
| 홈 즉시 적재 CSS (`index-*.css`) | 171,584 | 92,629 | **-46.0%** (-78,955 B) | 36,559 | 16,919 | **-53.7%** |
| **홈 첫 진입 JS + CSS 합계** | **1,086,459** | **877,196** | **-19.3%** (-209,263 B) | **311,583** | **255,504** | **-18.0%** |

### 2.2 변경 후 청크 구성 상세

- **홈 즉시 적재 JS (784,567 B / gzip 238,585 B)**:
  - `index-*.js`: 367,937 B (gz 118,627 B) — React/ReactDOM, HomeScreen, LaunchDeck, RankingBoard, HomeDioramaEngine, UI Kit
  - `lobby-*.js`: 109,745 B (gz 31,743 B) — zod, 로비 계약
  - `mapPhase-*.js`: 100,562 B (gz 16,958 B) — `monsters3d.json`(홈 디오라마 사용), `mapPhase`
  - `content-*.js`: 95,391 B (gz 32,997 B) — `banks`, `maps`, `balance`(아래 §7 참조)
  - `balanceSession-*.js`: 79,227 B (gz 27,158 B) — `LaunchDeck`·`difficultyReadout`의 `getR6Battle`/`domain/run` 정적 참조(아래 §7 막힘 참조)
  - `lobbyClient-*.js`: 31,468 B (gz 10,907 B) — 랭킹 API 클라이언트, `idb`, `settings`
  - `rolldown-runtime-*.js`: 237 B (gz 195 B)
- **홈에서 완전히 분리된 지연 청크**:
  - `sound-*.js`: 62,307 B (gz 17,342 B) — 첫 사용자 입력/전투 진입 시 적재
  - `pretendardvariable-dynamic-subset-*.css`: 48,159 B (gz 13,685 B) — `GameScreen`과 함께 적재
  - `session-*.js`: 13,897 B (gz 5,425 B) — `RunController` 포함 전투 시작·연습 세션
  - `ResultScreen-*.js` + `.css`: 13,917 B + 12,784 B
  - `NoteScreen-*.js` + `.css`: 10,197 B + 6,958 B
  - `ClassroomQrModal-*.js` + `.css`: 10,681 B + 1,005 B (QR 인코더 포함)
  - `SettingsModal-*.js` + `.css`: 10,317 B + 4,142 B
  - `NewGameScreen-*.js` + `.css`: 4,441 B + 2,975 B
  - `RankingModal-*.js`: 3,927 B · `StudioPolicyModal-*.js`: 3,619 B · `BattleTowerPortrait-*.js`: 3,888 B
  - 기존 지연 청크 유지: `GuideScreen-*.js` (88,135 B / CSS 33,060 B), `GameScreen-*.js` (436,279 B / CSS 117,967 B), `phaser-*.js` (1,367,269 B), `dist-*.js` (236,935 B), `grade3~6-*.js` (999 KB / 1.43 MB / 1.83 MB / 2.09 MB)

### 2.3 첫 화면 글꼴 `preload` (`index.html`)

빌드 플러그인(`tower-preload-first-screen-fonts`)이 첫 화면에 실제 사용하는 4개 `.woff2`만 `<head>`에 `<link rel="preload" as="font" type="font/woff2" crossorigin>`으로 주입한다:
- `Paperlogy-7Bold`, `Paperlogy-8ExtraBold`, `SUIT-Variable`, `SchoolSafeNadeuriB`
- 전투 전용 4종(`GyeonggiTitle`, `GmarketSans`, `MaruBuri`, `NanumSquareNeo`)은 `preload` 없이 `font-display: swap` 유지.

---

## 3. A1 실험 근거 (JSON 파싱 경로 실측 비교)

Vite 8(Rolldown/Oxc)에서 `json: { namedExports: false, stringify: 'auto' }`를 적용해 실제 `grade6.json`(2,011문항)과 `monsters3d.json`(128 kB)을 빌드·교차 측정(Chromium CPU 4배 감속, 20회 중앙값)했다.

| 대상 / 형식 | 원본 크기 (B) | gzip 크기 (B) | Chromium CPU 4배 중앙값 (ms) | p95 (ms) | 판정 |
| --- | ---: | ---: | ---: | ---: | --- |
| `grade6` 객체 리터럴 (현행 기본) | 2,092,399 | 480,217 | **14.70** | 16.50 | **유지** |
| `grade6` Vite `json.stringify` (`JSON.parse(\`...\`)`) | 2,203,900 (+111.5 kB) | 485,260 (+5.0 kB) | 16.10 (**+9.5% 느림**) | 16.80 | 기각 |
| `grade6` 수동 단일 따옴표 (`JSON.parse('...')`) | ~2,208,000 (+115 kB) | 486,216 (+6.0 kB) | 14.00 (-0.70 ms) | 16.30 | 전송량 손실 대비 이득 미미 |
| `grade6` 이중 따옴표 (`JSON.parse("...")`) | +311 kB | — | 13.95 | 18.90 | 크기·p95 악화 |
| `monsters3d` 객체 리터럴 (현행 기본) | 91,375 | — | **0.80** | 1.80 | **유지** |
| `monsters3d` `JSON.parse('...')` | 91,389 | — | 0.90 | 1.70 | 느림 |
| `monsters3d` `JSON.parse(\`...\`)` | 91,389 | — | 1.10 | 1.70 | 느림 |

**판단 근거**: 한국어 문항 문자열 안에 작은따옴표(`'`)가 포함되어 있어 Oxc 축소기가 `JSON.parse('...')`를 템플릿 리터럴(`JSON.parse(\`...\`)`)로 치환하며, 최신 V8(Chrome 140+/Node 26)에서는 따옴표 없는 키의 JS 객체 리터럴이 크기(4개 학년 합계 `-358 kB` 원본 / `-16.7 kB` gzip)와 파싱 속도 모두 유리하다. 이에 따라 A1은 실측 근거로 건너뛰고 원복했다.

---

## 4. 6학년 문제은행 파싱·검사·후처리 전후 비교 (2,011문항, 20회 중앙값)

### 4.1 A2 설계 결정 근거

`grade6.json`(2,011문항)의 `sharedBankFileSchema.parse()`는 CPU 4배 감속에서 `11.15~12.95 ms`(저사양 크롬북 CPU 6배 환산 시 ~18 ms)를 소모하며, `grade3~6.json`은 이미 빌드·CI 단계의 `npm run validate:content`와 `bank-build.test.ts`가 전 문항 스키마·의미·해시를 검증한다. 따라서 **①안(운영 런타임 경량 검사 + 개발·시험 전체 검사 유지)**을 채택했다:
- 운영(`import.meta.env.PROD`): 은행 머리 구조(허용 키 엄격 검사)·전 문항 `id`/`status`/`grade` 전수 순회·매니페스트 일치(`bankId`, `bankVersion`, `questionCount`, `ownCount` 불일치 시 거절) + 균등 표본(최대 8문항 + 첫 공유 문항 1건) `sharedBankQuestionSchema.parse()`.
- 개발·시험: 기존 전체 `sharedBankFileSchema.parse()` 100% 유지. `createGradeLoader(..., { validate: 'runtime' | 'full' })`로 두 경로를 단위 시험으로 모두 검증.

### 4.2 Node / Chromium CPU 4배 측정표

| 지표 (6학년 2,011문항, 20회 중앙값) | 기준선 | 변경 후 | 차이 |
| --- | ---: | ---: | ---: |
| **Node** `gradeLoader.load(6)` (운영 경로) | 4.58 ms | **0.056 ms** | **-98.8%** (82× 빠름) |
| **Node** `getRuntimeEntry` (`toRuntime` 비캐시) | 1.52 ms | **0.702 ms** | **-53.8%** |
| **Chromium CPU 4배** 청크 평가 (`grade6-*.js`) | 14.15 ms | 14.45 ms | +0.30 ms (오차 범위, A1 원복) |
| **Chromium CPU 4배** `gradeLoader.load(6)` (운영 `runtime`) | 11.45 ms | **< 0.1 ms** (`0.00 ms`*) | **-99%+** |
| **Chromium CPU 4배** `gradeLoader.load(6)` (개발 `full`) | 11.45 ms | 12.30 ms | 유지 |
| **Chromium CPU 4배** `getRuntimeEntry` (`toRuntime`) | 4.95 ms | **3.45 ms** | **-30.3%** |
| **Chromium CPU 4배** 6학년 적재 CPU 합계(평가+검증+후처리) | 30.55 ms | **17.90 ms** | **-41.4%** (-12.65 ms) |

> \* Chromium `performance.now()`의 0.1 ms 타이머 양자화로 20회 중앙값이 `0.00 ms`로 관측됨(Node 실측 `0.056 ms`와 일치).

---

## 5. 첫 화면(홈) · 전투 진입 전후 비교 (Chromium CPU 4배 감속, `vite preview`)

### 5.1 홈 첫 화면 (3회 중앙값)

| 지표 | 기준선 | 변경 후 | 차이 |
| --- | ---: | ---: | ---: |
| 상호작용 가능 시점(`새 게임` 버튼 표시) | 627.0 ms | **456.3 ms** | **-27.2%** (-170.7 ms) |
| `오늘의 낱말` 완료 포함 준비 시점 | 1,032.9 ms | **942.6 ms** | **-8.7%** (-90.3 ms) |
| LCP | 340.0 ms | **272.0 ms** | **-20.0%** (-68.0 ms) |
| 긴 작업(>50 ms) 개수 / 합계 | 4회 / 601 ms | **3회 / 447 ms** | **-1회 / -25.6%** |
| 초기 홈 로드 시 내려받은 JS | 3,723,809 B | **1,783,754 B** | **-52.1%** (-1.94 MB) |
| 초기 홈 로드 시 내려받은 CSS | 289,551 B | **92,629 B** | **-68.0%** (-196.9 kB) |
| 초기 홈 로드 시 내려받은 전체 바이트 | 8,307,645 B | **6,173,637 B** | **-25.7%** (-2.13 MB) |
| 초기 홈 로드 시 글꼴 수 / 바이트 | 4종 / 1,132,944 B | 4종 / 1,132,944 B | 동일(실사용 4종만 `preload`) |

> 기준선에서는 `App.tsx`의 900 ms 고정 타이머가 CPU 4배 감속 중 `오늘의 낱말` 완료(1,033 ms) 이전에 `GameScreen`+`phaser`(1.8 MB)를 앞당겨 받아 초기 긴 작업과 전송량을 키웠다. 변경 후에는 `requestIdleCallback`(1,500 ms 이후)으로 유휴 전환해 첫 화면 경쟁을 제거했다.

### 5.2 전투 진입 (홈 → 6학년 선택 → 새 게임 → 준비 1/5, CPU 4배)

| 지표 | 기준선 | 변경 후 | 차이 |
| --- | ---: | ---: | ---: |
| 6학년 은행 준비 완료 | 1,108.0 ms | **1,009.7 ms** | **-8.9%** (-98.3 ms) |
| 전투 준비 화면(`준비 1/5`) 표시 | 2,435.6 ms | **2,205.2 ms** | **-9.5%** (-230.4 ms) |
| 전장 에셋 유휴 완료 | 3,353.7 ms | **3,020.0 ms** | **-10.0%** (-333.7 ms) |
| 전투 진입 구간 다운로드 바이트 / 요청 수 | 15,691,323 B / 383건 | 16,681,793 B / 394건 | +0.99 MB* |

> \* 기준선에서 홈 초기 로드에 미리 섞여 내려받았던 `GameScreen`+`phaser`+`GameScreen.css`(~1.9 MB)가 변경 후 전투 진입 구간으로 이동한 결과이며, 홈+전투 전체 합산 전송량은 약 1.1 MB 감소했다.

---

## 6. 화면 동일성 픽셀 비교 (1440×900, `motionMode: 'minimal'`, 주간 테마)

| 화면 | 해상도 | 차이 화소 수 | 차이 비율 (%) | 채널 차 >4 비율 (%) | 최대 채널 차 | 비고 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `battle-practice.png` (고정 시드 `20261028`) | 1440×900 | **0** | **0.0000%** | **0.0000%** | **0** | 비트 단위 100% 일치 |
| `home.png` | 1440×900 | 7,980 | 0.6157% | 0.4646% | 209 | 차이 경계 `x:95..186, y:619..710`(91×91 px) — 기준선(07시)과 사후(08시) 간 시간대별 `오늘의 낱말` 초상화 1장 교체 외 전 영역 0화소 동일 |
| `guide.png` | 1440×900 | 4,882 | 0.3767% | 0.2390% | 97 | 모달 바깥 반투명 배경에 비친 위 초상화 영역 외 모달 전체 0화소 동일 |

---

## 7. 막힘 및 다음 작업 제안 (WP-A 범위 밖 의존성)

### 7.1 홈 즉시 적재 JS 합계 30% 달성 막힘 원인

- 엔트리 청크 `index-*.js` 자체는 `914.9 kB → 367.9 kB`(**-59.8%**)로 목표를 크게 넘겼으나, `index.html`의 `<link rel="modulepreload">`까지 합산한 **홈 즉시 적재 JS 전체 합계**는 `914.9 kB → 784.6 kB`(**-14.2%**)에서 멈췄다.
- **정확한 원인(WP-A 수정 불가 파일 2곳)**:
  1. `src/ui/screens/home/LaunchDeck.tsx`(WP-B `home/**` 범위) 5행·11행이 홈 첫 화면에서 `getR6Battle()`(`src/application/balanceSession.ts`)과 `difficultyReadout()`(`src/ui/screens/guide/difficultyReadout.ts`)를 정적 import한다.
  2. `src/ui/screens/guide/difficultyReadout.ts`(WP-B `guide/**` 범위) 1행·4행이 `BALANCE`(`src/content`)와 `correctGoldAt`(`src/domain/run.ts`)을 정적 import한다.
  3. `src/domain/run.ts`는 `combat.ts`·`towers.ts`·`waves.ts`·`quiz.ts`·`r6Mixer.ts` 등 전투 엔진 전체를 import하므로, `correctGoldAt`(2줄 순수 함수) 하나 때문에 `balanceSession-*.js`(79.2 kB)와 `content-*.js`(95.4 kB, v1 `balance.candidate.v0.4.json`·`practice.json` 포함) 총 **~174 kB**가 홈 즉시 적재로 남았다.
- **다음 작업 제안(WP-C 또는 후속 작업)**:
  - `correctGoldAt`을 `src/domain/run.ts`에서 독립 경량 모듈(예: `src/domain/economy.ts`)로 분리하고, `LaunchDeck.tsx`·`difficultyReadout.ts`가 `getR6Battle()`/`BALANCE` 전체 대신 `balance.v2.json`의 난이도 4행만 직접 읽게 바꾸면, 홈 즉시 적재 JS에서 ~160 kB가 추가 제거되어 **`784.6 kB → ~620 kB`(-32% 이상)** 및 v1 `balance.candidate`의 홈 청크 완전 제거가 즉시 달성된다.

---

## 8. 실행한 검사 및 결과

| 검사 | 실행 여부 | 결과 |
| --- | --- | --- |
| `npm run typecheck` (`tsconfig.json`, `tsconfig.test.json`, `server/tsconfig.json`) | 실행 | 통과 (0 오류) |
| `npm run lint` (`eslint .`) | 실행 | 통과 (0 오류, 0 경고) |
| WP-A 범위 단위 시험 22개 파일 (`vitest run --maxWorkers=1`: `grade-loader`, `content-lazy`, `content`, `map-preview`, `sw-stamp`, `practice`, `r6-contract`, `sound`, `audio-*`, `lobby`, `run-save-status`, `screen-error-boundary`, `ui/*`) | 실행 | **22/22 파일 · 721/721 시험 통과** |
| 프로덕션 빌드 (`npx vite build --outDir <scratch>/dist-after`) | 실행 | 통과 (1.45s) |
| E2E (`E2E_PORT=5187 npx playwright test tests/e2e/home.spec.ts tests/e2e/content-loading.spec.ts tests/e2e/play.spec.ts --workers=1`) | 실행 | **32/32 통과** |
| `npm run test:server` · `npm run wiki:sync` · 전투 프레임 W20 e2e (`r6-perf.spec.ts`) | **미실행** | WP-A 범위 밖(`server/**` 미수정, 위키 동기화는 WP-C 담당, 전투 프레임은 WP-B 담당) |
