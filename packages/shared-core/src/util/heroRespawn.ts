import type { GameData } from '../data/schemas';
import type { Hero } from '../state/gameState';
import { moduleContribution } from './loadout';

/** Game-hours before a slain hero returns, with no module cutting it. */
export const HERO_RESPAWN_HOURS = 24;

/** The stat a module carries to shorten the return after death (HPR-1.8.1). */
export const HERO_RESPAWN_CUT_STAT = 'heroRespawnCut';

/** A cut never removes the wait entirely: a hero that cannot die is not a hero. */
const MAX_CUT = 0.9;

/**
 * The share of the return wait the hero's WORN modules cut: the best one counts, as
 * with the fleet repair tender. Stars and rarity come from the hero's snapshot, so the
 * pending refit kit does not count until it is put on.
 */
export function heroRespawnCut(hero: Hero, data: GameData): number {
  let best = 0;
  for (const id of hero.modules ?? []) {
    const star = hero.moduleSnapshot?.stars[id] ?? 0;
    const rarity = hero.moduleSnapshot?.rarity[id];
    const cut = moduleContribution(id, star, data, rarity)[HERO_RESPAWN_CUT_STAT] ?? 0;
    if (cut > best) best = cut;
  }
  return Math.min(best, MAX_CUT);
}

/** Game-hours from death to return, rounded to the minute. */
export function heroRespawnHours(hero: Hero, data: GameData): number {
  return Math.round(HERO_RESPAWN_HOURS * (1 - heroRespawnCut(hero, data)) * 60) / 60;
}
