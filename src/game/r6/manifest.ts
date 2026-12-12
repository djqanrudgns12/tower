import { z } from 'zod';
import { ENTITY_IDS, R6_TOWERS, SPECIES, type R6TowerId } from '../../contracts/balanceV2';
import type { GameContext } from '../../domain/context';

export const isR6Battlefield = (ctx: GameContext) => Boolean(ctx.balance.r6);
export const R6_COLORS = { carbon: 0x12161b, slate: 0x1d242c, line: 0x4a5563, silver: 0xb8c0c8, amber: 0xe69f24, teal: 0x2fb5a3 };
/** Okabe-Ito 기반 전장 색약 보조 팔레트(체력바·상태 도형·성문 피해·경로 표시). */
export const R6_COLORS_CB = { carbon: 0x12161b, slate: 0x1d242c, line: 0x4a5563, silver: 0xb8c0c8, amber: 0xe69f00, teal: 0x56b4e9, gold: 0xf0e442, danger: 0xd55e00 };

export interface R6BattlePalette {
  carbon: number;
  slate: number;
  line: number;
  silver: number;
  amber: number;
  teal: number;
  gold: number;
  hpTrack: number;
  hpHigh: number;
  hpMid: number;
  hpLow: number;
  burn: number;
  stun: number;
  danger: number;
  killText: string;
  leakText: string;
  leakBg: string;
}

const DEFAULT_BATTLE_PALETTE: R6BattlePalette = {
  ...R6_COLORS,
  gold: 0xffd859,
  hpTrack: 0x262d36,
  hpHigh: 0x2fb5a3,
  hpMid: 0xe69f24,
  hpLow: 0xd94f3d,
  burn: 0xf08a3c,
  stun: 0xffd859,
  danger: 0xd94f3d,
  killText: '#e69f24',
  leakText: '#ffd4cf',
  leakBg: '#4d1410',
};

const COLORBLIND_BATTLE_PALETTE: R6BattlePalette = {
  carbon: R6_COLORS_CB.carbon,
  slate: R6_COLORS_CB.slate,
  line: R6_COLORS_CB.line,
  silver: R6_COLORS_CB.silver,
  amber: R6_COLORS_CB.amber,
  teal: R6_COLORS_CB.teal,
  gold: R6_COLORS_CB.gold,
  hpTrack: 0x262d36,
  hpHigh: 0x56b4e9,
  hpMid: 0xe69f00,
  hpLow: 0xd55e00,
  burn: 0xe69f00,
  stun: 0xf0e442,
  danger: 0xd55e00,
  killText: '#f0e442',
  leakText: '#ffbe98',
  leakBg: '#522200',
};

export function r6BattlePalette(colorblind: boolean): R6BattlePalette {
  return colorblind ? COLORBLIND_BATTLE_PALETTE : DEFAULT_BATTLE_PALETTE;
}

const path = (ext: string) => z.string().refine(value =>
  /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.[a-z]+$/.test(value) && value.endsWith(ext));
const key = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/);
const size = z.int().min(1).max(2048);
const pivot = z.tuple([z.int().min(0), z.int().min(0)]);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const sheet = z.strictObject({
  file: path('.webp'), width: size, height: size, count: z.int().min(1).max(256), pivot,
  file2x: path('.webp').optional(), artifactHash: hash.optional(), artifactHash2x: hash.optional(),
  // 3x: 1x 프레임의 정확히 3배 픽셀(피벗·좌표는 1x 기준). 고밀도 화면의 확대 블러를 없앤다.
  file3x: path('.webp').optional(), artifactHash3x: hash.optional(),
}).refine(s => s.pivot[0] < s.width && s.pivot[1] < s.height && (!s.artifactHash2x || s.file2x) && (!s.artifactHash3x || s.file3x));
const frameIndex = z.int().min(0).max(255);
const muzzlePoint = z.tuple([z.number(), z.number()]);
const muzzles16 = z.array(z.array(muzzlePoint).min(1).max(4)).length(16);
const proceduralAttack = z.strictObject({
  mode: z.literal('procedural'),
  fps: z.int().min(1).max(60),
  recoilPx: z.number().min(0).max(24),
  recoverMs: z.number().min(60).max(600),
  pitchKick: z.number().min(0).max(0.25).optional(),
});
const directionalAttack = z.strictObject({
  fps: z.int().min(1).max(60),
  sheets: z.tuple([key, key]),
  frames: z.literal(8),
});
const legacyAttack = z.strictObject({
  fps: z.int().min(1).max(60),
  recoilPixels: z.array(z.number().min(0).max(24)).min(1).max(30),
  clip: z.strictObject({
    sheet: key, direction: z.int().min(0).max(15), first: frameIndex, count: z.int().min(1).max(30),
  }).optional(),
});
const attack = z.union([directionalAttack, proceduralAttack, legacyAttack]);
const towerForm = z.strictObject({
  body: key, bodyFrame: frameIndex, head: key,
  mount: pivot, scale: z.number().positive().max(3), attack,
  muzzles: muzzles16.optional(),
});
const forms = z.array(towerForm).length(11);
const sheets = z.record(key, sheet);
const towerReferences = (tower: TowerFormArt[], catalog: Record<string, R6Sheet>) => tower.every(form => {
  const body = catalog[form.body];
  const head = catalog[form.head];
  const { attack } = form;
  const hasAttack = 'sheets' in attack
    ? attack.sheets[0] !== attack.sheets[1] && attack.sheets.every(id => catalog[id]?.count === attack.frames * 8)
    : 'mode' in attack
      ? true
      : !attack.clip || attack.clip.first + attack.clip.count <= (catalog[attack.clip.sheet]?.count ?? 0);
  return body && head?.count === 16 && form.bodyFrame < body.count &&
    form.mount[0] < body.width && form.mount[1] < body.height && hasAttack;
});

