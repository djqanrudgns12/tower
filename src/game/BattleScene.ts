import Phaser from 'phaser';
import { assetManifestSchema } from '../contracts/assetManifest';
import { ENEMY_KINDS, TOWER_IDS } from '../contracts/balance';
import { SPECIES, type Species } from '../contracts/balanceV2';
import { MAPS } from '../content';
import type { DomainEvent } from '../domain/events';
import { positionAt } from '../domain/geometry';
import { previewR6Wave } from '../domain/r6Mixer';
import { drawSprites } from './art';
import { applyManifest, ASSETS, CELL_PX, entriesForMap, WORLD_H, WORLD_W } from './assets';
import type { FieldBridge } from './bridge';
import { AmbientLayer } from './layers/AmbientLayer';
import { EffectLayer } from './layers/EffectLayer';
import { EnemyLayer } from './layers/EnemyLayer';
import { GroundLayer } from './layers/GroundLayer';
import { InputLayer, selectedCell } from './layers/InputLayer';
import { bossCue, spawnIntros, SPLIT_LABEL_RAISE_CELLS } from './layers/cues';
import { DEPTH, fieldPosition, type LayerContext } from './layers/shared';
import { TowerLayer } from './layers/TowerLayer';
import { battlefieldDensity } from './quality';
import { R6BattleAssets, R6_GROUND_KEY } from './r6/BattleAssets';
import { evolutionAt, isR6Tower } from '../domain/r6Towers';
import { resolveRunGrade } from './r6/mapPhase';
import { isR6Battlefield } from './r6/manifest';
import { projectField, r6Overview, R6_MAP_SCALE } from './r6/mapProjection';
import { r6BiomeAmbientKind, towerAmbientTint } from './r6/vfxTiming';
import { isBattlePerfEnabled, recordBattleFrame, recordBattleSection } from './perfProbe';

const SPECIES_SET: ReadonlySet<string> = new Set<string>(SPECIES);

/**
 * 전장 장면: 층(지면·타워·적·효과·입력/선택 표시)을 만들고 카메라·미니맵과 사건 전달만 맡는다.
 * 도메인 상태를 읽기만 하고 판정·보상을 만들지 않는다(PRD §11.4, §13.2).
 */
export class BattleScene extends Phaser.Scene {
  private bridge!: FieldBridge;
  private layerContext!: LayerContext;
  private ground!: GroundLayer;
  private towerLayer!: TowerLayer;
  private ambient: AmbientLayer | null = null;
  private r6Assets: R6BattleAssets | null = null;
  private enemyLayer!: EnemyLayer;
  private effects!: EffectLayer;
  private inputLayer!: InputLayer;
  private miniCam: Phaser.Cameras.Scene2D.Camera | null = null;
  private miniFrame!: Phaser.GameObjects.Graphics;
  private offEvents: (() => void) | null = null;
  private cssCell = 0;
  private canvasDensityLimit = 2;
  private camValid = false;
  private lastCamX10 = 0;
  private lastCamY10 = 0;
  private lastCamW10 = 0;
  private lastCamH10 = 0;
  private miniFrameValid = false;
  private lastMiniX = 0;
  private lastMiniY = 0;
  private lastMiniW = 0;
  private lastMiniH = 0;
  private layoutValid = false;
  private lastLayoutW = 0;
  private lastLayoutH = 0;
  private lastLayoutZoom = 0;
  private lastLayoutSelId: string | null = null;
  private lastLightTheme = true;
  private cachedGrade: 3 | 4 | 5 | 6 = 3;
  private cachedAmbientKind: ReturnType<typeof r6BiomeAmbientKind> = 'meadow';
  private cachedAmbientTint: number | undefined = undefined;
  private readonly activeSpecies = new Set<Species>();
  private readonly enemyPosLookup = (id: number) => this.enemyLayer.enemyPosOf(id);
  private readonly enemyProgressLookup = (id: number, a: number) => this.enemyLayer.progressOf(id, a);
  private readonly enemyLiftLookup = (id: number) => this.enemyLayer.liftOf(id);
  private readonly towerLiftLookup = (id: number) => this.towerLayer.weaponLift(id);
  private readonly towerMuzzleLookup = (id: number, out: { x: number; y: number }, barrel = 0) =>
    this.towerLayer.muzzleWorldPos(id, out, barrel);

