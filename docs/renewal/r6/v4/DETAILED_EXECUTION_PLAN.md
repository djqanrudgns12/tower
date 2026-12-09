# R6 V4 오디오 전면 고도화 세부 실행 계획서 (`DETAILED_EXECUTION_PLAN`) · `WP-AU-01` ~ `WP-AU-07`

- **상위 기준서**: [PRD-r6-v4-audio-craft.md](../PRD-r6-v4-audio-craft.md) (기준 커밋 `a26a9a99`)
- **연계 문서**: [PRD-r6-v2-companion.md](../PRD-r6-v2-companion.md) · [PRD-r6-v3-ui-craft.md](../PRD-r6-v3-ui-craft.md) · [배포 안내](../../../DEPLOY.md)
- **작성일**: 2026-12-09
- **범위**: 스마트 DSP 코어(`WP-AU-01`), 2슬롯 BGM 스트리머·111클립 SFX 스프라이트 로더·iOS 언락·`SoundDirector` 통합(`WP-AU-02`), Cloudflare R2 + `voca-api` 보안 스트리밍(`WP-AU-03`), 로컬 dev 미들웨어·오디오 가공/빌드/감사 도구·SW 가드(`WP-AU-04`), 전역 `AudioProvider` 승격 및 비전투/전투 통합(`WP-AU-05`~`WP-AU-06`), E2E·실기 QA·운영 배포·Phase 2 보강(`WP-AU-07`)

---

## §0. 전체 작업 패키지 의존성 흐름 & 충돌 회피 규율

```mermaid
flowchart LR
  AU1["WP-AU-01: 스마트 DSP 코어 (PRNG · 덕킹 · 밀도 제어)"] --> AU2["WP-AU-02: 2슬롯 스트리머 · 스프라이트 · SoundDirector"]
  AU2 --> AU4["WP-AU-04: Dev 미들웨어 · 빌드/감사 도구 · SW 가드"]
  AU3["WP-AU-03: Cloudflare R2 + voca-api /v1/audio/:id"] --> AU5["WP-AU-05: 전역 AudioProvider · 비전투 UI · 출처 표기"]
  AU4 --> AU5
  AU5 --> AU6["WP-AU-06: GameScreen 전투 스마트 오디오 통합"]
  AU6 --> AU7["WP-AU-07: E2E · 실기 QA · 배포 · Phase 2 보강"]
```

### 선행 조건 및 타 세션 미커밋 충돌 회피 규율 (필수 준수)
1. **0-Overlap 선행 착수 (`WP-AU-01` ~ `WP-AU-04`)**: 현재 작업 트리에 R6 V3 UI 크래프트 관련 미커밋 변경(`src/ui/App.tsx`, `src/ui/game/GameScreen.tsx`, `src/ui/screens/SettingsModal.tsx`, `src/application/session.ts` 등)이 존재한다. `WP-AU-01`~`WP-AU-04`는 신규 파일과 `src/ui/audio/*`, `server/*`, `vite.config.ts`, `public/sw.js`, `tools/audio/*`만 다루어 기존 미커밋 파일과 겹치지 않으므로 즉시 착수 가능하다.
2. **`session.ts` 충돌 원천 차단**: API/오디오 URL 해결기 로직을 `src/application/session.ts`에 넣지 않고 신규 파일 `src/application/audioEnv.ts`로 분리한다.
3. **후행 통합 격리 (`WP-AU-05` ~ `WP-AU-07`)**: `App.tsx`, `GameScreen.tsx`, `SettingsModal.tsx` 수정 및 `npm run wiki:sync`는 타 세션의 미커밋 변경이 커밋·정리된 뒤에 착수한다.
4. **단일 폴더 & 커밋 규율**: 모든 커밋은 반드시 `git commit --only -- <내 변경 경로>`로 분리하고 `git add .`, `git checkout -- .`, `git stash`를 쓰지 않는다. 공개 저장소 내 제3자 BGM 바이너리 커밋은 0건으로 유지한다.

---

## §1. `WP-AU-01` · 스마트 DSP 코어 (`prng` · `smartAudioConfig` · `ducking` · `voiceGovernor`)

