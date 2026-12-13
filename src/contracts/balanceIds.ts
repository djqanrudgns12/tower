// 밸런스 계약의 순수 상수 ID 및 타입(zod 의존성 없음).
// 로비·홈 화면이 DIFFICULTY_IDS 등을 참조할 때 v1 전체 balanceSchema가 첫 진입 청크에 끌려오지 않도록 분리한다(WP-A4).
export const DIFFICULTY_IDS = ['Easy', 'Normal', 'Hard', 'Crazy'] as const;
/** 적 역할(role). 같은 역할은 종족(faction)이 달라도 수치·규칙이 같다(docs/renewal/catalog/monsters.md §1). */
export const ENEMY_KINDS = ['walker', 'runner', 'brute', 'shell', 'wisp', 'swarm', 'flyer', 'splitter', 'splitling', 'boss'] as const;
/** 웨이브 편성에 쓰는 일반 역할(대장 제외). */
export const REGULAR_KINDS = ['walker', 'runner', 'brute', 'shell', 'wisp', 'swarm', 'flyer', 'splitter'] as const;
/** 주력 종족의 기본 6역할. 맵마다 해금 순서(campaigns.roleOrder)가 다르다. */
export const BASE_ROLES = ['walker', 'runner', 'brute', 'shell', 'wisp', 'swarm'] as const;
/** 대장 단계: 1~4단 = 5·10·15·20웨이브 대장. 그림·이름 키는 BOSS_RANKS(boss5~boss20)다. */
export const BOSS_TIERS = [1, 2, 3, 4] as const;
export const BOSS_RANKS = ['boss5', 'boss10', 'boss15', 'boss20'] as const;
/** 종족 팩의 그림·이름 키: 일반 역할 + 대장 단계. 그림 id는 `<artPrefix>.<키>`(예: acorn.runner, river.boss10). */
export const ART_ROLES = [...REGULAR_KINDS, ...BOSS_RANKS] as const;
export const ELITE_IDS = ['armored', 'swift'] as const;
/** 기존 10종 뒤에 리뉴얼 신규 10종(docs/renewal/catalog/towers.md §1). */
export const TOWER_IDS = [
  'archer', 'crossbow', 'cannon', 'mage', 'frost', 'lightning', 'flame', 'spear', 'guardian', 'banner',
  'sling', 'ballista', 'falcon', 'mortar', 'hwacha', 'roller', 'alchemist', 'wind', 'trap', 'bell',
] as const;
/**
 * 상성 표지(prd-r4 §7.2 D): 타워의 strongVs·weakVs에 적는 적의 역할·특성. 역할 8종(분열 조각은 분열로 본다)·대장·정예와
 * 종족 특성(B3: clay 흙 보호막, burrow 땅굴). 화면은 이 표지로 "잘 잡는 적·약한 적" 아이콘을 만든다(docs/balance/r4-b2.md).
 */
export const FOE_TAGS = ['walker', 'runner', 'brute', 'shell', 'wisp', 'swarm', 'flyer', 'splitter', 'boss', 'elite', 'clay', 'burrow'] as const;
/** 1차형(Lv4 진화). 화면의 길 표식(동그라미·마름모)이 이 둘을 쓴다. */
export const BRANCH_IDS = ['A', 'B'] as const;
/** 타워 형태: 기본형 → 1차형(A·B) → 2차형(A1·A2·B1·B2). docs/renewal/progression.md §1. */
export const FORM_IDS = ['base', 'A', 'B', 'A1', 'A2', 'B1', 'B2'] as const;
/**
 * 종족 특성(prd-r4 §7.2 E, R4 B3). 침입 종족의 일반 적(대장 제외, 분열·호위 파생체 포함)에게 fromWave부터 붙는다.
 */
export const TRAIT_KINDS = ['shell', 'clay', 'burrow', 'flyers'] as const;
/** 대장 기믹 프리미티브 6종(monsters.md §2.0). */
export const BOSS_SKILL_KINDS = ['iron_stance', 'burst_march', 'rally_haste', 'ward_layers', 'snack_mend', 'call_escort'] as const;

export type DifficultyId = (typeof DIFFICULTY_IDS)[number];
export type EnemyKind = (typeof ENEMY_KINDS)[number];
export type RegularKind = (typeof REGULAR_KINDS)[number];
export type BaseRole = (typeof BASE_ROLES)[number];
export type BossTier = (typeof BOSS_TIERS)[number];
export type BossRank = (typeof BOSS_RANKS)[number];
export type ArtRole = (typeof ART_ROLES)[number];
export type EliteId = (typeof ELITE_IDS)[number];
export type TowerId = (typeof TOWER_IDS)[number];
export type BranchId = (typeof BRANCH_IDS)[number];
export type FormId = (typeof FORM_IDS)[number];
export type FoeTag = (typeof FOE_TAGS)[number];
export type TraitKind = (typeof TRAIT_KINDS)[number];
export type BossSkillKind = (typeof BOSS_SKILL_KINDS)[number];

/**
 * 특성 → 상성 표지(타워 strongVs·weakVs가 쓰는 이름이자 화면 아이콘). shell·clay·burrow는 특성이 붙은 적에게 그 표지를 더하고,
 * flyers는 비행 역할의 비율만 바꾸므로 표지를 더하지 않는다(그 종족의 비행 적은 이미 flyer다).
 */
export const TRAIT_TAG: Record<TraitKind, FoeTag> = { shell: 'shell', clay: 'clay', burrow: 'burrow', flyers: 'flyer' };
