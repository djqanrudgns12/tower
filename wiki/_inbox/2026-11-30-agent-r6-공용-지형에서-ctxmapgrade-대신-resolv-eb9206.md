---
id: delta-2026-11-30-eb9206
type: delta
title: R6 공용 지형에서 ctx.map.grade 대신 resolveRunGrade 사용
status: draft
updated: 2026-11-30
tags: [architecture, ui, phaser]
delta_kind: new_lesson
ledger: wiki/lessons/engineering-and-content.md
by: agent
---

# 교훈 초안 · R6 공용 지형에서 ctx.map.grade 대신 resolveRunGrade 사용

- **언제**: R6 전투 HUD·전장 지형·입자·BGM·설정 미리듣기에서 판 학년을 읽을 때
- **규칙**: src/game/**과 src/ui/**는 ctx.map.grade를 직접 읽지 않고 resolveRunGrade(controller)를 사용하며, 10개 챕터 명칭은 r6MapThemes.json 단일 원천에서 조회한다
- **왜**: R6 v2.0.0은 전 학년이 garden_u(map.grade=3) 좌표를 공유하므로 map.grade를 읽으면 4~6학년도 3학년 초원으로 고정되는 연쇄 결함이 발생했다
- **검사**: npx vitest run tests/unit/r6-grade-biome-ssot.test.ts
- **태그**: `architecture`, `ui`, `phaser`
- **근거**: [src/game/r6/mapPhase.ts](../../src/game/r6/mapPhase.ts#L38)
