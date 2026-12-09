# R6 V7 전장 맵 전면 고도화 · 「세라믹 디오라마 & Zero-Bottleneck」 세부 실행 계획서 (`WP-G0` ~ `WP-G7`)

- **상위 기준서**: [PRD-r6-v7-map-craft.md](../PRD-r6-v7-map-craft.md) (`PRD-R6-V7-MAP-CRAFT`, 기준 커밋 `c8e44457`)
- **연계 문서**: [PRD-r6-v6-monster-craft.md](../PRD-r6-v6-monster-craft.md) · [PRD-r6-v3-ui-craft.md](../PRD-r6-v3-ui-craft.md) · [PRD-r6-v2.md](../PRD-r6-v2.md) · [구도·배치 로직](../v2/COMPOSITION_AND_PLACEMENT_LOGIC.md) · [초선명 렌더링 아키텍처](../v2/RENDERING_QUALITY_ARCHITECTURE.md)
- **작성일**: 2026-12-10
- **원칙**: 런타임 낭비·GPU 병목을 먼저 제거해 CPU/VRAM 여유를 확보(`WP-G0`) → 자동 기하·품질 게이트 구축(`WP-G1`) → **초원 1종 파일럿(`WP-G2` · Gate G2)** 통과 후 4바이옴 확장(`WP-G3`) → 유닛 융합(`WP-G4`) 및 동적 연출(`WP-G5`) → CPU 6× 통합 관문(`WP-G6` · Gate G6) 순으로 안전하게 완결한다.

---

## §0. 의존성 그래프 · V6 병렬 무충돌 · 자원 보호 규율

```mermaid
flowchart LR
  G0["WP-G0: 성능·수명주기 정비 (Zero-Alloc · 무피크 스왑)"] --> G1["WP-G1: validate_map_v7 & pack.py V7 규격"]
  G1 --> G2["WP-G2: scene_v7 PBR · 초원 파일럿 (Gate G2)"]
  G2 --> G3["WP-G3: 4대 바이옴 전용 지형 & V3 UI 톤 동기화"]
  G0 --> G4["WP-G4: 타워 접촉 그림자 & 100개체 대비 재측정"]
  G2 --> G4
  G0 --> G5["WP-G5: 단일 map-fx-atlas 동적 연출 & 4단계 차단기"]
  G3 --> G5
  G4 --> G6["WP-G6: CPU 6배 W1~W20 관문 & 3대 뷰포트 QA (Gate G6)"]
  G5 --> G6
  G6 -. "선택 확장 (Phase 3)" .-> G7["WP-G7: 4대 전술 레이아웃 & 특수 설치대"]
```

### 병렬 작업 · 작업 트리 보호 · V6 몬스터 트랙 무충돌 규율
1. **단일 폴더 원칙**: 별도 `git worktree`나 사본을 만들지 않고 저장소 작업 디렉터리 한 곳에서만 수정한다.
2. **V6 몬스터 트랙([v6/DETAILED_EXECUTION_PLAN.md](../v6/DETAILED_EXECUTION_PLAN.md))과의 파일 소유권 분리**:
   - **V7 전용 소유 파일**: [GroundLayer.ts](../../../../src/game/layers/GroundLayer.ts), [AmbientLayer.ts](../../../../src/game/layers/AmbientLayer.ts), [TowerPlayback.ts](../../../../src/game/r6/TowerPlayback.ts), [padOutline.ts](../../../../src/game/r6/padOutline.ts), [mapPhase.ts](../../../../src/game/r6/mapPhase.ts), `tools/r6/map/**`.
   - **공용 파일 직렬 규칙**: [BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts)와 [BattleScene.ts](../../../../src/game/BattleScene.ts)는 V6(`WP-M1`: 종족 LRU 해제)와 V7(`WP-G0`: 지형/패드 오프-스레드 디코드 및 품질 연동 스왑)이 서로 다른 메서드를 수정하므로 동일 커밋 묶음에서 충돌하지 않도록 분리 커밋한다. [EnemyLayer.ts](../../../../src/game/layers/EnemyLayer.ts)와 [enemyDisplay.ts](../../../../src/game/r6/enemyDisplay.ts) 본체는 V6 소유로 존중하고 V7에서 직접 건드리지 않는다.
   - `src/domain/**` 및 `src/ui/**`(V3/V5 진행 영역)는 `WP-G0`~`WP-G6` 동안 수정하지 않는다.
