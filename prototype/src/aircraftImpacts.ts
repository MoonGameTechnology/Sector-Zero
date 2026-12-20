import { type DomainEvent, type GameState } from '../../packages/shared-core/src/index';
import type { ShipShapeId } from '../../packages/client/src/shipShapes';
import { MAX_LOSS_GLYPHS, paintWingHit, WING_HIT_MS, type WingHit } from './aircraftImpactArt';
import { fleetAnchor, strikeWorldPos } from './fleetGeometry';
import { data } from './gameData';
import { motionOn } from './graphicsPrefs';
import { unworld, visible, world } from './mapCamera';
import { PD_TRAVEL_MS } from './flakTiers';
import { fleetKnown, fleetSeen, known } from './mapFog';
import { patrolPose } from './patrolPose';
import type { StrikeTrail } from './strikeTrail';
import { unitShape } from './unitGlyphs';

type Point = { x: number; y: number };
interface Cue extends WingHit {
  impact: Point;
  origin: Point | null;
  at: number;
}
const cues: Cue[] = [];
// The gun and the loss share the same displayed patrol position and clock.
const contacts = new WeakMap<DomainEvent, { impact: Point; at: number }>();
export function defenseContact(event: DomainEvent) { return contacts.get(event); }
const drawn = new Map<string, { wing: StrikeTrail; heading: number; faction?: string }>();

// Foreign patrols carry no strike id. Match only a unique visible station and owner.
const patrols = new Map<string, (Point & { heading: number }) | null>();
const stationKey = (owner: string, p: Point) => owner + ':' + p.x + ':' + p.y;
export function resetSeenPatrols(): void { patrols.clear(); }
export function rememberSeenPatrol(owner: string, at: Point, pose: Point & { heading: number }): void {
  const key = stationKey(owner, at);
  patrols.set(key, patrols.has(key) ? null : pose);
}

export function resetDrawnWings(): void { drawn.clear(); }
export function rememberDrawnWing(wing: StrikeTrail, heading: number, faction?: string): void {
  drawn.set(wing.id, { wing, heading, faction });
}
export function clearAircraftImpacts(): void { cues.length = 0; drawn.clear(); resetSeenPatrols(); }

interface Hit {
  fleetId?: string; damage: number; downed: number; impact?: Point; strikeId: string;
  owner?: string; targetOwner?: string; targetId?: string;
}
function replyOrigin(s: GameState, me: string, id: string, encounters: Map<string, Point>): Point | null {
  const at = encounters.get(id);
  if (at) return at;
  const fleet = s.fleets[id];
  if (fleet && (fleet.owner === me || fleetSeen(fleet))) {
    const anchor = fleetAnchor(fleet);
    if (anchor) return unworld(anchor);
  }
  const planet = s.planets[id];
  return planet && (planet.owner === me || known(id)) ? planet.position : null;
}

function wingShape(units: StrikeTrail['units'], index: number, faction?: string): ShipShapeId {
  for (const stack of units) {
    if (index < stack.count) {
      const def = data.units[stack.unit];
      return (def && unitShape(def, stack.unit, faction)) || 'fighter';
    }
    index -= stack.count;
  }
  return 'fighter';
}

export function receiveAircraftImpacts(s: GameState, me: string, events: DomainEvent[], at: number): void {
  const encounters = new Map<string, Point>();
  const remaining = new Map<string, number>();
  for (const event of events) {
    const reply = event.type === 'shuttle.repelled';
    if (!reply && event.type !== 'pd.fired' && event.type !== 'shuttle.intercepted') continue;
    const p = event.payload as Hit;
    if ((p.owner !== me && p.targetOwner !== me) || !(p.damage > 0)) continue;
    const mine = (reply ? p.owner : p.targetOwner) === me;
    const impact = p.impact ?? (mine ? strikeWorldPos(p.strikeId) : null);
    if (!impact || !Number.isFinite(impact.x) || !Number.isFinite(impact.y)) continue;
    const last = mine ? drawn.get(p.strikeId) : undefined;
    const radius = last?.wing.patrolRadius;
    const onStation = radius && last.wing.at.x === impact.x && last.wing.at.y === impact.y;
    const patrol = !mine && p.targetOwner ? patrols.get(stationKey(p.targetOwner, impact)) : null;
    const pose = onStation ? patrolPose(world(impact), impact, radius, at) : patrol;
    const point = pose ? unworld(pose) : impact;
    const origin = reply && p.targetId ? replyOrigin(s, me, p.targetId, encounters) : null;
    encounters.set(p.strikeId, point);
    const downed = Math.max(0, Math.floor(p.downed) || 0);
    const count = Math.max(1, downed, remaining.get(p.strikeId) ?? last?.wing.machines ?? 0);
    remaining.set(p.strikeId, count - downed);
    const shapes = last ? Array.from({ length: Math.min(MAX_LOSS_GLYPHS, downed) },
      (_, i) => wingShape(last.wing.units, count - i - 1, last.faction)) : [];
    const gun = event.type === 'pd.fired' && p.fleetId && s.fleets[p.fleetId];
    const traced = gun && (gun.owner === me || fleetKnown(gun)) && motionOn();
    if (traced) contacts.set(event, { impact: point, at });
    cues.push({
      impact: point, origin, at: traced ? at + PD_TRAVEL_MS : at,
      heading: pose?.heading ?? last?.heading ?? 0, count, downed, shapes,
    });
    if (cues.length > 32) cues.shift();
  }
}

export function drawAircraftImpacts(ctx: CanvasRenderingContext2D, now: number): void {
  for (let i = cues.length - 1; i >= 0; i--) {
    const cue = cues[i]!;
    const t = (now - cue.at) / WING_HIT_MS;
    if (t >= 1) { cues.splice(i, 1); continue; }
    const to = world(cue.impact);
    if (!visible(to, 90)) continue;
    const from = cue.origin && world(cue.origin);
    // Icons at the same map coordinate still have a visible muzzle and a near wing.
    if (from && Math.hypot(from.x - to.x, from.y - to.y) < 3) {
      to.x += Math.cos(cue.heading) * 9;
      to.y += Math.sin(cue.heading) * 9;
    }
    paintWingHit(ctx, cue, from, to, t, motionOn());
  }
}
