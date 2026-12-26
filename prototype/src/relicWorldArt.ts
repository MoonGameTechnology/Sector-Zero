import { clamp, noise, TAU } from './regionalBrush';
import { WIDTH, HEIGHT, type PlanetNoise } from './planetTexture';

const { abs, atan2, cos, sin, exp, ceil, floor, max, min, round, sqrt } = Math;
const bell = (x: number) => exp(-x * x);

// Centres in UV coordinates, radius scale and orientation of the four pylons.
const gates = [
  [0.392, 0.572, 1.08, -0.14],
  [0.55, 0.322, 0.52, 0.56],
  [0.19, 0.353, 0.74, -0.45],
  [0.105, 0.649, 0.92, 0.72],
  [0.663, 0.693, 0.73, -0.6],
  [0.816, 0.39, 1, 0.46],
  [0.893, 0.789, 0.4, -0.14],
  [0.535, 0.79, 0.51, 0.43],
] as const;

// Light emitted by the cores is independent of the planet's day/night boundary.
export function relicPulse(frame: number) {
  const phase = ((frame % WIDTH) * TAU) / WIDTH;
  return 0.9 + 0.12 * cos(phase) + 0.11 * sin(phase);
}

function gate(x: number, y: number, tilt: number, roads: number[], grain: number) {
  const r = sqrt(x * x + y * y);
  const a = (atan2(y, x) - tilt) / TAU + 2;
  const sector = a * 16;
  const pylon = (abs(a * 4 - round(a * 4)) * r * TAU) / 4;
  let bronze = 0,
    energy = 0;
  if (r < 33) {
    // Blue-white centre with a narrow, broken ring just inside the rim.
    energy = 1.56 * bell(r / 15) + 0.85 * bell(r / 6) + 0.48 * bell(r / 25);
    if ((a * 3) % 1 < 0.57) energy += 0.61 * bell((r - 23) / 1.8);
  } else if (r < 49) {
    if (abs(r - 35) < 2.1) energy = 1.22;
    else if (r < 42 && abs(a * 35 - round(a * 35)) < 0.16) bronze = 211;
    else if (abs(r - 45) < 1.9) bronze = 201;
  } else if (r < 95 && pylon < 8) {
    bronze = pylon < 4.2 ? 214 : pylon < 6.2 ? 120 : 0;
    if (r > 70 && r < 86 && pylon < 2.1) energy = 1;
  } else if (r < 70) {
    if (r > 58 && r < 66 && sector % 1 < 0.88) bronze = abs(r - 64) < 1.1 ? 227 : 132;
    else if (abs(r - 53) < 1.9 && sector % 1 < 0.85 && floor(sector) % 3 !== 0) {
      bronze = 158;
      energy = 0.7;
    }
  } else if (abs(r - 76) < 1.65) bronze = 196;
  else {
    // Radial lines taper into weathered stone. Only a few still carry light.
    const ray = round(a * 32);
    const distance = (abs(a * 32 - ray) * r * TAU) / 32;
    if (r < roads[ray % 32]!) {
      if (distance < 2) {
        bronze = 78;
        if (ray % 4 === 0) energy = 0.54;
      } else if (distance < 9 && grain > 0.24) bronze = 159;
    }
  }
  return { bronze, energy };
}

export function relicRelief({ field }: PlanetNoise) {
  const stone = new Uint8ClampedArray(WIDTH * HEIGHT);
  const bronze = new Uint8ClampedArray(stone.length),
    energy = new Uint8ClampedArray(stone.length);
  for (let j = 0; j < HEIGHT; j++) {
    for (let i = 0; i < WIDTH; i++) {
      const u = i / WIDTH,
        v = j / HEIGHT;
      const relief =
        field(u, v, 8, 3) * 0.48 + field(u, v, 16, 54) * 0.23 + field(u, v, 32, 23) * 0.15;
      const grain =
        field(u, v, 64, 3) * 0.38 + field(u, v, 128, 12) * 0.28 + field(u, v, 256, 123) * 0.44;
      const ridge = bell((0.72 * relief + 0.084 * grain + 0.15) / 0.068);
      stone[j * WIDTH + i] =
        24 + 50 * clamp(0.54 + 2.6 * relief + 0.66 * grain) + 14 * ridge + 21 * grain;
    }
  }
  const rand = noise(8146);
  const offsets = [-0.25, 0.25];
  for (const [u, v, size, tilt] of gates) {
    const roads = Array.from({ length: 32 }, () => (rand() < 0.74 ? rand(75, 140) : 0));
    const scale = (WIDTH * size) / 1024,
      extent = ceil(140 * scale);
    const cx = u * WIDTH,
      cy = v * HEIGHT;
    for (let j = max(0, floor(cy) - extent); j <= min(HEIGHT - 1, ceil(cy) + extent); j++) {
      for (let i = floor(cx) - extent; i <= ceil(cx) + extent; i++) {
        const dx = (i - cx) / scale,
          dy = (j - cy) / scale;
        if (dx * dx + dy * dy > 140 * 140) continue;
        const col = i & (WIDTH - 1),
          k = j * WIDTH + col;
        const grain = field(col / WIDTH, j / HEIGHT, 256, 123);
        const wear = clamp(0.54 * field(col / WIDTH, j / HEIGHT, 32, 23) + 0.37 * grain);
        let metal = 0,
          light = 0;
        for (const ox of offsets)
          for (const oy of offsets) {
            const sample = gate(dx + ox / scale, dy + oy / scale, tilt, roads, grain);
            metal += sample.bronze;
            light += sample.energy;
          }
        if (dx * dx + dy * dy < 70 * 70) stone[k] = 19 + wear * 34;
        bronze[k] = max(bronze[k]!, metal * 0.25 * (1 + grain * 0.1 - wear * 0.52));
        energy[k] = max(energy[k]!, light * 0.25 * 100 * (1 - wear * 0.28));
      }
    }
  }
  return { stone, bronze, energy };
}
