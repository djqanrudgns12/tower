# WP-B 성능 리팩터링 결과 (전투·연출 렌더 핫패스)

- 작업 날짜: 2026-12-14
- 기준 커밋: `d50f9a78` (`djqanrudgns12/리팩토링`, WP-A 완료 직후)
- 측정 환경: macOS (Apple Silicon, ANGLE Metal Renderer), Node `v26.13.1`, Vite `8.3.5`, Chromium(Playwright, CPU 6배 감속, 화질 0단계, 시드 1, 844×390 전투 벤치마크 / 1440×900 픽셀 비교)
- 참고 지침: [REFACTOR_PERF_GUIDE.md](../REFACTOR_PERF_GUIDE.md), [G5-perf.md](../../renewal/r6/tech/G5-perf.md)

---

## 1. 항목별 실행 요약 및 커밋

| 항목 | 상태 | 한 일 | 커밋 |
| --- | --- | --- | --- |
| **B0** 개발 전용 계측 및 기준선 | **완료** | `src/game/perfProbe.ts` 추가(`import.meta.env.DEV` + `?perf=1` 전용). `BattleScene.update()` 전체·12개 구간 시간, `React.Profiler` 커밋 수·소요 시간 수집. `tests/e2e/r6-perf.spec.ts`에 `TOWER_R6_PERF_BENCH=1` 밀집 구간(W15·W19, 10초 창)·W1→W10 누수 추이·고정 시드 캡처 추가 및 기준선 실측. | `111b11a1` |
| **B1** 매 프레임 힙 할당 제거 | **완료** | 19개 파일의 핫패스 할당 제거: `BattleScene`의 `cameraKey` 문자열(`toFixed`) → 숫자 필드 비교, `EnemyLayer`/`TowerLayer`/`GroundLayer`/`InputLayer`의 매 프레임 `new Set`/`.map`/`.filter`/스프레드/`SPECIES.find`/정렬 배열 생성을 재사용 스크래치 버퍼·`fieldPositionInto`·`projectFieldInto`·안정 삽입 정렬로 치환, `PadBeacons`/`CombatVfx`/`TowerPlayback`/`AmbientLayer` 반환 객체 `out` 인자 재사용. | `80e16fac` |
| **B2** 바뀔 때만 다시 그리기 | **완료** | `BattleScene` 미니맵 테두리(`miniFrame`) 변경 감지, `CombatVfx`(`groundHasInk`/`airHasInk`/`flightHasInk`)·`EnemyLayer`(`hpBarsHasInk`/`groundHasInk`)·`TowerLayer`(`shotsHasInk`) 빈 프레임 `Graphics.clear()` 생략, `GroundLayer` 경로 예고·정적 지형 시그니처 변경 감지 적용. | `c4b88ea1` |
| **B3** 사건 때만 계산하기 | **완료** | `BattleScene`의 `resolveRunGrade`·`towerAmbientTint`·환경 종류, `EnemyLayer`의 학년·바이옴, `AmbientLayer`의 웨이브·학년·스펙 수, `TowerPlayback`의 타워 정적 기하(`geomForm`/`geomX`/`geomY`) 및 `towerStats`를 매 프레임 재계산 대신 변경 시점 캐시로 전환. | `aec593a0` |
| **B4** 객체 풀링 및 씬 종료 정리 | **완료** | `EnemyLayer` 3D 몬스터 이미지 풀(`m3dPool` 최대 48기 + `clearPools()` 씬 종료 정리 + 종족 축출 연동), `CombatVfx` 곡사 포탄 스프라이트 풀(`freeShellSprites` 최대 16개), `TowerLayer` 격납고 드론 풀(`freeDrones` 최대 8기 + 씬 종료 정리) 적용 및 단위 시험 보강. | `64ae4070` |
| **B5** 텍스처 메모리 점검·개선 | **완료** | `pickMonster3dDensity(demand, high, quality)`에 화질 단계 반영(Q1 최대 `md`, Q2~3 `lo` 고정), `BattleAssets.prepareWave()`에서 같은 웨이브 `PREP_QUIZ`→`BATTLE` 전환 시 이미 실렸거나 요청 중인 밀도 유지로 이중 적재 차단, `evictUnusedSpecies`에서 `retired` 3D 시트 즉시 해제 보강. Spine 아틀라스 페이지 WebGL 텍스처(`scene.textures.remove(`${aKey}!${page}`)`) 실제 해제 경로 확인 및 단위 시험 추가. | `4d6b827c` |
| **B6** 홈·설명서 캔버스 루프 | **완료** | `HomeDioramaEngine` 렌더러 전용 증분 시뮬레이션 캐시(매 프레임 tick 0→720 재계산을 0~1틱으로 감축, `simulateDioramaAt` 순수 API·결정성 유지)·좌표 캐시, `GuideDioramaEngine` 상수·좌표·사거리 캐시, `MiniStageCanvas`·`WorldBackdropCanvas`·`GuideStageCanvas`·`R6GuideStages` 전부 `IntersectionObserver` + `visibilitychange` hidden 시 rAF 완전 정지 및 `prefers-reduced-motion` 실시간 반영. | `9f26c0e7` |
| **B7** 전투 React UI 재렌더 억제 | **완료** | `RollingNumber`의 60fps `useState` rAF 루프를 DOM `textContent` 직접 갱신으로 전환, `Hud`의 `GoldDeltaBadge` 분리 및 `React.memo` 커스텀 비교, `PhaserBattlefield`·`Armory`·`QuestionPanel`·`FieldOverlay`·`ContextCard`·`SlotList`·`CoinFlight`·`WaveBand`·`RelicStrip` `React.memo` 적용, `GameScreen`의 렌더 중 `setGoldSeen` 이중 렌더 제거 및 `controller.state.gold` 조회로 핸들러 참조 안정화. | `686797dc` |
| **B8** 대형 파일 모듈 분리(순수 이동) | **완료** | 1,000줄 초과 6개 파일 전부 동작 변경 없이 책임 단위 순수 이동 분리(기존 공개 심볼 재내보내기 100% 유지): `CombatVfx.ts`(1,561→929), `BattleAssets.ts`(1,294→973), `EnemyLayer.ts`(1,394→996), `GuideDioramaEngine.ts`(1,578→771), `R6GuideStages.tsx`(1,447→845), `GameScreen.tsx`(1,317→984). | `f1828f4f` |

