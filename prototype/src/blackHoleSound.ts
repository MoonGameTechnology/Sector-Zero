import { starClassOf } from '../../decisions/starClass';
import { maxScaleForBounds, type Viewport } from '../../packages/client/src/camera';
import type { MapNode } from './map';
import { cam, insets, mapBounds, world } from './mapCamera';

interface Point { x: number; y: number }

function smooth(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** A whole-map view is silent. The closest visible hole supplies a single loop,
 * strongest at full zoom in the centre of the playable area, silent at its edges. */
export function blackHoleFocus(
  holes: readonly Point[], project: (p: Point) => Point, view: Viewport,
  zoom: number, maxZoom: number,
): number {
  if (!holes.length || zoom <= 1 || maxZoom <= 1) return 0;
  const halfWidth = (view.right - view.left) / 2;
  const halfHeight = (view.bottom - view.top) / 2;
  if (halfWidth <= 0 || halfHeight <= 0) return 0;
  const x = view.left + halfWidth;
  const y = view.top + halfHeight;
  let nearest = 1;
  for (const hole of holes) {
    const p = project(hole);
    nearest = Math.min(nearest, Math.hypot((p.x - x) / halfWidth, (p.y - y) / halfHeight));
  }
  return smooth(Math.log(zoom) / Math.log(maxZoom)) * smooth(1 - nearest);
}

/** Ease across discrete camera jumps too. Snap the very end so an inaudible loop pauses. */
export function fadeBlackHole(current: number, target: number, elapsedMs: number): number {
  const next = target + (current - target) * Math.exp(-Math.min(elapsedMs, 100) / 140);
  return Math.abs(next - target) < 0.001 ? target : next;
}

export function trackCelestialSound(
  starTypes: readonly string[], terrainOf: (id: string) => string | undefined, setHole: (level: number) => void,
  setStar: (type: string, level: number) => void,
) {
  const channels = ['black_hole', ...starTypes].map(type => ({
    type, nodes: [] as MapNode[], target: 0, level: 0,
  }));
  let map: readonly MapNode[] | undefined;
  return (nodes: readonly MapNode[], active: boolean, dt: number): void => {
    if (map !== nodes) {
      for (const channel of channels) channel.nodes = [];
      for (const node of nodes) {
        const type = node.sector === 'star' ? starClassOf(terrainOf(node.id)) : node.sector;
        channels.find(channel => channel.type === type)?.nodes.push(node);
      }
      map = nodes;
    }
    const view = active ? insets() : null;
    const maxZoom = active ? maxScaleForBounds(mapBounds()) : 1;
    let total = 0;
    for (const channel of channels) {
      channel.target = view ? blackHoleFocus(channel.nodes, world, view, cam.scale, maxZoom) : 0;
      total += channel.target;
    }
    for (const channel of channels) {
      channel.level = active ? fadeBlackHole(channel.level, channel.target / Math.max(1, total), dt) : 0;
      if (channel.type === 'black_hole') setHole(channel.level);
      else setStar(channel.type, channel.level);
    }
  };
}