3. **고부하 명령 자원 보호**: Blender 일괄 렌더(`scene_v7.py`)와 Playwright 성능/E2E 관문은 반드시 `$HOME/.local/bin/resource-guard run --profile avatar|test --wait-seconds 900 -- <명령>`으로 직렬 실행한다.
4. **커밋·위키 동기화**: 각 WP가 완료되고 범위 검증이 통과하면 `git commit --only -- <소유 파일>`로 분리 커밋·푸시하고, 코드·에셋 변경이 포함된 마무리에 `npm run wiki:sync` 및 `npm run wiki:check`를 실행한다(다른 작업의 미커밋 파일을 덮어쓰지 않도록 주의).

---

## §1. `WP-G0` · 기반 성능 · 병목 사전 정리 & 무피크 텍스처 수명주기 (`[P0]`)

1. **선행 조건 / 범위**: 없음 (최초 착수 관문) / 시각 자산을 교체하기 전에 런타임 5대 잠복 병목(`padOutlines` O(S×P×E)+GC, `v.glow` Batch Break, `pad` 인터리빙, 스왑 2× VRAM 스파이크, 품질 하향 시 2x 미회수)을 선제 해소한다.
2. **소유 파일**:
   - 수정: [BattleScene.ts](../../../../src/game/BattleScene.ts), [BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts), [GroundLayer.ts](../../../../src/game/layers/GroundLayer.ts), [padOutline.ts](../../../../src/game/r6/padOutline.ts), [TowerPlayback.ts](../../../../src/game/r6/TowerPlayback.ts)
   - 수정 단위 시험: [r6-map-projection.test.ts](../../../../tests/unit/r6-map-projection.test.ts), [r6-grade-biome-ssot.test.ts](../../../../tests/unit/r6-grade-biome-ssot.test.ts), [r6-perf.test.ts](../../../../tests/unit/r6-perf.test.ts)
3. **세부 구현 명세**:
   - **[padOutline.ts](../../../../src/game/r6/padOutline.ts) · [GroundLayer.ts](../../../../src/game/layers/GroundLayer.ts)**:
     - 슬롯별 `PadBounds { minX, minY, maxX, maxY }`를 `build()` 시 1회 계산·보관하고 `padOcclusionRatio()` 진입 전 AABB 교차 검사로 비겹침 적을 `O(1)` 즉시 탈락시킨다.
     - `syncR6PadOutlines()`의 `occupied` Set을 매 프레임 새로 만들지 않고 `s.towers.length` 변경 시에만 재구축한다. `padCornerSegments()` 출력은 사전 할당 버퍼를 재사용해 프레임당 GC 할당 `0 B`를 달성한다.
     - `syncR6PadOutlines()` 주기를 Q0 `33ms`(30Hz), Q1 `50ms`(20Hz), Q2+ **비활성**으로 스로틀하고, 이전 활성 상태 해시와 같으면 `Graphics.clear()`+재작성을 건너뛴다.
     - `r6:pad:*` 20개 이미지의 Depth를 `r6UnitDepth(p.y, 'pad')`에서 **`DEPTH.ground + 0.30`** 고정 대역으로 이동해 유닛·타워와의 텍스처 스위치를 제거(20→1배치)한다.
   - **[TowerPlayback.ts](../../../../src/game/r6/TowerPlayback.ts)**:
     - `v.glow`의 Depth를 `(depth + 0.05)`에서 **`DEPTH.fx - 50`** (`ADD` 통합 대역)으로 분리해 타워 수만큼 발생하던 `NORMAL ↔ ADD` WebGL Batch Break를 1회로 압축한다(글로우 크기·알파는 타워 상단/몸체 시인성을 해치지 않게 `0.45칸`, `alpha 0.18~0.28` 범위로 조정).
     - `contactShadow?: Phaser.GameObjects.Image` 슬롯을 `TowerView`에 예약한다(`WP-G4`에서 아틀라스 연결).
   - **[BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts) · [BattleScene.ts](../../../../src/game/BattleScene.ts)**:
     - `BattleScene.update()`가 `this.bridge.lightTheme`뿐 아니라 `this.r6Assets.terrainDensityChanged()`(`useHighSheets()` 변화: Q0 ↔ Q1+)도 감지해 `swapMapTheme()`을 자동 트리거하도록 연결해, 화질 하향 시 2x 지형(`10.0~10.4 MiB`)을 즉시 1x(`4.9~5.3 MiB`)로 회수한다.
     - `swapMapTheme()`에 `fetch → Blob → createImageBitmap()`(폴백 `Image.decode()`) 오프-스레드 사전 디코드를 도입하고, 텍스처 교체 순간 **기존 `prevKey`를 먼저 `textures.remove()`로 내린 직후 새 비트맵을 업로드**(`nextKey`)해 스왑 피크 VRAM이 `12.00 MiB`를 절대 넘지 않게 한다(기존 로딩 경로 실패·중단 가드 `terrainSwapSeq` 유지).
