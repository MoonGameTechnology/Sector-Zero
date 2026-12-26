import type { XY } from './regionalPlan';

export type Brush = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;
export const clamp = (n: number) => Math.max(0, Math.min(1, n));
export const ink = (rgb: string, alpha: number) => 'rgba(' + rgb + ',' + clamp(alpha) + ')';

// Use public world coordinates, not the camera, player or hidden map seed.
// No draw-order dependency and no consumption of the match RNG.
export function worldArtSeed(
  mapId: string | undefined,
  node: { id: string; x: number; y: number },
): number {
  const key = [mapId, node.id, node.x, node.y].join(':');
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** Local, repeatable decoration. No simulation RNG or layout seed is needed. */
export function noise(seed: number) {
  return (lo = 0, hi = 1) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return lo + ((hi - lo) * seed) / 4294967296;
  };
}

export function line(
  g: Brush,
  points: readonly XY[],
  color: string | CanvasGradient,
  width: number,
) {
  g.beginPath();
  g.moveTo(...points[0]!);
  for (let i = 1; i < points.length; i++) g.lineTo(...points[i]!);
  g.lineWidth = width;
  g.strokeStyle = color;
  g.stroke();
}

export function glow(g: Brush, x: number, y: number, r: number, rgb: string, alpha: number) {
  const gradient = g.createRadialGradient(x, y, 0, x, y, r);
  gradient.addColorStop(0, ink(rgb, alpha));
  gradient.addColorStop(0.35, ink(rgb, alpha * 0.42));
  gradient.addColorStop(1, ink(rgb, 0));
  g.fillStyle = gradient;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}

/** Resolve embedded textures lazily, after the player first sees this region. */
export function texture(url: string) {
  let image: HTMLImageElement | undefined;
  return () => {
    if (!image) {
      image = new Image();
      image.src = url;
    }
    return image.complete && image.naturalWidth ? image : undefined;
  };
}
