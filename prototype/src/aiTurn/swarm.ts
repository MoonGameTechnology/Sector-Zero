import {
  getStance,
  hasOrbit,
  identifiedNodes,
  isCapturable,
  planRoute,
  SWARM_MEMORY_WINDOW,
  type Action,
  type Fleet,
  type GameState,
  type Planet,
} from '../../../packages/shared-core/src/index';
import { fortified, knowsHeavy } from '../../../packages/shared-core/src/util/swarmOrders';
import { isBombardable } from '../../../packages/shared-core/src/state/sectorKind';
import {
  act,
  bombardFleet,
  castHeroAbility,
  mergeFleet,
  moveFleet,
  orbitFleet,
  splitFleet,
} from '../../../decisions/actions';
import { swarmRally } from '../../../decisions/swarmRally';
import { canOrder, canOrderAll } from '../protoKernel';
import { data } from '../gameData';
import type { AiProfile } from './turn';

const mother = (f: Fleet) => f.units.some((u) => u.unit === 'swarm_brood_mother' && u.count > 0);
const free = (f: Fleet) =>
  !f.assaultLanding &&
  !f.battleId &&
  !f.movement &&
  !!f.location &&
  !f.loading?.length &&
  !f.unloading?.length &&
  !f.aircraftLoading?.length;
const hostile = (s: GameState, ai: string, p: Planet) =>
  !!p.owner && getStance(s, ai, p.owner) === 'war' && isCapturable(data, p);
const world = (s: GameState, ai: string, p: Planet) =>
  hostile(s, ai, p) && hasOrbit(data, p) && isBombardable(data, p);
const has = (f: Fleet, organ: string) => f.units.some((u) => u.modules?.includes(organ));
const grow = (f: Fleet, organ: string) => act(f.owner, 'swarm.grow', { fleetId: f.id, organ });

function leviathan(s: GameState) {
  const boss = s.pve?.boss;
  const hero = boss && s.heroes?.[boss.heroId];
  return hero?.alive && hero.fleetId ? s.fleets[hero.fleetId] : undefined;
}

/** The frame driver runs more often than command decisions. A landing must
 * not capture the world between arrival, bombardment and a four-hour siege. */
export function preparingSiege(s: GameState, f: Fleet, p: Planet): boolean {
  const c = s.swarmColony;
  if (!c || f.owner !== c.owner || !world(s, c.owner, p)) return false;
  const boss = leviathan(s);
  if (boss?.location === p.id && !boss.movement && !boss.battleId) return true;
  const breach = c.breaches?.[f.id];
  if (breach?.target === p.id && s.time < breach.until) return true;
  return (
    mother(f) &&
    !has(f, 'swarm_borer') &&
    fortified(p, data) &&
    canOrder(s, grow(f, 'swarm_borer')) === null
  );
}

/** Returns the decisions which pre-empt the generic movement/merge pass.
 * The caller owns held for this one turn only. Persistent orders go through
 * the reducer, so restoring a snapshot cannot restart a deadline. */
