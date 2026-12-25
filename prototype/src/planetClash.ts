/** A planet fight starts at the node. Only the screen badges fan out to their combat
 * slots. Never use the orbit radius for travel, contact, targeting or damage. */
import type { Battle, Fleet, GameState } from '../../packages/shared-core/src/index';
import type { StanceSlot } from '../../decisions/battleStance';
import { smooth } from './roadClash';

interface Pose {
  node: string;
  /** A ship arriving by lane starts at the centre, with no orbit angle. */
  angle: number | null;
  heading: number;
}
interface Contact {
  start: number;
  age: number;
  poses: Map<string, Pose>;
  spread: number;
  rise: number;
  links: number;
  label: number;
}

const previous = new Map<string, Pose>();
// A null entry marks an existing or already played fight, including a loaded snapshot.
const contacts = new Map<string, Contact | null>();
const fightingWorlds = new Set<string>();

export function clearPlanetClashes(): void {
  previous.clear();
  contacts.clear();
  fightingWorlds.clear();
}

/** Only visible hulls contribute a display pose. Never cache screen coordinates across zooms. */
export function rememberPlanetPose(f: Fleet, heading: number, live: boolean): void {
  const node = f.movement?.to ?? f.location;
  if (!node || f.edge) return;
  const angle = f.movement ? null : heading - (live ? Math.PI / 2 : 0);
  previous.set(f.id, { node, angle, heading });
}

/** Only battle.started can initiate an effect. Joining a fight never restarts it. */
export function notePlanetStart(b: Battle, now: number): void {
  if (contacts.has(b.id)) return;
  const poses = new Map<string, Pose>();
  for (const { ref } of b.sides) {
    if (ref.kind !== 'fleet') continue;
    const pose = previous.get(ref.fleetId);
    if (pose?.node === b.location) poses.set(ref.fleetId, pose);
  }
  contacts.set(b.id, { start: now, age: 0, poses, spread: 0, rise: 0, links: 0, label: 0 });
}

/** Road interceptions also have phase 'orbital' and name a nearby node. Check
 * the actual participants at the planet, never just the location of the battle. */
function visibleOpponents(s: GameState, b: Battle, seen: (f: Fleet) => boolean): boolean {
  let first: Fleet | undefined;
  for (const { ref } of b.sides) {
    if (ref.kind !== 'fleet') continue;
    const f = s.fleets[ref.fleetId];
    if (!f || f.battleId !== b.id || f.location !== b.location || f.edge || f.movement || !seen(f))
      continue;
    if (first && first.owner !== f.owner) return true;
    first = f;
  }
  return false;
}

export function preparePlanetClashes(
  s: GameState,
  now: number,
  animate: boolean,
  known: (b: Battle) => boolean,
  seen: (f: Fleet) => boolean,
): void {
  previous.clear();
  fightingWorlds.clear();
  for (const id of contacts.keys()) if (!s.battles[id]) contacts.delete(id);
  for (const b of Object.values(s.battles)) {
    if (b.phase !== 'orbital' || s.planets[b.location]?.kind !== 'planet') {
      contacts.delete(b.id);
      continue;
    }
    const visible = known(b) && visibleOpponents(s, b, seen);
    if (visible) fightingWorlds.add(b.location);
    const c = contacts.get(b.id);
    if (c === null) continue;
    if (!c || !animate || !visible || s.match.status === 'ended' || now - c.start >= 1380) {
      contacts.set(b.id, null);
      continue;
    }
    c.age = Math.max(0, now - c.start);
    c.spread = smooth((c.age - 120) / 650);
    c.rise = smooth((c.age - 440) / 820);
    c.links = smooth((c.age - 500) / 570);
    c.label = smooth((c.age - 800) / 530);
  }
}

export function planetClash(id: string): Contact | undefined {
  return contacts.get(id) ?? undefined;
}

export function planetInCombat(node: string): boolean {
  return fightingWorlds.has(node);
}

/** Move the count from below the incoming ship to the outside of its new slot. */
export function badgeSpread(f: Fleet): number {
  const c = f.battleId && contacts.get(f.battleId);
  return c && c.poses.get(f.id)?.angle === null ? c.spread : 1;
}

function turn(from: number, to: number, ratio: number): number {
  const delta = to - from;
  return from + Math.atan2(Math.sin(delta), Math.cos(delta)) * ratio;
}

export function planetClashSlot(f: Fleet, slot: StanceSlot, radius: number) {
  const c = f.battleId && contacts.get(f.battleId);
  const pose = c && c.poses.get(f.id);
  if (!c || !pose || c.spread >= 1) return { ...slot, radius };
  return {
    radius: pose.angle === null ? radius * c.spread : radius,
    angle: pose.angle === null ? slot.angle : turn(pose.angle, slot.angle, c.spread),
    heading: turn(pose.heading, slot.heading, c.spread),
  };
}
