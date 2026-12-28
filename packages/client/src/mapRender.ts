/**
 * Canvas2D map renderer — the consumer camera.ts was built for (CP0.2b), enriched to the
 * game's holographic look with the SHARED render kit (drawTerritory / blitSphere / blitGlow
 * from @void/client — one render implementation, not two). A side-effecting draw pass whose
 * geometry all flows through the pure camera helpers, so both surfaces can share one map.
 *
 * Reads a `GameState` (positions + lane graph live inside `state.planets`; ownership/fleets
 * in the live state) and paints, in z-order: continuous known terrain, the political
 * territory fill (weighted Voronoi), roads, holographic planet spheres coloured by owner
 * with a floating type badge, and fleets at interpolated positions. Node sizes stay
 * constant in screen px.
 */
import { drawFleetCount, fleetCountWidth } from './fleetCountBadge';
import { emblemTally } from '../../../decisions/fleetTally';
import { forkMarks, roadStrokes } from '../../../decisions/roadNetwork';
import { buildTerrainEnvironment, type TerrainEnvironment } from '../../../decisions/terrainEnvironment';
import { ambushOf } from '../../../decisions/forkAmbush';
import { drawAmbushMark, drawForkMark } from './forkMark';
import { effectiveStats, fleetPositionAt, isProvinceSite, isMineFleet, isMissileFleet, mosaicClip, type GameData, type GameState, type PlayerId } from '@void/shared-core';
import { worldToScreen, fitTransform, inView, maxScaleForBounds, projection, type Cam, type Viewport, type Bounds } from './camera';
import { blitGlow, blitSphere, rgba } from './holoDraw';
import { drawTerritory, type TerritorySeed } from './territory';
import { theme } from './theme';
import { drawSpaceBackdrop } from './spaceBackdrop';
import { drawProvinceSelection } from './provinceSelection';
import { dominantUnit, glyphHalo, glyphScale, unitArchetype, unitShape, unitSizeClass } from './shipGlyphs';
import { drawShipShape } from './shipShapes';
import { drawMineShape } from './mineShape';
import { drawMissile } from './ordnanceView';
import { mapLod, mapSpacing, drawSchematicNode, shipZoom } from './mapLod';
import { placePoly, TerritoryGeometryCache, type ShapeCell, type ShapePlacement, type TerritoryShape } from './territoryGeometry';
import { drawTerrainEnvironment } from './terrainEnvironmentDraw';

interface MapGeometry {
  geometry: TerritoryGeometryCache;
  shape?: TerritoryShape;
  place?: ShapePlacement;
  cells: ShapeCell[];
  environmentKey?: string;
  environment?: TerrainEnvironment;
}
// A single world snapshot per live canvas, released with that canvas. Camera changes and
// ownership updates do not retain additional plans or rebuild the static environment.
const geometryCaches = new WeakMap<CanvasRenderingContext2D, MapGeometry>();

/** Seat colours in join order (cyan / red / amber / violet — the prototype's palette). */
const OWNER_COLORS = ['#35d6e6', '#ff5a4d', '#ffb43a', '#b07cff'] as const;
/** Neutral (unowned) sector colour. */
const NEUTRAL = '#6f8a93';
/** Sector-kind glyphs (a floating "what kind of place" badge over each node). */
const KIND_ICON: Record<string, string> = {
  planet: '◉',
  dead_world: '⊗',
  asteroid: '⬡',
  nebula: '≋',
  dense_nebula: '❋',
  graveyard: '⊘',
  ion_storm: '⌁',
  solar_flare: '✸',
};
/** Sector-kind accent tints for the floating type badge. */
const KIND_COLOR: Record<string, string> = {
  planet: '#5fd0ff',
  dead_world: '#9fb0a8',
  asteroid: '#d6a645',
  nebula: '#8f6dff',
  dense_nebula: '#a78bff',
  graveyard: '#5a4a4a',
  ion_storm: '#6fe3ff',
  solar_flare: '#ff9f3a',
};

export interface MapRenderOpts {
  /** Catalogue for identified hulls; hidden contacts have no unit stack to resolve. */
  data: GameData;
  /** World time (ms) for interpolating fleets in transit. */
  now: number;
  /** Device-pixel-ratio the canvas transform was set to — the holo sprites bake at it. */
  dpr: number;
  /** Visual-only rotation clock; the caller freezes it for reduced motion/background tabs. */
  visualTime?: number;
  /** Planet id to ring as the current selection (a fleet's home), if any. */
  selected?: string | null;
}

