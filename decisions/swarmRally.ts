import {
  fleetHolder,
  getStance,
  identifiedNodes,
  isCapturable,
  planRoute,
  swarmNet,
  type Fleet,
  type GameData,
  type GameState,
  type SwarmNetView,
} from '../packages/shared-core/src/index';
import type { Rendezvous } from '../packages/shared-core/src/util/swarmOrders';
import { swarmPincer } from './swarmPincer';

const byId = (a: Fleet, b: Fleet) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const idle = (f: Fleet) =>
  !f.assaultLanding &&
  !f.battleId &&
  !f.loading?.length &&
  !f.unloading?.length &&
  !f.aircraftLoading?.length;
const transports = (f: Fleet) =>
  f.landing?.some((u) => u.count > 0) &&
  f.units.some((u) => u.unit === 'swarm_brood_mother' && u.count > 0);

function linked(net: SwarmNetView, a: string, b: string): boolean {
  const part = net.partOf.get(fleetHolder(a));
  return !!part && part === net.partOf.get(fleetHolder(b));
}

function projected(s: GameState, data: GameData, owner: string, op: Rendezvous): boolean {
  // Project only our own orders. The actual link is checked again on arrival.
  const fleets = { ...s.fleets };
  for (const [id, at] of [
    [op.left, op.a],
    [op.right, op.b],
    [op.relay, op.post],
  ])
    if (id && at) fleets[id] = { ...fleets[id]!, location: at, movement: null };
  return linked(swarmNet({ ...s, fleets }, data, owner, s.time), op.left, op.right);
}

export interface RallyPlan {
  held: Set<string>;
  moves: { fleetId: string; to: string }[];
  change?: Rendezvous | null;
  strike?: boolean;
}

/** Command just one front at a time. Transit may take several AI turns.
 * Outside the deadline neither ship is held by a stale rendezvous. */
export function swarmRally(
  s: GameState,
  data: GameData,
  pinned: ReadonlySet<string>,
  spare: readonly string[],
): RallyPlan {
  const plan: RallyPlan = { held: new Set(), moves: [] };
  const c = s.swarmColony;
  if (!c) return plan;
  const ai = c.owner;
  const own = (id: string) => s.planets[id]?.owner === ai;
  const seen = identifiedNodes(s, ai, data);
  const hostile = (id: string) => {
    const p = s.planets[id];
    return seen.has(id) && p?.owner && getStance(s, ai, p.owner) === 'war' && isCapturable(data, p);
  };
  const ready = Object.values(s.fleets)
    .filter((f) => f.owner === ai && idle(f) && !pinned.has(f.id))
    .sort(byId);
  const wings = ready.filter(transports);
  const travel = (f: Fleet, to: string) => {
    plan.held.add(f.id);
    if (!f.movement && f.location !== to) plan.moves.push({ fleetId: f.id, to });
  };
  const stage = (op: Rendezvous) => {
    travel(s.fleets[op.left]!, op.a);
    travel(s.fleets[op.right]!, op.b);
    if (op.relay && op.post) travel(s.fleets[op.relay]!, op.post);
    if (op.scout) travel(s.fleets[op.scout]!, op.target);
  };
  const net = swarmNet(s, data, ai, s.time);
  const op = c.operation;
  if (op) {
    const left = wings.find((f) => f.id === op.left);
    const right = wings.find((f) => f.id === op.right);
    const cancel = (): RallyPlan => ({ held: new Set(), moves: [], change: null });
    if (
      s.time >= op.until ||
      !left ||
      !right ||
      !own(op.a) ||
      !own(op.b) ||
      !hostile(op.target) ||
      (op.scout && !ready.some((f) => f.id === op.scout)) ||
      (op.relay && (!spare.includes(op.relay) || !op.post || !own(op.post))) ||
      !projected(s, data, ai, op)
    )
      return cancel();
    if (
      left.location === op.a &&
      right.location === op.b &&
      !left.movement &&
      !right.movement &&
      (!op.relay || s.fleets[op.relay]?.location === op.post)
    ) {
      if (!linked(net, left.id, right.id)) return cancel();
      travel(left, op.target);
      travel(right, op.target);
      plan.strike = true;
      plan.change = null;
    } else stage(op);
    return plan;
  }
  if (wings.length < 2 || (c.regroupAt ?? 0) > s.time) return plan;
  const quick = swarmPincer(s, data, pinned);
  if (quick.moves.length === 2) return { ...quick, strike: true };

  // Prefer empty staging lanes, a short rendezvous and no relay diversion.
  // A ship already en route finishes its existing leg before staging.
  const distance = (f: Fleet, to: string) => {
    const from = f.movement?.destination ?? f.movement?.to ?? f.location;
    if (!from || !own(from)) return Infinity;
    const path = planRoute(s, from, to);
    return path && path.every(own) ? path.length + Number(!!f.movement) : Infinity;
  };
  const posts = spare
    .map((id) => s.fleets[id])
    .filter((f): f is Fleet => !!f && idle(f) && f.owner === ai && !f.movement);
  let best: Rendezvous | undefined;
  let cost = Infinity;
  for (const target of [...seen].sort()) {
    if (!hostile(target)) continue;
    const sites = (s.planets[target]!.links ?? []).filter(own).sort();
    if (sites.length < 2) continue;
    const scout =
      ready.find((f) => f.location === target && !f.movement && !transports(f)) ??
      ready.find(
        (f) =>
          !f.movement &&
          f.location &&
          !f.landing?.length &&
          f.units.every((u) => u.unit === 'swarm_hunter' || u.unit === 'swarm_relay_small') &&
          (planRoute(s, f.location, target)?.length ?? Infinity) <= 2,
      );
    for (const left of wings)
      for (const right of wings) {
        if (left.id >= right.id || !linked(net, left.id, right.id)) continue;
        for (const a of sites)
          for (const b of sites) {
            if (a === b) continue;
            const da = distance(left, a),
              db = distance(right, b);
            const score = Math.max(da, db) * 2 + da + db;
            if (score >= cost || da > 5 || db > 5) continue;
            const next: Rendezvous = {
              target,
              left: left.id,
              right: right.id,
              a,
              b,
              ...(scout ? { scout: scout.id } : {}),
            };
            if (projected(s, data, ai, next)) {
              best = next;
              cost = score;
              continue;
            }
            for (const relay of posts)
              for (const post of sites) {
                const d = distance(relay, post);
                const supported = { ...next, relay: relay.id, post };
                if (d > 5 || score + d + 1 >= cost || !projected(s, data, ai, supported)) continue;
                best = supported;
                cost = score + d + 1;
              }
          }
      }
  }
  if (best) {
    plan.change = best;
    stage(best);
  }
  return plan;
}
