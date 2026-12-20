import {
  fleetHolder,
  getStance,
  identifiedNodes,
  planRoute,
  swarmNet,
  type Fleet,
  type GameData,
  type GameState,
} from '../packages/shared-core/src/index';

/** One short, reversible maneuver. Two landing groups on the same live channel
 * converge from distinct approaches. A waiting wing is released immediately if
 * its partner, communications, sight of the target or the approach is lost. */
export function swarmPincer(state: GameState, data: GameData, reserved: ReadonlySet<string>) {
  const held = new Set<string>();
  const moves: { fleetId: string; to: string }[] = [];
  const plan = { held, moves };
  const ai = state.swarmColony?.owner;
  if (!ai) return plan;
  const ready = Object.values(state.fleets).filter((f) =>
    f.owner === ai && !reserved.has(f.id) && !f.assaultLanding && !f.battleId &&
    !f.loading?.length && !f.unloading?.length && !f.aircraftLoading?.length &&
    f.landing?.some((u) => u.count > 0) && f.units.some((u) => u.unit === 'swarm_brood_mother'))
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (ready.length < 2) return plan;
  const net = swarmNet(state, data, ai, state.time);
  const channel = (f: Fleet) => net.partOf.get(fleetHolder(f.id));
  const owned = (id: string) => state.planets[id]?.owner === ai;
  for (const id of [...identifiedNodes(state, ai, data)].sort()) {
    const target = state.planets[id];
    if (!target?.owner || getStance(state, ai, target.owner) !== 'war') continue;
    const approaches = (target.links ?? []).filter(owned).sort();
    if (approaches.length < 2) continue;
    const wings = ready.filter((f) => !f.movement && f.location && approaches.includes(f.location));
    for (const left of wings) {
      const connected = ready.filter((f) => f !== left && channel(f) === channel(left));
      const other = (site: string) => site !== left.location && approaches.includes(site);
      const right = connected.find((f) => !f.movement && f.location && other(f.location));
      if (right) {
        for (const wing of [left, right]) {
          held.add(wing.id);
          moves.push({ fleetId: wing.id, to: id });
        }
        return plan;
      }
      if (connected.some((f) => f.movement && other(f.movement.destination ?? f.movement.to))) {
        held.add(left.id);
        return plan;
      }
      for (const f of connected) {
        if (f.movement || !f.location || !owned(f.location)) continue;
        const to = approaches.find((a) => other(a) && planRoute(state, f.location!, a)?.length === 1);
        if (!to) continue;
        held.add(left.id);
        held.add(f.id);
        moves.push({ fleetId: f.id, to });
        return plan;
      }
    }
  }
  return plan;
}
