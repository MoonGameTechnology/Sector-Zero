import { hoursToMs } from '../../action/types';
import type { HandlerContext, ModuleSetupApi } from '../../kernel/module';
import type { Fleet, FleetResume } from '../../state/gameState';
import { isMineFleet, isMissileFleet } from '../../state/minefields';
import { observedGoal, pursuitEffect } from '../../state/pursuit';
import { radarGoal, separation, type RadarAddress } from '../../state/radarGoal';
import { SIGNAL_CLUSTER_RADIUS } from '../../state/radarSignals';
import { isVisibleTo, radarSignatures } from '../../state/visibility';
import { isHostile, ownFleet } from '../../util/combat';

type Contact = Omit<NonNullable<Fleet['follow']>, 'nextAt'>;
type Measure = (h: HandlerContext, fleet: Fleet, goal: FleetResume) => number;

function visible(h: HandlerContext, fleet: Fleet, id: string): Contact | undefined {
  const target = ownFleet(h.state, id);
  if (!target || !target.units.some(s => s.count > 0) || !isHostile(h, fleet.owner, target.owner) ||
      isMineFleet(target, h.ctx.data) || isMissileFleet(target, h.ctx.data) ||
      !isVisibleTo({ ...h.state, time: h.ctx.now }, fleet.owner, { fleetId: id }, h.ctx.data)) return;
  const goal = observedGoal(target, h.ctx.now);
  return goal && { target: id, goal };
}

function signals(h: HandlerContext, fleet: Fleet) {
  const readings: { signal: RadarAddress; sources: string[] }[] = [];
  radarSignatures({ ...h.state, time: h.ctx.now }, fleet.owner, h.ctx.data, undefined, undefined, undefined,
    (signal, sources) => readings.push({ signal, sources: [...sources] }));
  return readings;
}

/** The user's tap is a coordinate, never a request to resolve a hidden identity.
 * Allow slight movement since the local sweep, within half a cluster radius. */
export function acquire(h: HandlerContext, fleet: Fleet, address: string | RadarAddress): Contact | undefined {
  if (typeof address === 'string') return visible(h, fleet, address);
  if (!address || typeof address.location !== 'string') return;
  let best = Infinity, result: Contact | undefined;
  for (const { signal, sources } of signals(h, fleet)) {
    if (address.location !== signal.location || !!address.position !== !!signal.position) continue;
    const d = signal.position && address.position ? separation(address.position, signal.position) : 0;
    if (d <= (SIGNAL_CLUSTER_RADIUS / 2) ** 2 && d < best) {
      best = d;
      result = { sources, goal: radarGoal(h.state, signal) };
    }
  }
  return result;
}

function refresh(h: HandlerContext, fleet: Fleet, measure: Measure): Contact | undefined {
  const order = fleet.follow!;
  if (order.target) {
    const enemy = ownFleet(h.state, order.target);
    if (!enemy || !isHostile(h, fleet.owner, enemy.owner)) return;
    const known = visible(h, fleet, order.target);
    if (known) return known;
  }
  // Membership limits continuity to the selected blip. An absent emitter contributes
  // no position. A decoy has exactly the same routing behaviour as a real signal.
  const prior = new Set(order.sources ?? ['f:' + order.target]);
  const choices: Contact[] = [];
  for (const { signal, sources } of signals(h, fleet)) {
    if (sources.some(id => prior.has(id))) choices.push({ sources, goal: radarGoal(h.state, signal) });
  }
  if (order.sources) {
    for (const id of prior) {
      if (!id.startsWith('f:')) continue;
      const known = visible(h, fleet, id.slice(2));
      if (known) choices.push(known);
    }
  }
  if (choices.length < 2) return choices[0];
  // Commit to one branch. Equal distances are resolved by public geometry alone.
  let best: Contact | undefined, length = Infinity;
  for (const choice of choices) {
    const d = measure(h, fleet, choice.goal);
    if (d < length || (best && d === length && JSON.stringify(choice.goal) < JSON.stringify(best.goal))) {
      best = choice;
      length = d;
    }
  }
  return best;
}

export function follow(h: HandlerContext, fleet: Fleet, contact: Contact): void {
  const nextAt = h.ctx.now + Math.max(1, hoursToMs(h.ctx, 1 / 12));
  fleet.follow = { ...contact, nextAt };
  h.schedule(nextAt, 'fleet.follow.tick', { fleetId: fleet.id, nextAt });
}

export function registerFollow(
  api: ModuleSetupApi, measure: Measure,
  route: (h: HandlerContext, fleet: Fleet, goal: FleetResume) => string | null,
): void {
  api.on('fleet.follow.tick', (event, h) => {
    const { fleetId, nextAt } = event.payload as { fleetId: string; nextAt: number };
    const f = h.state.fleets[fleetId];
    const previous = f?.follow;
    if (!f || !previous || previous.nextAt !== nextAt) return;
    if (f.battleId || (f.movement && !f.movement.attackApproach)) {
      delete f.follow;
      return;
    }
    const contact = refresh(h, f, measure);
    if (!contact) {
      delete f.follow;
      // Preserve the last confirmed destination, at ordinary speed.
      if (f.movement) h.emit('fleet.paceChanged', { fleetId });
      return;
    }
    const same = JSON.stringify(contact.goal) === JSON.stringify(previous.goal);
    if (same && !f.movement) {
      delete f.follow;
      return;
    }
    const before = pursuitEffect(h.state, f, h.ctx.now);
    f.follow = { ...contact, nextAt };
    if (!same) {
      // Scheduled actions have no per-order rollback. A rejected correction must
      // not park the fleet or lose the previous valid leg.
      const { movement, edge, location } = f;
      if (route(h, f, contact.goal)) {
        Object.assign(f, { movement, edge, location });
        delete f.follow;
        if (movement) h.emit('fleet.paceChanged', { fleetId });
        return;
      }
    } else if (before?.bonus !== pursuitEffect(h.state, f, h.ctx.now)?.bonus) {
      h.emit('fleet.paceChanged', { fleetId });
    }
    if (!f.battleId && f.movement) follow(h, f, contact);
    else delete f.follow;
  });
  api.on('fleet.split', (event, h) => {
    const { from, to } = event.payload as { from: string; to: string };
    for (const f of Object.values(h.state.fleets)) {
      if (f.follow?.target === from && f.movement) h.emit('fleet.paceChanged', { fleetId: f.id });
      const sources = f.follow?.sources;
      if (sources?.includes('f:' + from)) sources.push('f:' + to);
    }
  });
  api.on('fleet.merged', (event, h) => {
    const { from, into } = event.payload as { from: string; into: string };
    for (const f of Object.values(h.state.fleets)) {
      const order = f.follow;
      if (!order) continue;
      if (order.target === from) order.target = into;
      if (order.sources?.includes('f:' + from))
        order.sources = [...new Set(order.sources.map(s => s === 'f:' + from ? 'f:' + into : s))];
    }
  });
}