1. **선행 조건 / 범위**: 없음 (기반 패키지, 타 세션 미커밋과 0-overlap) / 결정론 PRNG, 스마트 오디오 상수, Reading-First 덕킹/사이드체인 상태 계산기, 동적 보이스 밀도 제어기
2. **신규·수정 파일**:
   - **신규**:
     - `src/ui/audio/prng.ts`
     - `src/ui/audio/smartAudioConfig.ts`
     - `src/ui/audio/ducking.ts`
     - `src/ui/audio/voiceGovernor.ts`
   - **신규 단위 시험**:
     - `tests/unit/audio-ducking.test.ts`
     - `tests/unit/audio-voice-governor.test.ts`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **`src/ui/audio/prng.ts`**:
     - `AudioPrng` (32비트 LCG: `seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0`, `Math.random()` 전면 미사용).
     - `DeterministicVariationPicker`: `next(key: string, count: number): number` — 직전 재생 인덱스를 회피해 동일 변주 연속 확률 `0%` 보장.
   - **`src/ui/audio/smartAudioConfig.ts`**:
     - `docs/contracts/product.defaults.v0.5.json`의 기존 `audio` 5필드는 불변 유지하고, 스마트 파라미터(`SLIDING_WINDOW_MS = 500`, `ANTI_PUMPING_HOLD_MS = 650`, `WATCHDOG_TIMEOUT_MS = 8000`, `HYSTERESIS_MS = 800`, `MAX_PAN = 0.42`, 타워별 기본 쿨다운 `{ rail: 95, hangar: 115, prism: 130, cryo: 140, mortar: 140, bastion: 160 }`)를 순수 상수로 정의한다.
   - **`src/ui/audio/ducking.ts`**:
     - 타입 `ReadingFocusState = 'none' | 'study' | 'battle_feedback' | 'battle_quiz' | 'prep'`, `SidechainEventKind`, `ReadingFocusProfile`, `SidechainProfile`.
     - 5단계 스펙트럼 카빙 프로파일(`bgmGain`, `bgmLpfHz` `Q=0.707`, `presenceDipDb` `2600Hz Q=1.1`, `fireSfxGain`, `fireSfxLpfHz`) 및 `DuckingEnvelopeController`: `cancelAndHoldAtTime?.(now)` 선행 호출 후 `setTargetAtTime` 지수 응답($\tau_{\text{in,gain}}=0.14\text{s}, \tau_{\text{in,eq}}=0.18\text{s}$, $\tau_{\text{out,gain}}=0.42\text{s}, \tau_{\text{out,eq}}=0.48\text{s}$) + `650ms` Anti-Pumping Hold.
     - 직렬 분리 사이드체인 노드용 `SidechainMerger`: 동일 틱 중첩 시 `targetGain = Math.min(...)`, `holdUntilMs = Math.max(...)` Max-Depth Envelope 병합.
   - **`src/ui/audio/voiceGovernor.ts`**:
     - `SmartVoiceGovernor`: 64칸 `Float64Array` 원형 버퍼(500ms 윈도우)로 발사 밀도 $d$를 O(1) 추적.
     - 게인 배율 $G_{\text{fire}} = \frac{1}{\sqrt{\max(1, n_{\text{activeFire}})}} \cdot G_{\text{density}}(d)$ 및 동적 쿨다운 $\max(\text{towerBase}, \text{clamp}(80, 180, 80 + \max(0, d-4) \cdot 6.25))$. $d \ge 12$ 고밀도 시 동일 틱 신규 발사 최대 2건 제한 및 2번째 발사 `16ms` 시차 스태거.
     - `computeFireImportance`: $w_{\text{boss}}(+35) + w_{\text{weapon}}(6\times\text{idx}) + w_{\text{center}}(0..10) + w_{\text{fresh}}(+20) + w_{\text{heavy}}(+5)$ 기반 **Stable sort** (동점 시 입력 순서 보존).
     - `areaImpact` 3종(`shell` 틱 내 병합 + 90ms 글로벌, `aftershock` 120ms 병합 `0.65×`, `zone` 260ms 타워/160ms 글로벌 + `battle_quiz` 생략) 디바운서.
