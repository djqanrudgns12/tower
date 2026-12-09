# R6 V6 몬스터 퀄리티 · 애니메이션 · V3 융합 · 성능 최적화 세부 실행 계획서 (`WP-M0` ~ `WP-M8`)

- **상위 기준서**: [PRD-r6-v6-monster-craft.md](../PRD-r6-v6-monster-craft.md) (`PRD-R6-V6-MONSTER-CRAFT`, 기준 커밋 `c8e44457`)
- **연계 문서**: [PRD-r6-v2.md](../PRD-r6-v2.md) · [PRD-r6-v2-companion.md](../PRD-r6-v2-companion.md) · [R6_QUALITY_UPGRADE_PLAN.md](../R6_QUALITY_UPGRADE_PLAN.md) · [RENDERING_QUALITY_ARCHITECTURE.md](../v2/RENDERING_QUALITY_ARCHITECTURE.md) · [monster-pipeline.md](../tech/monster-pipeline.md)
- **작성일**: 2026-12-10
- **원칙**: 품질 향상 작업에 앞서 **런타임 성능 여유 확보(`WP-M1`) → 리깅·메시 1회 통합 재생성(`WP-M2`+`WP-M3`) → 전투 반응성(`WP-M4`) → 고밀도 패킹·V3 융합(`WP-M5`+`WP-M6`) → 최종 관문(`WP-M7`)** 순서로 병목을 원천 봉쇄한다.

---

## §0. 의존성 그래프 · 무충돌 · 병목 방지 규율

```mermaid
flowchart LR
  M0["WP-M0: 기준선 계측 및 파이프라인 버그 수정"] --> M1["WP-M1: 객체 풀링 · 스로틀 · 컬링 · LRU"]
  M0 --> M2["WP-M2: 보행 이중반전 수정 · 5아키타입 · 5종 fall · 보스 기믹"]
  M2 --> M3["WP-M3: Stage 2b 2본 가중치 메시 투입 및 리깅 배치"]
  M1 --> M4["WP-M4: 0-패스 상태 틴트 · 차등 피격 · bossMarks R6화"]
  M3 --> M4
  M1 --> M5["WP-M5: ppu=5 고밀도 패킹 및 silhouettes-v3 외곽선 절감"]
  M3 --> M5
  M4 --> M6["WP-M6: 방향성 2중 그림자 · 바이옴 환경광 · relight.py"]
  M5 --> M6
  M6 --> M7["WP-M7: 통합 회귀 · CPU 6배 성능 관문 · 비교판 검수"]
  M7 -. "선택 확장 (Phase 4)" .-> M8["WP-M8: 보스 20종 선별 고밀도 페인팅 리메이크"]
```

### 병렬 작업 · 작업 트리 보호 규율
1. **단일 폴더 원칙**: 별도 `git worktree`나 사본을 만들지 않고 저장소 작업 디렉터리 한 곳에서만 수정한다.
2. **소유권 및 직렬화**:
   - Python/Node 파이프라인(`tools/r6/spine/**`)은 `WP-M0`→`WP-M2`→`WP-M3`→`WP-M5`→`WP-M6` 순으로 직렬 실행하되, **`Spine CLI` 배치(`batch.py`) 왕복은 `WP-M3`(메시/모션 통합)과 `WP-M5`/`WP-M6`(고밀도/후처리 통합) 최소 횟수로 묶어** 자원 소모를 줄인다.
   - `src/game/layers/EnemyLayer.ts`와 `src/game/r6/enemyDisplay.ts`는 `WP-M1`→`WP-M4`→`WP-M5`→`WP-M6` 순으로 직렬 수정한다.
   - `src/domain/**` 및 `src/ui/**`는 본 계획에서 수정하지 않는다(밸런스 무변경 · UI 무충돌 보장).
3. **고부하 명령 자원 보호**: Spine CLI 일괄 빌드·Playwright E2E 성능 관문은 반드시 `$HOME/.local/bin/resource-guard run --profile avatar|test --wait-seconds 900 -- <명령>`으로 직렬 실행한다.
4. **커밋·위키 동기화**: 각 WP 완료 및 범위 검증 통과 시 `git commit --only -- <소유 파일>`로 분리 커밋하고, `src/`·`public/assets/manifest.json` 변경을 포함한 마무리에 `npm run wiki:sync` 및 `npm run wiki:check`로 정합성을 맞춘다(단, 타인 미커밋 파일 보호).

---

## §1. `WP-M0` · 선행 기준선 계측 & 파이프라인 버그 가드 (`[P0]`)

