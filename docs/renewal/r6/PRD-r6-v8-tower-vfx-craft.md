# R6 V8 타워 퀄리티 · 공격 애니메이션 · 다층 VFX 고도화 PRD · 「제로 병목 디오라마 아스널」 (`PRD-r6-v8-tower-vfx-craft`)

- **문서 ID**: `PRD-R6-V8-TOWER-VFX-CRAFT`
- **작성일**: 2026-12-10
- **기준 커밋**: `e0a72ca0` (`main`)
- **계보**: [PRD-r6.md](PRD-r6.md)(V1 양산) · [PRD-r6-v2.md](PRD-r6-v2.md)(V2 맵·몬스터·VFX 1차) · [PRD-r6-v3-ui-craft.md](PRD-r6-v3-ui-craft.md)(V3 웜 세라믹 UI) · [PRD-r6-v4-audio-craft.md](PRD-r6-v4-audio-craft.md)(V4 스마트 오디오) · [PRD-r6-v5-beta-ux-readability.md](PRD-r6-v5-beta-ux-readability.md)(V5 베타 UX·전투 가독성) · [PRD-r6-v6-monster-craft.md](PRD-r6-v6-monster-craft.md)(V6 몬스터 퀄리티·리깅·성능 최적화) · [PRD-r6-v7-map-craft.md](PRD-r6-v7-map-craft.md)(V7 전장 맵 세라믹 디오라마, 동반 설계 중)을 계승·정합해, R6 전장의 **타워 비주얼 퀄리티 · 기물 공격 애니메이션 · 다층 전투 VFX · 제로 병목(Zero-Bottleneck) WebGL 성능 아키텍처**를 완성하는 단일 기준서(SSOT)
- **세부 실행 계획**: [세부 실행 계획서 (`WP-T0` ~ `WP-T6`)](v8/DETAILED_EXECUTION_PLAN.md)
- **기반 실사**: `src/game/` 런타임 레이어, `tools/r6/blender/` 헤드리스 렌더/패킹 파이프라인, `public/assets/r6/` 실측 에셋, [V2 마스터 시안](v2/mockups/v2-01-cohesive-master.webp) · [V2 기물 통일 규격 시트](v2/mockups/v2-02-cohesive-units-harmony.webp) 전수 대조 완료

---

## §0. 현행 정밀 진단: 8대 시각·모션 결함 & 6대 숨은 성능 병목

R6 전장의 배경 맵([meadow-day-1x.webp](../../../public/assets/r6/map/meadow-day-1x.webp) 및 V7 세라믹 디오라마 개편)과 몬스터([human.webp](../../../public/assets/r6/monsters/human/human.webp) · [machine.webp](../../../public/assets/r6/monsters/machine/machine.webp) 및 V6 2본 메시·고밀도 아틀라스 개편)에 비해, **타워(Blender 렌더)와 공격 연출(Phaser 런타임)**에는 아래 8가지 시각·모션 결함과 6가지 숨은 성능 병목이 남아 있어 전장 전체의 체감 완성도를 끌어내리고 있다.

### 표 0.1 · 타워 비주얼 · 애니메이션 · VFX 8대 근본 결함 (실측 근거)

