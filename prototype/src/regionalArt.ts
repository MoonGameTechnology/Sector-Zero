/** Terrain animation in bake space, below live borders, units, labels and orders. */
import type { MapLod } from '../../packages/client/src/mapLod';
import { clipGlassSurface } from './holographicSurface';
import type { MapLayerGeometry } from './mapLayer';
import { drawCrown, drawMinerals, mineralField } from './regionalDebris';
import { drawLens, makeVeil } from './regionalOptics';
import { regionsFor, type Region } from './regionalPlan';
import { drawScar } from './spatialScar';

type Sight = { x: number; y: number; width: number; height: number };
interface Patch extends Region {
  stones?: ReturnType<typeof mineralField>;
  veil?: ReturnType<typeof makeVeil>;
}

const plans = new WeakMap<MapLayerGeometry, Patch[]>();
// Pan and zoom replace the bake. Preserve the most recent field only if its
// world geometry and permitted lanes are the same, down to subpixel noise.
let previous: Patch[] = [];
function scene(geo: MapLayerGeometry) {
  const cached = plans.get(geo);
  if (cached) return cached;
  const patches: Patch[] = regionsFor(geo);
  const same = (a: number, b: number) => Math.abs(a - b) < 0.00001;
  for (const p of patches) {
    if (p.kind !== 'veil' && p.kind !== 'crystals') continue;
    const match = previous.find(
      (q) =>
        q.kind === p.kind &&
        same(p.scale, q.scale) &&
        same(p.x, q.x) &&
        same(p.y, q.y) &&
        q.sites.length === p.sites.length &&
        p.sites.every((s, i) => {
          const b = q.sites[i]!;
          return (
            s.id === b.id &&
            same(s.x, b.x) &&
            same(s.y, b.y) &&
            same(s.size, b.size) &&
            s.poly.length === b.poly.length &&
            s.poly.every(([x, y], j) => same(x, b.poly[j]![0]) && same(y, b.poly[j]![1]))
          );
        }) &&
        q.lanes.length === p.lanes.length &&
        p.lanes.every((edge, i) =>
          edge.every(([x, y], j) => same(x, q.lanes[i]![j]![0]) && same(y, q.lanes[i]![j]![1])),
        ),
    );
    if (match) {
      p.stones = match.stones;
      p.veil = match.veil;
    }
  }
  previous = patches;
  plans.set(geo, patches);
  return patches;
}

export function drawRegionalTerrain(
  g: CanvasRenderingContext2D,
  geo: MapLayerGeometry,
  sight: Sight,
  lod: MapLod,
  ms: number,
  glass: boolean,
) {
  const { at } = geo;
  const time = lod.detail > 0 ? ms / 1000 : 0;
  let active = false;
  for (const p of scene(geo)) {
    const x = at.x + p.x * at.a,
      y = at.y + p.y * at.a,
      r = p.radius * at.a;
    if (
      x + r < sight.x ||
      x - r > sight.x + sight.width ||
      y + r < sight.y ||
      y - r > sight.y + sight.height
    )
      continue;
    if (!active) {
      active = true;
      g.save();
      if (glass) clipGlassSurface(g, geo.frame);
      g.globalAlpha *= lod.art;
    }
    const scale = at.a * p.scale;
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    if (p.angle) g.rotate(p.angle);
    switch (p.kind) {
      case 'lens':
        drawLens(g, time);
        break;
      case 'scar':
        drawScar(g, time + Math.abs(p.x * 0.03));
        break;
      case 'crystals':
        drawMinerals(g, (p.stones ??= mineralField(p)), time, scale);
        break;
      case 'crown':
        drawCrown(g, p, time, scale);
        break;
      case 'veil':
        (p.veil ??= makeVeil(p))?.(g, time);
        break;
    }
    g.restore();
  }
  if (active) g.restore();
}
