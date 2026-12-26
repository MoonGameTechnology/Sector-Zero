import { clamp, TAU } from './regionalBrush';
import { WIDTH, HEIGHT, type PlanetNoise } from './planetTexture';

const { cos, sin, PI, sqrt, exp, max, min, floor, ceil } = Math;
const bell = (x: number) => exp(-x * x);

// Longitude and colatitude in turns and half-turns. Measure chord lengths in 3D
// so circular basins stay round at high latitudes and wrap across the date line.
function impact(x: number, y: number, r: number) {
  const ring = sin(y * PI);
  return { x, y, r, a: cos(x * TAU) * ring, b: sin(x * TAU) * ring, c: -cos(y * PI) };
}
function impacts(rand: PlanetNoise['rand']) {
  const list = [
    impact(0.411, 0.507, 0.315),
    impact(0.524, 0.664, 0.225),
    impact(0.53, 0.39, 0.148),
    impact(0.342, 0.702, 0.137),
    impact(0.62, 0.533, 0.254),
    impact(0.72, 0.353, 0.159),
    impact(0.753, 0.668, 0.336),
    impact(0.864, 0.415, 0.194),
    impact(0.911, 0.621, 0.187),
    impact(0.97, 0.502, 0.331),
    impact(0.11, 0.532, 0.19),
    impact(0.138, 0.766, 0.221),
    impact(0.2, 0.42, 0.29),
    impact(0.276, 0.57, 0.204),
    impact(0.04, 0.27, 0.15),
  ];
  for (let i = 0; i < 345; i++) {
    const p = impact(rand(), Math.acos(1 - 2 * rand()) / PI, 0.011 + 0.095 * rand() ** 3);
    if (
      !list.some(
        (q) =>
          q.r >= 0.04 &&
          (p.a - q.a) ** 2 + (p.b - q.b) ** 2 + (p.c - q.c) ** 2 < ((p.r + q.r) * 0.97) ** 2,
      )
    )
      list.push(p);
  }
  return list;
}

// Bake rock and rim lighting once. Frames only sample the finished relief.
export function barrenRelief({ field, rand }: PlanetNoise) {
  const map = new Float32Array(WIDTH * HEIGHT);
  const height = new Float32Array(map.length);
  for (let j = 0; j < HEIGHT; j++) {
    for (let i = 0; i < WIDTH; i++) {
      const k = j * WIDTH + i,
        x = i / WIDTH,
        y = j / HEIGHT;
      const rock =
        field(x, y, 8, 51) * 0.63 + field(x, y, 16, 28) * 0.31 + field(x, y, 32, 19) * 0.25;
      const grain =
        field(x, y, 64, 71) * 0.4 + field(x, y, 128, 12) * 0.36 + field(x, y, 256, 123) * 0.24;
      height[k] = 0.018 * rock + 0.005 * grain;
      map[k] = 0.255 + 0.161 * rock + 0.117 * grain;
    }
  }
  for (const p of impacts(rand)) {
    const extent = p.r * 1.52;
    const dy = (HEIGHT * extent) / PI;
    for (let j = max(0, floor(p.y * HEIGHT - dy)); j < min(HEIGHT, p.y * HEIGHT + dy); j++) {
      const ring = sin((j * PI) / HEIGHT),
        z = -cos((j * PI) / HEIGHT);
      const dx = min(WIDTH / 2, ceil(((extent * WIDTH) / TAU / max(0.01, ring)) * 1.6) + 2);
      const center = floor(p.x * WIDTH);
      for (let i = center - dx; i < center + dx; i++) {
        const k = j * WIDTH + ((i + WIDTH) % WIDTH),
          lon = (i * TAU) / WIDTH;
        const distance =
          sqrt((p.a - cos(lon) * ring) ** 2 + (p.b - sin(lon) * ring) ** 2 + (p.c - z) ** 2) / p.r;
        if (distance > 1.5) continue;
        const d =
          distance *
          (1 +
            0.048 * field(i / WIDTH, j / HEIGHT, 128, 0) +
            0.027 * field(i / WIDTH, j / HEIGHT, 256, 0));
        const rim = bell((d - 0.93) / 0.15),
          peak = bell(d / 0.17) * clamp((p.r - 0.1) * 8);
        const t = clamp((0.9 - d) / 0.43),
          bowl = t * t * (3 - 2 * t);
        height[k] = height[k]! + p.r * (0.095 * rim - 0.23 * bowl + 0.074 * peak);
        const wall = bell((d - 0.67) / 0.17);
        map[k] =
          map[k]! +
          clamp(p.r * 7 + 0.32) * (0.35 * rim - 0.079 * bowl + 0.164 * peak - 0.09 * wall);
      }
    }
  }
  // Light from the upper left. Cap the slope at the poles.
  for (let j = 0; j < HEIGHT; j++) {
    const longitudeScale = 1 / max(0.35, sin((j * PI) / HEIGHT));
    for (let i = 0; i < WIDTH; i++) {
      const k = j * WIDTH + i;
      const dx =
        (height[j * WIDTH + ((i + 1) % WIDTH)]! - height[j * WIDTH + ((i + WIDTH - 1) % WIDTH)]!) *
        19 *
        longitudeScale;
      const dy = ((height[k + WIDTH] ?? height[k]!) - (height[k - WIDTH] ?? height[k]!)) * 19;
      const slope = (dx * 0.63 + dy * 0.77) / sqrt(1 + dx * dx + dy * dy);
      map[k] = clamp(map[k]! + 0.28 * slope + 0.35 * max(0, slope - 0.1));
    }
  }
  return map;
}
