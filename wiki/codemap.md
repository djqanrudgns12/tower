---
id: wiki-codemap
type: registry
title: 모듈 코드맵
status: active
generated_by: tools/wiki/gen.mjs
---

# 모듈 코드맵 (`codemap`)

> 이 파일은 `npm run wiki:sync` (`tools/wiki/gen.mjs`)가 코드·계약 JSON·SQL에서 결정적으로 자동 생성합니다. 직접 수정하지 마세요.

## 1. ESLint 강제 계층 경계 (`eslint.config.js`)

| 대상 경로 | 가져올 수 없는 대상 (`no-restricted-imports`) |
| --- | --- |
| `src/domain/**` | `react`, `react-dom`, `phaser`, `idb`, `**/ui/**`, `**/game/**`, `**/persistence/**`, `**/application/**` |
| `src/content/**`, `src/contracts/**` | `react`, `react-dom`, `phaser`, `idb`, `**/ui/**`, `**/game/**`, `**/persistence/**` |
| `src/game/**` | `react-dom`, `idb`, `**/persistence/**`, `**/domain/run`, `**/domain/combat` |
| `src/ui/**` | `phaser`, `idb`, `**/persistence/**`, `**/domain/combat` |

## 2. 영역별 규모 요약

| 영역 | 파일 수 | 총 줄 수 | 책임 |
| --- | ---: | ---: | --- |
| `src/domain` | 22 | 3,967 | 30Hz 고정 틱 전투·경제·징집·보물·퀴즈·시드 PRNG 순수 도메인 |
| `src/contracts` | 10 | 1,696 | 밸런스·맵·문제은행·초안·로비·원화 manifest Zod 런타임 계약 |
| `src/content` | 9 | 796 | 학년별 문제은행 지연 로더·의미 검사·철회 목록 적용 |
| `src/application` | 13 | 2,221 | RunController(유일한 상태 작성자)·세션·로비·NEIS·QA 장면 상태 |
| `src/persistence` | 6 | 1,786 | IndexedDB 로컬 기록·오답 노트·기기 인증·서버 동기화 큐 |
| `src/game` | 42 | 13,103 | Phaser 4 전장 렌더러·레이어 6종·보행/자세 애니메이션·맵 지면 조립 |
| `src/ui` | 115 | 28,616 | React 19 화면(홈·새 게임·전투 HUD/카드·오답 노트·설명서·결과) 및 오디오 |
| `server/src` | 15 | 1,893 | Cloudflare Workers + D1 기기 발급·판 재채점·통합 랭킹·일일 정리 서버 |
| `tools/content & orchestrate` | 20 | 4,980 | 공개 은행 컴파일러·학년 띠 공유·CR-1000 다중 모델 공동검수 및 commit-lock |
| `tools/sim, qa & assets` | 14 | 3,621 | 밸런스 봇 시뮬레이터·관문 평가기·성능/장면 QA·WebP 알파 보존 변환기 |
| `tests/unit & e2e` | 178 | 33,031 | Vitest 단위/속성 시험 및 Playwright 실브라우저·로컬 서버 연결 시험 |

## 3. 영역별 대표 진입 모듈

### src/domain

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [src/domain/combat.ts](../src/domain/combat.ts) | 1072 | `battleTick`, `burningSpeedBP`, `burningBonusBP`, `towerSpeedBonusBP`, `chainDamage` | - |
| [src/domain/run.ts](../src/domain/run.ts) | 473 | `Command`, `CommandError`, `CommandResult`, `NewRunInput`, `streakBonusGold` | - |
| [src/domain/types.ts](../src/domain/types.ts) | 407 | `RUN_STATE_VERSION`, `RULES_VERSION`, `RunEndReason`, `Phase`, `PauseReason` | - |
| [src/domain/towers.ts](../src/domain/towers.ts) | 357 | `TowerStats`, `Effects`, `formTier`, `formBranch`, `formConfig` | - |
| [src/domain/quiz.ts](../src/domain/quiz.ts) | 254 | `RECENT_QUESTIONS`, `RECENT_SENSES`, `HELP_WINDOW`, `READING_BAND_RATIO`, `REVIEW_EVERY` | - |
| [src/domain/relics.ts](../src/domain/relics.ts) | 177 | `relicIds`, `relicDef`, `ownedRelics`, `relicBalance`, `relicContext` | - |
| [src/domain/waves.ts](../src/domain/waves.ts) | 145 | `waveCount`, `spawnIntervalMs`, `spawnIntervalTicks`, `hpBaseMilli`, `hpReferenceCount` | - |
| [src/domain/r6Mixer.ts](../src/domain/r6Mixer.ts) | 141 | `MixedEnemy`, `createWaveSequence`, `previewR6Wave` | - |