4. **실패 우선 재현 테스트 & 완료 조건 (DoD)**:
   - 단위 시험으로 ① AABB Broad-Phase 적용 후 결과(`padOcclusionRatio`, `padCornerSegments`)가 기존과 100% 동일함, ② 스왑 시 `prevKey` 선해제 호출 순서, ③ `quality 0 → 1` 전환 시 `1x` 지형 키 재요청을 검증한다.
   - `GroundLayer` `syncPads` 1,000프레임 시뮬레이션에서 힙 할당 증가 0 및 CPU 단축 확인.
5. **범위 검증 명령**:
   ```sh
   npx tsc --noEmit && npx eslint src/game/BattleScene.ts src/game/r6/ src/game/layers/GroundLayer.ts
   npx vitest run tests/unit/r6-map-projection.test.ts tests/unit/r6-grade-biome-ssot.test.ts tests/unit/r6-perf.test.ts
   ```
6. **롤백/폴백 기준**: `createImageBitmap` 미지원 환경에서는 자동으로 기존 Phaser Loader 비동기 경로로 폴백하되, 여전히 `textures.remove(prevKey)` 선해제 순서를 유지한다.

---

## §2. `WP-G1` · 자동 기하·품질·성능 검증기(`validate_map_v7.py`) & `pack.py` V7 규격 확장 (`[P0]`)

1. **선행 조건 / 범위**: `WP-G0` 완료 / V7 아트 제작 전, 결함·호환성·예산 위반을 기계적으로 차단하는 패커와 자동 검증기를 먼저 완성한다.
2. **소유 파일**:
   - 수정: [pack.py](../../../../tools/r6/map/pack.py), [test_pack.py](../../../../tools/r6/map/test_pack.py)
   - 신규: `tools/r6/map/validate_map_v7.py`, `tools/r6/map/fx_atlas.py`
3. **세부 구현 명세**:
   - **[pack.py](../../../../tools/r6/map/pack.py) V7 확장**:
     - `HIGH_SIZE = (2048, 1280)` (10.000 MiB, `MAX_TEXTURE_SIZE ≤ 2048` 보장), `NORM_SIZE = (1440, 900)` (4.944 MiB).
     - **자연 지형 vs 고주파 분리 인코딩**: 지형 WebP는 `-q 90 -sharp_yuv -m 6`(예산 `420 KiB` 초과 시 `q 86`), 성문(`gate-back`/`gate-front`)·바이옴별 설치대(`pads-<biome>-<theme>{,-2x}.webp`, 2프레임 POT `256×128`/`128×64`)·고주파 도로/프롭 시트(`map-props-road.webp`, `512×256` POT)는 `-lossless -z 9` 적용.
     - **`fx_atlas.py` -> `map-fx-atlas.webp` (`256×256` POT)**: Blender/절차적 생성 하이브리드로 10종 스프라이트(`contact_shadow`, `cloud_soft`, `lantern_glow`, `water_shimmer`, `splash_puff`, `portal_veil`, `seed_mote`, `firefly_mist`, `dust_wisp`, `snow_flake`)를 `2px` 거터 + `1px` 엣지 패딩 포함 패킹하고 프레임 좌표 메타(`fxAtlas`)를 `map-v7-meta.json`에 기록한다.
     - **홈 프리뷰 계약 유지**: [meadow-plateau.webp](../../../../public/assets/r6/map/meadow-plateau.webp)(`960×576`, `≤ 150,000 B`)를 `meadow-day` 마스터에서 결정적으로 생성해 [test_pack.py](../../../../tools/r6/map/test_pack.py) 기존 호환성을 유지한다.
     - **V6 연계 메타 내보내기**: `map-v7-meta.json`에 4바이옴×주/야간 대표 도로/지형 sRGB 샘플(V6 `contrast.py`용), `lanternSpots`, `waterSpots`, `foregroundTrees`, `portalInteriorCells`, `highVramMiB`를 기록한다.
   - **`tools/r6/map/validate_map_v7.py`**:
     - ① **Smear 검출**: 상하좌우 외곽 48px 영역에서 연속 8행(또는 8열) 이상 인접 픽셀 절대 차 합이 임계치 미만인 수직/수평 복제 smear `0건` 강제.
     - ② **겹침/클리핑 검출**: `mask-road` ∩ `mask-slots` = `0px`, `mask-road` ∩ `lanternSpots` = `0px`, `gateBack/Front` 알파 bbox의 `overview` 비잘림 `0px`.
     - ③ **크기/VRAM/SW 하드 캡**: 모든 WebP `max(W, H) ≤ 2048px`, 단일 파일 `< 1,048,576 B` (`2x` 지형 `≤ 420 KiB`, `1x` 지형 `≤ 220 KiB`), 고밀도 활성 VRAM `≤ 11.67 MiB` (`≤ 12.00 MiB`).
     - ④ **4바이옴 공간 차별화 게이트**: 4대 바이옴(`meadow`, `river`, `ochre`, `snow`)의 비경로 지형 고도·프롭 마스크 쌍별 `IoU ≤ 0.65` 검증(색조 복붙 차단).
