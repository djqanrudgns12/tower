# R6 V7 전장 맵 전면 고도화 · 「세라믹 디오라마 & Zero-Bottleneck」 PRD (`PRD-r6-v7-map-craft`)

- **문서 ID**: `PRD-R6-V7-MAP-CRAFT`
- **작성일**: 2026-12-10
- **기준 커밋**: `c8e44457` (`main`)
- **계보**: [PRD-r6.md](PRD-r6.md) · [PRD-r6-v2.md](PRD-r6-v2.md) · [구도·배치 로직](v2/COMPOSITION_AND_PLACEMENT_LOGIC.md) · [초선명 렌더링 아키텍처](v2/RENDERING_QUALITY_ARCHITECTURE.md) · [PRD-r6-v2-grade-biome-ssot.md](PRD-r6-v2-grade-biome-ssot.md) · [PRD-r6-v3-ui-craft.md](PRD-r6-v3-ui-craft.md) · [PRD-r6-v5-beta-ux-readability.md](PRD-r6-v5-beta-ux-readability.md) · [PRD-r6-v6-monster-craft.md](PRD-r6-v6-monster-craft.md)를 계승·연계해 전장 맵 아트·셰이더·연출·렌더링 최적화 규격을 통합한 **단일 기준서(SSOT)**
- **세부 실행 계획**: [세부 실행 계획서 (`WP-G0` ~ `WP-G7`)](v7/DETAILED_EXECUTION_PLAN.md)

---

## §0. 현행 맵 정밀 진단 (실측 7대 결함 & 잠복 성능 병목)

현재 배포·동작 중인 R6 전장 맵([meadow-day-2x.webp](../../../public/assets/r6/map/meadow-day-2x.webp), [river-day-2x.webp](../../../public/assets/r6/map/river-day-2x.webp), [ochre-day-2x.webp](../../../public/assets/r6/map/ochre-day-2x.webp), [snow-day-2x.webp](../../../public/assets/r6/map/snow-day-2x.webp), [gate-back.webp](../../../public/assets/r6/map/gate-back.webp), [gate-front.webp](../../../public/assets/r6/map/gate-front.webp), [meadow-pads-2x.webp](../../../public/assets/r6/map/meadow-pads-2x.webp), [wave-aura.webp](../../../public/assets/r6/map/wave-aura.webp)), 제작 스크립트([scene.py](../../../tools/r6/map/scene.py), [pack.py](../../../tools/r6/map/pack.py)), 런타임 렌더러([BattleScene.ts](../../../src/game/BattleScene.ts), [BattleAssets.ts](../../../src/game/r6/BattleAssets.ts), [GroundLayer.ts](../../../src/game/layers/GroundLayer.ts), [AmbientLayer.ts](../../../src/game/layers/AmbientLayer.ts), [TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts))를 전수 점검한 결과, 시각 품질 저하와 성능 병목의 원인은 아래 **7대 결함**으로 압축된다.

