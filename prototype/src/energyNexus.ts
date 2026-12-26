/** Light follows the existing nebula in world space, below labels, routes and fleets. */
import { campaignMap } from './campaignArt';
import type { MapLod } from '../../packages/client/src/mapLod';
import type { TerrainEnvironment, TerrainEnvironmentBox } from '../../decisions/terrainEnvironment';
import { known, memory, surveyed } from './mapFog';
import { knownEnvironment } from './terrainEnvironmentView';
import type { MapLayerGeometry } from './mapLayer';
import { clipGlassSurface } from './holographicSurface';
import { glowOn, motionOn } from './graphicsPrefs';
import { worldArtSeed, type Brush } from './regionalBrush';
import { makeEnergyArt, type EnergyStyle } from './energyNexusArt';
import type { XY } from './regionalPlan';

export interface EnergyWorld {
  mapId?: string;
  planets: Record<string, { kind?: string; planetType?: string }>;
}

type Node = { id: string; x: number; y: number };
const styles = ['plasma', 'magnetic', 'ion'] as const;
export function energyStyle(mapId: string | undefined, node: Node): EnergyStyle {
  return styles[worldArtSeed((mapId ?? '') + ':energy', node) % styles.length]!;
}

type Site = { node: Node; poly: XY[]; box: TerrainEnvironmentBox };
const candidates = new WeakMap<MapLayerGeometry, Site[]>();
const fields = new WeakMap<TerrainEnvironment, Map<string, ReturnType<typeof makeEnergyArt>>>();

// Use actual chart cells. A radar dot without a surveyed province has no area to illuminate.
function sites(geo: MapLayerGeometry): Site[] {
  const cached = candidates.get(geo);
  if (cached) return cached;
  const { at, place } = geo;
  const result: Site[] = [];
  for (const { idx, poly } of geo.shape.cells) {
    if (geo.seeds[idx]?.kind !== 'dense_nebula' || poly.length < 3) continue;
    const points = poly.map(([x, y]): XY => [
      (x * place.scale + place.x - at.x) / at.a,
      (y * place.scale + place.y - at.y) / at.a,
    ]);
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const pad = 165;
    const x = Math.min(...xs) - pad,
      y = Math.min(...ys) - pad;
    const box = { x, y, width: Math.max(...xs) + pad - x, height: Math.max(...ys) + pad - y };
    result.push({ node: geo.nodes[idx]!, poly: points, box });
  }
  candidates.set(geo, result);
  return result;
}

export function drawEnergyFields(
  g: Brush,
  geo: MapLayerGeometry,
  world: EnergyWorld,
  sight: TerrainEnvironmentBox,
  lod: MapLod,
  clock: number,
  glass: boolean,
): void {
  const { environment, at } = geo;
  if (!environment || lod.art <= 0) return;
  for (const { node, poly, box } of sites(geo)) {
    const x = box.x * at.a + at.x,
      y = box.y * at.a + at.y;
    if (
      x + box.width * at.a < sight.x ||
      x > sight.x + sight.width ||
      y + box.height * at.a < sight.y ||
      y > sight.y + sight.height
    )
      continue;
    const seen = known(node.id);
    const allowed = knownEnvironment(
      world.planets[node.id],
      seen,
      memory.get(node.id),
      surveyed(node.id),
    );
    if (allowed?.kind !== 'dense_nebula' || (!campaignMap(world.mapId) && allowed.planetType !== 'energy_nexus')) continue;

    // The scene object changes when the permitted terrain or its fog perimeter changes.
    // A pan, zoom or transfer of ownership alone reuses the same illuminated strands.
    let cache = fields.get(environment);
    if (!cache) fields.set(environment, (cache = new Map()));
    const style = energyStyle(world.mapId, node);
    const key = node.id + ':' + style;
    let paint = cache.get(key);
    if (!paint) {
      paint = makeEnergyArt(environment, node, poly, box, style);
      cache.set(key, paint);
    }
    g.save();
    if (glass) clipGlassSurface(g, geo.frame);
    g.translate(at.x, at.y);
    g.scale(at.a, at.a);
    g.globalAlpha *= lod.art * (seen ? 1 : 0.55);
    paint(g, seen && motionOn() && lod.detail > 0 ? clock : 0, lod.detail, glowOn());
    g.restore();
  }
}
