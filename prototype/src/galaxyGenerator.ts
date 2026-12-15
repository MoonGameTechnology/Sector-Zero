import {
  buildStateFromMap,
  parseMatchMap,
  planRoute,
  routeDistance,
  Rng,
  seedRng,
  type MatchMap,
  type MapSector,
  type GameState,
} from '../../packages/shared-core/src/index';
import { mosaicBorders } from '../../packages/shared-core/src/state/mosaic';
import { RING_OF } from '../../decisions/celestialRing';
import { data } from './gameData';
import { regionKey } from '../../decisions/regionName';
import { MAPGEN, biomeOf, pickField } from './mapgenCatalog';
import { makeReshuffleCandidate } from './galaxyReshuffle';
import duelKit from '../../data/maps/duel-1.json';
import ffaKit from '../../data/maps/ffa-4.json';
import team2Kit from '../../data/maps/team-2v2.json';
import team3Kit from '../../data/maps/team-3v3.json';
import ffa20Kit from '../../data/maps/ffa-20.json';
import ffa50Kit from '../../data/maps/ffa-50.json';

/** Sector Zero's archive leaves the two large FFA maps out (`mapCatalog.ts`, YAG-1.1c). */
declare const __SECTOR_ZERO_ONLY__: boolean | undefined;
const LARGE_KITS = typeof __SECTOR_ZERO_ONLY__ !== 'undefined' && __SECTOR_ZERO_ONLY__;

/** Boards the generator builds (`data/mapgen.json` → boards). Each reuses a published map
 *  as its kit — sides, start kit, rules and inhabitants; that map is also the fallback for
 *  old snapshots. */
export type GeneratedMap =
  'duel-1' | 'ffa-4' | 'ffa-14' | 'team-2v2' | 'team-3v3' | 'ffa-20' | 'ffa-50';
export const isGeneratedMap = (id: string | undefined): id is GeneratedMap =>
  id !== undefined && Object.prototype.hasOwnProperty.call(MAPGEN.boards, id);
const KIT_JSON: Record<string, unknown> = {
  'duel-1': duelKit,
  'ffa-4': ffaKit,
  'team-2v2': team2Kit,
  'team-3v3': team3Kit,
  ...(LARGE_KITS ? {} : { 'ffa-20': ffa20Kit, 'ffa-50': ffa50Kit }),
};
const kits = new Map<string, MatchMap>();
export function kitOf(id: string): MatchMap {
  let kit = kits.get(id);
  if (!kit) kits.set(id, (kit = parseMatchMap(KIT_JSON[id])));
  return kit;
}
export type Point = { x: number; y: number };
type GalacticRegion = { id: string; group: string; labelKey: string; sectors: string[] };
type Axial = readonly [number, number];
export interface RouteJunction {
  position: Point;
  exits: string[];
}
/** One open-space patch: its region, the start that owns its approaches and spoke, its cells. */
export interface OpenPatch {
  region: string;
  group: string;
  area: string;
  home: string;
  centre: Point;
  turn: number;
  cells: Map<string, string>;
}
export interface FfaLayout {
  map: MatchMap;
  junctions: Record<string, RouteJunction>;
}

export const TAU = 2 * Math.PI;
/** Allowed spread of the road to the nearest open space across starts. */
export const OPEN_SPREAD = 1.15;
/** Allowed spread, side against side, of the road to the nearest inhabitant of a kind. */
export const INHABITANT_SPREAD = 1.25;
/** Range of the galaxy radius against the reference board. */
export const PROVINCE_SCALE = [0.88, 1.12] as const;
/** Province corridor of a board (`data/mapgen.json`); a layout outside is a bad roll. */
export const provincesOf = (id: GeneratedMap): readonly [number, number] =>
  MAPGEN.boards[id]!.provinces;
const OPEN: Axial[] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [-1, 1],
  [0, -1],
];
const DIRECTIONS: Axial[] = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];
export const polar = (r: number, a: number): Point => ({ x: r * Math.cos(a), y: r * Math.sin(a) });
export const plus = (p: Point, d: Point): Point => ({ x: p.x + d.x, y: p.y + d.y });
export const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const axialKey = (q: number, r: number): string => q + ',' + r;

/** What every board starts from: its spec and kit, the seeded random, the map being built
 *  and the tools that place into it, with the black hole already at the centre. The whole
 *  board turns by a random angle as it is placed. */
