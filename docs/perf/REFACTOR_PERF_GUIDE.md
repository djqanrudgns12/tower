# 성능·병목·정리 리팩터링 작업 지침 (2026-12-14)

작성: Claude(총괄) · 실행: Antigravity `complex`(gemini-pro-orchestrator-neon) · 작업 폴더: 이 worktree(`djqanrudgns12/리팩토링` 브랜치)

이 문서는 실행 에이전트가 되묻지 않고 끝까지 할 수 있게 쓴 작업 지침이다. **가장 중요한 목표는 최적화·성능 개선·병목 해소**이고, 정리·모듈화는 그다음이다. 모든 변경은 "측정 → 변경 → 같은 조건 재측정 → 화면·동작 동일 확인"의 순서를 지킨다. 숫자 없이 "빨라졌을 것"이라고 보고하지 않는다.

## 0. 사전 조사로 확인한 사실 (Claude, 2026-12-14)

| 항목 | 현재 값 | 근거 |
| --- | --- | --- |
| 첫 진입 JS(`index-*.js`) | 914,719 B | 메인 체크아웃 `dist/`(12-13 빌드) |
| 전투 화면 JS(`GameScreen-*.js`) | 425,680 B · CSS 117,967 B | 같은 빌드 |
| Phaser 청크 | 1,367,225 B | 같은 빌드 |
| 전역 CSS(`index-*.css`) | 171,584 B | 같은 빌드 |
| 문제은행 청크 | 3학년 999 KB · 4학년 1.43 MB · 5학년 1.83 MB · 6학년 2.09 MB | 같은 빌드. **JSON이 JS 객체 리터럴(`var e={bankId:...}`)로 번들됨** → `JSON.parse` 문자열보다 파싱이 느리다 |
| 문제은행 실행 검사 | `gradeLoader.load()`가 문항 전체를 `sharedBankFileSchema.parse()`(zod)로 매번 검사 | [gradeLoader.ts](../../src/content/gradeLoader.ts) |
| 시작 시 동기 검사 | `src/content/index.ts` 모듈 최상위에서 v1 `BALANCE`·`MAPS`·`RETRACTIONS`·`practice`·`balanceV2` 등을 즉시 `parse` | [content/index.ts](../../src/content/index.ts) |
| 글꼴 | woff2 8종 1.9 MB(SUIT 625 KB, GmarketSans 314 KB …) | `src/assets/fonts/` |
| 전투 프레임 | `BattleScene.update()`가 매 프레임 카메라 키 문자열 생성(`toFixed` 4회), `towerAmbientTint`·`resolveRunGrade` 재계산, 미니맵 `Graphics.clear()+strokeRect` | [BattleScene.ts](../../src/game/BattleScene.ts) 303행~ |
| 기존 FPS 측정 | CPU 6배 감속 W20 평균 59.35fps(60fps 상한에 걸려 있음) | [G5-perf.md](../renewal/r6/tech/G5-perf.md) |
| 운영 이미지 | `public/` 안 WebP 1,342장 · PNG 7장(파비콘·apple-touch·PWA 아이콘·OG) | `find public` |
| 큰 자산 | `public/assets/r6/monsters3d` 313 MB(696개, 1 MB 초과 124개, `@2/@3/@4` 밀도), `towers` 40 MB | `du` |
| 오래된 산출물 | 메인 체크아웃 `dist/` 394 MB, `test-results/` 90 MB(둘 다 git 제외·재생성 가능) | `du` |

FPS는 이미 60fps 상한에 붙어 있으므로 **전투 개선은 FPS가 아니라 "프레임당 스크립트 시간(ms)·할당량·GC 횟수"로 측정**한다. 체감 병목은 첫 진입·학년 은행 적재·전투 진입(자산 적재) 쪽일 가능성이 크다.

## 1. 절대 규칙 (어기면 그 변경은 되돌린다)