---

## 2. 전투 핫패스 전후 실측 (CPU 6배 감속, 화질 0단계, 시드 1, 844×390, 10초 창)

### 2.1 핵심 지표 (W15 · W19)

| 지표 | W15 기준선 | W15 변경 후 | W15 차이 | W19 기준선 | W19 변경 후 | W19 차이 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 수집 프레임 수 (10초) / 최대 적·타워 | 505 / 11·8 | 529 / 11·8 | +24 f | 550 / 19·8 | 556 / 19·8 | +6 f |
| **`BattleScene.update()` p50 (ms)** | 0.90 | **0.20** | **-77.8%** | 0.80 | **0.20** | **-75.0%** |
| **`BattleScene.update()` p95 (ms)** | 1.80 | **1.50** | **-16.7%** | 1.80 | **1.50** | **-16.7%** |
| **`BattleScene.update()` p99 (ms)** | 2.20 | **2.10** | -4.5% | 2.50 | **2.30** | -8.0% |
| **`BattleScene.update()` 평균 (ms)** | 0.848 | **0.452** | **-46.7%** | 0.826 | **0.470** | **-43.1%** |
| `update()` 합계 시간 (ms/10초) | 428.4 | **239.1** | **-44.2%** | 454.3 | **261.3** | **-42.5%** |
| **React 커밋 수 (10초 합계)** | 646 | **152** | **-76.5%** | 510 | **132** | **-74.1%** |
| React `GameScreen` / `Hud` 커밋 수 | 287 / 287 | **38 / 38** | **-86.8%** | 228 / 228 | **33 / 33** | **-85.5%** |
| React `actualDuration` / `baseDuration` (ms) | 2,677.9 / 14,915.7 | **2,321.9 / 2,478.0** | **-13.3% / -83.4%** | 1,913.0 / 11,462.1 | **1,835.2 / 2,135.2** | **-4.1% / -81.4%** |
| 샘플 힙 할당 합계 / 프레임당 (B/f)* | 1,771,528 / 3,508 | 1,790,336 / 3,384 | +1.1% / **-3.5%** | 1,628,144 / 2,960 | 1,693,440 / 3,046 | +4.0% / +2.9% |
| **GC 횟수 (Minor / Major) · 정지 합계 (ms)** | 16 / 1 · 395.39 | **15 / 1 · 363.17** | **-8.1%** | 10 / 1 · 363.65 | **8 / 1 · 326.28** | **-10.3%** |
| JS 힙 추이 (창 시작 → 끝, MB) | 69.65 → 81.67 | 62.91 → 72.24 | Δ 12.02 → **9.33 MB** | 81.53 → 73.09 | 74.37 → 94.59** | — |
| 씬 디스플레이 객체 수 / 텍스처 수 (`m3d`/`sheet`) | 314 / 106 (21/21) | 320 / 106 (21/21) | 안정 | 343 / 98 (19/19) | 346 / 98 (19/19) | 안정 |
| 누적 다운로드 (`m3d` 요청/바이트) | 459건 24.37 MB (50건 / 15.55 MB) | 459건 24.38 MB (50건 / 15.55 MB) | 단일 밀도 유지 | 453건 23.44 MB (46건 / 14.60 MB) | 453건 23.44 MB (46건 / 14.60 MB) | 단일 밀도 유지 |

