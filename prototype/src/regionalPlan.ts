/** Regional art only consumes projected terrain, the chart's public landmarks and roads.
 * Coordinates are in world units. A radar sighting has no province polygon or exits. */
import type { MapLayerGeometry } from './mapLayer';
import type { NetPoint } from '../../decisions/roadNetwork';

export type XY = [number, number];
export type Edge = [XY, XY];
export interface Site extends NetPoint {
  id: string;
  kind: string;
  size: number;
  poly: XY[];
  neighbours: Set<string>;
}
export type RegionKind = 'veil' | 'scar' | 'crown' | 'crystals' | 'lens';
export interface Region extends NetPoint {
  kind: RegionKind;
  sites: Site[];
  /** Scale from the reference illustration into world coordinates. */
  scale: number;
  angle: number;
  radius: number;
  lanes: Edge[];
}
type Geometry = {campaign?:boolean} & Pick<
  MapLayerGeometry,
  'seeds' | 'nodes' | 'shape' | 'at' | 'place' | 'landmarks' | 'routes'
>;
const cachedPlans = new WeakMap<MapLayerGeometry, Region[]>();
export function regionsFor(geo: MapLayerGeometry) {
  const cached = cachedPlans.get(geo);
  if (cached) return cached;
  const regions = planRegions(geo);
  cachedPlans.set(geo, regions);
  return regions;
}

export function scarAt(geo: MapLayerGeometry, id: string) {
  return regionsFor(geo).some(
    (region) => region.kind === 'scar' && region.sites.some((p) => p.id === id),
  );
}

const affected = new Set([
  'gravity_lens',
  'blind_veil',
  'crystal_field',
  'rift',
  'dead_world',
  'asteroid',
  'asteroid_cluster',
]);

function sitesOf(geo: Geometry): Site[] {
  const { at, place, nodes, seeds } = geo;
  const byIndex = new Map(geo.shape.cells.map((cell) => [cell.idx, cell]));
  const sites: Site[] = [];
  const regionKind = (kind:string) => geo.campaign && kind==='nebula'?'blind_veil':
      geo.campaign&&kind==='ion_storm'?'gravity_lens':
      geo.campaign&&kind==='asteroid_cluster'?'crystal_field':kind;
  for (const [i, seed] of seeds.entries()) {
    const kind = regionKind(seed.kind);
    if (!affected.has(kind)) continue;
    if (kind === 'rift' && !geo.landmarks.some((m) => m.labelKey === 'data.spatial-scar')) continue;
    if (
      (kind === 'dead_world' || kind.startsWith('asteroid')) &&
      !geo.landmarks.some((m) => m.labelKey === 'data.shard-crown')
    )
      continue;
    const { id, x, y } = nodes[i]!;
    const cell = byIndex.get(i);
    const poly: XY[] =
      cell?.poly.map(([px, py]) => [
        (px * place.scale + place.x - at.x) / at.a,
        (py * place.scale + place.y - at.y) / at.a,
      ]) ?? [];
    const area = poly.reduce((sum, [px, py], j) => {
      const [qx, qy] = poly[(j + 1) % poly.length]!;
      return sum + (px - x) * (qy - y) - (qx - x) * (py - y);
    }, 0);
    const neighbours = new Set<string>();
    for (const tag of cell?.tags ?? []) {
      const other = nodes[tag];
      if (other && affected.has(regionKind(seeds[tag]!.kind))) neighbours.add(other.id);
    }
    // One fixed, small footprint for a radar-only object. Never infer the missing cell.
    const size = poly.length ? Math.sqrt(Math.abs(area) / 2) : 72;
    if (size > 0) sites.push({ id, kind, x, y, size, poly, neighbours });
  }
  return sites;
}

const distance = (a: NetPoint, b: NetPoint) => Math.hypot(a.x - b.x, a.y - b.y);

