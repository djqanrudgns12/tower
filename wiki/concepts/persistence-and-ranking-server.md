---
id: hub-persistence-and-ranking-server
type: hub
title: 로컬 저장(IndexedDB) 및 기록·랭킹 서버(Workers/D1)
status: active
updated: 2026-11-25
verified: { commit: ac1b92c9, date: 2026-12-16 }
sources:
  - path: src/persistence/reviewNote.ts
    sha256: "729abb95daffa0b758340070f97fd326647b7e00f7d23f1e0eb34734e6fcad41"
  - path: server/wrangler.toml
    sha256: "19ac31d213ff267ae88c66436144f9e51c9f56af97d091e3da8660aa16ac7087"
  - path: server/migrations/0001_init.sql
    sha256: "071a8e211e35bc76c762b12986cf7b0e8f1c5a4fb9411e2830125bf50e881cc2"
  - path: server/migrations/0004_ranking_seasons.sql
    sha256: "2bea38c01b19b172d79a76fee8ee4781306314d083519f6a1a3d86d7a5dc7b2c"
  - path: docs/renewal/r6/tech/G5-server.md
    sha256: a4dde2850b32b8b9153902259fd7a54a3d157f08e526b8e4dba0116b2a073036
  - path: docs/DEPLOY.md
    sha256: "61f127c8849cd0de66ce4023d5afba14165562228cdeabc138793ed5f0133f9b"
  - path: docs/HOSTING_IMPL_PLAN.md
    sha256: "79f1f85a62652e420cf36b3a1a0f058656fb8685fb5f179d825f5570caed6701"
---

# 로컬 저장(IndexedDB) 및 기록·랭킹 서버 (`persistence-and-ranking-server`)

학습 이력과 완주 기록은 **로컬 우선(Local-First) IndexedDB**에 즉시 보존되고, 온라인 환경에서는 **Cloudflare Workers + D1 에지 서버**가 서버 측 재채점을 거쳐 전국·학교 통합 랭킹을 집계한다. 서버 라우트 7종과 D1 테이블 12종 명세는 [contracts.md](../contracts.md)에 자동 추출된다.

## 1. 클라이언트 영속 계층 (`src/persistence/`)

- **IndexedDB 저장소** ([db.ts](../../src/persistence/db.ts)): 최고 기록, 판별 요약(`balanceVersion` 포함), 설정([settings.ts](../../src/persistence/settings.ts): `lightTheme`·`lightGraphics` 포함), 미전송 제출 큐를 영속화한다.
- **오답 노트** ([reviewNote.ts](../../src/persistence/reviewNote.ts)): 판 도중 틀렸거나 ‘모르겠어요’를 선택한 문항을 누적 기록해 홈 오답 노트에서 복습한다.
- **항상 서버 랭킹 연동 및 전 환경 등록 안정화** ([lobbyClient.ts](../../src/persistence/lobbyClient.ts), [RunController.ts](../../src/application/RunController.ts), [auth.ts](../../src/persistence/auth.ts), [uuid.ts](../../src/persistence/uuid.ts)): 동의 모달을 없애고 서버 기록 연동을 기본(Always-On)으로 통일했다. IndexedDB가 차단된 환경에서도 인메모리 대기 큐로 제출을 이어가며, 판 시작 알림(`reportRunStarted`)은 종료 직전 `ensureRunStarted`까지 유지하고 401·일시 5xx 재시도와 `generateUuidV4`/`AbortController` 구형 브라우저 폴백을 갖췄다. 홈·전체 랭킹 모두 3탭(`최고 점수`·`최고 웨이브`·`내 기록`)과 학년(`전체`·3~6학년)·난이도(`전체`·4단계) 통합 필터를 제공하며, API 오류 시 가짜 로컬 순위 대신 `remote_error`와 재시도 UI를 표시한다.

## 2. 기록·랭킹 서버 아키텍처 (`server/` · `DEC-08`)

