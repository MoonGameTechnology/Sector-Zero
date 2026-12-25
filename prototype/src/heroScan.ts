import type { DomainEvent, Fleet, GameState } from '../../packages/shared-core/src/index';
import type { AbilityRing } from './abilityRings';
import { sat } from './heroLight';

type Point = { x: number; y: number };
interface Cast {
  owner: string;
  until: number;
  center: string;
  start?: number;
  contacts?: Map<string, number>;
  worlds?: Map<string, number>;
}

const casts = new Map<string, Cast>();
const seenFleets = new Set<string>();
const explored = new Set<string>();
let lastIdentify: ReadonlySet<string> | undefined;
const active: Cast[] = [];

export function clearScanCasts(): void {
  casts.clear();
  seenFleets.clear();
  explored.clear();
  lastIdentify = undefined;
  active.length = 0;
}

// A saved zone restores the boundary only. Even a skipped animation consumes the event.
export function noteScanCast(
  s: GameState,
  me: string,
  event: DomainEvent,
  now: number,
  motion: boolean,
): void {
  if (event.type !== 'hero.revealed') return;
  const p = event.payload as {
    owner?: string;
    heroId?: string;
    center?: string;
    until?: number;
    radius?: number;
    unobservedBy?: string;
  };
  if (
    !p?.heroId ||
    p.owner !== me ||
    p.unobservedBy === me ||
    !p.until ||
    p.until <= s.time ||
    !p.center ||
    !s.planets[p.center]
  )
    return;
  const hero = s.heroes?.[p.heroId];
  if (
    !hero?.alive ||
    hero.owner !== me ||
    !hero.activeReveals?.some(
      (r) => r.center === p.center && r.until === p.until && r.radius === p.radius && r.radius > 0,
    )
  )
    return;
  const prev = casts.get(p.heroId);
  if (prev?.owner === me && prev.until >= p.until) return;
  casts.set(p.heroId, {
    owner: me,
    center: p.center,
    until: p.until,
    start: motion ? now : undefined,
  });
  if (casts.size > 32) casts.delete(casts.keys().next().value!);
}

// Real seconds, independent of the simulation clock. Invert the same curve for contact timing.
const launch = 0.22,
  travel = 1.79,
  power = 1.26;
export const scanFront = (t: number) => 1 - (1 - sat((t - launch) / travel)) ** power;

function mark(hits: Map<string, number>, id: string, pos: Point, ring: AbilityRing, start: number) {
  const d = Math.hypot(pos.x - ring.x, pos.y - ring.y) / ring.radius;
  if (d <= 1) hits.set(id, start + 1000 * (launch + travel * (1 - (1 - d) ** (1 / power))));
}

// Called after the ordinary fog check, before viewport culling.
export function rememberScanFleet(id: string): void {
  seenFleets.add(id);
}

export function prepareScans(
  s: GameState,
  me: string,
  rings: readonly AbilityRing[],
  now: number,
  motion: boolean,
  identify: ReadonlySet<string> | undefined,
  visiblePosition: (f: Fleet) => Point | null,
): void {
  active.length = 0;
  for (const [id, cue] of casts) {
    if (cue.start === undefined) continue;
    const ring = rings.find(
      (r) => r.scan?.heroId === id && r.scan.until === cue.until && r.scan.center === cue.center,
    );
    if (!motion || !ring || cue.owner !== me || now - cue.start >= 2750) {
      cue.start = undefined;
      cue.contacts = undefined;
      cue.worlds = undefined;
      continue;
    }
    // Freeze the delta on the first frame only. A later sighting or a pan cannot create a hit.
    if (!cue.contacts) {
      cue.contacts = new Map();
      cue.worlds = new Map();
      if (identify && lastIdentify) {
        for (const node of identify) {
          const p = s.planets[node];
          if (p && p.owner !== me && !explored.has(node))
            mark(cue.worlds, node, p.position, ring, cue.start);
        }
        for (const f of Object.values(s.fleets)) {
          if (f.owner === me || f.battleId || seenFleets.has(f.id)) continue;
          const pos = visiblePosition(f);
          if (pos) mark(cue.contacts, f.id, pos, ring, cue.start);
        }
      }
    }
    active.push(cue);
  }
  seenFleets.clear();
  if (identify !== lastIdentify) {
    lastIdentify = identify;
    if (identify) for (const id of identify) explored.add(id);
    for (const id of (s as { remembered?: string[] }).remembered ?? []) explored.add(id);
  }
}

export function scanSeconds(ring: AbilityRing, now: number): number | undefined {
  if (!ring.scan) return;
  const cue = casts.get(ring.scan.heroId);
  if (cue?.start !== undefined && cue.until === ring.scan.until && cue.center === ring.scan.center)
    return Math.max(0, now - cue.start) / 1000;
  return undefined;
}

// Consulted only for objects still visible. The earlier wave takes precedence in an overlap.
export function scanAge(kind: 'contacts' | 'worlds', id: string, now: number): number | undefined {
  if (!active.length) return;
  let hit = Infinity;
  for (const cue of active) hit = Math.min(hit, cue[kind]?.get(id) ?? Infinity);
  if (hit < Infinity && now - hit < 700) return (now - hit) / 1000;
  return undefined;
}