4. **실패 우선 재현 테스트 & DoD**:
   - 현행 V3 `meadow-day-2x.webp`를 `validate_map_v7.py`에 통과시켰을 때 **의도적으로 실패**(하단 smear 검출 + `2090 > 2048px` 초과 검출)함을 확인한다.
   - 합성 정상 픽스처에서 `validate_map_v7.py` 및 `test_pack.py`가 녹색 통과한다.
5. **범위 검증 명령**:
   ```sh
   python3 -B -m unittest tools/r6/map/test_pack.py
   python3 -B -m unittest tools/r6/map/validate_map_v7.py
   ```
6. **롤백/폴백 기준**: 기존 `map-v2-meta.json` 소비 코드가 완전히 `map-v7-meta.json`으로 이관될 때까지 [pack.py](../../../../tools/r6/map/pack.py)는 `--v7` 플래그 또는 호환 필드를 유지한다.

---

## §3. `WP-G2` · Blender 5.2.3 LTS 스타일라이즈드 PBR 엔진(`scene_v7.py`) & 3학년 초원 파일럿 (`Gate G2`)

1. **선행 조건 / 범위**: `WP-G1` 완료 / AI Img2Img 없이 순수 Blender 5.2.3 LTS로 **「세라믹 미니어처 디오라마」** 첫 세트(3학년 초원 주/야간 + 새 석조 성문 + 입구 터널 + 매립 설치대)를 제작해 실화면 전/후 비교 승인을 받는다.
2. **소유 파일**:
   - 신규: `tools/r6/map/scene_v7.py`, `tools/r6/map/biomes_v7.py` (공통 셰이더/SDF + 초원 빌더), `asset-source/r6/map-v7/` (시드·렌더 캐시 `cache.json` 포함, 기존 `map-v3/` 보존)