1. **동작·화면 동일**: 게임 규칙, 출제, 점수, 밸런스, 화면 모습을 바꾸지 않는다. 최적화 전후 같은 시드·같은 시점 캡처의 픽셀 차이가 사람이 알아볼 수준이면 그 변경을 버린다.
2. **도메인 불변식**: `src/domain/**` 결정성 유지, `RunController`가 유일한 상태 작성자, `Math.random` 금지, 30Hz 고정 틱·프레임당 5틱 상한·자동 화질 단계 의미 유지. ESLint 계층 금지 규칙(`eslint.config.js`)을 우회·완화하지 않는다.
3. **지우면 안 되는 것**: `docs/**`, `asset-source/**`, `content-source/**`, `vocabulary_td_prd_*.md`는 이동·삭제·이름 변경 금지(AGENTS.md). 이전 판 v1 코드(`?balance=v1` 경로, 타워 20종·맵 4종)와 그 자산도 지우지 않는다(사용자가 다듬은 기능 — 걷어내려면 사용자 확인 필요). `server/**`, `src/persistence/**`, `src/contracts/lobby.ts`는 이번 범위 밖이다. `content-source/**`·`src/content/questions/*.json`·`server/seed/question_keys.sql`의 **데이터 내용**은 고치지 않는다(CR-1000 잠금 대상).
4. **git 안전**: `git add -A`·`git add .`·`git commit -a`·`git stash`·`git reset --hard`·`git checkout -- .`·`git clean`·force push 금지. 커밋은 `git commit --only -- <내 경로들>`. `main`에 푸시하지 않는다(푸시하면 GitHub Pages 운영 배포). 이 브랜치(`djqanrudgns12/리팩토링`)에만 푸시하고, 거부되면 `git pull --rebase` 뒤 다시 푸시.
5. **자원 보호**: 빌드·전체 시험·e2e는 `/Users/bodyking/.local/bin/resource-guard run --profile build|test -- <명령>`으로, 한 번에 하나만. vitest는 `--maxWorkers=1`, playwright는 `--workers=1`. 반환값 75는 실패가 아니라 대기다(바로 반복하지 말고 `--wait-seconds 600`).
6. **새 의존성 금지**: `package.json` 의존성을 추가하지 않는다. 일회성 분석 도구는 `npx --yes <도구>`로 돌리고 결과만 남긴다.
7. **같은 실패 3회면 그 항목을 접는다**: 다른 가설로 바꾸거나 "막힘"으로 보고하고 다음 항목으로 간다.
8. **커밋 메시지는 한국어**, 무엇을·왜 한두 줄. 사용자에게 보이는 보고도 모두 한국어.

## 2. 측정 방법 (모든 작업 묶음 공통)

결과는 `docs/perf/results/<작업묶음>.md`에 "기준선 / 변경 후 / 차이" 표로 남긴다.

- **번들**: `npx vite build --outDir <scratch>`(resource-guard build) 출력의 청크별 원본·gzip 크기. 첫 진입에 필요한 JS·CSS 합계(홈 화면까지)를 따로 적는다.
- **파싱·검사 시간**: 학년 은행 하나(6학년)를 기준으로 ① 청크 평가 시간 ② `gradeLoader.load()` 안의 zod 검사 시간 ③ `getRuntimeEntry` 등 후처리 시간을 `performance.now()`로 각 20회 중앙값. 노드 측정 + 브라우저(Playwright, CPU 4배 감속) 측정을 모두 적는다.
- **첫 화면**: Playwright로 `vite preview` 빌드본을 열어 CPU 4배 감속에서 홈 화면 상호작용 가능 시점, 긴 작업(50 ms 초과) 개수·합계, LCP.
- **전투 진입**: 홈 → 6학년 새 게임 → 첫 웨이브 시작까지 걸린 시간, 그동안 내려받은 바이트·요청 수.
- **전투 프레임**: 고정 시드, 화질 0단계, CPU 6배 감속, 적이 가장 많은 구간(W15·W19 부근, 기존 `r6-perf.spec.ts` 구조 재사용)에서 `BattleScene.update()` 1회당 시간 p50/p95, 계층별(`enemyLayer.sync`·`towerLayer.sync`·`effects.syncShots`·`ground.syncPads`·`inputLayer.draw` …) 비중, 메모리 증가량(JS 힙)과 GC 횟수. W20 완주(약 15분)는 마지막 확인 1회만 하고, 반복 측정은 3분 이하 짧은 구간으로 한다.
- **화면 동일성**: 바꾸기 전 고정 시드·고정 시점 전장 캡처와 홈·설명서 캡처를 찍어 두고, 바꾼 뒤 같은 조건 캡처와 픽셀 비교한다(차이 화소 비율과 최대 차이를 결과에 적는다).