export function startBoard(id: GeneratedMap, seed: string) {
  const board = MAPGEN.boards[id]!;
  const kit = kitOf(board.kit);
  const count = board.seats;
  const rng = new Rng(seedRng('ffa-layout-v2/' + id + '/' + seed));
  const between = (lo: number, hi: number): number => lo + (hi - lo) * rng.nextFloat();
  const turn = between(0, TAU);
  const step = board.step;
  const map = parseMatchMap({
    id,
    seed,
    edge: 'frame',
    sectors: {},
    pricing: kit.pricing,
    techRules: kit.techRules,
    ...(kit.mode ? { mode: kit.mode } : {}),
  });
  const put = (key: string, p: Point, kind: string, spec: Partial<MapSector> = {}): void => {
    const x = Math.round(p.x * Math.cos(turn) - p.y * Math.sin(turn)) || 0;
    const y = Math.round(p.x * Math.sin(turn) + p.y * Math.cos(turn)) || 0;
    map.sectors[key] = {
      position: { x, y },
      kind,
      size: between(0.78, 1.24),
      owner: null,
      buildings: [],
      garrison: [],
      traits: [],
      ...spec,
    };
  };
  const clearings: Array<{ p: Point; radius: number }> = [];
  const bodies: Array<{ key: string; p: Point; area: string; angle: number }> = [];
  const anchors: Record<string, string> = {};
  const regions = new Map<string, GalacticRegion>();
  const region = (key: string, group: string, labelKey: string) => {
    regions.set(key, { id: key, group, labelKey, sectors: [] });
  };
  region('core', 'inner', 'data.black-hole');
  const body = (key: string, p: Point, terrain: string, area: string): void => {
    const hole = terrain === 'black_hole';
    put(key, p, hole ? terrain : 'star', { size: 1.15, ...(hole ? {} : { terrain }) });
    anchors[key] = area;
    const angle = between(0, TAU);
    bodies.push({ key, p, area, angle });
    for (let j = 0; j < 8; j++) {
      const ring = key + '_ring_' + j;
      put(ring, plus(p, polar(step * 0.48, angle + (TAU * j) / 8)), RING_OF[terrain]!, {
        size: 0.95,
      });
      anchors[ring] = area;
    }
    clearings.push({ p, radius: step * 1.05 });
  };
  body('core_hole', { x: 0, y: 0 }, 'black_hole', 'core');
  const kitSlots = Object.keys(kit.slots);
  const kitStart = (slot: string) => Object.values(kit.sectors).find((s) => s.owner === slot)!;
  const kitFleet = (slot: string) => Object.values(kit.fleets).find((f) => f.owner === slot);
  /** One start: its slot, capital, fleet and two opening worlds, all from the kit's
   *  `source` slot. `facing` — the bearing the worlds are laid round. */
  const seat = (
    i: number,
    home: Point,
    facing: number,
    o: { source: string; team?: string; area: string; group: string; labelKey: string },
  ): string => {
    const n = i + 1;
    region(o.area, o.group, o.labelKey);
    const homeKey = 'home_' + n;
    const slot = 'slot_' + n;
    map.slots[slot] = { ...kit.slots[o.source]!, team: o.team ?? slot, spawn: 'fixed' };
    const startKit = kitStart(o.source);
    put(homeKey, home, 'planet', {
      owner: slot,
      planetType: startKit.planetType ?? 'terran',
      size: 1,
      buildings: startKit.buildings.map((b) => ({ type: b.type, level: b.level ?? 1 })),
      garrison: startKit.garrison.map((g) => ({ ...g })),
    });
    anchors[homeKey] = o.area;
    map.fleets['fleet_' + n] = {
      owner: slot,
      location: homeKey,
      units: (kitFleet(o.source)?.units ?? [{ unit: 'scout', count: 1 }]).map((u) => ({ ...u })),
      traits: [],
      landing: [],
      joinsOnArrival: false,
    };
    for (const [j, type] of ['barren', 'oceanic'].entries()) {
      const p = plus(home, polar(205 + j * 42, facing + (j ? 1 : -1) * 2.05));
      const key = 'world_' + (2 * i + j + 1);
      put(key, p, 'planet', {
        planetType: type,
        size: 1,
        garrison: [{ unit: 'militia', count: 2 }],
      });
      anchors[key] = o.area;
      clearings.push({ p, radius: step * 0.7 });
    }
    clearings.push({ p: home, radius: step * 1.02 });
    return homeKey;
  };
  return {
    board,
    kit,
    count,
    rng,
    between,
    turn,
    step,
    map,
    put,
    clearings,
    bodies,
    anchors,
    regions,
    region,
    body,
    kitSlots,
    seat,
  };
}
export type BoardStart = ReturnType<typeof startBoard>;

/** Build the starting neighbourhoods first. The open-space patches and the celestial
 * clearings reserve real area before the rest of the disk is populated. */
