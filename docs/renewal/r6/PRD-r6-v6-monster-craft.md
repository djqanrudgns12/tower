# R6 V6 몬스터 퀄리티 · 애니메이션 · V3 융합 · 성능 최적화 PRD · 「살아 숨 쉬는 원정 군세」 (`PRD-r6-v6-monster-craft`)

- **문서 ID**: `PRD-R6-V6-MONSTER-CRAFT`
- **작성일**: 2026-12-10
- **기준 커밋**: `c8e44457` (`main`)
- **계보**: [PRD-r6.md](PRD-r6.md) · [PRD-r6-v2.md](PRD-r6-v2.md) · [PRD-r6-v2-companion.md](PRD-r6-v2-companion.md) · [R6_QUALITY_UPGRADE_PLAN.md](R6_QUALITY_UPGRADE_PLAN.md) · [RENDERING_QUALITY_ARCHITECTURE.md](v2/RENDERING_QUALITY_ARCHITECTURE.md) · [monster-pipeline.md](tech/monster-pipeline.md)의 몬스터 파이프라인·렌더링·성능 자산을 단일 기준(SSOT)으로 승격·통합
- **세부 실행 계획**: [세부 실행 계획서 (`WP-M0` ~ `WP-M8`)](v6/DETAILED_EXECUTION_PLAN.md)

---

## §0. 현행 몬스터 시스템 전수 실측 진단 (7대 근본 결함 & 실측 증거)

배포 중인 Spine 리깅 40개(5종족 × 20개체 = 100개체, `public/assets/r6/monsters/*/*.json`), 아틀라스 5장(`public/assets/r6/monsters/*/*.webp`), 제작 파이프라인(`tools/r6/spine/*.py`, `*.mjs`), 런타임 렌더러([EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts), [enemyDisplay.ts](../../../src/game/r6/enemyDisplay.ts), [BattleAssets.ts](../../../src/game/r6/BattleAssets.ts)) 및 최신 V3 디오라마 전장([meadow-day-2x.webp](../../../public/assets/r6/map/meadow-day-2x.webp))과 타워(`public/assets/r6/towers/`)를 전수 실측 대조한 결과, 다음 7가지 구조적 결함이 확인되었다.

