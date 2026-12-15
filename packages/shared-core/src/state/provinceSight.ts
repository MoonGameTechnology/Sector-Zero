import type { GameData } from '../data/schemas';
import { peek, peekValues } from '../util/draft';
import { fleetPositionAt, legT } from './fleetPosition';
import { fleetSightBonus } from './fleetSight';
import { isProvinceSite } from './forkSite';
import type { GameState, RoadPoint as Point } from './gameState';
import { isMineFleet, isMissileFleet } from './minefields';
import { mosaicCells, type MosaicSeed } from './mosaic';
import { laneRoad, subPolyline } from './roads';

interface Cell {
  id: string;
  vertices: Point[];
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface CellIndex {
  left: number;
  width: number;
  bands: Cell[][];
}

function bandOf(index: CellIndex, x: number): number {
  return Math.max(0, Math.min(index.bands.length - 1, Math.floor((x - index.left) / index.width)));
}

/** Only immutable geometry is shared across snapshots and seats. Ownership is read at observation time. */
const maps = new Map<string, { seeds: MosaicSeed[]; edge: GameState['mapEdge']; index: CellIndex }>();

function cellsOf(state: GameState): CellIndex {
  const planets = peekValues(state.planets).filter(p => isProvinceSite(p));
  const key = state.mapId ?? '';
  const cached = maps.get(key);
  if (cached && cached.edge === state.mapEdge && cached.seeds.length === planets.length &&
    planets.every((p, i) => {
      const s = cached.seeds[i]!;
      return p.id === s.id && p.position.x === s.x && p.position.y === s.y && (p.size ?? 1) === s.size;
    })) return cached.index;
  const seeds = planets.map(p => ({ id: p.id, ...p.position, size: p.size ?? 1 }));
  const cells: Cell[] = [];
  for (const { index, poly } of mosaicCells(seeds, state.mapEdge)) {
    if (poly.length < 3) continue;
    const xs = poly.map(v => v[0]), ys = poly.map(v => v[1]);
    cells.push({ id: seeds[index]!.id, vertices: poly.map(([x, y]) => ({ x, y })),
      left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) });
  }
  // A local fleet need only test cells in the strip(s) its sight reaches, including on FFA-50.
  const count = Math.max(1, Math.ceil(Math.sqrt(cells.length)));
  const left = cells.length ? Math.min(...cells.map(c => c.left)) : 0;
  const right = cells.length ? Math.max(...cells.map(c => c.right)) : left;
  const index: CellIndex = { left, width: Math.max(1, (right - left) / count),
    bands: Array.from({ length: count }, () => []) };
  for (const cell of cells) {
    for (let i = bandOf(index, cell.left); i <= bandOf(index, cell.right); i++) index.bands[i]!.push(cell);
  }
  if (!cached && maps.size >= 12) maps.delete(maps.keys().next().value!);
  maps.set(key, { seeds, edge: state.mapEdge, index });
  return index;
}

function cross(a: Point, b: Point, p: Point): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

function distanceToSegmentSquared(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
  const x = p.x - (a.x + t * dx), y = p.y - (a.y + t * dy);
  return x * x + y * y;
}

/** A direct-sight disk swept along one road segment. Test an actual edge or corner,
 * including exact tangency; inflating a bounding box alone would reveal diagonal neighbours. */
function touches(cell: Cell, a: Point, b: Point, r: number): boolean {
  if (Math.max(a.x, b.x) + r < cell.left || Math.min(a.x, b.x) - r > cell.right ||
      Math.max(a.y, b.y) + r < cell.top || Math.min(a.y, b.y) - r > cell.bottom) return false;
  let inside = true;
  const moving = a.x !== b.x || a.y !== b.y;
  for (let i = 0; i < cell.vertices.length; i++) {
    const p = cell.vertices[i]!;
    const q = cell.vertices[(i + 1) % cell.vertices.length]!;
    const side = cross(p, q, a);
    if (side < 0) inside = false;
    if (distanceToSegmentSquared(a, p, q) <= r * r) return true;
    if (moving && (distanceToSegmentSquared(b, p, q) <= r * r || distanceToSegmentSquared(p, a, b) <= r * r ||
        (side * cross(p, q, b) < 0 && cross(a, b, p) * cross(a, b, q) < 0))) return true;
  }
  return inside;
}

/** Political observations by the fleet's OWNER. No sensor, planet detail or other seat's
 * fleet is projected by this operation. Passing a span records even a brief pass mid-leg. */
export function provinceSight(state: GameState, data: GameData, fleetRange: number,
  viewers: ReadonlySet<string>, since = state.time): Map<string, Record<string, string | null>> {
  const seen = new Map<string, Record<string, string | null>>();
  let index: CellIndex | undefined;
  for (const f of peekValues(state.fleets)) {
    if (!viewers.has(f.owner) || isMineFleet(f, data) || isMissileFleet(f, data)) continue;
    const at = fleetPositionAt(state, f, state.time);
    if (!at) continue;
    const r = fleetRange + fleetSightBonus(f, data);
    let path = [at];
    if (since < state.time && f.location === null && f.movement) {
      const mv = f.movement, road = laneRoad(state, mv.from, mv.to);
      const from = legT(mv, since), to = legT(mv, state.time);
      if (road && from !== to) path = subPolyline(road, Math.min(from, to), Math.max(from, to));
    }
    let owners = seen.get(f.owner);
    if (!owners) seen.set(f.owner, owners = {});
    index ??= cellsOf(state);
    for (let j = path.length === 1 ? 0 : 1; j < path.length; j++) {
      const a = path[Math.max(0, j - 1)]!, b = path[j]!;
      const first = bandOf(index, Math.min(a.x, b.x) - r), last = bandOf(index, Math.max(a.x, b.x) + r);
      for (let i = first; i <= last; i++) {
        for (const cell of index.bands[i]!) {
          if (i > first && bandOf(index, cell.left) < i) continue;
          if (!Object.hasOwn(owners, cell.id) && touches(cell, a, b, r))
            owners[cell.id] = peek(state.planets, cell.id)!.owner;
        }
      }
    }
  }
  return seen;
}
