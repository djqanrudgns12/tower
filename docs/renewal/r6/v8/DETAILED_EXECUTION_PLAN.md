# R6 V8 타워 퀄리티 · 공격 애니메이션 · 다층 VFX 세부 실행 계획서 (`DETAILED_EXECUTION_PLAN`) · `WP-T0` ~ `WP-T6`

- **상위 기준서**: [PRD-r6-v8-tower-vfx-craft.md](../PRD-r6-v8-tower-vfx-craft.md) (기준 커밋 `e0a72ca0`)
- **연계 기준서**: [PRD-r6-v6-monster-craft.md](../PRD-r6-v6-monster-craft.md) (`WP-M0`~`WP-M8`) · [PRD-r6-v7-map-craft.md](../PRD-r6-v7-map-craft.md) (`WP-G0`~`WP-G7`) · [PRD-r6-v3-ui-craft.md](../PRD-r6-v3-ui-craft.md) · [PRD-r6-v5-beta-ux-readability.md](../PRD-r6-v5-beta-ux-readability.md)
- **작성일**: 2026-12-10
- **범위**: 성능 계측 확장(`WP-T0`), 런타임 모션·O(T) 선조준·Z-Band 격리(`WP-T1`), O(1) 제로-할당 다층 VFX & 피격 파편(`WP-T2`), Blender PBR-툰 셰이더 개편·레일 파일럿(`WP-T3`), 나머지 5종 일괄 재발행·Type A/B 최적화(`WP-T4`), 설치·진화·버닝·환경광 폴리싱(`WP-T5`), 통합 성능/시각 게이트 및 위키 동기화(`WP-T6`)

---

## §0. 전체 작업 패키지 의존성 흐름 & 3트랙(V6·V7·V8) 무충돌 규율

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

### 선행 조건 · 3트랙 직렬 합류 · 무충돌 규율
1. **3트랙(V6 몬스터 · V7 맵 · V8 타워/VFX) 파일 직렬 합류 규칙**:
   - **V3/V4/V5 미커밋 보호**: 작업 트리에 기존 세션의 `src/ui/**`, `wiki/*`, `docs/README.md`, `llms.txt` 미커밋 변경이 남아 있는 동안은 해당 파일을 건드리지 않으며, `npm run wiki:sync`는 `WP-T6` 최종 통합 단계에서 선행 변경이 정리된 뒤 실행한다.
   - **[TowerPlayback.ts](../../../../src/game/r6/TowerPlayback.ts)**: V7 맵의 `WP-G0`가 `v.glow` 분리(`DEPTH.fx - 50`) 및 정적 `contact_shadow`(`DEPTH.ground + 0.45`)를 먼저 반영한 뒤 V8 `WP-T1`이 직렬 합류한다(만약 V7이 아직 반영 전이면 V8이 `r6.vfx.atlas` `tower_shadow` 폴백으로 동일 Z-Band에 배치해 선행/후행 양쪽 순서 모두 무충돌).
   - **[EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts) & [enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts)**: V6 몬스터(`WP-M0`~`WP-M7`)가 전담 소유한다. V8은 `enemyDisplay.ts` 틴트 훅을 중복 정의하지 않고 V6 `getOverlayTint()`를 그대로 신뢰하며, `EnemyLayer`에는 읽기 전용 좌표 조회 `enemyPosOf(id)`만 최소 직렬 추가한다.
   - **[BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts) & [manifest.ts](../../../../src/game/r6/manifest.ts)**: V6(`species` LRU / `rig` 필드) · V7(지형/패드 오프-스레드 스왑) · V8(타워 30초 LRU / `towerForm` `muzzles`·`attackMotion`)이 각자 독립 키와 선택 필드로 분리되어 병합 충돌을 막는다.
   - **[r6-quality-perf.spec.ts](../../../../tests/e2e/r6-quality-perf.spec.ts)**: V6(`WP-M0`) · V7(`WP-G0`) · V8(`WP-T0`) 지표를 단일 `QualityPerfReport`에 가산 누적한다.
2. **단일 폴더 · 경로 지정 커밋**: 별도 git worktree를 만들지 않고 저장소 루트 한 곳에서 작업하며, 각 WP 완료 시 `git commit --only -- <소유 파일>`로만 분리 커밋한다.
3. **자원 보호 · E2E 규율**: Playwright 성능·전장 시험과 Blender 일괄 렌더는 반드시 `--workers=1` 및 `resource-guard run --profile test|build` 하에서 실행한다.
4. **불변 계약 보존**: [combat.ts](../../../../src/domain/combat.ts) · [run.ts](../../../../src/domain/run.ts) 전투 판정 0변경, [terms.test.ts](../../../../tests/unit/terms.test.ts) 금지어·느낌표 0건, `Math.random()` 0건, Phaser `Filters`/`CaptureFrame`/`Lighting` 0건.

---

## §1. `WP-T0` · 성능 계측 인프라 확장 & 기준선 잠금