function makeCandidate(id: GeneratedMap, seed: string): FfaLayout | undefined {
  const b = startBoard(id, seed);
  const {
    board,
    kit,
    count,
    rng,
    between,
    turn,
    step,
    map,
    put,
    clearings,
    anchors,
    regions,
    body,
    kitSlots,
  } = b;
  // The galaxy's size varies per match (owner 2026-12-02): provinces keep their size,
  // the disk grows or shrinks, so the province count moves within PROVINCE_SCALE².
  const radius = board.radius * between(...PROVINCE_SCALE);
  const outer = radius + 1.65 * step;
  const names = [...MAPGEN.regionNames];
  for (let i = names.length - 1; i > 0; i--) {
    const j = rng.nextInt(0, i + 1);
    [names[i], names[j]] = [names[j]!, names[i]!];
  }
  const seats: Array<{ angle: number; area: string; group: string; home: string }> = [];
  const homeOffset = Math.PI / count;
  const homePhase = between(-0.025, 0.025);
  // Sides come from the kit when it seats exactly this board (duel, 2v2, 3v3): allies
  // stand next to each other on the ring because the kit lists them side by side.
  const sided =
    kitSlots.length === count && new Set(kitSlots.map((k) => kit.slots[k]!.team)).size < count;
  const cohesion: Cohesion = sided
    ? (['spread', 'medium', 'close'] as const)[rng.nextInt(0, 3)]!
    : 'spread';
  const { angles, centres } = seatAngles(
    kitSlots.length === count && sided
      ? kitSlots.map((k) => kit.slots[k]!.team)
      : Array(count).fill(undefined),
    homeOffset + homePhase,
    COHESION[cohesion],
  );
  const clustered = cohesion !== 'spread';
  // Stars on different sides (owner 2026-12-03): one bearing per map, the same for every
  // start (or side), so the rear differs between matches, never between seats.
  const bearing = [0, -0.3, 0.3][rng.nextInt(0, 3)]! * (Math.PI / count);
  for (let i = 0; i < count; i++) {
    const angle = angles[i]!;
    const n = i + 1;
    const home = polar(radius, angle);
    const source = sided ? kitSlots[i]! : kitSlots[0]!;
    const team = sided ? kit.slots[source]!.team : undefined;
    const group = team ? 'side_' + team : 'sector_' + Math.floor(i / 2);
    const area = 'system_' + n;
    const homeKey = b.seat(i, home, angle, {
      source,
      ...(team ? { team } : {}),
      area,
      group,
      labelKey: regionKey('ffa-20', names[i]!),
    });
    seats.push({ angle, area, group, home: homeKey });
    // A continuous orbital route gives every neighbour pair a comparable travel time.
    // Worlds or hazards further inland may still offer shorter routes.
    const arc = (i + 1 < count ? angles[i + 1]! : angles[0]! + TAU) - angle;
    const spans = Math.ceil((radius * arc) / step);
    for (let j = 1; j < spans; j++) {
      const p = polar(
        radius + step * 0.14 * Math.sin((Math.PI * j) / spans),
        angle + (arc * j) / spans,
      );
      put('orbit_' + n + '_' + j, p, 'empty');
      clearings.push({ p, radius: step * 0.72 });
    }
    // Every seat has the same shielded rear: a star behind half the seats (2026-12-02
    // measurement on FFA-14) gave the other half a different back yard. A close side
    // shares one, behind its middle.
    if (!clustered || cohesion === 'medium')
      body(
        'sun_' + n,
        polar(outer, angle + bearing),
        MAPGEN.stars[rng.nextInt(0, MAPGEN.stars.length)]!,
        area,
      );
  }
  if (cohesion === 'close')
    for (const side of centres.values()) {
      const middle = seats[side.seats[Math.floor((side.seats.length - 1) / 2)]!]!;
      body(
        'sun_' + middle.home.slice(5),
        polar(outer, side.angle + bearing),
        MAPGEN.stars[rng.nextInt(0, MAPGEN.stars.length)]!,
        middle.area,
      );
    }

  const settled = settleInhabitants(
    { kit, map, put, clearings, step, between },
    {
      joint: (angles[0]! + angles[count - 1]! - TAU) / 2,
      radius,
    },
  );
  if (!settled) return;

  // Open space (owner 2026-12-02): one patch per seat, laid out one of three ways — a
  // belt around the black hole, a patch toward the core from each start, or a patch
  // between each pair of neighbours — with 1–5 cells each. Every seat gets the same
  // geometry relative to its own patch; the validator measures the roads.
  // Many seats leave no room for a patch each: one patch per pair of neighbours then,
  // halfway between them, so each seat still faces its patch the same way.
  const shared = count > 6;
  // A clustered side meets its open space as a side: one patch facing its centre.
  const owners = clustered
    ? [...centres.values()].map((side) => ({
        ...seats[side.seats[Math.floor((side.seats.length - 1) / 2)]!]!,
        angle: side.angle,
      }))
    : shared
      ? seats.filter((_, i) => i % 2 === 0)
      : seats;
  const extentOf = (cells: number) => openExtent(cells, step);
  const fits = openLayouts({ owners: owners.length, count, shared, clustered, radius, step });
  if (!fits.length) return;
  const pick = fits[rng.nextInt(0, fits.length)]!;
  const { mode, size } = pick;
  const extent = extentOf(size);
  const ring = between(pick.lo, pick.hi) * 1.02;
  const shift = clustered
    ? 0
    : shared || mode === 'pair' || (mode === 'core' && rng.nextFloat() < 0.5)
      ? Math.PI / count
      : 0;
  const patches: OpenPatch[] = owners.map((seat, i) => ({
    region: 'open_' + (i + 1),
    group: seat.group,
    area: seat.area,
    home: seat.home,
    centre: polar(ring, seat.angle + shift),
    turn: seat.angle + shift,
    cells: new Map(),
  }));
  const patchPoints = layPatches(b, patches, size);
  // A patch over a start, a world, an orbit or a stellar clearing is a bad roll.
  if (patchPoints.some((v) => clearings.some((c) => dist(v, c.p) < c.radius * 0.8))) return;
  for (const [i, a] of patches.entries())
    for (const b of patches.slice(i + 1))
      if (dist(a.centre, b.centre) < 2 * extent + step * 0.3) return;

  // A straight spoke of open space from the ring of starts to each patch: like the orbit,
  // it gives every seat a comparable road whatever the random terrain around it.
  for (const patch of patches) {
    const stop = dist({ x: 0, y: 0 }, patch.centre) + extent + step * 0.35;
    for (let r = radius - step * 0.9, j = 0; r > stop; r -= step * 0.9, j++) {
      const p = polar(r, patch.turn);
      if (settled.some((v) => dist(p, v) < step * 0.9)) return;
      const key = patch.region + '_spoke_' + j;
      put(key, p, 'empty');
      anchors[key] = patch.area;
      clearings.push({ p, radius: step * 0.62 });
    }
  }

  const junctions = patchJunctions(patches, size, map);

  layRims(b, patchPoints);
  fillFrame(
    { put, clearings, step, between, rng },
    { half: outer + step * 1.4, turn, patchPoints },
  );

  const provinces = Object.keys(map.sectors).length;
  if (provinces < board.provinces[0] || provinces > board.provinces[1]) return;
  if (!finishGeography(map, regions, anchors, patches, size, rng)) return;
  return { map, junctions };
}