4. **완료 조건 (DoD)**:
   - `audio-ducking.test.ts`에서 `prep`/`battle_quiz` 2.6kHz 대역 합산 감쇠 `≥ 9 dB`, 650ms 내 연속 문항 복귀 반등 0회, Max-Depth 사이드체인 병합 검증 통과.
   - `audio-voice-governor.test.ts`에서 50발/초 × 60초 시뮬레이션 시 `effectiveMinGapMs` `80→180ms` 수렴, 동일 변주 연속 0회, `areaImpact` 중복 병합, Stable sort 보존 검증 통과.
   - `eslint src/ui/audio/` 0오류 (`Math.random`·타입 import 위반 0건).
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/audio/
   npx vitest run tests/unit/audio-ducking.test.ts tests/unit/audio-voice-governor.test.ts
   ```
6. **리스크 & 복구**: `AudioParam.cancelAndHoldAtTime`이 구형 Safari/테스트 목업에 없을 수 있으므로 반드시 optional chaining과 `cancelScheduledValues` 폴백 분기를 둔다.

---

## §2. `WP-AU-02` · 2슬롯 BGM 스트리머 · SFX 스프라이트 로더 · iOS 언락 · `SoundDirector` 통합

1. **선행 조건 / 범위**: `WP-AU-01` 완료 / BGM 29트랙 상태머신, 2슬롯 등전력 크로스페이더, 111클립 SFX 스프라이트 로더, iOS 언락기, 마스터 DSP 버스, `towerStage.weapon` 1-based 수정
2. **신규·수정 파일**:
   - **신규**:
     - `src/ui/audio/bgmManifest.ts` (Phase 1 고유 29곡 + 환경음 4종 메타·출처·`displayRule`·무음 트림 메타)
     - `src/ui/audio/bgmStreamer.ts` (Deck A/B 등전력 크로스페이드, 버닝 `1.04×` 가속 + `BurningPulseOverlay`, 8초 Watchdog)
     - `src/ui/audio/sfxSprite.ts` (`sfx-sprite.json` 파서 + 포맷 협상 + `AudioBuffer` 디코더 + v1 20종 매핑)
     - `src/ui/audio/iosUnlock.ts` (`audioSession.type='playback'`, 1샘플 버퍼 + 무음 WAV 프라이밍, Safari `interrupted` 복구)
   - **수정**:
     - `src/ui/audio/scales.ts`
     - `src/ui/audio/bgmEngine.ts` (0KB 비상 폴백도 공용 덕킹 체인 경유 + 바이옴/챕터 미세 변주 보강)
     - `src/ui/audio/sound.ts` (`SoundDirector` 통합, 마스터 DSP 그래프, `sfxFor` 확장, `towerStage.weapon` 보정)
   - **신규·기존 단위 시험**:
     - `tests/unit/sound.test.ts` (기존 테스트 100% 무회귀 유지 + `towerStage.weapon` 1-based 검증 추가)
     - `tests/unit/audio-bgm-fsm.test.ts`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **`bgmManifest.ts` & `resolveBgmTrackId(ctx)`**:
     - 29트랙 `BgmTrackId` 및 4종 CC0 환경음 매핑, `OpenTracks` 6곡 `displayRule: 'original'` 및 원제 `credit` 강제 기록.
     - `phase === 'RESULT'` 즉시 `null` (`bgmRunning = false` 보존) / `screen === 'result_afterglow'` 시 `bgm_result_clear` (`amacha-23`) 또는 `bgm_result_defeat` (`amacha-46`) 매핑.
     - `800ms` 히스테리시스(`RESULT`, `BOSS` 돌입, 음소거는 `0ms` 즉시) + `transitionGen` 세대 토큰으로 비동기 `canplay` 역덮어쓰기 차단.
   - **`bgmStreamer.ts`**:
     - `HTMLAudioElement` Deck A/B (`crossOrigin='anonymous'`, `loop=true`, `preservesPitch=true`) → 32샘플 $\cos/\sin$ 등전력 커브(일반 `1.5s`, 보스 `1.0s`, 결과 `0.45s`).
     - 버닝(`isBurning && phase === 'BATTLE'`): `playbackRate` `1.00 → 1.04` 600ms 보간 + `quality < 2`일 때 `BurningPulseOverlay` 중첩.
     - 8초 Watchdog / HTTP 오류 / `text/html` 캡티브 포털 / 오프라인 시 `engineMode = 'synth_fallback'` 자동 전환 후 0KB `BgmEngine`을 0.5s 페이드인으로 기동(진행 중 판 재시도 금지).
   - **`sound.ts` 통합 & 치명 버그 수정**:
     - **1-based `weapon` 정규화**: `if (e.type === 'towerStage') { const prevW = this.towerWeapons.get(e.towerId) ?? 0; const nextW = Math.max(0, Math.min(3, e.weapon - 1)); this.towerWeapons.set(e.towerId, nextW); ... }`로 수정하고, 무기 단계 상승 시 `tower.stage.weapon`, 외형 승급만 발생 시 `tower.stage.form` 재생.
     - **`sfxFor` 확장 + 하위호환**: `areaImpact` → `impact.${e.part}`, `towerBuilt` → `tower.build`, `towerUpgraded` → `tower.upgrade`, `towerSold` → `tower.sell`, `bossSkill` → `boss.skill.${kind}`, `relicPicked` → `relic.pick`, `draftPicked` → `tower.unlocked`, `auraGold` → `ui.tap`(미세 피치/감쇠). 기존 `fire.*`, `kill`, `kill.boss`, `leak`, `correct`, `wrong`, `skipped`, `wave`, `milestone`, `burning`, `towerUnlocked`, `towerStage`, `result.*` 반환 계약 및 `admit()`은 100% 불변 유지.
     - **Feature-Detect 마스터 버스**: `createBiquadFilter`, `createStereoPanner`, `createDynamicsCompressor`, `createMediaElementSource` 모두 `typeof === 'function'` 검사 후 미지원 시 직결 폴백 (`fakeContext` 100% 호환).
     - `syncTowerPositions(towers, slots)` 및 `playUi(uiSfx)` / `playUndo()` / `setReadingFocus()` 공개 API 추가.
4. **완료 조건 (DoD)**:
   - `tests/unit/sound.test.ts` 기존 케이스 100% 통과 + `weapon: 1..4` 정규화 검증 통과.
   - `tests/unit/audio-bgm-fsm.test.ts`에서 5막 29트랙 매핑, 800ms 히스테리시스, 세대 토큰 경합 차단, 8초 Watchdog → 0KB 폴백 전환, `RESULT` → `result_afterglow` 시퀀스 통과.
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/audio/
   npx vitest run tests/unit/sound.test.ts tests/unit/audio-bgm-fsm.test.ts
   ```
