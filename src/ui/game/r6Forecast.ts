import type { R6Runtime } from '../../domain/r6Balance';
import type { R6TowerId, Species } from '../../contracts/balanceV2';
import type { LineIconName } from '../icons/LineIcon';
import { previewR6Wave } from '../../domain/r6Mixer';
import { battleTheme } from './r6Display';

const COUNTER_HINT: Partial<Record<LineIconName, string>> = {
  'traits/armor': '레일·프리즘',
  'traits/ward': '곡사·방벽',
  'traits/fast': '냉각',
  'traits/flying': '격납고·레일',
  'traits/split': '곡사',
};

const COUNTER_TOWERS: Partial<Record<LineIconName, readonly R6TowerId[]>> = {
  'traits/armor': ['rail', 'prism'],
  'traits/ward': ['mortar', 'bastion'],
  'traits/fast': ['cryo'],
  'traits/flying': ['hangar', 'rail'],
  'traits/split': ['mortar'],
};

export function r6Forecast({ rules, entities }: R6Runtime, map: string, seed: number, wave: number) {
  const roster = previewR6Wave(rules, map, seed, wave);
  const theme = battleTheme(rules);
  const counts = new Map<Species, number>();
  const traits = new Set<LineIconName>();
  const speciesTraits = new Map<Species, Set<LineIconName>>();
  const bossSpecies = new Set<Species>();
  let boss = false;
  for (const enemy of roster) {
    counts.set(enemy.species, (counts.get(enemy.species) ?? 0) + 1);
    const entity = entities[enemy.id];
    const st = speciesTraits.get(enemy.species) ?? new Set<LineIconName>();
    if (enemy.lineage === 'boss') { boss = true; bossSpecies.add(enemy.species); }
    if (entity.physicalResistBP > 0 || enemy.elite === 'armored') { traits.add('traits/armor'); st.add('traits/armor'); }
    if (entity.magicResistBP > 0) { traits.add('traits/ward'); st.add('traits/ward'); }
    if (enemy.lineage === 'runner' || enemy.elite === 'swift') { traits.add('traits/fast'); st.add('traits/fast'); }
    if (entity.flying) { traits.add('traits/flying'); st.add('traits/flying'); }
    if (entity.split) { traits.add('traits/split'); st.add('traits/split'); }
    if (entity.regen) { traits.add('traits/regen'); st.add('traits/regen'); }
    if (entity.leakDamage > rules.leakDamage.regular) { traits.add('traits/siege'); st.add('traits/siege'); }
    speciesTraits.set(enemy.species, st);
  }
  const counters = [...new Set([...traits].map(t => COUNTER_HINT[t]).filter((v): v is string => Boolean(v)))];
  const counterTowers = [...new Set([...traits].flatMap(t => COUNTER_TOWERS[t] ?? []))];
  return {
    total: roster.length,
    boss,
    traits: [...traits],
    counters,
    counterTowers,
    // 보스가 섞인 종족을 맨 위에 둔다(예고 카드에서 먼저 보이게).
    species: [...counts].map(([id, count]) => ({
      id,
      count,
      name: theme.species[id].name,
      traits: [...(speciesTraits.get(id) ?? [])],
      boss: bossSpecies.has(id),
    })).sort((a, b) => Number(b.boss) - Number(a.boss)),
  };
}
