import { hoursToMs } from '../action/types';
import type { HandlerContext } from '../kernel/module';
import { getStance } from '../state/diplomacy';
import type { Fleet, GameState, Planet, ResourceBag } from '../state/gameState';
import { hasOrbit, isCapturable, isBombardable } from '../state/sectorKind';
import { identifiedNodes } from '../state/visibility';
import { recalled } from '../state/swarmRecall';
import type { GameData } from '../data/schemas';
import { canEquip } from './loadout';
import { fleetHolder, knowledgeOf } from './swarmNet';
import { canAfford, payCost } from './treasury';

type Colony = NonNullable<GameState['swarmColony']>;
export type Rendezvous = Omit<NonNullable<Colony['operation']>, 'until'>;

/** Internal driver commands. A commitment carries ids, never an enemy snapshot,
 * generated ships, a movement override or a player-provided deadline. */
export function rally(h: HandlerContext, owner: string, payload: unknown): void {
  const c = h.state.swarmColony;
  if (!c || owner !== c.owner || !h.ctx.config?.pveBoss) return h.reject('E_NOT_SWARM');
  if (payload === null) {
    delete c.operation;
    c.regroupAt = h.ctx.now + hoursToMs(h.ctx, 4);
    return;
  }
  if (!payload || typeof payload !== 'object') return h.reject('E_BAD_PAYLOAD');
  const { target, left, right, a, b, relay, post, scout } = payload as Rendezvous;
  const fleets = [
    left,
    right,
    ...(relay === undefined ? [] : [relay]),
    ...(scout === undefined ? [] : [scout]),
  ];
  if (
    new Set(fleets).size !== fleets.length ||
    fleets.some((id) => typeof id !== 'string' || h.state.fleets[id]?.owner !== owner) ||
    [target, a, b].some((id) => typeof id !== 'string') ||
    a === b ||
    (relay === undefined) !== (post === undefined) ||
    (post !== undefined && (typeof post !== 'string' || h.state.planets[post]?.owner !== owner))
  )
    return h.reject('E_BAD_PAYLOAD');
  const world = h.state.planets[target];
  if (
    !world?.owner ||
    getStance(h.state, owner, world.owner) !== 'war' ||
    !identifiedNodes(h.state, owner, h.ctx.data).has(target) ||
    ![a, b].every((id) => world.links?.includes(id) && h.state.planets[id]?.owner === owner)
  )
    return h.reject('E_NO_SIGNAL');
  if (c.operation || (c.regroupAt ?? 0) > h.ctx.now) return h.reject('E_FLEET_BUSY');
  c.operation = {
    target,
    left,
    right,
    a,
    b,
    ...(relay && post ? { relay, post } : {}),
    ...(scout ? { scout } : {}),
    until: h.ctx.now + hoursToMs(h.ctx, 12),
  };
}

export function fortified(p: Planet, data: GameData): boolean {
  return (
    hasOrbit(data, p) &&
    isCapturable(data, p) &&
    isBombardable(data, p) &&
    (p.garrison.reduce((n, u) => n + u.count, 0) >= 3 ||
      p.buildings.some((b) => b.hp > 0 && (data.buildings[b.type]?.aaDamage ?? 0) > 0))
  );
}

export function knowsHeavy(
  s: GameState,
  data: GameData,
  f: Fleet,
  window: number | null,
  now = s.time,
): boolean {
  if (!s.swarmMemory || !s.swarmNet) return false;
  const { known } = knowledgeOf(s, data, f.owner, fleetHolder(f.id), now);
  return recalled(s.swarmMemory, 'heavy', window, known) >= 2;
}

/** A local colony can spend its own stock on an existing, idle stack. The
 * entire stack must fit and be paid. Nothing is taken from a pending brood. */
export function growOrgan(h: HandlerContext, owner: string, payload: unknown): void {
  const c = h.state.swarmColony;
  if (!c || owner !== c.owner) return h.reject('E_NOT_SWARM');
  const { fleetId, organ } = (payload ?? {}) as { fleetId?: string; organ?: string };
  if (typeof fleetId !== 'string' || (organ !== 'swarm_spine' && organ !== 'swarm_borer'))
    return h.reject('E_BAD_PAYLOAD');
  const f = h.state.fleets[fleetId];
  if (
    !f ||
    f.owner !== owner ||
    !f.location ||
    f.movement ||
    f.battleId ||
    f.assaultLanding ||
    f.loading?.length ||
    f.unloading?.length ||
    f.aircraftLoading?.length
  )
    return h.reject('E_FLEET_BUSY');
  const data = h.ctx.data;
  if (organ === 'swarm_spine') {
    if (!knowsHeavy(h.state, data, f, null, h.ctx.now)) return h.reject('E_NO_SIGNAL');
  } else {
    const p = h.state.planets[f.location];
    if (
      !h.ctx.config?.pveBoss ||
      !p?.owner ||
      getStance(h.state, owner, p.owner) !== 'war' ||
      !fortified(p, data)
    )
      return h.reject('E_NO_SIGNAL');
  }
  const def = data.modules[organ];
  const stack = f.units.find(
    (u) =>
      u.unit === 'swarm_brood_mother' &&
      u.count > 0 &&
      canEquip(u.unit, data.units[u.unit]!, u.modules ?? [], organ, data).ok,
  );
  if (!def || !stack || f.units.some((u) => u.modules?.includes(organ)))
    return h.reject('E_NOT_BUILDABLE');
  const cost: ResourceBag = {};
  for (const [k, v] of Object.entries(def.cost)) cost[k] = stack.count * v;
  const purse = h.state.players[owner]!.resources;
  if (!canAfford(purse, cost)) return h.reject('E_NO_FUNDS');
  payCost(purse, cost);
  (stack.modules ??= []).push(organ);
  if (organ === 'swarm_borer') {
    (c.breaches ??= {})[fleetId] = { target: f.location, until: h.ctx.now + hoursToMs(h.ctx, 2) };
  }
}
