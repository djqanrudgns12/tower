import { mkdirSync, writeFileSync } from 'node:fs';
import type Phaser from 'phaser';
import type * as Sessions from '../../src/application/balanceSession';
import type * as Qa from '../../src/application/qaRun';
import type * as Content from '../../src/content';
import { ENTITY_IDS, SPECIES, TIERS, type Lineage } from '../../src/contracts/balanceV2';
import type * as Run from '../../src/domain/run';
import type { BattleScene } from '../../src/game/BattleScene';
import type * as Field from '../../src/game/battlefieldGame';
import type * as Bridge from '../../src/game/bridge';
import projection from '../../src/game/r6/mapProjection.json' with { type: 'json' };
import type * as Monsters from '../../src/game/r6/monsters3d';
import { expect, test } from './tower-browser';

const families: Lineage[] = ['runner', 'special', 'infantry', 'armored', 'boss'];
const out = 'test-results/scale-lineup/' + (process.env.R6_SCALE_BEFORE === '1' ? 'before' : 'after');

// 재생성은 같은 시험의 출력 monsterScale.json을 검토한 뒤 src/game/r6/에 복사한다.
// rawMass는 시트 자체의 √면적(world px), maxHeight·maxRadius는 여백까지 포함한 4방향 보행 전체의 보수적 한계다.
interface Measurement {
  id: string;
  faction: string;
  family: Lineage;
  tier: number;
  rawMass: number;
  maxHeight: number;
  maxRadius: number;
}

function makeScaleTable(rows: Measurement[], cell: number) {
  const ratio = { infantry: 1, runner: 0.9, special: 0.95, armored: 1.2 };
  const target = (r: Measurement) => r.family === 'boss'
    ? 1.55 + 0.1 * (r.tier - 1) : (0.85 + 0.05 * (r.tier - 1)) * ratio[r.family];
  // 원화 비율을 보존하면 '체급 1.85칸'과 '키 2칸'을 동시에 채울 수 없다(요정 t4는 3.72칸).
  // 종족마다 가장 제한적인 대장 단계에 맞춰 네 단계를 같이 줄인다. 그래야 t4만 작아지지 않는다.
  const limits = new Map<string, number>();
  for (const r of rows) {
    if (r.family !== 'boss') continue;
    const limit = r.rawMass / (target(r) * Math.max(r.maxHeight / 2, r.maxRadius));
    limits.set(r.faction, Math.min(limits.get(r.faction) ?? 1, limit));
  }
  // 가장 좁은 상한도 공통 목표의 92% 이상이 되는 최대 환산율(현재 0.58). 아래로 버려 상한을 지킨다.
  const factor = Math.min(1, Math.floor(Math.min(...limits.values()) / 0.92 * 100) / 100);
  return Object.fromEntries(rows.map(r => {
    const k = r.family === 'boss' ? Math.min(factor, limits.get(r.faction)!) : factor;
    return [r.id, Math.floor(cell * target(r) * k / r.rawMass * 1e5) / 1e5];
  }));
}

test.use({ deviceScaleFactor: 1, trace: 'off' });