/** The cells of each open-space patch: 1–5 empty provinces with six roads each, ringed by
 *  approaches that belong to the patch's start. Returns every cell's point. */
export function layPatches(b: BoardStart, patches: OpenPatch[], size: number): Point[] {
  const { step, between, put, anchors, region } = b;
  const patchPoints: Point[] = [];
  for (const patch of patches) {
    region(patch.region, patch.group, 'data.open-space');
    const at = (q: number, r: number): Point => {
      const x = (q + r / 2 + between(-0.055, 0.055)) * step * 0.8;
      const y = (r * 0.8660254 + between(-0.055, 0.055)) * step * 0.8;
      const c = Math.cos(patch.turn);
      const sn = Math.sin(patch.turn);
      return plus(patch.centre, { x: x * c - y * sn, y: x * sn + y * c });
    };
    const cell = (q: number, r: number, inner: boolean) => {
      const k = axialKey(q, r);
      if (patch.cells.has(k)) return;
      const key = patch.region + (inner ? '_core_' : '_approach_') + patch.cells.size;
      const p = at(q, r);
      put(
        key,
        p,
        inner ? 'empty' : MAPGEN.approaches[patch.cells.size % MAPGEN.approaches.length]!,
        inner ? { terrain: 'empty_space', traits: ['open_routes'] } : {},
      );
      patch.cells.set(k, key);
      patchPoints.push(p);
      anchors[key] = inner ? patch.region : patch.area;
    };
    for (const [q, r] of OPEN.slice(0, size)) cell(q, r, true);
    for (const [q, r] of OPEN.slice(0, size))
      for (const [dq, dr] of DIRECTIONS) cell(q + dq, r + dr, false);
  }
  return patchPoints;
}

/** A few navigable provinces on the outer shore of every star and the black hole, so a
 *  ring never stretches out to whatever lies beyond it. */
export function layRims(b: BoardStart, patchPoints: Point[]): void {
  const { step, put, anchors, clearings, bodies } = b;
  for (const { key, p, area, angle } of bodies) {
    for (let j = 0; j < 8; j++) {
      const rim = plus(p, polar(step * 1.18, angle + ((j + 0.5) * TAU) / 8));
      if (
        clearings.some((c) => c.p !== p && dist(rim, c.p) < c.radius * 0.75) ||
        patchPoints.some((v) => dist(rim, v) < step * 0.7)
      )
        continue;
      const name = key + '_rim_' + j;
      put(name, rim, 'empty');
      anchors[name] = area;
      clearings.push({ p: rim, radius: step * 0.57 });
    }
  }
}

/**
 * Provinces fill the whole square frame (owner 2026-12-02), not a disk cut out of it: the
 * frame is axis-aligned in world space, after the board's own turn. The field lattice runs
 * along the frame (rows or columns), so the last row meets the frame evenly instead of
 * leaving gaps that the rim cells stretch over.
 */