export const r6TowerPackSchema = z.strictObject({ forms, sheets })
  .refine(pack => towerReferences(pack.forms, pack.sheets), { message: '타워 시트·프레임 참조를 확인하세요' });
export const towerPackPath = (id: R6TowerId) => `towers/${id}/pack.json`;

const rig = z.strictObject({
  file: path('.json'), scale: z.number().positive().max(8),
  walk: key, hit: key.optional(), fall: key.optional(),
  stridePx: z.number().positive().max(200).optional(),
  archetype: z.enum(['biped', 'quadruped', 'flying', 'wheeled', 'swarm', 'crystal']).optional(),
  fallStyle: z.enum(['elf', 'human', 'machine', 'insect', 'stone']).optional(),
  bossSkillStyle: z.enum(['stance', 'charge', 'rally', 'summon']).optional(),
  bossEnter: key.optional(),
});
const actor = z.strictObject({ rig: key, skin: z.string().min(1) });
export const monsterPackSchema = z.strictObject({
  atlas: path('.atlas'),
  rigs: z.record(key, rig),
  entities: z.partialRecord(z.enum(ENTITY_IDS), actor.extend({ scale: z.number().positive().max(8) })),
}).refine(pack => Object.values(pack.entities).every(entity => pack.rigs[entity.rig]));

export const r6ManifestSchema = z.strictObject({
  version: z.literal(2),
  maps: z.record(key, path('.webp')),
  sheets,
  projection: z.strictObject({ zeroBearingDeg: z.number(), squashY: z.number().positive().max(1) }),
  towers: z.partialRecord(z.enum(R6_TOWERS), forms),
  lazyTowers: z.array(z.enum(R6_TOWERS)).optional(),
  atlases: z.record(key, path('.atlas')),
  rigs: z.record(key, rig),
  species: z.partialRecord(z.enum(SPECIES), z.strictObject({
    atlas: key,
    fallback: actor.extend({ tierSkins: z.tuple([z.string(), z.string(), z.string(), z.string()]).optional() }),
    entities: z.partialRecord(z.enum(ENTITY_IDS), actor),
  })),
}).refine(m => Object.values(m.towers).every(tower => towerReferences(tower, m.sheets)),
  { message: '타워 시트·프레임 참조를 확인하세요' })
  .refine(m => Object.entries(m.species).every(([species, pack]) =>
    m.atlases[pack.atlas] && m.rigs[pack.fallback.rig] &&
    Object.entries(pack.entities).every(([id, art]) => id.startsWith(species + '-') && m.rigs[art.rig])),
  { message: '종족 아틀라스·리그 참조를 확인하세요' });

export type R6Manifest = z.infer<typeof r6ManifestSchema>;
export type R6TowerPack = z.infer<typeof r6TowerPackSchema>;
export type TowerFormArt = z.infer<typeof towerForm>;
export type R6Sheet = z.infer<typeof sheet>;

export function headDirection(dx: number, dy: number, projection: R6Manifest['projection']): number {
  // Blender의 기울어진 카메라에서 투영된 공간을 펴고, +Y 기준 반시계 순서로 고른다.
  const bearing = Math.atan2(dx, -dy / projection.squashY);
  const zero = projection.zeroBearingDeg * Math.PI / 180;
  return ((Math.round((zero - bearing) * 8 / Math.PI) % 16) + 16) % 16;
}