export function planRegions(geo: Geometry): Region[] {
  const out: Region[] = [];
  const sites = sitesOf(geo);
  function add(
    kind: RegionKind,
    members: Site[],
    center: NetPoint,
    scale: number,
    reach: number,
    angle = 0,
  ) {
    const { x, y } = center;
    out.push({ kind, sites: members, x, y, scale, radius: scale * reach, angle, lanes: [] });
  }
  const veils = new Set<Site>();
  for (const p of sites) {
    if (p.kind === 'gravity_lens') add('lens', [p], p, p.size / 495, 355);
    if (p.kind === 'crystal_field') add('crystals', [p], p, p.size / 573, 561);
    if (p.kind === 'blind_veil') veils.add(p);
  }
  // No seam between adjoining known cells. Do not bridge two sightings through fog.
  for (const root of veils) {
    const group = [root];
    veils.delete(root);
    for (const p of group)
      for (const other of veils) {
        if (!p.neighbours.has(other.id)) continue;
        group.push(other);
        veils.delete(other);
      }
    const x = group.reduce((v, p) => v + p.x, 0) / group.length,
      y = group.reduce((v, p) => v + p.y, 0) / group.length;
    const span = Math.max(
      ...group.map((p) =>
        Math.max(Math.abs(p.x - x) + p.size * 0.72, (Math.abs(p.y - y) + p.size * 0.71) * 1.33),
      ),
    );
    add('veil', group, { x, y }, span / 448, 615);
  }
  for (const { at, labelKey } of geo.landmarks) {
    const home = sites.find((p) => p.id === at);
    if (labelKey === 'data.shard-crown' && home?.kind === 'dead_world' && home.poly.length) {
      const belt = sites.filter(
        (p) =>
          home.neighbours.has(p.id) && (p.kind === 'asteroid' || p.kind === 'asteroid_cluster'),
      );
      add('crown', [home, ...belt], home, home.size / 318, 526);
    }
    if (labelKey !== 'data.spatial-scar') continue;
    const idx = geo.nodes.findIndex((n) => n.id === at);
    if (
      idx < 0 ||
      geo.seeds[idx]!.kind === 'unknown' ||
      !geo.shape.cells.some((c) => c.idx === idx)
    )
      continue;
    const pass = geo.nodes[idx]!;
    // Each bank follows adjoining impassable cells, never a line across the pass.
    const rifts = sites
      .filter((p) => p.kind === 'rift' && p.poly.length && distance(p, pass) < p.size * 3.6)
      .sort((a, b) => distance(a, pass) - distance(b, pass))
      .slice(0, 4);
    while (rifts.length) {
      const a = rifts.shift()!;
      const b = rifts.find((p) => a.neighbours.has(p.id));
      if (b) rifts.splice(rifts.indexOf(b), 1);
      const mid = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
      const angle = b ? Math.atan2(b.y - a.y, b.x - a.x) : Math.atan2(a.y - pass.y, a.x - pass.x);
      const length = b ? distance(a, b) + (a.size + b.size) * 0.47 : a.size * 0.94;
      add('scar', b ? [a, b] : [a], mid, length / 382, 270, angle);
    }
  }
  // Use only visible polylines. Leave a corridor through the particles and haze.
  for (const reg of out) {
    if (reg.kind === 'lens' || reg.kind === 'scar') continue;
    const { x, y, scale, radius } = reg;
    for (const path of geo.routes)
      for (let j = 1; j < path.length; j++) {
        const a = path[j - 1]!,
          b = path[j]!;
        if (
          Math.min(a.x, b.x) > x + radius ||
          Math.max(a.x, b.x) < x - radius ||
          Math.min(a.y, b.y) > y + radius ||
          Math.max(a.y, b.y) < y - radius
        )
          continue;
        reg.lanes.push([
          [(a.x - x) / scale, (a.y - y) / scale],
          [(b.x - x) / scale, (b.y - y) / scale],
        ]);
      }
  }
  return out;
}

export function segmentDistance(x: number, y: number, [ax, ay]: XY, [bx, by]: XY): number {
  const dx = bx - ax,
    dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