export function fillFrame(
  { put, clearings, step, between, rng }: Omit<Placer, 'kit' | 'map'> & { rng: Rng },
  { half, turn, patchPoints }: { half: number; turn: number; patchPoints: Point[] },
): void {
  const inFrame = (p: Point): boolean => {
    const x = p.x * Math.cos(turn) - p.y * Math.sin(turn);
    const y = p.x * Math.sin(turn) + p.y * Math.cos(turn);
    return Math.abs(x) <= half && Math.abs(y) <= half;
  };
  const gridAngle = -turn + (rng.nextFloat() < 0.5 ? 0 : Math.PI / 2);
  const reach = Math.ceil((half / step) * 1.5 * 1.42) + 2;
  for (let r = -reach; r <= reach; r++)
    for (let q = -reach; q <= reach; q++) {
      const x = step * (q + r / 2 + between(-0.18, 0.18));
      const y = step * (r * 0.8660254 + between(-0.14, 0.14));
      const p = {
        x: x * Math.cos(gridAngle) - y * Math.sin(gridAngle),
        y: x * Math.sin(gridAngle) + y * Math.cos(gridAngle),
      };
      if (
        !inFrame(p) ||
        clearings.some((c) => dist(p, c.p) < c.radius) ||
        patchPoints.some((v) => dist(p, v) < step * 0.78)
      )
        continue;
      const field = pickField(MAPGEN, rng.nextFloat());
      put('field_' + q + '_' + r, p, field.kind, { terrain: field.terrain });
    }
}

/** How tightly a side stands (owner 2026-12-03): allies evenly round the ring, a little
 *  closer, or close together — then the whole side shares one star and one open space. */
const COHESION = { spread: 1, medium: 0.65, close: 0.35 } as const;
type Cohesion = keyof typeof COHESION;

/** Seat bearings round the ring: sides in kit order, each centred where an even ring would
 *  centre it, its seats `gap` of an even step apart. Each side's centre too. */
function seatAngles(
  teams: ReadonlyArray<string | undefined>,
  base: number,
  gap: number,
): { angles: number[]; centres: Map<string, { angle: number; seats: number[] }> } {
  const count = teams.length;
  const centres = new Map<string, { angle: number; seats: number[] }>();
  teams.forEach((team, i) => {
    const key = team ?? 'seat_' + i;
    const side = centres.get(key) ?? { angle: 0, seats: [] };
    side.seats.push(i);
    centres.set(key, side);
  });
  const angles: number[] = [];
  for (const side of centres.values()) {
    const mid = (side.seats[0]! + side.seats[side.seats.length - 1]!) / 2;
    side.angle = base + (mid * TAU) / count;
    for (const i of side.seats) angles[i] = side.angle + ((i - mid) * gap * TAU) / count;
  }
  return { angles, centres };
}

/** How far an open-space patch of `cells` reaches from its centre, approaches included. */
export const openExtent = (cells: number, step: number): number =>
  ((cells === 1 ? 1 : 2) + 0.6) * step * 0.8;

/** Open-space layouts that fit at all (owner 2026-12-02): patches clear the core, each
 *  other, the starts, their worlds and the orbit. `lo..hi` — the patch ring's radius. */
function openLayouts(b: {
  owners: number;
  count: number;
  shared: boolean;
  clustered: boolean;
  radius: number;
  step: number;
}): Array<{ mode: 'core' | 'seat' | 'pair'; size: number; lo: number; hi: number }> {
  const { radius, step } = b;
  // Neighbouring centres on a circle are a chord apart, not an arc.
  const spacing = (cells: number) =>
    (2 * openExtent(cells, step) + step * 0.3) / (2 * Math.sin(Math.PI / b.owners));
  const modes = b.shared
    ? (['core', 'pair'] as const)
    : b.clustered
      ? (['core', 'seat'] as const)
      : (['core', 'seat', 'pair'] as const);
  const fits: Array<{ mode: 'core' | 'seat' | 'pair'; size: number; lo: number; hi: number }> = [];
  for (const m of modes)
    for (let cells = 1; cells <= (b.count <= 4 ? 5 : 3); cells++) {
      const lo =
        m === 'core'
          ? Math.max(step * 1.1 + openExtent(cells, step), spacing(cells))
          : Math.max(radius * (m === 'seat' ? 0.4 : 0.45), spacing(cells));
      const reach = radius - openExtent(cells, step) - step * 1.4;
      const hi =
        m === 'core'
          ? Math.min(lo, reach) + (lo <= reach ? 0 : -1)
          : Math.min(radius * 0.62, reach);
      if (lo <= hi) fits.push({ mode: m, size: cells, lo, hi });
    }
  return fits;
}

/** Where the board puts things: what the candidate already holds and how it places more. */
export interface Placer {
  kit: MatchMap;
  map: MatchMap;
  put: (key: string, p: Point, kind: string, spec?: Partial<MapSector>) => void;
  clearings: Array<{ p: Point; radius: number }>;
  step: number;
  between: (lo: number, hi: number) => number;
}

