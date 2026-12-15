import { journeyDestination, type Fleet, type FleetMovement, type GameState } from '../../packages/shared-core/src/index';
import { ctx } from './protoKernel';
import { estimatedRouteArrival } from './travelEta';

// Keep the expensive part of the estimate per world snapshot. Only the displayed
// countdown changes between frames, even on a route with many forks.
type Estimate = { movement: FleetMovement; boosted: boolean; arrival: number };
const estimates = new WeakMap<GameState, WeakMap<Fleet, Estimate>>();

export function fleetRouteArrival(s: GameState, f: Fleet, mv: FleetMovement, boosted = s.forcedMarch?.[f.id] === true): number {
  if (!mv.path?.length && journeyDestination(mv) === mv.to) return mv.arrivesAt;
  let routes = estimates.get(s);
  if (!routes) estimates.set(s, routes = new WeakMap());
  const cached = routes.get(f);
  if (cached?.movement === mv && cached.boosted === boosted) return cached.arrival;
  const arrival = estimatedRouteArrival(s, f, mv, ctx(s.time, s), boosted);
  routes.set(f, { movement: mv, boosted, arrival });
  return arrival;
}