계측 코드는 운영 빌드에 남지 않게 `import.meta.env.DEV` 또는 `?perf=1` 개발 전용 분기 안에 둔다.

## 3. 작업 묶음

세 묶음으로 나눈다. **WP-A와 WP-B는 고칠 파일이 겹치지 않으므로 동시에** 진행하고, **WP-C는 둘이 끝난 뒤** 진행한다. 범위 밖 파일이 꼭 필요하면 고치지 말고 보고서의 "막힘"에 적는다.

### WP-A 로딩·파싱·번들 (첫 진입과 학년 은행 적재)

**고칠 수 있는 파일**: `vite.config.ts`, `index.html`, `src/main.tsx`, `src/ui/App.tsx`, `src/content/*.ts`(질문 JSON 데이터 제외), `src/contracts/**`(로비 계약 제외, 스키마 의미 변경 금지), `src/application/balanceSession.ts`, `src/ui/styles/**`, `src/ui/audio/**`, `src/ui/screens/*.tsx`(최상위 화면 파일의 import 경계만), `src/ui/useGradeContent.ts`, `tests/unit/**` 중 위 파일의 시험, `docs/perf/results/WP-A.md`.
**고치지 않는 파일**: `src/game/**`, `src/ui/game/**`, `src/ui/screens/home/**`, `src/ui/screens/guide/**`(WP-B 범위).

1. **A1 JSON 파싱 경로**: 큰 JSON(문제은행 4개, `monsters3d.json`, `manifest-v2.json` 등 수십 KB 이상)이 `JSON.parse("…")` 형태로 번들되게 한다(Vite `json.stringify: true` 또는 동등한 설정). 빌드 결과 청크에 `JSON.parse(`가 들어갔는지 확인하고 파싱 시간을 전후 비교한다. 작은 JSON에 역효과가 있으면 크기 기준을 둔다.
2. **A2 문제은행 실행 검사 비용**: zod 전체 검사 시간이 크면(6학년 기준 CPU 4배에서 16 ms 초과) 다음 중 결과가 같은 가장 싼 방법을 고른다. ① 빌드·시험(`validate:content`, `bank-build.test`)이 이미 전체 검사를 보장하므로 런타임은 은행 머리(`bankId`·`bankVersion`·`grade`·`status`·문항 수·자기 학년 수) 일치 검사 + 표본 검사로 줄이고, 전체 검사는 개발 모드·시험에서만 한다. ② 전체 검사를 `requestIdleCallback`/웹 워커로 미뤄 첫 출제를 막지 않게 한다. 어떤 방법이든 **manifest와의 일치 검사(판 번호·문항 수 불일치 시 거절)는 그대로** 둔다. 결정 근거를 결과 문서에 적는다.
3. **A3 시작 시 동기 작업 줄이기**: `src/content/index.ts` 최상위의 즉시 `parse`(특히 R6 기본 실행에서 쓰지 않는 v1 `BALANCE`·`MAPS`)를 처음 쓸 때 한 번 계산하는 메모 함수로 바꾼다. 내보내는 이름과 타입은 유지하거나, 바꾸면 호출처를 모두 고친다(WP-B 범위 파일이면 막힘으로 보고). 운영 빌드에서 v1 코드가 첫 진입 청크에 들어 있으면 동적 import로 분리해 운영 첫 진입에서 빠지게 한다(v1 기능 자체는 개발 모드에서 그대로 동작해야 한다).
4. **A4 첫 진입 청크 분해**: 소스맵을 켠 일회성 빌드로 `index-*.js` 914 KB의 구성(React·zod·계약 JSON·화면별 코드)을 측정한 뒤, 첫 화면(홈)에 필요 없는 화면(설명서·랭킹·오답 노트·설정·교실 QR·결과 등)을 `React.lazy` 경계로 분리한다. 분리한 화면은 사용자가 누르기 전에 유휴 시간 prefetch해 체감 지연이 늘지 않게 한다. 목표: 첫 진입 JS 30% 이상 감소.
5. **A5 CSS·글꼴**: 전역 CSS 171 KB 안에서 어떤 파일에서도 쓰이지 않는 선택자·`@font-face`만 지운다(동적 클래스 조립 여부를 확인한 뒤). 첫 화면에 쓰는 글꼴만 `preload`하고 나머지는 `font-display: swap`. 글꼴 하위 집합(subset)은 문제 본문에 임의의 한글이 나오므로 이번에는 하지 않는다.
6. **A6 오디오**: `src/ui/audio/sound.ts`(1,383줄)가 첫 진입 청크에 들어가 있으면 첫 사용자 동작 때 불러오도록 분리한다. 소리 동작은 같아야 한다.
7. **A7 모듈화(범위 안)**: A 범위 안에서 1,000줄이 넘는 파일(`sound.ts`)은 동작 변경 없이 책임 단위로 나눈다(순수 이동 커밋을 따로 둔다).

