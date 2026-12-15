import type { HandlerContext } from '../kernel/module';
import type { CombatantRef } from '../state/gameState';
import { sideUnits, stackHull } from './combat';
import { effectiveStats } from './loadout';

/** Compare the actual stack pools on both sides of a round, including wiped stacks. */
export function roundVitals(h: HandlerContext, ref: CombatantRef) {
  let hull = 0,
    shield = 0,
    count = 0;
  for (const stack of sideUnits(h.state, ref) ?? []) {
    const def = h.ctx.data.units[stack.unit];
    if (!def) continue;
    const stats = effectiveStats(def, stack, h.ctx.data);
    hull += stackHull(stack, stats.hp).pool;
    shield += stack.shieldHp ?? stack.count * (stats.shield ?? 0);
    count += stack.count;
  }
  return { hull, shield, count };
}

export function roundImpact(
  before: ReturnType<typeof roundVitals>,
  after: ReturnType<typeof roundVitals>,
) {
  return {
    shield: after.shield < before.shield,
    hull: after.hull < before.hull,
    lost: Math.max(0, before.count - after.count),
  };
}