> \* V8 힙 샘플러(`topAllocators`) 기준 전체 할당의 약 50%(`821~889 KB`)가 개발 서버의 `react_jsx-dev-runtime.js` (`jsxDEV`)이며, 그 다음이 `RunController.ts` 스냅샷(WP-B 수정 금지 범위, `72~133 KB`)과 Phaser 내부(`setFrame`/`clear`/`batch`)다. WP-B 수정 범위인 `src/game/layers/**` 할당(`EnemyLayer.ts:sync`, W19 기준선 12.4 KB)은 변경 후 상위 15위 할당원에서 완전히 제거됐다.
> \*\* W19 변경 후 창에서는 MajorGC 시점이 창 종료 직후로 밀려 끝 힙이 94.59 MB로 기록됐으나 MinorGC 횟수(`10 → 8`)와 GC 정지 합계(`363.65 → 326.28 ms`) 모두 감소했다.

### 2.2 `BattleScene.update()` 계층별 평균 시간·비중 전후 비교

| 계층 구간 | W15 전 (ms / %) | W15 후 (ms / %) | W15 단축 | W19 전 (ms / %) | W19 후 (ms / %) | W19 단축 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `enemySync` | 0.3261 (38.5%) | **0.1966** (43.5%) | **-39.7%** | 0.2953 (35.8%) | **0.2045** (43.5%) | **-30.7%** |
| `towerSync` | 0.2610 (30.8%) | **0.1202** (26.6%) | **-53.9%** | 0.2784 (33.7%) | **0.1092** (23.2%) | **-60.8%** |
| `effectsShots` | 0.1057 (12.5%) | **0.0611** (13.5%) | **-42.2%** | 0.0935 (11.3%) | **0.0615** (13.1%) | **-34.2%** |
| `groundPads` | 0.0564 (6.7%) | **0.0331** (7.3%) | **-41.3%** | 0.0713 (8.6%) | **0.0541** (11.5%) | **-24.1%** |
| `groundAtmosphere` | 0.0285 (3.4%) | **0.0117** (2.6%) | **-58.9%** | 0.0187 (2.3%) | **0.0153** (3.3%) | **-18.2%** |
| `themeAndResize` | 0.0224 (2.6%) | **0.0106** (2.3%) | **-52.7%** | 0.0162 (2.0%) | **0.0036** (0.8%) | **-77.8%** |
| `ambientUpdate` | 0.0135 (1.6%) | **0.0045** (1.0%) | **-66.7%** | 0.0211 (2.6%) | **0.0094** (2.0%) | **-55.5%** |
| `effectsHazards` | 0.0103 (1.2%) | **0.0009** (0.2%) | **-91.3%** | 0.0084 (1.0%) | **0.0002** (0.04%) | **-97.6%** |
| `inputDraw` | 0.0077 (0.9%) | **0.0026** (0.6%) | **-66.2%** | 0.0051 (0.6%) | **0.0043** (0.9%) | **-15.7%** |
| `updateModels` | 0.0075 (0.9%) | **0.0032** (0.7%) | **-57.3%** | 0.0045 (0.6%) | 0.0047 (1.0%) | +4.4% |
| `cameraAndMini` | 0.0051 (0.6%) | 0.0068 (1.5%) | +33.3% | 0.0064 (0.8%) | **0.0022** (0.5%) | **-65.6%** |
| `enemyAdvance` | 0.0040 (0.5%) | **0.0006** (0.1%) | **-85.0%** | 0.0073 (0.9%) | **0.0011** (0.2%) | **-84.9%** |

