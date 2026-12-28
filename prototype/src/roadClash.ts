/** Screen-only formation for a confirmed interception. The server pins BOTH fleets
 * to one point, often with the same edge direction. Never feed these offsets back
 * into travel, range, fog or the position of the fight. */
import {
  getStance,
  laneRoad,
  type Battle,
  type Fleet,
  type GameState,
} from '../../packages/shared-core/src/index';
import { battleStance, type StanceSlot } from '../../decisions/battleStance';
import { battleBadgePoint } from '../../decisions/battleTap';
import { isEmplacementFleet } from '../../decisions/emplacement';
import { roadHeading } from '../../decisions/roadNetwork';
import { data } from './gameData';
import { dominantUnit, glyphScale, unitSizeClass } from './unitGlyphs';

type Point = { x: number; y: number };
interface Clash {
  start: number;
  age: number;
  axis: number;
  slots: Map<string, StanceSlot>;
  participants: string[];
  spread: number;
  rise: number;
  links: number;
  label: number;
}

const clashes = new Map<string, Clash>();
const approaching = new Map<string, number>();
const closing = new Map<string, { side: number; push: number }>();
const starts = new Map<string, number>();
const settled = 1570;

export function clearRoadClashes(): void {
  clashes.clear();
  approaching.clear();
  closing.clear();
  starts.clear();
}

/** Only visible hulls supply a bearing. The next battle layer consumes this frame. */
export function rememberApproach(id: string, heading: number): void {
  approaching.set(id, heading);
}

export function noteBattleStart(id: string, now: number): void {
  if (!clashes.has(id) && !starts.has(id)) starts.set(id, now);
  if (starts.size > 128) starts.delete(starts.keys().next().value!);
}