- **단일 도메인·허용 출처 및 비밀값 분리** ([wrangler.toml](../../server/wrangler.toml)):
  - API 주소는 `https://voca-api.ssamuniverse.com` 하나뿐이며, WAF·거점 캐시 우회를 막기 위해 `workers_dev = false`로 고정한다(`L-TD-202`). `ALLOWED_ORIGINS`는 `voca.ssamuniverse.com`·`www.voca.ssamuniverse.com`·`djqanrudgns12.github.io`를 허용한다.
  - 유일한 비밀값 `PLAYER_SALT`는 기기 토큰 HMAC 서명에만 쓰며 저장소·대화·시험 코드에 절대 적지 않는다(로컬은 `server/.dev.vars`).
- **HTTP 엔드포인트 8종** ([app.ts](../../server/src/app.ts)):
  1. `GET /v1/health` (무인증, 상태 확인) · 2. `GET /v1/schools` (무인증, NEIS 학교 검색) · 3. `POST /v1/device` (익명 기기 ID·`Bearer` 토큰 발급) · 4. `POST /v1/lobby-visit` (로비 방문·접속 수, `p_kind=heartbeat`이면 게임 중·홈 대기 접속 신호로 `presence` 속도 제한 칸을 쓴다. 판 시작도 방문·접속으로 센다) · 5. `POST /v1/runs/start` (판 시작 티켓 발급) · 6. `POST /v1/runs/submit` (`question_keys` 대조 **서버 재채점 `question_regraded_combat_bounded`**) · 7. `GET /v1/leaderboard` (랭킹 조회, 거점 캐시 20초 및 제출 직후 `fresh` 우회) · 8. `GET /v1/my-runs` (내 기기 서버 제출 판 조회).
- **D1 SQLite 스키마 (12개 테이블)**: [0001_init.sql](../../server/migrations/0001_init.sql)의 `completed_runs`, `standings`, `question_keys`, `approved_run_conditions`, `run_verification_rules` 등에 `0003_school_honor.sql`, [0004_ranking_seasons.sql](../../server/migrations/0004_ranking_seasons.sql)(`ranking_seasons`), `0005_include_abandoned_runs.sql`, `0006_exclude_abandoned_runs.sql`(비정상 이탈 `ABANDON`·0웨이브 미완 판 공개 순위 제외)이 추가되었다. 매일 `19:00 UTC` Cron이 만료 행을 정리한다. 2026-12-16부터 받은 지 365일 지난 `completed_runs`도 지우고 `standings`를 다시 만든다(개인정보 처리방침 [public/privacy/index.html](../../public/privacy/index.html) 제3조, `COMPLETED_RUN_RETENTION_DAYS`, Worker 배포 뒤 적용).

## 3. 통합 랭킹 서버 및 승인 규칙

- **승인 조건·검증 규칙**: 3~6학년 공개 은행 × `2.0.0` × `garden_u` 4개 승인 조합과 4난이도 검증 규칙을 `server/seed/question_keys.sql`에 생성하며, `ranking_seasons.submissions_open`으로 버전별 신규 제출 개폐를 제어한다.
- **통합 누적 조회 (2026-12-09 개편)**: 시즌·주간 구분과 명예점(`honor_points`) 탭을 없애고 `single_score`·`best_wave` 2개 공개 탭과 `GET /v1/my-runs`로 단순화했다. `p_grade=0`(전체 학년)과 `p_difficulty=all`(전체 난이도)을 지원해 모든 활성 승인 기록(`active=1`)에서 기기별 최고 판 1건을 선출·정렬하며, 캐시 키(`/__ranking-cache/v4/`)는 `(tab, grade, difficulty, school)`로 관리한다. 구버전 Worker 과도기에는 클라이언트가 `p_difficulty=all` 422 응답 시 4난이도 병합 폴백으로 무중단 동작한다.
- **운영 반영 이력**: 2026-11-27 사용자 승인 뒤 [G5-server.md](../../docs/renewal/r6/tech/G5-server.md) 1~5단계로 운영 D1·Worker·Pages에 R6 서버를 반영했다(`1a7fe4eb`). 복구 지점과 버전 ID는 그 문서의 실행 기록에 있다.

## 4. 수정 시 필수 검증 규칙 (`AGENTS.md`)

- `server/**`, `src/persistence/**`, `src/contracts/lobby.ts` 수정 커밋 전에는 반드시 **`npm run test:server`**를 실행한다(`npm run verify`는 서버 타입 검사만 포함).
- 빠른 조회: `npm run wiki:query -- --route` · `npm run wiki:query -- --table`
