import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOWER_IDS } from '../../src/contracts/balance';
import { R6_TOWERS } from '../../src/contracts/balanceV2';
import { AudioPrng, DeterministicVariationPicker } from '../../src/ui/audio/prng';
import { resolveSpriteClip, type SfxSpriteManifest } from '../../src/ui/audio/sfxSprite';

const ROOT = path.resolve(__dirname, '../..');
const SPRITE_DIR = path.join(ROOT, 'public/assets/audio');

describe('오디오 스프라이트 및 저장소 위생 감사(WP-AU-04)', () => {
  it('sfx-sprite.{webm,m4a,json}이 존재하고 용량 예산(단일 <= 400KB)을 만족한다', () => {
    for (const file of ['sfx-sprite.webm', 'sfx-sprite.m4a', 'sfx-sprite.json']) {
      const full = path.join(SPRITE_DIR, file);
      expect(existsSync(full), `${file} 없음`).toBe(true);
      expect(statSync(full).size).toBeLessThanOrEqual(400 * 1024);
    }
  });

  it('sfx-sprite.json의 111클립이 유효하며 코드의 모든 R6/v1/퀴즈/UI/전략/보스 SFX가 누락 없이 매핑된다', () => {
    const manifest = JSON.parse(readFileSync(path.join(SPRITE_DIR, 'sfx-sprite.json'), 'utf8')) as SfxSpriteManifest;
    const keys = Object.keys(manifest.clips);
    expect(keys).toHaveLength(111);

    const picker = new DeterministicVariationPicker(new AudioPrng(999));

    // R6 6종 × 4단계
    for (const t of R6_TOWERS) {
      for (let w = 0; w < 4; w++) {
        const res = resolveSpriteClip(`fire.${t}`, picker, { weaponIdx: w });
        expect(manifest.clips[res.clipId], `누락: ${res.clipId}`).toBeDefined();
      }
    }

    // v1 20종
    for (const t of TOWER_IDS) {
      const res = resolveSpriteClip(`fire.${t}`, picker, { isR6: false });
      expect(manifest.clips[res.clipId], `v1 누락: ${res.clipId}`).toBeDefined();
    }

    // 퀴즈 6연속·버닝 2단·전략·보스·UI·결과 전수
    for (let s = 1; s <= 6; s++) {
      expect(manifest.clips[resolveSpriteClip('correct', picker, { correctStreak: s }).clipId]).toBeDefined();
    }
    for (const streak of [3, 6]) {
      expect(manifest.clips[resolveSpriteClip('burning', picker, { correctStreak: streak }).clipId]).toBeDefined();
    }
    for (const sfx of [
      'wrong', 'skipped', 'wave', 'milestone', 'towerUnlocked',
      'impact.shell', 'impact.aftershock', 'impact.zone',
      'kill', 'kill.elite', 'kill.boss', 'leak',
      'tower.build', 'tower.upgrade', 'tower.sell', 'tower.undo', 'relic.pick',
      'boss.skill.stance', 'boss.skill.ward', 'boss.skill.mend', 'boss.skill.escort',
      'ui.tap', 'ui.toggle.on', 'ui.toggle.off', 'ui.sheet.open', 'ui.sheet.close',
      'ui.page', 'ui.card.known', 'ui.blocked',
      'result.clear', 'result.newBest', 'result.defeat',
    ]) {
      const res = resolveSpriteClip(sfx, picker);
      expect(manifest.clips[res.clipId], `SFX 누락: ${sfx} -> ${res.clipId}`).toBeDefined();
    }
    expect(manifest.clips[resolveSpriteClip('towerStage', picker, { weaponPromoted: false }).clipId]).toBeDefined();
    expect(manifest.clips[resolveSpriteClip('towerStage', picker, { weaponPromoted: true }).clipId]).toBeDefined();
  });

  it('audit-audio.mjs 기본 검사를 통과한다', () => {
    const out = execFileSync('node', ['tools/audio/audit-audio.mjs'], { cwd: ROOT, encoding: 'utf8' });
    expect(out).toContain('[audio:audit] PASS');
  });
});