6. **리스크 & 복구**: `SoundDirector`가 `AudioSprite` fetch/decode 전이라도 즉시 울려야 하는 초기 클릭음·테스트 호출은 기존 WebAudio 합성 폴백으로 즉시 발음해 무음 지연을 없앤다.

---

## §3. `WP-AU-03` · Cloudflare R2 + `voca-api` `/v1/audio/:id` 보안 스트리밍

1. **선행 조건 / 범위**: 없음 (`WP-AU-01`과 병렬 가능, 타 세션 미커밋과 0-overlap) / R2 버킷 바인딩 및 보안 스트리밍 Worker 라우트
2. **신규·수정 파일**:
   - **신규**:
     - `server/src/audio.ts`
     - `server/tests/worker/audio-stream.test.ts`
   - **수정**:
     - `server/wrangler.toml`
     - `server/src/app.ts`
     - `server/src/http.ts`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **`server/wrangler.toml`**: `[[r2_buckets]]` (`binding = "AUDIO_BUCKET"`, `bucket_name = "vocabulary-td-audio"`, `preview_bucket_name = "vocabulary-td-audio-preview"`) 추가.
   - **`server/src/audio.ts`**:
     - `server/tsconfig.json`이 `"types": []`이므로 `@cloudflare/workers-types` 없이 `R2Range`, `R2ObjectLike`, `R2BucketLike` 자급 인터페이스 정의.
     - 경로 정규식: `/^\/v1\/audio\/([a-z0-9_-]{3,48}\.(?:ogg|m4a))$/` (불일치 시 `400 INVALID_AUDIO_ID`), R2 키 `bgm/v1/${id}`.
     - **3중 핫링크 차단**: 허용 외 `Origin` `403`, `Origin === null` + 비허용/빈 `Referer` `403 AUDIO_HOTLINK_DENIED`, `Sec-Fetch-Dest === 'document'` **`403 AUDIO_DIRECT_ACCESS_DENIED`**.
     - `Range` 헤더 파싱(`bytes=start-end`, `bytes=start-`, `bytes=-suffix`) → 유효 범위 **`206 Partial Content`** + `Content-Range`, 잘못된 범위 **`416 Range Not Satisfiable`**, `If-None-Match === httpEtag` → **`304 Not Modified`**, `HEAD` 지원.
     - 응답 헤더: `Content-Type`(`audio/ogg` / `audio/mp4`), `Content-Disposition: inline`, `Accept-Ranges: bytes`, `Cache-Control: public, max-age=2592000, immutable`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`, `Cross-Origin-Resource-Policy: cross-origin`.
   - **`server/src/app.ts` & `server/src/http.ts`**:
     - `Env`에 `AUDIO_BUCKET?: R2BucketLike` 추가; `url.pathname.startsWith('/v1/audio/')` 분기를 정적 `ROUTES` 및 `isUsableSalt(env.PLAYER_SALT)` 체크보다 **먼저** 배치(최상단 `Origin` 검증은 유지).
     - `withCors` `Access-Control-Expose-Headers`에 `Content-Length, Content-Range, Accept-Ranges, ETag` 추가, `preflight`에 `GET, HEAD` 및 `Range, If-None-Match` 허용.
4. **완료 조건 (DoD)**:
   - `server/tests/worker/audio-stream.test.ts`에서 403(외부 Origin / 무Referer / `Sec-Fetch-Dest: document`), 400(경로 순회), 206(Range 3종), 416, 304, HEAD, `Content-Disposition: inline` 전부 통과.
   - `npm run test:server` 기존 서버 테스트 포함 100% 통과.
5. **범위 검증 명령**:
   ```bash
   npm run test:server
   ```
6. **리스크 & 복구**: `AUDIO_BUCKET` 미바인딩 로컬 개발 환경에서는 명시적 `503 AUDIO_BUCKET_UNAVAILABLE`을 반환해 원인을 즉시 알 수 있게 하며, 클라이언트는 8초 Watchdog 전 즉시 0KB 폴백으로 전환된다.

---

## §4. `WP-AU-04` · Dev 미들웨어 · 가공/빌드/감사 도구 · SFX 스프라이트 · SW 가드

1. **선행 조건 / 범위**: `WP-AU-02` 완료 / 로컬 dev 오디오 서빙, BGM/SFX 자동 파이프라인, 111클립 SFX 스프라이트 빌드, Service Worker 캐시 3중 가드
2. **신규·수정 파일**:
   - **신규**:
     - `tools/audio/prepare-bgm.mjs`
     - `tools/audio/build-sfx-sprite.mjs`
     - `tools/audio/audit-audio.mjs`
     - `public/assets/audio/sfx-sprite.webm`, `sfx-sprite.m4a`, `sfx-sprite.json`
     - `tests/unit/audio-audit.test.ts`
   - **수정**:
     - `vite.config.ts` (`localAudioDevMiddleware` 플러그인, `apply: 'serve'`)
     - `public/sw.js`
     - `.gitignore` (`.local-audio/` 추가)
     - `package.json` (`audio:prepare-bgm`, `audio:build-sfx`, `audio:audit` 스크립트 추가)
   - **기존 검증**: `tests/unit/sw-cache.test.ts`, `tests/unit/sw-stamp.test.ts`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **`tools/audio/prepare-bgm.mjs`**:
     - `../bgm/manifest.json`과 PRD §3의 확정 29곡+4환경음을 읽어 `ffmpeg` 2-pass `loudnorm=I=-18:TP=-1.5:LRA=5.5` (환경음 `-38 ~ -42 LUFS`), 무음 트리밍·50ms 경계 페이드·선별 EQ(`HS -2~-2.5dB@5.5kHz`, `2:1 comp` 등)를 적용해 `.local-audio/dist/bgm/`에 `.ogg`(Opus 96k/48k) + `.m4a`(AAC-LC 112k/44.1k, `+faststart`)를 생성하고 `src/ui/audio/bgmManifest.ts` 길이/해시를 갱신한다.
   - **`tools/audio/build-sfx-sprite.mjs`**:
     - 고정 시드(`0x5eed1234`) DSP 합성기 + `../bgm/5_합성효과음_자체제작/` + `../bgm/` CC0 포리(`fs-151220/151221`, `fs-406593`, `fs-435829`, `fs-196097`, `fs-273374`, `fs-790019`; 6ch 88.2kHz/96kHz 파일은 `-ac 1` 모노 다운믹스·리샘플링)를 결합.
     - `-14 LUFS / -1.5 dBTP` 정규화 + `40ms` 무음 패딩으로 **111클립** 단일 스프라이트를 `public/assets/audio/sfx-sprite.{webm,m4a,json}`으로 출력 (Opus 48k ~181KB / AAC 64k ~264KB, 단일 ≤ 400KB 하드 캡).
   - **`tools/audio/audit-audio.mjs`**:
     - `git ls-files` 내 제3자 BGM 바이너리 0건 검증, `public/assets/audio/` 용량 상한(단일 파일 ≤ 400KB, 합산 ≤ 500KB) 검증, `sfx-sprite.json` 111클립·패딩(≥ 35ms) 검증, `.local-audio/dist/bgm/` 존재 시 전 트랙 LUFS/TP/듀얼포맷 검증.
   - **`vite.config.ts`**: `/__audio/:id` 요청을 `.local-audio/dist/bgm/:id`에서 HTTP 206 Range + `Content-Disposition: inline`으로 서빙.
   - **`public/sw.js`**: Range 헤더 요청 바이패스, `isSafeStaticResponse`의 `response.status !== undefined && response.status !== 200` + `content-length > 1_048_576` 가드, `${assetsPrefix}audio/bgm/` 명시적 캐시 제외.
4. **완료 조건 (DoD)**:
   - `node tools/audio/build-sfx-sprite.mjs && node tools/audio/audit-audio.mjs` 0오류 (`sfx-sprite.webm ≤ 220 KB`, `sfx-sprite.m4a ≤ 300 KB`).
   - `sw-cache.test.ts`, `sw-stamp.test.ts`, `audio-audit.test.ts` 전부 통과.
5. **범위 검증 명령**:
   ```bash
   node tools/audio/build-sfx-sprite.mjs && node tools/audio/audit-audio.mjs
   npx vitest run tests/unit/sw-cache.test.ts tests/unit/sw-stamp.test.ts tests/unit/audio-audit.test.ts
   ```
6. **리스크 & 복구**: `ffmpeg` 미설치 CI 환경에서는 `audio:audit`의 `git ls-files`·스프라이트 용량·JSON 오프셋 검사만 기본 실행하고, `ffmpeg` 검수는 `--verify-pcm` 플래그(로컬/빌드 환경)로 분리해 CI 실패를 막는다.

---

## §5. `WP-AU-05` · 전역 `AudioProvider` 승격 & 비전투 UI · 출처 표기 통합

1. **선행 조건 / 범위**: `WP-AU-03`, `WP-AU-04` 완료 + **작업 트리 타 세션 미커밋 변경 커밋/정리 완료** / 앱 루트 오디오 컨텍스트, 비전투 4화면 + 설정 모달 + `음악·소리 출처` UI
2. **신규·수정 파일**:
   - **신규**:
     - `src/application/audioEnv.ts` (API/오디오 베이스 URL 해결기)
     - `src/ui/audio/AudioProvider.tsx` (`AudioProvider`, `useAudio()`, `useAudioOrFallback()`)
     - `tests/unit/audio-provider.test.ts`
   - **수정**:
     - `src/ui/App.tsx` (`AudioProvider` 래핑, 전역 `M`키와 `SoundDirector.setEnabled` 동기화)
     - `src/ui/screens/HomeScreen.tsx` & `LaunchDeck.tsx` (홈 주/야간 BGM·환경음 전환, `ui.*` 상호작용음)
     - `src/ui/screens/GuideScreen.tsx` (홈 BGM 유지 + `study` 덕킹 + `ui.page` 탭 전환음)
     - `src/ui/screens/NoteScreen.tsx` & `NoteFlashcard.tsx` (`amacha-42` 전환 + `ui.page`/`ui.card.known`/`ui.blocked`/`result.newBest` 완주음)
     - `src/ui/screens/SettingsModal.tsx` (`useAudioOrFallback()`, 미리듣기 3종 고도화, `음악·소리 출처` 자동 렌더링 카드 추가)
     - `src/ui/screens/ResultScreen.tsx` (오답 펼쳐보기 `ui.page` / `ui.toggle`, `1.2s` 지연 후 `result_afterglow` 진입)
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **`src/application/audioEnv.ts`**: `resolveAudioBaseUrl()` (`DEV && !VITE_API_BASE` → `'/__audio'`, 그 외 `${apiBase}/v1/audio`). `src/ui/**`는 오직 `application`만 참조해 ESLint 계층 경계 준수.
   - **`AudioProvider.tsx`**: `settings.soundOn`, `settings.bgmVolume`, `settings.sfxVolume`, `settings.lightTheme`, `screen.name`을 단일 `SoundDirector`에 연결하고 첫 입력 언락(`iosUnlock.ts`)을 루트에 통합. `useAudioOrFallback(initialBiome)`는 Provider가 없는 단독 SSR 테스트(`settings-guide.test.ts`)에서 로컬 `SoundDirector`를 생성해 `setSceneContext({ biome })` 호출을 보존한다.
   - **`SettingsModal.tsx` `음악·소리 출처`**: `bgmManifest.ts`의 곡 메타데이터를 읽어 `OpenTracks`(원제·작곡가 그대로), `甘茶의 音楽工房`, `Freesound CC0 1.0` 출처를 평이한 한국어로 자동 렌더링한다. (금지어 `terms.test.ts` 검증 필수)
4. **완료 조건 (DoD)**:
   - 홈(주/야) ↔ 설명서 모달 ↔ 오답노트 ↔ 설정 화면 이동 시 단일 `AudioContext`가 끊김 없이 유지되며, `SettingsModal` 단독 SSR 테스트를 포함한 `settings-guide.test.ts`와 `terms.test.ts`가 100% 통과한다.
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/ src/application/
   npx vitest run tests/unit/ui/settings-guide.test.ts tests/unit/audio-provider.test.ts tests/unit/terms.test.ts
   ```
6. **리스크 & 복구**: `NoteScreen`/`HomeScreen` 버튼에 `ui.tap`을 바인딩할 때 `disabled` 버튼이나 폼 입력 중 엔터키가 이중 발음되지 않도록 공통 클릭 핸들러 래퍼(`withUiTap`)에서 `disabled` 가드를 둔다.

---

## §6. `WP-AU-06` · `GameScreen.tsx` 전투 스마트 오디오 통합

1. **선행 조건 / 범위**: `WP-AU-05` 완료 + 타 세션 `GameScreen.tsx` 미커밋 정리 완료 / 전장 이벤트 전수 배선, 5웨이브 챕터 연동, Reading-First 상태 동기화, 타워 X좌표 패닝
2. **수정 파일**:
   - `src/ui/game/GameScreen.tsx`
   - `src/ui/game/Armory.tsx`, `FieldOverlay.tsx`, `TowerDetail.tsx`, `PauseOverlay.tsx`, `QuestionPanel.tsx`, `RelicCard.tsx`, `ChoiceCard.tsx` (UI 클릭/토글/열기·닫기/환불 `ui.*`/`tower.undo` 연결)
3. **핵심 인터페이스 & 세부 구현 로직**:
   - `GameScreen.tsx` 내부의 로컬 `new SoundDirector(...)` 생성을 제거하고 **`useAudio()`** 로 전환한다. (언마운트 시 전역 인스턴스를 `dispose()`하지 않고 `setSceneContext({ screen: ... })`로 화면 상태만 반납한다.)
   - **실시간 컨텍스트 동기화**:
     - `biome`: `biomeFromMapId(map.id, runGrade)` (`resolveRunGrade` SSOT 준수, `map.grade` 직접 접근 0건)
     - `wave` & `chapterIndex`: `mapPhase(view.wave, runGrade).index` 전달 → 챕터 Act 경계(`W11, W21, W31, W41, W46`) 및 5의 배수 보스전 자동 트랙 전환
     - `readingFocus`: `PREP_QUIZ` → `'prep'`, `BATTLE && question && chosen === null` → `'battle_quiz'`, `BATTLE && question?.chosen !== null` → `'battle_feedback'`, 그 외 → `'none'`
     - `towerPositions`: `sound.syncTowerPositions(view.towers, map.slots)`로 X좌표 패닝(`±0.42`) 실시간 갱신
     - `quality`: `controller.renderQuality.current` 실시간 전달 (`0|1|2|3` 절전 연동)
   - **누락 이벤트 & 결과 시퀀스**:
     - `areaImpact`, `towerBuilt`, `towerUpgraded`, `towerSold`, `bossSkill`, `relicPicked`, `draftPicked`, `auraGold`, `encounter`(문제 등장 틱 소리 없음/유지)를 `sound.handle(events)`로 일괄 전달; `undoBuild` 시 `sound.playUndo()` 호출.
     - `GAME_OVER` 시 `sound.playResultFanfare(kind)` → `ResultScreen` 전환 후 `1.2s` 지연 뒤 `result_afterglow` 여운곡 진입.
4. **완료 조건 (DoD)**:
   - `r6-grade-biome-ssot.test.ts`, `terms.test.ts`, `sound.test.ts` 0오류.
   - 3~6학년 전투에서 타워 설치/강화/진화/판매/환불, `mortar` 착탄·여진·장판, 보스 스킬, 정답/오답/버닝, 5웨이브 보스·챕터 전환음이 의도대로 재생되고 `map.grade` AST 가드 위반 0건.
5. **범위 검증 명령**:
   ```bash
   npx tsc --noEmit && npx eslint src/ui/
   npx vitest run tests/unit/r6-grade-biome-ssot.test.ts tests/unit/terms.test.ts tests/unit/sound.test.ts
   ```
6. **리스크 & 복구**: `GameScreen` 언마운트 시 `sound.dispose()`를 잘못 남기면 `ResultScreen`으로 넘어갈 때 전역 `AudioContext`가 닫히는 치명 장애가 난다. 대신 `sound.clearRunState()`(타워 위치·무기 맵·연속 정답 카운터만 초기화)를 호출하도록 분리한다.

---

## §7. `WP-AU-07` · E2E 검증 · 실기 QA · 운영 배포 · 위키 동기화 · Phase 2 보강

1. **선행 조건 / 범위**: `WP-AU-01` ~ `WP-AU-06` 완료 / 전체 자동화 검증, 교실 환경(크롬북·iPadOS) 실기 검수, Cloudflare R2 운영 배포, 위키 최신화, Phase 2 추가 수급
2. **신규·수정 파일**:
   - **신규**: `tests/e2e/audio-smart.spec.ts`
   - **수정**: `docs/DEPLOY.md` (R2 `vocabulary-td-audio` 버킷 생성 및 `wrangler r2 object put` 운영 업로드 절차 추가), `wiki/` (`npm run wiki:sync`)
3. **세부 검증 & 배포 절차**:
   - **Playwright E2E (`tests/e2e/audio-smart.spec.ts`, `--workers=1`)**:
     - 첫 클릭 오디오 언락 → 홈 주/야간 전환 → 설정 `배경음 듣기` 및 `음악·소리 출처` 렌더링 → 전투 `PREP_QUIZ`→`BUILD`→`BATTLE`→`BOSS`(5W)→`GAME_OVER`→`ResultScreen` 상태 전환 확인.
     - `/__audio/*` 및 `/v1/audio/*` 네트워크 차단을 시뮬레이션해 **8.0s 내 0KB WebAudio 비상 폴백 자동 전환**과 SW 캐시 내 `> 1 MiB` / `206` 저장 0건 확인.
     - 전역 `M`키 즉시 음소거 및 `lightGraphics` 절전 모드 상태 확인.
   - **교실 실기 & 성능 QA**:
     - `npm run test:r6-perf`(4× CPU 감속 60fps 유지, 오디오 메인스레드 `< 0.8 ms/frame`), iPadOS Safari 첫 터치 언락·무음 스위치·백그라운드 복귀 재개 실측.
   - **R2 운영 업로드 & Worker 배포**:
     - `npm run audio:prepare-bgm && npm run audio:audit` 통과 후 로컬 가공본 `.local-audio/dist/bgm/*`를 Cloudflare R2 버킷 `vocabulary-td-audio/bgm/v1/`에 업로드(사용자 확인/인증 하에 실행) → `npm run server:deploy` → `voca-api.ssamuniverse.com/v1/audio/...` 실응답(206/403 핫링크 차단) 확인.
   - **Phase 2 보강 착수(선택 후속)**:
     - 본 PRD §4.3의 보스전·격전·버닝 6곡(`P2-01`~`P2-06`)과 §5.5 선택 CC0 Foley 5종을 수급·`prepare-bgm`·`build-sfx-sprite`로 재빌드해 R2 및 정적 스프라이트를 교체(코드 로직 변경 0).
4. **완료 조건 (DoD) — 최종 대표 검증 (커밋·푸시 직전 1회 실행)**:
   ```bash
   npm run verify
   npm run test:server
   node tools/audio/audit-audio.mjs
   npm run test:e2e -- tests/e2e/audio-smart.spec.ts tests/e2e/r6-grade-biome.spec.ts tests/e2e/home.spec.ts --workers=1
   npm run build
   npm run wiki:sync
   npm run wiki:check
   ```
   - PRD §8.3 Go / No-Go Release Gate 전 항목 `100%` 충족, `git status`에 임시 산출물·제3자 음원 잔존 `0건`.
5. **리스크 & 복구**: `WP-AU-07` 배포 중 R2 객체 업로드가 아직 완료되지 않았더라도 클라이언트의 8초 Watchdog이 자동으로 0KB WebAudio 폴백으로 전환하므로 학생 서비스 무중단 원칙이 유지된다.
