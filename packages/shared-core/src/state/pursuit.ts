import type { Fleet, FleetResume, GameState, UnitStack } from './gameState';
import { legT } from './fleetPosition';
import { pursuitLevel } from '../util/pursuitSkill';

/** Stacks are ordered even when two identical hull types share one combat pool.
 * A take moves the prefix. Appending fresh ships never revives a lost interval. */
export function copyMarks(src: UnitStack, dst: UnitStack, first: number, last: number, offset = 0): void {
  if (!src.marks && !dst.marks) return;
  const marks = (src.marks ?? []).flatMap(m => {
    const start = Math.max(first, m.start);
    const end = Math.min(src.count, last, m.end);
    return end > start ? [{ ...m, start: start - first + offset, end: end - first + offset }] : [];
  });
  if (offset > 0) {
    copyMarks(dst, dst, 0, dst.count);
    if (marks.length) dst.marks = [...(dst.marks ?? []), ...marks];
  } else if (marks.length) dst.marks = marks;
  else delete dst.marks;
}

export function markUntil(fleet: Fleet, viewer: string, now: number, hero?: string): number {
  let until = 0;
  for (const stack of fleet.units) {
    if (!stack.marks) continue;
    for (const m of stack.marks) {
      if (m.owner === viewer && (!hero || hero === m.hero) && m.start < stack.count && m.until > now)
        until = Math.max(until, m.until);
    }
  }
  return until;
}

export function pursuitEffect(state: GameState, fleet: Fleet, now: number) {
  const id = fleet.follow?.target;
  const target = id && state.fleets[id];
  if (!target || fleet.battleId) return;
  for (const hero of Object.values(state.heroes ?? {})) {
    const cast = hero.pursuit;
    if (!cast || cast.until <= now || !hero.alive || hero.owner !== fleet.owner || hero.fleetId !== fleet.id) continue;
    const level = pursuitLevel(hero.pursuitRank);
    if (level && (hero.pursuitRank === 4 && !cast.legacy ? markUntil(target, hero.owner, now, hero.id) : cast.target === id))
      return { until: cast.until, bonus: level.speedBonus };
  }
  return undefined;
}

// Called on the viewer's copy. Derive public indicators from the authoritative state
// before dropping private contact membership and the source of each mark.
export function projectPursuit(state: GameState, fleet: Fleet, viewerId: string): void {
  const marked = markUntil(fleet, viewerId, state.time);
  if (marked) fleet.markedUntil = marked;
  const bonus = fleet.owner === viewerId && pursuitEffect(state, fleet, state.time);
  if (bonus) fleet.interceptUntil = bonus.until;
  delete fleet.follow;
  for (const stack of fleet.units) delete stack.marks;
}

/** Current observable position only. Never copy a destination or future path. */
export function observedGoal(fleet: Fleet, now: number): FleetResume | undefined {
  if (fleet.movement) {
    const { from, to } = fleet.movement;
    const t = legT(fleet.movement, now);
    if (t <= 0 || t >= 1) return { to: t <= 0 ? from : to };
    return { toEdge: { from, to, t } };
  }
  if (fleet.edge) return { toEdge: { ...fleet.edge } };
  if (fleet.location) return { to: fleet.location };
  return undefined;
}
