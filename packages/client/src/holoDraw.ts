/**
 * Holographic draw primitives — the cyan-on-void terminal look shared by every render
 * surface (the prototype's Canvas2D map and the Stage-4 client; docs/cross-platform-roadmap.md
 * CP0.2 — "one render implementation, not two"). Stateless with respect to GAME state:
 * every function takes the target canvas context + device-pixel-ratio explicitly, so any
 * renderer can call them. The only owned state is per-colour sprite caches, keyed by dpr and
 * frequent-read setting so one module serves surfaces with different context preferences.
 */

import { SPHERE_FRAMES, sphereFrame, sphereWire } from './holoSphere';

const TAU = Math.PI * 2;

/** hex `#rrggbb` → `rgba()` with alpha — for tinted rings, ticks and trails. */
export function rgba(hex: string, a: number): string {
  const v = hex.replace('#', '');
  const r = parseInt(v.slice(0, 2), 16);
  const g = parseInt(v.slice(2, 4), 16);
  const b = parseInt(v.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// Cached radial-glow sprites: baking one soft glow disc per colour/radius/DPR/read setting once and
// blitting it with drawImage + globalAlpha is far cheaper than a per-node createRadialGradient
// + shadowBlur every frame, so the map glow scales to many provinces.
const glowCache = new Map<string, HTMLCanvasElement | null>();
// Context attributes are immutable. Avoid allocating an attributes object for
// every sprite on every frame; the weak key does not retain disposed canvases.
const frequentReadContexts = new WeakMap<CanvasRenderingContext2D, boolean>();
function frequentRead(ctx: CanvasRenderingContext2D): boolean {
  const cached = frequentReadContexts.get(ctx);
  if (cached !== undefined) return cached;
  const requested = ctx.getContextAttributes?.().willReadFrequently === true;
  frequentReadContexts.set(ctx, requested);
  return requested;
}
/** A restored canvas has the same identity/dimensions, but its pixels are gone. */
function rememberSprite(
  cache: Map<string, HTMLCanvasElement | null>,
  key: string,
  cv: HTMLCanvasElement,
): void {
  const invalidate = (): void => {
    // A late restore of an evicted surface must not evict its replacement.
    if (cache.get(key) === cv) cache.delete(key);
  };
  cv.addEventListener?.('contextlost', invalidate);
  cv.addEventListener?.('contextrestored', invalidate);
  cache.set(key, cv);
}
function glowSprite(
  dpr: number,
  color: string,
  radius: number,
  willReadFrequently: boolean,
): HTMLCanvasElement | null {
  const rad = Math.max(4, Math.round(radius));
  const key = `${color}:${rad}:${dpr}:${willReadFrequently}`;
  const hit = glowCache.get(key);
  if (hit !== undefined) return hit;
  const cv = document.createElement('canvas');
  const px = Math.ceil(rad * 2 * dpr);
  cv.width = px;
  cv.height = px;
  const g = willReadFrequently ? cv.getContext('2d', { willReadFrequently: true }) : cv.getContext('2d');
  if (!g) {
    glowCache.set(key, null);
    return null;
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const grd = g.createRadialGradient(rad, rad, 0, rad, rad, rad);
  grd.addColorStop(0, rgba(color, 0.95));
  grd.addColorStop(0.5, rgba(color, 0.32));
  grd.addColorStop(1, rgba(color, 0));
  g.fillStyle = grd;
  g.fillRect(0, 0, rad * 2, rad * 2);
  rememberSprite(glowCache, key, cv);
  return cv;
}

/** Blit a cached glow disc of `color` centred at (x,y), radius r, at opacity `a`. */
export function blitGlow(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  color: string,
  x: number,
  y: number,
  r: number,
  a: number,
): void {
  if (a <= 0.004) return;
  const alpha = ctx.globalAlpha;
  const spr = glowSprite(dpr, color, r, frequentRead(ctx));
  if (!spr) return;
  const rad = Math.max(4, Math.round(r));
  ctx.globalAlpha = alpha * Math.min(1, a);
  ctx.drawImage(spr, x - rad, y - rad, rad * 2, rad * 2);
  ctx.globalAlpha = alpha;
}

// A 4×4 wireframe atlas per colour/DPR/read setting. Rotation is a source-rectangle choice, not
// hundreds of trigonometric calculations on every node every frame. The LRU bound
// also covers colour-picker changes and moving the window between density scales.
const sphereCache = new Map<string, HTMLCanvasElement | null>();
const SPHERE_TILE = 48;
const MAX_SPHERE_ATLASES = 16;
function sphereSprite(dpr: number, color: string, willReadFrequently: boolean): HTMLCanvasElement | null {
  const key = `${color}:${dpr}:${willReadFrequently}`;
  const hit = sphereCache.get(key);
  if (hit !== undefined) {
    sphereCache.delete(key);
    sphereCache.set(key, hit);
    return hit;
  }
  const tile = Math.ceil(SPHERE_TILE * dpr);
  const rad = SPHERE_TILE / 2;
  const cv = document.createElement('canvas');
  cv.width = cv.height = tile * 4;
  if (sphereCache.size >= MAX_SPHERE_ATLASES) {
    sphereCache.delete(sphereCache.keys().next().value!);
  }
  const g = willReadFrequently ? cv.getContext('2d', { willReadFrequently: true }) : cv.getContext('2d');
  if (!g) {
    sphereCache.set(key, null);
    return null;
  }
  for (let frame = 0; frame < SPHERE_FRAMES; frame++) {
    g.setTransform(
      tile / SPHERE_TILE,
      0,
      0,
      tile / SPHERE_TILE,
      (frame % 4) * tile,
      Math.floor(frame / 4) * tile,
    );
    const wire = sphereWire(frame);
    for (const side of ['back', 'front'] as const) {
      g.strokeStyle = rgba(color, side === 'front' ? 0.86 : 0.2);
      g.lineWidth = side === 'front' ? 0.85 : 0.6;
      g.beginPath();
      for (const [x0, y0, x1, y1] of wire[side]) {
        g.moveTo(rad + x0 * (rad - 2), rad + y0 * (rad - 2));
        g.lineTo(rad + x1 * (rad - 2), rad + y1 * (rad - 2));
      }
      g.stroke();
    }
    g.strokeStyle = rgba(color, 0.9);
    g.lineWidth = 1.05;
    g.beginPath();
    g.arc(rad, rad, rad - 2, 0, TAU);
    g.stroke();
  }
  rememberSprite(sphereCache, key, cv);
  return cv;
}

/** Make the sphere atlas of `color` ahead of its first {@link blitSphere}, pixels included: an
 *  atlas costs a slow phone more than a frame, and the first view close enough for spheres made
 *  one per side colour at once — three on a map of 800 provinces, a frame of 0.3–0.55 s on a
 *  CPU four times slower. One pixel of it lands at the corner of `ctx`, for the next frame to
 *  cover: a canvas rasters its strokes when it is first drawn. */
export function prepareSphere(ctx: CanvasRenderingContext2D, dpr: number, color: string): void {
  const atlas = sphereSprite(dpr, color, frequentRead(ctx));
  if (!atlas) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(atlas, 0, 0, 1, 1, 0, 0, 1, 1);
  ctx.restore();
}

/** A display-context loss may invalidate every offscreen surface in its GPU process. */
export function clearHolographicSprites(): void {
  for (const cache of [glowCache, sphereCache]) {
    const surfaces = [...cache.values()];
    cache.clear();
    for (const surface of surfaces) if (surface) surface.width = surface.height = 0;
  }
}

/** Pure vector hologram, cached at device density. Pass a paused/reduced-motion clock
 *  to freeze the same atlas frame; omitting the clock preserves a static sphere. */
export function blitSphere(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  color: string,
  x: number,
  y: number,
  r: number,
  a = 1,
  timeMs = 0,
): void {
  if (a <= 0.02) return;
  const atlas = sphereSprite(dpr, color, frequentRead(ctx));
  if (!atlas) {
    // A missing atlas must not abort the frame or make a planet disappear.
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, Math.abs(r), 0, TAU);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const tile = atlas.width / 4;
  const frame = sphereFrame(timeMs);
  // Alpha is put back by hand, as in blitGlow: a save() per node leaves ~0.8 KB on the
  // browser's heap that only a major GC frees.
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * a;
  ctx.drawImage(
    atlas,
    (frame % 4) * tile,
    Math.floor(frame / 4) * tile,
    tile,
    tile,
    x - r,
    y - r,
    r * 2,
    r * 2,
  );
  ctx.globalAlpha = alpha;
}