1. **선행 조건 / 범위**: 없음 (최초 착수 관문) / 리깅·아틀라스 고도화 전에 신뢰 가능한 기준선 수치(`baseline.json`)를 확보하고, 메시 테스트를 가로막는 기존 도구 스크립트 2건의 버그를 선제 수정한다.
2. **소유 파일 (수정)**:
   - [r6-quality-perf.spec.ts](../../../../tests/e2e/r6-quality-perf.spec.ts)
   - [rig-poses.mjs](../../../../tools/r6/spine/rig-poses.mjs)
   - [check-runtime.mjs](../../../../tools/r6/spine/check-runtime.mjs)
   - [test_monsters.py](../../../../tools/r6/spine/test_monsters.py)
3. **세부 구현 명세**:
   - **`r6-quality-perf.spec.ts`**:
     - `avgTexelPerCssPx` 계산식([L245](../../../../tests/e2e/r6-quality-perf.spec.ts#L245))을 `ppu / (Math.abs(obj.scaleY) * zoom)`(기본 `ppu=3` 또는 부착물 `1/scaleY` 추출)로 교정한다.
     - 리포트 스키마에 `bossTexelDensityDpr2`(1440×900 DPR2 추정/실측), `enemySyncMsP95`, `spawnAllocCount`(워밍업 후 100회 스폰/처치 시 `add.spine` 호출 수)를 추가한다.
   - **`rig-poses.mjs`**:
     - L45 `attachment.computeWorldVertices(slot, ...)`를 Spine 4.3 `MeshAttachment` 규격인 `attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, vertices, 0, 2)`로 수정한다.
   - **`check-runtime.mjs`**:
     - L78~88 슬롯 부착물 검증에 `attachment instanceof MeshAttachment` 분기를 추가해 메시의 `path`, `worldVerticesLength`, 아틀라스 region 일치 여부를 검증하도록 확장한다.
4. **실패 우선 재현 테스트 & 완료 조건 (DoD)**:
   - 수정 전 `MeshAttachment` 1개를 포함한 픽스처로 `rig-poses.mjs`·`check-runtime.mjs`가 실패함을 확인한 뒤 수정해 녹색 전환한다(`test_monsters.py`에 검증 케이스 추가).
   - `R6_PERF_SAVE_BASELINE=1`로 현재 `main` 기준선 `test-results/r6-quality-perf/baseline.json`을 생성·보관한다.
5. **범위 검증 명령**:
   ```sh
   "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B -m unittest tools/r6/spine/test_monsters.py
   "$HOME/.local/bin/resource-guard" run --profile test --wait-seconds 900 -- \
     env R6_PERF_SAVE_BASELINE=1 npx playwright test tests/e2e/r6-quality-perf.spec.ts
   ```
6. **롤백/폴백 기준**: `r6-quality-perf.spec.ts` 기존 strict assertion(`allAtlasesPot`, `allAtlasesMipmapped`, `over100Ms`, `avgRenderMeshPerFrame ≤ 1600`, `fps ≥ 45`)과 100% 호환 유지.

---

## §2. `WP-M1` · 런타임 성능 인프라 (객체 풀링 · 통합 스로틀 · 컬링 · LRU 해제) (`[P0]`)

1. **선행 조건 / 범위**: `WP-M0` 완료 / 시각 기능 추가에 앞서 GC 스파이크·스로틀 누수·화면 밖 연산·VRAM 누적 병목을 먼저 제거해 CPU/GPU 여유 예산을 확보한다.
2. **소유 파일**:
   - 수정: [EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts), [BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts), [BattleScene.ts](../../../../src/game/BattleScene.ts)(`PREP_QUIZ` LRU 트리거 최소 연결)
   - 신규/수정 시험: [r6-perf.test.ts](../../../../tests/unit/r6-perf.test.ts) (또는 신규 `tests/unit/r6-enemy-pool.test.ts`)
3. **세부 구현 명세**:
   - **`SpineRigPool` ([EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts))**:
     - `private readonly rigPool = new Map<string, SpineGameObject[]>();` (`rigId` 키, 리그당 최대 `12`, 전역 합계 최대 `56`).
     - `acquireSpine(art, enemy)`: 풀에서 `pop()`해 `setSkin(art.skin)` + `skeleton.setupPoseSlots()` + `skeleton.setToSetupPose()` + `setAlpha(1)` + `setVisible(true)` + `setActive(true)`로 즉시 재사용한다(최초 미존재 시만 `scene.add.spine(...)` + `attachR6SilhouetteOutline`).
     - `releaseSpine(rigId, object)`: `scene.tweens.killTweensOf(object)`, `object.animationState.clearTracks()`, `object.skeleton.setToSetupPose()`, `object.removeFromUpdateList()`, `object.setVisible(false).setActive(false)` 후 상한 미만이면 풀에 반환(상한 초과 시만 `destroy()`).
   - **`falling` 통합 스로틀 관리**:
     - `onKill`에서 `object.addToUpdateList()` 호출을 제거하고 `fallingEntries: Array<{ rigId: string; object: SpineGameObject; durationMs: number; elapsedMs: number; poseMs: number; fadeMs: number }>`로 추적한다.
     - `sync()` 끝부분에서 `quality < 2`이면 매 프레임, `quality >= 2`이면 `50ms` 간격으로 `updatePose()`를 전진시키고 종료 시 `releaseSpine()`으로 반환한다. 동시 상한 `r6MaxFallingSkeletons(quality)`(`8/6/4`) 유지.
   - **뷰포트 컬링 (Viewport Culling)**:
     - `const view = scene.cameras.main.worldView;` 기준 `96px` 여백 밖이면 `v.spine.poseMs += delta`만 누적(단, `walkDuration`으로 모듈로 래핑)하고 `updatePose()`, 그림자, HP바 그리기를 생략한다. 재진입 첫 프레임에 누적분으로 한 번 동기화한다.
   - **종족 아틀라스 LRU 해제 ([BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts))**:
     - `speciesLastUsedWave: Map<Species, number>` 및 `loadedSpeciesOrder: Species[]` 추적.
     - `evictUnusedSpecies(activeSpecies: ReadonlySet<Species>, onBeforeEvict: (species: Species) => void)` 메서드 추가: 상주 종족 `> 3`일 때 `activeSpecies`에 없는 최장 미사용 종족을 선택해 `onBeforeEvict(species)`(풀 내 해당 종족 `SpineGameObject` 전부 `destroy()` 및 `rigPool` 삭제) 호출 후 `textures.remove`, `cache.text.remove`, `cache.json.remove`, `requested.delete`를 실행한다. `BattleScene`의 `PREP_QUIZ` 전이 시점에만 호출해 전투 중 프레임 드랍을 차단한다.
   - **화질 단계 대응**: `Q0~Q3` 전 단계 풀링·컬링 활성; 풀 크기는 `Q2+` 시 리그당 최대 8로 축소.
4. **실패 우선 재현 테스트 & 완료 조건 (DoD)**:
   - 단위 시험에서 적 100회 생성·처치 시 `scene.add.spine` 호출 횟수가 동시 최대 생존 수 이하(`100` 대비 `≤ 20`)임을 검증한다.
   - 단위 시험에서 5종족 순차 `prepareWave` 후 `evictUnusedSpecies` 호출 시 상주 종족 아틀라스가 `≤ 3`으로 유지되고 해당 종족 풀 객체가 선제 파기됨을 검증한다.
   - `r6-quality-perf.spec.ts` 실행 시 `baseline.json` 대비 `p95Ms` 동등 또는 개선, `over100Ms === 0`.
5. **범위 검증 명령**:
   ```sh
   npx tsc --noEmit && npx eslint src/game/ tests/unit/
   npx vitest run tests/unit/r6-perf.test.ts tests/unit/r6-monster-assets.test.ts
   "$HOME/.local/bin/resource-guard" run --profile test --wait-seconds 900 -- \
     npx playwright test tests/e2e/r6-quality-perf.spec.ts tests/e2e/r6-battlefield.spec.ts
   ```
6. **롤백/폴백 기준**: 풀링 재사용 후 스킨/포즈 잔상 발생 시 `releaseSpine` 내 `skeleton.setupPoseSlots()` + `clearTracks()`를 검증하고, 해결 불가 시 특정 `rigId` 풀링만 임시 바이패스(`maxPool = 0`) 가능하도록 설정 상수화한다.

---

## §3. `WP-M2` · 보행 이중 반전 버그 수정 · 5대 아키타입 · 5종 `fall` · 보스 기믹 모션 (`[P0]`)

1. **선행 조건 / 범위**: `WP-M0` 완료 / 37개 다리 보유 리깅의 동시 진자 버그를 교정하고, 종족·계통별 5대 보행 아키타입, 5종족 `fall` 시그니처, 보스 6대 기믹 차별화 동작, 실측 보폭 `stridePx` 연동을 구현한다.
2. **소유 파일**:
   - 수정: [rigs.py](../../../../tools/r6/spine/rigs.py), [monsters.py](../../../../tools/r6/spine/monsters.py), [batch.py](../../../../tools/r6/spine/batch.py), [test_monsters.py](../../../../tools/r6/spine/test_monsters.py)
   - 수정(런타임 메타): [manifest.ts](../../../../src/game/r6/manifest.ts), [EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts)(`stridePx` 우선 참조 2줄), [enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts)
3. **세부 구현 명세**:
   - **`rigs.py` 이중 반전 버그 수정**:
     - L234 `sign = 1 if phase else -1`과 `_eval_loop` 반주기 시프트 중복을 제거하고, 표준 곡선 `pts = [angle, 0.0, -angle, angle * 0.25, angle]`와 발목 곡선 `foot_pts`에 계통별 `phase_offset`만 단일 적용한다.
     - `bake_grounded_foot_keys(angle, phase_offset, duration, leg_len)`를 실제 다리·발목 키 생성 루프에 연결해 0~55% 접지 구간의 발 미끄럼을 `≤ 1.5px`로 억제한다.
   - **5대 보행 아키타입 (`animation_set`)**:
     - `infantry` (`biped`): `near 0.00 / far 0.50`
     - `runner` (`quadruped`): 갤럽 위상(`fore-near 0.00 / fore-far 0.14 / hind-near 0.52 / hind-far 0.66`), 몸통 피칭 `±5.5°`
     - `armored` (`biped/quadruped`): 착지 10% 체중 정지(dwell) + 깊은 침강(`max(-1.0, sink)`)
     - `special` (`swarm`): 벌레 6족 삼각 보행(`1-near/2-far/3-near: 0.00`, 나머지 `0.50`) + [swarm.py](../../../../tools/r6/spine/swarm.py) 연동; `flying`: 좌우 날개 `0.08` 지연 + 8자 부유
     - `boss`: 1.4배 높이 계약 보존 범위(`rise ≤ 1.5`, `sink ≥ -1.2`, `scaleY ±0.02`) 내 최대 중량감
   - **5종족 `fall` 시그니처 & 보스 6대 기믹 + `boss-enter`**:
     - `species` 인자에 따라 `machine`(전방 급꺾임 `52°`), `stone`(수직 무릎 붕괴), `elf`/`flying`(회전 하강), `insect`(음의 뒤집힘+다리 경련), `human`/`wheeled`(전방 무릎 쓰러짐) 5종 `fall` 클립을 생성한다(`≤ 0.60s` / 보스 `≤ 0.90s`).
     - `boss` 리깅에는 `balanceV2.ts`의 기믹 성격(`stance`, `charge`, `rally`, `summon`)에 맞춘 `boss-skill`과 스폰 직후 `0.45s` `boss-enter` 착지 클립을 생성한다.
   - **실측 `stridePx` 메타 연동**:
     - `monsters.py`/`batch.py`가 `rigs[rigId]`에 `stridePx`·`archetype`·`fallStyle`·`bossSkillStyle`을 기록해 `src/game/r6/monsters/*.json`으로 출력하고, `manifest.ts` 스키마(`z.strictObject`)에 선택 필드로 등록한다.
4. **실패 우선 재현 테스트 & 완료 조건 (DoD)**:
   - **실패 우선 테스트**: `test_monsters.py`에 "현재 모든 다리 보유 리깅의 `leg-far`와 `leg-near`가 `t=0`에 역위상/이격 위상이어야 한다"는 테스트를 먼저 작성해 현행 코드에서 실패함을 확인한 뒤 `rigs.py` 수정으로 통과시킨다.
   - 40개 리깅 `stridePx` 일치, 루프 경계 오차 `≤ 0.001`, 발 미끄럼 `≤ 1.5px`, `rig_audit.py --budget` 0위반.
5. **범위 검증 명령**:
   ```sh
   "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B -m unittest tools/r6/spine/test_monsters.py
   npx vitest run tests/unit/r6-enemy-motion.test.ts tests/unit/r6-contract.test.ts
   ```
   *(실제 Spine CLI 일괄 재생성은 1회 통합 원칙에 따라 `WP-M3` 완료 직후 함께 실행한다.)*
6. **롤백/폴백 기준**: 5대 아키타입 중 특정 계통이 `r6-monster-assets.test.ts` 1.4배 높이 계약 또는 33자세 접합 `≥ 6px²`에 미달하면 `rise`/`sink`/`rotate` 진폭만 해당 계통 70%로 축소 조정한다.

---

## §4. `WP-M3` · Stage 2b 2본 가중치 메시 실전 투입 & 1차 리깅 일괄 배치 (`[P0]`)

1. **선행 조건 / 범위**: `WP-M2` 완료 / 원화 재절단 없이 `mesh_weights.py`를 실전 파이프라인에 연결해 무릎·팔꿈치·날개·망토에 유기적 굽힘을 넣고 Spine CLI 40개 리깅 왕복을 1회 실행한다.
2. **소유 파일**:
   - 수정: [mesh_weights.py](../../../../tools/r6/spine/mesh_weights.py), [monsters.py](../../../../tools/r6/spine/monsters.py), [rigs.py](../../../../tools/r6/spine/rigs.py), [rig_audit.py](../../../../tools/r6/spine/rig_audit.py), [test_monsters.py](../../../../tools/r6/spine/test_monsters.py)
   - 재생성(배치 출력): `public/assets/r6/monsters/*/*.json`, `src/game/r6/monsters/*.json`, `docs/renewal/r6/tech/monsters/batch.json`
3. **세부 구현 명세**:
   - **가상 무릎/팔꿈치 본 & 2본 사지 메시 ([monsters.py](../../../../tools/r6/spine/monsters.py))**:
     - `leg-far`/`leg-near`/`leg-fore-*`/`leg-hind-*` 파츠의 세로 48% 지점에 가상 무릎 본(`*-knee-*`)을 삽입하고 `build_two_bone_limb_mesh(rows=3, cols=1)`(8정점, 2본 가중치)을 적용해 스윙 구간(55~100%)에 `12~20°` 굽힘을 추가한다.
   - **연성 2차 모션 (`build_soft_mesh`, `rows=4, cols=2`, 15정점)**:
     - `elf-special` 날개(`wing-*`), `insect` 날개, 보스 망토/깃발 화이트리스트 슬롯에 팁 본(`*-tip`)을 추가하고 `0.06~0.09s` 지연 팔로우스루 회전 키를 생성한다.
   - **하드 캡 준수**: 일반(본 `≤20/24`, 메시 `≤4/6`, 정점 `≤15/24`, 가중치 `≤160/200`), 보스(본 `≤28/32`, 메시 `≤6/8`, 정점 `≤24/32`, 가중치 `≤320/400`), 제약 `0`.
   - **배치 캐시 키 갱신**: `batch.py` `pack_species` 해시 입력에 `mesh_weights.py`·`relight.py` 포함 여부 확인.
4. **실패 우선 재현 테스트 & 완료 조건 (DoD)**:
   - `rig_audit.py --budget` 위반 `0건`, 33자세 관절 접합 미달 `0/100개체`.
   - 40개 배포 리깅 중 `MeshAttachment` 보유 리깅 `≥ 35/40개`, 모든 `MeshAttachment` `check-runtime.mjs` 통과.
   - `r6-monster-assets.test.ts` 전수(보스 1.4배 높이 + T1~T4 단조 + 100개체 스킨 연결) 통과.
5. **범위 검증 명령**:
   ```sh
   "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B -m unittest tools/r6/spine/test_monsters.py
   "$HOME/.local/bin/resource-guard" run --profile avatar --wait-seconds 900 -- \
     "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B tools/r6/spine/batch.py
   "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B tools/r6/spine/rig_audit.py --budget
   "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B tools/r6/spine/rig_audit.py /tmp/r6-rig-audit.json
   npx vitest run tests/unit/r6-monster-assets.test.ts
   ```
6. **롤백/폴백 기준**: 특정 스킨에서 2본 무릎 메시가 33자세 접합(`≥ 6px²`)을 깨거나 가중치 상한을 넘기면 해당 슬롯만 `RegionAttachment`로 자동 폴백하도록 `monsters.py`에 화이트리스트/제외 목록을 둔다.

---

## §5. `WP-M4` · 전투 반응성 · 상태이상 5종 · 차등 피격 · `bossMarks` R6화 (`[P1]`)

1. **선행 조건 / 범위**: `WP-M1` 및 `WP-M3` 완료 / R6 Spine 몬스터의 상태이상·타격·사망·보스 기믹·코너 회전 반응성을 추가 드로우패스 0회 원칙 아래 구현한다.
2. **소유 파일**:
   - 수정: [enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts), [EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts), [EffectLayer.ts](../../../../src/game/layers/EffectLayer.ts), [CombatVfx.ts](../../../../src/game/r6/CombatVfx.ts), [BattleScene.ts](../../../../src/game/BattleScene.ts)(`onHit`에 `towerType` 전달 1줄)
   - 수정 시험: [r6-enemy-motion.test.ts](../../../../tests/unit/r6-enemy-motion.test.ts), [r6-vfx.test.ts](../../../../tests/unit/r6-vfx.test.ts)
3. **세부 구현 명세**:
   - **0-추가패스 통합 상태 틴트 ([enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts))**:
     - `attachR6SilhouetteOutline` 옵션에 `getBodyTint?: () => { tint: number; tint2: number; tintMode: number }`를 추가해, 정상 베이스 패스(L355~370)에서 `frost`(시안), `burn`(250ms 결정론 앰버 펄스), `vuln`(적홍 경고), `stun`(저채도) 및 바이옴 환경광을 단일 `tint` 곱셈으로 합산한다(`hitFlash` 발생 시에만 `ADD` 우선). 추가 `renderMesh` `0회`.
   - **모션·특수 연출 ([EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts) & [CombatVfx.ts](../../../../src/game/r6/CombatVfx.ts))**:
     - `stun`: `Q0~Q1 && !reducedMotion`에서 `object.rotation` 미세 떨림(`±0.04 rad`).
     - `burrow`: 진입/돌출 상태 전환 감지 시 `180ms` Y축 침강/솟구침 보간 + `CombatVfx` 흙먼지 버스트 2개(`Q0`).
     - `onHit(enemyId, towerType)`: `rail`(강한 밝기 플래시), `mortar`(수직 스쿼시 `0.92×` + 3.5px 넉백), `prism`(80ms 수평 떨림), `cryo`(120ms 시안 펄스).
     - `onBurn`: `EffectLayer.ts`가 R6 전장일 때 `CombatVfx` 풀링 불씨(`glow_dot`/`smoke_puff`)를 호출해 v1 `ASSETS.projectile.puff` 생성을 제거한다.
     - **보스 기믹 & `bossMarks` R6화**: 스폰 시 `boss-enter` 1회 재생(존재 시); `bossMarks()`에서 `this.assets !== null`이면 `r6BattlePalette` 기반 전술 고리·육각 방패 점·`CombatVfx` 풀링 먼지로 그린다(`?balance=v1`에서는 기존 `PALETTE` 보존).
     - **코너 뱅킹 & 대기/포털**: `r6TurnStep` + 수직 이동 성분 기반 `±0.07 rad` 미세 뱅킹(`Q0~Q1 && !reducedMotion`), 정지 시 `1.8s` 호흡(`scaleY ±0.008`), 성문 통과 시 `palette.teal` 흡수 틴트.
4. **실패 우선 재현 테스트 & 완료 조건 (DoD)**:
   - 단위 시험: `getBodyTint` 조합(냉기/화상/색약/피격 우선순위), `bossMarks` R6 팔레트 분기, `onHit` 무기별 파라미터 검증.
   - `r6-quality-perf.spec.ts`: `WP-M1` 대비 `avgRenderMeshPerFrame` 증가 `0회`, `p95Ms` 증가 `≤ +0.5ms`.
5. **범위 검증 명령**:
   ```sh
   npx tsc --noEmit && npx eslint src/game/ tests/unit/
   npx vitest run tests/unit/r6-enemy-motion.test.ts tests/unit/r6-vfx.test.ts
   "$HOME/.local/bin/resource-guard" run --profile test --wait-seconds 900 -- \
     env R6_PERF_STRICT=1 npx playwright test tests/e2e/r6-quality-perf.spec.ts tests/e2e/r6-vfx.spec.ts
   ```
6. **롤백/폴백 기준**: `burn`/`frost` 40기 동시 파티클이 프레임 스파이크를 유발할 경우 `CombatVfx` 내 상태이상 보조 파티클 간격을 `450ms → 800ms`로 늘리거나 `Q1+`에서 즉시 비활성화한다(본체 0-패스 틴트는 100% 유지).

---

## §6. `WP-M5` · `ppu=5` 고밀도 슈퍼샘플링 패킹 & `silhouettes-v3` 외곽선 절감 (`[P0]`)

1. **선행 조건 / 범위**: `WP-M1`, `WP-M3` 완료 / 원본 `sheet.png` 해상도를 복원해 DPR2 보스 블러를 해소하고, V3 밝은 석판 기준 불필요한 외곽선 제출을 40% 이상 줄인다.
2. **소유 파일**:
   - 수정: [cut_parts.py](../../../../tools/r6/spine/cut_parts.py), [monsters.py](../../../../tools/r6/spine/monsters.py), [batch.py](../../../../tools/r6/spine/batch.py), [contrast.py](../../../../tools/r6/spine/contrast.py), [enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts)
   - 신규: `docs/renewal/r6/tech/monsters/silhouettes-v3.json`
   - 갱신: `public/assets/r6/monsters/*`, `src/game/r6/monsters/*.json`, `tests/unit/r6-enemy-motion.test.ts`
3. **세부 구현 명세**:
   - **슬롯별 차등 `ppu` 패킹 ([cut_parts.py](../../../../tools/r6/spine/cut_parts.py), [monsters.py](../../../../tools/r6/spine/monsters.py))**:
     - `boss-t1~t4` 전 파츠 및 일반 개체의 `head`·`gear`·`mark`·`armor`(및 `scale ≥ 1.35`)를 `slot_ppu = 5`로 크롭/리사이즈하고 부착물 스케일을 `scaleX = scaleY = 1 / slot_ppu`로 생성한다.
     - `monsters.py:finish_atlas`에서 `elf`를 포함한 전 종족에 `-q 92 -alpha_q 100 -m 6 -sharp_yuv -exact`를 적용하고 `≤ 768 KiB` + `pot=true` + `2048×1024` 이내 1장을 검증한다.
     - **자동 폴백**: 만약 특정 종족이 `768 KiB`를 초과하면 일반 개체 보조 파츠부터 `ppu = 4 → 3.5`로 자동 단계 하향해 1장 `≤ 768 KiB`를 맞추고(보스 `ppu=5` 최우선 보존), 필요 시 `BattleAssets.ts` `2x` 아틀라스 분기로 넘긴다.
   - **V3 대비 실측 & 외곽선 제출 40~55% 감축 ([contrast.py](../../../../tools/r6/spine/contrast.py), [enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts))**:
     - 기존 `silhouettes.json`은 보존하고, V3 4대 바이옴(`meadow/river/ochre/snow`) 주간/야간 대표 도로·지형 픽셀 위 대비를 산출해 `silhouettes-v3.json`을 생성한다.
     - `r6OutlineStyle(..., lightGround=true)`가 V3 실측 기반(`HIGH_CONTRAST_V3`, `MID_CONTRAST_V3`)을 적용해 고·중대비 일반 개체의 4방위 패스를 끄고 저대비·보스에만 선별 적용한다(`lightGround=false` 기존 단위 시험 케이스 호환 유지).
4. **실패 우선 재현 테스트 & 완료 조건 (DoD)**:
   - 5종족 아틀라스 전부 `pot=true`, `MipMapLinearLinear/Linear`, `≤ 768 KiB`, 알파 변형 `0`.
   - `1440×900 DPR2` 보스 텍셀 밀도 **`≥ 1.05 texel/물리px`** 실측 달성.
   - `1366×768 CPU 6×` 밝은 전장 `avgRenderMeshPerFrame ≤ 950` (40기+보스 2 기준).
5. **범위 검증 명령**:
   ```sh
   "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B -m unittest tools/r6/spine/test_monsters.py
   "$HOME/.local/bin/resource-guard" run --profile avatar --wait-seconds 900 -- \
     "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B tools/r6/spine/batch.py
   npx vitest run tests/unit/r6-monster-assets.test.ts tests/unit/r6-enemy-motion.test.ts
   "$HOME/.local/bin/resource-guard" run --profile test --wait-seconds 900 -- \
     env R6_PERF_STRICT=1 npx playwright test tests/e2e/r6-quality-perf.spec.ts
   ```
6. **롤백/폴백 기준**: 어떤 종족 아틀라스든 `768 KiB` 초과 또는 `> 2048×1024`로 2장 분할 시 즉시 일반 개체 `ppu`를 낮춰 1장 예산을 사수한다.

---

## §7. `WP-M6` · V3 디오라마 비주얼 융합 (`r6.shadow.soft`, 바이옴 환경광, `relight.py`) (`[P1]`)

1. **선행 조건 / 범위**: `WP-M4` 및 `WP-M5` 완료 / V3 하이브리드 디오라마 맵·3D 타워와 몬스터 사이의 조명·그림자·선화 톤을 하나로 융합한다.
2. **소유 파일**:
   - 신규: `tools/r6/spine/relight.py`
   - 수정: [batch.py](../../../../tools/r6/spine/batch.py), [EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts), [enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts), [test_monsters.py](../../../../tools/r6/spine/test_monsters.py)
3. **세부 구현 명세**:
   - **방향성 2중 소프트 접지 그림자 ([EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts))**:
     - `ensureShadowAtlas(scene)`로 `128×64` 절차적 Canvas 텍스처(`r6.shadow.soft`: 프레임 0 소프트 타원, 프레임 1 비행 이중 링) 1회 생성.
     - `EnemyView`에 풀링된 `shadowAo`, `shadowCast` `Image`를 연결해(매 프레임 `Graphics` 재생성 금지), `Q0`에서는 접촉 AO + 좌상→우하 투영 그림자 + 보행 바운스 맥동, `Q1`에서는 접촉 AO 단일 스프라이트, `Q2~Q3`에서는 보스 접촉 AO만 그린다.
   - **바이옴 · 주야간 환경광 틴트 ([enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts))**:
     - `biome` × `lightTheme` × `mapPhase`의 미세 곱셈 틴트(5~8% 강도)를 `getBodyTint()`에 병합(0-추가패스).
   - **오프라인 컬러드 라인아트 & 림/AO 후처리 (`relight.py` + `batch.py`)**:
     - 아틀라스 패킹 직전 캐시 파츠 PNG에 종족별 딥 틴트 선화(순흑 40% 치환) + 좌상 45° 1px 미세 림(+7%) + 최하단 AO(-6%)를 적용한다(`asset-source/**` 불변).
     - 모든 개체 `interior_color_delta_e ≤ 3.0` 및 알파 0-변형 단위 시험 검증.
4. **실패 우선 재현 테스트 & 완료 조건 (DoD)**:
   - `relight.py` 단위 시험: `ΔE76 ≤ 3.0`, 알파 채널 무변경, 흰 얼룩 `0건`.
   - `EnemyLayer` 그림자 스프라이트 수 ≤ 활성 적 수 × 2, `Q1` 강등 시 `shadowCast` 자동 숨김 검증.
5. **범위 검증 명령**:
   ```sh
   "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B -m unittest tools/r6/spine/test_monsters.py
   "$HOME/.local/bin/resource-guard" run --profile avatar --wait-seconds 900 -- \
     "$HOME/.agents/skills/spine-authoring/runtime/.venv/bin/python" -B tools/r6/spine/batch.py
   npx vitest run tests/unit/r6-monster-assets.test.ts tests/unit/r6-enemy-motion.test.ts
   ```
6. **롤백/폴백 기준**: `relight.py` 적용 후 특정 어두운 개체의 대비가 목표(`≥ 2.0`) 아래로 내려가면 해당 종족의 블렌딩 비율을 `40% → 20%`로 낮춰 즉시 재패킹한다.

---

## §8. `WP-M7` · 통합 회귀 · CPU 6× 성능 관문 · 전후 비교판 검수 (`[P0]`)

1. **선행 조건 / 범위**: `WP-M1` ~ `WP-M6` 전량 완료 / 전체 품질·성능·계약·위키 정합성을 최종 검증하고 문서·비교판을 마무리한다.
2. **소유 파일 (검수/동기화)**:
   - [monster-pipeline.md](../tech/monster-pipeline.md)(자동 `monster-batch` 갱신), [ui-phaser-and-assets.md](../../../../wiki/concepts/ui-phaser-and-assets.md)
   - 신규 비교판: `docs/renewal/r6/tech/monsters/v6-before-after.webp`
3. **실행 및 완료 검증 절차**:
   - **1단계 · 파이프라인 & 단위 전수**: `rig_audit.py --budget`, `rig_audit.py`, `test_monsters.py`, `npm run verify`, `npm run build` 0오류 통과.
   - **2단계 · 스트레스 성능 관문 (`1366×768 CPU 6× · 40기 + 보스 2 + Lv18 타워 20`)**:
     - `R6_PERF_STRICT=1` 하에 `fps ≥ 50`, `p95Ms ≤ min(14ms, baseline × 1.10)`, `over100Ms = 0`, `avgRenderMeshPerFrame ≤ 950`(밝은 맵), `allAtlasesPot && allAtlasesMipmapped`.
   - **3단계 · W1~W20 실전 통주 (`test:r6-perf`)**:
     - CPU 6× 및 1× 모두 평균 `≥ 55fps`, 1초 최저 `≥ 45fps`, 품질 0단계 유지, 자동 정지 `0회`.
   - **4단계 · 시각 전후 비교판 검수**:
     - `capture-playwright.mjs`로 주간/야간 전장·보스전·보행 연속 스트립·상태이상/사망 스냅샷을 촬영해 `v6-before-after.webp`로 육안 검증한다.
   - **5단계 · 위키 동기화**: `npm run wiki:stamp && npm run wiki:sync && npm run wiki:check` 0오류.
4. **범위 검증 명령**:
   ```sh
   npm run verify && npm run build
   "$HOME/.local/bin/resource-guard" run --profile test --wait-seconds 900 -- \
     env R6_PERF_STRICT=1 npx playwright test tests/e2e/r6-quality-perf.spec.ts tests/e2e/r6-battlefield.spec.ts tests/e2e/r6-vfx.spec.ts
   "$HOME/.local/bin/resource-guard" run --profile test --wait-seconds 900 -- npm run test:r6-perf
   ```

---

## §9. `WP-M8` · *(선택 확장 · Phase 4)* 보스 20종 선별 고밀도 페인팅 리메이크 (`[P2]`)

1. **선행 조건 / 범위**: `WP-M7` 완료 후 선택 착수 / 5종족 × 보스 4티어(`20개체`)의 원화 자체를 [v2-02-cohesive-units-harmony.webp](../v2/mockups/v2-02-cohesive-units-harmony.webp) 톤의 고밀도 페인팅 시트로 교체한다.
2. **세부 규격 & 무병목 제약**:
   - 기존 `_guides/boss-{biped,quadruped}.json`의 뼈대·슬롯·발밑 원점 계약 100% 호환(전장 코드 수정 `0줄`).
   - 무릎·팔꿈치·망토 관절 겹침 여백 `≥ 6px`, 4단 볼륨 명암, 종족별 컬러드 라인아트 적용.
   - 1종족(4보스) 단위 롤아웃: `asset-source/r6/monsters/<species>/boss-t1~t4` 교체 → `batch.py --species <species>` → `rig_audit.py` 33자세 접합 `0미달` + `768 KiB` 아틀라스 상한 + `r6-monster-assets.test.ts` 1.4배 높이 계약 + 전장 A/B 캡처 순으로 검증 후 다음 종족으로 넘어간다.