/**
 * Inhabitants (pirates, Swarm, neutrals) come from the kit and stand on the joints between
 * sides, evenly round the board, so each side meets the same set: beyond the orbit or near
 * the core by kind (`data/mapgen.json` → inhabitants). A kind removed from the catalogue is
 * simply not placed. `undefined` — no turn of some set stands clear: a bad roll.
 */
function settleInhabitants(
  { kit, map, put, clearings, step, between }: Placer,
  { joint, radius }: { joint: number; radius: number },
): Point[] | undefined {
  const settled: Point[] = [];
  const byKind = new Map<string, Array<[string, MapSector]>>();
  for (const [key, sector] of Object.entries(kit.sectors)) {
    const npc = sector.owner ? kit.players[sector.owner]?.npc : undefined;
    if (!npc || !MAPGEN.inhabitants[npc]) continue;
    byKind.set(npc, [...(byKind.get(npc) ?? []), [key, sector]]);
  }
  for (const [npc, list] of byKind) {
    const r =
      MAPGEN.inhabitants[npc] === 'outer'
        ? radius + step * between(1.0, 1.25)
        : radius * between(0.3, 0.42);
    // The set turns as a whole until every member is clear: an even set stays symmetric
    // under the half turn that swaps two sides, whatever the turn.
    const at = [0, 0.5, 0.25, 0.75]
      .map((phase) => list.map((_, j) => polar(r, joint + ((j + phase) * TAU) / list.length)))
      .find((ps) => ps.every((p) => !clearings.some((c) => dist(p, c.p) < c.radius)));
    if (!at) return undefined;
    for (const [j, [key, sector]] of list.entries()) {
      const p = at[j]!;
      put(key, p, sector.kind, {
        ...(sector.terrain ? { terrain: sector.terrain } : {}),
        ...(sector.planetType ? { planetType: sector.planetType } : {}),
        owner: sector.owner,
        size: 1,
        buildings: sector.buildings.map((b) => ({ ...b })),
        garrison: sector.garrison.map((g) => ({ ...g })),
      });
      clearings.push({ p, radius: step * 0.9 });
      settled.push(p);
      map.players[sector.owner!] = { ...kit.players[sector.owner!]! };
      for (const [fleetId, fleet] of Object.entries(kit.fleets))
        if (fleet.owner === sector.owner)
          map.fleets[fleetId] = {
            ...fleet,
            location: key,
            units: fleet.units.map((u) => ({ ...u })),
          };
    }
  }
  return settled;
}

/** Three-way junctions inside each open-space patch. Each centre touches three upward
 *  triangles and exactly one of three downward triangles; a shared triangle has ONE
 *  junction, independent of visit order. */
export function patchJunctions(
  patches: OpenPatch[],
  size: number,
  map: MatchMap,
): Record<string, RouteJunction> {
  const junctions: Record<string, RouteJunction> = {};
  for (const patch of patches)
    for (const [q, r] of OPEN.slice(0, size))
      for (let j = 0; j < 6; j++) {
        const [a, b] = DIRECTIONS[j]!;
        const [c, d] = DIRECTIONS[(j + 1) % 6]!;
        const coords: Axial[] = [
          [q, r],
          [q + a, r + b],
          [q + c, r + d],
        ];
        const [left, low] = [
          Math.min(...coords.map((x) => x[0])),
          Math.min(...coords.map((x) => x[1])),
        ];
        if (j % 2 === 1 && (left - low) % 3 !== 0) continue;
        const exits = coords.map(([x, y]) => patch.cells.get(axialKey(x, y))!).sort();
        const ps = exits.map((k) => map.sectors[k]!.position);
        junctions['junction~' + exits.join('~')] = {
          exits,
          position: {
            x: Math.round(ps.reduce((n, p) => n + p.x, 0) / 3),
            y: Math.round(ps.reduce((n, p) => n + p.y, 0) / 3),
          },
        };
      }
  return junctions;
}