1. **선행 조건 / 범위**: 없음 (V6 `WP-M0`/V7 `WP-G0`과 `r6-quality-perf.spec.ts` 직렬 조율) / 타워·VFX 성능·배칭·VRAM 계측 확장 및 기준선 잠금
2. **수정 · 신규 파일**:
   - 수정: [r6-quality-perf.spec.ts](../../../../tests/e2e/r6-quality-perf.spec.ts), [enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts) (경량 카운터 슬롯 확장)
   - 신규: `tests/unit/r6-perf-budget.test.ts`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **`r6PerfCounters` 확장 ([enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts))**:
     - 기존 `renderMeshCalls` 외에 `towerSyncMs`, `vfxSyncMs`, `blendSwitches`, `graphicsShapes`, `maxActiveVfxParticles`, `activeTowerVramBytes` 카운터를 추가한다(경량 정수/타이머 누적만 수행해 프로덕션 오버헤드 0).
   - **[r6-quality-perf.spec.ts](../../../../tests/e2e/r6-quality-perf.spec.ts) 보고서 확장 (`QualityPerfReport`)**:
     - 기존 지표(`fps`, `p95Ms`, `maxMs`, `over50Ms`, `over100Ms`, `avgRenderMeshPerFrame`)에 **`towerSyncMsP95`**(`≤ 1.60ms`), **`vfxSyncMsP95`**(`≤ 2.60ms`), **`avgBlendSwitchesPerFrame`**(`≤ 4~6`), **`avgGraphicsShapesPerFrame`**, **`maxActiveVfxParticles`**, **`towerVramMiB`**(`≤ 36.0`)를 계측·기록한다.
     - `R6_PERF_SAVE_BASELINE=1`로 V8 착수 직전 기준선(`test-results/r6-quality-perf/baseline.json`)을 생성한다.
   - **단위 예산 시험 (`tests/unit/r6-perf-budget.test.ts`)**:
     - [vfxTiming.ts](../../../../src/game/r6/vfxTiming.ts)의 품질별 도형 상한(`280 / 140 / 70`) 및 파티클 캡(`160 / 96 / 48 / 16`) 계약을 검증한다.
4. **완료 조건 (DoD)**:
   - `r6-quality-perf.spec.ts`가 CPU 6배 스트레스에서 V8 확장 지표를 모두 기록하고 오류 0건으로 통과한다.
   - `r6-perf-budget.test.ts` 통과.
5. **범위 검증 명령**:
   ```sh
   npx tsc --noEmit && npx eslint src/game/r6/enemyDisplay.ts tests/e2e/r6-quality-perf.spec.ts
   npx vitest run tests/unit/r6-perf-budget.test.ts
   R6_PERF_SAVE_BASELINE=1 resource-guard run --profile test --wait-seconds 900 -- \
     npx playwright test tests/e2e/r6-quality-perf.spec.ts --workers=1
   ```
6. **리스크 & 복구**: V6 `WP-M0`가 동시에 `r6PerfCounters`를 수정 중이면 카운터 인터페이스 정의를 먼저 직렬 병합한 뒤 V8 필드를 가산한다.

---

## §2. `WP-T1` · 런타임 모션 공학 코어 (`TowerPlayback` · O(T) 선조준 · Z-Band · `BattleAssets`)

