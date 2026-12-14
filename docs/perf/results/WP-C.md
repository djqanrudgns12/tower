# WP-C 성능 리팩터링 결과 (자산·정리·데드 코드·마무리 + C8~C10)

- 작업 날짜: 2026-12-14
- 시작 기준 커밋: `cf60256a` (전체 리팩터링 기준 커밋: `4234a21b`, 브랜치 `djqanrudgns12/리팩토링`)
- 측정 환경: macOS (Apple Silicon), Node `v26.13.1`, Vite `8.3.5` (Rolldown/Oxc), Vitest `5.0.5`, Playwright `1.64.1`, ImageMagick (`magick`)
- 참고 지침: [REFACTOR_PERF_GUIDE.md](../REFACTOR_PERF_GUIDE.md), [WP-A.md](./WP-A.md), [WP-B.md](./WP-B.md)

---

## 1. 항목별 실행 요약 및 커밋

| 항목 | 상태 | 한 일 | 커밋 |
| --- | --- | --- | --- |
| **C0** 홈 첫 진입 JS 추가 분리 | **완료** | `correctGoldAt`을 순수 모듈 `src/domain/economy.ts`로 분리(`run.ts` 재내보내기 유지)하고, `src/content/r6Difficulties.ts` 경량 진입 경로 도입, `LaunchDeck.tsx`·`difficultyReadout.ts`·`r6Map.ts`의 정적 import 분리, `HomeScreen.tsx`의 Oxc 부작용 유발 인라인 타입 import(`import { type ... }`)를 `import type`으로 교정, 홈 진입 경로의 `src/content/index.ts` 배럴 우회. 홈 즉시 적재 JS `786.5 KB → 653.7 KB`(-16.9%, 원 기준선 `914.9 KB` 대비 **-28.5%**). | `e7096a59` (순수 이동), `701b3044` |
| **C1** 미사용 운영 자산 삭제 | **완료** | `public/assets/**` 전체 1,698개 파일을 매니페스트(`manifest.json`, `manifest-v2.json`, `pack.json`, `.atlas`, `monsters3d.json`)·밀도(`@2/@3/@4`, `-1x/-2x/-3x`)·바이옴·테마·CSS·HTML·코드·시험으로 확장 대조. 미사용 구 자산 **25개(-234,626 B / 229.1 KiB)** 삭제(`r6/rail/*` 13개, `ui/oak/*` 12개). v1 매니페스트 378개와 시험 보존 대상(`study.monster.*`, `g2-walker` 등)은 보존. | `803d4098` |
| **C2** PNG 무손실 압축 및 `.png` 점검 | **완료** | 코드·CSS·HTML에 호환용 7장 외 `.png` 참조 0건 확인. `public/` 호환용 PNG 7장 중 6장을 ImageMagick으로 메타데이터 제거 + 최적 zlib/필터 탐색 무손실 재압축해 `1,149,215 B → 751,380 B`(**-397,835 B / -34.6%**). 7장 전부 `magick compare -channel RGBA -metric AE`로 화소·알파 오차 `0` 검증. | `59d4a7f4` |
| **C3** 1 MB 초과 WebP 점검(보고만) | **완료 (보고만)** | `public/assets/**` 중 1 MB(`1,000,000 B`) 초과 WebP **143개(197.67 MiB)**(`1 MiB` 초과 128개, 182.98 MiB)의 인코딩 설정과 적재 조건을 전수 집계. 재인코딩 미수행(§4 표·§9 제안). | — (보고만) |
| **C4** 데드 코드·미사용 내보내기 정리 | **완료** | `npx --yes knip` + 정적/동적 import·`import.meta.glob`·문자열 경로·시험 교차 대조. 미사용 `package.json` 의존성 0건, 고아 CSS 0건 확인. 미사용 구 홈 파일 **3개(629줄)**와 미사용 UI 내보내기 **8개** 삭제(총 728줄 제거). v1 경로·개발 전용 도구(`?perf=1`)·시험 대상 모듈 보존. | `55f0c30d` |
| **C5** 추적 중인 임시·일회용 파일 정리 | **완료** | 추적 중인 `*.log`·`.DS_Store`·백업 파일 0건 확인. 어디서도 호출·참조하지 않는 일회용 맵 비교 스크립트 **2개(197줄)** 삭제(`tools/r6/map/make_review_v9.py`, `make_review_v10.py`), `.gitignore`에 `*.bak`·`*.orig`·`*.tmp`·`*.swp` 추가. 보호 경로 미접촉. | `39401e3b` |
| **C6** 오래된 빌드본 정리 및 원격 브랜치 보고 | **완료** | 주 작업 트리(메인 체크아웃)의 `dist/`(407 MB)·`test-results/`(90 MB)를 `lsof +D` 점유 0건 확인 후 삭제(**497 MB 회수**). `.orchestrate/`·`.local-audio/`·`node_modules/` 및 기타 작업 파일 미접촉. 현재 worktree의 `dist/`·`test-results/`·`playwright-report/` 정리 및 `origin/main` 병합 완료 원격 브랜치 8개 보고(원격 삭제 없음). | — (작업 트리 정리) |
| **C7** 위키 동기화·검증·빌드·E2E·요약 | **완료** | `wiki:sync` → `verify`(144/144 파일, 2,079/2,079 시험, `validate:plan`, `validate:content` 601/601, `wiki:lint`) → `build` → 대표 E2E 5종 1회 → `WP-C.md`·`SUMMARY.md` 작성 → `wiki:sync` → `wiki:check` 통과 후 커밋·푸시. | (최종 C7 커밋) |
| **C8** 홈 캔버스 후속 최적화 | **완료** | `HomeDioramaCanvas.tsx`에 `visibilitychange` + `IntersectionObserver` + `prefers-reduced-motion` 실시간 rAF 시작/정지 적용. `AtelierBackdropCanvas.tsx`의 50 ms 주기 오프스크린 캔버스 2개 신규 할당을 인스턴스 캐시(`EdgeMaskCache`) 재사용으로 교체 + 비가시 rAF 정지. `RunController` 스냅샷 재사용은 상태 작성자 불변식 위험으로 미적용(§9 제안). | `08bf5606` |
| **C9** 화질 단계 문서 반영 | **완료** | WP-B B5의 몬스터 3D 시트 밀도 제한(1단계 최대 `md` `@3`, 2~3단계 `lo` `@2` 고정)을 [G5-perf.md](../../renewal/r6/tech/G5-perf.md) 화질 표와 [ui-phaser-and-assets.md](../../../wiki/concepts/ui-phaser-and-assets.md) 자동 화질 설명에 반영하고 `wiki:stamp`로 원천 해시 갱신. | `58415408` |
| **C10** 낡은 E2E 기대값 및 404 2건 조사 | **완료** | WP-B가 보고한 E2E 실패 4건 모두 의도된 선행 제품 변경 커밋을 확인해 기대값을 현행 의도에 맞게 갱신(단언 약화 없음). W20 통주 404 2건은 Playwright 응답 로깅으로 `/__audio/amb_birds.ogg`·`/__audio/bgm_meadow_act1.ogg`로 특정(gitignored `.local-audio/`가 worktree에 없어 발생, 운영 자산 누락 버그 아님)하고 `r6-perf.spec.ts`에 HTTP 4xx/5xx URL 로깅 추가. | `d4df99dd` |