/** Map each player id → a stable seat colour by join order. */
export function ownerColors(state: GameState): Map<PlayerId, string> {
  const m = new Map<PlayerId, string>();
  let i = 0;
  for (const id of Object.keys(state.players)) {
    m.set(id, OWNER_COLORS[i % OWNER_COLORS.length] ?? theme.cyan);
    i += 1;
  }
  return m;
}

/** Draw the whole map onto `g` for the current camera. Clears the viewport first. */
export function renderMap(
  g: CanvasRenderingContext2D,
  state: GameState,
  cam: Cam,
  vp: Viewport,
  bounds: Bounds,
  opts: MapRenderOpts,
): void {
  const colors = ownerColors(state);
  const ownerColor = (o: PlayerId): string => colors.get(o) ?? theme.dim;
  const vw = vp.right;
  const vh = vp.bottom;
  // Площадка крепости на развилке (FORT-6.1) — не провинция: клетки мозаики и узла карты у
  // неё нет. Эта поверхность её пока не рисует вовсе (рисует прототип), но и провинцией в
  // точке развилки не покажет.
  const planets = Object.values(state.planets).filter((p) => isProvinceSite(p))
    .sort((a, b) => a.id.localeCompare(b.id));
  const gap = mapSpacing(planets.map((p) => ({ id: p.id, ...p.position, links: p.links })));
  const lod = mapLod(gap * fitTransform(vp, bounds).scale * cam.scale, cam.scale);
  g.clearRect(vp.left, vp.top, vw - vp.left, vh - vp.top);
  drawSpaceBackdrop(g, vw, vh, cam.x, cam.y, true);

  // Build the mosaic in WORLD units. A screen-space weight that omits the fit scale makes
  // a province change shape on window resize, and would move its cached terrain with it.
  const screen = projection(cam, vp, bounds);
  const at = { scale: screen.a, x: screen.x, y: screen.y };
  // A map that ends at its rim (`state.mapEdge`) clips by the core's own outline: the lanes
  // were derived with it, so drawing another edge would draw another mosaic.
  const padB = Math.max(40, (bounds.maxX - bounds.minX) * 0.05);
  const clip: Array<[number, number]> = state.mapEdge
    ? mosaicClip(planets.map((p) => p.position), state.mapEdge)
    : [
        [bounds.minX - padB, bounds.minY - padB],
        [bounds.maxX + padB, bounds.minY - padB],
        [bounds.maxX + padB, bounds.maxY + padB],
        [bounds.minX - padB, bounds.maxY + padB],
      ];
  const seeds: TerritorySeed[] = [];
  for (const p of planets) {
    seeds.push({
      x: p.position.x,
      y: p.position.y,
      w: (p.size ?? 1) * 9000,
      owner: p.owner ?? null,
      kind: p.kind ?? 'planet',
    });
  }
  const roads = roadStrokes(state.planets);
  const forks = forkMarks(state.planets);
  if (seeds.length >= 2) {
    let cache = geometryCaches.get(g);
    if (!cache) {
      cache = { geometry: new TerritoryGeometryCache(), cells: [] };
      geometryCaches.set(g, cache);
    }
    const { shape, place } = cache.geometry.shape(seeds, clip, 1);
    if (cache.shape !== shape || cache.place?.x !== place.x || cache.place.y !== place.y) {
      cache.shape = shape;
      cache.place = place;
      cache.cells = shape.cells.map(cell => ({ ...cell, poly: placePoly(cell.poly, place) }));
      cache.environmentKey = undefined;
    }
    const markers = [
      ...planets.map(p => ({ ...p.position, kind: 'capture' as const })),
      ...forks.map(f => ({ ...f.at, kind: 'fork' as const })),
    ];
    // visibleState physically removes kind/terrain from unknown cells. Only the permitted
    // view is read here; its public topology cannot import an authoritative hidden type.
    const environmentKey = JSON.stringify([
      state.mapId, planets.map(p => [p.id, p.kind, p.terrain]), roads, markers,
    ]);
    if (cache.environmentKey !== environmentKey || !cache.environment) {
      cache.environment = buildTerrainEnvironment({
        cells: cache.cells.map(cell => {
          const p = planets[cell.idx]!;
          return { id: p.id, kind: p.kind, terrain: p.terrain, poly: cell.poly,
            known: p.kind !== undefined || p.terrain !== undefined };
        }),
        roads, markers, seed: state.mapId ?? 'terrain',
      });
      cache.environmentKey = environmentKey;
    }
    drawTerrainEnvironment(g, cache.environment, at, lod.detail, {
      x: vp.left, y: vp.top, width: vp.right - vp.left, height: vp.bottom - vp.top,
    });
    // The political wash and borders stay above geography. A kind-coloured per-cell wash
    // would restore the administrative seams that the continuous environment removes.
    const cells = drawTerritory(g, seeds, clip, {
      ownerColor,
      neutralFill: NEUTRAL,
      kindAccent: () => undefined,
      provinceDetail: lod.provinceDetail,
    }, cache.cells.map(cell => ({ ...cell, owner: seeds[cell.idx]!.owner, kind: seeds[cell.idx]!.kind })),
    { x0: vp.left, y0: vp.top, x1: vp.right, y1: vp.bottom }, at);
    const selected = cells.find((cell) => planets[cell.idx]?.id === opts.selected);
    if (selected) drawProvinceSelection(g, placePoly(selected.poly, at));
  }

  // Roads (ROADS-4), over the territory fill: the road NETWORK the core flies fleets along —
  // trails, forks, crossings on the shared border — each piece once (`roadStrokes`, the same
  // decision the prototype draws with). Straight lanes here put ships off the drawn lines,
  // since `fleetPositionAt` already walks the roads; a lane without roads is still the
  // straight line (the core's own fallback).
  g.lineWidth = 0.7;
  g.strokeStyle = rgba(theme.cyan, 0.28 * lod.provinceDetail);
  g.beginPath();
  for (const line of roads) {
    const pts = line.map((p) => worldToScreen(p, cam, vp, bounds));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    if (Math.max(...xs) < vp.left || Math.min(...xs) > vp.right ||
      Math.max(...ys) < vp.top || Math.min(...ys) > vp.bottom) continue;
    g.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
  }
  g.stroke();
  // Forks — a place, not a bend: standing on one catches everyone on its trail (ROADS-3).
  if (lod.provinceDetail > 0) {
    g.fillStyle = rgba(theme.cyan, 0.55 * lod.provinceDetail);
    for (const mark of forks) {
      const c = worldToScreen(mark.at, cam, vp, bounds);
      if (inView(c, vw, vh, 6)) drawForkMark(g, c.x, c.y);
    }
  }

  // Planet nodes — a holographic sphere + owner aura + a floating type badge + id label.
  const R = 8;
  for (const p of planets) {
    const c = worldToScreen(p.position, cam, vp, bounds);
    if (!inView(c, vw, vh, 44)) continue;
    const col = p.owner ? ownerColor(p.owner) : NEUTRAL;
    if (lod.art < 1) {
      g.save();
      g.globalAlpha *= 1 - lod.art;
      drawSchematicNode(g, c, lod.markerRadius);
      g.restore();
    }
    if (lod.art === 0 && p.id !== opts.selected) continue;
    if (lod.art > 0) {
      g.save();
      g.globalAlpha *= lod.art;
      blitGlow(g, opts.dpr, col, c.x, c.y, R + 14, p.owner ? 0.12 : 0.045);
      blitSphere(g, opts.dpr, col, c.x, c.y, R, 1, lod.detail > 0 ? opts.visualTime ?? 0 : 0);
      g.restore();
    }
    // floating type badge — the sector kind, glowing in its accent colour just above the node
    const icon = KIND_ICON[p.kind ?? ''];
    if (icon && lod.detail > 0) {
      const kc = KIND_COLOR[p.kind ?? ''] ?? theme.cyan;
      g.save();
      g.globalAlpha *= lod.detail;
      g.font = '700 12px ui-monospace, monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = kc;
      g.shadowBlur = 5;
      g.fillStyle = rgba(kc, 0.95);
      g.fillText(icon, c.x, c.y - R - 12);
      g.restore();
    }
    if (lod.detail === 0 && p.id !== opts.selected) continue;
    g.save();
    g.globalAlpha *= p.id === opts.selected ? 1 : lod.detail;
    g.font = '10px ui-monospace, monospace';
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillStyle = theme.ink;
    g.fillText(p.id, c.x + R + 6, c.y + 3);
    g.restore();
  }

  // Selection reticle — a bright ring + corner brackets around the picked planet.
  if (opts.selected) {
    const sp = state.planets[opts.selected];
    if (sp) {
      const c = worldToScreen(sp.position, cam, vp, bounds);
      const rr = R + 8;
      g.save();
      g.strokeStyle = rgba('#7df0d0', 0.95);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(c.x, c.y, rr, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      for (const [dx, dy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        g.moveTo(c.x + dx * rr, c.y + dy * (rr - 4));
        g.lineTo(c.x + dx * rr, c.y + dy * rr);
        g.lineTo(c.x + dx * (rr - 4), c.y + dy * rr);
      }
      g.stroke();
      g.restore();
    }
  }

  // Same holographic hulls and modifiers as the playable client. The caller supplies
  // its server-filtered state; this pass never reconstructs hidden fleet composition.
  const hullZoom = shipZoom(cam.scale, maxScaleForBounds(bounds));
  for (const f of Object.values(state.fleets)) {
    const pt = fleetPositionAt(state, f, opts.now);
    if (!pt) continue;
    const c = worldToScreen(pt, cam, vp, bounds);
    if (!inView(c, vw, vh, 24)) continue;
    const col = colors.get(f.owner) ?? theme.cyan;
    // A mine is a fleet (SM-3.6, SM-3.7a) but not a ship: its own sign, no hull and no ship
    // count. The server projection already hides a foreign mine beyond its detection range.
    if (isMineFleet(f, opts.data)) {
      g.save();
      g.translate(c.x - 12, c.y - 12);
      g.strokeStyle = col;
      g.fillStyle = rgba(col, 0.24);
      drawMineShape(g, lod.detail > 0.5);
      g.restore();
      continue;
    }
    // A flying missile is a fleet too (SM-3.7b), flying straight at a point: an arrow on
    // its course, no hull and no ship count.
    if (isMissileFleet(f, opts.data)) {
      if (f.flight) drawMissile(g, c, worldToScreen(f.flight.to, cam, vp, bounds), col, f.units[0]?.unit);
      continue;
    }
    if (ambushOf(state, f)) drawAmbushMark(g, c.x, c.y, col);
    if (lod.detail > 0) blitGlow(g, opts.dpr, col, c.x, c.y, 10, 0.5 * lod.detail);
    const dom = dominantUnit(f.units, opts.data);
    const shape = dom && unitShape(dom.def, dom.unit, state.players[f.owner]?.faction);
    g.save();
    g.translate(c.x, c.y);
    g.strokeStyle = col;
    if (!dom || !shape) {
      // Unknown contact: no made-up class, no inferred ship portrait.
      g.beginPath();
      g.arc(0, 0, 4, 0, Math.PI * 2);
      g.stroke();
      g.restore();
      continue;
    }
    // Reset the ship transform before drawing screen-aligned count text.
    g.restore();
    if (lod.showFleetCounts) {
      const ships = emblemTally(f.units, [], (id) => (opts.data.units[id]?.traits ?? []).includes('shuttle')).ships;
      drawFleetCount(g, c.x - fleetCountWidth(g, ships) / 2, c.y + 20, ships, col);
    }
    g.save();
    g.translate(c.x, c.y);
    g.strokeStyle = col;
    const k = glyphScale(unitSizeClass(dom.def.stats.hp)) * (shape === 'station' ? 1 : hullZoom);
    if (lod.detail > 0) {
      const stack = f.units.find((st) => st.unit === dom.unit && st.count > 0)!;
      if (glyphHalo(unitArchetype(dom.def), (effectiveStats(dom.def, stack, opts.data).shield ?? 0) > 0)) {
        g.setLineDash([2.6, 2.8]);
        g.beginPath();
        g.arc(0, 0, 12.5 * k + 2, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
    }
    g.scale(k, k);
    g.translate(-12, -12);
    g.fillStyle = rgba(col, 0.24);
    drawShipShape(g, shape, lod.detail > 0.5);
    g.restore();
  }
}