1. **선행 조건 / 범위**: `WP-T0` 완료 (V7 `WP-G0` `TowerPlayback.ts` 변경과 직렬 합류) / 연속 각도 O(T) 선조준, `nextAttackTick` 0ms 발사 싱크, 몸체 스쿼시, Z-Band 통합, 타워 시트 예열/LRU
2. **수정 · 신규 파일**:
   - 수정: [TowerPlayback.ts](../../../../src/game/r6/TowerPlayback.ts), [TowerLayer.ts](../../../../src/game/layers/TowerLayer.ts), [EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts)(최소 읽기 전용 조회 추가), [BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts)(타워 LRU 경로), [BattleScene.ts](../../../../src/game/BattleScene.ts), [manifest.ts](../../../../src/game/r6/manifest.ts)(`towerForm` 필드), [shared.ts](../../../../src/game/layers/shared.ts)
   - 신규: `tests/unit/r6-tower-motion.test.ts`, `tests/unit/r6-manifest-muzzles.test.ts`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **1) `EnemyLayer` 적 좌표 O(1) 조회 테이블 노출**:
     - `EnemyLayer`에 재사용 맵 `private readonly screenPos = new Map<number, { x: number; y: number; progress: number; flying: boolean }>()`를 두고, `sync()`에서 새 객체 할당 없이 기존 엔트리 필드를 in-place 갱신(제거 시에만 삭제)하며 `enemyPosOf(enemyId)`를 제공한다.
   - **2) O(T) 분산 선조준 & `delta` 독립 연속 각도 회전 (`TowerPlayback.ts`)**:
     - `TowerView`에 `currentAngle: number`, `targetAngle: number`, `angularVel: number`, `trackedEnemyId: number | null`, `lastAimTick: number`, `recoilAmt: number`, `squashAmt: number`, `shadow?: Phaser.GameObjects.Image` 추가. (매 프레임 `new Set` 제거: 클래스 멤버 `seenIds`·`activeSheets` `.clear()` 재사용.)
     - `selectTrackedEnemy(state, tower, enemyLayer)`: `state.tick !== view.lastAimTick && (tower.id % 3 === state.tick % 3 || view.trackedEnemyId === null)` 조건에서만 사거리(`towerStats` + 오라 보너스) 내 생존 적 중 `progress` 최댓값 적 탐색.
     - `stepTowerAngle(current, target, vel, dtSec, maxSpeed, zeta, reduced)`: 2차 감쇠 스프링 적분 + 클램프(`maxSpeed` / `ζ`는 §3.1 타워별 표 따름), 렌더 직전 `angleToDirection16(currentAngle, projection)` 변환(`> 4`스텝 즉시 스냅 폐지).
   - **3) `nextAttackTick` 선행 예비동작 & 0ms 발사 싱크**:
     - `rem = tower.nextAttackTick - state.tick`이 `windupTicks`(`rail: 2`, `mortar: 4`, `cryo: 3`, `prism: 4`, `hangar: 3`, `bastion: 3`) 이내일 때 예비동작 진입.
     - `onFire`/`onStrike` 도착 시 `view.attackAt = now`, `view.recoilAmt = Math.min(1.25, view.recoilAmt * 0.35 + 1.0)`, `view.squashAmt = 1.0` 동시 점화.
   - **4) Type A / Type B 하이브리드 재생 & 몸체 반동 · Z-Band 통합**:
     - [manifest.ts](../../../../src/game/r6/manifest.ts#L93-L96) `towerForm`에 optional `muzzles`, `attackMotion` 추가.
     - `attackMotion === 'procedural'`(또는 `quality >= 2`)이면 공격 중에도 고유 레벨 `head` 시트를 유지하고 서브픽셀 후퇴 + `scaleY` 피치 스쿼시 적용.
     - `body` 스쿼시: `mortar`(`+5.5% X / -7.5% Y`), `rail`(`-1.4px` 킥), `bastion`(`+4% X / -4% Y`), `cryo`/`prism`(`+3% Y`), `hangar`(`+0.8px Y`).
     - **Z-Band 정합**: 타워 접촉 그림자를 V7 `DEPTH.ground + 0.45` (`contact_shadow`, 미존재 시 `r6.vfx.atlas` `tower_shadow` 폴백)에 배치해 스쿼시와 연동하고, `v.glow`를 **`DEPTH.fx - 50` (`2050`, `BLEND_ADD`)** 로 고정해 `DEPTH.units` 내 `BLEND_ADD` 0건 유지.
   - **5) `BattleAssets.ts` 타워 시트 예열 & 30초/1웨이브 유예 LRU (`≤ 36 MiB`)**:
     - `prepareTowerStage(id, currentLevel)`로 `BUILD`·`PREP_QUIZ` 시 다음 진화 단계 시트를 비동기 선적재하고, `keepTowerSheets()`에 `lastUsedMs` 기반 30초 유예 + `VRAM_SOFT_CAP_BYTES = 36 * 1024 * 1024` 초과 시에만 LRU 해제를 적용한다(V6 종족 LRU·V7 지형 무피크 스왑과 상태 분리).
4. **완료 조건 (DoD)**:
   - `TowerPlayback.sync()` 내부 힙 할당(배열·Set·Map·클로저) `0건` 및 CPU 작업시간 `≤ 1.60 ms`.
   - `60Hz` vs `120Hz` 단위 시험에서 동일 시간 경과 후 회전 각도 오차 `≤ 0.02 rad`.
   - [r6-battlefield.spec.ts](../../../../tests/e2e/r6-battlefield.spec.ts) 기존 타워 이름/단계 계약 100% 통과.
5. **범위 검증 명령**:
   ```sh
   npx tsc --noEmit && npx eslint src/game/ src/contracts/
   npx vitest run tests/unit/r6-tower-motion.test.ts tests/unit/r6-manifest-muzzles.test.ts
   resource-guard run --profile test --wait-seconds 900 -- \
     npm run test:e2e -- tests/e2e/r6-battlefield.spec.ts --workers=1
   ```
6. **리스크 & 복구**: `DEPTH.fx - 50` (`2050`)에 놓인 `v.glow`가 인접 앞줄 타워를 과도하게 덮을 경우 `glow` 크기를 `CELL_PX * 0.45` 이내, 알파를 `0.24` 이하로 제한한다.

---

## §3. `WP-T2` · O(1) 제로-할당 `CombatVfx` + `512×512` POT VFX 아틀라스 + 다층 VFX & 피격 파편