| # | 현행 증상 / 결함 | 코드 · 에셋 실측 근거 |
| :---: | :--- | :--- |
| **1** | **[P0 · 치명] 3중 화풍 충돌(Style Mismatch) & 설치대 이중 겹침** | 지면 배경은 Blender 3D 가이드 위에 AI Img2Img를 통째로 덮은 흐릿한 회화풍인 반면, 성문(`gate-back`/`gate-front`)과 설치대(`meadow-pads-2x`)는 각진 로우폴리 SF 회색 블록·플랫 벡터 육각형(`+`)이고, 타워 66형태·몬스터 100개체는 선명한 카본 선화 툰 스타일이다. 더욱이 배경 원화 자체에 이끼 낀 돌기둥이 이미 그려져 있는데 [GroundLayer.ts](../../../src/game/layers/GroundLayer.ts#L139-L145)가 그 위에 플랫 SF 육각 패드를 **이중으로 덮어씌워** 극심한 이질감이 발생한다. |
| **2** | **[P0 · 제작 결함] 하단 40px 픽셀 늘어짐(Smear), 공중 고가도로 & 기물 클리핑** | [meadow-day-2x.webp](../../../public/assets/r6/map/meadow-day-2x.webp) 하단 가장자리 약 40px 구간에 풀·나무 밑둥이 수직으로 찢어져 내려간 smear 결함이 남아 있다. [scene.py](../../../tools/r6/map/scene.py#L30-L66)가 임의 가우시안 언덕(`RIDGES`, `TREADS = -1.52 ~ -0.09`) 위에 도로를 `z = 0` 평면으로 얹어 골짜기마다 도로가 공중에 붕 뜬 콘크리트 고가 트랙처럼 보이며, 그 아래 육각 기둥들이 도로 밑에 반쯤 파묻히고 우하단 꺾이는 곳의 등불(`LANTERN_SPOTS (12.55, 6.32)`)이 도로 모서리에 먹혀 머리만 삐죽 나와 있다. |
| **3** | **[P1 · 저선명도] AI Img2Img 뭉개짐 & 고주파 경계 상실** | 전체 이미지 Img2Img 통과로 석판 줄눈이 구불구불 녹고 좌하단 `'가'` 비석 글자도 뭉개졌다. [pack.py](../../../tools/r6/map/pack.py#L152)가 Blender `road-clean-2x.png`를 `lock_strength = 0.14~0.16`만 얇게 섞어 도로·연석·모서리의 고주파 선명도가 죽고 통짜 손실 WebP 1장으로 압축된다. |
| **4** | **[P1 · 입체감 결여] 실제 투사 그림자(Cast Shadow) & 타워 접지 그림자 부재** | [scene.py](../../../tools/r6/map/scene.py#L244-L302) 셰이더가 `ShaderNodeEmission` + `DOT_PRODUCT` + `AO`만 사용해 나무·절벽·성문·석비가 지면에 드리우는 방향성 태양 그림자·바운스 라이트가 0건이다([hero-meadow-daylight.webp](../../../public/assets/r6/home/hero-meadow-daylight.webp)와 [v2-01-cohesive-master.webp](v2/mockups/v2-01-cohesive-master.webp) 대비 평면적). 런타임에서도 [TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts#L242-L254)가 발광 글로우(`v.glow`)만 띄우고 발밑 접촉 그림자가 없어 타워가 패드 위에 붕 떠 보인다. |
| **5** | **[P1 · 공간 반복] 4대 학년 바이옴의 '색조 복붙' 한계** | `meadow`(3학년)·`river`(4학년)·`ochre`(5학년)·`snow`(6학년) 4종이 나무·바위·꽃·개울·다리·비석·등불 좌표까지 100% 동일한 지오메트리 위에 `BIOME_SPECS` 색감만 바꾼 수준이다. [v2-03-difficulty-biomes.webp](v2/mockups/v2-03-difficulty-biomes.webp)가 지향한 수로·사암 메사·수정 성채의 공간 차별화가 실구현되지 않았다. |
| **6** | **[P1 · 정적/톤 불일치] 정적 배경, 저품질 아우라 & V3 야간 UI 괴리** | 물흐름·등불 호흡·구름 그림자·포털 흐름이 전무하며 [AmbientLayer.ts](../../../src/game/layers/AmbientLayer.ts#L77-L84)는 R6에서 구름·나비·물결을 끄고 외곽 점 8개(`R6_MOTE_KEY`)만 띄운다. [wave-aura.webp](../../../public/assets/r6/map/wave-aura.webp)도 블러 도형 4개(원·사각·별·고리)라 화면 격을 떨어뜨린다. 야간 바탕 `BIOME_BACKDROP`([GroundLayer.ts](../../../src/game/layers/GroundLayer.ts#L39-L44), 예: `0x162230`)은 차가운 시안-네이비인 반면, V3 UI([tokens.css](../../../src/ui/styles/tokens.css#L271-L275))는 따뜻한 에스프레소 코코아(`#191D17`, `#1E1914`)라 톤이 어긋난다. |
| **7** | **[P0 · 잠복 병목 5건] GPU 2048 초과 · 품질 강등 VRAM 미회수 · 스왑 2× 스파이크 · Batch Break · O(S×P×E) GC** | ① `HIGH_SIZE = (2090, 1308)`가 `MAX_TEXTURE_SIZE = 2048` 구형 크롬북/모바일 WebGL 한계를 42px 초과한다. ② [BattleScene.ts](../../../src/game/BattleScene.ts#L224-L229)가 `lightTheme` 전환만 감시하고 `renderQuality` `0 → 1+` 하향 시 2x 지형(`10.43 MiB`)을 1x로 회수하지 않는다. ③ [BattleAssets.ts](../../../src/game/r6/BattleAssets.ts#L199-L201) `swapMapTheme()`가 새 텍스처를 먼저 업로드한 뒤 이전 텍스처를 내려 순간 **`~21 MiB` VRAM 스파이크**가 난다. ④ [TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts#L87)의 `v.glow`(`BLEND_ADD`, 유닛 깊이 `+0.05`)와 `pad`(`r6UnitDepth(y, 'pad')`)가 유닛/타워 사이에 끼어들어 **프레임당 수십 회 WebGL Batch Break(블렌드/텍스처 전환)**를 일으킨다. ⑤ `GroundLayer.syncR6PadOutlines()`([GroundLayer.ts](../../../src/game/layers/GroundLayer.ts#L288-L311))가 매 프레임 `new Set`, `segments` 배열을 할당하며 최대 `20×19×40 = 15,200`회 타원 판정을 돌린다. |

---

## §1. 제품 비전 · 7대 불변 원칙 · V6 몬스터 PRD 정합 계약

- **비전**: **「세라믹 디오라마 & Zero-Bottleneck (Ceramic Diorama & Zero-Bottleneck)」** — AI 오버페인트 의존을 완전히 끊고 Blender 5.2.3 LTS 기반 스타일라이즈드 PBR + 실제 투사 그림자 + SDF 매립 도로/소켓 + 석조 성문 + 4바이옴 고유 지오메트리 + 경량 동적 생동감을 통합해, 기존 타워 66형태·Spine 몬스터 100개체·V3 「웜 세라믹」 UI와 한 몸처럼 어우러지면서도 저사양 교실 크롬북부터 Retina/4K 화면까지 **병목 없이 60fps**로 동작하는 R6 전장 맵을 완성한다.

### §1.1 7대 불변 원칙 (`Non-Negotiables`)
1. **기존 타워·몬스터 100% 무재렌더 정합**: [mapProjection.json](../../../src/game/r6/mapProjection.json)의 `cameraRay = [6.1, -8.2, 6.05]`, `pixelsPerCell = 52` 및 [mortar_render.py](../../../tools/r6/blender/mortar_render.py#L37)의 주광 벡터 $\vec{L} = \text{normalize}(0.27\,\text{CAMERA\_RAY} - 0.74\,\text{RIGHT} + 0.72\,\vec{Z})$를 절대 불변으로 잠궈 기존 타워 6종 66형태·Spine 몬스터 5종족 100개체를 재렌더 없이 100% 정합 사용한다.
2. **전투 밸런스 · 도메인 엔진 불변 (Phase 1~2)**: Phase 1~2(`WP-G0`~`WP-G6`) 동안 [maps.candidate.v0.4.json](../../../docs/contracts/maps.candidate.v0.4.json)의 `garden_u` 경로 좌표·슬롯 20칸, [balance.v2.json](../../../docs/contracts/balance.v2.json), 30Hz 고정 틱, 공개 랭킹 계약을 1비트도 바꾸지 않는다. (4대 전술 레이아웃 확장은 Phase 3 선택 트랙 `WP-G7`로 분리)
3. **V3 「웜 세라믹」 UI · V5 가독성 · 색약 호환**: [PRD-r6-v3-ui-craft.md](PRD-r6-v3-ui-craft.md)의 주간 웜 크림·야간 에스프레소 코코아 팔레트와 [PRD-r6-v5-beta-ux-readability.md](PRD-r6-v5-beta-ux-readability.md)의 색약 팔레트(`isColorblind`) 및 전장 대비 규율을 준수한다.
4. **금지어 · 정서 · 접근성 규율**: [terms.test.ts](../../../tests/unit/terms.test.ts) 금지어 및 학생 노출 UI 느낌표 `0건`, `reducedMotion` 및 `lightGraphics`(가벼운 화면) 완벽 지원.
5. **홈 랜딩 보호(`L-TD-101`) & 기존 테스트 계약 유지**: [meadow-plateau.webp](../../../public/assets/r6/map/meadow-plateau.webp)(`960×576`, `≤ 150,000 B`, [test_pack.py](../../../tools/r6/map/test_pack.py)) 계약을 유지하고, 사용자 확인 없이 홈 UI 구조를 변경하지 않는다.
6. **SW 캐시 상한 (`public/sw.js`) 엄수**: [sw.js](../../../public/sw.js#L60)의 `isSafeStaticResponse()` 1MiB(`1,048,576 B`) 상한을 넘지 않도록 모든 맵 WebP 단일 파일 하드 상한을 **`≤ 512 KiB`**(2x 지형 목표 **`≤ 420 KiB`**)로 제한한다.
7. **계층 경계 · 결정론**: `src/game/**`는 도메인 상태 읽기 전용([eslint.config.js](../../../eslint.config.js) 위반 0건), `Math.random()` 사용 전면 금지(결정적 해시/위상 연산만 허용), AI Img2Img 비결정적 전체 통과 폐기.

### §1.2 V6 몬스터 PRD(`PRD-r6-v6-monster-craft.md`)와의 5대 무충돌 · 정합 계약
본 V7 맵 고도화는 동반 진행되는 [PRD-r6-v6-monster-craft.md](PRD-r6-v6-monster-craft.md)(`WP-M0`~`WP-M8`)와 동일 런타임·프레임 예산을 공유하므로, 아래 5대 계약을 엄격히 상호 준수한다.

| 정합 축 | V6 몬스터 계약 ([PRD-r6-v6-monster-craft.md](PRD-r6-v6-monster-craft.md)) | V7 맵 무충돌 계약 (본 PRD) |
| :--- | :--- | :--- |
| **1. 프레임 CPU 예산** | `GroundLayer + TowerLayer + AmbientLayer` 합산 상한 **`≤ 2.2 ms`** (CPU 6× 감속, 적 40·보스 2·타워 20 스트레스) | V7 맵 계층(`GroundLayer + AmbientLayer`) 합계 상한을 **`≤ 0.60 ms` (Q0) / `≤ 0.15 ms` (Q2+)**로 묶어 `TowerLayer` 포함 시에도 `≤ 2.2 ms` 안에 여유 있게 수렴 |
| **2. 전체 VRAM 공동 예산** | 몬스터 종족 LRU 3상주(`1x ≤ 24 MiB` / `2x ≤ 32 MiB`) + 공용 그림자 `32 KiB` | V7 맵 활성 VRAM은 **고밀도 `≤ 11.67 MiB` (하드 상한 `12.00 MiB`) / 일반 `≤ 6.49 MiB`**, **스왑 피크 `≤ 12.00 MiB`** 유지. `BattleAssets.ts`에서 V6(`WP-M1`)은 종족 LRU 해제를, V7(`WP-G0`)은 지형·패드 오프-스레드 디코드 및 품질 연동 무피크 스왑을 전담(메서드 독립 분리) |
| **3. 파일 소유권 분리** | [EnemyLayer.ts](../../../src/game/layers/EnemyLayer.ts), [enemyDisplay.ts](../../../src/game/r6/enemyDisplay.ts), `tools/r6/spine/*` 소유 | V7은 [GroundLayer.ts](../../../src/game/layers/GroundLayer.ts), [AmbientLayer.ts](../../../src/game/layers/AmbientLayer.ts), [TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts), [BattleAssets.ts](../../../src/game/r6/BattleAssets.ts)(지형/패드 경로), [BattleScene.ts](../../../src/game/BattleScene.ts)(품질 연동 지형 스왑), `tools/r6/map/*` 소유. V6 `silhouettes-v3.json` 측정을 위한 바이옴별 대표 석판·지형 픽셀표를 `map-v7-meta.json`에 제공 |
| **4. 단일 광학 축 & 환경광** | `r6.shadow.soft` 우하단 오프셋(`dx=+4, dy=+2, rot=+0.24 rad`), 바이옴 환경광 곱셈 틴트(`meadow-day: 0xfffcf5`, `river-day: 0xf4fbfc`, `ochre-day: 0xfff6eb`, `snow-day: 0xf2f7ff`, `dark: 0xe6eef8`) | Blender Sun `LIGHT_DIR`·타워 접촉 그림자(`TowerPlayback.ts`)를 좌상→우하 동일 광축으로 잠금. 지형/야간 등불·조명 색온도를 V6 환경광 및 V3 웜 세라믹/에스프레소 UI와 일치시킴 |
| **5. 통합 성능 관문** | [r6-perf.spec.ts](../../../tests/e2e/r6-perf.spec.ts) + V6 `WP-M0` `tests/e2e/r6-quality-perf.spec.ts` (`over100Ms == 0`, `p95Ms ≤ min(14ms, 기준선×1.10)`) | 공통 성능 관문 통과에 더해 맵 전용 계측치 `groundSyncMsP95 ≤ 0.60 ms`, `mapDrawCalls ≤ 8`, `mapVramMiB ≤ 12.00`, `mapSwapPeakMiB ≤ 12.00` 추가 검증 |

---

## §2. 최적화 · 성능 향상 · 병목 절대 방지 8대 아키텍처 원칙

시각 품질 고도화보다 **기존 런타임 낭비 제거와 하드 예산 잠금이 선행**되어야 한다. 모든 구현은 아래 8대 원칙을 위반할 수 없다.

### 원칙 1 · GPU 호환(`MAX_TEXTURE_SIZE ≤ 2048`) & VRAM 하드 예산 (`≤ 11.67 MiB`)
- **2048px 상한 준수**: 기존 `HIGH_SIZE = (2090, 1308)`는 `MAX_TEXTURE_SIZE = 2048` 구형 GPU에서 분할·실패·성능 저하를 유발한다. `16:10` 비율(`848×530` 또는 `730×454`)을 유지하면서 고밀도 지형을 **`2048×1280`**(가로 `2048px` 정확 일치, RGBA8 `10.000 MiB`, 기존 대비 `-0.43 MiB`)으로, 일반 티어(`1x`)를 **`1440×900`**(`4.944 MiB`, 기존 대비 `-0.38 MiB`)으로 정합화한다.
  - `1440×900 DPR2`에서 캔버스 물리 폭 `~2062px` 기준 지형 `2048×1280`은 **`0.993 texel / 물리 px`**(가시 차이 `0.007px`), 고주파 엣지(성문·패드·도로 연석·전경 프롭)는 POT 무손실/고화질 시트와 밉맵으로 **`≥ 1.0 texel / 물리 px`**을 달성한다.
- **고밀도 활성 맵 VRAM 정밀 예산표 (절대 상한 `12.000 MiB`)**:

| 레이어 / 텍스처 | 고밀도 (`2x` / Q0) 규격 | 필터 / 밉맵 | 2x VRAM (밉 포함) | 1x VRAM (Q1+) |
| :--- | :---: | :---: | ---: | ---: |
| **지형 1벌** (`<biome>-<theme>-<tier>.webp`, 활성 1종만) | `2048×1280` (1x `1440×900`, NPOT) | `LINEAR` (밉 없음) | **`10.000 MiB`** | **`4.944 MiB`** |
| **성문 앞/뒤** (`gate-back.webp` + `gate-front.webp`) | `256×256` + `128×256` (POT) | `LINEAR_MIPMAP_LINEAR` (`×1.333`) | `0.500 MiB` | `0.500 MiB` |
| **설치대 시트** (`pads-<biome>-<theme>.webp`, 활성 1종만) | `256×128` (1x `128×64`, POT) | `LINEAR_MIPMAP_LINEAR` (`×1.333`) | `0.167 MiB` | `0.042 MiB` |
| **통합 동적 FX · 그림자 아틀라스** (`map-fx-atlas.webp`) | `256×256` (POT) | `LINEAR_MIPMAP_LINEAR` (`×1.333`) | `0.333 MiB` | `0.333 MiB` |
| **고주파 도로·연석 타일 & 전경 프롭 시트** (`map-props-road.webp`) | `512×256` (POT) | `LINEAR_MIPMAP_LINEAR` (`×1.333`) | `0.667 MiB` | `0.667 MiB` |
| **합계 (활성 맵 전체 GPU 상주)** | **단일 바이옴·테마·티어** | — | **`11.667 MiB`** *(≤ 12.00)* | **`6.486 MiB`** |

- **영구 금지 항목**:
  - **전면 FBO / Phaser Filters / WebGL PostFX / 실시간 블러 / 동적 Shadow Map 영구 금지**: `1440×900 DPR2` 컬러 버퍼 1장만 `10.16 MiB`를 추가 소비하며 저사양 GPU Fill-rate를 절반 이하로 떨어뜨린다. 모든 정적 광원·그림자·GI·AO는 Blender 오프라인 베이크로 **런타임 0ms** 처리한다.
  - **90% 투명 대형 오버레이 금지**: `2048×1280` 크기의 투명 도로·소품 레이어를 따로 얹으면 VRAM이 즉시 `10 MiB` 폭증한다. 분리 도로/프롭은 반드시 Tight-Crop POT 시트(`map-props-road.webp` `512×256`) 또는 반복 UV 타일 메시로만 배치한다.

### 원칙 2 · Draw Call & WebGL State Switch 최소화 (배치 통합 규칙)
- **단일 통합 FX 아틀라스 (`map-fx-atlas.webp`, `256×256` POT)**:
  - 타워 접촉 그림자(`contact_shadow`), 주간 구름 그림자(`cloud_soft`), 등불 빛무리(`lantern_glow`), 물 반짝임 스트립(`water_shimmer`), 폭포 물보라(`splash_puff`), 성문 포털 에너지 커튼(`portal_veil`), 바이옴 자연 입자 4종(`seed_mote`, `firefly_mist`, `dust_wisp`, `snow_flake`)을 **256×256 1장**에 패킹한다(프레임 간 `2px` 거터 + `1px` 엣지 클램프 패딩으로 밉맵 블리딩 0px).
- **Depth 대역 엄격 분리 (프레임당 Blend 전환 `≤ 2회`, 맵 추가 Draw Call `≤ 8회`)**:
  - 기존 [TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts#L249)의 `v.glow`(`BLEND_ADD`, `depth + 0.05`)와 [GroundLayer.ts](../../../src/game/layers/GroundLayer.ts#L144)의 `pad`(`r6UnitDepth(y, 'pad')`)는 유닛·타워와 깊이(Depth)가 뒤섞여 프레임마다 수십 번 WebGL 배치를 쪼갠다. V7은 아래와 같이 Depth 대역을 재정렬해 일괄 배칭한다:

| Depth 범위 | 포함 오브젝트 | Blend Mode | 텍스처 바인딩 | 예상 Draw Call |
| :--- | :--- | :---: | :--- | :---: |
| `DEPTH.ground - 1` (`-1`) | 바이옴 단색 외곽 배경 (`r6Backdrop`) | `NORMAL` | 단색 쿼드 | `1` (또는 0) |
| `DEPTH.ground` (`0.0`) | 지형 메인 1쿼드 (`r6Ground`) | `NORMAL` | `<biome>-<theme>` | `1` |
| `DEPTH.ground + 0.15` | 고주파 도로 타일/방향 표식 (옵션 분리 시) | `NORMAL` | `map-props-road` | `0~1` |
| `DEPTH.ground + 0.30` | 설치대 매립 소켓 20개 (전원 일괄 배치) | `NORMAL` | `pads-<biome>-<theme>` | **`1`** *(기존 최대 20→1)* |
| `DEPTH.ground + 0.45` | 물 반짝임 · 폭포 물보라 · 주간 구름 그림자 · **타워 접촉 그림자 20개** | `NORMAL` | `map-fx-atlas` | **`1`** |
| `DEPTH.units` (`10..600`) | `gateBack` < 적(Spine + V6 그림자) / 타워(몸체+포두) < `gateFront` + 전경 수목(`≤ 6`) | `NORMAL` | `gate`/`props`/유닛 | `gate 2 + props 1` |
| `DEPTH.fx - 50` (`2050`) | **타워 대기 글로우** + 등불 호박빛무리 + 포털 에너지 + 바이옴 입자(`≤ 16`) | `ADD` | `map-fx-atlas` / glow | **`1~2`** *(기존 타워별 전환 제거)* |

> **효과**: 20타워 풀배치 시에도 맵+그림자+글로우 레이어의 WebGL Batch Break를 **30~40회 → 6~8회 이하**로 축소한다. (단, 타워 글로우가 타워 본체 앞을 과하게 가리지 않도록 알파 `0.18~0.28`과 크기 `0.45칸` 내로 조율해 V3 깔끔함을 유지한다.)

### 원칙 3 · Fill-rate & Overdraw 상한 (`≤ 0.35×` 가시 화면 면적)
- 동적 알파/가산 스프라이트(물 쉬머·물보라·등불 빛무리·포털 에너지·바이옴 입자·구름 그림자)가 덮는 화면 픽셀 면적의 합은 가시 캔버스 면적의 **`35%` 이하**로 제한한다(구름 그림자 2~3개는 Q0 전용·Q1 즉시 OFF, 등불/입자는 tight bounding box 사용).

### 원칙 4 · Zero-Allocation Frame Loop & CPU 병목 근절 (`맵 update 총 CPU ≤ 0.60 ms`)
- **매 프레임 힙 할당 0건**: `GroundLayer`와 `AmbientLayer`의 `sync()`/`update()` 안에서 `new Set()`, `new Array()`, `.map()`, `.filter()`, 임시 객체 리터럴 생성을 **전면 금지**한다.
- **`syncR6PadOutlines()` O(S×P×E) → AABB Broad-Phase & 더티 캐시 ([GroundLayer.ts](../../../src/game/layers/GroundLayer.ts#L288-L311))**:
  1. `occupied` 점유 슬롯 집합은 `s.towers.length`와 마지막 타워 슬롯 해시가 바뀔 때만 갱신(매 프레임 `new Set` 제거).
  2. [padOutline.ts](../../../src/game/r6/padOutline.ts)에 슬롯별 정적 바운딩 박스 `{ minX, minY, maxX, maxY }`를 초기화 시 1회 계산해 두고, 각 적의 `EnemyFootprint`와 **AABB 교차 검사**로 겹치지 않는 95% 이상의 쌍을 `O(1)` 즉시 스킵한다.
  3. 출력 세그먼트는 모듈 스코프 **사전 할당 버퍼(`Float32Array` 또는 고정 풀 배열)** 에 기록해 GC `0 B`를 보장한다.
  4. 갱신 주기를 Q0 `33ms`(30Hz), Q1 `50ms`(20Hz), Q2+ **비활성화**(0ms)로 제한하고, 지난 스냅샷과 활성 모서리 해시가 같으면 `Graphics.clear()`+스트로크 재작성을 건너뛴다.
- **사전 풀링(Pre-Allocation)**: 등불(≤8), 물 쉬머(≤4), 폭포 물보라(≤4), 포털 에너지(2), 주간 구름(≤3), 바이옴 입자(≤16), 전경 수목(≤6), 타워 접촉 그림자(최대 슬롯 수 20)는 `create()` 시 1회 풀링·가시성 토글(`setVisible`)만 사용하며 전투 중 `scene.add` / `destroy`를 0회로 유지한다.

### 원칙 5 · 비동기 오프-스레드 디코드 & 무피크(`≤ 12.00 MiB`) 텍스처 수명주기
1. **품질 등급(`0 ↔ 1+`) 연동 자동 지형·패드 티어 스왑 ([BattleScene.ts](../../../src/game/BattleScene.ts#L221-L229))**:
   - 현행 `BattleScene.update()`는 `lightTheme` 변경만 감지한다. V7에서는 `useHighSheets()`(`quality === 0 && DPR > 4/3`) 변화도 함께 감시해 `quality`가 `0 → 1` 이상으로 내려가면 즉시 `swapMapTheme()`을 호출, `2048×1280`(`10.00 MiB`) 지형과 2x 패드를 `1440×900`(`4.94 MiB`) + 1x 패드로 내려 GPU 메모리 압박을 **절반 이하로 즉시 해제**한다.
2. **오프-스레드 디코드 + 선(先)해제 무피크 스왑 ([BattleAssets.ts](../../../src/game/r6/BattleAssets.ts#L130-L216))**:
   - 현행 `swapMapTheme()`는 새 텍스처(`nextKey`)를 GPU에 올린 **뒤** `prevKey`를 삭제해 순간 VRAM이 `21 MiB`까지 치솟는다.
   - 개선 순서: ① `fetch(url) → Blob → createImageBitmap(blob)`(미지원 브라우저는 `img.decode()`)로 **워커/비동기 디코드 완료 후** → ② Phaser 텍스처 등록 직전 **기존 `prevKey` GPU 텍스처를 먼저 `textures.remove(prevKey)`로 해제**(잠깐 단색 `r6Backdrop` 1프레임 또는 동일 프레임 내 교체) → ③ 디코드된 `ImageBitmap`으로 `textures.addImage(nextKey, bitmap)` 업로드 + 즉시 `bitmap.close()` 호출.
   - 이 순서로 테마·품질 전환 순간에도 **피크 VRAM `≤ 12.00 MiB`** 및 메인 스레드 WebP 디코드 스터터(`> 50ms` 프레임 드랍) `0건`을 보장한다.
3. **WebGL Context Lost/Restore 안전**: `RESTORE_WEBGL` 시 현재 활성 1벌(`currentTerrainSpec`, `currentPadSpec`)만 복구한다.

### 원칙 6 · 네트워크 · 전송량 · 지연 적재 최적화
- **단일 파일 하드 상한**: `< 1,048,576 B` ([sw.js](../../../public/sw.js#L60)), 목표 상한: `2x` 지형 `≤ 420 KiB`, `1x` 지형 `≤ 220 KiB`, `map-fx-atlas.webp` `≤ 40 KiB`, `map-props-road.webp` `≤ 70 KiB`, `gate-back/front` + `pads` 합계 `≤ 60 KiB`.
- **엄격한 지연 적재**: 판 진입 시 현재 학년 바이옴 1종 × 현재 테마(day/dark) 1종 × 현재 티어(1x/2x) **딱 1벌만** 다운로드한다(초기 맵 총 전송량 `≤ 550 KiB` @2x / `≤ 330 KiB` @1x). 타 학년·반대 테마 프리로드는 금지한다.
- **분리 인코딩**: 자연 지형/언덕은 `cwebp -q 90 -sharp_yuv -m 6`(예산 초과 시 `q 86`), 고주파 엣지(성문·패드·연석·`'가'` 비석·프롭 시트)는 `-lossless -z 9`로 4:2:0 크로마 번짐을 원천 차단한다.

### 원칙 7 · 4단계 자동 화질(`QualityLevel 0~3`) & `reducedMotion` 회로 차단기 매트릭스

| 항목 / 레이어 | `Q0` (최고 화질 · `DPR>1.33`) | `Q1` (표준 절전) | `Q2` (저FPS 자동 강등) | `Q3` (가벼운 화면) | `reducedMotion` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **지형 해상도** | `2048×1280` (`10.00 MiB`) | `1440×900` (`4.94 MiB`) | `1440×900` (`4.94 MiB`) | `1440×900` + 캔버스 `0.75×` | `Q` 따름 |
| **설치대 해상도** | `2x` (`256×128` POT) | `1x` (`128×64` POT) | `1x` | `1x` | `Q` 따름 |
| **성문(앞/뒤) & 매립 도로** | ON (밉맵 `LINEAR_MIPMAP_LINEAR`) | ON | ON | ON | ON |
| **타워 방향성 접촉 그림자** | ON (설치 착지 연동) | ON (정적) | ON (정적) | **OFF** | 정적 ON |
| **타워 대기 글로우 (ADD 통합)** | ON (부드러운 호흡) | **OFF** | **OFF** | **OFF** | 정적 약광 (Q0 한정) |
| **등불 빛무리 & 포털 에너지** | ON (호흡 + 누수/보스 반응) | ON (정적/느린 펄스) | 정적 약광만 | **OFF** | 정적 ON |
| **물/폭포 쉬머 & 주간 구름 그림자** | ON (물·폭포 + 구름 ≤ 3) | **구름 OFF** / 물 단순 | **모두 OFF** | **모두 OFF** | **모두 OFF** |
| **바이옴 자연 입자 (`≤ 16`)** | `16`개 | `8`개 | **OFF** | **OFF** | **OFF** |
| **전경 수목 바람 흔들림 (`≤ 6`)** | ON (저주파 `±0.018 rad`) | **OFF** (정지) | **OFF** (정지) | **OFF** (정지) | **OFF** (정지) |
| **`padOutline` 가림 표식** | `30Hz` (AABB 컬링) | `20Hz` (AABB 컬링) | **OFF** | **OFF** | `Q` 따름 |
| **50웨이브 10구간 광원 틴트** | `1.2s` 부드러운 전환 | 즉시 전환 | **기본 1단 고정** | **기본 1단 고정** | 즉시 전환 |
| **맵 활성 VRAM / CPU 예산** | `≤ 11.67 MiB` / `≤ 0.60 ms` | `≤ 6.49 MiB` / `≤ 0.35 ms` | `≤ 6.49 MiB` / `≤ 0.15 ms` | `≤ 6.49 MiB` / `≤ 0.10 ms` | `Q` 따름 |

### 원칙 8 · 오프라인 제작 파이프라인(Blender 5.2.3 LTS) 병목·회귀 방지
- **자원 보호 준수**: Blender 일괄 렌더와 Playwright E2E는 반드시 `$HOME/.local/bin/resource-guard run --profile avatar|test --wait-seconds 900` 경유로 직렬 실행한다.
- **해시 증분 빌드**: `tools/r6/map/scene_v7.py`에 입력 파라미터·해시 캐시(`asset-source/r6/map-v7/cache.json`)를 도입해 수정된 바이옴/컬렉션만 선택 렌더하며, OpenImageDenoise + 적응 샘플링으로 4바이옴×주/야간 전체 렌더 시간을 통제한다.
- **기계 게이트(`tools/r6/map/validate_map_v7.py`)**: smear, 클리핑, `> 2048px`, `> 12 MiB` VRAM, 4바이옴 구조 IoU 초과, 몬스터 대비 `< 2.056` 중 1건이라도 걸리면 패킹을 즉시 중단한다.

---

## §3. 아트 디렉션 & 3D 제작 파이프라인 명세 (`Blender 5.2.3 LTS`)

### §3.1 단일 화풍: 「세라믹 미니어처 디오라마 (Ceramic Miniature Diorama)」
- **기준 화풍**: 홈 히어로 아트워크([hero-meadow-daylight.webp](../../../public/assets/r6/home/hero-meadow-daylight.webp)) + V2 마스터 목업([v2-01-cohesive-master.webp](v2/mockups/v2-01-cohesive-master.webp)) + V3 웜 세라믹 UI([PRD-r6-v3-ui-craft.md](PRD-r6-v3-ui-craft.md)).
- **AI Img2Img 전체 통과 폐기**: 뭉개짐·smear·비결정성·글자 파손의 주원인인 AI 전체 오버페인트를 영구 폐기하고, 100% 결정적 Blender 5.2.3 LTS 스크립트로 고주파 선명도와 회화적 셰이딩을 동시에 달성한다.

### §3.2 Blender 스타일라이즈드 PBR + 실제 투사 그림자 셰이더 (`scene_v7.py`)
기존 `ShaderNodeEmission` 단색 셰이더([scene.py](../../../tools/r6/map/scene.py#L244-L302))를 **Cycles / EEVEE Raytracing 기반 스타일라이즈드 PBR 셰이더**로 교체한다:
1. **단일 주광 축 잠금 (Sun Light)**:
   - 방향: `LIGHT_DIR`([mortar_render.py](../../../tools/r6/blender/mortar_render.py#L37)와 0° 일치), `angle = 7.5°` 소프트 그림자로 나무·절벽·성문·석비·다리 밑에 깔끔하면서도 부드러운 미니어처 그림자를 실제 투사한다.
2. **주·야간 환경광 & 국소 포인트 라이트**:
   - **주간**: 따뜻한 햇살(`6200K`~`5400K`) + 하늘빛 천공 바운스(`Sky Texture` / 2단 Ambient)로 그림자 면이 시커멓게 죽지 않고 맑은 색감을 유지한다.
   - **야간**: V3 에스프레소/문라이트 톤과 어울리는 깊은 인디고-슬레이트 달빛 위에 **각 `LANTERN_SPOTS`마다 실제 따뜻한 호박색 `Point Light` (`#F5A938`)**, **성문 포털 위치에 청록 `Area Light` (`#3ED6C5`)**를 배치해 돌바닥과 인접 절벽에 진짜 빛 풀(Pool of Light)을 굽는다.
3. **절차적 핸드페인트 세라믹/스톤 재질 노드**:
   - **경사도(Slope) 기반 지형 블렌딩**: `Normal.Z`를 이용해 평탄 윗면(잔디/모래/눈)에서 깎인 측면(흙/이끼/암벽)으로 부드럽게 넘어가며, 등고선 경계에 얇은 접촉 음영(`ShaderNodeAmbientOcclusion`, `Distance = 0.48`)을 얹는다.
   - **모서리 베벨 하이라이트**: `ShaderNodeBevel`(`samples = 4`, `radius = 0.03~0.05`)로 석판 연석·성문 기둥·계단 절벽 모서리가 도자기/점토 미니어처처럼 부드럽게 빛을 받게 한다.
   - **다중 스케일 절차 결**: 대스케일(`scale 6~10`, 잔디·토양 톤 얼룩 `±3.5%`) + 미세 결(`scale 28~44`, 석판/암반 입자 `±4%`)을 합성해 플라스틱 단색 느낌을 없애되 고주파 경계는 면도칼처럼 유지한다.
4. **선별 윤곽선**: 랜드마크(성문·입구·다리·`'가'` 비석)·설치대 림에만 얇은 카본 크리즈(`#12161B`, `crease_angle = 52°`), 지형 풀밭/언덕에는 끄기.

### §3.3 SDF(거리장) 기반 '조각된 고원' & 기물 클리핑 0건 구조
기존 임의 가우시안 언덕(`RIDGES`) 대신 **거리장(Signed Distance Field) 평탄화 지형**으로 고가도로·파묻힘·클리핑을 수학적으로 차단한다:
1. 각 지형 정점 $(x, y)$에서 최근접 도로 중심선 거리 $d_{\text{road}}(x,y)$와 최근접 슬롯 중심 거리 $d_{\text{slot}}(x,y)$를 구한다:
   $$d_{\text{play}}(x,y) = \min\!\big(d_{\text{road}}(x,y),\; d_{\text{slot}}(x,y) - 0.12\big)$$
   $$f_{\text{sculpt}}(x,y) = \text{smoothstep}(0.52,\; 1.38,\; d_{\text{play}}(x,y))$$
   - $d_{\text{play}} \le 0.52$ 구간($f_{\text{sculpt}} = 0$): 고도 $z = 0$ 평탄 대지로 고정되어 도로와 20개 설치대가 지면에 **100% 빈틈없이 안착**한다.
   - $d_{\text{play}} \ge 1.38$ 구간 및 외곽($f_{\text{sculpt}} > 0$): 고원 위 안쪽 소언덕(단차 ≤ 0.35칸, 전방 타워/적 가림 0%) 및 바깥쪽 **계단식 절벽 낙차**로 깎인다.
2. **매립형 석판 도로 (`flush-inlaid`)**:
   - 도로 높이 `z = -0.015 ~ +0.020`, 양옆 연석 외곽 `±0.355`칸에 잔디/모래가 0.04칸 부드럽게 맞물려 "공중에 뜬 회색 다리" 인상을 완전히 제거한다.
   - 직선·코너 석판 UV는 입구 원점부터 연속 누적해 타일 이음새 왜곡이 없다.
3. **등불·소품 안전 배치 규칙**:
   - `LANTERN_SPOTS`와 모든 프롭은 $d_{\text{road}} \in [0.60, 0.85]$ 및 $\min d_{\text{slot}} \ge 0.72$ 조건을 코드 단언으로 검증해, 기존 `(12.55, 6.32)` 같은 도로 코너 먹힘을 원천 봉쇄한다.

### §3.4 성문 · 입구 아치 · 단일 매립 설치대 · 외곽 실루엣 리모델링
1. **성문 (`gate-back.webp` / `gate-front.webp`)**:
   - 각진 회색 SF 박스 폐기 → [v2-01-cohesive-master.webp](v2/mockups/v2-01-cohesive-master.webp) 스타일의 **깎인 석조 쌍기둥 + 아치 상인방 + 조각 룬 문양 + 이끼/기단석 + 반투명 청록 에너지 장막**으로 리모델링.
   - `gateBack < enemy < gateFront` Y-깊이 분할 및 포털 진입 클리핑 계약은 100% 유지.
2. **입구 아치 (`(0.04, 1.50)`)**:
   - 얇은 콘크리트 문틀 대신 **고원 암벽에 파고든 두툼한 석조 동굴 관문 + 바닥 앰버 방향석 3연속**.
3. **설치대(Pad) 단일화 & 지면 매립 소켓화**:
   - 배경 이미지 안에 돌기둥을 중복 렌더하는 기존 방식을 **완전 폐기**(배경 지형에는 얕은 평면 석조 소켓 자리 20칸만 남김).
   - 런타임 `R6_PAD_KEY`가 `DEPTH.ground + 0.30`에 깔끔한 **지면 매립형 세라믹/석재 육각 소켓**(idle: 깎인 석재 림 + 미세 룬 / selected: 웜 허니 앰버·세이지 발광 링)으로 정확히 안착해 이중 겹침을 0건으로 만든다.
4. **외곽 실루엣 마감 (Smear 제거 & 디오라마 부유 고원)**:
   - 직사각형으로 뚝 잘리던 프레임 외곽 네 귀퉁이(좌상단 절벽·소나무, 우상단 원경 암반·안개 여백, 좌하단 폭포 낙차·아치교·선명한 `'가'` 한글 석비, 우하단 포털 지지 암반)를 Blender로 직접 모델링·렌더해 하단 40px smear 결함을 원천 제거하고, 오려낸 보드게임 디오라마 판 같은 입체감을 살린다.

---

## §4. 4대 학년 바이옴(3~6학년) 진정한 공간 차별화 명세

동일 `garden_u` 경로를 유지하는 동안에도 4개 학년이 **서로 다른 지형·수계·건축·식생·광원**으로 느껴지도록 [scene.py](../../../tools/r6/map/scene.py)의 `BIOME_SPECS` 색조 치환 방식을 버리고 **바이옴별 전용 지오메트리 빌더 4종**을 구현한다.

| 학년 / 바이옴 | 전용 지형 · 절벽 구조 | 시그니처 랜드마크 & 식생 프롭 | 주간 / 야간 광원 & 패드 재질 | 도로 명도 (`L*`) |
| :--- | :--- | :--- | :--- | :---: |
| **3학년 · 초원 고원 (`meadow`)** | 부드러운 3단 초원 테라스 · 둥근 잔디 암반 절벽 | 좌하단 터쿼이즈 계곡 폭포 + 둥근 돌 아치교 · 선명한 `'가'` 한글 석비 · 풍성한 활엽수 + 소나무 군락 | 주: 아침 햇살(`5800K`) / 야: 깊은 숲밤 + 호박 등불 / 패드: 이끼 낀 석회석 | `78~88` (크림 석판) |
| **4학년 · 청류 수로 (`river`)** | 맵 외곽·안쪽을 가로지르는 **깊은 에메랄드 운하 & 계단 수로** · 이끼 석축 | 경로 위를 실제로 건너는 **석조 다리(Bridge) 오버패스** · 회전 물레방아 랜드마크 · 수양/활엽수 + 연잎/수생 바위 | 주: 청량한 물안개빛(`6400K`) / 야: 반딧불 인디고 수면 / 패드: 청록 옥석 테두리 | `78~88` (청백 석판) |
| **5학년 · 황토 분지 (`ochre`)** | 각진 **적갈색 사암 단층 절벽(Mesa)** · 마른 협곡 바닥 | 협곡 위 **나무+돌 혼성 다리** · 중앙/외곽 풍화 사암 아치와 선돌 · 아카시아형 평관목 + 건조 바위 군락 | 주: 따뜻한 오후 석양(`4800K`) 긴 그림자 / 야: 모닥불 호박빛 / 패드: 사암 + 황동 림 | `78~88` (웜 샌드스톤) |
| **6학년 · 설원 성채 (`snow`)** | 눈 덮인 단층 설원 + **각진 화강암 성채 축대** | 반투명 **빙청 수정 첨탑(Crystal Spire)** 5곳 · 얼어붙은 폭포와 빙판 다리 · 눈 얹힌 침엽 설송 | 주: 맑은 극광 설광(`7000K`) 푸른 그림자 / 야: 오로라·수정 발광 / 패드: 화강암 + 빙청 림 | `80~90` (빙회 석판) |

- **색조 복붙 재발 방지 기계 게이트**: 4바이옴의 비경로 영역 지형 고도차·프롭 실루엣 마스크를 쌍별로 비교해 **임의 두 바이옴의 프롭+절벽 마스크 IoU `≤ 0.65`**(동일 실루엣 재활용 불가)를 `validate_map_v7.py`로 자동 검사한다.

---

## §5. 타워 · 몬스터 · V3 「웜 세라믹」 UI 시각 융합

1. **타워 발밑 방향성 접촉 그림자 ([TowerPlayback.ts](../../../src/game/r6/TowerPlayback.ts))**:
   - `map-fx-atlas.webp`의 `contact_shadow` 프레임을 `DEPTH.ground + 0.45`에 배치(유닛과 비간섭, 1배치 통합).
   - 주광 반대 방향(`dx = +4px, dy = +2.2px` 기준, `stage` 비례 `1.0 ~ 1.24×`)으로 살짝 치우친 소프트 타원 그림자를 깔고, 설치 직후 `attach` 착지 탄성과 그림자 크기/투명도를 동기화한다.
2. **적 그림자 · 대비 정합 (V6 몬스터 PRD 연계)**:
   - V6 `r6.shadow.soft`([PRD-r6-v6-monster-craft.md §4.2](PRD-r6-v6-monster-craft.md#L220-L229))의 좌상→우하 방향성 그림자와 V7 타워 그림자가 0° 일치하도록 좌표를 공유한다.
   - V7 신규 4바이옴×주/야간 대표 석판·지형 픽셀을 `map-v7-meta.json`에 내보내 V6 `silhouettes-v3.json` 기준 전수 **최소 대비 `≥ 2.056`**을 보장한다.
3. **V3 「웜 세라믹」 UI 액자 · 캔버스 색온도 동기화 ([GroundLayer.ts](../../../src/game/layers/GroundLayer.ts#L39-L44))**:
   - `BIOME_BACKDROP`의 주간·야간 배경색을 [tokens.css](../../../src/ui/styles/tokens.css#L271-L366) V3 캔버스 배경과 조화롭게 정렬한다:
     - **주간 (`light`)**: `meadow #84A664`, `river #649D96`, `ochre #B9935B`, `snow #A8BED3` (V3 크림 액자 `#C9BDA6` 안에서 따뜻한 고원 깊이 유지)
     - **야간 (`dark`)**: 기존 차가운 시안-네이비(`0x162230`)를 V3 에스프레소 코코아 스코프(`#191D17`, `#161C1E`, `#1E1914`, `#171B22`)와 연결되는 **웜 인디고/슬레이트(`meadow 0x1A2322`, `river 0x152228`, `ochre 0x241D18`, `snow 0x18202E`)**로 보정하고, 야간 전장의 호박색 등불(`#F5A938`)로 따뜻한 테이블탑 대비를 만든다.

---

## §6. 살아 숨 쉬는 전장 연출 (Dynamic Map Life, 경량 WebGL)

정적인 배경 그림을 살아 있는 디오라마로 끌어올리되, **모든 스프라이트는 `map-fx-atlas.webp`(`256×256` 1장)**에서 꺼내 사전 풀링한다(추가 Draw Call `≤ 2`, 추가 CPU `≤ 0.25 ms`).

1. **등불 빛무리 호흡 (`LANTERN_SPOTS`, 6~8개)**:
   - 각 등불 머리 좌표에 `lantern_glow` 스프라이트를 `ADD` 대역(`DEPTH.fx - 50`)으로 배치.
   - ID 기반 결정적 위상으로 1.4~1.9초 주기의 부드러운 호흡(야간 `alpha 0.36~0.54`, 주간 `alpha 0.12~0.20`).
2. **물 반짝임 & 폭포 물보라 (`meadow`, `river`, `snow` 빙하)**:
   - 수로/강 구간 2~4개의 얇은 `water_shimmer` 스트립이 물길을 따라 저속 이동+알파 순환, 폭포 하단 3~4개의 `splash_puff`가 미세하게 솟았다 사라진다(Q0~Q1 한정, Q2+ OFF).
3. **성문 포털 에너지 장막 & 반응형 파문**:
   - `gateBack`과 `gateFront` 사이(`gatePlaneY`)에 반투명 청록 `portal_veil` 2겹을 느리게 순환시킨다.
   - 기존 [GroundLayer.ts](../../../src/game/layers/GroundLayer.ts#L429-L440)처럼 성문 돌 전체를 틴트하는 대신, 5의 배수 보스 준비 단계(`PREP_QUIZ`)에는 포털 내막 글로우가 `1.2Hz`로 맥동하고, 적 `leak` 이벤트 시 `240ms` 청록/앰버 파문 펄스를 1회 재생한다.
4. **주간 구름 그림자 복원 (`AmbientLayer.ts`)**:
   - R6 주간(`lightTheme = true`) 모드에서 대형 `cloud_soft` 2~3개가 맵 대각선을 매우 느리게 통과한다(`alpha 0.05~0.08`, Q0 전용 · Q1 즉시 OFF).
5. **`wave-aura.webp` 블러 도형 폐기 → 바이옴 맞춤형 자연 입자 (`≤ 16개`)**:
   - 기존 블러 원·사각·별·고리 4종([wave-aura.webp](../../../public/assets/r6/map/wave-aura.webp))을 삭제하고, **바이옴별 자연 입자**로 대체한다:
     - `meadow`: 민들레 홀씨 + 외곽 안전 구역 나비 2마리
     - `river`: 물안개 입자 + 야간 반딧불
     - `ochre`: 바람결 햇살 티끌 / 마른 모래결
     - `snow`: 부드러운 눈송이(느린 하강 + 사인파 흔들림)
6. **전경 수목 미세 바람 흔들림 (`Q0` 전용, `≤ 6그루`)**:
   - 외곽 4모서리의 대표 나무 4~6그루만 `map-props-road.webp`에서 분리 배치해 하단 피벗 기준 `±0.018 rad` 저주파 흔들림(`Q1+`·`reducedMotion`에서는 완전 정지, 전투 구역·슬롯 가림 0px).
7. **50웨이브(10구간) 지형 무드 조합 고도화 ([mapPhase.ts](../../../src/game/r6/mapPhase.ts))**:
   - 선형 휘도 비 $Y_{\text{after}} / Y_{\text{before}} \ge 0.84$를 유지하는 지형 전용 미세 광원 색온도 + 등불 점등 강도 + 바이옴 입자 수(4→16) 조합으로 10구간 시간 흐름(아침→정오→황혼→청월→여명→비취폭풍→호박황혼→자수정별밤→오로라→태양관)을 자연스럽게 표현한다.

---

## §7. Phase 3 선택 확장: 4대 전술 레이아웃 & 특수 설치대 (`WP-G7`)

`WP-G0`~`WP-G6`이 현행 `garden_u` 기반의 시각·성능 완결본(Phase 1~2)이라면, **Phase 3 (`WP-G7`, Gate G6 통과 및 사용자 승인 후 착수)**은 빽빽한 3줄 S자 트랙의 답답함 자체를 해소하는 선택 확장 트랙이다.
- **대상**: [구도·배치 로직](v2/COMPOSITION_AND_PLACEMENT_LOGIC.md#L112-L131)에서 수학적 배치 불변식(`dockHits = 0`, `(1,1)` 스택 `0건`, `minScreenDist ≥ 61.8px`, 코너 반경 `r = 0.38`)을 이미 통과한 4대 전술 형태:
  - `easy`(3단 구불 회랑, 45칸, 슬롯 21) / `normal`(소용돌이 성채, 48칸, 슬롯 23) / `hard`(이중 분기, 33/33칸, 슬롯 21) / `crazy`(5회랑 빗살, 53칸, 슬롯 24)
  - 특수 설치대 최대 2종(`high` 언덕 사거리 +15%, `bright` 빛 공격 +10% — S급 슬롯에만 배치)
- **격리 원칙**: 경로·슬롯 변경은 게임 밸런스([balance.v2.json](../../../docs/contracts/balance.v2.json))에 영향을 주므로, 반드시 `npm run simulate:towers` 및 `npm run simulate:gate` 관문 재통과를 선결 조건으로 분리한다.

---

## §8. 정량 인수 검증 기준 & 6대 자동화 게이트 (`Go / No-Go`)

| 관문 | 측정 지표 | 합격 기준 (Hard Threshold) | 검증 도구 |
| :--- | :--- | :--- | :--- |
| **1. 기하·결함 0건** | 하단/외곽 smear, 도로–슬롯 겹침, 등불/프롭 클리핑, 성문 bbox 잘림, 4바이옴 차별화 | smear `0건`(연속 8행 이상 수직 분산 0 차단), 겹침/클리핑/잘림 `0px`, 바이옴 쌍별 마스크 **IoU `≤ 0.65`** | `tools/r6/map/validate_map_v7.py` + [test_pack.py](../../../tools/r6/map/test_pack.py) |
| **2. 선명도 · GPU 호환** | 최대 텍스처 축 길이, `1440×900 DPR2` 텍셀 밀도 | 전 텍스처 **`max(W, H) ≤ 2048px`**, 지형 밀도 **`≥ 0.98`**, POT 시트(성문/패드/도로/프롭) **`≥ 1.0`** | `validate_map_v7.py` + E2E `getBoundingClientRect` |
| **3. VRAM · 전송량** | 활성 맵 VRAM, 스왑 피크 VRAM, 단일 WebP 크기 | Q0 활성 **`≤ 11.67 MiB`** (`≤ 12.00`), Q1+ **`≤ 6.50 MiB`**, 스왑 피크 **`≤ 12.00 MiB`**, 단일 WebP **`≤ 420 KiB`**(2x)·`≤ 220 KiB`(1x), `meadow-plateau.webp ≤ 150,000 B` | `validate_map_v7.py` + `map-v7-meta.json` |
| **4. 런타임 성능 · 병목 0** | CPU 6× W1~W20 평균 FPS, 1초 최저 FPS, 프레임 작업시간, Draw Call, GC 할당 | 평균 **`≥ 55.0 fps`**(기준 `59.35fps` 대비 회귀 `≤ 3%`), 1초 최저 `≥ 48 fps`, 자동 정지 `0회`, `> 100ms` **`0회`**, 맵 CPU **`p95 ≤ 0.60 ms`**(Q0)/`≤ 0.15 ms`(Q2+), 맵 추가 Draw Call **`≤ 8`**, 맵 루프 GC **`0 B`** | [r6-perf.spec.ts](../../../tests/e2e/r6-perf.spec.ts) + `tests/e2e/r6-quality-perf.spec.ts` |
| **5. 가독성 · 대비** | 밝은/어두운 도로 위 몬스터 100개체 대비, 색약 팔레트 연동 | 4바이옴 × 주/야간 × 10구간 전수 최솟값 **`≥ 2.056`**, 색약 모드 정상 전환 | V6 연계 `contrast.py` + 단위 테스트 |
| **6. 통합 회귀** | 타입·린트·단위·콘텐츠·E2E | `npm run verify` + [r6-battlefield.spec.ts](../../../tests/e2e/r6-battlefield.spec.ts) + [r6-vfx.spec.ts](../../../tests/e2e/r6-vfx.spec.ts) + `test_pack.py` 전량 통과 | CI / 로컬 게이트 |

---

## §9. 위험 요소 · 단계적 파일럿 검증 · 롤백 전략

1. **선(先) 성능 인프라 정리 (`WP-G0`)**: 시각 자산을 바꾸기 전 런타임 병목(`padOutlines` O(S×P×E), `v.glow` Batch Break, 스왑 2× VRAM 스파이크, 품질 하향 2x 미회수)을 먼저 고쳐 성능 여유를 확보한다.
2. **초원 1종 파일럿 게이트 (`Gate G2`, `WP-G2`)**: 4개 바이옴을 한꺼번에 뽑지 않고 **3학년 초원(`meadow` 주/야간) + 새 성문 + 매립 설치대** 1세트를 먼저 렌더해 실화면(타워 6종·몬스터 실배치 포함) 전/후 비교판을 검수한다. 화풍·그림자·선명도 합격 후에만 나머지 3바이옴(`WP-G3`)을 일괄 생성한다.
3. **원자적 롤백 보장**: `Gate G2` 합격 전까지 기존 `asset-source/r6/map-v3/`와 [scene.py](../../../tools/r6/map/scene.py)는 삭제·덮어쓰기하지 않고 `scene_v7.py` 및 `asset-source/r6/map-v7/`로 병행 구축한다. 문제 시 `map-v3` 원본과 `pack.py`로 1커맨드 복구할 수 있다.
