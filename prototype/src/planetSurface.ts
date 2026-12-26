import { SPHERE_PERIOD_MS } from '../../packages/client/src/holoSphere';
import { clamp, TAU } from './regionalBrush';
import { WIDTH, HEIGHT, planetNoise } from './planetTexture';
import { terranRelief } from './terranArt';
import { oceanicSky } from './oceanicArt';
import { lavaPulse, volcanicRelief } from './volcanicArt';
import { gasAtmospheres, gasVariant, gasWind, drawGasRings, type GasSurface } from './gasGiantArt';
import { irradiatedRelief } from './irradiatedArt';
import { relicPulse, relicRelief } from './relicWorldArt';
import { fortressArmour } from './fortressWorldArt';
import { crystallineRelief } from './crystallineArt';
import { barrenRelief } from './barrenArt';

const TILE = 80; // Max diameter of 40 CSS pixels at double density.
const { abs, sin, cos, sqrt, round, max, floor } = Math;

// One column per frame, twice the cadence of the eight repeating wire sectors.
export function planetFrame(ms: number): number {
  return floor((ms * WIDTH) / SPHERE_PERIOD_MS) & (WIDTH - 1);
}

// Inverse of holoSphere's tilted orthographic projection. Each visible pixel
// only needs a longitude shift to sample a new frame, including the meridians.
function projection() {
  const pixels = [];
  for (let j = 0; j < TILE; j++)
    for (let i = 0; i < TILE; i++) {
      const x = (2 * i + 1) / TILE - 1,
        y = (2 * j + 1) / TILE - 1;
      const r2 = x * x + y * y;
      if (r2 >= 1) continue;
      const z = sqrt(1 - r2),
        vx = x * cos(0.18) - y * sin(0.18),
        vy = x * sin(0.18) + y * cos(0.18);
      const lat = Math.asin(vy * cos(0.3) + z * sin(0.3)),
        lon = Math.atan2(vx, z * cos(0.3) - vy * sin(0.3));
      const u = (lon / TAU) * WIDTH,
        v = (lat / Math.PI + 0.5) * HEIGHT;
      const row = floor(v);
      const parallel = (lat * 6) / Math.PI;
      const light = (0.6 + 0.4 * clamp(0.55 * z - 0.52 * x - 0.4 * y + 0.25)) * (0.73 + 0.27 * z);
      const dusk = clamp((x * 0.97 + y * 0.32 - z * 0.18) * 2.65 + 0.54);
      pixels.push({
        index: (j * TILE + i) * 4,
        col: floor(u),
        dx: u - floor(u),
        dy: v - row,
        start: row * WIDTH,
        next: Math.min(HEIGHT - 1, row + 1) * WIDTH,
        light,
        atmosphereLight: light * (1 - 0.49 * dusk * dusk * (3 - 2 * dusk)),
        glint: clamp(-0.56 * x - 0.35 * y + 0.74 * z) ** 14,
        wire: clamp(1 - abs(parallel - round(parallel)) * 20 * z),
        z,
        rim: clamp((r2 - 0.915) * 15),
        alpha: 255 * clamp((1 - r2) * 24),
      });
    }
  return pixels;
}

function prepare() {
  const noise = planetNoise();
  return {
    pixels: projection(),
    terran: terranRelief(noise),
    barren: barrenRelief(noise),
    oceanic: oceanicSky(noise),
    volcanic: volcanicRelief(noise),
    ...gasAtmospheres(noise),
    crystalline: crystallineRelief(noise),
    fortress_world: fortressArmour(noise),
    relic_world: relicRelief(noise),
    irradiated: irradiatedRelief(noise),
  };
}

let surfaces: ReturnType<typeof prepare> | undefined;
export function preparePlanetSurfaces() {
  return (surfaces ??= prepare());
}
export type Surface =
  | 'terran'
  | 'barren'
  | 'oceanic'
  | 'volcanic'
  | 'crystalline'
  | 'fortress_world'
  | 'relic_world'
  | 'irradiated'
  | GasSurface;
export function surfaceFor(
  type: string | undefined,
  mapId: string | undefined,
  node: { id: string; x: number; y: number },
): Surface | undefined {
  if (type === 'gas_giant') return gasVariant(mapId, node);
  if (
    type === 'terran' ||
    type === 'barren' ||
    type === 'oceanic' ||
    type === 'volcanic' ||
    type === 'crystalline' ||
    type === 'fortress_world' ||
    type === 'relic_world' ||
    type === 'irradiated'
  )
    return type;
  return undefined;
}