**완료 기준**: 첫 진입 JS·학년 은행 적재 시간 전후 표, 기능 동일(시험 통과), 홈·전투 진입 e2e 통과.

### WP-B 전투·연출 렌더 핫패스 (프레임당 시간·할당·GC)

**고칠 수 있는 파일**: `src/game/**`, `src/ui/game/**`, `src/ui/screens/home/{HomeDioramaEngine.ts,MiniStageCanvas.tsx,WorldBackdropCanvas.tsx,terrainBaker.ts}`, `src/ui/screens/guide/{GuideDioramaEngine.ts,GuideStageCanvas.tsx,R6GuideStages.tsx}`, `tests/unit/**`·`tests/e2e/**` 중 위 파일의 시험과 성능 측정 spec, `docs/perf/results/WP-B.md`.
**고치지 않는 파일**: `src/domain/**`(규칙), `src/application/RunController.ts`의 상태 갱신 의미, WP-A 범위 파일.

1. **B0 계측 먼저**: 개발 전용 분기에 `BattleScene.update()`와 각 계층 `sync`의 누적 시간·호출 수를 모으는 계측을 넣고(§2 전투 프레임 조건), 비중이 큰 순서로 아래 항목을 진행한다. 비중이 작은 곳은 건드리지 않는다.
2. **B1 매 프레임 할당 제거**: `update`·`sync`·`draw` 경로 안의 문자열 조립(`cameraKey`의 `toFixed` 4회 → 숫자 비교), `new Set/Map/Array`, `.filter/.map/.find/.some` 체인, 구조 분해·객체 스프레드, 클로저 생성을 재사용 버퍼·숫자 비교·인덱스 루프로 바꾼다. `SPECIES.find`처럼 상수 목록 탐색은 미리 만든 `Map`/`Set`으로.
3. **B2 바뀔 때만 다시 그리기**: 매 프레임 `Graphics.clear()` 후 다시 그리는 정적·준정적 그림(미니맵 테두리, 설치 칸 표시, 입력 안내선, 바닥 장식 등)에 변경 감지(dirty flag)를 둔다. 결과 화면은 같아야 한다.
4. **B3 사건 때만 계산하기**: `towerAmbientTint(r6BiomeAmbientKind(...))`, `resolveRunGrade(controller)`처럼 판·테마·단계가 바뀔 때만 달라지는 값은 그 사건에서 계산해 저장한다.
5. **B4 풀링·정리**: 투사체·타격 효과·숫자 글자 등 짧게 사는 게임 객체가 매번 `add`/`destroy`되면 객체 풀로 바꾼다(이미 풀이 있으면 확인만). 웨이브가 끝난 뒤 남는 객체·트윈·이벤트 리스너가 없는지 확인한다(W1→W10 진행 중 게임 객체 수·JS 힙이 계속 늘지 않아야 한다).
6. **B5 텍스처 메모리**: `monsters3d`의 `@2/@3/@4` 밀도 선택이 기기 화면 밀도·화질 단계에 맞게 하나만 적재되는지, 종족 축출(`evictUnusedSpecies`)이 실제로 텍스처를 내리는지 확인한다. 고칠 것이 있으면 고치고 전투 진입 다운로드 바이트를 전후 비교한다.
7. **B6 홈·설명서 캔버스 루프**: 홈 디오라마·설명서 단계 캔버스의 `requestAnimationFrame` 루프가 화면 밖·탭 숨김·모달 뒤에서 멈추는지(`visibilitychange`, `IntersectionObserver`), `prefers-reduced-motion`을 지키는지, 프레임마다 할당이 없는지 확인하고 고친다.
8. **B7 React 전투 UI 재렌더**: React Profiler(개발 모드)로 전투 중 초당 커밋 수를 잰다. 스냅샷이 바뀌지 않았는데 다시 그리는 HUD·패널은 `memo`·선택자 구독으로 막는다. 숫자가 굴러가는 연출(`RollingNumber`, `CoinFlight`)은 DOM 직접 갱신이 이미 되어 있는지 확인한다.
9. **B8 모듈화(범위 안)**: 1,000줄이 넘는 `CombatVfx.ts`(1,516)·`EnemyLayer.ts`(1,257)·`BattleAssets.ts`(1,206)·`GameScreen.tsx`(1,253)·`GuideDioramaEngine.ts`(1,551)·`R6GuideStages.tsx`(1,406)는 성능 변경 커밋과 **분리된 순수 이동 커밋**으로 책임 단위(예: 타워 종류별 VFX, 적 표시/수명 관리)로 나눈다. 시간이 부족하면 큰 것 두 개만.