  constructor() { super('battle'); }

  init(data: { bridge: FieldBridge }) { this.bridge = data.bridge; }

  /**
   * 인수된 원화(public/assets/manifest.json의 integrated_pass)가 있으면 같은 ID로 먼저 싣는다. 없으면 임시 그림.
   * 지금 맵의 재료와 공용 그림만 받고 다른 맵 재료는 받지 않는다(맵 id는 전투 제어기의 판 정보, `?previewMap`·`?qaRun`도 같다).
   */
  preload() {
    const { ctx } = this.bridge.controller;
    const mapId = ctx.map.id;
    if (isR6Battlefield(ctx)) {
      // 고해상도 시트는 화면 밀도로만 고른다. 화질 단계(프레임 저하)로 192px 시트에 떨어뜨리면 타워가 2배 확대돼 흐려진다.
      this.r6Assets = new R6BattleAssets(this, () => window.devicePixelRatio > 4 / 3, Phaser.Loader.FileTypes.SpriteSheetFile);
      this.r6Assets.preload(mapId, this.bridge.controller.state.owned, resolveRunGrade(this.bridge.controller), this.bridge.lightTheme);
      return;
    }
    this.load.json('asset-manifest', 'assets/manifest.json');
    this.load.once('filecomplete-json-asset-manifest', (_key: string, _type: string, data: unknown) => {
      const parsed = assetManifestSchema.safeParse(data);
      if (!parsed.success) return;
      for (const a of entriesForMap(applyManifest(parsed.data), mapId, MAPS.map(m => m.id))) this.load.image(a.id, `assets/${a.file}`);
    });
    // 종족 특성 배지: 화면의 원화 특성 아이콘과 같은 그림(R4 B3). 실패하면 배지를 그리지 않는다(loaderror 무시).
    for (const key of Object.values(ASSETS.traitBadge)) this.load.image(key, `assets/ui/${key.slice('badge.'.length)}.webp`);
    this.load.on('loaderror', () => undefined);
  }

  create() {
    // 첫 지형이 끊겨도 같은 투영 좌표계에서 길·설치대·적을 표시해야 복구 뒤 자리가 안 바뀐다.
    if (this.r6Assets && this.bridge.controller.ctx.map.id === 'garden_u' && !this.textures.exists(R6_GROUND_KEY)) {
      const ground = this.textures.createCanvas(R6_GROUND_KEY, r6Overview.width, r6Overview.height)!;
      const pen = ground.context;
      pen.fillStyle = this.bridge.lightTheme ? '#667f58' : '#303f48';
      pen.fillRect(0, 0, r6Overview.width, r6Overview.height);
      pen.strokeStyle = this.bridge.lightTheme ? '#c7ac7b' : '#736557';
      pen.lineWidth = CELL_PX * R6_MAP_SCALE * 0.8;
      pen.lineJoin = pen.lineCap = 'round';
      pen.beginPath();
      for (const [x, y] of this.bridge.controller.ctx.map.pathCells) {
        const p = projectField((x + 0.5) * CELL_PX, (y + 0.5) * CELL_PX);
        pen.lineTo(p.x - r6Overview.x, p.y - r6Overview.y);
      }
      pen.stroke();
      ground.refresh();
      this.r6Assets.retryMissingGround();
    }
    const c: LayerContext = {
      scene: this, bridge: this.bridge,
      projected: Boolean(this.r6Assets && this.bridge.controller.ctx.map.id === 'garden_u' && this.textures.exists(R6_GROUND_KEY)),
    };
    this.layerContext = c;
    this.lastLightTheme = this.bridge.lightTheme;
    this.cachedGrade = resolveRunGrade(this.bridge.controller);
    this.cachedAmbientKind = r6BiomeAmbientKind(this.bridge.controller.ctx.map.id, this.cachedGrade);
    this.cachedAmbientTint = this.r6Assets ? towerAmbientTint(this.cachedAmbientKind, this.lastLightTheme) : undefined;
    this.ground = new GroundLayer(c, this.r6Assets);
    this.ground.bake();
    drawSprites(this);
    this.publishIcons();
    this.ground.build();
    this.inputLayer = new InputLayer(c, p => Boolean(this.miniCam?.visible && p.x >= this.miniCam.x && p.y <= this.miniCam.y + this.miniCam.height));
    this.enemyLayer = new EnemyLayer(c, this.r6Assets);
    this.effects = new EffectLayer(c, Boolean(this.r6Assets));
    this.towerLayer = new TowerLayer(c, this.r6Assets, this.effects.combatVfx);
    if (!this.r6Assets || c.projected) this.ambient = new AmbientLayer(c);
    this.miniFrame = this.add.graphics().setDepth(DEPTH.ui + 1);
    this.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H).setRoundPixels(false);
    this.cameras.main.ignore(this.miniFrame);
    this.inputLayer.listen();
    this.offEvents = this.bridge.controller.onEvents(this.onEvents);
    const cleanup = () => {
      this.offEvents?.();
      this.r6Assets?.shutdown();
      this.events.off(Phaser.Scenes.Events.DESTROY, cleanup);
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
    this.resizeToHost();
    this.r6Assets?.prepareWave(this.bridge.controller.ctx, this.bridge.controller.state);
    this.warmTowerStages();
    this.ground.applyMood(true);
  }