| # | 현행 증상 | 코드 · 에셋상 정확한 원인 | 체감 문제 |
| :---: | :--- | :--- | :--- |
| **1** | **맵·몬스터와 화풍 괴리 & 계단식 경계** | [mortar_render.py](../../../tools/r6/blender/mortar_render.py#L35-L78)의 4단계 `CONSTANT` `ShaderNodeValToRGB` + `ShaderNodeEmission` 플랫 셰이딩(스페큘러·림라이트·질감 0%) 후 [pack.py](../../../tools/r6/blender/pack.py#L28-L40)에서 `ImageFilter.MaxFilter` 정사각 팽창 외곽선 + `snap_color()` **23색 강제 양자화** 실행 | 내부 안티앨리어싱과 베벨 음영이 23색으로 포스터라이즈되어 고품질 맵·몬스터 사이에서 타워만 저해상도 블록처럼 붕 떠 보임 |
| **2** | **Lv1~5 초반 강철 타워의 흑회색 덩어리화 & 부유감** | [mortar_render.py](../../../tools/r6/blender/mortar_render.py#L25-L26)에서 `SURFACES["steel"] = "slate"`(`#1D242C × 0.74 ≈ #151A20`)로 어둡게 매핑([rail-bodies.webp](../../../public/assets/r6/towers/rail/rail-bodies.webp), [mortar-attack-lv1-0.webp](../../../public/assets/r6/towers/mortar/mortar-attack-lv1-0.webp)). 타워 발밑 접촉 그림자가 미구현 상태(V7에서 정적 접촉 그림자 도입 예정, 발사 스쿼시 연동 필요) | 초반에 가장 오래 보는 Lv1~5 타워가 시커먼 덩어리로 뭉개지고, 설치대 위에 스티커처럼 떠 보임 |
| **3** | **조형 각도 불일치 & 충전 평탄화** | [tower_kit.py](../../../tools/r6/blender/tower_kit.py#L12) `RAIL_PITCH = (47, 53, 57, 63)`(대공포 앙각)으로 지상 빔 방향과 각도가 어긋남([rail-attack-lv18-0.webp](../../../public/assets/r6/towers/rail/rail-attack-lv18-0.webp)). [support_render.py](../../../tools/r6/blender/support_render.py#L145-L150) `amber-charge`가 `ColorRamp` 전 구간을 최고 명도 단일 색으로 덮어씌움([prism-attack-lv18-0.webp](../../../public/assets/r6/towers/prism/prism-attack-lv18-0.webp)) | 레일 포탑이 허공을 보고 땅으로 쏘며, 프리즘 탑은 충전 순간 입체 명암이 사라진 평면 노란 다이아몬드 스티커로 변함 |
| **4** | **포신 끝(`muzzle`)이 아닌 타워 중심 발사** | [CombatVfx.ts](../../../src/game/r6/CombatVfx.ts#L257-L258) `muzzle = { x: from.x + mountX, y: from.y - CELL_PX * .32 - lift }`가 16방향별 총구 끝단 오프셋 없이 회전축 중심에서 빔·섬광·포탄을 출발시킴 | 빔과 포탄이 포신 중앙을 뚫고 나가 발사 위치가 부정확함 |
| **5** | **예비동작 ↔ 실제 발사 타이밍 엇박자** | [mortar_render.py](../../../tools/r6/blender/mortar_render.py#L22-L24)는 `KICK = (0, 0, 0, 1.0, ...)`로 **3번 프레임**이 발사 피크인데 런타임은 `fire` 이벤트(0번 프레임)에 즉시 포탄 발사. `rail`도 `105ms` 빔 소멸 시점에 3~6프레임 반동·섬광이 진행되며, 연사 시 `attackAt` 덮어쓰기로 동작이 중도 절단됨 | 포탄이 절반 날아간 뒤 포신이 뒤늦게 들썩이고, 빠른 연사 시 애니메이션이 뚝뚝 끊김 |
| **6** | **중간 진화(Lv2·4·8·10·14·16·20) 공격 시 부품 깜빡임** | [tower_game_render.py](../../../tools/r6/blender/tower_game_render.py#L41-L44)가 `level not in (1, 6, 12, 18)`을 건너뛰어 공격 시트를 4단계만 생성. 예: `mortar` Lv20(`ballistics-dome`, `gilded-muzzles`)이나 `rail` Lv20(`crown-inductor`)이 공격할 때 `lv18` 시트로 전환됨 | Lv20 완성형이 발사하는 0.4초 동안 전용 부품(금테·왕관 인덕터·탄도 돔)이 사라졌다 다시 나타나는 깜빡임 발생 |
| **7** | **선조준(트래킹) 부재 + 프레임 의존적 회전 스냅 + 석상 몸체** | [TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts#L24-L37) `stepTowerDirection`이 `delta` 없이 매 프레임 2스텝씩 돌고 `> 4`스텝(90° 초과) 시 **1프레임 즉시 스냅**. 발사 순간(`onFire`/`onStrike`)에만 `aimDirection` 갱신. `body`는 발사 반동·스쿼시 반응 0% | 평소 엉뚱한 방향을 보다가 쏠 때 확 꺾이며, 120Hz 화면에서 회전 속도가 2배로 과속하고 포상이 석상처럼 굳어 있음 |
| **8** | **단조로운 2D 도형 VFX · 드론 급출현 · 비대칭 피격 반응** | [CombatVfx.ts](../../../src/game/r6/CombatVfx.ts#L252-L551)의 단색 `1.5~2px` 직선, `3.4px` 원, 단순 타원, `64×64` 8종 기본 도형 아틀라스. `onHit`(331줄)이 `rail`만 피격 파편 생성. [TowerLayer.ts](../../../src/game/layers/TowerLayer.ts#L148) 드론이 `1.9`프레임까지 숨다 갑자기 출현 | 전투 타격감·밀도가 낮고, 곡사·냉각·프리즘·방벽 피격 손맛이 약하며, 드론 이륙·선회·타격이 부자연스러움 |

### 표 0.2 · 현행 코드 실측 6대 숨은 성능 병목 & 잠재 위험

| # | 병목 유형 | 실측 위치 및 원인 | V8에서 차단하지 않을 경우의 위험 |
| :---: | :--- | :--- | :--- |
| **P1** | **60fps 핫 루프 힙 할당(GC 압박)** | [CombatVfx.ts](../../../src/game/r6/CombatVfx.ts#L538) 매 프레임 `Array.from({ length: 9 })`, L287 `slice().map()`, L292-294 `.filter().map()`, L437 `pool.find()` O(N) 탐색, L596 클로저 큐 생성. [TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts#L128-L129) 매 프레임 `new Set` 2개. [TowerLayer.ts](../../../src/game/layers/TowerLayer.ts#L135-L150) 프레임마다 `s.towers.find`, `s.enemies.find`. | 다층 VFX 및 24타워 동시 연사 시 분당 수만 개의 단명 객체가 생성되어 크롬북 V8 마이너 GC 스파이크(`> 50ms`) 유발 |
| **P2** | **유닛 Y-정렬 내부 `BLEND_ADD` 끼워넣기** | [TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts#L242-L254)가 Y-정렬 대역(`DEPTH.units`) 안에서 타워마다 `body`/`head`(`NORMAL`) 직후 `v.glow`(`BLEND_ADD`, `depth + 0.05`)를 삽입 | 20기 배치 시 타워 그리기 사이사이에서 WebGL 블렌드 모드 전환이 타워당 2회(최대 ~40회/프레임) 발생해 GPU 드로우 배칭 파괴 |
| **P3** | **매 프레임 `Graphics.clear()` CPU 재테셀레이션** | [CombatVfx.ts](../../../src/game/r6/CombatVfx.ts#L354-L387) `ground`·`flight`·`air` 3개 `Graphics`가 매 프레임 `strokeEllipse(20)`·`fillEllipse(16)`·`fillCircle` 삼각형 분할 반복 | 파동·링·연기 궤적을 모두 `Graphics`로 그리면 정점 생성 CPU 비용 급증 |
| **P4** | **타워 WebP 무손실 용량 과다 & 즉시 텍스처 제거** | `public/assets/r6/towers/` `lossless=True` 합계 **14.0 MB**. [BattleAssets.ts](../../../src/game/r6/BattleAssets.ts#L281-L285) `keepTowerSheets()`가 미사용 시트를 즉시 `textures.remove()`하여 재진화/되돌리기 시 GPU 재업로드 유발 가능 | 풀컬러 PBR-툰 셰이더 적용 시 무손실 WebP를 유지하면 용량·VRAM이 2~3배 폭증해 저사양 기기 OOM 및 로딩 스터터 발생 |
| **P5** | **선조준 O(T × E) 잠재 병목** | (신규 기능 도입 시 위험) 24타워가 매 60fps 프레임마다 40적과 거리 + `positionAt` 계산 시 프레임당 `960회` 탐색 | CPU 6배 감속 환경에서 즉각 프레임 시간 초과 (`p95 > 12ms`) |
| **P6** | **공격 시트 단순 증설 시 에셋 폭발** | 6종 × 11형태 × 16방향 × 8프레임 풀 시트 렌더링 시 디스크 `14 MB → 38+ MB` 폭증 위험 | 초기 로딩 지연 및 VRAM 상한 초과 |

---

## §1. 절대 불변 제약 · 삼위일체(V6·V7·V8) 무충돌 정합 · 제로 병목 헌법

### 1.1 도메인 · 계약 · E2E · 접근성 불변식
1. **전투 판정 0변경**: [combat.ts](../../../src/domain/combat.ts), [run.ts](../../../src/domain/run.ts), [balance.v2.json](../../../docs/contracts/balance.v2.json)의 피해량·공격 간격·사거리·투사체 도착 틱·시드 결정론 결과를 1비트도 바꾸지 않는다. 모든 V8 개선은 **렌더/연출 계층(`src/game/`)과 오프라인 빌드 파이프라인(`tools/r6/blender/`, `tools/r6/qa/`, `public/assets/r6/`)** 에만 격리한다.
2. **단일 광학 축 & 투영 불변 ([PRD-r6-v7-map-craft.md §1.1](PRD-r6-v7-map-craft.md#L32))**:
   - [mapProjection.json](../../../src/game/r6/mapProjection.json)의 `cameraRay = [6.1, -8.2, 6.05]`, `pixelsPerCell = 52` 및 [mortar_render.py](../../../tools/r6/blender/mortar_render.py#L37)의 주광 벡터 $\vec{L} = \text{normalize}(0.27\,\text{CAMERA\_RAY} - 0.74\,\text{RIGHT} + 0.72\,\vec{Z})$를 절대 유지해 V6 몬스터 그림자·V7 맵 투사 그림자·V8 타워 셰이딩이 0° 일치하게 한다.
3. **기존 E2E · 오브젝트 명명 · SW 캐시 계약 보존**:
   - [r6-battlefield.spec.ts](../../../tests/e2e/r6-battlefield.spec.ts): `r6:tower:${id}:body`, `r6:tower:${id}:head`, `r6:tower:${id}:placeholder` 이름·존재 계약 유지.
   - [r6-vfx.spec.ts](../../../tests/e2e/r6-vfx.spec.ts): `r6:vfx:ground`, `r6:vfx:air`, `r6:vfx:shell`, `r6:tower:${id}:drone` 명명 및 공격 시 해당 `Graphics.commandBuffer.length > 0` 또는 드론 가시성 계약 유지(전투 판독 핵심선은 `Graphics`에 유지).
   - [BattleTowerPortrait.tsx](../../../src/ui/game/BattleTowerPortrait.tsx): `towers/${type}/${type}-portraits.webp`(`512×384`, `128×128 @2x`) 계약 유지 및 Blender 재렌더 시 자동 갱신.
   - [sw.js](../../../public/sw.js#L60): 개별 WebP 파일은 `1,048,576 B` 이하(타워 시트 목표 `≤ 512 KiB`, VFX 아틀라스 `≤ 64 KiB`)로 제한해 오프라인 캐시를 보존한다.
   - [manifest.ts](../../../src/game/r6/manifest.ts) & [manifest-v2.json](../../../public/assets/r6/manifest-v2.json): `muzzles`, `attackMotion` 등은 **선택적(optional) 필드**로 추가해 V6 `rig` 확장 및 기존 v2/pack 스키마 하위 호환을 깨지 않는다.
4. **색약 · 모션 감소 · 결정론 · 용어 규율**:
   - `bridge.reducedMotion === true`일 때 회전 보간·바디 스쿼시·카메라 흔들림·지속 파티클을 즉시 비활성화하고 정적/투명도 페이드로만 표현한다.
   - V5 `r6BattlePalette(isColorblind(bridge))`([manifest.ts](../../../src/game/r6/manifest.ts#L65-L67)) Okabe-Ito 색약 보조 팔레트를 6종 다층 VFX 전부에 연동한다.
   - 60fps 시각 미세 변주에 `Math.random()` 사용을 금지하고, 결정론적 정수 해시(`hash32(seed)`) 또는 [prng.ts](../../../src/ui/audio/prng.ts) 패턴을 쓴다.
   - [terms.test.ts](../../../tests/unit/terms.test.ts) 금지어 및 학생 노출 UI 문구 내 느낌표(`!`) `0건`을 유지하며, 공개 저장소 문서·코드·커밋에 절대경로 및 작업 경로를 쓰지 않는다.

### 1.2 V6 몬스터 · V7 맵 · V8 타워 삼위일체 무충돌 계약

| 공유 영역 | V6 몬스터 전담 ([PRD-r6-v6-monster-craft.md](PRD-r6-v6-monster-craft.md)) | V7 맵 전담 ([PRD-r6-v7-map-craft.md](PRD-r6-v7-map-craft.md)) | V8 타워 · VFX 무충돌 계약 (본 PRD) |
| :--- | :--- | :--- | :--- |
| **1. `TowerPlayback.ts` & 접촉 그림자** | — | `WP-G0`에서 `v.glow`를 `DEPTH.fx - 50`으로 분리하고 `map-fx-atlas`의 정적 `contact_shadow`(`DEPTH.ground + 0.45`)를 배치 | V8 `WP-T1`이 연속 각도 O(T) 선조준·`nextAttackTick` 싱크·바디 스쿼시·동적 그림자 맥동을 가산. `map-fx-atlas`가 있으면 V7 `contact_shadow`를 공유 재사용하고, 없으면 `r6.vfx.atlas` `tower_shadow`로 폴백 |
| **2. `enemyDisplay.ts` · `EnemyLayer.ts` 틴트 & 조회** | `SpineRigPool` · `fallingEntries` · `bossMarks` R6화 · `getOverlayTint()` 0-추가패스 상태이상+환경광 틴트 전담 | 바이옴 대표 픽셀표(`map-v7-meta.json`)로 `silhouettes-v3.json` 지원 | V8은 상태이상 틴트 훅을 중복 신설하지 않고 **V6 `getOverlayTint()`를 그대로 신뢰**하며, `EnemyLayer`에는 **읽기 전용 좌표 조회 `enemyPosOf(id)`** 만 최소 직렬 추가. 화상 불씨(`onBurn`)와 6종 피격 파편(`CombatVfx.onHit`)이 V6 본체 반동과 상호 보완 |
| **3. 바이옴 · 주야간 환경광 틴트 색온도** | `meadow-day: 0xfffcf5`, `river-day: 0xf4fbfc`, `ochre-day: 0xfff6eb`, `snow-day: 0xf2f7ff`, `dark: 0xe6eef8` | 동일 색온도 및 V3 에스프레소 야간 바탕으로 동기화 | V8 타워 `body`/`head`도 **V6·V7과 100% 동일한 5종 환경광 곱셈 틴트**를 적용해 전장 기물 전체의 조명 톤 통일 |
| **4. `BattleAssets.ts` 3중 수명주기** | 종족(`species`) 아틀라스 LRU (최대 3종 상주) | 지형·패드 오프-스레드 디코드 + 선해제 무피크 스왑 | V8은 **타워(`tower`) 시트 예열 및 30초/1웨이브 유예 LRU (`≤ 36 MiB`)** 만 독립 키로 관리 |
| **5. `r6-quality-perf.spec.ts` 통합 계측** | `WP-M0`: `ppu` 텍셀 밀도, `updatePoseMs`, 스폰/처치 GC | `WP-G0`: `groundSyncMsP95`, `mapDrawCalls`, `mapVramMiB` | `WP-T0`: `towerSyncMs`, `avgBlendSwitchesPerFrame`, `avgGraphicsShapesPerFrame`, `maxActiveVfxParticles`, `towerVramMiB` 가산 |

### 1.3 병목 절대 방지 7대 원칙 (Hard Engineering Rules)

1. **원칙 1 · Zero-Allocation 60fps Hot Loop**:
   - `TowerPlayback.sync()`, `TowerLayer.syncR6()`, `CombatVfx.sync()`, `EnemyLayer.posOf()`의 매 프레임 경로에서 `new Set`, `new Map`, `Array.from`, `.filter()`, `.map()`, 스프레드 복사(`[...]`), 매 이벤트/매 프레임 클로저 할당을 **0건**으로 봉인한다.
   - 모든 순회 집합·참조 맵은 인스턴스 멤버 재사용 버퍼(`clear()` 초기화)와 사전 할당 고정 배열(`Int16Array`, `Float32Array`, 고정 `CueSlot` / `ParticleSlot` 풀)만 사용한다.
   - `CombatVfx` 파티클 풀은 O(N) `find()`를 폐지하고 **O(1) 프리리스트 스택(`freeStack: Int16Array`) + 활성 인덱스 스왑-팝 콤팩트 배열(`activeList: Int16Array`)** 로 구현해 풀 크기(`160`)와 무관하게 실제 활성 수(`K`)만 순회한다.
2. **원칙 2 · 선조준 복잡도 `O(T)` 봉인 (Zero Redundant Path Eval)**:
   - `EnemyLayer.sync()`가 매 프레임 계산 완료한 생존 적의 화면 좌표·도메인 진행도를 **읽기 전용 조회 테이블(`enemyPosOf(id)`, `enemyTrackers()`)** 로 재사용한다(추가 `positionAt` 호출 0회).
   - 타워별 표적 탐색(`selectTrackedEnemy`)은 도메인 틱(30Hz) 변경 시점 중 **타워 ID 위상 분산 3틱 주기(10Hz, `tower.id % 3 === state.tick % 3` 또는 현재 표적 상실 시 즉시)** 로만 실행해 프레임당 최대 `ceil(24 / 3) = 8`타워만 스캔한다. 60fps 렌더 루프에서는 캐시된 `trackedEnemyId`의 좌표로 O(1) 각도 보간만 수행한다.
3. **원칙 3 · WebGL 배칭 보호 & 3트랙 통합 Z-Band 격리 (Zero State Thrashing)**:
   - Phaser 4 `Filters`(`addGlow`/`addBlur`/`addShadow`), `CaptureFrame`, `Lighting` 컴포넌트, FBO 다중 전환을 **전면 금지(`0개`)** 한다.
   - V6 몬스터 · V7 맵 · V8 타워/VFX 전 요소를 아래 **단일 방향 통합 Z-Band**로 정렬해 프레임당 `BLEND_NORMAL ↔ BLEND_ADD` 전환을 **`≤ 4~6회`** 이내로 고정한다([shared.ts](../../../src/game/layers/shared.ts#L15) `DEPTH` 기준):

   | Z-Band 깊이 (`depth`) | 담당 객체 · 레이어 (V6·V7·V8 통합) | BlendMode | 배칭 효과 |
   | :---: | :--- | :---: | :--- |
   | `0` (`DEPTH.ground`) | V7 지형 · 도로 · 매립 설치대 소켓(`+0.30`) | `NORMAL` | 배경·소켓 최소 배치 |
   | `0.45` (`DEPTH.ground + 0.45`) | **V7/V8 타워 접촉 그림자(`contact_shadow`)** + 물 쉬머·구름 그림자 | `NORMAL` | 타워 20기 그림자 **단 1 draw call** |
   | `5.8` (`DEPTH.overlay + 0.8`) | V6 적 2중 그림자(`r6.shadow.soft`) & **V8 드론 비행 그림자** | `NORMAL` | 적·드론 그림자 통합 배치 |
   | `7.0` (`DEPTH.overlay + 2.0`) | `r6:vfx:ground` Graphics (착탄 핵심원·방벽 부채꼴·연결선) | `NORMAL` | 지면 판독선 1패스 |
   | `7.4` (`DEPTH.overlay + 2.4`) | 지면 `NORMAL` 파티클 (탄흔 `ground_crater` · 서리 안개) | `NORMAL` | 지면 장식 1패스 |
   | `7.8` (`DEPTH.overlay + 2.8`) | 지면 `ADD` 파티클 (`ring_shock` · `hex_pulse` · 설치/공명 링) | `ADD` | 지면 발광 1패스 |
   | `10 ~ 1899` (`DEPTH.units + y`) | `gateBack` < V6 적(Spine) / V8 타워 `body`+`head` < `gateFront` + V7 전경 수목 (**`ADD` 0개!**) | `NORMAL` | 유닛 Y-정렬 배칭 완전 보호 |
   | `2000` (`DEPTH.projectiles`) | `r6:vfx:shell` Graphics + **V8 비행 드론(`hangar`)** | `NORMAL` | 투사체·드론 1패스 |
   | `2050` (`DEPTH.fx - 50`) | **V7 등불·포털·입자 + V8 타워 대기/버닝 글로우(`glow_core`)** | `ADD` | 정적 발광 통합 **1~2 draw call** |
   | `2090` (`DEPTH.fx - 10`) | 공중 `NORMAL` 파티클 (`trail_smoke` · `debris_poly`) | `NORMAL` | 연기·파편 1패스 |
   | `2100` (`DEPTH.fx`) | `r6:vfx:air` Graphics (레일·프리즘 핵심 판독선) | `NORMAL` | 공중 판독선 1패스 |
   | `2110` (`DEPTH.fx + 10`) | 공중 `ADD` 파티클 & Stretched-Quad 빔 (`beam_glow`/`beam_core`/`muzzle_cone`/`fire_bloom`/`frost_shard`/`prism_node`/`spark_streak`) | `ADD` | 전 공중 발광 VFX **단 1 draw call** |

4. **원칙 4 · Graphics 테셀레이션 30% 축소 & Stretched-Quad 이관**:
   - 프레임당 `Graphics` 도형 호출 예산을 기존 `400 / 200 / 100`에서 **`280 / 140 / 70`** 으로 축소한다.
   - 빔 외피 글로우·레이저 볼트는 1개 `Image` 쿼드를 길이/회전/두께로 늘리는 **Stretched-Quad**로, 충격파·냉기 파동·탄흔·포탄 본체는 전부 `r6.vfx.atlas` 풀링 스프라이트로 이관한다.
5. **원칙 5 · 디스크·VRAM 역전 절감 (`14.0 MB → ≤ 8.5 MB`, 타워 VRAM `≤ 36 MiB`)**:
   - Type A(`rail`, 및 검증 후 `mortar`) 60fps 절차적 반동 전환으로 4단계×2면×2해상도 공격 시트 제거.
   - 전 타워 WebP를 `lossless=True`에서 **`cwebp -q 90 -alpha_q 100 -sharp_yuv -m 6`** 손실 WebP로 전환(알파 무손실, 색 번짐 방지 `-sharp_yuv`, 단일 파일 `≤ 512 KiB`).
   - 각 타워 시트 프레임의 과잉 투명 여백을 타이트 바운딩 크롭(피벗 메타 정밀 보정)하고, `2x` 기준 셀 상한을 `256~320px`(실표시 `1440×900 DPR2`에서 `1.0~1.8×` 텍셀 밀도)로 제한해 고밀도 6종 동시 배치 시 활성 타워 GPU VRAM을 **`≤ 36 MiB`** 로 억제한다.
6. **원칙 6 · 전투 중 0ms 스터터 예열(Pre-warm) & 히스테리시스 해제**:
   - [BattleAssets.ts](../../../src/game/r6/BattleAssets.ts)에서 타워 설치·강화(`BUILD`·`PREP_QUIZ`) 및 `towerUnlocked` 시점에 현재 + 다음 외형 단계 시트를 선적재해 전투 중 갑작스런 WebP 디코딩을 차단한다.
   - `keepTowerSheets()`의 즉시 `textures.remove()`를 **최소 1웨이브(또는 30초) 유예 + VRAM 상한(`36 MiB`) 초과 시 LRU 해제**로 바꿔 판매·되돌리기·진화 시 GPU 텍스처 재업로드 스파이크(`> 50ms`)를 차단한다.
7. **원칙 7 · 자동 화질 4단계(`0~3`) 우아한 강등 & 개별 피처 킬스위치**:
   - 모든 V8 신기능은 [renderQuality.ts](../../../src/application/renderQuality.ts) 4단계(`0~3`)에 따라 즉시 축소·비활성화되며, 독립 플래그로 개별 차단이 가능해야 한다.

### 1.4 통합 프레임 CPU · VRAM · Go / No-Go 관문표

기준 환경: `1366×768 DPR1`, Chromium CDP **CPU 6배 감속**, 적 40기(보스 2기 포함) + Lv18~20 타워 20기 동시 연사 ([r6-quality-perf.spec.ts](../../../tests/e2e/r6-quality-perf.spec.ts)) 및 W1~W20 통주(`npm run test:r6-perf`).

#### 표 1.4a · 3트랙 통합 CPU 작업시간 예산 (`총합 ≤ 12.00 ms`, V6 §2.1 & V7 §1.2 일치)

| 전장 하위 계층 | 담당 트랙 | CPU 6× 목표 상한 | 비고 |
| :--- | :---: | :---: | :--- |
| `RunController` 30Hz 시뮬레이션 | 공통 | `≤ 1.50 ms` | 도메인 틱 |
| `GroundLayer` + `AmbientLayer` | V7 맵 | `≤ 0.60 ms` (`Q2+ ≤ 0.15`) | 0-할당, 풀링 |
| **`TowerLayer` + `TowerPlayback`** | **V8 타워** | **`≤ 1.60 ms`** | V7(`0.60`) + V8(`1.60`) = `≤ 2.20 ms` |
| `EnemyLayer` 포즈·그림자 + `renderMesh` | V6 몬스터 | `≤ 5.70 ms` (`3.20 + 2.50`) | `SpineRigPool`, 컬링, V3 외곽선 |
| **`CombatVfx` + `EffectLayer` + `hpBars`** | **V8 VFX** | **`≤ 2.60 ms`** | O(1) 프리리스트 + `CueSlot` 재사용 |
| **전장 프레임 작업시간 합계** | **통합** | **`≤ 12.00 ms`** | 스파이크 `> 50ms = 0`, `> 100ms = 0` |

#### 표 1.4b · 전장 통합 GPU VRAM 예산 (`Q0 고밀도 합계 ≤ 74 MiB`)

| 자원 구분 | 담당 트랙 | Q0 활성 상한 | Q1+ 상한 |
| :--- | :---: | :---: | :---: |
| 지형 · 성문 · 매립 패드 · 프롭 | V7 맵 | `≤ 11.67 MiB` (하드 `12.00`) | `≤ 6.50 MiB` |
| 몬스터 아틀라스 (LRU 3종족) + 그림자 | V6 몬스터 | `≤ 24.00 MiB` (`2x ≤ 32`) | `≤ 16.00 MiB` |
| **타워 시트 (LRU 30초/1웨이브 유예)** | **V8 타워** | **`≤ 36.00 MiB`** | `≤ 18.00 MiB` |
| **VFX 통합 아틀라스 (`512×512` POT MipMap)** | **V8 VFX** | **`1.33 MiB`** (`vfx-atlas.webp ≤ 64 KiB`) | `1.33 MiB` |

#### 표 1.4c · V8 정량 Go / No-Go 관문표

| 지표 | V2/Q5 기존 실측 | V8 Go 목표 | No-Go (차단 기준) |
| --- | --- | --- | --- |
| 스트레스 평균 FPS (CPU 6×) | `59.85 fps` | **`≥ 56.0 fps`** (최저 허용 `≥ 52.0`) | `< 50.0 fps` 또는 품질 하향 지속 |
| W1~W20 통주 평균 FPS (CPU 6×) | `59.35 fps` | **`≥ 55.0 fps`** · 자동 정지 `0회` | `< 50.0 fps` 또는 자동 정지 `≥ 1회` |
| 프레임 간격 `p95` / 작업시간 `p95` | `18.5 ms` / - | **`≤ 18.5 ms`** (작업시간 **`≤ 10.0 ms`**) | `+10%` 초과 또는 작업시간 `> 12.0 ms` |
| 프레임 스파이크 (`> 50ms` / `> 100ms`) | `0` / `0` | **`0` / `0`** | `> 100ms ≥ 1회` 또는 `> 50ms ≥ 2회` |
| Spine `renderMesh` / 프레임 | `1,461` | **`≤ 1,550`** (V6 적용 시 `≤ 950/1,300`) | `> 1,600` |
| 타워·VFX 블렌드 전환 / 프레임 | ~44회 (추정) | **`≤ 4~6회`** (Z-Band 통합) | `> 8회` |
| `Graphics` 도형 호출 / 프레임 | `≤ 400 / 200 / 100` | **`≤ 280 / 140 / 70`** | 상한 초과 |
| 풀링 파티클 동시 활성 상한 | `120 / 72 / 36 / 16` | **`160 / 96 / 48 / 16`** (O(1) 프리리스트) | 상한 초과 또는 O(N) 탐색 |
| 60fps 핫 루프 GC 객체 할당 | 미계측 (다수 발생) | **`0 objects/frame`** | 매 프레임 `new Set`/배열/클로저 잔존 |
| 타워 디스크 용량 (`public/assets/r6/towers/`) | `14.0 MB` | **`≤ 8.5 MB`** (초기 3종 1x `≤ 2.2 MB`, 파일당 `≤ 512 KiB`) | `> 12.0 MB` or 단일 `> 512 KiB` |
| 활성 타워 GPU VRAM | ~80~140 MiB 피크 | **`≤ 36.0 MiB`** (고밀도 6종 동시 배치) | `> 48.0 MiB` |

---

## §2. 축 1 · 타워 비주얼 · 셰이더 · 조형 고도화 규격 (Blender 5.2 LTS 파이프라인)

### 2.1 23색 양자화 폐기 & 거리장 기반 소프트 외곽선
- **양자화 제거 ([pack.py](../../../tools/r6/blender/pack.py#L22-L40), [tower_game_pack.py](../../../tools/r6/blender/tower_game_pack.py#L66-L67))**: `snap_color()` 호출과 `SPRITE_COLORS` 23색 강제 스냅을 제거해 Blender의 부드러운 안티앨리어싱·베벨 그라데이션·금속 광택을 온전히 보존한다.
- **소프트 원형 외곽선**: 정사각 `ImageFilter.MaxFilter(2 * outline_px + 1)` 대신, **유클리드 거리장(또는 원형 가우시안 커널) 기반 다크 슬레이트(`#1E293B`) 외곽선**(`1x` 1.0px, `2x` 1.8px, 반투명 안티앨리어싱 엣지 적용)으로 교체해 V2 시안([v2-02-cohesive-units-harmony.webp](v2/mockups/v2-02-cohesive-units-harmony.webp))의 부드러운 선화를 구현한다.
- **QA 검사 개정 ([check.py](../../../tools/r6/qa/check.py#L63-L66))**:
  - 23색 완전 일치 강제(`palette_violations`)를 폐지하고 **V8 지능형 품질 게이트**로 전환한다:
    1. 타 계열 48px 실루엣 IoU `< 0.55`, 동일 타워 인접 진화 IoU `< 0.92` 유지([silhouette_iou](../../../tools/r6/qa/check.py#L37-L54)).
    2. **초반 Lv1~5 명도 하한선**: 불투명 픽셀 평균 상대 휘도 `Y ≥ 0.28` 강제(칙칙한 검은 덩어리 방지).
    3. **팔레트 조화도 검증**: 불투명 영역의 주조 색상이 건메탈/세라믹 톤 범주 내에 있고, 형광·원색 과포화(HSV 채도 > 0.78이 전체 면적 12% 초과)가 없도록 자동 검증.
    4. 알파 여유 여백(`outline_px` 보호), 피벗 범위, SHA-256 무결성 검증 유지.

### 2.2 하이브리드 PBR-툰 5요소 셰이더 ([mortar_render.py](../../../tools/r6/blender/mortar_render.py#L35-L113))
기존 `ShaderNodeEmission` 단일 경로를 폐기하고 **V7 세라믹 디오라마 환경광과 100% 동기화된 5요소 하이브리드 PBR-툰 셰이더**를 구축한다.

1. **주광 · 스카이 필라이트 동기화**: 주광 방향을 맵 제작기([scene.py](../../../tools/r6/map/scene.py#L72)) 및 [PRD-r6-v7-map-craft.md §1.1](PRD-r6-v7-map-craft.md#L32)의 `LIGHT_DIR = (CAMERA_RAY * 0.27 - RIGHT * 0.74 + Vector((0, 0, 0.72))).normalized()`에 정확히 일치시킨다. 주광은 따뜻한 햇빛(`#FFF6E5`), 반대편 반사 필라이트는 청량한 스카이 블루(`#9CC2E6`)로 그늘 면이 탁한 검정이 아닌 입체적인 쿨-슬레이트 색감을 띠게 한다.
2. **Soft Cel Shading + 베벨 하이라이트**: `ShaderNodeValToRGB`를 `CONSTANT`에서 **`B_SPLINE` 3~4단 소프트 램프**로 바꾸고, `ShaderNodeBevel`(radius `0.035`)과 법선 내적을 결합해 모서리 날에 선명한 하이라이트 엣지를 세운다.
3. **금속 스페큘러 & Fresnel 림라이트**: 강철·합금·금테 재질에 절제된 방향성 스페큘러(Roughness `0.34~0.46`)와 어두운 후면을 배경과 분리하는 Fresnel 림라이트(`pow(1 - dot(N, V), 3) * 0.22`)를 가산한다.
4. **Object 좌표 트라이플래너 미세 질감**: 16방향 회전 시 UV 왜곡이 없도록 `ShaderNodeTexCoord.Object` 기반 `NoiseTexture(scale=18, detail=4)`로 `±4%` 명도 변화를 주어 브러시 금속·무광 세라믹의 손맛을 살린다.
5. **Emissive 발광 코어 & 부드러운 패널라인**: 틸(`#3AE0C8`)·앰버(`#FFB638`) 코어/슬릿은 중심부가 밝게 빛나는 실제 발광(`Emission Strength 1.25~1.55`)으로 처리하고, `Freestyle` 주름선(`crease_angle = 48°`, 두께 `0.7px`, `#1E293B`, 알파 `0.72`)을 유지한다.

### 2.3 Lv1~20 재질 4단계 밝은 팔레트 재설계

| 단계 | 레벨 | 기존 (`SURFACES`) | V8 개선 재질 색조 & 포인트 |
| --- | :---: | :--- | :--- |
| **`steel`** | `Lv1~4` | `#1D242C` 암흑 슬레이트 (`×0.74` 뭉개짐) | **밝은 건메탈 슬레이트(`#4E5D6C`) + 강철 베벨(`#7A8B9C`)** + 선명한 틸/앰버 조준 슬릿 |
| **`alloy`** | `Lv6~10` | `#4A5563` 단색 선색 | **쿨 티타늄 합금(`#8A99A8`) + 딥 슬레이트 프레임(`#334155`)** 투톤 대비 |
| **`ceramic`** | `Lv12~16` | `#B8C0C8` 단일 은회 | **웜 세라믹 화이트(`#E6EBF0`) + 건메탈 관절(`#475569`)** (V3 웜 세라믹 UI · V7 세라믹 디오라마 통일) |
| **`gold-trim`** | `Lv18~20` | `#B8C0C8` + 제한 앰버 | **웜 세라믹(`#EEF2F6`) + 브러시드 샴페인 골드(`#E8A832`) + 고휘도 Emissive 코어** |

### 2.4 6종 타워 조형 · 자세 보정 & 초상화 동기화
- **`rail` ([tower_kit.py](../../../tools/r6/blender/tower_kit.py#L12))**: `RAIL_PITCH`를 `(47, 53, 57, 63)` → **`(10, 12, 14, 16)` 저각 정조준**으로 하향해 지상 적을 정면 겨냥하게 개선하고, 레일 사이 플라즈마 발광 슬릿 두께를 보강한다.
- **`prism` ([support_render.py](../../../tools/r6/blender/support_render.py#L145-L150))**: `amber-charge`의 ColorRamp 전 구간 평탄화를 제거하고, 수정 내부 코어만 화이트-골드로 발광하되 8면체 각 면의 날카로운 명암 각을 유지한다.
- **`mortar` ([mortar_kit.py](../../../tools/r6/blender/mortar_kit.py))**: 포구 내부 열기 반사·Lv1~5 포신 상면 하이라이트·유압 피스톤 크롬 대비를 강화한다.
- **`cryo` ([tower_kit.py](../../../tools/r6/blender/tower_kit.py#L249-L319))**: 공명 고리 내부 청록 발광 엣지 및 상단 부유 수정 다면체 굴절 하이라이트를 추가한다.
- **`hangar` ([hangar_kit.py](../../../tools/r6/blender/hangar_kit.py))**: 갑판 발진 레일 유도등 발광·드론 로터/추진 노즐 틸 포인트 강조.
- **`bastion` ([bastion_kit.py](../../../tools/r6/blender/bastion_kit.py))**: 전면 방벽 틸 충격 슬롯 발광 강화 + 레이더 접시 동심원 디테일 보강.
- **초상화 동시 갱신 ([build_portraits.py](../../../tools/r6/blender/build_portraits.py))**: 새 셰이더 재렌더 직후 6종×11형태 `128×128 @2x` 초상화 아틀라스(`towers/{id}/{id}-portraits.webp`)를 재발행한다.

### 2.5 16방향 정밀 총구(`muzzles`) 추출 & WebP 경량화
- **총구 좌표 자동 추출**: Blender 렌더 단계([tower_game_render.py](../../../tools/r6/blender/tower_game_render.py))에서 `RAIL_PORTS`·`MUZZLES`·드론 발진 좌표·프리즘 수정 중심의 3D 로컬 좌표를 직교 카메라로 투영해 16방향(0..15)별 **1x 피벗 기준 `(dx, dy)` 픽셀 오프셋 배열**을 `layout.json` → `manifest-v2.json` / `pack.json`에 기록한다.
- **스키마 확장 ([manifest.ts](../../../src/game/r6/manifest.ts#L93-L96))**:
  ```ts
  // towerForm 확장 (optional — 하위 호환)
  muzzles: z.array(z.array(z.tuple([z.number(), z.number()])).min(1).max(4)).length(16).optional(),
  attackMotion: z.enum(['procedural', 'sheet']).optional(),
  ```
- **경량 타이트 패킹**: `pack.py`·`tower_game_pack.py`에서 `lossless=True`를 **`cwebp -q 90 -alpha_q 100 -sharp_yuv -m 6`** 로 전환하고, `body`·`head`·`attack` 시트의 과도한 투명 여백을 타이트 크롭(피벗 좌표 동반 보정)하며, `2x` 최대 프레임 한계를 `256~320px`(개별 파일 `≤ 512 KiB`)로 최적화한다.

---

## §3. 축 2 · 타워 · 기물 공격 애니메이션 모션 공학 (Hybrid 60fps Engine)

### 3.1 연속 각도 선조준(Predictive Tracking) & `delta` 독립 회전 물리

```mermaid
stateDiagram-v2
  [*] --> IDLE: 비전투 / 사거리 내 적 없음
  IDLE --> TRACKING: 10Hz 분산 탐색으로 표적 포착
  IDLE --> IDLE: 연속 사인파 저속 경계 스윕
  TRACKING --> WINDUP: nextAttackTick - tick <= windupTicks
  TRACKING --> FIRE_PEAK: 쿨타임 0 첫 사격 (즉시 발사)
  WINDUP --> FIRE_PEAK: onFire / onStrike 이벤트 (0ms 싱크)
  WINDUP --> TRACKING: 표적 이탈로 사격 보류
  FIRE_PEAK --> RECOVER: 반동·바디 스쿼시·총구 VFX 동시 발동
  RECOVER --> WINDUP: 고속 연사 / 버닝 연속 사격
  RECOVER --> TRACKING: 잔여 진동 감쇠 완료
  RECOVER --> IDLE: 사거리 내 적 전멸
```

1. **O(T) 분산 표적 탐색**: [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts)가 `sync()` 중 기록한 `enemyPosOf(enemyId)`와 `domain.towers.towerStats()` 사거리를 사용해, **3틱마다 1회(10Hz, `tower.id % 3 === state.tick % 3`)**만 사거리 내 최우선 적(진행도 최대 + 비행 타격 가능 여부 일치)을 갱신하고 `view.trackedEnemyId`에 캐시한다.
2. **60fps `delta` 독립 스프링 회전 ([TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts))**:
   - `view.currentAngle`(rad), `view.angularVel`(rad/s)을 연속 실수로 유지하고, 매 프레임 `dt = Math.min(0.05, delta / 1000)`로 2차 감쇠 스프링을 적분해 60Hz/120Hz 환경에서 완전히 동일한 회전 속도를 보장한다.
   - `> 4`스텝 즉시 워프 스냅을 폐지한다. 실제 발사 시점(`onFire`/`onStrike`)에만 미처 따라가지 못한 잔여 오차가 45°를 넘을 경우 총구/빔은 실제 적 방향을 향하고 포두는 `0.06s` 내 고속 수렴시킨다.
   - **무기별 회전 물리 개성표**:

   | 타워 | 최대 각속도 (`maxSpeed`) | 감쇠비 (`ζ`) | 비전투/대기 거동 |
   | --- | :---: | :---: | :--- |
   | **`rail`** | `11.0 rad/s` | `0.78` (미세 오버슈트) | 1.6s 후 저속 ±18° 사인 스캔 |
   | **`mortar`** | `5.2 rad/s` | `1.00` (과감쇠 묵직함) | 정면 대기 + 미세 호흡 |
   | **`cryo`** | `0.8 → 4.5 rad/s` | 연속 자전 가속 | 코어 링 상시 저속 회전 |
   | **`prism`** | `7.5 rad/s` | `0.88` (유연한 부유) | 미세 부유 + 코어 맥동 |
   | **`hangar`** | `6.0 rad/s` | `0.92` | 관제 안테나 상시 레이더 스캔 |
   | **`bastion`** | `9.0 rad/s` | `0.85` | 레이더 접시 ±25° 0.6Hz 연속 스윕 |

### 3.2 `nextAttackTick` 활용 선행 예비동작(Wind-up) & 0ms 발사 싱크
- 도메인 상태의 `tower.nextAttackTick`([types.ts](../../../src/domain/types.ts#L198))을 읽기 전용으로 참조한다.
- `s.phase === 'BATTLE' && view.trackedEnemyId !== null && tower.nextAttackTick !== null`일 때, 남은 틱 `rem = tower.nextAttackTick - s.tick`이 `windupTicks`(타워별 `2~4틱`, 약 `67~133ms`) 이하이면 `WINDUP` 상태로 진입한다:
  - `rail`: 포두 총구 `glow` 밝기 상승 + 미세 후방 장전 긴장(`1px`)
  - `mortar`: Type B 시트 시 예비 거상(0~2번 프레임), Type A 시 포두 미세 들림(`y -1.5px`)
  - `cryo`: 코어 회전 가속 + 상단 `glow_core` 수축
  - `prism`: 수정 미세 팽창 + 앰버 코어 발광 증가
  - `hangar`: 갑판 유도등 점등 + 드론 살짝 들림
  - `bastion`: 전면 방벽 미세 후퇴 축적
- `onFire`/`onStrike` 이벤트가 도착하면 `attackAt = now`와 동시에 **정확히 피크 발사 프레임**과 총구 VFX를 **0ms 오차**로 동시 점화한다. 고속 연사(버닝/오라 가속)로 반동 중 다음 발사가 오면 0으로 리셋하지 않고 `recoilAmt = Math.min(1.25, recoilAmt * 0.35 + 1.0)`으로 부드럽게 중첩한다.

### 3.3 Type A / Type B 하이브리드 모션 & 중간 진화 깜빡임 `0건`
- **Type A (`rail`, 향후 파일럿 검증 후 `mortar`) — 60fps 절차적 서브픽셀 반동**:
  - 공격 시에도 Lv1~Lv20 해당 레벨의 **고유 `head` 시트를 교체 없이 그대로 유지**해 중간 진화(Lv2·4·8·10·14·16·20) 부품 소실 깜빡임을 **영구 제거**한다.
  - 발사 반동 곡선: `0~40ms` 급후퇴(`recoilPx = 4.5~7.5px`) → `40~260ms` 스프링 복원 + `head` 발사 피치 스쿼시(`scaleY 0.94~0.96`) + `45ms` 미세 `ADD` 틴트 총구 반사광.
- **Type B (`cryo`, `prism`, `hangar`, `bastion`, 및 검증 전 `mortar`) — 3D 키프레임 변형 + 외형 정합**:
  - 3D 내부 변형(고리 수축·위성 공전·드론 슬롯 비움·방벽 전개)은 무기 4단계 시트를 사용하되, Lv20 전용 `yaw`·`recoil` 장식(예: `mortar`의 `ballistics-dome`·`gilded-muzzles`, `cryo`의 `frost-crystal`)이 Lv18 공격 시트 전환 시 사라지지 않도록 ① 해당 부품을 `body`(ground) 슬롯에 통합하거나 ② Lv20 핵심 차이를 공격 시트와 정합해 **모든 레벨에서 공격 중 부품 소실 0건**을 달성한다.
- **몸체(`body`) 반동 스쿼시 & 접촉 그림자 연동 (전 6종)**:
  - 발사 순간 `body`도 미세 스쿼시/킥을 수행한다: `mortar`(`scaleX 1.055, scaleY 0.925, y +1.6px`), `rail`(반동 역방향 `1.4px` 킥 + `scaleY 0.97`), `bastion`(`scaleX 1.04, scaleY 0.96`), `cryo`/`prism`(`scaleY 1.03`), `hangar`(`y +0.8px`).
  - V7 `contact_shadow`(`DEPTH.ground + 0.45`, 폴백 `r6.vfx.atlas` `tower_shadow`)도 스쿼시와 연동해 `1.04×` 확장된다.

### 3.4 드론(`hangar`) 4단계 비행 곡선 & 설치·진화·환경광 연출
- **드론 4단계 비행 ([TowerLayer.ts](../../../src/game/layers/TowerLayer.ts#L86-L188))**:
  1. `LAUNCH (0~180ms)`: 갑판에서 `scale 0.65 → 1.0`, `altitude 0 → 26px` 급상승 + 하방 분사 `trail_smoke` 2개 + 틸 유도등 점멸.
  2. `CRUISE (180~420ms)`: 베지어 곡선 접근 + `40ms` 간격 제트 트레일(`glow_core` 소형) + 지면 `tower_shadow`(`DEPTH.overlay + 0.8`) 동반 이동.
  3. `STRAFE (420~780ms)`: 표적 주위 타원 선회 + 3~4연발 Stretched-Quad 플라즈마 볼트(`beam_core`) + 피격 `spark_streak`.
  4. `DOCK (780~1050ms)`: 격납고 귀환 감속 착지 + 미세 착지 먼지. (품질 0 전용으로 Lv12+ 다연발 시 최대 2기까지 순차 발진 허용.)
- **설치 · 진화 · 버닝 · 환경광 연동**:
  - **설치**: 설치대 홀로그램 틸 `ring_shock` 확장(`220ms`) + `14px` 드롭 착지 탄성 스쿼시(`180ms`) + 먼지 퍼프 3개.
  - **진화**: 2레벨 외형 진화 시 상승 에너지 기둥(`beam_glow`) + 스파크 4개; Lv6/12/18 무기 진화 시 이중 링 + 앰버/틸 버스트 8개.
  - **버닝**: `burningUntilTick > tick` 동안 타워 상단 글로우 앰버 고조 + 400ms 간격 불티 1개 상승(품질 0 전용).
  - **바이옴·주야간 환경광 틴트**: V6 몬스터 PRD([PRD-r6-v6-monster-craft.md §4.3](PRD-r6-v6-monster-craft.md#L237-L238)) 및 V7 맵 PRD([PRD-r6-v7-map-craft.md §1.2](PRD-r6-v7-map-craft.md#L48))와 **100% 동일한 5종 곱셈 틴트**(`meadow-day: 0xfffcf5`, `river-day: 0xf4fbfc`, `ochre-day: 0xfff6eb`, `snow-day: 0xf2f7ff`, `dark: 0xe6eef8`)를 타워 `body`/`head`에 적용하며, 상단 발광 `glow`는 `BLEND_ADD`(`DEPTH.fx - 50`)로 유지한다.

---

## §4. 축 3 · 다층 전투 VFX 아키텍처 & 적 기물 피격·상태이상 상호작용

### 4.1 `512×512` POT VFX 아틀라스 (`r6.vfx.atlas`, 4×4 = 16셀 × `128×128px`)
오프라인 생성 WebP `public/assets/r6/vfx/vfx-atlas.webp`(`≤ 64 KiB`, `512×512` POT, `LINEAR_MIPMAP_LINEAR`, 셀당 사방 **8px 투명 패딩**으로 밉맵 번짐 0px; 미존재·오류 시 런타임 캔버스 절차적 폴백)로 16개 고해상도 소프트 VFX 프레임을 제공한다.

| 셀 | 프레임 ID | 용도 & 렌더 방식 | 셀 | 프레임 ID | 용도 & 렌더 방식 |
| :---: | :--- | :--- | :---: | :--- | :--- |
| `0` | `beam_core` | 둥근 끝단 순백 코어 바 (Stretched-Quad `ADD`) | `8` | `fire_bloom` | 곡사·보스 폭발 화구 플룸 (`ADD`) |
| `1` | `beam_glow` | 가우시안 소프트 발광 바 (Stretched-Quad `ADD`) | `9` | `ground_crater` | 방사 균열 + 그을음 탄흔 (`NORMAL`) |
| `2` | `muzzle_cone` | 방향성 총구 화염 원뿔 (`ADD`) | `10` | `frost_shard` | 다면 얼음 결정 스파이크 (`ADD`) |
| `3` | `muzzle_star` | 비대칭 4방향 플레어 섬광 (`ADD`) | `11` | `prism_node` | 다이아몬드 프리즘 굴절 섬광 (`ADD`) |
| `4` | `ring_shock` | 외곽 선명 + 내부 소프트 충격파 고리 (`ADD`) | `12` | `spark_streak` | 고속 방향성 스파크 줄기 (`ADD`) |
| `5` | `hex_pulse` | 육각 격자 패턴 냉기 파동 고리 (`ADD`) | `13` | `debris_poly` | 다각형 파편 (`NORMAL`) |
| `6` | `shell_orb` | 코어 밝고 꼬리 진한 곡사 포탄 본체 (`ADD`) | `14` | `tower_shadow` | 부드러운 타원 접지/드론 그림자 (`NORMAL`) |
| `7` | `trail_smoke` | 다층 소프트 연기 구름 (`NORMAL`) | `15` | `glow_core` | 방사형 코어 발광 & 버프 펄스 오브 (`ADD`) |

### 4.2 O(1) 제로-할당 `CombatVfx` 풀 아키텍처
- **O(1) 파티클 풀 (`POOL_SIZE = 160`)**:
  - `freeStack: Int16Array(160)` + `activeList: Int16Array(160)` + `activeIndexOf: Int16Array(160)` 조합으로 스폰 `O(1)`, 만료 제거 스왑-팝 `O(1)`, 프레임 업데이트 시 실제 활성 `activeCount`개만 순회.
  - `ParticleSlot` 확장 필드: `scaleX0, scaleX1, scaleY0, scaleY1`(지면 타원 투영 `R6_MAP_SQUASH` 및 Stretched-Quad 길이×두께 표현), `easeMode`(`0: linear | 1: outQuad | 2: outExpo | 3: pulse`), `zBand`(`0..3` 고정 대역).
- **클로저-프리 Cue 풀 (`MAX_CUES = 96`)**:
  - 기존 `this.add(dur, age => ...)` 익명 클로저 생성을 **완전 폐지**하고, 사전 할당 고정 구조체 `CueSlot` 풀(태그드 유니온 `kind: 'rail' | 'cryo' | 'prism' | 'bastion' | 'scorch' | 'mortarTrail'`) + 평탄화 좌표 버퍼 `pointsX: Float32Array(8)`, `pointsY: Float32Array(8)`로 매 발사 힙 할당 **`0 B`**를 달성한다.

### 4.3 6종 타워별 시그니처 다층 VFX 규격 (색약 팔레트 100% 연동)

| 타워 | 발사 · 총구층 | 비행 · 빔층 (핵심선 `Graphics` + 발광 `Atlas`) | 착탄 · 피격 · 진화 스케일 |
| --- | --- | --- | --- |
| **레일 포탑** | `muzzleOffsets` 끝단 `muzzle_cone` + `muzzle_star` + 잔열 `trail_smoke` | `r6:vfx:air` 핵심선(1.5px) + `beam_glow` Stretched-Quad(틸 `6→10px`) + `beam_core` Stretched-Quad(순백, 90ms) + 궤적 중간 `ring_shock` 2~3개 | 관통 대상마다 진행 방향 원뿔로 `spark_streak` 3~5개 분사. 무기 I→IV 두께·고리 수 증가 |
| **곡사 포대** | `muzzleOffsets` `muzzle_cone`(앰버) + 폭압 `ring_shock` | 회전 `shell_orb` + `r6:vfx:shell` 궤적선 + 45ms 간격 `trail_smoke` 도트 + 착탄 예고 축소 링 | **4층 폭발**: `glow_core` 55ms 섬광 → `fire_bloom` + 타원 `ring_shock` → 중력 `spark_streak` 5~8개 + `trail_smoke` → `ground_crater` 700ms (+ Lv12+ 여진 2차 폭발) |
| **냉각 중계탑** | 상단 코어 `glow_core` 청백 펄스 | `r6:vfx:ground` 핵심 사거리 원 + `hex_pulse` 타원 파동(`R6_MAP_SQUASH` 반영, 340ms) + 지면 서리 `trail_smoke` | 피격 적 발밑 `frost_shard` 얼음 결정 상승 후 소멸 |
| **프리즘 탑** | 주수정 중심 `prism_node` 앰버-화이트 펄스 | 연쇄 지연 `120ms → 55ms` 쾌속화. 구간별 `beam_glow` + `beam_core` + 2분절 지글 핵심선(`r6:vfx:air`) | 연쇄 적마다 `prism_node` 굴절 폭발 섬광 + `spark_streak` 2개 |
| **드론 격납고** | 갑판 틸 유도등 점멸 + 이륙 `trail_smoke` | 비행 중 40ms 간격 제트 트레일 + 지면 `tower_shadow` + `beam_core` 고속 연사 볼트 | 선회 사격 피격 시 `spark_streak` 2개, Lv12+ 최대 2기 편대 |
| **방벽 기지** | 방벽 전개 충격 + 코어 `glow_core` | `r6:vfx:ground` 부채꼴 판독면 + **3중 시간차 `ring_shock` 파동**(0 / 50 / 100ms) + 지면 `spark_streak` | 연결된 아군 선을 타고 `glow_core` 펄스 오브 이동(`180ms`) → 도착 시 아군 발밑 `ring_shock` 공명 |

### 4.4 적 기물(Spine) 피격 · 상태이상 · 처치 상호작용 (V6 연계)
- **6종 전 타워 피격 파편 (`CombatVfx.onHit`)**: `rail` 전용 분기를 제거하고 6종별 속성 피격 파편(`rail`: 시안/은회 스파크, `mortar`: 여진 시 앰버 파편, `cryo`: 청백 결정, `prism`: 앰버-화이트 굴절 섬광, `hangar`: 틸/앰버 볼트 스파크, `bastion`: 틸 충격 파편)을 생성한다(동일 적 `120ms` 스로틀 + 풀 캡 엄수). 이는 V6 몬스터 `WP-M4`의 무기별 본체 피격 리액션([PRD-r6-v6-monster-craft.md §3](PRD-r6-v6-monster-craft.md#L180-L182))과 동일 `hit` 이벤트에서 상승 작용을 낸다.
- **0-추가패스 상태이상 틴트 연동**: V6 몬스터 `WP-M4`의 `getOverlayTint()` 훅을 재사용해 중복 `renderMesh` 오버라이드 없이 화상(`burns`) 불씨 파티클(`CombatVfx` `spark_streak`, 500ms 간격, Q0 전용)만 깔끔히 결합한다.
- **보스 처치 시그니처**: 3중 `ring_shock` + 종족 색 `debris_poly` 8개 + `fire_bloom` + 기존 120ms 감쇠 카메라 미세 진동(`bossPunchOffset`).

---

## §5. 자동 화질 4단계(`renderQuality 0~3`) & `reducedMotion` 강등 매트릭스

| 기능 항목 | `0단계 (최고)` | `1단계 (균형)` | `2단계 (절전)` | `3단계 (초경량)` | `reducedMotion` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 타워 시트 해상도 | `2x` (`256~320px`) | `1x` (`128~160px`) | `1x` | `1x` (캔버스 `0.75×`) | 현재 해상도 |
| 타워 접촉 그림자 (`contact_shadow`) | 활성 (스쿼시 연동) | 활성 (정적) | 활성 (정적) | **생략** | 활성 (정적) |
| 타워 상단 글로우 (`glow_core`) | 활성 (호흡 맥동) | **생략** | **생략** | **생략** | **생략** |
| 선조준 회전 보간 | 10Hz 탐색 + 60fps 스프링 | 10Hz + 60fps 스프링 | 5Hz 탐색 + 저속 보간 | 발사 시 방향 맞춤 | **즉시 전환(보간 0)** |
| 바디 반동 스쿼시 & 착지 드롭 | 활성 | 활성 (50% 진폭) | **생략** | **생략** | **생략(알파 페이드만)** |
| `Graphics` 도형 호출 상한 | `280` | `140` | `70` | `70` | `140` |
| `CombatVfx` 파티클 풀 캡 | `160` | `96` | `48` | `16` | `16` (정적 감쇠) |
| 레일/프리즘 빔 레이어 | 핵심선 + 글로우 + 코어 + 링 | 핵심선 + 글로우 | 핵심선만 | 핵심선만 | 핵심선만 (고정) |
| 곡사 포탄 연기 트레일 & 예고 링 | 활성 | **연기 도트 생략** | **예고 링도 생략** | 궤적선만 | 궤적선만 (아크 0) |
| 드론 비행 & 편대 | 최대 2기 + 제트 + 그림자 | 1기 + 그림자 | 1기(트레일 생략) | 짧은 직선 연사 | 짧은 직선 연사 |
| 6종 타워 피격 파편 수 | 타워당 `2~5개` | `1~2개` | `1개` (180ms 스로틀) | **생략(보스만 1개)** | `1개` (정적) |
| 화상 불씨 파티클 | 활성 (500ms 간격 1개) | **생략** | **생략** | **생략** | **생략** |
| 설치·진화·버닝 연출 | 풀 버스트 + 불티 | 링 1개만 | **생략** | **생략** | 알파 페이드만 |
| 바이옴/주야간 타워 환경광 틴트 | 활성 (5종 틴트) | 활성 | **생략** | **생략** | 활성 |

---

## §6. 단계별 실행 로드맵 (`WP-T0` ~ `WP-T6`) & 배타적 파일 소유 경계

```mermaid
flowchart LR
  T0["WP-T0: 성능 계측 확장 · 기준선 잠금"] --> T1["WP-T1: 모션 코어 · O(T) 선조준 · Z-Band"]
  T1 --> T2["WP-T2: O(1) CombatVfx · 512² 아틀라스 · 6종 다층 VFX"]
  T0 --> T3["WP-T3: Blender 셰이더 개편 · 레일 파일럿 (Gate P1)"]
  T3 --> T4["WP-T4: 5종 일괄 재렌더 · 초상화 · Type A/B 시트 최적화"]
  T2 --> T5["WP-T5: 설치·진화·버닝·환경광 폴리싱"]
  T4 --> T5
  T5 --> T6["WP-T6: 통합 성능·시각 QA · wiki:sync"]
```

### 배타적 파일 소유 및 3트랙 무충돌 경계
- **V8 타워·VFX 전담 범위**: `src/game/layers/TowerLayer.ts`, `src/game/layers/EffectLayer.ts`, `src/game/layers/shared.ts`(Z-Band 상수 조율), `src/game/r6/TowerPlayback.ts`(V7 `WP-G0` 선행 후 직렬 합류), `src/game/r6/CombatVfx.ts`, `src/game/r6/vfxTiming.ts`, `src/game/r6/BattleAssets.ts`(타워 LRU 메서드만), `src/game/r6/manifest.ts`(`towerForm` 필드만), `public/assets/r6/vfx/**`, `public/assets/r6/towers/**`, `public/assets/r6/manifest-v2.json`(타워·VFX 키 부분 병합), `tools/r6/blender/**`, `tools/r6/qa/**`, `tests/unit/r6-tower-*`, `tests/unit/r6-vfx-*`, `tests/e2e/r6-vfx.spec.ts`, `tests/e2e/r6-battlefield.spec.ts`, `tests/e2e/r6-quality-perf.spec.ts`(가산 지표만 직렬 추가).
- **무침범 경계**: V3 UI (`src/ui/**`) · V4 Audio (`src/ui/audio/**`, `server/**`) · 도메인 엔진 (`src/domain/**`) · V6 몬스터 리깅 (`tools/r6/spine/**`, `public/assets/r6/monsters/**`, `enemyDisplay.ts` 훅 구조) · V7 맵 지형 (`tools/r6/map/**`, `public/assets/r6/map/**`, `GroundLayer.ts`, `AmbientLayer.ts`) · 타 세션 미커밋 문서(`wiki/*`, `docs/README.md`, `llms.txt` — `WP-T6` 최종 통합 시점에만 `npm run wiki:sync` 실행).

---

## §7. 검증 전략 · 리스크 대응 및 폴백 계획

### 7.1 다층 검증 체계
1. **단위 시험 (Vitest)**:
   - `tests/unit/r6-tower-motion.test.ts` (신규 예정): `delta` 독립 연속 각도 회전 보간, `nextAttackTick` 예비동작 트리거, `O(T)` 분산 스캔 주기, Type A/B 하이브리드 프레임 매핑 검증.
   - `tests/unit/r6-vfx-pool.test.ts` (신규 예정): O(1) 프리리스트 풀 스폰/스왑-팝 무결성, `CueSlot` 재사용, 3트랙 Z-Band `depth`와 `BlendMode` 단조 매핑 검증.
   - `tests/unit/r6-manifest-muzzles.test.ts` (신규 예정): `muzzles`·`attackMotion` 선택 필드 하위 호환 및 `manifest-v2.json`·`pack.json` 스키마 파싱 검증.
   - Python QA 시험: `python3 -m unittest tools/r6/qa/test_check.py` (실루엣 IoU, Lv1~5 명도 하한, 조화도 게이트).
2. **E2E · 시각 · 성능 시험 (Playwright `--workers=1` + `resource-guard`)**:
   - [r6-vfx.spec.ts](../../../tests/e2e/r6-vfx.spec.ts): 6종 타워 공격 효과 + 드론 이착륙 + 다층 VFX 회귀 및 시퀀스 스크린샷 검수.
   - [r6-battlefield.spec.ts](../../../tests/e2e/r6-battlefield.spec.ts): 타워 해금·진화·레벨별 시트 전환 및 중간 진화 부품 유지 확인.
   - `R6_PERF_STRICT=1 npx playwright test tests/e2e/r6-quality-perf.spec.ts --workers=1`: CPU 6배 스트레스(적 40+보스 2+타워 20) `FPS ≥ 56`, `p95 작업시간 ≤ 10ms`, 블렌드 전환 `≤ 4~6회/프레임`, `renderMesh ≤ 1,550` (V6 적용 시 `≤ 950/1,300`), `> 50ms = 0`, 타워 VRAM `≤ 36 MiB`.
   - `npm run test:r6-perf`: W1~W20 통주 완주 및 자동 정지 `0회`.

### 7.2 5대 기술 리스크 및 폴백 대책

| 리스크 | 발생 징후 | 선제 대응 · 복구 폴백 |
| --- | --- | --- |
| **1. PBR-툰 셰이더 48px 축소 시 명암 뭉개짐** | 작은 화면에서 타워 모서리가 밋밋하게 보임 | `WP-T3` 레일 파일럿(Gate P1)에서 `48px`·`1x`·`2x` 비교판을 먼저 검증하고, Soft Cel 대비 폭과 Bevel/Fresnel 강도를 조절 |
| **2. `-q 90` 손실 WebP의 1px 발광 슬릿 색 번짐** | 틸·앰버 얇은 선이 탁해짐 | `-sharp_yuv` 옵션 필수 적용. 1px 슬릿 손상 시 해당 시트만 `-q 94` 상향 또는 무손실 예외 지정 |
| **3. `r6-vfx.spec.ts` `commandBuffer.length` 단언 깨짐** | VFX를 아틀라스로 옮겨 `Graphics` 명령이 0이 됨 | 판독 핵심선(`r6:vfx:air` 레일/프리즘, `r6:vfx:ground` 냉각/방벽/착탄, `r6:vfx:shell` 궤적)은 반드시 `Graphics`에 유지 |
| **4. CPU 6× 스트레스 `p95` 상승** | 160파티클 또는 바디 스쿼시로 프레임 시간 증가 | 피처별 `renderQuality` 분기 및 킬스위치로 즉시 1단계 하향(파티클 캡 120 복원 또는 트레일 도트 비활성) |
| **5. 중간 진화 부품 위치 재조정 시 실루엣 IoU 변화** | `check.py` 타 계열 IoU `≥ 0.55` 또는 진화 정체 | `WP-T4`에서 165쌍 타 계열 IoU `< 0.55`와 인접 단계 IoU `< 0.92`를 매 타워 재렌더마다 자동 검증 |
