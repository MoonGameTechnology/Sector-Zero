import { terminalCasualties } from '../../packages/shared-core/src/util/terminalCasualties';
import type { DomainEvent, Fleet, GameState } from '../../packages/shared-core/src/index';
import type { ShipShapeId } from '../../packages/client/src/shipShapes';
import { LOSS_MS, paintFleetLoss, type HullPose } from './fleetLossArt';
import { RAIL_CHARGE_MS, RAIL_TRAVEL_MS } from './flakTiers';
import { motionOn } from './graphicsPrefs';
import { unworld, visible, world } from './mapCamera';
import { known } from './mapFog';

type Point = { x: number; y: number };
interface Seen extends HullPose {
  owner: string;
  battle?: string | null;
  planet: string | null;
  point: Point;
}
const drawn = new Map<string, Seen>();
const cues: { id: string; pose: Seen; start: number }[] = [];
const MAX_LOSSES = 12;

/** Only the last map frame is eligible. A radar contact has no hull to break up. */
export function beginFleetFrame(): void {
  drawn.clear();
}
export function rememberHull(
  f: Fleet,
  anchor: Point & { ang: number },
  shape: ShipShapeId,
  color: string,
  scale: number,
  detail: boolean,
): void {
  drawn.set(f.id, {
    owner: f.owner,
    battle: f.battleId,
    planet: f.battleId && !f.movement && !f.edge ? f.location : null,
    point: unworld(anchor),
    angle: anchor.ang,
    shape,
    color,
    scale,
    detail,
  });
}
export function lastHull(id: string): Seen | undefined {
  return drawn.get(id);
}
export function clearFleetLosses(): void {
  drawn.clear();
  cues.length = 0;
}
export function lostHullPoint(id: string): Point | undefined {
  return cues.find(c => c.id === id)?.pose.point;
}

export function receiveFleetLosses(
  s: GameState,
  me: string,
  events: DomainEvent[],
  at: number,
): void {
  if (!drawn.size || !motionOn()) return;
  // Solo gets the full batch. In multiplayer only the server can pair a foreign
  // casualty with the private fleet.destroyed event.
  const final = terminalCasualties(events);
  const railHits = new Set<string>();
  for (const event of events) {
    if (event.type === 'aa.fired') {
      const shot = event.payload as { tier: string; planetId: string; fleetId: string };
      if (shot.tier === 'orbital' && known(shot.planetId)) railHits.add(shot.fleetId);
    }
    if (event.type !== 'unit.died' && event.type !== 'fleet.destroyed') continue;
    const p = event.payload as {
      owner?: string;
      fleetId?: string;
      spent?: boolean;
      fleetLost?: boolean;
      at?: string;
      battleId?: string;
      unobservedBy?: string;
    };
    if (!p?.fleetId || p.spent || p.unobservedBy === me || s.fleets[p.fleetId]) continue;
    const pose = drawn.get(p.fleetId);
    if (!pose || pose.owner !== p.owner) continue;
    if (event.type === 'fleet.destroyed') {
      if (p.owner !== me) continue;
    } else if (
      p.fleetLost !== true &&
      !(final.has(event) && (known(p.at) || (pose.battle && pose.battle === p.battleId)))
    )
      continue;
    drawn.delete(p.fleetId);
    const delay = railHits.has(p.fleetId) ? RAIL_CHARGE_MS + RAIL_TRAVEL_MS : 0;
    cues.push({ id: p.fleetId, pose, start: at + delay });
    if (cues.length > MAX_LOSSES) cues.shift();
  }
}

/** Keep the same label slot while fragments still occupy the combat formation. */
export function lossAtPlanet(node: string): boolean {
  return cues.some((cue) => cue.pose.planet === node);
}

export function drawFleetLosses(ctx: CanvasRenderingContext2D, now: number): void {
  if (!cues.length) return;
  if (!motionOn()) {
    cues.length = 0;
    return;
  }
  for (let i = cues.length - 1; i >= 0; i--) {
    const { pose, start } = cues[i]!;
    const age = now - start;
    if (age >= LOSS_MS) {
      cues.splice(i, 1);
      continue;
    }
    const point = world(pose.point);
    if (visible(point, 72))
      paintFleetLoss(ctx, pose, point, Math.max(0, age), pose.detail && cues.length <= 4);
  }
}
