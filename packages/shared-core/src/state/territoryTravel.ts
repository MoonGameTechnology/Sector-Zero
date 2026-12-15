import type { Context } from '../action/types';
import { getStance } from './diplomacy';
import type { GameState, PlanetId, PlayerId } from './gameState';
import { knownOwner } from './knownOwner';
import { crossingT, forkTAtStart, laneRoadLength, legEndT } from './roads';

export type ProvincePace = (id: PlanetId) => number;

/** Use map knowledge so a course and its ETA cannot scout an unseen enemy. */
export function fleetProvincePace(
  state: GameState, playerId: PlayerId, config: Context['config'],
): ProvincePace | undefined {
  if (!config?.territoryMovementSpeed) return undefined;
  return id => {
    const owner = knownOwner(state, playerId, id);
    if (owner === playerId) return 1.2;
    return owner !== null && getStance(state, playerId, owner) === 'war' ? 0.8 : 1;
  };
}

/** For a lane interval, distance at base speed before and after the province border. */
export function laneTravel(
  state: GameState, from: PlanetId, to: PlanetId, startT: number, endT: number, pace?: ProvincePace,
): { length: number; borderT?: number; beforeBorder?: number } {
  const length = laneRoadLength(state, from, to);
  if (!pace) return { length: length * (endT - startT) };
  const fromPace = pace(from);
  const toPace = pace(to);
  if (fromPace === toPace) return { length: length * (endT - startT) / fromPace };
  const borderT = crossingT(state, from, to);
  const split = Math.max(startT, Math.min(endT, borderT));
  const before = length * (split - startT) / fromPace;
  const after = length * (endT - split) / toPace;
  return { length: before + after, ...(before > 0 && after > 0 ? { borderT, beforeBorder: before } : {}) };
}

/** Weighted route length, with the same forks and lane stops as the movement scheduler. */
export function routeTravelLength(
  state: GameState, from: PlanetId, hops: readonly PlanetId[], pace?: ProvincePace, startT = 0, parkT = 1,
): number {
  let total = 0;
  for (const [index, to] of hops.entries()) {
    if (!state.planets[from] || !state.planets[to]) break;
    const after = hops[index + 1];
    const endT = legEndT(state, from, to, after, startT, parkT);
    total += laneTravel(state, from, to, startT, endT, pace).length;
    startT = endT < 1 && after !== undefined ? forkTAtStart(state, to, after) : 0;
    from = to;
  }
  return total;
}