1. **선행 조건 / 범위**: `WP-T1` 완료 / `512×512` POT 16셀 VFX 아틀라스, O(1) 풀·클로저 제거, 6종 다층 VFX, 드론 4단계 비행, 6종 피격 파편
2. **수정 · 신규 파일**:
   - 수정: [CombatVfx.ts](../../../../src/game/r6/CombatVfx.ts), [vfxTiming.ts](../../../../src/game/r6/vfxTiming.ts), [TowerLayer.ts](../../../../src/game/layers/TowerLayer.ts), [EffectLayer.ts](../../../../src/game/layers/EffectLayer.ts), [BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts)
   - 신규: `tools/r6/blender/build_vfx_atlas.py`, `public/assets/r6/vfx/vfx-atlas.webp`, `tests/unit/r6-vfx-pool.test.ts`
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **1) `512×512` POT VFX 아틀라스 (`public/assets/r6/vfx/vfx-atlas.webp`, `≤ 64 KiB`)**:
     - `4×4` 격자(`128×128px` × 16셀, 셀당 사방 **8px 투명 패딩**으로 밉맵 번짐 차단): `beam_core`, `beam_glow`, `muzzle_cone`, `muzzle_star`, `ring_shock`, `hex_pulse`, `shell_orb`, `trail_smoke`, `fire_bloom`, `ground_crater`, `frost_shard`, `prism_node`, `spark_streak`, `debris_poly`, `tower_shadow`, `glow_core`.
     - `BattleAssets.preload()`에서 선적재 + `LINEAR_MIPMAP_LINEAR` 보장; 미존재 시 런타임 캔버스 `512×512` 절차적 폴백 유지.
   - **2) O(1) 제로-할당 `CombatVfx` 엔진**:
     - `POOL_SIZE = 160` + `freeStack: Int16Array(160)` + `activeList: Int16Array(160)` + `activePos: Int16Array(160)`: 스폰 및 수명 만료 스왑-팝 모두 `O(1)`.
     - 파티클 `zBand`: `0` (`DEPTH.overlay + 2.4`, `NORMAL`), `1` (`DEPTH.overlay + 2.8`, `ADD`), `2` (`DEPTH.fx - 10`, `NORMAL`), `3` (`DEPTH.fx + 10`, `ADD`).
     - Stretched-Quad 헬퍼 `spawnBeamQuad(...)`로 `beam_glow`·`beam_core` 고속 배치.
     - 클로저-프리 `CueSlot[96]` 태그드 유니온(`kind`: `'rail' | 'cryo' | 'prism' | 'bastion' | 'scorch' | 'mortarTrail'`)으로 매 프레임 `Array.from`/`.filter()`/`.map()` 완전 제거.
     - `vfxGraphicsBudget`: **`280 / 140 / 70`**, `vfxParticleCap`: **`160 / 96 / 48 / 16`**.
   - **3) 6종 다층 VFX & 총구 오프셋 + 색약 팔레트 연동**:
     - `TowerLayer.muzzlePoints(towerId, outArray)`가 `manifest` `muzzles[direction]`(미등록 시 방향 벡터 기본 폴백)을 월드 좌표로 반환.
     - `r6BattlePalette(isColorblind(bridge))` 색상을 레일·냉각·프리즘·방벽·곡사 VFX 전부에 적용.
     - [r6-vfx.spec.ts](../../../../tests/e2e/r6-vfx.spec.ts) 호환: 핵심 판독선은 반드시 `r6:vfx:air`, `r6:vfx:ground`, `r6:vfx:shell` `Graphics`에 그려 `commandBuffer.length > 0` 유지.
   - **4) 드론(`hangar`) 4단계 비행 & 그림자 ([TowerLayer.ts](../../../../src/game/layers/TowerLayer.ts#L86-L188))**:
     - `frame < 1.9` 조기 `continue` 스킵 제거 → `LAUNCH(0~180ms)` 상승(`scale 0.65→1.0`) + 분사 `trail_smoke` → `CRUISE(180~420ms)` 아크 접근 + 제트 + 지면 `tower_shadow`(`DEPTH.overlay + 0.8`) → `STRAFE(420~780ms)` 선회 + `beam_core` 연사 볼트 → `DOCK(780~1050ms)` 감속 착지.
   - **5) 전 6종 `onHit` 피격 파편 & V6 상태이상 연계**:
     - `CombatVfx.onHit`: 적별 `120ms` 스로틀 후 6종 타워 속성별 파편(`spark_streak` / `frost_shard` / `prism_node`) 1~3개 생성(`quality >= 3` 생략).
     - V6 `WP-M4`의 `getOverlayTint()` 훅(본체 틴트)을 중복 구현하지 않고 존중하며, `onBurn` 화상 불씨(`spark_streak`, 500ms 간격, 품질 0 전용)만 경량 연동.
4. **완료 조건 (DoD)**:
   - `CombatVfx` + `TowerLayer` 핫 루프 힙 할당 0건(`r6-vfx-pool.test.ts` 통과) 및 `vfxSyncMsP95 ≤ 2.60 ms`.
   - [r6-vfx.spec.ts](../../../../tests/e2e/r6-vfx.spec.ts) 6종 타워 공격 + 20타워 밀집 전투 통과.
   - [r6-quality-perf.spec.ts](../../../../tests/e2e/r6-quality-perf.spec.ts) CPU 6× `FPS ≥ 56`, `p95 ≤ 18.5ms`, 블렌드 전환 `≤ 4~6회/프레임`.
5. **범위 검증 명령**:
   ```sh
   npx tsc --noEmit && npx eslint src/game/
   npx vitest run tests/unit/r6-vfx-pool.test.ts tests/unit/r6-perf-budget.test.ts
   resource-guard run --profile test --wait-seconds 900 -- \
     npx playwright test tests/e2e/r6-vfx.spec.ts tests/e2e/r6-quality-perf.spec.ts --workers=1
   ```
6. **리스크 & 복구**: `512×512` 아틀라스의 128px 셀 경계에서 MipMap 블리딩이 보일 경우 유효 그림 영역을 중앙 `108×108`로 축소하고 외곽 1px 알파 클램프를 추가한다.

---

## §4. `WP-T3` · Blender 파이프라인 개편 & 레일 포탑 파일럿 (`Gate P1`)

1. **선행 조건 / 범위**: `WP-T0` 완료 (`WP-T1`/`T2`와 병렬 진행 가능, 단 시트 반영은 순차) / 셰이더·소프트 외곽선·WebP 손실 전환·QA 게이트 개편 및 **레일 포탑 1종 파일럿 검수**
2. **수정 파일**:
   - [mortar_render.py](../../../../tools/r6/blender/mortar_render.py) (공용 `toon_materials`, `configure` 셰이더/조명 — V7 `LIGHT_DIR` 불변 유지)
   - [pack.py](../../../../tools/r6/blender/pack.py), [tower_game_pack.py](../../../../tools/r6/blender/tower_game_pack.py), [tower_pack.py](../../../../tools/r6/blender/tower_pack.py)
   - [tower_kit.py](../../../../tools/r6/blender/tower_kit.py), [tower_render.py](../../../../tools/r6/blender/tower_render.py), [tower_game_render.py](../../../../tools/r6/blender/tower_game_render.py)
   - [check.py](../../../../tools/r6/qa/check.py), [test_check.py](../../../../tools/r6/qa/test_check.py)
   - 파일럿 산출물: `public/assets/r6/towers/rail/**`, [manifest-v2.json](../../../../public/assets/r6/manifest-v2.json) (`rail` 항목)
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **1) `pack.py` 양자화 폐기 & 거리장 소프트 외곽선**:
     - `snap_color()` 제거. `finish_cell()`에서 알파 채널에 원형 거리 근사(반복 `3×3` 가우시안 커널 + 알파 커브)로 부드러운 `#1E293B` 다크 슬레이트 외곽선(`1x` 1.0px, `2x` 1.8px) 합성.
     - WebP 저장: `cwebp -quiet -q 90 -alpha_q 100 -sharp_yuv -m 6` 적용 및 SHA-256 해시 갱신(파일당 `≤ 512 KiB`).
   - **2) `mortar_render.py` 5요소 하이브리드 PBR-툰 셰이더**:
     - 주광 벡터: `LIGHT_DIR = (CAMERA_RAY * 0.27 - right * 0.74 + Vector((0, 0, 0.72))).normalized()` (V7 맵 [scene.py](../../../../tools/r6/map/scene.py#L72)과 0° 일치).
     - 재질 노드: `ShaderNodeNewGeometry` + `ShaderNodeBevel(0.035)` + `ShaderNodeTexCoord.Object` → `NoiseTexture(scale=18, detail=4)` + `ShaderNodeAmbientOcclusion(0.35)` + Soft `B_SPLINE` 램프 + 스카이 필라이트(`#9CC2E6`) + Fresnel 림라이트(`0.22`) + 발광(`teal`/`amber` Emissive 코어 `1.35`).
     - Lv1~20 팔레트: `steel`(`#4E5D6C`/`#7A8B9C`), `alloy`(`#8A99A8`/`#334155`), `ceramic`(`#E6EBF0`/`#475569`), `gold-trim`(`#EEF2F6`/`#E8A832`).
   - **3) 레일 포탑 조형 · 저각 보정 · `muzzles` 추출**:
     - `tower_kit.py`: `RAIL_PITCH = (10, 12, 14, 16)` 하향, 포신 지지 목·회전판 간섭 방지 보정.
     - `tower_render.py` / `tower_game_render.py`: 16방향 회전 행렬을 `RAIL_PORTS` 끝단 3D 좌표에 적용해 피벗 기준 `(dx, dy)` `muzzles` 배열을 `layout.json`에 출력.
     - `rail`은 Type A(`attackMotion: "procedural"`)로 지정해 `attack` 시트 8장 제거 및 고유 11형태 `head` 시트만 타이트 크롭 발행.
   - **4) `check.py` V8 QA 게이트 개정**:
     - `palette_violations` 대신 `v8_quality_errors(image, stage_level)`: ① Lv1~4 평균 휘도 `Y ≥ 0.28`, ② 과포화 원색 면적 `≤ 12%`, ③ 48px 실루엣 IoU(`타 계열 < 0.55`, `인접 단계 < 0.92`), ④ 피벗·알파 여유·`≤ 512 KiB`·해시 검증.
