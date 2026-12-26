import { clamp, TAU } from './regionalBrush';
import { WIDTH, HEIGHT, type PlanetNoise } from './planetTexture';

const { sin, cos, exp, atan2, round, sqrt } = Math;

// Longitude, colatitude, radius and spin. Ocean weather belongs to the visual
// clock only. The eyes move with the planet while the bands turn around them.
const cyclones = [
  [0.435, 0.448, 0.11, 1],
  [0.211, 0.4, 0.12, 1],
  [0.942, 0.575, 0.116, 1],
  [0.772, 0.67, 0.092, -1],
  [0.657, 0.462, 0.114, 1],
] as const;

export function oceanicSky({ field }: PlanetNoise) {
  const map = new Float32Array(WIDTH * HEIGHT);
  // Only keep the two rotating harmonics for texels under a cyclone.
  // Store index, background, opacity, density and two sine/cosine pairs.
  const bands: number[] = [];
  for (let j = 0; j < HEIGHT; j++) {
    for (let i = 0; i < WIDTH; i++) {
      const k = j * WIDTH + i,
        x = i / WIDTH,
        y = j / HEIGHT;
      const wind = field(x, y, 16, 28),
        curl = field(x, y, 32, 19);
      const eddy = field(x, y, 64, 71),
        detail = field(x, y, 128, 12),
        mist = field(x, y, 256, 123);
      const water = clamp(
        0.26 + 0.21 * field(x, y, 8, 51) + 0.14 * wind + 0.084 * curl + 0.04 * eddy,
      );
      const cloud = field(x, y, 8, 11) + 0.6 * curl + 0.44 * eddy + 0.35 * detail + 0.24 * mist;
      const base = 0.18 * water + 0.39 * clamp((cloud - 0.58) * 1.5);
      map[k] = base;
      const puff = 0.45 * eddy + 0.29 * detail + 0.22 * mist;
      let strongest = 0;
      for (const [cx, cy, r, spin] of cyclones) {
        const dx = x - cx - round(x - cx),
          dy = (y - cy) * 0.5;
        const d = sqrt(dx * dx + dy * dy) / r;
        if (d >= 1.36) continue;
        const moisture = clamp(0.99 - d * 0.61 + puff * 0.28);
        if (moisture <= strongest) continue;
        if (strongest > 0) bands.length -= 8;
        strongest = moisture;
        const eye = clamp((d - 0.11) * 12);
        const opacity = 0.98 * eye * eye * (3 - 2 * eye) * clamp((1.36 - d) * 1.3);
        const wall = exp(-(((d - 0.202) / 0.098) ** 2));
        const density = 0.22 * wall + 0.73 * moisture + 0.44 * puff + 0.21 * curl + 0.13 * wind;
        const theta =
          3 * (atan2(dy, dx) + (spin * 5.55) / (0.66 + d)) + 0.54 * curl + 0.39 * eddy + cx * 62;
        const outer = 2 * theta + 0.9 * wind + 1.7 * eddy;
        bands.push(
          k,
          base,
          opacity,
          density,
          0.525 * sin(theta),
          0.525 * cos(theta) * spin,
          0.22 * sin(outer) + 0.1 * sin(4 * theta + detail),
          0.22 * cos(outer) * spin,
        );
      }
    }
  }
  return animateClouds(map, new Float32Array(bands));
}

// Sample absolute phase so a pause, skipped frame or replay never changes the
// result. The same scratch map serves all owners and all cached frames.
function animateClouds(map: Float32Array, bands: Float32Array) {
  let last = -1;
  return (frame: number) => {
    if (frame === last) return map;
    last = frame;
    const phase = (frame * TAU) / WIDTH;
    const c = cos(phase),
      s = sin(phase),
      c2 = cos(phase * 2),
      s2 = sin(phase * 2);
    for (let i = 0; i < bands.length; i += 8) {
      const cover =
        bands[i + 3]! +
        c * bands[i + 4]! +
        s * bands[i + 5]! +
        c2 * bands[i + 6]! +
        s2 * bands[i + 7]!;
      map[bands[i]!] = bands[i + 1]! + bands[i + 2]! * clamp(cover);
    }
    return map;
  };
}