---

## 2. C0 번들 크기 전후 비교 (`npm run build`)

### 2.1 홈 첫 진입 필수 JS·CSS 추이

| 구간 | 홈 즉시 적재 JS (`script` + `modulepreload`, B) | 원 기준선 대비 | 직전(WP-B) 대비 | 홈 즉시 적재 JS gzip (B) | 홈 즉시 적재 CSS (B / gzip) | 홈 첫 진입 JS+CSS 합계 (B / gzip) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 원 기준선 (`4234a21b`) | 914,875 | — | — | 275,024 | 171,584 / 36,559 | 1,086,459 / 311,583 |
| WP-A 완료 (`d50f9a78`) | 784,567 | -14.2% (-130.3 KB) | — | 238,585 | 92,629 / 16,919 | 877,196 / 255,504 |
| WP-B 완료 (`cf60256a`, C0 직전) | 786,468 | -14.0% (-128.4 KB) | — | 239,179 | 92,629 / 16,919 | 879,097 / 256,098 |
| C0 직후 (`701b3044`) | 652,423 | -28.7% (-262.5 KB) | -17.0% (-134.0 KB) | 193,689 | 92,629 / 16,919 | 745,052 / 210,608 |
| **WP-C 최종 (`58415408`, C8 포함)** | **653,737** | **-28.5% (-261.1 KB)** | **-16.9% (-132.7 KB)** | **194,131** | **92,629 / 16,919** | **746,366 / 211,050** |