  private warmTowerStages() {
    if (!this.r6Assets) return;
    const { state } = this.bridge.controller;
    const reduced = this.bridge.reducedMotion;
    for (const tower of state.towers) {
      if (!isR6Tower(tower.type)) continue;
      const curStage = evolutionAt(tower.level).stage;
      this.r6Assets.prepareTowerStage(tower.type, curStage, reduced);
    }
  }

  private publishIcons() {
    const icons: Record<string, string> = {};
    for (const id of TOWER_IDS) for (const key of [`tower.${id}`, `tower.${id}.weapon`]) if (this.textures.exists(key)) icons[key] = this.textures.getBase64(key);
    // 준비판의 다음 웨이브 미리보기·웨이브 띠의 대장 초상화도 전장과 같은 그림을 쓴다.
    for (const kind of ENEMY_KINDS) { const key = `enemy.${kind}.0`; if (this.textures.exists(key)) icons[key] = this.textures.getBase64(key); }
    this.r6Assets?.addTowerIcons(icons);
    this.bridge.onIcons?.(icons);
  }

  private canvasDensity() {
    const level = this.bridge.controller.renderQuality.current;
    return level <= 1 && this.canvasDensityLimit > 2
      ? Math.min(this.canvasDensityLimit, window.devicePixelRatio || 1)
      : battlefieldDensity(level);
  }

  /** 표시 크기는 유지하고 캔버스 내부 픽셀과 카메라를 함께 맞춘다. */
  resizeToHost(cssWidth?: number, cssHeight?: number) {
    const host = this.game.canvas.parentElement;
    const w = cssWidth ?? host?.clientWidth;
    const h = cssHeight ?? host?.clientHeight;
    if (w && h) {
      // R6만 고밀도 화면에서 CSS 확대 없이 그린다. 한 변은 GPU 한도, 면적은 1280×800 DPR3까지.
      // 낮은 화질 단계나 작은 GPU에서는 기존 배율을 그대로 쓴다.
      if (this.r6Assets) {
        const limit = (this.renderer as Phaser.Renderer.WebGL.WebGLRenderer).getMaxTextureSize();
        this.canvasDensityLimit = Math.max(2, Math.min(3, limit / Math.max(w, h), Math.sqrt(3840 * 2400 / (w * h))));
      }
      const zoom = 1 / this.canvasDensity();
      const width = Math.max(1, Math.round(w / zoom));
      const height = Math.max(1, Math.round(h / zoom));
      if (this.scale.width !== width || this.scale.height !== height) this.scale.resize(width, height);
      if (this.scale.zoom !== zoom) this.scale.setZoom(zoom);
    }
    this.layout();
  }

