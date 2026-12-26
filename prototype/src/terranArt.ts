import { WIDTH, HEIGHT, type PlanetNoise } from './planetTexture';

const { abs, sin, cos, sqrt, round, max } = Math;

// Longitude, latitude, radii and tilt of the overlapping land masses.
// Each coast wraps around the date line, independently of camera position.
const plates = (
  [
    [0.148, 0.286, 0.093, 0.149, 0.38],
    [0.183, 0.407, 0.085, 0.081, -0.43],
    [0.225, 0.49, 0.032, 0.069, -0.62],
    [0.246, 0.607, 0.062, 0.157, 0.21],
    [0.255, 0.57, 0.076, 0.084, 0.42],
    [0.287, 0.222, 0.035, 0.086, 0.32],
    [0.407, 0.401, 0.053, 0.069, -0.28],
    [0.453, 0.505, 0.068, 0.103, 0.38],
    [0.47, 0.605, 0.037, 0.103, -0.2],
    [0.44, 0.303, 0.041, 0.077, 0.29],
    [0.54, 0.314, 0.11, 0.105, -0.2],
    [0.61, 0.305, 0.077, 0.079, -0.4],
    [0.543, 0.422, 0.046, 0.09, 0.13],
    [0.605, 0.45, 0.037, 0.055, 0.65],
    [0.652, 0.636, 0.052, 0.059, -0.11],
    [0.795, 0.348, 0.084, 0.123, -0.25],
    [0.849, 0.419, 0.072, 0.077, 0.38],
    [0.79, 0.537, 0.052, 0.114, 0.21],
    [0.749, 0.655, 0.044, 0.055, -0.5],
    [0.922, 0.685, 0.081, 0.099, -0.26],
    [0.935, 0.363, 0.035, 0.069, -0.86],
    [0.025, 0.538, 0.036, 0.083, -0.23],
    [0.075, 0.651, 0.058, 0.056, 0.2],
    [0.35, 0.747, 0.019, 0.04, -0.7],
  ] as const
).map(([x, y, a, b, r]) => ({ x, y, a, b, c: cos(r), s: sin(r) }));

export function terranRelief({ field }: PlanetNoise) {
  const map = new Float32Array(WIDTH * HEIGHT);
  for (let j = 0; j < HEIGHT; j++)
    for (let i = 0; i < WIDTH; i++) {
      const x = i / WIDTH,
        y = j / HEIGHT;
      const a =
        x + 0.024 * field(x, y, 8, 51) + 0.01 * field(x, y, 16, 39) + 0.0045 * field(x, y, 32, 34);
      const b =
        y + 0.046 * field(x, y, 8, 40) + 0.016 * field(x, y, 32, 11) + 0.004 * field(x, y, 64, 2);
      let extent = -1;
      for (const p of plates) {
        const u = a - p.x - round(a - p.x),
          v = b - p.y;
        if (abs(u) > 0.21 || abs(v) > 0.23) continue;
        const dx = (u * p.c + v * p.s * 0.5) / p.a,
          dy = (v * p.c - 2 * u * p.s) / p.b;
        extent = max(extent, 1 - sqrt(dx * dx + dy * dy));
      }
      const detail =
        0.108 * field(x, y, 64, 30) + 0.064 * field(x, y, 128, 57) + 0.042 * field(x, y, 256, 72);
      map[j * WIDTH + i] = max(
        0.68 * extent + 0.21 * field(x, y, 16, 18) + 0.15 * field(x, y, 32, 60) + detail,
        (y - 0.927) * 9 + 0.26 * field(x, y, 16, 92) + detail,
      );
    }
  return map;
}