### src/contracts

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [src/contracts/balance.ts](../src/contracts/balance.ts) | 581 | `EFFECT_KEYS`, `balanceSchema`, `difficultyRulesSchema`, `relicEffectSchema`, `Balance` | - |
| [src/contracts/balanceV2.ts](../src/contracts/balanceV2.ts) | 251 | `R6_TOWERS`, `SPECIES`, `FAMILIES`, `RELICS`, `R6TowerId` | - |
| [src/contracts/lobby.ts](../src/contracts/lobby.ts) | 251 | `TelemetryStatus`, `TelemetrySnapshot`, `RANKING_TAB_IDS`, `RankingTabId`, `HOME_RANKING_TAB_IDS` | - |
| [src/contracts/questions.ts](../src/contracts/questions.ts) | 209 | `OPTION_IDS`, `OptionId`, `QUESTION_TYPES`, `QuestionType`, `DIFFICULTY_TIERS` | - |
| [src/contracts/questionDraft.ts](../src/contracts/questionDraft.ts) | 126 | `questionDraftSchema`, `draftBatchSchema`, `draftSidecarSchema`, `blindReviewSchema`, `explanationReviewSchema` | - |
| [src/contracts/levels.ts](../src/contracts/levels.ts) | 100 | `LEVEL_RUBRIC_VERSION`, `levelJudgeSchema`, `levelPrecomputedSchema`, `LEVEL_FLAGS`, `levelMergedSchema` | - |
| [src/contracts/balanceIds.ts](../src/contracts/balanceIds.ts) | 56 | `DIFFICULTY_IDS`, `ENEMY_KINDS`, `REGULAR_KINDS`, `BASE_ROLES`, `BOSS_TIERS` | 밸런스 계약의 순수 상수 ID 및 타입(zod 의존성 없음). |
| [src/contracts/tutorial.ts](../src/contracts/tutorial.ts) | 48 | `TutorialStageId`, `TutorialMode`, `TutorialStepId`, `TutorialHudMetricId`, `TutorialFinishAction` | - |

### src/content

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [src/content/lint.ts](../src/content/lint.ts) | 284 | `LintInput`, `lintQuestion`, `lintBatchStrict`, `loadOf`, `lintBatchForGrade` | - |
| [src/content/gradeLoader.ts](../src/content/gradeLoader.ts) | 150 | `GradeLoadState`, `BankLoader`, `BankValidationMode`, `GradeLoaderOptions`, `createGradeLoader` | - |
| [src/content/banks.ts](../src/content/banks.ts) | 126 | `DEFAULTS`, `PILOT_TOWERS`, `getDifficultyGate`, `DIFFICULTY_GATE`, `getRetractions` | - |
| [src/content/context.ts](../src/content/context.ts) | 108 | `PRACTICE`, `getPracticeBank`, `practiceContext`, `PRACTICE_BANK`, `FREE_PRACTICE` | - |
| [src/content/theme/index.ts](../src/content/theme/index.ts) | 54 | `loadR6Theme` | - |
| [src/content/index.ts](../src/content/index.ts) | 33 | - | 계약·문제은행·지도·전투 컨텍스트 재내보내기 배럴. |
| [src/content/balance.ts](../src/content/balance.ts) | 14 | `getBalance`, `BALANCE` | - |
| [src/content/maps.ts](../src/content/maps.ts) | 14 | `getMaps`, `MAPS` | - |