// Bilinear sampling keeps subpixel islands and fissures stable at the limb.
function sample(
  map: Float32Array | Uint8ClampedArray,
  p: ReturnType<typeof projection>[number],
  col: number,
  east: number,
  dx = p.dx,
) {
  const top = map[p.start + col]! * (1 - dx) + map[p.start + east]! * dx;
  const bottom = map[p.next + col]! * (1 - dx) + map[p.next + east]! * dx;
  return top * (1 - p.dy) + bottom * p.dy;
}

function paintFrame(rgba: Uint8ClampedArray, color: string, frame: number, type: Surface): void {
  const atlas = preparePlanetSurfaces();
  const map =
      type === 'oceanic'
        ? atlas.oceanic(frame)
        : type === 'volcanic'
          ? atlas.volcanic.rock
          : atlas[type],
    pixels = atlas.pixels;
  const wind = 'speed' in map ? gasWind(frame) : undefined;
  const phase = (frame * TAU) / WIDTH;
  const sparkleAngle = type === 'crystalline' ? 0.43 + 0.38 * cos(phase) : 0;
  const sparkleGain = type === 'crystalline' ? 0.23 * (0.81 + 0.21 * sin(phase)) : 0;
  const lampPower = type === 'fortress_world' ? 1.12 + 0.11 * cos(phase) : 0;
  const pulse = type === 'relic_world' ? relicPulse(frame) : 0;
  const heat = type === 'irradiated' ? 0.96 + 0.06 * cos(phase) : 0;
  const haze = type === 'irradiated' ? 0.86 - 0.11 * sin(phase) : 0;
  const rgb = parseInt(color.slice(1), 16);
  const red = rgb >> 16,
    green = (rgb >> 8) & 255,
    blue = rgb & 255;
  for (const p of pixels) {
    const col = (p.col - frame) & (WIDTH - 1);
    const east = (col + 1) & (WIDTH - 1);
    const grid = max(p.wire, clamp(1 - abs(((col + p.dx + 16) % 32) - 16) * 0.88 * p.z));
    let tint = grid * 0.49 + p.rim * 0.75;
    let shine = p.rim * 48;
    const k = p.index;
    if ('ember' in map) {
      const rock = sample(map.rock, p, col, east),
        light = p.atmosphereLight;
      const dust = sample(map.fallout, p, col, east) / 255;
      const core = sample(map.ember, p, col, east) / 255;
      const wave =
        dust || core ? sin(((col + p.dx) * TAU * 6 + p.start * 0.184) / WIDTH - phase * 2) : 0;
      const glow = dust * (haze + 0.25 * wave);
      const hot = core * (heat + 0.14 * wave) * (0.77 + 0.23 * p.z);
      shine += p.glint * (9 + rock * 13);
      rgba[k] = 4 + red * tint + shine + (10 + rock * 101) * light + hot * 238 + glow * 107;
      rgba[k + 1] = 11 + green * tint + shine + (14 + rock * 102) * light + hot * 248 + glow * 142;
      rgba[k + 2] = 17 + blue * tint + shine + (20 + rock * 101) * light + hot * 76 + glow * 13;
      rgba[k + 3] = p.alpha;
      continue;
    }
    if ('bronze' in map) {
      const stone = sample(map.stone, p, col, east) * p.atmosphereLight;
      const bronze = sample(map.bronze, p, col, east) * p.atmosphereLight;
      const power = sample(map.energy, p, col, east) * 0.01 * pulse * (0.78 + 0.22 * p.z);
      shine += p.glint * (9 + bronze * 0.13) + max(0, power - 1.6) * 104;
      rgba[k] = 4 + red * tint + shine + stone * 0.68 + bronze + power * 40;
      rgba[k + 1] = 11 + green * tint + shine + stone * 0.82 + bronze * 0.87 + power * 138;
      rgba[k + 2] = 17 + blue * tint + shine + stone + bronze * 0.52 + power * 236;
      rgba[k + 3] = p.alpha;
      continue;
    }
    if ('steel' in map) {
      // Steel follows the terminator. The recessed amber lights stay on in shadow.
      const steel = sample(map.steel, p, col, east);
      const bright = clamp((steel - 71) / 121);
      const lamp = (sample(map.lamps, p, col, east) / 255) * lampPower;
      const plate = steel * (p.atmosphereLight + 0.1 * bright);
      shine += p.glint * 82 * (0.12 + bright);
      rgba[k] = 4 + red * tint + shine + plate * 0.74 + lamp * 254;
      rgba[k + 1] = 11 + green * tint + shine + plate * 0.91 + lamp * 136;
      rgba[k + 2] = 17 + blue * tint + shine + plate + lamp * 30;
      rgba[k + 3] = p.alpha;
      continue;
    }
    if ('red' in map) {
      let a = col,
        b = east,
        dx = p.dx,
        light = p.atmosphereLight;
      if ('speed' in map) {
        // The storm system can drift by a fraction of a column, independently of the grid.
        const u = col + p.dx + wind![p.start / WIDTH]! * map.speed;
        const left = floor(u);
        a = left & (WIDTH - 1);
        b = (left + 1) & (WIDTH - 1);
        dx = u - left;
        shine += p.glint * 18;
      } else {
        // Crystals turn with the crust. Only the faces crossing the light flash.
        const strength = sample(map.sparkle, p, col, east) / 255;
        const flash = clamp(1 - abs(strength - sparkleAngle) * 4.1);
        shine += p.glint * 87 * (0.12 + strength * (0.59 + 2.55 * flash ** 3));
        light += sparkleGain * strength;
      }
      rgba[k] = 4 + red * tint + shine + sample(map.red, p, a, b, dx) * light;
      rgba[k + 1] = 11 + green * tint + shine + sample(map.green, p, a, b, dx) * light;
      rgba[k + 2] = 17 + blue * tint + shine + sample(map.blue, p, a, b, dx) * light;
      rgba[k + 3] = p.alpha;
      continue;
    }
    const height = sample(map, p, col, east);
    if (type === 'volcanic') {
      const { phase, heat, halo } = atlas.volcanic;
      const motion = lavaPulse(phase[p.start + col]!, frame);
      const hot = clamp(sample(heat, p, col, east) * motion * (0.77 + 0.23 * p.z));
      const glow = sample(halo, p, col, east) * motion * (0.81 + 0.19 * p.z);
      const rock = height * p.light;
      // Lava emits its own light. Only the crust is shaded by the terminator.
      rgba[k] = 6 + red * tint + shine + rock * 67 + hot * 280 + glow * 118;
      rgba[k + 1] = 17 + green * tint + shine + rock * 117 + hot * 48 + hot * hot * 114 + glow * 17;
      rgba[k + 2] = 26 + blue * tint + shine + rock * 115 + hot ** 4 * 72 - glow * 8;
      rgba[k + 3] = p.alpha;
      continue;
    }
    if (type === 'oceanic') {
      // Deep water and white cloud cover are independent of the owner grid.
      const cloud = height * p.light;
      const reflection = p.glint * (24 + clamp(height * 8) * 68);
      shine += reflection;
      rgba[k] = 4 + red * tint + shine + cloud * 183;
      rgba[k + 1] = 15 + green * tint + shine + p.light * 19 + cloud * 204;
      rgba[k + 2] = 25 + blue * tint + shine + p.light * 43 + cloud * 192;
      rgba[k + 3] = p.alpha;
      continue;
    }
    if (type === 'barren') {
      // The dry regolith reflects more neutral light than the land on a Terran world.
      const rock = p.light * height;
      tint += rock * 0.77;
      shine += rock * 82;
    } else {
      const coast = clamp(1.2 - abs(height) * 10);
      const land = clamp(height * 13 + 0.5);
      tint += p.light * (land * 0.38 + coast * 0.42);
      shine += coast * p.light * 96;
    }
    rgba[k] = 4 + red * tint + shine;
    rgba[k + 1] = 20 + green * tint + shine;
    rgba[k + 2] = 27 + blue * tint + shine;
    rgba[k + 3] = p.alpha;
  }
}