  layout() {
    const cam = this.cameras.main;
    const w = this.scale.width, h = this.scale.height;
    const sel = this.bridge.magnify ? selectedCell(this.bridge) : null;
    const selId = sel?.id ?? null;
    if (
      this.layoutValid
      && this.lastLayoutW === w
      && this.lastLayoutH === h
      && this.lastLayoutZoom === this.scale.zoom
      && this.lastLayoutSelId === selId
    ) return;
    this.layoutValid = true;
    this.lastLayoutW = w;
    this.lastLayoutH = h;
    this.lastLayoutZoom = this.scale.zoom;
    this.lastLayoutSelId = selId;
    cam.setViewport(0, 0, w, h);
    const frame = this.layerContext.projected ? r6Overview : { x: 0, y: 0, width: WORLD_W, height: WORLD_H };
    const fit = Math.min(w / frame.width, h / frame.height);
    this.cssCell = fit * CELL_PX * (this.layerContext.projected ? R6_MAP_SCALE : 1) * this.scale.zoom;
    // 전체보기 기준 물리 px/world(캔버스 px = 물리 px). 지형 원본 단계(1x/2x/3x)를 여기에 맞춘다.
    const quality = this.bridge.controller.renderQuality.current;
    const light = quality === 3;
    this.r6Assets?.setQuality(quality);
    this.r6Assets?.setTerrainDemand(light ? Math.min(fit, 2.8) : fit);
    if (sel) {
      const factor = Math.max(1, 48 / Math.max(1, this.cssCell));
      cam.setZoom(fit * factor);
      const x = (sel.x + 0.5) * CELL_PX, y = (sel.y + 0.5) * CELL_PX;
      const point = this.layerContext.projected ? projectField(x, y) : { x, y };
      cam.centerOn(point.x, point.y);
      this.showMini(w, frame);
    } else {
      cam.setZoom(fit);
      cam.centerOn(frame.x + frame.width / 2, frame.y + frame.height / 2);
      this.hideMini();
    }
  }

  private showMini(canvasW: number, frame: { x: number; y: number; width: number; height: number }) {
    const dpr = 1 / this.scale.zoom;
    const mw = Math.round(90 * dpr), mh = Math.round(54 * dpr), pad = Math.round(6 * dpr);
    if (!this.miniCam) {
      this.miniCam = this.cameras.add(canvasW - mw - pad, pad, mw, mh).setBounds(0, 0, WORLD_W, WORLD_H);
      this.miniCam.setBackgroundColor('rgba(58,41,30,0.85)');
      this.miniCam.ignore([this.enemyLayer.hpBars, this.effects.callouts]);
    }
    const fit = Math.min(mw / frame.width, mh / frame.height);
    this.miniCam.setViewport(canvasW - mw - pad, pad, mw, mh).setZoom(fit)
      .centerOn(frame.x + frame.width / 2, frame.y + frame.height / 2);
    this.miniCam.setVisible(true);
  }

  private hideMini() {
    this.miniCam?.setVisible(false);
    if (this.miniFrameValid) {
      this.miniFrame.clear();
      this.miniFrameValid = false;
    }
  }