4. **완료 조건 (DoD · Gate P1)**:
   - `rail` 11형태 비교판 및 전장 실렌더에서 **48px·1x·2x 모두 선명하고 V3/V7 맵과 조화**되며 Lv1~5 강철 뭉개짐 0건.
   - `rail` 폴더 디스크 용량이 기존 `3.5 MB` → **`≤ 1.3 MB`** 로 절감됨.
   - `python3 -m unittest tools/r6/qa/test_check.py` 통과 및 `rail` 총구에서 빔이 정확히 발사됨.
5. **범위 검증 명령**:
   ```sh
   python3 -m unittest tools/r6/qa/test_check.py
   resource-guard run --profile build --wait-seconds 900 -- \
     /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/r6/blender/render.py -- tools/r6/recipes/rail.json test-results/rail-v8
   resource-guard run --profile test --wait-seconds 900 -- \
     npx playwright test tests/e2e/r6-vfx.spec.ts --workers=1
   ```
6. **리스크 & 복구**: `RAIL_PITCH`를 `10°~16°`로 낮췄을 때 타 타워(`mortar` 등)와 48px 실루엣 IoU가 `≥ 0.55`가 되면, `rail` 포신의 돌출 길이와 2단 기둥 높이를 `±8%` 조정해 변별력을 회복한다.