### 2.2 WP-C 최종 홈 즉시 적재 JS 청크 상세 (653,737 B / gzip 194,131 B)

| 청크 | 원본 (B) | gzip (B) | 주요 내용 |
| --- | ---: | ---: | --- |
| `index-*.js` | 371,305 | 119,744 | React/ReactDOM, `HomeScreen`, `LaunchDeck`, `RankingBoard`, `HomeDioramaCanvas`, `AtelierBackdropCanvas`, UI Kit |
| `balance-*.js` | 107,286 | 30,671 | `zod` 런타임 및 로비/밸런스 스키마(`src/contracts/lobby.ts` → `src/contracts/balance.ts` 경유) |
| `mapPhase-*.js` | 101,282 | 17,129 | `monsters3d.json`(홈 디오라마 사용), `mapPhase` |
| `lobbyClient-*.js` | 31,449 | 10,872 | 랭킹 API 클라이언트, `idb`, `settings` |
| `banks-*.js` | 24,777 | 8,910 | `maps.candidate`, `product.defaults`, `gradeLoader`(홈에서 직접 사용) |
| `num-*.js` | 14,915 | 5,367 | `domain/num` + `domain/economy` + `balance.v2.json`(13.8 KB, `balanceSession.ts`와 공유) |
| `lobby-*.js` | 2,486 | 1,243 | `src/application/lobby.ts` |
| `rolldown-runtime-*.js` | 237 | 195 | 번들러 런타임 헬퍼 |

- **홈 즉시 적재에서 완전히 제거된 항목**: `balanceSession` 전투 세션(64.4 KB), v1 `balance.candidate.v0.4.json`(45.0 KB), `practice.json`, `r6.ko.json`, `src/domain/run.ts` 및 전투 엔진(`combat`·`towers`·`waves`·`quiz`).
- **목표(~620 KB) 대비 33.7 KB 잔여 원인**:
  1. `banks-*.js`(24.8 KB)는 홈의 `오늘의 낱말`·`RankingBoard`·학년 선택이 실제 사용.
  2. `num-*.js`(14.9 KB)의 `balance.v2.json`은 `balanceSession.ts`가 기본(default) import를 유지하므로 전체 JSON(13.8 KB)이 공유 청크로 묶임.
  3. `balance-*.js`(107.3 KB)는 수정 금지 범위인 `src/contracts/lobby.ts`·`src/persistence/lobbyClient.ts`가 `src/contracts/balance.ts`(zod 스키마 포함)를 import해 진입 청크에 유지됨(§9 제안 참조).
- **표시 값 동일성 검증**: `tests/unit/guide.test.ts`에서 4개 난이도(`easy`·`normal`·`hard`·`very_hard`) 전부 `difficultyReadout(id)`가 `difficultyReadout(id, getR6Battle().balance)` 및 `difficultyReadout(id, BALANCE)`와 완전히 같고, `economy.correctGoldAt`과 `run.correctGoldAt`이 동일함을 단위 시험으로 검증했다.

---

## 3. 자산·이미지·디스크 절감 내역 (C1 · C2 · C6)

### 3.1 C1 미사용 운영 자산 삭제 목록 (25개, -234,626 B / 229.1 KiB)