  private onEvents = (events: DomainEvent[]) => {
    if (!this.sys.isActive()) return;
    const { balance, path } = this.bridge.controller.ctx;
    const state = this.bridge.controller.state;
    // 분열 파생체·호위병은 처음 그릴 때 등장 연출을 한다(cues.spawnIntros).
    const intros = spawnIntros(balance, events);
    if (intros.length) this.enemyLayer.expectIntros(intros);
    for (const e of events) {
      if (e.type === 'hit') {
        this.enemyLayer.onHit(e.enemyId, e.towerType);
        this.effects.onHit(e, this.enemyLiftLookup(e.enemyId));
      } else if (e.type === 'kill') {
        this.enemyLayer.onKill(e.enemyId);
        const splits = Boolean(balance.enemies[e.kind].split);
        this.effects.onKill(e, splits ? CELL_PX * SPLIT_LABEL_RAISE_CELLS : 0);
        if (splits) this.effects.onSplit(e.x, e.y);
      } else if (e.type === 'bossSkill') {
        this.enemyLayer.onBossSkill(e.enemyId);
        const boss = state.enemies.find(x => x.id === e.enemyId);
        const cue = bossCue(balance, boss, e.skill);
        if (cue && boss) {
          const world = (progress: number) => { const p = positionAt(path, progress); return fieldPosition(this.layerContext, p.x, p.y); };
          // 호위병이 나타날 자리(같은 묶음에서 생긴 파생체). 대장 옆 먼지 구름을 그 자리에 피운다.
          const spots = cue.kind === 'dust' ? intros.flatMap(i => {
            const escort = i.style === 'escort' ? state.enemies.find(x => x.id === i.enemyId) : undefined;
            return escort ? [world(escort.progress)] : [];
          }) : [];
          this.effects.onBossSkill(cue, this.enemyLayer.placeOf(boss.id) ?? world(boss.progress), spots);
        }
      } else if (e.type === 'fire') {
        this.towerLayer.onFire(e);
      } else if (e.type === 'strike') {
        this.towerLayer.onStrike(e);
        this.effects.onStrike(e, this.towerLayer.weaponLift(e.towerId), this.enemyLiftLookup, this.towerLayer.weaponOffset(e.towerId), this.towerMuzzleLookup);
      } else if (e.type === 'towerStage') {
        const tower = state.towers.find(t => t.id === e.towerId);
        if (tower && isR6Tower(tower.type)) {
          this.r6Assets?.prepareTowerStage(tower.type, evolutionAt(tower.level).stage, this.bridge.reducedMotion);
        }
      } else if (e.type === 'towerUnlocked' && isR6Tower(e.tower)) {
        this.r6Assets?.towerUnlocked(e.tower, () => this.publishIcons());
      } else if (e.type === 'hazardPlaced') {
        this.effects.onHazardPlaced(e);
      } else if (e.type === 'hazardTriggered') {
        this.effects.onHazardTriggered(e);
      } else if (e.type === 'burn') {
        const at = this.enemyLayer.spriteAt(e.enemyId);
        if (at) this.effects.onBurn(at);
      } else if (e.type === 'leak') {
        this.effects.onLeak(e);
      } else if (e.type === 'phase') {
        if (e.phase === 'PREP_QUIZ') {
          this.ground.applyMood(false);
          if (this.r6Assets && this.bridge.controller.ctx.balance.r6 && state.wave >= 1) {
            const activeSpecies = this.activeSpecies;
            activeSpecies.clear();
            for (const live of state.enemies) {
              if (!live.alive) continue;
              if (SPECIES_SET.has(live.faction)) activeSpecies.add(live.faction as Species);
            }
            for (const next of previewR6Wave(this.bridge.controller.ctx.balance.r6.rules, this.bridge.controller.ctx.map.id, state.config.seed, state.wave)) {
              activeSpecies.add(next.species);
            }
            this.r6Assets.evictUnusedSpecies(activeSpecies, 3, sp => this.enemyLayer.evictSpecies(sp));
          }
        }
        if (e.phase === 'PREP_QUIZ' || e.phase === 'BATTLE') this.r6Assets?.prepareWave(this.bridge.controller.ctx, state);
        if (e.phase === 'PREP_QUIZ' || e.phase === 'BUILD') this.warmTowerStages();
      }
    }
  };

