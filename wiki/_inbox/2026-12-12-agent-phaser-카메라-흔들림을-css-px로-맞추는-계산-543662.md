---
id: delta-2026-12-12-543662
type: delta
title: Phaser 카메라 흔들림을 CSS px로 맞추는 계산
status: draft
updated: 2026-12-12
tags: [phaser, ui]
delta_kind: new_lesson
ledger: wiki/lessons/engineering-and-content.md
by: agent
---

# 교훈 초안 · Phaser 카메라 흔들림을 CSS px로 맞추는 계산

- **언제**: Phaser 4 카메라 흔들림(cameras.main.shake)의 세기를 화면 CSS px 단위로 정할 때
- **규칙**: 세기 = 원하는 CSS px ÷ (축 길이 × 카메라 zoom² × scale.zoom). 축마다 따로 구해 Vector2로 넘기고, 콜백에서 shakeEffect.intensity를 (1−진행)²로 줄여 끝을 부드럽게 한다(vfxTiming.shakeIntensity·shakeDecay).
- **왜**: Phaser 흔들림 변위는 세기×축×zoom이고, 카메라 행렬이 zoom을 한 번 더 곱한 뒤 캔버스 표시 배율(scale.zoom)이 곱해진다. 세기를 비율 상수로 고정하면 칸 맞춤 배율·DPR에 따라 실제 흔들림이 몇 배씩 달라진다.
- **검사**: 수동 확인
- **태그**: `phaser`, `ui`
- **근거**: [src/game/r6/vfxTiming.ts](../../src/game/r6/vfxTiming.ts)