---

## §5. `WP-T4` · 나머지 5종 일괄 재발행 · 초상화(`128×128`) · Type A/B 시트 최적화

1. **선행 조건 / 범위**: `WP-T3` (`Gate P1`) 승인 완료 / `mortar`, `cryo`, `prism`, `hangar`, `bastion` 5종 셰이더·조형·총구 메타·초상화 일괄 재발행
2. **수정 파일**:
   - [mortar_kit.py](../../../../tools/r6/blender/mortar_kit.py), [mortar_pack.py](../../../../tools/r6/blender/mortar_pack.py)
   - [prism_kit.py](../../../../tools/r6/blender/prism_kit.py), [hangar_kit.py](../../../../tools/r6/blender/hangar_kit.py), [bastion_kit.py](../../../../tools/r6/blender/bastion_kit.py), [support_render.py](../../../../tools/r6/blender/support_render.py)
   - [build_portraits.py](../../../../tools/r6/blender/build_portraits.py)
   - `public/assets/r6/towers/{mortar,cryo,prism,hangar,bastion}/**`, [manifest-v2.json](../../../../public/assets/r6/manifest-v2.json)
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **5종 타워별 보정**:
     - `mortar`: `Lv1~5` 강철 포신 상면 하이라이트·포구 열기 반사·유압 피스톤 대비 강화. Lv20 `ballistics-dome`/`gilded-muzzles` 공격 중 소실 방지를 위해 `ballistics-dome`을 `body`(ground) 슬롯으로 분리하거나 Type A 절차적/경량 4프레임으로 정합.
     - `prism`: `amber-charge` 평탄화 제거 → 내부 코어 Emissive 발광 + 8면체 각 면의 선명한 명암 유지.
     - `cryo`: 공명 고리 내부 청록 발광 엣지 + 상단 부유 수정 다면체 굴절 강조; Lv20 `frost-crystal`이 공격 시 유지되도록 `rotors`와 독립 유지.
     - `hangar`: 갑판 유도선 발광 강화 + 드론 로터/추진 노즐 틸 포인트 강조; 비행 드론(`hangar-flight`)도 동일 PBR-툰 셰이더로 재발행.
     - `bastion`: 전면 방벽 틸 충격 슬롯 발광 + 레이더 접시 동심원 디테일 강화.
   - **총구 오프셋 추출 & 타이트 크롭 패킹**: 5종 모두 16방향 `muzzles` 메타 기록, `-q 90 -alpha_q 100 -sharp_yuv` 변환, 타이트 바운딩 크롭으로 여백 최소화(단일 파일 `≤ 512 KiB`).
   - **초상화 아틀라스 일괄 갱신**: `python3 tools/r6/blender/build_portraits.py` 실행으로 6종×11형태 `128×128 @2x` 초상화(`*-portraits.webp`) 자동 동기화.
4. **완료 조건 (DoD)**:
   - `public/assets/r6/towers/` 전체 디스크 합계 **`14.0 MB → ≤ 8.5 MB`**, 모든 개별 파일 `≤ 512 KiB` 달성.
   - 6종 165쌍 타 계열 48px 실루엣 IoU `< 0.55`, 인접 단계 IoU `< 0.92`, 전 66형태 Lv1~5 명도 하한 `Y ≥ 0.28` 통과.
   - `BattleTowerPortrait` 및 전장 타워 6종 외형이 100% 일치.
