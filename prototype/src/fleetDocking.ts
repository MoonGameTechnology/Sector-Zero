import type { DomainEvent, Fleet, GameState } from '../../packages/shared-core/src/index';
import type { FleetGauge } from './fleetGauge';
import type { HullPose } from './fleetLossArt';
import { lastHull } from './fleetLosses';
import { motionOn } from './graphicsPrefs';

type Point = { x: number; y: number };
export interface DockBadge {
  owner: string;
  ships: number;
  ship: Point;
  planet: Point | null;
  cx: number;
  cy: number;
  model: FleetGauge;
}

export interface Dock {
  start: number;
  location: string | null;
  home: DockBadge;
  incoming: { id: string; badge: DockBadge; pose: HullPose }[];
}

export interface Undocking {
  start: number;
  from: string;
  to: string;
  bearing: number;
  home: DockBadge;
  location: string | null;
  lane?: { from: string; to: string; moving: boolean };
}

export const CONTACT = 424;
export const RELEASE = 100;
const splits = new Map<string, Undocking>();
const LIFE = 820;
const docks = new Map<string, Dock>();

export function clearDocking(): void {
  docks.clear();
  splits.clear();
}

export function smoothStep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function forgetSplit(id: string): void {
  const cue = splits.get(id);
  if (!cue) return;
  splits.delete(cue.from);
  splits.delete(cue.to);
}

function stillSplitting(f: Fleet | undefined, cue: Undocking): boolean {
  if (!f || f.owner !== cue.home.owner || f.battleId || f.location !== cue.location) return false;
  const lane = f.movement ?? f.edge;
  if (!cue.lane) return !lane;
  return (
    !!lane &&
    !!f.movement === cue.lane.moving &&
    lane.from === cue.lane.from &&
    lane.to === cue.lane.to
  );
}

// Validate the pair before computing either anchor. A new order, battle or
// snapshot may have superseded the split before the first rendered frame.
export function prepareUndocking(s: GameState, me: string, now: number, detailed: boolean): void {
  if (!splits.size) return;
  if (!detailed || !motionOn()) return splits.clear();
  for (const [id, cue] of splits) {
    if (id !== cue.from) continue;
    if (
      now - cue.start >= LIFE ||
      cue.home.owner !== me ||
      !stillSplitting(s.fleets[id], cue) ||
      !stillSplitting(s.fleets[cue.to], cue)
    )
      forgetSplit(id);
  }
}

export function undocking(id: string): Undocking | undefined {
  return splits.get(id);
}

export function hullReveal(id: string, now: number): number {
  const cue = splits.get(id);
  return cue?.to === id ? smoothStep((now - cue.start - RELEASE - 40) / 140) : 1;
}

// Only confirmed events animate. A missing fleet is not evidence of a merger,
// and a new contact is not evidence of a split.
export function noteDocking(
  s: GameState,
  me: string,
  event: DomainEvent,
  start: number,
  previous: (id: string) => DockBadge | null,
): void {
  const p = event.payload as {
    owner?: string;
    from?: string;
    into?: string;
    to?: string;
    unobservedBy?: string;
  };
  if (!p?.from || p.owner !== me || p.unobservedBy === me || !motionOn()) return;
  if (event.type === 'fleet.split') {
    const source = s.fleets[p.from];
    const home = previous(p.from);
    const pose = lastHull(p.from);
    if (
      !p.to ||
      !source ||
      !home ||
      home.owner !== me ||
      !pose ||
      previous(p.to) ||
      splits.get(p.from)?.to === p.to
    )
      return;
    const lane = source.movement ?? source.edge;
    const cue: Undocking = {
      start,
      from: p.from,
      to: p.to,
      // A hero portrait keeps its badge below the hull, without a radial tether.
      bearing: home.planet
        ? Math.atan2(home.ship.y - home.planet.y, home.ship.x - home.planet.x)
        : pose.angle - Math.PI / 2,
      home,
      location: source.location,
      lane: lane ? { from: lane.from, to: lane.to, moving: !!source.movement } : undefined,
    };
    if (!stillSplitting(source, cue) || !stillSplitting(s.fleets[p.to], cue)) return;
    forgetSplit(p.from);
    docks.delete(p.from);
    splits.set(p.from, cue);
    splits.set(p.to, cue);
    if (splits.size > 24) forgetSplit(splits.keys().next().value!);
    return;
  }
  if (event.type !== 'fleet.merged' || !p.into) return;
  const fleet = s.fleets[p.into];
  if (!fleet || fleet.owner !== me || fleet.movement || fleet.battleId || s.fleets[p.from]) return;
  forgetSplit(p.from);
  forgetSplit(p.into);
  const home = previous(p.into);
  const badge = previous(p.from);
  const pose = lastHull(p.from);
  if (!home || !badge || !pose || home.owner !== me || badge.owner !== me || !lastHull(p.into))
    return;
  // A catch-up snapshot can skip an entire flight. Don't draw a shortcut across the map.
  if (Math.hypot(home.ship.x - badge.ship.x, home.ship.y - badge.ship.y) > 180) return;
  const active = docks.get(p.into);
  if (active && start - active.start < LIFE && active.incoming.some((i) => i.id === p.from)) return;
  const dock: Dock =
    active && start - active.start < CONTACT
      ? active
      : { start, home, location: fleet.location, incoming: [] };
  // Simultaneous arrivals share one contact and one authoritative final count.
  if (dock.incoming.length < 3) dock.incoming.push({ id: p.from, badge, pose });
  docks.set(p.into, dock);
  if (docks.size > 12) docks.delete(docks.keys().next().value!);
}

export function activeDock(f: Fleet, now: number): Dock | undefined {
  const dock = docks.get(f.id);
  if (!dock) return;
  if (
    now - dock.start >= LIFE ||
    f.movement ||
    f.battleId ||
    f.owner !== dock.home.owner ||
    f.location !== dock.location ||
    !motionOn()
  ) {
    docks.delete(f.id);
    return;
  }
  return dock;
}

// Removing a neighbour changes orbit slots immediately. Keep the receiver on
// its old bearing until contact and ease onto the new slot along the short arc.
// Drawing and picking use this same anchor. The world position never changes.
export function dockingAngle(f: Fleet, angle: number): number {
  const split = splits.get(f.id);
  if (!split && !docks.has(f.id)) return angle;
  const now = performance.now();
  let delta: number;
  let progress: number;
  if (split) {
    // Both slots grow out of the original orbit. On a road the simulation
    // positions are unchanged and only the badges fan out.
    const age = now - split.start;
    delta = split.bearing - angle;
    progress =
      split.from === f.id
        ? smoothStep((age - 45) / 505)
        : 1 - (1 - Math.min(1, Math.max(0, (age - RELEASE) / 435))) ** 1.85;
  } else {
    const dock = activeDock(f, now);
    if (!dock?.home.planet) return angle;
    const { planet, ship } = dock.home;
    delta = Math.atan2(ship.y - planet.y, ship.x - planet.x) - angle;
    progress = smoothStep((now - dock.start - 350) / 430);
  }
  return angle + Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - progress);
}

export function finishDockFrame(visible: ReadonlyMap<string, DockBadge>, detailed: boolean): void {
  for (const id of splits.keys()) if (!detailed || !visible.has(id)) forgetSplit(id);
  for (const id of docks.keys()) if (!detailed || !visible.has(id)) docks.delete(id);
}