| 그룹 | 삭제 파일 | 크기 (B) | 사유 |
| --- | --- | ---: | --- |
| `public/assets/r6/rail/` (13개, 42,276 B) | `rail-bodies.webp`, `rail-lv1-heads.webp`, `rail-lv2-heads.webp`, `rail-lv4-heads.webp`, `rail-lv6-heads.webp`, `rail-lv8-heads.webp`, `rail-lv10-heads.webp`, `rail-lv12-heads.webp`, `rail-lv14-heads.webp`, `rail-lv16-heads.webp`, `rail-lv18-heads.webp`, `rail-lv20-heads.webp`, `rail-lv20-attack.webp` | 42,276 | G2 스파이크 경로의 옛 레일 스프라이트. 현행은 `public/assets/r6/towers/rail/` 사용(`manifest-v2.json`·코드·CSS·시험 참조 0건). |
| `public/assets/ui/oak/` (12개, 192,350 B) | `badge.brass.webp`, `board.webp`, `frame.lg.webp`, `frame.sm.webp`, `groove.webp`, `key.brass.webp`, `key.green.webp`, `key.parch.webp`, `key.red.webp`, `parch.webp`, `ribbon.webp`, `rule.webp` | 192,350 | R5 구 목재 9-slice 프레임 자산. R6 R04에서 CSS 토큰으로 교체 완료(참조 0건). |

- **확인 후 보존한 자산**: v1 `public/assets/manifest.json` 대상 378개, `public/assets/maps/*.thumb.webp` 4개, `public/assets/ui/study/study.monster.01~30.webp` 30개(`r6-home-portraits.test.ts`·`webp-assets.test.ts`가 보존 검증), `public/assets/r6/g2-walker/*`(`manifest-v2.json` 폴백), `public/assets/r6/monsters/*/*.webp`(Spine 아틀라스 페이지), `public/assets/r6/pause/rest-*-night.webp`(`PauseOverlay.tsx` 사용).

### 3.2 C2 호환용 PNG 무손실 압축 (7장, -397,835 B / -34.6%)

Apple Silicon 환경에서 `npx --yes oxipng`는 x86_64 바이너리(`EBADARCH -86`)로 실행 불가하여, 로컬 ImageMagick(`magick -strip` + zlib 압축 레벨 9·전략 0~3·필터 0~5 전수 탐색)으로 무손실 재압축하고 `magick compare -channel RGBA -metric AE`로 7장 모두 알파 채널 포함 화소 오차 `0`을 검증했다.