5. **범위 검증 명령**:
   ```sh
   resource-guard run --profile build --wait-seconds 900 -- \
     python3 tools/r6/blender/build_portraits.py
   npm run validate:assets
   resource-guard run --profile test --wait-seconds 900 -- \
     npm run test:e2e -- tests/e2e/r6-battlefield.spec.ts tests/e2e/r6-vfx.spec.ts --workers=1
   ```
6. **리스크 & 복구**: `mortar`를 완전 Type A 절차적으로 바꿨을 때 포구 폭압 링과 15° 거상 모션의 역동성이 부족해 보이면, `mortar`는 **4프레임 경량 공격 시트(`fps: 18`) + `Lv20` `ballistics-dome` 고정(`ground` 분리)** 으로 절충해 용량과 타격감을 모두 지킨다.

---

## §6. `WP-T5` · 설치 · 진화 · 버닝 · 바이옴/주야간 환경광 폴리싱 & 깜빡임 0건 검증

1. **선행 조건 / 범위**: `WP-T2` + `WP-T4` 완료 / 타워 생애주기 연출 완결 및 V6·V7과 동일한 4대 바이옴·주야간 환경광 조화
2. **수정 파일**:
   - [TowerPlayback.ts](../../../../src/game/r6/TowerPlayback.ts), [TowerLayer.ts](../../../../src/game/layers/TowerLayer.ts), [CombatVfx.ts](../../../../src/game/r6/CombatVfx.ts), [BattleScene.ts](../../../../src/game/BattleScene.ts)
   - [r6-battlefield.spec.ts](../../../../tests/e2e/r6-battlefield.spec.ts)
