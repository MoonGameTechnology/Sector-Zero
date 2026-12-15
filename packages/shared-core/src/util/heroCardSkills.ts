import type { HeroAbilityDef, HeroPassiveDef } from '../data/schemas';

/** Account collection for the normal Galactic War roster. Order is stable for reward rolls. */
export const activeHeroCardIds = [
  'rally', 'scan', 'bulwark', 'annihilate', 'recall', 'corridor', 'warp_jump', 'decoy_signal',
] as const;
export const innatePassiveCardIds = ['rally_beacon', 'vanguard_impulse', 'field_lab'] as const;
export const innateHeroCardIds = ['annihilate', 'bulwark', ...innatePassiveCardIds] as const;
export const heroCardIds = [...activeHeroCardIds, ...innatePassiveCardIds] as const;
export type ActiveHeroCardId = typeof activeHeroCardIds[number];
export type InnatePassiveCardId = typeof innatePassiveCardIds[number];
export type HeroCardId = typeof heroCardIds[number];
export type HeroCardRanks = Partial<Record<HeroCardId, number>>;
export interface HeroCardLoadout {
  /** The claimed seat uses the signature-card rules, including the occupied native slot. */
  fixedSignatureSlot?: true;
  pursuitRank?: number;
  /** Immutable ranks from the current holder's admission. */
  skillRanks?: HeroCardRanks;
  /** Casts added by this account, distinct from native and in-match tree grants. */
  cardGrantedAbilities?: ActiveHeroCardId[];
}
export const corridorBaseSpeedBonus = 0.5;

export function isHeroCardId(id: unknown): id is HeroCardId {
  return typeof id === 'string' && (heroCardIds as readonly string[]).includes(id);
}

export function isActiveHeroCardId(id: unknown): id is ActiveHeroCardId {
  return typeof id === 'string' && (activeHeroCardIds as readonly string[]).includes(id);
}
export function isInnatePassiveCardId(id: unknown): id is InnatePassiveCardId {
  return typeof id === 'string' && (innatePassiveCardIds as readonly string[]).includes(id);
}
export function isInnateHeroCardId(id: unknown): id is typeof innateHeroCardIds[number] {
  return typeof id === 'string' && (innateHeroCardIds as readonly string[]).includes(id);
}

/** One roll for pursuit followed, on a miss, by one roll for the remaining pool. */
export const heroCardRollChance = 0.01;

export function eligibleHeroCardTickets(version: 1 | 2, ranks: HeroCardRanks = {}): HeroCardId[] {
  const pool = version === 1 ? activeHeroCardIds : heroCardIds;
  return pool.filter(id => (ranks[id] ?? 0) < 4)
    .flatMap(id => version === 2 && isInnateHeroCardId(id) ? [id, id] : [id]);
}

/** Probability per eligible final under the current policy, using the settlement's exact pool. */
export function heroCardDropChance(id: HeroCardId | 'pursuit', ranks: HeroCardRanks, pursuitRank = 0): number {
  const pursuitChance = pursuitRank < 4 ? heroCardRollChance : 0;
  if (id === 'pursuit') return pursuitChance;
  const tickets = eligibleHeroCardTickets(2, ranks);
  if (!tickets.length) return 0;
  return (1 - pursuitChance) * heroCardRollChance * tickets.filter(ticket => ticket === id).length / tickets.length;
}

export const vanguardEscort = { radius: 42, bonus: 0.03 } as const;

function passiveRankValue(def: HeroPassiveDef, rank: number): number {
  return def.params.bonus + (rank - 1) * 0.01;
}

export function passiveCardValues(_id: InnatePassiveCardId, def: HeroPassiveDef): number[] {
  return [1, 2, 3, 4].map(rank => passiveRankValue(def, rank));
}

/** Other archetypes can learn the ordinary passive through the match tree. Only the
 * native holder receives the pinned account rank; cards never grant extra passives. */
export function rankedPassiveBonus(id: string, def: HeroPassiveDef, ranks?: HeroCardRanks): number {
  const rank = ranks && isInnatePassiveCardId(id) ? ranks[id] : undefined;
  return rank !== undefined && Number.isInteger(rank) && rank >= 2 && rank <= 4
    ? passiveRankValue(def, rank) : def.params.bonus;
}

// I unlocks the ordinary cast. Each further copy improves one axis; the skill tree
// still owns its radius/tier/combat riders. Deltas are in the catalogue's native units.
const progression = {
  rally: { field: 'combatBonus', step: 0.01 },
  scan: { field: 'durationHours', step: 0.5 },
  bulwark: { field: 'defenseBonus', step: 0.01 },
  annihilate: { field: 'range', step: 10 },
  recall: { field: 'cooldownHours', step: -1 },
  corridor: { field: 'speedBonus', step: 0.05 },
  warp_jump: { field: 'range', step: 25 },
  decoy_signal: { field: 'durationHours', step: 0.5 },
} as const;

function rankValue(id: ActiveHeroCardId, def: HeroAbilityDef, rank: number): number {
  const { field, step } = progression[id];
  const base = field === 'range' || field === 'cooldownHours' ? def[field] : def.params[field];
  const value = typeof base === 'number' ? base : id === 'corridor' ? corridorBaseSpeedBonus : 0;
  return Math.max(0, value + (rank - 1) * step);
}

export function heroCardValues(id: ActiveHeroCardId, def: HeroAbilityDef): number[] {
  return [1, 2, 3, 4].map(rank => rankValue(id, def, rank));
}

/** Never mutate the shared catalogue. Only apply the rank pinned on the participant's
 * match hero. Legacy saves, unowned cards and rank I use the catalogue verbatim. */
export function rankedHeroAbility(id: string, def: HeroAbilityDef, ranks?: HeroCardRanks): HeroAbilityDef {
  if (!ranks || !isActiveHeroCardId(id)) return def;
  const rank = ranks[id];
  if (rank === undefined || !Number.isInteger(rank) || rank < 2 || rank > 4) return def;
  const { field } = progression[id];
  const value = rankValue(id, def, rank);
  return field === 'range' || field === 'cooldownHours'
    ? { ...def, [field]: value }
    : { ...def, params: { ...def.params, [field]: value } };
}