### src/application

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [src/application/lobby.ts](../src/application/lobby.ts) | 830 | `subscribeRecordSharing`, `fnv1a32`, `loadAllStudyCards`, `pickRandomInitialStudyIndex`, `selectDailySteleCards` | - |
| [src/application/RunController.ts](../src/application/RunController.ts) | 380 | `TICK_MS`, `USER_CLEARABLE`, `RunControllerOptions`, `RunSaveStatus`, `RunController` | - |
| [src/application/view.ts](../src/application/view.ts) | 190 | `QuestionView`, `TowerView`, `QuestionStakesView`, `LastCorrectReview`, `GameView` | - |
| [src/application/neis.ts](../src/application/neis.ts) | 182 | `NeisSchool`, `SearchOptions`, `searchNeisSchools` | NEIS(교육부 나이스) 오픈 API 학교 정보 연동 서비스. |
| [src/application/session.ts](../src/application/session.ts) | 168 | `StartResult`, `startNewRun`, `bestWaveOf`, `bestWaveFor`, `reviewNoteItems` | - |
| [src/application/entryUrl.ts](../src/application/entryUrl.ts) | 144 | `ParsedEntryUrl`, `parseEntrySearchParams`, `consumeEntryUrlPatch`, `buildClassroomShareUrl`, `detectInAppBrowser` | - |
| [src/application/mapPreview.ts](../src/application/mapPreview.ts) | 112 | `PREVIEW_PARAM`, `SAMPLE_TOWERS`, `MapPreviewRequest`, `parseMapPreview`, `startMapPreview` | - |
| [src/application/balanceSession.ts](../src/application/balanceSession.ts) | 66 | `LocalBalanceVersion`, `getR6Battle`, `localBalanceContext`, `localBalanceSession` | - |

### src/persistence

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [src/persistence/lobbyClient.ts](../src/persistence/lobbyClient.ts) | 948 | `subscribeRankingSync`, `isRunSyncPending`, `buildLocalRanking`, `fetchRanking`, `computeLocalPlayCounts` | - |
| [src/persistence/db.ts](../src/persistence/db.ts) | 267 | `RunRecord`, `RunAnswer`, `PendingRunSync`, `QuestionHistory`, `db` | - |
| [src/persistence/reviewNote.ts](../src/persistence/reviewNote.ts) | 218 | `REVIEW_NOTE_KEY`, `REVIEW_NOTE_MAX`, `REVIEW_GRADUATE_CLEARS`, `ReviewNoteItem`, `ReviewNote` | - |
| [src/persistence/settings.ts](../src/persistence/settings.ts) | 195 | `FontScale`, `MotionMode`, `VolumeStepBgm`, `VolumeStepSfx`, `BGM_STEPS` | - |
| [src/persistence/auth.ts](../src/persistence/auth.ts) | 135 | `ApiEnv`, `PublicRecordNotice`, `getPublicRecordNotice`, `subscribePublicRecordNotice`, `setPublicRecordNotice` | 기록·랭킹 서버(server/, Cloudflare Workers) 주소. |
| [src/persistence/uuid.ts](../src/persistence/uuid.ts) | 23 | `generateUuidV4` | let fallbackSeq = 0; |

### src/game

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [src/game/layers/EnemyLayer.ts](../src/game/layers/EnemyLayer.ts) | 996 | `EnemyLayer` | - |
| [src/game/r6/BattleAssets.ts](../src/game/r6/BattleAssets.ts) | 973 | `R6BattleAssets` | - |
| [src/game/r6/CombatVfx.ts](../src/game/r6/CombatVfx.ts) | 929 | `R6CombatVfx` | - |
| [src/game/layers/GroundLayer.ts](../src/game/layers/GroundLayer.ts) | 750 | `GroundLayer` | - |
| [src/game/layers/EffectLayer.ts](../src/game/layers/EffectLayer.ts) | 688 | `EffectLayer` | - |
| [src/game/r6/TowerPlayback.ts](../src/game/r6/TowerPlayback.ts) | 673 | `TowerIdleSpec`, `towerIdleSpec`, `EnemyPosLookup`, `R6TowerPlayback` | - |
| [src/game/r6/enemyDisplay.ts](../src/game/r6/enemyDisplay.ts) | 626 | `OutlineStyle`, `r6OutlineStyle`, `r6EnemyStridePx`, `r6WalkTimeScale`, `TurnStepResult` | - |
| [src/game/layers/TowerLayer.ts](../src/game/layers/TowerLayer.ts) | 567 | `TowerLayer` | - |