3. **세부 구현 명세**:
   - **카메라 & 광원 0° 잠금**: `CAMERA_RAY = Vector((6.1, -8.2, 6.05)).normalized()`, `LIGHT_DIR`([mortar_render.py](../../../../tools/r6/blender/mortar_render.py#L37) 동일) 고정, 논리 해상도와 출력 픽셀 분리(`2048×1280` 정확 렌더).
   - **스타일라이즈드 PBR + 실제 투사 그림자**:
     - Cycles(OpenImageDenoise 활성, 결정적 시드 고정) 또는 EEVEE Raytracing으로 **Sun Light(`angle = 7.5°`) 소프트 그림자** + Sky/Ground Bounce 굽기.
     - 야간 테마는 `LANTERN_SPOTS` 호박색 `Point Light` + 성문 청록 `Area Light`를 실제로 켜 지형·연석에 따뜻한 빛 풀을 베이크한다.
     - 재질 노드: `Normal.Z` 경사면 블렌딩(윗면 잔디↔측면 절벽) + `AmbientOcclusion(0.48)` + `Bevel(radius 0.04)` + 다중 스케일 `Noise/Voronoi`(±4% 결) + 랜드마크 선별 `Crease` 윤곽선.
   - **SDF 평탄화 '조각된 고원' + 매립 도로/소켓**:
     - PRD §3.3 수식 $f_{\text{sculpt}}(x,y) = \text{smoothstep}(0.52, 1.38, \min(d_{\text{road}}, d_{\text{slot}} - 0.12))$를 적용해 도로와 20개 설치대 아래를 `z = 0`에 100% 평탄 고정하고, 외곽은 계단식 절벽·폭포 낙차·안쪽 완만 언덕(단차 ≤ 0.35칸)으로 조각한다.
     - 배경 지형에서 기존 **이중 돌기둥을 완전 제거**하고 얕은 매립 소켓 오목 자리만 남긴다.
     - `meadow-pads-{day,dark}{,-2x}.webp`를 배경과 동일 세라믹/석재 셰이더로 렌더한다(선명한 2프레임 idle/selected).
   - **성문 · 입구 · 폭포 · `'가'` 석비 리모델링**:
     - `gate-back` / `gate-front`를 석조 아치 쌍기둥·조각 룬·반투명 장막으로 재모델링, 입구 `(0.04, 1.50)`은 절벽 동굴 관문으로 제작, 좌하단 `'가'` 비석은 Blender 3D 볼륨 글자(`Text`/메시)로 선명하게 새긴다.
     - 좌상단/우상단/좌하단/우하단 4모서리 절벽·수목·암반 실루엣을 프레임 안에 완결시켜 하단 smear 0px 보장.
4. **실패 우선 재현 & Gate G2 (시각 승인 관문)**:
   - `$HOME/.local/bin/resource-guard run --profile avatar --wait-seconds 900 -- /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/r6/map/scene_v7.py -- --biome meadow` 실행.
   - `validate_map_v7.py` 전 항목 통과 확인 후, 실제 Playwright로 타워 6종 + Spine 몬스터가 올라간 초원 주/야간 스크린샷을 촬영해 기존 V3 초원과 전/후 비교 검수한다(**Gate G2 합격 전 `WP-G3` 진입 금지**).
5. **범위 검증 명령**:
   ```sh
   "$HOME/.local/bin/resource-guard" run --profile avatar --wait-seconds 900 -- \
     /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/r6/map/scene_v7.py -- --biome meadow --out asset-source/r6/map-v7
   python3 -B tools/r6/map/pack.py asset-source/r6/map-v7 --pilot meadow
   python3 -B -m unittest tools/r6/map/validate_map_v7.py
   ```
6. **롤백/폴백 기준**: 파일럿 결과가 기준에 못 미칠 경우 `asset-source/r6/map-v3/`에서 즉시 재생성 가능.

---

## §4. `WP-G3` · 4대 학년 바이옴(수로·황토·설원) 전용 지오메트리 & V3 UI 톤 동기화 (`[P1]`)

1. **선행 조건 / 범위**: `Gate G2` 통과 / 초원에서 검증된 화풍·셰이더를 바탕으로 나머지 3개 학년 바이옴(`river`, `ochre`, `snow`)의 **실질적 공간 차별화**와 V3 UI 색온도 동기화를 완결한다.
2. **소유 파일**:
   - 수정: `tools/r6/map/biomes_v7.py`, `tools/r6/map/scene_v7.py`, `tools/r6/map/pack.py`, [GroundLayer.ts](../../../../src/game/layers/GroundLayer.ts)(`BIOME_BACKDROP`·바이옴별 패드 키 선택), [BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts)(`padFile(biome, lightTheme, high)` 지원)
3. **세부 구현 명세**:
   - **전용 바이옴 지오메트리 (`biomes_v7.py`)**:
     - `river` (4학년 청류 수로): 외곽·내부를 흐르는 깊은 에메랄드 운하 + 계단 수로, 경로가 물 위를 건너는 **석조 아치 교량(Bridge Overpass)**, 회전 물레방아, 버드나무/연잎/수생 바위.
     - `ochre` (5학년 황토 분지): 각진 **붉은 사암 단층 절벽(Mesa)**, 협곡 위 목석교, 풍화 사암 아치·선돌, 건조 아카시아 관목, 따뜻한 석양 긴 그림자(`4800K`).
     - `snow` (6학년 설원 성채): 눈 덮인 화강암 성채 축대, 반투명 **빙청 수정 첨탑(Crystal Spire)** 5곳, 얼어붙은 폭포와 빙판 다리, 설송 군락.
   - **바이옴별 전용 매립 설치대**: `pads-<biome>-<theme>{,-2x}.webp`를 각 바이옴 석재/림 색으로 패킹하고 `BattleAssets.padFile(biome, lightTheme, high)`로 활성 1종만 적재(VRAM 증가 0).
   - **V3 웜 세라믹 UI 동기화 (`GroundLayer.ts`)**: `BIOME_BACKDROP` 주간/야간 값을 V3 [tokens.css](../../../../src/ui/styles/tokens.css#L271-L366)와 맞춘다(야간 `meadow: 0x1A2322`, `river: 0x152228`, `ochre: 0x241D18`, `snow: 0x18202E`).
   - **증분 해시 캐시**: `cache.json`을 통해 수정된 바이옴만 재렌더한다.
4. **완료 조건 (DoD)**:
   - 4개 바이옴 × 주/야간 총 8벌 + 패드 8벌 패킹 완료, `validate_map_v7.py` 전수 통과(특히 4바이옴 쌍별 비경로 마스크 `IoU ≤ 0.65` 통과).
   - 3~6학년 각각으로 진입해 `setGroundTexture`·`BIOME_BACKDROP`·바이옴 패드 스왑이 0ms 지연·0오류로 작동함을 확인.
5. **범위 검증 명령**:
   ```sh
   "$HOME/.local/bin/resource-guard" run --profile avatar --wait-seconds 900 -- \
     /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/r6/map/scene_v7.py -- --all --out asset-source/r6/map-v7
   python3 -B tools/r6/map/pack.py asset-source/r6/map-v7
   python3 -B -m unittest tools/r6/map/validate_map_v7.py tools/r6/map/test_pack.py
   ```
6. **롤백/폴백 기준**: 특정 바이옴 패드가 누락되면 `meadow-pads`로 안전 폴백하는 가드를 `BattleAssets`에 둔다.

---

## §5. `WP-G4` · 타워 방향성 접촉 그림자 & 밝은 도로 100개체 대비 재측정 (`[P1]`)

1. **선행 조건 / 범위**: `WP-G0` + `WP-G2` 완료 / 타워가 지면 위에 "떠 보이지 않도록" 발밑 방향성 접촉 그림자를 추가하고, V6 몬스터 대비 기준(`≥ 2.056`)과 정합시킨다.
2. **소유 파일**:
   - 수정: [TowerPlayback.ts](../../../../src/game/r6/TowerPlayback.ts), [BattleAssets.ts](../../../../src/game/r6/BattleAssets.ts)(`map-fx-atlas` 프레임 로드)
   - 검증 연계(읽기/측정): V6 `contrast.py` + `map-v7-meta.json` 대표 석판 픽셀
3. **세부 구현 명세**:
   - **[TowerPlayback.ts](../../../../src/game/r6/TowerPlayback.ts)**:
     - `map-fx-atlas`의 `contact_shadow` 프레임을 `DEPTH.ground + 0.45`(1배치 통합)에 배치한다.
     - V6 `r6.shadow.soft`와 동일한 주광 반대 방향(`dx = +4px`, `dy = +2.2px`, 타워 진화 단계 `stage` 비례 크기 `1.0 ~ 1.24×`)으로 위치·크기를 동기화하고, 설치 직후 `attach` 착지 애니메이션 중에는 그림자 알파/크기가 `0.45 → 1.0`으로 서서히 안착하게 한다.
     - 품질 `3` 또는 `reducedMotion` 정책(정적 유지 / Q3 생략)을 PRD §2 원칙 7 매트릭스대로 적용한다.
   - **V6 대비 재측정 연계**: `map-v7-meta.json`의 4바이옴×주/야간 대표 도로 석판·지형 픽셀표를 기준으로 5종족 100개체의 최저 휘도 대비가 `≥ 2.056`임을 확인한다(미달 개체가 나오면 V6 `silhouettes-v3.json` 또는 V7 도로 명도/미세 톤 보정).
4. **완료 조건 (DoD)**:
   - 타워 6종 × 3진화(Lv1/Lv10/Lv20) 실화면에서 발밑 그림자 정렬·방향 일치, `Q3` 토글 시 그림자 즉시 해제·파괴 0누수 확인.
5. **범위 검증 명령**:
   ```sh
   npx tsc --noEmit && npx eslint src/game/r6/TowerPlayback.ts src/game/r6/BattleAssets.ts
   npx vitest run tests/unit/r6-towers.test.ts tests/unit/r6-tower-playback.test.ts
   ```
6. **롤백/폴백 기준**: `map-fx-atlas` 미로드 시(단위/목업 씬) 접촉 그림자 생성을 안전하게 건너뛴다.

---

## §6. `WP-G5` · 살아 숨 쉬는 전장 연출 (단일 `map-fx-atlas` & 4단계 회로 차단기) (`[P1]`)

1. **선행 조건 / 범위**: `WP-G0` + `WP-G3` + `WP-G4` 완료 / 블러 도형 `wave-aura.webp`를 폐기하고, 단일 POT 아틀라스(`map-fx-atlas.webp`)와 사전 풀링으로 고체감·저비용 동적 생동감을 구현한다.
2. **소유 파일**:
   - 수정: [GroundLayer.ts](../../../../src/game/layers/GroundLayer.ts), [AmbientLayer.ts](../../../../src/game/layers/AmbientLayer.ts), [BattleScene.ts](../../../../src/game/BattleScene.ts)(`onLeak` 파문 전달 최소 연결), [mapPhase.ts](../../../../src/game/r6/mapPhase.ts)
   - 삭제 대상: `public/assets/r6/map/wave-aura.webp` (대체: `map-fx-atlas.webp` + `map-props-road.webp`)
3. **세부 구현 명세**:
   - **등불 빛무리 (`GroundLayer.ts`)**: `map-v7-meta.json`의 `lanternSpots` 좌표에 `lantern_glow`(`ADD` 대역 `DEPTH.fx - 50`)를 배치하고 ID 기반 사인파 위상으로 1.4~1.9초 호흡(야간 `0.36~0.54`, 주간 `0.12~0.20`, Q2+ 정적/OFF).
   - **물 쉬머 · 폭포 물보라**: `waterSpots`에 `water_shimmer`(2~4개)와 `splash_puff`(3~4개)를 `DEPTH.ground + 0.45`에 풀링(Q0~Q1 ON, Q2+ OFF).
   - **성문 포털 에너지 & 누수/보스 반응**: `gateBack` 앞(`gatePlaneY`)에 `portal_veil` 2겹을 `DEPTH.units + gatePlaneY + 1`에 배치해 부드럽게 순환시키고, 5웨이브 보스 준비 단계 `1.2Hz` 호흡 및 `onLeak()` 시 `240ms` 파문 펄스를 재생한다(기존 성문 돌 전체 틴트 제거).
   - **주간 구름 그림자 & 바이옴 자연 입자 (`AmbientLayer.ts`)**:
     - 기존 8개 점 `R6_MOTE_KEY` + `wave-aura.webp` 폐기.
     - R6 주간(`lightTheme`)에 `cloud_soft` 2~3개 복원(`alpha 0.05~0.08`, Q0 전용).
     - `meadow`(민들레 홀씨 + 외곽 나비 2), `river`(물안개 + 야간 반딧불), `ochre`(모래·햇살 티끌), `snow`(눈송이) 입자 최대 `16개` 풀링(Q1 `8개`, Q2+/reducedMotion OFF).
   - **전경 수목 미세 바람 흔들림**: 외곽 대표 나무 ≤ 6그루(`map-props-road.webp`)에 `±0.018 rad` 저주파 회전(`Q0` 전용, `Q1+` 정지).
   - **50웨이브 10구간 무드 ([mapPhase.ts](../../../../src/game/r6/mapPhase.ts))**: $Y_{\text{after}}/Y_{\text{before}} \ge 0.84$ 유지 틴트와 등불·입자 밀도(4→16)를 연동한다.
4. **완료 조건 (DoD)**:
   - 모든 동적 스프라이트가 `create()` 시 사전 풀링되어 10웨이브 동안 `scene.add`·`destroy` 호출 및 프레임당 GC 할당 `0건`.
   - `QualityLevel 0 → 1 → 2 → 3` 및 `reducedMotion = true` 전환 시 PRD §2 원칙 7 표대로 각 연출 요소가 즉시 on/off 됨을 단위/E2E로 검증한다.
5. **범위 검증 명령**:
   ```sh
   npx tsc --noEmit && npx eslint src/game/layers/GroundLayer.ts src/game/layers/AmbientLayer.ts src/game/r6/mapPhase.ts src/game/BattleScene.ts
   npx vitest run tests/unit/mapPhase.test.ts tests/unit/r6-grade-biome-ssot.test.ts tests/unit/r6-perf.test.ts
   ```
6. **롤백/폴백 기준**: `map-v7-meta.json`에 `lanternSpots`/`waterSpots`가 없으면 해당 풀 활성화를 0개로 건너뛴다.

---

## §7. `WP-G6` · 통합 성능 · 병목 프로파일링 & 실화면 QA 봉인 (`Gate G6`)

1. **선행 조건 / 범위**: `WP-G3` + `WP-G4` + `WP-G5` 완료 / V6 몬스터 트랙과 합쳐졌을 때도 전체 프레임/VRAM/성능 관문을 여유 있게 통과하는지 실측 봉인한다.
2. **소유 파일**:
   - 수정: [r6-perf.spec.ts](../../../../tests/e2e/r6-perf.spec.ts) (또는 `tests/e2e/r6-quality-perf.spec.ts`에 맵 전용 계측 필드 `groundSyncMsP95`, `mapDrawCalls`, `mapVramMiB` 추가), [manifest.ts](../../../../src/game/r6/manifest.ts)
   - 검증 문서화: 위키 동기화 (`npm run wiki:sync && npm run wiki:check`)
3. **세부 구현 명세**:
   - **CPU 6배 감속 W1~W20 통주**: 평균 **`≥ 55.0 fps`** (기준선 `59.35fps` 대비 회귀 ≤ 3%), 1초 창 최저 `≥ 48 fps`, 자동 정지 `0회`, `> 100ms` 프레임 `0회`.
   - **최악 부하 마이크로 프로파일링 (적 40 · 보스 2 · Lv18 타워 20)**:
     - 맵 레이어(`GroundLayer + AmbientLayer`) CPU 합계 `p95 ≤ 0.60 ms` (Q0) / `≤ 0.15 ms` (Q2+).
     - 맵 추가 Draw Call `≤ 8`, 맵 루프 GC `0 B`.
     - 테마·품질(Q0 ↔ Q1+) 연속 전환 10회 시 VRAM 스왑 피크 `≤ 12.00 MiB`.
   - **3대 뷰포트 실화면 시각 검수**: `1366×768 DPR1`, `1440×900 DPR2`, `390×844` × 4바이옴 × 주/야간 및 색약 모드 캡처 확인.
4. **완료 조건 (DoD)**:
   - `npm run verify` + `npm run test:r6-perf` + `npm run test:e2e -- tests/e2e/r6-battlefield.spec.ts tests/e2e/r6-vfx.spec.ts` + `python3 -B -m unittest tools/r6/map/validate_map_v7.py tools/r6/map/test_pack.py` 전량 통과.
5. **범위 검증 명령**:
   ```sh
   "$HOME/.local/bin/resource-guard" run --profile test --wait-seconds 900 -- \
     npm run test:r6-perf -- --grep 'CPU 6배 · W1~W20' --output="test-results/r6-v7-map-perf"
   npm run verify
   npm run wiki:sync && npm run wiki:check
   ```
6. **롤백/폴백 기준**: `groundSyncMsP95 > 0.60 ms` 또는 `CPU 6× 평균 < 55fps` 감지 시 Q0에서도 전경 수목 흔들림·구름 그림자·물 쉬머 순으로 기본 상한을 축소 조정한다.

---

## §8. `WP-G7` · (선택 확장 · Phase 3) 4대 전술 레이아웃 & 특수 설치대 도입 (`[P2]`)

1. **선행 조건 / 범위**: `Gate G6` 통과 및 사용자 승인 후 착수 / `garden_u` 3줄 S자 단일 트랙에서 벗어나 [구도·배치 로직](../v2/COMPOSITION_AND_PLACEMENT_LOGIC.md#L112-L131)의 4대 전술 레이아웃(`easy`·`normal`·`hard`·`crazy`)과 특수 설치대(`high` 언덕 +15% 사거리, `bright` 빛 +10% 공격)를 실전에 도입한다.
2. **소유 파일**:
   - 수정: [maps.candidate.v0.4.json](../../../../docs/contracts/maps.candidate.v0.4.json) (또는 R6 맵 계약), [combat.ts](../../../../src/domain/combat.ts) / [run.ts](../../../../src/domain/run.ts)(특수 패드 보너스 및 `portalInterior` 동기화), `tools/r6/map/scene_v7.py`, [GroundLayer.ts](../../../../src/game/layers/GroundLayer.ts)
3. **세부 구현 명세**:
   - `Wide V2 Overview (848×530)` 좌표 계약(`dockHits = 0`, `(1,1)` 스택 `0건`, `minScreenDist ≥ 61.8px`, 베지어 코너 반경 `r = 0.38`)을 `scene_v7.py` + `validate_map_v7.py`에 투입해 4종 전장 × 주/야간 지형을 생성한다.
   - `combat.ts`의 0.43칸 조기 `leak` 보정 및 성문 개구 클리핑을 적용한다.
4. **완료 조건 (DoD) · 밸런스 재검증**:
   - 모든 레이아웃이 `validate_map_v7.py` 8항목 기하 불변식을 통과하고, 경로/슬롯/특수 패드 변경에 따른 밸런스 편차를 `npm run simulate:towers` 및 `npm run simulate:gate`로 재통과한다(개별 타워 선택률 ≤ 60% 상한 유지).
5. **범위 검증 명령**:
   ```sh
   npm run simulate:towers && npm run simulate:gate
   npm run verify
   ```
6. **롤백/폴백 기준**: 밸런스 관문 미달 시 특수 패드 보너스 수치를 0%로 내리거나 Phase 1~2의 `garden_u` 기반 4바이옴 세트로 즉시 복귀한다.