// Reuse at most 64 small canvases (~1.6 MiB). A paused or remembered world
// keeps its frame and colour. Never allocate a full atlas per player.
const frames = new Map<string, CanvasRenderingContext2D>();
let tile: ImageData | undefined;
export function drawPlanetSurface(
  ctx: CanvasRenderingContext2D,
  color: string,
  x: number,
  y: number,
  radius: number,
  ms: number,
  opacity: number,
  type: Surface,
): boolean {
  const frame = planetFrame(ms);
  const key = type + color + ':' + frame;
  let surface = frames.get(key);
  if (!surface) {
    if (frames.size >= 64) {
      const oldest = frames.keys().next().value!;
      surface = frames.get(oldest)!;
      frames.delete(oldest);
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TILE;
      surface = canvas.getContext('2d', { willReadFrequently: true }) ?? undefined;
      if (!surface?.createImageData) return false;
      canvas.addEventListener?.('contextrestored', () => frames.clear());
    }
    tile ??= surface.createImageData(TILE, TILE);
    if (!tile?.data) return false;
    paintFrame(tile.data, color, frame, type);
    surface.putImageData(tile, 0, 0);
    frames.set(key, surface);
  }
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha *= opacity;
  if (type === 'gasRings') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.155);
    drawGasRings(ctx, radius, frame, false);
    ctx.drawImage(surface.canvas, 0, 0, TILE, TILE, -radius, -radius, radius * 2, radius * 2);
    drawGasRings(ctx, radius, frame, true);
    ctx.restore();
  } else
    ctx.drawImage(surface.canvas, 0, 0, TILE, TILE, x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = alpha;
  return true;
}