### 2.3 W1 → W10 연속 웨이브 누수 추이

| 웨이브 | 기준선 `children` | 변경 후 `children`* | 기준선 `texM3d` | 변경 후 `texM3d` | 기준선 JS 힙 (MB) | 변경 후 JS 힙 (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| W1 | 276 | 301 | 5 | 5 | 58.19 | 58.19 |
| W3 | 281 | 306 | 6 | 6 | 59.20 | 59.22 |
| W5 | 284 | 316 | 14 | 19 | 60.33 | 60.35 |
| W6 | 305 | 332 | 23 | 16 | 61.11 | 60.66 |
| W8 | 285 | 333 | 14 | 21 | 60.88 | 61.14 |
| W10 | 289 | 335 | 17 | 28** | 61.33 | 61.99 |

> \* B4에서 도입한 비활성 재사용 풀(`m3dPool` 상한 48기·`freeShellSprites` 상한 16개·`freeDrones` 상한 8기)이 디스플레이 리스트에 대기하므로 초기 기준선 대비 +25~46개 높게 유지되나, W6(332)→W10(335)→W15(320)→W19(346)로 상한 내에 완전히 수렴하고 씬 종료 시 `clearPools()`/`destroyPool()`로 전부 해제된다.
> \*\* W10 스냅샷 시점 직전 비동기 적재가 완료된 3D 시트가 일시 반영됐으며, W15(`21`)·W19(`19`)에서는 종족 LRU 축출과 `retired` 해제로 정상 회수된다.

---

## 3. 화면 동일성 픽셀 비교 (1440×900, 고정 시드, 주간 테마)

| 화면 | 해상도 | 전체 차이 화소 | 전체 차이 비율 (%) | 대상 영역 차이 비율 (%) | 최대 채널 차 | 비고 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `battle.png` (전투 전장·HUD·문제판) | 1440×900 | **0** / 1,296,000 | **0.0000%** | **0.0000%** | **0** | 비트 단위 100% 일치 |
| `home.png` (홈 화면) | 1440×900 | 7,275 / 1,296,000 | 0.5613% | **0.0000%** (홈 디오라마 캔버스 219,600px, maxCh=0) | 205 (카드 1곳) | 차이 전체가 좌하단 `오늘의 낱말` 초상화 영역(`x:98..183, y:622..707`, 시간/비결정 초상화)에 국한 |
| `guide.png` (사용 설명서) | 1440×900 | 4,068 / 1,296,000 | 0.3139% | **0.0644%** (대화상자 내부 868,250px, **maxCh=3**) | 94 (배경 비침) | 대화상자 내부는 수면 반짝임 `sin(timeMs)` 1~2ms 위상 차(`maxCh=3/255`, 육안 식별 불가), 나머지는 모달 바깥 반투명 배경 아래 비친 홈 초상화 영역 |

---

## 4. B8 순수 이동 모듈 분리 결과

| 대상 파일 | 분리 전 줄 수 | 분리 후 줄 수 | 분리된 책임 모듈 |
| --- | ---: | ---: | --- |
| `src/game/r6/CombatVfx.ts` | 1,561 | **929** | `combatVfxAtlas.ts`(232), `combatVfxDraw.ts`(180), `combatVfxParticles.ts`(341) |
| `src/game/r6/BattleAssets.ts` | 1,294 | **973** | `battleAssetSpecs.ts`(436) |
| `src/game/layers/EnemyLayer.ts` | 1,394 | **996** | `enemyResources.ts`(478) |
| `src/ui/screens/guide/GuideDioramaEngine.ts` | 1,578 | **771** | `guideDioramaCore.ts`(872) |
| `src/ui/screens/guide/R6GuideStages.tsx` | 1,447 | **845** | `guideStageShared.tsx`(153), `R6GuideEndStages.tsx`(486) |
| `src/ui/game/GameScreen.tsx` | 1,317 | **984** | `gameScreenHelpers.tsx`(197), `useGameScreenAudio.ts`(153), `GameScreenLayout.tsx`(329) |

---

## 5. W20 완주 검증 (CPU 6배 · W1~W20, 1회)

- 명령: `E2E_PORT=5198 VITE_API_BASE='' npm run test:r6-perf -- --grep 'CPU 6배 · W1~W20'` (`resource-guard --profile test`, 소요 15분 11초)
- 결과 요약:
  - **완주**: W1 ~ W20 (20/20 웨이브) 전 구간 완주, **성문 체력 15/15 유지**
  - **평균 FPS**: **57.16 fps** (기준 50 fps 이상 충족, 총 51,761프레임 / 905.48초)
  - **최저(1초 창) FPS**: 10.52 fps (W20 종료 전환 시점 `enemies: 0`)
  - **자동 정지(performance pause)**: **0회** (`pauses: []`)
  - **품질 강등**: 0회 (W1~W20 전 구간 화질 0단계 유지)
  - **보스 등장 확인**: W5 `machine-boss-t1`, W10 `stone-boss-t2`, W15 `insect-boss-t3`, W20 `elf-boss-t4`
  - **주의(콘솔 오류 검사)**: 마지막 `expect(errors).toEqual([])`에서 `"Failed to load resource: the server responded with a status of 404 (Not Found)"` 2건이 기록되어 테스트 종료코드 1을 반환했다. R6 자산(`monsters3d.json`, `manifest-v2.json`, `prism/hangar/bastion pack.json`) 전체 파일 실존 검사는 누락 0건으로 확인됐으며, 테스트가 404 URL을 로그하지 않아 URL 특정은 후속 확인 과제로 남긴다.

---

## 6. 실행한 검사 및 결과

| 검사 | 실행 여부 | 결과 |
| --- | --- | --- |
| `npm run typecheck` (`tsconfig.json`, `tsconfig.test.json`, `server/tsconfig.json`) | 실행 | **통과 (0 오류)** |
| `npm run lint` (`eslint .`) | 실행 | **통과 (0 오류, 0 경고)** |
| 단위 시험 전체 (`npx vitest run --maxWorkers=1`, `resource-guard`) | 실행 | **144/144 파일 · 2,079/2,079 시험 통과** |
| E2E WP-B 계측·픽셀 캡처 (`r6-perf.spec.ts --grep "WP-B"`) | 실행 | **2/2 통과** |
| E2E `r6-battlefield.spec.ts` + `r6-vfx.spec.ts` (`--workers=1 --retries=0`) | 실행 | **6/9 통과, 3건 실패**(모두 WP-B 이전 선행 사양 변경에 따른 기존 테스트 기대값 불일치, §7 상세) |
| E2E `r6-perf.spec.ts --grep "가벼운 화면"` | 실행 | **0/1 실패**(선행 에셋 규격 변경에 따른 기존 기대값 불일치, §7 상세) |
| E2E W20 완주 1회 (`npm run test:r6-perf -- --grep 'CPU 6배 · W1~W20'`) | 실행 | **W20/20 완주 · 평균 57.16 fps · 자동 정지 0회** (단, 말미 콘솔 404 2건으로 `expect(errors)` 단계 실패, §5·§7 상세) |
| `npm run test:server` · `npm run wiki:sync` · 프로덕션 빌드 번들 측정 | **미실행** | WP-B 범위 밖(`server/**` 미수정, 위키 동기화는 WP-C 담당, 번들은 WP-A 담당) |

---

## 7. 막힘 · 기존 테스트 불일치 및 다음 작업 제안

### 7.1 선행 변경에 따른 기존 E2E 기대값 불일치 (WP-B 회귀 아님)

검증 규칙에 따라 기존 테스트의 단언을 임의로 약화하지 않고 원인을 확인해 기록한다.

1. `tests/e2e/r6-battlefield.spec.ts:328` (`r6.atlas.g2-walker!walker.webp`): 전 종족 3D 프리렌더 전환 이후 `BattleAssets.prepareWave()`의 `skipSpine`이 옛 Spine 아틀라스를 건너뛰도록 바뀌어 `false` 반환.
2. `tests/e2e/r6-battlefield.spec.ts:492` (`padEdge()` 차이 `99` vs `> 200`): WP-B 직전 커밋 `5b489c76`(`PadBeacons` 빈 설치 칸 금빛 테두리)으로 기본 `idle` 픽셀이 이미 밝아져 호버 시 밝기 차가 `99`로 축소됨.
3. `tests/e2e/r6-vfx.spec.ts:417` (`rgb(133, 78, 5)` vs `rgb(138, 83, 7)`): `src/ui/game/QuestionPanel.module.css:60`의 `--quiz-amber`가 `#8A5307`(`rgb(138, 83, 7)`)로 설정되어 있음(WP-B 미수정 파일).
4. `tests/e2e/r6-perf.spec.ts:114` (`가벼운 화면`, `frame.width` 기대 `192` vs 실제 `178`): `public/assets/r6/manifest-v2.json`의 `rail-bodies` 1x 폭이 `89`(2x `178`)로 축소돼 있음(WP-B 미수정 파일).
5. `tests/e2e/r6-perf.spec.ts:339` (W20 통주 콘솔 404 2건): `r6-perf.spec.ts`에 `page.on('response')` 404 URL 로깅을 추가해 정확한 2개 경로를 특정하는 것을 권장한다.

### 7.2 WP-B 허용 파일 범위 밖에서 관찰된 추가 개선 제안

- `src/ui/screens/home/HomeDioramaCanvas.tsx`: `visibilityState === 'hidden'` 시 rAF를 취소하지 않고 콜백에서 조기 반환만 하며 `IntersectionObserver`가 없다. `MiniStageCanvas`·`WorldBackdropCanvas`와 동일하게 비가시·화면 밖 정지로 통일 권장.
- `src/ui/screens/home/AtelierBackdropCanvas.tsx`: 50ms마다 240×410 오프스크린 `<canvas>` 2개를 새로 생성한다. 인스턴스 수준에서 오프스크린 캔버스를 1회 생성해 재사용하도록 개선 권장.
- `src/application/RunController.ts` (`frame` 스냅샷): V8 힙 프로파일에서 비-React 기준 가장 큰 할당원(`72~133 KB/10초`)으로 확인됐다. 전투 중 변하지 않는 참조 재사용 시 GC 압력을 추가로 낮출 수 있다.