3. **핵심 인터페이스 & 세부 구현 로직**:
   - **설치 연출 (`TowerPlayback.sync`)**: 신규 타워 생성 시 `spawnAt = time` 기록 → 220ms 동안 설치대 `ring_shock` 확장 + `14px` 드롭 착지 탄성 스쿼시(`scaleX 1.08, scaleY 0.90`) + 먼지 퍼프 3개(`quality <= 1 && !reduced`).
   - **진화 연출 (`stage` 변경 시)**: 일반 2레벨 진화 시 상승 `beam_glow` 기둥 + 스파크 4개; Lv6/12/18 무기 진화 시 이중 `ring_shock` + 8방향 스파크 + `60ms` `ADD` 플래시.
   - **버닝 오버드라이브**: `burningUntilTick > state.tick` 동안 `glow` 앰버 고조 + `400ms` 간격 불티 1개 상승(`quality === 0`).
   - **바이옴 · 주야간 환경광 틴트**: V6([PRD-r6-v6-monster-craft.md §4.3](../PRD-r6-v6-monster-craft.md#L237-L238))·V7([PRD-r6-v7-map-craft.md §1.2](../PRD-r6-v7-map-craft.md#L48))과 동일한 5종 곱셈 틴트(`meadow-day: 0xfffcf5`, `river-day: 0xf4fbfc`, `ochre-day: 0xfff6eb`, `snow-day: 0xf2f7ff`, `dark: 0xe6eef8`)를 타워 `body`/`head`에 적용(`quality <= 1`).
   - **중간 진화 공격 시 부품 유지 검증**: Lv1·2·4·6·8·10·12·14·16·18·20 모든 단계에서 공격 프레임 중 텍스처/프레임 전환으로 핵심 장식이 소실되지 않음을 E2E 프레임 검증으로 확인.
4. **완료 조건 (DoD)**:
   - 모든 11형태(Lv1~Lv20)에서 공격 시작~종료 동안 외형 부품 사라짐 `0건`.
   - `reducedMotion === true` 시 설치/진화/버닝이 알파 페이드로만 표시되고 흔들림 `0px`.
5. **범위 검증 명령**:
   ```sh
   npx tsc --noEmit && npx eslint src/game/
   resource-guard run --profile test --wait-seconds 900 -- \
     npm run test:e2e -- tests/e2e/r6-battlefield.spec.ts tests/e2e/r6-vfx.spec.ts --workers=1
   ```
6. **리스크 & 복구**: V6·V7과 공유하는 `dark: 0xe6eef8` 야간 틴트로 인해 Lv1~5 강철 몸체가 어두워 보이면 `lightTheme === false`일 때만 `0xeff4fa`로 미세 상향해 야간 가시성을 보존한다.

---

## §7. `WP-T6` · 전체 성능 · 시각 회귀 관문 & 위키 동기화

1. **선행 조건 / 범위**: `WP-T5` 완료 및 선행 UI/Audio/V5/V6/V7 미커밋 변경 정리 완료 / 전체 회귀 검증 및 문서·위키 동기화
2. **수정 파일**:
   - (위키 자동 동기화 산출물) [index.md](../../../../wiki/index.md), [codemap.md](../../../../wiki/codemap.md), [docs-catalog.md](../../../../wiki/docs-catalog.md) 및 [docs/README.md](../../../../docs/README.md) (필요 시)
3. **세부 구현 로직**:
   - 전 E2E + 단위 + 빌드 + `resource-guard` 기반 `W1~W20` 통주 및 `R6_PERF_STRICT=1` 3트랙 통합 스트레스 검증 실행.
   - 6종 타워 × Lv1/Lv6/Lv12/Lv20 주간/야간 전장 스냅샷 비교판 생성 및 육안 최종 검수.
   - `npm run wiki:sync` · `npm run wiki:check`로 LLM Wiki 인덱스·코드맵·문서 카탈로그 일관성 확정.
4. **완료 조건 (DoD)** — 아래 모든 관문 1회 일괄 통과:
   - `npm run verify` (단위 시험·타입·린트·용어 검사 전 항목 통과)
   - `npm run build` 성공
   - `R6_PERF_STRICT=1` [r6-quality-perf.spec.ts](../../../../tests/e2e/r6-quality-perf.spec.ts) (`CPU 6×`: `FPS ≥ 56`, `p95 ≤ 18.5ms`, 프레임 작업시간 `≤ 12.0ms` (`towerSync ≤ 1.60ms` · `vfxSync ≤ 2.60ms`), `>50ms = 0`, `>100ms = 0`, 블렌드 전환 `≤ 4~6회/프레임`, `renderMesh ≤ 1,550`, 타워 VRAM `≤ 36 MiB`, POT/MipMap 활성)
   - `npm run test:r6-perf` (`W1~W20 CPU 6×` 평균 `≥ 55fps`, 자동 정지 `0회`)
   - `public/assets/r6/towers/` 합계 `≤ 8.5 MB`, `public/assets/r6/vfx/vfx-atlas.webp ≤ 64 KiB`
   - `npm run wiki:check` 통과
5. **범위 검증 명령**:
   ```sh
   resource-guard run --profile test --wait-seconds 900 -- npm run verify
   resource-guard run --profile build --wait-seconds 600 -- npm run build
   R6_PERF_STRICT=1 resource-guard run --profile test --wait-seconds 900 -- \
     npx playwright test tests/e2e/r6-quality-perf.spec.ts tests/e2e/r6-vfx.spec.ts tests/e2e/r6-battlefield.spec.ts --workers=1
   resource-guard run --profile test --wait-seconds 1800 -- npm run test:r6-perf
   npm run wiki:sync && npm run wiki:check
   ```

---

## §8. 최종 통합 체크리스트 (Go / No-Go 서명표)

| 검증 항목 | 목표 수치 / 기준 | 확인 단계 | 판정 |
| :--- | :--- | :---: | :---: |
| 60fps 핫 루프 GC 힙 할당 | `0 objects/frame` (O(1) 프리리스트 + `CueSlot` 재사용) | `WP-T1, T2` | ☐ |
| 선조준 복잡도 | `O(T)` 10Hz ID 위상 분산 + 60fps O(1) 각도 적분 | `WP-T1` | ☐ |
| 3트랙 Z-Band 블렌드 전환 | 프레임당 `≤ 4~6회` (유닛 대역 `ADD` 0건) | `WP-T1, T2, T6` | ☐ |
| `Graphics` 도형 & 파티클 캡 | 도형 `≤ 280/140/70` · 파티클 `≤ 160/96/48/16` | `WP-T2, T6` | ☐ |
| 통합 CPU 예산 (`1366×768 CPU 6×`) | 전체 `≤ 12.0ms` (`towerSync ≤ 1.60ms` · `vfxSync ≤ 2.60ms`) | `WP-T0, T2, T6` | ☐ |
| 스트레스 & W20 통주 (`CPU 6×`) | 스트레스 `≥ 56fps` · W20 `≥ 55fps` · 자동 정지 `0회` | `WP-T0, T2, T6` | ☐ |
| 타워 디스크 & GPU VRAM | 합계 `≤ 8.5 MB` (단일 `≤ 512 KiB`) · 활성 VRAM `≤ 36 MiB` | `WP-T3, T4, T6` | ☐ |
| VFX 아틀라스 | `512×512` POT · `≤ 64 KiB` · MipMap 활성 · 8px 셀 패딩 | `WP-T2, T6` | ☐ |
| 6종 타워 셰이더 · 명도 · IoU | Lv1~5 `Y ≥ 0.28` · 타 계열 IoU `< 0.55` · 인접 IoU `< 0.92` | `WP-T3, T4` | ☐ |
| 중간 진화 부품 유지 & 총구 발사 | Lv1~20 공격 중 부품 소실 `0건` · 16방향 `muzzles` 정합 | `WP-T3, T4, T5` | ☐ |
| 도메인 판정 · 색약 · 용어 규율 | `combat`/`run` 0변경 · 색약 팔레트 연동 · 금지어 0건 | 전 WP | ☐ |