| # | 현행 결함 | 코드 · 자산 실측 근거 |
| :---: | :--- | :--- |
| **1** | **[P0 · 치명 버그] 다리 보유 37/37 리깅 전부의 ‘이중 반전’ 동시 진자 보행** | 배포 리깅 40개 전수 감사 결과, 다리를 가진 **37개 리깅 전부**(`infantry`, `runner`, `armored`, `boss`, `insect-special` 6다리 포함)에서 좌우·앞뒤 다리가 `t = 0`에 **동일 부호·동일 각도**(`+14°`, `+21°`, `+16°`)로 동시에 흔들린다. 원인은 [rigs.py](../../../tools/r6/spine/rigs.py#L234-L278)에서 `sign = 1 if phase else -1`로 각도 부호를 반전한 뒤, `_eval_loop(..., (0.5 if phase == 0 else 0.0) * duration, pts)`로 반주기(`180°`) 위상 시프트까지 **이중 적용해 서로 상쇄**시켰기 때문이다(`(-1) × shift(180°) = +1`). 반면 `arm-*`은 반주기 시프트가 없어 정상 교차하므로 상·하체 보행이 어긋난다. |
| **2** | **[P0 · 미연결 자산] Stage 2b 가중치 메시 & 접지 발 키의 실전 0% 적용** | 배포 리깅 40개(`1,011`개 부착물) 실측 결과 **`MeshAttachment = 0개`**, **`constraints = 0개`**이며 전량 강체 사각형(`RegionAttachment`)이다. [mesh_weights.py](../../../tools/r6/spine/mesh_weights.py#L34-L79)(`build_two_bone_limb_mesh`, `build_soft_mesh`)와 [rigs.py](../../../tools/r6/spine/rigs.py#L364-L375)(`bake_grounded_foot_keys`)는 [test_monsters.py](../../../tools/r6/spine/test_monsters.py#L334-L355)에만 연결됐고 [monsters.py](../../../tools/r6/spine/monsters.py)·[batch.py](../../../tools/r6/spine/batch.py)에서는 미호출 상태다. 선행 결함으로 [check-runtime.mjs](../../../tools/r6/spine/check-runtime.mjs#L80-L87)는 `RegionAttachment` 속성(`x, y, scaleX, scaleY`)만 검사하고, [rig-poses.mjs](../../../tools/r6/spine/rig-poses.mjs#L45)는 `MeshAttachment.computeWorldVertices` 호출 시 Spine 4.3 필수 첫 인자 `skeleton`이 누락돼 있다([PhaserMesh2DRenderer.js](../../../node_modules/@esotericsoftware/spine-phaser-v4/dist/renderers/PhaserMesh2DRenderer.js#L99) 대조 확인). |
| **3** | **[P0 · 원본 해상도 폐기] 보스·핵심 파츠 2~5.6배 축소 폐기 & DPR2 업스케일 블러** | 원본 시트(`asset-source/r6/monsters/*/*/sheet.png`, `1536×1024`)는 파츠당 `150~232px` 고해상도이나 [cut_parts.py](../../../tools/r6/spine/cut_parts.py#L190-L238)가 일괄 `256×256`(`ppu=3`)으로 축소해 `human/boss-t4/head`(`162×180 → 38×42`, 4.29× 폐기), `machine/boss-t4/head`(`190×184 → 34×33`, 5.59× 폐기), `human/infantry/T1/body`(`149×184 → 52×64`, 2.88× 폐기) 등 고주파 디테일을 버린다. `r6Overview`(`730×454`) + `r6EnemyScale` 압축 반영 실측 시 **`1440×900 DPR2`(`z=2.825`)**에서 보스 T1 **`0.727`**, T4 **`0.693` texel/물리px**(`1.38~1.44×` 확대 블러)로 떨어지고, **`1920×1080 DPR2`(`z=3.348`)**에서는 중장갑 T4 **`0.876`**, 보스 T1 **`0.613`**·T4 **`0.585`**까지 저하된다. 반면 V3 지형(`2090×1308`, DPR2 `1.013`)과 2x 타워(`384px`)는 선명해 전장 내 화질 격차가 크다. 5종족 아틀라스(`elf` `2048×256` 735,602B, 나머지 4종 `2048×512` 343~424KB)는 `2048×2048` 상한의 1/4~1/8만 사용 중이다. |
| **4** | **[P1 · 전투 반응성 공백] 상태이상 본체 무반응 · 단일 사망 · 단일 보스 스킬 · v1 레거시 표식** | ① [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts#L393)의 `if (!this.assets) this.tint(...)` 때문에 R6 Spine 몬스터는 냉기·화상·기절·취약 시 본체 반응이 0이다(체력바 옆 도형만 표시). ② 100개체(비행체·수레·바위·기계 포함) 전부 `fall`이 뒤로 `68°` 눕기 1종이다. ③ 보스 20종 모두 `boss-skill` 1종(`0.76s`)만 가지며, `bossMarks()`([EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts#L72-L73))가 아직 v1 갈색/크림(`PALETTE.outline`, `PALETTE.cream`)을 그린다. ④ [enemyDisplay.ts](../../../src/game/r6/enemyDisplay.ts#L65-L79)의 `r6EnemyStridePx`가 리깅 실측 보폭과 단절된 고정 상수(`28~36px`)다. |
| **5** | **[P1 · V3 디오라마 융합 부재] 어두운 R04 선화·고정 그림자·이중 카본 테두리 이질감** | 구 R04 어두운 등고선 전장(`#12161B`)용 굵은 순흑 외곽선 + 고정 단색 카본 타원 그림자([EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts#L601-L605), `alpha 0.24`)가 밝은 햇살 V3 디오라마([meadow-day-2x.webp](../../../public/assets/r6/map/meadow-day-2x.webp)) 위에서 스티커처럼 떠 보인다. 또한 [enemyDisplay.ts](../../../src/game/r6/enemyDisplay.ts#L33-L48) `lightGround=true` 분기가 이미 굵은 검은 선화가 있는 개체 바깥에 카본 4방위 패스를 덧칠해 탁한 이중선과 과도한 제출을 유발한다. |
| **6** | **[P0 · 런타임 성능/GC 병목] 매 스폰 할당 · 5× 외곽 패스 · 스로틀 우회 · 아틀라스 누적** | ① [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts#L539)는 매 스폰마다 `scene.add.spine(...)`(스켈레톤+`Mesh2D` 11~14개 신규 할당) 후 사망 시 `destroy()`한다. ② 외곽 활성 개체는 `renderMesh`를 **5배 제출**해 40기 혼전 시 `1,600~2,200회/프레임`을 소모한다. ③ [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts#L170) `onKill`이 `object.addToUpdateList()`를 호출해 화질 2~3단계에서도 쓰러지는 스켈레톤이 매 프레임 갱신된다. ④ 확대 모드(`magnify`)에서 화면 밖 적의 `updatePose`를 건너뛰지 않고, [BattleAssets.ts](../../../src/game/r6/BattleAssets.ts#L301-L330) `prepareWave`는 등장 종족 아틀라스를 누적 적재만 하고 해제하지 않는다. |
| **7** | **[P2 · 계측 공백] 텍셀 밀도 계산식 누락 및 프로파일링 지표 부재** | [r6-quality-perf.spec.ts](../../../tests/e2e/r6-quality-perf.spec.ts#L245)의 `avgTexelPerCssPx` 계산에 `ppu` 인수가 빠져 실제 텍셀 밀도를 오계산하며, `1440×900 DPR2` 보스 텍셀 밀도, `EnemyLayer` `updatePose` CPU 시간, 스폰/처치 GC 힙 증분 계측이 없다. |

---

## §1. 제품 비전 · 7대 불변 원칙 (`Non-Negotiables`)

- **비전**: **「살아 숨 쉬는 원정 군세 (Living Diorama Legion)」** — 3차원 하이브리드 디오라마 전장과 강철·세라믹 타워 위에서 5종족 100개체가 각자의 무게중심과 관절 탄성으로 걷고, 피격·상태이상·보스 기믹에 즉각 반응하며, 저사양 교실 크롬북부터 Retina/4K 화면까지 병목 없이 60fps로 선명하게 작동하는 R6 몬스터 아키텍처 완성.

1. **병목 절대 방지 헌장 (Zero-Bottleneck First)**: 어떤 시각·모션 개선도 `1366×768 DPR1 CPU 6× 감속` 스트레스(적 40 · 보스 2 · Lv18 타워 20 연사) 성능 관문을 1ms라도 후퇴시킬 수 없다. 모든 신규 시각 기능은 **기존 낭비(5× 외곽 패스·매 스폰 GC·화면 밖 갱신·falling 스로틀 우회)를 먼저 제거해 확보한 CPU/GPU 여유 예산 안에서만** 투입하며, 화질 0~3단계 회로 차단기(Circuit Breaker)를 의무 탑재한다.
2. **도메인 결정론 · 밸런스 무변경 (Zero Gameplay Drift)**: `src/game/**`는 `RunState`·`DomainEvent` 읽기 전용을 유지하고 `src/domain/**` 전투·경제 판정을 일절 수정하지 않는다. `Math.random()` 사용을 전면 금지하며 모든 흔들림·파편·변주는 엔티티 ID·틱 기반 결정론 연산만 사용한다. [eslint.config.js](../../../eslint.config.js) 계층 경계 위반 `0건`.
3. **원화 재작화 0장 핵심 완결 (Phase 1~3) + 선택 리메이크 분리 (Phase 4)**: Phase 1~3의 모든 애니메이션·가중치 메시·해상도 복원·V3 융합·성능 최적화는 기존 `asset-source/r6/monsters/*/*/sheet.png` 100개체를 100% 재활용해 완결한다. 보스 20종 고밀도 페인팅 리메이크(Phase 4)는 독립 확장 트랙으로 분리한다.
4. **런타임 Constraint · FBO · Clipping 영구 0 원칙**: Spine 런타임 `ik`·`transform`·`path`·`physics` 제약, `ClippingAttachment`, Phaser `Filters`·전면 FBO 후처리는 영구 `0개`를 고수한다(화질 2단계 50/100ms 자세 스로틀 호환, Y-깊이 정렬 보존, FBO VRAM 폭증 원천 차단).
5. **기존 계약 100% 무회귀 (Zero-Regression)**:
   - [r6-monster-assets.test.ts](../../../tests/unit/r6-monster-assets.test.ts)의 동종족 보스 최소 높이 ≥ 일반 최대 높이 × `1.4` (걷기 16샘플 전수) 및 T1 ≤ T2 ≤ T3 ≤ T4 단조 증가 보존
   - `1x` 아틀라스 종족당 `≤ 768 KiB`, `pot=true`, `MipMapLinearLinear/Linear`, 알파 0-변형, `batch.json` SHA-256 일치
   - [r6-enemy-motion.test.ts](../../../tests/unit/r6-enemy-motion.test.ts) 기존 export 시그니처 호환, `reducedMotion` 접근성 준수, 색약 팔레트([r6BattlePalette](../../../src/game/r6/manifest.ts#L65)) 연동
6. **2D 화풍 일관성 (2D-Only Monsters)**: 경질 종족(`machine`·`stone`)만 Blender 3D 파츠를 혼용하지 않는다. 100개체 전체를 고밀도 2D Spine + 컬러드 라인아트·조명 후처리로 통일한다.
7. **공립학교 초등 3~6학년 정서 안전**: 피격·상태이상·사망 연출에서 피·신체 훼손·공포 묘사를 금지하고, 파편·스파크·잎사귀·먼지·전술 표식 중심의 명료하고 건전한 촉각적 피드백만 사용한다.

---

## §2. 성능 · 최적화 · 병목 절대 방지 아키텍처 (Performance & Anti-Bottleneck Charter)

### §2.1 프레임 시간 · 제출 수 · VRAM · 전송 하드 캡

1. **프레임 작업시간 예산 분배 (`1366×768 DPR1 · CPU 6× 감속 · 적 40 + 보스 2 + Lv18 타워 20` 기준, 총합 `≤ 12.0ms`)**:

| 단계 / 계층 | 현행 병목 요인 | 목표 상한 (CPU 6×) | 개체당 / 단위 예산 |
| --- | --- | ---: | --- |
| `RunController` 30Hz 시뮬레이션 | — | `≤ 1.5 ms` | 틱당 |
| `GroundLayer` + `TowerLayer` + `AmbientLayer` | — | `≤ 2.2 ms` | 프레임당 |
| **`EnemyLayer` 포즈·상태·그림자 동기화** | `addToUpdateList()` 누수, 컬링 없음, Graphics 그림자 재테셀레이션 | **`≤ 3.2 ms`** | 40기 평균 `≤ 80 μs/기` |
| **`EnemyLayer` WebGL 메시 제출 (`renderMesh`)** | 밝은 맵 불필요 4방위 패스(`~1,500~2,200회`) | **`≤ 2.5 ms`** | `avgRenderMeshPerFrame`: 밝은 맵 **`≤ 950`** / 어두운 맵 **`≤ 1,300`** / Q2+ **`≤ 550`** |
| `CombatVfx` + `EffectLayer` + `hpBars` + 기타 | `onBurn`/`bossMarks` 개별 Graphics 생성 | `≤ 2.6 ms` | 풀링/배칭 |
| **프레임 스파이크 금지선** | 스폰 시 `scene.add.spine()` + `destroy()` GC | **`> 100ms` = `0회`** | `> 50ms` ≤ 1회/6초, `p95Ms ≤ min(14ms, 기준선 × 1.10)` |

2. **아틀라스 · 메모리 · 전송 하드 캡**:
   - **전송 파일 크기**: 종족당 `1x` 아틀라스 WebP **`≤ 768 KiB`**(5종족 합 `≤ 3.8 MiB`), `pot=true`, `filterMin=MipMapLinearLinear`, `filterMag=Linear`, 알파 0-변형.
   - **아틀라스 해상도 전략 (단일 차등 슈퍼샘플링 우선 + 조건부 2x 분기)**:
     - 1차 채택: 기존 `sheet.png`에서 보스 전 파츠와 일반 개체의 `head`·`gear`·`mark`만 `ppu=5`로 패킹하고, 나머지 일반 파츠는 `ppu=3`을 유지해 **`2048×1024` 1장(`≤ 768 KiB`)** 안에 수납한다(`elf` 등 무손실로 용량이 큰 종족은 `-q 92 -alpha_q 100 -m 6 -sharp_yuv -exact` 적용 시 ~320~650 KiB 수렴 예상).
     - 자동 안전 분기: `WP-M5` 실측에서 특정 종족이 ① `768 KiB`를 초과하면 일반 `head`/`gear`를 `ppu=4`로 하향해 1장 규격(`≤ 768 KiB`)에 맞추고, ② 그래도 초과하거나 4K HiDPI(`DPR ≥ 2`) 보스 목표 밀도(`≥ 1.05`)와 상충할 때만 `BattleAssets.ts` `useHighSheets()` 조건(`quality === 0 && DPR > 1.33`)에 연동된 `1x`/`2x` 아틀라스 분기를 활성화한다.
   - **활성 몬스터 VRAM 상한 (LRU 해제 포함)**: 5종족 `2048×1024` 전부 동시 상주 시 밉 포함 `53.3 MiB`에 달하므로, **LRU 최대 3종족 상주**를 강제해 **`1x` 기준 `≤ 24 MiB` (2048×512 혼합 시 `≤ 16 MiB`)**, **`2x` 티어 기준 `≤ 32 MiB`**로 제한한다.
   - **신규 런타임 텍스처**: 방향성 소프트 그림자 텍스처 1장(`128×64` Canvas 절차적 생성, 전송 **`0 KB`**, VRAM `32 KiB`).

3. **스켈레톤 · 메시 · 정점 하드 캡 ([rig_audit.py](../../../tools/r6/spine/rig_audit.py) & [mesh_weights.py](../../../tools/r6/spine/mesh_weights.py) CI 강제)**:

| 항목 | 일반 개체 (목표 / 하드캡) | 보스 개체 (목표 / 하드캡) | 비고 |
| --- | :---: | :---: | --- |
| 본(`bones`) 수 | `≤ 20` / **`24`** | `≤ 28` / **`32`** | 가상 무릎·팁 본 포함 |
| 그리는 슬롯(`slots`, `shadow` 제외) | `≤ 16` / **`16`** | `≤ 22` / **`22`** | 기존 슬롯 구조 유지 |
| 가중치 메시(`MeshAttachment`) 수 | `≤ 4` / **`6`** | `≤ 6` / **`8`** | 사지 관절 2~4 + 연성 날개/망토 1~2 |
| 메시당 정점 수 | 사지 **`≤ 8`** (`3×1`) / 연성 **`≤ 15`** (`4×2`) / **`24`** | 사지 **`≤ 8`** / 연성 **`≤ 24`** / **`32`** | CPU 정점 변환 부하 최소화 |
| 정점당 영향 본 수 | `≤ 2` / **`2`** | `≤ 2` / **`3`** | `PhaserMesh2DRenderer` 2-본 보간 최적화 |
| 스킨당 가중치 엔트리 합 | `≤ 160` / **`200`** | `≤ 320` / **`400`** | — |
| `walk` 채널당 키프레임 / 루프 오차 | `≤ 9` / `≤ 0.001` | `≤ 9` / `≤ 0.001` | Bezier 커브 허용 |
| `fall` 애니메이션 최대 길이 | `≤ 0.60s` | `≤ 0.90s` | 풀 조기 반환 보장 |
| 런타임 제약(`ik`/`transform`/`path`/`physics`) & `clipping` | **`0`** | **`0`** | 스로틀·배치 호환 절대 불변 |

### §2.2 5대 런타임 병목 제거 아키텍처

```mermaid
flowchart LR
  S["스폰 또는 재사용 (EnemyLayer.sync)"] --> P{"SpineRigPool에 유휴 객체 있음?"}
  P -- "있음 (0 할당)" --> R["setSkin + setupPoseSlots + setVisible(true)"]
  P -- "없음 (최초 1회)" --> C["add.spine + attachR6SilhouetteOutline"]
  R --> V{"worldView(+96px) 안?"}
  C --> V
  V -- "밖 (컬링)" --> SK["updatePose 생략 · 누적 시간만 기록"]
  V -- "안" --> U["속도연동 timeScale + 스로틀 updatePose"]
  U --> D["단일 패스 틴트/플래시 + 조건부 4방위 윤곽"]
  K["처치 (onKill)"] --> F["fallingEntries 배열 스로틀 재생 (상한 8/6/4)"]
  F --> REL["종료 시 destroy 대신 Pool 반환"]
  Q["PREP_QUIZ 전환 (BattleAssets)"] --> LRU{"상주 종족 > 3?"}
  LRU -- "초과" --> EV["가장 오래 미사용 종족 Pool 파기 후 아틀라스/텍스처 해제"]
```

1. **`SpineRigPool` (종족·리그 단위 객체 풀링, [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts))**:
   - `Map<string, SpineGameObject[]>` (`rigId` 키, 리그당 보관 상한 `12`, 전역 상한 `56`).
   - 획득 시: `setSkin(art.skin)`, `skeleton.setupPoseSlots()`, `skeleton.setToSetupPose()`, `setAlpha(1)`, `setScale(...)`, `setVisible(true)`, `setActive(true)`, 상태 초기화.
   - 반환 시(`release` 또는 `sync` 이탈 시): `animationState.clearTracks()`, `skeleton.setToSetupPose()`, `setVisible(false)`, `setActive(false)`, `removeFromUpdateList()`, 연결된 트윈 즉시 중지(`scene.tweens.killTweensOf(object)`).
   - **안전 계약**: 풀의 모든 `SpineGameObject`는 아틀라스 `textures`를 직접 참조하므로, `BattleAssets`가 종족 아틀라스를 LRU 해제할 때 반드시 **해당 종족 `rigId` 풀을 먼저 `destroy()`**한 뒤 `textures.remove()`를 호출한다.
2. **0-추가패스 통합 틴트 & 밝은 전장 외곽선 절감 ([enemyDisplay.ts](../../../src/game/r6/enemyDisplay.ts))**:
   - 기존 `attachR6SilhouetteOutline`의 정상 베이스 패스(L355~370)에서 `getHitFlash()`뿐 아니라 `getOverlayTint()`(상태이상 `frost`/`burn`/`vuln` + 바이옴·주야간 환경광 틴트)를 **단일 `tint` / `tint2` / `tintMode` 결정 로직**으로 결합한다(추가 `renderMesh` 제출 `0회`).
   - `lightGround=true`(V3 밝은 석판) 환경에서는 `silhouettes-v3.json` 실측 기반으로 고·중대비 일반 개체의 4방위 카본 외곽선을 OFF 처리해, 이중선 제거와 동시에 `renderMeshCalls`를 40~55% 절감(`~1,600 → ≤ 950/frame`)한다.
3. **`falling` 통합 스로틀 & 수명 주기 관리**:
   - `onKill`에서 `object.addToUpdateList()` 호출을 제거하고 `fallingEntries` 배열에 등록해 `EnemyLayer.sync()`가 품질 단계별 스로틀(`Q0/1: 0ms, Q2+: 50ms`, 동시 상한 `8/6/4`)로 직접 `object.updatePose(dt)`와 페이드를 실행한다. 완료 시 `destroy()` 대신 `SpineRigPool.release()`로 반환한다.
4. **뷰포트 컬링 (Viewport Culling)**:
   - 확대 모드(`magnify`) 또는 화면 이탈 시 `camera.worldView`(+여백 `96px`) 밖의 개체는 `updatePose()`·그림자·체력바 드로잉을 건너뛰고 `missedPoseMs`만 누적했다가 재진입 시 `(missedPoseMs % walkDuration)`만큼 한 번에 보정한다.
5. **종족 아틀라스 LRU 수명주기 ([BattleAssets.ts](../../../src/game/r6/BattleAssets.ts))**:
   - `prepareWave`가 현재 웨이브 + 예고 웨이브의 등장 종족(`activeSpecies`)을 보호 집합으로 표시하고 마지막 사용 웨이브를 기록한다.
   - `PREP_QUIZ` 진입 시 캐시된 종족 수가 `3`을 초과하고 비전투 중일 때만, 가장 오래 미사용됐으며 현재 적/풀/파생체에 참조가 없는 종족을 골라 **`onEvictSpecies(species)` 콜백(풀 파기) → `textures.remove` → `cache.text.remove` → `cache.json.remove` → `requested.delete`** 순으로 해제한다. (시험용 단일 씬/목업 호환을 위해 `dispose`/`textures.remove` 존재 여부를 feature-detect한다.)

### §2.3 화질 0~3단계 회로 차단기 (Circuit Breaker Matrix)

| 기능 / 계층 | `Q0` (최고 화질) | `Q1` (표준 절전) | `Q2` (저FPS 자동 강등) | `Q3` (가벼운 화면) | `reducedMotion` |
| --- | --- | --- | --- | --- | --- |
| **교차 보행 · 5대 아키타입 · 2본 가중치 메시** | 활성 (매 프레임) | 활성 (매 프레임) | 활성 (근거리 `50ms` / 원거리 `100ms` 스로틀) | 활성 (`50/100ms` + 캔버스 `0.75×`) | `timeScale = 0` (정적 자세) |
| **방향성 2중 그림자 (`r6.shadow.soft`)** | 접촉 AO + 투영 그림자 + 보행 맥동 | 접촉 AO만 (단일 스프라이트) | 보스만 접촉 AO | 보스만 접촉 AO | 고정 위치/크기 |
| **4방위 실루엣 외곽선** | 저대비·보스만 4방위 | 보스·최저대비만 4방위 | **전량 OFF** | **전량 OFF** | `Q` 따름 |
| **본체 상태 틴트 & 바이옴 환경광** | **ON (0-추가패스)** | **ON (0-추가패스)** | **ON (0-추가패스)** | **ON (0-추가패스)** | **ON** (점멸/펄스 고정) |
| **코너 뱅킹 + 비보스 `hit` 트랙** | ON | ON | **보스만 ON** (일반은 0-패스 플래시) | **보스만 ON** | **OFF** (즉시 반전) |
| **동시 쓰러짐(`falling`) 상한** | `8` | `6` | `4` | `4` | 즉시 페이드아웃 |
| **상태/발걸음/사망 파티클** | 풀 ([vfxParticleCap](../../../src/game/r6/vfxTiming.ts#L52) `120`) | 50% 축소 (`72`) | 핵심 처치 파편만 (`36`, 먼지 OFF) | 최소 (`16`) | 정적/생략 (`16`) |
| **아틀라스 티어 (2x 분기 발동 시)** | `DPR > 1.33`이면 `2x` | `1x` (2x 회수) | `1x` | `1x` | `Q` 따름 |

---

## §3. 애니메이션 · 리깅 고도화 상세 명세 (Track A · `WP-M2` ~ `WP-M4`)

### §3.1 다리 위상 이중 반전 버그 수정 & 5대 보행 아키타입

1. **이중 반전 버그 수정 ([rigs.py](../../../tools/r6/spine/rigs.py#L232-L278))**:
   - `sign = 1 if phase else -1`에 의한 부호 반전과 `(0.5 if phase == 0 else 0.0) * duration` 시프트를 동시 적용하던 결함을 제거한다.
   - 표준 보행 각도 곡선 `pts = [+angle, 0.0, -angle, +angle * 0.25, +angle]` (전진 끝 → 접지 중간 → 후퇴 끝 → 스윙 회수)와 발목 곡선 `foot_pts = [-angle * 0.35, 0.0, +angle * 0.55, -angle * 0.85, -angle * 0.35]`를 **부호 고정**하고, `phase_offset ∈ [0, 1)`만 적용한다.
   - **[test_monsters.py](../../../tools/r6/spine/test_monsters.py) 회귀 방지 단언**: 모든 다리 보유 37개 리깅에서 `t = 0`과 전 주기 샘플에서 `leg-far` vs `leg-near`(이족), `leg-fore-*` vs `leg-hind-*`(사족), `swarm-leg-*`(6족)가 동위상(in-phase)이 아님을 자동 검증한다.

2. **5대 보행 아키타입 × 5종족 개성 매트릭스**:

| 계통 / 틀 | 다리 위상표 (`phase_offset`, 0..1 주기) | 모션 특징 & 이징 | 적용 종족 차별화 |
| --- | --- | --- | --- |
| **보병 `infantry` (`biped`)** | `near: 0.00`, `far: 0.50` (팔은 다리 반대 + `0.06` 지연) | 경쾌한 이족 보행 + 무릎 굽힘(`16°`) + 접지 발목 수평(`bake_grounded_foot_keys`) | `elf` 빠르고 탄력적(`durationK 0.90`, 전경 `-4°`) / `machine` 스냅 서보 정지 / `stone` 무거운 착지 침강(`-0.65px`) |
| **질주 `runner` (`quadruped`)** | **4박자 갤럽/비대칭 바운드**: `fore-near: 0.00`, `fore-far: 0.14`, `hind-near: 0.52`, `hind-far: 0.66` | 앞뒤 쌍 번갈아 도약, 몸통 피칭 `±5.5°`, 무릎 굽힘 `22°` | `elf` 표범 도약 / `human` 기마병 질주(기수 상체 안정화 역보정) / `insect` 4족 급습 스냅 |
| **중장갑 `armored` (`biped`/`quadruped`)** | 2족 `0.00 / 0.50` · 4족 **묵직한 행진(`0.00 / 0.50 / 0.25 / 0.75`)** | 착지 시 `10%` 구간 **체중 정지(dwell)** + 깊은 침강 + 무기/방패 흔들림 절제(`±7°`) | `stone`/`machine` 육중한 쿵쾅거림 / `human` 방패 앞세운 진격 각도 유지 |
| **특수 `special` (4틀)** | `flying`: 좌우 날개 `0.08` 지연<br>`swarm`: **삼각 보행(`1-near/2-far/3-near: 0.00`, 나머지 `0.50`)**<br>`wheeled`: `-360°` 등속 회전 + 차체 미세 요동<br>`crystal`: 위상차 부유 `0.00 / 0.50` | `flying`: 8자 부유 + 40% 다운스트로크 스냅<br>`swarm`: [swarm.py](../../../tools/r6/spine/swarm.py) 등딱지 펄럭임 + 3소형 개체 이조화(0.0/0.33/0.66) | `elf-special` 유기적 날갯짓 / `machine-special` 호버링 안정성 / `human-special` 노면 굴림 진동 |
| **보스 `boss` (`biped`/`quadruped`)** | 중량 이족/사족 + 긴 보행 주기(`1.22s × species`) | 쿵 밟을 때 `body` 침강 `max(-1.2px)` + 보스 전용 발걸음 먼지 트리거 연동(Q0) | 1.4배 높이 계약 보존 범위 내 최대 위압감 |

### §3.2 Stage 2b 2본 가중치 메시 실전 투입 (`WP-M3`)

- **무절단 가상 관절 메시 ([mesh_weights.py](../../../tools/r6/spine/mesh_weights.py) + [monsters.py](../../../tools/r6/spine/monsters.py))**:
  - **사지 관절 굽힘 (`build_two_bone_limb_mesh`, `rows=3, cols=1`, 8정점)**: `leg-near`/`leg-far` 및 `leg-fore-*`/`leg-hind-*`에 파츠 중심부(세로 48% 위치) 가상 무릎 본(`*-knee-*`)을 삽입하고 스윙 구간(55~100%) 동안 `12~22°` 굽힘을 적용, 접지 구간(0~55%)에는 `0°`로 펴 지면 지탱감을 만든다.
  - **연성 2차 모션 (`build_soft_mesh`, `rows=4, cols=2`, 15정점)**: `elf-special` 날개(`wing-*`), `insect` 날개, 보스 망토·깃발·장식(종족별 화이트리스트 슬롯)에 끝단 팁 본(`*-tip`)을 추가하고 본체 회전보다 `0.06~0.09s` 늦은 팔로우스루를 부여한다.
  - **슬롯 매핑 규칙**: `mesh_weights.py`가 생성한 `MeshAttachment`는 기존 `attachments[slot][part]`의 `x, y, width, height, scaleX, scaleY`를 입력받아 아틀라스 UV를 자동 매핑하며, 아틀라스 `sheet.png`는 단 1장도 재절단하지 않는다.
- **검증 스크립트 보완**:
  - [rig-poses.mjs](../../../tools/r6/spine/rig-poses.mjs#L45): `attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, vertices, 0, 2)`로 Spine 4.3 필수 `skeleton` 첫 인자 추가.
  - [check-runtime.mjs](../../../tools/r6/spine/check-runtime.mjs#L78-L88): `RegionAttachment`와 `MeshAttachment`를 분기해 메시 정점 바운드·아틀라스 region 일치·루프 이음매 검증.
  - [rig_audit.py](../../../tools/r6/spine/rig_audit.py): 33자세 관절 접합(`≥ 6px²`) 및 `--budget` 상한 `40/40` 리깅 통과 의무.

### §3.3 실측 보폭(`stridePx`) 연동 & 3/4 코너 입체 선회

- [monsters.py](../../../tools/r6/spine/monsters.py) · [batch.py](../../../tools/r6/spine/batch.py)가 [rigs.py](../../../tools/r6/spine/rigs.py#L36)의 `stride_px(family, variant, body_y, species)`(접지 발끝 실측 수평 이동량과 교차 검산)를 `src/game/r6/monsters/<species>.json`의 `rigs[rigId].stridePx`에 내보낸다([manifest.ts](../../../src/game/r6/manifest.ts#L115) `rig` 스키마에 `stridePx: z.number().positive().max(256).optional()` 추가).
- [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts#L568)는 `art.rig.stridePx ?? r6EnemyStridePx(enemy.entityId)`를 사용해 실제 발 이동 거리와 화면 속도를 1:1 일치시킨다(3/4 투영 `R6_MAP_SQUASH`에 의해 세로 이동 시 자동 감속).
- **코너 입체 선회 (`r6TurnStep` + 수직 이동 기울기)**: 기존 100ms 스쿼시 턴([r6TurnStep](../../../src/game/r6/enemyDisplay.ts#L95))에 더해, 이동 방향의 상하 기울기 성분(`dy / dist`)과 턴 진행도에 따라 `body` 본(또는 스프라이트 `rotation`)에 `±4.5°` 미세 뱅킹을 적용한다(`quality < 2 && !reducedMotion`).

### §3.4 전투 반응성 · 상태이상 · 보스 6대 기믹 · 종족별 사망 · 대기/포털

1. **상태이상 5종 본체 시각/모션 반응 ([enemyDisplay.ts](../../../src/game/r6/enemyDisplay.ts) 0-추가패스 + [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts) + [CombatVfx.ts](../../../src/game/r6/CombatVfx.ts))**:

| 상태이상 | 본체 시각 반응 (추가패스 0회) | 본체 모션 · 풀링 VFX 반응 (`Q0~Q1`) | 접근성 · 색약 대응 |
| --- | --- | --- | --- |
| **냉기 (`frost`/`slow`)** | 아이스 시안 틴트(`0xbbe8ff`) `MULTIPLY` 블렌드 | `walk.timeScale` 자동 감속 + 450ms 간격 소형 `frost_hex` 1개 | 색약 모드 `palette.teal` 연동 |
| **화상 (`burn`)** | 250ms 결정론 사인파 앰버 펄스(`0xffc594`) | [EffectLayer.ts](../../../src/game/layers/EffectLayer.ts#L72) `onBurn`을 R6 전용 `CombatVfx` 풀링 `smoke_puff`/`glow_dot`으로 전환(v1 `ASSETS.projectile.puff` 제거) | `palette.burn` + 체력바 삼각 유지 |
| **기절 (`stun`)** | `timeScale = 0` 정지 + 미세 채도 저하(`0xd8dce0`) | 프로시저럴 `head`/`body` 고주파 좌우 떨림(`±2.5°`, `reducedMotion` OFF) | 상단 4각 별 기호 유지 |
| **취약 / 저항차감 (`vuln`/`shred`)** | 적홍/오렌지 경고 펄스(`0xffbeb8`) | 피해 입을 시 강조 플래시 | `palette.danger` + 이중 마름모 유지 |
| **땅굴 (`burrow`)** | `BURROW_ALPHA = 0.25` 유지 | 진입/돌출 전환 틱 감지 시 `180ms` Y축 침강/솟구침 보간 + `smoke_puff` 흙먼지 2개(Q0) | `reducedMotion` 시 투명도만 |

2. **무기별 차등 피격 (`onHit(enemyId, towerType)`)**:
   - `rail`: 날카로운 뒤로 꺾임 + 밝은 순백/은회 플래시(`0x585858`)
   - `mortar`: 묵직한 수직 스쿼시(`0.92×`, 90ms 복귀) + 3.5px 진행 역방향 넉백
   - `prism`: 80ms 미세 수평 고주파 진동 + 앰버 플래시
   - `cryo`: 120ms 서리 시안 틴트 펄스

3. **종족·계통별 5종 `fall` 시그니처 ([rigs.py](../../../tools/r6/spine/rigs.py))**:
   - `machine`: 급정지 후 앞으로 `52°` 꺾임 + `CombatVfx` 스파크·연기 버스트
   - `stone`: 무릎 꺾이며 수직 침강 붕괴 + `ground_crack` 균열 & 바위 파편
   - `elf` & `flying`: 회전(`-28° → +42°`)하며 부드럽게 하강·축소 소멸 + 틸/잎 파편
   - `insect`: 뒤집힘(`-74°`) + 다리 짧은 경련 2회 + 키틴 파편
   - `human` & `wheeled`: 무릎 꿇고 전방 쓰러짐 / 바퀴 기울어 정지

4. **보스 6대 기믹 전용 동작 + 등장(`boss-enter`) + `bossMarks` R6화**:
   - [balanceV2.ts](../../../src/contracts/balanceV2.ts#L195) `bossByFaction` 매핑에 따라 `boss-skill` 모션을 4가지 성격으로 분화한다:
     - `iron_stance`: 방패/갑각을 앞으로 세우고 `12%` 웅크리며 응축 후 전개
     - `burst_march`: 전방 `-14°` 숙인 돌진 포즈 + 전진 스케일 버스트
     - `rally_haste` / `snack_mend`: 무기를 하늘로 치켜들며 흉부 확장(`1.06×`)
     - `call_escort`: 전방 지휘 팔 뻗기 + 소환 펄스
   - **보스 등장 (`boss-enter`)**: 보스 스폰 직후 `0.45s` 착지 위압 클립(약간 높은 곳에서 내려앉으며 무릎 굽힘 복원) + `CombatVfx` `ring_shock` + 미세 진동(Q0 & `!reducedMotion`).
   - **v1 레거시 `bossMarks` R6 전면 교체**: [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts#L608-L642)에서 `PALETTE.outline`(갈색)·`PALETTE.cream`(크림색) 하드코딩을 제거하고 `this.assets !== null`일 때 `r6BattlePalette`(탄소·앰버·틸·은회 + 육각 방패 점 + `CombatVfx` 풀링 먼지 입자)로 그린다(`?balance=v1`에서는 v1 화풍 보존).

5. **대기(`idle`) & 성문 포털 흡수 (`enteringGate`)**:
   - 정지 상태(`!moving`, `BUILD`/`PREP_QUIZ`/저지 대기 등)에서 `1.8s` 주기의 미세 호흡(`scaleY ±0.008`, `head ±1.2°`)이 돌도록 `idle` 경량 루프(또는 프로시저럴 호흡)를 적용한다.
   - 성문 통과 구간(`enteringGate`, [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts#L339-L344))에서 단순 가로 축소 대신 포털 청록 에너지 림 틴트(`palette.teal`) + 전방 숙임 흡수 연출로 성문 뒤 깊이 분할(`gateBack < enemy < gateFront`)과 자연스럽게 결합한다.

---

## §4. 몬스터 해상도 복원 · V3 디오라마 비주얼 융합 상세 명세 (Track B · `WP-M5` ~ `WP-M8`)

### §4.1 원본 시트(`1536×1024`) 기반 고밀도 슈퍼샘플링 패킹 (재작화 0장)

- **원리**: `asset-source/r6/monsters/*/*/sheet.png`의 고해상도 파츠(`150~232px`)를 다시 살리기 위해, [cut_parts.py](../../../tools/r6/spine/cut_parts.py)와 [monsters.py](../../../tools/r6/spine/monsters.py)가 파츠별 목표 `pixelsPerUnit`(`ppu`)을 차등 지정하도록 확장한다. Spine 좌표(`x, y`)는 불변이고 부착물 스케일만 `scaleX = scaleY = 1 / slot_ppu`로 기록하므로 **게임 내 크기·위치·피벗은 1픽셀도 변하지 않는다**.
- **차등 `ppu` 배정 규칙**:
  - **보스(`boss-t1~t4`) 전 파츠**: **`ppu = 5`** (기존 `ppu=3` 대비 선형 해상도 **1.67배**, 면적 **2.78배**)
  - **일반 개체 핵심 파츠 (`head`, `gear`, `mark`, `armor`) 및 고배율 개체(`scale ≥ 1.35`)**: **`ppu = 4.5` ~ `5`** (단, 종족 아틀라스 WebP `≤ 768 KiB` 초과 시 일반 개체 보조 파츠부터 `ppu = 4` → `3.5` 순 자동 조정)
  - **일반 개체 나머지 몸통·원위 소형 파츠**: `ppu = 3` 유지
- **실측 텍셀 밀도 회복 기대치 (`boss-t4`, `setup_h=60`, `effScale=1.533`, `ppu=5`)**:
  - `1440×900 DPR2` (`z=2.825`): `0.693` → **`1.155 texel/물리px`** (0% 블러 기준 `≥ 1.0` 달성!)
  - `1920×1080 DPR2` (`z=3.348`): `0.585` → **`0.975 texel/물리px`** (일반 T1~T4 `head`는 `≥ 1.5`)
- **패킹 안전 규칙**: `pot=true`, 페이지 크기 최대 `2048×1024` 1장(또는 `2048×2048` 1장), `filterMin=MipMapLinearLinear`, `filterMag=Linear`, `bleed=true`, `duplicatePadding=true`, `-q 92 -alpha_q 100 -m 6 -sharp_yuv -exact`.

### §4.2 방향성 2중 소프트 접지 그림자 (`r6.shadow.soft`)

- **절차적 공용 그림자 시트 (`128×64`, 전송 `0 KB`)**: `EnemyLayer` 초기화 시 1회 Canvas로 생성:
  - 프레임 `0`: 부드러운 방사형 타원 그라데이션(중심 `alpha 0.85` → 외곽 `0.0` 소프트 페더)
  - 프레임 `1`: 비행 유닛용 틸/카본 이중 링(`r6FlyerShadowSpec` 연동)
- **렌더 구성 (Graphics 재테셀레이션 제거 → 풀링 `Image` 스프라이트)**:
  - **접촉 AO (`Q0~Q1`, Q2+ 보스 한정)**: 발밑 중심 `y + foot`, 폭 `0.34~0.58칸`, 세로 `0.10~0.14칸`, `alpha 0.34`의 좁고 짙은 접지 그림자.
  - **방향성 투영 그림자 (`Q0` 한정)**: V3 디오라마 주광원(좌상→우하)에 맞춰 우하단 오프셋(`dx = +4px, dy = +2px`, `rotation = +0.24 rad`), `alpha 0.18`.
  - **보행/비행 실시간 연동**: 보행 중 `body` 상승 위상(`sin(phase)`)에 따라 그림자 폭·투명도가 `±8%` 맥동하고, 비행 적(`lift`)이 높을수록 그림자가 작아지고 옅어진다(`k = 1 - 0.22 * min(1, lift / (cellPx * 0.22))`).

### §4.3 V3 밝은 석판 기준 외곽선 재설계 & 바이옴 환경광 조화

1. **V3 실측 `silhouettes-v3.json` 신설 ([contrast.py](../../../tools/r6/spine/contrast.py))**:
   - 기존 `docs/renewal/r6/tech/monsters/silhouettes.json`은 V1 대비 단위 시험([r6-monster-assets.test.ts](../../../tests/unit/r6-monster-assets.test.ts#L164)) 호환을 위해 보존한다.
   - 신규 `silhouettes-v3.json`은 V3 4대 바이옴(`meadow`, `river`, `ochre`, `snow`) × 주간/야간(`day`, `dark`)의 **실제 포장 석판·연석·지형 대표 픽셀** 위에서 100개체 전체의 상대 휘도 대비를 산출한다.
2. **외곽선 정책 정교화 ([enemyDisplay.ts](../../../src/game/r6/enemyDisplay.ts#L31-L62))**:
   - `lightGround=true`일 때 이미 내부 선화와 명암 대비가 충분한(`contrast ≥ 2.0`) 일반 개체는 **4방위 카본 외곽선을 OFF**해 탁한 이중선을 없애고 `renderMeshCalls`를 대폭 줄인다. 보스와 실측 저대비(`contrast < 1.8`) 개체에만 절제된 4방위 카본(`alpha 0.26~0.36`)을 적용한다.
3. **바이옴·주야간 환경광 틴트 (`0-추가패스`)**:
   - [mapPhase.ts](../../../src/game/r6/mapPhase.ts)의 `biome`·`lightTheme`·`mapPhase`에서 파생한 **초미세(5~8% 강도) 환경광 곱셈 틴트**(`meadow-day: 0xfffcf5`, `river-day: 0xf4fbfc`, `ochre-day: 0xfff6eb`, `snow-day: 0xf2f7ff`, `dark: 0xe6eef8`)를 베이스 패스 `tint`에 얹어(상태이상 틴트와 곱셈 합성), 몬스터가 각 바이옴 조명 공간 안에 자연스럽게 안착하도록 한다.

### §4.4 오프라인 컬러드 라인아트 & 림/AO 자동 후처리 (`tools/r6/spine/relight.py`)

- **원칙**: `asset-source/r6/monsters/**` 원본 파일은 읽기 전용으로 불변 유지하고, `batch.py`가 캐시에서 아틀라스를 굽기 직전 크롭된 파츠 PNG에만 결정론 변환을 적용한다.
- **변환 알고리즘**:
  1. **컬러드 라인아트 (Colored Lineart)**: 불투명(`A ≥ 128`)이면서 저휘도(`Y < 0.14`)인 순흑 외곽선 화소를 종족별 딥 틴트(숲엘프 `#142620`, 인간 `#1B2230`, 기계 `#182028`, 바위 `#241E1B`, 벌레 `#1C2418`)로 `40%` 선형 블렌딩해 딱딱한 순흑 잉크 느낌을 V3 수채·세라믹 톤에 맞춘다.
  2. **방향성 림 라이트 & 하단 접지 AO**: 각 파츠의 불투명 경계에서 좌상 45° 외부 경계 직후 1~2px 영역에 `+7%` 웜 림 하이라이트, 최하단 2px 영역에 `-6%` 쿨 AO 음영을 부드럽게 가미해 3D 타워·디오라마 입체감과 맞춘다.
- **자동 품질 게이트**: 처리 전후 모든 개체에 `interior_color_delta_e ≤ 3.0`, 알파 0-변형, 흰 얼룩 `0건`을 강제 검증한다.

### §4.5 Phase 4 · 보스 20종 선별 고밀도 페인팅 리메이크 (선택 확장 트랙 · `WP-M8`)

- **대상 및 목적**: Phase 1~3 완료 후 전장의 간판 유닛인 **보스 20종(5종족 × `boss-t1~t4`)**을 [v2-02-cohesive-units-harmony.webp](../../../docs/renewal/r6/v2/mockups/v2-02-cohesive-units-harmony.webp) 수준의 고밀도 페인팅 원화로 단계적 업그레이드하는 선택 트랙.
- **규격**: 기존 `_guides/boss-{biped,quadruped}.json` 슬롯·피벗 계약 100% 호환 + `ppu = 5~6` 원화 + 컬러드 라인아트 + 4단 볼륨 명암(무릎/망토/무기 관절 겹침 여백 `≥ 6px`), 1종족(4보스)씩 독립 검수·롤아웃.

---

## §5. 스키마 · 모듈 경계 · 파일 변경 매트릭스

### §5.1 매니페스트 · 데이터 계약 확장 ([manifest.ts](../../../src/game/r6/manifest.ts))

- `rig` 스키마(`z.strictObject`)에 하위 호환 선택 필드를 추가한다:
  - `stridePx: z.number().positive().max(256).optional()` — 리깅별 실측 접지 보폭
  - `archetype: z.enum(['infantry', 'runner', 'armored', 'flying', 'wheeled', 'swarm', 'crystal', 'boss']).optional()`
  - `fallStyle: z.enum(['machine', 'stone', 'elf', 'insect', 'human']).optional()`
  - `bossSkillStyle: z.enum(['stance', 'charge', 'rally', 'summon']).optional()`
- `atlas2x`: `WP-M5` 실측에서 단일 `≤ 768 KiB` 아틀라스로 100% 수납되지 않는 종족이 발생할 경우에만 `monsterPackSchema`에 선택 필드 `atlas2x: path('.atlas').optional()`를 추가한다.

### §5.2 파일 소유권 및 계층 경계

| 계층 / 경로 | 역할 및 주요 변경 | 계층 경계 준수 |
| --- | --- | --- |
| `tools/r6/spine/{rigs,mesh_weights,monsters,cut_parts,batch,contrast,rig_audit,test_monsters}.py`, `tools/r6/spine/{relight.py}` | 버그 수정, 5대 아키타입, 2본 메시 실전 연결, 차등 `ppu=5`, 컬러드 라인아트·림, V3 대비 산출, 예산·위상 회귀 검증 | `asset-source/**` 원본 무변경 |
| `tools/r6/spine/{rig-poses,check-runtime}.mjs` | Spine 4.3 `MeshAttachment` 시그니처 및 부착물 검증 보강 | Node ESM 유지 |
| `src/game/r6/{manifest,enemyDisplay,BattleAssets,CombatVfx,vfxTiming}.ts`, `src/game/r6/monsters/*.json` | `stridePx` 스키마·메타, 0-추가패스 상태/환경광/플래시 훅, V3 외곽선 정책, LRU 아틀라스 해제, R6 상태/보스/사망 VFX | `src/domain/combat`·`run`·`persistence` 미참조 |
| `src/game/layers/{EnemyLayer,EffectLayer}.ts` | `SpineRigPool`, `falling` 통합 스로틀, 뷰포트 컬링, 방향성 2중 그림자 풀, 상태이상 5종 모션·무기별 `hit`·`bossMarks` R6화 | `Math.random()` 0건, 결정론 PRNG만 사용 |
| `public/assets/r6/monsters/*` | 재생성된 `*.json`, `*.atlas`, `*.webp` (`pot=true`, `MipMapLinearLinear`, `≤ 768 KiB`) | `manifest.json` 무결성 유지 |
| `tests/e2e/r6-quality-perf.spec.ts`, `tests/unit/r6-*.test.ts` | `ppu` 반영 텍셀 밀도, `1440×900 DPR2` 검증, 풀링/LRU/위상/메시/V3 대비 단위·성능 테스트 | 기존 테스트 전량 무회귀 |

---

## §6. 정량 인수 기준 (Go / No-Go Release Gate) & 검증 프로토콜

### §6.1 선행 계측 보정 (`WP-M0`)
- [r6-quality-perf.spec.ts](../../../tests/e2e/r6-quality-perf.spec.ts#L245)의 텍셀 밀도 계산식을 `rig.ppu / (Math.abs(obj.scaleY) * zoom)`로 교정하고, `1440×900 DPR2` 보스 텍셀 밀도·`EnemyLayer` 포즈 시간(`updatePoseMs`)·스폰/처치 100회 힙/프레임 스파이크 지표 계측을 추가해 전후 수치 비교 기준선(`baseline.json`)을 확립한다.

### §6.2 완료 승인 관문 (Release Go Gate)

| 영역 | 측정 지표 | 합격 기준 (Go Gate) | 검증 수단 |
| --- | --- | --- | --- |
| **보행 정확성** | 37/37 다리 리깅 위상 교차, 루프 이음매, 접지 발 미끄럼 | 위상 교차 위반 **`0/37`**, 루프 경계 오차 **`≤ 0.001`**, 발 미끄럼 **`≤ 1.5px`** | `test_monsters.py` + `check-runtime.mjs` |
| **메시 · 접합** | `rig_audit.py` 예산·접합, 가중치 메시 보급률 | 예산/제약/루프 위반 **`0건`**, 33자세 접합 미달 **`0/100`**, `MeshAttachment` 리깅 **`≥ 35/40`** | `rig_audit.py` + `rig-poses.mjs` |
| **해상도 · 대비** | `1440×900 DPR2` 보스 텍셀 밀도, V3 대비, `ΔE76`, 알파 | 보스 텍셀 밀도 **`≥ 1.05 texel/물리px`** (현행 `0.69~0.73`), V3 대비 최솟값 **`≥ 2.0`**, 내부 `ΔE76 ≤ 3.0`, 알파 변형 **`0`** | `r6-quality-perf.spec.ts` + `contrast.py` |
| **성능 (스트레스)** | `1366×768 DPR1 · CPU 6× · 적 40 + 보스 2 + Lv18 타워 20` | 평균 **`≥ 50 fps`** (하드컷 45fps), **`p95Ms ≤ min(14ms, 기준선 × 1.10)`**, `> 100ms` 프레임 **`0회`**, `avgRenderMeshPerFrame` 밝은 맵 **`≤ 950`** / 어두운 맵 **`≤ 1,300`** | `r6-quality-perf.spec.ts` (`R6_PERF_STRICT=1`) |
| **성능 (통주)** | `W1~W20` CPU 6× 및 1× 무정지 통주 | 평균 **`≥ 55 fps`**, 1초 최저 **`≥ 45 fps`**, 품질 0 유지, 자동 정지 **`0회`** | `npm run test:r6-perf` |
| **풀링 · VRAM · 전송** | 스폰/처치 100회 할당, `pot`/`mipmap`, 종족 아틀라스 크기 | 워밍업 후 신규 `add.spine()` **`0회`**, 아틀라스 `1x ≤ 768 KiB`, `allAtlasesPot && allAtlasesMipmapped`, 활성 몬스터 VRAM **`≤ 24 MiB`**(LRU ≤ 3종) | 단위 시험 + `r6-quality-perf.spec.ts` |
| **계약 · 회귀** | 보스 1.4× 높이, T1~T4 단조 증가, 전 계층 정적·단위·E2E | 보스/단조 100/100 통과, `npm run verify`, `npm run build`, `r6-{battlefield,vfx}.spec.ts` 0오류 | CI / Playwright |

### §6.3 No-Go (즉시 중단 · 롤백) 규칙
1. 어느 WP든 `1366×768 CPU 6×` 스트레스 평균 FPS가 기준선 대비 **`-3.0 fps` 이상 하락**하거나 **`p95Ms`가 기준선 +10%를 초과**하면 병합을 즉시 차단하고, 해당 시각 기능을 화질 0 전용으로 제한하거나 알고리즘을 경량화한 뒤 재검증한다.
2. 33자세 관절 접합 미달 `≥ 1건`, 동종족 보스 1.4배 높이 계약 위반, 아틀라스 2장 이상 분할 발생 시 즉시 차단한다.
3. `git worktree` 생성·타인 미커밋 파일 혼입·`Math.random()` 혼입 시 즉시 수정 후 재검증한다.
