import { clamp, noise, TAU } from './regionalBrush';
import { WIDTH, HEIGHT, type PlanetNoise } from './planetTexture';

const { abs, sin, cos, atan2, PI, exp, sqrt, max, min, floor, ceil, round } = Math;
const bell = (t: number) => exp(-t * t);
function smooth(t: number) {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
}

// Centres in UV coordinates, radius in fractions of the equator. Keep the
// small impacts out of the main basins even where the texture wraps around.
function basins() {
  const list: [number, number, number][] = [
    [0.39, 0.573, 0.057],
    [0.342, 0.68, 0.029],
    [0.486, 0.413, 0.033],
    [0.591, 0.678, 0.061],
    [0.292, 0.383, 0.017],
    [0.37, 0.337, 0.029],
    [0.269, 0.571, 0.016],
    [0.15, 0.502, 0.066],
    [0.103, 0.607, 0.024],
    [0.207, 0.336, 0.043],
    [0.822, 0.681, 0.052],
    [0.893, 0.38, 0.064],
    [0.726, 0.463, 0.038],
    [0.955, 0.568, 0.021],
    [0.63, 0.362, 0.024],
    [0.055, 0.775, 0.046],
  ];
  const rand = noise(252842571);
  for (let i = 0; i < 80; i++) {
    const x = rand(),
      y = rand(0.13, 0.86),
      r = 0.004 + 0.012 * rand() ** 2;
    if (
      list.every(([u, v, k]) => (x - u - round(x - u)) ** 2 + ((y - v) * 0.5) ** 2 > (k + r) ** 2)
    )
      list.push([x, y, r]);
  }
  return list;
}

// Bake the grey crust, thin incandescent rings and diffuse fallout separately.
// Only their brightness changes as the planet turns.
export function irradiatedRelief({ field }: PlanetNoise) {
  const size = WIDTH * HEIGHT;
  const rock = new Float32Array(size),
    rough = new Float32Array(size),
    height = new Float32Array(size);
  const ember = new Uint8ClampedArray(size),
    fallout = new Uint8ClampedArray(size);
  for (let j = 0; j < HEIGHT; j++)
    for (let i = 0; i < WIDTH; i++) {
      const x = i / WIDTH,
        y = j / HEIGHT,
        k = j * WIDTH + i;
      const a = field(x, y, 8, 3),
        b = field(x, y, 16, 54),
        c = field(x, y, 32, 23),
        d = field(x, y, 64, 3),
        e = field(x, y, 128, 12),
        f = field(x, y, 256, 123);
      const grain = 0.38 * d + 0.28 * e + 0.44 * f,
        base = 0.48 * a + 0.23 * b + 0.15 * c + 0.09 * d + 0.063 * e + 0.042 * f;
      const shelf = smooth(0.54 + 2.6 * base + 0.66 * grain),
        ridge = bell((0.72 * base + 0.084 * grain + 0.15) / 0.068);
      rock[k] = 0.13 + 0.63 * shelf + 0.17 * ridge + 0.26 * grain;
      rough[k] = 0.24 * c + 0.21 * b + 0.26 * d + 0.24 * f + 0.19 * grain;
    }
  for (const [x, y, radius] of basins()) {
    const r = radius > 0.02 ? radius * 0.83 : radius,
      strength = r > 0.02 ? 0.91 : 0.37;
    const pad = ceil(WIDTH * r * 2.25),
      horizontal = max(0.56, sin(y * PI));
    for (let j = max(0, floor(y * HEIGHT - pad)); j < min(HEIGHT, y * HEIGHT + pad); j++) {
      for (let i = floor(x * WIDTH - pad / horizontal); i < x * WIDTH + pad / horizontal; i++) {
        const k = j * WIDTH + (i & (WIDTH - 1)),
          dx = ((i / WIDTH - x) * horizontal) / r,
          dy = (j / HEIGHT - y) / (2 * r);
        const d = sqrt(dx * dx + dy * dy);
        if (d > 2.25) continue;
        const a = atan2(dy, dx),
          grain = rough[k]!;
        const m = d * (1 + 0.11 * grain + 0.033 * sin(5 * a + 2) + 0.026 * sin(9 * a + 3 * d));
        const rim = bell((m - 1) / 0.113),
          hollow = smooth((0.99 - m) / 0.3),
          spill = exp(-abs(1 - m) * 3.5);
        const debris = clamp(
          0.08 +
            0.45 * field(a / TAU + d * 0.01, 0, 128, 103.12) +
            0.28 * field(a / TAU, 0, 32, 54.29) +
            0.51 * grain,
        );
        const ray = bell((m - 1.23) / 0.33) * debris;
        height[k] = height[k]! + r * (0.39 * rim - 0.41 * hollow + 0.56 * ray);
        rock[k] = rock[k]! * (1 - 0.78 * hollow);
        const hot =
          bell((m - 0.84) / 0.068) * (0.63 + 0.46 * grain + 0.33 * cos(3 * a + 22 * r)) +
          bell(m / 0.4) * 0.26;
        fallout[k] =
          fallout[k]! +
          255 *
            strength *
            (0.52 * spill + 0.13 * ray + 0.14 * hollow + 0.41 * debris * bell((m - 0.91) / 0.47));
        ember[k] =
          ember[k]! + 255 * strength * (hot + 0.41 * ray + 0.22 * bell((m - 1.18) / 0.027));
      }
    }
  }
  for (let k = 0; k < size; k++) {
    const west = k % WIDTH === 0 ? k + WIDTH - 1 : k - 1;
    const slope = height[k]! - height[west]! + 0.81 * (height[k]! - height[max(0, k - WIDTH)]!);
    rock[k] = clamp(rock[k]! + slope * 24.5);
  }
  return { rock, ember, fallout };
}
