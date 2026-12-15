import {
  fleetProvincePace,
  knownClosed,
  isCapturable,
  isForkSite,
  planRoute,
  type Action,
  type GameState,
  type MatchConfig,
} from '../../packages/shared-core/src/index';
import { corridorVeto } from '../../packages/shared-core/src/state/corridor';
import { data } from './gameData';

function foreignFleetPositions(state: GameState, seat: string): Set<string> {
  const occupied = new Set<string>();
  for (const fleet of Object.values(state.fleets)) {
    if (fleet.owner === seat) continue;
    if (fleet.location) occupied.add(fleet.location);
    const move = fleet.movement;
    if (move) {
      occupied.add(move.to);
      if (move.destination) occupied.add(move.destination);
    }
  }
  return occupied;
}

/** First hop to each free province on this fleet's frontier. A claimable neutral
 * world is a destination, never a shortcut to the next colony. */
export function botFrontier(
  state: GameState,
  seat: string,
  start: string,
  fleetId?: string,
): Map<string, string> {
  const frontier = new Map<string, string>();
  const occupied = foreignFleetPositions(state, seat);
  const queue = [start];
  const visited = new Map([[start, start]]);
  const veto = corridorVeto(state, fleetId);
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!;
    for (const id of [...(state.planets[at]?.links ?? [])].sort()) {
      if (visited.has(id) || veto?.(at, id)) continue;
      const p = state.planets[id];
      if (!p || isForkSite(p) || (p.owner !== null && p.owner !== seat) || occupied.has(id))
        continue;
      const first = at === start ? id : visited.get(at)!;
      visited.set(id, first);
      if (p.owner === null && isCapturable(data, p)) frontier.set(id, first);
      else queue.push(id);
    }
  }
  return frontier;
}

const domestic = new Set([
  'building.construct',
  'building.upgrade',
  'building.repair',
  'unit.build',
  'technology.research',
  'market.list',
  'market.take',
  'market.cancel',
  'fleet.launch',
  'fleet.merge',
  'fleet.split',
  'fleet.stop',
  'army.load',
  'hero.spawn',
  'hero.install',
]);

/** Applied to the complete slice again at dispatch: an empty destination or a
 * defending fleet's target can change hands while waiting in the scheduler. */
export function defensiveBotOrder(state: GameState, action: Action, config?: MatchConfig): boolean {
  const seat = action.playerId;
  const p = action.payload as {
    fleetId?: string;
    targetId?: string;
    to?: string;
    planetId?: string;
    at?: { x: number; y: number };
  };
  const fleet = p?.fleetId ? state.fleets[p.fleetId] : undefined;
  const here = fleet?.location ? state.planets[fleet.location] : undefined;
  if (action.type === 'fleet.retreat')
    return !!fleet && (!p.to || state.planets[p.to]?.owner === seat);
  if (action.type === 'fleet.move' || action.type === 'fleet.assault') {
    if (!fleet || !here) return false;
    const occupied = foreignFleetPositions(state, seat);
    const permitted = (id: string) => {
      const owner = state.planets[id]?.owner;
      return owner === seat || (owner === null && !occupied.has(id));
    };
    if (action.type === 'fleet.assault') return here.owner === null && !occupied.has(here.id);
    if (!p.to || !permitted(p.to)) return false;
    const route = planRoute(
      state,
      here.id,
      p.to,
      undefined,
      corridorVeto(state, fleet.id),
      fleetProvincePace(state, seat, config),
    );
    return !!route && route.every((id) => permitted(id) && !knownClosed(state, seat, id));
  }
  if (action.type === 'fleet.engage')
    return (
      !!here &&
      here.owner === seat &&
      !!p.targetId &&
      state.fleets[p.targetId]?.location === here.id
    );
  if (action.type === 'army.unload' || action.type === 'fleet.layMines')
    return here?.owner === seat;
  if (action.type === 'shuttle.patrol') {
    const base = p.planetId ? state.planets[p.planetId] : undefined;
    return base?.owner === seat && p.at?.x === base.position.x && p.at.y === base.position.y;
  }
  return domestic.has(action.type);
}