### src/ui

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [src/ui/screens/home/HomeDioramaEngine.ts](../src/ui/screens/home/HomeDioramaEngine.ts) | 1068 | `DioramaGrade`, `DioramaTowerSpec`, `PathSegment`, `DioramaStaticWorld`, `MonsterAtlasFrame` | - |
| [src/ui/game/GameScreen.tsx](../src/ui/game/GameScreen.tsx) | 1012 | `GameScreen` | - |
| [src/ui/screens/guide/guideDioramaCore.ts](../src/ui/screens/guide/guideDioramaCore.ts) | 872 | `GuideSlotInfo`, `GuidePathCellInfo`, `GuideAssets`, `GuidePlacedTower`, `GuideFlowRenderOpts` | - |
| [src/ui/audio/sound.ts](../src/ui/audio/sound.ts) | 856 | `SoundDirector` | - |
| [src/ui/screens/guide/R6GuideStages.tsx](../src/ui/screens/guide/R6GuideStages.tsx) | 844 | `R6FlowStage`, `R6QuizStage`, `R6TowerStage` | - |
| [src/ui/game/Hud.tsx](../src/ui/game/Hud.tsx) | 817 | `HudLayoutVariant`, `streakGems`, `Hud` | - |
| [src/ui/screens/guide/GuideDioramaEngine.ts](../src/ui/screens/guide/GuideDioramaEngine.ts) | 771 | `renderGuideFlowStage`, `renderGuideQuizMiniStage`, `renderGuideTowerSandbox`, `renderGuideSpeciesShowcase`, `ALL_R6_TOWER_IDS` | - |
| [src/ui/screens/home/MiniStageCanvas.tsx](../src/ui/screens/home/MiniStageCanvas.tsx) | 746 | `DemoEnemy`, `DemoProjectile`, `StageDemoSnapshot`, `sampleStageDemo`, `MiniStageCanvas` | - |