export function campaignOrders(
  s: GameState,
  profile: AiProfile,
  held: Set<string>,
  spare: readonly string[],
  onPair?: (left: string, right: string) => void,
) {
  const orders: Action[] = [];
  const c = s.swarmColony!;
  const ai = c.owner;
  const fleets = Object.keys(s.fleets)
    .sort()
    .map((id) => s.fleets[id]!)
    .filter((f) => f.owner === ai);
  const idle = () => fleets.filter((f) => free(f) && !held.has(f.id));
  const move = (f: Fleet, to: string) => {
    const order = moveFleet(ai, f.id, to);
    if (f.location !== to && canOrder(s, order) !== null) return false;
    held.add(f.id);
    if (f.location !== to) orders.push(order);
    return true;
  };
  // Only an actual organ with a local signal can refit. It pays the price
  // for every hull before it leaves. No special treatment of the player.
  if (s.swarmMemory?.observations.some((o) => o.kind === 'heavy')) {
    for (const f of idle()) {
      if (
        !mother(f) ||
        has(f, 'swarm_spine') ||
        !knowsHeavy(s, data, f, SWARM_MEMORY_WINDOW[profile])
      )
        continue;
      const order = grow(f, 'swarm_spine');
      if (canOrder(s, order) === null) {
        orders.push(order);
        break;
      }
    }
  }
  if (profile !== 'strong') return orders;
  const seen = identifiedNodes(s, ai, data);
  const targets = [...seen]
    .sort()
    .map((id) => s.planets[id]!)
    .filter((p) => p && hostile(s, ai, p));
  const hops = (f: Fleet, at: string) => planRoute(s, f.location!, at)?.length ?? Infinity;
  const boss = leviathan(s);
  if (boss && !held.has(boss.id) && free(boss)) {
    const at = s.planets[boss.location!]!;
    if (world(s, ai, at)) {
      const siege = [
        ...(boss.orbit !== 'near' ? [orbitFleet(ai, boss.id)] : []),
        ...(!boss.bombarding ? [bombardFleet(ai, boss.id, true)] : []),
        castHeroAbility(ai, s.pve!.boss!.heroId, 'devour', at.id),
      ];
      if (canOrderAll(s, siege) === null) {
        held.add(boss.id);
        orders.push(...siege);
      }
    } else {
      // Launch with the paid escort on this turn. Waiting another full AI
      // period after merging costs a sixth of the final survival window.
      const last = s.fleets['pve:wave:' + s.pve!.totalWaves];
      let lead = boss;
      if (
        last &&
        last.id !== boss.id &&
        last.owner === ai &&
        !held.has(last.id) &&
        last.location === at.id &&
        free(last)
      ) {
        const merge = mergeFleet(ai, boss.id, last.id);
        if (canOrder(s, merge) === null) {
          held.add(boss.id);
          held.add(last.id);
          orders.push(merge);
          lead = last;
        }
      }
      // Only identified worlds and actual last sightings are valid objectives.
      const value = (p: Planet) =>
        Math.min(5, p.buildings.filter((b) => b.hp > 0).length) - hops(lead, p.id);
      const focus = targets.filter((p) => world(s, ai, p)).sort((a, b) => value(b) - value(a))[0];
      const memory = s.fog?.[ai] ?? {};
      const lastSeen = Object.keys(memory)
        .sort()
        .filter(
          (id) =>
            !seen.has(id) &&
            memory[id]!.owner &&
            getStance(s, ai, memory[id]!.owner!) === 'war' &&
            memory[id]!.kind === 'planet',
        )
        .sort((a, b) => memory[b]!.at - memory[a]!.at)[0];
      const to = focus?.id ?? lastSeen;
      if (to && move(lead, to) && lead === boss) {
        const escort = idle().find((f) => mother(f) && f.location === at.id);
        if (escort) move(escort, to);
      }
    }
  }
  // An assault already in progress wins over regrouping. New threats at
  // production sites call one relief group, never the entire assault force.
  const alarm = [c.heart, ...c.pits, ...c.synapses].find(
    (id) =>
      s.planets[id]?.owner === ai &&
      seen.has(id) &&
      Object.values(s.fleets).some(
        (f) =>
          f.location === id &&
          !f.movement &&
          getStance(s, ai, f.owner) === 'war' &&
          (f.bombarding || f.battleId || f.assaultLanding),
      ),
  );
  if (alarm) {
    const relief = idle()
      .filter(mother)
      .sort((a, b) => hops(a, alarm) - hops(b, alarm))[0];
    if (relief) move(relief, alarm);
  }
  for (const f of idle()) {
    const p = s.planets[f.location!]!;
    if (!world(s, ai, p) || !mother(f) || boss?.location === p.id) continue;
    const breach = c.breaches?.[f.id];
    if (breach?.target === p.id && s.time < breach.until) {
      held.add(f.id);
      continue;
    }
    if (!fortified(p, data) || has(f, 'swarm_borer')) continue;
    const start = [
      grow(f, 'swarm_borer'),
      ...(f.orbit !== 'near' ? [orbitFleet(ai, f.id)] : []),
      bombardFleet(ai, f.id, true),
    ];
    if (canOrderAll(s, start) === null) {
      held.add(f.id);
      orders.push(...start);
    }
  }

  const pincer = swarmRally(s, data, held, spare);
  if (pincer.change !== undefined) orders.push(act(ai, 'swarm.rally', pincer.change));
  for (const id of pincer.held) held.add(id);
  const moves = pincer.moves.map(m => moveFleet(ai, m.fleetId, m.to));
  if (pincer.strike) onPair?.(moves[0]!.id, moves[1]!.id);
  orders.push(...moves);

  // Scout first, then detach a small, fast raiding party from paid stock.
  // Empty garrisons are checked against current sight, never stale rumours.
  const exposed = targets.filter(
    (p) =>
      p.id !== c.operation?.target &&
      p.id !== pincer.change?.target &&
      p.id !== boss?.location &&
      !fortified(p, data) &&
      !p.garrison.some((u) => u.count > 0) &&
      p.buildings.some((b) => b.hp > 0) &&
      !Object.values(s.fleets).some((f) => f.location === p.id && f.owner === p.owner),
  );
  if (exposed.length) {
    const fast = idle().find(
      (f) => f.landing?.length && f.units.every((u) => u.unit === 'swarm_hunter'),
    );
    if (fast) {
      move(fast, exposed.sort((a, b) => hops(fast, a.id) - hops(fast, b.id))[0]!.id);
    } else {
      const from = idle().find(
        (f) =>
          s.planets[f.location!]!.owner === ai &&
          f.units.some((u) => u.unit === 'swarm_hunter' && u.count >= 4) &&
          f.landing?.some((u) => u.unit === 'swarm_lander' && u.count >= 2),
      );
      if (from) {
        const raid = splitFleet(
          ai,
          from.id,
          [{ unit: 'swarm_hunter', count: 2 }],
          [{ unit: 'swarm_lander', count: 1 }],
        );
        if (canOrder(s, raid) === null) {
          held.add(from.id);
          orders.push(raid);
        }
      }
    }
  }
  return orders;
}