  override update(time: number, delta: number) {
    const perfOn = import.meta.env.DEV && isBattlePerfEnabled();
    const tFrame = perfOn ? performance.now() : 0;
    let t0 = tFrame;

    const { controller } = this.bridge;
    this.r6Assets?.setQuality(controller.renderQuality.current);
    if (this.scale.zoom !== 1 / this.canvasDensity()) this.resizeToHost();
    const themeChanged = this.bridge.lightTheme !== this.lastLightTheme;
    if (themeChanged) {
      this.lastLightTheme = this.bridge.lightTheme;
      this.cachedAmbientTint = this.r6Assets ? towerAmbientTint(this.cachedAmbientKind, this.lastLightTheme) : undefined;
    }
    if (this.layerContext.projected && this.r6Assets && (themeChanged || this.r6Assets.terrainDensityChanged())) {
      const grade = this.cachedGrade;
      this.r6Assets.swapMapTheme(grade, this.lastLightTheme, (key, padKey, gateBackKey, gateFrontKey, gateTier) =>
        this.ground.setGroundTexture(key, grade, this.lastLightTheme, padKey, gateBackKey, gateFrontKey, gateTier));
    }
    if (perfOn) { const t1 = performance.now(); recordBattleSection('themeAndResize', t1 - t0); t0 = t1; }

    const s = controller.state;
    const alpha = controller.alpha;
    this.r6Assets?.updateModels(this.enemyLayer.usesModel);
    if (perfOn) { const t1 = performance.now(); recordBattleSection('updateModels', t1 - t0); t0 = t1; }

    this.enemyLayer.advance(s);
    if (perfOn) { const t1 = performance.now(); recordBattleSection('enemyAdvance', t1 - t0); t0 = t1; }

    this.enemyLayer.sync(s, time, alpha, delta);
    if (perfOn) { const t1 = performance.now(); recordBattleSection('enemySync', t1 - t0); t0 = t1; }

    this.towerLayer.sync(s, time, delta, this.enemyPosLookup, this.cachedAmbientTint);
    if (perfOn) { const t1 = performance.now(); recordBattleSection('towerSync', t1 - t0); t0 = t1; }

    this.ambient?.update(delta, controller.renderQuality.current >= 2);
    if (perfOn) { const t1 = performance.now(); recordBattleSection('ambientUpdate', t1 - t0); t0 = t1; }

    this.ground.syncAtmosphere(time, delta, s.phase);
    if (perfOn) { const t1 = performance.now(); recordBattleSection('groundAtmosphere', t1 - t0); t0 = t1; }

    this.ground.syncPads(s, delta, this.enemyLayer.activeFootprints());
    if (perfOn) { const t1 = performance.now(); recordBattleSection('groundPads', t1 - t0); t0 = t1; }

    this.effects.syncHazards(s, alpha);
    if (perfOn) { const t1 = performance.now(); recordBattleSection('effectsHazards', t1 - t0); t0 = t1; }

    this.effects.syncShots(s, alpha, this.enemyProgressLookup, this.towerLiftLookup, this.enemyLiftLookup, this.towerMuzzleLookup);
    if (perfOn) { const t1 = performance.now(); recordBattleSection('effectsShots', t1 - t0); t0 = t1; }

    this.inputLayer.draw(s);
    if (perfOn) { const t1 = performance.now(); recordBattleSection('inputDraw', t1 - t0); t0 = t1; }

    const v = this.cameras.main.worldView;
    if (this.miniCam?.visible) {
      if (
        !this.miniFrameValid
        || v.x !== this.lastMiniX
        || v.y !== this.lastMiniY
        || v.width !== this.lastMiniW
        || v.height !== this.lastMiniH
      ) {
        this.miniFrameValid = true;
        this.lastMiniX = v.x;
        this.lastMiniY = v.y;
        this.lastMiniW = v.width;
        this.lastMiniH = v.height;
        this.miniFrame.clear().lineStyle(6, 0xf5ebd4, 1).strokeRect(v.x, v.y, v.width, v.height);
      }
    }
    // 보이는 영역이 바뀌면 DOM 겹층(타워 옆 도구 묶음 등)이 칸 위치를 다시 맞춘다.
    if (v.width > 0) {
      const cx10 = Math.round(v.x * 10);
      const cy10 = Math.round(v.y * 10);
      const cw10 = Math.round(v.width * 10);
      const ch10 = Math.round(v.height * 10);
      if (!this.camValid || cx10 !== this.lastCamX10 || cy10 !== this.lastCamY10 || cw10 !== this.lastCamW10 || ch10 !== this.lastCamH10) {
        this.camValid = true;
        this.lastCamX10 = cx10;
        this.lastCamY10 = cy10;
        this.lastCamW10 = cw10;
        this.lastCamH10 = ch10;
        this.bridge.onCamera?.({ x: v.x, y: v.y, width: v.width, height: v.height, ...(this.layerContext.projected ? { projected: true } : {}) });
      }
    }
    if (perfOn) {
      const tEnd = performance.now();
      recordBattleSection('cameraAndMini', tEnd - t0);
      recordBattleFrame(tEnd - tFrame);
    }
  }
}