**완료 기준**: 밀집 구간 `update()` p95 시간·프레임당 할당·GC 횟수 전후 표, 화면 픽셀 비교 결과, `r6-battlefield`·`r6-vfx`·`r6-perf`(짧은 구간) 통과, W20 완주 1회 자동 정지 0회.

### WP-C 자산·정리·데드 코드·마무리 (WP-A·B가 끝난 뒤)

**고칠 수 있는 파일**: `public/**`, `tools/**`(위키 도구 제외), `tests/**`, `src/**` 중 데드 코드 삭제, C0에 적은 파일, `.gitignore`, `README.md`·`llms.txt`·`wiki/**`(자동 생성만), `docs/perf/**`.

0. **C0 WP-A 후속: 홈 첫 진입 JS 추가 분리**(WP-A 보고 2026-12-14): 홈 첫 화면에서 `src/ui/screens/home/LaunchDeck.tsx`(5·11행)와 `src/ui/screens/guide/difficultyReadout.ts`(1·4행)가 `getR6Battle()`·`BALANCE`·`correctGoldAt`(`src/domain/run.ts`)을 정적 import해 `balanceSession-*.js`(79.2 KB)·`content-*.js`(95.4 KB, v1 `balance.candidate` 포함)가 홈 즉시 적재에 묶여 있다. `correctGoldAt`을 `src/domain/` 안의 독립 순수 모듈로 옮기고(`run.ts`는 그 모듈을 다시 내보내 기존 호출처 유지, 규칙 불변), 두 파일이 홈에 필요한 난이도 값만 가벼운 경로(예: `balance.v2.json`의 난이도 행)로 읽게 바꾼다. 표시 값이 같은지 시험으로 확인하고, 홈 즉시 적재 JS(`script`+`modulepreload` 합계, 현재 784.6 KB)를 전후 비교한다. 목표 약 620 KB(기준선 대비 -32%).
1. **C1 미사용 운영 자산**: `public/assets/**`의 모든 파일에 대해 코드·manifest·CSS·HTML의 참조를 모은다(밀도 `@2/@3/@4`, `-1x/-2x/-3x`, `-dark`, 바이옴 이름처럼 **문자열 조립으로 만드는 경로를 반드시 펼쳐서** 대조). 어떤 경로로도 만들어지지 않는 파일만 지우고 목록을 결과에 남긴다. 확신이 없으면 지우지 않는다. v1 manifest(`public/assets/manifest.json`)가 가리키는 파일은 v1 보존 대상이라 남긴다.
2. **C2 PNG → WebP**: 운영에 싣는 그림은 이미 WebP다. 남은 `public/` PNG 7장(파비콘 16·32, `apple-touch-icon`, PWA 아이콘 192·512·maskable, `og-image`)은 브라우저·iOS·메신저 미리보기 호환 때문에 **PNG를 유지**하고, 화소가 그대로인 무손실 압축만 한다(`npx --yes oxipng` 등, 화소 비교로 동일 확인). `asset-source/**` PNG는 생성 원본이라 그대로 둔다(AGENTS.md). 코드·CSS·HTML에서 `.png`를 참조하는 곳이 위 7장 말고 있는지 확인하고, 있으면 WebP로 바꾸고 화면을 비교한다.
3. **C3 큰 WebP 점검(보고만)**: 1 MB 넘는 WebP(주로 `monsters3d`, `towers`)의 인코딩 설정과 실제 적재 여부를 표로 남긴다. 다시 인코딩은 하지 않는다(manifest 해시·화질 검수 기준이 걸려 있음). 절감 여지가 크면 "다음 작업 제안"으로만 적는다.
4. **C4 데드 코드·유령 코드**: `npx --yes knip`(또는 TypeScript 기반 스크립트)로 쓰이지 않는 파일·내보내기·의존성을 찾는다. 지우는 조건: 정적 import·동적 import·`import.meta.glob`·문자열 경로·시험·도구·HTML 어디에서도 참조되지 않음 + 지운 뒤 `typecheck`·`lint`·`test` 통과. v1 경로 코드와 개발 전용 도구(`?perf=1`, 개발 메뉴)는 남긴다. 쓰이지 않는 `package.json` 의존성은 지운 뒤 빌드로 확인한다.
5. **C5 임시·불필요 파일**: git이 추적하는 `*.log`, `.DS_Store`, 잠금 파일, 백업(`*.bak`, `*.orig`), 한 번 쓰고 버린 검증 스크립트(번호 붙은 일회용 `tools/**` 스크립트 중 `package.json`·문서·다른 도구가 부르지 않는 것)를 찾아 지운다. 보호 경로(§1-3)는 제외한다. 다시 생기지 않게 필요한 패턴은 `.gitignore`에 넣는다.
6. **C6 오래된 빌드본**: 메인 체크아웃(`/Users/bodyking/Desktop/Architecture/towerdeffense`)의 `dist/`(394 MB)·`test-results/`(90 MB)는 git 제외·재생성 가능한 산출물이다. `lsof +D <폴더>`로 쓰는 프로세스가 없을 때만 지운다. `.orchestrate/`(CR-1000 기록), `.local-audio/`(BGM 원본), `node_modules/`는 건드리지 않는다. 이 worktree의 `dist/`·`test-results/`·`playwright-report/`도 마지막에 지운다. 원격 브랜치 삭제는 하지 않고 병합 완료 브랜치 목록만 보고한다.
7. **C7 마무리**: `npm run wiki:sync` → `npm run wiki:check` → `npm run verify`(resource-guard test) → `npm run build`(resource-guard build) → 대표 e2e(`home`, `play`, `content-loading`, `r6-battlefield`, `r6-vfx`) 1회. 모두 통과하면 커밋·푸시한다. 마지막으로 WP-A·B·C 결과를 모은 `docs/perf/results/SUMMARY.md`(전후 표 한 장)를 쓴다.

## 4. 커밋 단위

- 항목 하나(A1, B2 …)가 끝날 때마다 커밋한다. 메시지 첫 줄 예: `성능(A1): 문제은행 JSON을 JSON.parse로 번들해 파싱 시간 단축`.
- 순수 이동(모듈 분리) 커밋과 동작 변경 커밋을 섞지 않는다.
- WP-A·B는 위키 자동 파일(`wiki/**`, `README.md`, `llms.txt`)을 커밋하지 않는다(`--only` 커밋은 위키 훅이 건너뛴다). 위키 동기화는 WP-C가 마지막에 한 번 한다.
- 각 묶음이 끝나면 이 브랜치에 푸시한다.

## 5. 보고 형식 (각 묶음 끝)

1. 한 일(항목별 한 줄)과 커밋 해시 목록
2. 전후 측정 표(§2 지표, 조건 명시)
3. 실행한 검사와 결과(실행하지 않은 것은 "미실행")
4. 화면 동일성 비교 결과
5. 막힘·건너뛴 항목과 이유, 다음에 할 만한 제안
6. 읽은 문서(이 지침, AGENTS.md, 위키 페이지)