export function finishGeography(
  map: MatchMap,
  regions: Map<string, GalacticRegion>,
  anchors: Record<string, string>,
  patches: OpenPatch[],
  size: number,
  rng: Rng,
): boolean {
  // Grow contiguous regions along actual shared borders, including impassable terrain.
  const seeds = Object.entries(map.sectors).map(([k, s]) => ({
    id: k,
    ...s.position,
    size: s.size,
  }));
  const adj = new Map(seeds.map((s) => [s.id, [] as string[]]));
  for (const { a, b } of mosaicBorders(seeds, map.edge)) {
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }
  // Connect the accretion disk to the approaches on the same border graph before
  // the other regions expand. The five interior cells keep their own region.
  for (const [key, sector] of Object.entries(map.sectors)) {
    if (sector.kind !== 'black_hole' && sector.kind !== 'star') continue;
    const ring = adj.get(key)!;
    if (
      ring.length !== 8 ||
      ring.some(
        (k) =>
          !k.startsWith(key + '_ring_') || adj.get(k)!.filter((n) => ring.includes(n)).length !== 2,
      )
    )
      return false;
  }
  for (const patch of patches)
    for (const [q, r] of OPEN.slice(0, size)) {
      const neighbours = adj.get(patch.cells.get(axialKey(q, r))!)!;
      if (
        neighbours.length !== 6 ||
        DIRECTIONS.some(([x, y]) => !neighbours.includes(patch.cells.get(axialKey(q + x, r + y))!))
      )
        return false;
    }
  // Tie each patch's approaches to the region that owns them before regions grow: the
  // core reaches a belt patch from the black hole, a start reaches its own patch.
  for (const patch of patches) {
    const approaches = new Set([...patch.cells.values()].filter((k) => k.includes('_approach_')));
    const from = patch.home;
    const path = [from];
    const parent = new Map<string, string>([[from, '']]);
    for (let i = 0; i < path.length; i++) {
      const k = path[i]!;
      if (approaches.has(k)) {
        for (let p = parent.get(k); p; p = parent.get(p)) anchors[p] = patch.area;
        break;
      }
      for (const next of adj.get(k)!)
        if (!parent.has(next) && (!anchors[next] || anchors[next] === patch.area)) {
          parent.set(next, k);
          path.push(next);
        }
    }
  }
  const inner = new Set(patches.map((p) => p.region));
  const queue = Object.keys(anchors).filter((k) => !inner.has(anchors[k]!));
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]!;
    for (const to of adj.get(from)!)
      if (!anchors[to]) {
        anchors[to] = anchors[from]!;
        queue.push(to);
      }
  }
  for (const k of Object.keys(map.sectors)) {
    const area = regions.get(anchors[k]!);
    if (!area) return false;
    area.sectors.push(k);
  }
  const contiguous = (members: Set<string>) => {
    const reached = new Set([members.values().next().value!]);
    for (const k of reached) for (const n of adj.get(k)!) if (members.has(n)) reached.add(n);
    return reached.size === members.size;
  };
  const groups = new Map<string, Set<string>>();
  for (const area of regions.values()) {
    if (!contiguous(new Set(area.sectors))) return false;
    if (!groups.has(area.group)) groups.set(area.group, new Set());
    for (const k of area.sectors) groups.get(area.group)!.add(k);
  }
  for (const group of groups.values()) if (!contiguous(group)) return false;
  for (const area of regions.values()) {
    // Wastes, massifs, storm fronts and nebulae each have a recognisable environment
    // (`data/mapgen.json` → biomes); the resource-identical starting worlds stay anchored.
    const biome = biomeOf(MAPGEN, area.labelKey);
    if (!biome) continue;
    for (const k of area.sectors)
      if (k.startsWith('field_') && rng.nextFloat() < MAPGEN.biomeShare) {
        map.sectors[k]!.kind = biome.kind;
        map.sectors[k]!.terrain = biome.terrain;
      }
  }
  map.regions = [...regions.values()];
  return true;
}

/** These nodes join lanes in the movement graph and never enter the province mosaic. */
export function attachJunctions(
  planets: GameState['planets'],
  junctions: Record<string, RouteJunction>,
): void {
  for (const [id, junction] of Object.entries(junctions)) {
    planets[id] = {
      id,
      kind: 'empty',
      owner: null,
      position: { ...junction.position },
      links: [...junction.exits],
      buildings: [],
      resources: {},
      garrison: [],
      traits: [],
    };
    for (const exit of junction.exits) planets[exit]!.links!.push(id);
  }
}

function addRegionalJunctions(layout: FfaLayout, state: GameState): void {
  const regions = new Map(
    layout.map.regions.flatMap((r) => r.sectors.map((k) => [k, r.id] as const)),
  );
  const useful = (id: string) => id.startsWith('field_') || id.includes('_rim_');
  const used = new Set<string>();
  for (const [id, sector] of Object.entries(state.planets)) {
    if (!useful(id) || used.has(id)) continue;
    const neighbours = (sector.links ?? []).filter((k) => useful(k) && !used.has(k));
    for (const a of neighbours) {
      const b = neighbours.find(
        (k) =>
          k > a &&
          state.planets[a]!.links?.includes(k) &&
          (id.includes('_rim_') || regions.get(id) !== regions.get(k)),
      );
      if (!b) continue;
      const exits = [id, a, b].sort();
      const p = exits.map((k) => state.planets[k]!.position);
      const sides = p.map((v, i) => dist(v, p[(i + 1) % 3]!));
      if (Math.max(...sides) > 1.65 * Math.min(...sides)) continue;
      const at = {
        x: Math.round(p.reduce((n, v) => n + v.x, 0) / 3),
        y: Math.round(p.reduce((n, v) => n + v.y, 0) / 3),
      };
      if (
        Object.values(layout.junctions).some((j) => dist(j.position, at) < Math.max(...sides) * 2)
      )
        continue;
      layout.junctions['junction~' + exits.join('~')] = { position: at, exits };
      for (const k of exits) used.add(k);
      break;
    }
  }
}

