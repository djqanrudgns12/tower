---
id: hub-question-bank-and-cr1000
type: hub
title: "3~6학년 문제은행 및 CR-1000 공동검수"
status: active
updated: 2026-11-25
verified: { commit: "87314c5d", date: 2026-12-16 }
sources:
  - path: src/content/questions/manifest.json
    sha256: cfaecad2ebb057bbd22479ca773dfe137975bcb943624983a1c0902322f64472
  - path: src/content/gradeLoader.ts
    sha256: "3c74250818710258445f5582f0d053b6312a3a897a1e9174550346e0691c7729"
  - path: tools/build-bank.mjs
    sha256: "2d93c6ccc2c6de30eb4d90a9d64c22d6574618cc01e4b2d584916fde3d61e5fb"
  - path: tools/build-question-keys.mjs
    sha256: e1a6d318c957ea425c719f5b7e29e3497edb32dc710540715989aab8f71018a3
  - path: tools/content/gradeSharing.ts
    sha256: "41e7a7accbb709f6ca5722eef56db6b10910818ff0d8dea1d0031bf8ab49f37e"
  - path: tools/orchestrate/commit-lock.mjs
    sha256: "3ce38fe7285aeced31c99ab25d2757bce61f0cdc77f64731af460c4b1a43707a"
  - path: docs/CR1000_HANDOFF.md
    sha256: c3c01581eceead622afc236790d68ce0c3f6f600317b819d9f549176dbb1707c
  - path: docs/CR1000_REVIEW_POLICY.md
    sha256: "74e68ba1f4f4cbeefa6e23e6032aaad1830f3c9434d192e9646cb9fafdbfa68f"
---

# 3~6학년 문제은행 및 CR-1000 공동검수 (`question-bank-and-cr1000`)

출제 문항은 어휘 정확성·교육과정 적합성·복수 정답 방지를 위해 **다중 모델 블라인드 공동검수(CR-1000)**를 통과한 승인 문항만 공개 은행(`src/content/questions/grade<N>.json`)에 수록된다. R6 대개편에서도 **문제은행·문항 흐름·정답 보상 구조는 그대로 유지**하며, 3~6학년 각각 자기 학년 공개 은행을 초원 고원(`garden_u`) 맵과 조합해 사용한다. 실시간 학년별 문항 수와 판(`bankVersion`)은 [contracts.md](../contracts.md) 및 `npm run wiki:query -- --bank`로 확인한다.

## 1. 공개 문제은행 구조와 학년 띠 공유

- **현행 규모** ([manifest.json](../../src/content/questions/manifest.json)):
  - 3학년(`1,140`) · 4학년(`1,563`: 자기 `1,261`+공유 `302`) · 5학년(`1,869`: 자기 `1,508`+공유 `361`) · 6학년(`2,011`: 자기 `1,638`+공유 `373`)
  - **자기 학년 승인 합계 `5,547`문항 · 공유 포함 총 출제 풀 `6,583`문항** (연습 `4`문항, 철회 `0`건)
- **학년 띠 공유** ([gradeSharing.ts](../../tools/content/gradeSharing.ts)): 인접 하위 학년의 검증된 문항 중 난이도·어휘 수준이 적합한 문항을 상위 학년 복습 풀로 안전하게 유입해 반복 노출을 낮춘다.
- **지연 적재 및 철회 필터**: [gradeLoader.ts](../../src/content/gradeLoader.ts)가 선택한 학년 JSON만 동적 적재하며, 사후 결함 발견 시 재빌드 전에도 `src/content/retractions.json`으로 즉시 출제를 차단한다.

## 2. CR-1000 블라인드 공동검수 정책 (`DEC-09`)

- **기준 문서**: [CR1000_HANDOFF.md](../../docs/CR1000_HANDOFF.md) · [CR1000_REVIEW_POLICY.md](../../docs/CR1000_REVIEW_POLICY.md) · [CONTENT_REVIEW_PLAN.md](../../docs/CONTENT_REVIEW_PLAN.md)
- **검수 파이프라인**:
  1. 사전 근거 수집(`npm run fetch-evidence`) 및 초안 생성(`content-source/drafts/`)
  2. Argon 자체 반박 + 블라인드 입력(`npm run blind-input`) 기반 독립 모델 검토(`codex-argon-v1` 또는 `claude-argon-v1`)
  3. 해설·정답 일치 및 의미 린트([lint.ts](../../src/content/lint.ts)) 통과분에 한해 `content-source/approvals/registry.json`에 해시 고정 등록
- **주요 품질 규칙**: 반의어·유의어 문항이라도 비석 예문 빈칸에는 지문 끝 낱말이 아닌 **실제 정답 선택지**가 자연스럽게 들어가야 한다(`L-TD-004`).

## 3. `commit-lock` 원자적 반영 및 v1·v2 공용 정답 키 시드 (`L-TD-001` · `L-TD-002`)

1. **잠금 밖 수동 편집 절대 금지**:
   - `content-source/**`, `src/content/questions/**`, `server/seed/question_keys.sql`은 반드시 [commit-lock.mjs](../../tools/orchestrate/commit-lock.mjs) 잠금 안에서만 갱신한다.
   - 잠금 밖에서 일부 파일만 고치면 초안·검토 보고서·`registry.json` 해시가 어긋나 `bank-build.test`가 깨진다(과거 `wp/WP-CORE` 격리 보관 사유).
2. **은행 빌드와 시즌별 서버 정답 키·승인 조건 생성**:
   - `npm run build:bank`([build-bank.mjs](../../tools/build-bank.mjs))가 공개 은행 JSON을 다시 만들면, [build-question-keys.mjs](../../tools/build-question-keys.mjs)가 서버 재채점용 `server/seed/question_keys.sql`을 생성한다.
   - R6 대응으로 `build-question-keys.mjs`는 **v1(`balance.candidate.v0.4.json`, `1.0.0` × 학년별 맵 4종)과 v2(`balance.v2.json`, `2.0.0` × 전 학년 `prototypeMap: garden_u`)를 함께 읽어** `approved_run_conditions` 8행(시즌별 4학년)과 `run_verification_rules` 8행(시즌별 4난이도)을 출력한다. 미공개 학년만 `active=0`으로 내리고 이미 공개된 학년의 기존 승인 `bank_version`은 유지해 문항 교정 후에도 누적 랭킹·진행 중 판이 끊기지 않으며, 같은 판 번호에 다른 규칙을 덮어쓰려 하면 `NOT NULL` 제약으로 시드를 중단해 규칙 변조를 막는다.
   - 운영 반영 시에는 정적 은행 배포 전에 원격 D1에 시드를 적용한다(시즌 2 최초 반영은 [G5-server.md](../../docs/renewal/r6/tech/G5-server.md) 절차 따름, 현재 운영 미반영).

## 4. 자주 쓰는 조회 · 검증 명령

- 문제은행 현황 조회: `npm run wiki:query -- --bank`
- 문항 스키마·의미·매니페스트 검사: `npm run validate:content`
- 학년·유형·난이도 분포 점검: `node tools/content/coverage-report.mjs`