### server/src

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [server/src/handlers.ts](../server/src/handlers.ts) | 421 | `Context`, `healthCheck`, `searchSchools`, `issueDevice`, `recordLobbyVisit` | 엔드포인트 판단. |
| [server/src/store.ts](../server/src/store.ts) | 291 | `VERIFIED_LEVEL`, `RateLimit`, `DEVICE_RATE_LIMITS`, `RateAction`, `IP_RATE_LIMITS` | 요청마다 |
| [server/src/validate.ts](../server/src/validate.ts) | 234 | `MAX_ANSWERS_JSON_BYTES`, `MAX_ANSWERS`, `parseRunId`, `parseTimestamp`, `SubmitClaim` | - |
| [server/src/audio.ts](../server/src/audio.ts) | 179 | `R2Range`, `R2ObjectLike`, `R2BucketLike`, `AudioEnv`, `handleAudioRequest` | - |
| [server/src/ranking-cache.ts](../server/src/ranking-cache.ts) | 115 | `CacheLike`, `CacheScope`, `RankingCache`, `cacheSeconds` | 랭킹 응답 캐시(Workers Cache API, 거점별). |
| [server/src/app.ts](../server/src/app.ts) | 106 | `Env`, `Deps`, `handleRequest`, `runScheduledCleanup` | - |
| [server/src/http.ts](../server/src/http.ts) | 100 | `BODY_LIMIT_SMALL`, `BODY_LIMIT_SUBMIT`, `PREFLIGHT_MAX_AGE_SECONDS`, `HttpError`, `parseAllowedOrigins` | 응답 모양·CORS·요청 본문 크기 제한. |
| [server/src/graphemes.ts](../server/src/graphemes.ts) | 99 | `countGraphemes` | 사용자 인식 문자 수(UAX #29, Unicode 17.0). |

### tools/content & orchestrate

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [tools/orchestrate/review.mjs](../tools/orchestrate/review.mjs) | 705 | `resolveReviewConfig`, `assertPhaseConfig`, `existingReportArchive`, `load`, `pendingReviewFiles` | 공동검수 자동화(공동검수 절차 3~5단계, PRD §9.3). |
| [tools/orchestrate/content-loop.mjs](../tools/orchestrate/content-loop.mjs) | 678 | `acquireGateRun`, `createGateRuntime`, `gatePrimary`, `runGate`, `runProduce` | 문항 공동검수 전체 자동 루프(공동검수 절차 3~6단계, PRD §9.3). |
| [tools/orchestrate/produce.mjs](../tools/orchestrate/produce.mjs) | 451 | `load`, `selectItems`, `evidenceInput`, `prepare`, `promptFor` | S6: 검증한 새 낱말 → 근거 → Argon 초안. |
| [tools/orchestrate/revise.mjs](../tools/orchestrate/revise.mjs) | 430 | `load`, `pendingJson`, `readReviseLog`, `flagged`, `promptFor` | 공동검수 6단계 자동화: fail·uncertain을 받은 문항을 작성자(Argon)에게 돌려보내 revision을 올린다. |
| [tools/content/bankBuild.ts](../tools/content/bankBuild.ts) | 372 | `BLIND_REVIEWERS`, `MIN_PUBLISHED`, `isPractice`, `PRACTICE_SIZE`, `RULE` | - |
| [tools/orchestrate/level.mjs](../tools/orchestrate/level.mjs) | 366 | `load`, `stdictSpecialized`, `rubricText`, `promptFor`, `parseReply` | S1 수준 판정. |
| [tools/orchestrate/commit-lock.mjs](../tools/orchestrate/commit-lock.mjs) | 288 | `guardedServerTest`, `withCommitLock`, `resolveCoAuthor`, `applyStaged` | 추적 콘텐츠 쓰기·빌드·서버 시험·경로 한정 커밋을 하나의 잠금으로 묶는다. |
| [tools/orchestrate/wp.mjs](../tools/orchestrate/wp.mjs) | 275 | `loadJobs`, `loadState`, `globToRegExp`, `matchesAny`, `create` | 작업 패키지 자동 발행·수합기. |

### tools/sim, qa & assets

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [tools/sim/balanceSim.ts](../tools/sim/balanceSim.ts) | 590 | `StrategyId`, `Strategy`, `DraftPolicy`, `DRAFT_POLICIES`, `Judge` | - |
| [tools/sim/gate.ts](../tools/sim/gate.ts) | 500 | `Status`, `GateRow`, `Dataset`, `median`, `mean` | - |
| [tools/qa/states.ts](../tools/qa/states.ts) | 439 | `BuiltScene`, `SceneRequest`, `TowerSpec`, `BUILDERS`, `buildScene` | - |
| [tools/sim/bots.ts](../tools/sim/bots.ts) | 394 | `NUMERIC_LIMIT`, `CORE4`, `BotName`, `BotTuning`, `FAST_TUNING` | - |
| [tools/qa/scenes.mjs](../tools/qa/scenes.mjs) | 352 | `SCENES`, `makeMontages`, `summarize` | global window, document, getComputedStyle -- page.evaluate 안에서 도는 코드가 쓰는 브라우저 전역이다 |
| [tools/qa/lib.mjs](../tools/qa/lib.mjs) | 232 | `ROOT`, `SIZES`, `NICKNAME`, `flag`, `ensureServer` | global window, document, getComputedStyle -- page.evaluate 안에서 도는 코드가 쓰는 브라우저 전역이다 |
| [tools/sim/towerEfficiency.ts](../tools/sim/towerEfficiency.ts) | 224 | `Placement`, `Stream`, `STREAMS`, `StreamName`, `TRAIT_STREAMS` | - |
| [tools/sim/gateReport.ts](../tools/sim/gateReport.ts) | 202 | `CellReport`, `ReportData`, `reportData`, `fullReport` | - |

### tests/unit & e2e

| 파일 | 줄 수 | 주요 `export` | 상단 설명 |
| --- | ---: | --- | --- |
| [tests/unit/imageMeta.ts](../tests/unit/imageMeta.ts) | 342 | `ImageInfo`, `AlphaImage`, `readImageInfo`, `readAlphaFromBuffer`, `readAlpha` | - |
| [tests/e2e/tower-browser.ts](../tests/e2e/tower-browser.ts) | 114 | `TowerBrowserTransport`, `test` | - |
| [tests/unit/helpers.ts](../tests/unit/helpers.ts) | 86 | `THREE_TOWERS`, `newRun`, `ok`, `correctChoice`, `wrongChoice` | - |
| [tests/unit/review-core/fixtures.ts](../tests/unit/review-core/fixtures.ts) | 39 | `battleFixture`, `enemy`, `controlledFrames` | - |