/** Measure opening routes on the same roads fleets actually fly, including forks.
 * Repeat with a derived seed on a bad roll; the reference chain is the bounded fallback,
 * so an unlucky match can still start. */
export function generateGalaxy(id: GeneratedMap, seed: string): FfaLayout {
  // A reshuffled published map keeps the authored roads and distances by construction.
  if (MAPGEN.boards[id]!.layout === 'reshuffle') return makeReshuffleCandidate(id, seed);
  const derived = (base: string, n: number) =>
    Array.from({ length: n }, (_, i) => base + '/' + (i + 1));
  const candidates = [seed, ...derived(seed, 7), 'catalogue', ...derived('catalogue', 7)];
  for (const candidate of candidates) {
    const layout = makeCandidate(id, candidate);
    if (!layout) continue;
    const { map } = layout;
    const slots = Object.fromEntries(
      Object.keys(map.slots).map((k) => [k, { playerId: k + '_pilot' }]),
    );
    let state: GameState;
    try {
      state = buildStateFromMap(map, data, { slots });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('E_INVALID_MAP:')) continue;
      throw error;
    }
    const open = map.regions.filter((r) => r.labelKey === 'data.open-space');
    if (open.some((r) => r.sectors.some((k) => state.planets[k]!.links?.length !== 6))) continue;
    addRegionalJunctions(layout, state);
    attachJunctions(state.planets, layout.junctions);
    const starts = Object.keys(slots).map((_, i) => 'home_' + (i + 1));
    const distance = (from: string, to: string) => {
      const route = planRoute(state, from, to);
      return route?.length ? routeDistance(state, from, route) : Infinity;
    };
    const close = (values: number[], ratio: number) =>
      Number.isFinite(Math.max(...values)) && Math.max(...values) <= Math.min(...values) * ratio;
    const fairWorld = (offset: number) =>
      close(
        starts.map((k, i) => distance(k, 'world_' + (2 * i + offset))),
        1.02,
      );
    // Seats lie on one circumference; every other seat is farther by straight line
    // than either adjacent seat by road.
    // The nearest rival by road, among the two nearest by straight line: on a ring those
    // are the neighbouring seats.
    const rivals = starts.map((k) => {
      const at = state.planets[k]!.position;
      return Math.min(
        ...starts
          .filter((o) => o !== k)
          .sort(
            (a, b) => dist(at, state.planets[a]!.position) - dist(at, state.planets[b]!.position),
          )
          .slice(0, 2)
          .map((o) => distance(k, o)),
      );
    });
    // The road to the nearest open space (owner 2026-12-02): measured to the two nearest
    // patches by straight line, the closer by road counts.
    const openCells = open.map((r) => r.sectors[0]!);
    const toOpen = starts.map((k) => {
      const at = state.planets[k]!.position;
      return Math.min(
        ...[...openCells]
          .sort(
            (a, b) => dist(at, state.planets[a]!.position) - dist(at, state.planets[b]!.position),
          )
          .slice(0, 2)
          .map((cell) => distance(k, cell)),
      );
    });
    // Inhabitants by side: each side's k-th nearest road to a kind is within the spread of
    // the other sides' k-th. In a free-for-all every seat is its own side.
    const sides = new Map<string, number[]>();
    for (const [i, k] of starts.entries()) {
      const team = map.slots['slot_' + (i + 1)]!.team ?? k;
      sides.set(team, [...(sides.get(team) ?? []), i]);
    }
    const kinds = new Map<string, string[]>();
    for (const [key, sector] of Object.entries(map.sectors)) {
      const npc = sector.owner ? map.players[sector.owner]?.npc : undefined;
      if (npc) kinds.set(npc, [...(kinds.get(npc) ?? []), key]);
    }
    const fairBySide = (near: number[], ratio: number) => {
      const ranked = [...sides.values()].map((members) =>
        members.map((i) => near[i]!).sort((a, b) => a - b),
      );
      return ranked[0]!.every((_, rank) =>
        close(
          ranked.map((r) => r[rank]!),
          ratio,
        ),
      );
    };
    const fairSides = [...kinds.values()].every((targets) =>
      fairBySide(
        starts.map((k) => Math.min(...targets.map((t) => distance(k, t)))),
        INHABITANT_SPREAD,
      ),
    );
    if (
      !fairWorld(1) ||
      !fairWorld(2) ||
      !close(rivals, 1.08) ||
      !fairBySide(toOpen, OPEN_SPREAD) ||
      !fairSides
    )
      continue;
    map.seed = seed;
    return layout;
  }
  throw new Error('E_INVALID_GALAXY_REFERENCE: ' + id);
}
