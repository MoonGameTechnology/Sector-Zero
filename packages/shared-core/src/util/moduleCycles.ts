import { timeScaleOf, type Context } from '../action/types';
import { moduleStarMultiplier } from './loadout';
import type { GameData } from '../data/schemas';
import type { UnitStack } from '../state/gameState';

/** Only live carriers and installed modules can shorten a cycle. The strongest fitting
 * sets a shared fleet timer; a stored star on an unequipped item does nothing. */
export function moduleCycleStars(stacks: readonly UnitStack[], stat: string, data: GameData): number {
  let best = 0;
  for (const stack of stacks) {
    if (stack.count <= 0) continue;
    for (const id of stack.modules ?? []) {
      if ((data.modules[id]?.effects.stats[stat] ?? 0) <= 0) continue;
      best = Math.max(best, stack.moduleStars?.[id] ?? 0);
    }
  }
  return best;
}

/** A full +60% star ladder saves 25% of the cycle. Keep the deadline in whole
 * game seconds so the HUD and the simulation agree at the instant it expires. */
export function moduleCycleSeconds(baseMinutes: number, stars: number, data: GameData): number {
  const bonus = moduleStarMultiplier(stars, data) - 1;
  const discount = 0.25 * Math.min(1, bonus / 0.60);
  return Math.round(baseMinutes * 60 * (1 - discount));
}

export const MODULE_CYCLE_MINUTES = {
  pointDefense: 20, radarPulseRange: 30, shield: 60, hullRepair: 20, siegeDamage: 60,
  mineCharge: 360,
} as const;

export function fittedCycleSeconds(
  stacks: readonly UnitStack[], stat: keyof typeof MODULE_CYCLE_MINUTES, data: GameData,
): number {
  return moduleCycleSeconds(MODULE_CYCLE_MINUTES[stat], moduleCycleStars(stacks, stat, data), data);
}

export function fittedCycleMs(stacks: readonly UnitStack[], stat: keyof typeof MODULE_CYCLE_MINUTES, ctx: Context): number {
  return fittedCycleSeconds(stacks, stat, ctx.data) * 1000 / timeScaleOf(ctx);
}
