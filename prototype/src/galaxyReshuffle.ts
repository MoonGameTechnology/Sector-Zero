/**
 * FFA-20 and FFA-50: the published maps, reshuffled per match (owner 2026-12-03, M5.4).
 *
 * Twenty or fifty seats on these boards hold sixteen to thirty provinces each — no room to
 * lay out open space and inhabitants fairly from scratch (measured 2026-12-03: the road to
 * the nearest open space varied 2.3–6.5 times). So every match takes the checked authored
 * map (`scripts/generate-ffa.mjs`) and makes it its own: mirrored one of four ways, region
 * names dealt anew, and the open fields re-rolled from `data/mapgen.json` by each region's
 * environment. A field only takes a type as capturable as before, and a field whose new
 * type would open or seal a lane goes back to its authored one — so the roads, distances
 * and the authored fairness are the published map's own, and no check needs re-running.
 */
import { Rng, matchMapEdges, seedRng, type MatchMap } from '../../packages/shared-core/src/index';
import { mosaicBorders } from '../../packages/shared-core/src/state/mosaic';
import { regionKey } from '../../decisions/regionName';
import { data } from './gameData';
import { MAPGEN, biomeOf, pickField } from './mapgenCatalog';
import { kitOf, type FfaLayout, type GeneratedMap } from './galaxyGenerator';

const laneKey = ([a, b]: readonly [string, string]) => (a < b ? a + '|' + b : b + '|' + a);
/** The published map's lanes, derived once: a reshuffle must end with exactly these. A
 *  mirror moves no border of the mosaic, so only re-rolled terrain could change them. */
const lanes = new Map<string, Set<string>>();
function authoredLanes(kit: string): Set<string> {
  let set = lanes.get(kit);
  if (!set) lanes.set(kit, (set = new Set(matchMapEdges(kitOf(kit), data).paths.map(laneKey))));
  return set;
}

export function makeReshuffleCandidate(id: GeneratedMap, seed: string): FfaLayout {
  const board = MAPGEN.boards[id]!;
  const map = JSON.parse(JSON.stringify(kitOf(board.kit))) as MatchMap;
  map.id = id;
  map.seed = seed;
  if (seed === 'catalogue') return { map, junctions: {} };
  const rng = new Rng(seedRng('ffa-reshuffle-v1/' + id + '/' + seed));

  // One of four mirrors: the board keeps its outline, every place moves.
  const [sx, sy] = (
    [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ] as const
  )[rng.nextInt(0, 4)]!;
  for (const sector of Object.values(map.sectors))
    sector.position = { x: sector.position.x * sx || 0, y: sector.position.y * sy || 0 };

  // Region names dealt anew: the same names, on other areas.
  const names = map.regions.map((r) => r.labelKey ?? regionKey(board.kit, r.id));
  for (let i = names.length - 1; i > 0; i--) {
    const j = rng.nextInt(0, i + 1);
    [names[i], names[j]] = [names[j]!, names[i]!];
  }
  map.regions = map.regions.map((r, i) => ({ ...r, labelKey: names[i]! }));

  // Open fields re-rolled by each region's environment, each only to a type as capturable
  // as before; worlds, bodies, rings, rifts and anything owned stay as authored.
  const capturable = (kind: string) => data.sectorKinds[kind]?.capturable === true;
  const fieldKinds = new Set(Object.values(MAPGEN.fields).map((f) => f.kind));
  const labelOf = new Map(
    map.regions.flatMap((r) => r.sectors.map((k) => [k, r.labelKey!] as const)),
  );
  // A type's road limit matters only where a field has more borders than it allows: there
  // the new type must allow as many roads as the old one, elsewhere any limit above the
  // border count leaves the lanes as they were.
  const borders = new Map<string, number>();
  const seeds = Object.keys(map.sectors)
    .sort()
    .map((id) => ({ id, ...map.sectors[id]!.position, size: map.sectors[id]!.size }));
  for (const { a, b: c } of mosaicBorders(seeds, map.edge))
    for (const id of [a, c]) borders.set(id, (borders.get(id) ?? 0) + 1);
  const limit = (terrain: string | undefined) =>
    (terrain ? data.sectors[terrain]?.maxLinks : undefined) ?? Infinity;
  const authored = new Map<string, { kind: string; terrain: string | undefined }>();
  for (const [key, sector] of Object.entries(map.sectors)) {
    if (sector.owner || !fieldKinds.has(sector.kind)) continue;
    const n = borders.get(key) ?? 0;
    const was = limit(sector.terrain);
    const allowed = Object.fromEntries(
      Object.entries(MAPGEN.fields).filter(
        ([, f]) =>
          capturable(f.kind) === capturable(sector.kind) &&
          (was >= n ? limit(f.terrain) >= n : limit(f.terrain) === was),
      ),
    );
    if (!Object.keys(allowed).length) continue;
    const biome = biomeOf(MAPGEN, labelOf.get(key) ?? '');
    const field =
      biome && Object.values(allowed).includes(biome) && rng.nextFloat() < MAPGEN.biomeShare
        ? biome
        : pickField({ ...MAPGEN, fields: allowed }, rng.nextFloat());
    authored.set(key, { kind: sector.kind, terrain: sector.terrain });
    sector.kind = field.kind;
    sector.terrain = field.terrain;
  }
  // The roads must stay the authored ones: a field at either end of a lane that opened or
  // sealed takes its authored type back, until the lanes match.
  const want = authoredLanes(board.kit);
  for (let pass = 0; ; pass++) {
    const now = new Set(matchMapEdges(map, data).paths.map(laneKey));
    const moved = new Set<string>();
    for (const k of now) if (!want.has(k)) for (const id of k.split('|')) moved.add(id);
    for (const k of want) if (!now.has(k)) for (const id of k.split('|')) moved.add(id);
    const back = [...moved].filter((k) => authored.has(k));
    if (!moved.size) break;
    // Nothing left to give back, or too many passes: the whole terrain goes back.
    for (const k of back.length && pass < 8 ? back : [...authored.keys()]) {
      const was = authored.get(k)!;
      map.sectors[k]!.kind = was.kind;
      map.sectors[k]!.terrain = was.terrain;
      authored.delete(k);
    }
  }
  return { map, junctions: {} };
}