test('R6 평지 정렬 · 100종 걷기 첫 프레임의 정면·측면 체급과 대장 보행 범위', async ({ page }) => {
  await page.route(/\/\?qaRun=1$/, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html lang="ko"><title>몬스터 체급 검사</title><div id="field" style="width:960px;height:576px"></div></html>',
  }));
  await page.goto('/?qaRun=1');
  const data = await page.evaluate(async ({ urls, ids, families, species, cell }) => {
    const [content, sessions, run, qa, bridges, field, monsters] = await Promise.all([
      import(urls.content) as Promise<typeof Content>, import(urls.sessions) as Promise<typeof Sessions>,
      import(urls.run) as Promise<typeof Run>, import(urls.qa) as Promise<typeof Qa>,
      import(urls.bridge) as Promise<typeof Bridge>, import(urls.field) as Promise<typeof Field>,
      import(urls.monsters) as Promise<typeof Monsters>,
    ]);
    await content.loadGradeContent(3);
    const session = sessions.localBalanceSession('2.0.0', 3, 'Normal', {
      runId: 'qa-r6-scale', playerId: 'qa', nickname: '체급 검사', seed: 1,
      rankingEligibility: 'personal', createdAt: '2026-11-25T00:00:00.000Z',
    });
    if (session.version !== '2.0.0') throw Error('R6 전장 필요');
    const { state, ctx } = session;
    state.phase = 'BUILD';
    state.wave = 15;
    state.completedWave = 14;
    if (!run.applyCommand(ctx, state, { type: 'startBattle' }).ok) throw Error('전투 시작 실패');
    while (!state.enemies.length) run.advanceTick(ctx, state);
    state.battle!.spawnIndex = state.battle!.spawnList.length;
    const template = state.enemies[0]!;
    const zoom = 2;
    const tile = 156 * zoom;
    const pivot = 120 * zoom;
    function canvas(w: number, h: number) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c.getContext('2d', { willReadFrequently: true })!;
    }
    const sample = canvas(tile, tile);
    const boards = { s: canvas(tile * 20, tile * 5), e: canvas(tile * 20, tile * 5) };
    function measure(w: number, h: number, pixelsPerUnit: number) {
      const rgba = sample.getImageData(0, 0, w, h).data;
      let area = 0, left = w, right = 0, top = h, bottom = 0;
      for (let i = 0; i < w * h; i++) {
        if (rgba[i * 4 + 3]! < 128) continue;
        const px = i % w, py = Math.floor(i / w);
        left = Math.min(left, px);
        right = Math.max(right, px);
        top = Math.min(top, py);
        bottom = Math.max(bottom, py);
        area++;
      }
      if (!area || (w === tile && (!left || !top || right === w - 1 || bottom === h - 1))) throw Error('실루엣이 비었거나 잘렸습니다.');
      return { width: (right - left + 1) / pixelsPerUnit, height: (bottom - top + 1) / pixelsPerUnit, area: area / pixelsPerUnit ** 2 };
    }

    const rows = [];
    // 한 번에 한 종족만 띄워 실제 웨이브의 적재 예산을 지킨다. 시계는 정지한 채 실전 스프라이트의 배율·원점을 쓴다.
    for (const [group, faction] of species.entries()) {
      state.enemies = ids.filter(id => id.startsWith(faction + '-')).map((entityId, i) => {
        const { kind, flying, tier } = ctx.balance.r6!.entities[entityId];
        return {
          ...template, entityId, faction, id: 1000 + i, progress: 2500 + i * 300, derived: false,
          kind, flying, bossTier: kind === 'boss' ? tier : null, hp: Math.ceil(template.maxHp / 2),
        };
      });
      sessionStorage.setItem(qa.QA_RUN_KEY, JSON.stringify(state));
      const controller = await qa.qaRunFromLocation();
      if (!controller) throw Error('QA 장면 불러오기 실패');
      const bridge = new bridges.FieldBridgeHandle(controller);
      bridge.update({ reducedMotion: true });
      const game = await new Promise<Phaser.Game>(resolve =>
        field.startBattlefield(document.getElementById('field')!, bridge, new AbortController().signal, resolve));
      const sprite = (id: number) => game.scene.getScene('battle')?.children.getByName('r6:enemy:' + id) as Phaser.GameObjects.Image;
      const deadline = performance.now() + 20_000;
      while (state.enemies.some(e => !sprite(e.id)?.texture?.key.startsWith('r6.m3d.'))) {
        if (performance.now() > deadline) throw Error(faction + ' 시트 적재 실패');
        await new Promise(requestAnimationFrame);
      }
      const scene = game.scene.getScene('battle') as BattleScene;
      for (const enemy of state.enemies) {
        const id = enemy.entityId!;
        const { lineage: family, tier } = ctx.balance.r6!.entities[id];
        const image = sprite(enemy.id);
        const meta = monsters.monster3dMeta(id)!;
        if (!image.texture.key.endsWith('.lo') || image.scaleX !== image.scaleY) throw Error(id + ' 저밀도 등배율 필요');
        const scale = image.scaleY * meta.lo.texelPerWorld;
        const view = scene['enemyLayer']['enemies'].get(enemy.id)!;
        const { bounds, shadow, m3d, lift } = view;
        if (!bounds || !shadow?.visible || !m3d) throw Error(id + ' 몸·그림자·가림 영역 누락');
        if (Math.abs(image.y - m3d.headTop - meta.bodyHeight * scale) > 0.01 ||
            bounds.top !== m3d.headTop || Math.abs(bounds.right - bounds.left - 2 * meta.bodyHalfWidth * scale) > 0.01 ||
            Math.abs(image.y + lift - bounds.footY) > 0.01 || Math.abs(shadow.y - bounds.footY) > 2 ||
            (!lift && Math.abs(shadow.displayWidth - meta.bodyHalfWidth * scale * 2.4) > 0.01)) {
          throw Error(id + ' 체력바 기준점·가림 영역·발 위치·그림자 불일치');
        }
        const frames = image.texture.getFrameNames().filter(k => k.startsWith('walk.')).map(k => image.texture.get(k));
        const maxHeight = Math.max(...frames.map(f => f.cutHeight)) / meta.lo.texelPerWorld;
        const maxRadius = Math.max(...frames.map(f => Math.max(image.displayOriginX - f.x,
          f.x + f.cutWidth - image.displayOriginX))) / meta.lo.texelPerWorld;
        function draw(dir: 's' | 'e') {
          const f = image.texture.get(monsters.monster3dFrameName('walk', dir, 0));
          const source = f.source.image as HTMLImageElement;
          sample.clearRect(0, 0, tile, tile);
          sample.drawImage(source, f.cutX, f.cutY, f.cutWidth, f.cutHeight, 0, 0, f.cutWidth, f.cutHeight);
          const raw = measure(f.cutWidth, f.cutHeight, meta.lo.texelPerWorld);
          sample.clearRect(0, 0, tile, tile);
          const k = zoom * image.scaleY;
          sample.drawImage(source, f.cutX, f.cutY, f.cutWidth, f.cutHeight,
            tile / 2 + (f.x - image.displayOriginX) * k, pivot + (f.y - image.displayOriginY) * k, f.cutWidth * k, f.cutHeight * k);
          const screen = measure(tile, tile, cell * zoom);
          const board = boards[dir], x = (group * 4 + tier - 1) * tile, y = families.indexOf(family) * tile;
          board.fillStyle = group % 2 ? '#c3cbb6' : '#d1d7c7';
          board.fillRect(x, y, tile, tile);
          board.fillStyle = '#8a9584';
          board.fillRect(x, y + pivot, tile, 2);
          board.drawImage(sample.canvas, x, y);
          board.fillStyle = '#253930';
          board.font = '20px sans-serif';
          board.textAlign = 'center';
          board.fillText(id, x + tile / 2, y + tile - 10);
          return { rawAreaWorld: raw.area, ...screen };
        }
        const front = draw('s'), side = draw('e');
        const mass = (Math.sqrt(front.area) + Math.sqrt(side.area)) / 2;
        const rawMass = (Math.sqrt(front.rawAreaWorld) + Math.sqrt(side.rawAreaWorld)) / 2;
        rows.push({ id, faction, family, tier, front, side, scale, mass, rawMass, maxHeight, maxRadius,
          heightCells: maxHeight * scale / cell, intrusionCells: Math.max(0, maxRadius * scale / cell - 0.5) });
      }
      game.destroy(true);
      await new Promise(requestAnimationFrame);
    }
    document.body.replaceChildren(boards.s.canvas, boards.e.canvas);
    return rows;
  }, { ids: ENTITY_IDS, families, species: SPECIES, cell: projection.pixelsPerCell, urls: {
    content: '/src/content/index.ts', sessions: '/src/application/balanceSession.ts', run: '/src/domain/run.ts',
    qa: '/src/application/qaRun.ts', bridge: '/src/game/bridge.ts', field: '/src/game/battlefieldGame.ts',
    monsters: '/src/game/r6/monsters3d.ts',
  } });

  mkdirSync(out, { recursive: true });
  const groups = families.flatMap(family => TIERS.map(tier => {
    const values = data.filter(r => r.family === family && r.tier === tier).map(r => r.mass);
    const min = Math.min(...values), max = Math.max(...values);
    return { family, tier, min, max, ratio: max / min, mean: values.reduce((a, b) => a + b, 0) / values.length };
  }));
  writeFileSync(out + '/measurements.json', JSON.stringify({ groups, data }, null, 2));
  for (const [i, dir] of ['front', 'side'].entries()) {
    const png = await page.locator('canvas').nth(i).evaluate(c => (c as HTMLCanvasElement).toDataURL().split(',')[1]!);
    writeFileSync(out + '/' + dir + '.png', Buffer.from(png, 'base64'));
  }
  expect(data).toHaveLength(100);
  const table = makeScaleTable(data, projection.pixelsPerCell);
  writeFileSync(out + '/monsterScale.json', JSON.stringify(table, null, 2) + '\n');
  for (const group of groups) {
    const infantry = groups.find(g => g.family === 'infantry' && g.tier === group.tier)!;
    if (group.family === 'boss') {
      expect(group.mean / infantry.mean).toBeGreaterThan(1.75);
      expect(group.mean / infantry.mean).toBeLessThan(1.86);
    } else {
      const ratio = { infantry: 1, runner: 0.9, special: 0.95, armored: 1.2 };
      expect(Math.abs(group.mean / infantry.mean - ratio[group.family])).toBeLessThan(0.015);
    }
  }
  for (const row of data) {
    expect(row.scale, row.id).toBeCloseTo(table[row.id]!, 6);
    const group = groups.find(g => g.family === row.family && g.tier === row.tier)!;
    expect(Math.abs(row.mass / group.mean - 1), row.id).toBeLessThanOrEqual(0.08);
    if (row.family === 'boss') {
      expect(row.heightCells, row.id).toBeLessThanOrEqual(2);
      expect(row.intrusionCells, row.id).toBeLessThanOrEqual(0.5);
    }
    if (row.tier > 1) {
      const prev = data.find(r => r.faction === row.faction && r.family === row.family && r.tier === row.tier - 1)!;
      expect(row.mass / prev.mass, row.id).toBeGreaterThan(1.03);
      expect(row.mass / prev.mass, row.id).toBeLessThan(1.08);
    }
  }
});