| 파일 | 변경 전 (B) | 변경 후 (B) | 절감 (B) | 절감률 | RGBA 화소 오차 (`AE`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `public/apple-touch-icon.png` | 55,527 | 36,530 | -18,997 | -34.2% | 0 |
| `public/favicon-16x16.png` | 886 | 886 | 0 | 0.0% | 0 |
| `public/favicon-32x32.png` | 2,675 | 2,209 | -466 | -17.4% | 0 |
| `public/icons/icon-192.png` | 62,899 | 43,387 | -19,512 | -31.0% | 0 |
| `public/icons/icon-512.png` | 393,938 | 272,209 | -121,729 | -30.9% | 0 |
| `public/icons/icon-maskable-512.png` | 359,559 | 199,311 | -160,248 | -44.6% | 0 |
| `public/og-image.png` | 273,731 | 196,848 | -76,883 | -28.1% | 0 |
| **합계** | **1,149,215** | **751,380** | **-397,835** | **-34.6%** | **전수 0** |

- `src/`·`index.html`·`public/manifest.webmanifest`·CSS 전체에서 위 7장 외 `.png` 참조 0건 확인. `asset-source/**` 원본 PNG는 그대로 유지.

### 3.3 배포·디스크 크기 절감 요약 (C1 + C2 + C6)

| 구분 | 항목 | 절감 크기 | 비고 |
| --- | --- | ---: | --- |
| 운영 배포본 (`public/`) | C1 미사용 운영 자산 25개 삭제 | -234,626 B (-229.1 KiB) | 최종 `public/` 1,683개 파일 (376.68 MiB / `du` 380 MB) |
| 운영 배포본 (`public/`) | C2 호환용 PNG 6장 무손실 압축 | -397,835 B (-388.5 KiB) | 화소 100% 동일 |
| **운영 배포 자산 합계** | **C1 + C2** | **-632,461 B (-617.6 KiB)** | `dist/` 최종 크기 390.64 MiB (1,827개 파일) |
| 로컬 디스크 (C6) | 주 작업 트리(메인 체크아웃) `dist/` + `test-results/` | **-497 MB** (407 MB + 90 MB) | `lsof +D` 점유 0건 확인 후 삭제, 보호 폴더 미접촉 |
| 로컬 디스크 (C6) | 현재 worktree `dist/` + `test-results/` | **-517 MB** (483 MB + 34 MB) | C7 E2E 검증 직후 삭제 (`playwright-report/` 없음) |

- **병합 완료 원격 브랜치 목록 (`origin/main` 기준, 삭제하지 않음 — 보고만)**:
  1. `origin/djqanrudgns12/디테일`
  2. `origin/djqanrudgns12/랜딩페이지`
  3. `origin/djqanrudgns12/사용설명서`
  4. `origin/djqanrudgns12/튜토리얼-페이지-고도화`
  5. `origin/docs/prd-v0-5`
  6. `origin/p1/intake-round1`
  7. `origin/r6/map-v10`
  8. `origin/r6/monsters3d-human-elf`

---

## 4. C3 1 MB 초과 WebP 점검 표 (재인코딩 없음 · 보고만)

`public/assets/**` 전체에서 `1,000,000 B`(1 MB) 초과 파일은 **143개(197.67 MiB)**(`1,048,576 B` = 1 MiB 초과 128개, 182.98 MiB)이며, `towers` 폴더에는 1 MB 초과 파일이 없다(0개).

| 그룹 | >1 MB 개수 (>1 MiB) | 합계 크기 | 최대 파일 (크기 · 해상도) | 인코딩 형식·옵션 | 실제 적재 조건 |
| --- | ---: | ---: | --- | --- | --- |
| `monsters3d @4` | 78 (69) | 111.18 MiB | `insect-boss-t4@4.webp` (2.85 MiB / 2,991,320 B, 3840×3930) | Lossy `VP8` + 무손실 `ALPH` (`cwebp -q 92 -alpha_q 100 -m 6 -exact`, `ALPH` 비중 약 30.4%) | Q0에서만 `demand / 1.03 > 3`(고해상도 DPR 2~3)일 때 적재, 160 MiB VRAM 예산 및 종족 LRU 적용. Q1~Q3에서는 적재되지 않음(WP-B B5). |
| `monsters3d @3` | 48 (45) | 66.71 MiB | `machine-boss-t4@3.webp` (2.61 MiB / 2,733,752 B, 3328×3252) | Lossy `VP8` + 무손실 `ALPH` (`cwebp -q 92 -alpha_q 100 -m 6 -exact`) | Q0~Q1에서 `2 < need <= 3`(주로 DPR 2)일 때 적재. Q2~Q3에서는 적재되지 않음. |
| `monsters3d @2` | 13 (10) | 15.23 MiB | `machine-boss-t4@2.webp` (1.60 MiB / 1,674,472 B, 2240×2174) | Lossy `VP8` + 무손실 `ALPH` (`cwebp -q 92 -alpha_q 100 -m 6 -exact`) | DPR 1, Q2~Q3, 홈·설명서 디오라마에서 기본 적재. |
| `map 3x` | 4 (4) | 4.55 MiB | `ochre-day-3x.webp` (1.23 MiB / 1,287,156 B, 3072×1911) | Lossy `VP8` 불투명 (`alpha:false`, `cwebp -q 95 -sharp_yuv -m 6`) | DPR 2+ 및 WebGL `maxTextureSize >= 3072`에서 `pickTerrainTier`가 `3x`를 선택할 때 1장만 적재. |
| `towers` | 0 (0) | 0.00 MiB | — | — | 전 파일 1 MB 이하 |
| **합계** | **143 (128)** | **197.67 MiB** | `insect-boss-t4@4.webp` (2.85 MiB) | — | 기기 DPR·화질 단계에 따라 필요한 단일 밀도만 지연 적재 |

- **상위 5개 파일**: `insect-boss-t4@4.webp`(2.85 MiB), `machine-boss-t4@3.webp`(2.61 MiB), `insect-boss-t3@4.webp`(2.41 MiB), `machine-boss-t2@4.webp`(2.38 MiB), `machine-boss-t3@3.webp`(2.35 MiB).

---

## 5. C4 데드 코드 · C5 임시 파일 정리 목록

### 5.1 C4 데드 코드 삭제 (`55f0c30d`, 총 728줄 삭제)

- **삭제 파일 (3개, 629줄)**:
  - `src/ui/screens/home/HomeIcons.tsx` (112줄)
  - `src/ui/screens/home/TelemetryStrip.tsx` (88줄)
  - `src/ui/screens/home/WorldBackdropCanvas.tsx` (429줄)
- **삭제 내보내기 (8개, 99줄)**:
  - `src/ui/icons/ControlIcons.tsx`: `CloseIcon`, `RetryIcon`, `CrossIcon`
  - `src/ui/icons/GameIcons.tsx`: `StatPowerIcon`, `StatSpeedIcon`, `UpgradeArrowIcon`, `SellIcon`
  - `src/ui/screens/home/terrainBaker.ts`: `drawNaturalBrook`
- **의존성·CSS 점검**: `npx --yes knip` 기준 미사용 `package.json` 의존성 0건, 미사용 CSS 파일 0건.
- **보존 확인**: `MiniStageCanvas.tsx`(`stage-animation.test.ts`), `AudioProvider.tsx`(`audio-provider.test.ts`), v1 경로 코드, `?perf=1` 계측 도구 보존.

### 5.2 C5 임시·일회용 파일 정리 (`39401e3b`, 총 197줄 삭제)

- **삭제 스크립트 (2개)**: `tools/r6/map/make_review_v9.py`(134줄), `tools/r6/map/make_review_v10.py`(63줄) — `package.json`·문서·위키·다른 스크립트 어디에서도 참조 없음.
- **`.gitignore` 보강**: `*.bak`, `*.orig`, `*.tmp`, `*.swp` 패턴 추가.
- 추적 중인 `*.log`·`.DS_Store`·잠금/백업 파일은 0건이었고 보호 경로(`docs/**`·`asset-source/**`·`content-source/**`·`vocabulary_td_prd_*.md`)는 건드리지 않았다.

---

## 6. C10 낡은 E2E 기대값 및 W20 콘솔 404 2건 조사 결과 (`d4df99dd`)

| 대상 | 현상 (WP-B 보고) | 근거 커밋 (의도된 제품 변경) | 조치 |
| --- | --- | --- | --- |
| `tests/e2e/r6-battlefield.spec.ts` (328행 등) | `r6.atlas.g2-walker!walker.webp` 기대값 `false` | `23922abc`·`0bee36a3`(전 종족 3D 전환 후 웨이브가 3D 전용이면 Spine `walker.atlas` 건너뜀), `ef2c7d59`(`r6.ground.alt` 비동기 스왑), `5e0e78ad`(밀도별 `rail-bodies.2x/.3x`), `2463127a`(체급 정규화 맨 윗줄 `s01` `topFit` 보정) | 3D 텍스처 `r6.m3d.*` 실존 + `/walker.atlas` 0건 요청 + 3D `walk.*` 프레임 변화 검증, `r6.ground`·`r6.ground.alt` 및 `topFit` 정확 수식 반영 |
| `tests/e2e/r6-battlefield.spec.ts` (492행) | 빈 설치 칸 호버 밝기 차 `99` vs `> 200` | `5b489c76`(`PadBeacons` 빈 설치 칸 기본 테두리를 어두운 선에서 금빛 `0xffcf5a`로, 호버를 백색 `0xffffff`로 변경) | 기본 상태에서 백색 화소 0건, 호버 시 백색 화소 생성·RGB 합 차 ≥ 60·청색 채널 차 ≥ 60, 이탈 시 원복 검증 |
| `tests/e2e/r6-vfx.spec.ts` (417행) | 기대색 `rgb(133, 78, 5)` vs 실제 `rgb(138, 83, 7)` | `5583ccea`(V9.2 대비 조정에서 `QuestionPanel.module.css` `--quiz-amber`를 `#8A5307` = `rgb(138, 83, 7)`로 변경) | 기대 색상을 `rgb(138, 83, 7)`로 갱신 |
| `tests/e2e/r6-perf.spec.ts` (114행, `가벼운 화면`) | `frame.width` 기대 `192` vs 실제 `178` | `05d1dee3`(1x 타이트 크롭 `192→89` + 30초 LRU 유예), `ef2c7d59`(화질 강등 시 타워 1x 강하 제거·Q3 캔버스 `0.75×dpr` 상한), `5e0e78ad`·`e8032bc4`(3x 밀도), `5352282d`(트림 아틀라스 `realWidth=267` vs `width=174`) | `1440×900` DPR 2에서 `178(.2x)` → `267(.3x, realWidth)` → Q3 `178(.2x)` 전환 및 30초 LRU 만료 후 `.3x` 축출 검증 |
| `tests/e2e/r6-perf.spec.ts` (W20 통주 404 2건) | 콘솔에 404 2건, URL 미기록 | `vite.config.ts`의 `/__audio` 미들웨어가 저장소 루트 `.local-audio/dist/bgm`을 서빙(gitignored). worktree에는 `.local-audio/`가 없어 개발 서버가 `/__audio/amb_birds.ogg`·`/__audio/bgm_meadow_act1.ogg` 2건에 404를 반환하고 `BgmStreamer`가 합성 폴백(`synth_fallback`)으로 정상 동작 | 실제 운영 자산 누락 버그가 아님을 확인. `r6-perf.spec.ts`에 `page.on('response')` HTTP 4xx/5xx URL 로깅(`httpErrors`)을 추가해 향후 즉시 특정 가능하도록 보강 |

---

## 7. 화면 동일성 및 동작 검증

- **C2 PNG**: 7장 모두 `magick compare -channel RGBA -metric AE`로 알파 포함 **0화소 차이(100% 화소 동일)** 확인.
- **C0 난이도 표기**: `tests/unit/guide.test.ts`에서 4개 난이도 전체의 홈 표기(`difficultyReadout`)가 `getR6Battle().balance` 및 v1 `BALANCE` 경로와 100% 일치하고 `correctGoldAt` 순수 이동 결과가 동일함을 검증.
- **C8 홈 캔버스**: `HomeDioramaCanvas`·`AtelierBackdropCanvas` 모두 화면 가시 상태에서 기존과 동일한 프레임 루프·오프스크린 마스크 크기(240×410)와 픽셀 조합을 유지하며, 비가시/화면 밖/모션 축소 시에만 rAF를 정지한다(`home-diorama-engine.test.ts` 6/6 통과 및 `home.spec.ts` 통과).
- **C1/C4/C10 전장·연출**: `r6-battlefield.spec.ts`·`r6-vfx.spec.ts`·`r6-perf.spec.ts --grep "가벼운 화면"` 및 자산·콘텐츠 단위 시험 전수 통과로 화면·동작 동일성 확인.

---

## 8. 실행한 검사 및 결과

| 검사 | 실행 여부 | 결과 |
| --- | --- | --- |
| `npm run typecheck` (`tsconfig.json`, `tsconfig.test.json`, `server/tsconfig.json`) | 실행 | **통과 (0 오류)** |
| `npm run lint` (`eslint .`) | 실행 | **통과 (0 오류, 0 경고)** |
| `npm run verify` (`resource-guard --profile test`, vitest `--maxWorkers=1`) | 실행 | **통과**: 단위 시험 **144/144 파일 · 2,079/2,079 통과**, `validate:plan` **49/49 통과**(로컬 링크 131건), `validate:content` **601/601 통과**, `wiki:lint` 통과 |
| `npm run build` (`resource-guard --profile build`) | 실행 | **통과** (1.85초, `dist/` 1,827개 파일 390.64 MiB, 홈 즉시 적재 JS 653,737 B / gzip 194,131 B) |
| `npm run wiki:sync` → `npm run wiki:check` (`sync --check` + `lint --strict`) | 실행 | **통과 (0 오류)** |
| E2E `r6-perf.spec.ts --grep "가벼운 화면"` (C10 검증) | 실행 | **1/1 통과** |
| 대표 E2E 5종 (`home`, `play`, `content-loading`, `r6-battlefield`, `r6-vfx`, `--workers=1 --retries=0`) | 실행 | **41/41 통과** (3.7분, `content-loading` 3 · `home` 7 · `play` 22 · `r6-battlefield` 5 · `r6-vfx` 4) |
| `npm run test:server` | **미실행** | `server/**`·`src/persistence/**`·`src/contracts/lobby.ts` 미수정(작업 범위 밖) |
| W20 15분 완주 (`npm run test:r6-perf -- --grep 'CPU 6배 · W1~W20'`) | **미실행** | WP-B 완료 시점 1회 실측 완료(W20/20 완주, 평균 57.16 fps, 자동 정지 0회) 재사용; WP-C에서는 전투 핫패스 코드 미변경 |

---

## 9. 막힘·건너뛴 항목 및 다음 작업 제안

- **건너뛴 항목 / 제약**:
  - `npx --yes oxipng`: Apple Silicon macOS에서 x86_64 바이너리(`EBADARCH -86`)로 실행 불가 → ImageMagick 무손실 재압축 + `RGBA_AE=0` 전수 검증으로 대체 달성.
  - `C0` 목표 ~620 KB 대비 653.7 KB(+33.7 KB): 금지 범위인 `src/contracts/lobby.ts` → `src/contracts/balance.ts`(zod 107.3 KB)와 `balanceSession.ts`가 공유하는 `balance.v2.json`(13.8 KB) 때문.
  - `RunController` 스냅샷 재사용: 상태 작성자 불변식 보호 지침에 따라 적용하지 않음.
- **다음 작업 제안**:
  1. **`contracts/lobby.ts`의 밸런스 ID 분리**: 추후 서버·계약 포함 PR에서 `src/contracts/lobby.ts`가 `src/contracts/balance.ts` 대신 경량 `src/contracts/balanceIds.ts`만 참조하도록 바꾸면 홈 즉시 적재에서 `balance-*.js`(107.3 KB) 상당 부분을 추가 절감할 수 있다.
  2. **C3 `monsters3d @4`·알파 압축 예산 검토**: 1 MB 초과 143개(197.67 MiB) 중 78개(111.18 MiB)가 `@4`이고, 최대 파일 `insect-boss-t4@4.webp`(2.85 MiB)에서 무손실 `ALPH` 청크가 약 30.4%(908 KB)를 차지한다. 보스/대형 3D 시트의 `@4` 해상도 상한 또는 `-alpha_q` 유손실 알파(예: 90~95) 화질 검수 후 재패킹 시 배포 용량과 고DPR VRAM을 크게 줄일 수 있다(별도 미술 검수·매니페스트 해시 갱신 필요).
  3. **`RunController.ts` 스냅샷 할당 절감**: WP-B V8 힙 프로파일 기준 비-React 최대 할당원(`72~133 KB/10초`)이다. 불변식·단위 시험을 강화한 별도 작업에서 정적/미변경 하위 객체 참조 재사용을 검토할 가치가 있다.
  4. **Worktree E2E 오디오 경로**: git worktree에서 W20 등 오디오 스트리머가 동작하는 E2E를 404 없이 돌리려면 `AUDIO_LOCAL_DIR=<메인 체크아웃>/.local-audio/dist/bgm` 환경 변수 또는 심볼릭 링크를 사용한다.
