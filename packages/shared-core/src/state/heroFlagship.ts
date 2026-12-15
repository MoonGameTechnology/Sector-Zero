import type { SlotCounts } from '../util/loadout';
import type { GameData } from '../data/schemas';
import type { Hero, GameState } from './gameState';

import { battleAt } from './battle';

/** Only the flagship leaves the fleet. Cargo and returning aircraft need their carrier. */
export function canDemobilizeHero(state: GameState, hero: Hero): boolean {
  const fleet = hero.fleetId ? state.fleets[hero.fleetId] : undefined;
  if (hero.stars === undefined || !fleet || fleet.owner !== hero.owner || !fleet.location ||
      state.planets[fleet.location]?.owner !== hero.owner || battleAt(state, fleet.location)) return false;
  return !(fleet.movement || fleet.edge || fleet.battleId || fleet.bombarding || fleet.mergeInto ||
    fleet.landing?.length || fleet.loading?.length || fleet.unloading?.length || fleet.hangar?.length ||
    fleet.aircraftLoading?.length || fleet.assaultLanding || fleet.refit || hero.siege ||
    state.strikes?.some(s => s.base.kind === 'fleet' && s.base.id === fleet.id));
}

export function heroFlagshipUnit(hero: Hero, data: GameData): string {
  return hero.flagship && data.units[hero.flagship]
    ? hero.flagship
    : defaultHeroFlagship(hero, data);
}
export function defaultHeroFlagship(hero: Hero, data: GameData): string {
  return (hero.archetype ? data.heroes[hero.archetype]?.ship.unit : undefined) ?? 'hero';
}
/** The archetype's own hull plus the flagship hulls owned in the arsenal (HPR-1.7.2, §0.40).
 *  Regular hulls are not flagships any more; without an arsenal (solo) only the own hull. */
export function heroFlagshipChoices(state: GameState, hero: Hero, data: GameData): string[] {
  const base = defaultHeroFlagship(hero, data);
  const owned = state.players[hero.owner]?.arsenal?.hulls ?? [];
  return [
    base,
    ...Object.keys(data.units).filter(
      (id) => id !== base && owned.includes(id) && data.units[id]!.traits.includes('flagship'),
    ),
  ];
}

/** A skill tied to hulls (HPR-1.7.2) is worn only while the hero flies one of them. */
export function skillFitsHull(skillId: string, unit: string, data: GameData): boolean {
  const hulls = (data.heroAbilities[skillId] ?? data.heroPassives[skillId])?.hulls;
  return !hulls || hulls.includes(unit);
}

export function heroModuleSlots(hero: Hero, unit: string, data: GameData): SlotCounts {
  const hull = data.units[unit]?.slots;
  const bonus = hero.grade !== undefined ? data.heroGrades[hero.grade]?.moduleSlots : undefined;
  const own = hero.moduleSlots;
  return {
    weapon: (hull?.weapon ?? 0) + (bonus?.weapon ?? 0) + (own?.weapon ?? 0),
    defense: (hull?.defense ?? 0) + (bonus?.defense ?? 0) + (own?.defense ?? 0),
    utility: (hull?.utility ?? 0) + (bonus?.utility ?? 0) + (own?.utility ?? 0),
  };
}
