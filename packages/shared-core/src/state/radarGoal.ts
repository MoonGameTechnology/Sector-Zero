import type { FleetResume, GameState, RoadPoint } from './gameState';
import type { SignatureContact } from './radarSignals';
import { laneRoad, polylineLength } from './roads';
import { isCorridorEdge } from './corridor';

export type RadarAddress = Pick<SignatureContact, 'location' | 'position'>;

export function separation(a: RoadPoint, b: RoadPoint): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

/** Project the public blip onto the nearest road. In particular a shared trunk must
 * never disclose which of the roads the emitter actually intends to take. */
export function radarGoal(state: GameState, { location, position }: RadarAddress): FleetResume {
  let goal: FleetResume = { to: location };
  if (!position) return goal;
  let best = Infinity;
  for (const to of [...(state.planets[location]?.links ?? [])].sort()) {
    if (isCorridorEdge(state, location, to)) continue;
    const points = laneRoad(state, location, to);
    if (!points) continue;
    const length = polylineLength(points);
    let offset = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const span = dx * dx + dy * dy;
      if (!span) continue;
      const u = Math.max(0, Math.min(1, ((position.x - a.x) * dx + (position.y - a.y) * dy) / span));
      const d = separation(position, { x: a.x + dx * u, y: a.y + dy * u });
      if (d < best) {
        best = d;
        const t = (offset + Math.sqrt(span) * u) / length;
        goal = t <= 0 ? { to: location } : t >= 1 ? { to } : { toEdge: { from: location, to, t } };
      }
      offset += Math.sqrt(span);
    }
  }
  return goal;
}