export function smooth(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function bow(f: Fleet, detail: number): number {
  const dom = dominantUnit(f.units, data);
  const scale = glyphScale(dom ? unitSizeClass(dom.def.stats.hp ?? 0) : 'S');
  // The bow is 11 pixels ahead of the pivot in the 24px ship artwork.
  return 11.5 * scale * (0.8 + 0.2 * detail);
}

function badgeDirection(a: number): number {
  const dx = Math.cos(a);
  return (Math.abs(dx) < 0.001 ? Math.sin(a) : dx) > 0 ? -1 : 1;
}

/** Leave room for both bows during the last few pixels of a head-on approach.
 * Only adjacent, still visible ships moving towards each other on the same road.
 * No battle indicator or prediction: a changed order cancels the spacing. */
export function spaceApproaches(
  s: GameState,
  fleets: readonly Fleet[],
  detail: number,
  seen: (f: Fleet) => boolean,
  position: (f: Fleet) => Point | null,
  fraction: (f: Fleet) => number,
  hullZoom: number,
): void {
  closing.clear();
  const lanes = new Map<string, { f: Fleet; t: number; forward: boolean }[]>();
  for (const f of fleets) {
    if (!f.movement || f.battleId || !seen(f)) continue;
    const { from, to } = f.movement;
    const forward = from < to;
    const key = forward ? from + '\0' + to : to + '\0' + from;
    const lane = lanes.get(key) ?? [];
    lane.push({ f, t: forward ? fraction(f) : 1 - fraction(f), forward });
    lanes.set(key, lane);
  }
  for (const lane of lanes.values()) {
    if (lane.length < 2) continue;
    lane.sort((a, b) => a.t - b.t || Number(b.forward) - Number(a.forward));
    for (let i = 1; i < lane.length; i++) {
      const a = lane[i - 1]!,
        b = lane[i]!;
      if (!a.forward || b.forward || getStance(s, a.f.owner, b.f.owner) !== 'war') continue;
      const p = position(a.f),
        q = position(b.f);
      if (!p || !q) continue;
      const distance = Math.hypot(p.x - q.x, p.y - q.y);
      if (distance >= 145) continue;
      const bearing =
        distance > 0.001 ? Math.atan2(q.y - p.y, q.x - p.x) : (approaching.get(a.f.id) ?? 0);
      const side = badgeDirection(bearing) * smooth((145 - distance) / 55);
      const left = bow(a.f, detail) * hullZoom,
        right = bow(b.f, detail) * hullZoom;
      const shift = Math.max(0, 1 - distance / (2 * (left + right))) ** 2;
      closing.set(a.f.id, { side, push: left * shift });
      closing.set(b.f.id, { side: -side, push: right * shift });
    }
  }
}

export function approachOffset(id: string): number {
  return closing.get(id)?.push ?? 0;
}

function axisOf(s: GameState, participants: Fleet[], slots: Map<string, StanceSlot>): number {
  for (const f of participants) {
    const bearing = approaching.get(f.id);
    if (bearing !== undefined) return bearing - slots.get(f.id)!.heading;
  }
  // An existing battle on load has no approach history. Use the local tangent,
  // including a bend or a shared trunk, instead of the chord between planets.
  const edge = participants[0]!.edge!;
  const road = laneRoad(s, edge.from, edge.to);
  if (!road) return 0;
  const d = roadHeading(road, edge.t);
  return Math.atan2(d.y, d.x);
}

/** Called once per frame before tracers, picking and hulls. Only a new start
 * or a visible march turning into a fight can play the one-shot. */
export function prepareRoadClashes(
  s: GameState,
  me: string,
  now: number,
  animate: boolean,
  known: (b: Battle) => boolean,
  seen: (f: Fleet) => boolean,
): void {
  for (const id of clashes.keys()) if (!s.battles[id]) clashes.delete(id);
  for (const b of Object.values(s.battles)) {
    const participants: Fleet[] = [];
    if (b.phase === 'orbital' && known(b)) {
      for (const side of b.sides) {
        if (side.ref.kind !== 'fleet') continue;
        const f = s.fleets[side.ref.fleetId];
        if (
          f?.battleId === b.id &&
          f.edge &&
          !f.location &&
          !f.movement &&
          seen(f) &&
          !isEmplacementFleet(f, data)
        )
          participants.push(f);
      }
    }
    if (!participants.some((f) => f.owner !== participants[0]!.owner)) {
      clashes.delete(b.id);
      continue;
    }
    let c = clashes.get(b.id);
    if (
      !c ||
      participants.length !== c.participants.length ||
      participants.some((f, i) => f.id !== c!.participants[i])
    ) {
      const slots = battleStance(participants, me);
      const start =
        c?.start ??
        starts.get(b.id) ??
        (participants.some((f) => approaching.has(f.id)) ? now : -Infinity);
      c = {
        start,
        age: 0,
        axis: c?.axis ?? axisOf(s, participants, slots),
        slots,
        participants: participants.map((f) => f.id),
        spread: 0,
        rise: 0,
        links: 0,
        label: 0,
      };
      clashes.set(b.id, c);
    }
    if (!animate || s.match.status === 'ended') c.start = -Infinity;
    c.age = Math.min(settled, Math.max(0, now - c.start));
    c.spread = 16 * smooth((c.age - 180) / 780);
    c.links = smooth((c.age - 590) / 600);
    c.rise = smooth((c.age - 710) / 820);
    c.label = smooth((c.age - 1020) / 550);
  }
  starts.clear();
  approaching.clear();
}

export function roadClash(id: string): Clash | undefined {
  return clashes.get(id);
}

export function clashAnchor(f: Fleet, center: Point, detail: number, hullZoom: number) {
  const c = f.battleId && clashes.get(f.battleId);
  if (!c) return null;
  const slot = c.slots.get(f.id);
  if (!slot) return null;
  const radius = bow(f, detail) * hullZoom + c.spread;
  const ang = c.axis + slot.heading;
  return { x: center.x - Math.cos(ang) * radius, y: center.y - Math.sin(ang) * radius, ang };
}

/** Keep wide hold readouts outside the pair, even on steep roads. */
export function clashBadgeSide(f: Fleet): number {
  if (f.movement) return closing.get(f.id)?.side ?? 0;
  const c = f.battleId && clashes.get(f.battleId);
  if (!c) return 0;
  const slot = c.slots.get(f.id);
  if (!slot) return 0;
  return badgeDirection(c.axis + slot.heading);
}

/** One position for painting and tapping. Leave space above a vertical pair. */
export function battleScreenPoint(id: string, center: Point): Point | null {
  const c = clashes.get(id);
  const badge = battleBadgePoint(center);
  if (!c) return badge;
  if (!c.rise) return null;
  const extra = 28 * smooth((Math.abs(Math.sin(c.axis)) - 0.45) / 0.5);
  return { x: center.x, y: center.y + (badge.y - center.y - extra) * c.rise };
}
